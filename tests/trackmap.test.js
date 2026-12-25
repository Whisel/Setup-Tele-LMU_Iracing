const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const T = STA.tracks;

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } } });

const G = 9.81, DEG = Math.PI / 180, R_EARTH = 6371000;
const LAYOUT = [{ at: 200, len: 120, r: 80, dir: 1 }, { at: 700, len: 150, r: 100, dir: -1 }, { at: 1400, len: 100, r: 70, dir: 1 }];
const ORIGIN = { lat0: 47.2, lon0: 14.7 };
let serial = 0;

function session(o) {
  o = Object.assign({ sim: 'iracing', track: 'Test Ring', car: 'Car A', length: 2000, corners: LAYOUT, laps: 3, kmh: [90, 144, 180], shift: 0 }, o);
  const span = Math.round(o.length), n = span * o.laps + 2;
  const ch = {};
  for (const k of ['t', 'distU', 'speed', 'latG', 'x', 'y', 'throttle', 'brake']) ch[k] = new Float64Array(n);
  let t = 0, head = 0, x = 0, y = 0;
  for (let i = 0; i < n; i++) {
    const d = i % span, q = o.corners.findIndex((c) => d >= c.at + o.shift && d < c.at + o.shift + c.len), c = o.corners[q];
    const v = c ? o.kmh[q % o.kmh.length] / 3.6 : 60, k = c ? c.dir / c.r : 0;
    t += 1 / v; head += k; x += Math.cos(head); y += Math.sin(head);
    ch.t[i] = t; ch.distU[i] = i; ch.speed[i] = v; ch.latG[i] = (k * v * v) / G; ch.x[i] = x; ch.y[i] = y; ch.throttle[i] = c ? 0.4 : 1; ch.brake[i] = 0;
  }
  const laps = Array.from({ length: o.laps }, (_, k) => ({ idx: k, num: k + 1, i0: k * span, i1: (k + 1) * span, d0: k * span, d1: (k + 1) * span, dBase: k * span, t0: ch.t[k * span], time: 60 + k * 0.1, complete: true, valid: true }));
  if (o.geo) {
    const east = (o.geo.lon0 - ORIGIN.lon0) * DEG * R_EARTH * Math.cos(ORIGIN.lat0 * DEG), north = (o.geo.lat0 - ORIGIN.lat0) * DEG * R_EARTH;
    for (let i = 0; i < n; i++) { ch.x[i] -= east; ch.y[i] -= north; }
  }
  if (o.lapsAre) o.lapsAre(laps);
  const meta = { sim: o.sim, car: o.car, fileName: 'run' + (++serial), trackId: o.trackId || null, geo: o.geo ? Object.assign({}, o.geo) : null };
  return { meta, trackName: o.track, trackLen: o.length, ch, n, laps, refLap: laps.find((l) => l.complete && l.valid) || null, _grids: new Map() };
}
const fresh = () => { store.clear(); T.clear(); };
const shape = (s) => s.corners.map((c) => [c.a, c.b, c.apex, c.name, c.dir]);
const bands = (s) => s.corners.map((c) => c.band);
const moved = (at, len, list) => (list || LAYOUT).map((c, i) => Object.assign({}, c, { at: c.at + at, len: c.len + len }));
const reverse = LAYOUT.map((c) => Object.assign({}, c, { dir: -c.dir }));

const bend = (at, deg, r, dir) => ({ at, len: Math.round(deg * DEG * r), r, dir: dir || 1 });

test('a second session at the same track is given the first session\'s corners', () => {
  fresh();
  const a = session({}), b = session({ corners: moved(9, -6) });
  assert.strictEqual(T.apply(a).state, 'built');
  const own = T.build(b).corners;
  assert.strictEqual(T.apply(b).state, 'used');
  assert.deepStrictEqual(shape(b), shape(a));
  assert.deepStrictEqual(shape(a).map((c) => [c[3], c[4]]), [['C1', 'L'], ['C2', 'R'], ['C3', 'L']]);
  assert.notDeepStrictEqual(own, T.list()[0].corners, 'its own laps would have said otherwise');
  assert.strictEqual(T.list().length, 1);
  assert.strictEqual(b.mapId, a.mapId);
  assert.strictEqual(T.get(b).id, a.mapId);
});

test('another sim or another track name gets its own map', () => {
  fresh();
  T.apply(session({}));
  assert.strictEqual(T.apply(session({ sim: 'lmu' })).state, 'built');
  assert.strictEqual(T.apply(session({ track: 'Other Ring' })).state, 'built');
  assert.strictEqual(T.apply(session({ track: 'test  ring' })).state, 'used');
  assert.strictEqual(T.list().length, 3);
});

