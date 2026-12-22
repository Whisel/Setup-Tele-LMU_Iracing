const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');
const G = STA.ground;

const LEN = 1200;
function run(opts) {
  opts = Object.assign({ laps: 3, car: 'Some car', heights: () => 30 }, opts);
  const hz = opts.hz || 60, n = LEN * opts.laps, ch = { t: new Float64Array(n), distU: new Float64Array(n) };
  const fill = (f) => Float32Array.from({ length: n }, (_, i) => f(i % LEN, Math.floor(i / LEN)));
  for (let i = 0; i < n; i++) { ch.t[i] = 50 + i / hz; ch.distU[i] = i; }
  ch.speed = fill(opts.speed || (() => 60));
  ch.brake = fill(opts.brake || (() => 0));
  ch.longG = fill(opts.longG || (() => 0));
  ch.latG = fill(opts.latG || (() => 0));
  if (opts.material) ch.material = fill(opts.material);
  if (opts.surface) ch.surface = fill(opts.surface);
  const mm = (f) => fill((d, lap) => f(d, lap) / 1000), rear = opts.rear || (() => 30), gap = opts.gap || (() => 0);
  if (opts.channels === 'axles') { ch.rideF = mm(opts.heights); ch.rideR = mm(rear); }
  else if (opts.channels !== 'none') ch.rideH = [mm((d, l) => opts.heights(d, l) - gap(d, l) / 2), mm((d, l) => opts.heights(d, l) + gap(d, l) / 2), mm(rear), mm(rear)];
  const laps = Array.from({ length: opts.laps }, (_, k) => ({ idx: k, num: k + 1, i0: k * LEN, i1: (k + 1) * LEN, d0: k * LEN, d1: (k + 1) * LEN, dBase: k * LEN, t0: ch.t[k * LEN], complete: true, valid: true }));
  if (opts.lapsAre) opts.lapsAre(laps);
  return { meta: { sim: 'iracing', car: opts.car }, ch, laps, n, hz, trackLen: LEN, _grids: new Map() };
}
const dipAt = (at, low, level, width) => (d) => (d >= at && d < at + (width || 1) ? low : level == null ? 30 : level);
const slope = (at, low, level) => (d) => (d > at - 200 && d <= at ? level - (level - low) * (d - at + 200) / 200 : d > at && d < at + 200 ? low + (level - low) * (d - at) / 200 : level);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= (tol || 0.05), a + ' is not ' + b);
const only = (r, axle) => { const e = r.events.filter((x) => x.axle === (axle || 'front')); assert.ok(e.length, 'an event'); return e; };

test('a session without a ride-height channel gives null', () => {
  assert.strictEqual(G.analyse(run({ channels: 'none' })), null);
  assert.strictEqual(G.has(run({ channels: 'none' })), false);
  assert.strictEqual(G.has(null), false);
});

test('a strike of one sample is found, with its place, length and heights', () => {
  const r = G.analyse(run({ heights: dipAt(400, -2) }));
  assert.strictEqual(r.laps, 3);
  assert.strictEqual(r.events.length, 3);
  const e = r.events[1];
  assert.deepStrictEqual([e.axle, e.lap, e.i], ['front', 1, LEN + 400]);
  near(e.d, 400); near(e.ms, 1000 / 60); near(e.kmh, 216); near(e.mid, -2); near(e.before, 30); near(e.platform, 30); near(e.room, 30); near(e.dip, 32);
  near(r.under.front, 1 / 60, 1e-6);
  assert.strictEqual(r.under.rear, 0);
});

test('an event keeps the lowest sample, and only valid complete laps count', () => {
  const r = G.analyse(run({ laps: 4, heights: (d) => ({ 400: -1, 401: -3, 402: -2 }[d] || 30), lapsAre: (l) => { l[1].valid = false; l[2].complete = false; } }));
  assert.deepStrictEqual(r.events.map((e) => [e.lap, e.i % LEN]), [[0, 401], [3, 401]]);
  near(r.events[0].ms, 50);
  assert.strictEqual(r.places[0].of, 2);
});

test('distance is scaled to the track length the way the lap grid does it', () => {
  const s = run({ heights: dipAt(600, -2) });
  s.trackLen = LEN * 1.01;
  near(G.analyse(s).events[0].d, 606);
});

test('nothing counts at or under 20 m/s', () => {
  const at = (v) => G.analyse(run({ heights: dipAt(400, -2, 30, 3), speed: (d) => (d >= 300 && d < 500 ? v : 60) })).events.length;
  assert.strictEqual(at(20), 0);
  assert.strictEqual(at(21), 3);
});

