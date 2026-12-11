import React, { useRef } from 'react';
import { FileAudio, FileVideo, RotateCcw, Sliders, VolumeX } from 'lucide-react';
import { AppSettings, GlobalKnobTargets, PadConfig, PlaybackMode } from '../types/studio';
import { RotaryKnob } from './RotaryKnob';
import { ToggleSwitch } from './ToggleSwitch';

interface PerformanceKnobsProps {
  pad: PadConfig;
  targets: GlobalKnobTargets;
  settings: AppSettings;
  mixerEnabled: boolean;
  onChangeTargets: (next: GlobalKnobTargets) => void;
  onUpdateVolume: (vol: number) => void;
  onUpdatePitch: (pitch: number) => void;
  onUpdatePan: (pan: number) => void;
  onUpdateReverb: (rev: number) => void;
  onUpdatePad: (partial: Partial<PadConfig>) => void;
  onToggleMixerEnabled: () => void;
  onResetEQ: () => void;
  onImportAudioFile: (file: File, isVideo: boolean) => void;
  onOpenFullEditor: () => void;
}

export const PerformanceKnobs: React.FC<PerformanceKnobsProps> = ({
  pad,
  targets,
  settings,
  mixerEnabled,
  onChangeTargets,
  onUpdateVolume,
  onUpdatePitch,
  onUpdatePan,
  onUpdateReverb,
  onUpdatePad,
  onToggleMixerEnabled,
  onResetEQ,
  onImportAudioFile,
  onOpenFullEditor,
}) => {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const pitchStep = settings.pitchKnobMode === 'cents' ? 0.1 : 1;
  const panDisplay =
    Math.abs(pad.pan) < 0.04
      ? 'C'
      : pad.pan < 0
        ? `L${Math.round(Math.abs(pad.pan) * 100)}`
        : `R${Math.round(pad.pan * 100)}`;

  return (
    <aside className="control-rack">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: '#06b6d4', letterSpacing: 0.6 }}>
            ACTIVE PAD #{pad.index + 1} (MIDI {pad.midiNote})
          </div>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{pad.name}</div>
        </div>
        <button type="button" className="btn btn-primary" onClick={onOpenFullEditor}>
          <Sliders size={13} /> Edit & EQ
        </button>
      </div>

      {/* 4 Knobs */}
      <div className="knobs-grid">
        <div className="knob-box">
          <RotaryKnob
            label={targets.volumeToAll ? 'VOL (ALL)' : 'VOLUME'}
            value={pad.volume}
            min={0}
            max={1.5}
            step={0.02}
            defaultValue={1.0}
            color="#06b6d4"
            displayValue={`${Math.round(pad.volume * 100)}%`}
            onChange={onUpdateVolume}
          />
        </div>
        <div className="knob-box">
          <RotaryKnob
            label={targets.pitchToAll ? 'PITCH (ALL)' : 'PITCH'}
            value={pad.pitch}
            min={-24}
            max={24}
            step={pitchStep}
            defaultValue={0}
            color="#f59e0b"
            displayValue={`${pad.pitch > 0 ? '+' : ''}${pad.pitch.toFixed(
              settings.pitchKnobMode === 'cents' ? 1 : 0,
            )} st`}
            onChange={onUpdatePitch}
          />
        </div>
        <div className="knob-box">
          <RotaryKnob
            label={targets.panToAll ? 'PAN (ALL)' : 'PAN'}
            value={pad.pan}
            min={-1}
            max={1}
            step={0.05}
            defaultValue={0}
            color="#10b981"
            displayValue={panDisplay}
            onChange={onUpdatePan}
          />
        </div>
        <div className="knob-box">
          <RotaryKnob
            label="REVERB FX"
            value={pad.reverbSend}
            min={0}
            max={1}
            step={0.02}
            defaultValue={0.1}
            color="#a855f7"
            displayValue={`${Math.round(pad.reverbSend * 100)}%`}
            onChange={onUpdateReverb}
          />
        </div>
      </div>

      {/* Apply-to-All Toggle Switches */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <ToggleSwitch
          label="Volume to All"
          description={targets.volumeToAll ? 'Adjusts every pad in patch' : 'Selected pad only'}
          checked={targets.volumeToAll}
          onChange={(v) => onChangeTargets({ ...targets, volumeToAll: v })}
        />
        <ToggleSwitch
          label="Pitch to All"
          description={targets.pitchToAll ? 'Tunes every pad together' : 'Selected pad only'}
          checked={targets.pitchToAll}
          onChange={(v) => onChangeTargets({ ...targets, pitchToAll: v })}
        />
        <ToggleSwitch
          label="Pan to All"
          description={targets.panToAll ? 'Pans every pad together' : 'Selected pad only'}
          checked={targets.panToAll}
          onChange={(v) => onChangeTargets({ ...targets, panToAll: v })}
        />
      </div>

      {/* Playback Mode Quick Selector */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 800, color: '#94a3b8' }}>PAD PLAYBACK MODE</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
          {(
            [
              { id: 'one-shot', label: 'One Shot' },
              { id: 'reverse', label: 'Reverse' },
              { id: 'loop', label: 'Loop' },
            ] as Array<{ id: PlaybackMode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`btn ${pad.playbackMode === m.id ? 'btn-primary' : ''}`}
              style={{ padding: '7px 4px', fontSize: 11 }}
              onClick={() => onUpdatePad({ playbackMode: m.id })}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Mixer / EQ / Mute / Solo */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
        <button
          type="button"
          className={`btn ${mixerEnabled ? 'btn-primary' : ''}`}
          onClick={onToggleMixerEnabled}
        >
          Mixer: {mixerEnabled ? 'ON' : 'BYPASS'}
        </button>
        <button type="button" className="btn" onClick={onResetEQ}>
          <RotateCcw size={13} /> Reset EQ
        </button>
        <button
          type="button"
          className={`btn ${pad.mute ? 'btn-danger' : ''}`}
          onClick={() => onUpdatePad({ mute: !pad.mute })}
        >
          <VolumeX size={13} /> {pad.mute ? 'Muted' : 'Mute'}
        </button>
        <button
          type="button"
          className={`btn ${pad.solo ? 'btn-primary' : ''}`}
          onClick={() => onUpdatePad({ solo: !pad.solo })}
        >
          Solo: {pad.solo ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* Quick Import WAV / Video */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
        <button
          type="button"
          className="btn"
          onClick={() => audioInputRef.current?.click()}
        >
          <FileAudio size={13} color="#06b6d4" />
          <span>Load Audio</span>
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => videoInputRef.current?.click()}
        >
          <FileVideo size={13} color="#a855f7" />
          <span>Import Video</span>
        </button>
        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*"
          style={{ position: 'fixed', left: '-9999px', width: 1, height: 1, opacity: 0 }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportAudioFile(file, false);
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
            if (file) onImportAudioFile(file, true);
            e.target.value = '';
          }}
        />
      </div>
    </aside>
  );
};
