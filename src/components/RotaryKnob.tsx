import React, { useRef } from 'react';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  color?: string;
  displayValue?: string;
  size?: number;
  onChange: (val: number) => void;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  color = '#06b6d4',
  displayValue,
  size = 58,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const clamped = Math.max(min, Math.min(max, value));
  const norm = (clamped - min) / (max - min || 1);
  const angle = -135 + norm * 270;

  const snapStep = (v: number) => {
    const next = Math.round(v / step) * step;
    return Math.max(min, Math.min(max, Number(next.toFixed(4))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: clamped };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    const range = max - min;
    const delta = (dy / 140) * range;
    onChange(snapStep(dragRef.current.startVal + delta));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleDoubleClick = () => {
    if (defaultValue !== undefined) onChange(defaultValue);
  };

  const r = size / 2 - 6;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const arcSpan = circumference * (270 / 360);
  const dashOffset = arcSpan * (1 - norm);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        title="Drag up/down to adjust, double-click to reset"
        style={{
          width: size,
          height: size,
          cursor: 'ns-resize',
          touchAction: 'none',
          position: 'relative',
        }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#243047"
            strokeWidth={4.5}
            strokeDasharray={`${arcSpan} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={4.5}
            strokeDasharray={`${arcSpan} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          <circle cx={cx} cy={cy} r={r - 6} fill="#182032" stroke="#2d3b55" strokeWidth={1.5} />
          <g transform={`rotate(${angle} ${cx} ${cy})`}>
            <line
              x1={cx}
              y1={cy - 4}
              x2={cx}
              y2={cy - r + 7}
              stroke="#f8fafc"
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>
      <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', letterSpacing: 0.4 }}>
        {label}
      </span>
      <span style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0' }}>
        {displayValue ?? clamped.toFixed(2)}
      </span>
    </div>
  );
};
