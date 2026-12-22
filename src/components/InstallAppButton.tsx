import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { askToInstall, useInstallState } from '../lib/installApp';
import { t } from '../lib/i18n';
import { MountWhenOpened, lazyNamed } from './Deferred';

// The install steps load only when someone taps the button.
const InstallAppSheet = lazyNamed(() => import('./InstallAppSheet'), 'InstallAppSheet');

/**
 * "Install app" in the header, as on Anbarr Pay. On Android phones it opens the window that
 * downloads the ABU Marketplace app. On computers whose browser has offered to install the shop
 * it installs straight away, and on iPhone and iPad it opens the Add to Home Screen steps.
 */
export const InstallAppButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const state = useInstallState();
  const [sheetOpen, setSheetOpen] = useState(false);
  const show = state === 'ready' || state === 'ios' || state === 'android';
  if (!show && !sheetOpen) return null;

  const Icon = state === 'ios' ? Share : Download;
  return (
    <>
      {show && (
        <button
          type="button"
          onClick={() => (state === 'ready' ? void askToInstall() : setSheetOpen(true))}
          aria-label={t('Install the ABU app')}
          title={t('Install the ABU app')}
          className={`flex min-h-[36px] min-w-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#8df7c1]/45 bg-[#00875A] px-2.5 text-xs font-bold text-white transition-colors hover:bg-[#00704A] sm:px-3 ${className}`}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('Install app')}</span>
        </button>
      )}
      {sheetOpen && (
        <MountWhenOpened open>
          <InstallAppSheet onClose={() => setSheetOpen(false)} />
        </MountWhenOpened>
      )}
    </>
  );
};
