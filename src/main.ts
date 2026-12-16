import './style.css';
import { apiStatus, browserSummary, Camera, errorCode, safeSettings, supported } from './camera.ts';
import { button, content, el, escapeHTML as h, input, pressed, select, setValue, show } from './dom.ts';
import { readExif, type ExifResult } from './exif.ts';
import { bellowsEV, clamp, ev100, formatSeconds, ILFORD, ILFORD_URL, parseSeconds, positive, solve, type Film } from './exposure.ts';
import { copy, type Key } from './i18n.ts';
import { absoluteLuma, fixedMatches, fromTuple, median, quality, SPOT_WIDTH, spotPoint, spread, trackTuple, usableAnchor, type Bag, type Luma, type Point, type Reading } from './meter.ts';
import { loadSettings, normalize, saveSettings, type Region } from './settings.ts';

const VERSION = __APP_VERSION__;
const VERSION_LABEL = 'v' + VERSION.replace(/-beta$/, ' Beta');
const storage = { getItem: (key: string) => localStorage.getItem(key), setItem: (key: string, value: string) => localStorage.setItem(key, value) };
let settings = loadSettings(storage);
const lang = (key: Key) => copy[key][settings.lang === 'en' ? 1 : 0];
const video = el<HTMLVideoElement>('video');
const camera = new Camera(video);
let isManual = false;
let spot = false;
let point: Point = { x: 0.5, y: 0.5 };
let cameraMessage: Key = apiStatus().getUserMedia ? 'cameraIdle' : 'noAPI';
let starting = false;
let busy = false;
let attested = false;
let held: Reading | null = null;
let reading: Reading;
let exif: ExifResult | null = null;
let snapshot = false;
let luma: Luma | null = null;
let lumaHistory: number[] = [];
let evHistory: number[] = [];
let frameAt = 0;
let frameError = '';
let lastLog = 0;
const logs: object[] = [];
const errors: object[] = [];
const elapsed = () => Math.round(performance.now());
let lastCameraData: Bag = {};
let lastCapabilities: Bag = {};
let lastFingerprint = '';
let offline = false;

const lens = () => settings.lenses.find(l => l.id === settings.lensId) ?? settings.lenses[0];
const film = () => settings.films.find(f => f.id === settings.filmId) ?? settings.films[0];
const region = (): Region => settings.incident ? 'incident' : spot ? 'spot' : 'average';
const actualPoint = () => spotPoint(point, video.videoWidth || 1, video.videoHeight || 1);
const fixedAperture = () => attested ? settings.phoneLens?.aperture ?? null : null;
const bellows = () => {
  if (!settings.rb || settings.bellowsMode === 'off') return 0;
  return settings.bellowsMode === 'chart' ? settings.chart : bellowsEV(settings.extension, lens().focal);
};

