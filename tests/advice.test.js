const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt, SETUP_YAML } = require('./helpers/make-ibt.js');

async function session(opts, extra) {
  const run = sim.drive(Object.assign({ laps: 4 }, opts));
  return STA.session.fromIbt(await STA.ibt.read(makeIbt(run, extra), { want: STA.session.IBT_WANT }), { name: 'run.ibt' });
}

test('a car that follows the steering shows no balance finding', async () => {
  const an = STA.handling.analyse(await session({ understeer: 0 }));
  assert.ok(an.balance, 'steering was calibrated');
  assert.deepStrictEqual(an.findings.filter((f) => f.area === 'Balance'), []);
  for (const ph of STA.handling.PHASES) assert.ok(Math.abs(an.balance.matrix[ph].all.idx) < 0.1, ph + ' is near zero');
});

test('extra steering at the limit in slow corners is reported as slow-corner understeer, and nowhere else', async () => {
  const an = STA.handling.analyse(await session({ understeer: 0.6 }));
  const bal = an.findings.filter((f) => f.area === 'Balance');
  assert.ok(bal.length >= 1);
  assert.ok(bal.every((f) => f.kind === 'understeer' && f.band === 'low'), JSON.stringify(bal.map((f) => f.id)));
  assert.ok(bal.some((f) => f.corners.indexOf('C1') >= 0));
  assert.ok(an.balance.matrix.mid.high.idx == null || Math.abs(an.balance.matrix.mid.high.idx) < 0.1, 'the fast corner stays neutral');
});

test('advice turns understeer into changes that exist on this car, with current values and direction', async () => {
  const s = await session({ understeer: 0.6 });
  const an = STA.handling.analyse(s), adv = STA.advisor.advise(an, s.setup);
  assert.ok(adv.suggestions.length >= 1);
  const top = adv.suggestions[0];
  assert.strictEqual(top.rank, 1);
  assert.ok(['arb', 'brakeBias', 'spring', 'slowBump', 'toe', 'camber', 'diffPreload'].indexOf(top.role) >= 0, top.role);
  const arb = adv.suggestions.find((x) => x.role === 'arb' && x.axle === 'front');
  if (arb) { assert.strictEqual(arb.dir, '-'); assert.strictEqual(arb.current, '3'); assert.strictEqual(arb.change.delta, -1); }
  const prop = STA.advisor.proposeSetup(s.setup, adv.suggestions.slice(0, 1));
  assert.notStrictEqual(prop.id, s.setup.id);
  assert.strictEqual(prop.parentId, s.setup.id);
  assert.ok(STA.setup.diff(s.setup, prop).some((r) => r.changed));
});

test('advice never proposes a setting the car does not have, and says so', () => {
  const setup = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'c', track: 't', name: 'n' });
  const findings = [
    { id: 'a', kind: 'oversteer', phase: 'entry', band: 'low', title: 'Entry oversteer', severity: 0.8, confidence: 'medium' },
    { id: 'b', kind: 'frontLock', title: 'Front locking', severity: 0.5, confidence: 'high' },
    { id: 'c', kind: 'camberTooMuch', axle: 'rear', title: 'Rear camber', severity: 0.3, confidence: 'low' },
  ];
  const adv = STA.advisor.advise({ findings }, setup);
  const ids = new Set(setup.params.map((p) => p.id));
  for (const sg of adv.suggestions) for (const id of sg.paramIds) assert.ok(ids.has(id));
  const bias = adv.suggestions.find((x) => x.role === 'brakeBias');
  assert.ok(bias && bias.conflict, 'entry oversteer wants bias forward, front locking wants it rearward: flagged as a conflict');
  assert.strictEqual(adv.suggestions.find((x) => x.role === 'camber').axle, 'rear');
  assert.strictEqual(adv.suggestions.find((x) => x.role === 'camber').change.delta, 0.2, 'less negative camber');
  assert.ok(adv.skipped.some((k) => /Engine braking|Differential lock off power/.test(k.items.join(' '))));
  assert.strictEqual(STA.advisor.advise({ findings }, null).suggestions.length, 0);
});

const setupWith = (edit) => STA.setup.fromIracing(STA.yaml.parse(edit(SETUP_YAML)).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'n' });
// In the test setup the front bar is "ArbBlades: 3" and the rear bar "ArbBlades: 2".
const rearBarDisconnected = (y) => y.replace('ArbBlades: 2', 'ArbBlades: Disconnected');

test('a setting already at the end of its range is recognised from its value', () => {
  const s = setupWith((y) => rearBarDisconnected(y).replace('DiffPreload: 80 Nm', 'DiffPreload: 0 Nm'));
  const rearBar = STA.setup.byRole(s, 'arb', 'rear')[0], frontBar = STA.setup.byRole(s, 'arb', 'front')[0], preload = STA.setup.byRole(s, 'diffPreload')[0];
  assert.strictEqual(STA.setup.limitReason(rearBar, '-'), 'already disconnected');
  assert.strictEqual(STA.setup.limitReason(rearBar, '+'), null, 'a disconnected bar can still be stiffened');
  assert.strictEqual(STA.setup.limitReason(frontBar, '-'), null);
  assert.strictEqual(STA.setup.limitReason(preload, '-'), 'already at 0 Nm');
  const camber = STA.setup.byRole(s, 'camber', 'front')[0];
  assert.strictEqual(STA.setup.limitReason(camber, '-'), null, 'a negative value is not treated as a floor');
});

