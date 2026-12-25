# Windows 桌面原生角标桥接

> 对应插件版本：**3.3.2**。这里的宿主接入代码是 Windows 数字角标生效的必要部分。仅复制插件不会产生原生数字角标：插件负责统计和心跳，Electron 主进程负责调用 `BrowserWindow.setOverlayIcon()`。

## 为什么需要宿主侧接入

旧做法从独立的 PowerShell 进程调用 `ITaskbarList3::SetOverlayIcon`。跨进程传入窗口句柄时，调用可以返回成功，但在 Windows 的宽标题任务栏按钮上可能完全没有图标。Windows 原生要求调用发生在窗口所属进程；Electron 的 `window.setOverlayIcon(image, description)` 正好在同进程调用它，因此**不需要更改任务栏布局**，宽标题和紧凑按钮共用这套实现。

桥接分两步：

1. 插件把去标识化的计数 `count`、简短说明和随机进程令牌写入当前用户临时目录中的 `dsh-better-experience-taskbar.json`（同目录临时文件 + 原子替换）。正常更新间隔不超过约 1 秒。
2. Electron 主进程的 `attachTaskbarBadge(window, nativeImage)` 每 250ms 检查快照；有效且 `count > 0` 时在**该窗口所属进程**调用 `window.setOverlayIcon()`，计数为 0、心跳超过 4500ms 未更新或窗口关闭时清除角标。

插件始终是统计源，主进程不会自行猜测统计结果。没有待处理会话时插件发布计数 0；插件停止发布后，旧心跳最多 4.5 秒即失效并清除角标。心跳只用于展示当前会话的等待/未读数量。

## 适用版本与文件

- 已在 `@deepseek-ai/dsh-desktop` **0.3.0-rc.5** 的 Windows 打包版上验证。其他版本如果内联 bundle 的导入或创建主窗口代码不同，需要按同样两处语义移植，不要直接套用补丁。
- 本仓库根目录的 [`taskbar-badge.mjs`](../taskbar-badge.mjs) 是桥接模块完整源码，也是安装到宿主 `lib/dsh-taskbar-badge.mjs` 的文件。
- [`dsh-desktop-0.3.0-rc.5.patch`](dsh-desktop-0.3.0-rc.5.patch) 只记录对宿主打包文件 `lib/main.js` 的两行接入，不包含或再分发宿主的其余源码。
- 宿主侧不需要联网能力、额外依赖或管理员权限；插件和桌面应用需使用同一 Windows 用户环境。

## 安装（Windows，手动步骤）

下文 `<APP>` 指桌面应用的 `resources\app` 目录。本机打包安装对应：

```text
%LOCALAPPDATA%\deepseekHarness-0.3\resources\app
```

1. 从托盘完全退出 DeepSeek Harness（关闭所有窗口并退出进程），不要只关窗口。
2. 备份 `<APP>\lib\main.js`。如果 `<APP>\lib\dsh-taskbar-badge.mjs` 已存在，也备份它，确认它属于哪个版本。
3. 把本仓库根目录的 `taskbar-badge.mjs` 复制到 `<APP>\lib\dsh-taskbar-badge.mjs`。
4. 编辑 `<APP>\lib\main.js`，应用本目录的版本补丁。可先在临时副本查看补丁，确认上下文一致后再改正式文件：
   - 在顶部现有 `import ... from "...";` 导入区域加入 `import { attachTaskbarBadge } from "./dsh-taskbar-badge.mjs";`。在 0.3.0-rc.5 中位于 `stream-protocol` 那一行之后。
   - 在 `createMainWindow` 内、`mainWindow = window;` 的下一行加入 `attachTaskbarBadge(window, nativeImage);`。注意仅给实际显示任务栏按钮的主窗口接入。
5. 保存后重新启动 DeepSeek Harness。Windows 设置中也应允许任务栏显示角标。插件只保留原有的“任务栏徽标”开关，不再改写任务栏布局相关注册表。

打包文件随应用更新可能被覆盖，升级后先备份，再核对新版本是否需要重做。

## 验证与排错

- 主进程日志：`%TEMP%\dsh-better-experience-bridge.log`。重启后应出现 `attached pid=<当前 Electron 主进程>`。
- 插件日志：`%TEMP%\dsh-better-experience.log`。会话变化时搜索 `taskbar bridge`，应看到 `count=...`；有未读时，主进程日志应出现 `overlay count=...`。
- 等待测试：让一个有真实未读完成的会话处于后台（或按插件自身的规则触发一个等待回答），任务栏的 DSH 图标右上角应出现原生数字圆形徽标。读取会话/清空等待后角标应消失，而不是停留在旧数字。
- 若日志没有 `attached`，确认重启的是被修改的那份桌面安装且补丁位于实际创建主窗口的路径。若插件日志有 `count` 而桥接日志无 `overlay`，先检查两者的 `%TEMP%` 是否属于同一用户、快照是否过旧，以及宿主是否以单实例方式重新打开了旧进程。
- 若桥接日志记录绘制调用失败，该错误来自 Electron/Windows 的角标接口，应保留日志并回滚宿主改动排查；不要把跨进程 PowerShell 返回的 `hr=0` 当作已显示的证明。

## 回滚

1. 先关闭插件的“任务栏徽标”开关（或停用插件），确认任务栏上的测试角标已清除。
2. 完全退出桌面应用。
3. 用安装前的备份恢复 `<APP>\lib\main.js`。如果安装前没有 `<APP>\lib\dsh-taskbar-badge.mjs`，移除这个新增文件；如果原来已有，恢复安装前的备份。
4. 重启应用。宿主回到原状；新版插件在没有桥接时仍能正常加载和运行原有功能，只是不会出现这套原生数字角标。

## 维护边界

- 本目录只描述并补丁安装桌面宿主，不修改上游桌面应用仓库，也不把整个宿主打包进插件。需要发布宿主版本升级时，应重新审查两处接入点并做真实宽标题/紧凑任务栏验证。
- 数字是原生角标而不是替换任务栏图标。`> 9` 在 32×32 的角标图中显示 `9+`，完整说明仍通过 `setOverlayIcon` 的辅助功能说明传递。
- 本桥接不更改 Windows 任务栏标题/紧凑样式；用户原来的任务栏样式和插件原有徽标开关均保留。
