/* Ambient Board v4.2 — Dedicated Per-Component Right-Click Settings Window (#card-settings-win)
 * Lets each component manage its own appearance/material overrides AND functional config
 * directly from its right-click menu without jumping into global system settings.
 */
(function () {
  "use strict";

  const D = Desk;
  const P = Plane;
  const A = AppearanceEngine;
  const { esc, icon } = D;

  let winEl = null;
  let activeId = "";
  let activeTab = "appearance"; // "appearance" | "config"

  function ensureWindow() {
    if (winEl) return winEl;
    winEl = document.getElementById("card-settings-win");
    if (!winEl) {
      winEl = document.createElement("section");
      winEl.id = "card-settings-win";
      winEl.hidden = true;
      winEl.setAttribute("role", "dialog");
      winEl.setAttribute("aria-label", "组件设置");
      document.body.append(winEl);
    }
    return winEl;
  }

  function positionNearCard(s) {
    const w = Math.min(452, Math.max(360, innerWidth - 32));
    const h = Math.min(540, Math.max(380, innerHeight - 36));
    winEl.style.width = w + "px";
    winEl.style.maxHeight = h + "px";
    const cardEl = D.element(s);
    if (cardEl) {
      const r = cardEl.getBoundingClientRect();
      let left = r.right + 14;
      if (left + w > innerWidth - 12) left = r.left - w - 14;
      if (left < 12) left = Math.round((innerWidth - w) / 2);
      const top = P.clamp(Math.round(r.top), 16, Math.max(16, innerHeight - h - 16));
      winEl.style.left = left + "px";
      winEl.style.top = top + "px";
    } else {
      winEl.style.left = Math.round((innerWidth - w) / 2) + "px";
      winEl.style.top = Math.round((innerHeight - h) / 2) + "px";
    }
  }

  function sliderNumRow(id, label, val, min, max, unit, inheritedText, showReset) {
    const badge = inheritedText ? '<em class="sw-inh">' + esc(inheritedText) + "</em>" : "";
    const rst = showReset ? '<button type="button" class="sw-mini" data-cs-rst="' + esc(id) + '">跟随全局</button>' : "";
    return (
      '<div class="sw-row">' +
      '<div class="sw-row-l"><span>' + esc(label) + "</span>" + badge + "</div>" +
      '<div class="sw-row-r">' +
      '<input type="range" class="sw-range" data-cs-range="' + esc(id) + '" min="' + min + '" max="' + max + '" step="1" value="' + val + '">' +
      '<input type="number" class="sw-num" data-cs-num="' + esc(id) + '" min="' + min + '" max="' + max + '" step="1" value="' + val + '">' +
      '<span class="sw-unit">' + esc(unit) + "</span>" + rst +
      "</div></div>"
    );
  }

  function wireDrag(head) {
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
  }

  function render() {
    const s = D.surfaces.get(activeId);
    if (!s) {
      close();
      return;
    }
    ensureWindow();
    if (activeTab === "appearance") A.beginDraft();

    const pkg = s.packageId && window.AmbientSDK ? AmbientSDK.v1.getPackage(s.packageId) : null;
    const eff = A.resolveForScope("instance", s.id);
    const deskEff = A.getDesktopEffective();
    const rawColor = A.getRawField("instance", s.id, "cardBgColor");
    const colorVal = rawColor || eff.cardBgColor || (deskEff.surface === "dark" ? "#151c2c" : "#ffffff");
    const shapeRaw = A.getRawField("instance", s.id, "shapeMode");

    const srcName = (field) => {
      const raw = A.getRawField("instance", s.id, field);
      return raw !== undefined && raw !== null && raw !== "" ? "当前组件独立设置" : "跟随全局默认";
    };
    const canRst = (field) => {
      const raw = A.getRawField("instance", s.id, field);
      return raw !== undefined && raw !== null && raw !== "";
    };

    let bodyHtml = "";
    let footHtml = "";

    if (activeTab === "appearance") {
      const blurNote = eff.cardBlur > 0 && eff.cardBgOpacity >= 100
        ? '<p class="sw-note">提示：底色不透明度为 100% 时会遮挡背景磨砂，调低底色不透明度即可透出磨砂效果。</p>'
        : "";
      bodyHtml =
        '<div class="sw-card-sec">' +
        "<h4>独立材质与背景（仅影响当前组件，不淡化文字）</h4>" +
        '<div class="sw-row"><div class="sw-row-l"><span>组件底色</span><em class="sw-inh">' + esc(srcName("cardBgColor")) + '</em></div><div class="sw-row-r">' +
        '<input type="color" class="sw-color" data-cs-color="cardBgColor" value="' + esc(colorVal) + '">' +
        (rawColor ? '<button type="button" class="sw-mini" data-cs-rst="cardBgColor">跟随全局</button>' : "") +
        "</div></div>" +
        sliderNumRow("cardBgOpacity", "底色不透明度", eff.cardBgOpacity, 0, 100, "%", srcName("cardBgOpacity"), canRst("cardBgOpacity")) +
        sliderNumRow("cardBlur", "背景磨砂强度", eff.cardBlur, 0, 100, "%", srcName("cardBlur"), canRst("cardBlur")) +
        blurNote +
        "</div>" +
        '<div class="sw-card-sec">' +
        "<h4>形状与圆角</h4>" +
        '<div class="sw-row"><div class="sw-row-l"><span>外形模式</span><em class="sw-inh">' + esc(srcName("shapeMode")) + '</em></div><div class="sw-row-r">' +
        '<select data-cs-sel="shapeMode">' +
        '<option value="__inherit__"' + (!shapeRaw ? " selected" : "") + ">跟随全局默认</option>" +
        '<option value="square"' + (shapeRaw === "square" ? " selected" : "") + ">直角 (0px)</option>" +
        '<option value="rounded"' + (shapeRaw === "rounded" ? " selected" : "") + ">连续圆角</option>" +
        '<option value="pill"' + (shapeRaw === "pill" ? " selected" : "") + ">胶囊形</option>" +
        '<option value="circle"' + (shapeRaw === "circle" ? " selected" : "") + ">正圆形 (1:1)</option>" +
        '<option value="package"' + (shapeRaw === "package" ? " selected" : "") + ">组件自带轮廓</option>" +
        "</select>" +
        (canRst("shapeMode") ? '<button type="button" class="sw-mini" data-cs-rst="shapeMode">跟随全局</button>' : "") +
        "</div></div>" +
        (eff.shapeMode === "rounded"
          ? sliderNumRow("radiusPx", "圆角半径", eff.radiusPx, 0, 64, "px", srcName("radiusPx"), canRst("radiusPx"))
          : "") +
        "</div>";

      footHtml =
        '<div class="sw-foot-act"><button type="button" id="csw-reset-inst">恢复全局默认</button></div>' +
        '<div class="sw-foot-act">' +
        '<button type="button" id="csw-cancel">取消</button>' +
        '<button type="button" class="primary" id="csw-apply">应用</button>' +
        "</div>";
    } else {
      const skins = pkg && Array.isArray(pkg.manifest?.skins) ? pkg.manifest.skins : [];
      const curSkin = s.skin || (pkg && pkg.manifest?.defaultSkin) || "default";
      const skinRow = skins.length
        ? '<div class="sw-row"><div class="sw-row-l"><span>皮肤样式</span></div><div class="sw-row-r"><select id="csw-skin">' +
          skins.map((sk) => '<option value="' + esc(sk.id) + '"' + (sk.id === curSkin ? " selected" : "") + ">" + esc(sk.name || sk.id) + "</option>").join("") +
          "</select></div></div>"
        : "";
      let extraLocal = "";
      if (s.local === "rss") {
        extraLocal = '<div class="sw-row"><div class="sw-row-l"><span>RSS 订阅源</span></div><div class="sw-row-r"><button type="button" class="sw-mini" id="csw-rss-cfg">配置订阅源…</button></div></div>';
      } else if (s.local === "focus") {
        const mins = Math.max(1, Math.round((s.state?.duration || 1500) / 60));
        extraLocal = '<div class="sw-row"><div class="sw-row-l"><span>默认专注时长</span></div><div class="sw-row-r"><input type="number" class="sw-num" id="csw-focus-min" min="1" max="180" value="' + mins + '"><span class="sw-unit">分钟</span></div></div>';
      } else if (s.local === "links") {
        extraLocal = '<div class="sw-row"><div class="sw-row-l"><span>快捷网址列表</span></div><div class="sw-row-r"><button type="button" class="sw-mini" id="csw-links-cfg">管理网址…</button></div></div>';
      }
      bodyHtml =
        '<div class="sw-card-sec">' +
        '<div class="sw-row"><div class="sw-row-l"><span>组件名称</span></div><div class="sw-row-r"><input id="csw-title" value="' + esc(s.title || "") + '"></div></div>' +
        skinRow +
        extraLocal +
        (pkg ? '<div id="csw-schema-form"></div>' : !extraLocal ? '<p class="sw-inh">此组件暂无额外功能项，可在「外观与材质」页单独调整背景、磨砂与轮廓。</p>' : "") +
        "</div>";

      footHtml =
        '<div class="sw-foot-act">' +
        (pkg && window.WidgetStudio ? '<button type="button" id="csw-clone-pkg">复制为我的组件…</button>' : "") +
        "</div>" +
        '<div class="sw-foot-act"><button type="button" class="primary" id="csw-done">完成</button></div>';
    }

    winEl.innerHTML =
      '<div class="sw-head" id="csw-drag">' +
      '<div class="sw-title">' + icon("SlidersHorizontal", 15) + "<strong>组件设置 · " + esc(s.title || s.id) + "</strong></div>" +
      '<button type="button" class="sw-close" id="csw-close" title="关闭">' + icon("X", 16) + "</button>" +
      "</div>" +
      '<div class="csw-tabs"><div class="sw-seg">' +
      '<button type="button" class="' + (activeTab === "appearance" ? "active" : "") + '" data-cs-tab="appearance">外观与材质</button>' +
      '<button type="button" class="' + (activeTab === "config" ? "active" : "") + '" data-cs-tab="config">功能与内容</button>' +
      "</div></div>" +
      '<div class="sw-content" id="csw-body">' + bodyHtml + "</div>" +
      '<div class="sw-foot">' + footHtml + "</div>";

    wireDrag(winEl.querySelector("#csw-drag"));
    winEl.querySelector("#csw-close").onclick = close;
    winEl.querySelectorAll("[data-cs-tab]").forEach((b) => {
      b.onclick = () => {
        if (activeTab === "appearance" && b.dataset.csTab !== "appearance" && A.isDraftDirty("instance", activeId)) {
          A.cancelDraft("instance", activeId);
        }
        activeTab = b.dataset.csTab;
        render();
      };
    });

    if (activeTab === "appearance") {
      const syncSlider = (field, rawVal) => {
        const lim = field === "radiusPx" ? [0, 64] : [0, 100];
        const n = Math.max(lim[0], Math.min(lim[1], Math.round(Number(rawVal))));
        if (!Number.isFinite(n)) return;
        A.preview("instance", s.id, { [field]: n });
        const rng = winEl.querySelector('[data-cs-range="' + field + '"]');
        const num = winEl.querySelector('[data-cs-num="' + field + '"]');
        if (rng) {
          rng.value = String(n);
          A.syncRangeVisual(rng);
        }
        if (num) num.value = String(n);
      };
      winEl.querySelectorAll("[data-cs-range]").forEach((el) => {
        el.oninput = () => syncSlider(el.dataset.csRange, el.value);
      });
      winEl.querySelectorAll("[data-cs-num]").forEach((el) => {
        el.oninput = () => { if (el.value !== "") syncSlider(el.dataset.csNum, el.value); };
        el.onchange = () => syncSlider(el.dataset.csNum, el.value || 0);
      });
      winEl.querySelectorAll("[data-cs-sel]").forEach((el) => {
        el.onchange = () => {
          A.preview("instance", s.id, { [el.dataset.csSel]: el.value === "__inherit__" ? null : el.value });
          render();
        };
      });
      winEl.querySelectorAll("[data-cs-color]").forEach((el) => {
        el.oninput = () => A.preview("instance", s.id, { [el.dataset.csColor]: el.value });
        el.onchange = () => render();
      });
      winEl.querySelectorAll("[data-cs-rst]").forEach((el) => {
        el.onclick = () => {
          A.resetField("instance", s.id, el.dataset.csRst);
          render();
        };
      });
      winEl.querySelector("#csw-reset-inst").onclick = () => {
        A.resetScope("instance", s.id);
        render();
      };
      winEl.querySelector("#csw-cancel").onclick = () => {
        close();
        D.toast("已取消该组件的外观更改");
      };
      winEl.querySelector("#csw-apply").onclick = () => {
        A.commitDraft("instance", s.id);
        winEl.hidden = true;
        if (window.WindowStack) WindowStack.notifyClosed(winEl);
        D.toast("组件外观已应用（Ctrl+Z 可一步撤销）");
      };
      A.syncAllRanges(winEl);
    } else {
      const titleIn = winEl.querySelector("#csw-title");
      if (titleIn) {
        titleIn.onchange = () => {
          const val = titleIn.value.trim();
          if (val) D.api.update(s.id, { title: val });
        };
      }
      const skinSel = winEl.querySelector("#csw-skin");
      if (skinSel) {
        skinSel.onchange = () => {
          s.skin = skinSel.value;
          D.render(s);
          D.saveNow();
        };
      }
      const sfBox = winEl.querySelector("#csw-schema-form");
      if (sfBox && pkg && window.SchemaForm) {
        SchemaForm.renderSchemaForm(sfBox, pkg.schema, s.config || {}, (key, val) => {
          s.config = { ...(s.config || {}), [key]: val };
          D.render(s);
          D.saveNow();
        });
      }
      const rssBtn = winEl.querySelector("#csw-rss-cfg");
      if (rssBtn) rssBtn.onclick = () => { close(); RssCard.openConfig(s); };
      const linksBtn = winEl.querySelector("#csw-links-cfg");
      if (linksBtn) linksBtn.onclick = () => { close(); BoardControls.editLinks(s); };
      const focusMin = winEl.querySelector("#csw-focus-min");
      if (focusMin) {
        focusMin.onchange = () => {
          const secs = Math.max(60, Math.min(10800, Math.round(Number(focusMin.value) || 25) * 60));
          D.api.update(s.id, { state: { duration: secs, left: secs, end: 0 } });
        };
      }
      const cloneBtn = winEl.querySelector("#csw-clone-pkg");
      if (cloneBtn && pkg) cloneBtn.onclick = () => { close(); WidgetStudio.openClone(pkg.id); };
      winEl.querySelector("#csw-done").onclick = close;
    }
  }

  function open(surfaceId, tab = "appearance") {
    const s = D.surfaces.get(surfaceId);
    if (!s) return;
    if (window.DesktopMenu) DesktopMenu.hide();
    ensureWindow();
    if (activeId && activeId !== surfaceId && A.isDraftDirty("instance", activeId)) {
      A.cancelDraft("instance", activeId);
    }
    activeId = surfaceId;
    activeTab = tab === "config" ? "config" : "appearance";
    positionNearCard(s);
    winEl.hidden = false;
    render();
    if (window.WindowStack) WindowStack.bringToFront(winEl);
  }

  function close() {
    if (!winEl || winEl.hidden) return;
    if (activeId && A.isDraftDirty("instance", activeId)) A.cancelDraft("instance", activeId);
    else if (A.hasDraft() && !A.isDraftDirty()) A.cancelDraft();
    winEl.hidden = true;
    if (window.WindowStack) WindowStack.notifyClosed(winEl);
  }

  window.CardSettingsWindow = {
    open,
    close,
    isOpen: () => !!(winEl && !winEl.hidden),
  };
})();
