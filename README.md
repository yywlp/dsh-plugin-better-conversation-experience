# dsh-plugin-better-experience

中文描述在前，英文描述在后面。

## 简介

在会话 **完成**、**失败** 或 **需要人工回答问题** 时发出提示音，并在任务栏的 DeepSeek Harness 图标右上角用红色数字显示需要处理的会话数量（类似 Codex）。左侧会话栏的「侧边完成会话置顶」区同时列出这些会话，点击即可打开并滚动定位；按住 Ctrl 点击聊天里的本地文件/文件夹链接会在 Windows 资源管理器中打开；`/btw` 用来侧问或临时聊天；输入框旁的「提示词」按钮可以为当前会话单独写一段提示词（集成自 `@local/dsh-session-prompt` v1.2.1），保存后下一条回复生效，其他会话和子代理互不影响。侧边栏里的项目（工作区）行用中性灰淡底、左侧灰色强调条和同色图标，与普通会话行一眼区分。每个功能都能在设置卡顶部的「功能开关」里单独开关。

- **提示音**：主对话回合以 `completed` 或 `error` 结束，或代理开始等你回答（`approval/asked`，或 `ask_user_question` 工具调用）时，播放一声 0.55 秒的提示音（随包附带的 `chime.wav`）。被取消、被阻断或中断的回合不响；子代理（`origin`）、旁支会话和委派（`delegationDepth > 0`）的会话也不响。
- **侧边完成会话置顶**：客户端半在 `shell.overlay` 槽位注册一个覆盖层，贴在侧边栏工作区列表区域的顶端。正在等你回答的会话排在最前（琥珀色 待回答 圆点），然后是「最新完成的回合还没看过」的主对话（用的就是侧边栏行上未读标记的同一份共享状态，正在看的会话不会出现），按更新时间从新到旧排列，带 完成 / 失败 状态点。子代理和旁支会话不会出现在这里（它们本来也不是侧边栏里的行）。点一下条目会在主视图打开该会话，并把侧边栏滚动定位到它那一行；打开后未读状态清掉，条目自动离开列表。`全部已读` 和条目上的 `×` 可以直接标记已读而不打开（待回答的条目没有 `×`，回答后自动消失）。
- **项目行着色**：侧边栏工作区列表里的每个项目（工作区）标题行带中性灰（取自 DSH 主题的三级文字灰）的淡色圆角底、左侧 3px 灰色强调竖条、同色文件夹/展开图标和略粗的标题，与下面普通会话行一眼区分；鼠标悬停时底色加深。灰色不带状态色相，不会被误读为运行中、已完成或错误提示。它只加样式，不改变点击、展开、拖拽或右键菜单；深色、浅色主题都会跟随主题灰自动适配。把设置里的 `enableProjectTint` 关掉即可立即恢复普通样式。
- **任务栏徽标**：桌面主进程把「需要你处理的对话数」画到 DeepSeek Harness 任务栏按钮的右上角（Electron 原生覆盖图标，红圆白字，超过 9 显示 `9+`）。插件宿主每秒统计等你回答的对话（审批提示或 `ask_user_question`，和响铃用同一路 `session/event` 事件追踪）与未读的已完成对话，通过临时心跳文件同步给主进程；鼠标悬停会说明有几个在等你回答。数字角标在 Windows 的宽标题按钮与紧凑方形图标上都生效，插件只绘制角标，不修改任务栏按钮样式或布局设置。全部读完、没有待回答或关闭「任务栏徽标」后自动清除。
- **Ctrl+单击打开资源管理器**：在聊天里按住 Ctrl 单击本地文件或文件夹链接（Markdown 的 `file://` 链接与行内文件提及），不再打开右侧预览，而是通过宿主的 `desktopFiles` Remote 交给 Windows 资源管理器：文件夹链接直接打开该文件夹，文件链接打开所在文件夹并选中该文件。普通单击仍走原来的右侧预览。链接本身不带类型信息，最后一段名称没有扩展名时按文件夹处理；相对路径不拦截。
- **/btw 侧问与临时聊天**：集成自 `iluluyu-dsh-btw` v0.1.3 的完整功能——在输入框用 `/btw` 问一个不打断主对话的问题（输入框上方的提问面板、右侧栏或浮动小窗 / 全屏；上下文可选无 / 最近 / 按需 / 全部，按需检索带引用，并可用只读工具 `btw_read_context` 补读相邻消息），临时聊天则开一个独占会话，退出后清理临时记录。相关设置在插件管理里本插件的配置里单独成组。
- **会话提示词**：集成自 `@local/dsh-session-prompt` v1.2.1 的独立提示词插件——输入框最右侧新增「提示词」按钮，点开后在弹出对话框里给**当前会话**单独写一段提示词，不影响其他会话和子代理。每个活动 Agent 有自己的作用域系统提示词段（`local:session-fixed-prompt:<sessionId>`，order 450），内容从 `%DSH_HOME%\session-prompts\<sessionId>.md`（默认 `~/.dsh-0.3/session-prompts`）读取；保存后从此会话的下一条回复开始生效，清空即撤回，关闭 `enableSessionPrompt` 只会停止注入、不会删除已保存的提示词文件。编辑器保留原版纯文本体验：最多 100,000 字符、Ctrl+Enter 保存、未保存修改保护、读取失败可重试。
- **功能开关**：设置卡顶部新增「功能开关」分组，包含六个实时开关：提示音（`enableChime`）、侧边完成会话置顶（`enableTray`）、项目行着色（`enableProjectTint`）、任务栏徽标（`enableBadge`）、Ctrl+点击打开资源管理器（`enableCtrlExplorer`）、会话提示词（`enableSessionPrompt`）。全部默认开启；关闭某一项后，置顶区会隐藏、项目行恢复普通样式、任务栏徽标会清除、提示音不再响、Ctrl+点击会恢复为普通点击、提示词按钮会隐藏且不再注入当前会话提示词（已保存内容保留）。修改实时生效，不需要重启；`/btw` 与临时聊天的入口开关仍在下面的分组里。
- **仅 Windows**：提示音启动一个隐藏的 Windows PowerShell，用 `System.Media.SoundPlayer` 播放 WAV；任务栏徽标由桌面主进程使用原生窗口覆盖图标绘制。其他平台上插件能装但不发声。`chime.wav` 缺失时回退到系统自带的 `Windows Notify.wav`，再回退到 `SystemSounds.Asterisk`。
- **零依赖、无构建步骤**：`package.json` 里用 `dsh.bundle` 指向 `cordis.patch.yml` 挂载插件，用 `dsh.client` 声明网页端半包；宿主半是 `index.js`，客户端半是 `client.js`（直接用 `window.__ModuleLoader__.load` 注册，React 从页面的模块表里取）。
- **工作方式**：宿主半边订阅 `ctx.on('session/event', …)`，响应 `turn/end` 里 reason 为 `completed` 或 `error` 的事件、`approval/asked`（到对应的 `approval/decided` 为止），以及 `name` 为 `ask_user_question` 的 `tool/call` 事件（到对应的 `tool/result` 或回合结束为止）；并跳过 `origin` 为 `subagent` / `side` 以及 `delegationDepth > 0` 的会话。
- **诊断日志**：每次加载、事件、播放和徽标更新都会往 `%TEMP%\dsh-better-experience.log` 追加一行。
- **关闭方式**：在插件管理里停用「更好的体验」即可。

