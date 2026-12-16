/* The weather record of a session (js/model/weather.js), how sessions get it, and that lap times are not compared
   across weather (learning.js). Every one of the owner's recordings is dry, so every wet case below runs on made-up
   channel data: plain arrays, or simulated .ibt / .lmulaps files with extra channels written into them. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt, SETUP_YAML } = require('./helpers/make-ibt.js');
const { makeLmuLaps } = require('./helpers/make-lmulaps.js');

const W = STA.weather;
const fill = (n, v) => Array.from({ length: n }, () => v);
const steps = (n, a, b, at) => Array.from({ length: n }, (_, i) => (i < n * at ? a : b));

/* ---------- category table ---------- */

test('category table: every row', () => {
  assert.strictEqual(W.categorise(0, 0, 0), 'dry');
  assert.strictEqual(W.categorise(0.6, 0.4, 0.6), 'wet');
  assert.strictEqual(W.categorise(0.6, 0.1, 0.6), 'drying');
  assert.strictEqual(W.categorise(0, 0.4, 0.4), 'wetting');
  assert.strictEqual(W.categorise(0, 0.1, 0.6), 'mixed');
  assert.strictEqual(W.categorise(null, null, null), 'unknown');
  // labels in display order
  assert.deepStrictEqual(W.CATEGORIES.map((c) => c.key), ['dry', 'wet', 'drying', 'wetting', 'mixed', 'unknown']);
  assert.deepStrictEqual(W.CATEGORIES.map((c) => c.label), ['Dry', 'Wet', 'Wet to dry', 'Dry to wet', 'Mixed', 'Not recorded']);
});

test('category table from iRacing wetness over a run: start and end are medians of the first and last 15%', () => {
  const ir = (wetness) => W.fromIracing({ wetness }, {}, 0, wetness.length);
  assert.strictEqual(ir(fill(100, 1)).category, 'dry');
  assert.strictEqual(ir(fill(100, 5)).category, 'wet');
  assert.strictEqual(ir(steps(100, 5, 1, 0.5)).category, 'drying');
  assert.strictEqual(ir(steps(100, 1, 4, 0.5)).category, 'wetting');
  const mixed = fill(100, 1); for (let i = 40; i < 60; i++) mixed[i] = 6;
  const m = ir(mixed);
  assert.strictEqual(m.category, 'mixed');
  assert.deepStrictEqual(m.wetness, { start: 0, end: 0, max: 0.8 });
  assert.strictEqual(m.label, 'Mixed');
  assert.strictEqual(m.assumed, false);
  // a short wet spell inside the first 15% does not move the median at the start
  const blip = fill(100, 1); blip[2] = 6;
  assert.strictEqual(ir(blip).category, 'mixed');
  // only the window counts
  const late = steps(100, 1, 6, 0.8);
  assert.strictEqual(W.fromIracing({ wetness: late }, {}, 0, 70).category, 'dry');
});

/* ---------- wetness scale ---------- */

test('iRacing wetness scale: 0 is no reading, 2 (mostly dry) is dry, 3 (very lightly wet) is wet', () => {
  assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6, 7].map(W.iracingWetness), [null, 0, 0.1, 0.25, 0.4, 0.6, 0.8, 1]);
  assert.strictEqual(W.WET, 0.2);
  assert.strictEqual(W.fromIracing({ wetness: fill(50, 2) }, {}, 0, 50).category, 'dry');
  assert.strictEqual(W.fromIracing({ wetness: fill(50, 3) }, {}, 0, 50).category, 'wet');
  // the 0 iRacing logs for a moment at the start of a file is not a reading
  const start0 = fill(100, 1); for (let i = 0; i < 20; i++) start0[i] = 0;
  const r = W.fromIracing({ wetness: start0 }, {}, 0, 100);
  assert.strictEqual(r.category, 'dry');
  assert.strictEqual(r.wetness.start, 0);
});

/* ---------- no wetness reading ---------- */

