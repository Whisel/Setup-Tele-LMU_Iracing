const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const { SETUP_YAML } = require('./helpers/make-ibt.js');

const S = STA.setup, AD = STA.advisor;
const build = (carSetup, meta) => S.fromIracing(carSetup, Object.assign({ car: 'Test GT3', track: 'Test Ring', name: 'n' }, meta));
const usual = (meta) => build(STA.yaml.parse(SETUP_YAML).CarSetup, meta);
const finding = (id, kind, severity, over) => Object.assign({ id, kind, severity, phase: 'mid', band: 'low', title: id, confidence: 'medium' }, over);
const keys = (list) => list.map((s) => s.blockKey);
const forFinding = (adv, id) => adv.suggestions.filter((s) => s.findingIds.indexOf(id) >= 0);

const barCar = (position) => build({ Chassis: { Front: { ArbDiameter: '30.0 mm', ArbSetting: position } } });

test('a bar given as diameter and position is changed on the position only', () => {
  const s = barCar('P3'), adv = AD.advise({ findings: [finding('us', 'understeer', 0.6)] }, s);
  const sg = adv.suggestions.find((x) => x.blockKey === 'arb|front|-');
  assert.deepStrictEqual(sg.paramIds, ['chassis/front/arbsetting']);
  const next = AD.proposeSetup(s, [sg]);
  assert.deepStrictEqual(S.byRole(next, 'arb', 'front').map((p) => p.raw), ['30.0 mm', 'P2']);
});

test('at the softest position, softening the bar falls back to the diameter', () => {
  const r = AD.resolve(barCar('P1'), 'arb', 'front', '-');
  assert.deepStrictEqual(r.params.map((p) => p.id), ['chassis/front/arbdiameter']);
});

test('a disconnected bar cannot be softened by its diameter either', () => {
  const r = AD.resolve(barCar('Disconnected'), 'arb', 'front', '-');
  assert.deepStrictEqual(r.params, []);
  assert.match(r.why, /already disconnected/);
});

const coastCar = (deg) => build({ Drivetrain: { Differential: { CoastAngle: deg + ' deg' } } });
const coastLimit = () => new Map([['drivetrain/differential/coastangle|-', { paramId: 'drivetrain/differential/coastangle', dir: '-', num: 55, raw: '55 deg' }]]);

test('a recorded lowest coast angle stops more lock at that angle, and not less lock', () => {
  for (const applied of [false, true]) {
    for (const [deg, stopped] of [[60, false], [55, true], [50, true]]) {
      const s = coastCar(deg), limits = coastLimit();
      if (applied) STA.carLimits.apply(s, undefined, limits);
      const p = S.byRole(s, 'diffCoast')[0];
      assert.strictEqual(S.limitReason(p, '+', limits) != null, stopped, deg + ' more, applied ' + applied);
      assert.strictEqual(S.limitReason(p, '-', limits), null, deg + ' less, applied ' + applied);
    }
  }
});

test('the pushrod is the ride-height control before the spring perch, each with its own direction', () => {
  const both = build({ Chassis: { LeftFront: { SpringPerchOffset: '40.0 mm', PushrodLengthOffset: '23.0 mm' } } });
  const a = S.rideControl(both, 'front');
  assert.deepStrictEqual([a.params.map((p) => p.id), a.sign], [['chassis/leftfront/pushrodlengthoffset'], 1]);
  const b = S.rideControl(build({ Chassis: { LeftFront: { SpringPerchOffset: '40.0 mm' } } }), 'front');
  assert.deepStrictEqual([b.params.map((p) => p.id), b.sign], [['chassis/leftfront/springperchoffset'], -1]);
});

test('a recorded lowest coast angle is the lower bound of the number, as earlier versions stored it', () => {
  const s = coastCar(60);
  STA.carLimits.apply(s, undefined, coastLimit());
  const p = S.byRole(s, 'diffCoast')[0];
  assert.deepStrictEqual([p.lo, p.hi], [55, undefined]);
});

