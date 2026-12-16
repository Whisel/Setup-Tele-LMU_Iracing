const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const { SETUP_YAML } = require('./helpers/make-ibt.js');

const setupFor = (edit, tree) => STA.setup.fromIracing(tree || STA.yaml.parse((edit || ((y) => y))(SETUP_YAML)).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const base = () => setupFor();
const AD = STA.advisor;
const usMidLow = { id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners', severity: 0.7, confidence: 'medium' };

/* "role|axle|dir" -> lap evidence entry, as learning.knowledge builds it */
const entry = (role, axle, dir, o) => {
  const key = AD.blockKey(role, axle, dir);
  // two runs made alone and both followed by faster laps: strong enough to hold (advisor.LAP_HOLD)
  return [key, Object.assign({ key, title: AD.titleFor(role, dir, axle), role, axle, dir, faster: 2, slower: 0, same: 0, net: -0.6, n: 2, trials: [{ word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }] }, o)];
};
const evidence = (...es) => new Map(es);
const advise = (opts, finding) => AD.advise({ findings: [finding || usMidLow] }, base(), opts);
// Without any evidence the first suggestion for the finding is the front bar softened
const first = advise().suggestions[0], opposite = first.dir === '+' ? '-' : '+';

test('the first suggestion is a front bar change with no evidence to argue with it', () => {
  assert.strictEqual(first.blockKey, 'arb|front|-');
});

test('the opposite change followed by faster laps: not offered, and held with lap: true', () => {
  const adv = advise({ lapEvidence: evidence(entry(first.role, first.axle, opposite)) });
  assert.ok(!adv.suggestions.some((s) => s.blockKey === first.blockKey));
  const item = adv.held.flatMap((h) => h.items).find((i) => i.title === first.title);
  assert.ok(item, JSON.stringify(adv.held));
  assert.strictEqual(item.lap, true);
  assert.match(item.why, /opposite change .* followed by faster laps/);
});

test('the same change followed by slower laps is held too', () => {
  const adv = advise({ lapEvidence: evidence(entry(first.role, first.axle, first.dir, { faster: 0, slower: 2, net: 0.6, trials: [{ word: 'slower', shared: 0 }, { word: 'slower', shared: 0 }] })) });
  assert.ok(!adv.suggestions.some((s) => s.blockKey === first.blockKey));
  const item = adv.held.flatMap((h) => h.items).find((i) => i.title === first.title);
  assert.ok(item && item.lap === true, JSON.stringify(adv.held));
  assert.match(item.why, /slower laps/);
});

test('both directions followed by faster laps: neither is held on that account', () => {
  const adv = advise({ lapEvidence: evidence(entry(first.role, first.axle, '+'), entry(first.role, first.axle, '-')) });
  assert.ok(adv.suggestions.some((s) => s.blockKey === first.blockKey));
  assert.ok(!adv.held.flatMap((h) => h.items).some((i) => i.lap));
});

test('the same change followed by faster laps is offered and carries lapProven', () => {
  const adv = advise({ lapEvidence: evidence(entry(first.role, first.axle, first.dir)) });
  const s = adv.suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s);
  assert.match(s.lapProven, /^Followed by faster laps on this car/);
  assert.strictEqual(s.fromLaps, undefined, 'it comes from the finding, not from the lap record alone');
});

test('a setting no finding touches gets one more step with fromLaps: true', () => {
  const adv = advise({ lapEvidence: evidence(entry('brakeBias', null, '+')) });
  const s = adv.suggestions.find((x) => x.blockKey === 'brakeBias||+');
  assert.ok(s, JSON.stringify(adv.suggestions.map((x) => x.blockKey)));
  assert.strictEqual(s.fromLaps, true);
  assert.deepStrictEqual(s.findingIds, []);
  assert.ok(s.lapProven);
});

test('no extra step when the last trial was followed by slower laps', () => {
  const ev = evidence(entry('brakeBias', null, '+', { trials: [{ word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }, { word: 'slower', shared: 0 }] }));
  assert.ok(!advise({ lapEvidence: ev }).suggestions.some((s) => s.blockKey === 'brakeBias||+'));
});

test('no extra step when the trail has the same setting moved the same way three times', () => {
  const ev = () => evidence(entry('brakeBias', null, '+'));
  const trail = (dir, n) => new Map([['brakeBias|', { role: 'brakeBias', axle: null, dir, n }]]);
  assert.ok(!advise({ lapEvidence: ev(), trail: trail('+', 3) }).suggestions.some((s) => s.blockKey === 'brakeBias||+'));
  assert.ok(advise({ lapEvidence: ev(), trail: trail('+', 2) }).suggestions.some((s) => s.blockKey === 'brakeBias||+'), 'two steps is not yet a stop');
  assert.ok(advise({ lapEvidence: ev(), trail: trail('-', 3) }).suggestions.some((s) => s.blockKey === 'brakeBias||+'), 'a different direction does not count');
});

test('a finding judged quicker keeps its cures, marked and ranked after the others', () => {
  const quick = Object.assign({}, usMidLow, { cost: { verdict: 'quicker' }, costK: 0.3, weight: 0.21, costText: 'Not shown to cost time.' });
  const other = { id: 'os-entry-low', kind: 'oversteer', phase: 'entry', band: 'low', cause: 'braking', title: 'Corner entry oversteer in slow corners', severity: 0.2, confidence: 'medium' };
  const adv = AD.advise({ findings: [quick, other] }, base());
  const mine = adv.suggestions.filter((s) => s.findingIds.includes(quick.id) && !s.findingIds.includes(other.id));
  assert.ok(mine.length, 'the cure is still offered');
  assert.ok(mine.every((s) => s.doubt === true && s.primary === false));
  const firstOther = adv.suggestions.findIndex((s) => s.findingIds.includes(other.id)), firstMine = adv.suggestions.indexOf(mine[0]);
  assert.ok(firstOther >= 0 && firstOther < firstMine, 'ranked after the cures for the other finding');
});

test('a quicker finding the driver felt is treated as a problem like any other', () => {
  const f = Object.assign({}, usMidLow, { cost: { verdict: 'quicker' }, costK: 0.3, weight: 0.21, costText: 'Not shown to cost time.', felt: true });
  const adv = AD.advise({ findings: [f] }, base());
  const mine = adv.suggestions.filter((s) => s.findingIds.includes(f.id));
  assert.ok(mine.length && mine.every((s) => !s.doubt));
});

/* ---- found by the independent review, 15 December 2026 ---- */

test('review 1: a cure for a problem measured to cost time is offered, with the lap record said beside it', () => {
  const costs = Object.assign({}, usMidLow, { cost: { verdict: 'costs' } });
  const adv = advise({ lapEvidence: evidence(entry(first.role, first.axle, opposite)) }, costs);
  const s = adv.suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s, 'not held');
  assert.match(s.lapAgainst, /opposite change .* followed by faster laps/);
});

