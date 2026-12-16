// conditions() splits laps into runs and records fuel and tyre state; spread() thins a list evenly.
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

const HZ = 10, LEN = 100;
// Builds a synthetic session. spec[k] = { start, burn, ...lapFlags }. Fuel falls in a straight line over each lap.
function build(spec, extra) {
  const n = spec.length * LEN;
  const fuel = new Float64Array(n);
  const laps = spec.map((s, k) => {
    const i0 = k * LEN, i1 = i0 + LEN;
    for (let i = i0; i < i1; i++) fuel[i] = s.start - s.burn * ((i - i0) / (LEN - 1));
    const { start, burn, ...flags } = s;
    return Object.assign({ idx: k, num: k + 1, i0, i1, complete: true, valid: true, pit: false, time: 90 }, flags);
  });
  return Object.assign({ hz: HZ, laps, ch: { fuel, onPit: new Float64Array(n) }, breaks: [] }, extra);
}
const steady = (count, start = 50, burn = 2) => Array.from({ length: count }, (_, k) => ({ start: start - k * burn, burn }));
const runs = (c) => c.map((r) => r.run);
const runLaps = (c) => c.map((r) => r.runLap);

test('conditions returns an empty array when the session has no fuel channel', () => {
  const s = build(steady(3));
  delete s.ch.fuel;
  assert.deepStrictEqual(STA.stint.conditions(s), []);
});

test('an uninterrupted run keeps one run number and counts laps 1, 2, 3 within it', () => {
  const c = STA.stint.conditions(build(steady(4)));
  assert.strictEqual(c.length, 4);
  assert.deepStrictEqual(runs(c), [1, 1, 1, 1]);
  assert.deepStrictEqual(runLaps(c), [1, 2, 3, 4]);
});

test('each lap records fuel at its start and end, and used is the fuel burned in that lap', () => {
  const c = STA.stint.conditions(build([{ start: 50, burn: 2 }, { start: 48, burn: 2.5 }, { start: 45.5, burn: 1.5 }]));
  c.forEach((r) => assert.ok(r.fuel0 > r.fuel1));
  assert.ok(Math.abs(c[0].fuel0 - 50) < 1e-9 && Math.abs(c[0].fuel1 - 48) < 1e-9);
  assert.deepStrictEqual(c.map((r) => +r.used.toFixed(6)), [2, 2.5, 1.5]);
  c.forEach((r) => assert.strictEqual(r.used, r.fuel0 - r.fuel1));
});

test('a lap record carries the lap identity, flags and time through', () => {
  const c = STA.stint.conditions(build([{ start: 50, burn: 2, time: 91.5, valid: false }]));
  assert.deepStrictEqual([c[0].idx, c[0].num, c[0].complete, c[0].valid, c[0].pit, c[0].time], [0, 1, true, false, false, 91.5]);
});

test('a new run starts when fuel at the start of a lap is more than 0.5 above the previous lap end, and the lap count restarts at 1', () => {
  // lap 3 starts at 60 after lap 2 ended at 46: refuelled
  const c = STA.stint.conditions(build([{ start: 50, burn: 2 }, { start: 48, burn: 2 }, { start: 60, burn: 2 }, { start: 58, burn: 2 }]));
  assert.deepStrictEqual(runs(c), [1, 1, 2, 2]);
  assert.deepStrictEqual(runLaps(c), [1, 2, 1, 2]);
});

test('a fuel rise of 0.5 or less does not start a new run', () => {
  // previous lap ends at 48; next starts at 48.5 (rise of exactly 0.5)
  const c = STA.stint.conditions(build([{ start: 50, burn: 2 }, { start: 48.5, burn: 2 }]));
  assert.deepStrictEqual(runs(c), [1, 1]);
});

test('a new run starts on a lap that begins on pit road', () => {
  const s = build(steady(4));
  s.ch.onPit[2 * LEN + HZ] = 1; // one second into lap 3
  const c = STA.stint.conditions(s);
  assert.deepStrictEqual(runs(c), [1, 1, 2, 2]);
  assert.deepStrictEqual(runLaps(c), [1, 2, 1, 2]);
});

test('pit road only counts when the sample one second after the lap starts is above 0.5', () => {
  const s = build(steady(3));
  s.ch.onPit[LEN + HZ] = 0.5; // not above 0.5
  s.ch.onPit[LEN + HZ + 1] = 1; // wrong sample
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 1]);
});

test('a missing onPit channel does not start extra runs', () => {
  const s = build(steady(3));
  delete s.ch.onPit;
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 1]);
});

test('a new run starts on the lap after a lap flagged as a pit lap', () => {
  const spec = steady(4);
  spec[1].pit = true;
  const c = STA.stint.conditions(build(spec));
  assert.deepStrictEqual(runs(c), [1, 1, 2, 2]);
  assert.deepStrictEqual(runLaps(c), [1, 2, 1, 2]);
});