test('advice never asks to soften a disconnected bar: it gets the same balance change another way', () => {
  const s = setupWith(rearBarDisconnected);
  const findings = [{ id: 'os', kind: 'oversteer', phase: 'mid', band: 'low', title: 'Mid-corner oversteer', severity: 0.8, confidence: 'medium' },
    { id: 'tr', kind: 'traction', phase: 'exit', band: 'low', title: 'Traction-limited exits', severity: 0.6, confidence: 'medium' }];
  const adv = STA.advisor.advise({ findings }, s);
  assert.ok(!adv.suggestions.some((x) => x.role === 'arb' && x.axle === 'rear' && x.dir === '-'), 'no softer-rear-bar suggestion');
  const top = adv.suggestions[0];
  assert.deepStrictEqual([top.role, top.axle, top.dir], ['arb', 'front', '+'], 'stiffening the front bar shifts roll stiffness the same way');
  assert.match(top.insteadOf, /Rear anti-roll bar \(already disconnected\)/);
  assert.ok(adv.skipped.some((k) => k.items.some((i) => /already disconnected/.test(i))));
  // the proposed setup leaves the disconnected bar alone
  const prop = STA.advisor.proposeSetup(s, adv.suggestions);
  assert.strictEqual(STA.setup.byRole(prop, 'arb', 'rear')[0].raw, 'Disconnected');
});

test('a change the driver marks as not possible is dropped and the next route is used', () => {
  const s = setupWith(rearBarDisconnected);
  const findings = [{ id: 'os', kind: 'oversteer', phase: 'mid', band: 'low', title: 'Mid-corner oversteer', severity: 0.8, confidence: 'medium' }];
  const first = STA.advisor.advise({ findings }, s).suggestions[0];
  assert.strictEqual(first.blockKey, 'arb|front|+');
  const adv = STA.advisor.advise({ findings }, s, { blocked: new Set([first.blockKey]) });
  assert.ok(!adv.suggestions.some((x) => x.blockKey === first.blockKey));
  assert.deepStrictEqual([adv.suggestions[0].role, adv.suggestions[0].axle, adv.suggestions[0].dir], ['spring', 'rear', '-'], 'softer rear springs are the next way to add rear grip');
  assert.ok(adv.skipped[0].items.some((i) => /you marked this as not possible/.test(i)));
  // and the remembered list round-trips per car
  STA.library.blocked.clear();
  STA.library.blocked.add('iracing', 'Test GT3', first.blockKey);
  assert.ok(STA.library.blocked.set('iracing', 'test gt3').has('arb|front|+'), 'car names match regardless of case');
  assert.strictEqual(STA.library.blocked.set('iracing', 'Other Car').size, 0);
  STA.library.blocked.remove('iracing', 'Test GT3', first.blockKey);
  assert.strictEqual(STA.library.blocked.list('iracing', 'Test GT3').length, 0);
});

// A GT3-style clutch-pack differential: lock on power is a count of friction faces.
const withFaces = (n) => (y) => y.replace('DiffPreload: 80 Nm', 'DiffPreload: 80 Nm\n   ClutchFrictionFaces: ' + n);
const exitUndersteer = [{ id: 'us', kind: 'understeer', phase: 'exit', band: 'low', title: 'Corner exit understeer', severity: 0.8, confidence: 'medium' }];

