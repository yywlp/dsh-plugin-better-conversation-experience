/**
 * turn-chime — play a short chime when a main DeepSeek Harness conversation
 * turn ends: `turn/end` with reason `completed` or `error`.
 *
 * Host half of the bundle; `client.js` is the sidebar tray. No dependencies,
 * no build step.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';
const WINDOWS_DIR = process.env.SystemRoot ?? 'C:\\Windows';
const SOUND_FILE = `${WINDOWS_DIR}\\Media\\Windows Notify.wav`;
const PS_EXE = `${WINDOWS_DIR}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
// Bundled chime: a 0.55 s 392 Hz tone. The stock Windows Notify.wav peaks at
// only 8% and is easy to miss.
const CHIME_FILE = fileURLToPath(new URL('./chime.wav', import.meta.url));
const LOG_FILE = path.join(os.tmpdir(), 'dsh-turn-chime.log');

// EncodedCommand avoids every quoting layer between Node, cmd and PowerShell.
const PS_SCRIPT = [
  `$log = '${LOG_FILE}'`,
  `$p = '${CHIME_FILE}'`,
  `if (-not (Test-Path -LiteralPath $p)) { $p = '${SOUND_FILE}' }`,
  'try {',
  '  if (Test-Path -LiteralPath $p) { (New-Object System.Media.SoundPlayer -ArgumentList $p).PlaySync() }',
  '  else { [System.Media.SystemSounds]::Asterisk.Play(); Start-Sleep -Milliseconds 900 }',
  '  Add-Content -LiteralPath $log -Value ("{0} ps: played {1}" -f (Get-Date -Format o), $p)',
  '} catch {',
  '  Add-Content -LiteralPath $log -Value ("{0} ps: ERROR {1}" -f (Get-Date -Format o), $_.Exception.Message)',
  '}',
].join('\n');
const PS_ENCODED = Buffer.from(PS_SCRIPT, 'utf16le').toString('base64');

function log(message) {
  try {
    fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${message}\n`, 'utf8');
  } catch {
    // Diagnostics must never break the plugin.
  }
}

function ring(logger) {
  if (!IS_WINDOWS) return;
  let child;
  try {
    child = spawn(
      PS_EXE,
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', PS_ENCODED],
      // Not detached: a detached Windows PowerShell exits before the script runs.
      { windowsHide: true, stdio: 'ignore' },
    );
    log(`player started pid=${child.pid ?? '?'}`);
  } catch (error) {
    logger?.warn?.(`turn-chime: could not start the sound player: ${error?.message ?? error}`);
    log(`player start failed: ${error?.message ?? error}`);
    return;
  }
  child.on('error', (error) => {
    logger?.warn?.(`turn-chime: sound player error: ${error?.message ?? error}`);
    log(`player error: ${error?.message ?? error}`);
  });
  child.on('exit', (code) => log(`player exit code=${code ?? 'null'}`));
  child.unref();
}

export function apply(ctx) {
  log(`apply() loaded, platform=${process.platform}, chime=${CHIME_FILE}`);
  let lastRang = 0;
  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/end') return;
    // Ring for a normal finish and for a turn that died mid-way (execution error).
    const kind = event.data?.reason?.kind;
    if (kind !== 'completed' && kind !== 'error') return;
    const header = session?.header;
    // Main conversations only: subagent and other delegated sessions stay silent.
    if (header?.origin === 'subagent') return;
    if (header?.parentSession !== undefined) return;
    if ((header?.delegationDepth ?? 0) > 0) return;
    const now = Date.now();
    if (now - lastRang < 1500) return;
    lastRang = now;
    log(`ring kind=${kind} session=${session?.id}`);
    ring(ctx.logger);
  });
}