test('iRacing with no wetness reading: wet only when declared wet or rain fell, otherwise dry; always assumed', () => {
  const none = W.fromIracing({ rain: fill(50, 0), declared: fill(50, 0), skies: fill(50, 3) }, {}, 0, 50);
  assert.strictEqual(none.category, 'dry'); assert.strictEqual(none.assumed, true); assert.strictEqual(none.wetness, null);
  assert.strictEqual(none.skies, 'Overcast'); // overcast skies do not make it wet
  const declared = W.fromIracing({ rain: fill(50, 0), declared: steps(50, 0, 1, 0.5) }, {}, 0, 50);
  assert.strictEqual(declared.category, 'wet'); assert.strictEqual(declared.assumed, true);
  const rain = W.fromIracing({ rain: steps(50, 0, 0.3, 0.9) }, {}, 0, 50);
  assert.strictEqual(rain.category, 'wet'); assert.strictEqual(rain.rain, 0.3);
  // nothing at all (an old file): dry, assumed
  const bare = W.fromIracing({}, {}, 0, 50);
  assert.strictEqual(bare.category, 'dry'); assert.strictEqual(bare.assumed, true); assert.strictEqual(bare.air, null);
  // wetness 0 throughout is no reading either
  assert.strictEqual(W.fromIracing({ wetness: fill(50, 0), rain: fill(50, 0.1) }, {}, 0, 50).assumed, true);
});

test('iRacing: the session text stands in only for a missing channel', () => {
  const wk = { TrackAirTemp: '21.59 C', TrackSurfaceTemp: '24.59 C', TrackSkies: 'Partly Cloudy', TrackRelativeHumidity: '94 %', TrackWindVel: '5.88 m/s' };
  const r = W.fromIracing({}, wk, 0, 10);
  assert.deepStrictEqual(r.air, { start: 21.59, end: 21.59, min: 21.59, max: 21.59 });
  assert.strictEqual(r.track.start, 24.59);
  assert.strictEqual(r.skies, 'Partly cloudy');
  assert.strictEqual(r.humidity, 0.94);
  assert.strictEqual(r.wind, 5.88);
  const ch = W.fromIracing({ air: fill(10, 18) }, wk, 0, 10);
  assert.strictEqual(ch.air.start, 18);
  assert.strictEqual(W.fromIracing({}, { TrackSkies: 'Dynamic' }, 0, 10).skies, null);
});

test('LMU with no wetness events is not recorded; the sky text is kept', () => {
  const r = W.fromLmu({ air: fill(10, 24), track: fill(10, 31) }, { WeatherConditions: 'Mostly Cloudy' }, 0, 10);
  assert.strictEqual(r.category, 'unknown'); assert.strictEqual(r.label, 'Not recorded'); assert.strictEqual(r.assumed, false);
  assert.strictEqual(r.skies, 'Mostly cloudy');
  assert.strictEqual(r.rain, null);
});

/* ---------- LMU wetness scale ---------- */

test('LMU wetness given as 0..1 and as 0..100 reads the same', () => {
  const frac = W.fromLmu({ wetness: steps(100, 0, 0.5, 0.5) }, {}, 0, 100);
  const pct = W.fromLmu({ wetness: steps(100, 0, 50, 0.5) }, {}, 0, 100);
  assert.strictEqual(frac.category, 'wetting'); assert.strictEqual(pct.category, 'wetting');
  assert.deepStrictEqual(frac.wetness, pct.wetness);
  assert.strictEqual(pct.wetness.end, 0.5);
  assert.strictEqual(W.fromLmu({ wetness: fill(20, 15) }, {}, 0, 20).category, 'dry'); // 15% is under the threshold
  assert.strictEqual(W.fromLmu({ wetness: fill(20, 0) }, {}, 0, 20).category, 'dry');
  // no reading before the first event
  const late = fill(100, NaN); for (let i = 30; i < 100; i++) late[i] = 0.7;
  assert.strictEqual(W.fromLmu({ wetness: late }, {}, 0, 100).category, 'wet');
});

/* ---------- text and comparable ---------- */

test('text(): label and temperatures (mean of start and end, whole degrees), leaving out what is missing', () => {
  const t = (o) => W.text(Object.assign({ category: 'dry', label: 'Dry', air: null, track: null }, o));
  assert.strictEqual(t({ air: { start: 19.6, end: 20.2, min: 19.6, max: 20.2 }, track: { start: 34.44, end: 36.67, min: 33, max: 37 } }), 'Dry · air 20 °C · track 36 °C');
  assert.strictEqual(t({ track: { start: 30, end: 30, min: 30, max: 30 } }), 'Dry · track 30 °C');
  assert.strictEqual(t({}), 'Dry');
  assert.strictEqual(W.text({ category: 'unknown', label: 'Not recorded', air: null, track: null }), 'Not recorded');
  assert.strictEqual(W.text(null), 'Not recorded');
  assert.strictEqual(W.text(undefined), 'Not recorded');
  assert.strictEqual(W.text({ category: 'drying', air: { start: 15, end: 16 } }), 'Wet to dry · air 16 °C');
});

