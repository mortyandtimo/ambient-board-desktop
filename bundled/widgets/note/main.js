AmbientSDK.v1.defineWidget("note", {
  mount(el, ctx) {
    const changed = ctx.events?.declare("edited", { label: "便签已编辑" });
    const render = () => {
      const cfg = ctx.getConfig();
      const data = ctx.data.get();
      const text = typeof data.value === "string" ? data.value : "";
      const len = text.replace(/\s+/g, "").length;
      const stamp = new Date(data.updated || Date.now()).toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit"
      });
      const existingTa = el.querySelector(".pkg-note-ta");
      if (existingTa && document.activeElement === existingTa) {
        const h3 = el.querySelector(".pkg-note-head h3");
        if (h3) h3.textContent = cfg.heading || "随手记";
        existingTa.style.fontSize = (Number(cfg.fontSize) || 14) + "px";
        return;
      }

      el.innerHTML =
        '<div class="pkg-note">' +
        '<div class="pkg-note-head"><h3>' + ctx.ui.esc(cfg.heading || "随手记") + '</h3>' +
        '<div class="pkg-note-tools">' +
        '<button type="button" data-note-act="copy" title="复制便签">' + ctx.ui.icon("Copy", 16) + "</button>" +
        '<button type="button" data-note-act="focus" title="编辑便签">' + ctx.ui.icon("SquarePen", 16) + "</button>" +
        "</div></div>" +
        '<textarea class="pkg-note-ta" aria-label="便签内容" placeholder="记点什么…" style="font-size:' + (Number(cfg.fontSize) || 14) + 'px"></textarea>' +
        '<div class="pkg-note-foot">' +
        (cfg.showWordCount !== false ? '<span class="pkg-note-chars">' + len + " 字</span>" : "<span></span>") +
        '<small class="pkg-note-time">' + stamp + "</small>" +
        "</div></div>";

      const ta = el.querySelector(".pkg-note-ta");
      ta.value = text;
      ta.addEventListener("input", () => {
        const val = ta.value;
        const now = Date.now();
        ctx.data.set({ value: val, updated: now });
        changed?.();
        const ch = el.querySelector(".pkg-note-chars");
        const tm = el.querySelector(".pkg-note-time");
        if (ch) ch.textContent = val.replace(/\s+/g, "").length + " 字";
        if (tm) tm.textContent = new Date(now).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
      });

      el.querySelector('[data-note-act="focus"]').onclick = () => ta.focus();
      el.querySelector('[data-note-act="copy"]').onclick = () => {
        const val = ta.value || "";
        if (!val.trim()) return ctx.ui.toast("便签为空");
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val).then(() => ctx.ui.toast("已复制便签内容"), () => ctx.ui.toast("复制失败"));
        }
      };
    };

    render();
    return { update: render };
  }
});
