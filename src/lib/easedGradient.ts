/**
 * Fades that ease instead of running in a straight line.
 *
 * A linear fade from a colour to transparent leaves a visible edge where it stops: the
 * eye finds the point where the change ends. Smoothstep stops (3t² − 2t³) start and end
 * the change gently, so a scrim or glow has no line where it runs out.
 */

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/**
 * Colour stops for a fade of one colour from alpha `from` to alpha `to`, spread between
 * `start`% and `end`% of the gradient line. `rgb` is space separated, e.g. '0 37 65'.
 */
export function easedStops(rgb: string, from: number, to = 0, start = 0, end = 100, steps = 8): string {
  const stops: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const alpha = round(from + (to - from) * smoothstep(t), 3);
    const at = round(start + (end - start) * t, 2);
    stops.push(`rgb(${rgb} / ${alpha}) ${at}%`);
  }
  return stops.join(', ');
}

/** A linear-gradient that eases from `from` to `to` alpha of one colour, e.g. a scrim. */
export function easedFade(direction: string, rgb: string, from: number, to = 0, start = 0, end = 100): string {
  return `linear-gradient(${direction}, ${easedStops(rgb, from, to, start, end)})`;
}
