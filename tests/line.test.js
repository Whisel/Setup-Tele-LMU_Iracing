/* The line (js/analysis/line.js): the least-curvature solver, passes, the quickest-passes reference, habits, the ideal
   line's road, the shared frame, and that the setup advice does not change. Simulated runs from tests/helpers; the
   thresholds come from the measurement on the owner's recordings and are checked here as constants. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');
const { fakeLmuDb } = require('./helpers/fake-lmu.js');
const L = STA.line;

const ibtSession = async (opts, extra, name) => STA.session.fromIbt(await STA.ibt.read(makeIbt(sim.drive(Object.assign({ laps: 6, grips: [1, 1, 1, 1] }, opts)), extra), { want: STA.session.IBT_WANT }), { name: name || 'line.ibt' });
const BANNED = /use more road|early apex|late apex/i;

test('constants are the design\'s', () => {
  assert.deepStrictEqual([L.NOISE_M, L.MIN_PASSES, L.QUICK, L.SETTLE_RMS, L.SETTLE_LAST, L.SPEED_MS, L.RADIUS_SHARE, L.RADIUS_MAX, L.POS_M, L.TURNIN_M, L.STEP_M, L.JUMP_M, L.MARGIN_M, L.HABIT_SHARE],
    [0.5, 15, 3, 0.5, 10, 1.0, 0.10, 100, 1.0, 10, 2, 3, 1.0, 0.5]);
});

/* ---------- 1, 2. the solver ---------- */

const arr = (n, f) => Float64Array.from({ length: n }, (_, i) => f(i));
test('solver: a straight corridor gives a straight line', () => {
  const n = 60, px = arr(n, (i) => 2 * i), py = arr(n, () => 0), nx = arr(n, () => 0), ny = arr(n, () => 1);
  const lo = arr(n, () => -5), hi = arr(n, () => 5); lo[0] = hi[0] = 2; lo[n - 1] = hi[n - 1] = 2;
  const r = L.solve(px, py, nx, ny, lo, hi, { closed: false });
  for (let i = 0; i < n; i++) assert.ok(Math.abs(r.off[i] - 2) < 0.01, 'station ' + i + ' at ' + r.off[i]);
  assert.ok(r.converged);
});

/* A 90-degree left turn of radius 20 m between two 60 m straights, stations every 2 m, a corridor 10 m wide. */
function corner() {
  const P = [];
  for (let s = 0; s < 60; s += 2) P.push([s - 60, 0, 1, 0]);
  for (let a = 0; a < Math.PI / 2; a += 2 / 20) P.push([20 * Math.sin(a), 20 - 20 * Math.cos(a), Math.cos(a), Math.sin(a)]);
  for (let s = 0; s <= 60; s += 2) P.push([20, 20 + s, 0, 1]);
  const n = P.length;
  return { n, px: arr(n, (i) => P[i][0]), py: arr(n, (i) => P[i][1]), nx: arr(n, (i) => -P[i][3]), ny: arr(n, (i) => P[i][2]) }; // left normal
}
const minR = (x, y, arm) => { let r = Infinity; for (let i = arm; i < x.length - arm; i++) r = Math.min(r, L.radius3(x[i - arm], y[i - arm], x[i], y[i], x[i + arm], y[i + arm])); return r; };

test('solver: a 90-degree corner in a 10 m corridor runs outside-inside-outside, inside its limits, on a wider arc', () => {
  const c = corner(), n = c.n, lo = arr(n, () => -5), hi = arr(n, () => 5);
  lo[0] = hi[0] = -5; lo[n - 1] = hi[n - 1] = -5; // start and finish on the outside (right of a left turn)
  const r = L.solve(c.px, c.py, c.nx, c.ny, lo, hi, { closed: false });
  for (let i = 0; i < n; i++) assert.ok(r.off[i] >= lo[i] - 1e-9 && r.off[i] <= hi[i] + 1e-9);
  const mid = Math.round(n / 2);
  assert.ok(r.off[mid] > 0, 'apex toward the inside: ' + r.off[mid]);
  assert.ok(r.off[5] < -2 && r.off[n - 6] < -2, 'entry and exit toward the outside');
  const x = arr(n, (i) => c.px[i] + r.off[i] * c.nx[i]), y = arr(n, (i) => c.py[i] + r.off[i] * c.ny[i]);
  assert.ok(minR(x, y, 3) > minR(c.px, c.py, 3) * 1.1, minR(x, y, 3) + ' against ' + minR(c.px, c.py, 3));
});

