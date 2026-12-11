import React, { useEffect, useState } from 'react';
import { RotateCcw, Volume2 } from 'lucide-react';
import { dspEngine } from '../audio/dspEngine';
import { PadConfig } from '../types/studio';
import { RotaryKnob } from './RotaryKnob';
import { ToggleSwitch } from './ToggleSwitch';

interface MixerViewProps {
  pads: PadConfig[];
  masterVolume: number;
  mixerEnabled: boolean;
  onUpdateMasterVolume: (vol: number) => void;
  onToggleMixerEnabled: () => void;
  onUpdatePadAt: (padIndex: number, partial: Partial<PadConfig>) => void;
  onResetPadEQ: (padIndex: number) => void;
  onTriggerPad: (padIndex: number) => void;
}

export const MixerView: React.FC<MixerViewProps> = ({
  pads,
  masterVolume,
  mixerEnabled,
  onUpdateMasterVolume,
  onToggleMixerEnabled,
  onUpdatePadAt,
  onResetPadEQ,
  onTriggerPad,
}) => {
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [masterLevel, setMasterLevel] = useState(0);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const next: Record<string, number> = {};
      for (const p of pads) {
        next[p.id] = dspEngine.getPadMeterLevel(p.id);
      }
      setLevels(next);
      setMasterLevel(dspEngine.getMasterMeterLevel());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pads]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        className="panel-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#06b6d4' }}>
            LIVE MULTI-CHANNEL MIXER & MASTER BUS
          </div>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>
            Real-time per-pad faders, stereo pan, EQ bypass, mute/solo, and anti-clipping limiter
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <ToggleSwitch
            label="Mixer Engine"
            checked={mixerEnabled}
            onChange={onToggleMixerEnabled}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Volume2 size={16} color="#06b6d4" />
            <input
              type="range"
              min={0}
              max={1.4}
              step={0.01}
              value={masterVolume}
              onChange={(e) => onUpdateMasterVolume(Number(e.target.value))}
            />
            <span style={{ fontSize: 12, fontWeight: 700, minWidth: 44 }}>
              {Math.round(masterVolume * 100)}%
            </span>
          </div>
          <div
            style={{
              width: 90,
              height: 12,
              background: '#090c14',
              borderRadius: 999,
              overflow: 'hidden',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, masterLevel * 100)}%`,
                background:
                  masterLevel > 0.85
                    ? '#f43f5e'
                    : masterLevel > 0.6
                      ? '#f59e0b'
                      : '#10b981',
                transition: 'width 0.05s linear',
              }}
            />
          </div>
        </div>
      </div>

      <div className="mixer-grid">
        {pads.map((pad, idx) => {
          const lvl = levels[pad.id] ?? 0;
          return (
            <div key={pad.id} className="mixer-strip">
              <button
                type="button"
                className="btn"
                style={{
                  width: '100%',
                  padding: '5px 4px',
                  fontSize: 11,
                  borderColor: pad.color,
                }}
                onPointerDown={() => onTriggerPad(idx)}
              >
                P{idx + 1} • {pad.name.slice(0, 8)}
              </button>

              <RotaryKnob
                label="PAN"
                value={pad.pan}
                min={-1}
                max={1}
                step={0.05}
                defaultValue={0}
                color="#10b981"
                size={42}
                displayValue={
                  Math.abs(pad.pan) < 0.04
                    ? 'C'
                    : pad.pan < 0
                      ? `L${Math.round(Math.abs(pad.pan) * 100)}`
                      : `R${Math.round(pad.pan * 100)}`
                }
                onChange={(v) => onUpdatePadAt(idx, { pan: v })}
              />

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.01}
                  value={pad.volume}
                  onChange={(e) => onUpdatePadAt(idx, { volume: Number(e.target.value) })}
                  className="vertical-slider"
                />
                {/* Vertical level meter */}
                <div
                  style={{
                    width: 8,
                    height: 140,
                    background: '#080b12',
                    borderRadius: 999,
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'flex-end',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: `${Math.min(100, lvl * 100)}%`,
                      background: lvl > 0.85 ? '#f43f5e' : pad.color,
                      transition: 'height 0.05s linear',
                    }}
                  />
                </div>
              </div>

              <span style={{ fontSize: 11, fontWeight: 700 }}>
                {Math.round(pad.volume * 100)}%
              </span>

              <div style={{ display: 'flex', gap: 4, width: '100%' }}>
                <button
                  type="button"
                  className={`btn ${pad.mute ? 'btn-danger' : ''}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: 11 }}
                  onClick={() => onUpdatePadAt(idx, { mute: !pad.mute })}
                >
                  M
                </button>
                <button
                  type="button"
                  className={`btn ${pad.solo ? 'btn-primary' : ''}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: 11 }}
                  onClick={() => onUpdatePadAt(idx, { solo: !pad.solo })}
                >
                  S
                </button>
              </div>

              <div style={{ display: 'flex', gap: 4, width: '100%' }}>
                <button
                  type="button"
                  className={`btn ${pad.eqEnabled ? 'btn-primary' : ''}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: 10 }}
                  onClick={() => onUpdatePadAt(idx, { eqEnabled: !pad.eqEnabled })}
                >
                  EQ
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 6px' }}
                  title="Reset Pad EQ"
                  onClick={() => onResetPadEQ(idx)}
                >
                  <RotateCcw size={11} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
