const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const { SETUP_YAML } = require('./helpers/make-ibt.js');

const AD = STA.advisor;
const setup = () => STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const bottom = (axle, over) => Object.assign({ id: 'bottom-' + axle, kind: 'bottoming', axle, title: axle + ' close to the ground', severity: 0.8, confidence: 'low' }, over || {});
const us = (band, over) => Object.assign({ id: 'us-mid-' + band, kind: 'understeer', phase: 'mid', band, title: 'Mid-corner understeer, ' + band, severity: 0.6, confidence: 'medium', evidence: '' }, over);
const os = (band) => Object.assign(us(band), { id: 'os-mid-' + band, kind: 'oversteer', title: 'Mid-corner oversteer, ' + band });
const hold = (role, axle, dir, findings, ride, f) => AD.aeroHold(role, axle, dir, f || null, { findings, ride });
const wingHold = (f, others, role, dir) => AD.aeroHold(role || 'frontAero', role === 'rearWing' ? 'rear' : 'front', dir || '+', f, { findings: [f].concat(others || []) });
const MECHANICAL = /in slow corners.*where downforce does little, so the cause is mechanical\. An aero change is for when the faster corners push more than the slow ones$/;
const GROUND = /close to the ground/;

test('more front downforce is held while the front is close to the ground', () => {
  assert.match(hold('frontAero', 'front', '+', [bottom('front')]), GROUND);
});

test('a wing is not held while that end is close to the ground for less than the full size of the finding', () => {
  assert.strictEqual(hold('frontAero', 'front', '+', [bottom('front', { severity: 0.79 })]), null);
  assert.strictEqual(hold('rearWing', 'rear', '+', [bottom('rear', { severity: 0.5 })]), null);
});

test('a wing is held from the full size of the close-to-the-ground finding', () => {
  assert.match(hold('frontAero', 'front', '+', [bottom('front', { severity: 0.8 })]), GROUND);
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear', { severity: 0.8 })]), GROUND);
});

test('a wing is held at any size when the driver felt the car bottoming', () => {
  assert.match(hold('frontAero', 'front', '+', [bottom('front', { severity: 0.5, felt: true })]), GROUND);
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear', { severity: 0.3, agreed: true })]), GROUND);
});

test('lowering an end that is close to the ground is held at any size of the finding', () => {
  assert.match(hold('rideHeight', 'front', '-', [bottom('front', { severity: 0.2 })]), GROUND);
  assert.match(hold('rideHeight', 'rear', '-', [bottom('rear', { severity: 0.2 })]), GROUND);
});

test('lowering the front is held while the front is close to the ground', () => {
  assert.match(hold('rideHeight', 'front', '-', [bottom('front')]), /the front is already close to the ground.*lowers it further/);
});

test('lowering the rear is held while the rear is close to the ground', () => {
  assert.match(hold('rideHeight', 'rear', '-', [bottom('rear')]), /the rear is already close to the ground/);
});

test('a front close to the ground does not hold lowering the rear', () => {
  assert.strictEqual(hold('rideHeight', 'rear', '-', [bottom('front')]), null);
});

test('a rear close to the ground does not hold more front downforce or a lower front', () => {
  assert.strictEqual(hold('frontAero', 'front', '+', [bottom('rear')]), null);
  assert.strictEqual(hold('rideHeight', 'front', '-', [bottom('rear')]), null);
});

test('raising a ride height is never held by a car close to the ground', () => {
  for (const axle of ['front', 'rear']) assert.strictEqual(hold('rideHeight', axle, '+', [bottom('front'), bottom('rear')]), null, axle);
});

test('taking off rear wing is never held by a car close to the ground', () => {
  assert.strictEqual(hold('rearWing', 'rear', '-', [bottom('front'), bottom('rear')]), null);
});

test('taking off front wing is never held by a car close to the ground', () => {
  assert.strictEqual(hold('frontAero', 'front', '-', [bottom('front'), bottom('rear')]), null);
});