function report(action: string, code: string) {
  errors.push({ elapsedMs: elapsed(), action, code });
  if (errors.length > 50) errors.shift();
}
function save(redraw = true) {
  settings = normalize(settings);
  if (!saveSettings(storage, settings)) notice('saveFailed');
  if (redraw) render();
}
function fallback(status: Key): Reading {
  return { method: 'D', ev: null, raw: null, status, calibrated: false, origin: 'none' };
}
function estimate(method: 'A' | 'B' | 'C', raw: number, status?: Key): Reading {
  const offset = method === 'B' ? 0 : settings.offsets[method];
  const calibrated = offset !== null;
  return { method, raw, ev: raw + (offset ?? 0), calibrated, origin: 'estimated',
    status: status ?? (calibrated ? 'meteredCal' : 'meteredUncal') };
}
function fresh() { return luma !== null && performance.now() - frameAt < 1700 && !document.hidden && camera.active; }
function getReading(): Reading {
  if (isManual) return settings.manualEV === null ? fallback('manualHelp') :
    { method: 'D', ev: settings.manualEV, raw: settings.manualEV, status: 'manualValue', calibrated: false, origin: 'manual' };
  if (snapshot && !settings.incident) {
    if (exif?.ev !== null && exif?.ev !== undefined) return estimate('C', exif.ev, settings.offsets.C === null ? 'stillUncal' : 'stillCal');
    return fallback(exif?.state === 'flash' ? 'stillFlash' : exif?.state === 'error' || exif?.state === 'invalid' ? 'badPhoto' : 'stillMissing');
  }
  if (!camera.active || !fresh()) return fallback(camera.active ? 'warming' : 'noValue');
  if (busy) return fallback('warming');
  const data = camera.data;
  const tuple = trackTuple(data, fixedAperture());
  const fixed = camera.fixed;
  if (camera.fixedConfirmed) {
    if (!fixed || !tuple || data.exposureMode !== 'manual' || !fixedMatches(fixed, tuple)) return fallback('lockLost');
    const area = region();
    const anchor = usableAnchor(settings.anchors, camera.fingerprint, area, fixed, area === 'spot' ? actualPoint() : null);
    const check = quality(luma!, lumaHistory);
    if (check !== 'ready') return fallback(check);
    if (!anchor) return fallback('fixedUncal');
    const value = absoluteLuma(2 ** median(lumaHistory), anchor);
    return value === null ? fallback('range') : estimate('B', value, 'fixedCal');
  }
  if (settings.incident) return fallback('incidentNeed');
  if (spot) return fallback('spotRelative');
  if (!tuple) return fallback('noMetadata');
  if (data.exposureMode !== 'continuous') return fallback('manualCamera');
  if (typeof data.exposureCompensation === 'number' && Math.abs(data.exposureCompensation) > 0.05) return fallback('cameraBias');
  const check = quality(luma!, lumaHistory);
  if (check !== 'ready') return fallback(check);
  if (evHistory.length < 4) return fallback('warming');
  if (spread(evHistory) > 0.28) return fallback('unstable');
  return estimate('A', median(evHistory));
}
function solution(current: Reading) {
  if (current.ev === null) return null;
  return solve({ ev: current.ev, iso: settings.iso, priority: settings.priority, aperture: settings.aperture,
    seconds: settings.seconds, steps: settings.steps, compensation: settings.compensation, nd: settings.nd,
    bellows: bellows(), film: film(), lens: settings.rb ? lens() : null, rb: settings.rb });
}
const signed = (v: number, digits = 1) => (v > 0 ? '+' : '') + v.toFixed(digits);
function translate(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-t]').forEach(node => {
    const key = node.dataset.t as Key;
    if (key in copy) node.textContent = lang(key);
  });
  root.querySelectorAll<HTMLElement>('[data-title]').forEach(node => {
    const label = lang(node.dataset.title as Key);
    node.setAttribute('aria-label', label);
    node.title = label;
  });
  root.querySelectorAll<HTMLElement>('[data-label]').forEach(node => {
    if (node.firstChild?.nodeType === Node.TEXT_NODE) node.firstChild.textContent = lang(node.dataset.label as Key);
  });
}
function render() {
  reading = held ?? getReading();
  const exposure = solution(reading);
  const active = camera.active;
  const viewing = active && video.readyState >= 2;
  show('manual-panel', isManual);
  show('camera-panel', !isManual);
  show('camera-overlay', !viewing);
  show('idle-art', !viewing);
  show('camera-stop', viewing || starting);
  show('target-area', viewing && spot && !settings.incident);
  show('return-live', snapshot && !isManual && !settings.incident);
  el('viewfinder').classList.toggle('active', viewing);
  button('camera-start').disabled = starting || active || !apiStatus().getUserMedia;
  button('native-photo').disabled = !active || busy || !apiStatus().takePhoto || settings.incident;
  button('open-file').disabled = busy || settings.incident;
  button('average').disabled = settings.incident;
  button('spot').disabled = settings.incident;
  content('camera-message', lang(starting ? 'starting' : active ? 'waiting' : cameraMessage));
  const facing = camera.data.facingMode;
  content('view-status-text', lang(viewing ? facing === 'environment' ? 'live' : facing === 'user' ? 'frontCamera' : 'liveUnverified' : 'idle'));
  pressed('mode-meter', !isManual);
  pressed('mode-manual', isManual);
  pressed('average', !spot && !settings.incident);
  pressed('spot', spot && !settings.incident);
  pressed('rb', settings.rb);
  pressed('generic', !settings.rb);
  pressed('av', settings.priority === 'av');
  pressed('tv', settings.priority === 'tv');
  pressed('hold', !!held);
  content('hold-label', lang(held ? 'unhold' : 'hold'));
  button('hold').disabled = isManual || (!held && reading.ev === null);
  content('method', lang(('method' + reading.method) as Key));
  content('ev-value', reading.ev === null ? '—' : reading.ev.toFixed(1));
  content('reading-state', (held ? lang('held') + ' · ' : '') + lang(reading.status as Key));
  let detail = '';
  if (settings.incident && !isManual) detail = lang('incident');
  else if (reading.method === 'A') {
    detail = lang(camera.data.aperture == null && camera.data.fNumber == null && fixedAperture() ? 'sourceAssumed' : 'sourceTrack');
    if (fixedAperture() && settings.phoneLens && camera.data.aperture == null && camera.data.fNumber == null)
      detail += ' · ' + settings.phoneLens.name + ' · f/' + fixedAperture();
  } else if (camera.fixedConfirmed && !isManual && !snapshot) detail = lang('fixedCamera');
  show('reading-detail', !!detail);
  content('reading-detail', detail);
  setValue('iso', settings.iso);
  setValue('aperture', settings.rb ? clamp(settings.aperture, lens().min, lens().max) : settings.aperture);
  setValue('seconds', settings.seconds < 1 ? '1/' + Number((1 / settings.seconds).toFixed(4)) : settings.seconds);
  setValue('manual-ev', settings.manualEV ?? '');
  show('aperture', settings.priority === 'av');
  show('aperture-out', settings.priority === 'tv');
  show('seconds', settings.priority === 'tv');
  show('shutter-out', settings.priority === 'av');
  content('aperture-out', exposure ? 'f/' + Number(exposure.aperture.toPrecision(3)) : '—');
  content('shutter-out', exposure ? formatSeconds(exposure.seconds) : '—');
  content('comp-value', signed(settings.compensation) + ' EV');
  button('comp-minus').disabled = settings.compensation <= -5;
  button('comp-plus').disabled = settings.compensation >= 5;
  const notes: string[] = [];
  if (exposure?.limited) notes.push(lang('limited'));
  if (exposure && Math.abs(exposure.difference) >= 0.045) notes.push(lang('effective') + ' ' + signed(exposure.difference, 2) + ' EV');
  if (exposure?.timeMode) notes.push(lang('tMark'));
  if (settings.rb && settings.priority === 'tv' && exposure && Math.abs(Math.log2(settings.seconds / exposure.seconds)) > 0.015)
    notes.push(lang('shutter') + ' ' + formatSeconds(exposure.seconds));
  content('rounding-feedback', notes.join(' · '));
  show('rounding-feedback', !!notes.length);
  content('film-lens', settings.rb ? 'RB67 ' + settings.model + ' · ' + lens().name : '—');
  content('film-stock', film().kind === 'off' ? lang('noFilm') : film().name);
  content('film-nd', signed(settings.nd) + ' EV');
  content('film-bellows', settings.rb ? signed(bellows()) + ' EV' : '—');
  show('time-mode', !!exposure?.timeMode);
  if (!timerEnd && !timerComplete) content('timer-value', exposure && exposure.seconds >= 1 ? formatSeconds(exposure.seconds) : '—');
  content('timer-note', lang(timerEnd ? 'timer' : exposure?.timeMode ? 'tMark' : 'timerReady'));
  reposition();
}
function clearFrames() {
  luma = null;
  lumaHistory = [];
  evHistory = [];
  frameAt = 0;
  drawHistogram();
}
function drawHistogram() {
  const canvas = el<HTMLCanvasElement>('histogram');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  content('luma-hint', luma ? lang('cameraRelative') + ' · ' + Math.round(luma.mean * 100) + '%' : '—');
  canvas.setAttribute('aria-label', lang('histogram') + (luma ? ' · ' + Math.round(luma.mean * 100) + '%' : ''));
  if (!luma) return;
  const maximum = Math.max(1, ...luma.bins);
  const barWidth = width / luma.bins.length;
  ctx.fillStyle = settings.theme === 'dark' ? '#e8be75' : '#79500e';
  luma.bins.forEach((v, i) => {
    const barHeight = v === 0 ? 0 : Math.max(1, v / maximum * (height - 3));
    ctx.fillRect(i * barWidth + 1, height - barHeight, barWidth - 2, barHeight);
  });
}
function reposition() {
  if (!camera.active || !video.videoWidth || !video.videoHeight) return;
  const box = el('viewfinder'), target = button('target-area');
  const scale = Math.min(box.clientWidth / video.videoWidth, box.clientHeight / video.videoHeight);
  const width = video.videoWidth * scale, height = video.videoHeight * scale;
  Object.assign(target.style, { width: width + 'px', height: height + 'px',
    left: (box.clientWidth - width) / 2 + 'px', top: (box.clientHeight - height) / 2 + 'px' });
  const p = actualPoint();
  Object.assign(el('marker').style, { left: p.x * 100 + '%', top: p.y * 100 + '%', width: Math.min(width, height) * SPOT_WIDTH + 'px' });
}
function tick() {
  if (!camera.active || document.hidden || isManual) return;
  try {
    const cameraData = camera.data;
    lastCameraData = safeSettings(cameraData);
    const fingerprint = camera.fingerprint;
    if (lastFingerprint !== fingerprint) {
      if (lastFingerprint && attested) attested = false;
      lastFingerprint = fingerprint;
      clearFrames();
    }
    const data = camera.sample(region() === 'spot' ? point : null);
    if (data) {
      luma = data;
      frameAt = performance.now();
      lumaHistory.push(Math.log2(Math.max(0.00001, luma.linear)));
      if (lumaHistory.length > 5) lumaHistory.shift();
      const tuple = trackTuple(cameraData, fixedAperture());
      if (tuple && cameraData.exposureMode === 'continuous') {
        evHistory.push(fromTuple(tuple));
        if (evHistory.length > 5) evHistory.shift();
      } else evHistory = [];
      frameError = '';
      drawHistogram();
    } else if (luma && !fresh()) clearFrames();
    render();
    if (elapsed() - lastLog > 2000) {
      lastLog = elapsed();
      const current = getReading();
      logs.push({ elapsedMs: lastLog, region: region(), method: current.method, ev100: current.ev, rawEV100: current.raw,
        status: current.status, meanLuma: luma?.mean ?? null, relativeLuma: luma?.linear ?? null,
        blackFraction: luma?.black ?? null, whiteFraction: luma?.white ?? null });
      if (logs.length > 120) logs.shift();
    }
  } catch (error) {
    const code = errorCode(error);
    if (frameError !== code) report('video-analysis', code);
    frameError = code;
    clearFrames();
    render();
  }
}
function stopCamera() {
  camera.stop();
  starting = false;
  attested = false;
  lastFingerprint = '';
  cameraMessage = apiStatus().getUserMedia ? 'cameraIdle' : 'noAPI';
  held = null;
  clearFrames();
  render();
}
async function startCamera() {
  if (starting) return;
  starting = true;
  snapshot = false;
  render();
  const ok = await camera.start(() => {
    stopCamera();
    cameraMessage = 'paused';
    report('camera', 'track-ended');
    render();
  });
  if (!starting) return;
  starting = false;
  if (ok) {
    lastCapabilities = safeSettings(camera.caps);
    lastFingerprint = camera.fingerprint;
  } else {
    const code = camera.latestError;
    if (code) report('camera-start', code);
    cameraMessage = code === 'NotAllowedError' || code === 'PermissionDeniedError' ? 'denied' : apiStatus().getUserMedia ? 'cameraError' : 'noAPI';
  }
  render();
}
function setMode(manual: boolean) {
  if (manual === isManual) return;
  isManual = manual;
  held = null;
  if (manual) stopCamera();
  content('version', VERSION_LABEL);
  el('nav').setAttribute('aria-label', lang('priority') + ' · LightMeter');
  translate();
  render();
}
function setSpot(wanted: boolean) {
  if (settings.incident) return;
  spot = wanted;
  snapshot = false;
  held = null;
  clearFrames();
  render();
}
async function usePhoto(blob?: Blob) {
  if (busy || settings.incident) return;
  busy = true;
  render();
  notice('processing');
  try {
    exif = await readExif(blob ?? await camera.photo(), blob ? 'file' : 'capture');
    snapshot = true;
    held = null;
    if (exif.state === 'valid') signal();
    else notice(exif.state === 'flash' ? 'stillFlash' : exif.state === 'missing' ? 'stillMissing' : 'badPhoto');
  } catch (error) {
    report('still-capture', errorCode(error));
    exif = { state: 'error', source: 'capture', iso: null, time: null, aperture: null, bias: null, flash: null, ev: null };
    snapshot = true;
    held = null;
    notice('badPhoto');
  } finally {
    busy = false;
    clearFrames();
    render();
  }
}
let toastTimer = 0;
function notice(key: Key) {
  content('toast', lang(key));
  show('toast', true);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => show('toast', false), 3600);
}
let audio: AudioContext | null = null;
function unlockAudio() {
  if (!settings.sound) return;
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => {});
  } catch { /* sound is optional */ }
}
function signal() {
  if (settings.vibration) navigator.vibrate?.(35);
  if (settings.sound && audio && audio.state !== 'closed') {
    const oscillator = audio.createOscillator(), volume = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 440;
    volume.gain.setValueAtTime(0.12, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.16);
  }
}