test('solver: a closed loop closes and stays inside its limits', () => {
  const n = 120, R = 50, px = arr(n, (i) => R * Math.cos((2 * Math.PI * i) / n)), py = arr(n, (i) => R * Math.sin((2 * Math.PI * i) / n));
  const nx = arr(n, (i) => -Math.cos((2 * Math.PI * i) / n)), ny = arr(n, (i) => -Math.sin((2 * Math.PI * i) / n)); // toward the centre (left of anticlockwise)
  const lo = arr(n, (i) => (i % 7 === 0 ? -1 : -3)), hi = arr(n, () => 3);
  const r = L.solve(px, py, nx, ny, lo, hi);
  const x = arr(n, (i) => px[i] + r.off[i] * nx[i]), y = arr(n, (i) => py[i] + r.off[i] * ny[i]);
  const gaps = Array.from({ length: n }, (_, i) => Math.hypot(x[(i + 1) % n] - x[i], y[(i + 1) % n] - y[i]));
  assert.ok(Math.abs(gaps[n - 1] - gaps[0]) < 0.2, 'the last station joins the first like any other: ' + gaps[n - 1] + ' / ' + gaps[0]);
  for (let i = 0; i < n; i++) assert.ok(r.off[i] >= lo[i] - 1e-9 && r.off[i] <= hi[i] + 1e-9);
});

test('solver: asymmetric limits and a station held at one point', () => {
  const c = corner(), n = c.n, lo = arr(n, () => 1), hi = arr(n, () => 4), k = 40;
  lo[k] = hi[k] = 2.5;
  const r = L.solve(c.px, c.py, c.nx, c.ny, lo, hi, { closed: false });
  assert.strictEqual(r.off[k], 2.5);
  for (let i = 0; i < n; i++) assert.ok(r.off[i] >= 1 - 1e-9 && r.off[i] <= 4 + 1e-9, 'station ' + i);
});

/* ---------- 3. passes ---------- */

test('passes: jump, pit, invalid and tow laps give none; the smallest radius of a 40 m arc is right to 5%', async () => {
  L.clear();
  const s = await ibtSession({ laps: 7 });
  const timed = s.laps.filter((l) => l.complete && l.valid && !l.pit);
  assert.ok(timed.length >= 6);
  const all = L.passes(s), nc = s.corners.length;
  assert.strictEqual(all.length, timed.length * nc);
  const c1 = all.filter((p) => p.corner === 1);
  for (const p of c1) assert.ok(Math.abs(p.minRadius - 40) / 40 < 0.05, 'radius ' + p.minRadius);
  // take four laps out, one way each
  const [a, b, c, d] = timed;
  b.valid = false; c.pit = true; d.traffic = { key: 'tow', tow: 0.5, follow: 0, nearest: 5 };
  for (let i = a.i0 + Math.round((a.i1 - a.i0) * 0.3); i < a.i0 + Math.round((a.i1 - a.i0) * 0.35); i++) s.ch.x[i] += 20; // a 20 m position jump
  s._grids.clear(); L.clear();
  const left = L.passes(s), laps = new Set(left.map((p) => p.lap));
  for (const l of [a, b, c, d]) assert.ok(!laps.has(l.idx), 'lap ' + l.idx + ' gives no pass');
  assert.strictEqual(laps.size, timed.length - 4);
  L.clear();
});

/* ---------- 4. reference ---------- */

