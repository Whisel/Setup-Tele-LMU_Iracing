const HEADER = ['Speed', 'LapDistPct', 'Brake', 'Throttle', 'Lat', 'Lon', 'Gear', 'SteeringWheelAngle', 'LatAccel', 'LongAccel', 'P2PActive', 'DRSActive', 'RPM'];

function rows(opts) {
  const o = Object.assign({ n: 1800, from: 0, to: 1 }, opts);
  const out = [], count = Math.round(o.n * (o.to - o.from));
  for (let i = 0; i < count; i++) {
    const p = o.from + (i + 0.5) / o.n;
    out.push({ Speed: 40, LapDistPct: p, Brake: 0, Throttle: 1, Lat: 10 + 0.001 * Math.sin(2 * Math.PI * p), Lon: 20 + 0.001 * Math.cos(2 * Math.PI * p),
      Gear: 4, SteeringWheelAngle: 0, LatAccel: 0, LongAccel: 0, P2PActive: 'false', DRSActive: 'false', RPM: 6000 });
  }
  return out;
}

const csv = (list, header) => { const h = header || HEADER; return [h.join(',')].concat(list.map((r) => h.map((k) => r[k]).join(','))).join('\r\n') + '\r\n'; };

const clock = (s) => { const m = Math.floor(s / 60), r = s - 60 * m; return m + '.' + (r < 10 ? '0' : '') + r.toFixed(3); };
const fileName = (time, car, track, driver) => ['Garage 61', driver || 'Ann Invented', car || 'Kestrel Sprint', track || 'Mossvale Park', clock(time), 'zz11'].join(' - ') + '.csv';

module.exports = { HEADER, rows, csv, clock, fileName };
