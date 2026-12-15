# dsh-plugin-turn-chime

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) plugin that plays a short chime when a **main conversation turn ends** — normally or with an execution error — and pins those finished conversations to the top of the sidebar's workspace list until you look at them.

中文说明见下文 [中文](#中文)。

## English

- **Chime** — when a conversation turn ends with `completed` or `error`, the plugin plays a bundled 0.55 s chime (`chime.wav`) once. Cancelled, blocked, or interrupted turns stay silent; so do subagent, forked, and delegated sessions.
- **Finished tray** — the client half registers one overlay in the `shell.overlay` slot: a tray anchored to the top of the sidebar's workspace list area. It lists the main conversations whose latest completed turn is still unread (the same shared status the sidebar row badge uses — a conversation you are looking at never appears), newest first, with 完成 / 失败 state dots. Clicking an entry opens the conversation in the main view and scrolls the sidebar to its row; opening the row clears the unread state and the entry leaves. `全部已读` and the per-entry `×` mark read without opening.
- **Header badge** — the client half also registers a round count badge in the `conversation.session.header.utilities` slot, i.e. the right-hand side of a conversation header. It shows how many finished conversations are still unread (`99+` beyond 99); the badge is red only when every one of them failed. Clicking it opens the newest one; the badge disappears once nothing is unread.
- **Windows only** — playback starts a hidden Windows PowerShell that plays the WAV with `System.Media.SoundPlayer`. On other platforms the plugin loads but stays inert. If `chime.wav` is missing it falls back to the stock `Windows Notify.wav`, then to `SystemSounds.Asterisk`.
- **No dependencies, no build step** — `package.json` declares `dsh.bundle` (a `cordis.patch.yml` that mounts the plugin) and `dsh.client` for the web bundle; the host half is `index.js` and the client half is `client.js` (plain `window.__ModuleLoader__.load` with React taken from the page's module table).
- **How it listens** — `ctx.on('session/event', …)`: it reacts to `turn/end` events whose reason is `completed` or `error`, and ignores sessions that are subagents, forked (`parentSession`) or delegated (`delegationDepth > 0`).
- **Diagnostics** — each load, event and playback appends a line to `%TEMP%\dsh-turn-chime.log`.
- **Turning it off** — disable *Turn chime* in the plugin manager.

### Install

- **From the plugin market** (dsh-market): **Plugins → Plugin Market**, search `turn chime`, then install.
- **From GitHub**:

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-turn-chime
  ```

Then restart the host (or reload the profile) so the bundle is mounted.

### Changelog

- **1.2.0** — new unread-count badge in the conversation header's right-hand utilities (click to open the newest finished conversation).
- **1.1.0** — chime now also fires when a turn ends with an execution error; new client half adds the finished-conversation tray at the top of the sidebar workspace list (click to open + scroll to the row, mark read).
- **1.0.0** — first public release.

### License

MIT — see [LICENSE](LICENSE).

## 中文

- **提示音**：主对话回合以 `completed` 或 `error` 结束时，播放一声 0.55 秒的提示音（随包附带的 `chime.wav`）。被取消、被阻断或中断的回合不响；子代理、分叉（`parentSession`）和委派（`delegationDepth > 0`）的会话也不响。
- **已完成托盘**：客户端半边在 `shell.overlay` 槽位注册一个覆盖层，贴在侧边栏工作区列表区域的顶端。它列出「最新完成的回合还没看过」的主会话（用的就是侧边栏行上未读标记的同一份共享状态，正在看的会话不会出现），按更新时间从新到旧排列，带 完成 / 失败 状态点。点一下条目会在主视图打开该会话，并把侧边栏滚动定位到它那一行；打开后未读状态清掉，条目自动离开列表。`全部已读` 和条目上的 `×` 可以直接标记已读而不打开。
- **头部徽标**：客户端半边还会往 `conversation.session.header.utilities` 槽位（会话标题栏右侧那一排按钮）里放一个圆形数量徽标，显示「已完成但还没看过」的对话数量（超过 99 显示 `99+`），只有全部失败时才变红。点它打开最新那一个；全部读完后徽标消失。
- **仅 Windows**：播放时启动一个隐藏的 Windows PowerShell，用 `System.Media.SoundPlayer` 播放 WAV。其他平台上插件能装但不发声。`chime.wav` 缺失时回退到系统自带的 `Windows Notify.wav`，再回退到 `SystemSounds.Asterisk`。
- **零依赖、无构建步骤**：`package.json` 里用 `dsh.bundle` 指向 `cordis.patch.yml` 挂载插件，用 `dsh.client` 声明网页端半包；宿主半边是 `index.js`，客户端半边是 `client.js`（直接用 `window.__ModuleLoader__.load` 注册，React 从页面的模块表里取）。
- **工作方式**：宿主半边订阅 `ctx.on('session/event', …)`，只响应 `turn/end` 且 reason 为 `completed` 或 `error` 的事件。
- **诊断日志**：每次加载、事件和播放都会往 `%TEMP%\dsh-turn-chime.log` 追加一行。
- **关闭方式**：在插件管理里停用「任务完成提示音」即可。

### 安装

- **插件市场（dsh-market）**：打开 **Plugins → Plugin Market**，搜索 `turn chime`，一键安装。
- **从 GitHub 安装**：

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-turn-chime
  ```

装完后重启宿主（或重载 profile）让 bundle 挂载。

### 更新记录

- **1.2.0** — 新增会话头部右侧的未读数量徽标（点击打开最新的已完成对话）。
- **1.1.0** — 回合出错结束时也会响；新增客户端半边：侧边栏工作区列表顶端的「已完成」托盘（点击打开并滚动定位到该行、可标记已读）。
- **1.0.0** — 首次公开发布。

### 许可

MIT，见 [LICENSE](LICENSE)。