test('marks: listed cars by path or by the name the sim shows, the default for the rest', () => {
  for (const car of ['superformulasf23 honda', 'Super Formula SF23 - Honda']) {
    assert.deepStrictEqual(G.markFor(car, 'front'), { mid: 5, maxGap: null, measured: true });
    assert.deepStrictEqual(G.markFor(car, 'rear'), { mid: 2, maxGap: null, measured: true });
  }
  assert.deepStrictEqual(G.markFor('Super Formula Lights 324', 'front'), { mid: 0, maxGap: 8, measured: true });
  assert.deepStrictEqual(G.markFor('Super Formula Lights 324', 'rear'), { mid: 0, maxGap: 8, measured: false });
  assert.deepStrictEqual(G.markFor('Super Formula SF23 - Toyota', 'front'), { mid: 0, maxGap: 8, measured: false });
  assert.deepStrictEqual(G.markFor(undefined, 'front'), { mid: 0, maxGap: 8, measured: false });
  const heights = dipAt(400, 4);
  assert.strictEqual(G.analyse(run({ car: 'Super Formula SF23 - Honda', heights })).events.length, 3);
  assert.strictEqual(G.analyse(run({ heights })).events.length, 0);
});

test('a mark with a largest gap needs left and right close together', () => {
  const count = (car, mm) => G.analyse(run({ car, heights: dipAt(400, -2), gap: () => mm })).events.length;
  assert.strictEqual(count('Super Formula Lights 324', 7), 3);
  assert.strictEqual(count('Super Formula Lights 324', 9), 0);
  assert.strictEqual(count('Some car', 7), 3);
  assert.strictEqual(count('Some car', 9), 0, 'a car with no mark of its own needs both sides down too');
  const sf = (mm) => G.analyse(run({ car: 'superformulasf23 honda', heights: dipAt(400, 3), gap: () => mm })).events.length;
  assert.strictEqual(sf(20), 3, 'a measured mark without a gap counts one side down');
});

test('the material channel marks kerbs, widened by 0.15 s on both sides', () => {
  const cls = (kerbAt, code) => only(G.analyse(run({ heights: dipAt(400, -2), material: (d) => (d === kerbAt ? code : 1) })))[0].cls;
  for (const code of [-1, 0, 9, 11, 15]) assert.strictEqual(cls(400, code), 'kerb', 'code ' + code);
  for (const code of [1, 5, 8]) assert.notStrictEqual(cls(400, code), 'kerb', 'code ' + code);
  assert.strictEqual(cls(391, 11), 'kerb');
  assert.strictEqual(cls(409, 11), 'kerb');
  assert.notStrictEqual(cls(390, 11), 'kerb');
  assert.notStrictEqual(cls(410, 11), 'kerb');
  const r = G.analyse(run({ heights: dipAt(400, -2), material: () => 1, surface: (d) => (d === 400 ? 0 : 3) }));
  assert.strictEqual(r.hasKerbs, true);
  assert.deepStrictEqual([r.events[0].cls, r.events[0].kind], ['kerb', 'kerb']);
});

test('without the material channel there is no kerb class', () => {
  const s = run({ heights: dipAt(400, -2), surface: (d) => (d === 400 ? 0 : 3) }), r = G.analyse(s);
  assert.strictEqual(r.hasKerbs, false);
  assert.ok(r.events.every((e) => e.cls !== 'kerb' && e.kind !== 'kerb'));
  assert.strictEqual(G.lapLevels(r, s, s.laps[0], { n: LEN + 1, step: 1 }).front[400], 2);
});

test('what the car was doing: bump, braking, cornering, straight, other, in that order', () => {
  const jolt = (d) => (d >= 900 && d < 930 ? 30 - (d % 6) * 5 : slope(400, -2, 8)(d));
  const calm = { heights: jolt }, brake = () => 0.5, longG = () => -1, latG = () => 1;
  const cls = (o) => only(G.analyse(run(Object.assign({}, calm, o))))[0].cls;
  assert.strictEqual(cls({ heights: dipAt(400, -2), brake, longG, latG }), 'bump');
  assert.strictEqual(cls({ brake, longG, latG }), 'braking');
  assert.strictEqual(cls({ brake, latG }), 'cornering');
  assert.strictEqual(cls({ brake: () => 0.15, longG, latG: () => -1.2 }), 'cornering');
  assert.strictEqual(cls({ latG: () => 0.99 }), 'straight');
  assert.strictEqual(cls({ speed: (d) => (d < 700 ? 47 : 60) }), 'other');
  assert.strictEqual(cls({ speed: (d) => (d < 700 ? 49 : 60) }), 'straight');
});

