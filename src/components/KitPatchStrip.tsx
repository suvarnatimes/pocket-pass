import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Copy, Layers, Plus } from 'lucide-react';
import { KitConfig, PAD_MAPS, PadMapId } from '../types/studio';

interface KitPatchStripProps {
  kits: KitConfig[];
  activeKitIndex: number;
  onSelectKit: (index: number) => void;
  onStepKit: (delta: number) => void;
  onCreateKit: () => void;
  onSelectPatch: (patchIndex: number) => void;
  onDuplicatePatch: () => void;
  currentMap: PadMapId;
  onChangeMap: (mapId: PadMapId) => void;
}

export const KitPatchStrip: React.FC<KitPatchStripProps> = ({
  kits,
  activeKitIndex,
  onSelectKit,
  onStepKit,
  onCreateKit,
  onSelectPatch,
  onDuplicatePatch,
  currentMap,
  onChangeMap,
}) => {
  const activeKit = kits[activeKitIndex];
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      swipeStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStart.current || e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - swipeStart.current.x;
    const dy = e.changedTouches[0].clientY - swipeStart.current.y;
    swipeStart.current = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      onStepKit(dx < 0 ? 1 : -1);
    }
  };

  return (
    <section
      className="kit-strip"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Row 1: Fast Kit Stepper + Pad Map Switcher */}
      <div className="kit-row" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn"
            onPointerDown={(e) => {
              e.preventDefault();
              onStepKit(-1);
            }}
            title="Previous Kit (Left Arrow or Swipe Right)"
            style={{ padding: '6px 10px' }}
          >
            <ChevronLeft size={16} />
          </button>
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              color: '#94a3b8',
              letterSpacing: 0.6,
              padding: '0 2px',
            }}
          >
            KITS ({kits.length})
          </span>
          <button
            type="button"
            className="btn"
            onPointerDown={(e) => {
              e.preventDefault();
              onStepKit(1);
            }}
            title="Next Kit (Right Arrow or Swipe Left)"
            style={{ padding: '6px 10px' }}
          >
            <ChevronRight size={16} />
          </button>
          <button type="button" className="btn" onClick={onCreateKit} style={{ padding: '6px 9px' }}>
            <Plus size={13} /> New Kit
          </button>
        </div>

        {/* Map Selector (8-Pad / 12-Pad / 16-Pad) */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            background: '#0b0e16',
            border: '1px solid var(--border-subtle)',
            borderRadius: 8,
            padding: 3,
          }}
        >
          <Layers size={13} color="#94a3b8" style={{ margin: '0 4px' }} />
          {(Object.keys(PAD_MAPS) as PadMapId[]).map((mapId) => {
            const def = PAD_MAPS[mapId];
            const active = currentMap === mapId;
            return (
              <button
                key={mapId}
                type="button"
                onClick={() => onChangeMap(mapId)}
                style={{
                  border: 'none',
                  borderRadius: 6,
                  padding: '4px 8px',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: active ? '#06b6d4' : 'transparent',
                  color: active ? '#041219' : '#94a3b8',
                }}
                title={def.description}
              >
                {def.shortName}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Equal-Sized Instant-Tap Kit Boxes for Fast Live Switching */}
      <div className="kit-boxes-grid">
        {kits.map((kit, idx) => {
          const active = idx === activeKitIndex;
          return (
            <button
              key={kit.id}
              type="button"
              className={`kit-box ${active ? 'active' : ''}`}
              style={{ '--chip-accent': kit.accentColor } as React.CSSProperties}
              onPointerDown={(e) => {
                e.preventDefault();
                onSelectKit(idx);
              }}
              title={`Switch immediately to ${kit.name}`}
            >
              <div className="kit-box-led" />
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  fontSize: 10,
                  fontWeight: 800,
                  color: active ? kit.accentColor : '#64748b',
                }}
              >
                <span>KIT {idx + 1}</span>
                <span>{active ? 'LIVE' : ''}</span>
              </div>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: active ? '#ffffff' : '#cbd5e1',
                  width: '100%',
                  textAlign: 'left',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {kit.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Row 3: 8 Quick Patches per Kit (Uniform Compact Boxes) */}
      <div className="kit-row" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 800, color: '#f59e0b', letterSpacing: 0.6 }}>
            PATCHES
          </span>
          <div className="patch-bank">
            {activeKit?.patches.map((patch, idx) => (
              <button
                key={patch.id}
                type="button"
                className={`patch-btn ${idx === activeKit.activePatchIndex ? 'active' : ''}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  onSelectPatch(idx);
                }}
                title={patch.name}
              >
                P{idx + 1}
              </button>
            ))}
          </div>
          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>
            {activeKit?.patches[activeKit.activePatchIndex]?.name}
          </span>
        </div>

        <button
          type="button"
          className="btn"
          style={{ padding: '4px 9px', fontSize: 11 }}
          onClick={onDuplicatePatch}
          title="Clone current patch settings into next slot"
        >
          <Copy size={12} /> Clone Patch
        </button>
      </div>
    </section>
  );
};