test('review 1: one run\'s worth only leans: offered, marked, never held, and no extra step', () => {
  const one = entry(first.role, first.axle, opposite, { faster: 1, net: -0.3, n: 2, trials: [{ word: 'faster', shared: 1 }, { word: 'faster', shared: 1 }] });
  const adv = advise({ lapEvidence: evidence(one) });
  const s = adv.suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s && /made with other changes/.test(s.lapAgainst), JSON.stringify(adv.held));
  assert.ok(!adv.suggestions.some((x) => x.fromLaps));
});

test('own runs: a change made once with one other says nothing at all', () => {
  const half = entry(first.role, first.axle, opposite, { faster: 0.5, net: -0.15, n: 1, trials: [{ word: 'faster', shared: 1 }] });
  const s = advise({ lapEvidence: evidence(half) }).suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s && !s.lapAgainst && !s.lapProven);
});

test('review 1: a floor on the ground is still raised, whatever the lap record says', () => {
  const bottoming = { id: 'bottom-front', kind: 'bottoming', axle: 'front', title: 'Front bottoming out', severity: 0.6, confidence: 'medium' };
  const adv = advise({ lapEvidence: evidence(entry('rideHeight', 'front', '-')) }, bottoming);
  assert.ok(adv.suggestions.some((s) => s.blockKey === 'rideHeight|front|+'), JSON.stringify(adv.suggestions.map((s) => s.blockKey)));
  assert.ok(!adv.suggestions.some((s) => s.blockKey === 'rideHeight|front|-'), 'and lowering it further is not offered as one more step');
});