### 安装

- **插件市场（dsh-market）**：打开 **Plugins → Plugin Market**，搜索 `better experience`，一键安装。
- **从 GitHub 安装**：

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-better-experience
  ```

装完后重启宿主（或重载 profile）让 bundle 挂载。

> **Windows 桌面数字角标的宿主前提（3.3.2）**：本插件只负责统计会话并发布计数心跳；要在 Windows 桌面应用的宽标题或紧凑任务栏按钮上真正显示原生角标，还需要给 DeepSeek Harness Desktop 的 Electron 主进程安装随仓库提供的原生桥接补丁。安装步骤、适用的宿主版本和回滚方法见 [desktop/README.md](desktop/README.md)。只安装插件、没有应用宿主补丁时，桌面端不会显示数字角标。

### 更新记录

- **3.3.2** — 修复 Windows 宽标题任务栏按钮不显示数字角标：旧实现由独立的 PowerShell 进程跨进程调用覆盖图标，调用虽成功但系统不呈现；现在由插件宿主发布计数心跳，桌面主进程用 Electron `BrowserWindow.setOverlayIcon` 在窗口所属进程内绘制。宽标题与紧凑图标均可显示，保留原来的「任务栏徽标」开关，不修改任务栏布局。
- **3.3.1** — 「项目行着色」由亮蓝色改为中性灰：改用 DSH 主题的三级文字灰（`--dsw-alias-label-tertiary`），并降低底色、描边和悬停色的浓度，避免被误读为运行中或已完成等状态提示。仍随深浅主题自动适配，无需重新开关功能。
- **3.3.0** — 侧边栏新增「项目行着色」：项目（工作区）标题行带主题蓝淡色圆角底、左侧强调条和同色图标，标题略加粗，与普通会话行区分；悬停时底色加深，深色/浅色主题自适应。「功能开关」新增第六个开关「项目行着色」（`enableProjectTint`，默认开启），关闭后立即移除着色，其余功能与交互不变。
- **3.2.0** — 并入原独立的 `@local/dsh-session-prompt` v1.2.1 插件：输入框旁的「提示词」按钮和弹窗现在在本插件的 `client.js` 中；宿主逻辑（每个 Agent 的系统提示词段 `local:session-fixed-prompt:<sessionId>`、`session-prompts/<sessionId>.md` 存储、`/api/session-prompt/read|save` 路由）移入 `session-prompt.js`；「功能开关」新增第五个开关「会话提示词」（`enableSessionPrompt`，默认开启）。原有提示词文件继续沿用相同路径和段落名，不再需要单独安装该插件。
- **3.1.0** — 设置卡新增「功能开关」分组：提示音、侧边完成会话置顶、任务栏徽标、Ctrl+点击打开资源管理器，四个开关默认开启、实时生效，无需重启。原「侧边栏关注托盘」/ *Attention tray* 统一更名为「侧边完成会话置顶」/ *Sidebar completed-conversation pinning*。

- **3.0.6** — `/btw` 输入过程中不再提前抢占或打开侧问面板，只有按 Enter 提交完整命令后才创建右侧栏会话。

- **3.0.5** — `/btw` 侧问入口默认改为右侧栏布局，行为接近 Antigravity，不再默认弹出浮动气泡。

- **3.0.4** — 修复 `/btw` 图片发送对象缺少 `type: "image"`，导致宿主报“图片附件格式不受支持”的问题。

- **3.0.3** — `/btw` 侧问面板新增“图片”文件选择和拖放入口，支持多张 PNG/JPEG/WebP/GIF；原有剪贴板粘贴、缩略图预览、逐张移除与发送链路保持不变。

- **3.0.2** — 「已完成 / 待回答」置顶区改为侧边栏工作区列表内最顶部的吸附块（随列表滚动吸顶），其他会话被自动往下推，不再悬浮遮挡最上面的会话。
- **3.0.1** — 修复 Ctrl+单击本地文件 / 文件夹链接没有反应：`desktopFiles` 是 cordis 的命名空间服务（`remote.desktopFiles`），客户端改用 `ctx.get('remote.desktopFiles')` 获取，不再从普通的 `remote` 服务对象上读取 `desktopFiles`。
- **3.0.0** — 集成 `iluluyu-dsh-btw` v0.1.3（`/btw` 侧问与临时聊天）：网页端入口按需懒加载同级 `client.*.js` chunk（`client.btw.js`、`client.controllers.js`、`client.geometry.js`、`client.messages.js`、`client.settings.js`、`client.views.js`），宿主端并入 `btw/` 模块；配置 schema 依赖 `@deepseek-ai/schemastery ^3.20.0`；显示名简化为「更好的体验」/ *Better Experience*；包名与 GitHub 仓库从 `dsh-plugin-better-conversation-experience` 更名为 `dsh-plugin-better-experience`（插件 id 改为 `better-experience`，诊断日志改为 `%TEMP%\dsh-better-experience.log`）。
- **2.1.0** — 聊天里 Ctrl+单击本地文件 / 文件夹链接改为在 Windows 资源管理器打开（走 `desktopFiles.open` Remote），不再进右侧预览：文件夹直接打开，文件打开所在文件夹并选中；普通单击不变。
- **2.0.0** — 从 `dsh-plugin-turn-chime` 更名为 `dsh-plugin-better-conversation-experience`（显示名「更好的对话体验」/ *Better Conversation Experience*）；插件 id 改为 `better-experience`，诊断日志改为 `%TEMP%\dsh-better-experience.log`。同时修了客户端半的模块 id：之前仍是本地的 `@local/turn-chime`，现在改为包名 `dsh-plugin-better-experience`，所以从插件市场装的人侧边栏置顶区也能正常加载。
- **1.5.1** — 任务栏徽标不再把侧边栏看不到的子代理 / 旁支会话（比如 Mnemon 的 review 运行）算进去，数量与置顶区一致。
- **1.5.0** — 任务栏徽标把「等你回答」的对话也算进去（审批提示或 `ask_user_question` 还开着），不再只算未读的完成对话；徽标提示文字会写明有几个在等你回答。
- **1.4.1** — 置顶区不再列出子代理 / 旁支会话（比如 Mnemon 的 review 运行），只显示侧边栏里的对话。
- **1.4.0** — 等你回答的会话（审批提示或 `ask_user_question` 工具调用）也会响提示音，并置顶在列表最上方（在已完成条目之上）。
- **1.3.0** — 未读数量从会话头部移到 Windows 任务栏按钮上（宿主半用覆盖图标实现），移除了头部徽标。
- **1.2.0** — 新增会话头部右侧的未读数量徽标（点击打开最新的已完成对话）。
- **1.1.0** — 回合出错结束时也会响；新增客户端半包：侧边栏工作区列表顶端的「已完成」置顶区（点击打开并滚动定位到该行、可标记已读）。
- **1.0.0** — 首次公开发布。

### 许可

MIT，见 [LICENSE](LICENSE)。

## English

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) plugin that plays a short chime when a **main conversation turn ends** — normally or with an execution error — or when **an agent is waiting for your answer** (an approval prompt or an `ask_user_question` call), pins those conversations to the top of the sidebar's workspace list until you deal with them, and shows the unread count on the DeepSeek Harness taskbar button. Project (workspace) rows in the sidebar get a neutral gray background so they stand apart from session rows. It also adds `/btw` side questions and temporary chat (integrated from `iluluyu-dsh-btw` v0.1.3), Ctrl+Click to open local links in Windows Explorer, a live 功能开关 settings group, and a per-session prompt editor beside the composer (integrated from `@local/dsh-session-prompt` v1.2.1).

- **Chime** — when a conversation turn ends with `completed` or `error`, or when an agent starts waiting for you (`approval/asked`, or an `ask_user_question` tool call), the plugin plays a bundled 0.55 s chime (`chime.wav`) once. Cancelled, blocked, or interrupted turns stay silent; so do subagent, side and delegated sessions.
- **Sidebar completed-conversation pinning (侧边完成会话置顶)** — the client half registers one overlay in the `shell.overlay` slot: a sticky block pinned to the top of the sidebar's workspace list area. Conversations waiting for your answer come first (amber 待回答 dot), then the main conversations whose latest completed turn is still unread (the same shared status the sidebar row badge uses — a conversation you are looking at never appears), newest first, with 完成 / 失败 state dots. Subagent and side sessions are never listed (they are not sidebar rows either). Clicking an entry opens the conversation in the main view and scrolls the sidebar to its row; opening the row clears the unread state and the entry leaves. `全部已读` and the per-entry `×` mark read without opening (a waiting entry has no `×` — answering it clears the entry).
- **Project-row tint (项目行着色)** — every project (workspace) header row in the sidebar's workspace list gets a soft neutral-gray rounded background, a 3 px gray bar on the left, gray folder/chevron icons and a semibold title, so it reads as a group header rather than a session row; the background deepens on hover. Being colorless, it does not read as a running, completed or error state. It is styling only: click, expand, drag and context-menu behaviour are unchanged. The gray comes from DSH's tertiary label token, so light and dark themes adapt automatically. Turn `enableProjectTint` off to remove it immediately.
- **Taskbar badge** — the desktop main process paints the number of conversations that need you onto the DeepSeek Harness taskbar button (native Electron overlay icon, no UI dependency): a red circle with white digits, `9+` beyond 9. The plugin host counts conversations waiting for your answer (an open approval prompt or `ask_user_question`, tracked from the same `session/event` stream that rings the chime) and unread completed conversations, publishing them once a second through a temporary heartbeat file; the tooltip says how many are waiting. The badge works on both labeled Windows taskbar buttons and compact square icons. It only paints the badge: it never changes the taskbar button style or layout. It clears when nothing is unread or waiting, the host disappears, or `enableBadge` is turned off.
- **Ctrl+Click opens Explorer** — in the chat, Ctrl+Click on a local file or folder link (the markdown `file://` links and inline file mentions) skips the right-hand preview and hands the path to Windows Explorer through the host's `desktopFiles` Remote: a folder link opens that folder, a file link opens its containing folder with the file selected. Plain click keeps the normal preview. A path is treated as a folder when its last segment has no extension (the link carries no type information); other platforms and relative paths are left untouched.
- **/btw side questions and temporary chat** — integrated from `iluluyu-dsh-btw` v0.1.3: `/btw` asks a side question without interrupting the main conversation (a small question panel above the composer, a sidebar, or a floating/fullscreen window; context can be none / recent / on-demand / all, on-demand retrieval shows expandable citations and a read-only `btw_read_context` tool that pulls neighbouring messages), and the temporary chat opens an exclusive session whose temporary records are cleaned up on exit. Its settings sit in their own group inside this plugin's configuration in Plugin Manager.
- **Per-session prompt (会话提示词)** — integrated from `@local/dsh-session-prompt` v1.2.1: a 提示词 button at the right end of the composer opens an editor for a prompt that applies **only to the current conversation**. Each live agent gets its own scoped system-prompt section (`local:session-fixed-prompt:<sessionId>`, order 450) whose text is read from `%DSH_HOME%\session-prompts\<sessionId>.md` (default `~/.dsh-0.3/session-prompts`), so other conversations and child agents stay independent. Saving takes effect for that session's next reply; clearing withdraws the section; turning `enableSessionPrompt` off makes every section return empty without deleting any saved prompt files. The editor keeps the original plain-text workflow: 100,000-character limit, Ctrl+Enter to save, unsaved-change protection, and read/retry/clear controls.
- **Feature switches** — the plugin settings card starts with a 功能开关 group of six live toggles: 提示音 (`enableChime`), 侧边完成会话置顶 (`enableTray`), 项目行着色 (`enableProjectTint`), 任务栏徽标 (`enableBadge`), Ctrl+点击打开资源管理器 (`enableCtrlExplorer`) and 会话提示词 (`enableSessionPrompt`). All six default on. Turning one off hides the pinned sidebar block, removes the project-row tint, clears the taskbar badge, silences the chime, lets Ctrl+Click fall back to a normal click, or stops injecting per-session prompts (saved text is kept); changes apply immediately without reloading. The /btw and temporary chat entry switches remain in the groups below.
- **Windows only** — playback starts a hidden Windows PowerShell that plays the WAV with `System.Media.SoundPlayer`; the desktop main process renders the taskbar badge with the native window overlay API. On other platforms the plugin loads but stays inert. If `chime.wav` is missing it falls back to the stock `Windows Notify.wav`, then to `SystemSounds.Asterisk`.
- **No dependencies, no build step** — `package.json` declares `dsh.bundle` (a `cordis.patch.yml` that mounts the plugin) and `dsh.client` for the web bundle; the host half is `index.js` and the client half is `client.js` (plain `window.__ModuleLoader__.load` with React taken from the page's module table).
- **How it listens** — `ctx.on('session/event', …)`: it reacts to `turn/end` events whose reason is `completed` or `error`, to `approval/asked` (until the matching `approval/decided`), and to `tool/call` events naming `ask_user_question` (until the matching `tool/result` or the end of the turn); it ignores sessions that are subagents or side sessions (`origin`) or delegated (`delegationDepth > 0`).
- **Diagnostics** — each load, event, playback and badge update appends a line to `%TEMP%\dsh-better-experience.log`.
- **Turning it off** — disable *Better Experience* in the plugin manager.

### Install

- **From the plugin market** (dsh-market): **Plugins → Plugin Market**, search `better experience`, then install.
- **From GitHub**:

  ```sh
  dsh plugin --profile <profile> add github:yywlp/dsh-plugin-better-experience
  ```

Then restart the host (or reload the profile) so the bundle is mounted.

> **Windows desktop badge prerequisite (v3.3.2):** the plugin only counts conversations and publishes a heartbeat. Rendering the native badge on either labeled or compact Windows taskbar buttons also requires the desktop native bridge, which is installed into the Electron main process of DeepSeek Harness Desktop. See [desktop/README.md](desktop/README.md) for the supported host version, installation steps and rollback. With only the plugin installed and no host bridge, the desktop app shows no numeric badge.

### Changelog

- **3.3.2** — fixed numeric badges missing on labeled Windows taskbar buttons. The old implementation called the overlay API across processes from a separate PowerShell process; Windows returned success without rendering it. The plugin host now publishes a count heartbeat and the desktop main process paints the overlay in-process with Electron `BrowserWindow.setOverlayIcon`. Labeled and compact taskbar buttons both work; the existing 任务栏徽标 toggle is unchanged, and the plugin never modifies taskbar layout.
- **3.3.1** — switched the project-row tint from bright blue to neutral gray using DSH's tertiary label token (`--dsw-alias-label-tertiary`), with lower opacity for the fill and outline so it is not mistaken for a running or completed state. It still follows the active light or dark theme, and existing toggles keep working without being switched again.
- **3.3.0** — new project-row tint in the sidebar: project (workspace) header rows get a soft accent-blue rounded background, a leading accent bar, matching folder/chevron icons and a semibold title so they stand apart from session rows; the tint deepens on hover and follows the active light or dark theme. The 功能开关 group gains a sixth live toggle, 项目行着色 (`enableProjectTint`, default on); turning it off removes the tint immediately and leaves every other feature and interaction unchanged.
- **3.2.0** — merged the separate `@local/dsh-session-prompt` v1.2.1 plugin into Better Experience: the composer's 提示词 button and its dialog now ship inside `client.js`, the host logic (per-agent system-prompt section `local:session-fixed-prompt:<sessionId>`, `session-prompts/<sessionId>.md` storage, `/api/session-prompt/read|save` routes) lives in `session-prompt.js`, and the settings card gains a fifth 功能开关, 会话提示词 (`enableSessionPrompt`, default on). Existing prompt files keep working under the same paths and section names. The standalone plugin is no longer needed.
- **3.1.0** — the settings card gains a 功能开关 group with four live switches: 提示音, 侧边完成会话置顶, 任务栏徽标, Ctrl+点击打开资源管理器. All default on; changes apply immediately without a reload. The sidebar feature previously called 「侧边栏关注托盘」/ *Attention tray* is renamed 「侧边完成会话置顶」/ *Sidebar completed-conversation pinning*.

- **3.0.6** — `/btw` 输入过程中不再提前抢占或打开侧问面板，只有按 Enter 提交完整命令后才创建右侧栏会话。

- **3.0.5** — `/btw` 侧问入口默认改为右侧栏布局，行为接近 Antigravity，不再默认弹出浮动气泡。

- **3.0.4** — 修复 `/btw` 图片发送对象缺少 `type: "image"` 导致宿主拒绝附件的问题。

- **3.0.3** — `/btw` 侧问面板支持通过“图片”按钮选择多张 PNG/JPEG/WebP/GIF，也支持把图片拖入输入框。已有的剪贴板粘贴、缩略图预览、逐张移除和发送链路保持不变。

- **3.0.2** — the pinned block now sits inside the sidebar workspace list as a sticky block at the top, pushing the conversations below it down instead of floating over (covering) them.
- **3.0.1** — fixed Ctrl+Click on local file / folder links doing nothing: the desktop bridge is a cordis namespace service (`remote.desktopFiles`), so the client now resolves it with `ctx.get('remote.desktopFiles')` instead of reading `desktopFiles` off the plain `remote` service.
- **3.0.0** — integrated `iluluyu-dsh-btw` v0.1.3 (`/btw` side questions and temporary chat): the web bundle entry now lazy-loads sibling `client.*.js` chunks (`client.btw.js`, `client.controllers.js`, `client.geometry.js`, `client.messages.js`, `client.settings.js`, `client.views.js`) and the host half includes the `btw/` modules; the plugin now depends on `@deepseek-ai/schemastery ^3.20.0` for its config schema; display name shortened to *Better Experience* / 「更好的体验」, and the package / GitHub repo renamed from `dsh-plugin-better-conversation-experience` to `dsh-plugin-better-experience` (plugin id `better-experience`, diagnostics log `%TEMP%\dsh-better-experience.log`).
- **2.1.0** — Ctrl+Click on a local file or folder link in the chat now opens it in Windows Explorer (via the `desktopFiles.open` Remote) instead of the right-hand preview: folders open directly, files are revealed with the file selected; plain click is unchanged.
- **2.0.0** — renamed from `dsh-plugin-turn-chime` to `dsh-plugin-better-conversation-experience` (display name *Better Conversation Experience* / 「更好的对话体验」). The plugin id is now `better-experience`, the diagnostics log is `%TEMP%\dsh-better-experience.log`. The web bundle's module id is now the package name (`dsh-plugin-better-experience`; it used to be the local `@local/turn-chime` id), so the sidebar pinned block loads for installs from the plugin market, not only for the local link.
- **1.5.1** — the taskbar badge no longer counts subagent/side sessions (for example Mnemon review runs) that the sidebar does not show; the count matches the pinned block.
- **1.5.0** — the taskbar badge now also counts conversations waiting for your answer (an open approval prompt or `ask_user_question`), not only unread finished ones; the badge tooltip says how many are waiting.
- **1.4.1** — the pinned block no longer lists subagent/side sessions (such as Mnemon review runs); only sidebar conversations appear.
- **1.4.0** — conversations waiting for an answer (an approval prompt or an `ask_user_question` tool call) now ring the chime and are pinned at the very top of the list, above the finished ones.
- **1.3.0** — the unread count moved from the conversation header to the Windows taskbar button (overlay icon on the DeepSeek Harness taskbar entry, managed by the host half); the header badge was removed.
- **1.2.0** — new unread-count badge in the conversation header's right-hand utilities (click to open the newest finished conversation).
- **1.1.0** — chime now also fires when a turn ends with an execution error; new client half adds the pinned finished-conversation block at the top of the sidebar workspace list (click to open + scroll to the row, mark read).
- **1.0.0** — first public release.

### License

MIT — see [LICENSE](LICENSE).