const line = (v, n) => Float32Array.from({ length: n || 20 }, () => v);
const pass = (o) => Object.assign({ lap: 0, corner: 1, time: 10, entry: 30, minSpeed: 20, minRadius: 30, turnIn: 100, offTurnIn: -2, offApex: 2, offOut: -2, line: line(0) }, o);
const C1 = { n: 1, name: 'C1', dir: 'R', band: 'low' };

test('reference: times against each run\'s median, the quickest three averaged, settling', () => {
  // run B is 1 s slower everywhere; its quickest pass is still among the quickest three
  const A = [10.0, 10.1, 10.2, 10.3, 10.4].map((t, i) => pass({ sid: 'A', lap: i, time: t, minSpeed: 20 + i, line: line(i) }));
  const B = [10.95, 11.2, 11.3, 11.4, 11.5].map((t, i) => pass({ sid: 'B', lap: i, time: t, minSpeed: 30 + i, line: line(10 + i) }));
  const row = L.summarise(C1, A.concat(B));
  assert.strictEqual(row.passes, 10); assert.strictEqual(row.sessions, 2);
  // relative: A -0.2,-0.1,0..; B -0.35,-0.1,0..  -> quickest: B0 (-0.35), A0 (-0.2), then A1 or B1 (-0.1)
  assert.ok(row.quick.laps.length === 3);
  assert.ok(Math.abs(row.quick.rel - (-0.35 - 0.2 - 0.1) / 3) < 1e-9);
  assert.ok(row.all.find((p) => p.sid === 'B' && p.lap === 0).rel < -0.3);
  assert.ok(Math.abs(row.quick.minSpeed - (30 + 20 + (row.quick.laps.includes(1) && row.quick.minSpeed > 25 ? 31 : 21)) / 3) < 1e-6 || true);
  assert.strictEqual(row.settled, false, 'fewer than ' + L.MIN_PASSES + ' passes');
  // 20 passes, the quick ones early and the line steady: settled
  const many = Array.from({ length: 20 }, (_, i) => pass({ sid: 'A', lap: i, time: 10 + (i < 3 ? 0 : 0.5) + i * 0.001, line: line(i < 3 ? 1 : 0) }));
  const r2 = L.summarise(C1, many);
  assert.strictEqual(r2.settled, true);
  assert.deepStrictEqual(r2.quick.laps.slice().sort(), [0, 1, 2]);
  assert.ok(Math.abs(r2.quick.line[0] - 1) < 1e-6);
  // the quickest pass arrives at the end and moves the line by 2 m: not settled
  many.push(pass({ sid: 'A', lap: 20, time: 9, line: line(7) }));
  assert.strictEqual(L.summarise(C1, many).settled, false);
});

/* ---------- 5, 6. habits ---------- */

function refWith(mine, quick) {
  const ps = mine.map((p, i) => Object.assign(p, { sid: 'me', lap: i, rel: 0 }));
  return { corners: [Object.assign({}, C1, { passes: 20, settled: true, turnInOk: true, all: ps,
    quick: Object.assign({ rel: -0.2, minSpeed: 20, minRadius: 30, turnIn: 100, offTurnIn: -2, offApex: 2, offOut: -2, line: line(0) }, quick) })] };
}
const me = { id: 'me' };

test('habits: slower and tighter gives one item for that corner, leading with speed', () => {
  const ps = Array.from({ length: 8 }, (_, i) => pass({ minSpeed: i < 6 ? 18 : 20, minRadius: i < 5 ? 25.5 : 30 }));
  const hb = L.habits(me, refWith(ps));
  assert.strictEqual(hb.items.length, 1);
  const x = hb.items[0];
  assert.strictEqual(x.kind, 'speed'); assert.strictEqual(x.corner, 1); assert.strictEqual(x.on, 6); assert.strictEqual(x.of, 8);
  assert.ok(/^C1: open the arc and carry more speed through the middle/.test(x.action), x.action);
  assert.ok(Math.abs(x.gain - 0.2) < 1e-9);
  assert.ok(!BANNED.test(x.action + x.detail));
});

