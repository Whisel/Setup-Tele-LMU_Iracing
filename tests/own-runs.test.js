/* Behaviours of the "own runs" record: lap comparison since a setting began to move, the driver's trail, the lap
   record's level, and a few reading details. Written against frozen source. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt, SETUP_YAML } = require('./helpers/make-ibt.js');

const AD = STA.advisor, L = STA.learning;
const setupFor = (edit, tree) => STA.setup.fromIracing(tree || STA.yaml.parse((edit || ((y) => y))(SETUP_YAML)).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
const base = () => setupFor();
const arb = (v) => setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: ' + v));

/* ---- 1. lapSince ---- */
const sum = (median, best, fuelAvg) => ({ medianLap: median, bestLap: best, fuelAvg });

// The floor with no scatter recorded is 0.3% of the lap: the same test judge() uses (review, 16 December).
test('lapSince: typical lap 0.5% quicker and best lap quicker is faster', () => {
  assert.strictEqual(L.lapSince(sum(100, 99), sum(99.5, 98.5)).faster, true);
});
test('lapSince: a gain inside the scatter of the two runs is not faster', () => {
  assert.strictEqual(L.lapSince(sum(100, 99), sum(99.8, 98.5)).faster, false);
  assert.strictEqual(L.lapSince(Object.assign(sum(100, 99), { lapSpread: 0.8 }), Object.assign(sum(99.5, 98.5), { lapSpread: 0.8 })).faster, false);
});
test('lapSince: typical lap 0.5% quicker but best lap 0.5% slower is not faster', () => {
  assert.strictEqual(L.lapSince(sum(100, 99), sum(99.5, 99.495)).faster, false);
});
test('lapSince: typical lap 0.5% slower and best lap slower is slower', () => {
  const r = L.lapSince(sum(100, 99), sum(100.5, 99.5));
  assert.strictEqual(r.slower, true);
  assert.strictEqual(r.faster, false);
});
test('lapSince: 20 L lighter and 0.5% quicker is explained by the fuel', () => {
  assert.strictEqual(L.lapSince(sum(100, 99, 50), sum(99.5, 98.5, 30)).faster, false);
});
test('lapSince: 20 L heavier and 0.5% quicker is faster, and secs is what the stopwatch shows', () => {
  const r = L.lapSince(sum(100, 99, 30), sum(99.5, 98.5, 50));
  assert.strictEqual(r.faster, true);
  assert.strictEqual(+r.secs.toFixed(3), -0.5);
});
test('lapSince: a missing summary gives null', () => {
  assert.strictEqual(L.lapSince(null, sum(100, 99)), null);
  assert.strictEqual(L.lapSince(sum(100, 99), undefined), null);
});

/* ---- run builders (as in lap-evidence.test.js) ---- */
let n = 0;
const run = (setup, pace, over) => Object.assign({ id: 'own-' + (++n), sim: 'iracing', car: 'Test GT3', track: 'Test Ring', recordedAt: 1767225600000 + n * 3600000, bestLap: pace, medianLap: pace, lapSpread: 0.1, setupId: setup.id, findings: [], metrics: {}, habits: [] }, over);
const q = { sim: 'iracing', car: 'Test GT3' };

/* ---- 2. trail ---- */
test('trail: each entry carries lapSince(run before the setting moved, current session)', () => {
  const a = arb(3), b = arb(2), c = arb(1);
  const r1 = run(a, 90), r2 = run(b, 89.8), r3 = run(c, 89.5);
  const session = { id: r3.id, setup: c, meta: { sim: 'iracing', car: 'Test GT3' }, trackName: 'Test Ring' };
  const e = L.trail([r1, r2, r3], [a, b, c], session).get('arb|front');
  assert.ok(e);
  assert.deepStrictEqual([e.dir, e.n, e.then.id], ['-', 2, r1.id]);
  assert.deepStrictEqual(e.lap, L.lapSince(r1, r3));
  assert.strictEqual(e.lap.faster, true);
});

