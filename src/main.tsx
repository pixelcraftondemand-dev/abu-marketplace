import { ClerkProvider } from '@clerk/react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PageBoundary } from './components/Deferred';
// Served from this site and preloaded (vite.config.ts), instead of two extra hosts before any text shows.
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import './index.css';
import { startInstallSupport } from './lib/installApp';

startInstallSupport();

// Injected by vite.config.ts from VITE_CLERK_PUBLISHABLE_KEY. Falls back to the
// build's own env value if the tag is missing.
const clerkPublishableKey =
  document.querySelector<HTMLMetaElement>('meta[name="clerk-publishable-key"]')?.content ||
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

const root = createRoot(document.getElementById('root')!);

if (!clerkPublishableKey) {
  root.render(
    <main className="min-h-svh grid place-items-center bg-slate-950 p-6 text-center text-white">
      <p role="alert">ABU is being updated. Please try again in a few minutes.</p>
    </main>
  );
} else {
  // The Clerk dashboard points its sign-in/sign-up URLs at accounts.abumarketplace.shop
  // and its post-auth redirect at the apex domain, which Vercel forwards to www. Every
  // one of those hops costs the session cookie its host, so the OAuth handshake retries
  // forever after an account is chosen. Keep each step inside this app on the origin the
  // visitor is already on.
  const appOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;

  root.render(
    <PageBoundary>
      <ClerkProvider
        publishableKey={clerkPublishableKey}
        signInUrl="/login"
        signUpUrl="/register"
        signInFallbackRedirectUrl={appOrigin}
        signUpFallbackRedirectUrl={appOrigin}
      >
        <App />
      </ClerkProvider>
    </PageBoundary>
  );
}