test('differential lock on power is never taken below 2 friction faces', () => {
  const at2 = setupWith(withFaces(2)), at4 = setupWith(withFaces(4));
  const p2 = STA.setup.byRole(at2, 'diffPower')[0];
  assert.strictEqual(p2.id, 'drivetrain/differential/clutchfrictionfaces');
  assert.match(STA.setup.limitReason(p2, '-'), /already at 2, the lowest this setting goes/);
  assert.strictEqual(STA.setup.limitReason(p2, '+'), null, 'it can still be raised');
  assert.strictEqual(STA.setup.limitReason(STA.setup.byRole(at4, 'diffPower')[0], '-'), null, 'from 4 it can still come down');

  // Less lock on power is the last answer to exit understeer (it depends on the car), so the routes before it
  // are ruled out here to reach it. At 2 faces it is not offered and the reason is given.
  const before = { contested: new Map([['arb|rear|+', { reason: 'none' }], ['diffPreload||+', { reason: 'none' }]]) };
  const adv2 = STA.advisor.advise({ findings: exitUndersteer }, at2, before);
  assert.ok(!adv2.suggestions.some((x) => x.role === 'diffPower' && x.dir === '-'));
  assert.ok(adv2.skipped[0].items.some((i) => /Differential lock on power \(already at 2/.test(i)));
  const adv4 = STA.advisor.advise({ findings: exitUndersteer }, at4, before);
  assert.ok(adv4.suggestions.some((x) => x.role === 'diffPower' && x.dir === '-'), 'at 4 the reduction is offered: ' + adv4.suggestions.map((x) => x.blockKey).join(', '));
});

test('exit understeer: bar first, the differential last, and preload goes up, not down', () => {
  // iRacing's own car manuals: more preload and more lock add oversteer on the throttle. Less preload would add to the push.
  const adv = STA.advisor.advise({ findings: exitUndersteer }, setupWith(withFaces(4)));
  assert.deepStrictEqual(adv.suggestions.map((x) => x.blockKey), ['arb|rear|+', 'diffPreload||+']);
  assert.ok(!adv.suggestions.some((x) => x.role === 'diffPreload' && x.dir === '-'));
  assert.deepStrictEqual(STA.advisor.RULES['understeer|exit|slow'].map((o) => o.role + o.dir), ['arb+', 'slowRebound-', 'diffPreload+', 'diffPower-']);
  // preload: understeer off the throttle (way in, mid-corner), oversteer on it (way out)
  assert.deepStrictEqual(STA.advisor.shiftOf('diffPreload', null, '+'), [0.4, 0.2, -0.25]);
});

test('a limit the driver reports applies at that value, not for ever', () => {
  const at80 = setupWith((y) => y), at120 = setupWith((y) => y.replace('DiffPreload: 80 Nm', 'DiffPreload: 120 Nm'));
  const lim = new Map([['drivetrain/differential/diffpreload|-', { paramId: 'drivetrain/differential/diffpreload', dir: '-', num: 80, raw: '80 Nm' }]]);
  // Less preload is an answer to mid-corner understeer (it frees the rear axle off the throttle). The routes
  // before it are ruled out here so the limit on it is what is tested.
  const midUndersteer = [{ id: 'usm', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer', severity: 0.8, confidence: 'medium' }];
  const contested = new Map(['arb|front|-', 'arb|rear|+', 'spring|front|-', 'camber|front|-'].map((k) => [k, { reason: 'none' }]));
  const less = (a) => a.suggestions.some((x) => x.role === 'diffPreload' && x.dir === '-');
  const none = STA.advisor.advise({ findings: midUndersteer }, at80, { contested });
  assert.ok(less(none), 'without a limit, less preload is offered: ' + none.suggestions.map((x) => x.blockKey).join(', '));
  const held = STA.advisor.advise({ findings: midUndersteer }, at80, { contested, limits: lim });
  assert.ok(!held.suggestions.some((x) => x.role === 'diffPreload'));
  assert.ok(held.skipped[0].items.some((i) => /cannot go below 80 Nm on this car/.test(i)));
  const above = STA.advisor.advise({ findings: midUndersteer }, at120, { contested, limits: lim });
  assert.ok(less(above), 'at 120 Nm there is room to come down to the limit');
  // stored per car, and a role-level block and a value limit can sit side by side
  STA.library.blocked.clear();
  STA.library.limits.add('iracing', 'Test GT3', { paramId: 'x/y', dir: '-', num: 2, raw: '2', label: 'X / Y' });
  STA.library.blocked.add('iracing', 'Test GT3', 'arb|front|+');
  assert.strictEqual(STA.library.limits.map('iracing', 'test gt3').get('x/y|-').num, 2);
  assert.deepStrictEqual(STA.library.blocked.list('iracing', 'Test GT3'), ['arb|front|+']);
  STA.library.limits.remove('iracing', 'Test GT3', 'x/y', '-');
  assert.strictEqual(STA.library.limits.list('iracing', 'Test GT3').length, 0);
  STA.library.blocked.clear();
});

test('baseline also routes around a setting that cannot move', () => {
  const ref = setupWith(rearBarDisconnected);
  const r = STA.baseline.build(ref, { profile: { wot: 0.58, tLow: 0.2, tHigh: 0.15 }, pref: { balance: 'stable' }, track: 'Test Ring' });
  assert.ok(!r.changes.some((c) => c.label === 'Rear anti-roll bar'));
  const alt = r.changes.find((c) => c.label === 'Front anti-roll bar');
  assert.ok(alt, 'front bar used instead');
  assert.strictEqual(alt.to, '4');
  assert.match(alt.why, /Used instead of: Rear anti-roll bar \(already disconnected\)/);
  assert.strictEqual(STA.setup.byRole(r.setup, 'arb', 'rear')[0].raw, 'Disconnected');
});

test('baseline: earlier work on the same car and track is found before anything new is proposed', async () => {
  await STA.library.open(true); await STA.library.clearAll();
  const s = await session({}, { setupName: 'my_race_v3.sto' });
  const base = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML.replace('RearWingSetting: 5', 'RearWingSetting: 7')).CarSetup, { car: 'Test GT3', track: 'Other Park', name: 'baseline' });
  const other = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML.replace('ArbBlades: 3', 'ArbBlades: 5')).CarSetup, { car: 'Test GT3', track: 'Other Park', name: 'other_park_q' });
  await STA.library.saveSetup(base); await STA.library.saveSetup(other);
  const q = { sim: 'iracing', car: 'Test GT3', track: s.trackName, carClass: 'GT3' };

  let prev = STA.baseline.findPrevious(await STA.library.setups(), q);
  assert.strictEqual(prev.sameCombo.length, 0);
  assert.strictEqual(STA.baseline.recommend(prev).mode, 'adapt', 'a setup for the same car elsewhere comes before the sim baseline');
  assert.strictEqual(STA.baseline.recommend(prev).setup.name, 'other_park_q');
  assert.strictEqual(prev.simBaselines.length, 1);

  await STA.library.recordUse(s.setup, STA.session.summaryOf(s));
  prev = STA.baseline.findPrevious(await STA.library.setups(), q);
  const rec = STA.baseline.recommend(prev);
  assert.strictEqual(rec.mode, 'continue');
  assert.strictEqual(rec.setup.name, 'my_race_v3');
  assert.ok(Math.abs(rec.setup.usage.bestLap - s.bestLap.time) < 1e-9);

  assert.strictEqual(STA.baseline.recommend(STA.baseline.findPrevious([], q)).mode, 'none');
});

