import React from 'react';

interface ToggleSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  label,
  description,
  checked,
  onChange,
}) => {
  return (
    <div className="switch-row">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0' }}>{label}</span>
        {description && (
          <span style={{ fontSize: 11, color: '#94a3b8' }}>{description}</span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`switch-btn ${checked ? 'on' : ''}`}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  );
};
