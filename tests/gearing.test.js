const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

const MAX = 8000, SHIFT = 7000, HZ = 10;
/* One lap by hand: gears 1-5 pulled to the driver's shift point at full throttle, then a 10 s full-throttle run in
   top gear whose revs climb to `topRpm`, then braking. `hold` seconds at the end of the run stay at `holdRpm`. */
function lap(topRpm, opts) {
  opts = opts || {};
  const rpm = [], gear = [], throttle = [], brake = [], speed = [];
  const put = (g, r, th, br, v) => { gear.push(g); rpm.push(r); throttle.push(th); brake.push(br); speed.push(v); };
  for (let g = 1; g <= 5; g++) for (let i = 0; i < 5 * HZ; i++) put(g, 4000 + (SHIFT - 4000) * (i / (5 * HZ - 1)), 1, 0, 10 + g * 8 + i * 0.1);
  const run = 10 * HZ, hold = (opts.hold || 0) * HZ;
  for (let i = 0; i < run; i++) put(6, i >= run - hold ? opts.holdRpm : 3500 + (topRpm - 3500) * (i / (run - 1)), 1, 0, 60 + i * 0.2);
  for (let i = 0; i < 3 * HZ; i++) put(2, 5000, 0, 1, 70 - i);
  const n = gear.length;
  return { n, step: 1, t: Array.from({ length: n }, (_, i) => i / HZ), speed, rpm, gear, throttle, brake };
}
const setup = (tree) => STA.setup.fromIracing(tree, { car: 'Test', track: 'T', name: 'n' });
const geared = () => setup({ Chassis: { Gearing: { FinalDrive: '3.50', GearStack: 'Short' } } });
const fixed = () => setup({ Chassis: { Front: { ArbBlades: 3 } } });
const sess = (su, meta) => ({ meta: Object.assign({ maxRpm: MAX, gears: 6, shiftRpm: SHIFT }, meta), setup: su, corners: [] });
const grids = (topRpm, opts) => [lap(topRpm, opts), lap(topRpm, opts)];

test('the test setups: one has gearing settings, the other has none', () => {
  assert.ok(STA.setup.byRole(geared(), 'finalDrive').length >= 1 && STA.setup.byRole(geared(), 'gear').length >= 1);
  assert.deepStrictEqual([STA.setup.byRole(fixed(), 'finalDrive').length, STA.setup.byRole(fixed(), 'gear').length], [0, 0]);
});

test('top gear at 80% of the shift point at the fastest point gives one gear-long finding', () => {
  const out = STA.gearing.analyse(sess(geared()), grids(0.8 * SHIFT), 'the fastest laps');
  assert.ok(Math.abs(out.shiftRpm - SHIFT) < 100, 'shift ' + out.shiftRpm);
  assert.ok(Math.abs(out.fastest.reach - 0.8) < 0.01, 'reach ' + out.fastest.reach);
  assert.deepStrictEqual(out.findings.map((f) => [f.id, f.kind]), [['gear-long', 'gearLong']]);
  assert.strictEqual(out.fixed, false);
});

test('top gear at 96% of the shift point gives no gearing finding', () => {
  const out = STA.gearing.analyse(sess(geared()), grids(0.96 * SHIFT), 'the fastest laps');
  assert.ok(Math.abs(out.fastest.reach - 0.96) < 0.01);
  assert.deepStrictEqual(out.findings, []);
});

test('held above the limiter threshold in top gear for more than 1.5% of the lap gives a limiter finding', () => {
  const out = STA.gearing.analyse(sess(geared()), grids(0.96 * SHIFT, { hold: 3, holdRpm: 7900 }), 'the fastest laps');
  assert.ok(out.limiterShare > 0.015, 'share ' + out.limiterShare);
  const f = out.findings.find((x) => x.id === 'limiter');
  assert.ok(f, JSON.stringify(out.findings.map((x) => x.id)));
  assert.strictEqual(f.kind, 'limiter');
});

test('a short time at the limit (under 1.5% of the lap) gives no limiter finding', () => {
  const out = STA.gearing.analyse(sess(geared()), grids(0.96 * SHIFT, { hold: 0.5, holdRpm: 7900 }), 'the fastest laps');
  assert.ok(out.limiterShare > 0 && out.limiterShare < 0.015, 'share ' + out.limiterShare);
  assert.ok(!out.findings.some((x) => x.id === 'limiter'));
});