test('a negative ride-height minimum still holds the change at that end', () => {
  for (const min of [-2.1, -40]) {
    const ride = { frontMinMm: min, rearMinMm: min };
    assert.match(hold('frontAero', 'front', '+', [bottom('front')], ride), GROUND, String(min));
    assert.match(hold('rideHeight', 'front', '-', [bottom('front')], ride), GROUND, String(min));
    assert.match(hold('rearWing', 'rear', '+', [bottom('rear')], ride), GROUND, String(min));
    assert.match(hold('rideHeight', 'rear', '-', [bottom('rear')], ride), GROUND, String(min));
  }
});

test('a car close to the ground holds the change with no ride readings at all', () => {
  assert.match(hold('frontAero', 'front', '+', [bottom('front')]), GROUND);
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear')]), GROUND);
});

test('more rear downforce is held only while the rear is close to the ground', () => {
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear')]), GROUND);
  assert.strictEqual(hold('rearWing', 'rear', '+', [bottom('front')]), null);
});

test('the front wing reason warns of a stall', () => {
  assert.match(hold('frontAero', 'front', '+', [bottom('front')]), /wing or the floor can stall.*Hold the front up first/);
});

test('the rear wing reason says more downforce pushes the rear lower', () => {
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear')]), /more rear downforce pushes it lower\. Hold the rear up first/);
});

test('the reason names the share of the lap the front spends close to the ground', () => {
  const ride = { frontMinMm: 1, frontLowShare: 0.012, rearLowShare: 0.5 };
  assert.match(hold('frontAero', 'front', '+', [bottom('front')], ride), /under 4 mm for 1\.2% of the lap/);
  assert.match(hold('rideHeight', 'front', '-', [bottom('front')], ride), /under 4 mm for 1\.2% of the lap/);
});

test('the reason names the share of the lap the rear spends close to the ground', () => {
  const ride = { rearMinMm: 1, frontLowShare: 0.5, rearLowShare: 0.034 };
  assert.match(hold('rideHeight', 'rear', '-', [bottom('rear')], ride), /under 4 mm for 3\.4% of the lap/);
  assert.match(hold('rearWing', 'rear', '+', [bottom('rear')], ride), /under 4 mm for 3\.4% of the lap/);
});

test('a wing change is held when slow corners push at least two thirds as much', () => {
  for (const band of ['medium', 'high']) {
    const f = us(band, { severity: 1 }), slow = [us('low', { severity: 0.67 })];
    assert.match(wingHold(f, slow), MECHANICAL, band + ' front wing');
    assert.match(wingHold(f, slow, 'rearWing', '-'), MECHANICAL, band + ' rear wing');
  }
});

test('understeer reported in all corners counts as slow-corner understeer for another finding', () => {
  assert.match(wingHold(us('high'), [us('all')]), MECHANICAL);
});

test('a wing change is offered when slow corners push less than two thirds as much', () => {
  const f = us('high', { severity: 1 }), slow = [us('low', { severity: 0.66 })];
  assert.strictEqual(wingHold(f, slow), null);
  assert.strictEqual(wingHold(f, slow, 'rearWing', '-'), null);
});

test('the raw size of a finding is compared in place of its severity', () => {
  assert.match(wingHold(us('high', { severity: 0.6 }), [us('low', { severity: 0.1, raw: 0.5 })]), MECHANICAL);
  assert.strictEqual(wingHold(us('high', { severity: 0.6 }), [us('low', { severity: 0.5, raw: 0.1 })]), null);
  assert.strictEqual(wingHold(us('high', { severity: 0.1, raw: 1 }), [us('low', { severity: 0.5 })]), null);
});

test('slow-corner understeer in another part of the corner holds no wing change', () => {
  assert.strictEqual(wingHold(us('high'), [us('low', { phase: 'entry' })]), null);
});

test('slow-corner oversteer holds no wing change', () => {
  assert.strictEqual(wingHold(us('high'), [os('low')]), null);
});

test('understeer in another faster band holds no wing change', () => {
  assert.strictEqual(wingHold(us('high'), [us('medium')]), null);
});

