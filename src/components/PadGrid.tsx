import React, { useRef } from 'react';
import { SlidersHorizontal, VolumeX } from 'lucide-react';
import { PadConfig, PadMapId, PAD_MAPS } from '../types/studio';

interface PadGridProps {
  pads: PadConfig[];
  padMap: PadMapId;
  selectedPadIndex: number;
  hitTimestamps: Record<number, number>;
  loopingPadIndices: Set<number>;
  onTriggerPad: (padIndex: number, velocity: number) => void;
  onReleasePad: (padIndex: number) => void;
  onSelectPad: (padIndex: number) => void;
  onOpenPadEditor: (padIndex: number) => void;
  onStepKit: (delta: number) => void;
}

const KEY_HINTS = ['1', '2', '3', '4', '5', '6', '7', '8', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F'];

export const PadGrid: React.FC<PadGridProps> = ({
  pads,
  padMap,
  selectedPadIndex,
  hitTimestamps,
  loopingPadIndices,
  onTriggerPad,
  onReleasePad,
  onSelectPad,
  onOpenPadEditor,
  onStepKit,
}) => {
  const def = PAD_MAPS[padMap];
  const now = Date.now();
  const gestureRef = useRef<{ x: number; y: number } | null>(null);

  return (
    <div className="pad-grid-wrap">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: 0.6, color: '#e2e8f0' }}>
            {def.name.toUpperCase()}
          </span>
          <span className="pad-badge">
            MIDI {def.baseMidiNote}–{def.baseMidiNote + def.padCount - 1}
          </span>
        </div>

        {/* Fast gesture swipe bar for live kit switching on mobile/touchscreen */}
        <div
          onTouchStart={(e) => {
            if (e.touches.length === 1) {
              gestureRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }
          }}
          onTouchEnd={(e) => {
            if (!gestureRef.current || e.changedTouches.length === 0) return;
            const dx = e.changedTouches[0].clientX - gestureRef.current.x;
            gestureRef.current = null;
            if (Math.abs(dx) > 40) onStepKit(dx < 0 ? 1 : -1);
          }}
          style={{
            fontSize: 11,
            color: '#94a3b8',
            background: '#0b0f18',
            border: '1px dashed var(--border-subtle)',
            borderRadius: 999,
            padding: '4px 12px',
          }}
        >
          Swipe Kit Bar or ← / → keys for fast kit change • Keys 1–8 / Q–F
        </div>
      </div>

      <div className="pad-grid">
        {pads.slice(0, def.padCount).map((pad, idx) => {
          const isSelected = idx === selectedPadIndex;
          const isHit = now - (hitTimestamps[idx] ?? 0) < 130;
          const isLooping = loopingPadIndices.has(idx);

          return (
            <div
              key={pad.id}
              role="button"
              tabIndex={0}
              className={`octapad-cell ${isSelected ? 'selected' : ''} ${isHit ? 'hit' : ''} ${
                isLooping ? 'looping' : ''
              }`}
              style={{ '--pad-color': pad.color } as React.CSSProperties}
              onPointerDown={(e) => {
                // Ignore clicks on the tiny Edit button
                if ((e.target as HTMLElement).closest('[data-pad-edit="true"]')) return;
                e.preventDefault();
                // Velocity based on vertical hit position on the pad (center/bottom = punchier, or high baseline 0.82..1.0)
                const rect = e.currentTarget.getBoundingClientRect();
                const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
                const vel = Number((0.78 + relY * 0.22).toFixed(2));
                onSelectPad(idx);
                onTriggerPad(idx, vel);
              }}
              onPointerUp={() => onReleasePad(idx)}
              onPointerCancel={() => onReleasePad(idx)}
            >
              <div className="pad-led-bar" />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <span className="pad-badge" style={{ color: '#e2e8f0' }}>
                  P{idx + 1} • N{pad.midiNote}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {pad.mute && <VolumeX size={13} color="#f43f5e" />}
                  <span
                    className="pad-badge"
                    style={{
                      color:
                        pad.playbackMode === 'loop'
                          ? '#34d399'
                          : pad.playbackMode === 'reverse'
                            ? '#fbbf24'
                            : '#94a3b8',
                    }}
                  >
                    {pad.playbackMode === 'one-shot'
                      ? '1SHOT'
                      : pad.playbackMode === 'reverse'
                        ? 'REV'
                        : isLooping
                          ? 'LOOPING'
                          : 'LOOP'}
                  </span>
                  <button
                    type="button"
                    data-pad-edit="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPad(idx);
                      onOpenPadEditor(idx);
                    }}
                    title="Edit Pad Sound, EQ, & Import WAV/Video"
                    style={{
                      background: 'rgba(15, 23, 42, 0.8)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 5,
                      color: '#cbd5e1',
                      padding: 3,
                      cursor: 'pointer',
                      display: 'inline-flex',
                    }}
                  >
                    <SlidersHorizontal size={12} />
                  </button>
                </div>
              </div>

              <div style={{ margin: '8px 0 4px' }}>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 800,
                    color: '#f8fafc',
                    lineHeight: 1.15,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {pad.name}
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: '#94a3b8',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    marginTop: 2,
                  }}
                >
                  {pad.sampleName}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 10,
                  color: '#94a3b8',
                  fontWeight: 600,
                }}
              >
                <span>VOL {Math.round(pad.volume * 100)}%</span>
                <span>
                  {pad.pitch !== 0 ? `${pad.pitch > 0 ? '+' : ''}${pad.pitch}st` : '0st'}
                </span>
                <span>KEY {KEY_HINTS[idx] ?? '-'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
