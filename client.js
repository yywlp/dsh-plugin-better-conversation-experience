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

    function sameBox(left, right) {
      return left !== null && right !== null
        && left.left === right.left && left.top === right.top
        && left.width === right.width && left.height === right.height;
    }

    /** Viewport box of the sidebar list area, or null when the list is not showing. */
    function useAnchorBox(active) {
      const [box, setBox] = useState(null);
      useEffect(() => {
        if (!active) { setBox(null); return undefined; }
        const measure = () => {
          const el = document.querySelector('[data-sidebar-list-area]');
          if (!el) { setBox(null); return; }
          const rect = el.getBoundingClientRect();
          const visible = rect.width >= 140 && rect.height >= 80 && rect.right > 0 && rect.bottom > 0;
          const next = visible ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : null;
          setBox(prev => (sameBox(prev, next) ? prev : next));
        };
        measure();
        const timer = window.setInterval(measure, 400);
        window.addEventListener('resize', measure);
        return () => {
          window.clearInterval(timer);
          window.removeEventListener('resize', measure);
        };
      }, [active]);
      return box;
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
      const statuses = useSnapshot(api.status);
      const sessions = useSnapshot(api.sessions);

      const items = useMemo(() => attentionItems(statuses, sessions), [statuses, sessions]);

      const box = useAnchorBox(items.length > 0);
      if (items.length === 0 || box === null) return null;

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

      return h('div', {
        'data-better-experience-tray': '',
        style: {
          position: 'fixed',
          left: box.left + 8,
          top: box.top + 2,
          width: Math.max(150, box.width - 16),
          maxHeight: Math.max(120, Math.min(340, box.height - 8)),
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          padding: 5,
          overflowY: 'auto',
          zIndex: 15,
          borderRadius: 12,
          border: '1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.30))',
          background: 'var(--dsw-alias-bg-layer-2, #2a2a2a)',
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.28)',
          color: 'var(--dsw-alias-label-primary, #e9e9e9)',
          pointerEvents: 'auto',
        },
      }, children);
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
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'better-experience-finished',
          order: 30,
        }, FinishedTray));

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
