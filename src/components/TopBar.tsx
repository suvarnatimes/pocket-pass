import React from 'react';
import {
  Disc,
  FolderOpen,
  Grid,
  Play,
  Radio,
  Save,
  Settings,
  Sliders,
  Square,
  Waves,
} from 'lucide-react';
import { AppSettings } from '../types/studio';

export type ActiveTab = 'pads' | 'mixer' | 'editor' | 'settings';

interface TopBarProps {
  projectName: string;
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  settings: AppSettings;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  isRecording: boolean;
  holdToRecordActive: boolean;
  countInRemaining: number | null;
  onToggleRecord: () => void;
  onHoldRecordStart: () => void;
  onHoldRecordEnd: () => void;
  onStopAll: () => void;
  onSaveProject: () => void;
  onOpenProjectModal: () => void;
  onOpenRecordingsModal: () => void;
  recordingsCount: number;
  midiDeviceCount: number;
  midiPulse: boolean;
  beatStep: number;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  activeTab,
  onTabChange,
  settings,
  onUpdateSettings,
  isRecording,
  countInRemaining,
  onToggleRecord,
  onHoldRecordStart,
  onHoldRecordEnd,
  onStopAll,
  onSaveProject,
  onOpenProjectModal,
  onOpenRecordingsModal,
  recordingsCount,
  midiDeviceCount,
  midiPulse,
  beatStep,
}) => {
  return (
    <header className="topbar">
      <div className="brand-group">
        <img
          src="./icon.png"
          alt="PocketPass"
          style={{
            width: 36,
            height: 36,
            borderRadius: 9,
            objectFit: 'cover',
            boxShadow: '0 0 14px rgba(6, 182, 212, 0.35)',
          }}
        />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontWeight: 800, fontSize: 14, letterSpacing: 0.3 }}>PocketPass</span>
            <span
              style={{
                fontSize: 10,
                padding: '1px 6px',
                borderRadius: 999,
                background: midiPulse ? '#10b981' : midiDeviceCount > 0 ? 'rgba(16,185,129,0.2)' : 'rgba(148,163,184,0.12)',
                color: midiPulse ? '#052e16' : midiDeviceCount > 0 ? '#34d399' : '#94a3b8',
                fontWeight: 700,
                transition: 'all 0.08s ease',
              }}
            >
              MIDI {midiDeviceCount > 0 ? `(${midiDeviceCount})` : 'READY'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenProjectModal}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              color: '#94a3b8',
              fontSize: 11,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
            title="Open Project & Kit Manager"
          >
            <FolderOpen size={11} />
            <span>{projectName}</span>
          </button>
        </div>
      </div>

      <nav className="nav-tabs">
        <button
          type="button"
          className={`nav-tab ${activeTab === 'pads' ? 'active' : ''}`}
          onClick={() => onTabChange('pads')}
        >
          <Grid size={14} /> Pads
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'mixer' ? 'active' : ''}`}
          onClick={() => onTabChange('mixer')}
        >
          <Sliders size={14} /> Mixer
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'editor' ? 'active' : ''}`}
          onClick={() => onTabChange('editor')}
        >
          <Waves size={14} /> Sound & EQ
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => onTabChange('settings')}
        >
          <Settings size={14} /> Settings
        </button>
      </nav>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {/* BPM & Metronome */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            background: '#0b0e16',
            border: '1px solid var(--border-subtle)',
            borderRadius: 8,
            padding: '3px 6px',
          }}
        >
          <button
            type="button"
            className="btn"
            style={{
              padding: '3px 7px',
              background: settings.metronomeEnabled ? '#0891b2' : 'transparent',
              border: 'none',
            }}
            onClick={() => onUpdateSettings({ metronomeEnabled: !settings.metronomeEnabled })}
            title="Toggle Metronome"
          >
            <Radio size={13} />
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: settings.metronomeEnabled
                  ? beatStep === 0
                    ? '#fbbf24'
                    : '#34d399'
                  : '#475569',
              }}
            />
          </button>
          <input
            type="number"
            min={40}
            max={240}
            value={settings.bpm}
            onChange={(e) =>
              onUpdateSettings({ bpm: Math.max(40, Math.min(240, Number(e.target.value) || 120)) })
            }
            className="input-dark"
            style={{ width: 52, padding: '3px 5px', fontSize: 12, textAlign: 'center' }}
            title="Tempo BPM"
          />
          <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>BPM</span>
        </div>

        {/* Record */}
        {settings.defaultHoldToRecord ? (
          <button
            type="button"
            className={`btn ${isRecording ? 'btn-recording' : ''}`}
            onPointerDown={onHoldRecordStart}
            onPointerUp={onHoldRecordEnd}
            onPointerLeave={onHoldRecordEnd}
            title="Hold to Record Live Performance"
          >
            <Disc size={14} color={isRecording ? '#fff' : '#f43f5e'} />
            <span>
              {countInRemaining !== null
                ? `Count ${countInRemaining}`
                : isRecording
                  ? 'Recording...'
                  : 'Hold Rec'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            className={`btn ${isRecording ? 'btn-recording' : ''}`}
            onClick={onToggleRecord}
            title="Record Live Performance Audio & MIDI"
          >
            <Disc size={14} color={isRecording ? '#fff' : '#f43f5e'} />
            <span>
              {countInRemaining !== null
                ? `Count ${countInRemaining}`
                : isRecording
                  ? 'Stop Rec'
                  : 'Record'}
            </span>
          </button>
        )}

        <button
          type="button"
          className="btn"
          onClick={onOpenRecordingsModal}
          title="Recorded Takes & Sample Loop Export"
        >
          <Play size={13} />
          <span>Takes ({recordingsCount})</span>
        </button>

        <button type="button" className="btn btn-danger" onClick={onStopAll} title="Stop All Sounds & Loops (Space)">
          <Square size={13} />
          <span>Stop All</span>
        </button>

        <button type="button" className="btn btn-primary" onClick={onSaveProject} title="Quick Save Project">
          <Save size={13} />
          <span>Save</span>
        </button>

        <button type="button" className="btn" onClick={onOpenProjectModal} title="Save As / Load / Kits">
          <FolderOpen size={13} />
          <span>Load / Save As</span>
        </button>
      </div>
    </header>
  );
};
