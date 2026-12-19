import React, { lazy, Suspense, useState } from 'react';

/**
 * Wraps a named export in React.lazy, so a panel only a few visitors open (the merchant
 * hub with its charts, the admin tools, the tracking map) ships in its own file instead
 * of the bundle every shopper downloads on a mobile connection.
 */
export function lazyNamed<M, K extends keyof M>(load: () => Promise<M>, name: K): M[K] {
  const component = lazy(async () => ({
    default: (await load())[name] as unknown as React.ComponentType<any>,
  }));
  // Typed as the original component so callers keep full prop checking.
  return component as unknown as M[K];
}

/** Shown while a panel's code arrives on the first open. */
export function PanelLoading({ inline = false }: { inline?: boolean }) {
  const spinner = (
    <span
      role="status"
      aria-label="Loading"
      className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-500"
    />
  );
  if (inline) {
    return <div className="flex min-h-[40svh] items-center justify-center">{spinner}</div>;
  }
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 backdrop-blur-sm">
      {spinner}
    </div>
  );
}

/**
 * Mounts its children the first time `open` turns true and keeps them mounted after
 * that, so a closed modal keeps its drafts and tab exactly as it did before code
 * splitting, while visitors who never open it never download it.
 */
export function MountWhenOpened({ open, children }: { open: boolean; children: React.ReactNode }) {
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  if (!open && !opened) return null;
  return <Suspense fallback={open ? <PanelLoading /> : null}>{children}</Suspense>;
}

/** Suspense boundary for a lazily loaded page view. */
export function DeferredView({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PanelLoading inline />}>{children}</Suspense>;
}
