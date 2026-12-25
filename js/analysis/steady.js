(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});

  const TOP = 3, WANT_LAPS = 6;
  const keyOf = (s) => s.role + '|' + (s.axle || '') + '|' + s.dir;

  function without(session, idx, fn) {
    const lap = session.laps.find((l) => l.idx === idx), was = lap.valid;
    session._gridCap = Math.max(session._gridCap || 14, session.laps.length + 8);
    lap.valid = false;
    try { return fn(); } finally { lap.valid = was; }
  }

  const own = (s) => !!(s.fix || s.yours);
  const top = (list, skip) => list.filter((s) => !s.fix && !(skip && skip(s))).slice(0, TOP);

  function judge(suggestions, drops, laps, skip) {
    const lists = drops.map((d) => new Set(top(d, skip).map(keyOf))), lead = top(suggestions, skip);
    const firm = new Set(), unsure = new Set();
    for (const s of lead) {
      if (own(s)) continue;
      (lists.length && lists.every((l) => l.has(keyOf(s))) ? firm : unsure).add(s.key);
    }
    const kept = suggestions.filter((s) => !(skip && skip(s)));
    const first = kept.filter((s) => own(s) || firm.has(s.key)), pending = kept.filter((s) => unsure.has(s.key)), rest = kept.filter((s) => !own(s) && !firm.has(s.key) && !unsure.has(s.key));
    return { laps, want: WANT_LAPS, enough: laps >= WANT_LAPS, firm, first: first.slice(0, TOP), later: first.slice(TOP).concat(rest), pending };
  }

  STA.steady = { without, judge, keyOf, TOP, WANT_LAPS };
})(typeof window !== 'undefined' ? window : globalThis);
