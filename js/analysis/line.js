/* The line through each corner: the driver's own quickest passes as a reference, the habits of this run that differ
   from it, and a computed line of least curvature inside the known road. Pure functions, no DOM.

   Measured on the owner's recordings first (16 Dec 2026): position is precise, but the driver's own lap-to-lap scatter
   across the road is about 0.5 m, so no line difference under 1 m is reported. What went with a quicker pass was a higher
   minimum speed (21 of 40 corners) and a larger smallest radius (10 of 11); where the car sat across the road mostly did
   not, and a wider exit went with slower passes. A reference made from the quickest passes needs 15 to 20 passes per
   corner to settle. The recordings cannot tell "drove a different line" from "the car would not hold the line", so
   nothing here says the car or the setup caused a difference.

   The computed line (ideal(), solve()) is NOT shown in the app. It was built to the owner's request and then checked
   against his own quickest passes: with the solver converged, the line of least curvature has a tighter smallest
   radius than those passes at 3 of 6 corners at Tsukuba, 5 of 8 at Oran Park (iRacing, inside the road he has used)
   and 5 to 7 of 11 at Fuji (Le Mans Ultimate, inside the real track edges, whatever margin is kept from them). Least
   curvature over a lap trades one corner against the next; it is not the widest arc through each, and nothing in it
   knows what the car can do. Calling it the ideal line would send a driver to a slower line. It stays here, tested,
   for the day there is a lap-time model to drive it (a speed profile from the car's own grip, braking and power
   limits); until then the reference is the driver's own quickest passes.
   iRacing records no track edges, so its road is the road the driver has already used; Le Mans Ultimate records the
   distance to the edge (Track Edge) and from the game's centre path (Path Lateral).

   Frame: every session's x/y is moved into the first session's frame (meta.geo, a translation in metres), and its laps
   are resampled onto the first session's 1 m lap grid by share of the lap. Offsets across the road are measured from
   the mean line of the laps used, positive toward the inside of the corner in a pass (left of travel elsewhere). */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const NOISE_M = 0.5, MIN_PASSES = 15, QUICK = 3, SETTLE_RMS = 0.5, SETTLE_LAST = 10, SPEED_MS = 1.0, RADIUS_SHARE = 0.10,
    RADIUS_MAX = 100, POS_M = 1.0, TURNIN_M = 10, STEP_M = 2, JUMP_M = 3, MARGIN_M = 1.0, HABIT_SHARE = 0.5;
  const ON_TRACK = 3;              // PlayerTrackSurface on track (irsdk_TrkLoc), the value held at speed on every valid lap
  const SEARCH_M = 40;             // nearest point of the mean line is looked for within this distance along the lap
  const TURNIN_BACK_M = 150, APEX_PAST_M = 20, OUT_PAST_M = 80, RADIUS_ARM_M = 6, MIN_IDEAL_LAPS = 5;

  const R_EARTH = 6371000, DEG = Math.PI / 180;
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
  const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1)); };
  const med = (a) => (a.length ? U.median(a) : NaN);
  const kmh = (ms) => ms * 3.6;

  /* Shift (m) that moves session b's x/y into session a's frame. GPS-built x/y share a plain translation; recordings
     whose x/y are already world metres (Le Mans Ultimate Pos X/Y) have no geo and need none. */
  function shift(a, b) {
    const ga = a && a.meta && a.meta.geo, gb = b && b.meta && b.meta.geo;
    if (!ga || !gb) return [0, 0];
    return [(gb.lon0 - ga.lon0) * DEG * R_EARTH * Math.cos(ga.lat0 * DEG), (gb.lat0 - ga.lat0) * DEG * R_EARTH];
  }

  /* Sections, in lap-grid points: from half-way between the previous corner's end and this corner's start, to half-way
     to the next corner's start; the first starts half-way from the line, the last ends half-way to it. */
  function sections(corners, n) {
    return corners.map((c, k) => ({
      c, a: k === 0 ? Math.round(c.a / 2) : Math.round((corners[k - 1].b + c.a) / 2),
      b: k === corners.length - 1 ? Math.round((c.b + n - 1) / 2) : Math.round((c.b + corners[k + 1].a) / 2),
    }));
  }

  /* A lap the line work can use: complete, valid, not through the pits. Traffic is checked per use. */
  const usable = (l) => l && l.complete && l.valid && !l.pit;
  const counts = (l) => !STA.traffic || STA.traffic.counts(l);

  /* Radius (m) of the circle through three points; Infinity on a straight. */
  function radius3(ax, ay, bx, by, cx, cy) {
    const A = Math.hypot(bx - ax, by - ay), B = Math.hypot(cx - bx, cy - by), C = Math.hypot(cx - ax, cy - ay);
    const area2 = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    return area2 < 1e-9 ? Infinity : (A * B * C) / (2 * area2);
  }

  /* ---------- the shared frame: laps resampled, mean line, offsets ---------- */

  const frames = new Map();
  const keyOf = (sessions) => sessions.map((s) => s.id).join('|');

  /* Everything reference() and ideal() share, for one list of sessions (the first sets the frame and the corners).
     Cached for the last few lists. */
  function frame(sessions) {
    sessions = (sessions || []).filter((s) => s && s.ch && s.ch.x && s.laps);
    if (!sessions.length) return null;
    const key = keyOf(sessions);
    if (frames.has(key)) return frames.get(key);
    const f = build(sessions);
    frames.set(key, f);
    while (frames.size > 4) frames.delete(frames.keys().next().value);
    return f;
  }

  function build(sessions) {
    const s0 = sessions[0], S = STA.session;
    if (!s0.refLap || !s0.corners) return null;
    const g0 = S.lapGrid(s0, s0.refLap), N = g0.n, step = g0.step;
    const out = { sessions, N, step, L: s0.trackLen, corners: s0.corners || [], laps: [], jumps: 0 };
    // 1. every usable lap of every session, on the first session's grid, in its frame
    for (const s of sessions) {
      const [dx, dy] = shift(s0, s);
      for (const lap of s.laps) {
        if (!usable(lap)) continue;
        const had = s._grids.has(lap.idx), g = S.lapGrid(s, lap);
        if (!g.x || !g.y) { if (!had) s._grids.delete(lap.idx); continue; }
        const at = (k) => Math.min(g.n - 1, Math.round((k * (g.n - 1)) / (N - 1)));
        const x = new Float64Array(N), y = new Float64Array(N), v = new Float32Array(N), st = new Float32Array(N), t = new Float32Array(N);
        const surf = g.surface ? new Uint8Array(N) : null, pl = g.pathLat ? new Float32Array(N) : null, te = g.trackEdge ? new Float32Array(N) : null;
        let jump = false, bad = false;
        for (let k = 0; k < N; k++) {
          const j = at(k);
          x[k] = g.x[j] + dx; y[k] = g.y[j] + dy; v[k] = g.speed[j]; st[k] = g.steer ? g.steer[j] : 0; t[k] = g.t[j];
          if (!(x[k] === x[k]) || !(y[k] === y[k]) || !(t[k] === t[k])) bad = true;
          if (surf) surf[k] = g.surface[j] === ON_TRACK ? 1 : 0;
          if (pl) pl[k] = g.pathLat[j];
          if (te) te[k] = g.trackEdge[j];
          if (k && Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1]) > JUMP_M * Math.max(1, step)) jump = true;
        }
        if (!had) s._grids.delete(lap.idx);
        if (bad) continue;
        if (jump) { out.jumps++; continue; } // a position jump (9 and 14 m in two files) would move the mean line
        out.laps.push({ s, lap, x, y, v, st, t, surf, pl, te, order: (s.meta.recordedAt || 0) * 1e3 + lap.idx });
      }
    }
    if (!out.laps.length) return out;
    // 2. mean line, smoothed over +-3 m, with its unit tangent and left normal
    const mx = new Float64Array(N), my = new Float64Array(N);
    for (const l of out.laps) for (let k = 0; k < N; k++) { mx[k] += l.x[k]; my[k] += l.y[k]; }
    for (let k = 0; k < N; k++) { mx[k] /= out.laps.length; my[k] /= out.laps.length; }
    const w = 2 * Math.max(1, Math.round(3 / step)) + 1, sx = U.smooth(mx, w), sy = U.smooth(my, w); // +-3 m
    const tx = new Float64Array(N), ty = new Float64Array(N), h2 = Math.max(1, Math.round(2 / step));
    for (let k = 0; k < N; k++) {
      const a = Math.max(0, k - h2), b = Math.min(N - 1, k + h2), ddx = sx[b] - sx[a], ddy = sy[b] - sy[a], hh = Math.hypot(ddx, ddy) || 1;
      tx[k] = ddx / hh; ty[k] = ddy / hh;
    }
    out.mean = { x: Float64Array.from(sx), y: Float64Array.from(sy), tx, ty };
    // 3. signed offset of every lap from the mean line (left of travel positive), nearest point within +-SEARCH_M
    const win = Math.round(SEARCH_M / step);
    for (const l of out.laps) {
      const o = new Float32Array(N);
      for (let k = 0; k < N; k++) {
        let bj = k, bd = Infinity;
        for (let j = Math.max(0, k - win), e = Math.min(N - 1, k + win); j <= e; j++) { const d = (l.x[k] - sx[j]) ** 2 + (l.y[k] - sy[j]) ** 2; if (d < bd) { bd = d; bj = j; } }
        o[k] = tx[bj] * (l.y[k] - sy[bj]) - ty[bj] * (l.x[k] - sx[bj]);
      }
      l.off = o;
    }
    out.scts = sections(out.corners, N);
    return out;
  }

  /* ---------- 2a. passes ---------- */

  /* One record per corner of one lap (lap data from the frame). */
  function passOf(f, l, k) {
    const sct = f.scts[k], c = sct.c, sg = c.dir === 'L' ? 1 : -1, step = f.step, N = f.N;
    const u = (q) => sg * l.off[q], at = (m) => Math.round(m / step);
    // steering toward the corner, smoothed over +-3 points
    const st = (q) => { let s = 0, n = 0; for (let j = Math.max(0, q - 3); j <= Math.min(N - 1, q + 3); j++) { s += l.st[j]; n++; } return sg * s / n; };
    let pk = c.a, pv = -Infinity;
    for (let q = c.a; q <= c.b; q++) { const v = st(q); if (v > pv) { pv = v; pk = q; } }
    let ti = pk; const lim = Math.max(sct.a, c.a - at(TURNIN_BACK_M));
    while (ti > lim && st(ti) > 0.2 * pv) ti--;
    let ap = ti, av = -Infinity;
    for (let q = ti, e = Math.min(c.b + at(APEX_PAST_M), sct.b); q <= e; q++) if (u(q) > av) { av = u(q); ap = q; }
    let to = ap, tv = Infinity;
    for (let q = ap, e = Math.min(c.b + at(OUT_PAST_M), sct.b); q <= e; q++) if (u(q) < tv) { tv = u(q); to = q; }
    let rmin = Infinity; const hh = Math.max(1, at(RADIUS_ARM_M));
    for (let q = Math.max(ti, hh); q <= Math.min(to, N - 1 - hh); q++) {
      const r = radius3(l.x[q - hh], l.y[q - hh], l.x[q], l.y[q], l.x[q + hh], l.y[q + hh]); if (r < rmin) rmin = r;
    }
    let vmin = Infinity; for (let q = c.a; q <= c.b; q++) if (l.v[q] < vmin) vmin = l.v[q];
    const every = Math.max(1, Math.round(STEP_M / step)), line = new Float32Array(Math.floor((sct.b - sct.a) / every) + 1);
    for (let j = 0; j < line.length; j++) line[j] = u(sct.a + j * every);
    return { lap: l.lap.idx, corner: c.n, time: l.t[sct.b] - l.t[sct.a], entry: l.v[sct.a], minSpeed: vmin, minRadius: isFinite(rmin) ? rmin : null,
      turnIn: ti * step, offTurnIn: u(ti), offApex: av, offOut: tv, line };
  }

  /* Every pass through every corner of one session's laps that count (complete, valid, not a pit lap, no position jump,
     not in a tow or following another car). */
  function passes(session) {
    const f = frame([session]);
    if (!f || !f.mean) return [];
    const out = [];
    for (const l of f.laps) if (counts(l.lap)) for (let k = 0; k < f.scts.length; k++) out.push(passOf(f, l, k));
    return out;
  }

  /* ---------- 2b. your quickest passes ---------- */

  const FIELDS = ['minSpeed', 'minRadius', 'turnIn', 'offTurnIn', 'offApex', 'offOut'];
  function meanLine(list) {
    const n = Math.min(...list.map((p) => p.line.length)), o = new Float32Array(n);
    for (const p of list) for (let j = 0; j < n; j++) o[j] += p.line[j] / list.length;
    return o;
  }
  const rms = (a, b) => { const n = Math.min(a.length, b.length); let s = 0; for (let j = 0; j < n; j++) s += (a[j] - b[j]) ** 2; return Math.sqrt(s / Math.max(1, n)); };

  /* The reference for one car at one track: per corner, the mean of the QUICK quickest passes, each pass's time taken
     against its own session's median for that section (quick for its run, not quick because that run had the better
     setup or less fuel). sessions: the first sets the frame and the corners. */
  function reference(sessions) {
    const f = frame(sessions);
    const res = { corners: [], laps: f ? f.laps.length : 0, sessions: f ? f.sessions.length : 0, jumps: f ? f.jumps : 0, frameId: f ? f.sessions[0].id : null };
    if (!f || !f.mean) return res;
    const laps = f.laps.filter((l) => counts(l.lap)).sort((a, b) => a.order - b.order);
    res.laps = laps.length;
    for (let k = 0; k < f.scts.length; k++) {
      const c = f.scts[k].c, ps = laps.map((l) => Object.assign(passOf(f, l, k), { sid: l.s.id }));
      res.corners.push(summarise(c, ps));
    }
    res.path = refPath(f, res);
    return res;
  }

  /* One corner's reference from its passes (in driven order; each with sid, time, line and the measures). */
  function summarise(c, ps) {
    // time against the median of its own session
    const bySid = new Map();
    for (const p of ps) (bySid.get(p.sid) || bySid.set(p.sid, []).get(p.sid)).push(p.time);
    const medOf = new Map(Array.from(bySid, ([sid, ts]) => [sid, U.median(ts)]));
    for (const p of ps) p.rel = p.time - medOf.get(p.sid);
    const row = { n: c.n, name: c.name, dir: c.dir, band: c.band, passes: ps.length, sessions: bySid.size, settled: false, turnInOk: false, quick: null, sd: null, all: ps };
    if (ps.length < QUICK) return row;
    const quick = ps.slice().sort((a, b) => a.rel - b.rel).slice(0, QUICK);
    row.quick = { rel: mean(quick.map((p) => p.rel)), line: meanLine(quick), laps: quick.map((p) => p.lap) };
    for (const fd of FIELDS) { const v = quick.map((p) => p[fd]).filter(isNum); row.quick[fd] = v.length ? mean(v) : null; }
    row.sd = {};
    for (const fd of FIELDS) row.sd[fd] = sd(ps.map((p) => p[fd]).filter(isNum));
    row.turnInOk = row.sd.turnIn < 10;
    // settled: in driven order, the running quickest-three mean line has stayed within SETTLE_RMS of the final one for
    // the last SETTLE_LAST passes
    if (ps.length >= MIN_PASSES) {
      const top = []; let ok = 0;
      for (let i = 0; i < ps.length; i++) {
        top.push(ps[i]); top.sort((a, b) => a.rel - b.rel); if (top.length > QUICK) top.length = QUICK;
        if (i >= ps.length - SETTLE_LAST && rms(meanLine(top), row.quick.line) <= SETTLE_RMS) ok++;
      }
      row.settled = ok === SETTLE_LAST;
    }
    return row;
  }

  /* The quickest-passes line as x/y every STEP_M round the lap, in the frame of the first session. */
  function refPath(f, ref) {
    const xs = [], ys = [], every = Math.max(1, Math.round(STEP_M / f.step)), M = f.mean;
    for (let k = 0; k < f.scts.length; k++) {
      const sct = f.scts[k], row = ref.corners[k], sg = sct.c.dir === 'L' ? 1 : -1;
      if (!row.quick) { xs.push(NaN); ys.push(NaN); continue; }
      for (let j = 0; j < row.quick.line.length; j++) {
        const q = sct.a + j * every; if (q > sct.b || (k < f.scts.length - 1 && q >= f.scts[k + 1].a)) break;
        const o = sg * row.quick.line[j];
        xs.push(M.x[q] - o * M.ty[q]); ys.push(M.y[q] + o * M.tx[q]);
      }
    }
    return { x: Float64Array.from(xs), y: Float64Array.from(ys) };
  }

  /* ---------- 2c. habits ---------- */

  const m1 = (v) => Math.abs(v).toFixed(1) + ' m';
  const POS_TEXT = {
    // out: this run sits nearer the outside than the quickest passes, so the action moves it in; in: the other way
    offTurnIn: { out: (d) => 'start the corner ' + m1(d) + ' nearer the inside', in: (d) => 'start the corner ' + m1(d) + ' further out', where: 'at turn-in' },
    offApex: { out: (d) => 'run ' + m1(d) + ' closer to the inside at the apex', in: (d) => 'run ' + m1(d) + ' further from the inside at the apex', where: 'at the apex' },
    offOut: { out: (d) => 'run ' + m1(d) + ' less wide on exit', in: (d) => 'let the car run ' + m1(d) + ' further out on exit', where: 'on exit' },
  };

  /* What this run does differently from the reference, corner by corner. Only settled corners give an item; the rest are
     listed in pending with how many passes they have. */
  function habits(session, ref) {
    const out = { items: [], pending: [] };
    if (!ref || !ref.corners) return out;
    for (const row of ref.corners) {
      if (!row.settled) {
        out.pending.push({ corner: row.n, name: row.name, passes: row.passes,
          text: row.name + ': ' + (row.passes < MIN_PASSES ? row.passes + ' of ' + MIN_PASSES + ' passes' : row.passes + ' passes, not settled yet') });
        continue;
      }
      const mine = row.all.filter((p) => p.sid === session.id), n = mine.length, q = row.quick;
      if (n < 3) continue;
      const holds = (k) => k >= 3 && k > HABIT_SHARE * n;
      const found = [];
      // minimum speed
      const slow = mine.filter((p) => p.minSpeed <= q.minSpeed - SPEED_MS);
      if (holds(slow.length)) found.push({ kind: 'speed', on: slow.length, size: kmh(q.minSpeed - med(mine.map((p) => p.minSpeed))) });
      // smallest radius
      if (isNum(q.minRadius) && q.minRadius <= RADIUS_MAX) {
        const tight = mine.filter((p) => isNum(p.minRadius) && p.minRadius <= q.minRadius * (1 - RADIUS_SHARE));
        if (holds(tight.length)) found.push({ kind: 'radius', on: tight.length, size: q.minRadius / med(mine.map((p) => p.minRadius).filter(isNum)) - 1 });
      }
      // position across the road; "out" means this run is nearer the outside than the reference
      for (const fd of ['offTurnIn', 'offApex', 'offOut']) {
        if (!isNum(q[fd])) continue;
        const outer = mine.filter((p) => p[fd] <= q[fd] - POS_M), inner = mine.filter((p) => p[fd] >= q[fd] + POS_M);
        const side = outer.length >= inner.length ? outer : inner, dir = side === outer ? 'out' : 'in';
        if (holds(side.length)) found.push({ kind: 'position', fd, dir, on: side.length, size: med(side.map((p) => q[fd] - p[fd])) });
      }
      // turn-in point, only where it is repeatable
      if (row.turnInOk) {
        const early = mine.filter((p) => p.turnIn <= q.turnIn - TURNIN_M), late = mine.filter((p) => p.turnIn >= q.turnIn + TURNIN_M);
        const side = early.length >= late.length ? early : late;
        if (holds(side.length)) found.push({ kind: 'turnin', dir: side === early ? 'early' : 'late', on: side.length, size: Math.abs(med(side.map((p) => p.turnIn)) - q.turnIn) });
      }
      // Only minimum speed and the arc make an item: those are the two that went with time. Where the car sat across the
      // road, and where it turned in, mostly did not (and a wider exit went with slower passes), so on their own they
      // are shown in the corner table as a difference and never as something to do.
      if (!found.some((x) => x.kind === 'speed' || x.kind === 'radius')) continue;
      const lead = found[0], speed = found.find((x) => x.kind === 'speed'), arc = found.find((x) => x.kind === 'radius');
      const say = (x) => x.kind === 'speed' ? 'carry more speed through the middle' : x.kind === 'radius' ? 'open the arc'
        : x.kind === 'position' ? POS_TEXT[x.fd][x.dir](x.size) : 'turn in about ' + Math.round(x.size) + ' m ' + (x.dir === 'early' ? 'later' : 'earlier');
      // Speed and arc together read cause first: the wider arc is what lets the speed up.
      const acts = speed && arc ? ['open the arc and carry more speed through the middle'] : [say(lead)];
      const action = row.name + ': ' + acts[0] + '.';
      const facts = [];
      if (arc) facts.push('run a ' + Math.round(arc.size * 100) + '% wider arc');
      if (speed) facts.push('are ' + Math.max(1, Math.round(speed.size)) + ' km/h faster at the slowest point');
      for (const x of found.filter((x) => x.kind === 'position')) facts.push('sit ' + m1(x.size) + (x.dir === 'out' ? ' nearer the inside ' : ' nearer the outside ') + POS_TEXT[x.fd].where);
      const ti = found.find((x) => x.kind === 'turnin');
      if (ti) facts.push('turn in about ' + Math.round(ti.size) + ' m ' + (ti.dir === 'early' ? 'later' : 'earlier'));
      const youWere = lead.kind === 'speed' ? 'slower there' : lead.kind === 'radius' ? 'tighter' : lead.kind === 'turnin' ? 'turning in ' + (lead.dir === 'early' ? 'earlier' : 'later')
        : (lead.dir === 'out' ? 'nearer the outside ' : 'nearer the inside ') + POS_TEXT[lead.fd].where;
      const detail = 'Your quickest passes there ' + facts.join(' and ') + '. You were ' + youWere + ' on ' + lead.on + ' of ' + n + ' passes this run.';
      // What your own quick passes are worth: this run's median section time (0 against itself) minus the reference's.
      const g = Math.max(0, -q.rel);
      out.items.push({ corner: row.n, name: row.name, band: row.band, kind: lead.kind, action, detail, on: lead.on, of: n, gain: g < 0.03 ? null : +g.toFixed(3), found });
    }
    out.items.sort((a, b) => (b.gain || 0) - (a.gain || 0));
    return out;
  }

  /* ---------- 2d. the computed ideal line ---------- */

  /* The road used at one station: the second-farthest position on each side, so one excursion does not set it.
     [lo, hi], or null with fewer than two positions. */
  function secondFarthest(vals) {
    if (vals.length < 2) return null;
    const v = vals.slice().sort((a, b) => a - b);
    return [v[1], v[v.length - 2]];
  }

  /* Least curvature through stations (px, py) with unit left normals (nx, ny), each offset held in [lo, hi].

     What is minimised is curvature squared along the path: sum over stations of |D_j|^2 / h_j^3, where
     D_j = P_{j-1} - 2 P_j + P_{j+1} and h_j is the spacing of the path there (|D| is about curvature x h^2, so this is
     curvature^2 x h). The plain sum of |D_j|^2 is not used: it is smaller wherever the stations sit closer together,
     which is the inside of every corner, so it pulls the line to the inside and tightens the arc (first build, 16 Dec
     2026: tighter than the driver at two Tsukuba corners). The spacing depends on the line, so the weights are taken
     from the current line and the problem solved again, a few times.

     Each of those problems is a quadratic with box limits and a five-band matrix. It is solved by projected Newton:
     stations held at a limit by the gradient are fixed, the rest are solved exactly by a banded factorisation, and the
     step is cut back until the cost falls. Sweeping station by station (the first build) crept: it stopped moving
     1 mm a sweep while still metres from the answer.

     A closed loop is solved as an open line with a stretch of the lap repeated before and after it, and the middle
     copy is kept. Returns { off, sweeps (Newton steps in all), lastMove (m), converged }. */
  function solve(px, py, nx, ny, lo, hi, opts) {
    opts = opts || {};
    const N = px.length, closed = opts.closed !== false;
    const out0 = new Float64Array(N); for (let i = 0; i < N; i++) out0[i] = Math.min(hi[i], Math.max(lo[i], 0));
    if (N < 5) return { off: out0, sweeps: 0, lastMove: 0, converged: true };
    // Unrolled problem: K stations of the lap repeated at each end of a closed loop.
    const K = closed ? Math.min(N, 250) : 0, M = N + 2 * K, at = (m) => (closed ? ((m - K) % N + N) % N : m);
    const Bx = new Float64Array(M), By = new Float64Array(M), Nx = new Float64Array(M), Ny = new Float64Array(M), Lo = new Float64Array(M), Hi = new Float64Array(M), al = new Float64Array(M);
    for (let m = 0; m < M; m++) { const i = at(m); Bx[m] = px[i]; By[m] = py[i]; Nx[m] = nx[i]; Ny[m] = ny[i]; Lo[m] = lo[i]; Hi[m] = hi[i]; al[m] = out0[i]; }
    const H0 = new Float64Array(M), H1 = new Float64Array(M), H2 = new Float64Array(M), bv = new Float64Array(M), g = new Float64Array(M), w = new Float64Array(M);
    const X = new Float64Array(M), Y = new Float64Array(M), trial = new Float64Array(M), prev = new Float64Array(M);
    const hAt = (i, k) => (k === i ? H0[i] : k === i + 1 ? H1[i] : k === i + 2 ? H2[i] : 0); // k >= i
    const cost = (a) => { let f = 0; for (let i = 0; i < M; i++) { let r = H0[i] * a[i] * 0.5; if (i + 1 < M) r += H1[i] * a[i + 1]; if (i + 2 < M) r += H2[i] * a[i + 2]; f += 2 * a[i] * r + 2 * bv[i] * a[i]; } return f; };
    const grad = (a) => { for (let i = 0; i < M; i++) { let r = H0[i] * a[i] + bv[i]; if (i + 1 < M) r += H1[i] * a[i + 1]; if (i + 2 < M) r += H2[i] * a[i + 2]; if (i >= 1) r += H1[i - 1] * a[i - 1]; if (i >= 2) r += H2[i - 2] * a[i - 2]; g[i] = r; } };
    let steps = 0, lastMove = 0, converged = false;
    for (let outer = 0; outer < 8; outer++) {
      // weights from the spacing of the current line
      for (let m = 0; m < M; m++) { X[m] = Bx[m] + al[m] * Nx[m]; Y[m] = By[m] + al[m] * Ny[m]; prev[m] = al[m]; }
      for (let j = 1; j < M - 1; j++) { const h = Math.max(0.05, (Math.hypot(X[j] - X[j - 1], Y[j] - Y[j - 1]) + Math.hypot(X[j + 1] - X[j], Y[j + 1] - Y[j])) / 2); w[j] = 1 / (h * h * h); }
      H0.fill(0); H1.fill(0); H2.fill(0); bv.fill(0);
      for (let j = 1; j < M - 1; j++) {
        const dx = Bx[j - 1] - 2 * Bx[j] + Bx[j + 1], dy = By[j - 1] - 2 * By[j] + By[j + 1], wj = w[j];
        for (let a = 0; a < 3; a++) {
          const ia = j - 1 + a, ca = a === 1 ? -2 : 1;
          bv[ia] += wj * ca * (dx * Nx[ia] + dy * Ny[ia]);
          for (let b = a; b < 3; b++) {
            const ib = j - 1 + b, v = wj * ca * (b === 1 ? -2 : 1) * (Nx[ia] * Nx[ib] + Ny[ia] * Ny[ib]);
            if (b === a) H0[ia] += v; else if (b === a + 1) H1[ia] += v; else H2[ia] += v;
          }
        }
      }
      let big = 0; for (let i = 0; i < M; i++) if (H0[i] > big) big = H0[i];
      const mu = 1e-9 * (big || 1); // keeps the factorisation sound where the line is free to slide (a bare straight)
      let f = cost(al);
      for (let it = 0; it < 200; it++) {
        grad(al);
        // free stations: not held at a limit by the gradient, and not a single-point limit
        const F = [];
        for (let i = 0; i < M; i++) {
          if (Hi[i] - Lo[i] <= 1e-12) continue;
          if (al[i] <= Lo[i] + 1e-4 && g[i] > 0) continue;
          if (al[i] >= Hi[i] - 1e-4 && g[i] < 0) continue;
          F.push(i);
        }
        const m = F.length; if (!m) { converged = true; break; }
        // banded LDL' of the free block (band 2 survives leaving stations out) and the Newton step
        const d = new Float64Array(m), l1 = new Float64Array(m), l2 = new Float64Array(m), y = new Float64Array(m), p = new Float64Array(m);
        for (let r = 0; r < m; r++) {
          const i = F[r], e = r + 1 < m ? hAt(i, F[r + 1]) : 0, q = r + 2 < m ? hAt(i, F[r + 2]) : 0;
          let dr = H0[i] + mu;
          if (r >= 1) dr -= l1[r - 1] * l1[r - 1] * d[r - 1];
          if (r >= 2) dr -= l2[r - 2] * l2[r - 2] * d[r - 2];
          if (!(dr > 1e-300)) dr = mu || 1e-300;
          d[r] = dr;
          l1[r] = (e - (r >= 1 ? l2[r - 1] * d[r - 1] * l1[r - 1] : 0)) / dr;
          l2[r] = q / dr;
          y[r] = -g[i] - (r >= 1 ? l1[r - 1] * y[r - 1] : 0) - (r >= 2 ? l2[r - 2] * y[r - 2] : 0);
        }
        for (let r = m - 1; r >= 0; r--) p[r] = y[r] / d[r] - (r + 1 < m ? l1[r] * p[r + 1] : 0) - (r + 2 < m ? l2[r] * p[r + 2] : 0);
        // step, cut back until the cost falls
        let t = 1, moved = 0, ok = false;
        for (let cut = 0; cut < 40; cut++) {
          trial.set(al); let dir = 0; moved = 0;
          for (let r = 0; r < m; r++) { const i = F[r], v = Math.min(Hi[i], Math.max(Lo[i], al[i] + t * p[r])); dir += g[i] * (v - al[i]); const mv = Math.abs(v - al[i]); if (mv > moved) moved = mv; trial[i] = v; }
          const ft = cost(trial);
          if (ft <= f + 2e-4 * dir || moved < 1e-9) { al.set(trial); f = ft; ok = true; break; }
          t /= 2;
        }
        steps++;
        if (!ok || moved < 1e-6) { converged = ok; break; }
      }
      lastMove = 0; for (let m2 = 0; m2 < M; m2++) { const mv = Math.abs(al[m2] - prev[m2]); if (mv > lastMove) lastMove = mv; }
      if (lastMove < 1e-3) break;
      converged = false; // the weights moved the line: solve again with the new spacing
    }
    const off = new Float64Array(N); for (let i = 0; i < N; i++) off[i] = al[K + i];
    return { off, sweeps: steps, lastMove, converged: lastMove < 1e-3 };
  }

  /* Smallest radius (m) of a polyline between stations a and b, points RADIUS_ARM_M apart. */
  function minRadiusOf(x, y, a, b, arm, closed) {
    const N = x.length; let r = Infinity;
    for (let i = a; i <= b; i++) {
      const p = closed ? (i - arm + N) % N : i - arm, q = closed ? (i + arm) % N : i + arm;
      if (p < 0 || q >= N) continue;
      const v = radius3(x[p], y[p], x[i % N], y[i % N], x[q], y[q]); if (v < r) r = v;
    }
    return r;
  }

  /* The line of least curvature inside the road that is known. Le Mans Ultimate: inside the track edges (Track Edge and
     Path Lateral), MARGIN_M from each. iRacing: inside the road the driver's valid laps have used on the track surface,
     the second-farthest position on each side (one excursion does not set the road); needs MIN_IDEAL_LAPS laps.
     ref (optional): reference() of the same sessions, for the per-corner comparison. Null when it cannot be made. */
  function ideal(sessions, ref) {
    const f = frame(sessions);
    if (!f || !f.mean || !f.corners.length) return null;
    const every = Math.max(1, Math.round(STEP_M / f.step)), N = f.N, M = f.mean;
    const st = []; for (let k = 0; k < N - 1; k += every) st.push(k);
    const n = st.length, px = new Float64Array(n), py = new Float64Array(n), nx = new Float64Array(n), ny = new Float64Array(n), lo = new Float64Array(n), hi = new Float64Array(n);
    const edges = f.laps.filter((l) => l.te && l.pl);
    let road = null, mirrored = 0, width = null;
    const lapsUsed = f.laps.length;
    if (edges.length) {
      road = 'edges';
      /* The game's centre path is the car's position moved back by Path Lateral (positive = right of travel). It is kept
         as an offset across the mean line (c, left positive): stations stay on the smooth mean line, because a centre
         path rebuilt point by point carries about 0.5 m of lap-to-lap scatter along the track as well as across it, and
         that scatter along the track reads as curvature no offset across it can take out. */
      const widths = [];
      for (let i = 0; i < n; i++) {
        const k = st[i], cs = [], L = [], R = [];
        px[i] = M.x[k]; py[i] = M.y[k]; nx[i] = -M.ty[k]; ny[i] = M.tx[k];
        for (const l of edges) {
          const p = l.pl[k], e = l.te[k];
          if (!(p === p) || !(e === e)) continue;
          cs.push(l.off[k] + p);
          if (e < 0) L.push(-e); else if (e > 0) R.push(e);
        }
        let le = L.length ? U.median(L) : null, ri = R.length ? U.median(R) : null;
        if (!cs.length || (le == null && ri == null)) { lo[i] = hi[i] = 0; continue; }
        if (le == null || ri == null) { mirrored++; if (le == null) le = ri; else ri = le; }
        const c = mean(cs);
        widths.push(le + ri);
        hi[i] = c + Math.max(0, le - MARGIN_M); lo[i] = c - Math.max(0, ri - MARGIN_M);
      }
      width = widths.length ? U.median(widths) : null;
    } else {
      const on = f.laps; // every valid lap, traffic or not: the road is the road
      if (on.length < MIN_IDEAL_LAPS) return null;
      road = 'used';
      for (let i = 0; i < n; i++) {
        const k = st[i];
        px[i] = M.x[k]; py[i] = M.y[k]; nx[i] = -M.ty[k]; ny[i] = M.tx[k];
        const lim = secondFarthest(on.filter((l) => !l.surf || l.surf[k]).map((l) => l.off[k]));
        if (!lim) { lo[i] = hi[i] = 0; continue; }
        lo[i] = lim[0]; hi[i] = lim[1];
      }
      const ws = []; for (let i = 0; i < n; i++) ws.push(hi[i] - lo[i]);
      width = U.median(ws);
    }
    const sol = solve(px, py, nx, ny, lo, hi);
    const x = new Float64Array(n), y = new Float64Array(n);
    let inside = 0;
    for (let i = 0; i < n; i++) { x[i] = px[i] + sol.off[i] * nx[i]; y[i] = py[i] + sol.off[i] * ny[i]; if (sol.off[i] >= lo[i] - 1e-9 && sol.off[i] <= hi[i] + 1e-9) inside++; }
    ref = ref || reference(sessions);
    const arm = Math.max(1, Math.round(RADIUS_ARM_M / STEP_M));
    const corners = f.corners.map((c, k) => {
      const a = Math.floor(c.a / every), b = Math.min(n - 1, Math.ceil(c.b / every));
      const idealRadius = minRadiusOf(x, y, a, b, arm, true), row = ref && ref.corners[k];
      const quickRadius = row && row.quick ? row.quick.minRadius : null, quickSpeed = row && row.quick ? row.quick.minSpeed : null;
      const shown = isNum(idealRadius) && isNum(quickRadius) && quickRadius <= RADIUS_MAX && idealRadius >= quickRadius * (1 + RADIUS_SHARE);
      return { n: c.n, name: c.name, idealRadius: isFinite(idealRadius) ? idealRadius : null, quickRadius, quickSpeed, settled: !!(row && row.settled),
        speedAtGrip: shown && isNum(quickSpeed) ? quickSpeed * Math.sqrt(idealRadius / quickRadius) : null };
    });
    const d = st.map((k) => k * f.step);
    return { road, laps: road === 'edges' ? edges.length : lapsUsed, d, x, y, off: sol.off, lo, hi, width, mirroredShare: n ? mirrored / n : 0,
      corners, base: { px, py, nx, ny }, sweeps: sol.sweeps, lastMove: sol.lastMove, converged: sol.converged, inside: n ? inside / n : 1, frameId: f.sessions[0].id };
  }

  /* Wording for a corner whose ideal arc is wider than the quickest passes'. */
  function idealText(c, road) {
    if (!c || !isNum(c.speedAtGrip)) return '';
    return c.name + ': the widest arc inside ' + (road === 'edges' ? 'the track edges' : 'the road you have used') + ' is ' + Math.round(c.idealRadius) + ' m against '
      + Math.round(c.quickRadius) + ' m on your quickest passes: about ' + Math.max(1, Math.round(kmh(c.speedAtGrip - c.quickSpeed))) + ' km/h more at the slowest point at the grip you already use.';
  }

  STA.line = { NOISE_M, MIN_PASSES, QUICK, SETTLE_RMS, SETTLE_LAST, SPEED_MS, RADIUS_SHARE, RADIUS_MAX, POS_M, TURNIN_M, STEP_M, JUMP_M, MARGIN_M, HABIT_SHARE,
    ON_TRACK, MIN_IDEAL_LAPS, shift, sections, passes, reference, summarise, secondFarthest, habits, ideal, solve, idealText, radius3,
    clear: () => frames.clear() };
})(typeof window !== 'undefined' ? window : globalThis);
