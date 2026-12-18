/* Ambient Board Public Widget SDK v1 (window.AmbientSDK)
 * Unified contract used identically by bundled default widgets AND user-cloned/authored widgets:
 *   - Instance-scoped CSS isolation (never leaks across widgets)
 *   - Per-instance content data channel (data/<instance-id>/state.json), decoupled from layout Undo
 *   - Strict capability enforcement: user clones NEVER inherit bundled trust or native grants
 *   - Error boundaries with inline recovery (rollback / reload / disable)
 */
(function () {
  "use strict";

  const WEB_USER_WIDGETS_KEY = "ambient.v4.userWidgets";
  const WEB_USER_WIDGETS_PREV_KEY = "ambient.v4.userWidgetsPrev";
  const WEB_WIDGET_ENABLED_KEY = "ambient.v4.widgetEnabled";
  const WEB_INSTANCE_DATA_KEY = "ambient.v4.instanceData";

  const packages = new Map(); // pkgId -> compiled package record
  const mounted = new Map(); // surfaceId -> { pkgId, skin, handle, ctx }
  const instanceData = new Map(); // instanceId -> plain object
  let nativeBridge = null;
  let pendingDef = null;

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }
  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function bundledBaseUrl() {
    if (window.Desk && Desk.appInfo && Desk.appInfo.bundledOrigin) {
      return Desk.appInfo.bundledOrigin;
    }
    return "bundled/";
  }

  function resolveAssetUrl(pkg, relPath) {
    const clean = String(relPath || "").replace(/^\/+/, "");
    const assetPkg = (pkg && pkg.manifest && pkg.manifest.baseAssetPkg) || (pkg && pkg.id) || "";
    return bundledBaseUrl() + "widgets/" + assetPkg + "/" + clean;
  }

  // Scopes every rule in a widget's CSS strictly inside `prefix` so styles NEVER pollute other cards!
  function scopeCss(cssText, prefix, pkg) {
    if (!cssText || !cssText.trim()) return "";
    const rewritten = String(cssText).replace(/url\(\s*["']?(assets\/[^"')]+)["']?\s*\)/gi, (_, rel) => {
      return 'url("' + resolveAssetUrl(pkg, rel) + '")';
    });
    const out = [];
    let i = 0;
    const n = rewritten.length;
    while (i < n) {
      while (i < n && /\s/.test(rewritten[i])) i++;
      if (i >= n) break;
      if (rewritten[i] === "/" && rewritten[i + 1] === "*") {
        const end = rewritten.indexOf("*/", i + 2);
        i = end < 0 ? n : end + 2;
        continue;
      }
      if (rewritten[i] === "@") {
        const brace = rewritten.indexOf("{", i);
        const semi = rewritten.indexOf(";", i);
        if (semi >= 0 && (brace < 0 || semi < brace)) {
          out.push(rewritten.slice(i, semi + 1));
          i = semi + 1;
          continue;
        }
        if (brace < 0) break;
        const header = rewritten.slice(i, brace).trim();
        let depth = 1, j = brace + 1;
        while (j < n && depth > 0) {
          if (rewritten[j] === "{") depth++;
          else if (rewritten[j] === "}") depth--;
          j++;
        }
        const inner = rewritten.slice(brace + 1, j - 1);
        if (/^@(media|supports|container)\b/i.test(header)) {
          out.push(header + " {\n" + scopeCss(inner, prefix, pkg) + "\n}");
        } else {
          out.push(header + " {" + inner + "}");
        }
        i = j;
        continue;
      }
      const brace = rewritten.indexOf("{", i);
      if (brace < 0) break;
      const selRaw = rewritten.slice(i, brace).trim();
      let depth = 1, j = brace + 1;
      while (j < n && depth > 0) {
        if (rewritten[j] === "{") depth++;
        else if (rewritten[j] === "}") depth--;
        j++;
      }
      const body = rewritten.slice(brace + 1, j - 1);
      if (selRaw) {
        const scopedSel = selRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => (s.startsWith(":host") ? s.replace(/^:host/, prefix) : prefix + " " + s))
          .join(", ");
        out.push(scopedSel + " {" + body + "}");
      }
      i = j;
    }
    return out.join("\n");
  }

  function injectPackageStyles(pkg) {
    document.querySelectorAll('style[data-widget-style="' + CSS.escape(pkg.id) + '"]').forEach((el) => el.remove());
    if (!pkg.enabled) return;
    const basePrefix = '.surface-card[data-widget-pkg="' + pkg.id + '"]';
    let combined = scopeCss(pkg.cssCode, basePrefix, pkg);
    for (const [skinId, skinCss] of Object.entries(pkg.skins || {})) {
      const skinPrefix = '.surface-card[data-widget-pkg="' + pkg.id + '"][data-widget-skin="' + skinId + '"]';
      combined += "\n" + scopeCss(skinCss, skinPrefix, pkg);
    }
    if (combined.trim()) {
      const st = document.createElement("style");
      st.dataset.widgetStyle = pkg.id;
      st.textContent = combined;
      document.head.appendChild(st);
    }
  }

  function defineWidget(_id, definition) {
    if (definition && typeof definition === "object") {
      pendingDef = definition;
    }
  }

  function compileWidget(pkgId, jsCode, viewRaw) {
    if (jsCode && jsCode.trim()) {
      pendingDef = null;
      try {
        const fn = new Function("AmbientSDK", jsCode + "\n//# sourceURL=widget://" + pkgId + "/main.js");
        fn(window.AmbientSDK);
        if (!pendingDef || typeof pendingDef.mount !== "function") {
          return { def: null, error: "入口脚本未调用 AmbientSDK.v1.defineWidget(..., { mount })" };
        }
        return { def: pendingDef, error: "" };
      } catch (err) {
        return { def: null, error: String(err) };
      } finally {
        pendingDef = null;
      }
    }
    if (viewRaw && viewRaw.trim()) {
      try {
        const viewTree = JSON.parse(viewRaw);
        return {
          def: {
            mount(el, ctx) {
              const render = () => {
                el.innerHTML = AmbientRenderer.renderSurfaceBody({
                  id: ctx.instanceId,
                  title: ctx.packageId,
                  w: ctx.size.w,
                  h: ctx.size.h,
                  state: { ...ctx.getConfig(), ...ctx.data.get() },
                  view: viewTree,
                });
              };
              render();
              return { update: render };
            },
          },
          error: "",
        };
      } catch (err) {
        return { def: null, error: "view.json 解析失败: " + err.message };
      }
    }
    return { def: null, error: "组件包缺少 main.js 或 view.json" };
  }

  function registerPackage(raw) {
    const manifest = safeParse(raw.manifestRaw, {});
    const schema = safeParse(raw.schemaRaw, { fields: [] });
    const id = String(raw.id || manifest.id || "").trim().toLowerCase();
    if (!id) return null;
    const isUser = raw.source === "user";
    const compiled = raw.enabled === false ? { def: null, error: "" } : compileWidget(id, raw.jsCode || "", raw.viewRaw || "");
    const pkg = {
      id,
      name: String(raw.name || manifest.name || id),
      version: String(raw.version || manifest.version || "1.0.0"),
      description: String(raw.description || manifest.description || ""),
      source: isUser ? "user" : "bundled",
      trusted: !isUser && !!raw.trusted,
      enabled: raw.enabled !== false,
      capabilities: !isUser && Array.isArray(raw.capabilities) ? [...raw.capabilities] : [],
      hasRollback: !!raw.hasRollback,
      manifest,
      defaultAppearance: manifest.defaultAppearance || null,
      schema,
      manifestRaw: raw.manifestRaw || JSON.stringify(manifest, null, 2),
      schemaRaw: raw.schemaRaw || JSON.stringify(schema, null, 2),
      viewRaw: raw.viewRaw || "",
      jsCode: raw.jsCode || "",
      cssCode: raw.cssCode || "",
      skins: { ...(raw.skins || {}) },
      def: compiled.def,
      compileError: compiled.error,
    };
    packages.set(id, pkg);
    injectPackageStyles(pkg);
    return pkg;
  }

  function getInstanceData(instanceId) {
    if (!instanceData.has(instanceId)) instanceData.set(instanceId, {});
    return instanceData.get(instanceId);
  }

  function setInstanceData(instanceId, patch, replace = false) {
    const prev = getInstanceData(instanceId);
    const next = replace ? { ...(patch || {}) } : { ...prev, ...(patch || {}) };
    instanceData.set(instanceId, next);
    if (nativeBridge && typeof nativeBridge.saveInstanceData === "function") {
      nativeBridge.saveInstanceData(instanceId, JSON.stringify(next));
    } else {
      const all = loadJson(WEB_INSTANCE_DATA_KEY, {});
      all[instanceId] = next;
      saveJson(WEB_INSTANCE_DATA_KEY, all);
    }
    return next;
  }

  function unmountSurface(surfaceId) {
    const rec = mounted.get(surfaceId);
    if (!rec) return;
    mounted.delete(surfaceId);
    rec.lifetime.abort();
    try {
      if (rec.handle && typeof rec.handle.unmount === "function") rec.handle.unmount();
      else if (typeof rec.handle === "function") rec.handle();
    } catch {}
  }

  function renderErrorCard(surface, pkg, bodyEl, errMsg) {
    const D = window.Desk;
    bodyEl.innerHTML =
      '<div class="plugin-dormant pkg-err-box">' +
      "<strong>" + D.esc(pkg ? pkg.name : surface.packageId) + " · 加载异常</strong>" +
      "<small>" + D.esc(errMsg) + "</small>" +
      '<div class="pkg-err-act">' +
      (pkg && pkg.hasRollback ? '<button type="button" data-pkg-act="rollback">回滚上一版</button>' : "") +
      '<button type="button" data-pkg-act="reload">重新加载</button>' +
      (pkg ? '<button type="button" data-pkg-act="disable">停用此包</button>' : "") +
      "</div></div>";
    const rb = bodyEl.querySelector('[data-pkg-act="rollback"]');
    if (rb) rb.onclick = () => rollbackUserWidget(pkg.id);
    const rl = bodyEl.querySelector('[data-pkg-act="reload"]');
    if (rl) rl.onclick = () => { if (pkg) { registerPackage(pkg); remountByPackage(pkg.id); } };
    const dis = bodyEl.querySelector('[data-pkg-act="disable"]');
    if (dis) dis.onclick = () => setPackageEnabled(pkg.id, false);
  }

  function mountSurface(surface, bodyEl) {
    unmountSurface(surface.id);
    const cardEl = window.Desk ? Desk.element(surface) : null;
    const pkg = packages.get(surface.packageId);
    const skinId = surface.skin || (pkg && pkg.manifest && pkg.manifest.defaultSkin) || "default";
    if (cardEl) {
      cardEl.dataset.widgetPkg = surface.packageId || "";
      cardEl.dataset.widgetSkin = skinId;
    }

    if (!pkg) {
      renderErrorCard(surface, null, bodyEl, "找不到组件包：" + surface.packageId);
      return;
    }
    if (!pkg.enabled) {
      bodyEl.innerHTML =
        '<div class="plugin-dormant"><strong>' + Desk.esc(pkg.name) + '</strong><small>该组件包已停用，可在「设置 → 组件与插件」重新启用</small></div>';
      return;
    }
    if (pkg.compileError || !pkg.def) {
      renderErrorCard(surface, pkg, bodyEl, pkg.compileError || "组件包未定义 mount");
      return;
    }

    // Seed separated instance data from legacy surface.state once if empty (migration bridge)
    const curData = getInstanceData(surface.id);
    if (!Object.keys(curData).length && surface.state && Object.keys(surface.state).length) {
      setInstanceData(surface.id, surface.state, true);
    }
    surface.state = { ...getInstanceData(surface.id) };

    bodyEl.innerHTML = "";
    const lifetime = new AbortController();
    const ctx = {
      ...AmbientExtensions.connect("widget:" + pkg.id, lifetime.signal, () => true, surface.id),
      signal: lifetime.signal,
      apiVersion: "1.0",
      instanceId: surface.id,
      packageId: pkg.id,
      size: { w: surface.w, h: surface.h },
      getSkin: () => surface.skin || pkg.manifest.defaultSkin || "default",
      getConfig: () => ({ ...SchemaForm.defaultsFromSchema(pkg.schema), ...(surface.config || {}) }),
      data: {
        get: () => ({ ...getInstanceData(surface.id) }),
        set: (patch) => {
          const next = setInstanceData(surface.id, patch);
          // Mirror cleanly into surface.state for legacy AmbientBoardHost.get() readers without touching layout history
          surface.state = { ...next };
          return next;
        },
      },
      ui: {
        esc: Desk.esc,
        icon: Desk.icon,
        toast: Desk.toast,
        assetUrl: (rel) => resolveAssetUrl(pkg, rel),
      },
      capabilities: {
        has: (cap) => pkg.trusted && pkg.capabilities.includes(cap),
      },
      net: {
        async fetchText(url) {
          if (!pkg.trusted || !pkg.capabilities.includes("net:http")) {
            return { ok: false, error: "组件包未获授原生 net:http 能力" };
          }
          if (nativeBridge && typeof nativeBridge.widgetHttpGet === "function") {
            return nativeBridge.widgetHttpGet(pkg.id, String(url || ""));
          }
          return { ok: false, error: "原生网络服务不可用" };
        },
      },
    };

    try {
      const handle = pkg.def.mount(bodyEl, ctx);
      mounted.set(surface.id, { pkgId: pkg.id, skin: skinId, handle, ctx, lifetime });
    } catch (err) {
      lifetime.abort();
      renderErrorCard(surface, pkg, bodyEl, String(err));
    }
  }

  function remountByPackage(pkgId) {
    if (!window.Desk) return;
    for (const s of Desk.all()) {
      if (s.packageId === pkgId) Desk.render(s);
    }
  }

  function addWidgetInstance(pkgId, opts = {}) {
    const pkg = packages.get(pkgId);
    if (!pkg || !pkg.enabled) return null;
    const m = pkg.manifest || {};
    const w = Math.min(Number(opts.w || m.defaultW) || 304, Math.max(Number(m.minW) || 160, innerWidth - 28));
    const h = Number(opts.h || m.defaultH) || 200;
    const before = window.BoardHistory && !opts.restoring && !opts.skipHistory ? BoardHistory.capture() : null;
    const id = Desk.create(
      {
        id: opts.id,
        title: opts.title || pkg.name,
        packageId: pkg.id,
        skin: opts.skin || m.defaultSkin || "default",
        config: { ...SchemaForm.defaultsFromSchema(pkg.schema), ...(opts.config || {}) },
        source: pkg.source === "user" ? "user-widget" : "bundled",
        w,
        h,
        minW: Number(m.minW) || 150,
        minH: Number(m.minH) || 110,
        sizing: m.sizing || "free",
        state: opts.initialData || {},
        pinned: true,
        appearance: opts.appearance || undefined,
      },
      { center: opts.center, focus: opts.focus, restoring: opts.restoring },
    );
    if (opts.initialData && Object.keys(opts.initialData).length) {
      setInstanceData(id, opts.initialData, true);
    }
    if (before && window.BoardHistory) BoardHistory.commit(before, "添加" + pkg.name);
    return id;
  }

  function buildCloneSpec(srcPkgId, targetId) {
    const src = packages.get(srcPkgId);
    if (!src) return null;
    const mCopy = JSON.parse(JSON.stringify(src.manifest || {}));
    const cleanId = targetId || "my-" + src.id + "-" + Math.random().toString(36).slice(2, 5);
    mCopy.id = cleanId;
    mCopy.name = "我的" + src.name;
    mCopy.source = "user";
    mCopy.trusted = false;
    mCopy.capabilities = []; // NEVER copy native capabilities!
    mCopy.baseAssetPkg = mCopy.baseAssetPkg || src.id;
    return {
      id: cleanId,
      name: mCopy.name,
      description: src.description,
      manifestRaw: JSON.stringify(mCopy, null, 2),
      schemaRaw: src.schemaRaw,
      viewRaw: src.viewRaw,
      jsCode: src.jsCode,
      cssCode: src.cssCode,
      skins: { ...src.skins },
    };
  }

  async function saveUserWidget(spec) {
    const id = String(spec?.id || "").trim().toLowerCase();
    if (!/^[a-z0-9_.-]{2,48}$/.test(id) || id.includes("..")) {
      return { ok: false, error: "组件 ID 需为 2-48 位小写字母、数字、-、_ 或 ." };
    }
    const existing = packages.get(id);
    if (existing && existing.source === "bundled") {
      return { ok: false, error: "不能覆盖内置组件 ID，请另存为新 ID" };
    }

    // Security strip on JS side as well as Rust side
    const cleanSpec = {
      id,
      name: String(spec.name || id).trim(),
      description: String(spec.description || "").trim(),
      manifestRaw: String(spec.manifestRaw || "{}"),
      schemaRaw: String(spec.schemaRaw || "{}"),
      viewRaw: String(spec.viewRaw || ""),
      jsCode: String(spec.jsCode || ""),
      cssCode: String(spec.cssCode || ""),
      skins: { ...(spec.skins || {}) },
    };

    if (nativeBridge && typeof nativeBridge.widgetSaveUser === "function") {
      const res = await nativeBridge.widgetSaveUser(cleanSpec);
      if (!res || !res.ok || !res.widget) return { ok: false, error: (res && res.error) || "保存失败" };
      const pkg = registerPackage(res.widget);
      remountByPackage(id);
      return { ok: true, id, pkg };
    }

    // Browser dev mode persistence + previous snapshot for rollback
    const map = loadJson(WEB_USER_WIDGETS_KEY, {});
    const prevMap = loadJson(WEB_USER_WIDGETS_PREV_KEY, {});
    if (map[id]) {
      prevMap[id] = map[id];
      saveJson(WEB_USER_WIDGETS_PREV_KEY, prevMap);
    }
    const stored = {
      ...cleanSpec,
      version: "1.0.0",
      source: "user",
      trusted: false,
      enabled: true,
      capabilities: [],
      hasRollback: !!prevMap[id],
    };
    map[id] = stored;
    saveJson(WEB_USER_WIDGETS_KEY, map);
    const pkg = registerPackage(stored);
    remountByPackage(id);
    return { ok: true, id, pkg };
  }

  async function rollbackUserWidget(pkgId) {
    if (nativeBridge && typeof nativeBridge.widgetRollbackUser === "function") {
      const res = await nativeBridge.widgetRollbackUser(pkgId);
      if (!res || !res.ok || !res.widget) {
        Desk.toast((res && res.error) || "没有可回滚版本");
        return { ok: false, error: (res && res.error) || "回滚失败" };
      }
      registerPackage(res.widget);
      remountByPackage(pkgId);
      Desk.toast("已回滚到上一可用版本");
      return { ok: true };
    }
    const prevMap = loadJson(WEB_USER_WIDGETS_PREV_KEY, {});
    if (!prevMap[pkgId]) return { ok: false, error: "没有可回滚版本" };
    const map = loadJson(WEB_USER_WIDGETS_KEY, {});
    map[pkgId] = { ...prevMap[pkgId], hasRollback: false };
    saveJson(WEB_USER_WIDGETS_KEY, map);
    registerPackage(map[pkgId]);
    remountByPackage(pkgId);
    Desk.toast("已回滚到上一可用版本");
    return { ok: true };
  }

  async function setPackageEnabled(pkgId, enabled) {
    const pkg = packages.get(pkgId);
    if (!pkg) return false;
    pkg.enabled = !!enabled;
    if (pkg.enabled) {
      const c = compileWidget(pkg.id, pkg.jsCode, pkg.viewRaw);
      pkg.def = c.def;
      pkg.compileError = c.error;
    }
    injectPackageStyles(pkg);
    remountByPackage(pkgId);
    if (nativeBridge && typeof nativeBridge.widgetSetEnabled === "function") {
      await nativeBridge.widgetSetEnabled(pkgId, pkg.enabled);
    } else {
      const en = loadJson(WEB_WIDGET_ENABLED_KEY, {});
      en[pkgId] = pkg.enabled;
      saveJson(WEB_WIDGET_ENABLED_KEY, en);
    }
    return true;
  }

  function openInstanceEditor(surfaceId) {
    if (window.CardSettingsWindow) {
      CardSettingsWindow.open(surfaceId, "config");
      return;
    }
    const s = Desk.surfaces.get(surfaceId);
    if (!s || !s.packageId) return;
    const pkg = packages.get(s.packageId);
    if (!pkg) return;
    const skins = Array.isArray(pkg.manifest.skins) ? pkg.manifest.skins : [];
    const curSkin = s.skin || pkg.manifest.defaultSkin || "default";
    const skinHtml = skins.length
      ? '<label class="row"><span>皮肤样式</span><select id="inst-skin">' +
        skins.map((sk) => '<option value="' + Desk.esc(sk.id) + '"' + (sk.id === curSkin ? " selected" : "") + ">" + Desk.esc(sk.name || sk.id) + "</option>").join("") +
        "</select></label>"
      : "";

    BoardControls.modal(
      "编辑组件 · " + pkg.name,
      skinHtml +
        '<div id="inst-schema-form"></div>' +
        '<div class="end" style="justify-content:space-between;margin-top:16px">' +
        '<div style="display:flex;gap:8px">' +
        '<button type="button" class="sw-mini" id="inst-open-app">外观与材质…</button>' +
        '<button type="button" class="sw-mini" id="inst-clone-btn">复制为我的组件…</button>' +
        '</div><button type="button" class="primary" id="inst-done">完成</button></div>',
      () => {
        const skinSel = document.getElementById("inst-skin");
        if (skinSel) {
          skinSel.onchange = () => {
            s.skin = skinSel.value;
            Desk.render(s);
            Desk.saveNow();
          };
        }
        const formBox = document.getElementById("inst-schema-form");
        SchemaForm.renderSchemaForm(formBox, pkg.schema, s.config || {}, (key, val) => {
          s.config = { ...(s.config || {}), [key]: val };
          const rec = mounted.get(s.id);
          if (rec && rec.handle && typeof rec.handle.update === "function") {
            try { rec.handle.update(); } catch { Desk.render(s); }
          } else {
            Desk.render(s);
          }
          Desk.saveNow();
        });
        document.getElementById("inst-open-app").onclick = () => {
          BoardControls.close();
          SettingsPanel.openAppearanceForInstance(s.id);
        };
        document.getElementById("inst-clone-btn").onclick = () => {
          BoardControls.close();
          if (window.WidgetStudio) WidgetStudio.openClone(pkg.id);
        };
        document.getElementById("inst-done").onclick = () => BoardControls.close();
      },
    );
  }

  async function boot() {
    nativeBridge = typeof window.__ambientClaimWidgetBridge === "function" ? window.__ambientClaimWidgetBridge() : null;
    if (nativeBridge) {
      const sep = nativeBridge.loadSeparatedState ? nativeBridge.loadSeparatedState() : null;
      if (sep && sep.instanceData && typeof sep.instanceData === "object") {
        for (const [k, v] of Object.entries(sep.instanceData)) instanceData.set(k, v || {});
      }
      const list = nativeBridge.loadInitialWidgets ? nativeBridge.loadInitialWidgets() : [];
      for (const w of list || []) registerPackage(w);
      return;
    }

    // Browser / Playwright mode: hydrate separated instanceData + bundled/index.json + user widgets
    const savedData = loadJson(WEB_INSTANCE_DATA_KEY, {});
    for (const [k, v] of Object.entries(savedData)) instanceData.set(k, v || {});
    const enMap = loadJson(WEB_WIDGET_ENABLED_KEY, {});
    try {
      const idxResp = await fetch("bundled/index.json");
      if (idxResp.ok) {
        const dirs = await idxResp.json();
        for (const dir of dirs) {
          try {
            const mResp = await fetch("bundled/widgets/" + dir + "/manifest.json");
            if (!mResp.ok) continue;
            const manifestRaw = await mResp.text();
            const m = JSON.parse(manifestRaw);
            const [sResp, jResp, cResp, vResp] = await Promise.all([
              fetch("bundled/widgets/" + dir + "/settings.schema.json").catch(() => null),
              m.entry ? fetch("bundled/widgets/" + dir + "/" + m.entry).catch(() => null) : Promise.resolve(null),
              m.style ? fetch("bundled/widgets/" + dir + "/" + m.style).catch(() => null) : Promise.resolve(null),
              m.view ? fetch("bundled/widgets/" + dir + "/" + m.view).catch(() => null) : Promise.resolve(null),
            ]);
            const skins = {};
            for (const sk of m.skins || []) {
              const skResp = await fetch("bundled/widgets/" + dir + "/skins/" + sk.id + ".css").catch(() => null);
              if (skResp && skResp.ok) skins[sk.id] = await skResp.text();
            }
            registerPackage({
              id: m.id,
              name: m.name,
              version: m.version,
              description: m.description,
              source: "bundled",
              trusted: true,
              enabled: enMap[m.id] !== undefined ? !!enMap[m.id] : true,
              capabilities: m.capabilities || [],
              manifestRaw,
              schemaRaw: sResp && sResp.ok ? await sResp.text() : "{}",
              jsCode: jResp && jResp.ok ? await jResp.text() : "",
              cssCode: cResp && cResp.ok ? await cResp.text() : "",
              viewRaw: vResp && vResp.ok ? await vResp.text() : "",
              skins,
            });
          } catch {}
        }
      }
    } catch {}
    const userMap = loadJson(WEB_USER_WIDGETS_KEY, {});
    const prevMap = loadJson(WEB_USER_WIDGETS_PREV_KEY, {});
    for (const w of Object.values(userMap)) {
      registerPackage({
        ...w,
        enabled: enMap[w.id] !== undefined ? !!enMap[w.id] : w.enabled !== false,
        hasRollback: !!prevMap[w.id],
      });
    }
  }

  window.AmbientSDK = {
    version: "1.0",
    v1: {
      defineWidget,
      boot,
      listPackages: () => [...packages.values()],
      getPackage: (id) => packages.get(id) || null,
      addWidgetInstance,
      mountSurface,
      unmountSurface,
      buildCloneSpec,
      saveUserWidget,
      rollbackUserWidget,
      setPackageEnabled,
      openInstanceEditor,
      getInstanceData,
      setInstanceData,
      scopeCss,
      compileWidget,
      commands: {
        register: (c) => window.Desk && Desk.api.registerCommand(c),
        list: () => (window.Desk ? Desk.api.listCommands() : []),
        run: (q) => (window.Desk ? Desk.api.runCommand(q) : false),
      },
    },
  };
})();
