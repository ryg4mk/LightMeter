import { fixedMatches, lumaStats, trackTuple, type Bag, type Point, type Tuple } from './meter.ts';

interface Capture {
  takePhoto(): Promise<Blob>;
  getPhotoCapabilities?(): Promise<Bag>;
  getPhotoSettings?(): Promise<Bag>;
}
const ImageCapture = (globalThis as unknown as { ImageCapture?: new(track: MediaStreamTrack) => Capture }).ImageCapture;

const fields = ['width', 'height', 'aspectRatio', 'frameRate', 'facingMode', 'resizeMode', 'zoom', 'torch',
  'focusMode', 'focusDistance', 'whiteBalanceMode', 'exposureMode', 'exposureTime', 'exposureCompensation',
  'iso', 'pointsOfInterest', 'aperture', 'fNumber', 'colorTemperature', 'brightness', 'contrast',
  'saturation', 'sharpness', 'backgroundBlur', 'powerEfficient', 'imageWidth', 'imageHeight', 'fillLightMode', 'redEyeReduction'];
const tokens = new Set(['none', 'manual', 'single-shot', 'continuous', 'user', 'environment', 'left', 'right',
  'crop-and-scale', 'off', 'auto', 'flash', 'never', 'always', 'controllable']);
function publicValue(value: unknown): unknown {
  if (typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean') return value;
  if (typeof value === 'string' && tokens.has(value)) return value;
  if (Array.isArray(value)) return value.slice(0, 12).map(publicValue).filter(v => v !== undefined);
  if (value && typeof value === 'object') {
    const input = value as Bag;
    return Object.fromEntries(['min', 'max', 'step', 'x', 'y'].filter(k => typeof input[k] === 'number' && Number.isFinite(input[k]))
      .map(k => [k, input[k]]));
  }
}
export const safeSettings = (value: Bag): Bag => Object.fromEntries(fields.filter(key => key in value)
  .map(key => [key, publicValue(value[key])]).filter(([, v]) => v !== undefined));

const errorNames = new Set(['NotAllowedError', 'PermissionDeniedError', 'NotFoundError', 'DevicesNotFoundError',
  'NotReadableError', 'OverconstrainedError', 'SecurityError', 'AbortError', 'InvalidStateError', 'NotSupportedError', 'TypeError', 'TimeoutError']);
export const errorCode = (error: unknown) => error instanceof Error && errorNames.has(error.name) ? error.name : 'OperationError';

export function apiStatus() {
  const track = globalThis.MediaStreamTrack?.prototype;
  return { secureContext: isSecureContext, getUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    getSupportedConstraints: typeof navigator.mediaDevices?.getSupportedConstraints === 'function',
    getCapabilities: typeof track?.getCapabilities === 'function', getSettings: typeof track?.getSettings === 'function',
    applyConstraints: typeof track?.applyConstraints === 'function', ImageCapture: Boolean(ImageCapture),
    takePhoto: typeof ImageCapture?.prototype.takePhoto === 'function',
    getPhotoCapabilities: typeof ImageCapture?.prototype.getPhotoCapabilities === 'function',
    getPhotoSettings: typeof ImageCapture?.prototype.getPhotoSettings === 'function' };
}
export function supported() {
  try { return safeSettings(navigator.mediaDevices?.getSupportedConstraints?.() as Bag ?? {}); }
  catch { return {}; }
}
export function browserSummary() {
  const ua = navigator.userAgent;
  const browser = /(?:EdgiOS|EdgA|Edg|CriOS|FxiOS|Chrome|Firefox|Version)\/[\d.]+/.exec(ua)?.[0] ?? 'unknown';
  const platform = /(?:iPhone OS |CPU OS |Android |Windows NT |Mac OS X )\d+[._]?\d*/.exec(ua)?.[0] ?? 'unknown';
  return { browser: browser.replace('Version/', 'Safari/'), platform, engine: /AppleWebKit\/([\d.]+)/.exec(ua)?.[1] ?? null,
    standalone: matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true };
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function withTimeout<T>(operation: Promise<T>, ms: number): Promise<T> {
  let handle = 0;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      handle = window.setTimeout(() => reject(new DOMException('Timed out', 'TimeoutError')), ms);
    })]);
  } finally { clearTimeout(handle); }
}

export class Camera {
  private stream: MediaStream | null = null;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  private identity = '';
  private generation = 0;
  private previousFrame = -1;
  private original: MediaTrackConstraints | null = null;
  fixed: Tuple | null = null;
  fixedConfirmed = false;
  latestError: string | null = null;
  probe: Bag = {};
  photoInfo: Bag = {};

  constructor(readonly video: HTMLVideoElement) {}
  get track() { return this.stream?.getVideoTracks()[0]; }
  get active() { return this.track?.readyState === 'live'; }
  get data(): Bag {
    try { return this.track?.getSettings?.() as Bag ?? {}; } catch { return {}; }
  }
  get caps(): Bag {
    try { return this.track?.getCapabilities?.() as Bag ?? {}; } catch { return {}; }
  }
  get fingerprint() {
    const s = this.data;
    return [this.identity, s.facingMode, s.width, s.height, s.frameRate, s.zoom, s.torch, s.backgroundBlur,
      this.video.videoWidth, this.video.videoHeight].join('|');
  }

