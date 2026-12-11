import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  FileAudio,
  FileVideo,
  FolderOpen,
  Play,
  Radio,
  RotateCcw,
  Scissors,
  Sparkles,
} from 'lucide-react';
import { PadConfig, PlaybackMode, SampleAsset } from '../types/studio';
import { RotaryKnob } from './RotaryKnob';
import { ToggleSwitch } from './ToggleSwitch';

interface SoundEditorProps {
  pad: PadConfig;
  allPads: PadConfig[];
  sampleAsset?: SampleAsset;
  mixerEnabled: boolean;
  isMidiLearning: boolean;
  onSelectPad: (index: number) => void;
  onUpdatePad: (partial: Partial<PadConfig>) => void;
  onResetEQ: () => void;
  onToggleMixerEnabled: () => void;
  onPreviewPad: () => void;
  onImportFile: (file: File, isVideo: boolean) => void;
  onAutoTrimSample: () => void;
  onNormalizeAndCropSample: () => void;
  onExportSampleWav: () => void;
  onToggleMidiLearn: () => void;
}

const PAD_COLORS = [
  '#06b6d4',
  '#f59e0b',
  '#ef4444',
  '#10b981',
  '#a855f7',
  '#ec4899',
  '#3b82f6',
  '#84cc16',
];