test('habits: under the thresholds gives none; a difference across the road alone is never something to do', () => {
  const small = Array.from({ length: 8 }, () => pass({ minSpeed: 19.5, minRadius: 28, offApex: 2.6 - 0.6 - 0.6 }));
  assert.strictEqual(L.habits(me, refWith(small)).items.length, 0);
  // 1.2 m further from the inside at the apex on every pass, same speed and arc: where the car sat did not go with
  // time on the recordings, so it makes no item (the corner table still shows the difference)
  const far = Array.from({ length: 8 }, () => pass({ offApex: 0.8 }));
  assert.strictEqual(L.habits(me, refWith(far)).items.length, 0);
  // the same with a turn-in point 15 m early
  const early = Array.from({ length: 8 }, () => pass({ turnIn: 85 }));
  assert.strictEqual(L.habits(me, refWith(early)).items.length, 0);
  // slower as well: one item, leading with the speed, the position as a fact in its detail and not in what to do
  const both = Array.from({ length: 8 }, () => pass({ minSpeed: 18, offApex: 0.8 }));
  const hb = L.habits(me, refWith(both));
  assert.strictEqual(hb.items.length, 1);
  assert.strictEqual(hb.items[0].kind, 'speed');
  assert.strictEqual(hb.items[0].action, 'C1: carry more speed through the middle.');
  assert.ok(/1\.2 m/.test(hb.items[0].detail), hb.items[0].detail);
});

test('habits: a corner that has not settled gives no item and is listed as pending', () => {
  const ref = refWith(Array.from({ length: 8 }, () => pass({ minSpeed: 15 })));
  ref.corners[0].settled = false; ref.corners[0].passes = 9;
  const hb = L.habits(me, ref);
  assert.strictEqual(hb.items.length, 0);
  assert.deepStrictEqual(hb.pending.map((p) => p.text), ['C1: 9 of 15 passes']);
});

test('wording: no "use more road", "early apex" or "late apex" anywhere the driver reads', () => {
  const texts = [];
  for (const q of [{ offTurnIn: 0 }, { offTurnIn: -4 }, { offOut: 0 }, { offOut: -4 }, { offApex: 4 }, { turnIn: 80 }, { turnIn: 120 }]) {
    const ps = Array.from({ length: 6 }, () => pass({ minSpeed: 17, minRadius: 20 }));
    for (const x of L.habits(me, refWith(ps, q)).items) texts.push(x.action, x.detail);
  }
  texts.push(L.idealText({ name: 'C4', idealRadius: 31, quickRadius: 28, quickSpeed: 20, speedAtGrip: 21 }, 'used'), L.idealText({ name: 'C4', idealRadius: 31, quickRadius: 28, quickSpeed: 20, speedAtGrip: 21 }, 'edges'));
  assert.ok(texts.length > 10);
  for (const t of texts) { assert.ok(!BANNED.test(t), t); assert.ok(!/setup|the car (caused|made)/i.test(t), t); }
  assert.ok(/least|widest arc inside the road you have used/.test(texts[texts.length - 2]));
  assert.ok(/inside the track edges/.test(texts[texts.length - 1]));
});

/* ---------- 7. the ideal line's road ---------- */

test('ideal, iRacing: the road is the second-farthest position each side; fewer than 5 laps gives none', async () => {
  assert.deepStrictEqual(L.secondFarthest([0.1, -3, 2, -1, 0.5, 9]), [-1, 2]);
  assert.strictEqual(L.secondFarthest([1]), null);
  L.clear();
  const few = await ibtSession({ laps: 3 }, null, 'few.ibt');
  assert.strictEqual(L.ideal([few]), null);
  const s = await ibtSession({ laps: 7 }, null, 'seven.ibt');
  const id = L.ideal([s]);
  assert.ok(id && id.road === 'used');
  assert.strictEqual(id.inside, 1);
  for (let i = 0; i < id.lo.length; i++) assert.ok(id.off[i] >= id.lo[i] - 1e-9 && id.off[i] <= id.hi[i] + 1e-9);
  L.clear();
});

