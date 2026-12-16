# dsh-plugin-better-conversation-experience

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) plugin that plays a short chime when a **main conversation turn ends** — normally or with an execution error — or when **an agent is waiting for your answer** (an approval prompt or an `ask_user_question` call), pins those conversations to the top of the sidebar's workspace list until you deal with them, and shows the unread count on the DeepSeek Harness taskbar button.

中文说明见下方 [中文](#中文)。

## English

- **Chime** — when a conversation turn ends with `completed` or `error`, or when an agent starts waiting for you (`approval/asked`, or an `ask_user_question` tool call), the plugin plays a bundled 0.55 s chime (`chime.wav`) once. Cancelled, blocked, or interrupted turns stay silent; so do subagent, side and delegated sessions.
- **Attention tray** — the client half registers one overlay in the `shell.overlay` slot: a tray anchored to the top of the sidebar's workspace list area. Conversations waiting for your answer come first (amber 待回答 dot), then the main conversations whose latest completed turn is still unread (the same shared status the sidebar row badge uses — a conversation you are looking at never appears), newest first, with 完成 / 失败 state dots. Subagent and side sessions are never listed (they are not sidebar rows either). Clicking an entry opens the conversation in the main view and scrolls the sidebar to its row; opening the row clears the unread state and the entry leaves. `全部已读` and the per-entry `×` mark read without opening (a waiting entry has no `×` — answering it clears the entry).
- **Taskbar badge** — the host half mirrors the number of conversations that need you onto the DeepSeek Harness taskbar button with an `ITaskbarList3` overlay icon (no UI dependency): a red circle with the count, `9+` beyond 9. Conversations waiting for your answer (an open approval prompt or `ask_user_question`, tracked from the same `session/event` stream that rings the chime) count too, so the badge also lights up while a turn is still running but blocked on you; the tooltip says how many are waiting. It re-checks once a second from the host's session status records and clears the overlay once nothing is unread or waiting.
- **Windows only** — playback starts a hidden Windows PowerShell that plays the WAV with `System.Media.SoundPlayer`, and the taskbar badge uses the Windows shell's taskbar API. On other platforms the plugin loads but stays inert. If `chime.wav` is missing it falls back to the stock `Windows Notify.wav`, then to `SystemSounds.Asterisk`.
- **No dependencies, no build step** — `package.json` declares `dsh.bundle` (a `cordis.patch.yml` that mounts the plugin) and `dsh.client` for the web bundle; the host half is `index.js` and the client half is `client.js` (plain `window.__ModuleLoader__.load` with React taken from the page's module table).
- **How it listens** — `ctx.on('session/event', …)`: it reacts to `turn/end` events whose reason is `completed` or `error`, to `approval/asked` (until the matching `approval/decided`), and to `tool/call` events naming `ask_user_question` (until the matching `tool/result` or the end of the turn); it ignores sessions that are subagents or side sessions (`origin`) or delegated (`delegationDepth > 0`).
- **Diagnostics** — each load, event, playback and badge update appends a line to `%TEMP%\dsh-better-conversation-experience.log`.
- **Turning it off** — disable *Better Conversation Experience* in the plugin manager.

### Install

- **From the plugin market** (dsh-market): **Plugins → Plugin Market**, search `better conversation experience`, then install.
- **From GitHub**:

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-better-conversation-experience
  ```

Then restart the host (or reload the profile) so the bundle is mounted.

### Changelog

- **2.0.0** — renamed from `dsh-plugin-turn-chime` to `dsh-plugin-better-conversation-experience` (display name *Better Conversation Experience* / 「更好的对话体验」). The plugin id is now `better-conversation-experience`, the diagnostics log is `%TEMP%\dsh-better-conversation-experience.log`. The web bundle's module id is now the package name (`dsh-plugin-better-conversation-experience`; it used to be the local `@local/turn-chime` id), so the sidebar tray loads for installs from the plugin market, not only for the local link.
- **1.5.1** — the taskbar badge no longer counts subagent/side sessions (for example Mnemon review runs) that the sidebar does not show; the count matches the tray.
- **1.5.0** — the taskbar badge now also counts conversations waiting for your answer (an open approval prompt or `ask_user_question`), not only unread finished ones; the badge tooltip says how many are waiting.
- **1.4.1** — the tray no longer lists subagent/side sessions (such as Mnemon review runs); only sidebar conversations appear.
- **1.4.0** — conversations waiting for an answer (an approval prompt or an `ask_user_question` tool call) now ring the chime and are pinned at the top of the tray, above the finished ones.
- **1.3.0** — the unread count moved from the conversation header to the Windows taskbar button (overlay icon on the DeepSeek Harness taskbar entry, managed by the host half); the header badge was removed.
- **1.2.0** — new unread-count badge in the conversation header's right-hand utilities (click to open the newest finished conversation).
- **1.1.0** — chime now also fires when a turn ends with an execution error; new client half adds the finished-conversation tray at the top of the sidebar workspace list (click to open + scroll to the row, mark read).
- **1.0.0** — first public release.

### License

MIT — see [LICENSE](LICENSE).

## 中文

- **提示音**：主对话回合以 `completed` 或 `error` 结束，或代理开始等你回答（`approval/asked`，或 `ask_user_question` 工具调用）时，播放一声 0.55 秒的提示音（随包附带的 `chime.wav`）。被取消、被阻断或中断的回合不响；子代理（`origin`）、旁支会话和委派（`delegationDepth > 0`）的会话也不响。
- **关注托盘**：客户端半在 `shell.overlay` 槽位注册一个覆盖层，贴在侧边栏工作区列表区域的顶端。正在等你回答的会话排在最前（琥珀色 待回答 圆点），然后是「最新完成的回合还没看过」的主对话（用的就是侧边栏行上未读标记的同一份共享状态，正在看的会话不会出现），按更新时间从新到旧排列，带 完成 / 失败 状态点。子代理和旁支会话不会进托盘（它们本来也不是侧边栏里的行）。点一下条目会在主视图打开该会话，并把侧边栏滚动定位到它那一行；打开后未读状态清掉，条目自动离开列表。`全部已读` 和条目上的 `×` 可以直接标记已读而不打开（待回答的条目没有 `×`，回答后自动消失）。
- **任务栏徽标**：宿主半把「需要你处理的对话数」投到 Windows 任务栏的 DeepSeek Harness 按钮上（`ITaskbarList3` 覆盖图标，不依赖界面）：红色圆底加数字，超过 9 显示 `9+`。等你回答的对话（审批提示或 `ask_user_question` 还开着，和响铃用同一路 `session/event` 事件追踪）和未读的已完成对话都算在内，所以回合还在跑但卡在等你回答时徽标也会亮起；鼠标悬停的提示文字会说明有几个在等你回答。宿主每秒重查一次会话状态记录，全部读完、没有待回答后自动清除覆盖图标。
- **仅 Windows**：播放时启动一个隐藏的 Windows PowerShell，用 `System.Media.SoundPlayer` 播放 WAV；任务栏徽标用 Windows 任务栏接口。其他平台上插件能装但不发声。`chime.wav` 缺失时回退到系统自带的 `Windows Notify.wav`，再回退到 `SystemSounds.Asterisk`。
- **零依赖、无构建步骤**：`package.json` 里用 `dsh.bundle` 指向 `cordis.patch.yml` 挂载插件，用 `dsh.client` 声明网页端半包；宿主半是 `index.js`，客户端半是 `client.js`（直接用 `window.__ModuleLoader__.load` 注册，React 从页面的模块表里取）。
- **工作方式**：宿主半边订阅 `ctx.on('session/event', …)`，响应 `turn/end` 里 reason 为 `completed` 或 `error` 的事件、`approval/asked`（到对应的 `approval/decided` 为止），以及 `name` 为 `ask_user_question` 的 `tool/call` 事件（到对应的 `tool/result` 或回合结束为止）；并跳过 `origin` 为 `subagent` / `side` 以及 `delegationDepth > 0` 的会话。
- **诊断日志**：每次加载、事件、播放和徽标更新都会往 `%TEMP%\dsh-better-conversation-experience.log` 追加一行。
- **关闭方式**：在插件管理里停用「更好的对话体验」即可。

### 安装

- **插件市场（dsh-market）**：打开 **Plugins → Plugin Market**，搜索 `better conversation experience`，一键安装。
- **从 GitHub 安装**：

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-better-conversation-experience
  ```

装完后重启宿主（或重载 profile）让 bundle 挂载。

### 更新记录

- **2.0.0** — 从 `dsh-plugin-turn-chime` 更名为 `dsh-plugin-better-conversation-experience`（显示名「更好的对话体验」/ *Better Conversation Experience*）；插件 id 改为 `better-conversation-experience`，诊断日志改为 `%TEMP%\dsh-better-conversation-experience.log`。同时修了客户端半的模块 id：之前仍是本地的 `@local/turn-chime`，现在改为包名 `dsh-plugin-better-conversation-experience`，所以从插件市场装的人侧边栏托盘也能正常加载。
- **1.5.1** — 任务栏徽标不再把侧边栏看不到的子代理 / 旁支会话（比如 Mnemon 的 review 运行）算进去，数量与托盘一致。
- **1.5.0** — 任务栏徽标把「等你回答」的对话也算进去（审批提示或 `ask_user_question` 还开着），不再只算未读的完成对话；徽标提示文字会写明有几个在等你回答。
- **1.4.1** — 托盘不再列出子代理 / 旁支会话（比如 Mnemon 的 review 运行），只显示侧边栏里的对话。
- **1.4.0** — 等你回答的会话（审批提示或 `ask_user_question` 工具调用）也会响提示音，并置顶在托盘最上方（在已完成条目之上）。
- **1.3.0** — 未读数量从会话头部移到 Windows 任务栏按钮上（宿主半用覆盖图标实现），移除了头部徽标。
- **1.2.0** — 新增会话头部右侧的未读数量徽标（点击打开最新的已完成对话）。
- **1.1.0** — 回合出错结束时也会响；新增客户端半包：侧边栏工作区列表顶端的「已完成」托盘（点击打开并滚动定位到该行、可标记已读）。
- **1.0.0** — 首次公开发布。

### 许可

MIT，见 [LICENSE](LICENSE)。
