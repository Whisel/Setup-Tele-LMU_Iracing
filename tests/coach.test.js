const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');
const sim = require('./helpers/sim.js');
const { makeIbt } = require('./helpers/make-ibt.js');
const { lap, CORNERS, L } = require('./helpers/grids.js');
const C = STA.coach;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' against ' + b);

function accel(a, opts) {
  const o = Object.assign({ n: 1001, v0: 32, throttle: 1, brake: 0, latG: 0 }, opts), n = o.n;
  const g = { n, step: 1, d: new Float64Array(n), t: new Float64Array(n), speed: new Float64Array(n),
    throttle: new Float64Array(n).fill(o.throttle), brake: new Float64Array(n).fill(o.brake), latG: new Float64Array(n).fill(o.latG) };
  for (let i = 0; i < n; i++) { g.d[i] = i; g.speed[i] = Math.sqrt(o.v0 * o.v0 + 2 * a * i); if (i) g.t[i] = g.t[i - 1] + 2 / (g.speed[i] + g.speed[i - 1]); }
  return g;
}

function straights(parts, o) {
  o = Object.assign({ v0: 40, a: 1, throttle: 1, latG: 0 }, o);
  let end = 0;
  const spans = parts.map((p) => { const s = end; end = s + 41 + 5 * (p.c - 1); const q = { s, e: end, q: p.q || 0 }; end += 9; end += (5 - (end % 5)) % 5; return q; });
  const n = end + 60, g = { n, step: 1, d: Float64Array.from({ length: n }, (_, i) => i), t: new Float64Array(n), speed: new Float64Array(n).fill(o.v0),
    throttle: new Float64Array(n), brake: new Float64Array(n), latG: new Float64Array(n).fill(o.latG) };
  for (const x of spans) for (let i = x.s; i < x.e; i++) { g.throttle[i] = o.throttle; g.speed[i] = Math.sqrt(o.v0 * o.v0 + 2 * (o.a + x.q) * (i - x.s)); }
  for (let i = 1; i < n; i++) g.t[i] = g.t[i - 1] + 2 / (g.speed[i] + g.speed[i - 1]);
  g.spans = spans;
  return g;
}
const par = (...list) => list.map(([c, q]) => ({ c, q }));
const pulled = (list, o) => C.pull(straights(list.map((x) => ({ c: x.c })), o), straights(list, o));

test('compare: the time before the first lift is the line, and line plus rows make the lap gap', () => {
  const g = lap([{ brake: 220, v: 28 }, { on: 860 }], [[100, 0.11], [280, 0.2], [500, 0.05], [820, 0.3], [1100, 0.02]]), r = lap();
  const c = C.compare(g, r, CORNERS);
  assert.deepStrictEqual(c.rows.map((x) => x.name), ['C1', 'C2']);
  assert.ok(c.rows[0].s > 100);
  near(c.line, 0.11, 1e-9);
  assert.strictEqual(c.lineCar, 0);
  near(c.rows.reduce((s, x) => s + x.lost, c.line), g.t[L] - r.t[L], 1e-9);
  for (const x of c.rows) { near(x.driver + x.car, x.lost, 1e-9); near(x.inn + x.out + x.run, x.driver, 1e-9); }
  assert.deepStrictEqual([c.cuts[0], c.cuts[2]], [c.rows[0].s, L]);
  const out = C.advise([g], 0, CORNERS, r);
  near(out.lost, g.t[L] - r.t[L], 1e-9);
  near(out.driver, g.t[L] - r.t[L], 1e-9);
});

test('compare: the car\'s share of the line is kept out of the driver\'s', () => {
  const build = (a) => {
    const g = accel(a, { n: 1201 });
    for (const [from, to] of [[400, 460], [800, 860]]) for (let i = from; i < to; i++) { g.speed[i] -= 8 * Math.sin((Math.PI * (i - from)) / (to - from)); g.throttle[i] = 0; }
    return g;
  };
  const g = build(1), r = build(1.3), c = C.compare(g, r, CORNERS);
  assert.ok(c.lineCar > 0.1, String(c.lineCar));
  near(c.lineCar, c.pull.saved[c.rows[0].s], 1e-12);
  near(c.rows.reduce((s, x) => s + x.car, c.lineCar), c.pull.total, 1e-9);
  const out = C.advise([g], 0, CORNERS, r);
  near(out.lost, g.t[1200] - r.t[1200], 1e-9);
  near(out.driver, out.lost - c.pull.total, 1e-9);
});

test('compare: a dip of your own where the target stays flat is its own place, and you are told to stay flat', () => {
  const r = lap([{}, { brake: 2000, slow: 2001, on: 2002 }]), g = lap([{}, { v: 45, peak: 0.3, low: 0.4 }], [[820, 0.2]]);
  const c = C.compare(g, r, CORNERS);
  assert.deepStrictEqual(c.pts.map((p) => p.own), [false, true]);
  assert.strictEqual(C.differences(c.rows[1], g, CORNERS).flat.act, 'stay flat');
});

