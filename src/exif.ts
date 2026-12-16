import { parse } from 'exifr';
import { positive } from './exposure.ts';
import { fromTuple, type Tuple } from './meter.ts';

export interface ExifResult {
  state: 'valid' | 'missing' | 'invalid' | 'flash' | 'error'; source: 'capture' | 'file';
  iso: number | null; time: number | null; aperture: number | null; bias: number | null;
  flash: boolean | null; ev: number | null;
}
const picked = ['ISO', 'PhotographicSensitivity', 'ISOSpeed', 'ExposureTime', 'FNumber', 'ExposureCompensation', 'ExposureBiasValue', 'Flash'];
export async function readExif(blob: Blob, source: ExifResult['source']): Promise<ExifResult> {
  const result: ExifResult = { state: 'missing', source, iso: null, time: null, aperture: null, bias: null, flash: null, ev: null };
  if (blob.size > 55 * 1024 * 1024 || blob.size < 8) return { ...result, state: 'invalid' };
  let data;
  try {
    data = await parse(blob, { pick: picked, tiff: true, ifd1: false, exif: true, gps: false,
      interop: false, makerNote: false, userComment: false, xmp: false, iptc: false, icc: false, jfif: false,
      ihdr: false, translateValues: false, reviveValues: false });
  } catch { return { ...result, state: 'error' }; }
  if (!data) return result;
  const iso = data.ISO ?? data.PhotographicSensitivity ?? data.ISOSpeed;
  const time = data.ExposureTime, aperture = data.FNumber;
  const bias = data.ExposureCompensation ?? data.ExposureBiasValue;
  if (positive(iso) && iso <= 1_000_000) result.iso = iso;
  if (positive(time) && time <= 86400) result.time = time;
  if (positive(aperture) && aperture >= 0.7 && aperture <= 128) result.aperture = aperture;
  if (typeof bias === 'number' && Number.isFinite(bias) && Math.abs(bias) <= 20) result.bias = bias;
  if (typeof data.Flash === 'number') result.flash = Boolean(data.Flash & 1);
  if (result.flash) return { ...result, state: 'flash' };
  if (result.iso && result.time && result.aperture) {
    const tuple: Tuple = { iso: result.iso, time: result.time, aperture: result.aperture };
    return { ...result, state: 'valid', ev: fromTuple(tuple, result.bias ?? 0) };
  }
  return result;
}