const run = (x, height, spring, fuel) => build({ Chassis: {
  LeftFront: { PushrodLengthOffset: x + ' mm', RideHeight: height.toFixed(2) + ' mm', SpringRate: (spring || 200) + ' N/mm' },
  Rear: { FuelLevel: (fuel == null ? 30 : fuel) + ' L' },
} });
const gainOf = (runs) => S.rideGain(runs, { sim: 'iracing', car: 'Test GT3' }).front;
const pairs = (...ratios) => ratios.flatMap((r, i) => [run(10, 30, 200 + 10 * i), run(12, 30 + 2 * r, 200 + 10 * i)]);

test('the ride-height gain needs three pairs of setups that differ only in that control', () => {
  assert.strictEqual(gainOf(pairs(0.5, 0.5)), undefined);
  const g = gainOf(pairs(0.5, 0.5, 0.5));
  assert.deepStrictEqual([g.id, g.n], ['chassis/leftfront/pushrodlengthoffset', 3]);
  assert.ok(Math.abs(g.gain - 0.5) < 1e-9);
});

test('pairs within a quarter of the middle value agree, others do not', () => {
  assert.ok(gainOf(pairs(0.5, 0.5, 0.62)));
  assert.strictEqual(gainOf(pairs(0.5, 0.5, 0.65)), undefined);
});

test('three quarters of the pairs have to agree', () => {
  assert.ok(gainOf(pairs(0.5, 0.5, 0.5, 1)));
  assert.strictEqual(gainOf(pairs(0.5, 0.5, 1)), undefined);
});

test('pairs where a spring or more than a litre of fuel also changed are left out', () => {
  assert.strictEqual(gainOf([run(10, 30, 200), run(12, 31, 210), run(14, 32, 220)]), undefined);
  assert.strictEqual(gainOf([run(10, 30, 200, 10), run(12, 31, 200, 12), run(14, 32, 200, 14)]), undefined);
  assert.strictEqual(gainOf([run(10, 30, 200, 10), run(12, 31, 200, 11), run(14, 32, 200, 12), run(16, 33, 200, 13)]).n, 3);
});

const bottom = [finding('bottom', 'bottoming', 0.6, { axle: 'front' })];
const rhCar = (control) => build({ Chassis: { LeftFront: Object.assign({ RideHeight: '30.0 mm' }, control) } });
const howOf = (s, gain) => AD.advise({ findings: bottom }, s, gain == null ? {} : { rideGain: { front: { id: S.rideControl(s, 'front').params[0].id, gain } } })
  .suggestions.find((x) => x.blockKey === 'rideHeight|front|+').how;

test('a ride-height suggestion without a gain names the control and which way to turn it', () => {
  assert.strictEqual(howOf(rhCar({ PushrodLengthOffset: '23.0 mm' })), 'In the garage: raise the front pushrod length offset (now 23.0 mm).');
  assert.strictEqual(howOf(rhCar({ SpringPerchOffset: '40.0 mm' })), 'In the garage: lower the front spring perch offset (now 40.0 mm).');
});

test('a ride-height suggestion with a gain gives the new value of the control', () => {
  for (const gain of [0.45, 0.5]) assert.match(howOf(rhCar({ PushrodLengthOffset: '23.0 mm' }), gain), /23\.0 mm → about 25\.0 mm/);
  assert.match(howOf(rhCar({ SpringPerchOffset: '40.0 mm' }), -0.5), /40\.0 mm → about 38\.0 mm/);
});

test('there is no garage instruction for Le Mans Ultimate', () => {
  const s = rhCar({ PushrodLengthOffset: '23.0 mm' });
  s.sim = 'lmu';
  assert.ok(!howOf(s));
});

const tyres = (front, rear, meta) => build({ TiresAero: {
  LeftFront: { StartingPressure: front + ' kPa' }, LeftRear: { StartingPressure: rear + ' kPa' },
} }, meta);
const floorOf = (setups, sim) => S.pressureFloor(setups, { sim: sim || 'iracing', car: 'Test GT3' });

test('the pressure floor needs three different setups at the same lowest pressure', () => {
  const at = (f, r, k) => Object.assign(tyres(f, r), { fingerprint: 'fp' + k });
  assert.deepStrictEqual(floorOf([at(160, 150, 1), at(160, 150, 2), at(160, 150, 2)]), {});
  const three = [at(160, 150, 1), at(160, 150, 2), at(160, 155, 3)];
  assert.deepStrictEqual([floorOf(three).front.num, floorOf(three).front.n, floorOf(three).rear], [160, 3, undefined]);
  assert.deepStrictEqual(floorOf(three.concat(at(150, 150, 4))).front, undefined, 'one lower run shows the garage goes lower');
});