test('comparable(): false only when both categories are known and differ', () => {
  const w = (category) => ({ category });
  assert.strictEqual(W.comparable(w('dry'), w('dry')), true);
  assert.strictEqual(W.comparable(w('dry'), w('wet')), false);
  assert.strictEqual(W.comparable(w('drying'), w('wetting')), false);
  assert.strictEqual(W.comparable(w('dry'), w('unknown')), true);
  assert.strictEqual(W.comparable(w('unknown'), w('wet')), true);
  assert.strictEqual(W.comparable(undefined, w('wet')), true);
  assert.strictEqual(W.comparable(w('dry'), null), true);
  assert.strictEqual(W.comparable(undefined, undefined), true);
});

/* ---------- sessions and summaries ---------- */

const ibtSession = async (cols) => {
  const run = sim.drive({ laps: 4, grips: [1, 1, 1, 1] });
  const last = run.t[run.n - 1];
  const extra = cols ? { cols: cols(run, last) } : undefined;
  return STA.session.fromIbt(await STA.ibt.read(makeIbt(run, extra), { want: STA.session.IBT_WANT }), { name: 'wx.ibt' });
};

test('an .ibt that turns wet mid-run is "Dry to wet", with temperatures, and summaryOf carries the record', async () => {
  const s = await ibtSession((run, last) => [
    ['AirTemp', 4, 'C', (j) => 20 - 2 * run.t[j] / last],
    ['TrackTempCrew', 4, 'C', (j) => 30 - 6 * run.t[j] / last],
    ['TrackWetness', 2, 'irsdk_TrackWetness', (j) => (run.t[j] < last * 0.5 ? 1 : 5)],
    ['Precipitation', 4, '%', (j) => (run.t[j] < last * 0.45 ? 0 : 0.4)],
    ['WeatherDeclaredWet', 1, '', (j) => run.t[j] >= last * 0.5],
    ['Skies', 2, '', () => 3],
  ]);
  const w = s.meta.weather;
  assert.strictEqual(w.category, 'wetting');
  assert.strictEqual(w.label, 'Dry to wet');
  assert.strictEqual(w.assumed, false);
  assert.strictEqual(w.wetness.max, 0.6);
  assert.ok(Math.abs(w.rain - 0.4) < 1e-6);
  assert.strictEqual(w.skies, 'Overcast');
  assert.ok(w.air.start > w.air.end && w.air.start <= 20 && w.air.end >= 18);
  assert.ok(w.track.start > w.track.end);
  assert.match(w.source, /^iRacing: track wetness/);
  assert.deepStrictEqual(STA.session.summaryOf(s).weather, w);
  // the session text's strings stay where they were
  assert.strictEqual(typeof s.meta.airTemp, 'string');
  assert.ok(!('wx' in s));
});

test('an .ibt with no weather channels at all is dry, assumed', async () => {
  const s = await ibtSession();
  assert.strictEqual(s.meta.weather.category, 'dry');
  assert.strictEqual(s.meta.weather.assumed, true);
  assert.strictEqual(STA.weather.text(s.meta.weather), 'Dry');
});

test('a .lmulaps recorder run is "Not recorded" with its one air and track temperature', async () => {
  const run = sim.drive({ laps: 3, hz: 50, grips: [1, 1, 1] });
  const raw = await STA.lmuLive.read(makeLmuLaps(run, { meta: { AirTemp: 24.3, TrackTemp: 31.6 } }));
  const s = STA.session.fromLmu(raw, { name: 'x.lmulaps' });
  const w = s.meta.weather;
  assert.strictEqual(w.category, 'unknown');
  assert.strictEqual(w.label, 'Not recorded');
  assert.deepStrictEqual(w.air, { start: 24.3, end: 24.3, min: 24.3, max: 24.3 });
  assert.strictEqual(w.track.end, 31.6);
  assert.strictEqual(STA.weather.text(w), 'Not recorded · air 24 °C · track 32 °C');
  assert.match(w.source, /lap recorder/);
  // the same run with wetness events (LMU's .duckdb logs them on change) is read through the same path
  const t0 = raw.tStart, t1 = raw.tEnd;
  raw.events['Minimum Path Wetness'] = { ts: Float64Array.from([t0, t0 + (t1 - t0) * 0.5]), v: Float64Array.from([40, 0]) };
  assert.strictEqual(STA.session.fromLmu(raw, { name: 'x.lmulaps' }).meta.weather.category, 'drying');
});

