import React, { useState } from 'react';
import { askToInstall, useInstallState } from '../lib/installApp';

/** One invitation to keep ABU on the phone. Gone once it is installed. */
export const InstallApp: React.FC = () => {
  const state = useInstallState();
  const [showSteps, setShowSteps] = useState(false);
  if (state === 'installed') return null;

  return (
    <section
      aria-label="Get the ABU app"
      className="flex flex-col gap-5 rounded-2xl bg-[#002541] px-6 py-7 text-white sm:flex-row sm:items-center sm:px-10"
    >
      <img src="/icons/icon-192.png" alt="" width={64} height={64} loading="lazy" className="h-16 w-16 rounded-2xl ring-1 ring-white/20" />
      <div className="min-w-0 flex-1">
        <h2 className="text-xl font-semibold tracking-tight">Get the ABU app</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-[#b9d2ea]" aria-live="polite">
          {showSteps
            ? state === 'iphone'
              ? 'In Safari, tap the Share button, then “Add to Home Screen”.'
              : 'Open your browser menu, then choose “Install app” or “Add to Home screen”.'
            : 'It opens from your home screen and uses less data.'}
        </p>
      </div>
      {!showSteps && (
        <button
          type="button"
          onClick={() => (state === 'ready' ? void askToInstall() : setShowSteps(true))}
          className="h-12 shrink-0 self-start rounded-full bg-white px-7 text-[15px] font-semibold text-[#002541] transition-colors hover:bg-[#e6f0f8] sm:self-auto cursor-pointer"
        >
          {state === 'ready' ? 'Install' : 'Show me how'}
        </button>
      )}
    </section>
  );
};