test('a length more than 1% different gets a second map, within 1% the same one', () => {
  fresh();
  const first = T.apply(session({})).map;
  assert.strictEqual(T.apply(session({ length: 2016 })).state, 'used');
  const other = T.apply(session({ length: 2030 }));
  assert.strictEqual(other.state, 'built');
  assert.notStrictEqual(other.map.id, first.id);
  assert.strictEqual(T.apply(session({ length: 1970 })).state, 'built');
  assert.strictEqual(T.list().length, 3);
});

test('a different iRacing track id gets a second map with its own id', () => {
  fresh();
  const first = T.apply(session({ trackId: 11 })).map;
  const other = T.apply(session({ trackId: 12 }));
  assert.strictEqual(other.state, 'built');
  assert.notStrictEqual(other.map.id, first.id);
  assert.strictEqual(T.list().length, 2);
  assert.strictEqual(T.apply(session({ trackId: 11 })).map.id, first.id);
  assert.strictEqual(T.apply(session({})).state, 'used', 'a session without an id can use either');
});

test('a map is matched on name, length and track id, not on how one session drove its corners', () => {
  fresh();
  T.apply(session({}));
  assert.strictEqual(T.apply(session({ corners: reverse })).state, 'used');
  assert.strictEqual(T.list().length, 1);
});

test('a session whose only full lap does not count never builds a map, and uses the one that is there', () => {
  fresh();
  const pit = () => session({ lapsAre: (l) => l.forEach((x) => { x.valid = false; }) });
  const s = pit(); s.refLap = s.laps[0];
  assert.strictEqual(T.apply(s), null);
  assert.strictEqual(T.list().length, 0);
  T.apply(session({}));
  const t = pit(); t.refLap = t.laps[0];
  assert.strictEqual(T.apply(t).state, 'used');
  assert.strictEqual(T.list().length, 1);
});

test('corners of one map never share ground', () => {
  fresh();
  const m = T.apply(session({ corners: [bend(500, 60, 90), bend(500 + Math.round(60 * DEG * 90) + 60, 60, 90), bend(900, 60, 90)] })).map;
  for (let i = 1; i < m.corners.length; i++) assert.ok(m.corners[i].f0 > m.corners[i - 1].f1, 'corner ' + i);
});

test('new speeds for a car are reported, so runs already open can be brought up to date', () => {
  fresh();
  T.apply(session({ laps: 4 }));
  assert.strictEqual(T.apply(session({ laps: 1, car: 'Car B' })).speeds, false);
  const r = T.apply(session({ laps: 4, car: 'Car B' }));
  assert.deepStrictEqual([r.state, r.speeds], ['used', true]);
});

test('a map from fewer than 3 laps is replaced by a session with more, keeping its id', () => {
  fresh();
  const built = T.apply(session({ laps: 2 })).map;
  assert.strictEqual(T.apply(session({ laps: 2, corners: moved(30, 0) })).state, 'used');
  const better = session({ laps: 3, corners: moved(30, 0), length: 2012 }), r = T.apply(better);
  assert.strictEqual(r.state, 'improved');
  assert.strictEqual(r.map.id, built.id);
  assert.strictEqual(r.map.laps, 3);
  assert.strictEqual(r.map.length, 2000);
  assert.notDeepStrictEqual(r.map.corners, built.corners);
  assert.strictEqual(T.list().length, 1);
  assert.deepStrictEqual(T.list()[0], r.map);
});

test('a map from 3 laps is not replaced', () => {
  fresh();
  const built = JSON.stringify(T.apply(session({ laps: 3 })).map.corners);
  const r = T.apply(session({ laps: 5, corners: moved(30, 0) }));
  assert.strictEqual(r.state, 'used');
  assert.strictEqual(JSON.stringify(r.map.corners), built);
});

test('improving a map drops the speeds of other cars, whose corners may have moved', () => {
  fresh();
  T.apply(session({ laps: 1, car: 'Car A' }));
  const r = T.apply(session({ laps: 3, car: 'Car B', kmh: [80, 80, 80] }));
  assert.strictEqual(r.state, 'improved');
  assert.deepStrictEqual(Object.keys(r.map.cars), ['car b']);
});

