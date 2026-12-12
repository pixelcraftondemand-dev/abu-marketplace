/**
 * Finishes work that the shopper should not wait for, such as sending an email.
 *
 * Vercel freezes a function the moment its reply is sent, so a plain un-awaited promise
 * is dropped there. Handing it to `waitUntil` keeps the function awake until it is done.
 * Everywhere else the process stays up and the promise simply runs.
 */
export function afterReply(work: Promise<unknown>, label: string): void {
  const settled = work.catch((err) => {
    console.error(`[background] ${label} failed:`, err instanceof Error ? err.message : err);
  });
  const context = (globalThis as Record<symbol, any>)[Symbol.for('@vercel/request-context')]?.get?.();
  context?.waitUntil?.(settled);
}
