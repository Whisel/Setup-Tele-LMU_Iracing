/* The three-run plan (plan.js): series of runs, the quickest run, the package carried from other tracks, and where a
   run stands in the plan. Each test names the rule it pins. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

const P = STA.plan, H = 3600 * 1000, T0 = 1767225600000;
const CAR = 'Test Kart', SIM = 'iracing';

/* A small setup with the settings the tests move. Ride heights and toe in mm, the bar in mm, brake bias in %. */
let nSetup = 0;
function setup(v) {
  const x = Object.assign({ rhF: 56, rhR: 56, arbR: 10, toeF: -1, bb: 56 }, v);
  const mm = (n) => n.toFixed(1) + ' mm';
  return { id: 'su-' + (++nSetup), params: [
    { id: 'chassis/front/rideheight', role: 'rideHeight', axle: 'front', raw: mm(x.rhF), num: x.rhF, unit: 'mm' },
    { id: 'chassis/front/toe', role: 'toe', axle: 'front', raw: mm(x.toeF), num: x.toeF, unit: 'mm' },
    { id: 'chassis/rear/rideheight', role: 'rideHeight', axle: 'rear', raw: mm(x.rhR), num: x.rhR, unit: 'mm' },
    { id: 'chassis/rear/arb', role: 'arb', axle: 'rear', raw: x.arbR + ' mm', num: x.arbR, unit: 'mm' },
    { id: 'brakes/bias', role: 'brakeBias', axle: null, raw: x.bb.toFixed(1) + '%', num: x.bb, unit: '%' },
  ] };
}
let nRun = 0;
const rec = (track, hours, su, median, over) => Object.assign({ id: 'run-' + (++nRun), sim: SIM, car: CAR, track, recordedAt: T0 + hours * H,
  bestLap: median - 0.2, medianLap: median, lapSpread: 0.1, setupId: su.id, weather: { category: 'dry' }, findings: [], metrics: {}, habits: [] }, over);
const sessionOf = (r, su) => ({ id: r.id, setup: su, bestLap: { time: r.bestLap }, trackName: r.track, meta: { sim: SIM, car: CAR, recordedAt: r.recordedAt, weather: r.weather } });

/* Three runs at a track from hour h, the last (quickest) on setup `end`. */
function visit(track, h, end, base) {
  const b = base || setup();
  return { setups: [b, end], runs: [rec(track, h, b, 60), rec(track, h + 0.2, b, 59.8), rec(track, h + 0.4, end, 59.5)] };
}
function library(visits) {
  return { summaries: visits.flatMap((v) => v.runs), setups: visits.flatMap((v) => v.setups) };
}
/* This session: run 1 at a new track, on the base setup. */
function here(lib, h) {
  const su = setup(), r = rec('New Track', h, su, 61);
  lib.summaries.push(r); lib.setups.push(su);
  return sessionOf(r, su);
}
const item = (p, role, axle) => p.items.find((x) => x.role === role && (x.axle || null) === (axle || null));

/* ---- series ---- */
test('series: two runs at a track more than 3 hours apart start a new series (GAP_H)', () => {
  const su = setup(), q = { sim: SIM, car: CAR };
  const s = P.series([rec('A', 0, su, 60), rec('A', 2.9, su, 60), rec('A', 6, su, 60), rec('B', 1, su, 60)], q);
  assert.deepStrictEqual(s.map((x) => [x.track, x.runs.length]), [['A', 2], ['B', 1], ['A', 1]]);
});
test('series: only runs with a best lap, a typical lap and a setup, of this car', () => {
  const su = setup(), q = { sim: SIM, car: CAR };
  const s = P.series([rec('A', 0, su, 60), rec('A', 0.1, su, 60, { medianLap: null }), rec('A', 0.2, su, 60, { setupId: null }), rec('A', 0.3, su, 60, { car: 'Other' })], q);
  assert.strictEqual(s[0].runs.length, 1);
});

