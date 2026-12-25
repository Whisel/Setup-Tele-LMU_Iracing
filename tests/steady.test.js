const test = require('node:test'), assert = require('node:assert');
const STA = require('./helpers/load.js');

const S = STA.steady;
const session = (n, valid) => ({ laps: Array.from({ length: n }, (_, i) => ({ idx: i, valid: valid ? valid(i) : true })) });
const sg = (role, over) => Object.assign({ key: role + '|front', role, axle: 'front', dir: '+' }, over);
const fix = (role) => sg(role, { fix: true });
const yours = (role) => sg(role, { yours: true });
const roles = (list) => list.map((s) => s.role);
const same = (list, n) => Array.from({ length: n }, () => list);

test('a lap is left out only while the function runs, and its result comes back', () => {
  const s = session(3);
  const out = S.without(s, 1, () => s.laps.map((l) => l.valid));
  assert.deepStrictEqual(out, [true, false, true]);
  assert.deepStrictEqual(s.laps.map((l) => l.valid), [true, true, true]);
});

test('the lap is put back as it was when the function throws', () => {
  const s = session(3);
  assert.throws(() => S.without(s, 2, () => { throw new Error('boom'); }), /boom/);
  assert.strictEqual(s.laps[2].valid, true);
});

test('a lap that was not valid stays not valid afterwards', () => {
  const s = session(3, (i) => i !== 0);
  S.without(s, 0, () => null);
  assert.strictEqual(s.laps[0].valid, false);
  assert.throws(() => S.without(s, 0, () => { throw new Error('x'); }));
  assert.strictEqual(s.laps[0].valid, false);
});

test('the grid cap is raised to the laps plus eight and never lowered', () => {
  const many = session(20);
  S.without(many, 0, () => assert.ok(many._gridCap >= 28));
  assert.ok(many._gridCap >= 28);
  const big = Object.assign(session(20), { _gridCap: 100 });
  S.without(big, 0, () => null);
  assert.strictEqual(big._gridCap, 100);
  const few = session(3);
  S.without(few, 0, () => null);
  assert.ok(few._gridCap >= 14);
});

test('a leading change is firm only when every drop has it in its first three', () => {
  const list = [sg('a'), sg('b'), sg('c'), sg('d'), sg('e')];
  const out = S.judge(list, [list, [sg('c'), sg('a'), sg('d'), sg('b')], list], 5);
  assert.deepStrictEqual(roles(out.first), ['a', 'c']);
  assert.deepStrictEqual(roles(out.pending), ['b']);
  assert.deepStrictEqual(roles(out.later), ['d', 'e']);
  assert.deepStrictEqual(Array.from(out.firm).sort(), ['a|front', 'c|front']);
});

test('the same setting moved the other way, or on the other axle, does not count', () => {
  const list = [sg('a'), sg('b'), sg('c')];
  const out = S.judge(list, [[sg('a', { dir: '-' }), sg('b', { axle: 'rear' }), sg('c')]], 4);
  assert.deepStrictEqual(roles(out.first), ['c']);
  assert.deepStrictEqual(roles(out.pending), ['a', 'b']);
});

test('with a single lap nothing is firm', () => {
  const list = [sg('a'), sg('b'), sg('c'), sg('d')];
  const out = S.judge(list, [], 1);
  assert.strictEqual(out.firm.size, 0);
  assert.deepStrictEqual(out.first, []);
  assert.deepStrictEqual(roles(out.pending), ['a', 'b', 'c']);
  assert.deepStrictEqual(roles(out.later), ['d']);
});

test('six laps are enough, five are not, and the count is passed on', () => {
  for (const [laps, enough] of [[1, false], [5, false], [6, true], [9, true]]) {
    const out = S.judge([], [], laps);
    assert.deepStrictEqual([out.laps, out.want, out.enough], [laps, 6, enough]);
  }
});

test('a fix and your own change are always first and never pending', () => {
  const list = [sg('a'), fix('f'), yours('y'), sg('b'), sg('c'), sg('d'), yours('z')];
  const out = S.judge(list, [], 1);
  assert.deepStrictEqual(roles(out.first), ['f', 'y', 'z']);
  assert.deepStrictEqual(roles(out.pending), ['a', 'b']);
  assert.deepStrictEqual(roles(out.later), ['c', 'd']);
});

test('no more than three are first and the overflow opens the later list', () => {
  const list = [sg('a'), sg('b'), sg('c'), sg('d'), fix('f'), yours('y')];
  const out = S.judge(list, same(list, 3), 4);
  assert.deepStrictEqual(roles(out.first), ['a', 'b', 'c']);
  assert.deepStrictEqual(roles(out.later), ['f', 'y', 'd']);
});

test('a fix takes none of the three places that decide what is firm', () => {
  const list = [fix('f'), sg('a'), sg('b'), sg('c'), sg('d')];
  const out = S.judge(list, [list], 4);
  assert.deepStrictEqual(Array.from(out.firm).sort(), ['a|front', 'b|front', 'c|front']);
});

test('your own change takes one of the three places', () => {
  const list = [yours('y'), sg('a'), sg('b'), sg('c')];
  const out = S.judge(list, [list], 4);
  assert.deepStrictEqual(Array.from(out.firm).sort(), ['a|front', 'b|front']);
  assert.deepStrictEqual(roles(out.first), ['y', 'a', 'b']);
  assert.deepStrictEqual(roles(out.later), ['c']);
  assert.deepStrictEqual(out.pending, []);
});

test('a skipped change is left out of the result and of the first three everywhere', () => {
  const list = [sg('x'), sg('a'), sg('b'), sg('c'), sg('d')];
  const out = S.judge(list, [list, list], 4, (s) => s.role === 'x');
  assert.deepStrictEqual(roles(out.first), ['a', 'b', 'c']);
  assert.deepStrictEqual(roles(out.pending), []);
  assert.deepStrictEqual(roles(out.later), ['d']);
});

test('a skipped change takes no place in a drop', () => {
  const out = S.judge([sg('a'), sg('b'), sg('c')], [[sg('x'), sg('a'), sg('b'), sg('c')]], 4, (s) => s.role === 'x');
  assert.deepStrictEqual(roles(out.first), ['a', 'b', 'c']);
});
