(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;
  const AD = () => STA.advisor;

  const isBalance = (f) => f.kind === 'understeer' || f.kind === 'oversteer';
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

  const SNAPSHOT_V = 7;

  function snapshot(session, an, tech) {
    const all = session.laps.filter((l) => l.complete && l.valid), kept = STA.traffic ? STA.traffic.prefer(all) : { laps: all, basis: 'all', left: 0 };
    const timed = kept.laps.map((l) => l.time).sort((a, b) => a - b);
    const near = timed.filter((t) => t <= timed[0] * 1.03);
    const busy = STA.traffic ? all.filter((l) => !STA.traffic.counts(l)).length : 0;
    const out = { v: SNAPSHOT_V, prof: STA.pace ? STA.pace.profile(session, an && an.balance ? an.balance.gmax : null) : null, medianLap: near.length ? U.median(near) : null, lapSpread: near.length >= 3 ? U.std(near) : null,
      lapBasis: kept.basis, lapsLeft: kept.left, trafficShare: all.length ? +(busy / all.length).toFixed(3) : 0, findings: [], balance: null, metrics: {}, habits: [] };
    if (!an) return out;
    if (session.ch && session.ch.fuel && STA.cost) { const cl = STA.cost.cleanLaps(session); if (cl.length) out.fuelAvg = +(cl.reduce((a, l) => a + l.fuel, 0) / cl.length).toFixed(2); }
    out.findings = an.findings.map((f) => Object.assign({ id: f.id, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, title: f.title, severity: +f.severity.toFixed(3) },
      f.raw != null ? { raw: +f.raw.toFixed(3) } : null, f.cause ? { cause: f.cause } : null, f.withSlide ? { withSlide: true } : null));
    out.tendencies = out.findings;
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
    if (tech) out.habits = tech.items.filter((x) => x.relates).map((x) => ({ relates: x.relates, title: x.title }));
    return out;
  }

  const TEXT_LEVEL = { rearAeroPart: 1, frontAeroPart: 1, aeroTrim: 1 };
  function level(p) {
    const s = String(p.raw).toLowerCase();
    if (/^\s*(none|off|no)\b/.test(s)) return 0;
    if (/low/.test(s)) return 1;
    if (/med/.test(s)) return 2;
    if (/high/.test(s)) return 3;
    return U.isNum(p.num) ? p.num : null;
  }

  const GEARING = { gear: 1, finalDrive: 1 };
  function gearLength(p) {
    const s = String(p.raw).toLowerCase();
    if (/\bshort/.test(s)) return 0;
    if (/\b(standard|medium|normal)/.test(s)) return 1;
    if (/\b(tall|long)/.test(s)) return 2;
    const m = /(\d+\.\d+)/.exec(s);
    return m && !/km\/h|mph/.test(s) ? -parseFloat(m[1]) : null;
  }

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
      else if (pa.role === 'arb' && pa.index == null) { const x = STA.setup.amount(pa), y = STA.setup.amount(pb); if (x != null && y != null) d = y - x; }
      else if (U.isNum(pa.num) && U.isNum(pb.num) && String(pa.unit).toLowerCase() === String(pb.unit).toLowerCase()) d = STA.setup.amount(pb) - STA.setup.amount(pa);
      else if (pa.index != null && pb.index != null) d = pb.index - pa.index;
      else if (TEXT_LEVEL[pa.role]) { const x = level(pa), y = level(pb); if (x != null && y != null) d = y - x; }
      if (!d || Math.abs(d) < 1e-9) continue;
      if (knockOn(pa, d, ctx)) continue;
      const key = pa.role + '|' + (pa.axle || '');
      const g = groups.get(key) || { role: pa.role, axle: pa.axle || null, up: 0, down: 0, from: [], to: [] };
      if (d > 0) g.up++; else g.down++;
      g.from.push(pa.raw); g.to.push(pb.raw); groups.set(key, g);
    }
    const out = [];
    for (const g of groups.values()) {
      if (g.up && g.down) continue;
      const dir = g.up ? '+' : '-';
      out.push({ role: g.role, axle: g.axle, dir, key: AD().blockKey(g.role, g.axle, dir), title: AD().titleFor(g.role, dir, g.axle),
        from: Array.from(new Set(g.from)).join(' / '), to: Array.from(new Set(g.to)).join(' / ') });
    }
    return out;
  }

  function ruleMatch(change, f) {
    for (const opt of AD().ruleFor(f)) {
      const axle = (opt.axle === '@' ? f.axle : opt.axle) || null;
      if (opt.role === change.role && axle === change.axle && opt.dir === change.dir) return opt;
      for (const e of AD().equivalents(opt.role, axle, opt.dir)) if (e.role === change.role && (e.axle || null) === change.axle && e.dir === change.dir) return opt;
    }
    return null;
  }
  const addresses = (change, f) => !!ruleMatch(change, f);

  const GENERIC = [
    ['g:understeer|entry', 'Understeer on entry'], ['g:understeer|mid', 'Understeer mid-corner'], ['g:understeer|exit', 'Understeer on exit'],
    ['g:oversteer|entry', 'Oversteer on entry'], ['g:oversteer|mid', 'Oversteer mid-corner'], ['g:oversteer|exit', 'Oversteer on exit'],
    ['g:frontLock', 'Front wheels locking'], ['g:rearLock', 'Rear wheels locking'], ['g:wheelspin', 'Traction or wheelspin'],
    ['lap', 'Lap time (top speed, tyres, other)'], ['none', 'Just trying it'],
  ];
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

  const pct = (v) => { const r = Math.round(v * 100); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r) + '%'; };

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
        const over = us ? x > -0.10 && y <= -0.10 : x < 0.25 && y >= 0.25;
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

  const FUEL_PER_LITRE = 0.0003;
  function lapVerdict(before, after) {
    const paceB = before.medianLap || before.bestLap, paceA = after.medianLap || after.bestLap;
    const rel = paceB && paceA ? (paceA - paceB) / paceB : null;
    const fuelDiff = U.isNum(before.fuelAvg) && U.isNum(after.fuelAvg) ? after.fuelAvg - before.fuelAvg : null;
    const fuelShift = fuelDiff != null ? FUEL_PER_LITRE * fuelDiff : 0, fuelBlur = Math.abs(fuelShift);
    const noise = Math.max(0.003, ((before.lapSpread || 0) + (after.lapSpread || 0)) / 2 / (paceB || 1)) + 0.5 * fuelBlur;
    const fair = rel == null ? null : rel - fuelShift;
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
    const fb = feel && feel.before, fa = feel && feel.after;
    const found = STA.feel && fb && fb.felt && fb.felt.length ? STA.feel.merge({ findings: before.findings || before.tendencies || [] }, fb).findings : before.findings || before.tendencies || [];
    const pd = STA.pace ? STA.pace.delta(before.prof, after.prof) : null;
    const moveOf = (f) => ((f.felt || f.agreed) && STA.feel && STA.feel.moved(f, fa)) || movement(f, before, after, lap);
    const withMove = (f, rule) => Object.assign({ id: f.id, title: f.title, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, stated: !!f.stated, felt: !!(f.felt || f.agreed), key: targetKey(f), mechanism: rule ? rule.effect : '' }, moveOf(f));

    for (const c of changes) {
      const note = (notes && notes[c.key]) || {};
      const idea = ((fb && fb.ideas) || []).find((i) => i.role === c.role && (i.axle || null) === (c.axle || null) && i.dir === c.dir);
      if (idea) c.yours = true;
      const aimed = idea && !note.target && STA.feel ? STA.feel.aimOf(idea, found) : null;
      const stated = note.target ? resolveIntent(note.target, before) : aimed ? Object.assign({ stated: true }, aimed) : null;
      c.note = note;
      if (note.target === 'none' || (idea && !note.target && idea.for === 'none')) { c.why = 'none'; c.targets = []; }
      else if (idea && !note.target && idea.for === 'pace') { c.why = 'pace'; c.purpose = 'Lap time (your reason)'; c.targets = []; }
      else if (stated) { c.why = 'driver'; c.targets = [withMove(stated, match(c, stated))]; }
      else { c.targets = found.map((f) => [f, match(c, f)]).filter((x) => x[1]).map((x) => withMove(x[0], x[1])); c.why = c.targets.length ? 'app' : 'unknown'; }

      const aim = !stated && c.why !== 'none' && c.why !== 'pace' && note.target !== 'none' && !c.targets.length && STA.pace ? STA.pace.purpose(c) : null;
      if (aim) { c.why = 'pace'; c.purpose = aim; }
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
      if (note.verdict && note.verdict !== c.verdict) { c.auto = c.verdict; c.verdict = note.verdict; c.cause = 'yourCall'; }
      else if (note.verdict) c.confirmed = true;
      c.rethink = RETHINK[c.cause](c, lap);
      c.confidence = c.shared > 0 || lap.noisy ? 'low' : 'medium';
      if (c.why === 'pace' && c.time) c.targets.push({ id: 'pace', key: 'pace', kind: 'pace', title: 'Lap time', stated: false, mechanism: c.purpose, text: c.time.text, gain: -c.time.net, word: tw === 'faster' ? 'better' : tw === 'slower' ? 'worse' : 'same' });
    }

    const bonus = [];
    if (changes.length) for (const f of found) {
      if (changes.some((c) => c.targets.some((t) => t.id === f.id) || match(c, f))) continue;
      const m = moveOf(f);
      if (m.word === 'better') bonus.push(Object.assign({ id: f.id, title: f.title, kind: f.kind, phase: f.phase, band: f.band, axle: f.axle, key: targetKey(f), credit: changes.map((c) => c.key) }, m));
    }
    return { changes, others, lap, bonus, pace: pd };
  }

  const sameWeather = (a, b) => (STA.weather ? STA.weather.comparable(a, b) : true);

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
        if (!sameWeather(list[i - 1].weather, list[i].weather)) continue;
        out.push({ before: list[i - 1], after: list[i], setupBefore: byId.get(list[i - 1].setupId), setupAfter: byId.get(list[i].setupId) });
      }
    }
    return out.sort((a, b) => (a.after.recordedAt || 0) - (b.after.recordedAt || 0));
  }

  function lapSince(then, now) {
    if (!then || !now) return null;
    const v = lapVerdict(then, now);
    if (v.rel == null) return null;
    const best = then.bestLap && now.bestLap ? (now.bestLap - then.bestLap) / then.bestLap - v.fuelShift : null;
    const bestOk = best == null || best <= 0.0025;
    return { median: v.fair, best, noise: v.noise, word: v.word, secs: v.after - v.before,
      faster: v.word === 'faster' && bestOk, slower: v.word === 'slower' && (best == null || best >= -0.0025),
      inside: v.word === 'same' && v.fair <= -0.001 && bestOk };
  }

  function trail(summaries, setups, session) {
    const out = new Map();
    if (!session || !session.setup) return out;
    const byId = new Map(setups.map((s) => [s.id, s]));
    const q = { sim: session.meta.sim, car: session.meta.car, track: session.trackName }, wx = session.meta.weather;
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
    if (at >= 0) for (const e of out.values()) {
      e.lap = lapSince(e.then, mine[at]);
      e.own = lapSince(mine[e.iLast - 1], mine[e.iLast]);
      const a = byId.get(e.then.setupId), b = byId.get(mine[at].setupId), ch = changesBetween(a, b);
      e.made = ch.length + unjudged(a, b, ch);
    }
    return out;
  }

  const runs = (n) => (n === 1 ? '1 run' : n + ' runs');
  const sure = (n, clean) => (n >= 4 && clean ? 'high' : n >= 2 ? 'medium' : 'low');

  const FEW_CHANGES = 2;
  function knowledge(summaries, setups, q, reasons, feel) {
    const stats = new Map(), links = new Map(), lapGains = [], judged = new Map();
    const active = () => {
      const out = new Map();
      for (const [k, list] of links) {
        const keep = list.filter((e) => { const b = stats.get(e.key) && stats.get(e.key).by[k]; return e.weight >= 1 - 1e-9 && !(b && b.helped === 0 && b.hurt + b.none >= 1); }).sort((a, b) => b.weight - a.weight);
        if (keep.length) out.set(k, keep);
      }
      return out;
    };
    const DEAD = { noLever: 1, driver: 1, paceEven: 1, lapOnly: 1 };
    const stat = (c) => stats.get(c.key) || stats.set(c.key, { title: c.title, tried: 0, helped: 0, none: 0, hurt: 0, dead: 0, time: 0, timed: 0, trials: [], by: {} }).get(c.key);
    const lapEv = new Map();
    const level = (run) => {
      const before = summaries.filter((s) => s.sim === q.sim && STA.library.sameCar(s.car, q.car) && STA.library.sameTrack(s.track, run.track) && (s.recordedAt || 0) < (run.recordedAt || 0) && s.medianLap && s.lapSpread != null
        && sameWeather(s.weather, run.weather))
        .map((s) => s.medianLap * (1 + (U.isNum(s.fuelAvg) && U.isNum(run.fuelAvg) ? FUEL_PER_LITRE * (run.fuelAvg - s.fuelAvg) : 0)));
      return before.length >= 2 ? { best: Math.min(...before), typical: U.median(before) } : null;
    };
    for (const p of pairs(summaries, setups, { sim: q.sim, car: q.car })) {
      const j = judge(p.before, p.after, p.setupBefore, p.setupAfter, reasons && reasons[p.after.id], active(), feelPair(feel, p)), when = p.after.recordedAt || 0;
      const made = j.changes.length + j.others;
      judged.set(p.after.id, Object.assign({ pair: p, counted: made <= FEW_CHANGES }, j));
      if (made > FEW_CHANGES) continue;
      if (j.lap.rel != null) for (const c of j.changes) {
        const e = lapEv.get(c.key) || lapEv.set(c.key, { key: c.key, title: c.title, role: c.role, axle: c.axle || null, dir: c.dir, faster: 0, slower: 0, same: 0, net: 0, n: 0, trials: [], tracks: {} }).get(c.key);
        let word = j.lap.word === 'same' ? 'same' : c.time ? c.time.word : j.lap.word;
        const lv = level(p.after), margin = Math.max(0.0015, j.lap.noise / 2);
        if (word === 'faster' && lv && p.after.medianLap > lv.best * (1 - margin)) word = 'same';
        if (word === 'slower' && lv && p.after.medianLap < lv.typical * (1 + margin)) word = 'same';
        const w = 1 / made, secs = c.time ? c.time.net : j.lap.after - j.lap.before;
        const tk = U.slug(p.after.track || ''), et = e.tracks[tk] || (e.tracks[tk] = { key: c.key, title: c.title, role: c.role, axle: c.axle || null, dir: c.dir, faster: 0, slower: 0, same: 0, net: 0, n: 0, trials: [] });
        const trial = { when: p.after.recordedAt || 0, track: p.after.track, word, secs, shared: made - 1, from: c.from, to: c.to };
        for (const x of [e, et]) { if (word === 'faster' || word === 'slower' || word === 'same') { x[word] += w; x.n++; if (word !== 'same') x.net += w * secs; } x.trials.push(trial); }
      }
      for (const c of j.changes) {
        if (c.cause === 'unmeasured' || c.cause === 'notSeen') continue;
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
      text: 'New: ' + lower(e.title) + ' also cut ' + targetText(k) + ' (' + runs(e.n) + ').' });
    for (const st of stats.values()) for (const k of Object.keys(st.by)) {
      const b = st.by[k], title = st.title, per = b.balance && b.tried ? ' About ' + Math.abs(Math.round(b.gain / b.tried * 100)) + ' points a run.' : '';
      const worth = b.timed && Math.abs(b.time / b.timed) >= 0.03 ? ' ' + sec(b.time / b.timed) + ' a lap ' + (b.time < 0 ? 'faster' : 'slower') + ' where it acts.' : '';
      if (k === 'pace') {
        const steps = new Map();
        for (const x of st.trials.filter((x) => x.net != null).sort((x, y) => x.when - y.when)) { const k = x.track + '|' + x.from + '|' + x.to, was = steps.get(k); steps.set(k, Object.assign({}, x, { n: (was ? was.n : 0) + 1, clean: (!was || was.clean) && !x.shared })); }
        for (const x of Array.from(steps.values()).sort((x, y) => y.when - x.when).slice(0, 4)) {
          relay.push({ kind: x.verdict === 'helped' ? 'works' : x.verdict === 'hurt' ? 'fails' : 'mixed', when: x.when, confidence: x.n === 1 && x.clean && Math.abs(x.net) >= 0.15 ? 'medium' : sure(x.n, x.clean), top: x.top,
            text: title + (x.from && x.to ? ' ' + x.from + ' → ' + x.to : '') + ' at ' + x.track + ': ' + (x.verdict === 'none' ? 'no net lap time' : sec(x.net) + ' a lap ' + (x.net < 0 ? 'faster' : 'slower')) + ' (' + x.text + ').' + (x.verdict === 'hurt' ? ' Put it back.' : '') });
        }
        continue;
      }
      if (b.helped && b.helped >= b.none + b.hurt) relay.push({ kind: 'works', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' works for ' + targetText(k) + ' (' + b.helped + ' of ' + runs(b.tried) + ').' + (b.gain > 0 ? per : '') + worth });
      else if (b.hurt && !b.helped) relay.push({ kind: 'fails', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' made ' + targetText(k) + ' worse (' + runs(b.tried) + ').' });
      else if (!b.helped && b.last === 'tooSmall') relay.push({ kind: 'size', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' moves ' + targetText(k) + ' the right way, but one step was too small.' });
      else if (!b.helped && b.last === 'notTheLimit') relay.push({ kind: 'mixed', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' reduces ' + targetText(k) + ', but the lap was no faster (' + runs(b.tried) + '). That problem is not what is costing time.' });
      else if (!b.helped) relay.push({ kind: 'fails', when: b.when, confidence: sure(b.tried, b.clean), text: title + ' does not move ' + targetText(k) + ' (' + runs(b.tried) + ').' });
      else relay.push({ kind: 'mixed', when: b.when, confidence: 'low', text: title + ' is mixed for ' + targetText(k) + ' (' + b.helped + ' of ' + runs(b.tried) + ' helped).' });
    }
    for (const g of lapGains) relay.push({ kind: 'lap', when: g.when, confidence: 'low', text: g.title + ' on its own: lap ' + Math.abs(g.rel * 100).toFixed(2) + '% faster at ' + g.track + '.' });
    const order = { new: 0, works: 1, size: 2, fails: 3, mixed: 4, lap: 5 };
    relay.sort((a, b) => order[a.kind] - order[b.kind] || b.when - a.when);
    for (const e of lapEv.values()) {
      if (AD().TRACK_BOUND[e.role]) continue;
      const lead = e.faster - e.slower, last = e.trials[e.trials.length - 1];
      if (Math.abs(lead) < AD().LAP_HOLD || e.n < 2 || (lead > 0) !== (e.net < 0) || (lead > 0 ? last.word === 'slower' : last.word === 'faster')) continue;
      const per = Math.abs(e.net) / Math.max(1e-9, e.faster + e.slower);
      relay.push({ kind: lead > 0 ? 'works' : 'fails', when: last.when, confidence: e.trials.every((t) => !t.shared) ? sure(e.n, true) : 'low',
        text: e.title + ': followed by ' + (lead > 0 ? 'faster' : 'slower') + ' laps on this car (' + sec(per) + ' a lap, ' + runs(e.n) + (e.trials.some((t) => t.shared) ? ', with another change' : '') + ').' });
    }
    relay.sort((a, b) => order[a.kind] - order[b.kind] || b.when - a.when);
    return { stats, links: live, relay, judged, lapEvidence: lapEv };
  }

  const outcomes = (summaries, setups, q, reasons, feel) => knowledge(summaries, setups, q, reasons, feel).stats;
  function feelPair(feel, p) { return feel ? { before: feel[p.before.id] || null, after: feel[p.after.id] || null } : null; }

  function review(summaries, setups, session, reasons, feel) {
    if (!session || !session.setup) return null;
    const q = { sim: session.meta.sim, car: session.meta.car, track: session.trackName };
    const mine = summaries.filter((s) => s.sim === q.sim && STA.library.sameCar(s.car, q.car) && STA.library.sameTrack(s.track, q.track) && s.bestLap)
      .sort((a, b) => (a.recordedAt || 0) - (b.recordedAt || 0));
    const at = mine.findIndex((s) => s.id === session.id);
    if (at < 0) return null;
    if (at === 0) return { first: true, sessions: mine.length };
    const after = mine[at], before = mine[at - 1], byId = new Map(setups.map((s) => [s.id, s]));
    if (!sameWeather(before.weather, after.weather)) return { otherWeather: true, before, after, sessions: mine.length };
    if (before.setupId === after.setupId) return { sameSetup: true, before, after, sessions: mine.length };
    const a = byId.get(before.setupId), b = byId.get(after.setupId);
    if (!a || !b) return null;
    const j = knowledge(summaries, setups, q, reasons, feel).judged.get(after.id) || judge(before, after, a, b, reasons && reasons[after.id], null, feelPair(feel, { before, after }));
    return { before, after, setupBefore: a, setupAfter: b, changes: j.changes, lap: j.lap, bonus: j.bonus, pace: j.pace, sessions: mine.length, choices: intentChoices(before), feltBefore: !!(feel && feel[before.id] && feel[before.id].felt && feel[before.id].felt.length), counted: j.counted !== false, feltAfter: !!(feel && feel[after.id] && feel[after.id].felt && feel[after.id].felt.length) };
  }

  STA.learning = { snapshot, changesBetween, unjudged, addresses, judge, pairs, trail, lapSince, lapVerdict, SNAPSHOT_V, FEW_CHANGES, outcomes, knowledge, review, intentChoices, targetKey, targetText };
})(typeof window !== 'undefined' ? window : globalThis);
