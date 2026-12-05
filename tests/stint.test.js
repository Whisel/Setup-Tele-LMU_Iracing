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