/* ---- 3-6. advise with opts.trail ---- */
const usMidLow = { id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners', severity: 0.7, confidence: 'medium' };
const advise = (opts, finding) => AD.advise({ findings: [finding || usMidLow] }, base(), opts);
const first = advise().suggestions[0], opposite = first.dir === '+' ? '-' : '+';
const trailOf = (dir, faster) => new Map([[first.role + '|' + (first.axle || ''), { role: first.role, axle: first.axle, dir, n: 2, from: 'a', to: 'b', lap: { faster, secs: -0.3, median: -0.006, best: -0.004 } }]]);
const heldItems = (adv) => adv.held.flatMap((h) => h.items);

test('trail against the suggestion with faster laps: held with streak', () => {
  const adv = advise({ trail: trailOf(opposite, true) });
  assert.ok(!adv.suggestions.some((s) => s.blockKey === first.blockKey));
  const item = heldItems(adv).find((i) => i.title === first.title);
  assert.ok(item, JSON.stringify(adv.held));
  assert.strictEqual(item.streak, true);
  assert.match(item.why, /you moved this the other way/);
});
test('trail against the suggestion with laps not faster: offered, no lapAgainst', () => {
  const s = advise({ trail: trailOf(opposite, false) }).suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s);
  assert.ok(!s.lapAgainst);
});
test('trail against a finding measured to cost time: offered with lapAgainst', () => {
  const costs = Object.assign({}, usMidLow, { cost: { verdict: 'costs' } });
  const s = advise({ trail: trailOf(opposite, true) }, costs).suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s, 'not held');
  assert.match(s.lapAgainst, /you moved this the other way/);
  assert.strictEqual(s.primary, false, 'a change the lap record leans against is not a first choice');
  assert.strictEqual(s.lapLast, true, 'and is listed with the changes that have not worked on this car');
});
test('trail in the same direction as the suggestion: offered, no lapAgainst', () => {
  const s = advise({ trail: trailOf(first.dir, true) }).suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s);
  assert.ok(!s.lapAgainst);
});

/* ---- 7. knowledge level ---- */
const evidenceFor = (third) => {
  const a = arb(3), b = arb(2);
  return L.knowledge([run(a, 90.0), run(a, 90.6), run(b, third)], [a, b], q).lapEvidence.get('arb|front|-');
};
test('lapEvidence: quicker than the previous run but not than the best earlier run counts same', () => {
  const e = evidenceFor(90.1);
  assert.ok(e);
  assert.deepStrictEqual([e.faster, e.slower, e.same], [0, 0, 1]);
});
test('lapEvidence: quicker than every earlier run counts faster', () => {
  const e = evidenceFor(89.5);
  assert.deepStrictEqual([e.faster, e.slower, e.same], [1, 0, 0]);
});

/* ---- 8. changesBetween ride height ---- */
test('changesBetween: front ride height 55.9 to 55.6 mm is not a change; to 55.0 mm is', () => {
  const rh = (v) => setupFor((y) => y.replace(/RideHeight: 55\.0 mm/g, 'RideHeight: ' + v + ' mm'));
  assert.deepStrictEqual(L.changesBetween(rh('55.9'), rh('55.6')).filter((c) => c.role === 'rideHeight'), []);
  const c = L.changesBetween(rh('55.9'), rh('55.0')).filter((x) => x.role === 'rideHeight');
  assert.strictEqual(c.length, 1);
  assert.strictEqual(c[0].dir, '-');
});

/* ---- 9. gear role has no axle ---- */
test('setup: a gear stack under a rear section has role gear and no axle', () => {
  const su = setupFor(null, { Chassis: { Rear: { GearStack: 'Standard' } } });
  const p = su.params.find((x) => /gearstack/i.test(x.id));
  assert.ok(p);
  assert.strictEqual(p.role, 'gear');
  assert.strictEqual(p.axle, null);
});

