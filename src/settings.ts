import { ILFORD, clamp, noFilm, positive, type Film, type Lens } from './exposure.ts';

export const KEY = 'lightmeter-settings-v1';
export const DEFAULT_LENS: Lens = { id: 'kl127', name: 'Mamiya K/L 127mm f/3.5 L', focal: 127, min: 3.5, max: 32 };
export type Region = 'average' | 'spot' | 'incident';
export interface Anchor {
  fingerprint: string; region: Region; ev: number; luma: number; iso: number; time: number;
  aperture: number | null; x: number | null; y: number | null;
}
export interface Settings {
  lang: 'ja' | 'en'; theme: 'dark' | 'light'; iso: number; aperture: number; seconds: number;
  priority: 'av' | 'tv'; steps: 1 | 2 | 3; compensation: number; rb: boolean; model: 'Pro' | 'Pro-S' | 'Pro-SD';
  lenses: Lens[]; lensId: string; films: Film[]; filmId: string; nd: number;
  bellowsMode: 'off' | 'length' | 'chart'; extension: number; chart: number;
  sound: boolean; vibration: boolean; manualEV: number | null;
  offsets: { A: number | null; C: number | null };
  anchors: Anchor[]; incident: boolean;
  phoneLens: { aperture: number; name: string; source: string } | null;
}
export const defaults: Settings = {
  lang: 'ja', theme: 'dark', iso: 100, aperture: 8, seconds: 1/125, priority: 'av', steps: 3, compensation: 0,
  rb: false, model: 'Pro-SD', lenses: [DEFAULT_LENS], lensId: DEFAULT_LENS.id, films: [noFilm], filmId: 'off',
  nd: 0, bellowsMode: 'off', extension: 0, chart: 0, sound: false, vibration: false, manualEV: null,
  offsets: { A: null, C: null }, anchors: [], incident: false, phoneLens: null,
};

const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const bounded = (v: unknown, lo: number, hi: number, fallback: number) => finite(v) ? clamp(v, lo, hi) : fallback;
const text = (v: unknown, length = 80) => typeof v === 'string' ? v.trim().slice(0, length) : '';
const validUrl = (value: string) => {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
};

export function normalize(value: unknown): Settings {
  const s = record(value);
  const lenses = [DEFAULT_LENS];
  for (const item of Array.isArray(s.lenses) ? s.lenses.slice(0, 50) : []) {
    const v = record(item);
    const id = text(v.id);
    if (!id || lenses.some(lens => lens.id === id) || !text(v.name) || !positive(v.focal) ||
        !positive(v.min) || !positive(v.max) || v.min > v.max || v.min < 0.7 || v.max > 128) continue;
    lenses.push({ id, name: text(v.name), focal: clamp(v.focal, 1, 2000), min: v.min, max: v.max });
  }
  const films = [noFilm];
  for (const item of Array.isArray(s.films) ? s.films.slice(0, 50) : []) {
    const v = record(item);
    const id = text(v.id);
    if (!id || films.some(film => film.id === id) || !text(v.name) || (v.kind !== 'ilford' && v.kind !== 'manual')) continue;
    films.push({ id, name: text(v.name), kind: v.kind, stock: Object.hasOwn(ILFORD, String(v.stock)) ? v.stock as Film['stock'] : 'HP5 Plus',
      ev: bounded(v.ev, 0, 10, 0), threshold: bounded(v.threshold, 0, 86400, 1) });
  }
  const anchors: Anchor[] = [];
  for (const item of Array.isArray(s.anchors) ? s.anchors.slice(0, 24) : []) {
    const a = record(item);
    if (!text(a.fingerprint, 240) || !finite(a.ev) || !positive(a.luma) || !positive(a.iso) || !positive(a.time) ||
        (a.region !== 'average' && a.region !== 'spot' && a.region !== 'incident')) continue;
    anchors.push({ fingerprint: text(a.fingerprint, 240), region: a.region, ev: a.ev, luma: a.luma,
      iso: a.iso, time: a.time, aperture: positive(a.aperture) ? a.aperture : null,
      x: finite(a.x) ? clamp(a.x, 0, 1) : null, y: finite(a.y) ? clamp(a.y, 0, 1) : null });
  }
  const offsets = record(s.offsets);
  const lens = record(s.phoneLens);
  const source = text(lens.source, 240);
  return {
    lang: s.lang === 'en' ? 'en' : 'ja', theme: s.theme === 'light' ? 'light' : 'dark',
    iso: Math.round(bounded(s.iso, 25, 6400, 100)), aperture: bounded(s.aperture, 0.7, 128, 8),
    seconds: bounded(s.seconds, 1/32000, 86400, 1/125), priority: s.priority === 'tv' ? 'tv' : 'av',
    steps: s.steps === 1 || s.steps === 2 ? s.steps : 3, compensation: bounded(s.compensation, -5, 5, 0),
    rb: s.rb === true, model: s.model === 'Pro' || s.model === 'Pro-S' ? s.model : 'Pro-SD',
    lenses, lensId: lenses.some(l => l.id === s.lensId) ? String(s.lensId) : DEFAULT_LENS.id,
    films, filmId: films.some(f => f.id === s.filmId) ? String(s.filmId) : 'off',
    nd: bounded(s.nd, 0, 20, 0), extension: bounded(s.extension, 0, 500, 0), chart: bounded(s.chart, 0, 10, 0),
    bellowsMode: s.bellowsMode === 'length' || s.bellowsMode === 'chart' ? s.bellowsMode : 'off',
    sound: s.sound === true, vibration: s.vibration === true, incident: s.incident === true,
    manualEV: finite(s.manualEV) ? bounded(s.manualEV, -30, 35, 0) : null, offsets: {
      A: finite(offsets.A) ? bounded(offsets.A, -10, 10, 0) : null,
      C: finite(offsets.C) ? bounded(offsets.C, -10, 10, 0) : null,
    }, anchors, phoneLens: positive(lens.aperture) && lens.aperture >= 0.7 && lens.aperture <= 32 && text(lens.name) && validUrl(source)
      ? { aperture: lens.aperture, name: text(lens.name), source } : null,
  };
}

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
export function loadSettings(storage: StoragePort): Settings {
  try { return normalize(JSON.parse(storage.getItem(KEY) ?? 'null')); }
  catch { return normalize(null); }
}
export function saveSettings(storage: StoragePort, settings: Settings): boolean {
  try { storage.setItem(KEY, JSON.stringify(settings)); return true; } catch { return false; }
}