test('pull: equal acceleration gives nothing', () => {
  const p = pulled(par([30, 0], [30, 0]));
  assert.deepStrictEqual([p.accel, p.total, p.straights], [0, 0, 0]);
  assert.ok(p.saved.every((v) => v === 0));
});

test('pull: a car that accelerates harder gives the time that acceleration is worth, straight by straight', () => {
  const list = par([60, 0.3], [60, 0.3]), g = straights([{ c: 60 }, { c: 60 }]), p = pulled(list);
  near(p.accel, 0.3, 1e-9);
  assert.strictEqual(p.straights, 2);
  const time = (acc, D) => (Math.sqrt(1600 + 2 * acc * D) - 40) / acc;
  const hand = g.spans.reduce((s, x) => s + time(1, x.e - x.s) - time(1.3, x.e - x.s), 0);
  near(p.total, hand, 0.03 * hand);
  near(p.saved[g.n - 1], p.total, 1e-12);
  near(pulled(par([60, -0.3], [60, -0.3])).accel, -0.3, 1e-9);
});

test('pull: it needs twenty samples, two straights of four and 0.1 m/s2', () => {
  assert.strictEqual(pulled(par([10, 0.3], [10, 0.3])).straights, 2);
  assert.strictEqual(pulled(par([10, 0.3], [9, 0.3])).total, 0);
  assert.strictEqual(pulled(par([20, 0.3], [4, 0.3])).straights, 2);
  assert.strictEqual(pulled(par([20, 0.3], [3, 0.3])).total, 0);
  assert.strictEqual(pulled(par([60, 0.3])).total, 0);
  near(pulled(par([20, 0.11], [20, 0.11])).accel, 0.11, 1e-9);
  assert.strictEqual(pulled(par([20, 0.09], [20, 0.09])).accel, 0);
});

test('pull: the figure is the median straight, and three quarters of the straights must agree', () => {
  near(pulled(par([10, 0.2], [10, 0.3], [10, 0.9])).accel, 0.3, 1e-9);
  near(pulled(par([10, 0.3], [10, 0.3], [10, 0.3], [10, -0.3])).accel, 0.3, 1e-9);
  assert.strictEqual(pulled(par([10, 0.3], [10, 0.3], [10, -0.3])).total, 0);
  assert.strictEqual(pulled(par([10, 0.3], [10, 0.3], [10, 0.3], [10, -0.3], [10, -0.3])).total, 0);
});

test('pull: cornering, braking and part throttle stretches are not used', () => {
  const list = par([20, 0.3], [20, 0.3]), g = straights([{ c: 20 }, { c: 20 }]);
  for (const o of [{ latG: 0.85 }, { latG: -0.85 }, { throttle: 0.94 }]) assert.strictEqual(C.pull(g, straights(list, o)).total, 0, JSON.stringify(o));
  const braking = straights(list); braking.brake.fill(0.03);
  assert.strictEqual(C.pull(g, braking).total, 0);
  const ok = straights(list, { latG: 0.75, throttle: 0.95 }); ok.brake.fill(0.02);
  assert.ok(C.pull(g, ok).total > 0.05);
});

function dragged(v0, k, c) {
  const g = accel(0, { n: 1201 });
  g.speed[0] = v0;
  for (let i = 1; i < g.n; i++) g.speed[i] = Math.sqrt(g.speed[i - 1] ** 2 + 2 * (k + c * (g.speed[i - 1] - 30)));
  for (let i = 0; i < g.n; i++) if (i % 300 < 20) g.throttle[i] = 0;
  return g;
}

test('pull: the same car met at a higher speed is not a faster car', () => {
  const p = C.pull(dragged(30, 1.5, -0.04), dragged(38, 1.5, -0.04));
  assert.deepStrictEqual([p.accel, p.total], [0, 0]);
});

test('pull: a speed slope that rises is not used to correct', () => {
  const p = C.pull(dragged(30, 0.5, 0.03), dragged(40, 0.5, 0.03));
  assert.ok(p.accel > 0.15, String(p.accel));
});

const uniform = (g) => { for (let i = 0; i < g.n; i++) g.t[i] = i * 0.02; return g; };
const set = (a, from, to, v) => { for (let i = from; i < to; i++) a[i] = v; };
const mineOf = (edit, changes) => { const g = uniform(lap(changes)); if (edit) edit(g); return C.compare(g, uniform(lap()), CORNERS, { same: true }).rows[0].mine; };

test('full throttle is the first run that is held for 1.5 s or lasts to the next lift', () => {
  assert.strictEqual(mineOf().on, 330);
  assert.strictEqual(mineOf((g) => set(g.throttle, 345, 400, 0.6)).on, 400, 'a burst and then part throttle');
  assert.strictEqual(mineOf((g) => set(g.throttle, 400, 407, 0.94)).on, 330, 'a short gap');
  assert.strictEqual(mineOf((g) => set(g.throttle, 400, 408, 0.94)).on, 408, 'a longer one');
  const end = 750;
  assert.strictEqual(mineOf((g) => set(g.throttle, end - 22, end + 1, 0)).on, 330);
  assert.strictEqual(mineOf((g) => set(g.throttle, end - 28, end + 1, 0)).on, 330, 'a lift later on does not move it');
  assert.strictEqual(mineOf((g) => set(g.throttle, 407, end + 1, 0.6)).on, 330, 'held 1.52 s');
  assert.strictEqual(mineOf((g) => set(g.throttle, 404, end + 1, 0.6)).on, null, 'held 1.46 s');
  assert.strictEqual(mineOf((g) => { set(g.throttle, 330, end - 20, 0.6); }).on, end - 20, 'short, but it lasts to the next lift');
  assert.strictEqual(mineOf((g) => set(g.throttle, 301, 751, 0.6)).on, null);
});

