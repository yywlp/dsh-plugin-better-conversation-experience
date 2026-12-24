/**
 * better-experience — host half of the bundle.
 *
 * 1. Plays a short chime when a main DeepSeek Harness conversation turn ends
 *    (`turn/end` with reason `completed` or `error`), and when an agent in it
 *    starts waiting for the user: `approval/asked`, or an `ask_user_question`
 *    tool call that blocks the turn until the question is answered.
 * 2. Mirrors the number of conversations that need the user — waiting for an
 *    answer (approval prompt / question) or finished with an unread turn —
 *    onto the DeepSeek Harness taskbar button (Windows ITaskbarList3 overlay
 *    icon), so the count is visible without opening the window.
 *
 * No dependencies, no build step; `client.js` supplies the sidebar tray.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as btw from './btw/index.js';
import { applySessionPrompt } from './session-prompt.js';

export const inject = btw.inject;
export const Config = btw.Config;

const IS_WINDOWS = process.platform === 'win32';
const WINDOWS_DIR = process.env.SystemRoot ?? 'C:\\Windows';
const SOUND_FILE = `${WINDOWS_DIR}\\Media\\Windows Notify.wav`;
const PS_EXE = `${WINDOWS_DIR}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
// Bundled chime: a 0.55 s 392 Hz tone. The stock Windows Notify.wav peaks at
// only 8% and is easy to miss.
const CHIME_FILE = fileURLToPath(new URL('./chime.wav', import.meta.url));
const LOG_FILE = path.join(os.tmpdir(), 'dsh-better-experience.log');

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

/**
 * True for a session the sidebar shows as a conversation: subagent children,
 * side conversations and their descendants stay silent and uncounted.
 * `parentSession` alone does not classify a session (rewind children and
 * historical forks keep theirs); `origin` does.
 */
function isMainConversation(header) {
  if (header === undefined || header === null) return true;
  if (header.origin === 'subagent' || header.origin === 'side') return false;
  if ((header.delegationDepth ?? 0) > 0) return false;
  return true;
}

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
    logger?.warn?.(`better-experience: could not start the sound player: ${error?.message ?? error}`);
    log(`player start failed: ${error?.message ?? error}`);
    return;
  }
  child.on('error', (error) => {
    logger?.warn?.(`better-experience: sound player error: ${error?.message ?? error}`);
    log(`player error: ${error?.message ?? error}`);
  });
  child.on('exit', (code) => log(`player exit code=${code ?? 'null'}`));
  child.unref();
}

// --- taskbar overlay icon -------------------------------------------------

// ITaskbarList3.SetOverlayIcon is the only way to put a count on the taskbar
// button; the Electron shell exposes no API for it, so a one-shot Windows
// PowerShell paints the icon and hands the HICON to the shell. The shell keeps
// the icon after the process exits, which is what lets this run per change.
const OVERLAY_CS = [
  'using System;',
  'using System.Runtime.InteropServices;',
  '',
  'public static class DshTaskbarOverlay',
  '{',
  '    [ComImport, Guid("56FDF344-FD6D-11D0-958A-006097C9A090")]',
  '    private class TaskbarList { }',
  '',
  '    [ComImport, Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  '    private interface ITaskbarList3',
  '    {',
  '        [PreserveSig] int HrInit();',
  '        [PreserveSig] int AddTab(IntPtr hwnd);',
  '        [PreserveSig] int DeleteTab(IntPtr hwnd);',
  '        [PreserveSig] int ActivateTab(IntPtr hwnd);',
  '        [PreserveSig] int SetActiveAlt(IntPtr hwnd);',
  '        [PreserveSig] int MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool fFullscreen);',
  '        [PreserveSig] int SetProgressValue(IntPtr hwnd, ulong ullCompleted, ulong ullTotal);',
  '        [PreserveSig] int SetProgressState(IntPtr hwnd, int tbpFlags);',
  '        [PreserveSig] int RegisterTab(IntPtr hwndTab, IntPtr hwndMDI);',
  '        [PreserveSig] int UnregisterTab(IntPtr hwndTab);',
  '        [PreserveSig] int SetTabOrder(IntPtr hwndTab, IntPtr hwndInsertBefore);',
  '        [PreserveSig] int SetTabActive(IntPtr hwndTab, IntPtr hwndMDI, uint dwReserved);',
  '        [PreserveSig] int ThumbBarAddButtons(IntPtr hwnd, uint cButtons, IntPtr pButtons);',
  '        [PreserveSig] int ThumbBarUpdateButtons(IntPtr hwnd, uint cButtons, IntPtr pButtons);',
  '        [PreserveSig] int ThumbBarSetImageList(IntPtr hwnd, IntPtr himl);',
  '        [PreserveSig] int SetOverlayIcon(IntPtr hwnd, IntPtr hIcon, [MarshalAs(UnmanagedType.LPWStr)] string pszDescription);',
  '        [PreserveSig] int SetThumbnailTooltip(IntPtr hwnd, [MarshalAs(UnmanagedType.LPWStr)] string pszTip);',
  '        [PreserveSig] int SetThumbnailClip(IntPtr hwnd, IntPtr prcClip);',
  '    }',
  '',
  '    private static ITaskbarList3 list;',
  '',
  '    public static int SetOverlay(IntPtr hwnd, IntPtr hicon, string description)',
  '    {',
  '        if (list == null)',
  '        {',
  '            list = (ITaskbarList3)new TaskbarList();',
  '            list.HrInit();',
  '        }',
  '        return list.SetOverlayIcon(hwnd, hicon, description);',
  '    }',
  '}',
].join('\n');

