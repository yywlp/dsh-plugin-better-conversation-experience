import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  badgeLabel, drawBadgeRgba, createBadgePng, parseBadgeState, attachTaskbarBadge,
} from '../taskbar-badge.mjs';
import { Config, createBadgePublisher } from '../index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const tempDir = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-badge-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
async function waitFor(predicate, timeout = 1800) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('timed out waiting for badge state');
    await delay(20);
  }
}

test('badge labels, RGBA artwork and PNG stay within the 1-9 / 9+ range', () => {
  for (let n = 1; n <= 9; n += 1) assert.equal(badgeLabel(n), String(n));
  for (const n of [10, 42, 99, 999]) assert.equal(badgeLabel(n), '9+');
  assert.equal(badgeLabel(0), '0');
  const art7 = drawBadgeRgba(7);
  assert.equal(art7.length, 32 * 32 * 4);
  assert.equal(art7[3], 0, 'outer corner is transparent');
  let red = 0; let white = 0; let partial = 0;
  for (let i = 0; i < art7.length; i += 4) {
    const [r, g, b, a] = art7.subarray(i, i + 4);
    if (r === 209 && g === 52 && b === 52 && a === 255) red += 1;
    if (r === 255 && g === 255 && b === 255 && a === 255) white += 1;
    if (a > 0 && a < 255) partial += 1;
  }
  assert.ok(red > 300 && white > 50 && partial > 15, 'red disc, white glyph and antialiased edge exist');
  assert.notDeepEqual(drawBadgeRgba(7), drawBadgeRgba(8));
  assert.deepEqual(drawBadgeRgba(10), drawBadgeRgba(42), 'two-digit counts share 9+ artwork');
  const png = createBadgePng(7);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 32);
  assert.equal(png.readUInt32BE(20), 32);
  assert.equal(png[24], 8);
  assert.equal(png[25], 6);
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    assert.equal(png.readUInt32BE(offset + 8 + length), zlib.crc32(png.subarray(offset + 4, offset + 8 + length)), type + ' CRC32');
    chunks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  assert.deepEqual(chunks.map((chunk) => chunk.type), ['IHDR', 'IDAT', 'IEND']);
  const scanlines = zlib.inflateSync(chunks[1].data);
  assert.equal(scanlines.length, 32 * (1 + 32 * 4));
  for (let y = 0; y < 32; y += 1) assert.equal(scanlines[y * 129], 0);
});

test('heartbeat parser validates type, age, range and description', () => {
  const now = 100000;
  const raw = { version: 1, pid: 1234, token: 'test', updatedAt: now, count: 7, description: '  need\nhelp  ' };
  assert.deepEqual(parseBadgeState(JSON.stringify(raw), now), { active: true, count: 7, description: 'need help', label: '7' });
  assert.equal(parseBadgeState(JSON.stringify({ ...raw, count: 12 }), now).label, '9+');
  assert.deepEqual(parseBadgeState(JSON.stringify({ ...raw, count: 0, description: 'ignored' }), now), { active: true, count: 0, description: '', label: '' });
  assert.equal(parseBadgeState(JSON.stringify(raw), now + 4500).active, true);
  for (const bad of [
    null, '', '{', 'null', '[]', JSON.stringify({ ...raw, version: 2 }), JSON.stringify({ ...raw, version: '1' }),
    JSON.stringify({ ...raw, pid: 0 }), JSON.stringify({ ...raw, pid: 1.5 }), JSON.stringify({ ...raw, pid: 0x80000000 }),
    JSON.stringify({ ...raw, updatedAt: '100' }), JSON.stringify({ ...raw, updatedAt: null }),
    JSON.stringify({ ...raw, count: -1 }), JSON.stringify({ ...raw, count: 1000 }), JSON.stringify({ ...raw, count: 1.5 }),
    JSON.stringify({ ...raw, count: '1' }), JSON.stringify(raw) + ' '.repeat(8193),
  ]) assert.equal(parseBadgeState(bad, now).active, false, String(bad).slice(0, 80));
  assert.equal(parseBadgeState(JSON.stringify(raw), now + 4501).active, false, 'expired heartbeat');
  assert.equal(parseBadgeState(JSON.stringify(raw), now - 60000).active, true);
  assert.equal(parseBadgeState(JSON.stringify(raw), now - 60001).active, false, 'far-future heartbeat');
  assert.equal(parseBadgeState(JSON.stringify({ ...raw, description: 42 }), now).description, '');
  assert.equal(parseBadgeState(JSON.stringify({ ...raw, description: 'x'.repeat(200) }), now).description.length, 120);
});

