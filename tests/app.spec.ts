import { expect, test, type Page } from '@playwright/test';
import { jpegExif } from './exif-fixture.mjs';

async function mockCamera(page: Page, variant: 'unsupported' | 'denied' | 'preview' | 'metadata' | 'ignored' = 'metadata') {
  await page.addInitScript(({ mode, photoBytes }) => {
    if (mode === 'unsupported') {
      Object.defineProperty(navigator, 'mediaDevices', { configurable:true, value:undefined });
      return;
    }
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, 'mediaDevices', { configurable:true, value:{ getSupportedConstraints: () => ({}) } });
    }
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable:true, value: async () => {
        if (mode === 'denied') throw new DOMException('denied fixture', 'NotAllowedError');
        const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
        const ctx = canvas.getContext('2d')!;
        let frame = 0;
        let light = 0;
        const changeLight = (event: Event) => { light = (event as CustomEvent<number>).detail; };
        window.addEventListener('fixture-light', changeLight);
        function draw() {
          const sky = ctx.createLinearGradient(0,0,0,360);
          sky.addColorStop(0,'#626e76'); sky.addColorStop(0.55,'#ad8a75'); sky.addColorStop(1,'#747468');
          ctx.fillStyle = sky; ctx.fillRect(0,0,640,360);
          ctx.fillStyle = '#56615a'; ctx.beginPath(); ctx.moveTo(0,208); ctx.lineTo(115,147); ctx.lineTo(192,172);
          ctx.lineTo(315,126); ctx.lineTo(440,200); ctx.lineTo(523,156); ctx.lineTo(640,204); ctx.lineTo(640,360);
          ctx.lineTo(0,360); ctx.closePath(); ctx.fill();
          const ground = ctx.createLinearGradient(0,220,0,360); ground.addColorStop(0,'#748378'); ground.addColorStop(1,'#475750');
          ctx.fillStyle = ground; ctx.beginPath(); ctx.moveTo(0,268); ctx.quadraticCurveTo(250,209,640,242); ctx.lineTo(640,360);
          ctx.lineTo(0,360); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#bcb09e'; ctx.fillRect(272,130,100,113);
          ctx.fillStyle = '#6a584f'; ctx.fillRect(304,161,36,64);
          ctx.fillStyle = '#928678'; ctx.fillRect(275,133,94,7);
          ctx.fillStyle = frame++ % 2 ? '#988675' : '#938372'; ctx.fillRect(3,3,2,2);
          if (light > 0) {
            ctx.fillStyle = 'rgba(0,0,0,' + light + ')';
            ctx.fillRect(0,0,640,360);
          }
        }
        draw();
        let stream: { getVideoTracks(): object[]; getTracks(): object[] };
        let track: { readyState: string };
        if (canvas.captureStream) {
          const captured = canvas.captureStream(20);
          stream = captured;
          track = captured.getVideoTracks()[0];
        } else {
          // Playwright WebKit on Windows has no MediaStream implementation.
          // Feed the same synthetic frames to the normal Canvas analysis path.
          const video = document.querySelector('video')!;
          const simulated = Object.assign(new EventTarget(), { readyState: 'live', muted: false,
            stop() { this.readyState = 'ended'; } });
          track = simulated;
          stream = { getVideoTracks: () => [simulated], getTracks: () => [simulated] };
          let attached: unknown;
          Object.defineProperties(video, {
            srcObject: { configurable:true, get:() => attached, set:value => { attached = value; } },
            paused: { configurable:true, get:() => !attached },
            currentTime: { configurable:true, get:() => frame / 20 },
            readyState: { configurable:true, get:() => attached ? 4 : 0 },
            videoWidth: { configurable:true, get:() => 640 },
            videoHeight: { configurable:true, get:() => 360 },
            play: { configurable:true, value:async () => { video.poster = canvas.toDataURL(); } },
          });
          CanvasRenderingContext2D.prototype.drawImage = function(source: CanvasImageSource, ...coordinates: number[]) {
            Reflect.apply(drawImage, this, [source === video ? canvas : source, ...coordinates]);
          };
        }
        const timer = setInterval(() => {
          if (track.readyState === 'ended') {
            clearInterval(timer);
            window.removeEventListener('fixture-light', changeLight);
          } else draw();
        }, 50);
        const base = { facingMode:'environment', width:640, height:360, frameRate:20, deviceId:'private-device-id', groupId:'private-group-id', label:'private-label' };
        const auto = { ...base, exposureMode:'continuous', exposureTime:80, iso:100, aperture:8, exposureCompensation:0 };
        let settings = { ...auto };
        let constraints: MediaTrackConstraints = {};
        Object.defineProperties(track, {
          getSettings:{ value: () => mode === 'preview' ? { ...base, exposureMode:'continuous' } : { ...settings } },
          getCapabilities:{ value: () => mode === 'preview' ? {} : {
            exposureMode:['manual','continuous'], exposureTime:{min:1,max:10000,step:1}, iso:{ min:25,max:4096,step:1 },
            exposureCompensation:{ min:-2,max:2,step:0.5 }, pointsOfInterest:true, deviceId:'private-device-id', label:'private-label',
          } },
          getConstraints:{ value: () => constraints },
          applyConstraints:{ value: async (value: MediaTrackConstraints) => {
            constraints = value;
            settings = mode === 'ignored' ? { ...auto } : Object.assign({}, auto, ...(value.advanced ?? []));
          } },
        });
        return stream;
      },
    });
    class FixtureCapture {
      async takePhoto() {
        return new Blob([new Uint8Array(photoBytes)], { type:'image/jpeg' });
      }
      async getPhotoSettings() { return { imageWidth:640,imageHeight:360 }; }
    }
    Object.defineProperty(window,'ImageCapture',{ configurable:true,value:FixtureCapture });
  }, { mode:variant, photoBytes:[...jpegExif()] });
}
const start = (page: Page) => page.locator('#camera-start').click();
const diagnostics = async (page: Page) => {
  await page.locator('#open-diagnostics').click();
  const text = await page.locator('#diagnostic-text').inputValue();
  return { data: JSON.parse(text), text };
};

