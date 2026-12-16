import { clamp, ev100, positive } from './exposure.ts';
import type { Anchor, Region } from './settings.ts';

export type Point = { x: number; y: number };
export type Bag = Record<string, unknown>;
export type Tuple = { iso: number; time: number; aperture: number };
export type Luma = { mean: number; linear: number; black: number; white: number; bins: number[]; samples: number };
export type Review = 'warming' | 'low' | 'clipped' | 'unstable' | 'range' | 'ready';
export type Reading = {
  method: 'A' | 'B' | 'C' | 'D'; ev: number | null; raw: number | null;
  status: string; calibrated: boolean; origin: 'estimated' | 'manual' | 'none';
};
const linearize = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const linearTable = Array.from({ length: 256 }, (_, i) => linearize(i / 255));
export const SPOT_WIDTH = 0.14;
export function spotPoint(p: Point, width: number, height: number): Point {
  const radius = Math.min(width, height) * SPOT_WIDTH / 2;
  return { x: clamp(p.x, radius / width, 1 - radius / width), y: clamp(p.y, radius / height, 1 - radius / height) };
}
export function lumaStats(rgba: Uint8ClampedArray, width: number, height: number, point: Point | null): Luma {
  const bins = Array<number>(32).fill(0);
  let sum = 0, linear = 0, black = 0, white = 0, samples = 0;
  const center = point && spotPoint(point, width, height);
  const radius = Math.min(width, height) * SPOT_WIDTH / 2;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (center && (x + 0.5 - center.x * width) ** 2 + (y + 0.5 - center.y * height) ** 2 > radius ** 2) continue;
      const i = (y * width + x) * 4;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const yPrime = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sum += yPrime;
      linear += 0.2126 * linearTable[r] + 0.7152 * linearTable[g] + 0.0722 * linearTable[b];
      black += Number(yPrime <= 8);
      white += Number(Math.max(r, g, b) >= 250);
      bins[Math.min(31, Math.floor(yPrime / 8))]++;
      samples++;
    }
  }
  const count = samples || 1;
  return { mean: sum / count / 255, linear: linear / count, black: black / count, white: white / count, bins, samples };
}
export const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
export const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
export function quality(luma: Luma, history: number[]): Review {
  if (luma.samples < 12 || luma.black >= 0.35 || luma.mean < 0.065) return 'low';
  if (luma.white >= 0.18 || luma.mean > 0.94) return 'clipped';
  if (history.length < 4) return 'warming';
  return spread(history) > 0.28 ? 'unstable' : 'ready';
}
export function trackTuple(s: Bag, attestedAperture: number | null): Tuple | null {
  const iso = s.iso, time = s.exposureTime, aperture = s.aperture ?? s.fNumber ?? attestedAperture;
  if (!positive(iso) || !positive(time) || !positive(aperture) ||
      iso > 1_000_000 || time < 0.01 || time > 600_000 || aperture < 0.7 || aperture > 128) return null;
  return { iso, time: time / 10_000, aperture };
}
export function fixedMatches(a: Tuple, b: Tuple) {
  return Math.abs(Math.log2(a.iso / b.iso)) < 0.03 && Math.abs(Math.log2(a.time / b.time)) < 0.03 &&
    Math.abs(Math.log2(a.aperture / b.aperture)) < 0.015;
}
export function usableAnchor(anchors: Anchor[], fingerprint: string, region: Region, tuple: Tuple, point: Point | null) {
  return anchors.find(a => a.fingerprint === fingerprint && a.region === region &&
    (region !== 'spot' || (point && a.x !== null && a.y !== null && Math.hypot(a.x - point.x, a.y - point.y) <= 0.035)) &&
    a.aperture !== null && fixedMatches({ iso: a.iso, time: a.time, aperture: a.aperture }, tuple));
}
export function absoluteLuma(luma: number, anchor: Anchor) {
  if (!positive(luma)) return null;
  const shift = Math.log2(luma / anchor.luma);
  return Math.abs(shift) <= 2 ? anchor.ev + shift : null;
}
export function fromTuple(t: Tuple, bias = 0) {
  return ev100(t.iso, t.time, t.aperture) + bias;
}

