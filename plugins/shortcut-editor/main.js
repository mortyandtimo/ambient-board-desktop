/* Ambient Board v4.2 — Independent Resizable & Draggable Shortcuts Window (#shortcuts-win)
 * Manages ALL customizable shortcuts in one place:
 *   1. System-wide global hotkeys (System Show/Hide Desktop, Toggle Click-Through)
 *   2. Canvas foreground shortcuts (Undo, Redo, Group, Ungroup, Remove, Zoom, Settings, Shortcuts)
 */
AmbientShell.definePlugin("shortcut-editor", (ctx) => {
  "use strict";

  if (!ctx.hasScope("shell:settings")) return;
  const D = Desk;
  const P = Plane;
  const B = InputBindings;
  const { esc, icon } = D;

  const GLOBAL_HOTKEYS = [
    {
      field: "hotkey",
      label: "显示 / 隐藏桌面",
      desc: "全局热键：未在顶端或已隐藏时浮出最前（不锁死置顶，点击其他软件自然退回下层）；已在顶端时再次按下立即隐藏",
      def: "F7",
      regKey: "hotkeyRegistered",
    },
    {
      field: "clickThroughHotkey",
      label: "切换点击穿透",
      desc: "全局热键：随时切换画布点击穿透（设置等管理窗口在穿透状态下仍可直接操作）",
      def: "Ctrl+Alt+T",
      regKey: "clickThroughHotkeyRegistered",
    },
  ];

  let winEl = null;
  let initializedPos = false;
  let searchQuery = "";
  let regStatus = {
    hotkeyRegistered: D.appInfo?.hotkeyRegistered !== false,
    clickThroughHotkeyRegistered: D.appInfo?.clickThroughHotkeyRegistered !== false,
  };

  function ensureWindow() {
    if (winEl) return winEl;
    winEl = document.getElementById("shortcuts-win");
    if (!winEl) {
      winEl = document.createElement("section");
      winEl.id = "shortcuts-win";
      winEl.hidden = true;
      winEl.setAttribute("role", "dialog");
      winEl.setAttribute("aria-label", "快捷键设置");
      document.body.append(winEl);
    }
    winEl.innerHTML =
      '<div class="sw-head" id="shw-drag">' +
      '<div class="sw-title">' + icon("Keyboard", 16) + "<strong>快捷键设置</strong></div>" +
      '<div class="sw-search">' + icon("Search", 14) + '<input id="shw-search" type="search" placeholder="搜索快捷键（如 显隐、穿透、撤销）" aria-label="搜索快捷键"><kbd class="sw-kbd" id="shw-search-kbd">/</kbd><button type="button" class="sw-search-clear" id="shw-search-clr" title="清空搜索" hidden>' + icon("X", 13) + "</button></div>" +
      '<button type="button" class="sw-close" id="shw-close" title="关闭">' + icon("X", 16) + "</button>" +
      "</div>" +
      '<div class="sw-content" id="shw-body"></div>' +
      '<div class="sw-foot">' +
      '<span class="sw-draft-hint">点击任意快捷键框后直接按下想要的按键组合（Esc 取消本次录制）</span>' +
      '<div class="sw-foot-act">' +
      '<button type="button" id="shw-reset-all">恢复全部默认</button>' +
      '<button type="button" class="primary" id="shw-done">完成</button>' +
      "</div></div>" +
      '<div class="sw-resizer e" data-shw-res="e"></div>' +
      '<div class="sw-resizer s" data-shw-res="s"></div>' +
      '<div class="sw-resizer se" data-shw-res="se"></div>';

    winEl.querySelector("#shw-close").onclick = close;
    winEl.querySelector("#shw-done").onclick = close;
    const shwSearch = winEl.querySelector("#shw-search");
    const shwKbd = winEl.querySelector("#shw-search-kbd");
    const shwClr = winEl.querySelector("#shw-search-clr");
    const syncShwSearch = () => {
      const has = !!shwSearch.value.trim();
      shwKbd.hidden = has;
      shwClr.hidden = !has;
    };
    shwSearch.oninput = (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      syncShwSearch();
      filterRows();
    };
    shwClr.onclick = () => {
      shwSearch.value = "";
      searchQuery = "";
      syncShwSearch();
      filterRows();
      shwSearch.focus();
    };
    document.addEventListener("keydown", (e) => {
      if (!winEl || winEl.hidden) return;
      if (window.WindowStack && WindowStack.topmost() !== winEl) return;
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest("input,textarea,select")) {
        e.preventDefault();
        shwSearch.focus();
      }
    }, { signal: ctx.signal });
    winEl.querySelector("#shw-reset-all").onclick = async () => {
      B.reset();
      await applyGlobalHotkey({ hotkey: "F7", clickThroughHotkey: "Ctrl+Alt+T" });
      D.toast("已恢复全部默认快捷键");
      render();
    };

    const head = winEl.querySelector("#shw-drag");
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

    winEl.querySelectorAll("[data-shw-res]").forEach((handle) => {
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const dir = handle.dataset.shwRes;
        const r = winEl.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        const onMove = (ev) => {
          if (dir.includes("e")) winEl.style.width = P.clamp(r.width + (ev.clientX - sx), 520, Math.max(520, innerWidth - r.left - 12)) + "px";
          if (dir.includes("s")) winEl.style.height = P.clamp(r.height + (ev.clientY - sy), 380, Math.max(380, innerHeight - r.top - 12)) + "px";
        };
        const onUp = () => {
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerup", onUp);
        };
        document.addEventListener("pointermove", onMove, { signal: ctx.signal });
        document.addEventListener("pointerup", onUp, { signal: ctx.signal });
      });
    });

    return winEl;
  }

  function placeInitially() {
    if (initializedPos) return;
    initializedPos = true;
    const w = Math.min(640, Math.max(520, innerWidth - 64));
    const h = Math.min(580, Math.max(420, innerHeight - 64));
    winEl.style.width = w + "px";
    winEl.style.height = h + "px";
    const stagger = window.SettingsPanel && SettingsPanel.isOpen();
    const ox = stagger ? 32 : 0;
    const oy = stagger ? 28 : 0;
    winEl.style.left = P.clamp(Math.round((innerWidth - w) / 2) + ox, 12, Math.max(12, innerWidth - w - 12)) + "px";
    winEl.style.top = P.clamp(Math.round((innerHeight - h) / 2) + oy, 12, Math.max(12, innerHeight - h - 12)) + "px";
  }

  async function applyGlobalHotkey(patch) {
    const res = await D.setShellConfig(patch);
    if (res && typeof res._hkReg === "boolean") regStatus.hotkeyRegistered = res._hkReg;
    if (res && typeof res._ctHkReg === "boolean") regStatus.clickThroughHotkeyRegistered = res._ctHkReg;
    if (window.SettingsPanel && SettingsPanel.refresh) SettingsPanel.refresh();
    return res;
  }

  function displayKey(val) {
    if (!val || String(val).toLowerCase() === "none") return "";
    return String(val).replace(/\bMeta\b/g, "Win");
  }

  function filterRows() {
    if (!winEl) return;
    winEl.querySelectorAll("#shw-body .sw-row").forEach((row) => {
      if (!searchQuery) {
        row.classList.remove("sw-nomatch");
        return;
      }
      row.classList.toggle("sw-nomatch", !row.textContent.toLowerCase().includes(searchQuery));
    });
  }

  function render() {
    ensureWindow();
    const cfg = D.shellConfig();
    const b = B.get();
    const extraGlobal = GLOBAL_HOTKEYS.map((g) => ({
      field: g.field,
      label: g.label,
      combo: cfg[g.field] || g.def,
    }));
    const conflicts = B.detectConflicts(b, extraGlobal);
    const conflictFields = new Set(conflicts.flatMap((c) => c.fields));
    const conflictHtml = conflicts.length
      ? '<div class="sw-warn">' + conflicts.map((c) => "<div>" + esc(c.message) + "</div>").join("") + "</div>"
      : "";

    const globalHtml = GLOBAL_HOTKEYS.map((g) => {
      const raw = cfg[g.field] ?? g.def;
      const disabled = !raw || String(raw).toLowerCase() === "none";
      const ok = !disabled && (!D.desktop || regStatus[g.regKey] !== false);
      const badge = disabled
        ? '<em class="sw-inh">已禁用</em>'
        : ok
          ? '<em class="sw-inh">后台全局生效</em>'
          : '<em class="sw-inh danger">可能被其他程序占用</em>';
      return (
        '<div class="sw-row">' +
        '<div class="sw-row-l"><span>' + esc(g.label) + "</span><em class=\"sw-inh\">" + esc(g.desc) + "</em>" + badge + "</div>" +
        '<div class="sw-row-r">' +
        '<input readonly class="sw-key-in' + (conflictFields.has(g.field) ? " is-conflict" : "") + '" data-global-hk="' + esc(g.field) + '" value="' + esc(displayKey(raw)) + '" placeholder="点击录制…">' +
        '<button type="button" class="sw-mini" data-global-clr="' + esc(g.field) + '">禁用</button>' +
        '<button type="button" class="sw-mini" data-global-rst="' + esc(g.field) + '">默认</button>' +
        "</div></div>"
      );
    }).join("");

    const canvasHtml = B.SHORTCUT_FIELDS.map(([field, label]) => {
      const raw = b[field] || "";
      return (
        '<div class="sw-row">' +
        '<div class="sw-row-l"><span>' + esc(label) + "</span></div>" +
        '<div class="sw-row-r">' +
        '<input readonly class="sw-key-in' + (conflictFields.has(field) ? " is-conflict" : "") + '" data-canvas-hk="' + esc(field) + '" value="' + esc(displayKey(raw)) + '" placeholder="点击录制…">' +
        '<button type="button" class="sw-mini" data-canvas-clr="' + esc(field) + '">清空</button>' +
        '<button type="button" class="sw-mini" data-canvas-rst="' + esc(field) + '">默认</button>' +
        "</div></div>"
      );
    }).join("");

    const body = winEl.querySelector("#shw-body");
    body.innerHTML =
      conflictHtml +
      '<div class="sw-card-sec"><h4>系统全局快捷键（后台与穿透状态下均生效）</h4>' + globalHtml + "</div>" +
      '<div class="sw-card-sec"><h4>桌面画布快捷键（画布前台生效）</h4>' + canvasHtml + "</div>";

    const attachRecorder = (input, onCommit) => {
      input.onfocus = () => {
        input.classList.add("recording");
        input.dataset.prev = input.value;
        input.placeholder = "请按下按键组合…";
      };
      input.onblur = () => {
        input.classList.remove("recording");
        input.placeholder = "点击录制…";
      };
      input.onkeydown = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") {
          input.value = input.dataset.prev || "";
          input.blur();
          return;
        }
        const combo = B.formatKeyEvent(e);
        if (!combo) return;
        input.blur();
        await onCommit(combo);
      };
    };

    body.querySelectorAll("[data-global-hk]").forEach((el) => {
      const field = el.dataset.globalHk;
      attachRecorder(el, async (combo) => {
        await applyGlobalHotkey({ [field]: combo.replace(/\bMeta\b/g, "Win") });
        render();
      });
    });
    body.querySelectorAll("[data-global-clr]").forEach((btn) => {
      btn.onclick = async () => {
        await applyGlobalHotkey({ [btn.dataset.globalClr]: "None" });
        render();
      };
    });
    body.querySelectorAll("[data-global-rst]").forEach((btn) => {
      btn.onclick = async () => {
        const meta = GLOBAL_HOTKEYS.find((g) => g.field === btn.dataset.globalRst);
        if (meta) await applyGlobalHotkey({ [meta.field]: meta.def });
        render();
      };
    });

    body.querySelectorAll("[data-canvas-hk]").forEach((el) => {
      const field = el.dataset.canvasHk;
      attachRecorder(el, async (combo) => {
        B.set({ [field]: combo });
        render();
      });
    });
    body.querySelectorAll("[data-canvas-clr]").forEach((btn) => {
      btn.onclick = () => {
        B.set({ [btn.dataset.canvasClr]: "" });
        render();
      };
    });
    body.querySelectorAll("[data-canvas-rst]").forEach((btn) => {
      btn.onclick = () => {
        const field = btn.dataset.canvasRst;
        B.set({ [field]: B.DEFAULTS[field] || "" });
        render();
      };
    });

    filterRows();
  }

  function open() {
    if (window.DesktopMenu) DesktopMenu.hide();
    ensureWindow();
    placeInitially();
    winEl.hidden = false;
    render();
    if (window.WindowStack) WindowStack.bringToFront(winEl);
  }

  function close() {
    if (!winEl || winEl.hidden) return;
    winEl.hidden = true;
    if (window.WindowStack) WindowStack.notifyClosed(winEl);
  }

  const provider = {
    open,
    close,
    isOpen: () => !!(winEl && !winEl.hidden),
  };
  ctx.services.provide("shell.shortcut-editor", provider);
  ctx.onCleanup(() => {
    close();
    winEl?.remove();
  });
});
