AmbientShell.definePlugin("ambient-flow", (ctx) => {
  "use strict";
  const { signal, events, commands, services, storage } = ctx;
  const { esc, icon } = Desk;
  const timers = new Set(), history = [], redo = [];
  let wires = [], selected = "", ready = false, dialog, pathMap = new Map();
  let activePath = [], budget = 0, resetAt = 0;
  const inputs = () => new Map(commands.list().map((c) => [c.id, c]));
  const outputs = () => new Map(events.list().map((e) => [e.id, e]));
  const compatible = (a, b) => a && b && (a.type === b.type || b.type === "pulse");
  function highlight(wire) {
    const path = pathMap.get(wire);
    if (path) path.animate([{ strokeWidth: 6, opacity: 1 }, { strokeWidth: 2, opacity: 0.7 }], 500);
  }
  function dispatch(wire, payload, path) {
    if (signal.aborted || !wires.includes(wire) || !wire.enabled) return;
    if (path.includes(wire) || path.length >= 32) return;
    const now = performance.now();
    if (now >= resetAt) { resetAt = now + 1000; budget = 0; }
    if (++budget > 128) {
      if (budget === 129) ctx.toast("接线台：已限制高频信号");
      return;
    }
    const previous = activePath;
    try {
      activePath = [...path, wire];
      highlight(wire);
      Promise.resolve(commands.run(wire.to, payload)).catch((e) => ctx.toast(String(e)));
    } catch (e) { ctx.toast(String(e)); }
    finally { activePath = previous; }
  }
  function transmit(value, id) {
    const path = activePath;
    for (const wire of wires) {
      if (!wire.enabled || wire.from !== id || path.includes(wire)) continue;
      if (!compatible(outputs().get(id), inputs().get(wire.to))) continue;
      if (!wire.delay) dispatch(wire, value, path);
      else if (timers.size < 128) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!signal.aborted && compatible(outputs().get(id), inputs().get(wire.to))) dispatch(wire, value, path);
        }, wire.delay);
        timers.add(timer);
      }
    }
  }
  function replace(next) {
    wires = next;
    selected = "";
    storage.set("wires", wires).catch((e) => ctx.toast(String(e)));
    render();
  }
  function edit(next) {
    history.push(wires);
    if (history.length > 40) history.shift();
    redo.length = 0;
    replace(next);
  }
  function link(from, to, delay = 0) {
    if (!ready || !compatible(outputs().get(from), inputs().get(to))) return false;
    if (wires.some((w) => w.from === from && w.to === to)) return false;
    if (wires.length >= 256) return false;
    edit([...wires, { from, to, delay: Math.min(60000, Math.max(0, Number(delay) || 0)), enabled: true }]);
    return true;
  }
  storage.get("wires", []).then((saved) => {
    if (signal.aborted) return;
    if (Array.isArray(saved)) wires = saved.filter((w) => w && typeof w.from === "string" &&
      typeof w.to === "string" && Number.isFinite(w.delay)).slice(0, 256);
    ready = true;
    render();
  }).catch((e) => ctx.toast(String(e)));
  events.on("*", transmit);
  services.provide("ambient.flow", { link, list: () => structuredClone(wires) });

  ctx.cards.define("button", {
    title: "信号按钮", icon: "Zap", defaultW: 210, defaultH: 120,
    mount(el, card) {
      const send = card.events.declare("press", { label: "按下按钮" });
      el.innerHTML = '<div class="af-node"><button class="primary">' + icon("Zap") + ' 发送信号</button></div>';
      el.querySelector("button").onclick = () => send();
    },
  });
  ctx.cards.define("counter", {
    title: "计数器", icon: "Hash", defaultW: 210, defaultH: 130,
    defaultState: () => ({ count: 0 }),
    mount(el, card) {
      el.innerHTML = '<div class="af-node"><span>计数器</span><b></b><button title="清零">' + icon("RotateCcw", 16) + '</button></div>';
      el.querySelector("b").textContent = card.getState().count || 0;
      const emit = card.events.declare("changed", { label: "计数变化", type: "number" });
      function set(count) { card.setState({ count }); emit(count); }
      el.querySelector("button").onclick = () => set(0);
      card.commands.register("increment", { label: "计数 +1", execute: () => set((card.getState().count || 0) + 1) });
      card.commands.register("reset", { label: "计数清零", execute: () => set(0) });
    },
    update(el, card) { el.querySelector("b").textContent = card.getState().count; },
  });

  function open() {
    if (dialog?.open) return;
    if (!ctx.hasScope("shell:overlay")) return ctx.toast("未授予画布浮层权限");
    dialog = ctx.overlays.create("af-editor", true);
    dialog.onclose = (e) => {
      if (e.target === dialog) { dialog = null; pathMap.clear(); }
    };
    render();
  }
  function port(p, side) {
    const instance = p.instance ? p.instance.slice(0, 6) + " · " : "";
    return '<button data-' + side + '="' + esc(p.id) + '" title="' + esc(p.id) + '">' +
      '<strong>' + esc(p.label) + '</strong><small>' + esc(instance + p.type + " · " + p.owner) + '</small></button>';
  }
  function draw() {
    if (!dialog?.open) return;
    const svg = dialog.querySelector("svg.af-lines");
    if (!svg) return;
    svg.replaceChildren();
    pathMap.clear();
    const box = svg.getBoundingClientRect();
    for (const wire of wires) {
      const a = dialog.querySelector('[data-from="' + CSS.escape(wire.from) + '"]');
      const b = dialog.querySelector('[data-to="' + CSS.escape(wire.to) + '"]');
      if (!a || !b) continue;
      const ar = a.getBoundingClientRect(), br = b.getBoundingClientRect();
      const y = ar.top + ar.height / 2 - box.top, z = br.top + br.height / 2 - box.top;
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M0 " + y + " C" + box.width * .55 + " " + y + " " + box.width * .45 + " " + z + " " + box.width + " " + z);
      if (!wire.enabled) path.setAttribute("stroke-dasharray", "4 5");
      svg.append(path);
      pathMap.set(wire, path);
    }
  }
  function render() {
    if (!dialog?.open) return;
    const out = outputs(), into = inputs();
    const button = (id, title, name, disabled = false) => '<button data-act="' + id + '" title="' + title +
      '" aria-label="' + title + '"' + (disabled ? ' disabled' : '') + '>' + icon(name, 16) + '</button>';
    const rows = wires.map((w, i) => {
      const a = out.get(w.from), b = into.get(w.to), ok = compatible(a, b);
      const tag = b?.instance ? " · " + b.instance.slice(0, 6) : "";
      return '<div class="af-row" data-index="' + i + '"><span title="' + esc(w.from + " → " + w.to) + '">' +
        (ok ? "" : "等待端口 · ") + esc(a?.label || w.from) + ' → ' + esc((b?.label || w.to) + tag) +
        '</span><input aria-label="延迟毫秒" type="number" min="0" max="60000" value="' + Number(w.delay) + '"> ms' +
        button("test", "测试线路", "Play", !ok || !w.enabled || a?.type !== "pulse") +
        button("toggle", w.enabled ? "暂停" : "启用", w.enabled ? "Pause" : "Power") +
        button("remove", "删除线路", "Trash2") + '</div>';
    }).join("");
    const scroll = dialog.querySelector(".af-scroll")?.scrollTop || 0;
    dialog.innerHTML = '<header>' + icon("Workflow") + '<strong>接线台</strong><small>Ambient Flow</small>' +
      button("undo", "撤销接线", "Undo2", !history.length) + button("redo", "重做接线", "Redo2", !redo.length) +
      button("close", "关闭", "X") + '</header><div class="af-labels"><b>输出事件</b><b>输入动作</b></div>' +
      '<section class="af-scroll"><div class="af-patch"><div>' + [...out.values()].map((p) => port(p, "from")).join("") +
      '</div><svg class="af-lines"></svg><div>' + [...into.values()].map((p) => port(p, "to")).join("") +
      '</div></div></section><footer>线路 · ' + wires.length + '</footer><section class="af-list">' +
      (rows || (ready ? '暂无线路' : '读取中')) + '</section>';
    dialog.querySelector(".af-scroll").scrollTop = scroll;
    const select = (id) => {
      selected = id;
      dialog.querySelectorAll("[data-from]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.from === id));
      dialog.querySelectorAll("[data-to]").forEach((b) => {
        b.disabled = !ready || !compatible(out.get(id), into.get(b.dataset.to)) ||
          wires.some((w) => w.from === id && w.to === b.dataset.to);
      });
    };
    select(selected);
    dialog.querySelectorAll("[data-from]").forEach((b) => {
      b.onclick = () => select(b.dataset.from);
      b.draggable = true;
      b.ondragstart = (e) => { select(b.dataset.from); e.dataTransfer.setData("text/plain", b.dataset.from); };
    });
    dialog.querySelectorAll("[data-to]").forEach((b) => {
      b.onclick = () => link(selected, b.dataset.to);
      b.ondragover = (e) => e.preventDefault();
      b.ondrop = (e) => { e.preventDefault(); link(selected, b.dataset.to); };
    });
    dialog.onclick = (e) => {
      const action = e.target.closest("[data-act]")?.dataset.act;
      if (!action) return;
      const index = Number(e.target.closest("[data-index]")?.dataset.index), wire = wires[index];
      const actions = {
        close: () => dialog.close(),
        undo() { redo.push(wires); replace(history.pop()); },
        redo() { history.push(wires); replace(redo.pop()); },
        test: () => dispatch(wire, undefined, []),
        toggle: () => edit(wires.map((w) => w === wire ? { ...w, enabled: !w.enabled } : w)),
        remove: () => edit(wires.filter((w) => w !== wire)),
      };
      actions[action]();
    };
    dialog.onchange = (e) => {
      if (e.target.tagName !== "INPUT") return;
      const index = +e.target.closest("[data-index]").dataset.index;
      const delay = Math.min(60000, Math.max(0, +e.target.value || 0));
      edit(wires.map((w, i) => i === index ? { ...w, delay } : w));
    };
    draw();
  }
  if (ctx.hasScope("shell:menu")) ctx.menu.addDesktopItem({ icon: "Workflow", label: "接线台", run: open });
  services.observe(render);
  window.addEventListener("resize", draw, { signal });
  ctx.onCleanup(() => {
    for (const timer of timers) clearTimeout(timer);
    dialog?.remove();
  });
});
