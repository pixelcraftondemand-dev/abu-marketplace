/**
 * Smaller pictures for the size they are shown at.
 *
 * Sellers' photos are stored at full camera size on ImageKit (often 200 KB or more), while a
 * product card shows them about 200 pixels wide on a phone. ImageKit resizes a photo and picks
 * WebP or AVIF for the browser when the address asks for a width, so a card downloads roughly a
 * twentieth of the bytes. Photos on other hosts are returned unchanged.
 */

const IMAGEKIT_HOST = 'ik.imagekit.io';

/** Widths offered to the browser in srcset; it picks one from the shown size and screen. */
const WIDTHS = [320, 480, 720, 1080] as const;

function imagekitUrl(src: string): URL | null {
  if (!src || !src.startsWith('https://')) return null;
  try {
    const url = new URL(src);
    if (url.hostname !== IMAGEKIT_HOST) return null;
    // An address that already carries its own transformation is left as the seller set it.
    if (url.searchParams.has('tr') || url.pathname.includes('/tr:')) return null;
    return url;
  } catch {
    return null;
  }
}

/** The photo at `width` pixels wide when its host can resize it, otherwise the address as given. */
export function sizedImage(src: string, width: number): string {
  const url = imagekitUrl(src);
  if (!url) return src;
  url.searchParams.set('tr', `w-${Math.round(width)},q-75`);
  return url.toString();
}

/**
 * A srcset for photos the host can resize, up to `maxWidth` pixels; undefined for others, so the
 * browser simply uses `src`.
 */
export function imageSrcSet(src: string, maxWidth = 1080): string | undefined {
  if (!imagekitUrl(src)) return undefined;
  return WIDTHS.filter((width) => width <= maxWidth)
    .map((width) => `${sizedImage(src, width)} ${width}w`)
    .join(', ');
}
