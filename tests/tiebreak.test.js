const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const { SETUP_YAML } = require('./helpers/make-ibt.js');

const AD = STA.advisor, L = STA.learning;
const yamlSet = (front, rear, tc) => SETUP_YAML.replace(/(Front:\n\s+ArbBlades: )\d+/, '$1' + front).replace(/(Rear:\n\s+ArbBlades: )\d+/, '$1' + rear).replace(/TractionControlSetting: \d+/, 'TractionControlSetting: ' + tc);
const setupOf = (front, rear, tc, wing) => STA.setup.fromIracing(STA.yaml.parse(yamlSet(front == null ? 3 : front, rear == null ? 4 : rear, tc == null ? 4 : tc).replace('RearWingSetting: 5', 'RearWingSetting: ' + (wing == null ? 5 : wing))).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const us = (over) => Object.assign({ id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners', severity: 0.7, confidence: 'medium' }, over);
const os = (over) => Object.assign({ id: 'os-exit-low', kind: 'oversteer', phase: 'exit', band: 'low', cause: 'balance', title: 'Corner exit oversteer in slow corners', severity: 0.65, confidence: 'medium' }, over);
const findings = () => [us(), os()];
const advise = (opts, list) => AD.advise({ findings: list || findings() }, setupOf(), opts);
const plain = advise({});
const keys = (a) => a.suggestions.map((s) => s.role + '|' + (s.axle || '') + '|' + s.dir).sort();
const scores = (a) => Object.fromEntries(a.suggestions.map((s) => [s.blockKey, s.score]));
const flip = (d) => (d === '+' ? '-' : '+');

const lapEntry = (s, dir, word) => {
  const key = AD.blockKey(s.role, s.axle, dir), e = { key, title: AD.titleFor(s.role, dir, s.axle), role: s.role, axle: s.axle, dir, faster: word === 'faster' ? 3 : 0, slower: word === 'slower' ? 3 : 0, same: 0, net: word === 'faster' ? -0.9 : 0.9, n: 3, trials: [1, 2, 3].map(() => ({ word, shared: 0 })) };
  e.tracks = { [STA.util.slug('Test Ring')]: Object.assign({}, e) };
  return [key, e];
};
const lapsFor = (word, dirOf) => new Map(plain.suggestions.map((s) => lapEntry(s, dirOf(s.dir), word)));
const outcomesFor = (o) => new Map(plain.suggestions.map((s) => [s.blockKey, Object.assign({ tried: 3, helped: 0, none: 0, hurt: 0, dead: 0 }, o)]));
const learnedFor = () => {
  const out = new Map();
  for (const f of findings()) out.set(L.targetKey(f), [{ key: 'brakeDuct|front|+', role: 'brakeBias', axle: null, dir: '+', n: 3 }, { key: 'x', role: plain.suggestions[0].role, axle: plain.suggestions[0].axle, dir: plain.suggestions[0].dir, n: 2 }]);
  return out;
};
const trailFor = (dirOf, extra) => new Map(plain.suggestions.map((s) => [s.role + '|' + (s.axle || ''), Object.assign({ role: s.role, axle: s.axle, dir: dirOf(s.dir), n: 1, from: 'a', to: 'b', made: 1, lap: { faster: true, secs: -0.4 }, own: { slower: false }, then: { findings: [] } }, extra)]));

const histories = {
  'laps say the opposite paid': { lapEvidence: lapsFor('faster', flip), track: 'Test Ring' },
  'laps say it lost': { lapEvidence: lapsFor('slower', (d) => d), track: 'Test Ring' },
  'laps say it paid': { lapEvidence: lapsFor('faster', (d) => d), track: 'Test Ring' },
  'learned links': { learned: learnedFor() },
  'worse before': { outcomes: outcomesFor({ hurt: 3, time: 0.9, timed: 3 }) },
  'no effect before': { outcomes: outcomesFor({ none: 3, dead: 3 }) },
  'helped before': { outcomes: outcomesFor({ helped: 3, time: -0.9, timed: 3 }) },
  'moved the other way': { trail: trailFor(flip) },
  'moved the same way once': { trail: trailFor((d) => d) },
};

test('there is something to compare: several suggestions from two findings', () => {
  assert.ok(plain.suggestions.length >= 3, keys(plain).join(', '));
});

for (const [name, opts] of Object.entries(histories)) {
  test('history never adds, removes or rescores a suggestion: ' + name, () => {
    const adv = advise(opts);
    assert.deepStrictEqual(keys(adv), keys(plain));
    assert.deepStrictEqual(scores(adv), scores(plain));
    assert.deepStrictEqual(adv.suggestions.map((s) => s.primary).filter(Boolean).length, plain.suggestions.filter((s) => s.primary).length);
    assert.ok(!adv.suggestions.some((s) => s.fromLaps));
    assert.deepStrictEqual(adv.held, plain.held);
  });
}

test('the same change made twice without the finding shrinking is still held', () => {
  const s = plain.suggestions[0];
  const trail = new Map([[s.role + '|' + (s.axle || ''), { role: s.role, axle: s.axle, dir: s.dir, n: 2, from: 'a', to: 'b', then: { findings: [us(), os()] } }]]);
  const adv = advise({ trail });
  assert.ok(!adv.suggestions.some((x) => x.blockKey === s.blockKey));
  assert.ok(adv.held.flatMap((h) => h.items).some((i) => i.repeat && /2 times in a row/.test(i.why)), JSON.stringify(adv.held));
});

test('three steps spent on a finding that has not shrunk still ends in exhausted', () => {
  const f = os({ cause: 'power' });
  const rule = AD.ruleFor(f)[0];
  const trail = new Map([[rule.role + '|' + (rule.axle || ''), { role: rule.role, axle: rule.axle || null, dir: rule.dir, n: 3, from: 'a', to: 'b', then: { findings: [f] } }]]);
  const adv = advise({ trail }, [f]);
  assert.deepStrictEqual(adv.suggestions, []);
  assert.strictEqual(adv.exhausted[0].spent, 3);
});

const item = (name, score, past, tier) => Object.assign({ name, score, tier: tier || 1 }, past);
const order = (list) => AD.breakTies(list, (s) => s.tier).map((s) => s.name);
const GOOD = [{ record: 1 }, { lapProven: 'x' }, { learned: 1 }, { undo: true }];
const BAD = [{ record: -1 }, { lapAgainst: 'x' }];

test('within 0.1 of the leader a good record goes first', () => {
  for (const past of GOOD) {
    const list = [item('a', 0.5), item('b', 0.41, past)];
    assert.deepStrictEqual(order(list), ['b', 'a'], JSON.stringify(past));
    assert.strictEqual(list[0].byPast, true);
    assert.strictEqual(list[1].byPast, undefined, 'the one with no record is not marked');
  }
});

test('within 0.1 of the leader a bad record goes last', () => {
  for (const past of BAD) {
    const list = [item('a', 0.5, past), item('b', 0.45), item('c', 0.41)];
    assert.deepStrictEqual(order(list), ['b', 'c', 'a'], JSON.stringify(past));
    assert.strictEqual(list[2].byPast, true);
  }
});

test('outside 0.1, or in another tier, the order does not change', () => {
  const far = [item('a', 0.5, { record: -1 }), item('b', 0.39, { record: 1 })];
  assert.deepStrictEqual(order(far), ['a', 'b']);
  assert.ok(!far.some((s) => s.byPast));
  const tiers = [item('a', 0.5, { record: -1 }, 2), item('b', 0.5, { record: 1 }, 1)];
  assert.deepStrictEqual(order(tiers), ['a', 'b']);
  assert.ok(!tiers.some((s) => s.byPast));
  assert.deepStrictEqual(order([item('a', 0.5), item('b', 0.42), item('c', 0.34, { record: 1 })]), ['a', 'b', 'c'], 'measured from the leader, not from the neighbour');
});

test('a record that did not move a suggestion is not marked', () => {
  const list = [item('a', 0.5, { record: 1 }), item('b', 0.45)];
  assert.deepStrictEqual(order(list), ['a', 'b']);
  assert.ok(!list.some((s) => s.byPast));
  assert.deepStrictEqual(order([item('a', 0.5), item('b', 0.45), item('c', 0.42)]), ['a', 'b', 'c']);
});

test('advice uses the record to order a close call', () => {
  const close = [us({ severity: 0.7 }), os({ severity: 0.65 })];
  const before = advise({}, close).suggestions, [lead, next] = before;
  assert.ok(lead.primary && next.primary && lead.score - next.score <= AD.TIE, JSON.stringify(before.map((s) => [s.blockKey, s.score, s.primary])));
  const rec = (o) => Object.assign({ tried: 1, helped: 0, none: 0, hurt: 0, dead: 0 }, o);
  for (const outcomes of [new Map([[next.blockKey, rec({ helped: 1 })]]), new Map([[lead.blockKey, rec({ hurt: 1 })]])]) {
    const after = advise({ outcomes }, close).suggestions;
    assert.deepStrictEqual([after[0].blockKey, after[0].rank, after[1].blockKey], [next.blockKey, 1, lead.blockKey]);
  }
});

const bal = (mid) => ({ entry: { low: null, medium: null, high: null, all: 0 }, mid: { low: mid, medium: null, high: null, all: mid }, exit: { low: null, medium: null, high: null, all: 0 } });
const rec = (hour, setup, pace, list) => ({ id: 'tb-' + hour + '-' + setup.id, sim: 'iracing', car: 'Test GT3', track: 'Test Ring', recordedAt: 1767225600000 + hour * 3600000, bestLap: pace, medianLap: pace, lapSpread: 0.1, setupId: setup.id, findings: list || (hour === 1 ? [us()] : []), metrics: {}, habits: [], balance: bal(hour === 1 ? 0.6 : 0.3) });
const q = { sim: 'iracing', car: 'Test GT3' };

test('a run with three changes teaches nothing; one with two does', () => {
  const a = setupOf(3, 4, 4, 5), two = setupOf(2, 3, 4, 5), three = setupOf(2, 3, 3, 5);
  const know = (b) => L.knowledge([rec(1, a, 90.2), rec(2, b, 89.0)], [a, b], q);
  const k2 = know(two), k3 = know(three);
  assert.strictEqual(L.FEW_CHANGES, 2);
  assert.ok(k2.stats.size && k2.lapEvidence.size, 'two changes are counted');
  assert.deepStrictEqual([k3.stats.size, k3.lapEvidence.size, k3.links.size, k3.relay.length], [0, 0, 0, 0]);
  const rv = (b) => L.review([rec(1, a, 90.2), rec(2, b, 89.0)], [a, b], { id: rec(2, b, 89.0).id, setup: b, meta: q, trackName: 'Test Ring' });
  assert.strictEqual(rv(two).counted, true);
  assert.strictEqual(rv(three).counted, false);
});

test('a learned link needs a run with at most two changes', () => {
  const a = setupOf(3, 4, 4, 5), b = setupOf(3, 4, 4, 6), many = setupOf(3, 3, 3, 6);
  const know = (x) => L.knowledge([rec(1, a, 90.2), rec(2, x, 89.5)], [a, x], q).links;
  assert.ok(know(b).size > 0, 'one change makes a link');
  assert.strictEqual(know(many).size, 0);
});

test('the trail counts the settings that differ, and past two the driver\'s own direction is not said', () => {
  const a = setupOf(3, 4, 4), two = setupOf(2, 3, 4), three = setupOf(2, 3, 3);
  const trail = (b) => L.trail([rec(1, a, 90), rec(2, b, 89)], [a, b], { id: rec(2, b, 89).id, setup: b, meta: { sim: 'iracing', car: 'Test GT3' }, trackName: 'Test Ring' });
  assert.strictEqual(trail(two).get('arb|front').made, 2);
  assert.strictEqual(trail(three).get('arb|front').made, 3);
  assert.ok(AD.againstStreak(trail(two), 'arb|front', '+'));
  assert.strictEqual(AD.againstStreak(trail(three), 'arb|front', '+'), null);
});

test('the lap record and the driver\'s own direction are said beside the suggestion', () => {
  const first = plain.suggestions[0], find = (opts) => advise(opts).suggestions.find((s) => s.blockKey === first.blockKey);
  assert.match(find(histories['laps say the opposite paid']).lapAgainst, /followed by faster laps/);
  assert.match(find(histories['laps say it paid']).lapProven, /^Followed by faster laps/);
  const quick = find({ trail: trailFor(flip) });
  assert.match(quick.lapAgainst, /you moved this the other way/);
  assert.strictEqual(quick.lapInside, false);
  const flat = find({ trail: trailFor(flip, { lap: { faster: false, inside: true, secs: -0.05 } }) });
  assert.strictEqual(flat.lapInside, true);
  assert.match(flat.lapAgainst, /inside the scatter/);
  const both = find(Object.assign({ trail: trailFor(flip) }, histories['laps say it paid']));
  assert.strictEqual(both.lapProven, undefined, 'the driver\'s own direction comes before the older record');
});

test('a take-back is marked undo only when it is one of the usual answers', () => {
  const then = { balance: { mid: { low: 0.1 } }, findings: [] };
  const cell = (idx) => ({ low: { n: 100, idx }, medium: { n: 100, idx }, high: { n: 100, idx: null }, all: { n: 100, idx } });
  const balance = { matrix: { entry: cell(0), mid: cell(0.5), exit: cell(0) } };
  const run = (role, axle, dir) => AD.advise({ findings: [us()], balance }, setupOf(), { trail: new Map([[role + '|' + axle, { role, axle, dir, n: 1, from: 'a', to: 'b', then }]]) });
  const usual = run('arb', 'front', '+').suggestions.find((s) => s.blockKey === 'arb|front|-');
  assert.strictEqual(usual.undo, true);
  assert.match(usual.effect, /^Takes back part of an earlier change\./);
  const other = run('toe', 'front', '+');
  assert.ok(!other.suggestions.some((s) => s.undo));
  assert.deepStrictEqual(keys(other), keys(AD.advise({ findings: [us()], balance }, setupOf(), {})));
});

test('an idea that made the problem worse before is still to try, with the record as a reason', () => {
  const list = [us()], s = advise({}, list).suggestions[0];
  const worse = { tried: 2, helped: 0, none: 0, hurt: 2, dead: 0 };
  const j = AD.judgeIdea({ role: s.role, axle: s.axle, dir: s.dir, for: 'none' }, list, setupOf(), {}, new Map([[s.blockKey, Object.assign({ by: { [L.targetKey(list[0])]: worse } }, worse)]]));
  assert.strictEqual(j.verdict, 'try');
  assert.ok(j.reasons.some((r) => /^Made .* worse on this car before \(2 of 2 runs\)\.$/.test(r)), JSON.stringify(j.reasons));
});

test('a wing step for lap time is never a first choice, with or without trials of the driver\'s own', () => {
  const trial = (dir, net) => [AD.blockKey('rearWing', 'rear', dir), { trials: [{ from: '5', to: '3', net, cause: 'paceGain', track: 'Test Ring', when: 1 }] }];
  const pace = { track: 'Test Ring', shares: { S: 0.6 } };
  const wing = (setup, outcomes) => AD.advise({ findings: [] }, setup, { outcomes, pace }).suggestions.find((s) => s.role === 'rearWing');
  for (const [at, net] of [[3, -0.4], [5, -0.4], [3, 0.4], [5, 0.4]]) {
    const s = wing(setupOf(3, 4, 4, at), new Map([trial('-', net)]));
    assert.ok(s, at + ' ' + net);
    assert.strictEqual(s.primary, false, at + ' ' + net);
  }
  assert.strictEqual(wing(setupOf(3, 4, 4, 5), new Map()).primary, false);
});