test('series: a run of another sim is left out (the sim filter)', () => {
  const su = setup(), s = P.series([rec('A', 0, su, 60), rec('A', 0.1, su, 60, { sim: 'lmu' })], { sim: SIM, car: CAR });
  assert.deepStrictEqual(s.map((x) => x.runs.length), [1]);
});
test('series: a run with no best lap is left out (the best-lap filter)', () => {
  const su = setup(), s = P.series([rec('A', 0, su, 60), rec('A', 0.1, su, 60, { bestLap: null })], { sim: SIM, car: CAR });
  assert.deepStrictEqual(s.map((x) => x.runs.length), [1]);
});
test('series: two spellings of one track (library.sameTrack) are one series', () => {
  const su = setup(), s = P.series([rec('Spa-Francorchamps', 0, su, 60), rec('spa francorchamps', 0.5, su, 60)], { sim: SIM, car: CAR });
  assert.strictEqual(s.length, 1);
  assert.strictEqual(s[0].runs.length, 2);
  assert.strictEqual(s[0].track, 'Spa-Francorchamps'); // named by its first spelling
});
test('series: runs at a track are sorted by time, however the library lists them', () => {
  const su = setup(), a = rec('A', 2, su, 60), b = rec('A', 0, su, 60), c = rec('A', 1, su, 60);
  const s = P.series([a, b, c], { sim: SIM, car: CAR });
  assert.deepStrictEqual(s[0].runs, [b, c, a]);
});
test('series: the series come oldest first, whatever order the library lists them', () => {
  const su = setup(), s = P.series([rec('A', 5, su, 60), rec('B', 0, su, 60), rec('C', 2, su, 60)], { sim: SIM, car: CAR });
  assert.deepStrictEqual(s.map((x) => x.track), ['B', 'C', 'A']);
});

/* ---- quickest ---- */
test('quickest: a run with fewer than three laps near its best (no lapSpread) counts like any other', () => {
  const su = setup(), a = rec('A', 0, su, 59, { lapSpread: null }), b = rec('A', 1, su, 59.5), c = rec('A', 2, su, 60);
  assert.strictEqual(P.quickest([a, b, c]), a);
});
test('quickest: when no run has a lapSpread, the lowest typical lap of all', () => {
  const su = setup(), a = rec('A', 0, su, 60, { lapSpread: null }), b = rec('A', 1, su, 59, { lapSpread: null });
  assert.strictEqual(P.quickest([a, b]), b);
});
test('quickest: chosen by the typical lap, not the best lap', () => {
  const su = setup(), a = rec('A', 0, su, 59.5, { bestLap: 58 }), b = rec('A', 1, su, 59, { bestLap: 58.9 });
  assert.strictEqual(P.quickest([a, b]), b);
});

/* ---- settled: the package ---- */
const three = () => [visit('A', 0, setup({ rhF: 53, arbR: 0, bb: 57 })), visit('B', 10, setup({ rhF: 52, arbR: 5, bb: 57.5 })), visit('C', 20, setup({ rhF: 51, arbR: 0, bb: 58 }))];

