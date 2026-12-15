import React from 'react';
import { ONLINE_PAYMENTS, type OnlineMethod } from '../lib/paymentMethods';

/** The square badge beside a payment method: its logo, or its initials on its colour. */
export const PaymentMark: React.FC<{ method: OnlineMethod }> = ({ method }) => {
  const { short, color, logo } = ONLINE_PAYMENTS[method];
  return logo ? (
    <img src={logo} alt="" width={40} height={40} className="w-10 h-10 rounded shrink-0" />
  ) : (
    <div
      className="w-10 h-10 rounded text-white flex items-center justify-center font-extrabold text-xs shrink-0 shadow-xs"
      style={{ backgroundColor: color }}
    >
      {short}
    </div>
  );
};
