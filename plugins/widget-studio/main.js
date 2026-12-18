/* Ambient Board v4.0 — Widget Studio: Copy as My Widget -> Edit -> Live Preview -> Save & Place
 * Lets users clone bundled or custom widgets without copying native permissions or personal data,
 * tweak skin/template/CSS with isolated real-time preview, roll back errors, and place on desktop.
 */
AmbientShell.definePlugin("widget-studio", (ctx) => {
  "use strict";

  if (!ctx.hasScope("shell:settings")) return;
  const D = Desk;
  const P = Plane;
  const SDK = AmbientSDK.v1;
  const { esc, icon } = D;

  let winEl = null;
  let initializedPos = false;
  let draftSpec = null;
  let activeSkinKey = "__base__";
  let previewSkin = "default";
  let previewHandle = null;

  function ensureWindow() {
    if (winEl) return winEl;
    winEl = document.getElementById("studio-win");
    if (!winEl) {
      winEl = document.createElement("section");
      winEl.id = "studio-win";
      winEl.hidden = true;
      winEl.setAttribute("role", "dialog");
      winEl.setAttribute("aria-label", "我的组件工坊");
      document.body.append(winEl);
    }
    return winEl;
  }

  function cleanupPreview() {
    try {
      if (previewHandle && typeof previewHandle.unmount === "function") previewHandle.unmount();
      else if (typeof previewHandle === "function") previewHandle();
    } catch {}
    previewHandle = null;
    const oldSt = document.getElementById("ws-preview-style");
    if (oldSt) oldSt.remove();
  }

  function renderPreview() {
    if (!winEl || !draftSpec) return;
    cleanupPreview();
    const box = winEl.querySelector("#ws-preview-card");
    const errEl = winEl.querySelector("#ws-err");
    if (!box) return;

    let manifest = {};
    let schema = { fields: [] };
    try {
      manifest = JSON.parse(draftSpec.manifestRaw || "{}");
    } catch (e) {
      errEl.textContent = "manifest.json 格式错误: " + e.message;
      errEl.hidden = false;
      return;
    }
    try {
      schema = JSON.parse(draftSpec.schemaRaw || "{}");
    } catch (e) {
      errEl.textContent = "settings.schema.json 格式错误: " + e.message;
      errEl.hidden = false;
      return;
    }

    const compiled = SDK.compileWidget("__ws_preview__", draftSpec.jsCode, draftSpec.viewRaw);
    if (compiled.error || !compiled.def) {
      errEl.textContent = "脚本校验失败: " + (compiled.error || "缺少 mount");
      errEl.hidden = false;
      box.querySelector(".surface-body").innerHTML = '<div class="plugin-dormant"><strong>预览编译出错</strong><small>' + esc(compiled.error) + "</small></div>";
      return;
    }
    errEl.hidden = true;

    const skinId = previewSkin || manifest.defaultSkin || "default";
    box.dataset.widgetPkg = "__ws_preview__";
    box.dataset.widgetSkin = skinId;
    box.style.width = Math.min(340, Number(manifest.defaultW) || 300) + "px";
    box.style.height = Math.min(240, Number(manifest.defaultH) || 200) + "px";

    const fakePkg = { id: "__ws_preview__", manifest };
    const basePrefix = '.surface-card[data-widget-pkg="__ws_preview__"]';
    const skinPrefix = basePrefix + '[data-widget-skin="' + skinId + '"]';
    const cssText =
      SDK.scopeCss(draftSpec.cssCode || "", basePrefix, fakePkg) +
      "\n" +
      SDK.scopeCss((draftSpec.skins && draftSpec.skins[skinId]) || "", skinPrefix, fakePkg);
    const st = document.createElement("style");
    st.id = "ws-preview-style";
    st.textContent = cssText;
    document.head.appendChild(st);

    const bodyEl = box.querySelector(".surface-body");
    bodyEl.innerHTML = "";
    const previewData = { value: "这是预览区的临时示例内容（不会复制真实便签数据）", updated: Date.now() };
    const ctx = {
      apiVersion: "1.0",
      instanceId: "__ws_preview__",
      packageId: draftSpec.id,
      size: { w: Number(manifest.defaultW) || 300, h: Number(manifest.defaultH) || 200 },
      getSkin: () => skinId,
      getConfig: () => SchemaForm.defaultsFromSchema(schema),
      data: {
        get: () => ({ ...previewData }),
        set: (p) => Object.assign(previewData, p),
      },
      ui: {
        esc: D.esc,
        icon: D.icon,
        toast: D.toast,
        assetUrl: (rel) => {
          const baseOrigin = (D.appInfo && D.appInfo.bundledOrigin) || "bundled/";
          const basePkg = manifest.baseAssetPkg || draftSpec.id;
          return baseOrigin + "widgets/" + basePkg + "/" + String(rel || "").replace(/^\/+/, "");
        },
      },
      capabilities: { has: () => false },
      net: { async fetchText() { return { ok: false, error: "自制组件默认不具备原生网络权限" }; } },
    };

    try {
      previewHandle = compiled.def.mount(bodyEl, ctx);
    } catch (err) {
      errEl.textContent = "运行出错: " + String(err);
      errEl.hidden = false;
      bodyEl.innerHTML = '<div class="plugin-dormant"><strong>预览运行出错</strong><small>' + esc(String(err)) + "</small></div>";
    }
  }

  function renderStudio() {
    ensureWindow();
    const manifest = (() => {
      try { return JSON.parse(draftSpec.manifestRaw || "{}"); } catch { return {}; }
    })();
    const skinNames = Object.keys(draftSpec.skins || {});
    if (previewSkin === "default" && manifest.defaultSkin) previewSkin = manifest.defaultSkin;
    const existingPkg = SDK.getPackage(draftSpec.id);
    const cssEditing = activeSkinKey === "__base__" ? draftSpec.cssCode : (draftSpec.skins[activeSkinKey] || "");

    if (!initializedPos) {
      initializedPos = true;
      const w = Math.min(960, Math.max(720, innerWidth - 40));
      const h = Math.min(640, Math.max(480, innerHeight - 40));
      winEl.style.width = w + "px";
      winEl.style.height = h + "px";
      const stagger = window.SettingsPanel && SettingsPanel.isOpen();
      const ox = stagger ? 24 : 0;
      const oy = stagger ? 20 : 0;
      winEl.style.left = P.clamp(Math.round((innerWidth - w) / 2) + ox, 12, Math.max(12, innerWidth - w - 12)) + "px";
      winEl.style.top = P.clamp(Math.round((innerHeight - h) / 2) + oy, 12, Math.max(12, innerHeight - h - 12)) + "px";
    }

    winEl.innerHTML =
      '<div class="sw-head" id="ws-drag">' +
      '<div class="sw-title">' + icon("Sparkles", 16) + '<strong>我的组件工坊（仅复制可编辑资源，不复制原生权限与个人内容）</strong></div>' +
      '<button type="button" class="sw-close" id="ws-close" title="关闭">' + icon("X", 16) + "</button>" +
      "</div>" +
      '<div class="ws-grid">' +
      '<div class="ws-editor">' +
      '<div class="pc-grid2">' +
      '<label><span>组件 ID（独立保存）</span><input id="ws-id" value="' + esc(draftSpec.id) + '" pattern="[a-z0-9_.\\-]{2,48}"></label>' +
      '<label><span>组件名称</span><input id="ws-name" value="' + esc(draftSpec.name) + '"></label>' +
      "</div>" +
      '<div class="ws-bar">' +
      '<label class="row" style="gap:8px"><span>正在编辑样式</span><select id="ws-css-sel">' +
      '<option value="__base__"' + (activeSkinKey === "__base__" ? " selected" : "") + ">基础 style.css</option>" +
      skinNames.map((k) => '<option value="' + esc(k) + '"' + (activeSkinKey === k ? " selected" : "") + ">皮肤 skins/" + esc(k) + ".css</option>").join("") +
      "</select></label>" +
      '<label class="row" style="gap:8px"><span>预览皮肤</span><select id="ws-prev-skin">' +
      (skinNames.length ? skinNames : ["default"]).map((k) => '<option value="' + esc(k) + '"' + (previewSkin === k ? " selected" : "") + ">" + esc(k) + "</option>").join("") +
      "</select></label>" +
      "</div>" +
      '<label class="ws-code-lb"><span>CSS 样式（自动隔离在当前组件作用域内）</span><textarea id="ws-css" class="pc-code" spellcheck="false">' + esc(cssEditing) + "</textarea></label>" +
      '<label class="ws-code-lb"><span>脚本入口 (main.js)</span><textarea id="ws-js" class="pc-code" spellcheck="false">' + esc(draftSpec.jsCode) + "</textarea></label>" +
      '<p class="sw-warn" id="ws-err" hidden></p>' +
      "</div>" +
      '<div class="ws-preview-pane">' +
      '<div class="ws-prev-head"><span>实时沙盒预览</span><button type="button" class="sw-mini" id="ws-reload">刷新预览</button></div>' +
      '<div class="ws-stage"><article class="surface-card" id="ws-preview-card" style="position:relative;cursor:default"><div class="surface-bg" aria-hidden="true"></div><div class="surface-body"></div></article></div>' +
      '<div class="ws-prev-meta">权限：<code>[]</code>（无原生授权） · 独立包目录：<code>widgets/' + esc(draftSpec.id) + "</code></div>" +
      "</div></div>" +
      '<div class="sw-foot">' +
      '<div class="sw-foot-act">' +
      (existingPkg && existingPkg.hasRollback ? '<button type="button" id="ws-rollback">回滚上一版</button>' : "") +
      "</div>" +
      '<div class="sw-foot-act">' +
      '<button type="button" id="ws-cancel">取消</button>' +
      '<button type="button" id="ws-save">另存为我的组件</button>' +
      '<button type="button" class="primary" id="ws-save-place">另存并放上桌面</button>' +
      "</div></div>";

    const syncManifestIdentity = () => {
      try {
        const m = JSON.parse(draftSpec.manifestRaw || "{}");
        m.id = draftSpec.id;
        m.name = draftSpec.name;
        m.defaultSkin = previewSkin;
        m.source = "user";
        m.trusted = false;
        m.capabilities = [];
        draftSpec.manifestRaw = JSON.stringify(m, null, 2);
      } catch {}
    };

    const head = winEl.querySelector("#ws-drag");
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
      document.addEventListener("pointermove", onMove, { signal: ctx.signal });
      document.addEventListener("pointerup", onUp, { signal: ctx.signal });
    });

    winEl.querySelector("#ws-close").onclick = close;
    winEl.querySelector("#ws-cancel").onclick = close;
    winEl.querySelector("#ws-id").oninput = (e) => { draftSpec.id = e.target.value.trim().toLowerCase(); syncManifestIdentity(); };
    winEl.querySelector("#ws-name").oninput = (e) => { draftSpec.name = e.target.value.trim(); syncManifestIdentity(); };
    winEl.querySelector("#ws-css-sel").onchange = (e) => { activeSkinKey = e.target.value; renderStudio(); };
    winEl.querySelector("#ws-prev-skin").onchange = (e) => { previewSkin = e.target.value; syncManifestIdentity(); renderPreview(); };
    winEl.querySelector("#ws-css").oninput = (e) => {
      if (activeSkinKey === "__base__") draftSpec.cssCode = e.target.value;
      else draftSpec.skins[activeSkinKey] = e.target.value;
      renderPreview();
    };
    winEl.querySelector("#ws-js").oninput = (e) => {
      draftSpec.jsCode = e.target.value;
      renderPreview();
    };
    winEl.querySelector("#ws-reload").onclick = renderPreview;

    const rbBtn = winEl.querySelector("#ws-rollback");
    if (rbBtn) {
      rbBtn.onclick = async () => {
        const res = await SDK.rollbackUserWidget(draftSpec.id);
        if (res.ok) {
          openEdit(draftSpec.id);
        }
      };
    }

    const doSave = async (placeOnDesktop) => {
      syncManifestIdentity();
      const res = await SDK.saveUserWidget(draftSpec);
      if (!res.ok) {
        const errEl = winEl.querySelector("#ws-err");
        errEl.textContent = res.error || "保存失败";
        errEl.hidden = false;
        return;
      }
      if (placeOnDesktop) {
        SDK.addWidgetInstance(res.id, { skin: previewSkin, focus: true });
        D.toast("已另存并放到桌面：" + draftSpec.name);
      } else {
        D.toast("已保存我的组件：" + draftSpec.name);
      }
      if (window.SettingsPanel && SettingsPanel.refresh) SettingsPanel.refresh();
      close();
    };
    winEl.querySelector("#ws-save").onclick = () => doSave(false);
    winEl.querySelector("#ws-save-place").onclick = () => doSave(true);

    winEl.hidden = false;
    renderPreview();
    if (window.WindowStack) WindowStack.bringToFront(winEl);
  }

  function openClone(srcPkgId) {
    DesktopMenu.hide();
    const spec = SDK.buildCloneSpec(srcPkgId);
    if (!spec) {
      D.toast("找不到要复制的组件包");
      return;
    }
    draftSpec = spec;
    activeSkinKey = "__base__";
    previewSkin = "default";
    renderStudio();
  }

  function openEdit(pkgId) {
    DesktopMenu.hide();
    const pkg = SDK.getPackage(pkgId);
    if (!pkg || pkg.source !== "user") {
      openClone(pkgId);
      return;
    }
    draftSpec = {
      id: pkg.id,
      name: pkg.name,
      description: pkg.description,
      manifestRaw: pkg.manifestRaw,
      schemaRaw: pkg.schemaRaw,
      viewRaw: pkg.viewRaw,
      jsCode: pkg.jsCode,
      cssCode: pkg.cssCode,
      skins: { ...pkg.skins },
    };
    activeSkinKey = "__base__";
    previewSkin = (pkg.manifest && pkg.manifest.defaultSkin) || "default";
    renderStudio();
  }

  function close() {
    cleanupPreview();
    if (!winEl || winEl.hidden) return;
    winEl.hidden = true;
    if (window.WindowStack) WindowStack.notifyClosed(winEl);
  }

  const provider = {
    openClone,
    openEdit,
    close,
    isOpen: () => !!(winEl && !winEl.hidden),
  };
  ctx.services.provide("shell.widget-studio", provider);
  ctx.onCleanup(() => {
    close();
    winEl?.remove();
  });
});