test('a break (reset) shortly after a lap starts begins a new run on that lap', () => {
  const s = build(steady(4), { breaks: [LEN + 50] }); // inside lap 2, within 2 s of lap 3 start (220)
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 2, 2]);
});

test('a break exactly two seconds after a lap starts is inside that lap\'s window, and counts once', () => {
  const s = build(steady(4), { breaks: [2 * LEN + 2 * HZ] });
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 2, 2]);
  // one sample later it is outside lap 3's window, so only the next lap starts a run
  assert.deepStrictEqual(runs(STA.stint.conditions(build(steady(4), { breaks: [2 * LEN + 2 * HZ + 1] }))), [1, 1, 1, 2]);
});

test('a break at the previous lap start index does not count for the next lap, and a break before the session start is ignored', () => {
  // break at 100 is the start of lap 2: it counts for lap 2 (0 < 100 <= 120) but not again for lap 3
  const c = STA.stint.conditions(build(steady(4), { breaks: [LEN] }));
  assert.deepStrictEqual(runs(c), [1, 2, 2, 2]);
  // a break inside the first lap has no previous lap to follow, so lap 1 stays run 1
  assert.strictEqual(STA.stint.conditions(build(steady(1), { breaks: [5] }))[0].run, 1);
});

test('a break more than two seconds into a lap starts the new run on the following lap', () => {
  const s = build(steady(4), { breaks: [LEN + 80] }); // 80 > 20 into lap 2
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 2, 2]);
});

test('a break just after a lap starts begins a run on that lap only', () => {
  const s = build(steady(4), { breaks: [2 * LEN + 15] });
  assert.deepStrictEqual(runs(STA.stint.conditions(s)), [1, 1, 2, 2]);
});

test('spread with max 1 gives the first item, and with max 0 nothing', () => {
  assert.deepStrictEqual(STA.stint.spread([1, 2, 3, 4], 1), [1]);
  assert.deepStrictEqual(STA.stint.spread([1, 2, 3, 4], 0), []);
});

test('laps that are not complete are left out of the result', () => {
  const spec = steady(4);
  spec[2].complete = false;
  const c = STA.stint.conditions(build(spec));
  assert.deepStrictEqual(c.map((r) => r.idx), [0, 1, 3]);
  assert.ok(c.every((r) => r.complete));
});

test('an incomplete lap still counts toward the run lap number of the laps after it', () => {
  const spec = steady(4);
  spec[1].complete = false;
  const c = STA.stint.conditions(build(spec));
  assert.deepStrictEqual(runLaps(c), [1, 3, 4]);
});

test('wear holds the four tyre values at the end of each lap when a tyre wear channel exists', () => {
  const s = build(steady(3));
  const n = 3 * LEN;
  s.ch.tyreWear = [0, 1, 2, 3].map((w) => Float64Array.from({ length: n }, (_, i) => 100 - w - i * 0.01));
  const c = STA.stint.conditions(s);
  c.forEach((r, k) => {
    const end = (k + 1) * LEN - 1;
    assert.strictEqual(r.wear.length, 4);
    r.wear.forEach((v, w) => assert.strictEqual(v, 100 - w - end * 0.01));
  });
});

test('wear is null when the session has no tyre wear channel', () => {
  const c = STA.stint.conditions(build(steady(2)));
  c.forEach((r) => assert.strictEqual(r.wear, null));
});

test('spread returns a copy of a list that is no longer than max', () => {
  const list = [1, 2, 3, 4, 5];
  const same = STA.stint.spread(list, 5), shorter = STA.stint.spread(list, 9);
  assert.deepStrictEqual(same, list);
  assert.deepStrictEqual(shorter, list);
  assert.notStrictEqual(same, list);
  assert.notStrictEqual(shorter, list);
  assert.deepStrictEqual(STA.stint.spread([], 3), []);
});

test('spread of a longer list gives at most max items in order, with the first and last, and no repeats', () => {
  for (const [len, max] of [[10, 4], [100, 12], [13, 12], [50, 2], [7, 3]]) {
    const list = Array.from({ length: len }, (_, i) => ({ i }));
    const out = STA.stint.spread(list, max);
    assert.ok(out.length <= max && out.length >= 2, len + '/' + max);
    assert.strictEqual(out[0], list[0]);
    assert.strictEqual(out[out.length - 1], list[len - 1]);
    assert.strictEqual(new Set(out).size, out.length);
    const pos = out.map((o) => list.indexOf(o));
    assert.deepStrictEqual(pos, pos.slice().sort((a, b) => a - b), 'original order');
  }
});

test('spread picks evenly spaced items from a longer list', () => {
  assert.deepStrictEqual(STA.stint.spread([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 4), [0, 3, 6, 9]);
});

test('spread collapses items that are equal by value, so repeated values can give fewer than max', () => {
  assert.deepStrictEqual(STA.stint.spread([1, 1, 1, 1, 1, 1], 3), [1]);
});
