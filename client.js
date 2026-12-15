/**
 * Client half of the turn-chime bundle.
 *
 * A small tray pinned to the top of the sidebar's workspace list. It lists the
 * main conversations whose latest turn finished (or failed) and are still
 * unread — the same "completion unread" state the sidebar rows show. Clicking
 * an entry opens that conversation in the main view and scrolls the sidebar to
 * its row; a completion the user is already looking at never shows up here.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-turn-chime',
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

    /** Main conversations whose latest finished turn is still unread, newest first. */
    function finishedItems(statuses, sessions) {
      const rows = sessions && sessions.byId ? sessions.byId : {};
      const out = [];
      if (!statuses) return out;
      for (const [id, status] of statuses) {
        if (!status || !status.completionUnread) continue;
        const row = rows[id];
        if (!row) continue;
        out.push({
          id,
          title: row.displayTitle || row.title || id,
          failed: status.completionFailed === true,
          updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
        });
      }
      out.sort((left, right) => right.updatedAt - left.updatedAt);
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
      const accent = item.failed
        ? 'var(--dsw-alias-state-error-primary, #d9534f)'
        : 'var(--dsw-alias-state-success-primary, #3fae6a)';
      return h('div', {
        role: 'button',
        tabIndex: 0,
        title: item.failed ? `${item.title} — 执行失败` : `${item.title} — 已完成`,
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
        }, item.failed ? '失败' : '完成'),
        h('button', {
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

      const items = useMemo(() => finishedItems(statuses, sessions), [statuses, sessions]);

      const box = useAnchorBox(items.length > 0);
      if (items.length === 0 || box === null) return null;

      const open = (id) => {
        api.openSession(id);
        revealRow(id);
      };

      const dismissAll = () => { for (const item of items) api.markRead(item.id); };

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
          }, items.length > 1 ? `已完成 ${items.length}` : '已完成'),
          h('button', {
            type: 'button',
            title: '全部标记为已读',
            onClick: dismissAll,
            style: {
              flex: '0 0 auto', border: 'none', background: 'transparent', padding: '2px 4px',
              borderRadius: 6, cursor: 'pointer', fontSize: 11,
              color: 'var(--dsw-alias-label-tertiary, #8c8c8c)',
            },
          }, '全部已读'),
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
        'data-turn-chime-tray': '',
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

    /** Round count badge for the conversation header's right-hand utilities. */
    function FinishedBadge() {
      const statuses = useSnapshot(api.status);
      const sessions = useSnapshot(api.sessions);
      const items = useMemo(() => finishedItems(statuses, sessions), [statuses, sessions]);
      if (items.length === 0) return null;

      const failed = items.filter(item => item.failed).length;
      const label = failed > 0
        ? `${items.length} 个对话已结束（${failed} 个失败）`
        : `${items.length} 个对话已完成`;
      const accent = failed === items.length
        ? 'var(--dsw-alias-state-error-primary, #d9534f)'
        : 'var(--dsw-alias-state-success-primary, #3fae6a)';
      const text = items.length > 99 ? '99+' : String(items.length);

      return h('button', {
        type: 'button',
        'data-turn-chime-badge': '',
        title: `${label} — 点击打开最新的一个`,
        'aria-label': label,
        onClick: () => {
          const first = items[0];
          if (!first) return;
          api.openSession(first.id);
          revealRow(first.id);
        },
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: 22,
          height: 22,
          padding: '0 6px',
          boxSizing: 'border-box',
          border: 'none',
          borderRadius: 999,
          cursor: 'pointer',
          background: accent,
          color: '#fff',
          fontSize: 12,
          fontWeight: 600,
          lineHeight: '18px',
          fontVariantNumeric: 'tabular-nums',
        },
      }, text);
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
          id: 'turn-chime-finished',
          order: 30,
        }, FinishedTray));
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'turn-chime-badge',
          order: 100,
        }, FinishedBadge));
      },
    };
  },
});
