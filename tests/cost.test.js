const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

// Rows in the shape cost.table produces: one per corner and lap.
const row = (c, lap, T, us, fuel) => ({ c, name: 'C' + c, band: 'low', lap, fuel: fuel || 0, T, us: { mid: us }, os: { mid: NaN } });
const pickUs = (r) => r.us.mid, all = () => true;
// `corners` corners of `laps` laps each; x runs 0..laps-1 and T comes from timeOf(x, lap)
const build = (corners, laps, timeOf, fuelOf) => {
  const rows = [];
  for (let c = 0; c < corners; c++) for (let k = 0; k < laps; k++) rows.push(row(c, k + 1, timeOf(k, c), k, fuelOf ? fuelOf(k) : 0));
  return rows;
};

test('more of the measure with slower corner times gives costs', () => {
  const v = STA.cost.link(build(2, 8, (x, c) => 10 + c + 0.05 * x + 0.004 * ((x * 7) % 3)), pickUs, all);
  assert.strictEqual(v.verdict, 'costs');
  assert.ok(v.t >= 2 && v.r > 0, JSON.stringify(v));
});

test('more of the measure with faster corner times gives quicker', () => {
  const v = STA.cost.link(build(2, 8, (x, c) => 10 + c - 0.05 * x + 0.004 * ((x * 7) % 3)), pickUs, all);
  assert.strictEqual(v.verdict, 'quicker');
  assert.ok(v.t <= -2 && v.r < 0, JSON.stringify(v));
});

test('no relation in 40 or more points gives flat', () => {
  // a symmetric dip in time is uncorrelated with the straight-line measure
  const v = STA.cost.link(build(3, 14, (x) => 10 + 0.001 * (x - 6.5) * (x - 6.5)), pickUs, all);
  assert.ok(v.n >= 40);
  assert.strictEqual(v.verdict, 'flat');
});

test('fewer points than MIN_POINTS gives unknown, however clear the link', () => {
  const v = STA.cost.link(build(1, STA.cost.MIN_POINTS - 1, (x) => 10 + 0.05 * x), pickUs, all);
  assert.strictEqual(v.verdict, 'unknown');
  assert.strictEqual(v.n, STA.cost.MIN_POINTS - 1);
});

test('corners with fewer than MIN_LAPS laps do not count towards the points', () => {
  assert.strictEqual(STA.cost.link(build(4, STA.cost.MIN_LAPS - 1, (x) => 10 + 0.05 * x), pickUs, all).verdict, 'unknown');
});

test('a trend that comes only from fuel does not give costs', () => {
  // fuel falls a litre a lap; corner time and the measure both fall with it, and each has its own small scatter
  const nx = [1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, -1], nt = [1, 1, -1, -1, 1, 1, -1, -1, 1, 1, -1, -1];
  const rows = [];
  for (let c = 0; c < 2; c++) for (let k = 0; k < 12; k++) { const f = 50 - k; rows.push({ c, name: 'C' + c, band: 'low', lap: k + 1, fuel: f, T: 80 + 0.03 * f + 0.002 * nt[k], us: { mid: 0.02 * f + 0.002 * nx[k] }, os: {} }); }
  assert.notStrictEqual(STA.cost.link(rows, pickUs, all).verdict, 'costs');
  // the same laps with the fuel not known (all equal) do look like a cost: it is the fuel adjustment that removes it
  const blind = rows.map((r) => Object.assign({}, r, { fuel: 0 }));
  assert.strictEqual(STA.cost.link(blind, pickUs, all).verdict, 'costs');
});