test('baseline: built from the sim baseline, differs from it, and explains each change', () => {
  const ref = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'baseline' });
  const profile = { wot: 0.72, tLow: 0.4, tHigh: 0.05, bump: 0.3 };
  const r = STA.baseline.build(ref, { profile, pref: { balance: 'stable' }, track: 'Test Ring' });
  assert.strictEqual(r.track.downforce, 'low'); assert.strictEqual(r.track.surface, 'bumpy'); assert.strictEqual(r.track.corners, 'slow');
  const by = (label) => r.changes.find((c) => c.label === label);
  assert.strictEqual(by('Rear wing').to, '3', 'two steps off a rear wing of 5');
  assert.strictEqual(by('Front ride height').to, '56.0 mm');
  assert.strictEqual(by('Rear anti-roll bar').to, '0', 'softened once for slow corners and once for stability');
  assert.strictEqual(by('Brake bias').to, '54.5%');
  assert.ok(r.changes.every((c) => c.why));
  assert.notStrictEqual(r.setup.fingerprint, ref.fingerprint);
  assert.strictEqual(r.setup.parentId, ref.id);
  assert.ok(STA.setup.diff(ref, r.setup).filter((x) => x.changed).length >= r.changes.length);
  // with nothing to react to, the baseline is the reference
  const same = STA.baseline.build(ref, { profile: { wot: 0.58, tLow: 0.2, tHigh: 0.15, bump: 0.05 }, pref: {}, track: 'Test Ring' });
  assert.strictEqual(same.changes.length, 0);
});

test('baseline leans against a balance problem that keeps recurring with this car', () => {
  const ref = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'baseline' });
  const tnd = { id: 'us-mid-low', kind: 'understeer', phase: 'mid', band: 'low', title: 'Mid-corner understeer in slow corners' };
  const sums = [1, 2, 3].map((i) => ({ id: 's' + i, sim: 'iracing', car: 'Test GT3', tendencies: i < 3 ? [tnd] : [] }));
  const t = STA.baseline.tendencies(sums, { sim: 'iracing', car: 'test gt3' });
  assert.strictEqual(t[0].count, 2);
  const r = STA.baseline.build(ref, { profile: { wot: 0.58, tLow: 0.2, tHigh: 0.15 }, pref: {}, tendencies: t, track: 'Test Ring' });
  assert.strictEqual(r.changes.length, 1);
  assert.strictEqual(r.changes[0].label, 'Front anti-roll bar');
  assert.strictEqual(r.changes[0].to, '2');
});

test('several setups for one car and track are kept apart, each with its own sessions and best lap', async () => {
  await STA.library.open(true); await STA.library.clearAll();
  const v2 = SETUP_YAML.replace('ArbBlades: 3', 'ArbBlades: 2').replace('RearWingSetting: 5', 'RearWingSetting: 6');
  const load = async (opts, extra) => STA.session.fromIbt(await STA.ibt.read(makeIbt(sim.drive(opts), extra), { want: STA.session.IBT_WANT }), { name: extra.file });
  // three runs: two on race_v1 (the second one later and quicker), one on race_v2
  const runs = [
    await load({ laps: 3 }, { file: 'a.ibt', setupName: 'race_v1.sto', startDate: 1767225600 }),
    await load({ laps: 3 }, { file: 'b.ibt', setupName: 'race_v2.sto', setupYaml: v2, startDate: 1767229200 }),
    await load({ laps: 3, grips: [1.03, 1.03, 1.03, 1.03] }, { file: 'c.ibt', setupName: 'race_v1.sto', startDate: 1767232800 }),
  ];
  assert.strictEqual(runs[0].setup.id, runs[2].setup.id, 'the same values on the same car and track are one setup');
  assert.notStrictEqual(runs[0].setup.id, runs[1].setup.id);
  for (const r of runs) await STA.library.recordUse(r.setup, STA.session.summaryOf(r));

  const all = await STA.library.setups();
  assert.strictEqual(all.length, 2);
  const v1 = all.find((x) => x.name === 'race_v1'), second = all.find((x) => x.name === 'race_v2');
  assert.strictEqual(v1.usage.sessions.length, 2);
  assert.strictEqual(second.usage.sessions.length, 1);
  assert.ok(Math.abs(v1.usage.bestLap - Math.min(runs[0].bestLap.time, runs[2].bestLap.time)) < 1e-9, 'best lap is the best across both runs on that setup');
  assert.ok(v1.usage.bestLap < second.usage.bestLap);

  // both are offered as earlier work, most recently driven first, and they can be compared
  const prev = STA.baseline.findPrevious(all, { sim: 'iracing', car: 'Test GT3', track: runs[0].trackName });
  assert.deepStrictEqual(prev.sameCombo.map((x) => x.name), ['race_v1', 'race_v2']);
  assert.deepStrictEqual(STA.setup.diff(v1, second).filter((r) => r.changed).map((r) => r.label).sort(), ['ARB blades', 'Rear wing setting']);
});

