/* Regression tests for what an independent check of the telemetry reading found (see CLAUDE.md, routing record). */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');

test('readings and look-alike settings are not treated as the setting the advice moves', () => {
  const yaml = `CarSetup:
 UpdateCount: 3
 Chassis:
  LeftFront:
   SpringPerchOffset: 73.5 mm
   SpringRate: 140 N/mm
   SpringDefl: 4.7 mm 53.6 mm
   TorsionBarTurns: 0.101 Turns
   TorsionBarOD: 14.34 mm
   TorsionBarDefl: 23.4 mm
   HsCompDamping: 5 clicks
   HsCompDampSlope: 11 clicks
  Front:
   HeaveSpring: 50 N/mm
   HeaveSpringDefl: 3.3 mm 90.2 mm
  Rear:
   FuelLevel: 57.8 L
   FuelLowWarning: 8.0 L
   CoastDriveRampAngles: 50/75
   ClutchFrictionPlates: 6
   Preload: 20 Nm
 BrakesDriveUnit:
  BrakeSpec:
   BrakePressureBias: 46.25%
   BrakeBiasTarget: -1
   BrakeBiasMigration: 0
`;
  const setup = STA.setup.fromIracing(STA.yaml.parse(yaml).CarSetup, { car: 'Test LMDh', track: 'Test Ring', name: 'roles' });
  const labels = (role) => STA.setup.byRole(setup, role).map((p) => p.label).sort();
  assert.deepStrictEqual(labels('spring'), ['Spring rate', 'Torsion bar od'], 'the rate and the bar diameter, not how far the spring is compressed or the perch');
  assert.deepStrictEqual(labels('thirdSpring'), ['Heave spring']);
  assert.deepStrictEqual(labels('fastBump'), ['HS comp damping']);
  assert.deepStrictEqual(labels('fuel'), ['Fuel level']);
  assert.deepStrictEqual(labels('brakeBias'), ['Brake pressure bias']);
  assert.deepStrictEqual(labels('brakeMigration'), ['Brake bias migration', 'Brake bias target']);
  // a coast/drive pair of ramp angles is two settings in one and a lower angle locks more: not advised on
  assert.deepStrictEqual(labels('diffCoast'), []);
  assert.deepStrictEqual(labels('diffRamps'), ['Coast drive ramp angles']);
  assert.deepStrictEqual(labels('reading').length, 3);
});

test('a reset to the pits is a reset, not two trips across the start/finish line', async () => {
  const run = sim.drive({ laps: 5, grips: [1, 1, 1, 1, 1] });
  // Part-way round the third timed lap the car is reset: for one sample the lap number reads 0 and the lap distance 0,
  // then the lap number comes back and the car sits 60 m past the line (as iRacing records it).
  const lapOf = run.lap[Math.floor(run.n * 0.55)];
  let j0 = -1; for (let j = 0; j < run.n; j++) if (run.lap[j] === lapOf && run.dist[j] > 0.35 * run.length) { j0 = j; break; }
  const hold = Math.round(run.hz * 3); // three seconds standing in the pit box
  const lap = ['Lap', 2, '', (j) => (j === j0 ? 0 : run.lap[j])];
  const dist = ['LapDist', 4, 'm', (j) => (j === j0 ? 0 : j > j0 && j <= j0 + hold ? 60 : run.dist[j])];
  const pct = ['LapDistPct', 4, '%', (j) => (j === j0 ? 0 : j > j0 && j <= j0 + hold ? 60 / run.length : run.dist[j] / run.length)];
  const speed = ['Speed', 4, 'm/s', (j) => (j >= j0 && j <= j0 + hold ? 0 : run.speed[j])];
  const s = STA.session.fromIbt(await STA.ibt.read(makeIbt(run, { cols: [lap, dist, pct, speed] }), { want: STA.session.IBT_WANT }), { name: 'reset.ibt' });
  const plain = STA.session.fromIbt(await STA.ibt.read(makeIbt(run), { want: STA.session.IBT_WANT }), { name: 'plain.ibt' });
  assert.strictEqual(s.laps.length, plain.laps.length, 'no extra laps: ' + s.laps.map((l) => l.num).join(','));
  assert.deepStrictEqual(s.laps.map((l) => l.num), plain.laps.map((l) => l.num));
  assert.ok(s.breaks.some((b) => Math.abs(b - j0) <= 1), 'the reset is recorded: ' + JSON.stringify(s.breaks) + ' near ' + j0);
  const hit = s.laps.find((l) => l.num === lapOf);
  assert.ok(!hit.valid, 'the lap with the reset in it does not count');
  // the laps either side are untouched
  for (const l of s.laps) if (l.num !== lapOf) { const p = plain.laps.find((x) => x.num === l.num); assert.ok(Math.abs((l.time || 0) - (p.time || 0)) < 0.01 && l.valid === p.valid, 'lap ' + l.num); }
});