const dialog = el<HTMLDialogElement>('dialog');
let dialogName: Key | null = null;
function open(title: Key, markup: string) {
  dialogName = title;
  content('dialog-title', lang(title));
  el('dialog-body').innerHTML = markup;
  translate(dialog);
  if (!dialog.open) dialog.showModal();
}
function on(id: string, run: () => void) { el(id).addEventListener('click', run); }
function onForm(id: string, run: () => void) {
  el(id).addEventListener('submit', event => { event.preventDefault(); run(); });
}
const fixed = (n: number | null) => n === null ? '' : h(n);
const note = (key: Key) => '<p class="form-note">' + lang(key) + '</p>';
const formButton = (key: Key, id = '', style = 'secondary') =>
  '<button class="' + style + '"' + (id ? ' id="' + id + '" type="button"' : '') + '>' + lang(key) + '</button>';
const field = (id: string, key: Key | 'ISO' | 'EV100', attrs: string) =>
  '<label class="field" for="' + id + '">' + (key === 'ISO' || key === 'EV100' ? key : lang(key)) + '<input id="' + id + '" ' + attrs + '></label>';
const numberField = (id: string, key: Key | 'ISO' | 'EV100', value: number | null, min: number, max: number, required = false) =>
  field(id, key, 'type="number" step="any" inputmode="decimal" min="' + min + '" max="' + max + '" value="' + fixed(value) + '"' + (required ? ' required' : ''));
