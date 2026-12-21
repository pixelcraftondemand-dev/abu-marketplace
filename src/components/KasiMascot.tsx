import React from 'react';

/**
 * Kasi, the ABU assistant: a yellow weaver bird, a familiar sight across Sierra Leone,
 * carrying a small green parcel. Drawn here so it is crisp at any size and costs no
 * download. Decorative: whatever shows it also names the assistant.
 */
export const KasiMascot: React.FC<{ size?: number; className?: string; parcel?: boolean }> = ({
  size = 32,
  className = '',
  parcel = true,
}) =>
  parcel ? (
    <svg width={size} height={size} viewBox="0 0 220 220" aria-hidden="true" focusable="false" className={className}>
      <path d="M60 150 L30 178 L62 168 Z" fill="#E0A800" />
      <ellipse cx="108" cy="128" rx="66" ry="54" fill="#FFC928" />
      <path d="M70 120 Q104 96 140 132 Q110 150 74 140 Z" fill="#E0A800" />
      <circle cx="146" cy="82" r="38" fill="#FFC928" />
      <path d="M126 66 Q146 50 170 68 Q160 92 132 92 Z" fill="#1A1A1A" />
      <path d="M180 84 L204 92 L180 100 Z" fill="#F28C28" />
      <circle cx="158" cy="78" r="9" fill="#FFFFFF" />
      <circle cx="160" cy="79" r="5" fill="#002541" />
      <rect x="88" y="160" width="40" height="34" rx="6" fill="#00875A" />
      <path d="M108 160 L108 194 M88 176 L128 176" stroke="#8DF7C1" strokeWidth="4" />
      <path d="M98 178 L92 200 M118 178 L124 200" stroke="#F28C28" strokeWidth="5" strokeLinecap="round" />
    </svg>
  ) : (
    // Just the head: clearer on the small round button.
    <svg width={size} height={size} viewBox="96 40 116 116" aria-hidden="true" focusable="false" className={className}>
      <circle cx="146" cy="88" r="44" fill="#FFC928" />
      <path d="M122 70 Q146 50 174 72 Q162 98 128 98 Z" fill="#1A1A1A" />
      <path d="M186 90 L208 98 L186 106 Z" fill="#F28C28" />
      <circle cx="158" cy="84" r="9" fill="#FFFFFF" />
      <circle cx="160" cy="85" r="5" fill="#002541" />
    </svg>
  );
