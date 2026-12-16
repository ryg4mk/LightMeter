import assert from 'node:assert/strict';
import test from 'node:test';
import { bellowsEV, ev100, formatSeconds, nearest, noFilm, parseSeconds, RB_SHUTTERS, reciprocity, roundStop, solve } from '../src/exposure.ts';
import { absoluteLuma, fromTuple, lumaStats, quality, trackTuple, usableAnchor } from '../src/meter.ts';
import { DEFAULT_LENS, loadSettings, normalize, saveSettings } from '../src/settings.ts';
import { jpegExif } from './exif-fixture.mjs';

const approximate = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' != ' + b);
const base = { ev: 12, iso: 100, priority: 'av', aperture: 8, seconds: 1/64, steps: 3, compensation: 0,
  nd: 0, bellows: 0, film: noFilm, lens: null, rb: false };
const ilford = { ...noFilm, kind:'ilford', stock:'HP5 Plus' };
test('EV100 normalizes camera ISO, aperture and seconds', () => {
  approximate(ev100(100, 1/64, 8), 12);
  approximate(ev100(400, 1/64, 8), 10);
  approximate(fromTuple({ iso:100,time:1/64,aperture:8 }, 1), 13);
});
test('film ISO changes exposure but leaves recorded EV100 unchanged', () => {
  const slow = solve(base), fast = solve({ ...base, iso:400 });
  approximate(slow.meteredSeconds / fast.meteredSeconds, 4);
  approximate(fast.targetEV, slow.targetEV + 2);
});
test('aperture priority solves time and quantizes a conventional speed', () => {
  const e = solve(base);
  assert.equal(e.aperture, 8); approximate(e.meteredSeconds, 1/64); approximate(e.seconds, 1/60);
  approximate(e.difference, Math.log2(64/60));
});
test('shutter priority preserves selection and solves aperture', () => {
  const e = solve({ ...base, priority:'tv', seconds:1/256 });
  approximate(e.aperture, 4); approximate(e.seconds, 1/256);
});
test('positive exposure compensation gives more exposure in both priorities', () => {
  approximate(solve({ ...base, compensation:2 }).meteredSeconds / solve(base).meteredSeconds, 4);
  approximate(solve({ ...base, priority:'tv', compensation:2 }).aperture, 4);
});
test('full, half and third stop rounding and RB67 mechanical range', () => {
  const target = 2 ** (0.27);
  approximate(roundStop(target, 1), 1);
  approximate(roundStop(target, 2), 2 ** 0.5);
  approximate(roundStop(target, 3), 2 ** (1/3));
  approximate(nearest(1/120, RB_SHUTTERS), 1/125);
  const long = solve({ ...base, ev:4, rb:true, lens:DEFAULT_LENS });
  assert.equal(long.timeMode, true); approximate(long.seconds, 4);
  assert.equal(solve({ ...base, ev:24, rb:true }).limited, true);
  assert.equal(formatSeconds(59.99), '60s');
  assert.equal(formatSeconds(119.97), '2m 0s');
  assert.equal(parseSeconds('1 / 125'), 1/125);
  assert.ok(Number.isNaN(parseSeconds('1/125/2')));
});
test('ND stops multiply time before reciprocity', () => {
  approximate(solve({ ...base, nd:3 }).meteredSeconds, 8 / 64);
});
test('bellows length represents extra draw measured from infinity', () => {
  approximate(bellowsEV(0,127), 0);
  approximate(bellowsEV(127,127), 2);
  approximate(bellowsEV(46,127), 2 * Math.log2(173/127));
});
test('manufacturer and manual reciprocity thresholds and power', () => {
  approximate(reciprocity(1, ilford), 1);
  approximate(reciprocity(10, ilford), 10 ** 1.31);
  const manual = { ...noFilm, kind:'manual', ev:2, threshold:5 };
  approximate(reciprocity(5,manual), 5);
  approximate(reciprocity(6,manual), 24);
});
test('combined bias, ND and bellows are applied once before film correction', () => {
  const e = solve({ ...base, ev:6, compensation:1, nd:2, bellows:1, film:ilford, rb:true, lens:DEFAULT_LENS });
  approximate(e.meteredSeconds, 16);
  approximate(e.seconds, 16 ** 1.31);
  const inverse = solve({ ...base, ev:6, compensation:1, nd:2, bellows:1, film:ilford, rb:true,
    lens:DEFAULT_LENS, priority:'tv', seconds:e.seconds });
  approximate(inverse.aperture, 8); approximate(inverse.seconds,e.seconds); approximate(inverse.difference,0);
});
test('manual shutter discontinuity and lens stops are reported', () => {
  const e = solve({ ...base, seconds:6, ev:5, priority:'tv', film:{ ...noFilm, kind:'manual', ev:2, threshold:5 } });
  assert.ok(e.limited); assert.equal(e.seconds, 6);
  assert.equal(solve({ ...base, rb:true, aperture:1, lens:DEFAULT_LENS }).aperture, 3.5);
});
test('settings round trip and corrupted storage fallback', () => {
  const map = new Map();
  const storage = { getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v) };
  const next = normalize({ lang:'en', iso:400, rb:true, steps:2, offsets:{ A:0,C:-0.7 }, phoneLens:{ aperture:2,name:'lens',source:'https://example.org/lens' } });
  assert.equal(saveSettings(storage, next), true);
  assert.deepEqual(loadSettings(storage), next);
  assert.equal(loadSettings({ getItem:()=>'invalid' }).iso,100);
  assert.equal(normalize({ iso:9000, lang:'other', filmId:'unknown' }).filmId,'off');
});
test('track metadata is never fabricated and 100 μs units are converted', () => {
  assert.equal(trackTuple({ iso:100,exposureTime:100 },null),null);
  assert.equal(trackTuple({ iso:0,exposureTime:100 },2),null);
  assert.deepEqual(trackTuple({ iso:100,exposureTime:100,aperture:2 },null),{iso:100,time:0.01,aperture:2});
});
test('spot range, dark and clipped frames, and temporal instability', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4);
  data.fill(60);
  for (let y=40;y<60;y++) for (let x=40;x<60;x++) data.fill(155,(y*100+x)*4,(y*100+x)*4+4);
  const all = lumaStats(data,100,100,null), spot = lumaStats(data,100,100,{x:0.5,y:0.5});
  assert.ok(spot.mean > all.mean * 2); assert.ok(spot.samples < all.samples);
  assert.equal(quality(spot,[0,0,0,0.5]), 'unstable');
  data.fill(0); assert.equal(quality(lumaStats(data,100,100,null),[]), 'low');
  data.fill(255); assert.equal(quality(lumaStats(data,100,100,null),[]), 'clipped');
});
test('fixed calibration binds the camera, region, exposure, zoom fingerprint and spot position', () => {
  const a = { fingerprint:'one', region:'spot', ev:8, luma:0.15, iso:100, time:0.01, aperture:2, x:0.5, y:0.5 };
  const tuple = { iso:100,time:0.01,aperture:2 };
  assert.deepEqual(usableAnchor([a],'one','spot',tuple,{x:0.5,y:0.5}),a);
  assert.equal(usableAnchor([a],'one','spot',tuple,{x:0.7,y:0.5}),undefined);
  assert.equal(usableAnchor([a],'two','spot',tuple,{x:0.5,y:0.5}),undefined);
  assert.equal(usableAnchor([a],'one','incident',tuple,null),undefined);
  assert.equal(usableAnchor([a],'one','spot',{ ...tuple,time:0.03 },{x:0.5,y:0.5}),undefined);
  approximate(absoluteLuma(0.3,a),9);
  assert.equal(absoluteLuma(0.9,a),null);
});
test('synthetic EXIF fixture exposes only selected metadata and rejects flash', async () => {
  // Node and browsers use different readers in exifr. Test the parser fixture with the Node input API.
  const { default: { parse } } = await import('exifr');
  const result = await parse(jpegExif(), { pick:['ISO','ExposureTime','FNumber','Flash'],translateValues:false });
  assert.equal(result.ISO,100); approximate(result.ExposureTime,0.008); assert.equal(result.FNumber,8);
  assert.equal((await parse(jpegExif({ flash:1 }),{ pick:['Flash'],translateValues:false })).Flash,1);
});

