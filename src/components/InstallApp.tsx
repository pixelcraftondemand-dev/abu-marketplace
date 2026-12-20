import React, { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { askToInstall, useInstallState } from '../lib/installApp';
import { InstallAppSheet } from './InstallAppSheet';
import { t } from '../lib/i18n';

/**
 * The footer link that gets the ABU app. On Android phones it opens the window that downloads
 * the app. Where a computer's browser offers to install the shop it opens that browser's own
 * install window straight away; otherwise the window with this browser's steps. Gone in the app.
 */
export const InstallApp: React.FC = () => {
  const state = useInstallState();
  const [sheetOpen, setSheetOpen] = useState(false);
  if (state === 'installed' && !sheetOpen) return null;

  return (
    <li>
      <button
        type="button"
        onClick={() => (state === 'ready' ? void askToInstall() : setSheetOpen(true))}
        className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
      >
        <Smartphone className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" aria-hidden="true" />
        <span>{t('Get the ABU app')}</span>
      </button>
      {sheetOpen && <InstallAppSheet onClose={() => setSheetOpen(false)} />}
    </li>
  );
};