test('responsive calculator, language, preferences, exposure and timer persist where expected', async ({ page }) => {
  const external: string[] = [];
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/')) external.push(request.url()); });
  await page.goto('');
  await expect(page.locator('h1')).toHaveText('露出計');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#mode-manual').click();
  await page.locator('#manual-ev').fill('12');
  await page.locator('#ev-form button').click();
  await expect(page.locator('#ev-value')).toHaveText('12.0');
  await expect(page.locator('#shutter-out')).toHaveText('1/60');
  await page.locator('#iso').fill('400');
  await page.locator('#iso').press('Tab');
  await expect(page.locator('#shutter-out')).toHaveText('1/250');
  await page.locator('#open-settings').click();
  await page.locator('#language').selectOption('en');
  await page.locator('#theme').selectOption('light');
  await page.locator('#increments').selectOption('2');
  await page.locator('#close-dialog').click();
  await expect(page.locator('h1')).toHaveText('Exposure meter');
  await page.locator('#comp-plus').click();
  await expect(page.locator('#comp-value')).toHaveText('+0.5 EV');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.locator('#mode-manual').click();
  await expect(page.locator('#iso')).toHaveValue('400');
  await expect(page.locator('#ev-value')).toHaveText('12.0');
  await page.locator('#reference-form button').first().click();
  await expect(page.locator('#ev-value')).toHaveText('13.0');
  await page.locator('#timer-use').click();
  await page.locator('#timer-seconds').fill('0.3');
  await page.locator('#timer-form button').first().click();
  await expect(page.locator('#timer-count')).toHaveText('00:00');
  await page.locator('#close-dialog').click();
  await page.setViewportSize({ width:320,height:720 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth)).toBe(true);
  await page.locator('#open-validation').click();
  await expect(page.locator('#dialog-title')).toHaveText('First camera check');
  expect(external).toEqual([]);
});

test('missing camera API exposes manual fallback', async ({ page }, info) => {
  await mockCamera(page,'unsupported');
  await page.goto('');
  await expect(page.locator('#camera-start')).toBeDisabled();
  await expect(page.locator('#camera-message')).toContainText('HTTPS');
  if (info.project.name === 'iphone-size-webkit') {
    await page.screenshot({ path:'docs/screenshots/preflight/09-camera-unavailable.png', fullPage:true, scale:'css' });
  }
  await page.locator('#method').click();
  await expect(page.locator('#manual-panel')).toBeVisible();
});

