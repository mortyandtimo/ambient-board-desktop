AmbientShell.definePlugin("web-panels", (ctx) => {
  "use strict";
  const presets = [
    ["ChatGPT", "https://chatgpt.com/"],
    ["Claude", "https://claude.ai/"],
    ["Gemini", "https://gemini.google.com/"],
    ["DeepSeek", "https://chat.deepseek.com/"],
    ["豆包", "https://www.doubao.com/"],
    ["Kimi", "https://www.kimi.com/"],
  ];
  function validate(raw) {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        url.href.length > 4096 || url.hostname.includes("ambient.local")) throw Error("地址无效");
    return url;
  }
  ctx.cards.define("panel", {
    title: "AI 面板", desc: "独立网页 · 自定义站点", icon: "PanelsTopLeft",
    preserveView: true, defaultW: 460, defaultH: 540, minW: 305, minH: 320,
    mount(el, card) {
      const { esc, icon } = card;
      const { url, name } = card.getState();
      let dispose;
      function choose() {
        dispose?.();
        el.innerHTML = '<section class="ap-setup"><header>' + icon("PanelsTopLeft") +
          '<strong>AI 面板</strong>' + (url ? '<button title="取消">' + icon("X", 16) + '</button>' : "") +
          '</header><div class="ap-grid">' + presets.map(([label, link]) => '<button type="button" data-url="' +
          esc(link) + '">' + esc(label) + '</button>').join("") +
          '</div><form><input aria-label="面板名称" placeholder="面板名称" maxlength="60" value="' + esc(name || "") +
          '"><input required type="url" aria-label="站点地址" placeholder="https://" value="' + esc(url || "") +
          '"><button class="primary">打开站点</button></form></section>';
        const save = (label, link) => {
          try {
            const next = validate(link);
            const title = label.trim() || next.hostname;
            card.updateSurface({ title, state: { name: title, url: next.href } });
          } catch { card.toast("请输入有效的 HTTPS 站点地址"); }
        };
        for (const item of el.querySelectorAll("[data-url]")) {
          item.onclick = () => save(item.textContent, item.dataset.url);
        }
        el.querySelector("form").onsubmit = (e) => {
          e.preventDefault();
          const [label, link] = el.querySelectorAll("input");
          save(label.value, link.value);
        };
        if (url) el.querySelector("header button").onclick = display;
      }
      function display() {
        let checked;
        try { checked = validate(url); } catch { choose(); return; }
        const title = name || checked.hostname;
        el.innerHTML = '<section class="ap-view"><header>' + icon("Globe", 15) + '<strong title="' + esc(checked.href) + '">' +
          esc(title) + '</strong><button title="重新打开首页">' + icon("RefreshCw", 15) + '</button>' +
          '<a target="_blank" rel="noopener" title="在浏览器中打开" href="' + esc(checked.href) + '">' +
          icon("ExternalLink", 15) + '</a><button title="切换站点">' + icon("Settings2", 15) +
          '</button></header><div class="ap-content"><span>' + esc(checked.hostname) + '</span></div></section>';
        const [reload, settings] = el.querySelectorAll("button");
        settings.onclick = choose;
        reload.onclick = () => { dispose?.(); display(); };
        const target = el.querySelector(".ap-content");
        const failed = () => { target.querySelector("span").textContent = "网页不可用 · 可在浏览器中打开"; };
        dispose = ctx.hasScope("view:web") && card.mountWebView(target, checked.href, failed);
        if (!dispose) { dispose = null; failed(); }
      }
      if (ctx.hasScope("runtime:connect")) {
        card.commands.register("configure", { label: "选择站点", execute: choose });
      }
      if (url) display();
      else choose();
    },
  });
  ctx.menu.addDesktopItem(({ point }) => ({
    icon: "PanelsTopLeft", label: "新建 AI 面板",
    run: () => AmbientShell.addPluginCard("web-panels:panel", { center: point, focus: true }),
  }));
});
