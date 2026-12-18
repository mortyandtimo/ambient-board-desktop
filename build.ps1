param(
  [string]$Version = "0.1.0"
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Suffix = if ($Version) { "-v$Version" } else { "" }
$DistDir = Join-Path $Root "dist\AmbientBoard-win-x64$Suffix"
$ZipPath = Join-Path $Root "dist\AmbientBoard-win-x64$Suffix-portable.zip"
$Wv2Dll = Join-Path $Root "third_party\webview2\sdk\build\native\x64\WebView2Loader.dll"

if (-not (Test-Path $Wv2Dll)) { throw "Missing WebView2Loader.dll: $Wv2Dll" }

Write-Host "[1/2] Building AmbientBoard.exe v$Version (Pure Rust x86_64-pc-windows-gnu, zero external crates)..."
Push-Location $Root
try {
  & cargo build --release
  if ($LASTEXITCODE -ne 0) { throw "cargo build --release failed ($LASTEXITCODE)" }
} finally {
  Pop-Location
}

$ExeOut = Join-Path $Root "target\release\AmbientBoard.exe"
if (-not (Test-Path $ExeOut)) { throw "Missing compiled binary: $ExeOut" }

Write-Host "[2/2] Assembling portable package at $DistDir ..."
if (Test-Path $DistDir) { Remove-Item -Recurse -Force $DistDir }
New-Item -ItemType Directory -Force $DistDir | Out-Null
Copy-Item $ExeOut (Join-Path $DistDir "AmbientBoard.exe") -Force
Copy-Item $Wv2Dll (Join-Path $DistDir "WebView2Loader.dll") -Force
Copy-Item (Join-Path $Root "www") (Join-Path $DistDir "www") -Recurse -Force
Copy-Item (Join-Path $Root "plugins") (Join-Path $DistDir "plugins") -Recurse -Force
if (Test-Path (Join-Path $Root "bundled")) {
  Copy-Item (Join-Path $Root "bundled") (Join-Path $DistDir "bundled") -Recurse -Force
}
Copy-Item (Join-Path $Root "third_party\webview2\sdk\LICENSE.txt") (Join-Path $DistDir "WebView2-LICENSE.txt") -Force

Copy-Item (Join-Path $Root "scripts\Try-Isolated.cmd") $DistDir
Copy-Item (Join-Path $Root "docs\plugin-runtime.md") $DistDir

$PortableReadme = @"
我的桌面 · Ambient Board v$Version (Rust 原生壳 · 局部点击穿透保层 + 可客制化插件设置)
==========================================================================
试用可运行 Try-Isolated.cmd。AI 面板、接线台及扩展接口详见 plugin-runtime.md。
1. 双击 AmbientBoard.exe 默认以「动态桌面层」启动：严格避让 Windows 系统任务栏（兼容自动隐藏任务栏，并为后续自定义任务栏保留停靠槽位），切到其他软件自动退到其下方，按 Win+D 显示桌面时保留可见；在【设置 → 窗口与显示】切换「在任务栏显示图标」通过 Win32 ITaskbarList 实时同步，不隐藏窗口也不丢失焦点。
2. 局部点击穿透与穿透保层：开启「点击穿透」后，画布与桌面组件鼠标穿透至下层软件，但设置、快捷键、组件设置、自制工坊与弹窗等管理窗口不会穿透，仍可直接拖拽和操作；穿透点击后方应用时，该后方应用获得焦点与输入且不改变相对层级，只有新的焦点软件（新开窗口、任务栏/Alt+Tab 切换或上方窗口移入）移到本层上方时才会覆盖本层。
3. 统一显隐与独立快捷键：同一个快捷键（默认 F7，可在桌面右键 →「快捷键…」自行录制）控制显示与隐藏——当桌面已隐藏或被其他窗口遮挡未在顶端时，按下立即浮出最前且不锁死置顶（点击任何其他软件自然退到下一层）；当已处于最前显示时，再次按下立即隐藏。
4. 设置面板本身也是可客制化插件：默认设置界面由内置插件 .\plugins\system-settings\ 提供（权限 shell:settings）。任何插件均可向设置注入自定义分类，或在【组件管理 → 扩展插件】一键「复制并客制化设置…」安装高优先级自定义设置插件整套替换；即使停用全部设置插件，打开设置仍会自动弹出核心壳层安全恢复窗口。
5. 公开组件协议与自制组件工坊：
   - 内置默认组件包：.\bundled\widgets\（clock 原生/点阵双皮肤、note 独立数据便签、photo 画框/拍立得）
   - 用户自制副本目录：%APPDATA%\AmbientBoard\widgets\（组件库或卡片右键 →「复制为我的组件」仅复制可编辑资源，不复制信任身份、原生权限或个人内容；支持实时预览、出错回滚与单包停用）
   - 分离数据目录：%APPDATA%\AmbientBoard\settings.json、boards\、data\<instance-id>\、backups\、plugins\。
"@
Set-Content -Path (Join-Path $DistDir "README.txt") -Value $PortableReadme -Encoding UTF8

if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
Compress-Archive -Path (Join-Path $DistDir "*") -DestinationPath $ZipPath -Force

Write-Host "Build succeeded (Rust v$Version):"
Get-Item (Join-Path $DistDir "AmbientBoard.exe"), $ZipPath | Select-Object FullName, Length