test('a lift after full throttle, where the target has none, is told as staying flat and not as late throttle', () => {
  const lifted = (low, edit) => { const g = uniform(lap([{}], [[320, 0.2]])), r = uniform(lap()); set(g.throttle, 500, 520, low); if (edit) edit(r, g); return { g, r, x: C.compare(g, r, CORNERS, { same: true }).rows[0] }; };
  const a = lifted(0.3), d = C.differences(a.x, a.g, CORNERS);
  assert.strictEqual(a.x.mine.on, 330);
  assert.strictEqual(d.power, undefined);
  assert.strictEqual(d.flat.act, 'stay flat through C1');
  assert.match(d.flat.say, /^You lift to 30% throttle there, the quicker lap does not$/);
  assert.match(d.flat.then, /Work up to it/);
  near(C.valueOf(d.flat, a.x.mine, a.g), 0.3, 1e-9);
  near(C.valueOf(d.flat, a.x.ref, a.r), 1, 1e-9);
  assert.match(C.differences(a.x, a.g, CORNERS, true).flat.say, /your quicker pass does not$/);
  assert.strictEqual(lifted(0.8).x.lift, null, 'a small ease is not a lift');
  assert.strictEqual(lifted(0.3, (r) => set(r.throttle, 540, 550, 0.5)).x.lift, null, 'the target lifts there too');
  assert.strictEqual(lifted(0.3, (r) => set(r.throttle, 330, 480, 0.6)).x.lift, null, 'the target is not flat yet');
  assert.strictEqual(lifted(0.3, (r, g) => { set(g.throttle, 500, 520, 1); set(g.throttle, 715, 751, 0.3); }).x.lift, null, 'the lift for the next corner does not count');
});

test('no full-throttle point on either lap gives no power instruction', () => {
  assert.strictEqual(diff({ on: null }, {}).power, undefined);
  assert.strictEqual(diff({ on: 490 }, { on: null }).power, undefined);
  const g = lap([{}], [[320, 0.2]]); set(g.throttle, 301, 751, 0.6);
  const c = C.compare(g, lap(), CORNERS);
  assert.strictEqual(c.rows[0].mine.on, null);
  assert.ok(Number.isFinite(c.rows[0].out) && Number.isFinite(c.rows[0].run));
});

const sag = (g) => { for (let i = 201; i < 300; i++) g.speed[i] = Math.min(g.speed[i], 59); };
const touch = (g) => { sag(g); set(g.brake, 200, 211, 0.3); };

test('the brake point is the application that holds the peak, not an earlier touch', () => {
  assert.strictEqual(mineOf(touch).brakeAt, 250);
  assert.strictEqual(mineOf((g) => { touch(g); set(g.brake, 240, 250, 0.15); }).brakeAt, 250);
  assert.strictEqual(mineOf((g) => { touch(g); set(g.brake, 240, 250, 0.17); }).brakeAt, 240);
  assert.strictEqual(mineOf((g) => { touch(g); set(g.brake, 236, 243, 0.3); }).brakeAt, 236, 'a short release inside it');
  assert.strictEqual(mineOf((g) => { touch(g); set(g.brake, 235, 242, 0.3); }).brakeAt, 250);
});

test('a light stop counts from 5% of pedal', () => {
  const light = (lead) => mineOf((g) => { sag(g); set(g.brake, 200, 250, lead); }, [{ peak: 0.2 }]).brakeAt;
  assert.strictEqual(light(0.045), 250);
  assert.strictEqual(light(0.055), 200);
  assert.strictEqual(mineOf(null, [{ peak: 0.04 }]).brakeAt, null);
});

test('a target that lifts for the place more than 80 m away gives no own row and no stay flat', () => {
  const g = lap([{}, { low: 0.4 }], [[820, 0.2]]), r = lap([{}, { brake: 660, slow: 700, on: 730 }]);
  const c = C.compare(g, r, CORNERS);
  assert.deepStrictEqual(c.pts.map((p) => p.own), [false, false]);
  for (const x of c.rows) assert.strictEqual(C.differences(x, g, CORNERS).flat, undefined);
});