test('permission denial keeps calculator usable and records a sanitized error', async ({ page }) => {
  await mockCamera(page,'denied'); await page.goto(''); await start(page);
  await expect(page.locator('#camera-message')).toContainText('許可されていません');
  const { data, text } = await diagnostics(page);
  expect(data.errors[0].code).toBe('NotAllowedError');
  expect(text).not.toContain('denied fixture');
  await page.locator('#close-dialog').click();
  await page.locator('#mode-manual').click();
  await page.locator('#manual-ev').fill('9.3');
  await page.locator('#ev-form button').click();
  await expect(page.locator('#ev-value')).toHaveText('9.3');
});

test('synthetic live track reports A, holds reading and checks spot independently', async ({ page }) => {
  await mockCamera(page); await page.goto(''); await start(page);
  await expect(page.locator('#method')).toContainText('A ·');
  await expect(page.locator('#ev-value')).toHaveText('13.0');
  await page.locator('#hold').click();
  await expect(page.locator('#hold')).toHaveAttribute('aria-pressed','true');
  const { data, text } = await diagnostics(page);
  expect(data.reading.held).toBe(true);
  expect(data.camera.exposure.exposureSeconds).toBe(0.008);
  expect(data.reading.luma.samples).toBeGreaterThan(0);
  expect(text).not.toMatch(/private-device-id|private-group-id|private-label/);
  const download = page.waitForEvent('download');
  await page.locator('#diag-json').click();
  expect((await download).suggestedFilename()).toBe('lightmeter-diagnostics.json');
  await page.locator('#close-dialog').click();
  await page.locator('#spot').click();
  await page.locator('#target-area').click({ position:{ x:90,y:80 } });
  await expect(page.locator('#marker')).toBeVisible();
  await expect(page.locator('#reading-state')).toContainText('部分輝度のみ');
  await expect(page.locator('#ev-value')).toHaveText('—');
});

test('fixed camera readback, per-area calibration and release', async ({ page }) => {
  await mockCamera(page); await page.goto(''); await start(page);
  await expect(page.locator('#method')).toContainText('A ·');
  await page.locator('#method').click();
  await page.locator('#camera-fixed-form button').click();
  await expect(page.locator('#camera-fixed-form button')).toContainText('解除');
  await page.locator('#close-dialog').click();
  await expect(page.locator('#reading-state')).toContainText('基準 EV100');
  await page.locator('#open-settings').click();
  await page.locator('#open-calibration').click();
  await page.locator('#anchor-ev').fill('10.5');
  await page.locator('#anchor-form button').first().click();
  await expect(page.locator('#method')).toContainText('B ·');
  await expect(page.locator('#ev-value')).toHaveText('10.5');
  await page.locator('#camera-fixed-form button').click();
  await expect(page.locator('#camera-fixed-form button')).toHaveText('カメラ露出を固定');
  await page.locator('#close-dialog').click();
  await expect(page.locator('#method')).toContainText('A ·');
});

test('ignored constraints never become a camera exposure lock', async ({ page }) => {
  await mockCamera(page,'ignored'); await page.goto(''); await start(page);
  await expect(page.locator('#method')).toContainText('A ·');
  await page.locator('#method').click();
  await page.locator('#camera-fixed-form button').click();
  await expect(page.locator('#toast')).toContainText('読戻しを確認できませんでした');
  await page.locator('#close-dialog').click();
  const { data } = await diagnostics(page);
  expect(data.camera.fixed).toBe(false);
  expect(data.camera.probe.fixed).toBe('readback-mismatch');
});

test('preview without metadata keeps relative luminance, while uploaded EXIF has its own method', async ({ page }) => {
  await mockCamera(page,'preview'); await page.goto(''); await start(page);
  await expect(page.locator('#reading-state')).toContainText('ライブ露出情報が不足');
  await expect(page.locator('#luma-hint')).toContainText('%');
  await expect(page.locator('#ev-value')).toHaveText('—');
  const originalLuma = await page.locator('#luma-hint').textContent();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-light', { detail:0.45 })));
  await expect(page.locator('#luma-hint')).not.toHaveText(originalLuma!);
  await expect(page.locator('#method')).toContainText('D ·');
  await expect(page.locator('#ev-value')).toHaveText('—');
  await page.locator('#photo-input').setInputFiles({ name:'private photo.jpg',mimeType:'image/jpeg',buffer:jpegExif() });
  await expect(page.locator('#method')).toContainText('C ·');
  await expect(page.locator('#ev-value')).toHaveText('13.0');
  const { data,text } = await diagnostics(page);
  expect(data.exif).toMatchObject({ state:'valid',source:'file',iso:100,aperture:8,time:0.008 });
  expect(text).not.toContain('private photo.jpg');
  await page.locator('#close-dialog').click();
  await page.locator('#return-live').click();
  await expect(page.locator('#ev-value')).toHaveText('—');
  await page.locator('#photo-input').setInputFiles({ name:'flash.jpg',mimeType:'image/jpeg',buffer:jpegExif({ flash:1 }) });
  await expect(page.locator('#reading-state')).toContainText('フラッシュ撮影');
});