test('library: remembers setups and usage, exports and re-imports', async () => {
  await STA.library.open(true); await STA.library.clearAll();
  const a = STA.setup.fromIracing(STA.yaml.parse(SETUP_YAML).CarSetup, { car: 'Test GT3', track: 'Test Ring', name: 'a' });
  await STA.library.recordUse(a, { id: 's1', recordedAt: 1000, bestLap: 95.5, laps: 8 });
  await STA.library.recordUse(a, { id: 's2', recordedAt: 2000, bestLap: 94.9, laps: 5 });
  await STA.library.recordUse(a, { id: 's2', recordedAt: 2000, bestLap: 94.9, laps: 5 });
  const [rec] = await STA.library.setups();
  assert.deepStrictEqual([rec.usage.sessions.length, rec.usage.lastUsed, rec.usage.bestLap, rec.usage.laps], [2, 2000, 94.9, 13]);
  const dump = JSON.parse(JSON.stringify(await STA.library.exportAll()));
  await STA.library.clearAll();
  assert.strictEqual((await STA.library.setups()).length, 0);
  await STA.library.importAll(dump);
  assert.strictEqual((await STA.library.setups())[0].name, 'a');
  await assert.rejects(STA.library.importAll({ nope: true }), /not a library export/);
});

/* ---------- oversteer measured from the rear slip angle ---------- */

const simLib = require('./helpers/sim.js'), { makeIbt: mkIbt } = require('./helpers/make-ibt.js');
const sessionOf = async (opts) => STA.session.fromIbt(await STA.ibt.read(mkIbt(simLib.drive(Object.assign({ laps: 4, grips: [1, 1, 1, 1] }, opts))), { want: STA.session.IBT_WANT }), { name: 'run.ibt' });
const REAR_LOOSENING = ['arb|front|-', 'arb|rear|+', 'brakeBias||-', 'diffCoast||-', 'diffPreload||-', 'diffPower||-', 'rearWing|rear|-', 'rideHeight|rear|+', 'spring|front|-'];

test('a rear that steps out and is caught is reported as oversteer, where it happens', async () => {
  // tidy car with the slip channels: nothing to report
  const tidy = STA.handling.analyse(await sessionOf({ slip: true }));
  assert.ok(tidy.balance.slide, 'the rear slip angle is measured when the file has the car\'s velocities');
  assert.ok(Math.abs(tidy.balance.slide.rearSlipRef - 4) < 1, 'rear slip at the limit is read back as about 4 degrees: ' + tidy.balance.slide.rearSlipRef);
  assert.deepStrictEqual(tidy.findings.filter((f) => f.kind === 'oversteer'), []);
  // the same car sliding under power out of the slow corners
  const exit = STA.handling.analyse(await sessionOf({ looseExit: 1 }));
  const os = exit.findings.filter((f) => f.kind === 'oversteer');
  assert.ok(os.length >= 1 && os.every((f) => f.phase === 'exit' && f.band === 'low' && f.measured), JSON.stringify(os.map((f) => f.id)));
  assert.match(os[0].detail, /^Rear lets go for \d+% of the time near the limit: far beyond its normal slip angle, or ahead of the front and well past it or on opposite lock \(rear up to 1\d°, normally \d°\)\.$/);
  assert.ok(os.every((f) => /laps\.$/.test(f.evidence)));
  assert.ok(!exit.findings.some((f) => f.kind === 'understeer'));
  // without the velocity channels the older steering-only reading is used, as before
  const plain = STA.handling.analyse(await sessionOf({}));
  assert.strictEqual(plain.balance.slide, undefined);
});

