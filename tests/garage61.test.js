const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');
const { HEADER, rows, csv, fileName } = require('./helpers/g61.js');
const G6 = STA.garage61;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' against ' + b);
const read = (list, name, header) => G6.read(csv(list, header), name || 'lap.csv');

test('looksLike needs all four of Speed, LapDistPct, Brake and Throttle in the header', () => {
  const need = ['Speed', 'LapDistPct', 'Brake', 'Throttle'];
  assert.strictEqual(G6.looksLike(need.join(',') + '\n1,2,3,4'), true);
  assert.strictEqual(G6.looksLike(' Lat, Throttle , Brake,LapDistPct,Speed\r\n'), true);
  for (const k of need) assert.strictEqual(G6.looksLike(need.filter((x) => x !== k).concat('Lat').join(',') + '\n' + k), false, 'without ' + k);
  assert.strictEqual(G6.looksLike(''), false);
});

test('a whole lap takes the time in its file name, with the ends extended to the line', () => {
  const name = fileName(30.06, 'Kestrel Sprint', 'Mossvale Park', 'Ann Invented');
  const r = read(rows(), name);
  assert.strictEqual(r.time, 30.06);
  assert.strictEqual(r.whole, true);
  assert.deepStrictEqual([r.driver, r.car, r.track, r.source, r.fileName], ['Ann Invented', 'Kestrel Sprint', 'Mossvale Park', 'Garage 61', name]);
  assert.strictEqual(r.id, 'g61|kestrel sprint|mossvale park|30.060');
  const k = 30.06 / 30, f = r.data.f, t = r.data.t;
  near(t[0], (0.5 / 60) * k, 1e-9, 'first sample is not at the line');
  near(30.06 - t[t.length - 1], (0.5 / 60) * k, 1e-9, 'last sample is short of the line');
  near(t[600] - t[0], 10 * k, 1e-9);
  near(f[0], 0.5 / 1800, 1e-12);
  assert.ok(r.data.lat instanceof Float64Array && r.data.lon instanceof Float64Array && r.data.speed instanceof Float32Array);
});

test('without a usable name the clock is rows over 60', () => {
  const r = read(rows({ n: 2100 }));
  near(r.time, 35, 1e-9);
  near(r.data.t[r.data.t.length - 1] + 0.5 / 60, 35, 1e-9);
  assert.deepStrictEqual([r.car, r.track, r.driver], ['', '', '']);
});

test('the lead-in and run-out are estimated from the pace at each end', () => {
  const list = rows().slice(9, -30);
  const r = read(list);
  near(r.data.t[0], 9.5 / 60, 1e-9);
  near(r.time, 30, 1e-9);
});

test('a row wrapped past the line at the end, and a piece of the previous lap at the start, are dropped', () => {
  const clean = rows();
  const tail = [0.0002, 0.0007].map((p) => Object.assign({}, clean[0], { LapDistPct: p }));
  const lead = [0.9985, 0.999, 0.9996].map((p) => Object.assign({}, clean[0], { LapDistPct: p, Speed: 11 }));
  const name = fileName(30);
  const r = read(lead.concat(clean, tail), name);
  assert.strictEqual(r.data.f.length, 1800);
  near(r.data.f[0], 0.5 / 1800, 1e-12);
  near(r.data.f[1799], 1799.5 / 1800, 1e-12);
  assert.strictEqual(r.time, 30);
  near(r.data.t[0], 0.5 / 60, 1e-9);
  assert.ok(Array.from(r.data.speed).every((v) => v === 40));
});

test('duplicated rows and small steps back leave the distance strictly increasing', () => {
  const list = rows();
  for (let i = 100; i < 1700; i += 97) list[i] = Object.assign({}, list[i - 1]);
  for (let i = 150; i < 1700; i += 131) list[i] = Object.assign({}, list[i], { LapDistPct: list[i - 4].LapDistPct });
  const r = read(list, fileName(30));
  assert.strictEqual(r.time, 30);
  assert.ok(r.data.f.length < 1800);
  for (let i = 1; i < r.data.f.length; i++) assert.ok(r.data.f[i] > r.data.f[i - 1], 'at ' + i);
});

test('a name that disagrees with a whole lap by more than 0.3% is the wrong name', () => {
  assert.strictEqual(read(rows(), fileName(30.075)).time, 30.075);
  assert.strictEqual(read(rows(), fileName(29.925)).time, 29.925);
  for (const t of [30.11, 29.89, 34]) assert.throws(() => read(rows(), fileName(t)), /wrong name/, String(t));
});