test('settled: an item for a setting moved the same way at every one of 3 earlier tracks, with the middle value', () => {
  const lib = library(three()), s = here(lib, 30), p = P.settled(lib.summaries, lib.setups, s);
  assert.strictEqual(p.tracks, 3); assert.strictEqual(p.need, 3);
  const rh = item(p, 'rideHeight', 'front');
  assert.ok(rh);
  assert.deepStrictEqual([rh.dir, rh.from, rh.to], ['-', '56.0 mm', '52.0 mm']); // 53, 52, 51: the middle one, not the first
  assert.deepStrictEqual(rh.tracks.map((t) => t.track + ' ' + t.to), ['A 53.0 mm', 'B 52.0 mm', 'C 51.0 mm']);
  assert.strictEqual(item(p, 'arb', 'rear').to, '0 mm');
  assert.deepStrictEqual(p.items.map((x) => x.role + '|' + x.axle), ['rideHeight|front', 'arb|rear']); // setup order
});
test('settled: a track role (brake bias) is never carried, even when every track moved it the same way', () => {
  const lib = library(three()), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.strictEqual(item(p, 'brakeBias'), undefined);
});
test('settled: a setting moved at only some of the earlier tracks gives no item (every series)', () => {
  const v = three(); v[1] = visit('B', 10, setup({ rhF: 52, arbR: 10, bb: 57.5 })); // bar not moved at B
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.strictEqual(item(p, 'arb', 'rear'), undefined);
  assert.ok(item(p, 'rideHeight', 'front'));
});
test('settled: a setting moved different ways at the earlier tracks gives no item (one direction)', () => {
  const v = three(); v[2] = visit('C', 20, setup({ rhF: 58, arbR: 0, bb: 58 })); // front higher at C
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined);
  assert.ok(item(p, 'arb', 'rear'));
});
test('settled: fewer than 3 earlier series give no items, and say how many there are', () => {
  const lib = library(three().slice(0, 2)), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.deepStrictEqual([p.tracks, p.need, p.items.length], [2, 3, 0]);
});
test('settled: an earlier series needs 3 or more runs (MIN_RUNS)', () => {
  const v = three(); v[0].runs.splice(1, 1);
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.deepStrictEqual([p.tracks, p.items.length], [2, 0]);
});
test('settled: with an even count, of the two middle values the one nearer the current value', () => {
  // Down from 56: 50, 51, 53, 54 -> 53 (nearer 56), not 51.
  const v = [visit('A', 0, setup({ rhF: 50 })), visit('B', 10, setup({ rhF: 54 })), visit('C', 20, setup({ rhF: 51 })), visit('D', 30, setup({ rhF: 53 }))];
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 40));
  assert.strictEqual(item(p, 'rideHeight', 'front').to, '53.0 mm');
  // Up from 40: 50, 51, 53, 54 -> 51 (nearer 40), not 53.
  const base = () => setup({ rhF: 40 });
  const w = [visit('A', 0, setup({ rhF: 50 }), base()), visit('B', 10, setup({ rhF: 54 }), base()), visit('C', 20, setup({ rhF: 51 }), base()), visit('D', 30, setup({ rhF: 53 }), base())];
  const lib2 = library(w), su = base(), r = rec('New Track', 40, su, 61);
  lib2.summaries.push(r); lib2.setups.push(su);
  assert.strictEqual(item(P.settled(lib2.summaries, lib2.setups, sessionOf(r, su)), 'rideHeight', 'front').to, '51.0 mm');
});
test('settled: a series whose quickest run was in weather not comparable with this one is left out', () => {
  const v = three(); v[1].runs[2].weather = { category: 'wet' };
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.deepStrictEqual([p.tracks, p.items.length], [2, 0]);
});
test('settled: an earlier series must end before this series starts', () => {
  const lib = library(three());
  const s = here(lib, 20.3); // during C's runs (hours 20 to 20.4): C has not ended
  const p = P.settled(lib.summaries, lib.setups, s);
  assert.deepStrictEqual([p.tracks, p.items.length], [2, 0]);
});
test('settled: a later run of this series still uses the series start, and compares with its own setup', () => {
  const lib = library(three()), s1 = here(lib, 30), su2 = setup({ rhF: 52 }), r2 = rec('New Track', 30.2, su2, 60.5);
  lib.summaries.push(r2); lib.setups.push(su2);
  const p = P.settled(lib.summaries, lib.setups, sessionOf(r2, su2));
  assert.strictEqual(p.tracks, 3);
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined); // already set
  assert.ok(item(p, 'arb', 'rear'));
  assert.ok(s1);
});


/* ---- rules added after the every-run check on real recordings ---- */
/* Three earlier tracks that all ended with both ride heights at 52 mm and the rear bar at 0, then run 1 and run 2 at a new track. */
function secondRun(change) {
  const lib = library([visit('A', 0, setup({ rhF: 52, rhR: 52, arbR: 0 })), visit('B', 10, setup({ rhF: 52, rhR: 52, arbR: 0 })), visit('C', 20, setup({ rhF: 52, rhR: 52, arbR: 0 }))]);
  const s1 = here(lib, 40), su2 = setup(change), r2 = rec('New Track', 40.2, su2, 60.8);
  lib.summaries.push(r2); lib.setups.push(su2);
  return { lib, s1, s2: sessionOf(r2, su2) };
}
test('settled: a setting moved since run 1 at this track drops out of the package, whichever way it went', () => {
  const up = secondRun({ rhF: 58 }), p = P.settled(up.lib.summaries, up.lib.setups, up.s2);
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined); // raised at this track: not pulled back down
  assert.deepStrictEqual([item(p, 'rideHeight', 'rear').to, item(p, 'arb', 'rear').to], ['52.0 mm', '0 mm']);
  const part = secondRun({ rhF: 54 }), q = P.settled(part.lib.summaries, part.lib.setups, part.s2);
  assert.strictEqual(item(q, 'rideHeight', 'front'), undefined); // moved part of the way: the driver's value stands
});
test('settled: on run 1 nothing has been moved, so every agreed setting is in the package', () => {
  const t = secondRun({}), p = P.settled(t.lib.summaries, t.lib.setups, t.s1);
  assert.deepStrictEqual(p.items.map((x) => x.role + '|' + x.axle), ['rideHeight|front', 'rideHeight|rear', 'arb|rear']);
});
test('settled: a setting already at the carried value on a later run has no item', () => {
  // Run 2 has the rear bar where the package would put it. changesBetween(run 1, run 2) lists it as moved, so it is out;
  // and the other two are still offered from the value they have now.
  const t = secondRun({ arbR: 0 }), p = P.settled(t.lib.summaries, t.lib.setups, t.s2);
  assert.strictEqual(item(p, 'arb', 'rear'), undefined);
  assert.deepStrictEqual([item(p, 'rideHeight', 'front').from, item(p, 'rideHeight', 'front').to], ['56.0 mm', '52.0 mm']);
});