/* ---- 10. gearing band from the sim's shift lights ---- */
const HZ = 10;
function glap(topRpm) {
  const rpm = [], gear = [], throttle = [], brake = [], speed = [];
  const put = (g, r, th, br, v) => { gear.push(g); rpm.push(r); throttle.push(th); brake.push(br); speed.push(v); };
  for (let g = 1; g <= 5; g++) for (let i = 0; i < 5 * HZ; i++) put(g, 4000 + 3000 * (i / (5 * HZ - 1)), 1, 0, 10 + g * 8 + i * 0.1);
  const run = 10 * HZ;
  for (let i = 0; i < run; i++) put(6, 3500 + (topRpm - 3500) * (i / (run - 1)), 1, 0, 60 + i * 0.2);
  for (let i = 0; i < 3 * HZ; i++) put(2, 5000, 0, 1, 70 - i);
  const m = gear.length;
  return { n: m, step: 1, t: Array.from({ length: m }, (_, i) => i / HZ), speed, rpm, gear, throttle, brake };
}
const gsess = (shiftRpm) => ({ meta: { maxRpm: 7400, gears: 6, shiftRpm }, corners: [], setup: STA.setup.fromIracing({ Chassis: { Gearing: { FinalDrive: '3.50', GearStack: 'Short' } } }, { car: 'T', track: 'T', name: 'n' }) });
test('gearing: the sim shift light at 6000 rpm puts top gear at 6000 rpm in the power band', () => {
  const out = STA.gearing.analyse(gsess(6000), [glap(6000), glap(6000)], 'the fastest laps');
  assert.ok(!out.findings.some((f) => f.id === 'gear-long'));
  assert.strictEqual(out.verdict, 'ok');
});
test('gearing: without a sim shift light the same laps are geared too long', () => {
  const out = STA.gearing.analyse(gsess(undefined), [glap(6000), glap(6000)], 'the fastest laps');
  assert.ok(out.findings.some((f) => f.id === 'gear-long'));
});

/* ---- 11. wheel locking ---- */
const lockAnalysis = async (wheels, latG) => {
  const session = STA.session.fromIbt(await STA.ibt.read(makeIbt(sim.drive({ laps: 4, grips: [1, 1, 1, 1] })), { want: STA.session.IBT_WANT }), { name: 'run.ibt' });
  const real = STA.session.lapGrid;
  STA.session.lapGrid = function () {
    const g = real.apply(this, arguments);
    const f = (x) => new Float64Array(g.n).fill(x);
    g.brake = f(1); g.latG = f(latG);
    g.speed = f(40);
    g.wheelSpeed = wheels.map((r) => f(40 * r));
    return g;
  };
  try { return STA.handling.analyse(session); } finally { STA.session.lapGrid = real; }
};
test('wheel locking: one slow rear wheel while turning is the inside wheel, not rear-lock', async () => {
  const an = await lockAnalysis([1, 1, 0.8, 1], 0.8);
  assert.ok(!an.findings.some((f) => f.id === 'rear-lock'), JSON.stringify(an.findings.map((f) => f.id)));
  assert.ok(an.notes.some((t) => /inside rear wheel/.test(t)), JSON.stringify(an.notes));
});
test('wheel locking: both rear wheels slow raises rear-lock', async () => {
  const an = await lockAnalysis([1, 1, 0.8, 0.8], 0.8);
  assert.ok(an.findings.some((f) => f.id === 'rear-lock'), JSON.stringify(an.findings.map((f) => f.id)));
});

/* ---- 12. UTF-8 session text ---- */
test('ibt: a UTF-8 degree sign in the setup text is read as the degree sign', async () => {
  // the helper writes the text as latin1, so "Â°" is written as the two bytes C2 B0
  const yaml = SETUP_YAML.replace('Camber: -3.4 deg', 'Camber: -1.6Â°');
  const ibt = await STA.ibt.read(makeIbt(sim.drive({ laps: 2, grips: [1, 1, 1, 1] }), { setupYaml: yaml }), { headerOnly: true });
  assert.match(ibt.sessionInfoText, /Camber: -1\.6°/);
  assert.ok(!/Â/.test(ibt.sessionInfoText));
});

