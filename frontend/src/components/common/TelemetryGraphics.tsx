import React from 'react';

interface AvailabilityRingProps {
  percent: number | null | undefined;
  size?: number;
}

/** Crisp SVG radial gauge showing live SLA availability fill */
export const AvailabilityRingSvg: React.FC<AvailabilityRingProps> = ({ percent, size = 42 }) => {
  const strokeWidth = 4;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = typeof percent === 'number' && !isNaN(percent) ? Math.max(0, Math.min(100, percent)) : 0;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    percent === null || percent === undefined
      ? 'var(--cp-text-muted)'
      : clamped >= 99
      ? 'var(--cp-status-up)'
      : clamped >= 95
      ? 'var(--cp-status-degraded)'
      : 'var(--cp-status-down)';

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="var(--cp-border-subtle)"
        strokeWidth={strokeWidth}
      />
      {typeof percent === 'number' && !isNaN(percent) && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 400ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      )}
    </svg>
  );
};

/** Clean geometric radar-shield vector illustration for nominal / empty states */
export const RadarNominalGraphic: React.FC<{ size?: number; tone?: 'up' | 'neutral' }> = ({
  size = 64,
  tone = 'up',
}) => {
  const stroke = tone === 'up' ? 'var(--cp-status-up)' : 'var(--cp-text-muted)';
  const subtle = tone === 'up' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(133, 133, 133, 0.14)';

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="28" stroke={subtle} strokeWidth="1.25" strokeDasharray="3 4" />
      <circle cx="32" cy="32" r="20" stroke={subtle} strokeWidth="1.25" />
      <circle cx="32" cy="32" r="12" fill={subtle} />
      <path
        d="M32 18L42 22.5V30.5C42 36.8 37.7 42.5 32 44.5C26.3 42.5 22 36.8 22 30.5V22.5L32 18Z"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M27.8 31.2L30.8 34.2L36.5 28.5"
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/** Architectural vector node-topology graphic for empty registries & telemetry wait states */
export const FleetTopologyGraphic: React.FC<{ size?: number }> = ({ size = 72 }) => (
  <svg width={size} height={size} viewBox="0 0 72 72" fill="none" aria-hidden="true">
    <circle cx="36" cy="36" r="30" stroke="var(--cp-border-subtle)" strokeWidth="1.2" strokeDasharray="3 4" />
    <circle cx="36" cy="36" r="19" stroke="var(--cp-border-subtle)" strokeWidth="1.2" />
    <path
      d="M22 25L36 36L52 24M36 36V53"
      stroke="var(--cp-border-strong)"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    <circle cx="22" cy="25" r="4.5" fill="var(--cp-bg-surface-elevated)" stroke="var(--cp-status-up)" strokeWidth="1.5" />
    <circle cx="52" cy="24" r="4.5" fill="var(--cp-bg-surface-elevated)" stroke="var(--cp-text-muted)" strokeWidth="1.5" />
    <circle cx="36" cy="53" r="4.5" fill="var(--cp-bg-surface-elevated)" stroke="var(--cp-text-muted)" strokeWidth="1.5" />
    <circle cx="36" cy="36" r="7" fill="var(--cp-bg-surface-elevated)" stroke="var(--cp-status-up)" strokeWidth="1.75" />
    <circle cx="36" cy="36" r="2.5" fill="var(--cp-status-up)" />
  </svg>
);