export const SoundEditor: React.FC<SoundEditorProps> = ({
  pad,
  allPads,
  sampleAsset,
  mixerEnabled,
  isMidiLearning,
  onSelectPad,
  onUpdatePad,
  onResetEQ,
  onToggleMixerEnabled,
  onPreviewPad,
  onImportFile,
  onAutoTrimSample,
  onNormalizeAndCropSample,
  onExportSampleWav,
  onToggleMidiLearn,
}) => {
  const [statusMsg, setStatusMsg] = useState<string>('');
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const anyInputRef = useRef<HTMLInputElement>(null);
  const peaks = sampleAsset?.peaks ?? new Array(64).fill(0.15);

  // Compute smooth SVG path for 4-band EQ frequency curve (20Hz .. 18kHz log scale)
  const eqCurvePath = useMemo(() => {
    const w = 360;
    const h = 110;
    const midY = h / 2;
    const points: string[] = [];
    const steps = 60;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const freq = 20 * Math.pow(900, t); // 20Hz..18kHz
      let gainDb = 0;
      for (const band of pad.eqBands) {
        if (!pad.eqEnabled) continue;
        const ratio = Math.log2(freq / band.frequency);
        if (band.type === 'lowshelf') {
          const weight = 1 / (1 + Math.exp(ratio * 2.1));
          gainDb += band.gain * weight;
        } else if (band.type === 'highshelf') {
          const weight = 1 / (1 + Math.exp(-ratio * 2.1));
          gainDb += band.gain * weight;
        } else {
          const width = 1.2 / Math.max(0.4, band.q);
          const weight = Math.exp(-(ratio * ratio) / (2 * width * width));
          gainDb += band.gain * weight;
        }
      }
      const clampedDb = Math.max(-18, Math.min(18, gainDb));
      const x = t * w;
      const y = midY - (clampedDb / 18) * (h * 0.42);
      points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return points.join(' ');
  }, [pad.eqBands, pad.eqEnabled]);

  const updateBand = (idx: number, patch: Partial<(typeof pad.eqBands)[number]>) => {
    const next = pad.eqBands.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    onUpdatePad({ eqBands: next });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Pad Selector Strip */}
      <div className="panel-card" style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflowX: 'auto' }}>
          <span style={{ fontSize: 11, fontWeight: 800, color: '#94a3b8', marginRight: 4 }}>
            SELECT PAD:
          </span>
          {allPads.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className={`chip ${idx === pad.index ? 'active' : ''}`}
              style={{ '--chip-accent': p.color } as React.CSSProperties}
              onClick={() => onSelectPad(idx)}
            >
              P{idx + 1}: {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="editor-grid">
        {/* Left: Sample, Waveform, Trim, Import/Export */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#06b6d4' }}>
                WAVEFORM & SAMPLE EDITOR • PAD #{pad.index + 1}
              </div>
              <div style={{ fontSize: 13, color: '#94a3b8' }}>
                {pad.sampleName} ({sampleAsset ? `${sampleAsset.duration.toFixed(2)}s` : '--'})
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-primary" onClick={onPreviewPad}>
                <Play size={13} /> Audition
              </button>
              <button type="button" className="btn" onClick={onExportSampleWav}>
                <Download size={13} /> Export WAV
              </button>
            </div>
          </div>

          {/* Pad Name + Color */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              value={pad.name}
              onChange={(e) => onUpdatePad({ name: e.target.value })}
              className="input-dark"
              placeholder="Pad label"
              style={{ flex: 1, minWidth: 140 }}
            />
            <div style={{ display: 'flex', gap: 4 }}>
              {PAD_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdatePad({ color: c })}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 6,
                    background: c,
                    border: pad.color === c ? '2px solid #fff' : '1px solid rgba(255,255,255,0.2)',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Waveform Display */}
          <div
            style={{
              position: 'relative',
              height: 120,
              background: '#090c14',
              border: '1px solid var(--border-subtle)',
              borderRadius: 10,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              padding: '0 4px',
            }}
          >
            {/* Dimmed trimmed regions */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: `${pad.trimStart * 100}%`,
                background: 'rgba(2, 6, 23, 0.72)',
                borderRight: '2px solid #f59e0b',
                zIndex: 2,
              }}
            />
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                right: 0,
                width: `${(1 - pad.trimEnd) * 100}%`,
                background: 'rgba(2, 6, 23, 0.72)',
                borderLeft: '2px solid #f43f5e',
                zIndex: 2,
              }}
            />
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                height: '100%',
                gap: 1,
              }}
            >
              {peaks.map((pk, idx) => (
                <div
                  key={idx}
                  style={{
                    flex: 1,
                    height: `${Math.max(4, pk * 90)}%`,
                    background: pad.playbackMode === 'reverse' ? '#f59e0b' : pad.color,
                    borderRadius: 2,
                    opacity: 0.85,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Trim Start / End & Fade Controls */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
              <span style={{ color: '#f59e0b', fontWeight: 700 }}>
                START TRIM: {(pad.trimStart * 100).toFixed(1)}%
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0.02, pad.trimEnd - 0.02)}
                step={0.005}
                value={pad.trimStart}
                onChange={(e) => onUpdatePad({ trimStart: Number(e.target.value) })}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
              <span style={{ color: '#f43f5e', fontWeight: 700 }}>
                END TRIM: {(pad.trimEnd * 100).toFixed(1)}%
              </span>
              <input
                type="range"
                min={Math.min(0.98, pad.trimStart + 0.02)}
                max={1}
                step={0.005}
                value={pad.trimEnd}
                onChange={(e) => onUpdatePad({ trimEnd: Number(e.target.value) })}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
              <span style={{ color: '#94a3b8', fontWeight: 700 }}>
                FADE IN: {(pad.fadeIn * 1000).toFixed(0)} ms
              </span>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.005}
                value={pad.fadeIn}
                onChange={(e) => onUpdatePad({ fadeIn: Number(e.target.value) })}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11 }}>
              <span style={{ color: '#94a3b8', fontWeight: 700 }}>
                FADE OUT: {(pad.fadeOut * 1000).toFixed(0)} ms
              </span>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.01}
                value={pad.fadeOut}
                onChange={(e) => onUpdatePad({ fadeOut: Number(e.target.value) })}
              />
            </label>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                onAutoTrimSample();
                setStatusMsg('Silence auto-trimmed');
              }}
            >
              <Scissors size={13} /> Auto-Trim Silence
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                onNormalizeAndCropSample();
                setStatusMsg('Cropped & normalized WAV');
              }}
            >
              <Sparkles size={13} /> Crop & Normalize WAV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => audioInputRef.current?.click()}
            >
              <FileAudio size={13} /> Import Audio (WAV/MP3)
            </button>
            <button
              type="button"
              className="btn"
              style={{ borderColor: 'rgba(168,85,247,0.5)' }}
              onClick={() => videoInputRef.current?.click()}
            >
              <FileVideo size={13} color="#c084fc" /> Import Video as Sound
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => anyInputRef.current?.click()}
              title="Browse all files from phone/PC storage"
            >
              <FolderOpen size={13} color="#fbbf24" /> Browse File
            </button>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*"
              style={{ position: 'fixed', left: '-9999px', width: 1, height: 1, opacity: 0 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFile(file, false);
                e.target.value = '';
              }}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              style={{ position: 'fixed', left: '-9999px', width: 1, height: 1, opacity: 0 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportFile(file, true);
                e.target.value = '';
              }}
            />
            <input
              ref={anyInputRef}
              type="file"
              accept="*/*"
              style={{ position: 'fixed', left: '-9999px', width: 1, height: 1, opacity: 0 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  const isVid =
                    file.type.startsWith('video/') ||
                    /\.(mp4|webm|mov|mkv|3gp|avi)$/i.test(file.name);
                  onImportFile(file, isVid);
                }
                e.target.value = '';
              }}
            />
          </div>
          {statusMsg && <span style={{ fontSize: 11, color: '#34d399' }}>{statusMsg}</span>}

          {/* Playback Mode, Choke & MIDI Note */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 8,
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: 10,
            }}
          >
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>
                PLAYBACK MODE
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {(['one-shot', 'reverse', 'loop'] as PlaybackMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn ${pad.playbackMode === m ? 'btn-primary' : ''}`}
                    style={{ flex: 1, padding: '6px 4px', fontSize: 11 }}
                    onClick={() => onUpdatePad({ playbackMode: m })}
                  >
                    {m === 'one-shot' ? '1-Shot' : m === 'reverse' ? 'Reverse' : 'Loop'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>
                CHOKE GROUP
              </div>
              <select
                className="input-dark"
                style={{ width: '100%' }}
                value={pad.chokeGroup}
                onChange={(e) => onUpdatePad({ chokeGroup: Number(e.target.value) })}
              >
                <option value={0}>None (Full Polyphony)</option>
                <option value={1}>Choke Group 1</option>
                <option value={2}>Choke Group 2</option>
                <option value={3}>Choke Group 3</option>
                <option value={4}>Choke Group 4</option>
              </select>
            </div>

            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 4 }}>
                MIDI NOTE (DEFAULT {31 + pad.index})
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <input
                  type="number"
                  min={0}
                  max={127}
                  value={pad.midiNote}
                  onChange={(e) =>
                    onUpdatePad({ midiNote: Math.max(0, Math.min(127, Number(e.target.value) || 31)) })
                  }
                  className="input-dark"
                  style={{ width: 68 }}
                />
                <button
                  type="button"
                  className={`btn ${isMidiLearning ? 'btn-recording' : ''}`}
                  onClick={onToggleMidiLearn}
                  style={{ flex: 1, fontSize: 11 }}
                >
                  <Radio size={12} /> {isMidiLearning ? 'Hit Pad...' : 'MIDI Learn'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: 4-Band EQ & Effects Rack */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#f59e0b' }}>
                4-BAND PARAMETRIC EQ & EFFECTS
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                Per-pad tone shaping + studio FX sends
              </div>
            </div>
            <button type="button" className="btn" onClick={onResetEQ}>
              <RotateCcw size={13} /> Reset EQ
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <ToggleSwitch
              label="Mixer Enabled"
              checked={mixerEnabled}
              onChange={onToggleMixerEnabled}
            />
            <ToggleSwitch
              label="Pad EQ Enabled"
              checked={pad.eqEnabled}
              onChange={(v) => onUpdatePad({ eqEnabled: v })}
            />
          </div>

          {/* Interactive SVG EQ Frequency Response Graph */}
          <div
            style={{
              background: '#090c14',
              border: '1px solid var(--border-subtle)',
              borderRadius: 10,
              padding: 8,
            }}
          >
            <svg viewBox="0 0 360 110" style={{ width: '100%', height: 110, display: 'block' }}>
              <line x1="0" y1="55" x2="360" y2="55" stroke="rgba(148,163,184,0.22)" strokeDasharray="4 4" />
              <line x1="90" y1="0" x2="90" y2="110" stroke="rgba(148,163,184,0.1)" />
              <line x1="180" y1="0" x2="180" y2="110" stroke="rgba(148,163,184,0.1)" />
              <line x1="270" y1="0" x2="270" y2="110" stroke="rgba(148,163,184,0.1)" />
              <path
                d={eqCurvePath}
                fill="none"
                stroke={pad.eqEnabled && mixerEnabled ? '#06b6d4' : '#475569'}
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 10,
                color: '#64748b',
                marginTop: 2,
              }}
            >
              <span>20 Hz</span>
              <span>250 Hz</span>
              <span>1 kHz</span>
              <span>4 kHz</span>
              <span>18 kHz</span>
            </div>
          </div>

          {/* 4 EQ Band Knobs + Frequency sliders */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {pad.eqBands.map((band, idx) => (
              <div key={band.id} className="knob-box">
                <RotaryKnob
                  label={band.label}
                  value={band.gain}
                  min={-18}
                  max={18}
                  step={0.5}
                  defaultValue={0}
                  color="#06b6d4"
                  size={50}
                  displayValue={`${band.gain > 0 ? '+' : ''}${band.gain.toFixed(1)} dB`}
                  onChange={(val) => updateBand(idx, { gain: val })}
                />
                <input
                  type="range"
                  min={idx === 0 ? 40 : idx === 1 ? 180 : idx === 2 ? 900 : 3500}
                  max={idx === 0 ? 320 : idx === 1 ? 1400 : idx === 2 ? 6000 : 14000}
                  step={10}
                  value={band.frequency}
                  onChange={(e) => updateBand(idx, { frequency: Number(e.target.value) })}
                  style={{ width: '100%' }}
                  title="Band Center/Corner Frequency"
                />
                <span style={{ fontSize: 10, color: '#94a3b8' }}>
                  {band.frequency >= 1000
                    ? `${(band.frequency / 1000).toFixed(1)}k`
                    : `${band.frequency}Hz`}
                </span>
              </div>
            ))}
          </div>

          {/* Reverb / Delay / Drive FX */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div className="knob-box">
              <RotaryKnob
                label="REVERB"
                value={pad.reverbSend}
                min={0}
                max={1}
                step={0.02}
                defaultValue={0.1}
                color="#a855f7"
                size={52}
                displayValue={`${Math.round(pad.reverbSend * 100)}%`}
                onChange={(v) => onUpdatePad({ reverbSend: v })}
              />
            </div>
            <div className="knob-box">
              <RotaryKnob
                label="DELAY"
                value={pad.delaySend}
                min={0}
                max={1}
                step={0.02}
                defaultValue={0}
                color="#ec4899"
                size={52}
                displayValue={`${Math.round(pad.delaySend * 100)}%`}
                onChange={(v) => onUpdatePad({ delaySend: v })}
              />
            </div>
            <div className="knob-box">
              <RotaryKnob
                label="DRIVE"
                value={pad.drive}
                min={0}
                max={1}
                step={0.02}
                defaultValue={0}
                color="#f43f5e"
                size={52}
                displayValue={`${Math.round(pad.drive * 100)}%`}
                onChange={(v) => onUpdatePad({ drive: v })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