test('two cars on one map have the same corners and their own bands', () => {
  fresh();
  const slow = session({ car: 'Slow', kmh: [70, 90, 80] }), quick = session({ car: 'Quick', kmh: [130, 220, 180] });
  T.apply(slow); T.apply(quick);
  assert.deepStrictEqual(shape(quick), shape(slow));
  assert.deepStrictEqual(bands(slow), ['low', 'low', 'low']);
  assert.deepStrictEqual(bands(quick), ['medium', 'high', 'high']);
  assert.strictEqual(quick.profile.corners, 3);
  assert.strictEqual(quick.profile.fast, 2);
});

test('the same car keeps its bands in a later, slower session', () => {
  fresh();
  const first = session({ kmh: [110, 170, 170] });
  T.apply(first);
  const later = session({ kmh: [80, 120, 120], laps: 5 });
  T.apply(later);
  assert.deepStrictEqual(bands(later), bands(first));
  assert.deepStrictEqual(bands(later), ['medium', 'high', 'high']);
});

test('a car seen on fewer than 3 laps has its speeds taken again from more laps', () => {
  fresh();
  T.apply(session({ car: 'A' }));
  const thin = session({ car: 'B', laps: 1, kmh: [80, 80, 80] }), full = session({ car: 'B', laps: 3, kmh: [200, 200, 200] });
  T.apply(thin); T.apply(full);
  assert.deepStrictEqual(bands(full), ['high', 'high', 'high']);
});

test('applying sets the session to the map\'s length', () => {
  fresh();
  T.apply(session({}));
  const b = session({ length: 2010 });
  T.apply(b);
  assert.strictEqual(b.trackLen, 2000);
  assert.strictEqual(b.profile.lengthM, 2000);
  assert.strictEqual(Array.from(b._grids.values())[0].n, 2001);
});

const near = { lat0: ORIGIN.lat0 + 0.00004, lon0: ORIGIN.lon0 - 0.00005 };
const apart = (a, b) => Math.max(...[0, 500, 1500].map((i) => Math.hypot(a.ch.x[i] - b.ch.x[i], a.ch.y[i] - b.ch.y[i])));

test('two sessions with origins a few metres apart overlay after applying', () => {
  fresh();
  const a = session({ geo: ORIGIN }), b = session({ geo: near });
  assert.ok(apart(a, b) > 4);
  T.apply(a); T.apply(b);
  assert.ok(apart(a, b) < 0.05, 'apart by ' + apart(a, b));
  assert.deepStrictEqual(b.meta.geo, ORIGIN);
  const g = STA.session.lapGrid(b, b.refLap);
  assert.ok(Math.abs(g.x[500] - STA.session.lapGrid(a, a.refLap).x[500]) < 0.05);
});

test('sessions still overlay when the second one improves the map', () => {
  fresh();
  const a = session({ geo: ORIGIN, laps: 2 }), b = session({ geo: near, laps: 3 });
  T.apply(a);
  assert.strictEqual(T.apply(b).state, 'improved');
  assert.ok(apart(a, b) < 0.05, 'apart by ' + apart(a, b));
});

const one = (corners) => { const s = session({ corners, kmh: [108] }); const m = T.build(s); return m.corners.map((c) => [c.dir, c.deg]); };

test('a gentle kink under 12 degrees is not a corner', () => {
  assert.deepStrictEqual(one([bend(500, 9, 120)]), []);
  const kept = one([bend(500, 16, 120)]);
  assert.strictEqual(kept.length, 1);
  assert.ok(kept[0][1] >= 12 && kept[0][1] <= 18, String(kept[0][1]));
});

test('same-direction bends less than 25 m apart are one corner, further apart two', () => {
  const pair = (gap, dir) => one([bend(500, 45, 90), bend(500 + Math.round(45 * DEG * 90) + gap, 45, 90, dir)]);
  assert.strictEqual(pair(28).length, 1);
  assert.strictEqual(pair(60).length, 2);
  assert.deepStrictEqual(pair(28, -1).map((c) => c[0]), ['L', 'R']);
});

test('no reference lap gives null and stores nothing', () => {
  fresh();
  const s = session({ lapsAre: (l) => l.forEach((x) => { x.complete = false; }) });
  assert.strictEqual(T.apply(s), null);
  assert.strictEqual(T.build(s), null);
  assert.strictEqual(T.apply(null), null);
  assert.strictEqual(T.list().length, 0);
});

