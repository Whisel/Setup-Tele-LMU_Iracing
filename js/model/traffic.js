(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const NONE = 400000;
  const GAP_S = 1.0;
  const TOW_SHARE = 0.10, FOLLOW_SHARE = 0.25, CLEAR_SHARE = 0.02;
  const MIN_CLEAR = 3;
  const CORNER_FRACTION = 0.42;
  const LABELS = [{ key: 'clear', label: 'Clear' }, { key: 'tow', label: 'In a tow' }, { key: 'following', label: 'Following' }, { key: 'some', label: 'Some traffic' }];
  const LABEL = {}; for (const l of LABELS) LABEL[l.key] = l.label;
  const TAG = { tow: 'tow', following: 'following', some: 'traffic' };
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

  function label(laps, ch, kindAt) {
    if (!ch || !ch.carAhead || !ch.speed || !ch.throttle || !ch.latG) { for (const l of laps) l.traffic = null; return { known: false }; }
    const timed = laps.filter((l) => l.complete && l.valid);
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
  const counts = (lap) => isClear(lap) || lap.traffic.key === 'some';

  function prefer(laps, min) {
    laps = laps || [];
    if (min == null) min = MIN_CLEAR;
    if (!laps.some((l) => l && l.traffic)) return { laps: laps.slice(), basis: 'all', left: 0 };
    const clear = laps.filter(counts);
    return clear.length >= min ? { laps: clear, basis: 'clear', left: laps.length - clear.length } : { laps: laps.slice(), basis: 'all', left: 0 };
  }

  const text = (lap) => (isClear(lap) ? '' : TAG[lap.traffic.key] || 'traffic');
  const pct = (x) => Math.round(x * 100) + '%';
  function detail(lap) {
    const t = lap && lap.traffic;
    if (!t) return '';
    if (t.key === 'clear' && !t.tow && !t.follow) return 'No car within 1 s ahead.';
    return 'Within 1 s of the car ahead on ' + pct(t.tow) + ' of the straights and ' + pct(t.follow) + ' of the cornering.' + (num(t.nearest) ? ' Closest ' + Math.round(t.nearest) + ' m.' : '');
  }

  STA.traffic = { NONE, GAP_S, TOW_SHARE, FOLLOW_SHARE, CLEAR_SHARE, MIN_CLEAR, CORNER_FRACTION, LABELS, ALONE_KINDS, ofLap, shares, label, isClear, counts, prefer, text, detail,
    labelOf: (k) => LABEL[k] || '' };
})(typeof window !== 'undefined' ? window : globalThis);