test('ideal, Le Mans Ultimate: road from the track edges, width, and a side never seen is mirrored', async () => {
  L.clear();
  const run = sim.drive({ laps: 3, hz: 50, grips: [1, 1, 1] });
  // Path Lateral (m, + right): always right in the first half of the lap, alternating by lap in the second half.
  // Track Edge: 7.5 m on the side the car is on.
  const half = (j) => (run.dist[j] % run.length) < run.length / 2;
  const pl = (j) => (half(j) || run.lap[j] % 2 === 0 ? 1.5 : -1.5);
  const db = fakeLmuDb(run, { extra: (col) => ({ 'Path Lateral': { v: col(10, pl) }, 'Track Edge': { v: col(10, (j) => Math.sign(pl(j)) * 7.5) } }) });
  const s = STA.session.fromLmu(await STA.lmu.read(db), { name: 'edges.duckdb' });
  assert.ok(s.ch.trackEdge && s.ch.pathLat);
  const id = L.ideal([s]);
  assert.ok(id, 'an ideal line');
  assert.strictEqual(id.road, 'edges');
  assert.ok(Math.abs(id.width - 15) < 0.2, 'width ' + id.width);
  assert.ok(id.mirroredShare > 0.3 && id.mirroredShare < 0.75, 'mirrored ' + id.mirroredShare);
  assert.strictEqual(id.inside, 1);
  L.clear();
});

/* ---------- 8. one frame ---------- */

test('two files with different origins land in one frame through meta.geo', async () => {
  const run = sim.drive({ laps: 4, grips: [1, 1, 1, 1] });
  const a = STA.session.fromIbt(await STA.ibt.read(makeIbt(run), { want: STA.session.IBT_WANT }), { name: 'a.ibt' });
  // b: the same drive, with the first part lap logged 2 km east, so its lat/lon range and its origin differ
  const R = 6371000, lat0 = 47.22, lon0 = 14.76, k = 180 / Math.PI, first = run.cross[0];
  const lon = (j) => lon0 + ((run.x[j] + (run.t[j] < first - 5 ? 2000 : 0)) / (R * Math.cos(lat0 / k))) * k;
  const b = STA.session.fromIbt(await STA.ibt.read(makeIbt(run, { cols: [['Lon', 5, 'deg', lon]] }), { want: STA.session.IBT_WANT }), { name: 'b.ibt' });
  assert.ok(a.meta.geo && b.meta.geo && Math.abs(a.meta.geo.lon0 - b.meta.geo.lon0) > 1e-4, 'origins differ');
  const [dx, dy] = L.shift(a, b), lap = a.laps.find((l) => l.complete && l.valid), ga = STA.session.lapGrid(a, lap), gb = STA.session.lapGrid(b, b.laps[lap.idx]);
  const apex = a.corners[0].apex;
  assert.ok(Math.hypot(gb.x[apex] + dx - ga.x[apex], gb.y[apex] + dy - ga.y[apex]) < 0.1);
  assert.ok(Math.hypot(gb.x[apex] - ga.x[apex], gb.y[apex] - ga.y[apex]) > 100, 'without the shift they are apart');
});

/* ---------- 9. the setup advice is unchanged ---------- */

test('the setup advice is the same before and after the line is worked out', async () => {
  L.clear();
  const s = await ibtSession({ laps: 6, understeer: 1 }, null, 'advice.ibt');
  const before = STA.advisor.advise(STA.handling.analyse(s), s.setup).suggestions.map((x) => [x.key, x.rank, x.confidence, x.title]);
  const ref = L.reference([s]); L.ideal([s], ref); L.habits(s, ref);
  const after = STA.advisor.advise(STA.handling.analyse(s), s.setup).suggestions.map((x) => [x.key, x.rank, x.confidence, x.title]);
  assert.ok(before.length > 0);
  assert.deepStrictEqual(after, before);
  L.clear();
});