/** PowerShell that paints a red count badge (count > 0) or clears it (count 0). */
function taskbarScript(count, description) {
  const lines = [
    `$count = ${count}`,
    `$log = '${LOG_FILE}'`,
    'Add-Type -AssemblyName System.Drawing',
    "$cs = @'\n" + OVERLAY_CS + "\n'@",
    'Add-Type -TypeDefinition $cs',
    'try {',
    "  $proc = Get-Process | Where-Object { $_.ProcessName -like 'DeepSeek Harness*' -and $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1",
    '  if (-not $proc) { throw "no DeepSeek Harness window" }',
    '  $hwnd = $proc.MainWindowHandle',
  ];
  if (count <= 0) {
    lines.push('  $hr = [DshTaskbarOverlay]::SetOverlay($hwnd, [IntPtr]::Zero, "")');
  } else {
    lines.push(
      '  $bmp = New-Object System.Drawing.Bitmap 32, 32',
      '  $g = [System.Drawing.Graphics]::FromImage($bmp)',
      '  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias',
      '  $g.Clear([System.Drawing.Color]::Transparent)',
      '  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 209, 52, 52))',
      '  $g.FillEllipse($brush, 0, 0, 31, 31)',
      "  $text = if ($count -gt 9) { '9+' } else { [string]$count }",
      '  $size = if ($text.Length -ge 2) { 15 } else { 20 }',
      "  $font = New-Object System.Drawing.Font('Segoe UI', [single]$size, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)",
      '  $sf = New-Object System.Drawing.StringFormat',
      '  $sf.Alignment = [System.Drawing.StringAlignment]::Center',
      '  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center',
      '  $rect = New-Object System.Drawing.RectangleF(0, 0, 32, 32)',
      '  $g.DrawString($text, $font, [System.Drawing.Brushes]::White, $rect, $sf)',
      '  $g.Dispose()',
      '  $hicon = $bmp.GetHicon()',
      '  $bmp.Dispose()',
      '  $hr = [DshTaskbarOverlay]::SetOverlay($hwnd, $hicon, "' + description + '")',
    );
  }
  lines.push(
    `  Add-Content -LiteralPath $log -Value ("{0} ps: taskbar count={1} hr={2} desc={3}" -f (Get-Date -Format o), $count, $hr, '${description}')`,
    '} catch {',
    '  Add-Content -LiteralPath $log -Value ("{0} ps: taskbar ERROR {1}" -f (Get-Date -Format o), $_.Exception.Message)',
    '}',
  );
  return lines.join('\n');
}

