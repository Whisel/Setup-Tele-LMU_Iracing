/* Fuel and tyre wear: the start of a run against the end, and which laps the advice is for. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');

// A long run: 10 laps, burning 4 L a lap from a 60 L tank.
const runOf = async (opts, cols) => {
  const run = sim.drive(Object.assign({ laps: 10, grips: new Array(10).fill(1) }, opts));
  const lapT = run.trueLaps[0];
  const fuel = ['FuelLevel', 4, 'l', (j) => 60 - (run.t[j] / lapT) * 4];
  return STA.session.fromIbt(await STA.ibt.read(makeIbt(run, { cols: [fuel].concat(cols || []) }), { want: STA.session.IBT_WANT }), { name: 'run.ibt' });
};

test('each lap carries its fuel and its place in the run', async () => {
  const s = await runOf({});
  const c = STA.stint.conditions(s);
  assert.ok(c.length >= 9);
  const timed = c.filter((x) => x.valid);
  assert.ok(timed.every((x) => Math.abs(x.used - 4) < 0.3), timed.map((x) => x.used.toFixed(2)).join(','));
  assert.ok(timed.every((x, k) => k === 0 || x.runLap === timed[k - 1].runLap + 1), 'one run, counted lap by lap');
  assert.ok(timed.every((x, k) => k === 0 || x.fuel0 < timed[k - 1].fuel0));
});

test('start of the run against the end: groups, labels and what the setup holds', async () => {
  const s = await runOf({});
  const c = STA.stint.compare(s);
  assert.strictEqual(c.enough, true, c.why);
  assert.ok(Math.abs(c.fuelPerLap - 4) < 0.3);
  assert.deepStrictEqual([Math.round(c.setupFuel.litres), Math.floor(c.setupFuel.laps)], [60, 15], '60 L in the setup at 4 L a lap');
  const [S, E] = c.groups;
  assert.ok(S.fuel > E.fuel + 15 && E.age > S.age, 'the start is heavier and on younger tyres');
  assert.strictEqual(c.together, true);
  assert.deepStrictEqual(c.labels, ['Start of the run', 'End of the run']);
  assert.match(c.text[c.text.length - 1].text, /^Start of the run \(laps [\d, ]+, about \d+ L\): average/);
  assert.strictEqual(STA.stint.goalDefault(c), 'race');
  const laps = STA.stint.lapsFor(s, c, 'race');
  assert.ok(laps.length >= 8 && laps.includes(c.clean[0].idx) && laps.includes(c.clean[c.clean.length - 1].idx), 'a race covers the run from end to end');
  assert.strictEqual(STA.stint.lapsFor(s, c, 'qualifying'), null, 'qualifying uses the fastest laps');
  // a short run cannot show it, and says why
  const short = STA.stint.compare(await runOf({ laps: 4, grips: [1, 1, 1, 1] }));
  assert.strictEqual(short.enough, false);
  assert.match(short.why, /at least six clean laps/);
  assert.strictEqual(STA.stint.goalDefault(short), 'qualifying');
});

test('wear per lap from iRacing pit readings, and from a live channel', () => {
  const laps = [], conds = [];
  for (let k = 0; k < 6; k++) { laps.push({ idx: k, num: k + 1, i0: 100 + k * 100, i1: 200 + k * 100, complete: true, valid: true }); conds.push({ idx: k, num: k + 1, valid: true, pit: false }); }
  const s = { hz: 10, laps, ch: {}, wearReadings: [{ i: 0, left: [1, 1, 1, 1] }, { i: 705, left: [0.97, 0.976, 0.982, 0.982] }] };
  const w = STA.stint.wearRates(s, conds);
  assert.strictEqual(w.source, 'pit');
  assert.deepStrictEqual(w.per.map((x) => +x.toFixed(2)), [0.5, 0.4, 0.3, 0.3], '3% over 6 laps on the front left');
  assert.strictEqual(w.afterLap, 6);
  const live = { laps, ch: { tyreWear: [0, 1, 2, 3].map((w) => Float64Array.from({ length: 800 }, (_, i) => 100 - i * 0.001 * (w < 2 ? 2 : 1))) } };
  const lw = STA.stint.wearRates(live, conds.map((c) => Object.assign({ wear: [1, 1, 1, 1] }, c)));
  assert.strictEqual(lw.source, 'live');
  assert.ok(Math.abs(lw.per[0] / lw.per[2] - 2) < 0.01, 'fronts wear twice as fast');
});

test('findings are marked with the end of the run they show at, and the goal weighs them', () => {
  const F = (id, kind, phase, band, severity) => ({ id, kind, phase, band, title: id, severity, confidence: 'medium', evidence: '' });
  const cell = (idx) => ({ n: 100, idx }), mat = (e, m, x) => ({ entry: { low: cell(e), medium: cell(e), high: cell(null), all: cell(e) }, mid: { low: cell(m), medium: cell(m), high: cell(null), all: cell(m) }, exit: { low: cell(x), medium: cell(x), high: cell(null), all: cell(x) } });
  // the BMW recording in outline: pushes mid-corner at the start, loose on exit at the end
  const start = { findings: [F('us-mid-low', 'understeer', 'mid', 'low', 0.6), F('bottom-rear', 'bottoming', null, null, 0.3)], balance: { matrix: mat(0.22, 0.52, -0.01) } };
  const end = { findings: [F('us-mid-low', 'understeer', 'mid', 'low', 0.3), F('os-exit-low', 'oversteer', 'exit', 'low', 0.7)], balance: { matrix: mat(0.01, 0.25, -0.39) } };
  const c = { enough: true, an: [start, end], labels: ['Start of the run', 'End of the run'] };
  const base = () => ({ findings: [F('us-mid-low', 'understeer', 'mid', 'low', 0.45)], balance: { matrix: mat(0.1, 0.38, -0.15) } });
  const race = STA.stint.apply(base(), c, 'race');
  const by = (an, id) => an.findings.find((f) => f.id === id);
  assert.strictEqual(by(race, 'us-mid-low').when, 'both');
  assert.deepStrictEqual([by(race, 'os-exit-low').when, by(race, 'os-exit-low').severity], ['end', 0.476], 'added from the end of the run, 0.7 × 0.8 × 0.85');
  assert.strictEqual(by(race, 'os-exit-low').whenText, 'Only late in the run (light tank, older tyres)');
  assert.strictEqual(by(race, 'bottom-rear').when, 'start');
  assert.strictEqual(race.balance.ends.length, 2, 'a race gives the advisor both ends of the run');
  const quali = STA.stint.apply(base(), c, 'qualifying');
  assert.match(by(quali, 'bottom-rear').whenText, /not what you will have in qualifying$/);
  assert.strictEqual(by(quali, 'bottom-rear').severity, 0.12, 'a full-tank problem counts half for qualifying');
  assert.strictEqual(quali.balance.ends, undefined);
  // the side-effect check sees the loose end of the run in a race, not in qualifying
  const st = STA.advisor.stateOf(race), sq = STA.advisor.stateOf(quali);
  assert.ok(st.exit.os.low > 0.9 && st.mid.us.low > 0.7, JSON.stringify(st.exit.os));
  assert.ok(sq.exit.os.low < st.exit.os.low && sq.mid.us.low < st.mid.us.low);
  assert.match(STA.advisor.harmOf('arb', 'rear', '+', by(race, 'us-mid-low'), st).text, /would take traction from the rear|would loosen the rear on corner exit/);
});

test('a change is tagged with the part of the run it is for', async () => {
  const s = await runOf({});
  const an = { findings: [{ id: 'os-entry-low', kind: 'oversteer', phase: 'entry', band: 'low', cause: 'braking', title: 'Corner entry oversteer in slow corners', severity: 0.5, confidence: 'medium', evidence: '', when: 'end' }], balance: null };
  const adv = STA.advisor.advise(an, s.setup, {});
  assert.ok(adv.suggestions.length && adv.suggestions.every((x) => x.when === 'end'), adv.suggestions.map((x) => x.title + ' ' + x.when).join(', '));
});

/* ---------- found by an independent review of this module (see CLAUDE.md, routing record) ---------- */