test('an own row needs the target at 90% throttle from your speed peak to 40 m past your slowest point', () => {
  const g = lap(), at = C.dips(g)[1];
  const own = (i, v) => { const r = lap([{}, { brake: 2000, slow: 2001, on: 2002 }]); r.throttle[i] = v; return C.points(g, r).some((p) => p.own); };
  assert.strictEqual(own(709, 0.5), true);
  assert.strictEqual(own(710, 0.5), false);
  assert.strictEqual(own(at + 40, 0.5), false);
  assert.strictEqual(own(at + 41, 0.5), true);
  assert.strictEqual(own(780, 0.9), true);
  assert.strictEqual(own(780, 0.89), false);
});

test('stay flat reads the target\'s throttle over your lift window', () => {
  const g = lap([{ low: 0.4 }]);
  const flatRef = (i) => { const r = lap(); r.throttle.fill(1); if (i != null) r.throttle[i] = 0.5; return C.compare(g, r, CORNERS, { same: true }).rows[0].flatRef; };
  assert.deepStrictEqual([flatRef(), flatRef(209), flatRef(210), flatRef(340), flatRef(341)], [true, true, false, false, true]);
});

const ONE = [{ a: 290, b: 380, apex: 310, name: 'C1' }];
const solo = { brake: 2000, slow: 2001, on: 2002 };
const inside = (apex) => C.compare(lap([{}, solo]), lap([{}, solo]), [{ a: apex - 2, b: apex + 2, apex, name: 'Cx' }].concat(ONE), { same: true }).rows[0].inside.map((q) => q.c.name);

test('a corner passed between the first braking and 30 m before the slowest point is inside', () => {
  assert.ok(inside(249).indexOf('Cx') < 0);
  assert.ok(inside(250).indexOf('Cx') >= 0);
  assert.ok(inside(269).indexOf('Cx') >= 0);
  assert.ok(inside(270).indexOf('Cx') < 0);
});

const through = (kmhMore, extra) => Object.assign({ i: 350, c: { name: 'Cx' }, mine: 40, ref: 40 + kmhMore / 3.6 }, extra);
const linked = (inside, o) => C.differences({ mine: read({}), ref: read(o || {}), inside }, D, TURN);

test('5 km/h or more through a linked corner is its own instruction', () => {
  assert.strictEqual(linked([through(4.9)]).entry, undefined);
  const e = linked([through(5.01)]).entry;
  assert.strictEqual(e.act, 'carry 5 km/h more through Cx');
  assert.strictEqual(e.say, '149 km/h in the middle of Cx, not 144');
  assert.strictEqual(e.then, '');
  assert.strictEqual(e.at, 350);
  near(e.gap, 5.01, 1e-9);
  assert.strictEqual(linked([through(9.9)]).entry.then, '');
  assert.match(linked([through(10.01)]).entry.then, /^Build up to it/);
  assert.match(linked([through(6), through(12, { c: { name: 'Cy' } }), through(8)]).entry.act, /through Cy$/);
});

test('the value of an entry instruction on a lap is its speed there', () => {
  const g = lap(), m = read({ min: 33 });
  near(C.valueOf({ key: 'entry', at: 275 }, m, g), g.speed[275] * 3.6, 1e-9);
  near(C.valueOf({ key: 'speed' }, m, g), 33 * 3.6, 1e-9);
});

test('with a linked corner the order going in is flat, entry, brake, speed, and power is not offered going in', () => {
  const x = { mine: read({ low: 0.5, on: 490 }), ref: read({ brakeAt: 330, min: fast(5) }), flatRef: true, inside: [through(8)] };
  const run = (inn, out, r, inside) => C.pick(Object.assign({ inn, out, run: r }, x, inside === undefined ? {} : { inside }), D, TURN);
  assert.deepStrictEqual(run(0.3, 0.1, 0.1).map((q) => q.key), ['flat', 'entry', 'brake', 'speed']);
  assert.strictEqual(run(0.3, 0.1, 0.1)[3].act, 'carry 5 km/h more at the slowest point');
  assert.deepStrictEqual(run(0.3, 0.1, 0.1, []).map((q) => q.key), ['flat', 'speed', 'brake']);
  assert.strictEqual(run(0.3, 0.1, 0.1, [])[1].act, 'carry 5 km/h more');
  assert.deepStrictEqual(run(0.1, 0.3, 0.1).map((q) => q.key), ['flat', 'speed', 'power', 'brake']);
  assert.deepStrictEqual(run(0.1, 0.1, 0.3).map((q) => q.key), ['flat', 'speed', 'power', 'brake']);
});

const LINK = [{ a: 256, b: 275, apex: 265, name: 'Cx' }, { a: 290, b: 380, apex: 310, name: 'C1' }];
const linkedAdvice = (early, total) => C.advise(Array.from({ length: total }, (_, i) => lap([{ brake: i < early ? 250 : 260 }, solo], [[270, 0.2]])), 0, LINK, lap([{ brake: 260 }, solo]));

test('a linked corner leads, is counted by the speed through it, and can be high confidence', () => {
  const all = linkedAdvice(5, 5).items[0];
  assert.deepStrictEqual([all.lead.key, all.confidence, all.habit], ['entry', 'high', { n: 5, same: 5 }]);
  const some = linkedAdvice(3, 5).items[0];
  assert.deepStrictEqual([some.lead.key, some.confidence, some.habit], ['entry', 'medium', { n: 5, same: 3 }]);
});