/* ---- settled: the guards ---- */
/* The text of one setting changed to something with no number in it (the value is kept as it was, so a change is still seen). */
function rawOf(su, id, raw) { su.params.find((p) => p.id === id).raw = raw; return su; }
const RHF = 'chassis/front/rideheight';

test('settled: nothing without a setup on the session, not even the count of earlier tracks', () => {
  const lib = library(three()), s = here(lib, 30), p = P.settled(lib.summaries, lib.setups, Object.assign({}, s, { setup: null }));
  assert.deepStrictEqual([p.tracks, p.items.length], [0, 0]);
});
test('settled: nothing when this session\'s record is not in the library', () => {
  const lib = library(three()), su = setup(), r = rec('New Track', 30, su, 61); // never pushed into the library
  const p = P.settled(lib.summaries, lib.setups, sessionOf(r, su));
  assert.deepStrictEqual([p.tracks, p.items.length], [0, 0]);
});
test('settled: an earlier visit whose quickest run\'s setup is not in the library is not counted', () => {
  const v = three(), lib = library(v);
  lib.setups = lib.setups.filter((s) => s.id !== v[1].runs[2].setupId); // B's quickest setup is gone
  const p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.deepStrictEqual([p.tracks, p.items.length], [2, 0]);
});
test('settled: no item when the current value has no number', () => {
  const v = three(); rawOf(v[0].setups[0], RHF, 'standard'); // the base setup every visit starts from; run 1 here has its own
  const lib = library(v), su = rawOf(setup(), RHF, 'standard'), r = rec('New Track', 30, su, 61);
  lib.summaries.push(r); lib.setups.push(su);
  const p = P.settled(lib.summaries, lib.setups, sessionOf(r, su));
  assert.strictEqual(p.tracks, 3);
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined);
  assert.ok(item(p, 'arb', 'rear')); // the others are unaffected
});
test('settled: no item when an earlier track\'s value has no number', () => {
  const v = three(); rawOf(v[1].setups[1], RHF, 'low'); // B ended with a front ride height that reads as text
  const lib = library(v), p = P.settled(lib.summaries, lib.setups, here(lib, 30));
  assert.strictEqual(p.tracks, 3);
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined);
  assert.ok(item(p, 'arb', 'rear'));
});
test('settled: a setting tried at run 2 and put back at run 3 stays out of the package at run 3', () => {
  const lib = library([visit('A', 0, setup({ rhF: 52, rhR: 52 })), visit('B', 10, setup({ rhF: 52, rhR: 52 })), visit('C', 20, setup({ rhF: 52, rhR: 52 }))]);
  const s1 = here(lib, 40), su2 = setup({ rhF: 58 }), r2 = rec('New Track', 40.2, su2, 60.8), su3 = setup(), r3 = rec('New Track', 40.4, su3, 60.5);
  lib.summaries.push(r2, r3); lib.setups.push(su2, su3); // run 3 is back on run 1's values
  const p = P.settled(lib.summaries, lib.setups, sessionOf(r3, su3));
  assert.strictEqual(p.tracks, 3);
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined);
  assert.ok(item(p, 'rideHeight', 'rear')); // never moved here: still offered
  assert.ok(s1);
});

test('settled: the setup the session has now counts as run 3\'s, not the one stored in its record', () => {
  const lib = library([visit('A', 0, setup({ rhF: 52, rhR: 52 })), visit('B', 10, setup({ rhF: 52, rhR: 52 })), visit('C', 20, setup({ rhF: 52, rhR: 52 }))]);
  here(lib, 40);
  const stored = setup(), r2 = rec('New Track', 40.2, stored, 60.8), edited = setup({ rhF: 58 }); // the record has run 1's values; the car has since been changed
  lib.summaries.push(r2); lib.setups.push(stored);
  const p = P.settled(lib.summaries, lib.setups, sessionOf(r2, edited));
  assert.strictEqual(item(p, 'rideHeight', 'front'), undefined);
  assert.ok(item(p, 'rideHeight', 'rear'));
});

/* ---- state ---- */
function track(medians, over) {
  const sus = medians.map((m, i) => setup({ rhF: 56 - i })), runs = medians.map((m, i) => rec('W', i * 0.2, sus[i], m, (over || [])[i]));
  return { summaries: runs, setups: sus, at: (i) => sessionOf(runs[i], sus[i]), runs };
}
const stateAt = (t, i) => P.state(t.summaries, t.setups, t.at(i));

