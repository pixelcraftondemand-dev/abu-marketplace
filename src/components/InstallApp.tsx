import React, { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { askToInstall, useInstallState } from '../lib/installApp';
import { t } from '../lib/i18n';

/** The footer link that puts ABU on the phone's home screen. Gone once it is installed. */
export const InstallApp: React.FC = () => {
  const state = useInstallState();
  const [showSteps, setShowSteps] = useState(false);
  if (state === 'installed') return null;

  return (
    <li>
      <button
        type="button"
        onClick={() => (state === 'ready' ? void askToInstall() : setShowSteps(true))}
        className="hover:text-white hover:underline flex items-center gap-2 text-left cursor-pointer transition-colors"
      >
        <Smartphone className="w-3.5 h-3.5 text-[#8df7c1] shrink-0" aria-hidden="true" />
        <span>{t('Get the ABU app')}</span>
      </button>
      {showSteps && (
        <p role="status" className="mt-1.5 pl-5.5 text-[11px] leading-relaxed text-[#b9d2ea]">
          {state === 'iphone'
            ? t('In Safari, tap the Share button, then “Add to Home Screen”.')
            : t('Open your browser menu, then choose “Install app” or “Add to Home screen”.')}
        </p>
      )}
    </li>
  );
};