test('lifting is counted lap by lap, and stay flat is not a high confidence lead', () => {
  const lift = (low) => { const g = lap([{}, { v: 45, peak: 0.3, low }], [[820, 0.2]]); return g; };
  const r = lap([{}, { brake: 2000, slow: 2001, on: 2002 }]);
  const item = (lows) => C.advise(lows.map(lift), 0, CORNERS, r).items.find((x) => x.lead.key === 'flat');
  assert.deepStrictEqual(item([0.4, 0.4, 0.4, 1, 1]).habit, { n: 5, same: 3 });
  const all = item([0.4, 0.4, 0.4, 0.4, 0.4]);
  assert.deepStrictEqual([all.confidence, all.lead.gap], ['medium', 0.6]);
});

const D = { n: 1001, d: Float64Array.from({ length: 1001 }, (_, i) => i) };
const TURN = [{ a: 400, b: 500, name: 'T9' }];
const read = (o) => Object.assign({ low: 0, brakeAt: 300, peak: 0.8, min: 30, on: 460, slow: 420 }, o);
const diff = (mine, ref, x) => C.differences(Object.assign({ mine: read(mine), ref: read(ref) }, x), D, TURN);
const fast = (kmh) => 30 + kmh / 3.6;

test('later braking is asked for from 5 m, with the step note only beyond 15 m', () => {
  assert.deepStrictEqual(diff({}, {}), {});
  assert.strictEqual(diff({}, { brakeAt: 304 }).brake, undefined);
  assert.strictEqual(diff({}, { brakeAt: 305 }).brake.act, 'brake 5 m later');
  assert.strictEqual(diff({}, { brakeAt: 315 }).brake.then, '');
  assert.match(diff({}, { brakeAt: 316 }).brake.then, /10 m at a time/);
  assert.strictEqual(diff({}, { brakeAt: 320 }).brake.gap, 20);
  assert.match(diff({}, { brakeAt: 320 }).brake.say, /^Brake about 80 m before T9, not 100 m$/);
});

test('later braking is only for real stops', () => {
  assert.strictEqual(diff({ peak: 0.14 }, { brakeAt: 330 }).brake, undefined);
  assert.strictEqual(diff({}, { brakeAt: 330, peak: 0.14 }).brake, undefined);
  assert.strictEqual(diff({ peak: 0.15 }, { brakeAt: 330, peak: 0.15 }).brake.act, 'brake 30 m later');
  assert.strictEqual(diff({ brakeAt: null }, { brakeAt: 330 }).brake, undefined);
});

test('the slower-at-the-slowest-point remark starts at 2 km/h', () => {
  assert.match(diff({}, { brakeAt: 330, min: fast(-5) }).brake.say, /5 km\/h slower at the slowest point\)$/);
  assert.match(diff({}, { brakeAt: 330, min: fast(-2.01) }).brake.say, /slower at the slowest point/);
  assert.doesNotMatch(diff({}, { brakeAt: 330, min: fast(-1.9) }).brake.say, /slower/);
});

test('the wording of the slower remark', () => {
  assert.match(diff({}, { brakeAt: 330, min: fast(-5) }).brake.say, /\(the quicker lap is 5 km\/h slower at the slowest point\)/);
});

test('earlier braking is never an instruction, only how more speed is carried', () => {
  assert.deepStrictEqual(diff({}, { brakeAt: 270 }), {});
  const d = diff({ peak: 0.8 }, { brakeAt: 270, min: fast(5), peak: 0.7 });
  assert.deepStrictEqual(Object.keys(d), ['speed']);
  assert.strictEqual(d.speed.act, 'carry 5 km/h more');
  assert.strictEqual(d.speed.then, 'It gets there by braking 30 m earlier and lighter (70% pedal, not 80%).');
  assert.strictEqual(diff({}, { brakeAt: 270, min: fast(5), peak: 0.75 }).speed.then, 'It gets there by braking 30 m earlier.');
  assert.match(diff({}, { brakeAt: 295, min: fast(5) }).speed.then, /braking 5 m earlier/);
  assert.strictEqual(diff({}, { brakeAt: 296, min: fast(5) }).speed.then, '');
});

test('minimum speed counts from 2 km/h', () => {
  assert.strictEqual(diff({}, { min: fast(1.9) }).speed, undefined);
  const d = diff({}, { min: fast(2.01) }).speed;
  near(d.gap, 2.01, 1e-9);
  assert.strictEqual(d.say, '110 km/h at the slowest point, not 108');
});

test('earlier full throttle counts from 8 m', () => {
  assert.strictEqual(diff({ on: 467 }, {}).power, undefined);
  const d = diff({ on: 468 }, {}).power;
  assert.strictEqual(d.act, 'full throttle 8 m earlier');
  assert.strictEqual(d.gap, 8);
  assert.strictEqual(diff({ on: 492 }, {}).power.say, 'Flat about 40 m after the slowest point, not 70 m');
  assert.strictEqual(diff({ on: 490 }, { on: 420 }).power.say, 'Flat from the slowest point, not 70 m after it');
  assert.strictEqual(diff({ on: 490, slow: 450 }, {}).power.say, 'Flat 30 m earlier');
  assert.strictEqual(diff({ on: 489 }, {}).power.then, '');
  assert.match(diff({ on: 490 }, {}).power.then, /^Bring it forward/);
});