test('the platform is the median at the same speed, and needs 30 samples', () => {
  const speed = (d) => (d >= 300 && d < 500 ? 40 : 60), heights = (d) => (d === 400 ? -2 : d >= 300 && d < 500 ? 12 : 25);
  const e = only(G.analyse(run({ speed, heights })))[0];
  near(e.platform, 12); near(e.room, 12); near(e.dip, 14);
  const few = only(G.analyse(run({ laps: 2, speed: (d) => (d >= 395 && d < 405 ? 40 : 60), heights: dipAt(400, -2) })))[0];
  assert.deepStrictEqual([few.platform, few.room, few.dip, few.kind], [null, null, null, 'soft']);
  assert.match(G.pointsTo(few), /Too few readings/);
  const kerbs = only(G.analyse(run({ heights: (d) => (d === 400 ? -2 : d >= 600 ? 90 : 10), material: (d) => (d >= 600 ? 11 : 1) })))[0];
  near(kerbs.platform, 10);
});

test('room within the close band of 4 mm is too low, more is too soft', () => {
  const kind = (level) => only(G.analyse(run({ heights: dipAt(400, -2, level) })))[0].kind;
  assert.strictEqual(G.LOW_ROOM_MM, G.CLOSE_MM);
  assert.strictEqual(kind(3.9), 'low');
  assert.strictEqual(kind(4.1), 'soft');
  const sf = only(G.analyse(run({ car: 'superformulasf23 honda', heights: dipAt(400, 1, 7.5) })))[0];
  near(sf.room, 2.5);
  assert.strictEqual(sf.kind, 'low');
});

test('events within 15 m join into one place, sorted by the share of laps', () => {
  const at = [[400, 700], [414, 700], [428], [100]];
  const r = G.analyse(run({ laps: 4, heights: (d, lap) => (at[lap].includes(d) ? -2 - lap : 30) }));
  assert.deepStrictEqual(r.places.map((p) => [p.laps, p.of, p.share, p.d0, p.d1, p.d]), [[3, 4, 0.75, 400, 428, 414], [2, 4, 0.5, 700, 700, 700], [1, 4, 0.25, 100, 100, 100]]);
  near(r.places[0].low, -4);
  assert.deepStrictEqual(G.shown(r).map((p) => p.laps), [3, 2]);
  const apart = G.analyse(run({ laps: 2, heights: (d, lap) => (d === 400 + lap * 16 ? -2 : 30) }));
  assert.strictEqual(apart.places.length, 2);
  assert.strictEqual(G.shown(apart).length, 2, 'fewer than three laps: every place is shown');
});

test('places on the same share of laps are ordered by the time under the mark', () => {
  const r = G.analyse(run({ heights: (d) => (d === 300 || (d >= 800 && d < 804) ? -2 : 30) }));
  assert.deepStrictEqual(r.places.map((p) => [p.d0, p.laps]), [[800, 3], [300, 3]]);
  near(r.places[0].ms, 4000 / 60, 0.5); near(r.places[1].ms, 1000 / 60, 0.5);
});

test('a place holds the medians and the most common class and kind; axles stay apart', () => {
  const r = G.analyse(run({ heights: dipAt(400, -2), rear: dipAt(405, -6), material: (d, lap) => (d === 400 && lap === 2 ? 11 : 1), speed: (d, lap) => 60 + lap }));
  const [f, b] = ['front', 'rear'].map((a) => r.places.filter((p) => p.axle === a));
  assert.deepStrictEqual([f.length, b.length], [1, 1]);
  near(f[0].kmh, 61 * 3.6); near(f[0].room, 30); near(f[0].dip, 32); near(b[0].low, -6);
  assert.deepStrictEqual([f[0].cls, f[0].kind], ['bump', 'soft']);
});

test('one lap on the grid: clear, close, at the ground and on a kerb', () => {
  const heights = (d) => ({ 100: 3, 200: -1, 300: -1, 500: 3, 501: -1 }[d] || 30), s = run({ heights, material: (d) => (d === 300 ? 11 : 1) });
  const lv = G.lapLevels(G.analyse(s), s, s.laps[1], { n: LEN + 1, step: 1 });
  assert.deepStrictEqual([50, 100, 200, 300, 500, 501].map((d) => lv.front[d]), [0, 1, 2, 3, 1, 2]);
  assert.strictEqual(lv.front.length, LEN + 1);
  assert.ok(lv.rear.every((v) => v === 0));
  const coarse = G.lapLevels(G.analyse(s), s, s.laps[1], { n: LEN / 10 + 1, step: 10 });
  assert.strictEqual(coarse.front[50], 2, 'the highest level wins in a cell');
  const fine = G.lapLevels(G.analyse(s), s, s.laps[1], { n: LEN * 2 + 1, step: 0.5 });
  assert.deepStrictEqual(Array.from(fine.front.subarray(398, 403)), [0, 2, 2, 2, 0], 'a sample covers the cells nearest to it');
});