test('state: run 1 has its number, the goal, itself as the first run, and no gain or quickest yet', () => {
  const t = track([60, 59.5, 59.6]), st = stateAt(t, 0);
  assert.deepStrictEqual([st.n, st.of, st.goal, st.gained, st.quick], [1, 3, 3, null, null]);
  assert.deepStrictEqual([st.runs, st.first], [[t.runs[0]], t.runs[0]]);
  assert.deepStrictEqual(Object.keys(st).sort(), ['first', 'gained', 'goal', 'n', 'of', 'quick', 'runs', 'thin']);
});
test('state: when this run is the quickest, quick says so, has no lap verdict, and the gain is from run 1', () => {
  const t = track([60, 59.5]), st = stateAt(t, 1);
  assert.strictEqual(st.n, 2);
  assert.strictEqual(+st.gained.toFixed(3), 0.5);
  assert.deepStrictEqual([st.quick.run, st.quick.record, st.quick.isThis, st.quick.lap], [2, t.runs[1], true, null]);
});
test('state: the gain is taken to the quickest run that quick names, the lowest typical lap of the visit', () => {
  // Run 2 has the lowest typical lap, from a run with no lapSpread: it is still the one named, and the gain goes to it.
  const t = track([60, 59, 59.5], [null, { lapSpread: null }]), st = stateAt(t, 2);
  assert.deepStrictEqual([st.quick.run, st.quick.isThis, st.quick.record.lapSpread], [2, false, null]);
  assert.strictEqual(+st.gained.toFixed(3), 1); // 60 - 59
});
test('state: no gain when run 1 is still the quickest', () => {
  const t = track([60, 60.5]), st = stateAt(t, 1);
  assert.deepStrictEqual([st.quick.run, st.quick.isThis, st.gained], [1, false, 0]);
});
test('state: thin when run 1 had fewer than three laps near its best', () => {
  const t = track([60, 59.5], [{ lapSpread: null }]);
  assert.strictEqual(stateAt(t, 1).thin, true);
  const u = track([60, 59.5]);
  assert.strictEqual(stateAt(u, 1).thin, false);
});
test('state: quick.isThis is false when an earlier run is the quickest, and quick names that run', () => {
  const t = track([60, 59, 59.6]), st = stateAt(t, 2);
  assert.deepStrictEqual([st.quick.run, st.quick.record, st.quick.isThis], [2, t.runs[1], false]);
  assert.strictEqual(+st.gained.toFixed(3), 1); // 60 - 59, to the quickest run, not to this one
});
test('state: quick.lap is the verdict of the quickest run against this run: slower by more than the scatter', () => {
  const t = track([60, 59, 59.6]), st = stateAt(t, 2), lap = st.quick.lap;
  assert.strictEqual(lap.word, 'slower');
  assert.deepStrictEqual([lap.before, lap.after], [59, 59.6]); // the quickest run first, this run second
  assert.ok(lap.noise > 0);
});
test('state: quick.lap says "same" for a run inside the scatter of the quickest', () => {
  const t = track([60, 59.5, 59.52]), st = stateAt(t, 2);
  assert.strictEqual(st.quick.run, 2);
  assert.strictEqual(st.quick.lap.word, 'same');
});
test('state: runs in weather not comparable with this one are not counted, nor can they be the quickest', () => {
  const t = track([60, 58, 60.5], [null, { weather: { category: 'wet' } }]), st = stateAt(t, 2);
  assert.deepStrictEqual([st.n, st.runs.map((r) => r.id)], [2, [t.runs[0].id, t.runs[2].id]]);
  assert.deepStrictEqual([st.quick.run, st.quick.record, st.gained], [1, t.runs[0], 0]);
});
test('state: null without a setup or a timed lap', () => {
  const t = track([60, 59.5]), s = t.at(1);
  assert.strictEqual(P.state(t.summaries, t.setups, Object.assign({}, s, { setup: null })), null);
  assert.strictEqual(P.state(t.summaries, t.setups, Object.assign({}, s, { bestLap: null })), null);
  assert.strictEqual(P.state(t.summaries, t.setups, null), null);
});
test('state: null when the session\'s record is not in the library', () => {
  const t = track([60, 59.5]), su = setup(), r = rec('W', 5, su, 60);
  assert.strictEqual(P.state(t.summaries, t.setups, sessionOf(r, su)), null);
});