/* ---- found on the owner's other cars (Super Formula, Super Formula Lights, GT3), 16 December 2026 ---- */

test('setup: a spring gap and a torsion-bar preload are not the spring', () => {
  const role = (id) => STA.setup.classify({ id, label: STA.setup.sentence(id.split('/').pop()), raw: '4.4 mm', adjustable: true }).role;
  for (const id of ['chassis/rear/rdspringgap', 'chassis/front/heavespringgap', 'chassis/leftfront/torsionbarpreload']) assert.strictEqual(role(id), 'perch', id);
  assert.strictEqual(role('chassis/leftfront/springrate'), 'spring');
  assert.strictEqual(role('chassis/leftfront/torsionbarod'), 'spring');
});

test('changesBetween: a camber that moves a hundredth of a degree was not set by the driver', () => {
  const cam = (v) => setupFor((y) => y.replace(/Camber: -3\.4 deg/g, 'Camber: ' + v + ' deg'));
  assert.deepStrictEqual(L.changesBetween(cam('-2.80'), cam('-2.79')).filter((c) => c.role === 'camber'), []);
  assert.strictEqual(L.changesBetween(cam('-2.8'), cam('-2.6')).filter((c) => c.role === 'camber').length >= 1, true);
});

test('lapEvidence: a setting changed in the same run whose direction cannot be read still shares the credit', () => {
  // the front bar goes from 3 to 2 (judged) and the gear stack from Short to an unreadable value (changed, not judged)
  const tree = (bar, stack) => { const t = STA.yaml.parse(SETUP_YAML.replace('ArbBlades: 3', 'ArbBlades: ' + bar)).CarSetup; t.Chassis.Rear = Object.assign({}, t.Chassis.Rear, { GearStack: stack }); return t; };
  const a = setupFor(null, tree(3, 'B')), b = setupFor(null, tree(2, 'C'));
  assert.deepStrictEqual(L.changesBetween(a, b).map((c) => c.role), ['arb']);
  const e = L.knowledge([run(a, 90.2), run(b, 89.5)], [a, b], q).lapEvidence.get('arb|front|-');
  assert.strictEqual(e.faster, 0.5);
  assert.strictEqual(e.trials[0].shared, 1);
});

test('trail: the hold is on this run against the run before the move; a slow run lifts it', () => {
  const a = arb(3), b = arb(2);
  const r1 = run(a, 90), r2 = run(b, 89.5), r3 = run(b, 90.4);
  const at = (r) => ({ id: r.id, setup: b, meta: { sim: 'iracing', car: 'Test GT3' }, trackName: 'Test Ring' });
  assert.strictEqual(L.trail([r1, r2], [a, b], at(r2)).get('arb|front').lap.faster, true);
  const e = L.trail([r1, r2, r3], [a, b], at(r3)).get('arb|front');
  assert.deepStrictEqual(e.lap, L.lapSince(r1, r3));
  assert.strictEqual(e.lap.faster, false);
});

test('trail: the run in which the step was made is kept apart (own), and a slower one stops the hold', () => {
  // the bar step made things slower; two runs later the laps are quick for another reason
  const a = arb(3), b = arb(2), c = setupFor((y) => y.replace('ArbBlades: 3', 'ArbBlades: 2').replace('BrakePressureBias: 54.0%', 'BrakePressureBias: 55.0%'));
  const r1 = run(a, 90), r2 = run(b, 90.6), r3 = run(c, 89.2);
  const e = L.trail([r1, r2, r3], [a, b, c], { id: r3.id, setup: c, meta: { sim: 'iracing', car: 'Test GT3' }, trackName: 'Test Ring' }).get('arb|front');
  assert.strictEqual(e.lap.faster, true);
  assert.strictEqual(e.own.slower, true);
  assert.strictEqual(AD.againstStreak(new Map([['arb|front', e]]), 'arb|front', '+'), null);
});

