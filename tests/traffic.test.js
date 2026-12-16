/* Other cars on track (js/model/traffic.js): the per-lap label, how sessions get it, and where lap times prefer the clear
   laps (learning, stint, cost, handling). The owner's recordings decided the thresholds; every case below runs on
   simulated .ibt files with CarDistAhead and SessionNum written into them, or on plain arrays. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt, SETUP_YAML } = require('./helpers/make-ibt.js');
const { makeLmuLaps } = require('./helpers/make-lmulaps.js');
const { fakeLmuDb } = require('./helpers/fake-lmu.js');

const T = STA.traffic, U = STA.util;
const NONE = 500000;

/* The old definition of the typical lap: timed laps within 3% of the best, median; scatter from three laps. */
const oldTypical = (s) => {
  const t = s.laps.filter((l) => l.complete && l.valid).map((l) => l.time).sort((a, b) => a - b);
  const near = t.filter((x) => x <= t[0] * 1.03);
  return { medianLap: near.length ? U.median(near) : null, lapSpread: near.length >= 3 ? U.std(near) : null };
};

/* A simulated .ibt. ahead(run, j) gives CarDistAhead (omit for a file without the channel); sessionNum the SessionNum
   channel; sessions extra entries of SessionInfo.Sessions after session 0 (Practice). */
async function ibtSession(o) {
  o = o || {};
  const run = sim.drive(Object.assign({ laps: 4, grips: [1, 1, 1, 1] }, o.drive));
  const cols = [];
  if (o.ahead) cols.push(['CarDistAhead', 4, 'm', (j) => o.ahead(run, j)]);
  if (o.sessionNum != null) cols.push(['SessionNum', 2, '', () => o.sessionNum]);
  const more = (o.sessions || []).map((t, k) => ' - SessionNum: ' + (k + 1) + '\n   SessionType: ' + t + '\n').join('');
  const extra = { cols, setupYaml: more + SETUP_YAML };
  const s = STA.session.fromIbt(await STA.ibt.read(makeIbt(run, extra), { want: STA.session.IBT_WANT }), { name: 'traffic.ibt' });
  return { s, run };
}
// Full throttle on a straight in the simulated run (the same test the app makes, apart from pit road).
const straight = (run, j) => run.thr[j] >= 0.98 && run.brk[j] < 0.02 && Math.abs(run.latG[j]) < 0.25 && run.speed[j] > 15;

/* ---------- 1. the label table ---------- */

test('label table: every row, in order (following wins over tow)', () => {
  assert.strictEqual(T.ofLap({ tow: 0.5, follow: 0.25 }), 'following');
  assert.strictEqual(T.ofLap({ tow: 0, follow: 0.30 }), 'following');
  assert.strictEqual(T.ofLap({ tow: 0.10, follow: 0.24 }), 'tow');
  assert.strictEqual(T.ofLap({ tow: 0.01, follow: 0.019 }), 'clear');
  assert.strictEqual(T.ofLap({ tow: 0, follow: 0 }), 'clear');
  assert.strictEqual(T.ofLap({ tow: 0.02, follow: 0 }), 'some');
  assert.strictEqual(T.ofLap({ tow: 0.09, follow: 0.2 }), 'some');
  assert.strictEqual(T.ofLap({ tow: 0, follow: 0.02 }), 'some');
  assert.deepStrictEqual(T.LABELS.map((l) => l.key), ['clear', 'tow', 'following', 'some']);
  assert.deepStrictEqual(T.LABELS.map((l) => l.label), ['Clear', 'In a tow', 'Following', 'Some traffic']);
  assert.deepStrictEqual([T.NONE, T.GAP_S, T.TOW_SHARE, T.FOLLOW_SHARE, T.CLEAR_SHARE, T.MIN_CLEAR, T.CORNER_FRACTION], [400000, 1.0, 0.10, 0.25, 0.02, 3, 0.42]);
});

/* ---------- 2. samples ---------- */