test('review 1: no extra step against a problem found on these laps', () => {
  // stiffening the front bar paid before; now there is mid-corner understeer, whose first answer is a softer front bar
  const adv = advise({ lapEvidence: evidence(entry('arb', 'front', '+')) }, Object.assign({}, usMidLow, { cost: { verdict: 'costs' } }));
  assert.ok(!adv.suggestions.some((s) => s.blockKey === 'arb|front|+'));
});

test('review 3: two gains then a clear loss: the record no longer holds the way back', () => {
  const e = entry(first.role, first.axle, opposite, { faster: 3, slower: 1, net: 0.1, n: 4, trials: [{ word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }, { word: 'slower', shared: 0 }] });
  const adv = advise({ lapEvidence: evidence(e) });
  const s = adv.suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s && !s.lapAgainst, JSON.stringify(adv.held));
});

test('review 6: a gear stack already on Short is not asked to go shorter', () => {
  const su = setupFor(null, { Chassis: { Gearing: { GearStack: 'Short' } } });
  const long = { id: 'gear-long', kind: 'gearLong', title: 'Geared too long for this track', severity: 0.4, confidence: 'medium' };
  const adv = AD.advise({ findings: [long] }, su);
  assert.deepStrictEqual(adv.suggestions.filter((s) => s.role === 'gear'), []);
  assert.match(JSON.stringify(adv.skipped), /already the shortest/);
});

test('review 8: a quicker finding lowers, but does not wipe, the lean the side-effect check protects', () => {
  const steer = { id: 'os-exit-low', kind: 'oversteer', phase: 'exit', band: 'low', cause: 'balance', title: 'Corner exit oversteer in slow corners', severity: 0.8 };
  const quick = Object.assign({}, steer, { id: 'os-exit-low-b', severity: 0.5, cost: { verdict: 'quicker' }, costK: 0.3 });
  assert.strictEqual(AD.stateOf({ findings: [steer, quick] }).exit.os.low, 0.8);
  assert.strictEqual(+AD.stateOf({ findings: [quick] }).exit.os.low.toFixed(2), 0.15);
});

test('changesBetween: a gear setting going Short to Tall is "+" (longer)', () => {
  const gear = (v) => setupFor(null, { Chassis: { Gearing: { GearStack: v } } });
  const c = STA.learning.changesBetween(gear('Short'), gear('Tall'));
  assert.deepStrictEqual(c.map((x) => [x.role, x.dir]), [['gear', '+']]);
  assert.strictEqual(STA.learning.changesBetween(gear('Tall'), gear('Short'))[0].dir, '-');
});

test('changesBetween: a final drive ratio 3.20 to 3.50 is "-" (shorter)', () => {
  const fd = (v) => setupFor(null, { Chassis: { Gearing: { FinalDrive: v } } });
  const c = STA.learning.changesBetween(fd('3.20'), fd('3.50'));
  assert.deepStrictEqual(c.map((x) => [x.role, x.dir]), [['finalDrive', '-']]);
});

test('changesBetween: a gearing value with no word and no decimal ratio is left out, not guessed', () => {
  const g = (v) => setupFor(null, { Chassis: { Gearing: { GearStack: v } } });
  assert.deepStrictEqual(STA.learning.changesBetween(g('3'), g('5')), []);
});

const snap = (pace, fuelAvg) => ({ id: 's' + pace, medianLap: pace, bestLap: pace, lapSpread: 0, fuelAvg, findings: [] });

