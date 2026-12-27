const TOP = 60, L = 1200;
const CORNERS = [{ a: 260, b: 380, apex: 310, name: 'C1' }, { a: 760, b: 880, apex: 810, name: 'C2' }];
const BASE = [{ brake: 250, slow: 300, on: 330, v: 30, peak: 0.8, low: 0 }, { brake: 750, slow: 800, on: 830, v: 30, peak: 0.8, low: 0 }];

function shape(specs) {
  const n = L + 1, g = { n, step: 1, d: new Float64Array(n), t: new Float64Array(n), speed: new Float64Array(n),
    throttle: new Float64Array(n).fill(1), brake: new Float64Array(n), latG: new Float64Array(n).fill(1) };
  for (let i = 0; i < n; i++) {
    g.d[i] = i; let v = TOP;
    for (const c of specs) {
      if (i >= c.brake && i < c.slow) v = TOP + (c.v - TOP) * (i - c.brake) / (c.slow - c.brake);
      else if (i >= c.slow && i < c.on) v = c.v;
      else if (i >= c.on && i < c.on + 150) v = c.v + (TOP - c.v) * (i - c.on) / 150;
      if (i >= c.brake && i < c.on) { g.throttle[i] = c.low; if (i < c.slow) g.brake[i] = c.peak; }
    }
    g.speed[i] = v;
  }
  return g;
}

function lap(changes, lags) {
  const specs = BASE.map((c, k) => Object.assign({}, c, changes && changes[k])), g = shape(specs), ref = shape(BASE);
  for (let i = 1; i < g.n; i++) g.t[i] = g.t[i - 1] + 1 / ref.speed[i];
  for (const [at, sec] of lags || []) for (let i = at; i < g.n; i++) g.t[i] += sec;
  return g;
}

module.exports = { TOP, L, CORNERS, BASE, lap };