test('500000 and non-numbers are no car; pit-road and part-throttle samples are not straight samples', () => {
  const n = 10, fill = (v) => Array.from({ length: n }, () => v);
  const ch = { carAhead: fill(10), speed: fill(40), throttle: fill(1), brake: fill(0), latG: fill(0), onPit: fill(0) };
  // 10 m at 40 m/s is 0.25 s: every straight sample is in a tow
  assert.deepStrictEqual(T.shares(ch, 0, n, 0.8), { tow: 1, follow: 0, nearest: 10 });
  ch.carAhead = [NONE, NaN, NONE, 400000, NONE, NONE, NONE, NONE, null, 30];
  assert.deepStrictEqual(T.shares(ch, 0, n, 0.8), { tow: 0.1, follow: 0, nearest: 30 });
  ch.carAhead = fill(NONE);
  assert.deepStrictEqual(T.shares(ch, 0, n, 0.8), { tow: 0, follow: 0, nearest: null });
  // the close samples on pit road or part throttle do not count as straights, so the share is taken over the rest
  ch.carAhead = [10, 10, 10, 10, NONE, NONE, NONE, NONE, NONE, NONE];
  ch.onPit = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0]; ch.throttle = [1, 1, 0.9, 1, 1, 1, 1, 1, 1, 1];
  const sh = T.shares(ch, 0, n, 0.8);
  assert.strictEqual(sh.tow, 1 / 7);
  // brake, cornering and slow samples are not straight either
  const c2 = { carAhead: fill(5), speed: [40, 40, 10, 40], throttle: fill(1), brake: [0, 0.5, 0, 0], latG: [0, 0, 0, 0.3], onPit: fill(0) };
  assert.deepStrictEqual(T.shares(c2, 0, 4, 0.8), { tow: 1, follow: 0, nearest: 5 });
  // cornering samples are the ones over the threshold, whatever the throttle
  const c3 = { carAhead: [5, NONE, 5, NONE], speed: fill(30), throttle: fill(0.2), brake: fill(0), latG: [1.0, -1.2, 0.5, 0.9], onPit: fill(0) };
  assert.deepStrictEqual(T.shares(c3, 0, 4, 0.8), { tow: 0, follow: 1 / 3, nearest: 5 });
});

/* ---------- 3. nobody else on track ---------- */

test('a file with the channel at 500000 throughout: every lap clear, alone', async () => {
  const { s } = await ibtSession({ ahead: () => NONE, sessionNum: 0 });
  assert.ok(s.laps.length >= 4);
  for (const l of s.laps) assert.deepStrictEqual(l.traffic, { key: 'clear', tow: 0, follow: 0, nearest: null });
  const tr = s.meta.traffic, timed = s.laps.filter((l) => l.complete && l.valid).length;
  assert.deepStrictEqual(tr, { known: true, timed, clear: timed, tow: 0, following: 0, some: 0, alone: true });
  assert.ok(s.ch.carAhead && s.ch.carAhead.length === s.n);
  assert.strictEqual(T.text(s.bestLap), '');
  assert.strictEqual(T.detail(s.bestLap), 'No car within 1 s ahead.');
});

/* ---------- 4. a tow on two laps ---------- */