const opt = (value: string, label: string, current: string) => '<option value="' + h(value) + '"' +
  (value === current ? ' selected' : '') + '>' + h(label) + '</option>';
const picker = (id: string, key: Key, options: string[]) => '<label class="field" for="' + id + '">' + lang(key) +
  '<select id="' + id + '">' + options.join('') + '</select></label>';
const checkbox = (id: string, key: Key, checked: boolean, disabled = false) => '<label class="check"><input id="' + id +
  '" type="checkbox"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + lang(key) + '</label>';

function settingsDialog() {
  open('settings',
    '<section class="dialog-section"><h3>' + lang('appearance') + '</h3><div class="form-grid">' +
    picker('language', 'language', [opt('ja','日本語',settings.lang), opt('en','English',settings.lang)]) +
    picker('theme', 'theme', [opt('dark',lang('dark'),settings.theme),opt('light',lang('light'),settings.theme)]) +
    picker('increments','increments',[1,2,3].map(n => opt(String(n), (n === 1 ? '1' : '1/' + n) + ' EV', String(settings.steps)))) +
    '</div>' + checkbox('sound','sound',settings.sound) + checkbox('vibration','vibration',settings.vibration,typeof navigator.vibrate !== 'function') +
    '<div class="inline">' + formButton('calibration','open-calibration') + formButton('diagnostics','settings-diagnostics') + '</div></section>' +
    '<form id="phone-form" class="dialog-section"><h3>' + lang('fixedProfile') + '</h3>' + note('fixedProfileHelp') +
    '<div class="form-grid">' +
    field('phone-name','lensName','maxlength="80" required value="' + h(settings.phoneLens?.name ?? '') + '"') +
    numberField('phone-f','aperture',settings.phoneLens?.aperture ?? null,0.7,32,true) + '</div>' +
    field('phone-source','sourceUrl','type="url" maxlength="240" required value="' + h(settings.phoneLens?.source ?? '') + '"') +
    checkbox('attest','attest',attested,!camera.active || !settings.phoneLens) +
    '<div class="inline">' + formButton('save') + formButton('reset','reset-phone','subtle') + '</div></form>' +
    '<section class="dialog-section"><h3>' + lang('incident') + '</h3>' + note('incidentHelp') +
    checkbox('incident-enable','incidentEnable',settings.incident) + '</section>');
  select('language').onchange = () => {
    settings.lang = select('language').value === 'ja' ? 'ja' : 'en';
    document.documentElement.lang = settings.lang;
    translate();
    save();
    settingsDialog();
    select('language').focus();
  };
  select('theme').onchange = () => {
    settings.theme = select('theme').value === 'light' ? 'light' : 'dark';
    applyTheme();
    save();
  };
  select('increments').onchange = () => {
    settings.steps = Number(select('increments').value) as 1 | 2 | 3;
    settings.compensation = Math.round(settings.compensation * settings.steps) / settings.steps;
    save();
  };
  input('sound').onchange = () => { settings.sound = input('sound').checked; save(); unlockAudio(); };
  input('vibration').onchange = () => { settings.vibration = input('vibration').checked; save(); };
  input('incident-enable').onchange = () => {
    settings.incident = input('incident-enable').checked;
    held = null; snapshot = false; clearFrames(); save();
  };
  input('attest').onchange = () => { attested = input('attest').checked; held = null; clearFrames(); render(); };
  on('open-calibration', calibrationDialog);
  on('settings-diagnostics', diagnosticDialog);
  on('reset-phone', () => {
    settings.phoneLens = null; attested = false; held = null; clearFrames(); save(); settingsDialog(); notice('resetDone');
  });
  onForm('phone-form', () => {
    const source = input('phone-source').value.trim();
    if (!source.startsWith('https://') || !input('phone-name').value.trim()) { notice('invalid'); return; }
    settings.phoneLens = { name: input('phone-name').value.trim(), aperture: input('phone-f').valueAsNumber, source };
    attested = false; held = null; clearFrames(); save(); settingsDialog(); notice('saved');
  });
}