test('the pressure floor is the lowest run on each axle', () => {
  const at = (f, r, k) => Object.assign(tyres(f, r), { fingerprint: 'fp' + k }), f = floorOf([at(160, 150, 1), at(160, 150, 2), at(160, 150, 3), at(170, 160, 4)]);
  assert.deepStrictEqual([f.front.num, f.rear.num, f.front.n], [160, 150, 3]);
});

test('the pressure floor is for iRacing only and leaves baselines out', () => {
  const three = [1, 2, 3].map((k) => Object.assign(tyres(160, 150), { fingerprint: 'fp' + k }));
  assert.deepStrictEqual(floorOf(three.map((s) => Object.assign({}, s, { sim: 'lmu' })), 'lmu'), {});
  assert.strictEqual(floorOf(three.concat(Object.assign(tyres(130, 130, { source: 'baseline' }), { fingerprint: 'b' }))).front.num, 160);
  assert.deepStrictEqual(floorOf([three[0], three[1], Object.assign(tyres(160, 150, { source: 'baseline' }), { fingerprint: 'b' })]), {});
});

const high = [finding('hot', 'pressureHigh', 0.5, { axle: 'rear' })];
const floor = { rear: { num: 150, unit: 'kPa', raw: '150 kPa', n: 3 } };

test('a pressure below the lowest run is not offered, and the reason says it may be the garage minimum', () => {
  const adv = AD.advise({ findings: high }, tyres(160, 150), { pressureFloor: floor });
  assert.deepStrictEqual(adv.suggestions, []);
  assert.match(adv.skipped[0].items[0], /150 kPa is the lowest you have run on this car, in 3 setups, and may be the garage minimum/);
});

test('above the lowest run a lower pressure is offered', () => {
  const adv = AD.advise({ findings: high }, tyres(160, 155), { pressureFloor: floor });
  assert.deepStrictEqual(keys(adv.suggestions), ['pressure|rear|-']);
});

test('the Ray is not taken below the pressure its notes advise, and running below it is no violation', () => {
  const adv = AD.advise({ findings: high }, tyres(124, 124, { car: 'Ray FF1600' }));
  assert.deepStrictEqual(adv.suggestions, []);
  assert.match(adv.skipped[0].items[0], /advised at most tracks in iRacing.s setup notes/);
  const low = tyres(117, 117, { car: 'Ray FF1600' });
  STA.carLimits.apply(low);
  assert.strictEqual(S.byRole(low, 'pressure')[0].lo, 124);
  assert.deepStrictEqual(STA.carLimits.violations(low), []);
});

test('a softer front heave spring adds oversteer at speed and does nothing in slow corners', () => {
  assert.ok(AD.shiftOf('thirdSpring', 'front', '-').every((v) => v < 0));
  const harm = (band) => AD.harmOf('thirdSpring', 'front', '-', null, AD.stateOf({ findings: [finding('os', 'oversteer', 0.8, { band })] }), true);
  assert.strictEqual(harm('low'), null);
  assert.strictEqual(harm('high').side, 'os');
});

test('a softer front heave spring is held while the front is close to the ground', () => {
  assert.match(AD.aeroHold('thirdSpring', 'front', '-', null, { findings: bottom }), /close to the ground/);
  assert.strictEqual(AD.aeroHold('thirdSpring', 'front', '+', null, { findings: bottom }), null);
});

const entry = finding('os', 'oversteer', 1, { phase: 'entry' });
const noBias = { blocked: new Set(['brakeBias||+']) };

test('entry oversteer offers more preload when bias, coast lock, engine braking and rear rebound are not there', () => {
  const adv = AD.advise({ findings: [entry] }, usual(), noBias);
  assert.deepStrictEqual(keys(adv.suggestions), ['toe|rear|+', 'diffPreload||+']);
});

test('an option set beside another does not push the later ones down', () => {
  const adv = AD.advise({ findings: [entry, finding('us', 'understeer', 0.3, { phase: 'exit' })] }, usual(), noBias);
  assert.deepStrictEqual(keys(forFinding(adv, 'os')), ['diffPreload||+', 'arb|front|+']);
});

