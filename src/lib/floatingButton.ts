/**
 * Where the assistant's floating button may sit once someone has moved it. The place is its
 * top-left corner on screen; it always stays whole on screen, below the header strip and
 * above the phone menu bar when that bar shows.
 */

export interface Point {
  x: number;
  y: number;
}

export interface FloatBounds {
  /** The window. */
  width: number;
  height: number;
  /** The launcher's own width and height. */
  w: number;
  h: number;
  /** The smallest gap kept to the sides and the bottom. */
  margin: number;
  /** The highest it may go, so it never covers the header. */
  top: number;
  /** Space at the bottom kept free, such as the phone menu bar. */
  reservedBottom: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, value), Math.max(min, max));

/** The nearest place that keeps the whole launcher on screen and off the reserved strips. */
export function clampPosition(point: Point, bounds: FloatBounds): Point {
  return {
    x: Math.round(clamp(point.x, bounds.margin, bounds.width - bounds.w - bounds.margin)),
    y: Math.round(clamp(point.y, bounds.top, bounds.height - bounds.h - bounds.margin - bounds.reservedBottom)),
  };
}

/** After a drag the launcher settles against the side the pointer was let go on. */
export function settleToSide(pointerX: number, y: number, bounds: FloatBounds): Point {
  const x = pointerX < bounds.width / 2 ? bounds.margin : bounds.width - bounds.w - bounds.margin;
  return clampPosition({ x, y }, bounds);
}

/** A saved place, or null when nothing usable was saved. */
export function parseStoredPosition(raw: string | null): Point | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Point> | null;
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) ? { x: Number(value.x), y: Number(value.y) } : null;
  } catch {
    return null;
  }
}

/** How far one arrow-key press moves the launcher; with Shift it moves further. */
export function arrowStep(key: string, shift: boolean): Point | null {
  const step = shift ? 48 : 16;
  const steps: Record<string, Point> = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  };
  return steps[key] ?? null;
}
