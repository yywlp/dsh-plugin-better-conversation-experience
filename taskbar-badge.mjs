// Taskbar-count bridge for the "更好的体验" / Better Experience plugin.
//
// Windows accepts ITaskbarList3 overlay icons only from the process that owns
// the taskbar button. The plugin host is a child Node process, so it publishes
// a tiny heartbeat to a per-user temp file; this module runs inside Electron's
// main process and applies the badge to the real BrowserWindow.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

export const STATE_FILE = path.join(os.tmpdir(), "dsh-better-experience-taskbar.json");
const STATE_VERSION = 1;
const POLL_MS = 250;
const STALE_MS = 4500;
const MAX_STATE_BYTES = 8192;
const BRIDGE_LOG = path.join(os.tmpdir(), "dsh-better-experience-bridge.log");

// 5x7 pixel glyphs, scaled to fit the same 32 px red circle as the original
// plugin. Pure JS keeps the main-process change dependency-free.
const GLYPHS = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
};

export function badgeLabel(count) {
  return String(Math.max(1, Math.min(99, Math.trunc(Number(count) || 0)))).length > 1 ? "9+" : String(Math.trunc(Number(count) || 0));
}

/**
 * Draw a straight-alpha RGBA red circle with white centered count text.
 * Exported for focused tests; no Electron or DOM globals are required.
 */
export function drawBadgeRgba(count) {
  const size = 32;
  const rgba = Buffer.alloc(size * size * 4);
  const radius = 15.5;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x + 0.5 - 16, y + 0.5 - 16);
      const coverage = Math.max(0, Math.min(1, radius + 0.5 - distance));
      if (coverage <= 0) continue;
      const offset = (y * size + x) * 4;
      rgba[offset] = 209;
      rgba[offset + 1] = 52;
      rgba[offset + 2] = 52;
      rgba[offset + 3] = Math.round(255 * coverage);
    }
  }
  const rawCount = Math.trunc(Number(count) || 0);
  const text = rawCount > 9 ? "9+" : String(Math.max(0, rawCount));
  const scale = text.length > 1 ? 2 : 3;
  const advance = 6 * scale;
  const textWidth = text.length * advance - scale;
  const startX = Math.round((size - textWidth) / 2);
  const startY = Math.round((size - 7 * scale) / 2);
  for (let index = 0; index < text.length; index += 1) {
    const rows = GLYPHS[text[index]];
    for (let gy = 0; gy < rows.length; gy += 1) {
      for (let gx = 0; gx < rows[gy].length; gx += 1) {
        if (rows[gy][gx] !== "1") continue;
        const x0 = startX + index * advance + gx * scale;
        const y0 = startY + gy * scale;
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const x = x0 + dx;
            const y = y0 + dy;
            if (x < 0 || x >= size || y < 0 || y >= size) continue;
            // Keep the white glyph inside the red disc for crisp small sizes.
            if (Math.hypot(x + 0.5 - 16, y + 0.5 - 16) > radius - 0.8) continue;
            const offset = (y * size + x) * 4;
            rgba[offset] = 255;
            rgba[offset + 1] = 255;
            rgba[offset + 2] = 255;
            rgba[offset + 3] = 255;
          }
        }
      }
    }
  }
  return rgba;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, checksum]);
}

/** Encode the badge as a dependency-free 32x32 RGBA PNG for nativeImage. */
export function createBadgePng(count) {
  const rgba = drawBadgeRgba(count);
  const width = 32;
  const height = 32;
  const scanlines = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    scanlines[y * (width * 4 + 1)] = 0;
    rgba.copy(scanlines, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", zlib.deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Validate one decoded heartbeat; expiry is checked against the wall clock. */
export function parseBadgeState(raw, now = Date.now()) {
  let state;
  try {
    if (typeof raw !== "string" || raw.length === 0 || Buffer.byteLength(raw) > MAX_STATE_BYTES) return { active: false };
    state = JSON.parse(raw);
  } catch {
    return { active: false };
  }
  if (!state || state.version !== STATE_VERSION) return { active: false };
  if (!Number.isInteger(state.pid) || state.pid <= 0 || state.pid > 0x7fffffff) return { active: false };
  if (typeof state.updatedAt !== "number" || !Number.isFinite(state.updatedAt)) return { active: false };
  // A wall clock adjustment should not strand an old badge forever.
  if (now - state.updatedAt > STALE_MS || state.updatedAt - now > 60000) return { active: false };
  if (!Number.isInteger(state.count) || state.count < 0 || state.count > 999) return { active: false };
  const description = typeof state.description === "string"
    ? state.description.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120)
    : "";
  return { active: true, count: state.count, description: state.count > 0 ? description : "", label: state.count > 0 ? badgeLabel(state.count) : "" };
}

export function attachTaskbarBadge(window, nativeImage, options = {}) {
  const stateFile = options.stateFile ?? STATE_FILE;
  const logFile = options.logFile ?? BRIDGE_LOG;
  const now = options.now ?? Date.now;
  const log = (message) => {
    if (logFile === null) return;
    try { fs.appendFileSync(logFile, new Date().toISOString() + " " + message + "\n", "utf8"); } catch { /* diagnostics only */ }
  };
  const images = new Map();
  let timer;
  let stopped = false;
  let applied = "none";
  let lastProblem = "";

  const imageFor = (count) => {
    const label = badgeLabel(count);
    if (images.has(label)) return images.get(label);
    const bitmap = nativeImage.createFromBuffer(createBadgePng(count));
    if (bitmap.isEmpty()) throw new Error("nativeImage decoded an empty badge bitmap");
    images.set(label, bitmap);
    return bitmap;
  };

  const tick = () => {
    if (stopped) return;
    if (window.isDestroyed()) { stop(); return; }
    let raw = null;
    let problem = "";
    try { raw = fs.readFileSync(stateFile, "utf8"); }
    catch (error) { if (error?.code !== "ENOENT") problem = "read " + (error?.message ?? error); }
    const state = raw === null ? { active: false } : parseBadgeState(raw, now());
    if (raw !== null && !state.active && !problem) problem = "stale or invalid heartbeat";
    let key = "none";
    let image = null;
    let description = "";
    if (state.active && state.count > 0) {
      key = state.label + "|" + state.description;
      description = state.description;
    }
    if (key !== applied) {
      try {
        if (key !== "none") image = imageFor(state.count);
        window.setOverlayIcon(image, description);
        applied = key;
        log("overlay " + (key === "none" ? "cleared" : "count=" + state.count + " label=" + state.label + " description=" + JSON.stringify(description)));
        problem = "";
      } catch (error) {
        problem = "apply " + (error?.message ?? error);
      }
    }
    if (problem !== lastProblem) {
      lastProblem = problem;
      if (problem) log(problem);
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer !== undefined) clearInterval(timer);
    images.clear();
  };

  window.once("closed", stop);
  log("attached pid=" + process.pid);
  tick();
  timer = setInterval(tick, POLL_MS);
  timer.unref?.();
  return stop;
}
