/* The weather of one recording, as one record per session (session.meta.weather), and the helpers the
   rest of the app uses to label, group and compare runs by it. Pure functions, no DOM.

   Record:
     { category: 'dry' | 'wet' | 'drying' | 'wetting' | 'mixed' | 'unknown',
       label:    'Dry' | 'Wet' | 'Wet to dry' | 'Dry to wet' | 'Mixed' | 'Not recorded',
       assumed:  true when there is no wetness reading and the category rests on something weaker,
       air, track: { start, end, min, max } in °C, or null,
       wetness:  { start, end, max } on a 0..1 scale, or null,
       rain:     highest precipitation seen, 0..1, or null,
       skies:    'Clear' | 'Partly cloudy' | 'Mostly cloudy' | 'Overcast' | the sim's own text, or null,
       wind:     mean m/s, or null,   humidity: mean 0..1, or null,
       source:   one sentence on which readings it came from }

   Readings are taken over the timed laps: from the start of the first to the end of the last (the
   whole file when no lap is timed). "Start" is the median of the first 15% of that window, "end" the
   median of the last 15%. The surface counts as wet at 0.2 or more on the 0..1 scale. Wet or dry is
   never guessed from cloud cover or temperature. */
(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const CATEGORIES = [
    { key: 'dry', label: 'Dry' }, { key: 'wet', label: 'Wet' }, { key: 'drying', label: 'Wet to dry' },
    { key: 'wetting', label: 'Dry to wet' }, { key: 'mixed', label: 'Mixed' }, { key: 'unknown', label: 'Not recorded' },
  ];
  const LABEL = {}; for (const c of CATEGORIES) LABEL[c.key] = c.label;
  const WET = 0.2, EDGE = 0.15;
  const SKIES = ['Clear', 'Partly cloudy', 'Mostly cloudy', 'Overcast'];
  /* iRacing's irsdk_TrackWetness: 0 unknown, 1 dry, 2 mostly dry, 3 very lightly wet, 4 lightly wet,
     5 moderately wet, 6 very wet, 7 extremely wet. */
  const IR_WETNESS = [null, 0, 0.1, 0.25, 0.4, 0.6, 0.8, 1];

  const num = (x) => typeof x === 'number' && isFinite(x);
  const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const finite = (arr, a, b) => { const o = []; for (let i = a; i < b; i++) { const v = arr[i]; if (num(v)) o.push(v); } return o; };

  function iracingWetness(code) { const k = Math.round(code); return k >= 1 && k <= 7 ? IR_WETNESS[k] : null; }

  /* The window [i0, i1) of the timed laps, or the whole recording. */
  function windowOf(laps, n) {
    const timed = (laps || []).filter((l) => l.complete && l.valid);
    if (!timed.length) return [0, n];
    return [Math.max(0, Math.min(...timed.map((l) => l.i0))), Math.min(n, Math.max(...timed.map((l) => l.i1)))];
  }

  /* { start, end, min, max } of a channel over the window; null when it has no finite value there. */
  function spanOf(arr, i0, i1) {
    if (!arr) return null;
    i0 = Math.max(0, i0 | 0); i1 = Math.min(arr.length, i1 == null ? arr.length : i1);
    if (!(i1 > i0)) return null;
    const k = Math.max(1, Math.round((i1 - i0) * EDGE));
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i < i1; i++) { const v = arr[i]; if (num(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
    if (lo === Infinity) return null;
    let start = median(finite(arr, i0, i0 + k)), end = median(finite(arr, i1 - k, i1));
    // A reading missing at one end of the window (iRacing logs wetness 0 for a moment at the start): the other end stands in.
    if (start == null) start = end != null ? end : median(finite(arr, i0, i1));
    if (end == null) end = start;
    return { start, end, min: lo, max: hi };
  }
  function meanOf(arr, i0, i1) {
    if (!arr) return null;
    let s = 0, c = 0;
    for (let i = Math.max(0, i0); i < Math.min(arr.length, i1); i++) { const v = arr[i]; if (num(v)) { s += v; c++; } }
    return c ? s / c : null;
  }
  const fixed = (v) => (v == null ? null : { start: v, end: v, min: v, max: v });

  /* Category from wetness (0..1) at the start, at the end, and its maximum. */
  function categorise(start, end, max) {
    if (!num(start) && !num(end)) return 'unknown';
    if (!num(start)) start = end;
    if (!num(end)) end = start;
    if (!num(max)) max = Math.max(start, end);
    const ws = start >= WET, we = end >= WET;
    if (ws && we) return 'wet';
    if (ws) return 'drying';
    if (we) return 'wetting';
    return max >= WET ? 'mixed' : 'dry';
  }

  function record(o) {
    const category = o.category;
    const r2 = (s) => (s ? { start: +s.start.toFixed(2), end: +s.end.toFixed(2), min: +s.min.toFixed(2), max: +s.max.toFixed(2) } : null);
    return {
      category, label: LABEL[category], assumed: !!o.assumed,
      air: r2(o.air), track: r2(o.track),
      wetness: o.wetness ? { start: +o.wetness.start.toFixed(3), end: +o.wetness.end.toFixed(3), max: +o.wetness.max.toFixed(3) } : null,
      rain: num(o.rain) ? +o.rain.toFixed(3) : null, skies: o.skies || null,
      wind: num(o.wind) ? +o.wind.toFixed(2) : null, humidity: num(o.humidity) ? +o.humidity.toFixed(3) : null,
      source: o.source || '',
    };
  }

  const degrees = (s) => { const v = parseFloat(String(s == null ? '' : s)); return isFinite(v) ? v : null; };
  const frac = (v) => (v == null ? null : v > 1 ? v / 100 : v);
  function skiesText(s) {
    const t = String(s || '').trim();
    if (!t || /^dynamic$/i.test(t)) return null; // "Dynamic" is a setting, not what the sky was
    const k = SKIES.findIndex((x) => x.toLowerCase() === t.toLowerCase());
    return k >= 0 ? SKIES[k] : t;
  }
  function modeOf(arr, i0, i1) {
    const c = new Map();
    for (let i = i0; i < i1; i++) { const v = arr[i]; if (num(v)) c.set(v, (c.get(v) || 0) + 1); }
    let best = null, n = 0; for (const [v, k] of c) if (k > n) { best = v; n = k; }
    return best;
  }

  /* iRacing. ch: channel arrays on the session's samples (any may be missing): air (AirTemp), track (TrackTempCrew),
     wetness (TrackWetness, the enumeration), rain (Precipitation), declared (WeatherDeclaredWet), skies (Skies 0..3),
     wind (WindVel), humidity (RelativeHumidity). wk: the session text's WeekendInfo, used only where a channel is missing. */
  function fromIracing(ch, wk, i0, i1) {
    ch = ch || {}; wk = wk || {};
    const used = [];
    let air = spanOf(ch.air, i0, i1), track = spanOf(ch.track, i0, i1);
    if (air) used.push('air temperature'); else if ((air = fixed(degrees(wk.TrackAirTemp)))) used.push('air temperature from the session text');
    if (track) used.push('track temperature'); else if ((track = fixed(degrees(wk.TrackSurfaceTempCrew) != null ? degrees(wk.TrackSurfaceTempCrew) : degrees(wk.TrackSurfaceTemp)))) used.push('track temperature from the session text');
    let wet = null;
    if (ch.wetness) {
      const w = new Float32Array(Math.max(0, i1 - i0));
      for (let i = i0; i < i1; i++) { const v = iracingWetness(ch.wetness[i]); w[i - i0] = v == null ? NaN : v; }
      const s = spanOf(w, 0, w.length);
      if (s) wet = { start: s.start, end: s.end, max: s.max };
    }
    let rain = null;
    if (ch.rain) { const s = spanOf(ch.rain, i0, i1); if (s) rain = frac(s.max); }
    else if (wk.TrackPrecipitation != null && degrees(wk.TrackPrecipitation) != null) rain = degrees(wk.TrackPrecipitation) / 100;
    let declared = false;
    if (ch.declared) for (let i = i0; i < Math.min(i1, ch.declared.length); i++) if (ch.declared[i] > 0) { declared = true; break; }
    let skies = null;
    if (ch.skies) { const m = modeOf(ch.skies, i0, i1); if (m != null && m >= 0 && m <= 3) skies = SKIES[Math.round(m)]; }
    if (!skies) skies = skiesText(wk.TrackSkies);
    const wind = ch.wind ? meanOf(ch.wind, i0, i1) : degrees(wk.TrackWindVel);
    let humidity = ch.humidity ? meanOf(ch.humidity, i0, i1) : null;
    if (humidity == null && degrees(wk.TrackRelativeHumidity) != null) humidity = degrees(wk.TrackRelativeHumidity) / 100;
    humidity = frac(humidity);

    let category, assumed = false;
    if (wet) { category = categorise(wet.start, wet.end, wet.max); used.unshift('track wetness'); }
    else {
      // No wetness reading: wet only if the stewards declared it or rain fell; otherwise dry, and said to be assumed.
      assumed = true;
      category = declared || (rain != null && rain > 0) ? 'wet' : 'dry';
      used.unshift(ch.rain || ch.declared ? 'no track wetness reading, so ' + category + ' is assumed from ' + (ch.declared ? 'the wet declaration and ' : '') + 'rain at the line'
        : 'no track wetness or rain reading, so dry is assumed');
    }
    return record({ category, assumed, air, track, wetness: wet, rain, skies, wind, humidity,
      source: 'iRacing: ' + used.join(', ') + '.' });
  }

  /* Le Mans Ultimate. ch: air (Ambient Temperature), track (Track Temperature), wind (Wind Speed) on the session's
     samples, and wetness (Minimum Path Wetness, carried forward between its events; NaN before the first). meta: the
     recording's metadata (WeatherConditions; AirTemp and TrackTemp from the app's own lap recorder). */
  function fromLmu(ch, meta, i0, i1) {
    ch = ch || {}; meta = meta || {};
    const used = [];
    let air = spanOf(ch.air, i0, i1), track = spanOf(ch.track, i0, i1);
    if (air) used.push('air temperature'); else if ((air = fixed(degrees(meta.AirTemp)))) used.push('one air temperature for the run');
    if (track) used.push('track temperature'); else if ((track = fixed(degrees(meta.TrackTemp)))) used.push('one track temperature for the run');
    let wet = null;
    if (ch.wetness) {
      let hi = -Infinity; for (let i = 0; i < ch.wetness.length; i++) if (ch.wetness[i] > hi) hi = ch.wetness[i];
      // The scale is not known from data (0..1 or a percentage): a series that goes above 1 is a percentage.
      const k = hi > 1 ? 0.01 : 1, w = new Float32Array(Math.max(0, i1 - i0));
      for (let i = i0; i < i1; i++) w[i - i0] = ch.wetness[i] * k;
      const s = spanOf(w, 0, w.length);
      if (s) wet = { start: s.start, end: s.end, max: s.max };
    }
    const category = wet ? categorise(wet.start, wet.end, wet.max) : 'unknown';
    if (wet) used.unshift('track wetness on the racing line'); else used.unshift('no wetness reading');
    return record({ category, assumed: false, air, track, wetness: wet, rain: null, skies: skiesText(meta.WeatherConditions),
      wind: ch.wind ? meanOf(ch.wind, i0, i1) : null, humidity: null,
      source: (meta.Live ? 'Le Mans Ultimate lap recorder: ' : 'Le Mans Ultimate: ') + used.join(', ') + '.' });
  }

  const mid = (s) => (s ? Math.round(((num(s.start) ? s.start : s.end) + (num(s.end) ? s.end : s.start)) / 2) : null);

  /* 'Dry · air 20 °C · track 36 °C', leaving out what is missing; 'Not recorded' when nothing is known. */
  function text(w) {
    if (!w) return 'Not recorded';
    const parts = [w.label || LABEL[w.category] || 'Not recorded'];
    const a = mid(w.air), t = mid(w.track);
    if (a != null && isFinite(a)) parts.push('air ' + a + ' °C');
    if (t != null && isFinite(t)) parts.push('track ' + t + ' °C');
    return parts.join(' · ');
  }

  /* Two runs can be compared for lap time unless both weathers are known and differ.
     A summary saved before weather was recorded has none and is comparable with everything. */
  function comparable(a, b) {
    const ka = a && a.category, kb = b && b.category;
    if (!ka || !kb || ka === 'unknown' || kb === 'unknown') return true;
    return ka === kb;
  }

  STA.weather = { CATEGORIES, WET, iracingWetness, windowOf, spanOf, categorise, fromIracing, fromLmu, text, comparable, label: (k) => LABEL[k] || LABEL.unknown };
})(typeof window !== 'undefined' ? window : globalThis);
