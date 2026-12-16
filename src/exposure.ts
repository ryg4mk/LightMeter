export const RB_SHUTTERS = [1/400, 1/250, 1/125, 1/60, 1/30, 1/15, 1/8, 1/4, 1/2, 1] as const;
const nominalSpeeds = [1, 2, 2.5, 3, 4, 5, 6, 8, 10, 13, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125,
  160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000,
  10000, 12800, 16000, 20000, 25600, 32000];
export const ILFORD_URL = 'https://www.ilfordphoto.com/amfile/file/download/file/1964/product/2246/';
export const ILFORD = {
  'SFX 200': 1.43, 'PAN F Plus': 1.33, 'DELTA 100': 1.26, 'DELTA 400': 1.41,
  'DELTA 3200': 1.33, 'FP4 Plus': 1.26, 'HP5 Plus': 1.31, 'XP2 SUPER': 1.31,
  'ORTHO Plus': 1.25, 'Kentmere Pan 100': 1.26, 'Kentmere Pan 400': 1.30,
};
export type Film = { id: string; name: string; kind: 'off' | 'ilford' | 'manual'; stock: keyof typeof ILFORD; ev: number; threshold: number };
export type Lens = { id: string; name: string; focal: number; min: number; max: number };
export const noFilm: Film = { id: 'off', name: '', kind: 'off', stock: 'HP5 Plus', ev: 0, threshold: 1 };
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
export const ev100 = (iso: number, seconds: number, aperture: number) => Math.log2(aperture * aperture / seconds * 100 / iso);
export const bellowsEV = (extension: number, focal: number) => 2 * Math.log2(1 + extension / focal);
export const roundStop = (value: number, steps: number, exponent = 1) =>
  2 ** (Math.round(Math.log2(value) * exponent * steps) / (exponent * steps));
export const nearest = (value: number, options: readonly number[]) =>
  options.reduce((best, option) => Math.abs(Math.log2(value / option)) < Math.abs(Math.log2(value / best)) ? option : best);

export function reciprocity(seconds: number, film: Film): number {
  if (film.kind === 'ilford' && seconds > 1) return seconds ** ILFORD[film.stock];
  if (film.kind === 'manual' && seconds > film.threshold) return seconds * 2 ** film.ev;
  return seconds;
}

export interface SolveInput {
  ev: number; iso: number; priority: 'av' | 'tv'; aperture: number; seconds: number; steps: number;
  compensation: number; nd: number; bellows: number; film: Film; lens: Lens | null; rb: boolean;
}

export function solve(input: SolveInput) {
  const { ev, iso, priority, steps, compensation, nd, bellows, film, lens, rb } = input;
  const targetEV = ev + Math.log2(iso / 100) - compensation - nd - bellows;
  const min = rb && lens ? lens.min : 0.7;
  const max = rb && lens ? lens.max : 128;
  const maxTv = 86400;
  let aperture = clamp(input.aperture, min, max);
  let seconds = clamp(input.seconds, rb ? 1/400 : 1/32000, maxTv);
  if (rb && seconds <= 1) seconds = nearest(seconds, RB_SHUTTERS);

  if (priority === 'tv') {
    // Solve ideal exposure on each side of the film manufacturer's correction threshold.
    const idealWithout = Math.sqrt(seconds * 2 ** targetEV);
    const threshold = film.kind === 'ilford' ? 1 : film.threshold;
    let equivalent = seconds;
    let valid = true;
    if (film.kind === 'ilford' && seconds > 1) equivalent = seconds ** (1 / ILFORD[film.stock]);
    if (film.kind === 'manual' && seconds > threshold) {
      equivalent = seconds / 2 ** film.ev;
      if (equivalent <= threshold) {
        equivalent = threshold;
        valid = false;
      }
    }
    const idealAperture = equivalent === seconds ? idealWithout : Math.sqrt(equivalent * 2 ** targetEV);
    aperture = clamp(roundStop(idealAperture, steps, 2), min, max);
    const meteredSeconds = aperture ** 2 / 2 ** targetEV;
    const correctedSeconds = reciprocity(meteredSeconds, film);
    return { aperture, seconds, meteredSeconds, correctedSeconds, targetEV,
      difference: Math.log2(seconds / correctedSeconds),
      limited: !valid || idealAperture < min * 0.999 || idealAperture > max * 1.001,
      timeMode: rb && seconds > 1 };
  }

  const meteredSeconds = aperture ** 2 / 2 ** targetEV;
  const correctedSeconds = reciprocity(meteredSeconds, film);
  // Time exposures can be timed directly. Round the final exposure once.
  if (rb && correctedSeconds <= 1) seconds = nearest(correctedSeconds, RB_SHUTTERS);
  else if (correctedSeconds >= 1 || rb) seconds = correctedSeconds;
  else seconds = 1 / nearest(1 / roundStop(correctedSeconds, steps), nominalSpeeds);
  return { aperture, seconds, meteredSeconds, correctedSeconds, targetEV,
    difference: Math.log2(seconds / correctedSeconds),
    limited: correctedSeconds < (rb ? 1/400 : 1/32000) || correctedSeconds > maxTv || aperture !== input.aperture,
    timeMode: rb && seconds > 1 };
}

export function formatSeconds(seconds: number): string {
  if (!positive(seconds)) return '—';
  if (seconds > 86400) return '>24h';
  if (seconds < 1) {
    const inverse = 1 / seconds;
    return '1/' + Number(inverse.toPrecision(4));
  }
  if (seconds >= 60) {
    const rounded = Math.round(seconds * 10) / 10;
    return Math.floor(rounded / 60) + 'm ' + Number((rounded % 60).toFixed(1)) + 's';
  }
  return seconds.toFixed(seconds < 10 ? 2 : 1).replace(/\.?0+$/, '') + 's';
}

export function parseSeconds(input: string): number {
  const text = input.trim().replace(/s$/i, '').trim();
  const fraction = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(text);
  return fraction ? Number(fraction[1]) / Number(fraction[2]) : /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
}