test('publisher writes normalized heartbeats, throttles duplicates and respects ownership', async (t) => {
  const state = path.join(tempDir(t), 'state.json');
  const log = path.join(path.dirname(state), 'publisher.log');
  const a = createBadgePublisher(state, log);
  assert.equal(a.publish(0, 'ignored'), true);
  assert.equal(fs.existsSync(state), false, 'zero does not create a heartbeat');
  assert.equal(a.publish(3, ' 需要\n回答 '), true);
  const first = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.equal(first.version, 1);
  assert.equal(first.pid, process.pid);
  assert.equal(first.count, 3);
  assert.equal(first.description, '需要 回答');
  assert.equal(first.token.length, 36);
  await delay(30);
  a.publish(3, '需要 回答');
  assert.equal(JSON.parse(fs.readFileSync(state, 'utf8')).updatedAt, first.updatedAt, 'same active key is throttled inside 850ms');
  await delay(880);
  a.publish(3, '需要 回答');
  const refreshed = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.ok(refreshed.updatedAt > first.updatedAt, 'active key is refreshed as a heartbeat');
  assert.equal(refreshed.token, first.token);
  a.publish(12, '很多会话');
  assert.equal(JSON.parse(fs.readFileSync(state, 'utf8')).count, 12);
  a.publish(9999, 'x'.repeat(200));
  const clamped = JSON.parse(fs.readFileSync(state, 'utf8'));
  assert.equal(clamped.count, 999);
  assert.equal(clamped.description.length, 120);
  a.publish(-20, 'ignored');
  assert.deepEqual([JSON.parse(fs.readFileSync(state, 'utf8')).count, JSON.parse(fs.readFileSync(state, 'utf8')).description], [0, '']);
  a.publish(5, 'mine');
  const owned = fs.readFileSync(state, 'utf8');
  a.dispose();
  assert.equal(fs.existsSync(state), false, 'dispose clears its own heartbeat');
  a.publish(5, 'mine again');
  const foreign = JSON.stringify({ ...JSON.parse(fs.readFileSync(state, 'utf8')), token: 'another-host', count: 8, description: 'foreign' });
  fs.writeFileSync(state, foreign, 'utf8');
  a.dispose();
  assert.equal(fs.readFileSync(state, 'utf8'), foreign, 'old host never overwrites or deletes a newer host heartbeat');
  assert.equal(fs.existsSync(state + '.' + process.pid + '.tmp'), false, 'atomic temp file is renamed away');
});

class FakeWindow {
  constructor() { this.calls = []; this.listeners = new Map(); this.destroyed = false; }
  once(name, listener) { this.listeners.set(name, listener); return this; }
  isDestroyed() { return this.destroyed; }
  setOverlayIcon(image, description) { this.calls.push({ image, description }); }
  emit(name) { this.listeners.get(name)?.(); }
}

test('main-process bridge follows labels, clears on zero/stale/invalid, caches icons and stops', async (t) => {
  const dir = tempDir(t);
  const stateFile = path.join(dir, 'state.json');
  const logFile = path.join(dir, 'bridge.log');
  const win = new FakeWindow();
  const decoded = [];
  const nativeImage = { createFromBuffer(buffer) { const bitmap = { buffer, isEmpty() { return false; } }; decoded.push(bitmap); return bitmap; } };
  const write = (fields) => fs.writeFileSync(stateFile, JSON.stringify({ version: 1, pid: 42, token: 'fixture', updatedAt: Date.now(), count: 1, description: '', ...fields }), 'utf8');
  const stop = attachTaskbarBadge(win, nativeImage, { stateFile, logFile });
  try {
    assert.equal(win.calls.length, 0, 'no state file means no overlay call');
    write({ count: 7, description: '七个未读' });
    await waitFor(() => win.calls.length === 1);
    assert.equal(win.calls[0].description, '七个未读');
    assert.equal(win.calls[0].image, decoded[0]);
    assert.ok(decoded[0].buffer.equals(createBadgePng(7)));
    await delay(330);
    write({ count: 7, description: '七个未读' });
    assert.equal(win.calls.length, 1, 'heartbeat refresh with the same key does not repaint');
    write({ count: 8, description: '八个未读' });
    await waitFor(() => win.calls.length === 2);
    assert.ok(decoded[1].buffer.equals(createBadgePng(8)));
    write({ count: 12, description: '十二个未读' });
    await waitFor(() => win.calls.length === 3);
    assert.ok(decoded[2].buffer.equals(createBadgePng(12)));
    write({ count: 99, description: '等待回答' });
    await waitFor(() => win.calls.length === 4);
    assert.equal(win.calls[3].image, decoded[2], 'all 9+ counts share one native image');
    assert.equal(decoded.length, 3);
    write({ count: 0, description: 'ignored' });
    await waitFor(() => win.calls.length === 5);
    assert.deepEqual(win.calls[4], { image: null, description: '' });
    write({ count: 4, description: '四个未读' });
    await waitFor(() => win.calls.length === 6);
    assert.ok(win.calls[5].image);
    write({ count: 4, updatedAt: Date.now() - 5000 });
    await waitFor(() => win.calls.length === 7);
    assert.equal(win.calls[6].image, null, 'expired heartbeat clears the overlay');
    fs.writeFileSync(stateFile, '{broken json', 'utf8');
    await delay(320);
    assert.equal(win.calls.length, 7, 'invalid heartbeat while already clear stays clear without repainting');
    write({ count: 6, description: '六个未读' });
    await waitFor(() => win.calls.length === 8);
    stop();
    write({ count: 2, description: '停止后' });
    await delay(330);
    assert.equal(win.calls.length, 8, 'returned disposer stops polling');
    const log = fs.readFileSync(logFile, 'utf8');
    assert.match(log, /attached pid=\d+/);
    assert.match(log, /overlay count=7 label=7 description="七个未读"/);
    assert.match(log, /stale or invalid heartbeat/);
    assert.match(log, /overlay count=99 label=9\+ description="等待回答"/);
    assert.match(log, /overlay cleared/);
  } finally { stop(); }
});

