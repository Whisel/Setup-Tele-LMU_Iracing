/* Learns from what happened after earlier setup changes.

   Every session leaves a short record in the library (no raw telemetry): the
   balance in each corner phase, the findings, lap times and the setup that was
   on the car. When two consecutive sessions with the same car at the same
   track used different setups, the app treats every changed setting as a small
   experiment:

     why       what the change was for. Inferred from the general rules (it is a
               usual answer to a problem in the earlier session, measured or felt),
               or the reason the driver gave when they noted it as their own idea
               (see feel.js).
     expected  the lap gets faster where the change acts (see pace.js), and the
               problem it was aimed at gets smaller.
     got       time gained or lost where it acts, and how the problem moved. A
               problem the driver felt is judged by what they felt on the next run;
               otherwise by the telemetry.
     result    helped (faster), no clear difference, or worse (slower). Lap time
               decides: a problem that got smaller without the lap getting
               faster is not counted as having helped.
     rethink   when the expectation was not met, the most likely reason: step
               too small, this setting does not drive the problem on this car,
               it went the wrong way, it is the driving, or the problem was not
               what was costing time.

   It works in the other direction too. When a problem got better and nothing
   that changed was aimed at it, the change is credited with it. Seen cleanly,
   that becomes something the app offers for that problem on this car from then
   on, even though it is not a textbook answer.

   Everything is counted per car and fed back into the setup advice. The more
   sessions are loaded, the more the advice reflects this car and this driver
   rather than general rules.

   What it cannot know: lap time also moves with track temperature, fuel, tyre
   wear, traffic and practice. One before/after pair is weak evidence, which is
   why a change is only moved to the bottom after two results against it and a
   learned link needs one clean result (a single change) or two shared ones. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;
  const AD = () => STA.advisor;

  const isBalance = (f) => f.kind === 'understeer' || f.kind === 'oversteer';
  /* A problem, without the speed band: "understeer|mid", "frontLock". */
  const targetKey = (f) => (isBalance(f) ? f.kind + '|' + f.phase : f.kind);
  const TARGET_TEXT = {
    'understeer|entry': 'entry understeer', 'understeer|mid': 'mid-corner understeer', 'understeer|exit': 'exit understeer',
    'oversteer|entry': 'entry oversteer', 'oversteer|mid': 'mid-corner oversteer', 'oversteer|exit': 'exit oversteer',
    frontLock: 'front locking', rearLock: 'rear locking', wheelspin: 'wheelspin', traction: 'exit traction', bottoming: 'bottoming',
    camberTooMuch: 'too much camber', camberTooLittle: 'too little camber', pressureHigh: 'high tyre pressure', pressureLow: 'low tyre pressure', tyreCold: 'cold tyres', tyreHot: 'hot tyres', gearLong: 'long gearing', gearBog: 'revs dropping out of slow corners', limiter: 'the rev limiter in top gear',
    brakeHot: 'brake temperature', limiter: 'hitting the limiter', lap: 'lap time', pace: 'lap time',
  };
  const targetText = (k) => TARGET_TEXT[k] || k;
  const lower = (t) => String(t || '').replace(/^./, (c) => c.toLowerCase());

  /* The version of what a snapshot's findings mean. Raised when a finding is measured differently (5: locking means the
     axle, not one inside wheel; 6: turning the car in on the brakes, and a wheel spinning with the rear at its normal
     angle, are no longer the rear sliding, and a push is no longer held back by a smaller slide), so a record made
     before is not compared finding for finding with one made after: "entry oversteer: gone" would be the definition
     changing, not the car. Lap times are compared across versions. */
  const SNAPSHOT_V = 6;

  /* What to keep from a session so later sessions can be compared with it. */
  function snapshot(session, an, tech) {
    // Laps in a tow or following another car are left out when the run has at least three others (traffic.js), so
    // they do not set the typical lap; then the laps within 3% of the best of those kept.
    const all = session.laps.filter((l) => l.complete && l.valid), kept = STA.traffic ? STA.traffic.prefer(all) : { laps: all, basis: 'all', left: 0 };
    const timed = kept.laps.map((l) => l.time).sort((a, b) => a - b);
    const near = timed.filter((t) => t <= timed[0] * 1.03);
    const busy = STA.traffic ? all.filter((l) => !STA.traffic.counts(l)).length : 0; // laps in a tow or following
    const out = { v: SNAPSHOT_V, prof: STA.pace ? STA.pace.profile(session, an && an.balance ? an.balance.gmax : null) : null, medianLap: near.length ? U.median(near) : null, lapSpread: near.length >= 3 ? U.std(near) : null,
      lapBasis: kept.basis, lapsLeft: kept.left, trafficShare: all.length ? +(busy / all.length).toFixed(3) : 0, findings: [], balance: null, metrics: {}, habits: [] };
    if (!an) return out;
    // raw: the severity before it was scaled down for coming second to another problem. cause and
    // withSlide pick the rule list (see advisor.ruleFor), so a later session can tell what a change was for.
    // Average fuel at the start of the clean laps, so two runs on different fuel are not compared as equals.
    if (session.ch && session.ch.fuel && STA.cost) { const cl = STA.cost.cleanLaps(session); if (cl.length) out.fuelAvg = +(cl.reduce((a, l) => a + l.fuel, 0) / cl.length).toFixed(2); }
    out.findings = an.findings.map((f) => Object.assign({ id: f.id, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, title: f.title, severity: +f.severity.toFixed(3) },
      f.raw != null ? { raw: +f.raw.toFixed(3) } : null, f.cause ? { cause: f.cause } : null, f.withSlide ? { withSlide: true } : null));
    out.tendencies = out.findings; // name used by the baseline builder
    if (an.balance) {
      out.balance = {};
      for (const ph of STA.handling.PHASES) {
        out.balance[ph] = {};
        for (const b of STA.handling.BANDS.concat('all')) { const v = an.balance.matrix[ph][b].idx; out.balance[ph][b] = v == null ? null : +v.toFixed(3); }
      }
    }
    if (an.wheels) Object.assign(out.metrics, { frontLock: an.wheels.frontLock, rearLock: an.wheels.rearLock, rearSpin: an.wheels.rearSpin });
    if (an.exits && an.exits.tcShare != null) out.metrics.tcShare = an.exits.tcShare;
    if (tech && tech.metrics) Object.assign(out.metrics, tech.metrics);
    // Driving habits that look like a handling problem, so a failed setup change can be told apart from the driving.
    if (tech) out.habits = tech.items.filter((x) => x.relates).map((x) => ({ relates: x.relates, title: x.title }));
    return out;
  }

  /* Settings that differ between two setups, as { role, axle, dir } with '+' meaning the value went up. */
  /* Aero choices that are words, not numbers ("None" / "5mm", "Low DF flap" / "High DF flap",
     "Medium DF"): ranked so a change between them has a direction. */
  const TEXT_LEVEL = { rearAeroPart: 1, frontAeroPart: 1, aeroTrim: 1 };
  function level(p) {
    const s = String(p.raw).toLowerCase();
    if (/^\s*(none|off|no)\b/.test(s)) return 0;
    if (/low/.test(s)) return 1;
    if (/med/.test(s)) return 2;
    if (/high/.test(s)) return 3;
    return U.isNum(p.num) ? p.num : null;
  }

  /* Gearing has its own direction: '+' is longer. A word ("Short", "Tall") or a ratio written as a decimal
     (a higher number is a shorter gear) gives it; a bare list position or tooth counts do not, and are left out
     rather than guessed. */
  const GEARING = { gear: 1, finalDrive: 1 };
  function gearLength(p) {
    const s = String(p.raw).toLowerCase();
    if (/\bshort/.test(s)) return 0;
    if (/\b(standard|medium|normal)/.test(s)) return 1;
    if (/\b(tall|long)/.test(s)) return 2;
    const m = /(\d+\.\d+)/.exec(s);
    return m && !/km\/h|mph/.test(s) ? -parseFloat(m[1]) : null;
  }

  /* Readings that move when something else is changed are not changes the driver made.
     - A ride height that moves by a fraction of a millimetre, a camber by a hundredth of a degree.
     - On a car whose ride height is set with a pushrod, perch or spring gap, the ride height is a result: it counts
       only when one of those, or a spring, was changed at that end.
     - Fuel moves the car on its springs: 12 L out of an FF1600 raised it 0.7 and 0.9 mm and took 0.1° of camber off
       the rear with nothing touched. When the fuel differs by 2 L or more, ride heights within 1.5 mm, cambers within
       0.1° and toe within 0.1 mm are taken as the fuel; the same small camber and toe steps are taken as the ride
       height when its adjuster at that end was moved.
     A deliberate 0.1° step made in the same run as a fuel or ride-height change is lost to this; that is the price. */
  const RH_ADJUST = { perch: 1 };
  function context(a, b) {
    const bMap = new Map(b.params.map((p) => [p.id, p])), ctx = { fuel: false, adjusters: {}, moved: {} };
    for (const pa of a.params) {
      const pb = bMap.get(pa.id); if (!pb || pa.derived) continue;
      const changed = String(pa.raw) !== String(pb.raw), ax = pa.axle || '';
      if (pa.role === 'fuel' && U.isNum(pa.num) && U.isNum(pb.num) && Math.abs(pb.num - pa.num) >= 2) ctx.fuel = true;
      if (RH_ADJUST[pa.role]) { ctx.adjusters[ax] = true; if (changed) ctx.moved[ax] = true; }
      if ((pa.role === 'spring' || pa.role === 'thirdSpring') && changed) ctx.moved[ax] = ctx.moved[ax] || 'spring';
    }
    return ctx;
  }
  function knockOn(p, d, ctx) {
    const u = String(p.unit || '').toLowerCase(), m = Math.abs(d), ax = p.axle || '', mm = u === 'mm';
    if (p.role === 'rideHeight') {
      if (m < (mm ? 0.5 : 0.02)) return true;
      if (ctx && ctx.adjusters[ax]) return !ctx.moved[ax];
      return !!(ctx && ctx.fuel && m < (mm ? 1.5 : 0.06));
    }
    const small = ctx && (ctx.fuel || ctx.moved[ax] === true);
    if (p.role === 'camber') return m < 0.05 || !!(small && m < 0.105);
    if (p.role === 'toe') return m < (mm ? 0.05 : 0.005) || !!(small && m < (mm ? 0.105 : 0.0105));
    return false;
  }
  /* Settings that changed between two setups and are not in the judged list: a bar position written "P3", a count of
     clutch plates, a ramp-angle pair, left and right moved opposite ways. Their direction cannot be read, but they
     were changed, so a lap gained in that run is not all down to the settings that can be. Counted per role and axle.
     A pushrod, perch or gap is not counted beside the ride height it moved: that is one change, not two. */
  const NOT_HANDLING = { fuel: 1, fuelWarning: 1, reading: 1, tyreCompound: 1 };
  function unjudged(a, b, judged) {
    if (!a || !b) return 0;
    const bMap = new Map(b.params.map((p) => [p.id, p])), seen = new Set(judged.map((c) => c.role + '|' + (c.axle || ''))), ctx = context(a, b);
    const extra = new Set();
    for (const pa of a.params) {
      const pb = bMap.get(pa.id);
      if (!pb || pa.derived || !pa.role || NOT_HANDLING[pa.role] || String(pa.raw) === String(pb.raw)) continue;
      if (U.isNum(pa.num) && U.isNum(pb.num) && knockOn(pa, pb.num - pa.num, ctx)) continue;
      if (RH_ADJUST[pa.role] && seen.has('rideHeight|' + (pa.axle || ''))) continue;
      const k = pa.role + '|' + (pa.axle || '');
      if (!seen.has(k)) extra.add(k);
    }
    return extra.size;
  }

  function changesBetween(a, b) {
    if (!a || !b) return [];
    const bMap = new Map(b.params.map((p) => [p.id, p])), groups = new Map(), ctx = context(a, b);
    for (const pa of a.params) {
      const pb = bMap.get(pa.id);
      if (!pb || pa.derived || !pa.role || !AD().ROLE[pa.role]) continue;
      let d = null;
      if (GEARING[pa.role]) { const x = gearLength(pa), y = gearLength(pb); if (x != null && y != null) d = y - x; }
      else if (U.isNum(pa.num) && U.isNum(pb.num) && String(pa.unit).toLowerCase() === String(pb.unit).toLowerCase()) d = pb.num - pa.num;
      else if (pa.index != null && pb.index != null) d = pb.index - pa.index;
      else if (TEXT_LEVEL[pa.role]) { const x = level(pa), y = level(pb); if (x != null && y != null) d = y - x; }
      if (!d || Math.abs(d) < 1e-9) continue;
      if (knockOn(pa, d, ctx)) continue; // a reading that followed something else, not a change the driver made
      const key = pa.role + '|' + (pa.axle || '');
      const g = groups.get(key) || { role: pa.role, axle: pa.axle || null, up: 0, down: 0, from: [], to: [] };
      if (d > 0) g.up++; else g.down++;
      g.from.push(pa.raw); g.to.push(pb.raw); groups.set(key, g);
    }
    const out = [];
    for (const g of groups.values()) {
      if (g.up && g.down) continue; // left and right moved opposite ways: no single direction to judge
      const dir = g.up ? '+' : '-';
      out.push({ role: g.role, axle: g.axle, dir, key: AD().blockKey(g.role, g.axle, dir), title: AD().titleFor(g.role, dir, g.axle),
        from: Array.from(new Set(g.from)).join(' / '), to: Array.from(new Set(g.to)).join(' / ') });
    }
    return out;
  }

  /* The rule that makes this change a usual answer to this finding, or null. */
  function ruleMatch(change, f) {
    for (const opt of AD().ruleFor(f)) {
      const axle = (opt.axle === '@' ? f.axle : opt.axle) || null;
      if (opt.role === change.role && axle === change.axle && opt.dir === change.dir) return opt;
      for (const e of AD().equivalents(opt.role, axle, opt.dir)) if (e.role === change.role && (e.axle || null) === change.axle && e.dir === change.dir) return opt;
    }
    return null;
  }
  const addresses = (change, f) => !!ruleMatch(change, f);

  /* ---------- the driver's own reason for a change ---------- */

  const GENERIC = [
    ['g:understeer|entry', 'Understeer on entry'], ['g:understeer|mid', 'Understeer mid-corner'], ['g:understeer|exit', 'Understeer on exit'],
    ['g:oversteer|entry', 'Oversteer on entry'], ['g:oversteer|mid', 'Oversteer mid-corner'], ['g:oversteer|exit', 'Oversteer on exit'],
    ['g:frontLock', 'Front wheels locking'], ['g:rearLock', 'Rear wheels locking'], ['g:wheelspin', 'Traction or wheelspin'],
    ['lap', 'Lap time (top speed, tyres, other)'], ['none', 'Just trying it'],
  ];
  /* What the driver can pick when asked "what was this for?" */
  function intentChoices(before) {
    return ((before && (before.findings || before.tendencies)) || []).map((f) => ({ value: 'f:' + f.id, label: f.title + ' (seen in that run)' }))
      .concat(GENERIC.map(([value, label]) => ({ value, label })));
  }
  const METRIC = { frontLock: 'frontLock', rearLock: 'rearLock', wheelspin: 'rearSpin' };
  function resolveIntent(value, before) {
    if (!value || value === 'none') return null;
    if (value === 'lap') return { id: 'your-lap', kind: 'lap', title: 'Lap time', stated: true };
    if (value.slice(0, 2) === 'f:') {
      const f = ((before.findings || before.tendencies) || []).find((x) => x.id === value.slice(2));
      return f ? Object.assign({ stated: true }, f) : null;
    }
    const k = value.slice(2), parts = k.split('|');
    const f = { id: 'your-' + k, kind: parts[0], stated: true, title: targetText(k).replace(/^./, (c) => c.toUpperCase()) };
    if (parts[1]) { f.phase = parts[1]; f.band = 'all'; } else f.metric = METRIC[k];
    return f;
  }

  /* ---------- how one problem moved ---------- */

  const pct = (v) => { const r = Math.round(v * 100); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r) + '%'; };

  /* word: better | slight (right way, small) | same | worse | overshot | unknown.  gain: improvement, positive is better. */
  function movement(f, before, after, lap) {
    if (f.kind === 'lap') {
      if (!lap || lap.rel == null) return { text: 'no lap times', word: 'unknown', gain: 0 };
      return { text: lap.word === 'same' ? 'no real change' : Math.abs(lap.rel * 100).toFixed(2) + '% ' + lap.word, word: lap.word === 'faster' ? 'better' : lap.word === 'slower' ? 'worse' : 'same', gain: -lap.rel };
    }
    if ((before.v || 0) !== (after.v || 0)) return { text: 'measured differently before an update: open the earlier recording again to compare', word: 'unknown', gain: 0 };
    if (isBalance(f) && before.balance && after.balance && f.phase && f.band) {
      const x = before.balance[f.phase][f.band], y = after.balance[f.phase][f.band];
      if (x != null && y != null) {
        const us = f.kind === 'understeer', gain = us ? x - y : y - x, big = us ? 0.05 : 0.03, small = us ? 0.02 : 0.012;
        // Only "too far" if it started on the problem side and ended up past neutral on the other.
        const over = us ? x > -0.10 && y <= -0.10 : x < 0.25 && y >= 0.25;
        // absent: the telemetry did not show this problem before the change.
        return { text: pct(x) + ' → ' + pct(y), gain, absent: us ? x < 0.10 : x > -0.04, word: over ? 'overshot' : gain >= big ? 'better' : gain >= small ? 'slight' : gain <= -big ? 'worse' : 'same' };
      }
    }
    if (f.metric) {
      const x = (before.metrics || {})[f.metric], y = (after.metrics || {})[f.metric];
      if (!U.isNum(x) || !U.isNum(y)) return { text: 'not measured', word: 'unknown', gain: 0 };
      const gain = x - y;
      return { text: (x * 100).toFixed(1) + '% → ' + (y * 100).toFixed(1) + '% of the time', gain, word: gain >= 0.01 && y <= x * 0.7 ? 'better' : gain <= -0.01 && y >= x * 1.3 ? 'worse' : 'same' };
    }
    const was = (before.findings || before.tendencies || []).find((g) => g.id === f.id), now = (after.findings || after.tendencies || []).find((g) => g.id === f.id);
    if (!was && !now) return { text: 'not seen in either run', word: 'unknown', gain: 0 };
    if (!now) return { text: 'gone', word: 'better', gain: was && U.isNum(was.severity) ? was.severity : 0.3 };
    if (was && U.isNum(was.severity) && U.isNum(now.severity)) {
      const d = was.severity - now.severity;
      return { text: d >= 0.1 ? 'less severe' : d <= -0.1 ? 'more severe' : 'about the same', gain: d, word: d >= 0.1 ? 'better' : d <= -0.1 ? 'worse' : 'same' };
    }
    return { text: 'still there', word: 'same', gain: 0 };
  }

  /* The next thing to try for a problem when this change did nothing: a different kind of setting. */
  function alternative(change, f) {
    for (const opt of AD().ruleFor(f)) if (opt.role !== change.role) return AD().titleFor(opt.role, opt.dir, (opt.axle === '@' ? f.axle : opt.axle) || null);
    return null;
  }

  const RETHINK = {
    asExpected: (c) => (c.time ? 'As expected: ' + sec(c.time.net) + ' faster where it acts.' : 'As expected.'),
    overshot: () => 'Worked, but too far. Go back half the step.',
    notTheLimit: () => 'Problem smaller, lap no faster: it was not what was costing time.',
    paceGain: (c) => 'Worth ' + sec(c.time.net) + ' a lap here.',
    paceLoss: (c) => 'Cost ' + sec(c.time.net) + ' a lap here. Put it back.',
    paceEven: () => 'No net lap time: what one part of the lap gained, another gave back.',
    timeOnly: (c) => sec(c.time.net) + ' faster where it acts, though the problem it was aimed at did not move.',
    fixedButSlower: (c) => 'Problem smaller, but ' + sec(c.time.net) + ' slower where it acts. Not worth it.',
    slower: (c) => sec(c.time.net) + ' slower where it acts, and the problem did not move. Put it back.',
    wrongWay: () => 'Went the wrong way. Put it back; the usual reasoning does not hold here.',
    tooSmall: () => 'Right direction, too small. Try a bigger step.',
    driver: (c) => 'No change, and your laps show ' + lower(c.habit) + ': likely the driving.',
    noLever: (c) => 'No change: this setting does not drive it on this car.' + (c.next ? ' Next: ' + lower(c.next) + '.' : ''),
    unmeasured: () => 'Not measured in these runs, so it cannot be judged.',
    notSeen: () => 'The telemetry did not show that problem before the change. Note what you felt after the next run and it is judged by that.',
    lapOnly: (c, lap) => (c.why === 'none' ? 'No target' : c.why === 'pace' ? 'Made for pace' : 'No reason on record') + ': '
      + (c.time ? (c.time.word === 'same' ? 'no time change where it acts' : sec(c.time.net) + ' ' + c.time.word + ' where it acts') : 'lap ' + (lap.word === 'same' ? 'unchanged' : lap.word))
      + '.' + (c.why === 'unknown' ? ' Next time, note it as your idea with what it is for.' : ''),
    yourCall: (c) => 'Your call' + (c.auto && c.auto !== c.verdict ? ' (telemetry said ' + ({ helped: 'helped', none: 'no clear difference', hurt: 'worse' })[c.auto] + ')' : '') + '.',
  };

  const sec = (v) => Math.abs(v).toFixed(2) + ' s';

  /* Judge every change between two session records of the same car and track.
     notes:   { [changeKey]: { target, verdict } }, what the driver has said about this pair.
     learned: Map targetKey -> [{ key }], answers this car has taught the app before this pair. */
  /* feel: { before, after }, what the driver noted for the two runs ({ felt, ideas }). */
  const FUEL_PER_LITRE = 0.0003;
  /* The typical lap of one run against another: the difference, the part of it the fuel explains, the scatter it has
     to clear, and the verdict. Used wherever two runs are compared, so "faster" means one thing. */
  function lapVerdict(before, after) {
    const paceB = before.medianLap || before.bestLap, paceA = after.medianLap || after.bestLap;
    const rel = paceB && paceA ? (paceA - paceB) / paceB : null;
    // A lighter car is quicker whatever the setup. Lap time against fuel on the clean laps of the real recordings:
    // 0.027% of the lap per litre (Ligier P320) and 0.025% (FIA F4); the BMW hybrid showed no slope. 0.03% is used.
    const fuelDiff = U.isNum(before.fuelAvg) && U.isNum(after.fuelAvg) ? after.fuelAvg - before.fuelAvg : null;
    // The allowance has a direction: a heavier second run that is still quicker is a real gain, and a lighter one has
    // to beat what the fuel alone would give. What the fuel explains is taken off first (fuelShift); because the
    // per-litre figure is uncertain (the cars measured range from none to 0.03%), half of it also widens the floor.
    const fuelShift = fuelDiff != null ? FUEL_PER_LITRE * fuelDiff : 0, fuelBlur = Math.abs(fuelShift);
    // Lap times that vary a lot make a small difference meaningless.
    const noise = Math.max(0.003, ((before.lapSpread || 0) + (after.lapSpread || 0)) / 2 / (paceB || 1)) + 0.5 * fuelBlur;
    const fair = rel == null ? null : rel - fuelShift; // the lap-time change with the fuel taken out
    // A run with fewer than three laps out of traffic keeps every lap (traffic.js); when half or more of them were in traffic the
    // typical lap says less about the setup. The numbers stay as they are: a tow lap was not shown to be quicker.
    const busy = (r) => r.lapBasis === 'all' && r.trafficShare >= 0.5, tb = busy(before), ta = busy(after);
    const out = { before: paceB, after: paceA, rel, fair, word: rel == null ? 'unknown' : fair <= -noise ? 'faster' : fair >= noise ? 'slower' : 'same', noise, noisy: noise > 0.006,
      fuelDiff, fuelShift, fuelBlur, fuelNote: fuelDiff != null && Math.abs(fuelDiff) >= 5 ? 'The runs carried different fuel (' + before.fuelAvg.toFixed(0) + ' L against ' + after.fuelAvg.toFixed(0) + ' L on average), worth about ' + (fuelBlur * (paceB || 0)).toFixed(2) + ' s a lap on its own; that is taken out before the laps are compared.' : '' };
    if (tb || ta) Object.assign(out, { traffic: true, noisy: true, trafficNote: 'Most laps of ' + (tb && ta ? 'both runs were' : tb ? 'the run before were' : 'this run were') + ' driven in traffic, so the lap times say less about the setup.' });
    return out;
  }
  function judge(before, after, setupBefore, setupAfter, notes, learned, feel) {
    const LEARNED = { effect: 'Learned on this car: it cut this problem before.' };
    const match = (c, f) => ruleMatch(c, f) || (learned && (learned.get(targetKey(f)) || []).some((e) => e.key === c.key) ? LEARNED : null);
    const changes = changesBetween(setupBefore, setupAfter), others = unjudged(setupBefore, setupAfter, changes);
    const lap = lapVerdict(before, after), paceB = lap.before, paceA = lap.after, rel = lap.rel;
    // The problems on the car before the change: what the telemetry found, with what the driver felt worked in.
    const fb = feel && feel.before, fa = feel && feel.after;
    const found = STA.feel && fb && fb.felt && fb.felt.length ? STA.feel.merge({ findings: before.findings || before.tendencies || [] }, fb).findings : before.findings || before.tendencies || [];
    // Where the best lap gained or lost time, zone by zone. null for records made before pace profiles were kept.
    const pd = STA.pace ? STA.pace.delta(before.prof, after.prof) : null;
    // A problem the driver felt is judged by what they felt next time, when they noted it; otherwise by the telemetry.
    const moveOf = (f) => ((f.felt || f.agreed) && STA.feel && STA.feel.moved(f, fa)) || movement(f, before, after, lap);
    const withMove = (f, rule) => Object.assign({ id: f.id, title: f.title, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, stated: !!f.stated, felt: !!(f.felt || f.agreed), key: targetKey(f), mechanism: rule ? rule.effect : '' }, moveOf(f));

    for (const c of changes) {
      const note = (notes && notes[c.key]) || {};
      // The driver's own idea, noted with the run before, and made: its reason is the reason.
      const idea = ((fb && fb.ideas) || []).find((i) => i.role === c.role && (i.axle || null) === (c.axle || null) && i.dir === c.dir);
      if (idea) c.yours = true;
      const aimed = idea && !note.target && STA.feel ? STA.feel.aimOf(idea, found) : null;
      const stated = note.target ? resolveIntent(note.target, before) : aimed ? Object.assign({ stated: true }, aimed) : null;
      c.note = note;
      if (note.target === 'none' || (idea && !note.target && idea.for === 'none')) { c.why = 'none'; c.targets = []; }
      else if (idea && !note.target && idea.for === 'pace') { c.why = 'pace'; c.purpose = 'Lap time (your reason)'; c.targets = []; }
      else if (stated) { c.why = 'driver'; c.targets = [withMove(stated, match(c, stated))]; }
      else { c.targets = found.map((f) => [f, match(c, f)]).filter((x) => x[1]).map((x) => withMove(x[0], x[1])); c.why = c.targets.length ? 'app' : 'unknown'; }

      // A wing change that answers no handling problem was made for pace (unless the driver says otherwise):
      // it is judged on lap time alone.
      const aim = !stated && c.why !== 'none' && c.why !== 'pace' && note.target !== 'none' && !c.targets.length && STA.pace ? STA.pace.purpose(c) : null;
      if (aim) { c.why = 'pace'; c.purpose = aim; }
      // Lap time where this change acts. Without pace profiles (older records) the whole lap stands in.
      c.time = pd ? STA.pace.effect(c, changes, pd) : null;
      c.top = pd && STA.pace.AERO[c.role] ? pd.top : null;
      const tw = c.time ? c.time.word : lap.word, byTime = tw === 'faster' ? 'helped' : tw === 'slower' ? 'hurt' : 'none';

      const T = c.targets.filter((t) => t.word !== 'unknown');
      const better = T.some((t) => t.word === 'better' || t.word === 'overshot'), worse = T.some((t) => t.word === 'worse'), slight = T.some((t) => t.word === 'slight');
      c.overshot = T.some((t) => t.word === 'overshot');
      c.shared = changes.length - 1 + others;
      if (c.why === 'pace') { c.verdict = byTime; c.cause = !c.time ? 'lapOnly' : tw === 'faster' ? 'paceGain' : tw === 'slower' ? 'paceLoss' : 'paceEven'; }
      else if (!c.targets.length) { c.verdict = byTime; c.cause = 'lapOnly'; }
      else if (!T.length) { c.verdict = 'none'; c.cause = 'unmeasured'; }
      else if (c.overshot) { c.verdict = tw === 'slower' ? 'hurt' : 'helped'; c.cause = 'overshot'; }
      else if (better && tw === 'faster') { c.verdict = 'helped'; c.cause = 'asExpected'; }
      // Problem smaller but no time gained: with pace data that is not a result. (Older records keep the benefit of the doubt.)
      else if (better && tw === 'same') { c.verdict = c.time ? 'none' : 'helped'; c.cause = c.time ? 'notTheLimit' : 'asExpected'; }
      else if (better) { c.verdict = c.time ? 'hurt' : 'none'; c.cause = c.time ? 'fixedButSlower' : 'notTheLimit'; }
      else if (c.time && tw === 'faster') { c.verdict = 'helped'; c.cause = 'timeOnly'; }
      else if (worse) { c.verdict = 'hurt'; c.cause = 'wrongWay'; }
      else if (c.time && tw === 'slower') { c.verdict = 'hurt'; c.cause = 'slower'; }
      else if (slight) { c.verdict = 'none'; c.cause = 'tooSmall'; }
      else {
        c.verdict = 'none';
        const habit = (after.habits || []).find((h) => T.some((t) => t.key === h.relates));
        if (T.every((t) => t.stated && t.absent && !t.byFeel)) c.cause = 'notSeen';
        else if (habit) { c.cause = 'driver'; c.habit = habit.title; }
        else { c.cause = 'noLever'; c.next = alternative(c, T[0]); }
      }
      // The driver can overrule the telemetry: they felt what a few laps of numbers may not show.
      if (note.verdict && note.verdict !== c.verdict) { c.auto = c.verdict; c.verdict = note.verdict; c.cause = 'yourCall'; }
      else if (note.verdict) c.confirmed = true;
      c.rethink = RETHINK[c.cause](c, lap);
      c.confidence = c.shared > 0 || lap.noisy ? 'low' : 'medium';
      // For the tallies, a pace change's target is the lap time itself.
      if (c.why === 'pace' && c.time) c.targets.push({ id: 'pace', key: 'pace', kind: 'pace', title: 'Lap time', stated: false, mechanism: c.purpose, text: c.time.text, gain: -c.time.net, word: tw === 'faster' ? 'better' : tw === 'slower' ? 'worse' : 'same' });
    }

    // Problems that got better although nothing was aimed at them: an unexpected gain, credited to what changed.
    const bonus = [];
    if (changes.length) for (const f of found) {
      if (changes.some((c) => c.targets.some((t) => t.id === f.id) || match(c, f))) continue;
      const m = moveOf(f);
      if (m.word === 'better') bonus.push(Object.assign({ id: f.id, title: f.title, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, key: targetKey(f), credit: changes.map((c) => c.key) }, m));
    }
    return { changes, others, lap, bonus, pace: pd };
  }

  /* Lap times are compared only between runs in comparable weather (js/model/weather.js); a summary saved before
     weather was recorded has none and is comparable with everything. */
  const sameWeather = (a, b) => (STA.weather ? STA.weather.comparable(a, b) : true);

  /* Consecutive sessions with the same car at the same track that used different setups, in comparable weather. */
  function pairs(summaries, setups, q) {
    const byId = new Map(setups.map((s) => [s.id, s])), tracks = new Map();
    for (const s of summaries) {
      if (s.sim !== q.sim || !STA.library.sameCar(s.car, q.car) || !s.setupId || !s.bestLap || !byId.has(s.setupId)) continue;
      if (q.track && !STA.library.sameTrack(s.track, q.track)) continue;
      const k = U.slug(s.track); (tracks.get(k) || tracks.set(k, []).get(k)).push(s);
    }
    const out = [];
    for (const list of tracks.values()) {
      list.sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0));
      for (let i = 1; i < list.length; i++) {
        if (list[i].setupId === list[i - 1].setupId) continue;
        if (!sameWeather(list[i - 1].weather, list[i].weather)) continue; // a wet run and a dry run are not compared for lap time
        out.push({ before: list[i - 1], after: list[i], setupBefore: byId.get(list[i - 1].setupId), setupAfter: byId.get(list[i].setupId) });
      }
    }
    return out.sort((a, b) => (a.after.recordedAt || 0) - (b.after.recordedAt || 0));
  }

  /* How each setting has moved over the sessions leading up to this one, same car and track:
       "role|axle" -> { role, axle, dir, n, from, to, then, when }
     n counts changes the same way in a row (a change the other way starts the count again), from and
     to are the values before the first and after the last of them, and `then` is the record of the
     session before the first. Only sessions up to this one count, so looking back at an older run
     is not answered with what came later. The advisor uses it to stop repeating a change that is
     not working and to offer one back when the car has got worse since (advisor.js). */
  /* The laps now against the laps before a setting began to move. "Faster" is the verdict every other comparison uses
     (the typical lap quicker by more than the scatter of the two runs, fuel taken out), with the best lap not clearly
     slower (a quarter of a percent): a tidier run that has lost its pace does not count. `inside` is a typical lap
     that is quicker by a tenth of a percent or more but not by more than the scatter. `secs` is what the stopwatch
     shows on a typical lap, with no fuel allowance, because that is the figure quoted to the driver. */
  function lapSince(then, now) {
    if (!then || !now) return null;
    const v = lapVerdict(then, now);
    if (v.rel == null) return null;
    const best = then.bestLap && now.bestLap ? (now.bestLap - then.bestLap) / then.bestLap - v.fuelShift : null;
    const bestOk = best == null || best <= 0.0025;
    return { median: v.fair, best, noise: v.noise, word: v.word, secs: v.after - v.before,
      faster: v.word === 'faster' && bestOk, slower: v.word === 'slower' && (best == null || best >= -0.0025),
      // quicker on the stopwatch but inside the scatter: worth saying, not worth acting on
      inside: v.word === 'same' && v.fair <= -0.001 && bestOk };
  }

  function trail(summaries, setups, session) {
    const out = new Map();
    if (!session || !session.setup) return out;
    const byId = new Map(setups.map((s) => [s.id, s]));
    const q = { sim: session.meta.sim, car: session.meta.car, track: session.trackName }, wx = session.meta.weather;
    // Runs with a timed lap only: one stored from an out-lap has no pace and no findings to compare with.
    // Only runs in weather comparable with this one: lap times are not compared across weather.
    const mine = summaries.filter((s) => s.sim === q.sim && STA.library.sameCar(s.car, q.car) && STA.library.sameTrack(s.track, q.track) && s.setupId && byId.has(s.setupId) && (s.bestLap || s.id === session.id)
      && (s.id === session.id || sameWeather(s.weather, wx)))
      .sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0));
    const at = mine.findIndex((s) => s.id === session.id);
    for (let i = 1; i <= at; i++) {
      if (mine[i].setupId === mine[i - 1].setupId) continue;
      for (const c of changesBetween(byId.get(mine[i - 1].setupId), byId.get(mine[i].setupId))) {
        const k = c.role + '|' + (c.axle || ''), e = out.get(k);
        if (e && e.dir === c.dir) { e.n++; e.to = c.to; e.iLast = i; }
        else out.set(k, { role: c.role, axle: c.axle, dir: c.dir, n: 1, from: c.from, to: c.to, then: mine[i - 1], when: mine[i].recordedAt || 0, iLast: i });
      }
    }
    // What the stopwatch says since each of those moves began (advisor.js: a move the laps have rewarded is not
    // reversed): this run against the run before the move, and, so that a move is not credited with a gain that
    // came later from something else, the run in which the last step was made against the run before it.
    if (at >= 0) for (const e of out.values()) {
      e.lap = lapSince(e.then, mine[at]);
      e.own = lapSince(mine[e.iLast - 1], mine[e.iLast]);
    }
    return out;
  }

  const runs = (n) => (n === 1 ? '1 run' : n + ' runs');
  const sure = (n, clean) => (n >= 4 && clean ? 'high' : n >= 2 ? 'medium' : 'low');

  /* Everything the app has worked out about one car from its before/after pairs.
       stats  Map "role|axle|dir" -> { tried, helped, none, hurt, trials[], by: { [targetKey]: { tried, helped, none, hurt, gain, last } } }
       links  Map targetKey -> [{ key, role, axle, dir, n, weight }]   changes that fixed a problem they were not aimed at
       relay  [{ kind, text, confidence, when }]                       the same, in sentences, newest first
       judged Map afterSessionId -> the judged pair that led into that session
     reasons: { [afterSessionId]: { [changeKey]: { target, verdict } } } */
  function knowledge(summaries, setups, q, reasons, feel) {
    const stats = new Map(), links = new Map(), lapGains = [], judged = new Map();
    // A link counts once it has one clean result (the only change) or two shared ones,
    // and stops counting if the same change has since failed for that problem.
    const active = () => {
      const out = new Map();
      for (const [k, list] of links) {
        const keep = list.filter((e) => { const b = stats.get(e.key) && stats.get(e.key).by[k]; return e.weight >= 1 - 1e-9 && !(b && b.helped === 0 && b.hurt + b.none >= 1); }).sort((a, b) => b.weight - a.weight);
        if (keep.length) out.set(k, keep);
      }
      return out;
    };
    // dead: no effect at all (as opposed to "problem smaller but no time gained" or "step too small").
    const DEAD = { noLever: 1, driver: 1, paceEven: 1, lapOnly: 1 };
    const stat = (c) => stats.get(c.key) || stats.set(c.key, { title: c.title, tried: 0, helped: 0, none: 0, hurt: 0, dead: 0, time: 0, timed: 0, trials: [], by: {} }).get(c.key);
    /* What the lap time did after every change, whatever the change was for and however many were made together.
       This is the record the advice must not argue with: a change that was followed by faster laps is not
       reversed on the strength of a general rule. A change made with k others counts 1/k.
         key -> { title, role, axle, dir, faster, slower, same, net (seconds a lap, weighted), n, trials: [...] } */
    const lapEv = new Map();
    /* The driver's pace at this track before a run, from two earlier runs or more with at least three timed laps,
       each put on the fuel of the run being judged: the best typical lap (a gain has to beat it) and the middle one
       (a loss has to be worse than it). Both tests are there for the same reason: the run before is one sample. */
    const level = (run) => {
      const before = summaries.filter((s) => s.sim === q.sim && STA.library.sameCar(s.car, q.car) && STA.library.sameTrack(s.track, run.track) && (s.recordedAt || 0) < (run.recordedAt || 0) && s.medianLap && s.lapSpread != null
        && sameWeather(s.weather, run.weather))
        .map((s) => s.medianLap * (1 + (U.isNum(s.fuelAvg) && U.isNum(run.fuelAvg) ? FUEL_PER_LITRE * (run.fuelAvg - s.fuelAvg) : 0)));
      return before.length >= 2 ? { best: Math.min(...before), typical: U.median(before) } : null;
    };
    for (const p of pairs(summaries, setups, { sim: q.sim, car: q.car })) {
      const j = judge(p.before, p.after, p.setupBefore, p.setupAfter, reasons && reasons[p.after.id], active(), feelPair(feel, p)), when = p.after.recordedAt || 0;
      judged.set(p.after.id, Object.assign({ pair: p }, j));
      if (j.lap.rel != null) for (const c of j.changes) {
        const e = lapEv.get(c.key) || lapEv.set(c.key, { key: c.key, title: c.title, role: c.role, axle: c.axle || null, dir: c.dir, faster: 0, slower: 0, same: 0, net: 0, n: 0, trials: [], tracks: {} }).get(c.key);
        // The lap as a whole has to clear the noise floor and the fuel allowance first (judge); only then does the
        // time where the change acts decide which way it counts.
        let word = j.lap.word === 'same' ? 'same' : c.time ? c.time.word : j.lap.word;
        // A gain counts only when it beats the best typical lap already set at this track: quicker than a poor run
        // before it, but no quicker than two runs ago, is getting back to where the driver was.
        // "Beats" means by half the scatter or 0.15%, whichever is more: 0.03 s under an earlier run is the same pace.
        const lv = level(p.after), margin = Math.max(0.0015, j.lap.noise / 2);
        if (word === 'faster' && lv && p.after.medianLap > lv.best * (1 - margin)) word = 'same';
        // And a loss only when it is worse than the driver's usual pace there: slower than one very good run is not.
        if (word === 'slower' && lv && p.after.medianLap < lv.typical * (1 + margin)) word = 'same';
        const made = j.changes.length + j.others;
        const w = 1 / made, secs = c.time ? c.time.net : j.lap.after - j.lap.before;
        // The same record per track: wing and gearing answers do not carry from one circuit to another (see advisor.js).
        const tk = U.slug(p.after.track || ''), et = e.tracks[tk] || (e.tracks[tk] = { key: c.key, title: c.title, role: c.role, axle: c.axle || null, dir: c.dir, faster: 0, slower: 0, same: 0, net: 0, n: 0, trials: [] });
        const trial = { when: p.after.recordedAt || 0, track: p.after.track, word, secs, shared: made - 1, from: c.from, to: c.to };
        for (const x of [e, et]) { if (word === 'faster' || word === 'slower' || word === 'same') { x[word] += w; x.n++; if (word !== 'same') x.net += w * secs; } x.trials.push(trial); }
      }
      for (const c of j.changes) {
        if (c.cause === 'unmeasured' || c.cause === 'notSeen') continue;
        // A change that was not aimed at anything is only counted when it was the only change,
        // because then the lap time at least has a single explanation.
        if (!c.targets.length && c.cause !== 'yourCall' && (c.shared > 0 || c.verdict === 'none')) continue;
        const st = stat(c);
        const dead = c.verdict === 'none' && DEAD[c.cause] ? 1 : 0, net = c.time ? c.time.net : null;
        st.tried++; st[c.verdict]++; st.dead += dead;
        if (net != null) { st.time += net; st.timed++; }
        st.trials.push({ track: p.after.track, when, verdict: c.verdict, cause: c.cause, shared: c.shared, net, text: c.time ? c.time.text : '', top: c.top, from: c.from, to: c.to });
        for (const t of c.targets) {
          const b = st.by[t.key] || (st.by[t.key] = { tried: 0, helped: 0, none: 0, hurt: 0, dead: 0, gain: 0, time: 0, timed: 0, balance: t.kind === 'understeer' || t.kind === 'oversteer', last: null, when: 0, clean: true });
          b.tried++; b[c.verdict]++; b.dead += dead; b.gain += t.gain || 0; b.last = c.cause; b.when = when; if (c.shared > 0) b.clean = false;
          if (net != null) { b.time += net; b.timed++; }
        }
        if (!c.targets.length && c.shared === 0 && c.verdict === 'helped' && j.lap.rel != null) lapGains.push({ key: c.key, title: c.title, rel: j.lap.rel, track: p.after.track, when });
      }
      for (const b of j.bonus) for (const key of b.credit) {
        const c = j.changes.find((x) => x.key === key), list = links.get(b.key) || links.set(b.key, []).get(b.key);
        const e = list.find((x) => x.key === key) || list[list.push({ key, role: c.role, axle: c.axle, dir: c.dir, title: c.title, n: 0, weight: 0, when: 0 }) - 1];
        e.n++; e.weight += 1 / b.credit.length; e.when = when;
      }
    }
    const live = active();

    const relay = [];
    for (const [k, list] of live) for (const e of list) relay.push({ kind: 'new', when: e.when, confidence: sure(e.n, e.weight >= e.n),
      text: 'New: ' + lower(e.title) + ' also cut ' + targetText(k) + ' (' + runs(e.n) + '). Now offered for it.' });
    for (const st of stats.values()) for (const k of Object.keys(st.by)) {
      const b = st.by[k], title = st.title, per = b.balance && b.tried ? ' About ' + Math.abs(Math.round(b.gain / b.tried * 100)) + ' points a run.' : '';
      const worth = b.timed && Math.abs(b.time / b.timed) >= 0.03 ? ' ' + sec(b.time / b.timed) + ' a lap ' + (b.time < 0 ? 'faster' : 'slower') + ' where it acts.' : '';
      if (k === 'pace') {
        // A wing trade depends on the track and on the level it was made from, so each step is reported
        // on its own (the latest result for the same step at the same track), most recent first.
        const steps = new Map();
        for (const x of st.trials.filter((x) => x.net != null).sort((x, y) => x.when - y.when)) { const k = x.track + '|' + x.from + '|' + x.to, was = steps.get(k); steps.set(k, Object.assign({}, x, { n: (was ? was.n : 0) + 1, clean: (!was || was.clean) && !x.shared })); }
        for (const x of Array.from(steps.values()).sort((x, y) => y.when - x.when).slice(0, 4)) {
          relay.push({ kind: x.verdict === 'helped' ? 'works' : x.verdict === 'hurt' ? 'fails' : 'mixed', when: x.when, confidence: x.n === 1 && x.clean && Math.abs(x.net) >= 0.15 ? 'medium' : sure(x.n, x.clean), top: x.top,
            text: title + (x.from && x.to ? ' ' + x.from + ' → ' + x.to : '') + ' at ' + x.track + ': ' + (x.verdict === 'none' ? 'no net lap time' : sec(x.net) + ' a lap ' + (x.net < 0 ? 'faster' : 'slower')) + ' (' + x.text + ').' + (x.verdict === 'hurt' ? ' Put it back.' : '') });
        }
        continue;
      }
      if (b.helped && b.helped >= b.none + b.hurt) relay.push({ kind: 'works', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' works for ' + targetText(k) + ' (' + b.helped + ' of ' + runs(b.tried) + ').' + (b.gain > 0 ? per : '') + worth + ' Ranked higher.' });
      else if (b.hurt && !b.helped) relay.push({ kind: 'fails', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' made ' + targetText(k) + ' worse (' + runs(b.tried) + ').' + (b.hurt + b.none >= 2 ? ' Listed last.' : '') });
      else if (!b.helped && b.last === 'tooSmall') relay.push({ kind: 'size', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' moves ' + targetText(k) + ' the right way, but one step was too small. A bigger step is offered.' });
      else if (!b.helped && b.last === 'notTheLimit') relay.push({ kind: 'mixed', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' reduces ' + targetText(k) + ', but the lap was no faster (' + runs(b.tried) + '). That problem is not what is costing time.' });
      else if (!b.helped) relay.push({ kind: 'fails', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' does not move ' + targetText(k) + ' (' + runs(b.tried) + ').' + (b.dead + b.hurt >= 2 ? ' Listed last.' : ' One more like this and it is listed last.') });
      else relay.push({ kind: 'mixed', when: b.when, confidence: 'low', text: title + ' is mixed for ' + targetText(k) + ' (' + b.helped + ' of ' + runs(b.tried) + ' helped).' });
    }
    for (const g of lapGains) relay.push({ kind: 'lap', when: g.when, confidence: 'low', text: g.title + ' on its own: lap ' + Math.abs(g.rel * 100).toFixed(2) + '% faster at ' + g.track + '.' });
    const order = { new: 0, works: 1, size: 2, fails: 3, mixed: 4, lap: 5 };
    relay.sort((a, b) => order[a.kind] - order[b.kind] || b.when - a.when);
    for (const e of lapEv.values()) {
      if (AD().TRACK_BOUND[e.role]) continue; // wing and gearing: said per track on the advice tab, not as a rule for the car
      const lead = e.faster - e.slower, last = e.trials[e.trials.length - 1];
      // The same test the advice uses (advisor.js): a lead of one, the seconds agreeing with it, the latest result not against it.
      if (Math.abs(lead) < AD().LAP_HOLD || e.n < 2 || (lead > 0) !== (e.net < 0) || (lead > 0 ? last.word === 'slower' : last.word === 'faster')) continue;
      const per = Math.abs(e.net) / Math.max(1e-9, e.faster + e.slower);
      relay.push({ kind: lead > 0 ? 'works' : 'fails', when: last.when, confidence: e.trials.every((t) => !t.shared) ? sure(e.n, true) : 'low',
        text: e.title + ': followed by ' + (lead > 0 ? 'faster' : 'slower') + ' laps on this car (' + sec(per) + ' a lap, ' + runs(e.n) + (e.trials.some((t) => t.shared) ? ', with other changes' : '') + '). '
          + (lead > 0 ? 'The opposite is left out unless the problem it answers is measured to cost time.' : 'Left out unless the problem it answers is measured to cost time.') });
    }
    relay.sort((a, b) => order[a.kind] - order[b.kind] || b.when - a.when);
    return { stats, links: live, relay, judged, lapEvidence: lapEv };
  }

  /* Kept for callers that only want the tallies. */
  const outcomes = (summaries, setups, q, reasons, feel) => knowledge(summaries, setups, q, reasons, feel).stats;
  function feelPair(feel, p) { return feel ? { before: feel[p.before.id] || null, after: feel[p.after.id] || null } : null; }

  /* The change that led into this session, judged. null when there is no earlier session
     with this car at this track. */
  function review(summaries, setups, session, reasons, feel) {
    if (!session || !session.setup) return null;
    const q = { sim: session.meta.sim, car: session.meta.car, track: session.trackName };
    const mine = summaries.filter((s) => s.sim === q.sim && STA.library.sameCar(s.car, q.car) && STA.library.sameTrack(s.track, q.track) && s.bestLap)
      .sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0));
    const at = mine.findIndex((s) => s.id === session.id);
    if (at < 0) return null;
    if (at === 0) return { first: true, sessions: mine.length };
    const after = mine[at], before = mine[at - 1], byId = new Map(setups.map((s) => [s.id, s]));
    // The run before was in different weather: nothing about the change can be read from the laps or the findings.
    if (!sameWeather(before.weather, after.weather)) return { otherWeather: true, before, after, sessions: mine.length };
    if (before.setupId === after.setupId) return { sameSetup: true, before, after, sessions: mine.length };
    const a = byId.get(before.setupId), b = byId.get(after.setupId);
    if (!a || !b) return null;
    // Judged with what the app knew about this car at that point, the same way the tallies are built.
    const j = knowledge(summaries, setups, q, reasons, feel).judged.get(after.id) || judge(before, after, a, b, reasons && reasons[after.id], null, feelPair(feel, { before, after }));
    return { before, after, setupBefore: a, setupAfter: b, changes: j.changes, lap: j.lap, bonus: j.bonus, pace: j.pace, sessions: mine.length, choices: intentChoices(before), feltBefore: !!(feel && feel[before.id] && feel[before.id].felt && feel[before.id].felt.length), feltAfter: !!(feel && feel[after.id] && feel[after.id].felt && feel[after.id].felt.length) };
  }

  STA.learning = { snapshot, changesBetween, unjudged, addresses, judge, pairs, trail, lapSince, lapVerdict, SNAPSHOT_V, outcomes, knowledge, review, intentChoices, targetKey, targetText };
})(typeof window !== 'undefined' ? window : globalThis);