test('judge: a 0.5% gain on very different fuel is "same" with a fuel note; on equal fuel it is "faster"', () => {
  const a = base(), b = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2'));
  const lap = STA.learning.judge(snap(90, 40), snap(89.55, 20), a, b).lap;
  assert.strictEqual(lap.word, 'same');
  assert.match(lap.fuelNote, /different fuel \(40 L against 20 L/);
  const equal = STA.learning.judge(snap(90, 30), snap(89.55, 30), a, b).lap;
  assert.strictEqual(equal.word, 'faster');
  assert.strictEqual(equal.fuelNote, '');
});

/* knowledge: summaries need the fields pairs() reads */
let n = 0;
const run = (setup, pace) => ({ id: 'run-' + (++n), sim: 'iracing', car: 'Test GT3', track: 'Test Ring', recordedAt: 1767225600000 + n * 3600000, bestLap: pace, medianLap: pace, lapSpread: 0.1, setupId: setup.id, findings: [], metrics: {}, habits: [] });
const q = { sim: 'iracing', car: 'Test GT3' };

test('knowledge.lapEvidence: one change made alone, then a faster lap, counts 1', () => {
  const a = base(), b = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2'));
  const ev = STA.learning.knowledge([run(a, 90.2), run(b, 89.5)], [a, b], q).lapEvidence;
  const e = ev.get('arb|front|-');
  assert.ok(e, Array.from(ev.keys()).join());
  assert.deepStrictEqual([e.faster, e.slower, e.same, e.n], [1, 0, 0, 1]);
  assert.ok(e.net < 0);
});

test('knowledge.lapEvidence: two changes made together count 0.5 each', () => {
  const a = base(), both = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2').replace('BrakePressureBias: 54.0%', 'BrakePressureBias: 55.0%'));
  const ev = STA.learning.knowledge([run(a, 90.2), run(both, 89.5)], [a, both], q).lapEvidence;
  assert.deepStrictEqual([ev.get('arb|front|-').faster, ev.get('brakeBias||+').faster], [0.5, 0.5]);
  assert.strictEqual(ev.get('arb|front|-').trials[0].shared, 1);
});

/* Wing and gearing answers belong to the circuit they were found at. */
const atTrack = (e, track) => { e[1].tracks = { [STA.util.slug(track)]: Object.assign({}, e[1]) }; return e; };

test('a wing change that paid at another track is not offered here; one that paid here is', () => {
  const ev = (track) => evidence(atTrack(entry('rearWing', 'rear', '-'), track));
  assert.ok(!advise({ lapEvidence: ev('Other Ring'), track: 'Test Ring' }).suggestions.some((s) => s.fromLaps));
  const s = advise({ lapEvidence: ev('Test Ring'), track: 'Test Ring' }).suggestions.find((x) => x.fromLaps);
  assert.ok(s && s.role === 'rearWing');
  assert.match(s.lapProven, /at this track/);
});

test('knowledge.lapEvidence keeps each change per track as well as for the car', () => {
  const a = base(), b = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2'));
  const e = STA.learning.knowledge([run(a, 90.2), run(b, 89.5)], [a, b], q).lapEvidence.get('arb|front|-');
  assert.deepStrictEqual(Object.keys(e.tracks), [STA.util.slug('Test Ring')]);
  assert.strictEqual(e.tracks[STA.util.slug('Test Ring')].faster, 1);
});

test('review 2: a best lap that is quicker while the typical lap is not counts as "same"', () => {
  const a = base(), b = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2'));
  const r1 = run(a, 90), r2 = Object.assign(run(b, 90), { bestLap: 89.8 });
  const e = STA.learning.knowledge([r1, r2], [a, b], q).lapEvidence.get('arb|front|-');
  assert.deepStrictEqual([e.faster, e.slower, e.same], [0, 0, 1]);
});

test('review 5: the fuel allowance has a direction', () => {
  const a = base(), b = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2'));
  const word = (pace, fuelBefore, fuelAfter) => STA.learning.judge(snap(100, fuelBefore), snap(pace, fuelAfter), a, b).lap.word;
  assert.strictEqual(word(99.4, 20, 35), 'faster', '15 L heavier and still 0.6% quicker is a real gain');
  assert.strictEqual(word(100.6, 35, 20), 'slower', '15 L lighter and 0.6% slower is a real loss');
  assert.strictEqual(word(99.6, 35, 20), 'same', '15 L lighter and 0.4% quicker is what the fuel alone gives');
});