test('meta.gears above the highest gear used gives a gear-unused finding', () => {
  const out = STA.gearing.analyse(sess(geared(), { gears: 7 }), grids(0.96 * SHIFT), 'the fastest laps');
  const f = out.findings.find((x) => x.id === 'gear-unused');
  assert.ok(f, JSON.stringify(out.findings.map((x) => x.id)));
  assert.strictEqual(f.kind, 'gearLong');
  assert.strictEqual(out.gears, 7);
});

test('a setup with no final drive and no gear settings reports the gearing but raises nothing', () => {
  const out = STA.gearing.analyse(sess(fixed()), grids(0.8 * SHIFT), 'the fastest laps');
  assert.strictEqual(out.fixed, true);
  assert.deepStrictEqual(out.findings, []);
  assert.deepStrictEqual(out.wouldFind, ['Geared too long for this track']);
});

test('setup roles: gear stacks and single ratios are gear, a speed reading in km/h is not', () => {
  const role = (id) => STA.setup.classify({ id, label: STA.setup.sentence(id.split('/').pop()), raw: '1', adjustable: true }).role;
  for (const id of ['chassis/gearing/gearstack', 'drivetrain/gear3setting', 'drivetrain/fourthgear', 'drivetrain/gearratio1']) assert.strictEqual(role(id), 'gear', id);
  assert.notStrictEqual(role('chassis/gearratios/speedinfirst'), 'gear');
});

/* ---- found by the independent review, 15 December 2026 ---- */

test('review 6a: out of revs in 5th with a 6th never taken is a missed change, not long or short gearing', () => {
  const g = () => { const l = lap(0.96 * SHIFT, { hold: 3, holdRpm: 7900 }); l.gear = l.gear.map((x) => (x === 6 ? 5 : x)); return l; };
  const out = STA.gearing.analyse(sess(geared(), { gears: 6 }), [g(), g()], 'the fastest laps');
  assert.strictEqual(out.topGear, 5);
  assert.deepStrictEqual(out.findings, []);
  assert.strictEqual(out.verdict, 'missed');
});

test('review 6b: a slow gear change before the fastest point does not hide top gear', () => {
  // H-pattern: half a second off the throttle into top gear, which then pulls for 1.8 s to 77% of the shift point
  const rpm = [], gear = [], throttle = [], brake = [], speed = [];
  const put = (g, r, th, br, v) => { gear.push(g); rpm.push(r); throttle.push(th); brake.push(br); speed.push(v); };
  for (let g = 1; g <= 3; g++) for (let i = 0; i < 5 * HZ; i++) put(g, 4000 + (SHIFT - 4000) * (i / (5 * HZ - 1)), 1, 0, 10 + g * 12 + i * 0.2);
  for (let i = 0; i < 0.5 * HZ; i++) put(0, 5000, 0, 0, 56);
  for (let i = 0; i < 1.8 * HZ; i++) put(4, 5000 + (0.77 * SHIFT - 5000) * (i / (1.8 * HZ - 1)), 1, 0, 56 + i * 0.2);
  for (let i = 0; i < 3 * HZ; i++) put(2, 5000, 0, 1, 58 - i);
  const n = gear.length, l = { n, step: 1, t: Array.from({ length: n }, (_, i) => i / HZ), speed, rpm, gear, throttle, brake };
  const out = STA.gearing.analyse(sess(geared(), { gears: 4 }), [l, l], 'the fastest laps');
  assert.strictEqual(out.fastest.gear, 4);
  assert.ok(Math.abs(out.fastest.reach - 0.77) < 0.02, 'reach ' + out.fastest.reach);
  assert.deepStrictEqual(out.findings.map((f) => f.id), ['gear-long']);
});

test('review 9: a little past the usual change-up point in top gear is not "out of revs"', () => {
  const out = STA.gearing.analyse(sess(geared(), { maxRpm: 9400 }), grids(0.96 * SHIFT, { hold: 3, holdRpm: 1.005 * SHIFT }), 'the fastest laps');
  assert.ok(!out.findings.some((f) => f.id === 'limiter'), JSON.stringify(out.findings.map((f) => f.id)));
});
