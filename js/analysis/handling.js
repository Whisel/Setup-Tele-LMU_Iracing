/* Reads how the car behaved from the telemetry, without knowing which car it is.

   Balance. For a car in its linear range, steering follows
       steer ≈ K·curvature + C·lateralG
   (geometry plus a constant understeer gradient). K and C are fitted from the
   gentle-cornering samples of the laps being analysed. Near the limit, steering
   beyond that line means the front is giving up (understeer); steering below it,
   or opposite lock, means the rear is (oversteer). The gap is expressed as a
   share of the steering the driver normally uses, so it is unit-free and works
   with degrees (iRacing) or percent of lock (LMU).

   Rear sliding. When the file has the car's own forward and sideways velocity and its yaw
   rate (iRacing does), the slip angle of the rear axle is measured directly:
       rear slip = atan((b·yawRate − sidewaysVelocity) / forwardVelocity)
   with b the distance from the centre of gravity to the rear axle (a nominal 1.35 m; an
   error of 0.3 m moves the result by about half a degree in a hairpin). The slip of the
   front axle follows from the steering:  steer − K·yawRate/speed  is the front slip minus
   the rear slip, in steering-wheel degrees. A sample counts as the rear sliding when the
   rear is far beyond the angle it normally works at, or when it is at a bigger slip angle
   than the front and either the driver is on opposite lock or the rear is clearly past
   its normal angle (1.3 times with the throttle on, 1.5 times on the brakes or off the
   pedals). The rear at a bigger angle than the front near its normal working angle is
   the car being turned in, or a driven wheel spinning, not a slide. Oversteer is reported from how often
   the rear slides, not from an average, so a car that steps out and is caught shows up
   even when most of the corner is tidy.

   Why the rear slides. Every sample where the rear lets go is filed by what the driver's
   feet were doing: on the throttle, on the brakes, or off both pedals. A rear that only
   steps out on the throttle (power oversteer) is a different problem from one that is
   loose on its own: the tyres are being asked for cornering and drive at once, and the
   cure is in the throttle, the traction control and the settings that act only under
   power, not in the balance of the whole corner. When the front also pushes earlier in
   the corner, that comes first: a driver waiting on a pushing front still has steering on
   when the power goes down, which is what turns the car (Ross Bentley, "The dreaded
   understeer/oversteer problem"; HP Academy's alignment notes say the same of exit
   oversteer: often the result of entry or mid-corner understeer).

   Everything else (wheel speeds, tyre temperatures, ride height, brakes,
   gearing) is used when the file has the channel and skipped when it does not.

   Thresholds are general racing-car rules of thumb, not car-specific targets. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util, G = STA.G, S = () => STA.session;

  const PHASES = ['entry', 'mid', 'exit'], BANDS = ['low', 'medium', 'high'];
  const BAND_TEXT = { low: 'slow corners', medium: 'medium corners', high: 'fast corners' };
  const BAND_RANGE = { low: 'under 100 km/h', medium: '100–160 km/h', high: 'over 160 km/h' };
  const PHASE_TEXT = { entry: 'Corner entry', mid: 'Mid-corner', exit: 'Corner exit' };

  /* The laps to analyse, with where they came from: the caller's (the driver chose them), else the fastest six within
     3% of the best. Laps in a tow or following another car are NOT left out here, unlike for lap times (traffic.js):
     the owner's recordings showed no change in cornering when following (minimum corner speed was not lower), and
     leaving them out halved the laps behind the findings in the runs it touched. The display says how many of the
     analysed laps were in traffic. */
  function pick(session, lapIdxs) {
    if (lapIdxs && lapIdxs.length) return { laps: lapIdxs.map((i) => session.laps[i]).filter((l) => l && l.complete), basis: 'chosen', left: 0 };
    const timed = session.laps.filter((l) => l.complete && l.valid).sort((a, b) => a.time - b.time);
    if (!timed.length) return { laps: session.laps.filter((l) => l.complete).slice(0, 3), basis: 'all', left: 0 };
    return { laps: timed.filter((l) => l.time <= timed[0].time * 1.03).slice(0, 6), basis: 'all', left: 0 };
  }
  function pickLaps(session, lapIdxs) { return pick(session, lapIdxs).laps; }

  const REAR_ARM = 1.35; // m, centre of gravity to rear axle (nominal)

  function conf(n) { return n >= 3 ? 'high' : n === 2 ? 'medium' : 'low'; }

  function analyse(session, lapIdxs) {
    const picked = pick(session, lapIdxs), laps = picked.laps;
    const out = { laps: laps.map((l) => l.idx), lapNums: laps.map((l) => l.num), lapBasis: picked.basis, lapsLeft: picked.left, findings: [], balance: null, wheels: null, tyres: null, ride: null, brakes: null, gearing: null, notes: [] };
    if (!laps.length || !session.corners.length) {
      out.notes.push('No complete lap with corners the app can find. Drive one full lap that does not pass through the pits, then load the run.');
      return out;
    }
    const grids = laps.map((l) => S().lapGrid(session, l));
    const corners = session.corners, ch = session.ch;
    const lapWord = laps.length === 1 ? '1 lap' : laps.length + ' laps';
    const baseConf = laps.length >= 3 ? 'medium' : 'low';

    /* ---------- balance from steering ---------- */
    if (grids[0].steer && grids[0].latG) {
      const absG = [], absS = [];
      for (const g of grids) for (let i = 0; i < g.n; i += 2) if (g.speed[i] > 12) { absG.push(Math.abs(g.latG[i])); absS.push(Math.abs(g.steer[i])); }
      const gmax = U.percentile(absG, 0.98), sRef = U.percentile(absS, 0.95) || 1;
      let Skk = 0, Ska = 0, Saa = 0, Sks = 0, Sas = 0, nLin = 0;
      for (const g of grids) {
        for (let i = 0; i < g.n; i++) {
          const v = g.speed[i], a = g.latG[i], aa = Math.abs(a);
          if (!(v > 12) || aa < 0.1 * gmax || aa > 0.45 * gmax) continue;
          const k = (a * G) / (v * v), s = g.steer[i];
          Skk += k * k; Ska += k * a; Saa += a * a; Sks += k * s; Sas += a * s; nLin++;
        }
      }
      let K = Skk > 0 ? Sks / Skk : NaN, C = 0;
      const det = Skk * Saa - Ska * Ska;
      if (nLin > 200 && det > 1e-9 * Skk * Saa) {
        const K2 = (Sks * Saa - Sas * Ska) / det, C2 = (Skk * Sas - Ska * Sks) / det;
        if (K2 > 0 && C2 > -0.5 * sRef / Math.max(gmax, 0.1)) { K = K2; C = C2; }
      }
      if (K > 0 && nLin > 100) {
        const US = 0.25, OS = -0.10;
        const cells = {}, perCorner = {};
        const add = (key, v) => (cells[key] = cells[key] || []).push(v);
        // What the driver's feet were doing: 0 over half throttle, 1 part throttle, 2 off both pedals, 3 braking.
        const pedalOf = (g, i) => { const th = (g.throttleRaw || g.throttle)[i]; return g.brake && g.brake[i] > 0.1 ? 3 : th >= 0.5 ? 0 : th >= 0.1 ? 1 : 2; };
        const feet = {}, feetAdd = (key, pd) => { (feet[key] = feet[key] || [0, 0, 0, 0])[pd]++; };
        let counter = 0, nearLimit = 0;
        const haveSlip = !!(grids[0].velX && grids[0].velY && grids[0].yawRate), slip = [];
        const counterBy = { entry: 0, mid: 0, exit: 0 }, nearBy = { entry: 0, mid: 0, exit: 0 };
        grids.forEach((g) => {
          corners.forEach((c, ci) => {
            const st = S().cornerStats(g, c, ci > 0 ? corners[ci - 1].b : null);
            const half = Math.max(Math.round(8 / g.step), Math.round(0.12 * (c.b - c.a)));
            let steerPk = 0; for (let i = c.a; i <= c.b; i++) if (Math.abs(g.steer[i]) > steerPk) steerPk = Math.abs(g.steer[i]);
            const w = g.wheelSpeed;
            for (let i = c.a; i <= c.b; i++) {
              const v = g.speed[i], a = g.latG[i];
              if (!(v > 8) || Math.abs(a) < 0.5 * gmax) continue;
              const k = (a * G) / (v * v), sg = Math.sign(a);
              const e = ((g.steer[i] - K * k - C * a) * sg) / sRef;
              const ph = Math.abs(i - st.iMin) <= half ? 'mid' : i < st.iMin ? 'entry' : 'exit';
              add(ph + '|' + c.band, e); add(ph, e);
              const pk = c.name + '|' + ph; (perCorner[pk] = perCorner[pk] || []).push(e);
              nearLimit++; nearBy[ph]++;
              const pd = pedalOf(g, i);
              if (g.steer[i] * sg < -0.03 * sRef) { counter++; counterBy[ph]++; feetAdd('counter|' + ph, pd); }
              if (e <= OS) { feetAdd(ph + '|' + c.band, pd); feetAdd(ph, pd); }
              if (haveSlip) slip.push({ ph, band: c.band, name: c.name, lap: g.lapIdx, pd,
                th: (g.throttleRaw || g.throttle)[i], steerOn: steerPk > 0 ? Math.abs(g.steer[i]) / steerPk : 0,
                spin: !!(w && pd < 2 && w[2][i] + w[3][i] > 1.04 * (w[0][i] + w[1][i])), opp: g.steer[i] * sg < -0.03 * sRef,
                rear: Math.atan2(REAR_ARM * g.yawRate[i] - g.velY[i], Math.max(1, g.velX[i])) * (180 / Math.PI) * sg,
                gap: (g.steer[i] - K * g.yawRate[i] / v) * sg });
            }
          });
        });
        const cell = (key) => { const a = cells[key] || []; return { n: a.length, idx: a.length >= 25 ? U.median(a) : null }; };
        const matrix = {};
        for (const ph of PHASES) { matrix[ph] = { all: cell(ph) }; for (const b of BANDS) matrix[ph][b] = cell(ph + '|' + b); }
        const cornerIdx = {};
        for (const key of Object.keys(perCorner)) if (perCorner[key].length >= 8) cornerIdx[key] = U.median(perCorner[key]);
        out.balance = { K, C, steerRef: sRef, gmax, linearSamples: nLin, matrix, cornerIdx, counterShare: nearLimit ? counter / nearLimit : 0,
          counterBy: { entry: nearBy.entry ? counterBy.entry / nearBy.entry : 0, mid: nearBy.mid ? counterBy.mid / nearBy.mid : 0, exit: nearBy.exit ? counterBy.exit / nearBy.exit : 0 } };

        /* Why the rear lets go, from where the driver's feet were (see the top of this file).
           feet = [over half throttle, part throttle, off both pedals, braking], counted over the sliding. */
        const pc = (x) => Math.round(x * 100) + '%';
        const causeOf = (p, extra) => {
          const n = p ? p[0] + p[1] + p[2] + p[3] : 0;
          if (n < 8) return { cause: 'balance', text: '' };
          const on = (p[0] + p[1]) / n;
          if (on >= 0.75) return { cause: 'power', share: on, text: 'It starts on the throttle: ' + pc(on) + ' of it is with the throttle on' + (p[0] / n >= 0.5 ? ' (' + pc(p[0] / n) + ' over half throttle)' : '')
            + (extra && extra.spin >= 0.5 ? ', the rear wheels spinning' : '') + (extra && extra.th != null ? '. A slide typically begins at ' + pc(extra.th) + ' throttle with ' + pc(extra.steerOn) + ' of the corner\'s steering still on' : '') + '.' };
          if (p[3] / n >= 0.5) return { cause: 'braking', share: p[3] / n, text: pc(p[3] / n) + ' of it is on the brakes.' };
          if (p[2] / n >= 0.5) return { cause: 'lift', share: p[2] / n, text: pc(p[2] / n) + ' of it is with both pedals released.' };
          return { cause: 'balance', text: '' };
        };

        /* Rear sliding, measured (see the top of this file). */
        let slide = null;
        if (slip.length >= 200) {
          const ref = Math.max(1.5, U.median(slip.map((o) => o.rear)));
          // Far beyond the angle the rear normally works at: sliding, whatever the driver's feet are doing.
          const far = (o) => o.rear > Math.max(1.8 * ref, ref + 2.5);
          /* The rear at a bigger slip angle than the front, while it is loaded (so a light car on a fast, easy corner is
             not read as sliding). That alone is not a slide; it has to come with one of:
               - the driver on opposite lock; or
               - the rear clearly past the angle it normally works at: AHEAD_ON times with the throttle on, AHEAD_OFF
                 times on the brakes or with both pedals released.
             Counting it always (until 16 Dec 2026) read the owner's FF1600 as sliding on a fifth of every slow-corner
             entry at Winton, over half of them at Okayama, and a third of every slow-corner exit there, while he
             reported nothing but understeer and the steering showed 30 to 40% more lock than the car needs
             mid-corner. What his 92 recordings show of those moments:
               - On the brakes or off the pedals, with the rear under 1.5 times its normal angle, 13 to 23% of them
                 (FF1600), 10 to 30% (Super Formula Lights) and 15 to 26% (the other cars) are followed within 0.6 s by
                 opposite lock or a rear far past normal; from 1.5 times up it is 44%, 50% and 31%. Below 1.5 the rear
                 at a bigger angle than the front is mostly the car being turned in: the weight is on the front, the
                 rear is light, and trail braking is used to make exactly this happen.
               - With the throttle on, the FF1600's moments have the rear at 0.95 to 1.18 times normal with the
                 steering where the corner needs it and the rear wheels spinning: the inside wheel of an open
                 differential, not a slide. On the cars with a locking differential (SF23, Valkyrie, GT3, GT4) they
                 have the rear at 1.3 to 1.9 times normal, and are still counted.
             An earlier version of this fix asked for the steering to be 10% under what the car needs as well; an
             independent review showed that dropped real slides on the brakes in a GT3 (rear at 1.7 times normal). */
          const AHEAD_ON = 1.3, AHEAD_OFF = 1.5;
          const ahead = (o) => o.gap < -0.06 * sRef && o.rear >= 0.8 * ref && (o.opp || o.rear >= (o.pd <= 1 ? AHEAD_ON : AHEAD_OFF) * ref);
          const isSlide = (o) => far(o) || ahead(o);
          const cellsS = {}, byCorner = {};
          for (const o of slip) {
            const hit = isSlide(o) ? 1 : 0;
            const ck = o.ph + '|' + o.name, bc = byCorner[ck] || (byCorner[ck] = { band: o.band, laps: {} });
            const L = bc.laps[o.lap] || (bc.laps[o.lap] = { n: 0, hits: 0 });
            for (const key of [o.ph, o.ph + '|' + o.band]) {
              const cS = cellsS[key] || (cellsS[key] = { n: 0, hits: 0, peak: 0, feet: [0, 0, 0, 0], spin: 0, th: [], steerOn: [] });
              cS.n++; cS.hits += hit;
              if (!hit) continue;
              if (o.rear > cS.peak) cS.peak = o.rear;
              cS.feet[o.pd]++; if (o.spin) cS.spin++;
              if (!L.hits) { cS.th.push(o.th); cS.steerOn.push(o.steerOn); } // the first sliding sample in this corner on this lap
            }
            L.n++; L.hits += hit;
          }
          const slideCause = (key) => { const cS = cellsS[key]; return causeOf(cS.feet, { spin: cS.hits ? cS.spin / cS.hits : 0, th: cS.th.length ? U.median(cS.th) : null, steerOn: cS.steerOn.length ? U.median(cS.steerOn) : 0 }); };
          // A corner counts when the rear slides there on at least half of the laps.
          const repeatIn = (ph, band) => Object.keys(byCorner).filter((k) => k.indexOf(ph + '|') === 0 && (!band || byCorner[k].band === band)).filter((k) => {
            const per = Object.values(byCorner[k].laps); return per.filter((L) => L.n >= 4 && L.hits / L.n >= 0.15).length >= Math.max(1, Math.ceil(laps.length / 2));
          }).map((k) => k.split('|')[1]);
          slide = { ref, cells: cellsS, share: (key) => (cellsS[key] && cellsS[key].n >= 40 ? cellsS[key].hits / cellsS[key].n : null), repeatIn };
          out.balance.slide = { rearSlipRef: ref, by: Object.fromEntries(PHASES.map((ph) => [ph, slide.share(ph)])),
            cells: Object.fromEntries(Object.keys(cellsS).map((k) => [k, { n: cellsS[k].n, share: cellsS[k].hits / cellsS[k].n, peak: cellsS[k].peak, feet: cellsS[k].feet, cause: slideCause(k).cause }])) };
          for (const ph of PHASES) for (const b of BANDS) {
            const share = slide.share(ph + '|' + b), where = repeatIn(ph, b);
            if (share == null || !(share >= 0.08 || (share >= 0.05 && where.length >= 1) || where.length >= 2)) continue;
            const why = slideCause(ph + '|' + b);
            out.findings.push({
              id: 'os-' + ph + '-' + b, kind: 'oversteer', phase: ph, band: b, area: 'Balance', measured: true, cause: why.cause, causeText: why.text,
              title: PHASE_TEXT[ph] + ' oversteer in ' + BAND_TEXT[b],
              detail: 'Rear lets go for ' + Math.round(share * 100) + '% of the time near the limit: far beyond its normal slip angle, or ahead of the front and well past it or on opposite lock (rear up to ' + cellsS[ph + '|' + b].peak.toFixed(0) + '°, normally ' + ref.toFixed(0) + '°).',
              evidence: (where.length ? 'Repeats in ' + where.join(', ') + '. ' : '') + lapWord + '.',
              severity: U.clamp(share / 0.25, 0.25, 1), confidence: where.length ? (laps.length >= 3 ? 'high' : 'medium') : baseConf, corners: where,
            });
          }
        }

        for (const ph of PHASES) {
          for (const b of BANDS) {
            const m = matrix[ph][b];
            if (m.idx == null) continue;
            const names = corners.filter((c) => c.band === b).filter((c) => cornerIdx[c.name + '|' + ph] != null);
            if (m.idx >= US) {
              const worst = names.filter((c) => cornerIdx[c.name + '|' + ph] >= US).map((c) => c.name);
              out.findings.push({
                id: 'us-' + ph + '-' + b, kind: 'understeer', phase: ph, band: b, area: 'Balance',
                title: PHASE_TEXT[ph] + ' understeer in ' + BAND_TEXT[b],
                detail: 'Front gives up first: ' + Math.round(m.idx * 100) + '% more steering than the car needs at the limit.',
                evidence: (worst.length ? 'Worst in ' + worst.join(', ') + '. ' : '') + lapWord + '.',
                severity: U.clamp((m.idx - 0.2) / 0.5, 0.1, 1), confidence: baseConf, corners: worst,
              });
            } else if (m.idx <= OS && !out.findings.some((f) => f.id === 'os-' + ph + '-' + b)) {
              const worst = names.filter((c) => cornerIdx[c.name + '|' + ph] <= OS).map((c) => c.name);
              const why = causeOf(feet[ph + '|' + b]);
              out.findings.push({
                id: 'os-' + ph + '-' + b, kind: 'oversteer', phase: ph, band: b, area: 'Balance', cause: why.cause, causeText: why.text,
                title: PHASE_TEXT[ph] + ' oversteer in ' + BAND_TEXT[b],
                detail: 'Rear rotates the car: ' + Math.round(-m.idx * 100) + '% less steering than the car needs at the limit.',
                evidence: (worst.length ? 'Worst in ' + worst.join(', ') + '. ' : '') + lapWord + '.',
                severity: U.clamp((-m.idx) / 0.4, 0.1, 1), confidence: baseConf, corners: worst,
              });
            }
          }
        }
        // A phase that is fine on average can still have individual corners that are clearly not.
        for (const ph of PHASES) {
          for (const [kind, test] of [['understeer', (v) => v >= 0.35], ['oversteer', (v) => v <= -0.15]]) {
            if (out.findings.some((f) => f.kind === kind && f.phase === ph)) continue;
            const list = corners.filter((c) => cornerIdx[c.name + '|' + ph] != null && test(cornerIdx[c.name + '|' + ph]));
            if (list.length < 2) continue;
            const counts = { low: 0, medium: 0, high: 0 }; list.forEach((c) => counts[c.band]++);
            const band = BANDS.reduce((a, b) => (counts[b] > counts[a] ? b : a), 'low');
            const mean = U.mean(list.map((c) => cornerIdx[c.name + '|' + ph]));
            const why = kind === 'oversteer' ? causeOf(feet[ph]) : null;
            out.findings.push(Object.assign(why ? { cause: why.cause, causeText: why.text } : {}, {
              id: (kind === 'understeer' ? 'us-' : 'os-') + ph + '-' + band, kind, phase: ph, band, area: 'Balance',
              title: PHASE_TEXT[ph] + ' ' + kind + ' in ' + list.map((c) => c.name).join(', '),
              detail: kind === 'understeer'
                ? 'Front gives up first here: about ' + Math.round(mean * 100) + '% more steering than the car needs.'
                : 'Rear rotates the car here: about ' + Math.round(-mean * 100) + '% less steering than the car needs.',
              evidence: 'Other corners are near neutral in this phase. ' + lapWord + '.',
              severity: U.clamp(Math.abs(mean) / 0.7, 0.2, 0.8), confidence: baseConf, corners: list.map((c) => c.name),
            }));
          }
        }
        for (const ph of PHASES) {
          const share = out.balance.counterBy[ph];
          if (!slide && share >= 0.03 && !out.findings.some((f) => f.kind === 'oversteer' && f.phase === ph)) {
            const why = causeOf(feet['counter|' + ph]);
            out.findings.push({
              id: 'os-counter-' + ph, kind: 'oversteer', phase: ph, band: 'low', area: 'Balance', cause: why.cause, causeText: why.text,
              title: PHASE_TEXT[ph] + ' oversteer (opposite lock)',
              detail: 'On opposite lock for ' + (share * 100).toFixed(1) + '% of the time near the limit.',
              evidence: lapWord + '.', severity: U.clamp(share / 0.1, 0.2, 1), confidence: baseConf, corners: [],
            });
          }
        }
        /* Which end comes first when both misbehave.
           A rear that is loose on its own (on the brakes, off the pedals, at steady throttle) comes
           before a push in the same part of the corner when it is at least as severe, and whenever
           it is there at all nothing offered for the front may loosen it further.
           A rear that only steps out on the throttle is the other way round: understeer earlier in
           the corner comes first, and is cured from the front axle alone. */
        const loose = out.findings.filter((f) => f.kind === 'oversteer');
        const pushes = out.findings.filter((f) => f.kind === 'understeer');
        for (const f of pushes) f.raw = f.severity;
        const sameSpot = (x, f) => x.phase === f.phase && (x.band === f.band || !x.band || !f.band);
        /* A rear that comes round with both pedals released, through the middle or on the way out of the very corners
           where the front pushes more than the rear slides, is the driver lifting to make a pushing car turn. Like a
           slide on the throttle it follows the push: cure the push and the lift is no longer needed. (On the way in,
           a rear that lets go off the pedals is the car's own stability and stays a problem of its own; so does one
           that is at least as severe as the push, which the rule below puts first.) */
        const lifted = loose.filter((x) => x.cause === 'lift' && x.phase !== 'entry' && pushes.some((f) => sameSpot(x, f) && f.raw > x.severity));
        for (const x of lifted) {
          x.follows = pushes.filter((f) => sameSpot(x, f) && f.raw > x.severity).map((f) => f.id); x.raw = x.severity;
          x.severity = +(x.severity * 0.6).toFixed(3);
          x.causeText += ' The front also pushes in these corners: a driver waiting on a pushing front lifts to make the car turn, and the rear comes round. Cure the push first and this often goes with it.';
          for (const f of pushes) if (sameSpot(x, f) && f.raw > x.raw && !f.first) { f.first = true; f.keepRear = true; f.evidence += ' The rear comes round here when you lift, so only front-axle changes are offered for this: they do not take grip from the rear.'; }
        }
        const own = loose.filter((f) => f.cause !== 'power' && lifted.indexOf(f) < 0), onPower = loose.filter((f) => f.cause === 'power');
        if (own.length) for (const f of pushes) {
          /* The rear comes first only where it is the bigger problem: in the same part of the corner, in the same
             corners, and at least as severe as the push. Until 16 Dec 2026 any loose-rear finding anywhere held every
             push back (to 0.4 or 0.7 of its weight, below the slide, and last in the advice), so a car that needed 40%
             more steering than it should through the middle of every slow corner, and let go at the rear on 7% of it,
             was given rear-settling changes that add understeer. A push that is the bigger problem now keeps its
             weight and comes first, cured from the front axle so the rear is not loosened. */
          const there = own.filter((x) => x.phase === f.phase && (x.band === f.band || !x.band || !f.band));
          const lead = there.length ? Math.max.apply(null, there.map((x) => x.severity)) : 0;
          if (lead >= f.raw) {
            f.rearFirst = true;
            f.severity = +Math.min(f.severity * 0.4, 0.8 * lead).toFixed(3); // ranked below the sliding rear itself
            f.evidence += ' The rear also slides in this part of the corner, and that is the bigger problem: settle the rear first. Only front-end changes are offered for this.';
          } else if (!f.first) {
            f.first = true; f.keepRear = true; // the rear lets go on its own somewhere: nothing for this push may take grip from it, a take-back included
            f.evidence += (there.length ? ' The rear also lets go in this part of the corner, but less than the front pushes' : ' The rear also lets go elsewhere in the corner')
              + ', so only front-axle changes are offered for this: they do not take grip from the rear.';
          }
        } else if (onPower.length) {
          const early = pushes.filter((f) => f.phase !== 'exit');
          for (const f of pushes) {
            if (f.first) continue; // already said, for a rear that comes round on a lift
            f.first = true;
            f.evidence += f.phase === 'exit' ? ' The rear also steps out on the throttle here, so only front-axle changes are offered for this.'
              : ' The rear only steps out on the throttle, so this comes first: a front that pushes leaves steering on when the power goes down. Only front-axle changes are offered for it.';
          }
          if (early.length) for (const f of onPower) {
            if (f.phase === 'entry') continue;
            f.follows = early.map((x) => x.id); f.raw = f.severity;
            f.severity = +(f.severity * 0.6).toFixed(3);
            f.causeText += ' The front also pushes earlier in the corner (' + early[0].title.replace(/^./, (c) => c.toLowerCase()) + '): cure that first and this often goes with it.';
          }
        }
      } else out.notes.push('Not enough gentle cornering in these laps to calibrate steering against cornering, so balance could not be judged from steering.');
    } else out.notes.push('No steering or lateral G channel, so balance could not be judged.');

    /* ---------- traction on exit: driver lifts and traction-control activity ---------- */
    {
      const hits = {}, tcBy = {}; let exits = 0, tcOn = 0, tcN = 0;
      const haveTc = !!grids[0].tc;
      grids.forEach((g) => {
        const pedal = g.throttleRaw || g.throttle;
        corners.forEach((c, ci) => {
          const st = S().cornerStats(g, c, ci > 0 ? corners[ci - 1].b : null);
          const next = ci < corners.length - 1 ? corners[ci + 1].a : g.n - 1;
          const end = Math.min(g.n - 1, next, c.b + Math.round(60 / g.step));
          let started = false, peak = 0, low = 0, lifted = false, cOn = 0, cN = 0;
          for (let i = st.iMin; i <= end; i++) {
            const th = pedal[i];
            if (haveTc && th > 0.3) { cN++; if (g.tc[i] > 0.5) cOn++; }
            if (lifted) continue;
            if (!started) { if (th > 0.3) { started = true; peak = th; } continue; }
            if (th > 0.97) { started = false; peak = 2; continue; } // reached full throttle: later dips are gear changes
            if (th > peak) peak = th;
            if (peak <= 1 && peak - th > 0.2 && g.brake[i] < 0.05) { if (++low * g.step >= 3) lifted = true; } else low = 0;
          }
          if (cN) { tcOn += cOn; tcN += cN; if (cOn / cN > 0.25) tcBy[c.name] = (tcBy[c.name] || 0) + 1; }
          exits++; if (lifted && c.band !== 'high') hits[c.name] = (hits[c.name] || 0) + 1;
        });
      });
      const need = Math.max(1, Math.ceil(laps.length / 2));
      const repeat = Object.keys(hits).filter((k) => hits[k] >= need), tcRepeat = Object.keys(tcBy).filter((k) => tcBy[k] >= need);
      out.exits = { lifts: hits, repeat, tcShare: tcN ? tcOn / tcN : null, tcCorners: tcRepeat, exits };
      const exitIdx = out.balance ? out.balance.matrix.exit.all.idx : null;
      if (repeat.length >= 2) {
        const front = exitIdx != null && exitIdx >= 0.25;
        if (!out.findings.some((f) => f.phase === 'exit' && f.kind === (front ? 'understeer' : 'oversteer'))) {
          out.findings.push({
            id: 'exit-lift', kind: front ? 'understeer' : 'traction', phase: 'exit', band: 'low', area: 'Traction',
            title: front ? 'Lifting on exit to wait for the front' : 'Lifting on exit to keep the rear in line',
            detail: 'Throttle comes back off before reaching full in ' + repeat.join(', ') + '.',
            evidence: 'At least half of ' + lapWord + '.', severity: U.clamp(repeat.length / 5, 0.3, 0.9), confidence: baseConf, corners: repeat,
          });
        }
      }
      if (out.exits.tcShare != null && out.exits.tcShare > 0.15 && tcRepeat.length >= 2) {
        out.findings.push({
          id: 'tc-busy', kind: 'traction', phase: 'exit', band: 'low', area: 'Traction',
          title: 'Traction control busy on exit',
          detail: 'TC cuts power for ' + Math.round(out.exits.tcShare * 100) + '% of exit throttle time, mostly in ' + tcRepeat.join(', ') + '.',
          evidence: 'TC channel, ' + lapWord + '.', severity: U.clamp(out.exits.tcShare / 0.5, 0.3, 0.9), confidence: conf(laps.length), corners: tcRepeat, tcBusy: true,
        });
      }
    }

    /* ---------- wheel speeds: locking and wheelspin ---------- */
    if (grids[0].wheelSpeed) {
      /* A locked wheel says something about the brake balance when both wheels of an axle lock, or one does while the
         car is not turning hard. One wheel slowing while it is, is the inside, unloaded wheel, and is counted apart.
         "Turning hard" differs by axle, because braking loads the front and unloads the rear:
           rear   0.3 g or more. The rear is already light under braking, so a little cornering lifts the inside wheel.
                  On the owner's FF1600 runs over 90% of "rear locking" was that wheel; it stayed at 13–18% of hard
                  braking through three steps of brake bias forward while the laps got quicker.
           front  0.8 g or more. The front carries the braking, so a front wheel that stops at 0.3–0.8 g is being
                  asked for more than it has: on the same car one front wheel was slow for 20% of hard braking,
                  most of it in that range, and that is locking. */
      let brakeN = 0, fLock = 0, rLock = 0, fIn = 0, rIn = 0, powN = 0, rSpin = 0, fSpin = 0, absOn = 0;
      for (const g of grids) {
        const w = g.wheelSpeed;
        for (let i = 0; i < g.n; i++) {
          const v = g.speed[i]; if (!(v > 12)) continue;
          if (g.brake[i] > 0.3) {
            brakeN++;
            const lat = g.latG ? Math.abs(g.latG[i]) : 0;
            if (Math.max(w[0][i], w[1][i]) < 0.86 * v || (lat < 0.8 && Math.min(w[0][i], w[1][i]) < 0.86 * v)) fLock++; else if (Math.min(w[0][i], w[1][i]) < 0.86 * v) fIn++;
            if (Math.max(w[2][i], w[3][i]) < 0.86 * v || (lat < 0.3 && Math.min(w[2][i], w[3][i]) < 0.86 * v)) rLock++; else if (Math.min(w[2][i], w[3][i]) < 0.86 * v) rIn++;
            if (g.abs && g.abs[i] > 0.5) absOn++;
          } else if (g.throttle[i] > 0.5 && g.speed[i] < 55) {
            powN++;
            const f = (w[0][i] + w[1][i]) / 2, r = (w[2][i] + w[3][i]) / 2;
            if (r > f * 1.06) rSpin++; else if (f > r * 1.06) fSpin++;
          }
        }
      }
      out.wheels = { frontLock: brakeN ? fLock / brakeN : 0, rearLock: brakeN ? rLock / brakeN : 0, rearSpin: powN ? rSpin / powN : 0,
        frontSpin: powN ? fSpin / powN : 0, absShare: brakeN && grids[0].abs ? absOn / brakeN : null,
        frontInside: brakeN ? fIn / brakeN : 0, rearInside: brakeN ? rIn / brakeN : 0 };
      for (const [share, end] of [[out.wheels.rearInside, 'rear'], [out.wheels.frontInside, 'front']]) {
        if (share >= 0.05) out.notes.push('The inside ' + end + ' wheel slows or stops for ' + (share * 100).toFixed(0) + '% of hard braking while the car is turning in hard. That is the unloaded wheel and may not be the brake balance, so it is not counted as ' + end + ' locking. Releasing the brake a little earlier on the way in reduces it.');
      }
      const W = out.wheels;
      // Whichever axle locks more is the finding (one or the other: with a margin between them, 6.8% front against
      // 4.7% rear raised neither).
      if (W.frontLock > 0.04 && W.frontLock > W.rearLock) out.findings.push({ id: 'front-lock', kind: 'frontLock', area: 'Braking', title: 'Front wheels locking',
        detail: 'Both front wheels, or one while the car is not turning hard, run 14%+ slower than the car for ' + (W.frontLock * 100).toFixed(1) + '% of hard braking.', evidence: 'Wheel speeds, ' + lapWord + '.', severity: U.clamp(W.frontLock / 0.15, 0.2, 1), confidence: conf(laps.length) });
      if (W.rearLock > 0.03 && W.rearLock >= W.frontLock) out.findings.push({ id: 'rear-lock', kind: 'rearLock', area: 'Braking', title: 'Rear wheels locking',
        detail: 'Both rear wheels, or one while the car is barely turning, run 14%+ slower than the car for ' + (W.rearLock * 100).toFixed(1) + '% of hard braking.', evidence: 'Wheel speeds, ' + lapWord + '.', severity: U.clamp(W.rearLock / 0.1, 0.3, 1), confidence: conf(laps.length) });
      const spin = Math.max(W.rearSpin, W.frontSpin), axle = W.rearSpin >= W.frontSpin ? 'rear' : 'front';
      if (spin > 0.05) out.findings.push({ id: 'wheelspin', kind: 'wheelspin', axle, area: 'Traction', title: (axle === 'rear' ? 'Rear' : 'Front') + ' wheelspin under power',
        detail: 'Driven wheels run 6%+ faster than the other axle for ' + (spin * 100).toFixed(1) + '% of low-speed acceleration.', evidence: 'Wheel speeds, ' + lapWord + '.', severity: U.clamp(spin / 0.2, 0.2, 1), confidence: conf(laps.length) });
    }

    /* ---------- tyres ---------- */
    if (ch.tyreTempI && ch.tyreTempM && ch.tyreTempO) {
      /* LMU's tyre temperatures move slowly and sit close to the carcass, so they are averaged
         over the laps. iRacing's surface temperatures swing too much for the camber and pressure
         rules of thumb, which are written for carcass readings: those come from the readings
         iRacing takes in the pits after the run (see tyres.js). */
      const info = STA.tyres ? STA.tyres.analyse(session, out.laps) : null;
      out.tyreTemps = info;
      const live = session.meta.sim === 'lmu';
      const reading = !live && session.meta.tyreLive ? (info && info.reading) || null : null;
      const skip = !live && session.meta.tyreLive && !reading;
      const val = (name, w) => {
        if (reading) { const r = reading.rows[w]; return name === 'tyreTempI' ? r.inner : name === 'tyreTempM' ? r.mid : name === 'tyreTempO' ? r.outer : NaN; }
        if (!live) { // readings only refresh in the pits; use the last value in the file
          const a = ch[name][w]; return a[a.length - 1];
        }
        let s = 0, n = 0;
        for (const g of grids) { const a = g[name][w]; for (let i = 0; i < g.n; i += 4) { if (a[i] === a[i]) { s += a[i]; n++; } } }
        return n ? s / n : NaN;
      };
      if (skip) out.notes.push('iRacing took no tyre readings in the pits after these laps, so camber and pressure advice from tyre temperatures is left out. Stop in your pit box after a run to get them.');
      const rows = skip ? null : STA.WHEELS.map((name, w) => {
        const inner = val('tyreTempI', w), mid = val('tyreTempM', w), outer = val('tyreTempO', w);
        const press = ch.tyrePress ? (reading ? ch.tyrePress[w][Math.max(0, reading.i - 1)] : val('tyrePress', w)) : null;
        return { wheel: name, inner, mid, outer, avg: (inner + mid + outer) / 3, spread: inner - outer, crown: mid - (inner + outer) / 2, press };
      });
      const warm = !skip && rows.every((r) => r.avg > 40);
      if (!skip) out.tyres = { rows, live, warm, reading: !!reading, note: live ? 'Tyre temperatures averaged over the analysed laps.' : reading ? 'Carcass temperatures iRacing took in the pits after lap ' + reading.afterLap + '.' : session.meta.tyreNote };
      if (skip) { /* nothing more from the tyres here */ } else if (warm) {
        const tConf = live ? baseConf : reading ? 'medium' : 'low';
        for (const [axle, a, b] of [['front', 0, 1], ['rear', 2, 3]]) {
          const spread = (rows[a].spread + rows[b].spread) / 2, crown = (rows[a].crown + rows[b].crown) / 2;
          if (spread > 16) out.findings.push({ id: 'camber-much-' + axle, kind: 'camberTooMuch', axle, area: 'Tyres', title: 'Too much negative camber, ' + axle,
            detail: 'Inner edge ' + spread.toFixed(0) + ' °C hotter than outer (5–12 °C is typical).', evidence: out.tyres.note, severity: U.clamp((spread - 12) / 15, 0.2, 0.8), confidence: tConf });
          else if (spread < 2) out.findings.push({ id: 'camber-little-' + axle, kind: 'camberTooLittle', axle, area: 'Tyres', title: 'Not enough negative camber, ' + axle,
            detail: 'Inner edge only ' + spread.toFixed(0) + ' °C hotter than outer; the outer shoulder is overworked.', evidence: out.tyres.note, severity: U.clamp((5 - spread) / 12, 0.2, 0.8), confidence: tConf });
          if (crown > 5) out.findings.push({ id: 'press-high-' + axle, kind: 'pressureHigh', axle, area: 'Tyres', title: axle === 'front' ? 'Front tyre pressures look high' : 'Rear tyre pressures look high',
            detail: 'Tread centre ' + crown.toFixed(0) + ' °C hotter than the edges.', evidence: out.tyres.note, severity: 0.3, confidence: 'low' });
          else if (crown < -7) out.findings.push({ id: 'press-low-' + axle, kind: 'pressureLow', axle, area: 'Tyres', title: axle === 'front' ? 'Front tyre pressures look low' : 'Rear tyre pressures look low',
            detail: 'Tread centre ' + (-crown).toFixed(0) + ' °C cooler than the edges.', evidence: out.tyres.note, severity: 0.3, confidence: 'low' });
        }
        const fAvg = (rows[0].avg + rows[1].avg) / 2, rAvg = (rows[2].avg + rows[3].avg) / 2;
        out.tyres.frontMinusRear = fAvg - rAvg;
        // Tyre temperatures back up (or contradict) the steering-based balance.
        for (const f of out.findings) {
          if (f.area !== 'Balance') continue;
          if ((f.kind === 'understeer' && fAvg - rAvg > 6) || (f.kind === 'oversteer' && rAvg - fAvg > 6)) {
            f.evidence += ' Tyres agree: ' + (f.kind === 'understeer' ? 'fronts' : 'rears') + ' ' + Math.abs(fAvg - rAvg).toFixed(0) + ' °C hotter.';
            if (live && f.confidence === 'medium') f.confidence = 'high';
          }
        }
      } else out.notes.push('Tyres were not up to temperature in these laps, so tyre-based advice is left out. Drive a longer run so the tyres warm up, then load it.');
      if (info) for (const f of STA.tyres.findings(info)) out.findings.push(f);
    }

    /* ---------- ride height ---------- */
    {
      let fMin = Infinity, rMin = Infinity, have = false, fLow = 0, rLow = 0, cnt = 0;
      const fAll = [], rAll = [];
      for (const g of grids) {
        const f = g.rideH ? [g.rideH[0], g.rideH[1]] : g.rideF ? [g.rideF] : null, r = g.rideH ? [g.rideH[2], g.rideH[3]] : g.rideR ? [g.rideR] : null;
        if (!f || !r) continue; have = true;
        for (let i = 0; i < g.n; i++) {
          if (!(g.speed[i] > 20)) continue; cnt++;
          let fv = Infinity, rv = Infinity;
          for (const a of f) if (a[i] < fv) fv = a[i];
          for (const a of r) if (a[i] < rv) rv = a[i];
          if (fv < fMin) fMin = fv; if (rv < rMin) rMin = rv;
          fAll.push(fv); rAll.push(rv);
          if (fv < 0.004) fLow++; if (rv < 0.004) rLow++;
        }
      }
      if (have && cnt) {
        // frontLowMm / rearLowMm: the height the car is under for 0.5% of the lap. One sample (the minimum) is
        // a kerb strike or a spike; this is what comparisons between groups of laps use.
        out.ride = { frontMinMm: fMin * 1000, rearMinMm: rMin * 1000, frontLowShare: fLow / cnt, rearLowShare: rLow / cnt,
          frontLowMm: U.percentile(fAll, 0.005) * 1000, rearLowMm: U.percentile(rAll, 0.005) * 1000 };
        for (const [axle, share, mn] of [['front', fLow / cnt, fMin], ['rear', rLow / cnt, rMin]]) {
          if (share > 0.004) out.findings.push({ id: 'bottom-' + axle, kind: 'bottoming', axle, area: 'Ride height', title: (axle === 'rear' ? 'Rear' : 'Front') + ' close to the ground at speed',
            detail: 'Under 4 mm for ' + (share * 100).toFixed(1) + '% of the lap (minimum ' + (mn * 1000).toFixed(1) + ' mm).',
            evidence: 'Ride-height channel, ' + lapWord + '. The measuring point differs by car, so check before acting.', severity: U.clamp(share / 0.03, 0.2, 0.8), confidence: 'low' });
        }
      }
    }

    /* ---------- brakes ---------- */
    if (grids[0].brakeTemp) {
      const peak = [0, 0, 0, 0];
      for (const g of grids) for (let w = 0; w < 4; w++) { const m = U.minMax(g.brakeTemp[w])[1]; if (m > peak[w]) peak[w] = m; }
      out.brakes = { peak };
      const fMax = Math.max(peak[0], peak[1]), rMax = Math.max(peak[2], peak[3]);
      if (fMax > 850 || rMax > 850) out.findings.push({ id: 'brake-hot', kind: 'brakeHot', axle: fMax >= rMax ? 'front' : 'rear', area: 'Braking', title: 'Brakes very hot',
        detail: 'Peak disc ' + Math.max(fMax, rMax).toFixed(0) + ' °C, ' + (fMax >= rMax ? 'front' : 'rear') + '.', evidence: 'Brake temperatures, ' + lapWord + '. Safe limits depend on the disc material.', severity: 0.4, confidence: 'low' });
    }

    /* ---------- gearing (gearing.js) ---------- */
    if (STA.gearing) {
      const gz = STA.gearing.analyse(session, grids, lapWord, conf(laps.length));
      if (gz) { out.gearing = gz; for (const f of gz.findings) out.findings.push(f); }
    }

    /* A rear that steps out on the throttle shows up three ways: as exit oversteer, as wheelspin
       and as the driver lifting or the traction control cutting in. They are one problem, so the
       advice counts them once (see `group` in advisor.js). */
    {
      const slides = out.findings.filter((f) => f.kind === 'oversteer' && f.cause === 'power' && f.phase !== 'entry');
      const drive = out.findings.filter((f) => (f.kind === 'wheelspin' && f.axle === 'rear') || f.kind === 'traction');
      if (slides.length + drive.length >= 2) for (const f of slides.concat(drive)) f.group = 'power';
      /* The same order as for a slide on the throttle (see "Which end comes first" above): a front that pushes on the
         way in or through the middle leaves steering on when the power goes down, the inside rear is still unloaded,
         and it spins. So rear wheelspin, and lifts on exit, follow a push at 0.6 of their weight, but only when they
         happen in the corners that push: at least half of the spinning (or of the corners lifted out of) in a speed
         band that has a push on the way in or through the middle. Without this a spinning inside wheel was the top
         finding on every FF1600 run, and its cures (softer rear bar, springs and dampers) all add understeer. */
      const early = out.findings.filter((f) => f.kind === 'understeer' && f.phase !== 'exit' && !f.rearFirst);
      if (early.length && drive.length) {
        const pushBand = {}; for (const f of early) pushBand[f.band] = f;
        const spinBy = { low: 0, medium: 0, high: 0 }; let spinAll = 0;
        if (grids[0].wheelSpeed) for (const g of grids) {
          const w = g.wheelSpeed;
          corners.forEach((c, ci) => {
            const end = ci < corners.length - 1 ? corners[ci + 1].a - 1 : g.n - 1;
            for (let i = c.a; i <= end; i++) {
              if (!(g.speed[i] > 12) || g.speed[i] >= 55 || g.brake[i] > 0.3 || !(g.throttle[i] > 0.5)) continue;
              if (w[2][i] + w[3][i] > 1.06 * (w[0][i] + w[1][i])) { spinBy[c.band]++; spinAll++; }
            }
          });
        }
        for (const f of drive) {
          if (f.follows) continue;
          let share = 0, lead = null;
          if (f.kind === 'wheelspin') { for (const b of BANDS) if (pushBand[b] && spinAll) { share += spinBy[b] / spinAll; lead = lead || pushBand[b]; } }
          else { const names = f.corners || []; const hit = names.filter((n) => { const c = corners.find((x) => x.name === n); return c && pushBand[c.band]; }); share = names.length ? hit.length / names.length : 0; if (hit.length) lead = pushBand[corners.find((x) => x.name === hit[0]).band]; }
          if (!(share >= 0.5) || !lead) continue;
          f.follows = early.filter((x) => pushBand[x.band] === x).map((x) => x.id); f.raw = f.severity;
          f.severity = +(f.severity * 0.6).toFixed(3);
          f.evidence += ' The front also pushes earlier in these corners (' + lead.title.replace(/^./, (c) => c.toLowerCase()) + '): cure that first and this often goes with it.';
        }
      }
      // Wheelspin with the rear stepping out is both tyres let go, not one spinning up: more lock would not help.
      if (slides.length) for (const f of drive) f.withSlide = true;
    }
    out.findings.sort((a, b) => b.severity - a.severity);
    return out;
  }

  STA.handling = { analyse, pickLaps, PHASES, BANDS, BAND_TEXT, BAND_RANGE, PHASE_TEXT };
})(typeof window !== 'undefined' ? window : globalThis);