test('stay flat only when the target does not lift and you drop under 80%', () => {
  const flat = { flatRef: true };
  assert.strictEqual(diff({ low: 0.79 }, {}, flat).flat.act, 'stay flat');
  assert.match(diff({ low: 0.5 }, {}, flat).flat.say, /drop to 50% throttle/);
  assert.match(diff({ low: 0.5 }, {}, flat).flat.then, /^Work up to it/);
  assert.strictEqual(diff({ low: 0.8 }, {}, flat).flat, undefined);
  assert.strictEqual(diff({ low: 0.5 }, { low: 1 }, { flatRef: false }).flat, undefined);
});

test('the order of the differences follows the part of the corner where the time went', () => {
  const x = { mine: read({ low: 0.5, on: 490 }), ref: read({ low: 1, brakeAt: 330, min: fast(5) }), flatRef: true };
  const order = (inn, out, run) => C.pick(Object.assign({ inn, out, run }, x), D, TURN).map((q) => q.key);
  assert.deepStrictEqual(order(0.3, 0.1, 0.1), ['flat', 'speed', 'brake']);
  assert.deepStrictEqual(order(0.1, 0.3, 0.1), ['flat', 'speed', 'power', 'brake']);
  assert.deepStrictEqual(order(0.1, 0.1, 0.3), ['flat', 'speed', 'power', 'brake']);
});

test('brake points are given to the nearest 5 m', () => {
  const say = (mine, ref) => diff({ brakeAt: mine }, { brakeAt: ref }).brake.say;
  assert.strictEqual(say(300, 318), 'Brake about 80 m before T9, not 100 m');
  assert.strictEqual(say(300, 317), 'Brake about 85 m before T9, not 100 m');
  assert.strictEqual(say(300, 398), 'Brake where T9 starts, not 100 m before T9');
  assert.strictEqual(say(300, 420), 'Brake about 20 m into T9, not 100 m before T9');
  assert.strictEqual(say(410, 430), 'Brake about 30 m into T9, not 10 m');
  assert.strictEqual(say(100, 130), 'Brake 30 m later');
});

test('a gain of 10 km/h or more is built up to', () => {
  assert.strictEqual(diff({}, { min: fast(9.9) }).speed.then, '');
  assert.match(diff({}, { min: fast(10.01) }).speed.then, /^Build up to it/);
  assert.match(diff({}, { min: fast(12), brakeAt: 270 }).speed.then, /^It gets there by braking 30 m earlier\. Build up to it/);
});

const EARLY = { brake: 230 }, LATER = { brake: 250 };
const laps = (changes, sec) => changes.map((c) => lap([c], [[320, sec == null ? 0.2 : sec]]));
const advise = (changes, target) => C.advise(laps(changes), 0, CORNERS, target === undefined ? lap([LATER]) : target);

test('time lost going in and time lost coming out lead with different things', () => {
  const r = lap([{ brake: 260, slow: 300, v: 33, on: 320 }]);
  const lead = (at) => C.advise([lap([EARLY], [[at, 0.2]])], 0, CORNERS, r).items[0];
  assert.strictEqual(lead(270).lead.key, 'speed');
  assert.strictEqual(lead(270).next.key, 'brake');
  assert.strictEqual(lead(500).next.key, 'power');
  assert.strictEqual(lead(310).next.key, 'power');
});

test('a difference seen on fewer than half of three or more laps is dropped', () => {
  const kept = (early, total) => advise(Array.from({ length: total }, (_, i) => (i < early ? EARLY : LATER))).items.length;
  assert.strictEqual(kept(1, 3), 0);
  assert.strictEqual(kept(2, 3), 1);
  assert.strictEqual(kept(2, 4), 1);
  assert.strictEqual(kept(2, 5), 0);
  assert.strictEqual(kept(3, 5), 1);
  assert.strictEqual(kept(1, 2), 1, 'two laps are too few to say');
});

test('a lap counts as the same habit when it keeps 40% of the difference', () => {
  const same = (brake) => advise([EARLY, EARLY, { brake }]).items[0].habit;
  assert.deepStrictEqual(same(240), { n: 3, same: 3 });
  assert.deepStrictEqual(same(244), { n: 3, same: 2 });
});

const SLOW = { v: 30 }, QUICKER = { v: 32 };
const speedLaps = (slow, total) => Array.from({ length: total }, (_, i) => (i < slow ? SLOW : QUICKER));

test('high confidence needs five laps and three quarters of them', () => {
  const conf = (slow, total) => { const x = advise(speedLaps(slow, total), lap([QUICKER])).items[0]; assert.strictEqual(x.lead.key, 'speed'); return x.confidence; };
  assert.strictEqual(conf(5, 5), 'high');
  assert.strictEqual(conf(4, 5), 'high');
  assert.strictEqual(conf(3, 5), 'medium');
  assert.strictEqual(conf(4, 4), 'medium');
  assert.strictEqual(conf(6, 8), 'high');
  assert.strictEqual(conf(3, 3), 'medium');
  assert.strictEqual(conf(2, 2), 'low');
});