test('a move with laps quicker only inside the scatter is said beside the suggestion, not held', () => {
  const inside = new Map([[first.role + '|' + (first.axle || ''), { role: first.role, axle: first.axle, dir: opposite, n: 1, from: 'a', to: 'b', lap: { faster: false, inside: true, secs: -0.18 } }]]);
  const adv = advise({ trail: inside });
  const s0 = adv.suggestions.find((x) => x.blockKey === first.blockKey);
  assert.ok(s0 && s0.lapInside === true);
  assert.match(s0.lapAgainst, /0\.18 s quicker, which is inside the scatter/);
  assert.ok(!heldItems(adv).some((i) => i.streak));
});

test('one more step from the lap record is not offered against the driver\'s own direction', () => {
  const key = AD.blockKey('brakeBias', null, '+');
  const ev = new Map([[key, { key, title: AD.titleFor('brakeBias', '+', null), role: 'brakeBias', axle: null, dir: '+', faster: 2, slower: 0, same: 0, net: -0.6, n: 2, trials: [{ word: 'faster', shared: 0 }, { word: 'faster', shared: 0 }] }]]);
  const trail = new Map([['brakeBias|', { role: 'brakeBias', axle: null, dir: '-', n: 1, from: '55%', to: '54%', lap: { faster: true, secs: -0.4 }, own: { slower: false } }]]);
  assert.ok(advise({ lapEvidence: ev }).suggestions.some((x) => x.fromLaps));
  assert.ok(!advise({ lapEvidence: ev, trail }).suggestions.some((x) => x.fromLaps));
});

test('changesBetween: with 12 L of fuel taken out, a ride height 0.9 mm up and a camber 0.1° off are the fuel', () => {
  const edit = (fuel, rh, cam) => (y) => y.replace(/FuelLevel: [\d.]+ L/, 'FuelLevel: ' + fuel + ' L').replace(/RideHeight: 55\.0 mm/g, 'RideHeight: ' + rh + ' mm').replace(/Camber: -3\.4 deg/g, 'Camber: ' + cam + ' deg');
  const full = setupFor(edit('15.0', '55.0', '-3.4')), light = setupFor(edit('3.0', '55.9', '-3.3')), sameFuel = setupFor(edit('15.0', '55.9', '-3.3'));
  assert.ok(STA.setup.byRole(full, 'fuel').length >= 1, 'the helper setup has a fuel level');
  const roles = (c) => c.map((x) => x.role).filter((r) => r === 'rideHeight' || r === 'camber').sort();
  assert.deepStrictEqual(roles(L.changesBetween(full, light)), []);
  assert.deepStrictEqual(Array.from(new Set(roles(L.changesBetween(full, sameFuel)))), ['camber', 'rideHeight']);
});

test('changesBetween: on a pushrod car the ride height counts only when the pushrod or a spring was moved', () => {
  const car = (rh, push) => setupFor(null, { Chassis: { Front: { PushrodOffset: push + ' mm' }, LeftFront: { RideHeight: rh + ' mm' }, RightFront: { RideHeight: rh + ' mm' } } });
  assert.deepStrictEqual(L.changesBetween(car('55.0', '30.0'), car('56.0', '30.0')), []);
  const c = L.changesBetween(car('55.0', '30.0'), car('52.0', '21.0'));
  assert.deepStrictEqual(c.map((x) => [x.role, x.dir]), [['rideHeight', '-']]);
  assert.strictEqual(L.unjudged(car('55.0', '30.0'), car('52.0', '21.0'), c), 0, 'the pushrod is not a second change beside the ride height it moved');
});