test('a car 0.5 s ahead on the straights of laps 2 and 3 only: those two laps are in a tow, the rest clear', async () => {
  const towed = (run, j) => (run.lap[j] === 2 || run.lap[j] === 3) && straight(run, j);
  const { s, run } = await ibtSession({ ahead: (run, j) => (towed(run, j) ? 0.5 * run.speed[j] : NONE), sessionNum: 0 });
  const keys = Object.fromEntries(s.laps.map((l) => [l.num, l.traffic.key]));
  assert.deepStrictEqual(keys, { 0: 'clear', 1: 'clear', 2: 'tow', 3: 'tow', 4: 'clear', 5: 'clear' });
  for (const num of [2, 3]) {
    const l = s.laps.find((x) => x.num === num);
    let near = Infinity; for (let j = 0; j < run.n; j++) if (run.lap[j] === num && towed(run, j)) near = Math.min(near, Math.fround(0.5 * run.speed[j]));
    assert.strictEqual(l.traffic.nearest, +near.toFixed(1));
    assert.ok(l.traffic.tow > 0.9 && l.traffic.follow === 0);
    assert.strictEqual(T.text(l), 'tow');
    assert.match(T.detail(l), /^Within 1 s of the car ahead on \d+% of the straights and 0% of the cornering\. Closest \d+ m\.$/);
  }
  const tr = s.meta.traffic;
  assert.deepStrictEqual([tr.timed, tr.clear, tr.tow, tr.following, tr.some, tr.alone], [4, 2, 2, 0, 0, false]);
  // two clear laps out of four is fewer than three: the typical lap keeps every lap, as before
  const snap = STA.learning.snapshot(s, null);
  assert.deepStrictEqual([snap.lapBasis, snap.lapsLeft, snap.trafficShare], ['all', 0, 0.5]);
  assert.deepStrictEqual({ medianLap: snap.medianLap, lapSpread: snap.lapSpread }, oldTypical(s));
});

/* ---------- 5. sessions with nobody else on the player's track ---------- */

test('Lone Qualify and Offline Testing laps are clear even with a car reported at 10 m', async () => {
  for (const kind of ['Lone Qualify', 'Offline Testing']) {
    const { s } = await ibtSession({ ahead: () => 10, sessionNum: 1, sessions: [kind, 'Race'] });
    for (const l of s.laps) assert.deepStrictEqual(l.traffic, { key: 'clear', tow: 0, follow: 0, nearest: null }, kind);
    assert.strictEqual(s.meta.traffic.alone, true);
    assert.strictEqual(s.meta.traffic.clear, s.meta.traffic.timed);
    assert.strictEqual(s.meta.sessionKind, kind);
    assert.strictEqual(s.meta.sessionType, 'Practice'); // left as it was: session 0 of the file
  }
  // the same file in its practice session: following everywhere
  const { s } = await ibtSession({ ahead: () => 10, sessionNum: 0, sessions: ['Lone Qualify', 'Race'] });
  assert.strictEqual(s.meta.sessionKind, 'Practice');
  assert.ok(s.laps.filter((l) => l.complete).every((l) => l.traffic.key === 'following'));
  assert.strictEqual(s.meta.traffic.alone, false);
  // a race session (SessionNum 2) is labelled from the channel too
  const race = (await ibtSession({ ahead: () => 10, sessionNum: 2, sessions: ['Lone Qualify', 'Race'] })).s;
  assert.strictEqual(race.meta.sessionKind, 'Race');
  assert.strictEqual(race.meta.traffic.following, race.meta.traffic.timed);
});

/* ---------- 6. traffic not known ---------- */

test('no channel, an LMU session and a .lmulaps session: not known, no lap labels, typical lap as before', async () => {
  const run = sim.drive({ laps: 4, hz: 50, grips: [1, 0.985, 1.01, 0.99] });
  const sessions = [
    (await ibtSession({ drive: { grips: [1, 0.985, 1.01, 0.99] } })).s,
    STA.session.fromLmu(await STA.lmu.read(fakeLmuDb(run)), { name: 'Test Ring_P_2026.duckdb' }),
    STA.session.fromLmu(await STA.lmuLive.read(makeLmuLaps(run, { meta: { AirTemp: 24, TrackTemp: 31 } })), { name: 'x.lmulaps' }),
  ];
  for (const s of sessions) {
    assert.deepStrictEqual(s.meta.traffic, { known: false }, s.meta.fileName);
    assert.ok(s.laps.length && s.laps.every((l) => l.traffic === null));
    assert.ok(!s.ch.carAhead);
    const snap = STA.learning.snapshot(s, null), old = oldTypical(s);
    assert.ok(old.medianLap > 0 && old.lapSpread != null);
    assert.strictEqual(snap.medianLap, old.medianLap);
    assert.strictEqual(snap.lapSpread, old.lapSpread);
    assert.deepStrictEqual([snap.lapBasis, snap.lapsLeft, snap.trafficShare], ['all', 0, 0]);
    assert.strictEqual(STA.session.summaryOf(s).traffic, null);
    const timed = s.laps.filter((l) => l.complete && l.valid);
    assert.deepStrictEqual(T.prefer(timed), { laps: timed, basis: 'all', left: 0 });
    assert.ok(timed.every((l) => T.isClear(l) && T.text(l) === '' && T.detail(l) === ''));
  }
});