function calibrationDialog() {
  const tuple = trackTuple(camera.data, fixedAperture());
  open('calibration',
    '<section class="dialog-section">' + note('methodHelp') + note('sourceAccuracy') + '</section>' +
    '<form id="offsets-form" class="dialog-section">' + note('offsetsHelp') + '<div class="form-grid">' +
    numberField('offset-a','aOffset',settings.offsets.A,-10,10) + numberField('offset-c','cOffset',settings.offsets.C,-10,10) +
    '</div><div class="inline">' + formButton('save') + formButton('reset','reset-offsets','subtle') + '</div></form>' +
    '<form id="camera-fixed-form" class="dialog-section"><h3>' + lang('fixedControls') + '</h3>' + note('fixedHelp') +
    '<div class="form-grid">' + numberField('fixed-iso','ISO',tuple?.iso ?? null,1,1000000) +
    numberField('fixed-time','seconds',tuple?.time ?? null,0.000001,60) + '</div><div class="inline">' +
    formButton(camera.fixedConfirmed ? 'unlockCamera' : 'lockCamera') + '</div></form>' +
    '<form id="anchor-form" class="dialog-section"><h3>' + lang('anchor') + '</h3>' + note('anchorHelp') +
    '<p class="form-note">' + lang(region()) + '</p>' + numberField('anchor-ev','EV100',null,-30,35,true) +
    '<div class="inline">' + formButton('save') + formButton('reset','reset-anchors','subtle') + '</div></form>');
  el('camera-fixed-form').querySelector('button')!.disabled = !camera.active || busy;
  onForm('offsets-form', () => {
    settings.offsets = { A: Number.isNaN(input('offset-a').valueAsNumber) ? null : input('offset-a').valueAsNumber,
      C: Number.isNaN(input('offset-c').valueAsNumber) ? null : input('offset-c').valueAsNumber };
    held = null; save(); notice('saved');
  });
  on('reset-offsets', () => {
    settings.offsets = { A:null,C:null }; held = null; save(); calibrationDialog(); notice('resetDone');
  });
  on('reset-anchors', () => {
    settings.anchors = []; held = null; save(); notice('resetDone');
  });
  onForm('camera-fixed-form', () => {
    const iso = input('fixed-iso').valueAsNumber || undefined;
    const time = input('fixed-time').valueAsNumber || undefined;
    const releasing = camera.fixedConfirmed;
    busy = true; held = null; snapshot = false; clearFrames(); calibrationDialog(); render();
    notice('fixedCheck');
    void (async () => {
      try {
        const ok = releasing ? await camera.releaseFixed() : await camera.setFixed(fixedAperture(), iso, time);
        if (!ok) {
          report('camera-fixed', String(camera.probe.fixed ?? camera.probe.restore ?? 'failed'));
          if (releasing || camera.probe.restore) { stopCamera(); notice('refreshCamera'); }
          else notice('fixedFailed');
        } else notice(releasing ? 'resetDone' : 'fixedCamera');
      } catch (error) {
        report('camera-fixed', errorCode(error)); stopCamera(); notice('cameraError');
      } finally {
        busy = false; clearFrames(); render();
        if (dialogName === 'calibration') calibrationDialog();
      }
    })();
  });
  onForm('anchor-form', () => {
    const current = camera.fixed;
    const now = trackTuple(camera.data, fixedAperture());
    if (!camera.fixedConfirmed || !current || !now || !fixedMatches(current, now) || camera.data.exposureMode !== 'manual' ||
        !fresh() || !luma || quality(luma, lumaHistory) !== 'ready') { notice('badAnchor'); return; }
    const area = region();
    const center = area === 'spot' ? actualPoint() : null;
    const fingerprint = camera.fingerprint;
    const previous = usableAnchor(settings.anchors, fingerprint, area, current, center);
    settings.anchors = [{
      fingerprint, region: area, ev: input('anchor-ev').valueAsNumber, luma: 2 ** median(lumaHistory),
      iso: current.iso, time: current.time, aperture: current.aperture, x: center?.x ?? null, y: center?.y ?? null,
    }, ...settings.anchors.filter(item => item !== previous)].slice(0, 24);
    held = null; save(); notice('saved');
  });
}

