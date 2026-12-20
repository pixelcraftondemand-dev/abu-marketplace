import React from 'react';

/**
 * Bagi, the ABU assistant: a smiling green shopping bag. Drawn here so it is crisp at any
 * size and costs no download. Decorative: whatever shows it also names the assistant.
 */
export const BagiMascot: React.FC<{ size?: number; className?: string; cheeks?: boolean }> = ({
  size = 32,
  className = '',
  cheeks = true,
}) => (
  <svg
    width={size}
    height={Math.round(size * 1.1)}
    viewBox="0 0 200 220"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    <path d="M70 70 C70 30 130 30 130 70" fill="none" stroke="#8DF7C1" strokeWidth="13" strokeLinecap="round" />
    <rect x="30" y="66" width="140" height="138" rx="26" fill="#00875A" />
    <rect x="30" y="66" width="140" height="26" rx="13" fill="#00A36C" />
    <g className="bagi-eyes">
      <circle cx="76" cy="132" r="15" fill="#FFFFFF" />
      <circle cx="124" cy="132" r="15" fill="#FFFFFF" />
      <circle cx="79" cy="135" r="7" fill="#002541" />
      <circle cx="127" cy="135" r="7" fill="#002541" />
      <circle cx="82" cy="131" r="2.5" fill="#FFFFFF" />
      <circle cx="130" cy="131" r="2.5" fill="#FFFFFF" />
    </g>
    <path d="M84 166 Q100 180 116 166" fill="none" stroke="#002541" strokeWidth="6" strokeLinecap="round" />
    {cheeks && (
      <>
        <circle cx="58" cy="160" r="9" fill="#F28C28" opacity="0.55" />
        <circle cx="142" cy="160" r="9" fill="#F28C28" opacity="0.55" />
      </>
    )}
  </svg>
);