test('turning the car in on the brakes is not a slide: a car that pushes is not given changes for the rear', async () => {
  // The car yaws faster than its path while it slows into the corner (trail braking), the rear at its normal angle and
  // the steering what the corner needs. Until 16 Dec 2026 this read as the rear sliding, outranked the push and held it back.
  const turned = STA.handling.analyse(await sessionOf({ rotate: 0.3 }));
  assert.ok(turned.balance.slide, 'the rear slip angle is measured');
  assert.deepStrictEqual(turned.findings.filter((f) => f.kind === 'oversteer').map((f) => f.id), []);
  const s = await sessionOf({ rotate: 0.3, understeer: 0.8 }), an = STA.handling.analyse(s);
  assert.deepStrictEqual(an.findings.filter((f) => f.kind === 'oversteer').map((f) => f.id), []);
  const us = an.findings.filter((f) => f.kind === 'understeer');
  assert.ok(us.length >= 1 && us.every((f) => f.severity === f.raw && !f.rearFirst), JSON.stringify(us.map((f) => [f.id, f.severity, f.raw])));
  const adv = STA.advisor.advise(an, s.setup, {}), offered = adv.suggestions.map((x) => x.blockKey);
  assert.ok(adv.suggestions[0].findingIds.some((id) => id.indexOf('us-') === 0), 'first change is for the push: ' + adv.suggestions[0].title);
  assert.ok(!offered.includes('brakeBias||+') && !offered.includes('toe|rear|+') && !offered.includes('arb|rear|-'), 'nothing that settles the rear and adds understeer: ' + offered.join(', '));
});

test('the rear ahead of the front counts as a slide only when it is clearly past its normal angle', async () => {
  const cells = async (o) => { const an = STA.handling.analyse(await sessionOf(o)); return { an, c: an.balance.slide.cells }; };
  const share = (r, key) => (r.c[key] ? r.c[key].share : 0);
  // on the brakes: about 1.4 times normal is still the car being turned in; about 1.65 times is the rear letting go
  const a = await cells({ rotate: 0.3, rotateRear: 0.2 }), b = await cells({ rotate: 0.3, rotateRear: 0.45 });
  assert.deepStrictEqual(a.an.findings.filter((f) => f.kind === 'oversteer').map((f) => f.id), []);
  assert.strictEqual(share(a, 'mid|low') + share(a, 'entry|low'), 0);
  const os = b.an.findings.filter((f) => f.kind === 'oversteer');
  assert.ok(os.length >= 1 && os.every((f) => f.measured && f.cause === 'braking'), JSON.stringify(b.an.findings.map((f) => [f.id, f.cause])));
  // with the throttle on: 1.3 times is enough (a rear pushed past the front by the power); under that it is a wheel spinning
  const c = await cells({ rotate: 0.3, rotateOn: 'power', rotateRear: 0.1 }), d = await cells({ rotate: 0.3, rotateOn: 'power', rotateRear: 0.2 });
  assert.strictEqual(share(c, 'exit|low'), 0);
  assert.ok(share(d, 'exit|low') > 0.03, 'counted at 1.4 times normal under power: ' + share(d, 'exit|low'));
  // the same 1.4 times on the brakes is not
  assert.strictEqual(share(await cells({ rotate: 0.3, rotateRear: 0.2 }), 'exit|low'), 0);
});

test('a rear that comes round on a lift follows a bigger push in the same corners, and leads when it is the bigger problem', async () => {
  const flags = (an) => an.findings.filter((f) => /steer/.test(f.kind));
  // the front pushes out of every slow corner; on one lap of four the rear comes round there with both pedals released
  const big = flags(STA.handling.analyse(await sessionOf({ looseLift: 1, looseOn: [1], understeer: 0.8 })));
  const push = big.find((f) => f.id === 'us-exit-low'), slide = big.find((f) => f.id === 'os-exit-low');
  assert.ok(push && slide && slide.cause === 'lift', JSON.stringify(big.map((f) => [f.id, f.cause])));
  assert.ok(push.first && push.keepRear && !push.rearFirst && push.severity === push.raw, 'the push keeps its weight');
  assert.deepStrictEqual(slide.follows, ['us-exit-low']);
  assert.ok(slide.severity < slide.raw && slide.raw < push.raw);
  assert.match(slide.causeText, /a driver waiting on a pushing front lifts to make the car turn, and the rear comes round\. Cure the push first/);
  assert.match(push.evidence, /The rear comes round here when you lift, so only front-axle changes are offered/);
  assert.ok(!/settle the rear first/.test(push.evidence));
  // the same slide next to a small push: the rear is the bigger problem and comes first
  const small = flags(STA.handling.analyse(await sessionOf({ looseLift: 1, looseOn: [1], understeer: 0.2 })));
  const push2 = small.find((f) => f.id === 'us-exit-low'), slide2 = small.find((f) => f.id === 'os-exit-low');
  assert.ok(push2 && slide2 && !slide2.follows && slide2.severity >= push2.raw);
  assert.ok(push2.rearFirst && !push2.first && push2.severity < push2.raw && /that is the bigger problem: settle the rear first/.test(push2.evidence));
});