const good = (over) => Object.assign({ v: 1, id: 'iracing|x|1000', key: T.keyOf('iracing', 'X'), sim: 'iracing', track: 'X', length: 1000, laps: 3, corners: [{ f0: 0.1, f1: 0.2, fa: 0.15, dir: 'L' }], cars: {} }, over);
const bad = { old: good({ v: 0 }), nokey: good({ key: '' }), nolength: good({ length: 0 }), nocorners: good({ corners: null }), backwards: good({ corners: [{ f0: 0.3, f1: 0.2 }] }), outside: good({ corners: [{ f0: 0.3, f1: 1.2 }] }), before: good({ corners: [{ f0: -0.1, f1: 0.2 }] }), nocars: good({ cars: null }), nothing: null };

test('malformed stored maps are dropped', () => {
  for (const [name, m] of Object.entries(bad)) {
    store.set('sta-tracks', JSON.stringify({ a: m, b: good() }));
    T.reset();
    assert.deepStrictEqual(Object.keys(T.all()), ['b'], name);
  }
  store.set('sta-tracks', '{not json');
  T.reset();
  assert.deepStrictEqual(T.all(), {});
});

test('stored text that is not a set of maps is ignored, and broken outlines and speeds are dropped', () => {
  for (const x of ['5', '"abc"', 'true', '[]', 'null']) { store.set('sta-tracks', x); T.reset(); assert.deepStrictEqual(T.all(), {}, x); }
  for (const over of [{ outline: { x: 5 } }, { outline: { x: [1, 2, 3], y: [1, 2] } }, { cars: { a: { laps: 3, kmh: [] } } }, { geo: { lat0: 'x' } }]) assert.strictEqual(T.importMaps({ a: good(over) }), 0, JSON.stringify(over));
});

test('malformed imported maps are dropped', () => {
  fresh();
  assert.strictEqual(T.importMaps(bad), 0);
  assert.strictEqual(T.list().length, 0);
  assert.strictEqual(T.importMaps(null), 0);
});

test('a stored map with a car entry that has no speeds does not stop the session', () => {
  fresh();
  const map = T.apply(session({})).map;
  assert.ok(map.cars['car a']);
  map.cars['car a'] = {};
  store.set('sta-tracks', JSON.stringify({ [map.id]: map }));
  T.reset();
  assert.strictEqual(T.apply(session({})).state, 'built');
});

test('a stored map with a null corner is dropped rather than thrown on', () => {
  fresh();
  assert.doesNotThrow(() => T.importMaps({ a: good({ corners: [null] }) }));
});

test('maps are stored on the device and read back', () => {
  fresh();
  const r = T.apply(session({}));
  assert.strictEqual(r.saved, true);
  T.reset();
  assert.strictEqual(T.apply(session({})).state, 'used');
});

test('list is ordered by track then sim, remove takes one away, clear all', () => {
  fresh();
  for (const [sim, track] of [['lmu', 'Beta'], ['iracing', 'Beta'], ['lmu', 'Alpha']]) T.apply(session({ sim, track }));
  assert.deepStrictEqual(T.list().map((m) => [m.track, m.sim]), [['Alpha', 'lmu'], ['Beta', 'iracing'], ['Beta', 'lmu']]);
  T.remove(T.list()[1].id);
  T.reset();
  assert.deepStrictEqual(T.list().map((m) => [m.track, m.sim]), [['Alpha', 'lmu'], ['Beta', 'lmu']]);
  T.clear();
  T.reset();
  assert.deepStrictEqual(T.list(), []);
});

test('the library export and import carry maps, and clearing the library clears them', async () => {
  fresh();
  T.apply(session({}));
  const data = JSON.parse(JSON.stringify(await STA.library.exportAll()));
  assert.strictEqual(Object.keys(data.tracks).length, 1);
  await STA.library.clearAll();
  assert.strictEqual(T.list().length, 0);
  await STA.library.importAll(data);
  assert.deepStrictEqual(T.all(), data.tracks);
});

test('an import does not overwrite a map already on the device', () => {
  fresh();
  const mine = T.apply(session({})).map, kept = JSON.stringify(mine);
  const sameId = Object.assign(JSON.parse(kept), { from: 'theirs', corners: [] });
  const sameTrack = Object.assign(JSON.parse(kept), { id: 'another', length: mine.length + 10 });
  const elsewhere = good();
  assert.strictEqual(T.importMaps({ [mine.id]: sameId, another: sameTrack, [elsewhere.id]: elsewhere }), 1);
  assert.strictEqual(JSON.stringify(T.all()[mine.id]), kept);
  assert.deepStrictEqual(Object.keys(T.all()).sort(), [elsewhere.id, mine.id].sort());
  assert.strictEqual(T.importMaps({ [mine.id]: good({ id: mine.id, length: 5000 }) }), 0);
  assert.strictEqual(JSON.stringify(T.all()[mine.id]), kept);
});