test('braking and full throttle as the lead are never high confidence', () => {
  const brake = advise(Array(6).fill(EARLY)).items[0];
  assert.deepStrictEqual([brake.lead.key, brake.confidence, brake.habit], ['brake', 'medium', { n: 6, same: 6 }]);
  const power = C.advise(laps(Array(6).fill({ on: 370 })), 0, CORNERS, lap()).items[0];
  assert.deepStrictEqual([power.lead.key, power.confidence, power.habit], ['power', 'medium', { n: 6, same: 6 }]);
});

test('items are sorted by gain', () => {
  const g = lap([EARLY, { brake: 730 }], [[320, 0.15], [820, 0.4]]);
  const out = C.advise([g], 0, CORNERS, lap());
  assert.deepStrictEqual(out.items.map((x) => x.name), ['C2', 'C1']);
  near(out.items[0].gain, 0.4, 1e-9);
  near(out.lost, 0.55, 1e-9);
  near(out.driver, 0.55, 1e-9);
});

test('under 0.08 s against a target is left out', () => {
  const n = (sec) => C.advise(laps([EARLY], sec), 0, CORNERS, lap()).items.length;
  assert.strictEqual(n(0.07), 0);
  assert.strictEqual(n(0.09), 1);
  assert.strictEqual(C.advise(laps([EARLY], 0.07), 0, CORNERS, lap()).table.length, 2);
});

test('under 0.08 s against your own pass is left out', () => {
  const n = (sec) => C.advise([lap([EARLY], [[320, sec]]), lap()], 0, CORNERS).items.length;
  assert.strictEqual(n(0.07), 0);
  assert.strictEqual(n(0.09), 1);
});

test('rows that end after upTo give no item but stay in the table', () => {
  const g = lap([EARLY, { brake: 730 }], [[320, 0.2], [820, 0.2]]);
  const run = (upTo) => C.advise([g], 0, CORNERS, lap(), upTo);
  const end = C.compare(g, lap(), CORNERS).rows[0].e / 1200;
  assert.deepStrictEqual(run().items.map((x) => x.name).sort(), ['C1', 'C2']);
  assert.deepStrictEqual(run(null).items.length, 2);
  assert.deepStrictEqual(run(0.99).items.map((x) => x.name), ['C1']);
  assert.deepStrictEqual(run(end + 1e-9).items.map((x) => x.name), ['C1']);
  assert.deepStrictEqual(run(end - 0.001).items, []);
  assert.strictEqual(run(0.5).table.length, 2);
  const at = C.advise([lap([EARLY], [[320, 0.2]])], 0, CORNERS, lap(), 0.625);
  assert.strictEqual(C.compare(lap([EARLY]), lap(), CORNERS).rows[0].e, 750);
  assert.deepStrictEqual(at.items.map((x) => x.name), ['C1'], 'a row that ends exactly there is kept');
});

test('without a target each corner is set against your own quickest pass there, and says which lap', () => {
  const best = lap([EARLY, { brake: 730 }], [[320, 0.3], [820, 0.3]]);
  const a = lap([{ brake: 245 }, { brake: 730 }], [[320, 0.1], [820, 0.6]]);
  const b = lap([EARLY, { brake: 750 }], [[320, 0.6], [820, 0.1]]);
  const out = C.advise([best, a, b], 0, CORNERS);
  assert.deepStrictEqual(out.table.map((x) => x.from), [1, 2]);
  assert.deepStrictEqual(out.items.map((x) => [x.name, x.from, x.lead.act, x.habit]).sort(),
    [['C1', 1, 'brake 15 m later', null], ['C2', 2, 'brake 20 m later', null]]);
  near(out.items[0].gain, 0.2, 1e-9);
});

test('against your own passes only a speed lead is medium from five laps', () => {
  const item = (total, mine, ref) => {
    const g = lap([mine], [[320, 0.2]]);
    return C.advise([g].concat(Array.from({ length: total - 1 }, () => lap([ref]))), 0, CORNERS).items[0];
  };
  assert.deepStrictEqual([item(5, SLOW, QUICKER).lead.key, item(5, SLOW, QUICKER).confidence], ['speed', 'medium']);
  assert.strictEqual(item(4, SLOW, QUICKER).confidence, 'low');
  assert.deepStrictEqual([item(5, EARLY, LATER).lead.key, item(5, EARLY, LATER).confidence], ['brake', 'low']);
  assert.deepStrictEqual([item(6, { on: 370 }, {}).lead.key, item(6, { on: 370 }, {}).confidence], ['power', 'low']);
});