function filmDialog() {
  const selectedFilm = film();
  open('configure',
    '<form id="profile-form" class="dialog-section"><h3>' + lang('filmTools') + '</h3><div class="form-grid">' +
    picker('lens-select','lens',settings.lenses.map(item => opt(item.id,item.name,settings.lensId))) +
    picker('body-model','cameraModel',['Pro','Pro-S','Pro-SD'].map(model => opt(model,model,settings.model))) +
    picker('film-select','film',settings.films.map(item => opt(item.id,item.kind === 'off' ? lang('noFilm') : item.name,settings.filmId))) +
    numberField('nd-stops','ndStops',settings.nd,0,20,true) +
    picker('bellows-select','bellows',[opt('off',lang('off'),settings.bellowsMode),opt('length',lang('byLength'),settings.bellowsMode),
      opt('chart',lang('chart'),settings.bellowsMode)]) +
    numberField('extension','extension',settings.extension,0,500,true) + numberField('chart','chart',settings.chart,0,10,true) +
    '</div>' + note('bellowsHelp') + formButton('save') + '</form>' +
    '<form id="lens-form" class="dialog-section"><h3>' + lang('newLens') + '</h3>' +
    field('lens-name','lensName','required maxlength="80" value="' + h(settings.lensId === 'kl127' ? '' : lens().name) + '"') +
    '<div class="form-grid triple">' + numberField('lens-focal','focal',lens().focal,1,2000,true) +
    numberField('lens-min','minAperture',lens().min,0.7,128,true) + numberField('lens-max','maxAperture',lens().max,0.7,128,true) +
    '</div>' + formButton('save') + '</form>' +
    '<form id="film-form" class="dialog-section"><h3>' + lang('newFilm') + '</h3>' +
    field('film-name','filmName','required maxlength="80" value="' + h(selectedFilm.name) + '"') + '<div class="form-grid">' +
    picker('film-kind','selectProfile',[opt('ilford',lang('ilford'),selectedFilm.kind),opt('manual',lang('manualCorrection'),selectedFilm.kind)]) +
    picker('ilford-stock','film',Object.keys(ILFORD).map(stock => opt(stock,stock,selectedFilm.stock))) +
    numberField('manual-correction','manualCorrection',selectedFilm.ev,0,10,true) +
    numberField('film-threshold','threshold',selectedFilm.threshold,0,86400,true) + '</div>' +
    '<p class="form-note"><a href="' + ILFORD_URL + '" target="_blank" rel="noopener noreferrer">' + lang('filmSource') + '</a></p>' +
    formButton('save') + '</form>');
  const mode = () => {
    const choice = select('bellows-select').value;
    input('extension').disabled = choice !== 'length';
    input('chart').disabled = choice !== 'chart';
    input('extension').parentElement!.hidden = choice !== 'length';
    input('chart').parentElement!.hidden = choice !== 'chart';
  };
  mode(); select('bellows-select').onchange = mode;
  const filmKind = () => {
    const manual = select('film-kind').value === 'manual';
    select('ilford-stock').parentElement!.hidden = manual;
    input('manual-correction').parentElement!.hidden = !manual;
    input('film-threshold').parentElement!.hidden = !manual;
  };
  filmKind(); select('film-kind').onchange = filmKind;
  onForm('profile-form', () => {
    settings.model = select('body-model').value as typeof settings.model;
    settings.lensId = select('lens-select').value;
    settings.filmId = select('film-select').value;
    settings.nd = input('nd-stops').valueAsNumber;
    settings.bellowsMode = select('bellows-select').value as typeof settings.bellowsMode;
    settings.extension = input('extension').valueAsNumber;
    settings.chart = input('chart').valueAsNumber;
    save(); filmDialog(); notice('saved');
  });
  onForm('lens-form', () => {
    const name = input('lens-name').value.trim();
    const min = input('lens-min').valueAsNumber, max = input('lens-max').valueAsNumber;
    if (!name || min > max) { notice('invalid'); return; }
    const id = settings.lenses.find(l => l.name === name && l.id !== 'kl127')?.id ?? newId();
    settings.lenses = [...settings.lenses.filter(l => l.id !== id), { id, name, focal: input('lens-focal').valueAsNumber, min, max }];
    settings.lensId = id; save(); filmDialog(); notice('saved');
  });
  onForm('film-form', () => {
    const name = input('film-name').value.trim();
    if (!name) { notice('invalid'); return; }
    const id = settings.films.find(f => f.name === name && f.id !== 'off')?.id ?? newId();
    const next: Film = { id, name, kind: select('film-kind').value === 'manual' ? 'manual' : 'ilford',
      stock: select('ilford-stock').value as Film['stock'], ev: input('manual-correction').valueAsNumber, threshold: input('film-threshold').valueAsNumber };
    settings.films = [...settings.films.filter(f => f.id !== id), next];
    settings.filmId = id; save(); filmDialog(); notice('saved');
  });
}
const newId = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
function diagnostics() {
  const live = camera.active ? safeSettings(camera.data) : lastCameraData;
  const activeReading = getReading();
  return {
    schema: 1, version: VERSION, browser: browserSummary(), api: apiStatus(), supportedConstraints: supported(),
    camera: { active: camera.active, capabilities: camera.active ? safeSettings(camera.caps) : lastCapabilities, settings: live,
      exposure: { iso: live.iso ?? null, exposureTime100us: live.exposureTime ?? null,
        exposureSeconds: typeof live.exposureTime === 'number' ? live.exposureTime / 10000 : null,
        aperture: live.aperture ?? live.fNumber ?? null, attestedAperture: fixedAperture(),
        exposureMode: live.exposureMode ?? null, exposureCompensation: live.exposureCompensation ?? null },
      fixed: camera.fixedConfirmed, fixedTuple: camera.fixed, probe: camera.probe, photo: camera.photoInfo, lastError: camera.latestError },
    exif, reading: { live: activeReading, displayed: held ?? activeReading, held: !!held, region: region(),
      spot: region() === 'spot' ? actualPoint() : null, luma: fresh() ? luma : null,
      histogramScope: 'selected-area', timeSinceFrameMs: frameAt ? elapsed() - Math.round(frameAt) : null,
      temporalLumaSpreadEV: lumaHistory.length > 1 ? spread(lumaHistory) : null },
    exposureCalculation: { iso: settings.iso, exposureCompensationEV: settings.compensation, priority: settings.priority,
      ndEV: settings.nd, bellowsEV: bellows(), solution: solution(held ?? activeReading) },
    calibration: { offsets: settings.offsets, anchors: settings.anchors.map(a => ({
      region: a.region, ev100: a.ev, relativeLuma: a.luma, iso: a.iso, exposureSeconds: a.time,
      aperture: a.aperture, x: a.x, y: a.y,
    })) },
    measurementLog: logs, errors,
  };
}
function diagnosticDialog() {
  open('diagnostics', note('diagnosticsHelp') + note('relativeScope') + note('sourceAccuracy') +
    '<div class="inline">' + formButton('refresh','diag-refresh') + formButton('copy','diag-copy') +
    formButton('json','diag-json') + formButton('calibration','diag-calibration') + '</div>' +
    '<textarea id="diagnostic-text" class="diagnostic-text" readonly spellcheck="false" data-title="diagnostics"></textarea>' +
    '<section class="dialog-section">' + note('probeHelp') + '<div class="inline">' +
    formButton('probeBias','diag-bias') + formButton('probePoi','diag-poi') + '</div></section>');
  const refresh = () => { el<HTMLTextAreaElement>('diagnostic-text').value = JSON.stringify(diagnostics(), null, 2); };
  refresh();
  on('diag-refresh', refresh);
  on('diag-calibration', calibrationDialog);
  on('diag-copy', () => {
    const area = el<HTMLTextAreaElement>('diagnostic-text');
    void (async () => {
      try { await navigator.clipboard.writeText(area.value); notice('copied'); }
      catch { area.focus(); area.select(); notice(document.execCommand('copy') ? 'copied' : 'copyFail'); }
    })();
  });
  on('diag-json', () => {
    const url = URL.createObjectURL(new Blob([el<HTMLTextAreaElement>('diagnostic-text').value], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'lightmeter-diagnostics.json'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
  const probe = async (name: 'pointsOfInterest' | 'exposureCompensation', value: Point[] | number) => {
    busy = true;
    button('diag-bias').disabled = button('diag-poi').disabled = true;
    try {
      const ok = await camera.probeConstraint(name, value);
      notice(ok ? 'match' : 'mismatch');
      if (!ok) report(name, String(camera.probe[name] ?? 'failed'));
    } finally {
      busy = false; clearFrames(); render();
      if (dialogName === 'diagnostics') diagnosticDialog();
    }
  };
  button('diag-bias').disabled = button('diag-poi').disabled = !camera.active || camera.fixedConfirmed || busy;
  on('diag-bias', () => {
    const range = camera.caps.exposureCompensation as { min?: number; max?: number; step?: number } | undefined;
    const current = typeof camera.data.exposureCompensation === 'number' ? camera.data.exposureCompensation : 0;
    const step = positive(range?.step) ? range.step : 0.5;
    let value = clamp(current + step, range?.min ?? -1, range?.max ?? 1);
    if (Math.abs(value - current) < 0.075) value = clamp(current - step, range?.min ?? -1, range?.max ?? 1);
    if (Math.abs(value - current) < 0.075) { notice('mismatch'); return; }
    void probe('exposureCompensation', value);
  });
  on('diag-poi', () => void probe('pointsOfInterest', [{ x: 0.35, y: 0.65 }]));
}

function validationDialog() {
  const steps: [Key, Key][] = [
    ['cameraStart', 'validationStart'],
    ['validationMethod', 'validationMethodHelp'],
    ['validationLight', 'validationLightHelp'],
    ['validationSpot', 'validationSpotHelp'],
    ['validationCopy', 'validationCopyHelp'],
    ['validationCompare', 'validationCompareHelp'],
  ];
  open('validationGuide', note('validationIntro') + note('sourceAccuracy') + '<ol class="validation-list">' + steps.map(([title, description]) =>
    '<li><h3>' + lang(title) + '</h3>' + note(description) + '</li>').join('') + '</ol>');
}
let timerEnd = 0;
let timerComplete = false;
let timerInterval = 0;
let timerRequested = 30;
function timerTick() {
  const left = timerEnd ? Math.max(0, (timerEnd - Date.now()) / 1000) : timerComplete ? 0 : timerRequested;
  const clock = left === 0 ? '00:00' : left < 1 ? left.toFixed(1) + 's' : formatSeconds(Math.ceil(left * 10) / 10);
  if (dialogName === 'timerSetting') content('timer-count', clock);
  if (timerEnd || timerComplete) content('timer-value', clock);
  if (timerEnd && left === 0) {
    timerEnd = 0;
    timerComplete = true;
    clearInterval(timerInterval);
    signal(); notice('timerDone');
    if (dialogName === 'timerSetting') timerDialog(false);
  }
}
function timerDialog(useCurrent = true) {
  const exposure = solution(reading);
  if (useCurrent && !timerEnd) {
    timerComplete = false;
    if (exposure && exposure.seconds >= 1 && exposure.seconds <= 86400) timerRequested = Number(exposure.seconds.toFixed(3));
  }
  open('timerSetting', '<div class="timer-large" id="timer-count"></div><form id="timer-form" class="form-stack">' +
    numberField('timer-seconds','timerCustom',timerRequested,0.1,86400,true) + '<div class="inline">' +
    formButton('timerStart') + formButton('timerCancel','timer-cancel') + '</div></form>' +
    note('timerHelp') + (exposure?.timeMode || (settings.rb && timerRequested > 1) ? note('tHelp') : ''));
  input('timer-seconds').disabled = !!timerEnd;
  button('timer-cancel').disabled = !timerEnd;
  el('timer-form').querySelector('button')!.disabled = !!timerEnd;
  onForm('timer-form', () => {
    unlockAudio();
    timerRequested = input('timer-seconds').valueAsNumber;
    timerEnd = Date.now() + timerRequested * 1000;
    timerComplete = false;
    clearInterval(timerInterval);
    timerInterval = window.setInterval(timerTick, 125);
    timerDialog(false);
    timerTick();
  });
  on('timer-cancel', () => {
    timerEnd = 0; timerComplete = false; clearInterval(timerInterval); render(); timerDialog(false);
  });
  timerTick();
}
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.theme === 'dark' ? '#111312' : '#eeeee8');
  drawHistogram();
}

on('camera-start', () => void startCamera());
on('camera-stop', stopCamera);
on('mode-meter', () => setMode(false));
on('mode-manual', () => setMode(true));
on('average', () => setSpot(false));
on('spot', () => setSpot(true));
on('generic', () => { settings.rb = false; save(); });
on('rb', () => { settings.rb = true; save(); });
on('av', () => { settings.priority = 'av'; save(); });
on('tv', () => { settings.priority = 'tv'; save(); });
on('comp-minus', () => adjustComp(-1));
on('comp-plus', () => adjustComp(1));
function adjustComp(direction: number) {
  settings.compensation = clamp((Math.round(settings.compensation * settings.steps) + direction) / settings.steps, -5, 5);
  save();
}
on('hold', () => {
  if (held) held = null;
  else if (reading.ev !== null && !isManual) {
    held = { ...reading };
    unlockAudio(); signal();
  }
  render();
});
on('return-live', () => { snapshot = false; held = null; render(); });
on('open-file', () => { unlockAudio(); input('photo-input').click(); });
on('native-photo', () => { unlockAudio(); void usePhoto(); });
input('photo-input').onchange = () => {
  const file = input('photo-input').files?.[0];
  if (file) void usePhoto(file);
  input('photo-input').value = '';
};
button('target-area').addEventListener('click', event => {
  const rect = button('target-area').getBoundingClientRect();
  point = event.detail === 0 ? { x: 0.5, y: 0.5 } :
    { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  setSpot(true);
});
button('target-area').addEventListener('keydown', event => {
  const directions: Record<string, Point> = { ArrowLeft:{x:-1,y:0}, ArrowRight:{x:1,y:0}, ArrowUp:{x:0,y:-1}, ArrowDown:{x:0,y:1} };
  const d = directions[event.key];
  if (!d) return;
  event.preventDefault();
  point = { x: clamp(point.x + d.x * 0.035, 0, 1), y: clamp(point.y + d.y * 0.035, 0, 1) };
  setSpot(true);
});
function editExposure(id: 'iso' | 'aperture' | 'seconds') {
  const value = id === 'seconds' ? parseSeconds(input(id).value) : input(id).valueAsNumber;
  const min = id === 'iso' ? 25 : id === 'aperture' ? settings.rb ? lens().min : 0.7 : settings.rb ? 1/400 : 1/32000;
  const max = id === 'iso' ? 6400 : id === 'aperture' ? settings.rb ? lens().max : 128 : 86400;
  if (!positive(value)) notice('invalid');
  else settings[id] = clamp(value, min, max);
  input(id).blur();
  save();
}
for (const field of ['iso','aperture','seconds'] as const) {
  input(field).onchange = () => editExposure(field);
  input(field).onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); input(field).blur(); } };
}
onForm('shooting', () => {});
onForm('ev-form', () => { settings.manualEV = input('manual-ev').valueAsNumber; input('manual-ev').blur(); save(); });
onForm('reference-form', () => {
  const seconds = parseSeconds(input('ref-time').value);
  const ev = ev100(input('ref-iso').valueAsNumber, seconds, input('ref-aperture').valueAsNumber);
  if (!positive(seconds) || !Number.isFinite(ev) || ev < -30 || ev > 35) { notice('invalid'); return; }
  settings.manualEV = ev;
  save();
});
on('manual-clear', () => { settings.manualEV = null; save(); });
on('method', () => { if (reading.method === 'D' && !isManual && !camera.active && !snapshot) setMode(true); else calibrationDialog(); });
on('open-settings', settingsDialog);
on('open-validation', validationDialog);
on('open-film', filmDialog);
on('open-diagnostics', diagnosticDialog);
on('timer-use', () => timerDialog());
on('close-dialog', () => dialog.close());
dialog.addEventListener('close', () => { dialogName = null; });
on('install-help', () => open('install', note('installHelp') + note(offline ? 'offlineReady' : 'offlineWait')));
window.addEventListener('resize', reposition);
window.addEventListener('pagehide', () => { if (camera.active || starting) stopCamera(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearFrames();
  else { render(); timerTick(); }
});
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let pending: ServiceWorker | null = null;
  let reload = false;
  on('update-app', () => {
    if (pending?.state !== 'installed') return;
    reload = true;
    pending.postMessage({ type:'SKIP_WAITING' });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    offline = true;
    pending = null;
    show('update-app', false);
    if (reload) location.reload();
  });
  void navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).then(reg => {
    function watch() {
      const waiting = reg.waiting;
      const current = navigator.serviceWorker.controller;
      pending = current && waiting && waiting !== current && waiting.state === 'installed' ? waiting : null;
      show('update-app', pending !== null);
    }
    watch();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', watch));
    void navigator.serviceWorker.ready.then(() => { offline = true; });
  }).catch(error => report('service-worker', errorCode(error)));
}
document.documentElement.lang = settings.lang;
translate();
applyTheme();
content('version', VERSION_LABEL);
button('timer-use').disabled = false;
render();
setInterval(tick, 235);

