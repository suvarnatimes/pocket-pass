import React, { useState } from 'react';
import { Bluetooth, RefreshCw, Send } from 'lucide-react';
import { NOTE_NAMES } from '../audio/scaleUtils';
import {
  AppSettings,
  MidiClockMode,
  MidiDeviceInfo,
  MidiLogEntry,
  ScaleType,
} from '../types/studio';
import { ToggleSwitch } from './ToggleSwitch';

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  midiDevices: MidiDeviceInfo[];
  midiLogs: MidiLogEntry[];
  onRefreshMidi: () => void;
  onConnectBluetoothMidi: () => Promise<{ ok: boolean; message: string }>;
  onSimulateMidiNote: (note: number) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  midiDevices,
  midiLogs,
  onRefreshMidi,
  onConnectBluetoothMidi,
  onSimulateMidiNote,
}) => {
  const [bleStatus, setBleStatus] = useState<string>('');

  const handleBleConnect = async () => {
    setBleStatus('Scanning for Bluetooth MIDI...');
    const res = await onConnectBluetoothMidi();
    setBleStatus(res.message);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="settings-grid">
        {/* General Settings */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#06b6d4', letterSpacing: 0.6 }}>
            GENERAL SETTINGS
          </div>

          <ToggleSwitch
            label="One Shot Enabled"
            description="Play full sample on hit; OFF enables hold/gate release"
            checked={settings.oneShotEnabled}
            onChange={(v) => onUpdateSettings({ oneShotEnabled: v })}
          />
          <ToggleSwitch
            label="Default Hold to Record"
            description="Hold Record button to record; release to finish take"
            checked={settings.defaultHoldToRecord}
            onChange={(v) => onUpdateSettings({ defaultHoldToRecord: v })}
          />
          <ToggleSwitch
            label="Count In"
            description="Play metronome count-in before recording starts"
            checked={settings.countIn}
            onChange={(v) => onUpdateSettings({ countIn: v })}
          />
          {settings.countIn && (
            <div className="switch-row">
              <span style={{ fontSize: 12, fontWeight: 600 }}>Count-In Length</span>
              <select
                className="input-dark"
                value={settings.countInBars}
                onChange={(e) => onUpdateSettings({ countInBars: Number(e.target.value) as 1 | 2 })}
              >
                <option value={1}>1 Bar (4 Beats)</option>
                <option value={2}>2 Bars (8 Beats)</option>
              </select>
            </div>
          )}
          <ToggleSwitch
            label="Pitch Knob Fine Mode (Cents)"
            description="ON: 0.1 semitone fine steps • OFF: 1 semitone steps"
            checked={settings.pitchKnobMode === 'cents'}
            onChange={(v) => onUpdateSettings({ pitchKnobMode: v ? 'cents' : 'semitones' })}
          />
          <ToggleSwitch
            label="Import Audio Auto-Normalize"
            description="Normalize imported WAV & Video audio peaks automatically"
            checked={settings.importAutoNormalize}
            onChange={(v) => onUpdateSettings({ importAutoNormalize: v })}
          />
          <ToggleSwitch
            label="Exclusive Loop Mode"
            description="Looping pad stops automatically when another pad is selected/played"
            checked={settings.exclusiveLoopMode}
            onChange={(v) => onUpdateSettings({ exclusiveLoopMode: v })}
          />
        </div>

        {/* Audio Settings */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#f59e0b', letterSpacing: 0.6 }}>
            AUDIO ENGINE SETTINGS
          </div>

          <ToggleSwitch
            label="Pocket Operator Sync Out"
            description="Emit 2 PPQN click sync pulse on Left audio output"
            checked={settings.pocketOperatorSyncOut}
            onChange={(v) => onUpdateSettings({ pocketOperatorSyncOut: v })}
          />

          <ToggleSwitch
            label="Metronome Enabled"
            description="Audible tempo click synced to BPM"
            checked={settings.metronomeEnabled}
            onChange={(v) => onUpdateSettings({ metronomeEnabled: v })}
          />

          <div className="switch-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>Metronome Volume</span>
              <span style={{ fontWeight: 700, color: '#06b6d4' }}>
                {Math.round(settings.metronomeVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.metronomeVolume}
              onChange={(e) => onUpdateSettings({ metronomeVolume: Number(e.target.value) })}
            />
          </div>

          <ToggleSwitch
            label="Stereo Input Monitoring"
            description="Route live stereo mic/line input through master limiter"
            checked={settings.stereoInput}
            onChange={(v) => onUpdateSettings({ stereoInput: v })}
          />
          <ToggleSwitch
            label="Use OpenSL (Low-Latency Audio)"
            description="Interactive low-latency audio buffer on Android / Desktop"
            checked={settings.useOpenSL}
            onChange={(v) => onUpdateSettings({ useOpenSL: v })}
          />
          <ToggleSwitch
            label="Input / Output Sync"
            description="Apply latency compensation between input and playback"
            checked={settings.ioSyncEnabled}
            onChange={(v) => onUpdateSettings({ ioSyncEnabled: v })}
          />
          {settings.ioSyncEnabled && (
            <div className="switch-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ fontWeight: 600 }}>I/O Sync Offset</span>
                <span style={{ fontWeight: 700 }}>{settings.ioSyncLatencyMs} ms</span>
              </div>
              <input
                type="range"
                min={-100}
                max={100}
                step={1}
                value={settings.ioSyncLatencyMs}
                onChange={(e) => onUpdateSettings({ ioSyncLatencyMs: Number(e.target.value) })}
              />
            </div>
          )}
          <ToggleSwitch
            label="Auto Trim Imported Samples"
            description="Strip leading & trailing silence automatically on import"
            checked={settings.autoTrim}
            onChange={(v) => onUpdateSettings({ autoTrim: v })}
          />
        </div>

        {/* MIDI Settings */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#10b981', letterSpacing: 0.6 }}>
            MIDI & BLUETOOTH MIDI SETTINGS
          </div>

          <ToggleSwitch
            label="Bluetooth MIDI"
            description="Enable BLE MIDI discovery & wireless octapad input"
            checked={settings.bluetoothMidiEnabled}
            onChange={(v) => onUpdateSettings({ bluetoothMidiEnabled: v })}
          />

          {settings.bluetoothMidiEnabled && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={handleBleConnect} style={{ flex: 1 }}>
                <Bluetooth size={14} /> Connect Bluetooth MIDI
              </button>
              <button type="button" className="btn" onClick={onRefreshMidi} title="Rescan USB & BLE MIDI ports">
                <RefreshCw size={14} /> Rescan
              </button>
            </div>
          )}
          {bleStatus && <span style={{ fontSize: 11, color: '#38bdf8' }}>{bleStatus}</span>}

          <div className="switch-row">
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>MIDI Channel</span>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>Omni listens to all 16 channels</span>
            </div>
            <select
              className="input-dark"
              value={settings.midiChannel}
              onChange={(e) => onUpdateSettings({ midiChannel: Number(e.target.value) })}
            >
              <option value={0}>Omni (All)</option>
              {Array.from({ length: 16 }, (_, i) => i + 1).map((ch) => (
                <option key={ch} value={ch}>
                  Channel {ch}
                </option>
              ))}
            </select>
          </div>

          <ToggleSwitch
            label="Use Built-In MIDI Mapping"
            description="Standard octapad notes: 31–38 (8 pads) / 31–42 (12 pads)"
            checked={settings.useBuiltInMidiMapping}
            onChange={(v) => onUpdateSettings({ useBuiltInMidiMapping: v })}
          />
          <ToggleSwitch
            label="MIDI Can Select Pads"
            description="Hardware MIDI hit automatically selects that pad for instant knobs/EQ"
            checked={settings.midiCanSelectPads}
            onChange={(v) => onUpdateSettings({ midiCanSelectPads: v })}
          />
          <ToggleSwitch
            label="MIDI Can Record Pads"
            description="Capture incoming MIDI triggers during performance recording"
            checked={settings.midiCanRecordPads}
            onChange={(v) => onUpdateSettings({ midiCanRecordPads: v })}
          />
          <ToggleSwitch
            label="MIDI Snap to Scale"
            description="Quantize pad pitch knobs to musical scale intervals"
            checked={settings.midiSnapToScale}
            onChange={(v) => onUpdateSettings({ midiSnapToScale: v })}
          />

          {settings.midiSnapToScale && (
            <div className="switch-row">
              <select
                className="input-dark"
                value={settings.scaleRoot}
                onChange={(e) => onUpdateSettings({ scaleRoot: Number(e.target.value) })}
              >
                {NOTE_NAMES.map((n, i) => (
                  <option key={n} value={i}>
                    Root: {n}
                  </option>
                ))}
              </select>
              <select
                className="input-dark"
                value={settings.scaleType}
                onChange={(e) => onUpdateSettings({ scaleType: e.target.value as ScaleType })}
              >
                <option value="chromatic">Chromatic</option>
                <option value="major">Major (Bilawal)</option>
                <option value="minor">Natural Minor</option>
                <option value="pentatonic_major">Major Pentatonic</option>
                <option value="pentatonic_minor">Minor Pentatonic</option>
                <option value="bhairav">Raga Bhairav</option>
                <option value="yaman">Raga Yaman</option>
              </select>
            </div>
          )}

          <ToggleSwitch
            label="MIDI Clock Mode"
            description="Sync tempo with external MIDI gear or send MIDI clock"
            checked={settings.midiClockEnabled}
            onChange={(v) => onUpdateSettings({ midiClockEnabled: v })}
          />
          {settings.midiClockEnabled && (
            <div className="switch-row">
              <span style={{ fontSize: 12, fontWeight: 600 }}>Clock Direction</span>
              <select
                className="input-dark"
                value={settings.midiClockMode}
                onChange={(e) => onUpdateSettings({ midiClockMode: e.target.value as MidiClockMode })}
              >
                <option value="internal">Internal Master</option>
                <option value="external">External Slave (Follow MIDI)</option>
                <option value="send">Send MIDI Clock Out</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Connected MIDI Devices & Live MIDI Monitor */}
      <div className="editor-grid">
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#e2e8f0' }}>
            CONNECTED MIDI DEVICES ({midiDevices.length})
          </div>
          {midiDevices.length === 0 ? (
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              No hardware MIDI device detected yet. Connect a USB OTG / USB MIDI octapad or pair
              Bluetooth MIDI above.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {midiDevices.map((dev) => (
                <div key={dev.id} className="switch-row">
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{dev.name}</div>
                    <div style={{ fontSize: 10, color: '#94a3b8' }}>
                      {dev.manufacturer} • {dev.transport.toUpperCase()}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      color: dev.state === 'connected' ? '#34d399' : '#f43f5e',
                    }}
                  >
                    {dev.state.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 6 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', marginBottom: 6 }}>
              TEST OCTAPAD MIDI NOTES (31–42)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {Array.from({ length: 12 }, (_, i) => 31 + i).map((note) => (
                <button
                  key={note}
                  type="button"
                  className="btn"
                  style={{ padding: '5px 8px', fontSize: 11 }}
                  onPointerDown={() => onSimulateMidiNote(note)}
                >
                  <Send size={10} /> N{note}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#e2e8f0' }}>
            LIVE MIDI ACTIVITY MONITOR
          </div>
          <div
            style={{
              background: '#080b12',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              padding: 8,
              height: 170,
              overflowY: 'auto',
              fontFamily: 'monospace',
              fontSize: 11,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            {midiLogs.length === 0 ? (
              <span style={{ color: '#64748b' }}>Waiting for incoming MIDI events...</span>
            ) : (
              midiLogs.map((log) => (
                <div key={log.id} style={{ color: log.mappedPadIndex !== undefined ? '#34d399' : '#94a3b8' }}>
                  [{new Date(log.timestamp).toLocaleTimeString()}] {log.source} | Ch{log.channel} |{' '}
                  {log.detail}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