/* apply needs a session: a fake one whose lap grids are made by hand (STA.session.lapGrid is replaced for the test and put back). */
function fakeSession(laps, usOf, timeOf) {
  const s = { ch: {}, laps: [], corners: [{ name: 'C1', band: 'low', a: 10, b: 30 }] };
  for (let k = 0; k < laps; k++) s.laps.push({ idx: k, num: k + 1, complete: true, valid: true, pit: false, time: 90 + timeOf(k) });
  return s;
}
function withGrids(laps, usOf, timeOf, body) {
  const real = STA.session.lapGrid, n = 100;
  STA.session.lapGrid = (s, lap) => {
    const k = s.laps.indexOf(lap);
    return { n, step: 1, t: Array.from({ length: n }, (_, i) => (i * timeOf(k)) / (n - 1)), speed: Array.from({ length: n }, (_, i) => (i === 20 ? 19 : 20)),
      latG: Array(n).fill(1), steer: Array(n).fill(usOf(k)), brake: Array(n).fill(0), throttle: Array(n).fill(0), d: Array.from({ length: n }, (_, i) => i) };
  };
  try { return body(); } finally { STA.session.lapGrid = real; }
}
const balance = { gmax: 1, K: 0, C: 0, steerRef: 1, slide: null };
const finding = (extra) => Object.assign({ id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners', severity: 0.5 }, extra);

test('apply: a finding judged quicker is weighted x0.3 with a costText; its severity stays as measured', () => {
  const timeOf = (k) => 10 - 0.05 * k + 0.004 * ((k * 7) % 3), usOf = (k) => k;
  const an = withGrids(12, usOf, timeOf, () => STA.cost.apply(fakeSession(12, usOf, timeOf), { balance, findings: [finding()] }));
  const f = an.findings[0];
  assert.strictEqual(f.cost.verdict, 'quicker');
  assert.deepStrictEqual([f.severity, f.weight, f.costK], [0.5, 0.15, 0.3]);
  assert.match(f.costText, /Not shown to cost time/);
});

test('apply: a finding judged costs is weighted x1.2, capped at 1; its severity stays as measured', () => {
  const timeOf = (k) => 10 + 0.05 * k + 0.004 * ((k * 7) % 3), usOf = (k) => k;
  const an = withGrids(12, usOf, timeOf, () => STA.cost.apply(fakeSession(12, usOf, timeOf), { balance, findings: [finding(), finding({ id: 'us-mid-low-b', severity: 0.9 })] }));
  const [a, b] = an.findings.slice().sort((x, y) => x.id.localeCompare(y.id));
  assert.strictEqual(a.cost.verdict, 'costs');
  assert.deepStrictEqual([a.severity, a.weight], [0.5, 0.6]);
  assert.deepStrictEqual([b.severity, b.weight], [0.9, 1]);
  assert.match(a.costText, /Costs time/);
});

test('apply: a finding the driver felt is not touched, while an unfelt one beside it is judged', () => {
  const timeOf = (k) => 10 - 0.05 * k + 0.004 * ((k * 7) % 3), usOf = (k) => k;
  const an = withGrids(12, usOf, timeOf, () => STA.cost.apply(fakeSession(12, usOf, timeOf), { balance, findings: [finding({ felt: true }), finding({ id: 'other' })] }));
  const felt = an.findings.find((f) => f.felt), other = an.findings.find((f) => f.id === 'other');
  assert.strictEqual(other.cost.verdict, 'quicker', 'the laps did give a verdict');
  assert.deepStrictEqual([felt.severity, felt.weight, felt.cost, felt.costText], [0.5, undefined, undefined, undefined]);
});

test('quicker needs a stronger link than costs (review: it is the call a confound can fake)', () => {
  // the same scatter either way: strong enough for "costs" (t of about 2.25), not for "quicker"
  const noise = [3, -2, 1, -3, 2, -1, 3, -2, 1, -3, 2, -1, 0, 1];
  const rowsFor = (sign) => build(1, 14, (x) => 10 + sign * 0.02 * x + 0.055 * noise[x]);
  const up = STA.cost.link(rowsFor(1), pickUs, all), down = STA.cost.link(rowsFor(-1), pickUs, all);
  assert.ok(up.t >= 2 && up.t < STA.cost.QUICKER_T, 't ' + up.t);
  assert.strictEqual(up.verdict, 'costs');
  assert.strictEqual(down.verdict, 'unknown');
});
