import React from 'react';

/**
 * Clerk stub used only by the browser-check build. The real app is rendered unchanged,
 * but auth is permanently signed out and no Clerk network requests are made, so CI can
 * exercise the marketplace without a Clerk instance.
 */
export const ClerkProvider = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkLoaded = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkFailed = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
export const ClerkLoading = () => null;
export const SignIn = () => <div data-testid="clerk-sign-in" />;
export const SignUp = () => <div data-testid="clerk-sign-up" />;

export const useAuth = () => ({
  isLoaded: true,
  isSignedIn: false,
  signOut: async () => undefined,
  getToken: async () => null,
});

export const useUser = () => ({ user: null });
