(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const U = STA.util;
  const H = () => STA.handling;

  const BALANCE = { understeer: 1, oversteer: 1, balanced: 1 };
  const KINDS = [
    ['understeer', 'Understeer'], ['oversteer', 'Oversteer'], ['balanced', 'Balanced'],
    ['frontLock', 'Fronts lock under braking'], ['rearLock', 'Rear locks or steps out under braking'],
    ['wheelspin', 'Wheelspin on exit'], ['bottoming', 'Bottoming out'], ['good', 'Felt good, no complaints'],
  ];
  const BANDS = [['all', 'all corners'], ['low', 'slow corners'], ['medium', 'medium corners'], ['high', 'fast corners']];
  const bandText = (b) => (b === 'all' ? 'all corners' : H().BAND_TEXT[b]);
  const isBal = (f) => f.kind === 'understeer' || f.kind === 'oversteer';
  const overlap = (a, b) => a.band === 'all' || b.band === 'all' || a.band === b.band;
  const lower = (t) => String(t || '').replace(/^./, (c) => c.toLowerCase());

  function feltKey(x) {
    if (BALANCE[x.kind]) return x.kind + '|' + x.phase + '|' + x.band;
    if (x.kind === 'bottoming') return 'bottoming|' + (x.axle || 'front');
    return x.kind;
  }

  function findingOf(x) {
    if (!x || !x.kind || x.kind === 'good') return null;
    const amount = x.amount === 2 ? 2 : 1, words = amount === 2 ? 'a lot' : 'a little';
    const base = { id: 'felt-' + feltKey(x).replace(/\|/g, '-'), felt: true, feltKey: feltKey(x), amount, severity: amount === 2 ? 0.85 : 0.5, confidence: 'medium', evidence: '' };
    if (BALANCE[x.kind]) {
      if (!x.phase || !x.band) return null;
      const t = H().PHASE_TEXT[x.phase] + ' ' + (x.kind === 'balanced' ? 'balanced' : x.kind) + ' in ' + bandText(x.band);
      return Object.assign(base, { kind: x.kind, phase: x.phase, band: x.band, area: 'Balance', title: t, detail: x.kind === 'balanced' ? 'You felt it balanced.' : 'You felt it (' + words + ').' });
    }
    const T = { frontLock: ['Front wheels locking', 'Braking', 'front'], rearLock: ['Rear locking or stepping out under braking', 'Braking', 'rear'], wheelspin: ['Wheelspin on exit', 'Traction', 'rear'],
      bottoming: [(x.axle === 'rear' ? 'Rear' : 'Front') + ' bottoming out', 'Ride height', x.axle === 'rear' ? 'rear' : 'front'] }[x.kind];
    if (!T) return null;
    return Object.assign(base, { kind: x.kind, axle: T[2], area: T[1], title: T[0], detail: 'You felt it (' + words + ').', phase: x.kind === 'wheelspin' ? 'exit' : undefined, band: x.kind === 'wheelspin' ? 'low' : undefined });
  }

  function sameProblem(a, b) {
    if (a.kind !== b.kind) return a.kind === 'wheelspin' && b.kind === 'traction' || a.kind === 'traction' && b.kind === 'wheelspin';
    if (isBal(a)) return a.phase === b.phase && overlap(a, b);
    if (a.kind === 'bottoming') return (a.axle || 'front') === (b.axle || 'front');
    return true;
  }

  function merge(an, notes) {
    const felt = ((notes && notes.felt) || []).map(findingOf).filter(Boolean);
    const good = !!((notes && notes.felt) || []).some((x) => x.kind === 'good');
    if (!felt.length) return Object.assign({}, an, { setAside: [], felt: [], good });
    const findings = [], setAside = [], used = new Set();
    for (const t of an.findings) {
      const against = isBal(t) && felt.find((x) => BALANCE[x.kind] && x.kind !== t.kind && x.phase === t.phase && overlap(x, t));
      if (against) { setAside.push(Object.assign({}, t, { because: against })); continue; }
      const same = felt.find((x) => sameProblem(x, t));
      if (same) {
        used.add(same);
        findings.push(Object.assign({}, t, { agreed: true, amount: same.amount, feltKey: same.feltKey, severity: Math.min(1, Math.max(t.severity, same.severity) + 0.1), confidence: 'high',
          evidence: (t.evidence ? t.evidence + ' ' : '') + 'You felt it too (' + (same.amount === 2 ? 'a lot' : 'a little') + ').' }));
        continue;
      }
      findings.push(t);
    }
    for (const x of felt) if (!used.has(x) && x.kind !== 'balanced') findings.push(x);
    const loose = findings.filter((f) => f.kind === 'oversteer' && f.cause !== 'power');
    for (const f of findings) {
      if (f.kind !== 'understeer') continue;
      if (f.felt) f.rearFirst = loose.some((o) => o.phase === f.phase && overlap(o, f));
      else if (f.rearFirst && !loose.length) f.rearFirst = false;
    }
    const wt = (f) => (STA.cost ? STA.cost.weightOf(f) : f.severity);
    findings.sort((a, b) => wt(b) - wt(a));
    return Object.assign({}, an, { findings, setAside, felt, good });
  }

  function moved(f, after) {
    const items = (after && after.felt) || [];
    if (!items.length) return null;
    if (items.some((x) => x.kind === 'good')) return { word: 'better', text: 'you felt the car good', gain: f.severity || 0.5, byFeel: true };
    const A = items.map(findingOf).filter(Boolean);
    const was = f.amount || (f.severity >= 0.7 ? 2 : 1);
    if (isBal(f)) {
      const other = A.find((x) => isBal(x) && x.kind !== f.kind && x.phase === f.phase && overlap(x, f));
      if (other) return { word: 'overshot', text: 'now you feel ' + lower(other.title), gain: 0.3, byFeel: true };
      const calm = A.find((x) => x.kind === 'balanced' && x.phase === f.phase && overlap(x, f));
      if (calm) return { word: 'better', text: 'you felt it balanced', gain: 0.5, byFeel: true };
    }
    const now = A.find((x) => x.kind !== 'balanced' && sameProblem(x, f));
    if (!now) return { word: 'better', text: 'you no longer felt it', gain: 0.5, byFeel: true };
    const words = (n) => (n === 2 ? 'a lot' : 'a little');
    if (now.amount < was) return { word: 'better', text: 'you felt it less (' + words(was) + ' → ' + words(now.amount) + ')', gain: 0.25, byFeel: true };
    if (now.amount > was) return { word: 'worse', text: 'you felt it more (' + words(was) + ' → ' + words(now.amount) + ')', gain: -0.25, byFeel: true };
    return { word: 'same', text: 'you still felt it (' + words(now.amount) + ')', gain: 0, byFeel: true };
  }

  function aimOf(idea, findings) {
    if (!idea || !idea.for || idea.for === 'none' || idea.for === 'pace') return null;
    return (findings || []).find((f) => f.feltKey === idea.for) || null;
  }

  STA.feel = { KINDS, BANDS, BALANCE, feltKey, findingOf, sameProblem, merge, moved, aimOf, bandText };
})(typeof window !== 'undefined' ? window : globalThis);