test('a record made before the measures changed is not compared finding for finding', () => {
  const a = base(), b = arb(2);
  const lock = { id: 'rear-lock', kind: 'rearLock', title: 'Rear wheels locking', severity: 0.9 };
  const old = Object.assign(run(a, 90), { v: 4, findings: [lock] }), now = Object.assign(run(b, 89.9), { v: L.SNAPSHOT_V, findings: [] });
  const mv = (before) => { const j = L.judge(before, now, a, b); return JSON.stringify(j); };
  assert.ok(!/"text":"gone"/.test(mv(old)), 'not "gone, helped" across the change of definition');
  // and nothing "has appeared" against a run with no record, or an old one
  const f = { id: 'os-entry-low', kind: 'oversteer', phase: 'entry', band: 'low', cause: 'balance', title: 'Corner entry oversteer in slow corners', severity: 0.8, measured: true };
  const trailTo = (then) => new Map([['arb|rear', { role: 'arb', axle: 'rear', dir: '+', n: 1, from: '1', to: '2', then }]]);
  const takeBacks = (then) => AD.advise({ findings: [f] }, base(), { trail: trailTo(then) }).suggestions.filter((x) => x.undo).length;
  assert.strictEqual(takeBacks({ medianLap: null }), 0, 'a run with no timed lap');
  assert.strictEqual(takeBacks({ v: 4, findings: [] }), 0, 'a record from before');
});

test('lapEvidence: slower than one very good run, but no slower than usual, is not a loss', () => {
  const a = arb(3), b = arb(2);
  const three = (last) => L.knowledge([run(a, 90.6), run(a, 90.5), run(a, 89.9), run(b, last)], [a, b], q).lapEvidence.get('arb|front|-');
  assert.deepStrictEqual([three(90.4).slower, three(90.4).same], [0, 1]);
  assert.deepStrictEqual([three(91.5).slower, three(91.5).same], [1, 0]);
});

test('ride height: one spike below zero does not stop a channel being judged; a real low reading is a finding', async () => {
  const session = STA.session.fromIbt(await STA.ibt.read(makeIbt(sim.drive({ laps: 4, grips: [1, 1, 1, 1] })), { want: STA.session.IBT_WANT }), { name: 'run.ibt' });
  const real = STA.session.lapGrid;
  STA.session.lapGrid = function () { const g = real.apply(this, arguments); const f = (x) => new Float64Array(g.n).fill(x); g.rideH = [f(0.03), f(0.03), f(0.002), f(0.002)]; g.rideH[2][5] = -0.014; return g; };
  let an; try { an = STA.handling.analyse(session); } finally { STA.session.lapGrid = real; }
  assert.ok(an.findings.some((f) => f.id === 'bottom-rear'));
});

test('wheel locking: one front wheel slow at 0.5 g is front locking; one rear wheel at 0.5 g is the inside wheel', async () => {
  const front = await lockAnalysis([0.8, 1, 1, 1], 0.5), rear = await lockAnalysis([1, 1, 0.8, 1], 0.5), frontHard = await lockAnalysis([0.8, 1, 1, 1], 1.2);
  assert.ok(front.findings.some((f) => f.id === 'front-lock'));
  assert.ok(!rear.findings.some((f) => f.id === 'rear-lock'));
  assert.ok(!frontHard.findings.some((f) => f.id === 'front-lock') && frontHard.notes.some((t) => /inside front wheel/.test(t)));
});

test('brake bias forward says so when the inside front wheel already stops while turning in', () => {
  const f = { id: 'os-entry-low', kind: 'oversteer', phase: 'entry', band: 'low', cause: 'braking', title: 'Corner entry oversteer in slow corners', severity: 0.8 };
  const s = AD.advise({ findings: [f], wheels: { frontInside: 0.12, rearInside: 0 } }, base()).suggestions.find((x) => x.blockKey === 'brakeBias||+');
  assert.ok(s, 'bias forward is offered for entry oversteer on the brakes');
  assert.match(s.sideEffect, /inside front wheel already slows or stops for 12%/);
});
