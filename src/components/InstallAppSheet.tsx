import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, EllipsisVertical, FolderOpen, Maximize2, Settings, Share, SquarePlus, X, Zap, Smartphone } from 'lucide-react';
import { AbuLogo } from './AbuLogo';
import { ANDROID_APP, askToInstall, useInstallState, useWebAppOffer, type InstallState } from '../lib/installApp';
import { t } from '../lib/i18n';

const SHOP_ADDRESS = 'https://www.abumarketplace.shop';

/** The steps for a browser that installs from its own menu, with the icon to look for. */
function stepsFor(state: InstallState): Array<{ icon: React.ReactNode; text: string }> {
  const icon = (Icon: typeof Share) => <Icon className="h-4 w-4" aria-hidden="true" />;
  switch (state) {
    case 'ios':
      return [
        { icon: icon(Share), text: t('Tap the Share button.') },
        { icon: icon(SquarePlus), text: t('Scroll down and tap “Add to Home Screen”.') },
        { icon: icon(Check), text: t('Keep “Open as Web App” switched on, then tap “Add”.') },
      ];
    case 'android':
      return [
        { icon: icon(FolderOpen), text: t('When it has downloaded, tap the file to open it.') },
        { icon: icon(Settings), text: t('If your phone asks, allow your browser to install apps.') },
        { icon: icon(Check), text: t('Tap “Install”, then “Open”.') },
      ];
    case 'desktop':
      return [
        { icon: icon(Download), text: t('Click the install icon at the right end of the address bar.') },
        { icon: icon(EllipsisVertical), text: t('Or open the browser menu and choose “Install ABU Marketplace”.') },
      ];
    case 'mac-safari':
      return [
        { icon: icon(SquarePlus), text: t('In the menu bar, choose File, then “Add to Dock”.') },
        { icon: icon(Check), text: t('Click “Add”.') },
      ];
    default:
      return [];
  }
}

/**
 * The "Get the ABU app" window. Android phones download the ABU Marketplace app itself. Where a
 * computer's browser offers to install the shop it is one button; elsewhere it shows that
 * browser's own steps. It never sends anyone to "Create shortcut", which only saves a link.
 */
export const InstallAppSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const state = useInstallState();
  const webAppOffer = useWebAppOffer();
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // Escape closes it; focus starts inside and goes back to the button that opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  const install = async () => {
    if (await askToInstall()) setDone(true);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(SHOP_ADDRESS);
      setCopied(true);
    } catch {
      // No clipboard here: the address is shown in full, so it can be typed.
    }
  };

  const installedNow = done || state === 'installed';
  const steps = stepsFor(state);
  const cannotInstall = state === 'in-app' || state === 'unsupported';

  // Drawn at the top of the page, so it covers the bottom bar and chat button even when it is
  // opened from the header, whose own layer would otherwise keep it underneath them.
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-[#00111f]/60 p-3 backdrop-blur-sm sm:items-center"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-app-title"
        className="max-h-[calc(100svh-24px)] w-full max-w-sm overflow-y-auto rounded-3xl bg-gradient-to-b from-[#002541] to-[#0B3B60] p-5 text-white shadow-[0_30px_80px_-20px_rgb(0_17_31/0.8)] sm:p-6"
      >
        <div className="flex items-start gap-3">
          <AbuLogo size={52} />
          <div className="min-w-0 flex-1">
            <h2 id="install-app-title" className="text-lg font-extrabold leading-tight">
              {t('Get the ABU app')}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[#d0e4ff]">
              {state === 'android'
                ? t('Free. The ABU Marketplace app for Android phones.')
                : t('Free. Installs in seconds, with no app store.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close')}
            className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#d0e4ff] transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="mt-5 space-y-2.5 text-sm text-[#d0e4ff]">
          {[
            { Icon: Smartphone, text: t('Its own icon on your home screen') },
            { Icon: Maximize2, text: t('Opens full screen, straight to ABU') },
            { Icon: Zap, text: t('Quick to open, even on a slow connection') },
          ].map(({ Icon, text }) => (
            <li key={text} className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#8df7c1]">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              {text}
            </li>
          ))}
        </ul>

        <div className="mt-6" aria-live="polite">
          {installedNow ? (
            <p className="flex items-center gap-2 rounded-2xl bg-[#00875A]/25 p-3 text-sm font-semibold text-[#8df7c1]">
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t('ABU is installed. Open it from your home screen.')}
            </p>
          ) : state === 'android' ? (
            <div className="space-y-4">
              <div>
                <a
                  href={ANDROID_APP.href}
                  download="ABU-Marketplace.apk"
                  data-autofocus
                  className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[#00875A] px-5 text-base font-bold text-white shadow-md transition-colors hover:bg-[#00704A]"
                >
                  <Download className="h-5 w-5" aria-hidden="true" />
                  {t('Download the Android app')}
                </a>
                <p className="mt-1.5 text-center text-xs text-[#d0e4ff]/80">
                  {t('Version {version}, about {size} MB', { version: ANDROID_APP.version, size: ANDROID_APP.sizeMb })}
                </p>
              </div>
              <ol className="space-y-3">
                {steps.map((step, i) => (
                  <li key={step.text} className="flex items-start gap-3 text-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#8df7c1] font-bold text-[#002541]">
                      {i + 1}
                    </span>
                    <span className="flex min-h-8 items-center gap-2">
                      <span className="text-[#8df7c1]">{step.icon}</span>
                      <span>{step.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              {webAppOffer && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full cursor-pointer text-center text-xs font-semibold text-[#d0e4ff] underline decoration-[#8df7c1]/50 underline-offset-4 transition-colors hover:text-white"
                >
                  {t('Or install the web app instead')}
                </button>
              )}
            </div>
          ) : state === 'ready' ? (
            <button
              type="button"
              data-autofocus
              onClick={() => void install()}
              className="flex min-h-[52px] w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[#00875A] px-5 text-base font-bold text-white shadow-md transition-colors hover:bg-[#00704A]"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              {t('Install ABU')}
            </button>
          ) : cannotInstall ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold">
                {state === 'in-app' ? t('This app’s built-in browser cannot install ABU.') : t('This browser cannot install apps.')}
              </p>
              <p className="text-sm text-[#d0e4ff]">
                {state === 'in-app'
                  ? t('Open this page in Chrome or Safari, then install from there.')
                  : t('Open the shop in Chrome or Edge, then install from there.')}
              </p>
              <button
                type="button"
                data-autofocus
                onClick={() => void copyLink()}
                className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-2xl border border-[#8df7c1]/40 bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/15"
              >
                {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                {copied ? t('Link copied') : t('Copy the shop’s link')}
              </button>
              <p className="text-center font-mono text-xs slashed-zero text-[#d0e4ff]/80">{SHOP_ADDRESS.replace('https://', '')}</p>
            </div>
          ) : (
            <ol className="space-y-3">
              {steps.map((step, i) => (
                <li key={step.text} className="flex items-start gap-3 text-sm">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#8df7c1] font-bold text-[#002541]">
                    {i + 1}
                  </span>
                  <span className="flex min-h-8 items-center gap-2">
                    <span className="text-[#8df7c1]">{step.icon}</span>
                    <span>{step.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {(installedNow || (state !== 'ready' && state !== 'android' && !cannotInstall)) && (
          <button
            type="button"
            data-autofocus
            onClick={onClose}
            className="mt-5 flex min-h-[48px] w-full cursor-pointer items-center justify-center whitespace-nowrap rounded-2xl bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/15"
          >
            {t('Got it')}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
};
