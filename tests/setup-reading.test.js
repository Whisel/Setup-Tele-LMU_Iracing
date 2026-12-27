const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

const S = STA.setup;
const build = (carSetup, meta) => S.fromIracing(carSetup, Object.assign({ car: 'Test GT3', track: 'Test Ring', name: 'n' }, meta));
const named = (s, leaf) => s.params.find((p) => p.id.split('/').pop() === leaf.toLowerCase());
const diffOf = (entries) => build({ Drivetrain: { Differential: entries } });
const bar = (raw, extra) => Object.assign({ role: 'arb', id: 'chassis/front/arb', raw, num: S.parseNum(raw).num }, extra);

test('the third spring rate is the rear third spring, corner springs stay springs and its gap stays a perch', () => {
  const s = build({ Chassis: { Rear: { RdSpringRate: '150 N/mm', RdSpringGap: '12 mm' }, LeftRear: { SpringRate: '180 N/mm' } } });
  const third = named(s, 'RdSpringRate');
  assert.deepStrictEqual([third.role, third.axle, third.label], ['thirdSpring', 'rear', '3rd spring rate']);
  assert.strictEqual(named(s, 'SpringRate').role, 'spring');
  assert.strictEqual(named(s, 'RdSpringGap').role, 'perch');
});

test('every name for the clutch plates of the differential is read as plates', () => {
  for (const key of ['ClutchPlates', 'FrictionFaces', 'ClutchFrictionFaces', 'ClutchFrictionPlates']) {
    assert.strictEqual(named(diffOf({ [key]: '6' }), key).role, 'diffPlates', key);
  }
});

test('ramp angles of the differential are power and coast lock that count the other way', () => {
  const s = diffOf({ DriveAngle: '40 deg', CoastAngle: '55 deg' });
  assert.deepStrictEqual([named(s, 'DriveAngle').role, named(s, 'DriveAngle').flip], ['diffPower', 'angle']);
  assert.deepStrictEqual([named(s, 'CoastAngle').role, named(s, 'CoastAngle').flip], ['diffCoast', 'angle']);
});

test('a coast setting that is not an angle does not count the other way', () => {
  const p = named(diffOf({ CoastLock: '40 %' }), 'CoastLock');
  assert.strictEqual(p.role, 'diffCoast');
  assert.strictEqual(p.flip, undefined);
});

test('a pushrod length offset is a ride-height adjuster labelled as a pushrod', () => {
  const p = named(build({ Chassis: { LeftFront: { PRodLengthOffset: '23.0 mm' } } }), 'PRodLengthOffset');
  assert.strictEqual(p.role, 'perch');
  assert.match(p.label, /^Pushrod length/);
});

test('a splitter height is a reading, not a front aero setting', () => {
  assert.strictEqual(named(build({ TiresAero: { AeroCalculator: {}, AeroSettings: { CenterFrontSplitterHeight: '30 mm' } } }), 'CenterFrontSplitterHeight').role, 'reading');
});

test('heave dampers are kept apart from the corner dampers', () => {
  const s = build({ Dampers: {
    FrontHeave: { LsCompDamping: '5 clicks' },
    LeftFrontDamper: { LsCompDamping: '6 clicks', HsCompDamping: '6 clicks', LsRbdDamping: '6 clicks' },
  } });
  const roles = s.params.map((p) => p.role);
  assert.deepStrictEqual(roles, ['heaveDamper', 'slowBump', 'fastBump', 'slowRebound']);
});

test('bar positions and blades are ordered by stiffness', () => {
  assert.ok(S.amount(bar('P3')) > S.amount(bar('P2')));
  assert.ok(S.amount(bar('2-5')) > S.amount(bar('2-4')));
  assert.ok(S.amount(bar('3-3')) > S.amount(bar('2-5')));
});

test('bar sizes are ordered from disconnected to stiff', () => {
  const [off, soft, medium, stiff] = ['Disconnected', 'Soft', 'Medium', 'Stiff'].map((r) => S.amount(bar(r)));
  assert.ok(off < soft && soft < medium && medium < stiff, [off, soft, medium, stiff].join(' '));
});

test('an arm length position and a pair of numbered sizes have no amount', () => {
  assert.strictEqual(S.amount(bar('Position 2', { id: 'chassis/front/arbarmlength' })), null);
  assert.strictEqual(S.amount(bar('Med #2 | Med #2')), null);
});

test('a bigger ramp angle is a smaller amount of lock', () => {
  const at = (v) => S.amount(named(diffOf({ CoastAngle: v + ' deg' }), 'CoastAngle'));
  assert.ok(at(60) < at(55));
});

const changed = (before, after) => STA.learning.changesBetween(build(before), build(after)).map((c) => [c.role, c.dir]);
const front = (o) => ({ Chassis: { Front: o } });

test('a smaller coast angle is more lock off power', () => {
  const at = (v) => ({ Drivetrain: { Differential: { CoastAngle: v + ' deg' } } });
  assert.deepStrictEqual(changed(at(60), at(55)), [['diffCoast', '+']]);
});

test('a lower bar position and a disconnected bar are a softer bar', () => {
  assert.deepStrictEqual(changed(front({ ArbSetting: 'P3' }), front({ ArbSetting: 'P2' })), [['arb', '-']]);
  assert.deepStrictEqual(changed(front({ ArbDiameter: '0 mm' }), front({ ArbDiameter: 'Disconnected' })), [['arb', '-']]);
});

test('a bigger bump rubber gap is less packer', () => {
  const at = (v) => ({ Chassis: { LeftFront: { BumpRubberGap: v + ' mm' } } });
  assert.deepStrictEqual(changed(at(10), at(14)), [['packers', '-']]);
});

test('a bar made thinner but set further up is not judged', () => {
  assert.deepStrictEqual(changed(front({ ArbDiameter: '30 mm', ArbSetting: 'P2' }), front({ ArbDiameter: '25 mm', ArbSetting: 'P3' })), []);
});

const CUP = 'Porsche 911 GT3 Cup (992.2)';
const cupBar = (axle, n, car) => S.byRole(build({ Chassis: { [axle]: { ArbSetting: String(n) } } }, { car: car || CUP }), 'arb')[0];
const stepped = (axle, n, dir) => {
  const p = cupBar(axle, n), change = STA.advisor.buildChange('arb', dir, [p], 1);
  S.applyChange(p, change);
  return p.num;
};

test('the 992.2 Cup front bar is stepped in its order of stiffness, not in number order', () => {
  assert.strictEqual(stepped('Front', 4, '+'), 7);
  assert.strictEqual(stepped('Front', 7, '+'), 5);
  assert.strictEqual(stepped('Front', 7, '-'), 4);
});

test('the 992.2 Cup rear bar has its own order', () => {
  assert.strictEqual(stepped('Rear', 5, '+'), 7);
  assert.strictEqual(stepped('Rear', 4, '+'), 5);
});

test('position 6 is the stiffest 992.2 Cup bar, though 7 is a higher number', () => {
  for (const axle of ['Front', 'Rear']) {
    assert.match(S.limitReason(cupBar(axle, 6), '+'), /^already the stiffest/);
    assert.strictEqual(S.limitReason(cupBar(axle, 7), '+'), null);
  }
});

test('other cars have no bar order', () => {
  const p = cupBar('Front', 4, 'Test GT3');
  assert.strictEqual(p.order, undefined);
  assert.strictEqual(STA.advisor.buildChange('arb', '+', [p], 1).delta, 1);
});