/* ---------- 7. prefer ---------- */

test('prefer: three or more laps out of traffic gives only those, with the count left out; two gives the list unchanged', () => {
  const lap = (idx, key) => ({ idx, traffic: { key, tow: 0, follow: 0, nearest: null } });
  // A lap with only a little traffic ('some') counts; laps in a tow or following do not.
  const four = [lap(0, 'clear'), lap(1, 'tow'), lap(2, 'clear'), lap(3, 'following'), lap(4, 'clear'), lap(5, 'some')];
  const p = T.prefer(four);
  assert.deepStrictEqual(p.laps.map((l) => l.idx), [0, 2, 4, 5]);
  assert.deepStrictEqual([p.basis, p.left], ['clear', 2]);
  assert.deepStrictEqual([T.counts(lap(0, 'some')), T.counts(lap(0, 'tow')), T.counts(lap(0, 'following')), T.counts({ idx: 0, traffic: null })], [true, false, false, true]);
  const two = [lap(0, 'clear'), lap(1, 'tow'), lap(2, 'clear'), lap(3, 'following')];
  const q = T.prefer(two);
  assert.deepStrictEqual(q.laps.map((l) => l.idx), [0, 1, 2, 3]);
  assert.deepStrictEqual([q.basis, q.left], ['all', 0]);
  assert.strictEqual(T.prefer(two, 2).basis, 'clear');
  const allClear = [lap(0, 'clear'), lap(1, 'clear'), lap(2, 'clear')];
  assert.deepStrictEqual([T.prefer(allClear).basis, T.prefer(allClear).left], ['clear', 0]);
  assert.deepStrictEqual(T.prefer([]), { laps: [], basis: 'all', left: 0 });
});

/* ---------- 8 and 10. the typical lap leaves laps in traffic out; the analysed laps do not ---------- */

// Six laps; laps 2 and 3 on less grip (slower) and in a tow on their straights.
const slowTow = () => ibtSession({
  drive: { laps: 6, grips: [1, 1, 0.975, 0.975, 1, 1] },
  ahead: (run, j) => ((run.lap[j] === 2 || run.lap[j] === 3) && straight(run, j) ? 0.4 * run.speed[j] : NONE), sessionNum: 0,
});

test('snapshot on a run with slower laps in a tow: the typical lap comes from the clear laps', async () => {
  const { s } = await slowTow();
  const timed = s.laps.filter((l) => l.complete && l.valid);
  const clear = timed.filter((l) => l.traffic.key === 'clear'), towLaps = timed.filter((l) => l.traffic.key === 'tow');
  assert.deepStrictEqual(towLaps.map((l) => l.num), [2, 3]);
  assert.strictEqual(clear.length, 4);
  // the tow laps are slower but still within 3% of the best, so the old definition kept them
  const best = Math.min(...timed.map((l) => l.time));
  assert.ok(towLaps.every((l) => l.time > best && l.time <= best * 1.03));
  const snap = STA.learning.snapshot(s, null);
  const ct = clear.map((l) => l.time).sort((a, b) => a - b).filter((x, _, a) => x <= a[0] * 1.03);
  assert.strictEqual(snap.medianLap, U.median(ct));
  assert.strictEqual(snap.lapSpread, U.std(ct));
  assert.notStrictEqual(snap.medianLap, oldTypical(s).medianLap);
  assert.deepStrictEqual([snap.lapBasis, snap.lapsLeft, snap.trafficShare], ['clear', 2, 0.333]);
  // the clean laps of the stint and of the lap-time cost agree
  const idx = (list) => list.map((x) => x.idx).sort((a, b) => a - b);
  assert.deepStrictEqual(idx(STA.cost.cleanLaps(s)), idx(clear));
  assert.deepStrictEqual(idx(STA.stint.cleanLaps(s, STA.stint.conditions(s))), idx(clear));
});