test('a live estimate is withheld when the scene becomes too dark and returns after recovery', async ({ page }) => {
  await mockCamera(page); await page.goto(''); await start(page);
  await expect(page.locator('#ev-value')).toHaveText('13.0');
  await expect(page.locator('#reading-state')).toContainText('未校正');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-light', { detail:0.98 })));
  await expect(page.locator('#reading-state')).toContainText('暗すぎる');
  await expect(page.locator('#ev-value')).toHaveText('—');
  await expect(page.locator('#hold')).toBeDisabled();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-light', { detail:0 })));
  await expect(page.locator('#ev-value')).toHaveText('13.0');
});

test('the first camera check and on-device diagnostics require no data upload', async ({ page, context }) => {
  const unexpectedRequests: string[] = [];
  context.on('request', request => {
    if (new URL(request.url()).origin !== 'http://127.0.0.1:4173' || request.method() !== 'GET' || request.postData()) {
      unexpectedRequests.push(request.method() + ' ' + request.url());
    }
  });
  page.on('websocket', socket => unexpectedRequests.push('WebSocket ' + socket.url()));
  await mockCamera(page);
  await page.goto('');
  await page.locator('#open-validation').click();
  await expect(page.locator('#dialog-title')).toHaveText('初回検証ガイド');
  await expect(page.locator('.validation-list > li')).toHaveCount(6);
  await expect(page.locator('#dialog-body')).toContainText('5〜10分');
  await page.locator('#close-dialog').click();
  await start(page);
  await expect(page.locator('#ev-value')).toHaveText('13.0');
  await page.locator('#native-photo').click();
  await expect(page.locator('#method')).toContainText('C ·');
  const { data, text } = await diagnostics(page);
  expect(data.exif.state).toBe('valid');
  expect(text).not.toMatch(/private-device-id|private-group-id|private-label|data:image/);
  await page.locator('#diag-copy').click();
  await expect(page.locator('#toast')).toHaveText('コピーしました');
  expect(unexpectedRequests).toEqual([]);
});

test('production app reloads offline below a GitHub Pages-style subpath', async ({ page, context }) => {
  await page.goto('');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cache = await page.evaluate(async () => {
    const key = (await caches.keys()).find(name => name.startsWith('lightmeter:'));
    return key ? (await (await caches.open(key)).keys()).map(request => new URL(request.url).pathname) : [];
  });
  expect(cache).toContain('/LightMeter/index.html');
  expect(cache).toContain('/LightMeter/icon-maskable.png');
  await context.setOffline(true);
  await page.reload();
  await page.locator('#mode-manual').click();
  await page.locator('#manual-ev').fill('7');
  await page.locator('#ev-form button').click();
  await expect(page.locator('#ev-value')).toHaveText('7.0');
});

test('RB67 profiles save the selected lens, ND, bellows and manual film correction', async ({ page }) => {
  await page.goto('');
  await page.locator('#rb').click();
  await page.locator('#mode-manual').click();
  await page.locator('#manual-ev').fill('6');
  await page.locator('#ev-form button').click();
  await page.locator('#open-film').click();
  await page.locator('#lens-name').fill('Test 127');
  await page.locator('#lens-form button').click();
  await page.locator('#film-name').fill('Test stock');
  await page.locator('#film-kind').selectOption('manual');
  await page.locator('#manual-correction').fill('1');
  await page.locator('#film-form button').click();
  await page.locator('#nd-stops').fill('1');
  await page.locator('#bellows-select').selectOption('chart');
  await page.locator('#chart').fill('1');
  await page.locator('#profile-form button').click();
  await page.locator('#close-dialog').click();
  await expect(page.locator('#film-lens')).toContainText('Test 127');
  await expect(page.locator('#film-stock')).toHaveText('Test stock');
  await expect(page.locator('#shutter-out')).toHaveText('8s');
  await expect(page.locator('#time-mode')).toBeVisible();
  await page.reload();
  await page.locator('#mode-manual').click();
  await expect(page.locator('#shutter-out')).toHaveText('8s');
});

