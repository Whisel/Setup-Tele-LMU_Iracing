#!/usr/bin/env node
/* Replays a folder of iRacing recordings in the order they were driven, the way the app would have seen them, and
   scores the advice against the stopwatch. A development tool: it changes nothing and no recording goes into the
   repository.

     node tools/replay.js <folder with .ibt files> "<file-name prefix>" ["<substring>"]
     e.g. node tools/replay.js /path/to/telemetry raygr22 tsukuba

   For each run with a timed lap it prints what changed in the setup since the run before at that track and what the
   lap did; each change against the advice given after the run before (ADVISED, OPPOSITE, or not in the advice); the
   findings, the gearing reading and the advice with its tags; and what was left out on the lap record. It ends with
   a SCORE table: every change the driver made, by whether it was advised, and by whether the next laps were quicker
   ("paid": typical lap and best lap both quicker than the run before), slower ("cost") or mixed.

   Read the score with care: a driver who is learning a track gets quicker whatever is changed, so most changes
   "pay". It is for comparing two versions of the advice on the same recordings, not for proving a setup change. */
const fs = require('fs'), path = require('path');
const STA = require(path.join(__dirname, '..', 'tests', 'helpers', 'load.js'));
const DIR = process.argv[2];
if (!DIR || !process.argv[3]) { console.error('usage: node tools/replay.js <folder> "<file-name prefix>" ["<substring>"]'); process.exit(2); }
async function ibt(f) { const buf = fs.readFileSync(f); const raw = await STA.ibt.read(buf, { want: STA.session.IBT_WANT }); return STA.session.fromIbt(raw, { name: path.basename(f) }); }
// iRacing names a file "<car>_<track> <date> <time>.ibt": the last 23 characters sort by when it was recorded.
const files = (prefix) => fs.readdirSync(DIR).filter((n) => n.startsWith(prefix) && n.endsWith('.ibt')).sort((a, b) => a.slice(-23).localeCompare(b.slice(-23))).map((n) => path.join(DIR, n));
const U = STA.util, AD = STA.advisor, L = STA.learning;
const prefix = process.argv[3], only = process.argv[4] || '';
const analysisFor = (s, goal) => { const c = STA.stint.compare(s); const g = goal || STA.stint.goalDefault(c); const an = STA.cost.apply(s, STA.stint.apply(STA.handling.analyse(s, STA.stint.lapsFor(s, c, g)), c, g)); if (!an.pace) an.pace = STA.pace.profile(s, an.balance ? an.balance.gmax : null) || {}; return an; };
(async () => {
  const summaries = [], setups = [], out = [], score = {}; let tb = 0, sessionsN = 0;
  let prev = null;
  for (const f of files(prefix).filter((x) => x.includes(only))) {
    let s; try { s = await ibt(f); } catch (e) { console.log('READ ERROR', f, e.message); continue; }
    if (!s.refLap || !s.bestLap || !s.setup) { console.log('\n#### ' + f.split('/').pop() + ': no timed lap or no setup, skipped'); continue; }
    if (prev && prev.track !== s.trackName) prev = null;
    const an = analysisFor(s), tech = STA.technique.analyse(s, an);
    const summary = Object.assign(STA.session.summaryOf(s), L.snapshot(s, an, tech));
    if (!setups.some((x) => x.id === s.setup.id)) setups.push(s.setup);
    // what changed since the previous run at this track, and what the lap did
    let line = '';
    if (prev) {
      const ch = L.changesBetween(prev.setup, s.setup), raw = STA.setup.diff ? STA.setup.diff(prev.setup, s.setup) : [];
      const j = L.judge(prev.summary, summary, prev.setup, s.setup);
      line = '   CHANGED since last run: ' + (ch.length ? ch.map((c) => c.title + ' (' + c.from + ' -> ' + c.to + ')').join('; ') : 'nothing the app judges')
        + '\n   raw differences: ' + (prev.setup.params.filter((p) => !p.derived).map((p) => { const q = s.setup.params.find((x) => x.id === p.id); return q && q.raw !== p.raw ? p.id.split('/').slice(-2).join('/') + ' ' + p.raw + ' -> ' + q.raw : null; }).filter(Boolean).join('; ') || 'none')
        + '\n   LAP: median ' + j.lap.before.toFixed(3) + ' -> ' + j.lap.after.toFixed(3) + ' (' + (j.lap.rel * 100).toFixed(2) + '%, fuel-adjusted ' + (j.lap.fair * 100).toFixed(2) + '%, floor ' + (j.lap.noise * 100).toFixed(2) + '%) = ' + j.lap.word.toUpperCase() + ' | best ' + prev.summary.bestLap.toFixed(3) + ' -> ' + summary.bestLap.toFixed(3) + ' | fuel ' + prev.summary.fuelAvg + ' -> ' + summary.fuelAvg + ' L';
      // was each change what the app advised after the previous run?
      const verdicts = ch.map((c) => { const same = prev.adv.suggestions.find((x) => x.blockKey === c.key), opp = prev.adv.suggestions.find((x) => x.role === c.role && (x.axle || null) === (c.axle || null) && x.dir !== c.dir); return c.title + ': ' + (same ? 'ADVISED (rank ' + same.rank + ')' : opp ? 'OPPOSITE of advice (rank ' + opp.rank + ': ' + opp.title + ')' : 'not in the advice'); });
      if (ch.length) line += '\n   against the advice given after the last run: ' + verdicts.join(' | ');
      // score: was the advice on the side of the stopwatch? "paid" = typical lap and best lap both quicker than the run before; "cost" = both slower
      const result = summary.medianLap < prev.summary.medianLap && summary.bestLap < prev.summary.bestLap ? 'paid' : summary.medianLap > prev.summary.medianLap && summary.bestLap > prev.summary.bestLap ? 'cost' : 'mixed';
      for (const c of ch) { const same = prev.adv.suggestions.find((x) => x.blockKey === c.key), opp = prev.adv.suggestions.find((x) => x.role === c.role && (x.axle || null) === (c.axle || null) && x.dir !== c.dir);
        const k = (same ? 'advised' : opp ? 'opposite' + (opp.lapInside ? '(tagged as against your direction)' : opp.undo ? '(take-back)' : opp.lapProven ? '(lap record)' : '') : 'none') + ' / ' + result; score[k] = (score[k] || 0) + 1; }
      // and the take-backs / holds offered after the previous run for settings the driver had just moved
      tb += prev.adv.suggestions.filter((x) => x.undo).length;
    }
    summaries.push(summary);
    const know = L.knowledge(summaries, setups, { sim: s.meta.sim, car: s.meta.car });
    const pace = an.pace.t ? { shares: STA.pace.shares(an.pace), track: s.trackName, when: s.meta.recordedAt } : null;
    const adv = AD.advise(an, s.setup, { pace, learned: know.links, lapEvidence: know.lapEvidence, trail: L.trail(summaries, setups, s), track: s.trackName, outcomes: know.stats });
    console.log('\n#### ' + f.split('/').pop().replace(prefix + '_', '') + ' | ' + an.lapNums.length + ' laps analysed | best ' + summary.bestLap.toFixed(3) + ' median ' + (summary.medianLap || 0).toFixed(3) + ' | fuel avg ' + summary.fuelAvg);
    if (line) console.log(line);
    console.log('   FINDINGS: ' + an.findings.slice(0, 7).map((x) => x.id + ' ' + STA.cost.weightOf(x).toFixed(2) + (x.cost && x.cost.verdict !== 'unknown' ? '[' + x.cost.verdict + ']' : '')).join(', '));
    const g = an.gearing; if (g && g.fastest) console.log('   GEARING: fastest ' + Math.round(g.fastest.speed * 3.6) + ' km/h gear ' + g.fastest.gear + '/' + g.gears + ' at ' + Math.round(g.fastest.rpm) + ' rpm = ' + Math.round(g.fastest.reach * 100) + '% of shift ' + Math.round(g.shiftRpm) + ' | verdict ' + g.verdict + ' | fixed ' + g.fixed + ' | limiter ' + (g.limiterShare * 100).toFixed(1) + '% | slow exit ' + (g.slowExit ? Math.round(g.slowExit.ratio * 100) + '% g' + g.slowExit.gear : '-'));
    console.log('   ADVICE: ' + adv.suggestions.slice(0, 8).map((x) => x.rank + '. ' + x.title + (x.lapProven ? ' {proven}' : '') + (x.lapAgainst ? ' {against record}' : '') + (x.doubt ? ' {doubt}' : '') + (x.fromLaps ? ' {one more step}' : '') + (x.undo ? ' {take-back}' : '')).join(' ; '));
    const heldLap = adv.held.flatMap((h) => h.items).filter((i) => i.lap); if (heldLap.length) console.log('   HELD by lap record: ' + heldLap.map((i) => i.title + ' <- ' + i.why).join(' | '));
    prev = { setup: s.setup, summary, adv, track: s.trackName }; sessionsN++;
  }
  console.log('\n==== SCORE over ' + sessionsN + ' sessions: each change the driver made, against the advice given after the run before, and what the laps then did');
  for (const k of Object.keys(score).sort()) console.log('   ' + k.padEnd(34), score[k]);
  console.log('   take-backs offered in all:', tb);
})();
