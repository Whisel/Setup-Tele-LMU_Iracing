(function (root) {
  'use strict';
  const STA = (root.STA = root.STA || {});
  const MAGIC = 'STALMU01';
  const STEPS = { Gear: 'Gear', ABS: 'ABS' };

  async function bytesOf(file, from, to) {
    if (typeof file.arrayBuffer === 'function' && typeof file.slice === 'function' && !(file instanceof Uint8Array)) {
      return new Uint8Array(await file.slice(from, to).arrayBuffer());
    }
    const u = file instanceof Uint8Array ? file : new Uint8Array(file);
    return u.subarray(from || 0, to == null ? u.length : Math.min(to, u.length));
  }

  async function readHeader(file) {
    const first = await bytesOf(file, 0, 12);
    if (first.length < 12 || String.fromCharCode.apply(null, first.subarray(0, 8)) !== MAGIC) throw new Error('This is not a run saved by the LMU lap recorder.');
    const len = new DataView(first.buffer, first.byteOffset, 12).getInt32(8, true);
    if (!(len > 0 && len < 8e6)) throw new Error('The run file is damaged (bad header length).');
    const raw = await bytesOf(file, 12, 12 + len);
    if (raw.length < len) throw new Error('The run file is cut short.');
    let head;
    try { head = JSON.parse(new TextDecoder('utf-8').decode(raw)); } catch (e) { throw new Error('The run file is damaged (the header cannot be read).'); }
    if (!head || head.format !== 'sta-lmu-live' || !Array.isArray(head.cols) || !Array.isArray(head.wheelCols) || !(head.n > 1)) throw new Error('The run file is damaged (unexpected header).');
    const setupLen = head.setupLength > 0 && head.setupLength < 8e6 ? head.setupLength : 0, end = 12 + len + setupLen;
    let setup = head.setup && typeof head.setup === 'object' ? head.setup : null, setupNote = head.setupNote || '';
    if (setupLen) {
      try { setup = JSON.parse(new TextDecoder('utf-8').decode(await bytesOf(file, 12 + len, end))); }
      catch (e) { setup = null; setupNote = 'the game\'s reply could not be read'; }
    }
    if (setup && setup.carSetup && setup.carSetup.garageValues) setup = setup.carSetup.garageValues;
    if (setup && !Object.keys(setup).some((k) => /^VM_/.test(k))) { setup = null; setupNote = setupNote || 'the game\'s reply held no setup values'; }
    return { head, setup, setupNote, dataAt: end + ((8 - (end % 8)) % 8) };
  }

  function metaOf(head, setup) {
    const m = Object.assign({}, head.meta || {});
    if (setup) m.CarSetup = JSON.stringify(setup);
    m.Live = true;
    return m;
  }

  async function read(file, opts) {
    const { head, setup, setupNote, dataAt } = await readHeader(file);
    if (opts && opts.headerOnly) return { meta: metaOf(head, setup), head };
    const n = head.n, blocks = head.cols.length + head.wheelCols.length * 4, need = dataAt + n * 8 + blocks * n * 4;
    const all = await bytesOf(file, dataAt, need);
    if (all.length < need - dataAt) throw new Error('The run file is cut short: it should hold ' + n + ' samples.');
    const buf = all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
    const t = new Float64Array(buf, 0, n);
    for (let i = 1; i < n; i++) if (!(t[i] > t[i - 1])) throw new Error('The run file is damaged (time does not run forward).');
    let at = n * 8;
    const next = () => { const a = new Float32Array(buf, at, n); at += n * 4; return a; };
    const cont = {}, wheel = {}, events = {}, warnings = [];
    for (const name of head.cols) {
      const v = next();
      if (STEPS[name]) {
        const ts = [t[0]], vs = [v[0]];
        for (let i = 1; i < n; i++) if (v[i] !== v[i - 1]) { ts.push(t[i]); vs.push(v[i]); }
        events[STEPS[name]] = { ts: Float64Array.from(ts), v: Float64Array.from(vs) };
      } else cont[name] = { t, v };
    }
    for (const name of head.wheelCols) wheel[name] = { t, v: [next(), next(), next(), next()] };

    const L = head.laps || {}, ts = L.ts || [];
    const col = (a) => Float64Array.from(ts.map((_, k) => (a && a[k] > 0 ? a[k] : NaN)));
    events['Lap'] = { ts: Float64Array.from(ts), v: Float64Array.from(ts.map((_, k) => (L.num ? L.num[k] : k + 1))) };
    events['Lap Time'] = { ts: Float64Array.from(ts), v: col(L.time) };
    events['Last Sector1'] = { ts: Float64Array.from(ts), v: col(L.s1) };
    events['Last Sector2'] = { ts: Float64Array.from(ts), v: col(L.s2) };
    events['In Pits'] = { ts: Float64Array.from([t[0]]), v: Float64Array.from([0]) };
    if (head.meta && head.meta.MaxRpm > 0) events['Engine Max RPM'] = { ts: Float64Array.from([t[0]]), v: Float64Array.from([head.meta.MaxRpm]) };
    if (!setup) warnings.push('This run was saved without the setup (' + (setupNote || 'the game did not answer when the recorder asked') + '), so the Setup advice tab is hidden for it.');
    return { meta: metaOf(head, setup), tStart: t[0], tEnd: t[n - 1], cont, wheel, events, warnings, live: true };
  }

  STA.lmuLive = { read, readHeader, MAGIC };
})(typeof window !== 'undefined' ? window : globalThis);