test('differential plates in the table do not push the drive lock down on a car without plates', () => {
  const s = build({ Chassis: { Rear: { ArbSetting: 'P3' }, LeftRear: { SpringRate: '180 N/mm' } }, Drivetrain: { Differential: { DriveAngle: '40 deg' } } });
  const adv = AD.advise({ findings: [finding('ws', 'wheelspin', 1, { phase: 'exit' }), finding('us', 'understeer', 0.23)] }, s);
  assert.strictEqual(adv.suggestions.find((x) => x.blockKey === 'diffPower||+').primary, true);
});

const spin = finding('ws', 'wheelspin', 0.8, { phase: 'exit' });
const spun = (push) => AD.advise({ findings: push ? [spin, finding('us', 'understeer', push)] : [spin] }, usual(), { blocked: new Set(['tc||+', 'pressure|rear|-']) });

test('for wheelspin a softer rear bar and softer rear springs are not both offered', () => {
  const got = keys(forFinding(spun(0), 'ws')).filter((k) => k === 'arb|rear|-' || k === 'spring|rear|-');
  assert.deepStrictEqual(got, ['arb|rear|-']);
});

test('softening the rear for wheelspin is held when the car already pushes mid-corner', () => {
  const rearBar = (push) => spun(push).suggestions.find((x) => x.blockKey === 'arb|rear|-');
  assert.strictEqual(rearBar(0).primary, true);
  assert.strictEqual(rearBar(0.1).primary, true);
  const adv = spun(0.2);
  assert.deepStrictEqual(keys(forFinding(adv, 'ws')).filter((k) => /^(arb|spring)\|/.test(k)), []);
  const why = adv.held.find((h) => h.items.some((i) => /rear anti-roll bar/.test(i.title))).items.map((i) => i.why).join(' ');
  assert.match(why, /through the whole corner, where the car already pushes|understeer/);
});

test('a control on the same axle that also moved is left out of the ride-height gain', () => {
  const at = (rod, h, heave, k) => build({ Chassis: { Rear: { RideHeight: h + ' mm', PushrodLengthOffset: rod + ' mm', HeavePerchOffset: heave + ' mm' } } }, { fingerprint: 'g' + k });
  const mixed = [at(0, 50, 60, 1), at(-4, 48.8, 62, 2), at(-8, 47.6, 64, 3), at(-12, 46.4, 66, 4)], clean = [at(0, 50, 60, 1), at(-4, 48, 60, 2), at(-8, 46, 60, 3)];
  const q = { sim: 'iracing', car: 'Test GT3' };
  assert.strictEqual(S.rideGain(mixed, q).rear, undefined);
  assert.ok(Math.abs(S.rideGain(clean, q).rear.gain - 0.5) < 1e-9);
});

const plates = (more) => build({ Drivetrain: { Differential: Object.assign({ ClutchFrictionPlates: '6' }, more) } });

test('refusing less drive lock also refuses fewer plates when the plates are the only drive setting', () => {
  const contested = { contested: new Map([['diffPower||-', { reason: 'worse' }]]) };
  for (const guard of [contested, { blocked: new Set(['diffPower||-']) }]) {
    assert.deepStrictEqual(AD.resolve(plates(), 'diffPlates', null, '-', guard).params, []);
    assert.strictEqual(AD.resolve(plates(), 'diffPlates', null, '+', guard).params.length, 1);
    assert.strictEqual(AD.resolve(plates({ DriveAngle: '40 deg' }), 'diffPlates', null, '-', guard).params.length, 1);
  }
  assert.strictEqual(AD.resolve(plates(), 'diffPlates', null, '-', contested).contested, true);
});

test('a pressure step that lands on the advised value says so, and does not call it a limit', () => {
  const ray = build({ Tires: { LeftRear: { ColdPressure: '126 kPa' }, RightRear: { ColdPressure: '126 kPa' } } }, { car: 'Ray Formula 1600' });
  STA.carLimits.apply(ray);
  const change = AD.buildChange('pressure', '-', S.byRole(ray, 'pressure', 'rear'));
  assert.strictEqual(change.cappedAt, 124);
  assert.match(change.text, /setup notes advise/);
  assert.doesNotMatch(change.text, /the limit for this car/);
});
