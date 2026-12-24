/**
 * Client half of the better-experience bundle.
 *
 * A small tray pinned to the top of the sidebar's workspace list. It lists the
 * main conversations that need the user: those waiting for an answer (a
 * pending approval or question) at the top, then those whose latest turn
 * finished (or failed) and are still unread — the same "completion unread"
 * state the sidebar rows show. Clicking an entry opens that conversation in
 * the main view and scrolls the sidebar to its row; a completion the user is
 * already looking at never shows up here.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-better-experience',
  factory(require) {
    const React = require('react');
    const ReactDOM = require('react-dom');
    const h = React.createElement;
    const { useEffect, useMemo, useState } = React;

    /** Set by apply(); the component only reads it while mounted. */
    let api = null;

    /** Subscribe to a HostObservable-shaped service (getSnapshot / subscribe). */
    function useSnapshot(observable) {
      const [snapshot, setSnapshot] = useState(() => observable.getSnapshot());
      useEffect(() => {
        const sync = () => setSnapshot(() => observable.getSnapshot());
        sync();
        return observable.subscribe(sync);
      }, [observable]);
      return snapshot;
    }

    const TRAY_HOST_ATTR = 'data-better-experience-tray-host';
    let trayHost = null;

    // Live feature switches from this plugin's settings form. Defaults are
    // all-on so the pre-settings behaviour is kept until the form loads.
    let featureState = { enableTray: true, enableProjectTint: true, enableCtrlExplorer: true, enableSessionPrompt: true };
    // Attribute-toggle CSS keeps the tint live without observing React's DOM.
    const PROJECT_TINT_ATTR = 'data-better-experience-project-tint';
    const PROJECT_TINT_STYLE_ID = 'dsh-better-experience-project-tint-styles';
    const PROJECT_TINT_CSS = `
      html[${PROJECT_TINT_ATTR}] [data-sidebar-list-area] [data-row-key^="workspace:"] {
        --be-project-tint: var(--dsw-alias-state-business-primary, #4176e6);
        background-color: color-mix(in srgb, var(--be-project-tint) 16%, transparent);
        box-shadow: inset 3px 0 0 var(--be-project-tint), inset 0 0 0 1px color-mix(in srgb, var(--be-project-tint) 32%, transparent);
        font-weight: 600;
      }
      html[${PROJECT_TINT_ATTR}] [data-sidebar-list-area] [data-row-key^="workspace:"] > span:first-child,
      html[${PROJECT_TINT_ATTR}] [data-sidebar-list-area] [data-row-key^="workspace:"] > span:nth-child(2) {
        color: var(--be-project-tint);
      }
      @media (hover: hover) {
        html[${PROJECT_TINT_ATTR}] [data-sidebar-list-area] [data-row-key^="workspace:"]:hover {
          background-color: color-mix(in srgb, var(--be-project-tint) 26%, transparent);
        }
      }
    `;
    const featureListeners = new Set();
    function applyProjectTint() {
      const root = typeof document !== 'undefined' ? document.documentElement : null;
      if (!root) return;
      if (featureState.enableProjectTint) root.setAttribute(PROJECT_TINT_ATTR, '');
      else root.removeAttribute(PROJECT_TINT_ATTR);
    }
    function updateFeatureState(next) {
      if (next.enableTray === featureState.enableTray
        && next.enableProjectTint === featureState.enableProjectTint
        && next.enableCtrlExplorer === featureState.enableCtrlExplorer
        && next.enableSessionPrompt === featureState.enableSessionPrompt) return;
      featureState = next;
      for (const listener of [...featureListeners]) {
        try { listener(); } catch { /* a UI listener must not break settings */ }
      }
    }
    function useFeatureState() {
      const [state, setState] = useState(() => featureState);
      useEffect(() => {
        const sync = () => setState(featureState);
        featureListeners.add(sync);
        sync();
        return () => { featureListeners.delete(sync); };
      }, []);
      return state;
    }

    /**
     * Put the tray host as the first child of the sidebar's own scroll area so
     * the tray sits in flow (sticky at the top) and pushes the workspace rows
     * down instead of floating over them. Returns null while the sidebar list
     * is collapsed or hidden.
     */
    function attachTrayHost() {
      const area = document.querySelector('[data-sidebar-list-area]');
      if (!area) return null;
      const rect = area.getBoundingClientRect();
      const visible = rect.width >= 140 && rect.height >= 80 && rect.right > 0 && rect.bottom > 0;
      if (!visible) return null;
      if (!trayHost) {
        trayHost = document.createElement('div');
        trayHost.setAttribute(TRAY_HOST_ATTR, '');
        trayHost.style.position = 'sticky';
        trayHost.style.top = '0px';
        trayHost.style.zIndex = '12';
        trayHost.style.display = 'block';
      }
      if (area.firstChild !== trayHost) area.insertBefore(trayHost, area.firstChild);
      return trayHost;
    }

    function detachTrayHost() {
      const stale = trayHost || document.querySelector(`[${TRAY_HOST_ATTR}]`);
      if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
    }

    /** The live tray host element (in the sidebar list) while the tray should show. */
    function useTrayHost(active) {
      const [host, setHost] = useState(null);
      useEffect(() => {
        if (!active) { setHost(null); return undefined; }
        const sync = () => {
          const el = attachTrayHost();
          setHost(prev => (prev === el ? prev : el));
        };
        sync();
        const timer = window.setInterval(sync, 400);
        window.addEventListener('resize', sync);
        return () => {
          window.clearInterval(timer);
          window.removeEventListener('resize', sync);
          detachTrayHost();
        };
      }, [active]);
      return host;
    }

    function rowElement(sessionId) {
      const key = `session:${sessionId}`;
      const escaped = window.CSS && typeof window.CSS.escape === 'function'
        ? window.CSS.escape(key)
        : key.replace(/["\\]/g, '\\$&');
      return document.querySelector(`[data-row-key="${escaped}"]`);
    }

    /**
     * Main conversations waiting for an answer or finished but unread.
     * Conversations waiting for an answer come first, then newest first.
     */
    function attentionItems(statuses, sessions) {
      const rows = sessions && sessions.byId ? sessions.byId : {};
      const out = [];
      if (!statuses) return out;
      for (const [id, status] of statuses) {
        if (!status) continue;
        const waiting = status.pendingInteraction !== undefined && status.pendingInteraction !== null;
        if (!waiting && !status.completionUnread) continue;
        const row = rows[id];
        if (!row) continue;
        // Subagent and side sessions never appear in the sidebar workspace list.
        if (row.origin === 'subagent' || row.origin === 'side') continue;
        out.push({
          id,
          title: row.displayTitle || row.title || id,
          waiting,
          failed: !waiting && status.completionFailed === true,
          updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
        });
      }
      out.sort((left, right) => (Number(right.waiting) - Number(left.waiting)) || (right.updatedAt - left.updatedAt));
      return out;
    }

    /** Scroll the sidebar to a session row, retrying while the list re-renders. */
    function revealRow(sessionId) {
      const tryScroll = () => {
        const el = rowElement(sessionId);
        if (!el) return false;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return true;
      };
      if (tryScroll()) return;
      let attempts = 0;
      const timer = window.setInterval(() => {
        attempts += 1;
        if (tryScroll() || attempts >= 24) window.clearInterval(timer);
      }, 150);
    }

    const ROW_BASE = {
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      padding: '6px 8px',
      borderRadius: 8,
      fontSize: 12,
      lineHeight: '18px',
      cursor: 'pointer',
      userSelect: 'none',
      background: 'transparent',
      transition: 'background 120ms ease',
    };

    function TrayItem({ item, onOpen, onDismiss }) {
      const [hover, setHover] = useState(false);
      const accent = item.waiting
        ? 'var(--dsw-alias-state-warn-primary, #d9a520)'
        : item.failed
          ? 'var(--dsw-alias-state-error-primary, #d9534f)'
          : 'var(--dsw-alias-state-success-primary, #3fae6a)';
      const stateLabel = item.waiting ? '待回答' : item.failed ? '失败' : '完成';
      return h('div', {
        role: 'button',
        tabIndex: 0,
        title: `${item.title} — ${item.waiting ? '等待你回答' : item.failed ? '执行失败' : '已完成'}`,
        onClick: () => onOpen(item.id),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpen(item.id);
          }
        },
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        style: {
          ...ROW_BASE,
          background: hover ? 'var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.18))' : 'transparent',
        },
      },
        h('span', {
          style: {
            flex: '0 0 auto', width: 7, height: 7, borderRadius: '50%',
            background: accent, boxShadow: item.failed ? 'none' : `0 0 0 2px var(--dsw-alias-bg-layer-2, #2a2a2a)`,
          },
        }),
        h('span', {
          style: { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, item.title),
        h('span', {
          style: { flex: '0 0 auto', fontSize: 11, color: accent, opacity: 0.95 },
        }, stateLabel),
        // A pending interaction clears by answering it, not by marking it read.
        item.waiting ? null : h('button', {
          type: 'button',
          'aria-label': '标记为已读',
          title: '标记为已读',
          onClick: (event) => { event.stopPropagation(); onDismiss(item.id); },
          style: {
            flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            width: 18, height: 18, padding: 0, border: 'none', borderRadius: 6,
            background: 'transparent', color: 'var(--dsw-alias-label-tertiary, #8c8c8c)',
            cursor: 'pointer', fontSize: 13, lineHeight: '16px',
            opacity: hover ? 1 : 0, transition: 'opacity 120ms ease',
          },
        }, '×'),
      );
    }

    function FinishedTray() {
      const features = useFeatureState();
      const statuses = useSnapshot(api.status);
      const sessions = useSnapshot(api.sessions);

      const trayEnabled = features.enableTray;
      const items = useMemo(
        () => (trayEnabled ? attentionItems(statuses, sessions) : []),
        [trayEnabled, statuses, sessions],
      );

      const host = useTrayHost(trayEnabled && items.length > 0);
      if (!trayEnabled || items.length === 0 || host === null) return null;

      const open = (id) => {
        api.openSession(id);
        revealRow(id);
      };

      const waitingCount = items.filter(item => item.waiting).length;
      const doneCount = items.length - waitingCount;
      const dismissAll = () => { for (const item of items) if (!item.waiting) api.markRead(item.id); };
      const headText = waitingCount > 0 && doneCount > 0
        ? `待回答 ${waitingCount} · 已完成 ${doneCount}`
        : waitingCount > 0
          ? `待回答 ${waitingCount}`
          : (doneCount > 1 ? `已完成 ${doneCount}` : '已完成');

      const children = [
        h('div', {
          key: 'head',
          style: {
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '2px 6px 4px',
          },
        },
          h('span', {
            style: {
              flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontSize: 11, color: 'var(--dsw-alias-label-tertiary, #8c8c8c)',
            },
          }, headText),
          doneCount > 0 ? h('button', {
            type: 'button',
            title: '全部标记为已读',
            onClick: dismissAll,
            style: {
              flex: '0 0 auto', border: 'none', background: 'transparent', padding: '2px 4px',
              borderRadius: 6, cursor: 'pointer', fontSize: 11,
              color: 'var(--dsw-alias-label-tertiary, #8c8c8c)',
            },
          }, '全部已读') : null,
        ),
      ];

      for (const item of items) {
        children.push(h(TrayItem, {
          key: item.id,
          item,
          onOpen: open,
          onDismiss: (id) => api.markRead(id),
        }));
      }

      const tray = h('div', {
        'data-better-experience-tray': '',
        style: {
          position: 'relative',
          margin: '6px 8px 4px',
          maxHeight: 320,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          padding: 5,
          overflowY: 'auto',
          borderRadius: 12,
          border: '1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.30))',
          background: 'var(--dsw-alias-bg-layer-2, #2a2a2a)',
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.22)',
          color: 'var(--dsw-alias-label-primary, #e9e9e9)',
          pointerEvents: 'auto',
        },
      }, children);
      return typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal(tray, host) : null;
    }

    // Ctrl+Click on a local file/folder link opens Windows Explorer instead of the preview panel.
    const EXPLORER_LINK_CLASS = /(?:^|\s)[A-Za-z0-9_-]+_file(?:Link|Mention)(?:\s|$)/;

    function resolveLocalPath(raw) {
      let s = String(raw == null ? '' : raw).trim().replace(/^["']|["']$/g, '');
      if (!s) return '';
      if (/^file:\/\//i.test(s)) {
        try { s = decodeURIComponent(s.replace(/^file:\/\//i, '')); } catch { return ''; }
        if (/^\/[A-Za-z]:/.test(s)) s = s.slice(1);
      }
      const withLine = s.match(/^(.*\.[^\\/:.]+):(\d+)(?::\d+)?$/);
      if (withLine) s = withLine[1];
      if (/^[A-Za-z]:[\\/]/.test(s) || /^\\\\[^\\]+\\[^\\]+/.test(s)) return s.replace(/\//g, '\\');
      return '';
    }

    // The desktop bridge is a cordis namespaced service. `ctx.get()` bypasses the
    // inject requirement, so probe every spelling instead of relying on one shape.
    function findDesktopFiles(ctx) {
      const probes = [
        () => ctx.get('remote.desktopFiles'),
        () => ctx.get('remote').desktopFiles,
        () => ctx.remote.desktopFiles,
      ];
      for (const probe of probes) {
        try {
          const service = probe();
          if (service && typeof service.open === 'function') return service;
        } catch {
          // try the next spelling
        }
      }
      return undefined;
    }

    function looksLikeDirectory(path) {
      if (/[\\/]$/.test(path)) return true;
      const base = path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1);
      if (!base || base === '.' || base === '..') return true;
      return !/\.[^.]/.test(base);
    }

    // ── per-session prompt editor ──────────────────────────────────
    // Integrated from @local/dsh-session-prompt@1.2.1. The host half owns
    // the files (%DSH_HOME%\session-prompts\<sessionId>.md) and the scoped
    // system-prompt section; this only provides the composer button + dialog.
    const PROMPT_STYLE_ID = 'dsh-better-experience-prompt-styles';
    const PROMPT_CSS = `
.dsh-sp-trigger {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 28px; padding: 0 9px; border-radius: 9px; box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25));
  background: transparent; color: var(--dsw-alias-label-secondary, #777);
  font: 500 12px/1 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap; cursor: pointer; transition: background .15s, color .15s, border-color .15s;
}
.dsh-sp-trigger:hover { color: var(--dsw-alias-label-primary, #222); background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1)); }
.dsh-sp-trigger[data-active="true"] { color: var(--dsw-alias-brand-primary, #2563eb); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 36%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 8%, transparent); }
.dsh-sp-trigger:focus-visible, .dsh-sp-btn:focus-visible, .dsh-sp-close:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.dsh-sp-trigger-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
.dsh-sp-trigger svg { width: 14px; height: 14px; flex: none; }
.dsh-sp-backdrop {
  position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center;
  padding: 24px; box-sizing: border-box; background: rgba(8, 12, 20, .46); animation: dsh-sp-fade .14s ease-out;
}
.dsh-sp-dialog {
  width: min(720px, 100%); max-height: min(86vh, 760px); display: flex; flex-direction: column; overflow: hidden;
  color: var(--dsw-alias-label-primary, #1f2328); background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, #fff));
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25)); border-radius: 16px;
  box-shadow: 0 24px 80px rgba(0, 0, 0, .28), 0 4px 18px rgba(0, 0, 0, .12);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; animation: dsh-sp-rise .16s ease-out;
}
.dsh-sp-head { display: flex; align-items: flex-start; gap: 14px; padding: 21px 24px 16px; }
.dsh-sp-heading { flex: 1; min-width: 0; }
.dsh-sp-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 650; letter-spacing: .01em; }
.dsh-sp-subtitle { margin: 5px 0 0; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 12.5px; line-height: 19px; }
.dsh-sp-close {
  width: 30px; height: 30px; margin: -3px -5px 0 0; border: 0; border-radius: 8px; flex: none;
  display: inline-flex; align-items: center; justify-content: center; background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280); cursor: pointer; transition: background .15s, color .15s;
}
.dsh-sp-close:hover { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1)); color: var(--dsw-alias-label-primary, #222); }
.dsh-sp-close:disabled { opacity: .45; cursor: default; }
.dsh-sp-body { padding: 0 24px; min-height: 0; }
.dsh-sp-editor-wrap { position: relative; }
.dsh-sp-textarea {
  display: block; width: 100%; height: clamp(230px, 42vh, 360px); min-height: 160px; resize: vertical;
  box-sizing: border-box; padding: 14px 15px; border-radius: 11px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25));
  background: var(--dsw-alias-bg-base, transparent); color: var(--dsw-alias-label-primary, inherit);
  font: 13.5px/1.7 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none; transition: border-color .15s, box-shadow .15s;
  scrollbar-width: thin;
}
.dsh-sp-textarea::placeholder { color: var(--dsw-alias-label-secondary, #8b93a1); opacity: .72; }
.dsh-sp-textarea:focus { border-color: var(--dsw-alias-brand-primary, #2563eb); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 15%, transparent); }
.dsh-sp-textarea:disabled { opacity: .72; }
.dsh-sp-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px 16px; margin-top: 9px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary, #6b7280); }
.dsh-sp-count[data-over="true"] { color: var(--dsw-alias-state-error-primary, #dc2626); font-weight: 500; }
.dsh-sp-message { min-height: 20px; margin-top: 8px; font-size: 12.5px; line-height: 20px; }
.dsh-sp-message[data-kind="success"] { color: var(--dsw-alias-state-success-primary, #15803d); }
.dsh-sp-message[data-kind="error"] { color: var(--dsw-alias-state-error-primary, #dc2626); }
.dsh-sp-message[data-kind="hint"] { color: var(--dsw-alias-label-secondary, #6b7280); }
.dsh-sp-loading { height: 270px; display: flex; align-items: center; justify-content: center; gap: 10px; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 13px; }
.dsh-sp-spinner { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--dsw-alias-border-l2, rgba(127,127,127,.3)); border-top-color: var(--dsw-alias-brand-primary, #2563eb); animation: dsh-sp-spin .8s linear infinite; }
.dsh-sp-load-error { min-height: 230px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 20px; box-sizing: border-box; text-align: center; border: 1px dashed var(--dsw-alias-border-l2, rgba(127,127,127,.25)); border-radius: 11px; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 13px; line-height: 1.7; }
.dsh-sp-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 14px 24px 19px; }
.dsh-sp-footer-note { flex: 1; min-width: 170px; color: var(--dsw-alias-label-secondary, #6b7280); font-size: 12px; line-height: 18px; }
.dsh-sp-btn {
  height: 34px; padding: 0 15px; border-radius: 9px; box-sizing: border-box; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25)); background: transparent;
  color: var(--dsw-alias-label-primary, inherit); font: 500 13px/1 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  transition: background .15s, opacity .15s, border-color .15s;
}
.dsh-sp-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1)); }
.dsh-sp-btn:disabled { opacity: .48; cursor: default; }
.dsh-sp-btn-primary { min-width: 78px; border-color: #1d4ed8; color: #fff; background: #2563eb; }
.dsh-sp-btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.dsh-sp-btn-primary:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
.dsh-sp-btn-quiet { border-color: transparent; color: var(--dsw-alias-label-secondary, #6b7280); padding: 0 10px; }
.dsh-sp-btn-quiet:hover:not(:disabled) { color: var(--dsw-alias-label-primary, #222); }
.dsh-sp-btn-danger { color: var(--dsw-alias-state-error-primary, #dc2626); border-color: transparent; }
.dsh-sp-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 9%, transparent); }
@keyframes dsh-sp-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes dsh-sp-rise { from { opacity: 0; transform: translateY(5px) scale(.992); } to { opacity: 1; transform: none; } }
@keyframes dsh-sp-spin { to { transform: rotate(360deg); } }
@media (max-width: 520px) {
  .dsh-sp-backdrop { padding: 12px; }
  .dsh-sp-head { padding: 17px 17px 13px; }
  .dsh-sp-body { padding: 0 17px; }
  .dsh-sp-foot { padding: 12px 17px 16px; }
  .dsh-sp-footer-note { flex-basis: 100%; }
}
@media (prefers-reduced-motion: reduce) { .dsh-sp-backdrop, .dsh-sp-dialog { animation: none; } .dsh-sp-spinner { animation-duration: 1.6s; } }
`;

    const PROMPT_SERVICE_HINT = '本地提示词服务暂时不可用，请重新加载 DSH 后再试。';

    function PromptIcon() {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H9l-4.5 3v-3A1.5 1.5 0 0 1 3 16V6a1.5 1.5 0 0 1 1.5-1.5Z' }),
        h('path', { d: 'M7.5 8.5h9M7.5 12.5h5.5' }))
    }

    function PromptCloseIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: 17, height: 17, fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', 'aria-hidden': true },
        h('path', { d: 'm6.5 6.5 11 11M17.5 6.5l-11 11' }))
    }

    async function promptCallApi(endpoint, payload) {
      let response
      try {
        response = await fetch('/api/session-prompt/' + endpoint, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
        })
      } catch (error) { throw new Error('无法连接本地提示词服务，请确认 DSH 仍在运行。') }
      const type = response.headers.get('content-type') || ''
      if (!type.includes('application/json')) throw new Error(PROMPT_SERVICE_HINT)
      let data
      try { data = await response.json() } catch (error) { throw new Error('提示词服务返回了无法识别的内容。') }
      if (!data || data.ok !== true) throw new Error(data?.error?.message || '操作没有完成，请重试。')
      return data.value
    }

    function PromptEditor(props) {
      const sid = typeof props.sessionId === 'string' ? props.sessionId : ''
      const triggerRef = React.useRef(null)
      const textareaRef = React.useRef(null)
      const sequence = React.useRef(0)
      const wasOpen = React.useRef(false)
      const [open, setOpen] = React.useState(false)
      const [configured, setConfigured] = React.useState(false)
      const [loading, setLoading] = React.useState(false)
      const [loadError, setLoadError] = React.useState('')
      const [text, setText] = React.useState('')
      const [savedText, setSavedText] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const [maxChars, setMaxChars] = React.useState(100000)

      const dirty = text !== savedText
      const chars = text.trim().length
      const over = chars > maxChars
      const effectiveSaved = savedText.length > 0

      // Refresh the small active dot when the slot moves to another session.
      React.useEffect(() => {
        sequence.current += 1
        setOpen(false); setConfigured(false); setLoading(false); setLoadError(''); setSaving(false)
        setText(''); setSavedText(''); setMessage(null)
        let current = true
        if (!sid) return undefined
        promptCallApi('read', { sessionId: sid }).then((value) => {
          if (!current) return
          setMaxChars(value.maxChars || 100000)
          setConfigured(value.text.length > 0)
        }).catch(() => {})
        return () => { current = false }
      }, [sid])

      async function loadEditor() {
        const seq = ++sequence.current
        setOpen(true); setLoading(true); setLoadError(''); setMessage(null)
        try {
          const value = await promptCallApi('read', { sessionId: sid })
          if (seq !== sequence.current) return
          setMaxChars(value.maxChars || 100000)
          setText(value.text); setSavedText(value.text); setConfigured(value.text.length > 0)
          setLoading(false)
        } catch (error) {
          if (seq !== sequence.current) return
          setLoading(false); setLoadError(error.message || '读取失败，请重试。')
        }
      }

      function closeEditor(force) {
        if (saving) return
        if (!force && dirty) {
          setMessage({ kind: 'error', text: '有尚未保存的修改，请先保存，或点击“放弃修改”。' })
          return
        }
        sequence.current += 1
        setOpen(false); setLoading(false); setLoadError(''); setMessage(null)
      }

      async function save() {
        if (saving || loading || !dirty || over) return
        setSaving(true); setMessage(null)
        const seq = sequence.current
        try {
          const value = await promptCallApi('save', { sessionId: sid, text })
          if (seq !== sequence.current) return
          setMaxChars(value.maxChars || maxChars)
          setText(value.text); setSavedText(value.text); setConfigured(value.text.length > 0)
          setMessage({ kind: 'success', text: value.text.length > 0 ? '已保存。此会话的下一条回复将使用新的提示词。' : '已清空并停用提示词。此会话恢复原有行为。' })
        } catch (error) {
          if (seq !== sequence.current) return
          setMessage({ kind: 'error', text: error.message || '保存失败，修改仍保留在输入框中，请重试。' })
        } finally {
          if (seq === sequence.current) setSaving(false)
        }
      }

      React.useEffect(() => {
        if (!open) return undefined
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => { document.body.style.overflow = previousOverflow }
      }, [open])

      React.useEffect(() => {
        if (open && !loading && !loadError) textareaRef.current?.focus()
      }, [open, loading, loadError])

      React.useEffect(() => {
        if (!open && wasOpen.current) triggerRef.current?.focus()
        wasOpen.current = open
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape') { event.preventDefault(); closeEditor(false) }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      })

      function triggerKeyDown(event) {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); save() }
      }

      let content
      if (loading) {
        content = h('div', { className: 'dsh-sp-loading' }, h('span', { className: 'dsh-sp-spinner', 'aria-hidden': true }), '正在读取当前会话的提示词…')
      } else if (loadError) {
        content = h('div', { className: 'dsh-sp-load-error', role: 'alert' },
          h('div', null, loadError),
          h('button', { type: 'button', className: 'dsh-sp-btn', onClick: loadEditor }, '重试'))
      } else {
        content = h(React.Fragment, null,
          h('div', { className: 'dsh-sp-editor-wrap' },
            h('textarea', {
              ref: textareaRef, className: 'dsh-sp-textarea', value: text, disabled: saving,
              spellCheck: false, 'aria-label': '当前会话提示词', 'aria-describedby': 'dsh-sp-count dsh-sp-message',
              placeholder: '在这里写下只针对当前会话的提示词，例如：\n\n- 回答先给结论，再给必要的依据。\n- 语气简洁、直接，使用简体中文。\n- 始终按我指定的格式输出。',
              onChange: (event) => { setText(event.target.value); if (message) setMessage(null) },
            })),
          h('div', { className: 'dsh-sp-meta' },
            h('span', { id: 'dsh-sp-count', className: 'dsh-sp-count', 'data-over': String(over) }, chars.toLocaleString('en-US') + ' / ' + maxChars.toLocaleString('en-US') + ' 字符'),
            h('span', null, effectiveSaved ? '当前会话已配置' : '当前会话尚未配置')),
          h('div', { id: 'dsh-sp-message', className: 'dsh-sp-message', 'data-kind': message?.kind || 'hint', role: message?.kind === 'error' ? 'alert' : 'status', 'aria-live': 'polite' },
            message?.text || (over ? '内容超过长度上限，请精简后再保存。' : dirty ? '有尚未保存的修改。' : '纯文本保存；原始换行和字符会保留。')))
      }

      const dialog = open ? ReactDOM.createPortal(
        h('div', {
          className: 'dsh-sp-backdrop', onMouseDown: (event) => { if (event.target === event.currentTarget) closeEditor(false) },
        }, h('div', { className: 'dsh-sp-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dsh-sp-title', 'aria-busy': saving || loading },
          h('div', { className: 'dsh-sp-head' },
            h('div', { className: 'dsh-sp-heading' },
              h('h2', { id: 'dsh-sp-title', className: 'dsh-sp-title' }, '当前会话提示词'),
              h('p', { className: 'dsh-sp-subtitle' }, '只作用于当前会话；其他会话和子代理各自独立，不会继承。')),
            h('button', { type: 'button', className: 'dsh-sp-close', 'aria-label': '关闭', title: '关闭', disabled: saving, onClick: () => closeEditor(false) }, h(PromptCloseIcon))),
          h('div', { className: 'dsh-sp-body' }, content),
          !loading && !loadError ? h('div', { className: 'dsh-sp-foot' },
            h('button', { type: 'button', className: 'dsh-sp-btn dsh-sp-btn-danger', disabled: saving || text.length === 0, onClick: () => { setText(''); setMessage(null); textareaRef.current?.focus() } }, '清空输入'),
            h('span', { className: 'dsh-sp-footer-note' }, '保存后从此会话的下一条回复开始生效。'),
            h('button', { type: 'button', className: 'dsh-sp-btn dsh-sp-btn-quiet', disabled: saving, onClick: () => closeEditor(true) }, dirty ? '放弃修改' : '关闭'),
            h('button', { type: 'button', className: 'dsh-sp-btn dsh-sp-btn-primary', disabled: saving || loading || !dirty || over, title: '保存（Ctrl + Enter）', onClick: save }, saving ? '保存中…' : '保存')) : null
        )), document.body) : null

      return h(React.Fragment, null,
        h('button', {
          ref: triggerRef, type: 'button', className: 'dsh-sp-trigger', 'data-active': String(configured),
          'aria-label': configured ? '编辑当前会话提示词（已配置）' : '配置当前会话提示词', title: '配置当前会话提示词（仅当前会话）',
          'aria-haspopup': 'dialog', 'aria-expanded': open,
          onClick: () => { if (!open) loadEditor() },
          onKeyDown: triggerKeyDown,
        }, h(PromptIcon), h('span', null, '提示词'), configured ? h('span', { className: 'dsh-sp-trigger-dot', 'aria-hidden': true }) : null),
        dialog)
    }

    /** The composer entry obeys the plugin-wide 会话提示词 switch live. */
    function SessionPrompt(props) {
      const features = useFeatureState();
      return features.enableSessionPrompt ? h(PromptEditor, props) : null;
    }

    return {
      inject: ['slots', 'uiSession', 'uiSession.sessionStatus', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        api = {
          status: ctx.uiSession.sessionStatus,
          sessions: ctx.sessions.list,
          openSession: (id) => { ctx.uiWorkspace.openSession(id); },
          markRead: (id) => {
            try {
              const ready = ctx.uiSession.sessionStatus.readingReady;
              if (ready && typeof ready.getSnapshot === 'function' && ready.getSnapshot() === false) return;
              const result = ctx.uiSession.sessionStatus.mark(id, false);
              if (result && typeof result.catch === 'function') result.catch(() => {});
            } catch {
              // Reading marks are best effort; the row also clears when the view opens it.
            }
          },
        };
        // The same settings form scope the btw chunk uses; subscribe here so
        // the tray and Ctrl+Click read the live values without a reload.
        const bindFeatureSettings = (forms) => {
          try {
            const scope = forms && typeof forms.get === 'function' ? forms.get('better-experience') : null;
            if (!scope) return undefined;
            const project = () => {
              let value = {};
              try {
                const snap = scope.getSnapshot?.();
                if (snap?.status === 'ready' && snap.value && typeof snap.value === 'object') value = snap.value;
              } catch { value = {}; }
              updateFeatureState({
                enableTray: typeof value.enableTray === 'boolean' ? value.enableTray : true,
                enableProjectTint: typeof value.enableProjectTint === 'boolean' ? value.enableProjectTint : true,
                enableCtrlExplorer: typeof value.enableCtrlExplorer === 'boolean' ? value.enableCtrlExplorer : true,
                enableSessionPrompt: typeof value.enableSessionPrompt === 'boolean' ? value.enableSessionPrompt : true,
              });
            };
            let unsubscribe;
            try { unsubscribe = scope.subscribe?.(project); } catch { unsubscribe = undefined; }
            project();
            return () => {
              try { if (typeof unsubscribe === 'function') unsubscribe(); } catch { /* ignore */ }
              updateFeatureState({ enableTray: true, enableProjectTint: true, enableCtrlExplorer: true, enableSessionPrompt: true });
            };
          } catch {
            return undefined;
          }
        };
        let featureSettingsFiber = null;
        try {
          if (typeof ctx.inject === 'function') featureSettingsFiber = ctx.inject(['configForms'], (scope) => bindFeatureSettings(scope.configForms));
          else if (ctx.configForms) featureSettingsFiber = bindFeatureSettings(ctx.configForms);
        } catch { /* settings are optional; defaults stay on */ }
        ctx.effect(() => () => {
          try {
            const pending = typeof featureSettingsFiber?.dispose === 'function'
              ? featureSettingsFiber.dispose()
              : (typeof featureSettingsFiber === 'function' ? featureSettingsFiber() : undefined);
            if (pending && typeof pending.catch === 'function') pending.catch(() => {});
          } catch { /* ignore */ }
          featureSettingsFiber = null;
          updateFeatureState({ enableTray: true, enableProjectTint: true, enableCtrlExplorer: true, enableSessionPrompt: true });
        });
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'better-experience-finished',
          order: 30,
        }, FinishedTray));

        // Per-session prompt editor button at the right end of the composer.
        // Style is owned by this plugin instance and removed on unload.
        const stalePromptStyle = document.getElementById(PROMPT_STYLE_ID);
        if (stalePromptStyle) stalePromptStyle.remove();
        const promptStyle = document.createElement('style');
        promptStyle.id = PROMPT_STYLE_ID;
        promptStyle.textContent = PROMPT_CSS;
        document.head.appendChild(promptStyle);
        ctx.effect(() => () => promptStyle.remove());

        // Tint project (workspace) rows so they read as group headers rather
        // than session rows. The switch flips a root attribute live.
        const staleProjectTintStyle = document.getElementById(PROJECT_TINT_STYLE_ID);
        if (staleProjectTintStyle) staleProjectTintStyle.remove();
        const projectTintStyle = document.createElement('style');
        projectTintStyle.id = PROJECT_TINT_STYLE_ID;
        projectTintStyle.textContent = PROJECT_TINT_CSS;
        document.head.appendChild(projectTintStyle);
        featureListeners.add(applyProjectTint);
        applyProjectTint();
        ctx.effect(() => () => {
          featureListeners.delete(applyProjectTint);
          projectTintStyle.remove();
          if (document.documentElement) document.documentElement.removeAttribute(PROJECT_TINT_ATTR);
        });
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register(
          { name: 'conversation.input.right', id: 'better-experience-session-prompt', order: 4, label: () => '当前会话提示词' },
          SessionPrompt,
        ));

        // /btw side questions and temporary chat, integrated from iluluyu-dsh-btw.
        // The btw entry is shipped as a sibling chunk of this bundle and runs on
        // this same plugin context, so its cleanup follows this plugin's lifetime.
        if (typeof require === 'function' && typeof require.async === 'function') {
          Promise.resolve().then(() => require.async('./client.btw.js')).then((mod) => {
            const target = mod && typeof mod.apply === 'function' ? mod : (mod && mod.default);
            if (target && typeof target.apply === 'function') target.apply(ctx);
          }).catch((error) => {
            if (typeof console !== 'undefined' && console.error) console.error('[better-experience] /btw chunk failed to load', error);
          });
        }

        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          const onExplorerClick = (event) => {
            try { handleExplorerClick(event); } catch { /* never disturb the chat link itself */ }
          };
          const handleExplorerClick = (event) => {
            if (!featureState.enableCtrlExplorer) return;
            if (!event || !event.ctrlKey || event.altKey || event.shiftKey) return;
            if (typeof event.button === 'number' && event.button !== 0) return;
            const target = event.target;
            if (!target || typeof target.closest !== 'function') return;
            const button = target.closest('button');
            if (!button) return;
            const className = typeof button.className === 'string' ? button.className : '';
            if (!EXPLORER_LINK_CLASS.test(className)) return;
            const title = typeof button.getAttribute === 'function' ? button.getAttribute('title') : null;
            const path = resolveLocalPath(title);
            if (!path) return;
            const desktopFiles = findDesktopFiles(ctx);
            if (!desktopFiles) return;
            event.preventDefault();
            event.stopPropagation();
            if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
            const request = looksLikeDirectory(path) ? { path } : { path, action: 'reveal' };
            try {
              const pending = desktopFiles.open(request);
              if (pending && typeof pending.catch === 'function') pending.catch(() => {});
            } catch {
              // Explorer hand-off is best effort; the link keeps its normal preview action next time.
            }
          };
          window.addEventListener('click', onExplorerClick, true);
          ctx.effect(() => () => window.removeEventListener('click', onExplorerClick, true));
        }
      },
    };
  },
});