// Six 100-sample laps at 10 Hz, 2 L a lap; lap 4 starts in the pit lane.
const pitPass = (extra) => {
  const laps = [], n = 600, fuel = new Float64Array(n), onPit = new Float64Array(n);
  for (let k = 0; k < 6; k++) laps.push({ idx: k, num: k + 1, i0: k * 100, i1: k * 100 + 100, complete: true, valid: true, pit: false, time: 90 });
  for (let i = 0; i < n; i++) fuel[i] = 50 - i * 0.02;
  for (let i = 300; i < 330; i++) onPit[i] = 1;
  return Object.assign({ hz: 10, n, laps, breaks: [], ch: { fuel, onPit } }, extra);
};

test('tyre age restarts when fresh tyres go on, not on every pass through the pit lane', () => {
  const ages = (s) => STA.stint.conditions(s).map((c) => c.age), runs = (s) => STA.stint.conditions(s).map((c) => c.run);
  // iRacing took a reading in the pits and the tread had only gone down: same tyres
  const same = pitPass({ wearReadings: [{ i: 0, left: [1, 1, 1, 1] }, { i: 305, left: [0.97, 0.98, 0.97, 0.98] }] });
  assert.deepStrictEqual(runs(same), [1, 1, 1, 2, 2, 2], 'still a new run');
  assert.deepStrictEqual(ages(same), [1, 2, 3, 4, 5, 6], 'but the tyres carry on ageing');
  assert.deepStrictEqual(STA.stint.tyreChanges(same), []);
  // the tread went back up: fresh tyres
  const fresh = pitPass({ wearReadings: [{ i: 0, left: [0.97, 0.98, 0.97, 0.98] }, { i: 305, left: [1, 1, 1, 1] }] });
  assert.deepStrictEqual(STA.stint.tyreChanges(fresh), [305]);
  assert.deepStrictEqual(ages(fresh), [1, 2, 3, 1, 2, 3]);
  // no reading after the first: the recording cannot tell, so each run is taken to start on fresh tyres
  const unknown = pitPass({ wearReadings: [{ i: 0, left: [1, 1, 1, 1] }] });
  assert.strictEqual(STA.stint.tyreChanges(unknown), null);
  assert.deepStrictEqual(ages(unknown), [1, 2, 3, 1, 2, 3]);
  // a live wear channel (Le Mans Ultimate): a jump up in tread is a tyre change
  const live = pitPass({});
  live.ch.tyreWear = [0, 1, 2, 3].map(() => Float64Array.from({ length: 600 }, (_, i) => (i < 310 ? 100 - i * 0.01 : 100 - (i - 310) * 0.01)));
  assert.deepStrictEqual(ages(live), [1, 2, 3, 1, 2, 3]);
});

