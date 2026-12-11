import { Capacitor } from '@capacitor/core';
import { AppSettings, PadConfig, SampleAsset } from '../types/studio';
import { semitonesToPlaybackRate, snapSemitonesToScale } from './scaleUtils';
import {
  audioBufferToWavArrayBuffer,
  base64ToArrayBuffer,
  createReversedAudioBuffer,
  encodeWav,
} from './wavUtils';

interface PadChannelStrip {
  input: GainNode;
  drive: WaveShaperNode;
  driveBypassed: boolean;
  eqFilters: BiquadFilterNode[];
  panner: StereoPannerNode;
  gain: GainNode;
  reverbSend: GainNode;
  delaySend: GainNode;
  analyser: AnalyserNode;
}

interface ActiveVoice {
  padId: string;
  padIndex: number;
  source: AudioBufferSourceNode;
  voiceGain: GainNode;
  isLoop: boolean;
}

/**
 * Odd-length (257) symmetric wave-shaper curve so x=0 maps cleanly to exact 0.0 without DC offset.
 */
function makeDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 257;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = amount * 30;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = k <= 0.01 ? x : ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function createStudioReverbImpulse(ctx: AudioContext, duration = 0.95, decay = 3.2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let mean = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const val = (Math.random() * 2 - 1) * env;
      data[i] = val;
      mean += val;
    }
    // Remove any DC bias from random noise
    mean /= length || 1;
    for (let i = 0; i < length; i++) {
      data[i] -= mean;
    }
  }
  return impulse;
}

export class PocketDspEngine {
  private ctx: AudioContext | null = null;
  private masterLimiter!: DynamicsCompressorNode;
  private masterGain!: GainNode;
  private masterAnalyser!: AnalyserNode;

  private reverbConvolver!: ConvolverNode;
  private reverbHpf!: BiquadFilterNode;
  private reverbReturn!: GainNode;
  private delayNode!: DelayNode;
  private delayFeedback!: GainNode;
  private delayReturn!: GainNode;

  private forwardBuffers = new Map<string, AudioBuffer>();
  private reverseBuffers = new Map<string, AudioBuffer>();
  private padStrips = new Map<string, PadChannelStrip>();
  private activeVoices = new Set<ActiveVoice>();
  private activeLoops = new Map<number, ActiveVoice>(); // padIndex -> looping voice

  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micGain: GainNode | null = null;

  private metronomeTimer: number | null = null;
  private nextBeatTime = 0;
  private beatStep = 0;
  private currentSettings: AppSettings | null = null;
  private onMetronomeBeat?: (beat: number) => void;

  private idleSuspendTimer: number | null = null;
  private fxActive = false;

  // Live audio recording via ScriptProcessor PCM capture (connected only while recording)
  private isRecordingAudio = false;
  private recLeft: Float32Array[] = [];
  private recRight: Float32Array[] = [];
  private recProcessor: ScriptProcessorNode | null = null;
  private recSilentSink: GainNode | null = null;

  private isMobilePlatform(): boolean {
    if (Capacitor.isNativePlatform()) return true;
    return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  }

  public async ensureContext(useOpenSL = true): Promise<AudioContext> {
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      // On Android WebView, 'balanced' avoids 128-frame buffer underrun buzz while keeping low latency
      const hint: AudioContextLatencyCategory = this.isMobilePlatform()
        ? 'balanced'
        : useOpenSL
          ? 'interactive'
          : 'balanced';
      this.ctx = new AudioCtx({ latencyHint: hint });
      this.setupMasterGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  private setupMasterGraph(ctx: AudioContext): void {
    this.masterLimiter = ctx.createDynamicsCompressor();
    this.masterLimiter.threshold.value = -2.0;
    this.masterLimiter.knee.value = 6;
    this.masterLimiter.ratio.value = 6;
    this.masterLimiter.attack.value = 0.003;
    this.masterLimiter.release.value = 0.09;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.9;

    this.masterAnalyser = ctx.createAnalyser();
    this.masterAnalyser.fftSize = 128;
    this.masterAnalyser.smoothingTimeConstant = 0.72;

    // Shared Reverb Bus (starts muted until a pad with reverbSend > 0 triggers)
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = createStudioReverbImpulse(ctx, 0.95, 3.2);
    this.reverbHpf = ctx.createBiquadFilter();
    this.reverbHpf.type = 'highpass';
    this.reverbHpf.frequency.value = 110;
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0;
    this.reverbConvolver.connect(this.reverbHpf);
    this.reverbHpf.connect(this.reverbReturn);
    this.reverbReturn.connect(this.masterLimiter);

    // Shared Delay Bus (starts muted until a pad with delaySend > 0 triggers)
    this.delayNode = ctx.createDelay(1.5);
    this.delayNode.delayTime.value = 0.28;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0;

    this.delayNode.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayNode);
    this.delayNode.connect(this.delayReturn);
    this.delayReturn.connect(this.masterLimiter);

    this.masterLimiter.connect(this.masterGain);
    this.masterGain.connect(this.masterAnalyser);
    this.masterAnalyser.connect(ctx.destination);
  }