test('rear wheelspin follows a push only in the corners that push', async () => {
  // the rear wheels turn 10% faster than the fronts under power, where `where` says
  const spin = (where) => (run) => ({ cols: [['LFspeed', 4, 'm/s', (j) => run.speed[j]], ['RFspeed', 4, 'm/s', (j) => run.speed[j]],
    ['LRspeed', 4, 'm/s', (j) => run.speed[j] * (where(run, j) ? 1.1 : 1)], ['RRspeed', 4, 'm/s', (j) => run.speed[j] * (where(run, j) ? 1.1 : 1)]] });
  const outOfSlow = (run, j) => run.thr[j] > 0.5 && run.speed[j] < 36, inQuick = (run, j) => run.thr[j] > 0.5 && run.speed[j] >= 38 && run.speed[j] < 55 && Math.abs(run.latG[j]) > 1.0;
  const withSpin = async (opts, where) => { const run = simLib.drive(Object.assign({ laps: 4, grips: [1, 1, 1, 1], slip: true }, opts));
    return STA.handling.analyse(STA.session.fromIbt(await STA.ibt.read(mkIbt(run, spin(where)(run)), { want: STA.session.IBT_WANT }), { name: 'run.ibt' })); };
  const ws = (an) => an.findings.find((f) => f.kind === 'wheelspin');
  // no push: the wheelspin stands as it is
  const alone = ws(await withSpin({}, outOfSlow));
  assert.ok(alone && !alone.follows && alone.raw == null);
  // the front pushes through the slow corners the car then spins its wheels out of: the wheelspin follows the push
  const after = await withSpin({ understeer: 0.8 }, outOfSlow), w = ws(after);
  assert.ok(w && w.follows && w.follows.includes('us-mid-low'), JSON.stringify(w && w.follows));
  assert.strictEqual(w.raw, alone.severity);
  assert.ok(Math.abs(w.severity - 0.6 * w.raw) < 0.002, 'at 0.6 of its weight, with no further cap: ' + w.severity);
  assert.match(w.evidence, /The front also pushes earlier in these corners \(mid-corner understeer in slow corners\): cure that first/);
  // the same push, but the wheels spin in the quicker corners, which do not push: left alone
  const away = ws(await withSpin({ understeer: 0.8 }, inQuick));
  assert.ok(away && !away.follows && away.raw == null, JSON.stringify(away && [away.severity, away.follows]));
});

test('a push with a rear that lets go less than the front pushes: the push comes first, cured from the front axle', async () => {
  // the rear slides on the way in on one lap of four; the front pushes through the middle of every slow corner
  const s = await sessionOf({ looseEntry: 0.6, looseOn: [1], understeer: 0.8 }), an = STA.handling.analyse(s);
  const us = an.findings.filter((f) => f.kind === 'understeer'), os = an.findings.filter((f) => f.kind === 'oversteer');
  assert.ok(us.length >= 1 && os.length >= 1, JSON.stringify(an.findings.map((f) => f.id)));
  assert.ok(os.every((f) => f.severity < 1), 'the slide is there, and is the smaller problem');
  assert.ok(us.every((f) => f.first && !f.rearFirst && f.severity === f.raw), 'the push keeps its weight');
  assert.ok(us.some((f) => /The rear also lets go in this part of the corner, but less than the front pushes, so only front-axle changes are offered/.test(f.evidence)));
  assert.ok(Math.max(...us.map((f) => f.severity)) > Math.max(...os.map((f) => f.severity)), 'the push outranks the slide');
  const adv = STA.advisor.advise(an, s.setup, {});
  assert.ok(adv.suggestions[0].findingIds.some((id) => id.indexOf('us-') === 0), 'first change is for the push: ' + adv.suggestions[0].title);
  for (const x of adv.suggestions.filter((x) => x.findingIds.every((id) => id.indexOf('us-') === 0))) assert.ok(x.axle === 'front', 'a change for the push is on the front axle: ' + x.blockKey);
  assert.ok(adv.suggestions.some((x) => x.findingIds.some((id) => id.indexOf('os-') === 0)), 'the slide is still answered');
});