test('Le Mans Ultimate with a front and a rear channel only', () => {
  const s = run({ channels: 'axles', car: 'Super Formula Lights 324', heights: dipAt(400, -2), rear: dipAt(800, -1) }), r = G.analyse(s);
  assert.deepStrictEqual(r.places.map((p) => [p.axle, p.d]), [['front', 400], ['rear', 800]]);
  assert.strictEqual(r.hasKerbs, false);
  assert.strictEqual(G.lapLevels(r, s, s.laps[0], { n: LEN + 1, step: 1 }).rear[800], 2);
  near(G.gridHeights({ n: 2, rideF: [0.01, 0.02], rideR: [0.03, 0.04] }, 'rear')[1], 40);
});

test('the sample rate comes from the time channel', () => {
  const r = G.analyse(run({ hz: 50, heights: dipAt(400, -2) }));
  near(r.events[0].ms, 20); near(r.under.front, 0.02, 1e-6);
});

test('no lap that counts gives an empty result, not an error', () => {
  const r = G.analyse(run({ heights: dipAt(400, -2), lapsAre: (l) => l.forEach((x) => { x.valid = false; }) }));
  assert.deepStrictEqual([r.laps, r.events.length, r.places.length, r.under.front], [0, 0, 0, 0]);
});

test('the texts say what a place points to and where the mark comes from', () => {
  assert.strictEqual(G.pointsTo({ axle: 'rear', kind: 'low', room: 1.24 }), 'Too low: runs 1.2 mm above the mark at this speed');
  assert.strictEqual(G.pointsTo({ axle: 'front', kind: 'soft', room: 6, dip: 8 }), 'Too soft: runs 6.0 mm above the mark, fell 8.0 mm');
  assert.match(G.pointsTo({ axle: 'front', kind: 'low', room: -0.5 }), /runs 0\.5 mm below the mark/);
  assert.strictEqual(G.pointsTo({ kind: 'kerb' }), 'Kerb or paint');
  assert.deepStrictEqual(G.cures(true, true), [['low', 'Too low: it already runs within 4 mm of the mark at that speed. Raise that end, or hold it up with the third spring.'],
    ['soft', 'Too soft: it has room at that speed and fell through it. Stiffer springs, more bump damping or packers at that end.'], ['kerb', 'Kerb or paint: the line, not the setup.']]);
  assert.deepStrictEqual(G.cures(false, false).map((c) => c[0]), ['low', 'soft']);
  assert.match(G.cures(false, false)[0][1], /Raise that end, or fit stiffer springs to hold it up\.$/);
  const r = G.analyse(run({ car: 'Super Formula Lights 324' }));
  assert.strictEqual(G.markText(r.marks), 'The mark is where the middle of the axle touches: front under 0 mm with left and right within 8 mm, measured on this car; rear under 0 mm with left and right within 8 mm, by the channel alone for this car.');
  assert.strictEqual(G.struck(r), false);
  assert.deepStrictEqual(['front', 'rear'].map((a) => G.struck(G.analyse(run({ heights: dipAt(400, -2) })), a)), [true, false]);
});

test('an iRacing recording: the material channel is read and a kerb strike is told from one on asphalt', async () => {
  const lap = sim.drive({ laps: 4 }), hit = (d) => (j) => lap.speed[j] > 20 && Math.abs(lap.dist[j] - d) < 1.5;
  const fast = [0.05, 0.3, 0.55, 0.8].map((f) => Math.round(f * lap.length)).filter((d) => lap.speed[lap.dist.findIndex((x) => x > d)] > 25).slice(0, 2);
  assert.strictEqual(fast.length, 2);
  const [road, kerb] = fast, onRoad = hit(road), onKerb = hit(kerb), height = (j) => (onRoad(j) || onKerb(j) ? -0.002 : 0.03);
  const cols = ['LF', 'RF', 'LR', 'RR'].map((w) => [w + 'rideHeight', 4, 'm', w[1] === 'F' ? height : () => 0.05]);
  cols.push(['PlayerTrackSurfaceMaterial', 2, '', (j) => (onKerb(j) ? 11 : 1)]);
  const s = STA.session.fromIbt(await STA.ibt.read(makeIbt(lap, { cols }), { want: STA.session.IBT_WANT }), { name: 'strike.ibt' });
  assert.ok(s.ch.material.includes(11) && s.ch.material.includes(1));
  const r = G.analyse(s);
  assert.strictEqual(r.places.length, 2);
  for (const [d, isKerb] of [[road, false], [kerb, true]]) {
    const p = r.places.find((x) => Math.abs(x.d - d) < 5);
    assert.ok(p && p.share === 1 && (p.kind === 'kerb') === isKerb, 'at ' + d);
  }
});