test('a file with an unknown name is accepted with an empty car and track', () => {
  const r = read(rows(), 'my best one.csv');
  assert.deepStrictEqual([r.car, r.track, r.driver, r.whole], ['', '', '', true]);
  near(r.time, 30, 1e-9);
});

test('a lap that stops short of the line is kept, marked not whole, with an estimated time', () => {
  const r = read(rows({ to: 0.983 }), fileName(34));
  assert.strictEqual(r.whole, false);
  near(r.upTo, r.data.f[r.data.f.length - 1], 0);
  near(r.upTo, 0.983, 0.001);
  assert.strictEqual(read(rows()).upTo, 1);
  near(r.time, 30, 0.02);
  assert.strictEqual(read(rows({ to: 0.997 })).whole, true);
  assert.strictEqual(read(rows({ to: 0.993 })).whole, false);
  assert.strictEqual(read(rows({ from: 0.008 })).whole, false);
  assert.strictEqual(read(rows({ from: 0.003 })).whole, true);
  assert.strictEqual(read(rows({ to: 0.983 }), fileName(30.05)).time, 30.05, 'a name that agrees is still used');
});

test('files that cannot be a lap are refused', () => {
  assert.throws(() => read(rows({ to: 0.965 })), /whole lap/);
  assert.strictEqual(read(rows({ to: 0.975 })).whole, false);
  assert.throws(() => read(rows({ n: 599 })), /too few samples/);
  near(read(rows({ n: 600 })).time, 10, 1e-9);
  const repeated = rows({ n: 620 });
  for (let i = 10; i < 600; i += 20) repeated[i] = Object.assign({}, repeated[i - 1]);
  assert.throws(() => read(repeated), /whole lap/, '600 rows but fewer than 600 usable samples');
  assert.throws(() => G6.read('a,b,c\n1,2,3\n', 'x.csv'), /not a lap exported from Garage 61/);
  assert.throws(() => read(rows(), 'x.csv', HEADER.filter((k) => k !== 'Lat')), /position/);
  assert.throws(() => read(rows(), 'x.csv', HEADER.filter((k) => k !== 'Lon')), /position/);
  assert.throws(() => G6.read('x'.repeat(40000001), 'x.csv'), /too large/);
});

test('a required channel that is mostly empty is reported missing, and an optional one is left out', () => {
  const list = rows();
  for (let i = 0; i < 400; i++) list[i].RPM = '';
  for (let i = 0; i < 100; i++) list[i].Gear = '';
  const r = read(list);
  assert.strictEqual(r.data.rpm, undefined);
  assert.ok(r.data.gear);
  for (let i = 0; i < 400; i++) list[i].Speed = '';
  assert.throws(() => read(list), /missing its speed/);
});

test('true and false become 1 and 0, steering becomes degrees and accelerations become g', () => {
  const list = rows();
  list.forEach((r, i) => { r.P2PActive = i < 900 ? 'true' : 'false'; r.DRSActive = i < 900 ? 'false' : 'true'; r.SteeringWheelAngle = Math.PI / 6; r.LatAccel = 2 * STA.G; r.LongAccel = -STA.G; });
  const d = read(list).data;
  assert.deepStrictEqual([d.p2p[0], d.p2p[1799], d.drs[0], d.drs[1799]], [1, 0, 0, 1]);
  near(d.steer[5], 30, 1e-4);
  near(d.latG[5], 2, 1e-5);
  near(d.longG[5], -1, 1e-5);
});

test('file names: a car name with a dash stays whole and a browser copy suffix is ignored', () => {
  const car = 'Marlin GT - Evo - B';
  assert.deepStrictEqual(G6.fromName('Garage 61 - Ann Invented - ' + car + ' - Mossvale Park - 1.02.345 - zz11.csv'),
    { driver: 'Ann Invented', car, track: 'Mossvale Park', time: 62.345 });
  const copy = G6.fromName('Garage 61 - Ann Invented - Kestrel Sprint - Mossvale Park - 1.02.345 (1).csv');
  assert.deepStrictEqual(copy, { driver: 'Ann Invented', car: 'Kestrel Sprint', track: 'Mossvale Park', time: 62.345 });
  assert.strictEqual(G6.fromName('Other - Ann - Kestrel - Mossvale - 1.02.345.csv'), null);
  assert.strictEqual(G6.fromName('Garage 61 - Ann - Mossvale - 1.02.345.csv'), null);
  assert.strictEqual(G6.fromName('notes.csv'), null);
});