export function apply(ctx, config) {
  log(`apply() loaded, platform=${process.platform}, chime=${CHIME_FILE}`);

  // Feature switches are volatile config fields: read the live value at use
  // time (not the value captured at apply) so a settings toggle takes effect
  // without reloading the plugin. Missing/unreadable -> default on.
  const featureEnabled = (key) => {
    try {
      const value = config?.[key];
      const live = value && typeof value.get === 'function' ? value.get() : value;
      return live === undefined ? true : Boolean(live);
    } catch {
      return true;
    }
  };

  // Sessions the sidebar does not show as conversations (subagents, side chats).
  const hiddenSessions = new Set();

  // Conversations with an answer of the user outstanding: an approval prompt
  // or an `ask_user_question` tool call (`pendingInteraction` on the client).
  // sessionId -> Set of tokens, so overlapping prompts in one turn count once.
  const waiting = new Map();
  const addWaiting = (sessionId, token) => {
    if (sessionId === undefined) return;
    let set = waiting.get(sessionId);
    if (set === undefined) waiting.set(sessionId, (set = new Set()));
    set.add(token);
  };
  const dropWaiting = (sessionId, token) => {
    const set = waiting.get(sessionId);
    if (set === undefined) return;
    if (token === undefined) {
      waiting.delete(sessionId);
      return;
    }
    set.delete(token);
    if (set.size === 0) waiting.delete(sessionId);
  };

  // Last count handed to the shell, and the count the plugin wants shown.
  let badgeShown = -1;
  let badgeWanted = -1;
  let badgeDescription = '';
  let badgeBusy = false;

  const sessionStatus = () => {
    try {
      return typeof ctx.get === 'function' ? ctx.get('sessionStatus') : undefined;
    } catch {
      return undefined;
    }
  };

  /** Cordis 在没声明 inject 时直接读 ctx.sessions 会抛错 — 同 sessionStatus 一样走 ctx.get 防御式取。 */
  const sessionsService = () => {
    try {
      return typeof ctx.get === 'function' ? ctx.get('sessions') : undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * Subagent / side sessions that finished before this plugin loaded: they are
   * not live, so only the persisted session corpus still knows their origin.
   */
  const corpusHidden = new Set();
  let corpusReady = false;
  let corpusPending = null;
  const refreshCorpus = () => {
    if (corpusPending !== null) return;
    let query;
    try {
      query = typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined;
    } catch {
      query = undefined;
    }
    if (typeof query?.listSessions !== 'function') return;
    try {
      corpusPending = Promise.resolve(query.listSessions())
        .then((records) => {
          for (const record of records ?? []) {
            const header = record?.header;
            if (header?.id === undefined) continue;
            if (isMainConversation(header)) corpusHidden.delete(header.id);
            else corpusHidden.add(header.id);
          }
          corpusReady = true;
          log(`corpus refreshed sessions=${records?.length ?? 0} hidden=${corpusHidden.size}`);
          syncTaskbar();
        })
        .catch((error) => log(`corpus refresh failed: ${error?.message ?? error}`))
        .finally(() => {
          corpusPending = null;
        });
    } catch (error) {
      log(`corpus refresh failed: ${error?.message ?? error}`);
    }
  };

  /**
   * Conversations that need the user: waiting for an answer (approval prompt
   * or question), or finished with an unread turn (same rule as the client).
   */
  let lastAttention = -1;
  const countAttention = () => {
    const ids = new Set(waiting.keys());
    const records = sessionStatus()?.records;
    if (records && typeof records.forEach === 'function') {
      for (const [id, record] of records) {
        if (!record) continue;
        if (record.manualUnread !== true && !(record.completedTurn > record.readTurn)) continue;
        if (hiddenSessions.has(id)) continue;
        const live = sessionsService()?.get?.(id);
        if (live !== undefined) {
          if (!isMainConversation(live.header)) continue;
        } else if (!corpusReady || corpusHidden.has(id)) {
          // Until the corpus is read, a finished session's origin is unknown.
          continue;
        }
        ids.add(id);
      }
    }
    if (ids.size !== lastAttention) {
      lastAttention = ids.size;
      log(`attention n=${ids.size}`);
    }
    return ids.size;
  };

  const pumpTaskbar = () => {
    if (!IS_WINDOWS) return;
    if (badgeBusy) return;
    if (badgeWanted === badgeShown) return;
    const count = badgeWanted;
    badgeBusy = true;
    let child;
    try {
      const encoded = Buffer.from(taskbarScript(count, badgeDescription), 'utf16le').toString('base64');
      child = spawn(
        PS_EXE,
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: 'ignore' },
      );
    } catch (error) {
      badgeBusy = false;
      badgeShown = count;
      log(`taskbar spawn failed: ${error?.message ?? error}`);
      return;
    }
    child.on('error', (error) => log(`taskbar error: ${error?.message ?? error}`));
    child.on('exit', (code) => {
      badgeBusy = false;
      badgeShown = count;
      log(`taskbar exit code=${code ?? 'null'} count=${count}`);
      pumpTaskbar();
    });
    child.unref();
  };

  const syncTaskbar = () => {
    if (!IS_WINDOWS) return;
    // 定时器里未捕获的异常会直接打挂宿主进程，这里兜住。
    try {
      if (!featureEnabled('enableBadge')) {
        // Disabled: clear any overlay already painted, then keep it cleared.
        badgeWanted = 0;
        badgeDescription = '';
        pumpTaskbar();
        return;
      }
      const waitingCount = waiting.size;
      const total = countAttention();
      badgeWanted = total;
      badgeDescription =
        waitingCount > 0 ? `需要你回答 ${waitingCount} 个对话` : `未读完成 ${total} 个对话`;
    } catch (error) {
      log(`taskbar count failed: ${error?.message ?? error}`);
      return;
    }
    pumpTaskbar();
  };

  ctx.effect(() => {
    syncTaskbar();
    refreshCorpus();
    const timer = setInterval(syncTaskbar, 1000);
    const corpusTimer = setInterval(refreshCorpus, 60000);
    return () => {
      clearInterval(timer);
      clearInterval(corpusTimer);
      badgeWanted = 0;
      pumpTaskbar();
    };
  }, 'better-experience: taskbar badge');

  let lastRang = 0;
  const ringOnce = (kind, sessionId) => {
    if (!featureEnabled('enableChime')) return;
    const now = Date.now();
    if (now - lastRang < 1500) return;
    lastRang = now;
    log(`ring kind=${kind} session=${sessionId}`);
    ring(ctx.logger);
  };

  ctx.on('session/event', (session, event) => {
    const header = session?.header;
    if (session?.id !== undefined && header !== undefined && !isMainConversation(header)) {
      hiddenSessions.add(session.id);
    }
    if (!event) return;
    // Main conversations only: subagent and other delegated sessions stay silent.
    if (!isMainConversation(header)) return;

    if (event.type === 'turn/end') {
      // A finished turn settles whatever prompt was still open in it.
      dropWaiting(session?.id);
      // Ring for a normal finish and for a turn that died mid-way (execution error).
      const kind = event.data?.reason?.kind;
      if (kind === 'completed' || kind === 'error') ringOnce(kind, session?.id);
      // The status service records this turn during the same event dispatch.
      const after = setTimeout(syncTaskbar, 50);
      after.unref?.();
      return;
    }

    // An agent waiting for the user: an approval prompt, or ask_user_question
    // blocking the turn until the question is answered.
    if (event.type === 'approval/asked') {
      addWaiting(session?.id, `a:${event.data?.id ?? ''}`);
      ringOnce('approval', session?.id);
      const after = setTimeout(syncTaskbar, 60);
      after.unref?.();
      return;
    }
    if (event.type === 'approval/decided') {
      dropWaiting(session?.id, `a:${event.data?.id ?? ''}`);
      const after = setTimeout(syncTaskbar, 60);
      after.unref?.();
      return;
    }
    if (event.type === 'tool/call' && event.data?.name === 'ask_user_question') {
      addWaiting(session?.id, `q:${event.data?.callId ?? ''}`);
      ringOnce('question', session?.id);
      const after = setTimeout(syncTaskbar, 60);
      after.unref?.();
      return;
    }
    if (event.type === 'tool/result') {
      const callId = event.data?.message?.toolCallId;
      if (callId !== undefined) {
        dropWaiting(session?.id, `q:${callId}`);
        const after = setTimeout(syncTaskbar, 60);
        after.unref?.();
      }
    }
  });

  // Side questions (/btw) and temporary chat, integrated from iluluyu-dsh-btw.
  btw.apply(ctx, config);

  // Per-session prompt editor, integrated from @local/dsh-session-prompt 1.2.1.
  applySessionPrompt(ctx, { isEnabled: () => featureEnabled('enableSessionPrompt') });
}