  private wakeFxBuses(needReverb: boolean, needDelay: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (needReverb) {
      this.reverbReturn.gain.setTargetAtTime(0.65, now, 0.01);
      this.fxActive = true;
    }
    if (needDelay) {
      this.delayFeedback.gain.setTargetAtTime(0.34, now, 0.01);
      this.delayReturn.gain.setTargetAtTime(0.55, now, 0.01);
      this.fxActive = true;
    }
  }

  private scheduleIdleCleanup(): void {
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
    if (this.activeVoices.size > 0) return;

    this.idleSuspendTimer = window.setTimeout(() => {
      this.idleSuspendTimer = null;
      if (!this.ctx || this.activeVoices.size > 0) return;

      // Gently zero FX feedback & returns so zero denormal/buffer noise can circulate
      if (this.fxActive) {
        const now = this.ctx.currentTime;
        this.reverbReturn.gain.setTargetAtTime(0, now, 0.03);
        this.delayFeedback.gain.setTargetAtTime(0, now, 0.03);
        this.delayReturn.gain.setTargetAtTime(0, now, 0.03);
        this.fxActive = false;
      }

      const s = this.currentSettings;
      const keepAlive =
        Boolean(s?.metronomeEnabled) ||
        Boolean(s?.pocketOperatorSyncOut) ||
        Boolean(s?.stereoInput) ||
        this.isRecordingAudio;

      // Suspend AudioContext when truly idle on mobile/desktop to eliminate DAC hiss & idle CPU buzz
      if (!keepAlive && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    }, 3500);
  }

  public setMasterVolume(vol: number): void {
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, vol)), this.ctx.currentTime, 0.01);
  }

  public async decodeAndCacheSample(asset: SampleAsset): Promise<AudioBuffer> {
    const existing = this.forwardBuffers.get(asset.id);
    if (existing) return existing;
    const ctx = await this.ensureContext(this.currentSettings?.useOpenSL ?? true);
    const raw = base64ToArrayBuffer(asset.wavBase64);
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    this.forwardBuffers.set(asset.id, decoded);
    this.reverseBuffers.set(asset.id, createReversedAudioBuffer(ctx, decoded));
    return decoded;
  }

  public cacheAudioBufferDirect(sampleId: string, buffer: AudioBuffer): void {
    this.forwardBuffers.set(sampleId, buffer);
    if (this.ctx) {
      this.reverseBuffers.set(sampleId, createReversedAudioBuffer(this.ctx, buffer));
    }
  }

  public getCachedBuffer(sampleId: string): AudioBuffer | undefined {
    return this.forwardBuffers.get(sampleId);
  }

  public async preloadSamples(assets: Record<string, SampleAsset>, sampleIds: string[]): Promise<void> {
    // Decode offline without waking AudioContext output hardware until first user hit
    const ctx =
      this.ctx ??
      new (window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)({
        latencyHint: this.isMobilePlatform() ? 'balanced' : 'interactive',
      });
    if (!this.ctx) {
      this.ctx = ctx;
      this.setupMasterGraph(ctx);
      if (ctx.state === 'running') {
        // Stay suspended until user triggers a pad or metronome
        void ctx.suspend().catch(() => {});
      }
    }

    await Promise.all(
      sampleIds.map(async (id) => {
        const asset = assets[id];
        if (asset && !this.forwardBuffers.has(id)) {
          try {
            const raw = base64ToArrayBuffer(asset.wavBase64);
            const decoded = await ctx.decodeAudioData(raw.slice(0));
            this.forwardBuffers.set(id, decoded);
            this.reverseBuffers.set(id, createReversedAudioBuffer(ctx, decoded));
          } catch {
            // Skip invalid custom asset gracefully
          }
        }
      }),
    );
  }

  private getOrCreatePadStrip(pad: PadConfig, mixerEnabled: boolean): PadChannelStrip {
    const ctx = this.ctx!;
    let strip = this.padStrips.get(pad.id);
    if (!strip) {
      const input = ctx.createGain();
      const drive = ctx.createWaveShaper();
      drive.oversample = 'none';
      const eqFilters = pad.eqBands.map((band) => {
        const filter = ctx.createBiquadFilter();
        filter.type = band.type;
        filter.frequency.value = band.frequency;
        filter.Q.value = band.q;
        filter.gain.value = pad.eqEnabled && mixerEnabled ? band.gain : 0;
        return filter;
      });

      const panner = ctx.createStereoPanner();
      const gain = ctx.createGain();
      const reverbSend = ctx.createGain();
      const delaySend = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;

      // Bypass WaveShaper completely when drive is 0 so there is zero quantization noise
      let chain: AudioNode = input;
      const useDrive = mixerEnabled && pad.drive > 0.01;
      if (useDrive) {
        drive.curve = makeDriveCurve(pad.drive);
        chain.connect(drive);
        chain = drive;
      }

      for (const f of eqFilters) {
        chain.connect(f);
        chain = f;
      }
      chain.connect(panner);
      panner.connect(gain);
      gain.connect(analyser);
      analyser.connect(this.masterLimiter);

      gain.connect(reverbSend);
      reverbSend.connect(this.reverbConvolver);

      gain.connect(delaySend);
      delaySend.connect(this.delayNode);

      strip = {
        input,
        drive,
        driveBypassed: !useDrive,
        eqFilters,
        panner,
        gain,
        reverbSend,
        delaySend,
        analyser,
      };
      this.padStrips.set(pad.id, strip);
    }

    this.applyPadStripParams(strip, pad, mixerEnabled, false);
    return strip;
  }

  public syncPadParams(pad: PadConfig, mixerEnabled: boolean, anySoloActive: boolean): void {
    if (!this.ctx) return;
    const strip = this.padStrips.get(pad.id);
    if (!strip) return;
    this.applyPadStripParams(strip, pad, mixerEnabled, anySoloActive);
  }

  private applyPadStripParams(
    strip: PadChannelStrip,
    pad: PadConfig,
    mixerEnabled: boolean,
    anySoloActive: boolean,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const audible = !pad.mute && (!anySoloActive || pad.solo);
    const targetVol = audible ? (mixerEnabled ? pad.volume : 1.0) : 0;

    strip.gain.gain.setTargetAtTime(Math.max(0, Math.min(1.6, targetVol)), now, 0.008);
    strip.panner.pan.setTargetAtTime(mixerEnabled ? Math.max(-1, Math.min(1, pad.pan)) : 0, now, 0.008);
    strip.reverbSend.gain.setTargetAtTime(mixerEnabled ? pad.reverbSend : 0, now, 0.01);
    strip.delaySend.gain.setTargetAtTime(mixerEnabled ? pad.delaySend : 0, now, 0.01);

    const shouldUseDrive = mixerEnabled && pad.drive > 0.01;
    if (shouldUseDrive && strip.driveBypassed) {
      try {
        strip.input.disconnect(strip.eqFilters[0]);
      } catch {
        // ignore
      }
      strip.drive.curve = makeDriveCurve(pad.drive);
      strip.input.connect(strip.drive);
      strip.drive.connect(strip.eqFilters[0]);
      strip.driveBypassed = false;
    } else if (!shouldUseDrive && !strip.driveBypassed) {
      try {
        strip.input.disconnect(strip.drive);
        strip.drive.disconnect(strip.eqFilters[0]);
      } catch {
        // ignore
      }
      strip.input.connect(strip.eqFilters[0]);
      strip.driveBypassed = true;
    } else if (shouldUseDrive) {
      strip.drive.curve = makeDriveCurve(pad.drive);
    }

    pad.eqBands.forEach((band, idx) => {
      const f = strip.eqFilters[idx];
      if (f) {
        f.frequency.setTargetAtTime(band.frequency, now, 0.01);
        f.Q.setTargetAtTime(band.q, now, 0.01);
        f.gain.setTargetAtTime(pad.eqEnabled && mixerEnabled ? band.gain : 0, now, 0.01);
      }
    });
  }

  /**
   * Ultra-low-latency polyphonic pad trigger.
   * Supports rapid same-pad hits, one-shot, reverse, loop (exclusive or multi), choke groups, and snap-to-scale.
   */
  public triggerPad(
    pad: PadConfig,
    allPads: PadConfig[],
    sampleAssets: Record<string, SampleAsset>,
    settings: AppSettings,
    mixerEnabled: boolean,
    velocity = 1.0,
  ): void {
    this.currentSettings = settings;
    void this.ensureContext(settings.useOpenSL).then(async (ctx) => {
      let buffer = this.forwardBuffers.get(pad.sampleId);
      if (!buffer && sampleAssets[pad.sampleId]) {
        buffer = await this.decodeAndCacheSample(sampleAssets[pad.sampleId]);
      }
      if (!buffer) return;

      const isReverse = pad.playbackMode === 'reverse';
      const activeBuffer = isReverse
        ? this.reverseBuffers.get(pad.sampleId) ?? createReversedAudioBuffer(ctx, buffer)
        : buffer;
      if (isReverse && !this.reverseBuffers.has(pad.sampleId)) {
        this.reverseBuffers.set(pad.sampleId, activeBuffer);
      }

      if (settings.exclusiveLoopMode) {
        for (const [loopPadIdx, loopVoice] of this.activeLoops.entries()) {
          if (loopPadIdx !== pad.index) {
            this.stopVoice(loopVoice);
            this.activeLoops.delete(loopPadIdx);
          }
        }
      }

      const existingLoop = this.activeLoops.get(pad.index);
      if (existingLoop) {
        this.stopVoice(existingLoop);
        this.activeLoops.delete(pad.index);
        if (pad.playbackMode === 'loop') {
          this.scheduleIdleCleanup();
          return;
        }
      }

      if (pad.chokeGroup > 0) {
        for (const v of Array.from(this.activeVoices)) {
          const otherPad = allPads[v.padIndex];
          if (otherPad && otherPad.chokeGroup === pad.chokeGroup && v.padIndex !== pad.index) {
            this.stopVoice(v);
          }
        }
      }

      if (mixerEnabled) {
        this.wakeFxBuses(pad.reverbSend > 0.005, pad.delaySend > 0.005);
      }

      const anySolo = allPads.some((p) => p.solo);
      const strip = this.getOrCreatePadStrip(pad, mixerEnabled);
      this.applyPadStripParams(strip, pad, mixerEnabled, anySolo);

      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = activeBuffer;

      let effectiveSemitones = pad.pitch;
      if (settings.midiSnapToScale) {
        effectiveSemitones = snapSemitonesToScale(
          effectiveSemitones,
          settings.scaleRoot,
          settings.scaleType,
        );
      }
      source.playbackRate.value = semitonesToPlaybackRate(effectiveSemitones);

      const dur = activeBuffer.duration;
      const startNorm = isReverse ? 1 - pad.trimEnd : pad.trimStart;
      const endNorm = isReverse ? 1 - pad.trimStart : pad.trimEnd;
      const startOffset = Math.max(0, Math.min(dur - 0.01, startNorm * dur));
      const endOffset = Math.max(startOffset + 0.01, Math.min(dur, endNorm * dur));
      const regionDuration = endOffset - startOffset;

      const voiceGain = ctx.createGain();
      const velGain = Math.max(0.08, Math.min(1.0, velocity));

      if (pad.fadeIn > 0.002) {
        voiceGain.gain.setValueAtTime(0.0001, now);
        voiceGain.gain.linearRampToValueAtTime(velGain, now + Math.min(pad.fadeIn, regionDuration * 0.45));
      } else {
        voiceGain.gain.setValueAtTime(velGain, now);
      }

      source.connect(voiceGain);
      voiceGain.connect(strip.input);

      const isLoop = pad.playbackMode === 'loop';
      const voice: ActiveVoice = {
        padId: pad.id,
        padIndex: pad.index,
        source,
        voiceGain,
        isLoop,
      };

      this.activeVoices.add(voice);
      source.onended = () => {
        this.activeVoices.delete(voice);
        if (this.activeLoops.get(pad.index) === voice) {
          this.activeLoops.delete(pad.index);
        }
        try {
          source.disconnect();
          voiceGain.disconnect();
        } catch {
          // ignore
        }
        if (this.activeVoices.size === 0) {
          this.scheduleIdleCleanup();
        }
      };

      if (isLoop) {
        source.loop = true;
        source.loopStart = startOffset;
        source.loopEnd = endOffset;
        this.activeLoops.set(pad.index, voice);
        source.start(now, startOffset);
      } else {
        if (pad.fadeOut > 0.004 && regionDuration > 0.02) {
          const fadeDur = Math.min(pad.fadeOut, regionDuration * 0.5);
          const stopAt = now + regionDuration / source.playbackRate.value;
          voiceGain.gain.setValueAtTime(velGain, Math.max(now, stopAt - fadeDur));
          voiceGain.gain.linearRampToValueAtTime(0.0001, stopAt);
        }
        source.start(now, startOffset, regionDuration);
      }
    });
  }

  public releasePadIfGated(padIndex: number, settings: AppSettings): void {
    if (settings.oneShotEnabled) return;
    for (const v of Array.from(this.activeVoices)) {
      if (v.padIndex === padIndex && !v.isLoop) {
        this.stopVoice(v);
      }
    }
  }

  public stopLoopingPadsExcept(padIndex: number): void {
    for (const [idx, v] of this.activeLoops.entries()) {
      if (idx !== padIndex) {
        this.stopVoice(v);
        this.activeLoops.delete(idx);
      }
    }
  }

  public isPadLooping(padIndex: number): boolean {
    return this.activeLoops.has(padIndex);
  }

  private stopVoice(voice: ActiveVoice): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      voice.voiceGain.gain.cancelScheduledValues(now);
      voice.voiceGain.gain.setValueAtTime(voice.voiceGain.gain.value, now);
      voice.voiceGain.gain.linearRampToValueAtTime(0.0001, now + 0.015);
      voice.source.stop(now + 0.018);
    } catch {
      // already stopped
    }
    this.activeVoices.delete(voice);
    if (this.activeVoices.size === 0) {
      this.scheduleIdleCleanup();
    }
  }

  public stopAll(): void {
    for (const v of Array.from(this.activeVoices)) {
      this.stopVoice(v);
    }
    this.activeLoops.clear();
    this.scheduleIdleCleanup();
  }

  public getMasterMeterLevel(): number {
    if (!this.masterAnalyser || !this.ctx || this.ctx.state !== 'running') return 0;
    const data = new Uint8Array(this.masterAnalyser.frequencyBinCount);
    this.masterAnalyser.getByteTimeDomainData(data);
    let maxDev = 0;
    for (let i = 0; i < data.length; i++) {
      const dev = Math.abs(data[i] - 128) / 128;
      if (dev > maxDev) maxDev = dev;
    }
    return Math.min(1, maxDev * 1.4);
  }

  public getPadMeterLevel(padId: string): number {
    if (!this.ctx || this.ctx.state !== 'running') return 0;
    const strip = this.padStrips.get(padId);
    if (!strip) return 0;
    const data = new Uint8Array(strip.analyser.frequencyBinCount);
    strip.analyser.getByteTimeDomainData(data);
    let maxDev = 0;
    for (let i = 0; i < data.length; i++) {
      const dev = Math.abs(data[i] - 128) / 128;
      if (dev > maxDev) maxDev = dev;
    }
    return Math.min(1, maxDev * 1.5);
  }

  // ---- Metronome + Pocket Operator Sync Out ----
  public updateMetronome(settings: AppSettings, onBeat?: (beat: number) => void): void {
    this.currentSettings = settings;
    this.onMetronomeBeat = onBeat;
    const shouldRun = settings.metronomeEnabled || settings.pocketOperatorSyncOut;

    if (!shouldRun) {
      if (this.metronomeTimer !== null) {
        window.clearInterval(this.metronomeTimer);
        this.metronomeTimer = null;
      }
      if (this.activeVoices.size === 0) {
        this.scheduleIdleCleanup();
      }
      return;
    }

    void this.ensureContext(settings.useOpenSL).then((ctx) => {
      if (this.metronomeTimer !== null) return;
      this.nextBeatTime = ctx.currentTime + 0.04;
      this.beatStep = 0;
      this.metronomeTimer = window.setInterval(() => {
        this.scheduleMetronomeTicks();
      }, 25);
    });
  }

  private scheduleMetronomeTicks(): void {
    if (!this.ctx || !this.currentSettings) return;
    const s = this.currentSettings;
    const eighthSec = 60 / Math.max(40, Math.min(240, s.bpm)) / 2;

    while (this.nextBeatTime < this.ctx.currentTime + 0.1) {
      const isQuarter = this.beatStep % 2 === 0;
      const beatIndex = Math.floor(this.beatStep / 2) % 4;

      if (s.metronomeEnabled && isQuarter && s.metronomeVolume > 0.01) {
        this.playClickAt(this.nextBeatTime, beatIndex === 0 ? 1320 : 880, s.metronomeVolume * 0.45);
        this.onMetronomeBeat?.(beatIndex);
      }

      if (s.pocketOperatorSyncOut) {
        this.playPoSyncPulseAt(this.nextBeatTime);
      }

      this.nextBeatTime += eighthSec;
      this.beatStep++;
    }
  }

  public playClickAt(time: number, freq: number, gainAmt: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(gainAmt, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(time);
    osc.stop(time + 0.05);
  }

  private playPoSyncPulseAt(time: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const pan = this.ctx.createStereoPanner();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1000, time);
    g.gain.setValueAtTime(0.55, time);
    g.gain.setValueAtTime(0.0001, time + 0.004);
    pan.pan.value = -1;
    osc.connect(g);
    g.connect(pan);
    pan.connect(this.ctx.destination);
    osc.start(time);
    osc.stop(time + 0.006);
  }

  // ---- Stereo Input Monitoring ----
  public async setStereoInputMonitoring(enabled: boolean): Promise<boolean> {
    if (!enabled) {
      if (this.micSource) {
        this.micSource.disconnect();
        this.micSource = null;
      }
      if (this.micGain) {
        this.micGain.disconnect();
        this.micGain = null;
      }
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      this.scheduleIdleCleanup();
      return false;
    }

    try {
      const ctx = await this.ensureContext(this.currentSettings?.useOpenSL ?? true);
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
        },
      });
      this.micSource = ctx.createMediaStreamSource(this.micStream);
      this.micGain = ctx.createGain();
      this.micGain.gain.value = 0.85;
      this.micSource.connect(this.micGain);
      this.micGain.connect(this.masterLimiter);
      return true;
    } catch {
      return false;
    }
  }

  // ---- Live Master WAV Recording ----
  public async startLiveRecording(): Promise<void> {
    const ctx = await this.ensureContext(this.currentSettings?.useOpenSL ?? true);
    this.recLeft = [];
    this.recRight = [];
    this.isRecordingAudio = true;

    const proc = ctx.createScriptProcessor(2048, 2, 2);
    const silent = ctx.createGain();
    silent.gain.value = 0;

    proc.onaudioprocess = (ev) => {
      if (!this.isRecordingAudio) return;
      const inL = ev.inputBuffer.getChannelData(0);
      const inR = ev.inputBuffer.numberOfChannels > 1 ? ev.inputBuffer.getChannelData(1) : inL;
      this.recLeft.push(new Float32Array(inL));
      this.recRight.push(new Float32Array(inR));
    };

    this.masterGain.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);

    this.recProcessor = proc;
    this.recSilentSink = silent;
  }

  public stopLiveRecording(): { wavBlob: Blob; durationSec: number } {
    this.isRecordingAudio = false;
    if (this.recProcessor) {
      try {
        this.masterGain.disconnect(this.recProcessor);
        this.recProcessor.disconnect();
      } catch {
        // ignore
      }
      this.recProcessor = null;
    }
    if (this.recSilentSink) {
      try {
        this.recSilentSink.disconnect();
      } catch {
        // ignore
      }
      this.recSilentSink = null;
    }

    const totalLen = this.recLeft.reduce((acc, c) => acc + c.length, 0);
    const left = new Float32Array(totalLen);
    const right = new Float32Array(totalLen);
    let offset = 0;
    for (let i = 0; i < this.recLeft.length; i++) {
      left.set(this.recLeft[i], offset);
      right.set(this.recRight[i], offset);
      offset += this.recLeft[i].length;
    }

    const sr = this.ctx?.sampleRate ?? 44100;
    const wavBuf = encodeWav([left, right], sr);
    this.scheduleIdleCleanup();
    return {
      wavBlob: new Blob([wavBuf], { type: 'audio/wav' }),
      durationSec: totalLen / sr,
    };
  }

  public exportPadWavBlob(sampleId: string): Blob | null {
    const buf = this.forwardBuffers.get(sampleId);
    if (!buf) return null;
    return new Blob([audioBufferToWavArrayBuffer(buf)], { type: 'audio/wav' });
  }
}

export const dspEngine = new PocketDspEngine();
