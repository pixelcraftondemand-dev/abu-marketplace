import React from 'react';
import { ONLINE_PAYMENTS, type OnlineMethod } from '../lib/paymentMethods';

/** Anbarr Pay's mark, drawn in the page so it shows even when a file can't load. */
const AnbarrPayLogo: React.FC = () => (
  <svg viewBox="0 0 512 512" width={40} height={40} className="w-10 h-10 rounded shrink-0" role="img" aria-label="Anbarr Pay">
    <rect width="512" height="512" rx="116" fill="#0E6E6B" />
    <g transform="translate(0 -18)" fill="none" strokeLinecap="round">
      <path d="M150 384 256 128 362 384" stroke="#FFFFFF" strokeWidth="54" strokeLinejoin="round" />
      <path d="M200 300h112" stroke="#FFFFFF" strokeWidth="40" />
      <path d="M168 430h176" stroke="#FF8A6B" strokeWidth="34" />
    </g>
  </svg>
);

/** The square badge beside a payment method: its logo, or its initials on its colour. */
export const PaymentMark: React.FC<{ method: OnlineMethod }> = ({ method }) => {
  if (method === 'anbarr') return <AnbarrPayLogo />;
  const { short, color } = ONLINE_PAYMENTS[method];
  return (
    <div
      className="w-10 h-10 rounded text-white flex items-center justify-center font-extrabold text-xs shrink-0 shadow-xs"
      style={{ backgroundColor: color }}
    >
      {short}
    </div>
  );
};
