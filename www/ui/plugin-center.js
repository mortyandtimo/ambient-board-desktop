/* Ambient Board v3 — Plugin & Style Center
 * Manages installed plugins, live scope permission grants (including style:global),
 * and live plugin authoring/installation directly into the Rust plugin host.
 */
(function () {
  "use strict";

  const D = Desk;
  const { esc, icon } = D;

  const SAMPLE_JS = `AmbientShell.definePlugin("my-custom-style", (ctx) => {
  // 只要壳授予了 style:global / style:theme，插件即可自由修改任何样式
  if (ctx.hasScope("style:theme")) {
    ctx.styles.setTokens({ "--radius": "22px" });
  }
  if (ctx.hasScope("shell:menu")) {
    ctx.menu.addDesktopItem({
      icon: "Sparkles",
      label: "自定义插件问候",
      run: () => ctx.toast("自定义插件运行正常")
    });
  }
});`;

  const SAMPLE_CSS = `/* 在 style:global 范围内，可自由覆盖任意画布与卡片样式 */
.surface-card {
  outline: 1.5px solid color-mix(in srgb, var(--accent) 45%, var(--edge));
}`;

  function open(initialTab = "installed", prefill = null) {
    let tab = initialTab === "studio" ? "studio" : "installed";
    let studioPrefill = prefill && typeof prefill === "object" ? { ...prefill } : null;

    const render = () => {
      const root = document.getElementById("pc-root");
      if (!root) return;
      const plugins = AmbientShell.listPlugins();

      root.querySelector(".pc-tabs").innerHTML =
        '<button type="button" class="lib-tab' +
        (tab === "installed" ? " active" : "") +
        '" data-pc-tab="installed">已安装 (' +
        plugins.length +
        ")</button>" +
        '<button type="button" class="lib-tab' +
        (tab === "studio" ? " active" : "") +
        '" data-pc-tab="studio">安装新插件</button>' +
        (D.desktop
          ? '<button type="button" class="pc-dir-btn" id="pc-open-dir">' + icon("FolderOpen", 14) + "插件目录</button>"
          : "");

      const body = root.querySelector(".pc-body");

      if (tab === "installed") {
        if (!plugins.length) {
          body.innerHTML = '<div class="lib-empty">暂无已安装插件</div>';
        } else {
          body.innerHTML =
            '<div class="pc-list">' +
            plugins
              .map((p) => {
                const granted = new Set(p.grantedScopes || []);
                const scopeBtns = AmbientShell.ALL_SCOPES.map(([sid, sname, sdesc]) => {
                  const declared = (p.declaredScopes || []).includes(sid);
                  const on = granted.has(sid);
                  if (!declared && !on) return "";
                  return (
                    '<button type="button" class="scope-pill' +
                    (on ? " on" : "") +
                    '" data-scope-pid="' +
                    esc(p.id) +
                    '" data-scope-id="' +
                    esc(sid) +
                    '" title="' +
                    esc(sid + " · " + sdesc) +
                    '">' +
                    esc(sname) +
                    "</button>"
                  );
                })
                  .filter(Boolean)
                  .join("");

                const isSet = (p.declaredScopes || []).includes("shell:settings");
                const forkBtn = isSet
                  ? '<button type="button" class="sw-mini" data-fork-settings="' + esc(p.id) + '">复制并客制化…</button>'
                  : "";
                const delBtn =
                  p.source === "user"
                    ? '<button type="button" class="danger pc-del" data-pc-del="' + esc(p.id) + '">卸载</button>'
                    : "";

                return (
                  '<div class="pc-item' +
                  (p.enabled ? " enabled" : "") +
                  '">' +
                  '<div class="pc-head">' +
                  '<div class="pc-title"><strong>' +
                  esc(p.name) +
                  '</strong><span class="lib-pill">' +
                  (p.source === "user" ? "用户" : "内置") +
                  "</span>" +
                  (isSet ? '<span class="lib-pill">设置面板</span>' : "") +
                  '<small>v' +
                  esc(p.version) +
                  "</small></div>" +
                  '<div class="pc-ctl">' +
                  forkBtn +
                  delBtn +
                  '<label class="pc-switch"><span>' +
                  (p.enabled ? "已启用" : "已停用") +
                  '</span><input type="checkbox" class="sw-toggle" data-pc-toggle="' +
                  esc(p.id) +
                  '"' +
                  (p.enabled ? " checked" : "") +
                  "></label></div></div>" +
                  '<p class="pc-desc">' +
                  esc(p.description || "无简介") +
                  "</p>" +
                  '<div class="pc-scopes"><span>权限</span>' +
                  (scopeBtns || "<em>无额外权限</em>") +
                  "</div></div>"
                );
              })
              .join("") +
            "</div>";
        }

        body.querySelectorAll("[data-pc-toggle]").forEach((cb) => {
          cb.onchange = () => {
            const id = cb.dataset.pcToggle;
            const p = AmbientShell.listPlugins().find((x) => x.id === id);
            if (!p) return;
            AmbientShell.setPluginGrants(id, cb.checked, p.grantedScopes);
            render();
          };
        });

        body.querySelectorAll("[data-scope-pid]").forEach((btn) => {
          btn.onclick = () => {
            const id = btn.dataset.scopePid;
            const sid = btn.dataset.scopeId;
            const p = AmbientShell.listPlugins().find((x) => x.id === id);
            if (!p) return;
            const next = new Set(p.grantedScopes || []);
            if (next.has(sid)) next.delete(sid);
            else next.add(sid);
            AmbientShell.setPluginGrants(id, p.enabled, [...next]);
            render();
          };
        });

        body.querySelectorAll("[data-pc-del]").forEach((btn) => {
          btn.onclick = async () => {
            await AmbientShell.uninstallPlugin(btn.dataset.pcDel);
            D.toast("已卸载用户插件");
            render();
          };
        });
        body.querySelectorAll("[data-fork-settings]").forEach((btn) => {
          btn.onclick = () => {
            if (window.SettingsPanel && SettingsPanel.forkSettingsPlugin) {
              SettingsPanel.forkSettingsPlugin(btn.dataset.forkSettings);
            }
          };
        });
      } else {
        const pf = studioPrefill || {};
        const initScopes = Array.isArray(pf.scopes) ? pf.scopes : ["style:theme", "style:global", "card:dom", "shell:menu"];
        const scopeChecks = AmbientShell.ALL_SCOPES.map(
          ([sid, sname, sdesc]) =>
            '<label class="pc-sck" title="' +
            esc(sid + " · " + sdesc) +
            '"><input type="checkbox" name="scopes" value="' +
            esc(sid) +
            '"' +
            (initScopes.includes(sid) ? " checked" : "") +
            "><span>" +
            esc(sname) +
            "</span></label>",
        ).join("");
        body.innerHTML =
          '<form id="pc-install-form" class="pc-studio">' +
          '<div class="pc-grid2">' +
          '<label>插件 ID<input name="id" required pattern="[a-z0-9_\\-]{2,48}" value="' + esc(pf.id || "my-custom-style") + '" placeholder="my-custom-style"></label>' +
          '<label>显示名称<input name="name" required maxlength="28" value="' + esc(pf.name || "自定义样式插件") + '"></label>' +
          "</div>" +
          '<label>简介<input name="description" maxlength="80" value="' + esc(pf.description || "自定义画布样式与右键入口") + '"></label>' +
          '<div class="pc-sck-wrap"><span>权限范围</span><div class="pc-sck-grid">' +
          scopeChecks +
          "</div></div>" +
          '<label>CSS 样式<textarea name="cssCode" class="pc-code" spellcheck="false">' +
          esc(pf.cssCode !== undefined ? pf.cssCode : SAMPLE_CSS) +
          "</textarea></label>" +
          '<label>JS 入口<textarea name="jsCode" class="pc-code" spellcheck="false">' +
          esc(pf.jsCode !== undefined ? pf.jsCode : SAMPLE_JS) +
          "</textarea></label>" +
          '<p class="error danger" id="pc-err" hidden></p>' +
          '<div class="end"><button type="submit" class="primary">安装并启用</button></div>' +
          "</form>";

        const form = body.querySelector("#pc-install-form");
        form.onsubmit = async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const res = await AmbientShell.installPlugin({
            id: fd.get("id"),
            name: fd.get("name"),
            description: fd.get("description"),
            scopes: fd.getAll("scopes"),
            cssCode: fd.get("cssCode"),
            jsCode: fd.get("jsCode"),
          });
          if (!res.ok) {
            const errEl = body.querySelector("#pc-err");
            errEl.textContent = res.error || "安装失败";
            errEl.hidden = false;
            return;
          }
          studioPrefill = null;
          D.toast("插件已安装并热启用");
          tab = "installed";
          render();
        };
      }

      root.querySelectorAll("[data-pc-tab]").forEach((b) => {
        b.onclick = () => {
          tab = b.dataset.pcTab;
          render();
        };
      });
      const dirBtn = root.querySelector("#pc-open-dir");
      if (dirBtn) dirBtn.onclick = () => D.openPluginsDir();
    };

    BoardControls.modal(
      "插件与样式中心",
      '<div id="pc-root" class="lib-root"><div class="lib-tabs pc-tabs"></div><div class="lib-body pc-body"></div></div>',
      render,
      { wide: true },
    );
  }

  window.PluginCenter = { open };
})();
