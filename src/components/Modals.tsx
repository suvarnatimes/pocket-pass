import React, { useRef, useState } from 'react';
import { Download, FolderOpen, Plus, Save, Trash2, Upload, X } from 'lucide-react';
import { KitConfig, PadConfig, ProjectData, RecordedTake } from '../types/studio';

interface ProjectModalProps {
  isOpen: boolean;
  currentProject: ProjectData;
  savedProjects: ProjectData[];
  onClose: () => void;
  onSaveCurrent: () => void;
  onSaveAs: (newName: string) => void;
  onLoadProject: (proj: ProjectData) => void;
  onDeleteProject: (projId: string) => void;
  onCreateNewProject: (name: string) => void;
  onExportBundle: () => void;
  onImportBundle: (file: File) => void;
  onRenameKit: (kitIndex: number, name: string) => void;
  onDeleteKit: (kitIndex: number) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  isOpen,
  currentProject,
  savedProjects,
  onClose,
  onSaveCurrent,
  onSaveAs,
  onLoadProject,
  onDeleteProject,
  onCreateNewProject,
  onExportBundle,
  onImportBundle,
  onRenameKit,
  onDeleteKit,
}) => {
  const [saveAsName, setSaveAsName] = useState(`${currentProject.name} Copy`);
  const [newProjName, setNewProjName] = useState('New Stage Project');
  const bundleInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Project, Save / Save As & Kit Manager</h3>
          <button type="button" className="btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* Save / Save As / Bundle Export */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={onSaveCurrent}>
              <Save size={14} /> Save "{currentProject.name}"
            </button>
            <button type="button" className="btn" onClick={onExportBundle}>
              <Download size={14} /> Export Project Bundle (.json)
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => bundleInputRef.current?.click()}
            >
              <Upload size={14} /> Import Bundle
            </button>
            <input
              ref={bundleInputRef}
              type="file"
              accept="*/*"
              style={{ position: 'fixed', left: '-9999px', width: 1, height: 1, opacity: 0 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportBundle(file);
                e.target.value = '';
              }}
            />
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="input-dark"
              style={{ flex: 1 }}
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder="Save As Project Name..."
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (saveAsName.trim()) onSaveAs(saveAsName.trim());
              }}
            >
              Save As
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="input-dark"
              style={{ flex: 1 }}
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              placeholder="New Project Name..."
            />
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (newProjName.trim()) onCreateNewProject(newProjName.trim());
              }}
            >
              <Plus size={14} /> New Project
            </button>
          </div>
        </div>

        {/* Saved Projects List */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: '#94a3b8', marginBottom: 6 }}>
            SAVED PROJECTS LIBRARY ({savedProjects.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 190, overflowY: 'auto' }}>
            {savedProjects.map((p) => (
              <div key={p.id} className="switch-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {p.name} {p.id === currentProject.id ? '• (Active)' : ''}
                  </div>
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>
                    {p.kits.length} Kits • Updated {new Date(p.updatedAt).toLocaleString()}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      onLoadProject(p);
                      onClose();
                    }}
                  >
                    <FolderOpen size={13} /> Load
                  </button>
                  {savedProjects.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => onDeleteProject(p.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Kits in Current Project */}
        <div>
          <div style={{ fontSize: 11, fontWeight: 800, color: '#94a3b8', marginBottom: 6 }}>
            KITS IN CURRENT PROJECT ({currentProject.kits.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
            {currentProject.kits.map((kit: KitConfig, idx: number) => (
              <div key={kit.id} className="switch-row">
                <input
                  type="text"
                  className="input-dark"
                  value={kit.name}
                  onChange={(e) => onRenameKit(idx, e.target.value)}
                  style={{ flex: 1 }}
                />
                <span style={{ fontSize: 11, color: '#94a3b8' }}>{kit.patches.length} patches</span>
                {currentProject.kits.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => onDeleteKit(idx)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

interface RecordingsModalProps {
  isOpen: boolean;
  recordings: RecordedTake[];
  pads: PadConfig[];
  onClose: () => void;
  onAssignTakeToPad: (take: RecordedTake, padIndex: number) => void;
  onDeleteTake: (takeId: string) => void;
}

export const RecordingsModal: React.FC<RecordingsModalProps> = ({
  isOpen,
  recordings,
  pads,
  onClose,
  onAssignTakeToPad,
  onDeleteTake,
}) => {
  const [targetPad, setTargetPad] = useState(0);
  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Live Recordings & Sample Loop Export</h3>
          <button type="button" className="btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="switch-row">
          <span style={{ fontSize: 12, fontWeight: 600 }}>Target Pad for Loop Assignment:</span>
          <select
            className="input-dark"
            value={targetPad}
            onChange={(e) => setTargetPad(Number(e.target.value))}
          >
            {pads.map((p, i) => (
              <option key={p.id} value={i}>
                Pad {i + 1}: {p.name}
              </option>
            ))}
          </select>
        </div>

        {recordings.length === 0 ? (
          <div style={{ fontSize: 13, color: '#94a3b8', padding: '16px 0', textAlign: 'center' }}>
            No recordings yet. Press Record in the top bar and play your octapad!
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {recordings.map((take) => (
              <div
                key={take.id}
                style={{
                  background: '#0d121c',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 10,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{take.name}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>
                      {take.durationSec.toFixed(2)}s • {take.midiEvents.length} MIDI hits captured
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => onDeleteTake(take.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <audio controls src={take.wavUrl} style={{ width: '100%', height: 34 }} />

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a
                    href={take.wavUrl}
                    download={`${take.name.replace(/\s+/g, '_')}.wav`}
                    className="btn btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    <Download size={13} /> Export WAV Loop
                  </a>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      onAssignTakeToPad(take, targetPad);
                      onClose();
                    }}
                  >
                    Assign to Pad {targetPad + 1} (Loop Mode)
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