test('camera compensation and point probes restore constraints, and simulated native capture yields C', async ({ page }) => {
  await mockCamera(page); await page.goto(''); await start(page);
  await expect(page.locator('#method')).toContainText('A ·');
  await diagnostics(page);
  await page.locator('#diag-bias').click();
  await expect(page.locator('#diagnostic-text')).toHaveValue(/exposureCompensationReadback/);
  let data = JSON.parse(await page.locator('#diagnostic-text').inputValue());
  expect(data.camera.probe.exposureCompensationReadback).toBe(0.5);
  expect(data.camera.exposure.exposureCompensation).toBe(0);
  await page.locator('#diag-poi').click();
  await expect(page.locator('#diagnostic-text')).toHaveValue(/pointsOfInterestReadback/);
  data = JSON.parse(await page.locator('#diagnostic-text').inputValue());
  expect(data.camera.probe.pointsOfInterestReadback).toEqual([{ x:0.35,y:0.65 }]);
  await page.locator('#close-dialog').click();
  await page.locator('#native-photo').click();
  await expect(page.locator('#method')).toContainText('C ·');
  const captured = (await diagnostics(page)).data;
  expect(captured.exif.source).toBe('capture');
  expect(captured.camera.photo.settings.imageWidth).toBe(640);
});

test('screenshots at desktop and iPhone dimensions', async ({ page }, info) => {
  const device = info.project.name.startsWith('desktop') ? 'desktop' : 'iphone';
  if (device === 'iphone') await mockCamera(page);
  await page.goto('');
  await expect(page.locator('h1')).toHaveText('露出計');
  await page.screenshot({ path:'docs/screenshots/' + device + '.png',fullPage:true,scale:'css' });
  if (device === 'iphone') {
    const capture = (name: string, fullPage = true) => page.screenshot({
      path:'docs/screenshots/preflight/' + name + '.png', fullPage, scale:'css',
    });
    await start(page);
    await expect(page.locator('#method')).toContainText('A ·');
    await capture('02-main-dark');
    await page.locator('#open-settings').click();
    await page.locator('#theme').selectOption('light');
    await page.locator('#close-dialog').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
    await capture('01-main-light');
    await page.locator('#open-settings').click();
    await page.locator('#theme').selectOption('dark');
    await page.locator('#close-dialog').click();

    await page.locator('#mode-manual').click();
    await page.locator('#manual-ev').fill('11');
    await page.locator('#ev-form button').click();
    await expect(page.locator('#shutter-out')).toHaveText('1/30');
    await capture('03-aperture-priority');
    await page.locator('#tv').click();
    await expect(page.locator('#aperture-out')).toHaveText('f/4');
    await capture('04-shutter-priority');
    await page.locator('#rb').click();
    await page.locator('#open-film').click();
    await expect(page.locator('#body-model')).toHaveValue('Pro-SD');
    await capture('06-rb67-settings', false);
    await page.locator('#close-dialog').click();
    await page.locator('#generic').click();
    await page.locator('#av').click();
    await page.locator('#mode-meter').click();
    await start(page);
    await expect(page.locator('#method')).toContainText('A ·');
    await page.locator('#method').click();
    await expect(page.locator('#dialog-title')).toHaveText('キャリブレーション');
    await capture('07-calibration', false);
    await page.locator('#close-dialog').click();
    await diagnostics(page);
    await expect(page.locator('#diagnostic-text')).toHaveValue(/measurementLog/);
    await capture('08-diagnostics', false);
    await page.locator('#close-dialog').click();
    await page.locator('#spot').click();
    await expect(page.locator('#marker')).toBeVisible();
    await expect(page.locator('#luma-hint')).toContainText('%');
    await expect(page.locator('#reading-state')).toContainText('部分輝度のみ');
    await capture('05-spot-metering');
    await page.screenshot({path:'docs/screenshots/iphone-mock-spot.png',fullPage:true,scale:'css'});
  } else {
    await page.locator('#mode-manual').click();
    await page.locator('#rb').click();
    await page.locator('#manual-ev').fill('0.5');
    await page.locator('#ev-form button').click();
    await expect(page.locator('#time-mode')).toBeVisible();
    await page.screenshot({path:'docs/screenshots/desktop-rb67.png',fullPage:true,scale:'css'});
  }
});

