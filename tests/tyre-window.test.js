/* Which tyre temperature window a car gets: the driver's own, a published one for the car or class, or the general guide. */
const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const T = STA.tyres;

test('LMU LMP3 gets the published 85–95 °C window, by class or by car name', () => {
  for (const [car, cls] of [['Team Virage #8', 'LMP3'], ['Some Team #3:ELMS', 'P3'], ['Ligier JS P325 #17', ''], ['Ginetta G61-LT-P325 Evo', '']]) {
    const w = T.windowFor('lmu', car, cls);
    assert.deepStrictEqual([w.lo, w.hi, w.mine], [85, 95, false], car + ' / ' + cls);
    assert.match(w.pub.url, /^https:\/\/lemansultimate\.com\//);
    assert.match(T.sourceText(w), /^published for LMP3 by Studio 397/);
  }
});

test('every other class and every iRacing car keeps the general guide', () => {
  for (const [sim, car, cls] of [['lmu', 'Ferrari AF Corse 2025 #50:LM', 'Hyper'], ['lmu', 'United Autosports #22', 'LMP2'], ['lmu', 'Team WRT #46', 'GT3'], ['lmu', 'Porsche GT Team #91', 'GTE'],
    ['iracing', 'Ligier JS P320', 'LMP3'], ['iracing', 'Audi R8 LMS EVO II GT3', 'GT3 Class'], ['iracing', 'Ray Formula 1600', ''], ['iracing', 'Super Formula SF23 - Honda', 'Super SF23']]) {
    const w = T.windowFor(sim, car, cls);
    assert.deepStrictEqual(w, { lo: T.DEFAULT.lo, hi: T.DEFAULT.hi, mine: false }, sim + ' ' + car);
    assert.strictEqual(T.sourceText(w), 'a general guide');
  }
});

test('a window the driver set wins over the published one', () => {
  const keep = STA.library.tyreWindow;
  STA.library.tyreWindow = { get: (sim, car) => (sim === 'lmu' && car === 'Team Virage #8' ? { lo: 88, hi: 98 } : null) };
  try {
    const w = T.windowFor('lmu', 'Team Virage #8', 'LMP3');
    assert.deepStrictEqual(w, { lo: 88, hi: 98, mine: true });
    assert.strictEqual(T.sourceText(w), 'your window for this car');
    assert.strictEqual(T.published('lmu', 'Team Virage #8', 'LMP3').lo, 85, 'the published window is still there to go back to');
  } finally { STA.library.tyreWindow = keep; }
});