test('handling.pickLaps keeps laps in traffic: the findings are measured on the same laps as before', async () => {
  const { s } = await slowTow();
  // the old choice: the fastest six timed laps within 3% of the best
  const timed = s.laps.filter((l) => l.complete && l.valid).sort((a, b) => a.time - b.time);
  const old = timed.filter((l) => l.time <= timed[0].time * 1.03).slice(0, 6).map((l) => l.idx);
  assert.deepStrictEqual(STA.handling.pickLaps(s).map((l) => l.idx), old);
  const towIdx = s.laps.filter((l) => l.traffic.key === 'tow').map((l) => l.idx);
  assert.ok(towIdx.every((i) => old.includes(i)), 'the tow laps are among the analysed laps');
  assert.deepStrictEqual(STA.handling.pickLaps(s, towIdx).map((l) => l.idx), towIdx);
  const an = STA.handling.analyse(s);
  assert.deepStrictEqual([an.lapBasis, an.lapsLeft], ['all', 0]);
  assert.strictEqual(STA.handling.analyse(s, towIdx).lapBasis, 'chosen');
});

/* ---------- 9. lapVerdict ---------- */

test('lapVerdict notes traffic only when a run kept every lap and half or more of them were in traffic', () => {
  const run = (o) => Object.assign({ medianLap: 90, bestLap: 89.8, lapSpread: 0.1 }, o);
  const plain = STA.learning.lapVerdict(run(), run({ medianLap: 89.9 }));
  assert.ok(!plain.traffic && !plain.trafficNote);
  const base = STA.learning.lapVerdict(run({ lapBasis: 'clear', trafficShare: 0.6 }), run({ medianLap: 89.9, lapBasis: 'all', trafficShare: 0.4 }));
  assert.ok(!base.traffic && !base.trafficNote);
  const after = STA.learning.lapVerdict(run({ lapBasis: 'all', trafficShare: 0 }), run({ medianLap: 89.9, lapBasis: 'all', trafficShare: 0.5 }));
  assert.strictEqual(after.traffic, true); assert.strictEqual(after.noisy, true);
  assert.strictEqual(after.trafficNote, 'Most laps of this run were driven in traffic, so the lap times say less about the setup.');
  // the numbers are not touched
  assert.strictEqual(after.rel, plain.rel); assert.strictEqual(after.word, plain.word); assert.strictEqual(after.noise, plain.noise);
  const before = STA.learning.lapVerdict(run({ lapBasis: 'all', trafficShare: 1 }), run({ lapBasis: 'clear', trafficShare: 0.2 }));
  assert.match(before.trafficNote, /^Most laps of the run before were/);
  const both = STA.learning.lapVerdict(run({ lapBasis: 'all', trafficShare: 0.7 }), run({ lapBasis: 'all', trafficShare: 0.5 }));
  assert.match(both.trafficNote, /^Most laps of both runs were/);
});

/* ---------- 11. summaries ---------- */

test('summaryOf carries the counts', async () => {
  const { s } = await slowTow();
  const sum = STA.session.summaryOf(s);
  assert.deepStrictEqual(sum.traffic, { known: true, timed: 6, clear: 4, tow: 2, following: 0, some: 0, alone: false });
  assert.notStrictEqual(sum.traffic, s.meta.traffic);
});
