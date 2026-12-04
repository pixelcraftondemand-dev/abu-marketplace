import React from 'react';

/**
 * Clerk stub used only by the browser-check build. The real app is rendered unchanged
 * and no Clerk network requests are made, so CI can exercise the marketplace without a
 * Clerk instance. By default the visitor is signed out; a check can opt into a signed-in
 * merchant by setting `window.__ABU_BROWSER_USER__` before the app loads.
 */
export interface BrowserClerkUser {
  id: string;
  fullName: string;
  primaryEmailAddress: { emailAddress: string };
  imageUrl: string;
  createdAt: Date;
}

type BrowserWindow = Window & { __ABU_BROWSER_USER__?: BrowserClerkUser };

const browserUser =
  typeof window === 'undefined' ? null : ((window as BrowserWindow).__ABU_BROWSER_USER__ ?? null);

// Stable across renders: App installs this as the API token provider in an effect.
const getToken = async () => (browserUser ? 'browser-check-token' : null);

export const ClerkProvider = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkLoaded = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkFailed = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkLoading = () => null;
export const SignIn = () => <div data-testid="clerk-sign-in" />;
export const SignUp = () => <div data-testid="clerk-sign-up" />;

export const useAuth = () => ({
  isLoaded: true,
  isSignedIn: Boolean(browserUser),
  signOut: async () => undefined,
  getToken,
});

export const useUser = () => ({ user: browserUser });
