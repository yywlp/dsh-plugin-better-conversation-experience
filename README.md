# dsh-plugin-turn-chime

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) plugin that plays a short chime when a **main conversation turn finishes normally**.

中文说明见下文 [中文](#中文)。

## English

- **What it does** — when a conversation turn ends with a completed answer, the plugin plays a bundled 0.55 s chime (`chime.wav`) once. Turns that end cancelled, errored, blocked or interrupted stay silent; so do subagent, forked and delegated sessions.
- **Windows only** — playback starts a hidden Windows PowerShell that plays the WAV with `System.Media.SoundPlayer`. On other platforms the plugin loads but stays inert. If `chime.wav` is missing it falls back to the stock `Windows Notify.wav`, then to `SystemSounds.Asterisk`.
- **Host-only, no dependencies, no build step** — `package.json` declares `dsh.bundle` (a `cordis.patch.yml` that mounts the plugin); the whole plugin is `index.js` (about 80 lines).
- **How it listens** — `ctx.on('session/event', …)`: it reacts to `turn/end` events whose reason is `completed` and ignores sessions that are subagents, forked (`parentSession`) or delegated (`delegationDepth > 0`).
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

- **1.0.0** — first public release.

### License

MIT — see [LICENSE](LICENSE).

## 中文

- **作用**：主对话的回合正常结束时，播放一声 0.55 秒的提示音（随包附带的 `chime.wav`）。被取消、出错、被阻断或中断的回合不响；子代理、分叉（`parentSession`）和委派（`delegationDepth > 0`）的会话也不响。
- **仅 Windows**：播放时启动一个隐藏的 Windows PowerShell，用 `System.Media.SoundPlayer` 播放 WAV。其他平台上插件能装但不发声。`chime.wav` 缺失时回退到系统自带的 `Windows Notify.wav`，再回退到 `SystemSounds.Asterisk`。
- **纯 Host 插件、零依赖、无构建步骤**：`package.json` 里用 `dsh.bundle` 指向 `cordis.patch.yml`，插件本体就是 `index.js`（约 80 行）。
- **工作方式**：订阅 `ctx.on('session/event', …)`，只响应 `turn/end` 且 reason 为 `completed` 的事件。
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

- **1.0.0** — 首次公开发布。

### 许可

MIT，见 [LICENSE](LICENSE)。
