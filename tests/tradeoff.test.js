const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const { SETUP_YAML } = require('./helpers/make-ibt.js');

const AD = STA.advisor;
const setupOf = (yaml) => STA.setup.fromIracing(STA.yaml.parse(yaml || SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const us = (over) => Object.assign({ id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners', severity: 0.6, confidence: 'medium', evidence: '' }, over);
const os = (severity, over) => Object.assign({ id: 'os-entry-low', kind: 'oversteer', phase: 'entry', band: 'low', cause: 'balance', title: 'Corner entry oversteer in slow corners', severity, confidence: 'medium', evidence: '' }, over);
const advise = (findings, opts, setup) => AD.advise({ findings }, setup || setupOf(), opts || {});
const of = (adv, key) => adv.suggestions.find((s) => s.blockKey === key);
const heldFor = (adv, finding) => adv.held.filter((h) => h.finding === finding.title).flatMap((h) => h.items);
const harm = (role, axle, dir, f, findings) => AD.harmOf(role, axle, dir, f, AD.stateOf({ findings }), true);
const EVERY = ['arb', 'spring', 'rideHeight', 'camber', 'toe', 'pressure', 'brakeBias', 'diffPreload', 'diffCoast', 'diffPower', 'engineBraking', 'slowBump', 'slowRebound', 'rearWing', 'frontAero']
  .flatMap((r) => ['front', 'rear', null].flatMap((a) => ['+', '-'].map((d) => AD.blockKey(r, a, d))));
const only = (key) => ({ blocked: new Set(EVERY.filter((k) => k !== key)) });
const FRONT_BAR = 'arb|front|-';
const firstOf = (adv, f) => adv.suggestions.filter((s) => s.primary && s.findingIds[0] === f.id).map((s) => s.blockKey);
const TOO_MUCH = /, by at least as much as it cures here$/;

test('with no harm anywhere the order of the rule table is kept', () => {
  const f = us(), adv = advise([f]);
  assert.deepStrictEqual(adv.suggestions.map((s) => s.blockKey), [FRONT_BAR, 'arb|rear|+']);
  assert.deepStrictEqual(firstOf(adv, f), [FRONT_BAR]);
});

test('a little harm does not overturn the order of the rule table', () => {
  const f = us(), adv = advise([f, os(0.1)]);
  assert.deepStrictEqual(firstOf(adv, f), [FRONT_BAR]);
  assert.ok(of(adv, 'arb|rear|+'));
});

test('an answer with less harm elsewhere is taken before one higher in the table with more', () => {
  const f = us(), adv = advise([f, os(0.3)]);
  assert.deepStrictEqual(firstOf(adv, f), ['camber|front|-']);
  assert.strictEqual(of(adv, FRONT_BAR).primary, false);
});

test('the score is cut by the harm as a share of the finding, also below the size that is said', () => {
  for (const [severity, taken] of [[0.1, 1], [0.3, 0.6]]) {
    const f = us(), findings = [f, os(severity)], s = of(advise(findings), FRONT_BAR);
    const h = harm('arb', 'front', '-', f, findings);
    assert.ok(h.w > 0);
    assert.ok(Math.abs(s.score - f.severity * taken * (1 - h.w / f.severity)) < 1e-9, severity + ': ' + s.score);
  }
});

test('a change that adds to a bigger problem than the one it cures is held, though it costs less than it cures', () => {
  for (const severity of [0.62, 0.99, 1.2]) {
    const f = us(), adv = advise([f, os(severity)], only(FRONT_BAR));
    assert.strictEqual(of(adv, FRONT_BAR), undefined, String(severity));
    const item = heldFor(adv, f).find((i) => i.title === AD.titleFor('arb', '-', 'front'));
    assert.strictEqual(item.why, 'would loosen the rear on corner entry, where it already slides, and that is the bigger problem');
    assert.strictEqual(item.repeat, false);
  }
});

test('harm equal to the size of the finding is already too much', () => {
  const loose = os(0.6), adv = advise([us(), loose]);
  assert.match(heldFor(adv, loose).find((i) => i.title === AD.titleFor('arb', '+', 'front')).why, TOO_MUCH);
});

test('a small finding is protected from harm too small to be said otherwise', () => {
  const loose = os(0.05), adv = advise([us({ severity: 0.08 }), loose], only('arb|front|+'));
  assert.strictEqual(of(adv, 'arb|front|+'), undefined);
  assert.match(heldFor(adv, loose)[0].why, TOO_MUCH);
});

test('harm to a smaller problem is offered, and said from four tenths of the finding', () => {
  for (const [severity, said] of [[0.39, false], [0.41, true], [0.59, true]]) {
    const f = us(), adv = advise([f, os(severity)], only(FRONT_BAR)), s = of(adv, FRONT_BAR);
    assert.ok(s, String(severity));
    assert.strictEqual(s.sideEffect, said ? 'would loosen the rear on corner entry, where it already slides' : null, String(severity));
    assert.deepStrictEqual(heldFor(adv, f), []);
  }
});

test('harm on a part the driver felt leaves the change out even when it costs less than it cures', () => {
  const f = us(), adv = advise([f, os(0.45, { felt: true })], only(FRONT_BAR));
  assert.strictEqual(of(adv, FRONT_BAR), undefined);
  assert.strictEqual(heldFor(adv, f)[0].why, 'would loosen the rear on corner entry, where you already felt it step out');
});

test('a felt harm larger than the finding keeps the felt reason alone', () => {
  const f = us(), adv = advise([f, os(1.2, { felt: true })], only(FRONT_BAR));
  assert.strictEqual(heldFor(adv, f)[0].why, 'would loosen the rear on corner entry, where you already felt it step out');
});

test('a felt harm under the old threshold does not leave the change out', () => {
  const adv = advise([us(), os(0.3, { felt: true })], only(FRONT_BAR));
  assert.strictEqual(of(adv, FRONT_BAR).sideEffect, null);
});

test('a change too costly to offer is listed even after two better ones were taken, once', () => {
  const loose = os(0.2), adv = advise([us(), loose]);
  assert.strictEqual(adv.suggestions.filter((s) => s.findingIds.includes(loose.id)).length, 2);
  assert.deepStrictEqual(heldFor(adv, loose).map((i) => i.title), [AD.titleFor('arb', '+', 'front')]);
});

test('a too costly change that is also reached in turn is listed once', () => {
  const f = us(), adv = advise([f, os(1)], only(FRONT_BAR));
  assert.deepStrictEqual(heldFor(adv, f).map((i) => i.title), [AD.titleFor('arb', '-', 'front')]);
});

test('a too costly setting that the setup does not have is not listed', () => {
  const noFrontBar = setupOf(SETUP_YAML.replace(/(Front:\n)\s+ArbBlades: \d+\n/, '$1'));
  assert.strictEqual(AD.resolve(noFrontBar, 'arb', 'front', '+', {}).params.length, 0);
  const loose = os(0.2), adv = advise([us(), loose], {}, noFrontBar);
  assert.deepStrictEqual(heldFor(adv, loose), []);
});

const low = { id: 'bottom-front', kind: 'bottoming', axle: 'front', title: 'Front close to the ground at speed', severity: 0.3, confidence: 'low' };

test('outside the balance findings harm neither reorders nor scales nor holds, it is only said', () => {
  const adv = advise([us({ severity: 0.9 }), low]);
  const mine = adv.suggestions.filter((s) => s.findingIds[0] === low.id);
  assert.deepStrictEqual(mine.map((s) => [s.blockKey, s.primary, +s.score.toFixed(3)]), [['rideHeight|front|+', true, 0.3], ['spring|front|+', false, 0.18]]);
  for (const s of mine) assert.match(s.sideEffect, /^would add understeer mid-corner/);
  assert.deepStrictEqual(heldFor(adv, low), []);
});

test('outside the balance findings a felt harm is said and the change is still offered', () => {
  const adv = advise([us({ felt: true }), low]), s = of(adv, 'rideHeight|front|+');
  assert.match(s.sideEffect, /where you already felt it$/);
  assert.deepStrictEqual(heldFor(adv, low), []);
});

test('a too costly stand-in for a held answer is listed as harm, not as a repeat', () => {
  const spin = { id: 'wheelspin', kind: 'wheelspin', axle: 'rear', withSlide: true, title: 'Rear wheelspin under power', severity: 0.38, confidence: 'high' };
  const adv = advise([us({ severity: 0.42 }), spin], { blocked: new Set([AD.blockKey('tc', null, '+'), AD.blockKey('pressure', 'rear', '-')]) });
  const item = heldFor(adv, spin).find((i) => i.title === AD.titleFor('arb', '+', 'front'));
  assert.ok(item, JSON.stringify(adv.held));
  assert.match(item.why, /and that is the bigger problem$/);
  assert.strictEqual(item.repeat, false);
});

test('outside the balance findings a harm too small to be said stays unsaid', () => {
  const s = of(advise([us({ severity: 0.33 }), low]), 'rideHeight|front|+');
  assert.strictEqual(s.sideEffect, null);
});

const REAR_SOFT = 'arb|rear|-';
const push = (phase, severity, over) => us(Object.assign({ id: 'us-' + phase + '-low', phase, title: phase + ' understeer', severity }, over));

test('a felt problem is protected even when the change harms another part more', () => {
  const f = os(0.6), findings = [f, push('entry', 0.45, { felt: true }), push('mid', 0.5)];
  assert.strictEqual(harm('arb', 'rear', '-', f, findings).ph, 'mid');
  const adv = advise(findings, only(REAR_SOFT));
  assert.strictEqual(of(adv, REAR_SOFT), undefined);
  assert.match(heldFor(adv, f)[0].why, /on corner entry, where you already felt it$/);
});

test('a bigger problem is protected even when the change harms a smaller one more', () => {
  const f = os(0.6), findings = [f, push('entry', 0.65), push('mid', 0.5)];
  assert.strictEqual(harm('arb', 'rear', '-', f, findings).ph, 'mid');
  const adv = advise(findings, only(REAR_SOFT));
  assert.strictEqual(of(adv, REAR_SOFT), undefined);
  assert.match(heldFor(adv, f)[0].why, /on corner entry, .*, and that is the bigger problem$/);
});

test('a rear that steps out on the throttle more than the front pushes is the bigger problem', () => {
  const f = us({ severity: 0.5 }), spin = { id: 'wheelspin', kind: 'wheelspin', axle: 'rear', group: 'power', title: 'Rear wheelspin under power', severity: 0.55, confidence: 'high' };
  const adv = advise([f, spin], only('arb|rear|+'));
  assert.strictEqual(of(adv, 'arb|rear|+'), undefined);
  assert.strictEqual(heldFor(adv, f)[0].why, 'would take traction from the rear, which already steps out on the throttle, and that is the bigger problem');
});

test('a change that costs most of what it cures is never a first choice', () => {
  const f = os(0.62), lead = (severity) => of(advise([f, us({ severity })], only('arb|rear|-')), 'arb|rear|-');
  const share = (severity) => 1 - harm('arb', 'rear', '-', f, [f, us({ severity })]).w / f.severity;
  assert.ok(share(0.6) < 0.3 && share(0.3) > 0.3, share(0.6) + ' ' + share(0.3));
  assert.strictEqual(lead(0.6).primary, false);
  assert.ok(share(0.4) > 0.3 && share(0.4) < 0.45);
  for (const severity of [0.3, 0.4]) assert.strictEqual(lead(severity).primary, true, String(severity));
});
