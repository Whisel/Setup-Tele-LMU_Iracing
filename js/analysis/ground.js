(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const MARKS = {
    'superformulasf23 honda': { front: { mid: 5 }, rear: { mid: 2 } },
    'superformulalights324': { front: { mid: 0, maxGap: 8 } },
  };
  const DEFAULT_MARK = { mid: 0, maxGap: 8 };
  const CLOSE_MM = 4, MIN_SPEED = 20, KERB_PAD_S = 0.15, PLACE_M = 15, LOW_ROOM_MM = CLOSE_MM, BRAKE = 0.2, BRAKE_G = -0.5, LAT_G = 1, FAST_SHARE = 0.8, FALL_PCT = 0.99;
  const BEFORE_S = 0.3, FALL_SAMPLES = 3, LEAD_SAMPLES = 6, PLATFORM_SPEED = 15, PLATFORM_KMH = 10, PLATFORM_MIN = 30, TOP_SPEED_PCT = 0.995;
  // https://github.com/nlp80/irFFB/blob/master/irFFB/irsdk_defines.h
  const ASPHALT_FIRST = 1, ASPHALT_LAST = 8;
  const ON_TRACK = 3;
  const AXLES = ['front', 'rear'];
  const CLEAR = 0, CLOSE = 1, GROUND = 2, KERB = 3;

  const plain = (name) => String(name == null ? '' : name).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const counted = (session) => (session.laps || []).filter((l) => l.complete && l.valid);

  function markFor(car, axle) {
    const key = Object.keys(MARKS).find((k) => plain(k) === plain(car)), own = key && MARKS[key][axle], m = own || DEFAULT_MARK;
    return { mid: m.mid, maxGap: m.maxGap == null ? null : m.maxGap, measured: !!own };
  }

  function heights(ch, axle) {
    if (ch.rideH) {
      const a = ch.rideH[axle === 'front' ? 0 : 2], b = ch.rideH[axle === 'front' ? 1 : 3];
      return { mid: (i) => (a[i] + b[i]) * 500, gap: (i) => Math.abs(a[i] - b[i]) * 1000 };
    }
    const one = axle === 'front' ? ch.rideF : ch.rideR;
    return one ? { mid: (i) => one[i] * 1000, gap: null } : null;
  }

  const has = (session) => !!(session && session.ch && (session.ch.rideH || session.ch.rideF || session.ch.rideR));

  const under = (h, mark, ch, i) => h.mid(i) < mark.mid && (mark.maxGap == null || !h.gap || h.gap(i) < mark.maxGap) && ch.speed[i] > MIN_SPEED;

  function rateOf(t) {
    const steps = [];
    for (let i = 1; i < t.length && steps.length < 500; i++) if (t[i] > t[i - 1]) steps.push(t[i] - t[i - 1]);
    return steps.length ? 1 / U.median(steps) : 60;
  }

  function offAsphalt(ch, from, to, pad) {
    const n = ch.speed.length, mask = new Uint8Array(n), mat = ch.material, surf = ch.surface;
    if (!mat && !surf) return mask;
    for (let i = Math.max(0, from - pad), e = Math.min(n, to + pad); i < e; i++) {
      if ((mat && !(mat[i] >= ASPHALT_FIRST && mat[i] <= ASPHALT_LAST)) || (surf && surf[i] !== ON_TRACK)) mask.fill(1, Math.max(0, i - pad), Math.min(n, i + pad + 1));
    }
    return mask;
  }

  function quantile(values, p) {
    if (!values.length) return NaN;
    const s = Float64Array.from(values).sort(), k = (s.length - 1) * p, f = Math.floor(k), c = Math.min(s.length - 1, f + 1);
    return s[f] + (s[c] - s[f]) * (k - f);
  }
  const middle = (values) => { const v = values.filter(U.isNum); return v.length ? quantile(v, 0.5) : null; };

  function platformOf(h, ch, laps, off) {
    const at = [];
    for (const l of laps) for (let i = l.i0; i < l.i1; i++) if (!off[i] && ch.speed[i] > PLATFORM_SPEED) { const mid = h.mid(i); if (mid === mid) at.push([ch.speed[i] * 3.6, mid]); }
    at.sort((a, b) => a[0] - b[0]);
    const known = new Map();
    const first = (kmh) => { let lo = 0, hi = at.length; while (lo < hi) { const m = (lo + hi) >> 1; if (at[m][0] < kmh) lo = m + 1; else hi = m; } return lo; };
    return (kmh) => {
      const key = Math.round(kmh);
      if (!known.has(key)) {
        const near = [];
        for (let k = first(key - PLATFORM_KMH); k < at.length && at[k][0] <= key + PLATFORM_KMH; k++) near.push(at[k][1]);
        known.set(key, near.length >= PLATFORM_MIN ? quantile(near, 0.5) : null);
      }
      return known.get(key);
    };
  }

  const scaleOf = (session, lap) => { const span = lap.complete ? lap.d1 - lap.d0 : session.trackLen; return span > 0 ? session.trackLen / span : 1; };

  function analyse(session) {
    if (!has(session)) return null;
    const ch = session.ch, laps = counted(session), hz = rateOf(ch.t), pad = Math.round(KERB_PAD_S * hz), n = ch.speed.length;
    const hasKerbs = !!ch.material, off = offAsphalt(ch, 0, n, pad);
    const speeds = []; for (const l of laps) for (let i = l.i0; i < l.i1; i++) if (ch.speed[i] === ch.speed[i]) speeds.push(ch.speed[i]);
    const top = quantile(speeds, TOP_SPEED_PCT);
    const out = { marks: {}, laps: laps.length, hasKerbs, under: {}, events: [], places: [] };
    for (const axle of AXLES) {
      const mark = out.marks[axle] = markFor(session.meta.car, axle), h = heights(ch, axle);
      out.under[axle] = 0;
      if (!h || !laps.length) continue;
      const fall = (i) => (i < FALL_SAMPLES ? NaN : (h.mid(i - FALL_SAMPLES) - h.mid(i)) * hz / FALL_SAMPLES);
      const falls = [];
      for (const l of laps) for (let i = l.i0 + FALL_SAMPLES; i < l.i1; i++) if (!off[i]) { const v = fall(i); if (v === v) falls.push(v); }
      const sharp = quantile(falls, FALL_PCT), platformAt = platformOf(h, ch, laps, off);
      let samples = 0;
      for (const l of laps) {
        const k = scaleOf(session, l);
        for (let a = l.i0; a < l.i1; a++) {
          if (!under(h, mark, ch, a)) continue;
          let b = a; while (b + 1 < l.i1 && under(h, mark, ch, b + 1)) b++;
          let i = a, onKerb = false;
          for (let q = a; q <= b; q++) { if (h.mid(q) < h.mid(i)) i = q; if (off[q]) onKerb = true; }
          let drop = -Infinity;
          for (let q = Math.max(0, a - LEAD_SAMPLES); q <= i; q++) { const v = fall(q); if (v > drop) drop = v; }
          const kmh = ch.speed[i] * 3.6, mid = h.mid(i), platform = platformAt(kmh);
          const cls = hasKerbs && onKerb ? 'kerb' : drop >= sharp ? 'bump' : ch.brake && ch.brake[i] > BRAKE && ch.longG[i] < BRAKE_G ? 'braking'
            : Math.abs(ch.latG[i]) >= LAT_G ? 'cornering' : ch.speed[i] >= FAST_SHARE * top ? 'straight' : 'other';
          const room = platform == null ? null : platform - mark.mid, dip = platform == null ? null : platform - mid;
          out.events.push({ axle, lap: l.idx, i, d: (ch.distU[i] - l.dBase) * k, ms: (b - a + 1) / hz * 1000, kmh, mid,
            before: h.mid(Math.max(l.i0, a - Math.round(BEFORE_S * hz))), platform, room, dip, cls, kind: cls === 'kerb' ? 'kerb' : room != null && room <= LOW_ROOM_MM ? 'low' : 'soft' });
          samples += b - a + 1;
          a = b;
        }
      }
      out.under[axle] = samples / hz / laps.length;
      out.places.push(...placesOf(out.events.filter((e) => e.axle === axle), axle, laps.length));
    }
    out.places.sort((a, b) => b.share - a.share || b.laps - a.laps || b.ms - a.ms);
    return out;
  }

  function commonest(values) {
    const n = new Map(); for (const v of values) n.set(v, (n.get(v) || 0) + 1);
    return Array.from(n).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  }

  function placesOf(events, axle, of) {
    const groups = [];
    for (const e of events.slice().sort((a, b) => a.d - b.d)) {
      const g = groups[groups.length - 1];
      if (g && e.d - g[g.length - 1].d <= PLACE_M) g.push(e); else groups.push([e]);
    }
    return groups.map((g) => {
      const laps = new Set(g.map((e) => e.lap)).size, mid = (key) => middle(g.map((e) => e[key]));
      return { axle, d: mid('d'), d0: g[0].d, d1: g[g.length - 1].d, laps, of, share: laps / of, ms: g.reduce((t, e) => t + e.ms, 0) / of, kmh: mid('kmh'), low: Math.min(...g.map((e) => e.mid)),
        room: mid('room'), dip: mid('dip'), cls: commonest(g.map((e) => e.cls)), kind: commonest(g.map((e) => e.kind)) };
    });
  }

  function lapLevels(result, session, lap, grid) {
    const ch = session.ch, k = scaleOf(session, lap), out = {}, pad = Math.round(KERB_PAD_S * rateOf(ch.t));
    const off = result.hasKerbs ? offAsphalt(ch, lap.i0, lap.i1, pad) : null;
    const pos = (i) => (ch.distU[i] - lap.dBase) * k / grid.step;
    for (const axle of AXLES) {
      const levels = out[axle] = new Uint8Array(grid.n), h = heights(ch, axle), mark = result.marks[axle];
      if (!h) continue;
      for (let i = lap.i0; i < lap.i1; i++) {
        const level = under(h, mark, ch, i) ? (off && off[i] ? KERB : GROUND) : h.mid(i) < mark.mid + CLOSE_MM && ch.speed[i] > MIN_SPEED ? CLOSE : CLEAR;
        if (!level) continue;
        const p = pos(i), before = i > lap.i0 ? (pos(i - 1) + p) / 2 : p, after = i + 1 < lap.i1 ? (p + pos(i + 1)) / 2 : p;
        const a = U.clamp(Math.min(Math.round(p), Math.ceil(before)), 0, grid.n - 1), b = U.clamp(Math.max(Math.round(p), Math.floor(after)), 0, grid.n - 1);
        for (let q = a; q <= b; q++) if (level > levels[q]) levels[q] = level;
      }
    }
    return out;
  }

  function gridHeights(grid, axle) {
    const h = heights(grid, axle);
    return h ? Float32Array.from({ length: grid.n }, (_, i) => h.mid(i)) : null;
  }

  const shown = (result) => result.places.filter((p) => result.laps < 3 || p.laps >= 2);
  const struck = (result, axle) => result.places.some((p) => p.kind !== 'kerb' && (!axle || p.axle === axle));

  const DOING = { kerb: 'Over a kerb', bump: 'Over a bump', braking: 'Braking', cornering: 'Cornering', straight: 'On the straight', other: 'Other' };

  function pointsTo(p) {
    if (p.kind === 'kerb') return 'Kerb or paint';
    if (p.room == null) return 'Too few readings at this speed to tell';
    const runs = 'runs ' + Math.abs(p.room).toFixed(1) + ' mm ' + (p.room < 0 ? 'below' : 'above') + ' the mark';
    return p.kind === 'low' ? 'Too low: ' + runs + ' at this speed' : 'Too soft: ' + runs + ', fell ' + p.dip.toFixed(1) + ' mm';
  }

  function cures(hasThird, hasKerbs) {
    return [['low', 'Too low: it already runs within ' + LOW_ROOM_MM + ' mm of the mark at that speed. Raise that end' + (hasThird ? ', or hold it up with the third spring.' : ', or fit stiffer springs to hold it up.')],
      ['soft', 'Too soft: it has room at that speed and fell through it. Stiffer springs, more bump damping or packers at that end.']]
      .concat(hasKerbs ? [['kerb', 'Kerb or paint: the line, not the setup.']] : []);
  }

  const markText = (marks) => 'The mark is where the middle of the axle touches: ' + AXLES.map((axle) =>
    axle + ' under ' + marks[axle].mid + ' mm' + (marks[axle].maxGap == null ? '' : ' with left and right within ' + marks[axle].maxGap + ' mm') + (marks[axle].measured ? ', measured on this car' : ', by the channel alone for this car')).join('; ') + '.';

  STA.ground = { MARKS, DEFAULT_MARK, CLOSE_MM, MIN_SPEED, KERB_PAD_S, PLACE_M, LOW_ROOM_MM, BRAKE, BRAKE_G, LAT_G, FAST_SHARE, FALL_PCT, DOING,
    has, markFor, analyse, lapLevels, gridHeights, shown, struck, pointsTo, cures, markText };
})(typeof window !== 'undefined' ? window : globalThis);