  async start(onInterrupted: () => void) {
    this.stop();
    this.latestError = null;
    this.probe = {};
    this.photoInfo = {};
    if (!apiStatus().getUserMedia) return false;
    const request = ++this.generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (request !== this.generation) { stream.getTracks().forEach(track => track.stop()); return false; }
      this.stream = stream;
      const device = this.data.deviceId;
      const identity = typeof device === 'string' && device && globalThis.crypto?.subtle
        ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('LightMeter:' + device))),
          b => b.toString(16).padStart(2, '0')).join('')
        : 'session-' + Math.random().toString(36).slice(2);
      if (request !== this.generation) return false;
      this.identity = identity;
      this.video.srcObject = stream;
      await withTimeout(this.video.play(), 7000);
      if (request !== this.generation) return false;
      this.track?.addEventListener('ended', onInterrupted, { once: true });
      return this.active;
    } catch (error) {
      if (request !== this.generation) return false;
      this.latestError = errorCode(error);
      this.stop();
      return false;
    }
  }
  stop() {
    this.generation++;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.identity = '';
    this.fixed = null;
    this.fixedConfirmed = false;
    this.original = null;
    this.previousFrame = -1;
  }

  sample(point: Point | null) {
    if (!this.active || this.track?.muted || this.video.paused || this.video.readyState < 2 ||
        this.video.currentTime === this.previousFrame || !this.ctx) return null;
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w || !h) return null;
    const scale = 160 / Math.max(w, h);
    const width = Math.round(w * scale), height = Math.round(h * scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.previousFrame = this.video.currentTime;
    this.ctx.drawImage(this.video, 0, 0, width, height);
    const { data } = this.ctx.getImageData(0, 0, width, height);
    return lumaStats(data, width, height, point);
  }

  async setFixed(attestedAperture: number | null, iso?: number, seconds?: number) {
    const track = this.track, s = this.data;
    const modes = this.caps.exposureMode;
    const wanted = trackTuple({
      ...s, iso: iso ?? s.iso,
      exposureTime: seconds === undefined ? s.exposureTime : seconds * 10_000,
    }, attestedAperture);
    if (!track?.applyConstraints || !wanted || !Array.isArray(modes) || !modes.includes('manual')) {
      this.probe.fixed = 'missing-capabilities-or-tuple';
      return false;
    }
    this.original = track.getConstraints();
    const old = this.original;
    try {
      const requested: MediaTrackConstraintSet & Bag = { exposureMode: 'manual', iso: wanted.iso, exposureTime: wanted.time * 10_000 };
      await track.applyConstraints({ ...old, advanced: [...(old.advanced ?? []), requested] });
      await wait(300);
      for (let i = 0; i < 3; i++) {
        if (this.track !== track) return false;
        const read = trackTuple(this.data, attestedAperture);
        if (this.data.exposureMode !== 'manual' || !read || !fixedMatches(wanted, read)) break;
        if (i === 2) {
          this.fixed = read;
          this.fixedConfirmed = true;
          this.probe.fixed = 'readback-matched';
          return true;
        }
        await wait(140);
      }
      this.probe.fixed = 'readback-mismatch';
    } catch (error) { this.probe.fixed = errorCode(error); }
    if (this.track === track) await this.releaseFixed();
    return false;
  }

  async releaseFixed() {
    const track = this.track, original = this.original;
    this.fixed = null;
    this.fixedConfirmed = false;
    this.original = null;
    if (!track?.applyConstraints || !original) return true;
    try {
      await track.applyConstraints(original);
      await wait(250);
      if (this.track !== track) return false;
      if (this.data.exposureMode === 'manual') throw new DOMException('Restart required', 'InvalidStateError');
      return true;
    } catch (error) { this.probe.restore = errorCode(error); return false; }
  }

  async probeConstraint(name: 'pointsOfInterest' | 'exposureCompensation', value: Point[] | number) {
    const track = this.track;
    if (!track?.applyConstraints || this.fixedConfirmed || !(name in this.caps || name in supported())) {
      this.probe[name] = 'unavailable';
      return false;
    }
    const original = track.getConstraints();
    let result = false;
    try {
      await track.applyConstraints({ ...original, advanced: [...(original.advanced ?? []), { [name]: value }] });
      await wait(350);
      if (this.track !== track) return false;
      const read = this.data[name];
      result = typeof value === 'number' ? typeof read === 'number' && Math.abs(read - value) <= 0.05 :
        Array.isArray(read) && read.length > 0 && Math.hypot(read[0].x - value[0].x, read[0].y - value[0].y) <= 0.03;
      this.probe[name] = result ? 'readback-matched' : 'readback-mismatch';
      this.probe[name + 'Readback'] = publicValue(read);
    } catch (error) { this.probe[name] = errorCode(error); }
    finally {
      if (this.track === track) {
        try { await track.applyConstraints(original); }
        catch (error) { this.probe.restore = errorCode(error); this.stop(); }
      }
    }
    return result;
  }

  async photo() {
    if (!this.track || !ImageCapture) throw new DOMException('Unavailable', 'NotSupportedError');
    const capture = new ImageCapture(this.track);
    this.photoInfo = {};
    if (capture.getPhotoCapabilities) {
      try { this.photoInfo.capabilities = safeSettings(await withTimeout(capture.getPhotoCapabilities(), 2500)); }
      catch (error) { this.photoInfo.capabilitiesError = errorCode(error); }
    }
    if (capture.getPhotoSettings) {
      try { this.photoInfo.settings = safeSettings(await withTimeout(capture.getPhotoSettings(), 2500)); }
      catch (error) { this.photoInfo.settingsError = errorCode(error); }
    }
    return withTimeout(capture.takePhoto(), 10000);
  }
}