test('a wing change for oversteer is not held by slow-corner understeer', () => {
  assert.strictEqual(wingHold(os('high'), [us('low')]), null);
  assert.strictEqual(wingHold(os('high'), [us('low')], 'rearWing', '-'), null);
});

test('a finding is not compared with itself', () => {
  assert.strictEqual(wingHold(us('low')), null);
});

test('adding rear wing or taking off front wing is not held by slow-corner understeer', () => {
  assert.strictEqual(wingHold(us('high'), [us('low')], 'rearWing', '+'), null);
  assert.strictEqual(wingHold(us('high'), [us('low')], 'frontAero', '-'), null);
});

test('understeer in all corners holds its own wing change', () => {
  assert.match(wingHold(us('all')), MECHANICAL);
  assert.match(wingHold(us('all'), [], 'rearWing', '-'), MECHANICAL);
});

const rake = (f, others, felt) => [['front', '-'], ['rear', '+']].map(([axle, dir]) => AD.aeroHold('rideHeight', axle, dir, f, { findings: [f].concat(others || []), felt }));
const felt = (band, over) => Object.assign({ kind: 'understeer', phase: 'mid', band }, over);
const feltHold = (f, said, others) => AD.aeroHold('frontAero', 'front', '+', f, { findings: [f].concat(others || []), felt: said });

test('more rake for fast-corner understeer is held when slow corners push as much', () => {
  for (const why of rake(us('high'), [us('low')])) assert.match(why, MECHANICAL);
  for (const why of rake(us('high'), [], [felt('low')])) assert.match(why, MECHANICAL);
});

test('rake is not held for understeer that is not in the fast band', () => {
  for (const band of ['medium', 'low', 'all']) assert.deepStrictEqual(rake(us(band), [us('low', { id: 'other' })]), [null, null], band);
});

test('less rake is not held by slow-corner understeer', () => {
  assert.strictEqual(wingHold(us('high'), [us('low')], 'rideHeight', '+'), null);
  assert.strictEqual(AD.aeroHold('rideHeight', 'rear', '-', us('high'), { findings: [us('high'), us('low')] }), null);
});

test('rake is not held for oversteer', () => {
  assert.deepStrictEqual(rake(os('high'), [us('low')]), [null, null]);
});

test('lifting on exit to wait for the front is not slow-corner understeer', () => {
  const f = us('high', { phase: 'exit' }), lift = us('low', { phase: 'exit', severity: 0.9 });
  assert.strictEqual(wingHold(f, [Object.assign({}, lift, { id: 'exit-lift' })]), null);
  assert.match(wingHold(f, [lift]), MECHANICAL);
});

test('a push felt in slow corners holds the aero change and is the reason given', () => {
  for (const band of ['low', 'all']) assert.match(feltHold(us('high'), [felt(band)]), /^you felt the car push in slow corners too, where downforce/, band);
});

test('a felt push in another part of the corner, a faster band or the other direction holds nothing', () => {
  for (const said of [felt('low', { phase: 'entry' }), felt('medium'), felt('high'), felt('low', { kind: 'oversteer' })]) assert.strictEqual(feltHold(us('high'), [said]), null, JSON.stringify(said));
});

test('the measured slow-corner push is the reason given when it was felt as well', () => {
  assert.match(feltHold(us('high'), [felt('low')], [us('low')]), /^the car pushes about as much in slow corners/);
  assert.match(feltHold(us('all'), [felt('low')]), /^the car pushes about as much in slow corners/);
});

test('with no finding to compare, a slow-corner push holds no wing change', () => {
  assert.strictEqual(AD.aeroHold('frontAero', 'front', '+', null, { findings: [us('low'), us('all')], felt: [felt('low')] }), null);
});

test('a front close to the ground is the reason given when slow corners push as well', () => {
  const f = us('high'), why = AD.aeroHold('frontAero', 'front', '+', f, { findings: [f, us('low'), bottom('front')] });
  assert.match(why, GROUND);
  assert.doesNotMatch(why, MECHANICAL);
});

