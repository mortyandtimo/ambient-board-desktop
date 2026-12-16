/* Ambient Board v4.6 — Default Bundled Settings Panel Plugin ("system-settings")
 * Registered via ctx.settings.registerProvider({ priority: 10, ... }).
 * Any user fork or third-party plugin registering at higher priority automatically takes over,
 * and other plugins can inject or replace categories via ctx.settings.registerSection(...).
 */
AmbientShell.definePlugin("system-settings", (ctx) => {
  if (!ctx.hasScope("shell:settings")) return;
  const H = ctx.settings.host;
  if (!H) return;
  const D = H.desk;
  const P = H.plane;
  const A = H.appearance;
  const B = H.bindings;
  const { esc, icon } = H;

  const BASE_CATEGORIES = [
    { id: "general", label: "常规与启动", icon: "SlidersHorizontal", kw: "桌面 名称 托盘 勿扰 启动 静音" },
    { id: "window", label: "窗口与显示", icon: "Monitor", kw: "层级 桌面层 普通窗口 置顶 工作区 留白 任务栏 点击穿透 热键 快捷键 覆盖" },
    { id: "input", label: "鼠标与手势", icon: "MousePointer2", kw: "框选 平移 空白 拖动 Alt 中键 滚轮 缩放 快捷键 冲突 吸附 编组" },
    { id: "canvas", label: "画布与吸附", icon: "Grid2x2", kw: "吸附 间距 点阵 缩放 整理 对齐" },
    { id: "appearance", label: "外观与材质", icon: "Palette", kw: "外观 透明度 不透明度 卡片 底色 磨砂 模糊 亚克力 云母 圆角 形状 直角 胶囊 圆形 轮廓 继承 深色 日光" },
    { id: "plugins", label: "组件管理", icon: "Puzzle", kw: "组件 插件 实例 批量 权限 样式 皮肤 安装 卸载 目录 定位 设置 客制化" },
    { id: "sources", label: "来源与通知", icon: "Compass", kw: "来源 通知 方位 动效 保留 规则" },
    { id: "data", label: "数据与备份", icon: "Database", kw: "数据 目录 备份 导出 导入 恢复 重置" },
  ];

  const COMPASS = [
    ["NW", "↖", "左上"], ["N", "↑", "正上"], ["NE", "↗", "右上"],
    ["W", "←", "左侧"], ["C", "·", "居中"], ["E", "→", "右侧"],
    ["SW", "↙", "左下"], ["S", "↓", "正下"], ["SE", "↘", "右下"],
  ];

  let winEl = null;
  let activeCat = "window";
  let searchQuery = "";
  let activeSrc = "default";
  let initializedPos = false;
  let onDocKeydown = null;

  function getCategories() {
    const merged = BASE_CATEGORIES.map((c) => ({ ...c, custom: null }));
    const extras = ctx.settings.getSections ? ctx.settings.getSections() : [];
    for (const sec of extras) {
      if (sec.replaces) {
        const idx = merged.findIndex((c) => c.id === sec.replaces);
        if (idx >= 0) {
          merged[idx] = { id: sec.id, label: sec.label, icon: sec.icon, kw: sec.kw, custom: sec };
          continue;
        }
      }
      const exist = merged.findIndex((c) => c.id === sec.id);
      if (exist >= 0) merged[exist] = { id: sec.id, label: sec.label, icon: sec.icon, kw: sec.kw, custom: sec };
      else merged.push({ id: sec.id, label: sec.label, icon: sec.icon, kw: sec.kw, custom: sec });
    }
    return merged;
  }

  function ensureWindow() {
    if (winEl && winEl.isConnected) return winEl;
    const prev = document.getElementById("settings-win");
    if (prev) prev.remove();
    winEl = document.createElement("section");
    winEl.id = "settings-win";
    winEl.dataset.settingsWin = "1";
    winEl.dataset.settingsProvider = ctx.id;
    winEl.hidden = true;
    winEl.setAttribute("role", "dialog");
    winEl.setAttribute("aria-label", "设置");
    document.body.append(winEl);
    initializedPos = false;

    const provTag = ctx.id === "system-settings" ? "" : '<span class="sw-provider-tag">' + esc(ctx.id) + "</span>";
    winEl.innerHTML =
      '<div class="sw-head" id="sw-drag">' +
      '<div class="sw-title">' + icon("SlidersHorizontal", 16) + "<strong>设置</strong>" + provTag + "</div>" +
      '<div class="sw-search">' + icon("Search", 14) + '<input id="sw-search-in" type="search" placeholder="搜索设置项（如 透明度、圆角、框选、置顶）" aria-label="搜索设置"><kbd class="sw-kbd" id="sw-search-kbd">/</kbd><button type="button" class="sw-search-clear" id="sw-search-clr" title="清空搜索" hidden>' + icon("X", 13) + "</button></div>" +
      '<button type="button" class="sw-close" id="sw-close" title="关闭">' + icon("X", 16) + "</button>" +
      "</div>" +
      '<div class="sw-main">' +
      '<nav class="sw-nav" id="sw-nav"></nav>' +
      '<div class="sw-pane">' +
      '<div class="sw-pane-head"><h3 id="sw-cat-title"></h3><button type="button" class="sw-reset-sec" id="sw-reset-sec">恢复本页默认</button></div>' +
      '<div class="sw-content" id="sw-content"></div>' +
      '<div class="sw-foot" id="sw-foot" hidden></div>' +
      "</div></div>" +
      '<div class="sw-resizer e" data-sw-res="e"></div>' +
      '<div class="sw-resizer s" data-sw-res="s"></div>' +
      '<div class="sw-resizer se" data-sw-res="se"></div>';

    winEl.querySelector("#sw-close").onclick = () => close();
    const searchIn = winEl.querySelector("#sw-search-in");
    const searchKbd = winEl.querySelector("#sw-search-kbd");
    const searchClr = winEl.querySelector("#sw-search-clr");
    const syncSearchBadge = () => {
      const has = !!searchIn.value.trim();
      if (searchKbd) searchKbd.hidden = has;
      if (searchClr) searchClr.hidden = !has;
    };
    searchIn.oninput = () => {
      searchQuery = searchIn.value.trim().toLowerCase();
      syncSearchBadge();
      if (searchQuery) {
        const hit = getCategories().find((c) => (c.label + " " + c.kw).toLowerCase().includes(searchQuery));
        if (hit && hit.id !== activeCat) {
          switchCategory(hit.id);
          return;
        }
      }
      renderNav();
      filterRows();
    };
    if (searchClr) {
      searchClr.onclick = () => {
        searchIn.value = "";
        searchQuery = "";
        syncSearchBadge();
        renderNav();
        filterRows();
        searchIn.focus();
      };
    }
    if (onDocKeydown) document.removeEventListener("keydown", onDocKeydown);
    onDocKeydown = (e) => {
      if (!winEl || winEl.hidden) return;
      const ws = H.windowStack();
      if (ws && ws.topmost() !== winEl) return;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest("input,textarea,select")) {
        e.preventDefault();
        searchIn.focus();
      }
    };
    document.addEventListener("keydown", onDocKeydown);

    winEl.querySelector("#sw-reset-sec").onclick = () => resetCurrentSection();

    const head = winEl.querySelector("#sw-drag");
    head.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("input,button")) return;
      e.preventDefault();
      const r = winEl.getBoundingClientRect();
      const ox = e.clientX - r.left, oy = e.clientY - r.top;
      const onMove = (ev) => {
        winEl.style.left = P.clamp(ev.clientX - ox, 8, Math.max(8, innerWidth - winEl.offsetWidth - 8)) + "px";
        winEl.style.top = P.clamp(ev.clientY - oy, 8, Math.max(8, innerHeight - winEl.offsetHeight - 8)) + "px";
      };
      const onUp = () => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    });

    winEl.querySelectorAll("[data-sw-res]").forEach((handle) => {
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const dir = handle.dataset.swRes;
        const r = winEl.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        const onMove = (ev) => {
          if (dir.includes("e")) winEl.style.width = P.clamp(r.width + (ev.clientX - sx), 640, Math.max(640, innerWidth - r.left - 12)) + "px";
          if (dir.includes("s")) winEl.style.height = P.clamp(r.height + (ev.clientY - sy), 440, Math.max(440, innerHeight - r.top - 12)) + "px";
        };
        const onUp = () => {
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerup", onUp);
        };
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerup", onUp);
      });
    });

    return winEl;
  }

  function placeWindowInitially() {
    if (initializedPos) return;
    initializedPos = true;
    const w = Math.min(880, Math.max(680, innerWidth - 48));
    const h = Math.min(620, Math.max(480, innerHeight - 48));
    winEl.style.width = w + "px";
    winEl.style.height = h + "px";
    winEl.style.left = Math.round((innerWidth - w) / 2) + "px";
    winEl.style.top = Math.round((innerHeight - h) / 2) + "px";
  }

  function switchCategory(catId) {
    if (activeCat === "appearance" && catId !== "appearance" && A.isDraftDirty("desktop")) {
      A.cancelDraft("desktop");
    }
    activeCat = catId;
    if (catId === "appearance") A.beginDraft();
    renderAll();
  }

  function renderNav() {
    const nav = winEl.querySelector("#sw-nav");
    const cats = getCategories();
    if (!cats.some((c) => c.id === activeCat)) activeCat = cats[0] ? cats[0].id : "window";
    nav.innerHTML = cats
      .map((c) => {
        const match = !searchQuery || (c.label + " " + c.kw).toLowerCase().includes(searchQuery);
        return (
          '<button type="button" class="sw-nav-btn' +
          (activeCat === c.id ? " active" : "") +
          (match ? "" : " dim") +
          '" data-sw-cat="' + esc(c.id) + '">' +
          icon(c.icon, 15) + "<span>" + esc(c.label) + "</span></button>"
        );
      })
      .join("");
    nav.querySelectorAll("[data-sw-cat]").forEach((b) => {
      b.onclick = () => switchCategory(b.dataset.swCat);
    });
  }

  function filterRows() {
    const cm = H.componentManager();
    if (activeCat === "plugins" && cm) {
      cm.setExternalQuery(searchQuery);
      return;
    }
    const q = searchQuery;
    winEl.querySelectorAll(".sw-row,.sw-card-sec").forEach((el) => {
      if (!q) {
        el.classList.remove("sw-nomatch");
        return;
      }
      const txt = (el.textContent + " " + (el.dataset.kw || "")).toLowerCase();
      el.classList.toggle("sw-nomatch", !txt.includes(q));
    });
  }

  function sliderNumRow(id, label, val, min, max, unit, inheritedText, showReset) {
    const badge = inheritedText ? '<em class="sw-inh">' + esc(inheritedText) + "</em>" : "";
    const rst = showReset ? '<button type="button" class="sw-mini" data-app-rst="' + esc(id) + '">恢复继承</button>' : "";
    return (
      '<div class="sw-row" data-kw="' + esc(label) + '">' +
      '<div class="sw-row-l"><span>' + esc(label) + "</span>" + badge + "</div>" +
      '<div class="sw-row-r">' +
      '<input type="range" class="sw-range" data-app-range="' + esc(id) + '" min="' + min + '" max="' + max + '" step="1" value="' + val + '">' +
      '<input type="number" class="sw-num" data-app-num="' + esc(id) + '" min="' + min + '" max="' + max + '" step="1" value="' + val + '">' +
      '<span class="sw-unit">' + esc(unit) + "</span>" + rst +
      "</div></div>"
    );
  }

  function renderAppearanceSection(body, foot) {
    A.beginDraft();
    const deskEff = A.getDesktopEffective();
    const info = H.appInfo();
    const backdropSupported = !!(H.isDesktop() && info && info.backdropSupported);
    const rawColor = A.getRawField("desktop", null, "cardBgColor");
    const colorVal = rawColor || deskEff.cardBgColor || (deskEff.surface === "dark" ? "#151c2c" : "#ffffff");
    const blurNote =
      deskEff.cardBlur > 0 && deskEff.cardBgOpacity >= 100
        ? '<p class="sw-note">提示：组件底色不透明度为 100% 时会遮挡背景磨砂，适当调低底色不透明度即可透出网页内磨砂。</p>'
        : "";

    body.innerHTML =
      '<div class="sw-card-sec" data-kw="桌面 背景 透明度 明暗 原生 背板 亚克力 云母">' +
      "<h4>桌面画布</h4>" +
      sliderNumRow("bgOpacity", "桌面背景不透明度", deskEff.bgOpacity, 0, 100, "%", "", false) +
      '<div class="sw-row"><div class="sw-row-l"><span>明暗基底</span></div><div class="sw-row-r">' +
      '<select data-app-sel="surface"><option value="daylight"' + (deskEff.surface === "daylight" ? " selected" : "") + '>日光</option><option value="dark"' + (deskEff.surface === "dark" ? " selected" : "") + ">深色</option></select>" +
      "</div></div>" +
      '<div class="sw-row"><div class="sw-row-l"><span>系统原生桌面背板</span><em class="sw-inh">' +
      (backdropSupported ? "Windows DWM 原生支持" : "当前环境不支持原生背板，已自动降级为网页透明/磨砂") +
      '</em></div><div class="sw-row-r">' +
      '<select data-app-sel="backdrop"' + (backdropSupported ? "" : " disabled") + ">" +
      '<option value="none"' + (deskEff.backdrop === "none" ? " selected" : "") + ">关闭（透明直显壁纸）</option>" +
      '<option value="acrylic"' + (deskEff.backdrop === "acrylic" ? " selected" : "") + ">亚克力 (Acrylic)</option>" +
      '<option value="mica"' + (deskEff.backdrop === "mica" ? " selected" : "") + ">云母 (Mica)</option>" +
      "</select></div></div></div>" +
      '<div class="sw-card-sec" data-kw="全局 默认 卡片 底色 不透明度 磨砂 模糊">' +
      "<h4>全局默认卡片材质（未单独设置的组件默认跟随此处）</h4>" +
      '<div class="sw-row"><div class="sw-row-l"><span>默认卡片底色</span><em class="sw-inh">' + (rawColor ? "自定义" : "默认底色") + '</em></div><div class="sw-row-r">' +
      '<input type="color" class="sw-color" data-app-color="cardBgColor" value="' + esc(colorVal) + '">' +
      (rawColor ? '<button type="button" class="sw-mini" data-app-rst="cardBgColor">恢复默认</button>' : "") +
      "</div></div>" +
      sliderNumRow("cardBgOpacity", "默认卡片底色不透明度", deskEff.cardBgOpacity, 0, 100, "%", "", false) +
      sliderNumRow("cardBlur", "默认网页内背景磨砂强度", deskEff.cardBlur, 0, 100, "%", "", false) +
      blurNote +
      "</div>" +
      '<div class="sw-card-sec" data-kw="全局 默认 形状 圆角 直角 胶囊 圆形 轮廓">' +
      "<h4>全局默认形状与轮廓（默认无阴影）</h4>" +
      '<div class="sw-row"><div class="sw-row-l"><span>默认外形模式</span></div><div class="sw-row-r">' +
      '<select data-app-sel="shapeMode">' +
      '<option value="square"' + (deskEff.shapeMode === "square" ? " selected" : "") + ">直角 (0px)</option>" +
      '<option value="rounded"' + (deskEff.shapeMode === "rounded" ? " selected" : "") + ">连续圆角</option>" +
      '<option value="pill"' + (deskEff.shapeMode === "pill" ? " selected" : "") + ">胶囊形</option>" +
      '<option value="circle"' + (deskEff.shapeMode === "circle" ? " selected" : "") + ">正圆形 (1:1)</option>" +
      '<option value="package"' + (deskEff.shapeMode === "package" ? " selected" : "") + ">组件自带轮廓</option>" +
      "</select></div></div>" +
      (deskEff.shapeMode === "rounded" ? sliderNumRow("radiusPx", "默认圆角半径", deskEff.radiusPx, 0, 64, "px", "", false) : "") +
      '<p class="sw-inh">提示：单个组件的独立外观请在对应组件上右键 →「外观与材质…」或「组件设置…」中单独调整。</p>' +
      "</div>";

    foot.hidden = false;
    foot.innerHTML =
      '<span class="sw-draft-hint">' + (A.isDraftDirty("desktop") ? "实时预览中（点击应用保存并记一步撤销）" : "调整滑条或输入精确数值即可实时预览") + "</span>" +
      '<div class="sw-foot-act">' +
      '<button type="button" data-app-act="resetScope">重置全局默认</button>' +
      '<button type="button" data-app-act="cancel">取消</button>' +
      '<button type="button" class="primary" data-app-act="apply">应用</button>' +
      "</div>";

    const syncSliderAndNum = (field, rawVal) => {
      const lim = field === "radiusPx" ? [0, 64] : [0, 100];
      const n = Math.max(lim[0], Math.min(lim[1], Math.round(Number(rawVal))));
      if (!Number.isFinite(n)) return;
      A.preview("desktop", null, { [field]: n });
      const rng = body.querySelector('[data-app-range="' + field + '"]');
      const num = body.querySelector('[data-app-num="' + field + '"]');
      if (rng) { rng.value = String(n); A.syncRangeVisual(rng); }
      if (num) num.value = String(n);
      const hint = foot.querySelector(".sw-draft-hint");
      if (hint) hint.textContent = "实时预览中（点击应用保存并记一步撤销）";
    };

    body.querySelectorAll("[data-app-range]").forEach((el) => { el.oninput = () => syncSliderAndNum(el.dataset.appRange, el.value); });
    body.querySelectorAll("[data-app-num]").forEach((el) => {
      el.oninput = () => { if (el.value !== "") syncSliderAndNum(el.dataset.appNum, el.value); };
      el.onchange = () => syncSliderAndNum(el.dataset.appNum, el.value || 0);
    });
    body.querySelectorAll("[data-app-sel]").forEach((el) => { el.onchange = () => { A.preview("desktop", null, { [el.dataset.appSel]: el.value }); renderSection(); }; });
    body.querySelectorAll("[data-app-color]").forEach((el) => {
      el.oninput = () => A.preview("desktop", null, { [el.dataset.appColor]: el.value });
      el.onchange = () => renderSection();
    });
    body.querySelectorAll("[data-app-rst]").forEach((el) => { el.onclick = () => { A.resetField("desktop", null, el.dataset.appRst); renderSection(); }; });
    foot.querySelector('[data-app-act="resetScope"]').onclick = () => { A.resetScope("desktop", null); renderSection(); };
    foot.querySelector('[data-app-act="cancel"]').onclick = () => { A.cancelDraft("desktop"); A.beginDraft(); renderSection(); H.toast("已取消外观更改"); };
    foot.querySelector('[data-app-act="apply"]').onclick = () => { A.commitDraft("desktop"); A.beginDraft(); renderSection(); H.toast("外观设置已应用（Ctrl+Z 可一步撤销）"); };
    A.syncAllRanges(body);
  }

  function renderSection() {
    const cats = getCategories();
    const cat = cats.find((c) => c.id === activeCat) || cats[0];
    winEl.querySelector("#sw-cat-title").textContent = cat.label;
    const rstBtn = winEl.querySelector("#sw-reset-sec");
    if (rstBtn) rstBtn.hidden = activeCat === "plugins" || (cat.custom && !cat.custom.reset);
    const body = winEl.querySelector("#sw-content");
    const foot = winEl.querySelector("#sw-foot");
    body.classList.toggle("is-hub", activeCat === "plugins" && !cat.custom);
    foot.hidden = true;
    foot.innerHTML = "";

    if (cat.custom) {
      body.innerHTML = "";
      try {
        cat.custom.render(body, { host: H, foot, searchQuery, refresh: () => renderSection() });
      } catch (err) {
        body.innerHTML = '<div class="sw-warn">自定义设置分类渲染出错：' + esc(String(err)) + "</div>";
      }
      filterRows();
      return;
    }

    if (activeCat === "appearance") {
      renderAppearanceSection(body, foot);
      filterRows();
      return;
    }

    if (activeCat === "general") {
      const cfg = H.shellConfig();
      const prefs = H.prefs();
      const info = H.appInfo() || {};
      const verText = "v" + (info.version || "0.1.0");
      const sdkText = info.sdkVersion || "1.0";
      body.innerHTML =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>桌面标题</span></div><div class="sw-row-r"><input id="sg-title" value="' + esc(prefs.title) + '"></div></div>' +
        '<div class="sw-row"><div class="sw-row-l"><span>勿扰模式</span><em class="sw-inh">暂停临时卡片倒计时与通知气泡</em></div><div class="sw-row-r"><input type="checkbox" class="sw-toggle" id="sg-dnd"' + (prefs.dnd ? " checked" : "") + "></div></div>" +
        (H.isDesktop()
          ? '<div class="sw-row"><div class="sw-row-l"><span>关闭窗口时隐藏到系统托盘</span></div><div class="sw-row-r"><input type="checkbox" class="sw-toggle" id="sg-tray"' + (cfg.closeToTray ? " checked" : "") + "></div></div>"
          : "") +
        '<div class="sw-row" data-kw="版本 内核 引擎 sdk"><div class="sw-row-l"><span>当前版本</span><em class="sw-inh">基础定版 · Pure Rust 原生壳 + 公开组件 SDK v' + esc(sdkText) + '</em></div><div class="sw-row-r"><code id="sg-ver">' + esc(verText) + "</code></div></div>" +
        "</div>";
      body.querySelector("#sg-title").onchange = (e) => H.setAppearance({ title: e.target.value.trim() || "我的桌面" });
      body.querySelector("#sg-dnd").onchange = (e) => H.setDnd(e.target.checked);
      const trayEl = body.querySelector("#sg-tray");
      if (trayEl) trayEl.onchange = (e) => H.setShellConfig({ closeToTray: e.target.checked });
    } else if (activeCat === "window") {
      const cfg = H.shellConfig();
      const layerMode = cfg.layerMode === "desktop" ? "dynamic" : cfg.layerMode || "dynamic";
      const keepShowDesk = cfg.keepOnShowDesktop !== false;
      const showTaskbar = !!cfg.showInTaskbar || layerMode === "normal";
      const cov = cfg.coverage === "workarea_padded" ? "workarea_padded" : "workarea";
      const ctKeyLabel = cfg.clickThroughHotkey && cfg.clickThroughHotkey !== "None" ? cfg.clickThroughHotkey : "托盘菜单";
      const hkLabel = cfg.hotkey && cfg.hotkey !== "None" ? cfg.hotkey : "已禁用";
      const ctHkLabel = cfg.clickThroughHotkey && cfg.clickThroughHotkey !== "None" ? cfg.clickThroughHotkey : "已禁用";
      body.innerHTML =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>窗口层级</span><em class="sw-inh">默认动态桌面层：不强制置顶，切到其他软件自动退到其下方，启动/点击/热键正常唤起</em></div><div class="sw-row-r">' +
        '<select id="sw-layer">' +
        '<option value="dynamic"' + (layerMode === "dynamic" ? " selected" : "") + '>动态桌面层（默认）</option>' +
        '<option value="desktop_pinned"' + (layerMode === "desktop_pinned" ? " selected" : "") + '>固定贴合桌面底层</option>' +
        '<option value="normal"' + (layerMode === "normal" ? " selected" : "") + ">普通应用窗口（任务栏显示）</option>" +
        "</select></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>显示桌面 (Win+D) 时保留可见</span><em class="sw-inh">挂载在系统桌面图标层之上，按 Win+D 显示桌面时不被最小化或藏到壁纸后</em></div><div class="sw-row-r">' +
        '<input type="checkbox" class="sw-toggle" id="sw-showdesk"' + (keepShowDesk ? " checked" : "") + (layerMode === "normal" ? " disabled" : "") + "></div></div>" +
        '<div class="sw-row" data-kw="任务栏 图标 显示"><div class="sw-row-l"><span>在任务栏显示图标</span><em class="sw-inh">实时同步任务栏图标，不闪烁不丢失当前窗口；普通应用窗口模式下始终显示</em></div><div class="sw-row-r">' +
        '<input type="checkbox" class="sw-toggle" id="sw-taskbar"' + (showTaskbar ? " checked" : "") + (layerMode === "normal" ? " disabled" : "") + "></div></div>" +
        '<div class="sw-row" data-kw="点击穿透 鼠标穿透 穿透"><div class="sw-row-l"><span>点击穿透</span><em class="sw-inh">开启后画布与组件鼠标穿透至下层软件（设置等管理窗口不穿透）；穿透点击后方软件保持当前层级不变，新焦点软件移至本层上方时正常覆盖；可按 ' + esc(ctKeyLabel) + ' 随时切换</em></div><div class="sw-row-r">' +
        '<input type="checkbox" class="sw-toggle" id="sw-ct"' + (cfg.clickThrough ? " checked" : "") + "></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>始终置顶</span><em class="sw-inh">仅在明确开启时持续置顶，关闭后立即清除系统置顶属性</em></div><div class="sw-row-r"><input type="checkbox" class="sw-toggle" id="sw-aot"' + (cfg.alwaysOnTop ? " checked" : "") + "></div></div>" +
        '<div class="sw-row" data-kw="屏幕 覆盖 工作区 任务栏 留白"><div class="sw-row-l"><span>屏幕覆盖范围</span><em class="sw-inh">严格避让 Windows 系统任务栏（兼容自动隐藏任务栏），并为后续自定义任务栏保留停靠槽位</em></div><div class="sw-row-r"><select id="sw-cov">' +
        '<option value="workarea"' + (cov === "workarea" ? " selected" : "") + '>铺满工作区（不含系统任务栏 · 默认）</option>' +
        '<option value="workarea_padded"' + (cov === "workarea_padded" ? " selected" : "") + ">工作区留白（四边内缩 8px）</option>" +
        "</select></div></div>" +
        '<div class="sw-row" data-kw="快捷键 热键 显隐 穿透"><div class="sw-row-l"><span>全局与画布快捷键</span><em class="sw-inh">显示 / 隐藏桌面：' + esc(hkLabel) + " · 点击穿透：" + esc(ctHkLabel) + '</em></div><div class="sw-row-r">' +
        '<button type="button" class="sw-mini" id="sw-open-hk">打开快捷键窗口…</button>' +
        "</div></div></div>";
      body.querySelector("#sw-layer").onchange = (e) => { H.setShellConfig({ layerMode: e.target.value, alwaysOnTop: false }); renderSection(); };
      body.querySelector("#sw-showdesk").onchange = (e) => H.setShellConfig({ keepOnShowDesktop: e.target.checked });
      body.querySelector("#sw-taskbar").onchange = (e) => H.setShellConfig({ showInTaskbar: e.target.checked });
      body.querySelector("#sw-ct").onchange = (e) => H.setShellConfig({ clickThrough: e.target.checked });
      body.querySelector("#sw-aot").onchange = (e) => H.setShellConfig({ alwaysOnTop: e.target.checked });
      body.querySelector("#sw-cov").onchange = (e) => H.setShellConfig({ coverage: e.target.value });
      body.querySelector("#sw-open-hk").onclick = () => { const sw = H.shortcutsWindow(); if (sw) sw.open(); };
    } else if (activeCat === "input") {
      const b = B.get();
      const conflicts = B.detectConflicts(b);
      const conflictFields = new Set(conflicts.flatMap((c) => c.fields));
      const conflictHtml = conflicts.length ? '<div class="sw-warn">' + conflicts.map((c) => "<div>" + esc(c.message) + "</div>").join("") + "</div>" : "";
      const sel = (field, opts) =>
        '<select data-inp="' + field + '" class="' + (conflictFields.has(field) ? "is-conflict" : "") + '">' +
        opts.map(([v, t]) => '<option value="' + v + '"' + (b[field] === v ? " selected" : "") + ">" + t + "</option>").join("") +
        "</select>";

      body.innerHTML =
        conflictHtml +
        '<div class="sw-card-sec"><h4>鼠标与画布手势</h4>' +
        '<div class="sw-row"><div class="sw-row-l"><span>空白处左键拖动</span><em class="sw-inh">默认框选；Shift 追加，空白单击取消选择</em></div><div class="sw-row-r">' +
        sel("emptyLeftDrag", [["select", "框选（默认）"], ["pan", "平移画布"], ["none", "无动作"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>修饰键 + 左键平移</span></div><div class="sw-row-r">' +
        sel("panModifierDrag", [["Alt+Left", "Alt + 左键（默认）"], ["Space+Left", "Space + 左键"], ["Ctrl+Alt+Left", "Ctrl+Alt + 左键"], ["None", "禁用"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>按住中键拖动</span></div><div class="sw-row-r">' +
        sel("middleDrag", [["pan", "平移画布（默认）"], ["none", "无动作"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>普通滚轮动作</span><em class="sw-inh">始终优先滚动卡片内部可滚区域</em></div><div class="sw-row-r">' +
        sel("wheelAction", [["none", "不移动画布（默认）"], ["pan", "平移画布"], ["zoom", "缩放画布"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>指针中心缩放修饰键</span></div><div class="sw-row-r">' +
        sel("zoomWheelModifier", [["Ctrl", "Ctrl + 滚轮（默认）"], ["Alt", "Alt + 滚轮"], ["Shift", "Shift + 滚轮"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>编组内单选修饰键</span><em class="sw-inh">已从 Alt 迁移，避免与平移冲突</em></div><div class="sw-row-r">' +
        sel("groupSingleModifier", [["Ctrl", "Ctrl（默认）"], ["Meta", "Win / Meta"], ["Alt", "Alt"]]) + "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>拖拽临时关闭吸附键</span></div><div class="sw-row-r">' +
        sel("snapBypassModifier", [["Shift", "Shift（默认）"], ["Ctrl", "Ctrl"], ["Alt", "Alt"], ["None", "禁用"]]) + "</div></div>" +
        "</div>" +
        '<div class="sw-card-sec" data-kw="快捷键 热键 显隐 穿透 撤销 重做"><h4>快捷键管理</h4>' +
        '<div class="sw-row"><div class="sw-row-l"><span>独立快捷键窗口</span><em class="sw-inh">统一自定义系统显隐桌面、切换点击穿透以及全部桌面画布快捷键</em></div><div class="sw-row-r">' +
        '<button type="button" class="sw-mini" id="sw-open-shortcuts">打开快捷键窗口…</button>' +
        "</div></div></div>";

      body.querySelectorAll("[data-inp]").forEach((el) => { el.onchange = () => { B.set({ [el.dataset.inp]: el.value }); renderSection(); }; });
      body.querySelector("#sw-open-shortcuts").onclick = () => { const sw = H.shortcutsWindow(); if (sw) sw.open(); };
    } else if (activeCat === "canvas") {
      const prefs = H.prefs();
      const snap = prefs.snapLevel || "gentle";
      body.innerHTML =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>拖拽吸附强度</span></div><div class="sw-row-r"><select id="sc-snap">' +
        '<option value="off"' + (snap === "off" ? " selected" : "") + '>关闭</option>' +
        '<option value="gentle"' + (snap === "gentle" ? " selected" : "") + '>轻柔 · 4px</option>' +
        '<option value="normal"' + (snap === "normal" ? " selected" : "") + '>标准 · 6px</option>' +
        '<option value="strong"' + (snap === "strong" ? " selected" : "") + ">强 · 9px</option>" +
        "</select></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>避让与排列间距</span></div><div class="sw-row-r">' +
        '<input type="range" class="sw-range" id="sc-gap" min="6" max="32" step="1" value="' + prefs.gap + '">' +
        '<input type="number" class="sw-num" id="sc-gap-n" min="6" max="32" step="1" value="' + prefs.gap + '"><span class="sw-unit">px</span></div></div>' +
        '<div class="sw-row"><div class="sw-row-l"><span>背景点阵</span></div><div class="sw-row-r"><input type="checkbox" class="sw-toggle" id="sc-dots"' + (prefs.dots ? " checked" : "") + "></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>视口缩放（当前 ' + Math.round(P.scale() * 100) + '%）</span></div><div class="sw-row-r">' +
        '<button type="button" id="sc-100">恢复 100%</button><button type="button" id="sc-fit">显示全部</button></div></div></div>';
      body.querySelector("#sc-snap").onchange = (e) => H.setAppearance({ snapLevel: e.target.value });
      const gapRng = body.querySelector("#sc-gap");
      const syncGap = (v) => {
        const n = Math.max(6, Math.min(32, Math.round(Number(v) || 16)));
        gapRng.value = n;
        A.syncRangeVisual(gapRng);
        body.querySelector("#sc-gap-n").value = n;
        H.setAppearance({ gap: n });
      };
      gapRng.oninput = (e) => syncGap(e.target.value);
      body.querySelector("#sc-gap-n").onchange = (e) => syncGap(e.target.value);
      A.syncAllRanges(body);
      body.querySelector("#sc-dots").onchange = (e) => H.setAppearance({ dots: e.target.checked });
      body.querySelector("#sc-100").onclick = () => { P.zoom(1); renderSection(); };
      body.querySelector("#sc-fit").onclick = () => { P.fit(D.all()); renderSection(); };
    } else if (activeCat === "plugins") {
      const cm = H.componentManager();
      if (cm) cm.render(body, searchQuery);
      return;
    } else if (activeCat === "sources") {
      const rules = H.prefs().sourceRules || D.defaultSourceRules();
      if (!rules[activeSrc]) activeSrc = "default";
      const cur = rules[activeSrc];
      body.innerHTML =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>来源类型</span></div><div class="sw-row-r"><select id="ss-key">' +
        Object.entries(rules).map(([k, r]) => '<option value="' + esc(k) + '"' + (k === activeSrc ? " selected" : "") + ">" + esc(r.label || k) + "</option>").join("") +
        "</select></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>优先落位方位</span></div><div class="sw-row-r"><div class="compass-pad">' +
        COMPASS.map(([dir, arr, lb]) => '<button type="button" class="compass-btn' + (cur.dir === dir ? " active" : "") + '" data-ss-dir="' + dir + '" title="' + lb + '">' + arr + "</button>").join("") +
        "</div></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>入场动效</span></div><div class="sw-row-r"><select id="ss-anim">' +
        [["glide", "方位滑入"], ["pop", "轻弹浮现"], ["flip", "磁贴翻入"], ["fade", "静默渐显"]].map(([v, t]) => '<option value="' + v + '"' + (cur.anim === v ? " selected" : "") + ">" + t + "</option>").join("") +
        "</select></div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>默认保留</span></div><div class="sw-row-r"><select id="ss-ret">' +
        [["inherit", "遵循卡片自身"], ["30", "临时 30 秒"], ["60", "临时 60 秒"], ["pin", "默认常驻"]].map(([v, t]) => '<option value="' + v + '"' + ((cur.retention || "inherit") === v ? " selected" : "") + ">" + t + "</option>").join("") +
        "</select></div></div></div>";
      const saveR = (patch) => H.setAppearance({ sourceRules: { [activeSrc]: { ...cur, ...patch } } });
      body.querySelector("#ss-key").onchange = (e) => { activeSrc = e.target.value; renderSection(); };
      body.querySelectorAll("[data-ss-dir]").forEach((b) => { b.onclick = () => { saveR({ dir: b.dataset.ssDir }); renderSection(); }; });
      body.querySelector("#ss-anim").onchange = (e) => saveR({ anim: e.target.value });
      body.querySelector("#ss-ret").onchange = (e) => saveR({ retention: e.target.value });
    } else if (activeCat === "data") {
      const info = H.appInfo();
      const dataDir = (info && info.dataDir) || "浏览器本地存储";
      body.innerHTML =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>数据目录</span><em class="sw-inh">' + esc(dataDir) + '</em></div><div class="sw-row-r">' +
        (H.isDesktop() ? '<button type="button" id="sd-open-dir">打开目录</button>' : "") +
        "</div></div>" +
        '<div class="sw-row"><div class="sw-row-l"><span>导出桌面与设置备份</span><em class="sw-inh">保存为独立 JSON 快照</em></div><div class="sw-row-r"><button type="button" id="sd-export">导出备份</button></div></div>' +
        '<div class="sw-row"><div class="sw-row-l"><span>从备份文件恢复</span></div><div class="sw-row-r"><button type="button" id="sd-import">导入备份</button><input type="file" id="sd-file" accept=".json" hidden></div></div>' +
        '<div class="sw-row"><div class="sw-row-l"><span>重置默认桌面排列</span></div><div class="sw-row-r"><button type="button" class="danger" id="sd-relayout">恢复初始位置</button></div></div></div>';
      const openDir = body.querySelector("#sd-open-dir");
      if (openDir) openDir.onclick = () => H.openPluginsDir();
      body.querySelector("#sd-export").onclick = () => {
        const dump = JSON.stringify({ prefs: H.prefs(), shell: H.shellConfig(), cards: D.all(), exportedAt: new Date().toISOString() }, null, 2);
        const blob = new Blob([dump], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "ambient-board-backup.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        H.toast("已导出备份 JSON");
      };
      const fIn = body.querySelector("#sd-file");
      body.querySelector("#sd-import").onclick = () => fIn.click();
      fIn.onchange = async () => {
        if (!fIn.files.length) return;
        try {
          const parsed = JSON.parse(await fIn.files[0].text());
          if (parsed.prefs) H.setAppearance(parsed.prefs);
          if (Array.isArray(parsed.cards)) D.restoreSnapshot({ customized: true, cards: parsed.cards });
          A.applyAll();
          H.toast("已恢复备份");
        } catch {
          H.toast("备份文件格式无效");
        }
      };
      body.querySelector("#sd-relayout").onclick = () => { const lc = H.localCards(); if (lc) lc.layout(); D.saveNow(); H.toast("已恢复初始桌面排列"); };
    }

    filterRows();
  }

  function resetCurrentSection() {
    const cat = getCategories().find((c) => c.id === activeCat);
    if (cat && cat.custom && cat.custom.reset) {
      cat.custom.reset();
    } else if (activeCat === "general") {
      H.setAppearance({ title: "我的桌面", dnd: false });
      H.setShellConfig({ closeToTray: true });
    } else if (activeCat === "window") {
      H.setShellConfig({
        layerMode: "dynamic",
        keepOnShowDesktop: true,
        showInTaskbar: false,
        clickThrough: false,
        alwaysOnTop: false,
        peekEnabled: false,
        coverage: "workarea",
      });
    } else if (activeCat === "input") {
      B.reset();
    } else if (activeCat === "canvas") {
      H.setAppearance({ snapLevel: "gentle", gap: 16, dots: true });
      P.zoom(1);
    } else if (activeCat === "appearance") {
      A.resetScope("desktop", null);
    } else if (activeCat === "sources") {
      H.setAppearance({ sourceRules: D.defaultSourceRules() });
    }
    renderSection();
    H.toast("已恢复本页默认设置");
  }

  function renderAll() {
    ensureWindow();
    renderNav();
    renderSection();
  }

  function open(category = "window") {
    const dm = H.desktopMenu();
    if (dm) dm.hide();
    ensureWindow();
    placeWindowInitially();
    const cats = getCategories();
    activeCat = cats.some((c) => c.id === category) ? category : "window";
    if (activeCat === "appearance") A.beginDraft();
    winEl.hidden = false;
    renderAll();
    const ws = H.windowStack();
    if (ws) ws.bringToFront(winEl);
  }

  function close() {
    if (!winEl || winEl.hidden) return;
    if (A.isDraftDirty("desktop")) A.cancelDraft("desktop");
    else if (A.hasDraft() && !A.isDraftDirty()) A.cancelDraft();
    winEl.hidden = true;
    const ws = H.windowStack();
    if (ws) ws.notifyClosed(winEl);
  }

  function refresh() {
    if (winEl && !winEl.hidden) renderAll();
  }

  function isOpen() {
    return !!(winEl && !winEl.hidden);
  }

  ctx.settings.registerProvider({ priority: 10, open, close, refresh, isOpen });

  ctx.onCleanup(() => {
    if (onDocKeydown) {
      document.removeEventListener("keydown", onDocKeydown);
      onDocKeydown = null;
    }
    close();
    if (winEl) {
      winEl.remove();
      winEl = null;
    }
  });
});