/* ---------- lap times across weather ---------- */

const setupFor = (v) => STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML.replace('ArbBlades: 3', 'ArbBlades: ' + v)).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'arb ' + v });
const summary = (id, at, setup, weather) => Object.assign({ id, sim: 'iracing', car: 'Test GT3', track: 'Test Ring', recordedAt: at, setupId: setup.id, bestLap: 90, medianLap: 90.5 }, weather === undefined ? {} : { weather });

test('pairs(): a wet run and a dry run are not paired; a run with no weather record pairs with either', () => {
  const a = setupFor(1), b = setupFor(2), c = setupFor(3), setups = [a, b, c];
  const dry = { category: 'dry' }, wet = { category: 'wet' };
  const q = { sim: 'iracing', car: 'Test GT3' };
  // dry → wet with a setup change: skipped
  assert.strictEqual(STA.learning.pairs([summary('s1', 1, a, dry), summary('s2', 2, b, wet)], setups, q).length, 0);
  // dry → dry: kept
  assert.strictEqual(STA.learning.pairs([summary('s1', 1, a, dry), summary('s2', 2, b, dry)], setups, q).length, 1);
  // a summary saved before weather was recorded (no field at all) → wet: kept, and nothing throws
  const old = STA.learning.pairs([summary('s1', 1, a), summary('s2', 2, b, wet)], setups, q);
  assert.strictEqual(old.length, 1);
  assert.strictEqual(old[0].after.id, 's2');
  // not recorded → wet: kept
  assert.strictEqual(STA.learning.pairs([summary('s1', 1, a, { category: 'unknown' }), summary('s2', 2, b, wet)], setups, q).length, 1);
  // dry, wet, dry: only the run that came out of the wet is left unpaired with it
  const three = STA.learning.pairs([summary('s1', 1, a, dry), summary('s2', 2, b, wet), summary('s3', 3, c, dry)], setups, q);
  assert.strictEqual(three.length, 0);
  // knowledge() runs on summaries with and without weather
  assert.doesNotThrow(() => STA.learning.knowledge([summary('s1', 1, a), summary('s2', 2, b, wet), summary('s3', 3, c, dry)], setups, q));
});

test('trail(): settings moved in other weather are not counted for this run', () => {
  const a = setupFor(1), b = setupFor(2), c = setupFor(3), setups = [a, b, c];
  const session = { id: 's3', setup: c, meta: { sim: 'iracing', car: 'Test GT3', weather: { category: 'dry' } }, trackName: 'Test Ring' };
  const runs = (w2) => [summary('s1', 1, a, { category: 'dry' }), summary('s2', 2, b, w2), summary('s3', 3, c, { category: 'dry' })];
  const allDry = STA.learning.trail(runs({ category: 'dry' }), setups, session).get('arb|front');
  const wetMiddle = STA.learning.trail(runs({ category: 'wet' }), setups, session).get('arb|front');
  assert.ok(allDry && wetMiddle);
  assert.strictEqual(allDry.n, 2);          // 1 → 2 → 3 over two dry runs
  assert.strictEqual(wetMiddle.n, 1);       // the wet run is left out: 1 → 3 in one step
  assert.strictEqual(wetMiddle.then.id, 's1');
});

test('review(): a run after one in different weather is not judged against it', () => {
  const a = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'A' });
  const b = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML.replace('ArbBlades: 3', 'ArbBlades: 2')).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'B' });
  const run = (id, setup, lap, category, at) => ({ id, sim: 'iracing', car: 'Test GT3', track: 'Test Ring', recordedAt: at, setupId: setup.id, bestLap: lap - 0.3, medianLap: lap, lapSpread: 0.1, weather: { category } });
  const wet = run('r1', a, 101, 'wet', 1000), dry = run('r2', b, 90, 'dry', 2000);
  const session = { id: 'r2', setup: b, meta: { sim: 'iracing', car: 'Test GT3', weather: { category: 'dry' } }, trackName: 'Test Ring' };
  const rv = STA.learning.review([wet, dry], [a, b], session);
  assert.strictEqual(rv.otherWeather, true);
  assert.strictEqual(rv.lap, undefined, 'no lap verdict across weather');
  // the same two runs in the same weather are judged
  const rv2 = STA.learning.review([Object.assign({}, wet, { weather: { category: 'dry' } }), dry], [a, b], session);
  assert.ok(rv2.lap && rv2.lap.word === 'faster');
});
