/* Other cars on track: which laps were driven clear, in a tow, or following another car, as one label per lap
   (lap.traffic) and one count per session (session.meta.traffic). Pure functions, no DOM.

   iRacing only: every .ibt has CarDistAhead, the distance along the track to the nearest car ahead (exactly 500000
   when there is none, and always 500000 in Offline Testing and on pit road). There are no per-car channels, so which
   car it is, or whether it is being lapped, cannot be known. In Lone Qualify the channel reports cars that are not on
   the player's track, so those laps are clear whatever it says. Le Mans Ultimate has nothing usable yet: its sessions
   have no traffic record and nothing about them changes.

   Measured on the owner's recordings (16 Dec 2026): a tow under full throttle shows within 1 s of the car ahead in
   the FF1600 and nothing beyond it; a tow lap was not quicker and a lap spent following was not slower. So the labels
   are facts about the lap, never a claim that it was helped or hurt, and lap-time work prefers the clear laps only
   because they leave the setup as the one thing that changed.

   Lap record:     { key: 'clear' | 'tow' | 'following' | 'some', tow, follow (shares 0..1), nearest (m, or null) }
   Session record: { known: true, timed, clear, tow, following, some, alone } over the timed laps, or { known: false } */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const NONE = 400000;            // a distance at or above this is "no car" (the sim writes 500000)
  const GAP_S = 1.0;              // within this time of the car ahead a tow showed in the measurements
  const TOW_SHARE = 0.10, FOLLOW_SHARE = 0.25, CLEAR_SHARE = 0.02;
  const MIN_CLEAR = 3;            // fewer laps out of traffic than this and lap-time work keeps every lap
  const CORNER_FRACTION = 0.42;   // 0.8 g over the FF1600's 1.91 g 99th percentile, scaled to each car's grip
  const LABELS = [{ key: 'clear', label: 'Clear' }, { key: 'tow', label: 'In a tow' }, { key: 'following', label: 'Following' }, { key: 'some', label: 'Some traffic' }];
  const LABEL = {}; for (const l of LABELS) LABEL[l.key] = l.label;
  const TAG = { tow: 'tow', following: 'following', some: 'traffic' };
  // Session kinds with no other car on the player's track, whatever the channel says.
  const ALONE_KINDS = /^(offline testing|lone qualify)$/i;

  const num = (x) => typeof x === 'number' && isFinite(x);
  const noCar = (a) => !num(a) || a >= NONE;

  function ofLap(sh) {
    const tow = (sh && sh.tow) || 0, follow = (sh && sh.follow) || 0;
    if (follow >= FOLLOW_SHARE) return 'following';
    if (tow >= TOW_SHARE) return 'tow';
    if (tow < CLEAR_SHARE && follow < CLEAR_SHARE) return 'clear';
    return 'some';
  }

  const straightAt = (ch, i) => ch.throttle[i] >= 0.98 && !(ch.brake && ch.brake[i] >= 0.02) && Math.abs(ch.latG[i]) < 0.25 && !(ch.onPit && ch.onPit[i] > 0.5) && ch.speed[i] > 15;

  /* Shares of one lap's samples [i0, i1) within GAP_S of the car ahead. cornerG: |lateral g| above which a sample is
     cornering. */
  function shares(ch, i0, i1, cornerG) {
    const a = ch.carAhead;
    let st = 0, tw = 0, cn = 0, fw = 0, nearest = Infinity;
    for (let i = i0; i < i1; i++) {
      const d = a[i], car = !noCar(d), close = car && d / Math.max(ch.speed[i], 1) < GAP_S;
      if (car && d < nearest) nearest = d;
      if (straightAt(ch, i)) { st++; if (close) tw++; }
      if (Math.abs(ch.latG[i]) > cornerG) { cn++; if (close) fw++; }
    }
    return { tow: st ? tw / st : 0, follow: cn ? fw / cn : 0, nearest: nearest === Infinity ? null : +nearest.toFixed(1) };
  }

  /* Labels every lap of a finished iRacing session and returns the session record. ch needs carAhead (m), speed (m/s),
     throttle, brake, latG (g), onPit; kindAt(i) gives the session type ('Practice', 'Lone Qualify', ...) at sample i.
     A session without the channel gets { known: false } and lap.traffic = null on every lap. */
  function label(laps, ch, kindAt) {
    if (!ch || !ch.carAhead || !ch.speed || !ch.throttle || !ch.latG) { for (const l of laps) l.traffic = null; return { known: false }; }
    const timed = laps.filter((l) => l.complete && l.valid);
    // Cornering = above CORNER_FRACTION of this car's 99th percentile of |lateral g| on its timed laps.
    const g = [];
    for (const l of timed) for (let i = l.i0; i < l.i1; i++) { const v = Math.abs(ch.latG[i]); if (v === v) g.push(v); }
    let cornerG = 0.8;
    if (g.length) { g.sort((x, y) => x - y); cornerG = CORNER_FRACTION * g[Math.min(g.length - 1, Math.floor(0.99 * (g.length - 1)))]; }
    for (const l of laps) {
      const kind = kindAt ? kindAt(l.i0) : '';
      if (ALONE_KINDS.test(String(kind || ''))) { l.traffic = { key: 'clear', tow: 0, follow: 0, nearest: null }; continue; }
      const sh = shares(ch, l.i0, l.i1, cornerG);
      l.traffic = { key: ofLap(sh), tow: +sh.tow.toFixed(3), follow: +sh.follow.toFixed(3), nearest: sh.nearest };
    }
    const rec = { known: true, timed: timed.length, clear: 0, tow: 0, following: 0, some: 0, alone: true };
    for (const l of timed) {
      rec[l.traffic.key]++;
      if (rec.alone && !ALONE_KINDS.test(String((kindAt && kindAt(l.i0)) || ''))) for (let i = l.i0; i < l.i1; i++) if (!noCar(ch.carAhead[i])) { rec.alone = false; break; }
    }
    return rec;
  }

  const isClear = (lap) => !lap || !lap.traffic || lap.traffic.key === 'clear';
  /* A lap that lap-time work keeps: clear, or with only a little traffic ('some': under a tenth of the straights in a
     tow and under a quarter of the cornering behind a car). Leaving the 'some' laps out as well was tried on the
     owner's recordings and cost more than it gave: one Valkyrie run lost its fastest lap for 3% of traffic and its
     typical lap moved 0.85 s on three laps. */
  const counts = (lap) => isClear(lap) || lap.traffic.key === 'some';

  /* The laps of the list that count (not in a tow, not following) when there are at least `min` of them, else the list
     as it is. A list in which no lap has a traffic record (Le Mans Ultimate, an .ibt without the channel) comes back
     unchanged with basis 'all'. */
  function prefer(laps, min) {
    laps = laps || [];
    if (min == null) min = MIN_CLEAR;
    if (!laps.some((l) => l && l.traffic)) return { laps: laps.slice(), basis: 'all', left: 0 };
    const clear = laps.filter(counts);
    return clear.length >= min ? { laps: clear, basis: 'clear', left: laps.length - clear.length } : { laps: laps.slice(), basis: 'all', left: 0 };
  }

  const text = (lap) => (isClear(lap) ? '' : TAG[lap.traffic.key] || 'traffic');
  const pct = (x) => Math.round(x * 100) + '%';
  /* One sentence for a tooltip; '' when traffic is not known. */
  function detail(lap) {
    const t = lap && lap.traffic;
    if (!t) return '';
    if (t.key === 'clear' && !t.tow && !t.follow) return 'No car within 1 s ahead.';
    return 'Within 1 s of the car ahead on ' + pct(t.tow) + ' of the straights and ' + pct(t.follow) + ' of the cornering.' + (num(t.nearest) ? ' Closest ' + Math.round(t.nearest) + ' m.' : '');
  }

  STA.traffic = { NONE, GAP_S, TOW_SHARE, FOLLOW_SHARE, CLEAR_SHARE, MIN_CLEAR, CORNER_FRACTION, LABELS, ALONE_KINDS, ofLap, shares, label, isClear, counts, prefer, text, detail,
    labelOf: (k) => LABEL[k] || '' };
})(typeof window !== 'undefined' ? window : globalThis);