const cell = (idx) => ({ n: 100, idx });
const balance = (mid) => { const row = (v) => ({ low: cell(0), medium: cell(v), high: cell(v), all: cell(v) }); return { matrix: { entry: row(0), mid: row(mid), exit: row(0) } }; };
const offered = (adv, role) => adv.suggestions.filter((x) => x.role === role);

test('advice offers more front downforce for fast-corner understeer when nothing stands against it', () => {
  const adv = AD.advise({ findings: [us('high')] }, setup(), {});
  assert.deepStrictEqual(offered(adv, 'frontAero').map((x) => x.dir), ['+']);
});

test('advice lists a front wing it will not offer under the finding it was for, marked as aero', () => {
  const f = us('high');
  const adv = AD.advise({ findings: [f, bottom('front')] }, setup(), {});
  assert.deepStrictEqual(offered(adv, 'frontAero'), []);
  const item = adv.held.find((h) => h.finding === f.title).items.find((i) => i.title === AD.titleFor('frontAero', '+', 'front'));
  assert.ok(item, JSON.stringify(adv.held));
  assert.strictEqual(item.aero, true);
  assert.match(item.why, GROUND);
});

const takeBack = (other) => {
  const trail = new Map([['frontAero|front', { role: 'frontAero', axle: 'front', dir: '-', n: 1, from: '3', to: '2', then: { balance: { mid: { high: 0.1 } }, findings: [] } }]]);
  return AD.advise({ findings: [us('high'), other], balance: balance(0.4) }, setup(), { trail });
};

test('a take-back of an earlier change is held while the front is close to the ground', () => {
  const adv = takeBack(bottom('front'));
  assert.deepStrictEqual(offered(adv, 'frontAero'), []);
  const items = adv.held.flatMap((h) => h.items).filter((i) => i.title === AD.titleFor('frontAero', '+', 'front'));
  assert.ok(items.length && items[0].aero === true && GROUND.test(items[0].why), JSON.stringify(adv.held));
});

test('a take-back of an earlier change is held for slow-corner understeer like any usual answer', () => {
  const adv = takeBack(us('low'));
  assert.deepStrictEqual(offered(adv, 'frontAero'), []);
  const item = adv.held.flatMap((h) => h.items).find((i) => i.title === AD.titleFor('frontAero', '+', 'front'));
  assert.ok(item && item.aero === true, JSON.stringify(adv.held));
  assert.match(item.why, MECHANICAL);
  assert.deepStrictEqual(offered(takeBack(os('low')), 'frontAero').map((x) => [x.dir, x.undo]), [['+', true]]);
});

test('a finding with its own fixed option is not checked against a front close to the ground', () => {
  const f = us('high', { option: { role: 'frontAero', axle: 'front', dir: '+', effect: 'e', cost: 'c' } });
  const adv = AD.advise({ findings: [f, bottom('front')] }, setup(), {});
  assert.deepStrictEqual(offered(adv, 'frontAero').map((x) => x.dir), ['+']);
});

const frontWingRules = () => Object.values(AD.RULES).flat().filter((x) => x.role === 'frontAero' && x.dir === '+');

test('every rule that adds front wing states the same cost: drag, a lower front, little in slow corners', () => {
  const rules = frontWingRules();
  assert.ok(rules.length >= 3, String(rules.length));
  assert.strictEqual(new Set(rules.map((x) => x.cost)).size, 1);
  assert.match(rules[0].cost, /drag/i);
  assert.match(rules[0].cost, /front runs lower/i);
  assert.match(rules[0].cost, /slow corners/i);
});

test('front wing offered in place of less rear wing carries the same cost as the rules', () => {
  const alt = AD.equivalents('rearWing', 'rear', '-').find((x) => x.role === 'frontAero');
  assert.strictEqual(alt.dir, '+');
  assert.strictEqual(alt.cost, frontWingRules()[0].cost);
});

