# Ambient Board v0.1.0 (Windows x64)

无边框、透明可穿透、面向插件与公开组件生态的 Windows x64 桌面画布程序（Pure Rust Win32 原生壳 + Microsoft Edge WebView2，零外部 Rust Crate 依赖）。

## 可编程桌面运行环境

右键新建多个独立 AI 网页面板，或通过「接线台」连接组件事件与动作。默认桌面、自动排列、RSS、组件工坊、快捷键编辑器、网页面板与接线台均可单独停用。详见 [试用与插件开发](docs/plugin-runtime.md)。

## v0.1.0 基础版核心能力

- **动态桌面层与任务栏避让**：默认以「动态桌面层」运行，挂载在系统桌面图标层（`SHELLDLL_DefView`）之上，按 `Win+D` 显示桌面时不被最小化，切到其他软件自然退到下层；屏幕覆盖默认严格避让 Windows 系统任务栏（兼容自动隐藏任务栏），并在配置层预留 `reservedDockEdge` / `reservedDockPx` 停靠留空槽位供后续自定义任务栏使用。
- **无闪烁任务栏图标切换**：在【设置 → 窗口与显示】或托盘菜单切换「在任务栏显示图标」时，通过 Windows 原生 `ITaskbarList` COM 接口实时增删任务栏标签，不隐藏窗口、不丢焦点。
- **局部点击穿透与穿透保层**：开启「点击穿透」后，画布与桌面组件鼠标穿透至下层软件，而设置、快捷键、单组件设置、自制组件工坊、弹窗与右键菜单始终保持可交互；穿透点击后方软件时不改变当前相对层级且不锁死 `WS_EX_TOPMOST`，仅当新的焦点软件（新开窗口、任务栏/`Alt+Tab` 切换或上方软件移入）移至本层上方时自然覆盖。
- **统一显隐快捷键与独立快捷键窗口**：同一个全局快捷键（默认 `F7`，可在独立快捷键窗口自定义）控制显隐，浮出时不锁死置顶；点击穿透支持独立全局快捷键（默认 `Ctrl+Alt+T`）。
- **设置面板插件化（`shell:settings`）**：默认 8 分类设置界面由内置插件 `plugins/system-settings/` 提供，支持其他插件通过 `ctx.settings.registerSection` 注入自定义分类，或在【组件管理 → 扩展插件】一键「复制并客制化设置…」安装高优先级设置插件整套替换；即使停用全部设置插件，打开设置仍会自动弹出核心壳层安全恢复弹窗。
- **公开组件 SDK v1 与分离持久化**：内置 `bundled/widgets/`（`clock` 原生/点阵双皮肤、`note` 独立数据便签、`photo` 画框/拍立得），支持组件工坊一键复制为我的组件（实时预览、出错回滚、独立权限隔离）；用户数据分离存储在 `%APPDATA%\AmbientBoard\`（支持环境变量 `AMBIENT_BOARD_DATA_DIR` 重定向隔离测试）。

## 运行方式（便携包）

直接双击 `dist\AmbientBoard-win-x64-v0.1.0\AmbientBoard.exe`，或解压 `dist\AmbientBoard-win-x64-v0.1.0-portable.zip` 后运行 `AmbientBoard.exe`。

- **系统要求**：Windows 10 / 11 x64，系统内置 Microsoft Edge WebView2 Runtime。
- **单实例与托盘**：重复启动自动唤回已有实例；系统托盘支持单击显隐、右键打开设置/快捷键/插件目录/数据目录或退出程序。

## 本地构建

依赖本机 Rust (`x86_64-pc-windows-gnu`)、MinGW `windres` 与 `third_party\webview2\sdk`：

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1
```

默认输出至 `dist\AmbientBoard-win-x64-v0.1.0\` 与 `dist\AmbientBoard-win-x64-v0.1.0-portable.zip`。
