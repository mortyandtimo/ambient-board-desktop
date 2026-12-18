# Ambient Board 可编程桌面

## 试用

解压整个便携目录。在 Windows 10/11 x64 上运行 AmbientBoard.exe。普通启动继续使用原有用户目录。首次试用可双击同目录的 Try-Isolated.cmd，数据保存在解压目录下的 preview-data，不覆盖默认桌面。

- 空白处右键 → 新建 AI 面板。选一个站点，或填写名称和 HTTPS 地址。重复添加即可并排放置，拖动标题栏、从边缘缩放。右上角可切换站点、重开主页和用浏览器打开。
- 空白处右键 → 添加组件 → 插件卡片，添加“计数器”或“信号按钮”。右键 → 接线台，选择左侧“完成待办”和右侧“计数 +1”。在待办卡片中勾选一项。每条线可试跑、延迟、暂停或删除。实例编号用于区分同名卡片。
- 设置 → 组件管理中分别控制扩展插件和组件包。全部停用后，旧卡片保留数据但不显示。再打开设置可从恢复弹窗启用管理界面。旧的外部 JSON 卡片属于用户画布数据，不会随插件自动删除。

AI 面板是独立 WebView2 网页，不是模型 API 代理。各面板共享 WebView2 浏览器配置文件，站点自行处理登录，部分站点可能不允许嵌入式浏览器或弹出式登录。面板不读取网页对话，不自动提交提示词。站点地址和标题会存入布局，请不要把密钥放在地址里。每个宿主最多创建 16 个网页视图。穿透、遮挡或拖动时可能临时隐藏原生网页；切换站点、重启或停用将重新加载网页。

## 插件开发

原生版扫描程序目录 plugins/ 和数据目录 plugins/ 中的子目录。浏览器测试版另外需要 plugins/index.json。每个插件最少两个文件。以下例子用绝对时间产生脉冲，可接入计数器。

**plugin.json**

```json
{
  "id": "minute-pulse",
  "name": "每分钟脉冲",
  "version": "1.0.0",
  "scopes": ["runtime:connect"],
  "defaultEnabled": true,
  "entry": "main.js"
}
```

**main.js**

```js
AmbientShell.definePlugin("minute-pulse", (ctx) => {
  const emit = ctx.events.declare("minute", { label: "每分钟" });
  const timer = setInterval(() => emit(), 60000);
  ctx.commands.register("trigger", { label: "立即触发", execute: () => emit() });
  ctx.onCleanup(() => clearInterval(timer));
});
```

插件在同一 JavaScript 环境执行，作用域检查不是进程沙箱。仅加载可信代码。远程网页使用另一控制器，不注入本地脚本、虚拟目录映射或宿主消息处理器。

- 通信：runtime:connect 授权订阅公开事件、调用公开命令和使用服务。ctx.events.declare 返回可调用的发布函数，带 id 和 dispose；ctx.events.on(id, (value, id) => {}) 支持 "*"。ctx.commands.register(key, {label, type, execute}) 返回 {id, dispose}，ctx.commands.run(id, value) 调用。端口类型为 pulse、number、boolean、text 或 json。事件、命令分别用 list() 枚举。不要在公开事件中传递敏感内容。
- 实例：插件卡片 mount(el, card) 的 card.events.declare 与 card.commands.register 自动按实例命名，需授予插件 runtime:connect。SDK v1 组件的 ctx 也提供同名的仅发布和注册接口，不带跨实例读取能力。实例卸载时端口注销；依赖卡片 UI 的端口在折叠期间不可用。独立运行的计时器等可以在插件层按 instance 注册。
- 服务：ctx.services.provide(name, api, major = 1)、get(name, major = 1)、observe(fn)。可选依赖用 get 查询，不可用时返回 null。必需依赖在清单中声明，例如 "requires": {"provider-id": 1}，值为主版本号或 "*"。缺项、循环和主版本不符时保持等待。入口是同步函数，异步工作用 ctx.signal 检查是否已停用。监听器使用 {signal: ctx.signal}；其他资源用 ctx.onCleanup 清理。
- 浮层：shell:overlay 提供 ctx.overlays.create(className, modal)，返回 div 或模态 dialog，停用时回收。view:web 授权插件卡片使用 card.mountWebView(element, httpsUrl, onError)，返回释放函数；无原生桥时返回 false。
- 接线：ambient-flow 插件提供 ambient.flow 服务 v1 的 list()、link(from, to, delayMs)。同类型或目标为 pulse 才能连线。每条路径不重复访问同一条线，路径上限 32 跳，每秒最多执行 128 次，最多 256 条线。线路保存在 plugin-storage/ambient-flow.json；卡片或插件缺席时线路等待，不自动删除。

## 验证

在项目根目录执行 cargo check --all-targets、cargo test、cargo build --release、node --test tests/extensions.cjs。浏览器集成测试需要 Node.js、Playwright 和已安装的 Edge：node tests/desktop.cjs。使用 build.ps1 组装原生目录。原生测试 phase1、phase2 需依次使用同一空白 AMBIENT_BOARD_DATA_DIR；panels 使用另一空目录，创建两个示例站点的 WebView2 控制器，报告 readyPanels，应为 2。测试参数：--verify-phase=panels --verify-out=报告绝对路径。