const setupOf = (tree) => STA.setup.fromIracing(tree, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const aeroOnly = () => setupOf({ TiresAero: { AeroSettings: { RearWingSetting: 5, FrontSplitter: 2 } } });

test('a finding whose answers were held for aero reasons is not listed as having no setup route left', () => {
  for (const other of [bottom('front'), us('low')]) {
    const f = us('high'), adv = AD.advise({ findings: [f, other] }, aeroOnly(), {});
    assert.ok(adv.held.some((h) => h.finding === f.title && h.items.some((i) => i.aero)), JSON.stringify(adv.held));
    assert.deepStrictEqual(adv.exhausted.filter((x) => x.finding === f.title), [], other.id);
  }
});

test('lowering the other end is not offered as a stand-in for a car close to the ground', () => {
  const blocked = new Set([AD.blockKey('rideHeight', 'front', '+')]);
  const adv = AD.advise({ findings: [bottom('front')] }, setup(), { blocked });
  assert.ok(adv.suggestions.length, 'another answer is still offered');
  assert.ok(!adv.suggestions.some((s) => s.blockKey === AD.blockKey('rideHeight', 'rear', '-')), JSON.stringify(adv.suggestions.map((s) => s.blockKey)));
});

test('the opposite of a wing change held for the ground is not offered for another finding, and raising that end still is', () => {
  const loose = Object.assign(os('high'), { id: 'os-entry-high', phase: 'entry', title: 'Corner entry oversteer, high', severity: 0.9 });
  const push = us('high', { severity: 0.5 });
  const adv = AD.advise({ findings: [loose, bottom('rear'), push] }, setup(), {});
  assert.deepStrictEqual(offered(adv, 'rearWing'), []);
  const items = adv.held.flatMap((h) => h.items);
  assert.match(items.find((i) => i.title === AD.titleFor('rearWing', '-', 'rear')).why, /^would loosen the rear on corner entry, where it already slides, and that is the bigger problem$/);
  assert.ok(adv.suggestions.some((x) => x.role === 'rideHeight' && x.axle === 'rear' && x.dir === '+'), JSON.stringify(adv.suggestions.map((x) => x.title)));
});

test('a wing change that costs less than it cures is still held as the opposite of one held for the ground', () => {
  const loose = Object.assign(os('high'), { id: 'os-entry-high', phase: 'entry', title: 'Corner entry oversteer, high', severity: 0.9 });
  const blocked = new Set(['arb', 'spring', 'rideHeight', 'camber', 'toe', 'brakeBias', 'frontAero', 'diffPreload']
    .flatMap((r) => ['front', 'rear', null].flatMap((a) => ['+', '-'].map((d) => AD.blockKey(r, a, d)))));
  const adv = AD.advise({ findings: [loose, bottom('rear'), us('high', { id: 'us-exit-high', phase: 'exit', title: 'Exit understeer, high', severity: 0.9 })] }, setup(), { blocked });
  assert.deepStrictEqual(offered(adv, 'rearWing'), []);
  const items = adv.held.flatMap((h) => h.items);
  assert.match(items.find((i) => i.title === AD.titleFor('rearWing', '+', 'rear')).why, GROUND);
  assert.match(items.find((i) => i.title === AD.titleFor('rearWing', '-', 'rear')).why, /^this is the opposite of the usual answer to corner entry oversteer, high, which is only held back for now$/);
});

test('with the rear clear of the ground nothing is held as the opposite of a held change', () => {
  const loose = Object.assign(os('high'), { id: 'os-entry-high', phase: 'entry', title: 'Corner entry oversteer, high', severity: 0.9 });
  const adv = AD.advise({ findings: [loose, us('high', { severity: 0.5 })] }, setup(), {});
  assert.deepStrictEqual(adv.held.flatMap((h) => h.items).filter((i) => i.aero), []);
});

test('a second finding that wants the same held wing change is given the ground reason, not called its opposite', () => {
  const exit = us('high', { id: 'us-exit-high', phase: 'exit', title: 'Exit understeer, high', severity: 0.5 });
  const adv = AD.advise({ findings: [us('high'), bottom('front'), exit] }, setup(), {});
  const whys = adv.held.flatMap((h) => h.items).filter((i) => i.title === AD.titleFor('frontAero', '+', 'front')).map((i) => i.why);
  assert.strictEqual(whys.length, 2, JSON.stringify(adv.held));
  for (const why of whys) assert.match(why, GROUND);
});

const rewarded = (role, axle, dir) => {
  const key = AD.blockKey(role, axle, dir), own = { key, title: AD.titleFor(role, dir, axle), role, axle, dir, faster: 2, slower: 0, same: 0, net: -0.6, n: 2, trials: [{ word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }] };
  return new Map([[key, Object.assign({ tracks: { [STA.util.slug('Test Ring')]: own } }, own)]]);
};

test('the lap record alone adds no step, whether or not it pushes that end toward the ground', () => {
  for (const [role, axle] of [['frontAero', 'front'], ['rearWing', 'rear']]) {
    for (const end of ['front', 'rear']) {
      const keys = (opts) => AD.advise({ findings: [bottom(end)] }, setup(), opts).suggestions.map((s) => s.blockKey).sort();
      assert.deepStrictEqual(keys({ lapEvidence: rewarded(role, axle, '+'), track: 'Test Ring' }), keys({}), role + ' ' + end);
    }
  }
});

const idea = (findings) => AD.judgeIdea({ role: 'frontAero', axle: 'front', dir: '+' }, findings, setup(), {});

test('the driver\'s own idea of more front downforce is answered as usual when nothing stands against it', () => {
  const j = idea([us('high')]);
  assert.strictEqual(j.verdict, 'good');
  assert.doesNotMatch(j.reasons.join(' '), /ground|downforce does little/);
});

test('the driver\'s own idea of more front downforce carries the warning for a front close to the ground', () => {
  for (const findings of [[us('high'), bottom('front')], [bottom('front')]]) {
    const j = idea(findings);
    assert.strictEqual(j.verdict, 'try');
    assert.match(j.reasons[0], /^The front is already close to the ground.*Hold the front up first\.$/);
  }
});

test('the driver\'s own idea of more front downforce carries the slow-corner warning', () => {
  const j = idea([us('high'), us('low')]);
  assert.strictEqual(j.verdict, 'try');
  assert.match(j.reasons[0], /^The car pushes about as much in slow corners.*the slow ones\.$/);
});

const tendency = (band, count) => ({ id: 'us-mid-' + band, kind: 'understeer', phase: 'mid', band, title: 'Mid-corner understeer, ' + band, count });
const wings = (tendencies) => STA.baseline.build(setup(), { profile: { wot: 0.58, tLow: 0.2, tHigh: 0.15 }, pref: {}, tendencies, track: 'Test Ring' })
  .changes.map((c) => c.label).filter((l) => l === AD.labelFor('frontAero', 'front') || l === AD.labelFor('rearWing', 'rear'));

test('the baseline changes a wing for a repeated fast-corner push that stands alone', () => {
  assert.deepStrictEqual(wings([tendency('high', 2)]), [AD.labelFor('frontAero', 'front')]);
});

test('the baseline changes no wing when slow corners repeatedly push as well', () => {
  assert.deepStrictEqual(wings([tendency('high', 2), tendency('low', 2)]), []);
});

test('a slow-corner push seen once does not stop the baseline changing a wing', () => {
  assert.deepStrictEqual(wings([tendency('high', 2), tendency('low', 1)]), [AD.labelFor('frontAero', 'front')]);
});

const rules = (kind) => Object.entries(AD.RULES).filter(([k]) => k.startsWith(kind)).flatMap(([, v]) => v).filter((x) => x.role === 'frontAero' && x.dir === '+');

test('front wing for mid-corner and exit understeer is described as working at speed', () => {
  for (const kind of ['understeer|mid', 'understeer|exit']) {
    assert.strictEqual(rules(kind).length, 1, kind);
    assert.match(rules(kind)[0].effect, /at speed\.$/, kind);
    assert.doesNotMatch(rules(kind)[0].effect, /fast corners/, kind);
  }
});

test('the front wing cost ends by saying little changes in slow corners', () => {
  for (const x of rules('understeer')) assert.match(x.cost, /Little changes in slow corners\.$/);
});