test('live tyre wear per lap is not stretched by a lap that does not count', () => {
  const s = pitPass({});
  s.ch.onPit.fill(0);
  s.ch.tyreWear = [0, 1, 2, 3].map((w) => Float64Array.from({ length: 600 }, (_, i) => 100 - i * 0.005 * (w < 2 ? 2 : 1)));
  const all = STA.stint.conditions(s), rate = (c) => STA.stint.wearRates(s, c).per.map((x) => +x.toFixed(2));
  assert.deepStrictEqual(rate(all), [0.99, 0.99, 0.5, 0.5], '0.01% a sample on the fronts over 99 samples');
  const oneOut = all.map((c) => (c.num === 3 ? Object.assign({}, c, { valid: false }) : c));
  assert.deepStrictEqual(rate(oneOut), rate(all), 'same rate with lap 3 not counted');
});

test('a finding is tied to one end of the run only when its measure really differs there', () => {
  const bottom = { id: 'bottom-rear', kind: 'bottoming', axle: 'rear', title: 'Rear close to the ground at speed', severity: 0.2, confidence: 'low', evidence: '' };
  const ends = (a, b) => ({ enough: true, labels: ['Start of the run', 'End of the run'], an: [{ findings: [], ride: { rearLowShare: a } }, { findings: [bottom], ride: { rearLowShare: b } }] });
  // 0.40% of the lap against 0.42%: over the line at one end by a hair
  const tie = STA.stint.apply({ findings: [Object.assign({}, bottom)], balance: null }, ends(0.0040, 0.0042), 'race');
  assert.deepStrictEqual([tie.findings[0].when, tie.findings[0].whenText], ['both', undefined]);
  // 0.2% against 1.5%: a real difference
  const real = STA.stint.apply({ findings: [Object.assign({}, bottom)], balance: null }, ends(0.002, 0.015), 'race');
  assert.deepStrictEqual([real.findings[0].when, real.findings[0].whenText], ['end', 'Only late in the run (light tank, older tyres)']);
  // seen over the laps together but at neither end on its own: no end is named
  const neither = { enough: true, labels: ['Start of the run', 'End of the run'], an: [{ findings: [] }, { findings: [] }] };
  const mixed = STA.stint.apply({ findings: [Object.assign({}, bottom)], balance: null }, neither, 'race');
  assert.deepStrictEqual([mixed.findings[0].when, mixed.findings[0].whenText], ['mixed', undefined]);
  // a near-tie that the main laps do not show is not added from one end
  assert.deepStrictEqual(STA.stint.apply({ findings: [], balance: null }, ends(0.0040, 0.0042), 'race').findings, []);
});

test('a figure taken from one end of the run says which end', () => {
  const cell = (idx) => ({ n: 100, idx }), mat = (m) => ({ entry: { low: cell(0), medium: cell(0), high: cell(null) }, mid: { low: cell(m), medium: cell(m), high: cell(null) }, exit: { low: cell(0), medium: cell(0), high: cell(null) } });
  const os = { id: 'os-exit-low', kind: 'oversteer', phase: 'exit', band: 'low', cause: 'power', title: 'Corner exit oversteer in slow corners', severity: 0.4, confidence: 'high' };
  const text = (ends) => STA.advisor.harmOf('arb', 'rear', '-', os, STA.advisor.stateOf({ findings: [os], balance: { matrix: mat(0.25), ends } })).text;
  assert.strictEqual(text([mat(0.27), mat(0.37)]), 'would add understeer mid-corner, where the front already pushes (+37% on the light-tank laps)');
  assert.strictEqual(text([mat(0.45), mat(0.2)]), 'would add understeer mid-corner, where the front already pushes (+45% on the full-tank laps)');
  assert.strictEqual(text(undefined), 'would add understeer mid-corner, where the front already pushes (+25%)');
});

test('fuel in the setup is only turned into laps when it is in litres', async () => {
  const s = await runOf({});
  const fuel = STA.setup.byRole(s.setup, 'fuel')[0];
  assert.strictEqual(Math.floor(STA.stint.compare(s).setupFuel.laps), 15);
  fuel.raw = '15.9 gal';
  assert.strictEqual(STA.stint.compare(s).setupFuel, undefined);
});