test('understeer next to a rear that is loose on its own and the bigger problem there: the rear comes first and no cure for the front may loosen it', async () => {
  // the rear slides on the way in, while the car is still slowing down: nothing to do with the throttle
  const s = await sessionOf({ looseEntry: 1, understeer: 0.8 }), an = STA.handling.analyse(s);
  const us = an.findings.filter((f) => f.kind === 'understeer'), os = an.findings.filter((f) => f.kind === 'oversteer');
  assert.ok(us.length >= 1 && os.length >= 1, JSON.stringify(an.findings.map((f) => f.id)));
  assert.ok(os.every((f) => f.cause === 'braking' && /on the brakes/.test(f.causeText)), JSON.stringify(os.map((f) => [f.id, f.cause])));
  // where the rear slides (into and through the middle of the corner) the push waits for it
  const there = us.filter((f) => os.some((o) => o.phase === f.phase && o.band === f.band)), away = us.filter((f) => !there.includes(f));
  assert.ok(there.length >= 1 && there.every((f) => f.rearFirst && !f.first && f.severity < f.raw && /that is the bigger problem: settle the rear first/.test(f.evidence)), JSON.stringify(us.map((f) => [f.id, f.rearFirst, f.first])));
  // a push in a part of the corner where the rear holds keeps its weight, with front-axle changes only
  assert.ok(away.every((f) => f.first && !f.rearFirst && f.severity === f.raw && /The rear also lets go elsewhere in the corner, so only front-axle changes are offered/.test(f.evidence)));
  assert.ok(Math.max(...os.map((f) => f.severity)) > Math.max(...there.map((f) => f.severity)), 'the sliding rear outranks the understeer in the same part of the corner');
  const adv = STA.advisor.advise(an, s.setup, {});
  const offered = adv.suggestions.map((x) => x.blockKey);
  assert.deepStrictEqual(offered.filter((k) => REAR_LOOSENING.includes(k)), [], 'offered: ' + offered.join(', '));
  assert.ok(adv.suggestions[0].findingIds.some((id) => id.indexOf('os-') === 0), 'first change is for the rear: ' + adv.suggestions[0].title);
  assert.ok(offered.includes('brakeBias||+'), 'a slide on the brakes is answered with the brake bias: ' + offered.join(', '));
  const firstFront = adv.suggestions.findIndex((x) => x.rearFirst), lastRear = adv.suggestions.map((x) => x.findingIds.some((id) => id.indexOf('os-') === 0)).lastIndexOf(true);
  assert.ok(firstFront < 0 || firstFront > lastRear, 'every change for the rear is listed before the front-only ones');
  // the same understeer on a car whose rear is stable still gets the usual cures
  const calm = await sessionOf({ slip: true, understeer: 0.8 }), advCalm = STA.advisor.advise(STA.handling.analyse(calm), calm.setup, {});
  assert.ok(advCalm.suggestions.some((x) => x.blockKey === 'arb|front|-'), advCalm.suggestions.map((x) => x.blockKey).join(', '));
});

test('understeer on a car whose rear only steps out on the throttle: the understeer comes first and is not made worse', async () => {
  const s = await sessionOf({ looseExit: 1, understeer: 0.8 }), an = STA.handling.analyse(s);
  const us = an.findings.filter((f) => f.kind === 'understeer'), os = an.findings.filter((f) => f.kind === 'oversteer');
  assert.ok(us.length >= 1 && os.length >= 1, JSON.stringify(an.findings.map((f) => f.id)));
  assert.ok(os.every((f) => f.cause === 'power' && /^It starts on the throttle: 100% of it is with the throttle on/.test(f.causeText)), os.map((f) => f.causeText).join(' | '));
  assert.ok(os.every((f) => /A slide typically begins at \d+% throttle with \d+% of the corner's steering still on/.test(f.causeText)));
  assert.ok(us.every((f) => f.first && !f.rearFirst), 'not "rear first": the rear is not loose on its own');
  assert.ok(us.some((f) => /this comes first: a front that pushes leaves steering on when the power goes down/.test(f.evidence)));
  assert.ok(os.every((f) => f.follows && f.severity < f.raw && /cure that first and this often goes with it/.test(f.causeText)));
  assert.ok(Math.max(...us.map((f) => f.severity)) > Math.max(...os.map((f) => f.severity)), 'the understeer outranks the slide on the throttle');
  const adv = STA.advisor.advise(an, s.setup, {});
  const offered = adv.suggestions.map((x) => x.blockKey);
  assert.strictEqual(adv.suggestions[0].blockKey, 'arb|front|-', 'first: more front grip. Offered: ' + offered.join(', '));
  // nothing that adds understeer to the rest of the corner, and nothing that takes grip or drive from the rear axle
  const ADDS_UNDERSTEER = ['arb|rear|-', 'arb|front|+', 'spring|rear|-', 'spring|front|+', 'rideHeight|rear|-', 'rearWing|rear|+'];
  const FROM_THE_REAR = ['arb|rear|+', 'spring|rear|+', 'rideHeight|rear|+', 'rearWing|rear|-', 'brakeBias||-', 'diffCoast||-', 'diffPreload||-'];
  assert.deepStrictEqual(offered.filter((k) => ADDS_UNDERSTEER.includes(k) || FROM_THE_REAR.includes(k)), [], 'offered: ' + offered.join(', '));
  assert.ok(offered.includes('tc||+'), 'the slide itself gets what acts only on the throttle');
  // the driver is told before the car is changed
  assert.deepStrictEqual(adv.driving.map((d) => [d.cause, d.phase]), [['power', 'exit']]);
  assert.match(adv.driving[0].tips[0], /Squeeze the throttle on as you take the steering off/);
  // a neutral car that slides on the throttle: what acts on the throttle first, the rear bar only after that
  const neutral = await sessionOf({ looseExit: 1 }), advN = STA.advisor.advise(STA.handling.analyse(neutral), neutral.setup, {});
  assert.deepStrictEqual(advN.suggestions.map((x) => x.blockKey).slice(0, 2), ['tc||+', 'toe|rear|+']);
  assert.deepStrictEqual(advN.held, []);
});