test('closing the main window stops polling', async (t) => {
  const dir = tempDir(t);
  const stateFile = path.join(dir, 'state.json');
  const win = new FakeWindow();
  let decoded = 0;
  const stop = attachTaskbarBadge(win, { createFromBuffer() { decoded += 1; return { isEmpty: () => false, buffer: Buffer.from('image') }; } }, { stateFile, logFile: path.join(dir, 'log') });
  assert.equal(decoded, 0);
  win.emit('closed');
  fs.writeFileSync(stateFile, JSON.stringify({ version: 1, pid: 1, token: 'x', updatedAt: Date.now(), count: 9, description: 'nine' }));
  await delay(340);
  assert.equal(win.calls.length, 0);
  assert.equal(decoded, 0);
  stop();
});

test('schema keeps the live badge toggle and has no taskbar layout option', () => {
  const defaults = new Config({});
  assert.equal(defaults.enableBadge.get(), true);
  assert.equal(defaults.taskbarMode, undefined);
  assert.equal(Object.hasOwn(Config.dict, 'taskbarMode'), false, 'taskbar mode is not part of the schema');
  const host = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
  for (const removed of ['taskbarMode', 'TaskbarGlomLevel', 'applyTaskbarLayout', 'execFileSync']) assert.equal(host.includes(removed), false, removed + ' is removed from the host');
});

test('settings retain the live badge switch and expose no taskbar layout selector', () => {
  let spec;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'client.settings.js'), 'utf8'), { window: { __ModuleLoader__: { load(value) { spec = value; } } } }, { filename: 'client.settings.js' });
  const { createSettings } = spec.factory(() => {});
  const prefs = { enableBadge: true };
  const saves = [];
  const choose = { choices: [] };
  const React = {
    createElement(type, props, ...children) { return { type, props: props || {}, children }; },
    useId: () => ':r0:',
  };
  const Comp = createSettings({
    React, prefs: { use: () => prefs }, settingsErrors: { use: () => ({}) }, getSettingsScope: () => ({ getSnapshot: () => ({ status: 'ready', writable: true }) }),
    saveSetting(key, value) { saves.push([key, value]); },
    saveModel() {}, ModelSelect: 'ModelSelect', modelValue: () => 'default', CONTEXT_OPTIONS: [],
    choiceSelect(props, options) { const choice = { props, options }; choose.choices.push(choice); return { type: 'choice', props, options }; },
  });
  const tree = Comp();
  const flatten = (node) => typeof node !== 'object' || node === null ? [] : [node, ...(node.children || []).flatMap(flatten)];
  const nodes = flatten(tree);
  const badgeSwitch = nodes.find((node) => node.type === 'input' && node.props.role === 'switch' && node.props['aria-label'] === '任务栏徽标');
  assert.ok(badgeSwitch, 'existing badge switch is preserved');
  assert.equal(badgeSwitch.props.disabled, false);
  badgeSwitch.props.onChange({ target: { checked: false } });
  assert.deepEqual(saves, [['enableBadge', false]]);
  assert.equal(choose.choices.some((choice) => choice.props.label.includes('任务栏按钮样式')), false, 'layout selector is removed');
  const labels = nodes.map((node) => node.props?.className?.includes?.('dsh-btw-set-label') ? node.children?.[0] : '').filter(Boolean);
  for (const removed of ['任务栏按钮样式（开启徽标时生效）', '正方形（仅图标）', '长条形（带标题）']) assert.equal(labels.includes(removed), false);
});