test('sameCar is the same name or one of the three listed pairs', () => {
  assert.ok(G6.sameCar('Kestrel Sprint', 'kestrel  sprint'));
  assert.ok(G6.sameCar('Kestrel', 'Kestrel'));
  for (const [a, b] of [['Ray FF1600', 'Ray Formula 1600'], ['Super Formula Lights', 'Super Formula Lights 324'], ['Aston Martin Valkyrie AMR-LMH', 'Aston Martin Valkyrie LMH']]) {
    assert.ok(G6.sameCar(a, b), a);
    assert.ok(G6.sameCar(b, a), b);
  }
  for (const [a, b] of [['Kestrel Lights', 'Kestrel Lights 324'], ['Kestrel GT3', 'Kestrel GT3 2020'], ['Wren FF1600', 'Wren Formula 1600'], ['Kestrel SF9 - Toyota', 'Kestrel SF9 - Honda'],
    ['Kestrel', 'Kestrel Lights'], ['Ray FF1600', 'Super Formula Lights'], ['Ray Formula 1600', 'Super Formula Lights 324'], ['', ''], ['', 'Kestrel']]) assert.ok(!G6.sameCar(a, b), a + ' / ' + b);
  assert.ok(!G6.sameCar(undefined, undefined));
});

const LEN = 3000, RAD = LEN / (2 * Math.PI), DEG = 180 / Math.PI / 6371000, LAT0 = 10;
const point = (p, out, east) => {
  const r = RAD + out, a = 2 * Math.PI * p;
  return [LAT0 + r * Math.sin(a) * DEG, 20 + (r * Math.cos(a) + (east || 0)) * DEG / Math.cos(LAT0 * Math.PI / 180)];
};
function trackSession(meta, best) {
  const n = 3200, distU = new Float64Array(n), lat = new Float64Array(n), lon = new Float64Array(n), i0 = 50, dBase = 500;
  for (let i = 0; i < n; i++) { distU[i] = dBase + i - i0; [lat[i], lon[i]] = point((i - i0) / LEN, 0); }
  return { meta: Object.assign({ sim: 'iracing', car: 'Kestrel Sprint' }, meta), bestLap: best === null ? null : { time: best || 100 }, trackLen: LEN,
    ch: { distU, lat, lon }, refLap: { i0, i1: i0 + LEN + 1, dBase } };
}
function lapOf(extra, off, east) {
  const n = 1000, f = new Float64Array(n), lat = new Float64Array(n), lon = new Float64Array(n);
  for (let i = 0; i < n; i++) { f[i] = (i + 0.5) / n; [lat[i], lon[i]] = point(f[i], off ? off(f[i]) : 0, east); }
  return Object.assign({ time: 99, car: 'Kestrel Sprint', cars: [], data: { f, lat, lon } }, extra);
}

test('onTrack matches on position, not on shape, and not on another layout at the same place', () => {
  const s = trackSession();
  assert.strictEqual(G6.onTrack(lapOf(), s), true);
  assert.strictEqual(G6.onTrack(lapOf({}, () => 10), s), true);
  assert.strictEqual(G6.onTrack(lapOf({}, () => 20), s), false, 'typically 20 m away');
  assert.strictEqual(G6.onTrack(lapOf({}, null, 1500), s), false, 'the same shape somewhere else');
  assert.strictEqual(G6.onTrack(lapOf({}, (p) => (p < 0.2 ? 200 : 0)), s), false, 'a fifth of the lap goes another way');
  assert.strictEqual(G6.onTrack(lapOf({}, (p) => (p < 0.2 ? 60 : 0)), s), false);
  assert.strictEqual(G6.onTrack(lapOf({}, (p) => (p < 0.2 ? 30 : 0)), s), true);
  assert.strictEqual(G6.onTrack(lapOf({}, (p) => (p < 0.05 ? 200 : 0)), s), true);
  assert.strictEqual(G6.onTrack(lapOf(), Object.assign({}, s, { refLap: null })), false);
  assert.strictEqual(G6.onTrack(lapOf(), Object.assign({}, s, { ch: { distU: s.ch.distU } })), false);
});