const session = async (opts) => STA.session.fromIbt(await STA.ibt.read(makeIbt(sim.drive(Object.assign({ laps: 6 }, opts))), { want: STA.session.IBT_WANT }), { name: 'coach.ibt' });
function targetFrom(s, k, p2p) {
  const g = STA.session.lapGrid(s, s.bestLap), L_ = s.trackLen;
  const data = { f: Float64Array.from(g.d, (d) => d / L_), t: Float64Array.from(g.t, (t) => t * k), speed: Float32Array.from(g.speed, (v) => v / k),
    throttle: Float32Array.from(g.throttle), brake: Float32Array.from(g.brake), p2p: new Float32Array(g.n).fill(p2p || 0) };
  return { time: g.t[g.n - 1] * k, car: 'Invented Target', whole: true, data };
}
const analyse = (s, target) => STA.technique.analyse(s, STA.handling.analyse(s), target);
function withP2P(s, v) { s.ch.p2p = new Float32Array(s.n).fill(v); s._grids.clear(); return s; }

test('technique with a target: the target is summarised and every corner item is against the quicker lap', async () => {
  const s = await session(), t = targetFrom(s, 0.93), out = analyse(s, t);
  assert.ok(out.target);
  assert.deepStrictEqual([out.target.time, out.target.car, out.target.whole], [t.time, 'Invented Target', true]);
  near(out.target.gap, s.bestLap.time - t.time, 1e-9);
  assert.ok(out.target.table.length > 0 && typeof out.target.straights === 'number' && typeof out.target.corners === 'number');
  const corner = out.items.filter((x) => x.coach);
  assert.ok(corner.length > 0);
  for (const x of corner) {
    assert.match(x.title, /to the quicker lap$/);
    assert.match(x.evidence, /against the quicker lap/);
    assert.doesNotMatch(x.detail, /You did this on lap/);
    assert.doesNotMatch(x.title + x.evidence + x.detail, /your own|quickest pass/);
  }
});

test('technique without a target names the lap each corner is compared with', async () => {
  const s = await session();
  const other = STA.technique.pickLaps(s).find((l) => l !== s.bestLap), g = STA.session.lapGrid(s, other), c = s.corners[1];
  for (let i = c.apex; i < g.n; i++) g.t[i] -= 0.3;
  for (let i = c.a; i <= c.b; i++) g.speed[i] += 2;
  const out = analyse(s);
  assert.strictEqual(out.target, null);
  const corner = out.items.filter((x) => x.coach);
  assert.ok(corner.length > 0);
  const nums = STA.technique.pickLaps(s).map((l) => l.num);
  for (const x of corner) {
    assert.match(x.title, /to your own quickest pass$/);
    const m = x.evidence.match(/quickest pass here \(lap (\d+)\)/);
    assert.ok(m && nums.indexOf(+m[1]) >= 0 && +m[1] !== s.bestLap.num, x.evidence);
    assert.ok(x.detail.endsWith(' You did this on lap ' + m[1] + '.'), x.detail);
  }
  const named = corner.find((x) => x.corners[0] === c.name);
  assert.ok(named && named.evidence.indexOf('(lap ' + other.num + ')') >= 0, JSON.stringify(corner.map((x) => x.evidence)));
});

test('push to pass used by the target and not by you is stated in the note and never as an item', async () => {
  const s = withP2P(await session(), 0), out = analyse(s, targetFrom(s, 0.93, 1));
  assert.ok(out.target.straights >= 0.1, String(out.target.straights));
  assert.deepStrictEqual(out.target.p2p, { theirs: 1, mine: 0 });
  assert.match(out.target.note, /push to pass on for 100% of its full throttle, you 0%/);
  for (const x of out.items) assert.doesNotMatch([x.id, x.title, x.how, x.detail].join(' '), /push to pass|p2p/i);
  const both = withP2P(await session(), 1), same = analyse(both, targetFrom(both, 0.93, 1));
  assert.strictEqual(same.target.p2p, null);
  assert.doesNotMatch(same.target.note || '', /push to pass/);
});

test('a target file that stops short of the line says so and gives no item for the last corner', async () => {
  const s = await session(), t = targetFrom(s, 0.93), whole = analyse(s, t);
  const last = whole.target.table[whole.target.table.length - 1].name;
  const has = (out) => out.items.some((x) => x.coach && x.corners[0] === last);
  assert.ok(has(whole));
  assert.doesNotMatch(whole.target.note || '', /short of the line/);
  const short = analyse(s, Object.assign({}, t, { whole: false, upTo: 0.99 }));
  assert.match(short.target.note, /stops short of the line.*last corner is left out\.$/);
  assert.ok(!has(short));
  assert.ok(short.items.some((x) => x.coach));
});

test('there is no coasting or ideal-lap item, and nothing tells you to copy', async () => {
  for (const opts of [{}, { understeer: 0.6 }, { looseLift: 1 }, { looseExit: 1 }]) {
    const s = await session(opts);
    for (const target of [undefined, targetFrom(s, 0.93)]) {
      const out = analyse(s, target);
      assert.ok(out.ideal && out.metrics.coast >= 0);
      for (const x of out.items) { assert.ok(x.id !== 'coast' && x.id !== 'ideal', x.id); assert.doesNotMatch(x.how, /^Copy/); }
    }
  }
});
