(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;

  const CELL = 10;
  const ZONES = ['S', 'B', 'L', 'M', 'H'];
  const ZONE_TEXT = { S: 'straights', B: 'braking', L: 'slow corners', M: 'medium corners', H: 'fast corners' };

  function profile(session, gmaxHint) {
    const lap = session.bestLap;
    if (!lap) return null;
    const g = STA.session.lapGrid(session, lap);
    if (!g || !g.speed || !g.t) return null;
    const per = Math.max(1, Math.round(CELL / g.step)), n = Math.floor((g.n - 1) / per);
    if (n < 20) return null;
    let gmax = gmaxHint;
    if (!(gmax > 0) && g.latG) { const a = []; for (let i = 0; i < g.n; i += 3) a.push(Math.abs(g.latG[i])); gmax = U.percentile(a, 0.98); }
    const t = new Array(n);
    let zone = '', top = 0;
    for (let i = 0; i < n; i++) {
      const a = i * per, b = a + per;
      t[i] = Math.round((g.t[b] - g.t[a]) * 1000);
      let brake = 0, lat = 0, v = 0;
      for (let j = a; j < b; j++) { if (g.brake && g.brake[j] > brake) brake = g.brake[j]; if (g.latG) lat += Math.abs(g.latG[j]); v += g.speed[j]; }
      lat /= per; v /= per;
      if (v > top) top = v;
      const kmh = v * 3.6;
      zone += brake > 0.05 ? 'B' : gmax > 0 && lat >= 0.4 * gmax ? (kmh < 100 ? 'L' : kmh <= 160 ? 'M' : 'H') : 'S';
    }
    return { cell: +(per * g.step).toFixed(3), t, zone, top: +top.toFixed(2), lap: +(g.t[n * per] - g.t[0]).toFixed(3) };
  }

  function shares(p) {
    if (!p || !p.t) return null;
    const out = { S: 0, B: 0, L: 0, M: 0, H: 0 };
    let total = 0;
    for (let i = 0; i < p.t.length; i++) { out[p.zone[i]] += p.t[i]; total += p.t[i]; }
    for (const z of ZONES) out[z] = total ? out[z] / total : 0;
    return out;
  }

  function delta(before, after) {
    if (!before || !after || !before.t || !after.t) return null;
    const nb = before.t.length, na = after.t.length;
    if (Math.abs(nb * before.cell - na * after.cell) > 0.03 * nb * before.cell) return null;
    const cum = new Float64Array(na + 1);
    for (let i = 0; i < na; i++) cum[i + 1] = cum[i] + after.t[i];
    const at = (frac) => { const x = frac * na, i = Math.min(na - 1, Math.floor(x)); return cum[i] + (cum[i + 1] - cum[i]) * (x - i); };
    const zones = { S: 0, B: 0, L: 0, M: 0, H: 0 }, time = { S: 0, B: 0, L: 0, M: 0, H: 0 };
    let prev = 0, total = 0, lapB = 0;
    for (let i = 0; i < nb; i++) {
      const end = at((i + 1) / nb), d = (end - prev - before.t[i]) / 1000, z = before.zone[i];
      prev = end; zones[z] += d; time[z] += before.t[i] / 1000; total += d; lapB += before.t[i] / 1000;
    }
    const share = {};
    for (const z of ZONES) share[z] = lapB ? time[z] / lapB : 0;
    return { lap: total, zones, share, lapBefore: lapB, lapAfter: lapB + total, top: { before: before.top, after: after.top, d: after.top - before.top },
      sig: Math.max(0.05, 0.001 * lapB) };
  }

  const AERO = { rearWing: true, frontAero: true, rearAeroPart: true, frontAeroPart: true, aeroTrim: true };
  const BRAKES = { brakeBias: true, brakePressure: true, abs: true, brakeDuct: true };
  const DRIVE = { diffPreload: true, diffPower: true, diffPlates: true, diffCoast: true, tc: true };

  function acts(change, all) {
    if (change.role === 'rearWing' || change.role === 'rearAeroPart' || change.role === 'aeroTrim') return 'SHB';
    if (change.role === 'frontAero' || change.role === 'frontAeroPart') return 'SH';
    if (BRAKES[change.role]) return 'B';
    const aeroToo = (all || []).some((c) => AERO[c.role]);
    if (DRIVE[change.role]) return aeroToo ? 'LM' : 'LMS';
    return aeroToo ? 'LMHB' : 'LMHBS';
  }

  function purpose(change) {
    if (!AERO[change.role]) return null;
    return change.dir === '-' ? 'Top speed and time on the straights' : 'Grip in fast corners and under braking';
  }

  const secs = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' s';

  function effect(change, all, d) {
    const zs = acts(change, all).split(''), parts = zs.map((z) => ({ zone: z, d: d.zones[z] })).filter((p) => d.share[p.zone] > 0);
    const net = parts.reduce((s, p) => s + p.d, 0);
    const shown = parts.filter((p) => Math.abs(p.d) >= 0.01).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    return { zones: zs.join(''), net, word: net <= -d.sig ? 'faster' : net >= d.sig ? 'slower' : 'same', parts,
      text: shown.length ? shown.map((p) => ZONE_TEXT[p.zone] + ' ' + secs(p.d)).join(', ') : 'no change where it acts' };
  }

  STA.pace = { CELL, ZONES, ZONE_TEXT, AERO, profile, shares, delta, acts, purpose, effect, secs };
})(typeof window !== 'undefined' ? window : globalThis);