test('choose takes the quickest usable lap and says why the others are not used', () => {
  const refs = [lapOf({ time: 99.5 }), lapOf({ time: 98 }), lapOf({ time: 90 }), lapOf({ time: 101 }), lapOf({ time: 97, car: 'Marlin Coupe' }), lapOf({ time: 50 }, null, 1500)];
  const out = G6.choose(refs, trackSession());
  assert.deepStrictEqual(out.here.map((x) => [x.ref.time, x.state]), [[90, 'far'], [97, 'car'], [98, 'use'], [99.5, 'use'], [101, 'slower']]);
  assert.strictEqual(out.use, refs[1]);
  const state = (ref, s) => G6.choose([ref], s || trackSession()).here[0].state;
  assert.strictEqual(state(lapOf({ time: 100 })), 'slower', 'an equal lap has nothing to teach');
  assert.strictEqual(state(lapOf({ time: 92.6 })), 'use');
  assert.strictEqual(state(lapOf({ time: 92.5 })), 'far');
  assert.strictEqual(state(lapOf(), trackSession({ weather: { category: 'wet' } })), 'wet');
  assert.strictEqual(state(lapOf(), trackSession({ weather: { category: 'dry' } })), 'use');
  assert.strictEqual(state(lapOf(), trackSession({ weather: { category: 'unknown' } })), 'use');
});

test('choose accepts a car allowed on the lap, and gives nothing outside iRacing or without a best lap', () => {
  const other = lapOf({ car: 'Marlin Coupe' });
  assert.strictEqual(G6.choose([other], trackSession()).use, null);
  assert.strictEqual(G6.choose([Object.assign({}, other, { cars: ['kestrel sprint'] })], trackSession()).here[0].state, 'use');
  for (const s of [trackSession({ sim: 'lmu' }), trackSession({}, null)]) assert.deepStrictEqual(G6.choose([lapOf()], s), { use: null, here: [] });
});

test('grid puts the lap on the run\'s metre grid', () => {
  const list = rows();
  list.forEach((r) => { r.Speed = 20 + 30 * r.LapDistPct; r.Gear = r.LapDistPct < 0.5 ? 3 : 4; r.P2PActive = r.LapDistPct < 0.5 ? 'false' : 'true'; r.DRSActive = r.P2PActive; });
  const ref = read(list, fileName(30.03)), n = 2401, L = 4800, g = G6.grid(ref, n, L);
  assert.deepStrictEqual([g.n, g.step, g.d[0], g.d[1], g.d[n - 1], g.t.length, g.speed.length], [n, 2, 0, 2, L, n, n]);
  assert.strictEqual(g.t[0], 0);
  assert.strictEqual(g.t[n - 1], 30.03);
  near(g.t[600], 30.03 / 4, 0.001);
  near(g.speed[600], 27.5, 0.001);
  near(g.speed[1800], 42.5, 0.001);
  for (const k of ['gear', 'p2p', 'drs']) assert.strictEqual(new Set(g[k]).size, 2, k + ' is stepped, never in between');
  assert.ok(g.rpm && g.latG && g.steer && g.brake && g.throttle && g.longG);
});

test('the push to pass channel is read from an .ibt and stepped onto the lap grid', async () => {
  assert.ok(STA.session.IBT_WANT.indexOf('P2P_Status') >= 0);
  const ibt = await STA.ibt.read(makeIbt(sim.drive({ laps: 2 })), { want: STA.session.IBT_WANT });
  ibt.vars.P2P_Status = { data: Uint8Array.from({ length: ibt.n }, (_, i) => (i % 400 < 200 ? 1 : 0)) };
  const s = STA.session.fromIbt(ibt, { name: 'p.ibt' });
  assert.ok(s.ch.p2p);
  const g = STA.session.lapGrid(s, s.bestLap);
  assert.ok(g.p2p);
  assert.deepStrictEqual(Array.from(new Set(g.p2p)).sort(), [0, 1]);
});

test('library: comparison laps keep their typed arrays, stay out of the export and go with clear all', async () => {
  const lib = STA.library;
  await lib.open(true);
  const rec = read(rows(), fileName(30, 'Secretive Car'));
  await lib.saveTarget(rec);
  const back = (await lib.targets())[0];
  assert.strictEqual(back.id, rec.id);
  assert.ok(back.data.f instanceof Float64Array && back.data.lat instanceof Float64Array && back.data.speed instanceof Float32Array);
  assert.strictEqual(back.data.f.length, 1800);
  const text = JSON.stringify(await lib.exportAll());
  assert.ok(!/secretive|targets/i.test(text));
  await lib.removeTarget(rec.id);
  assert.strictEqual((await lib.targets()).length, 0);
  await lib.saveTarget(rec);
  await lib.clearAll();
  assert.strictEqual((await lib.targets()).length, 0);
});
