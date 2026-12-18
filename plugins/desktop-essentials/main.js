AmbientShell.definePlugin("desktop-essentials", (ctx) => {
  "use strict";
  const D = Desk,
    P = Plane,
    { icon, esc } = D;
  const n2 = (n) => String(n).padStart(2, "0");
  const dayKey = (date) => [date.getFullYear(), n2(date.getMonth() + 1), n2(date.getDate())].join("-");
  const weekdays = "日一二三四五六";
  const day = () => new Date();
  const today = () => dayKey(day());
  const blank = () => ({});
  const shortcuts = [
    ["GitHub", "https://github.com", "github"],
    ["哔哩哔哩", "https://www.bilibili.com", "bilibili"],
    ["知乎", "https://www.zhihu.com", "zhihu"],
    ["YouTube", "https://youtube.com", "youtube"],
    ["豆瓣", "https://www.douban.com", "douban"],
  ];
  const defaults = () => ({
    day: today(),
    items: [
      { title: "整理本周的设计灵感" },
      { title: "确认周五的行程" },
      { title: "晚上去游泳" },
      { title: "给绿植浇水", done: true },
    ],
  });
  const types = {
    clock: ["时钟", "Clock3", 352, 214, 232, 136, blank],
    links: ["快捷访问", "Link", 352, 132, 240, 88, () => ({ links: shortcuts })],
    quiet: ["勿扰模式", "Moon", 106, 108, 90, 96, blank],
    sound: ["白噪音", "AudioLines", 106, 108, 90, 96, blank],
    night: ["深色模式", "SunMoon", 106, 108, 90, 96, blank],
    calendar: ["日历", "CalendarDays", 292, 282, 244, 248, blank],
    note: ["便签", "StickyNote", 292, 188, 196, 132, () => ({ value: "", updated: Date.now() })],
    tasks: ["待办", "ListChecks", 304, 292, 238, 186, () => ({ day: today(), items: [] })],
    focus: ["专注计时", "Timer", 304, 178, 248, 132, () => ({ duration: 1500, left: 1500, sessions: 0 })],
    device: ["本机状态", "Monitor", 304, 168, 236, 148, blank],
  };
  const toggles = ["quiet", "sound", "night"];
  let audio = null;
  const tone = { quiet: "purple", sound: "green", night: "blue" };
  const button = (act, label, name, cls = "") =>
    '<button class="' +
    cls +
    '" title="' +
    esc(label) +
    '" aria-label="' +
    esc(label) +
    '" data-do="' +
    act +
    '">' +
    icon(name, 17) +
    "</button>";

  function add(name, options = {}, state, id) {
    if (window.AmbientSDK && AmbientSDK.v1.getPackage(name)) {
      return AmbientSDK.v1.addWidgetInstance(name, { ...options, id, initialData: state, skipHistory: true });
    }
    const [title, , w, h, minW, minH, init] = types[name];
    const fixed = toggles.includes(name);
    const width = Math.min(w, Math.max(minW, innerWidth - 28));
    return D.create(
      {
        title,
        id,
        w: width,
        h,
        minW,
        minH,
        sizing: fixed ? "fixed" : "free",
        source: "local",
        state: state || init(),
        pinned: true,
      },
      { ...options, local: name },
    );
  }

  function seed() {
    for (const name of Object.keys(types)) {
      if (name === "device") continue;
      let state;
      if (name === "tasks") state = defaults();
      if (name === "note")
        state = { value: "周末去山里走走，记得带上相机。\n回来把上次的照片也一起洗了。", updated: Date.now() };
      add(name, { restoring: true }, state, "home-" + name);
    }
    syncCalendars();
    layout();
  }

  // Only the initial positions are composed. There are no persistent columns or slots.
  function layout() {
    const gap = 16,
      bounds = innerWidth - 36;
    const columns = bounds >= 980 ? 3 : bounds >= 666 ? 2 : 1;
    const width = columns === 3 ? 980 : columns === 2 ? 672 : Math.min(352, innerWidth - 28);
    const left = Math.round((innerWidth - width) / 2);
    const top = columns === 3 ? Math.max(84, Math.round((innerHeight - 486) / 2)) : 76;
    const unit = (Math.min(width, 352) - 2 * gap) / 3;
    const spots = {
      clock: [0, 0],
      links: [0, 230],
      quiet: [0, 378],
      sound: [unit + gap, 378],
      night: [(unit + gap) * 2, 378],
      calendar: [368, 0],
      note: [368, 298],
      tasks: [676, 0],
      focus: [676, 308],
    };
    if (columns === 2) Object.assign(spots, { tasks: [0, 502], focus: [368, 502] });
    if (columns === 1)
      Object.assign(spots, { calendar: [0, 502], tasks: [0, 800], focus: [0, 1108], note: [0, 1302] });
    for (const s of D.all()) {
      const kind = s.local || s.packageId;
      if (!s.id.startsWith("home-") || !kind || !spots[kind] || s.locked) continue;
      const [x, y] = spots[kind];
      s.x = x + left;
      s.y = y + top;
      s.w = toggles.includes(kind)
        ? unit
        : columns === 1
          ? width
          : columns === 2
            ? x
              ? 304
              : 352
            : types[kind][2];
      D.paint(s);
    }
  }

  function toggleHTML(s) {
    const [label, name] = types[s.local];
    const active = { quiet: D.prefs.dnd, night: D.prefs.surface === "dark", sound: !!audio }[s.local];
    return (
      '<button class="toggle ' +
      tone[s.local] +
      '" data-do="toggle" aria-pressed="' +
      active +
      '"><span>' +
      icon(name, 23) +
      "</span><strong>" +
      label +
      "</strong><i></i></button>"
    );
  }

  function timeParts(now) {
    const pct = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
    return [
      n2(now.getHours()) + ":" + n2(now.getMinutes()),
      ":" + n2(now.getSeconds()),
      now.getMonth() + 1 + "月" + now.getDate() + "日　星期" + weekdays[now.getDay()],
      Math.round(pct),
    ];
  }

  function clock() {
    const [time, sec, date, pct] = timeParts(day());
    return (
      '<div class="time">' +
      '<div class="clock-main"><strong>' +
      time +
      '</strong><em class="clock-sec">' +
      sec +
      "</em></div>" +
      "<span>" +
      date +
      "</span>" +
      '<div class="day-bar" aria-hidden="true"><i style="width:' +
      pct +
      '%"></i></div>' +
      "</div>"
    );
  }

  function taskDaysMap() {
    const map = new Map();
    for (const c of D.all()) {
      if (c.local !== "tasks" || !c.state) continue;
      const curDay = c.state.day || today();
      if (Array.isArray(c.state.items) && c.state.items.length) {
        map.set(curDay, (map.get(curDay) || 0) + c.state.items.filter((t) => !t.done).length);
      }
      if (c.state.byDay && typeof c.state.byDay === "object") {
        for (const [k, arr] of Object.entries(c.state.byDay)) {
          if (k === curDay || !Array.isArray(arr) || !arr.length) continue;
          map.set(k, (map.get(k) || 0) + arr.filter((t) => !t.done).length);
        }
      }
    }
    return map;
  }

  function calendar(s) {
    const now = day(),
      date = new Date(now.getFullYear(), now.getMonth() + (s.state.offset || 0), 1);
    const y = date.getFullYear(),
      m = date.getMonth();
    const first = (date.getDay() + 6) % 7;
    const count = Math.ceil((first + new Date(y, m + 1, 0).getDate()) / 7) * 7;
    const todos = taskDaysMap();
    const header =
      '<div class="row"><button class="month" data-do="today" title="回到今天">' +
      y +
      "年 " +
      (m + 1) +
      "月</button><div>" +
      button("prev", "上个月", "ChevronLeft") +
      button("next", "下个月", "ChevronRight") +
      "</div></div>";
    const labels = Array.from("一二三四五六日", (x) => "<span>" + x + "</span>").join("");
    let cells = "";
    for (let i = 0; i < count; i++) {
      const d = new Date(y, m, i + 1 - first),
        k = dayKey(d);
      const pending = todos.get(k) || 0;
      const cls = [
        m !== d.getMonth() ? "outside" : "",
        k === today() ? "today" : "",
        s.state.selected === k ? "selected" : "",
        pending > 0 ? "has-todo" : "",
      ]
        .filter(Boolean)
        .join(" ");
      cells +=
        '<button class="' +
        cls +
        '" data-do="day" data-day="' +
        k +
        '" title="' +
        k +
        (pending > 0 ? " · " + pending + " 项未完成" : "") +
        '">' +
        d.getDate() +
        "</button>";
    }
    const sel = s.state.selected || today();
    const selPending = todos.get(sel) || 0;
    const footLabel = sel === today() ? "今天" : sel.slice(5).replace("-", "/");
    const foot =
      '<div class="cal-foot"><span>' +
      footLabel +
      "</span><em>" +
      (selPending > 0 ? selPending + " 项待办未完成" : "点击日期联动待办") +
      "</em></div>";
    return header + '<div class="dates">' + labels + cells + "</div>" + foot;
  }

  function tasks(s) {
    const items = Array.isArray(s.state.items) ? s.state.items : [],
      key = s.state.day || today();
    const done = items.filter((t) => t.done).length;
    const pct = items.length ? Math.round((done / items.length) * 100) : 0;
    const label = key === today() ? "今日待办" : key.slice(5).replace("-", "/") + " 待办";
    const clearBtn =
      done > 0 ? '<button class="task-clear" data-do="clearDone" title="清理已完成">清理</button>' : "";
    const rows = items.length
      ? items
          .map(
            (t, i) =>
              '<div class="task ' +
              (t.done ? "done" : "") +
              '" data-index="' +
              i +
              '">' +
              button("check", t.done ? "标为未完成" : "完成", t.done ? "CheckCircle2" : "Circle", "check") +
              '<input aria-label="待办事项" class="task-input" value="' +
              esc(t.title) +
              '">' +
              button("delete", "删除待办", "X", "erase") +
              "</div>",
          )
          .join("")
      : '<div class="widget-empty">今天还没有待办，在下方输入添加</div>';
    return (
      '<div class="row"><h3>' +
      esc(label) +
      '</h3><div class="task-head-r">' +
      clearBtn +
      '<span class="count">' +
      done +
      " / " +
      items.length +
      "</span></div></div>" +
      '<div class="task-progress" aria-hidden="true"><i style="width:' +
      pct +
      '%"></i></div>' +
      '<div class="scrollable tasks-list">' +
      rows +
      '</div><form class="task-add">' +
      button("submit", "添加待办", "Plus") +
      '<input placeholder="添加待办" aria-label="添加待办" maxlength="96"></form>'
    );
  }

  function note(s) {
    const val = s.state.value || "";
    const len = val.replace(/\s+/g, "").length;
    const stamp = new Date(s.state.updated || Date.now()).toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return (
      '<div class="row"><h3>随手记</h3><div class="note-tools">' +
      button("copy", "复制便签内容", "Copy") +
      button("write", "编辑便签", "SquarePen") +
      "</div></div>" +
      '<textarea aria-label="便签内容" placeholder="记点什么…"></textarea>' +
      '<div class="note-foot"><span class="note-chars">' +
      len +
      " 字</span><small>" +
      stamp +
      "</small></div>"
    );
  }

  function links(s) {
    const list = Array.isArray(s.state.links) ? s.state.links : [];
    const anchors = list.length
      ? list
          .map(([label, url, logo], i) => {
            const face = logo
              ? '<i class="brand ' + logo + '"><img alt="" src="assets/' + logo + '.svg"></i>'
              : "<i>" + esc(label.slice(0, 1)) + "</i>";
            return (
              '<a href="' +
              esc(url) +
              '" title="' +
              esc(label) +
              '" target="_blank" rel="noopener noreferrer" data-link="' +
              i +
              '">' +
              face +
              "<small>" +
              esc(label) +
              "</small></a>"
            );
          })
          .join("")
      : '<div class="widget-empty">点右上角添加常用网址</div>';
    return (
      '<div class="row"><h3>快捷访问</h3>' +
      button("manage", "编辑快捷访问", "Plus") +
      '</div><div class="scrollable bookmarks">' +
      anchors +
      "</div>"
    );
  }

  const leftTime = (st) => (st.end ? Math.max(0, Math.ceil((st.end - Date.now()) / 1000)) : st.left);
  const display = (secs) => n2(Math.floor(secs / 60)) + ":" + n2(secs % 60);

  function focus(s) {
    const st = s.state,
      left = leftTime(st);
    const ratio = st.duration > 0 ? Math.max(0, Math.min(1, left / st.duration)) : 0;
    const mins = Math.round(st.duration / 60);
    const presets = [15, 25, 45]
      .map(
        (m) =>
          '<button type="button" class="focus-preset' +
          (mins === m ? " active" : "") +
          '" data-do="preset" data-min="' +
          m +
          '">' +
          m +
          "m</button>",
      )
      .join("");
    const sessions = Number(st.sessions) || 0;
    return (
      '<div class="row"><h3>专注计时</h3>' +
      button("duration", "专注时长", "Ellipsis") +
      "</div>" +
      '<div class="timer"><div class="ring" style="--progress:' +
      ratio * 360 +
      'deg">' +
      icon("Timer", 31) +
      "</div>" +
      '<div class="timer-ctl"><strong>' +
      display(left) +
      '</strong><div class="actions">' +
      button("play", st.end ? "暂停" : "开始", st.end ? "Pause" : "Play", "start") +
      button("restart", "重置", "RotateCcw") +
      "</div></div></div>" +
      '<div class="focus-bar" aria-hidden="true"><i style="width:' +
      Math.round(ratio * 100) +
      '%"></i></div>' +
      '<div class="focus-extra"><div class="focus-presets">' +
      presets +
      '</div><span class="focus-meta">已完成 ' +
      sessions +
      " 次</span></div>"
    );
  }

  function device() {
    const online = navigator.onLine;
    return (
      '<div class="row"><h3>本机状态</h3>' +
      icon("Monitor") +
      '</div><p class="row">网络<span class="dev-net ' +
      (online ? "on" : "off") +
      '"><i></i>' +
      (online ? "已连接" : "离线") +
      "</span></p>" +
      '<p class="row">屏幕<span>' +
      screen.width +
      " × " +
      screen.height +
      '</span></p><p class="row">时区<span>' +
      esc(Intl.DateTimeFormat().resolvedOptions().timeZone) +
      "</span></p>"
    );
  }

  const renderer = {
    clock,
    calendar,
    links,
    tasks,
    note,
    focus,
    device,
    quiet: toggleHTML,
    night: toggleHTML,
    sound: toggleHTML,
  };

  function render(s, el) {
    el.innerHTML = renderer[s.local](s);
    if (s.local === "note") el.querySelector("textarea").value = s.state.value || "";
  }

  function syncCalendars() {
    for (const c of D.all()) if (c.local === "calendar" && !c.capsule) D.render(c);
  }

  function noise() {
    if (audio) {
      audio.close();
      audio = null;
      return;
    }
    audio = new AudioContext();
    const buffer = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() - 0.5) * 0.065;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(audio.destination);
    source.start();
  }

  const change = (s, patch) => D.api.update(s.id, { state: patch });

  function setDate(s, key) {
    change(s, { selected: key });
    const target = D.all().find((c) => c.local === "tasks");
    if (!target || target.state.day === key) return;
    const byDay = { ...target.state.byDay, [target.state.day]: target.state.items };
    change(target, { day: key, items: byDay[key] || [], byDay });
    syncCalendars();
  }

  function toggle(s) {
    if (s.local === "quiet") return D.api.setDnd(!D.prefs.dnd);
    if (s.local === "night")
      return D.api.setAppearance({ surface: D.prefs.surface === "dark" ? "daylight" : "dark" });
    noise();
    for (const c of D.all()) if (c.local === "sound") D.render(c);
  }

  const actions = {
    toggle,
    prev: (s) => change(s, { offset: (s.state.offset || 0) - 1 }),
    next: (s) => change(s, { offset: (s.state.offset || 0) + 1 }),
    today: (s) => {
      s.state.offset = 0;
      setDate(s, today());
    },
    day: (s, btn) => setDate(s, btn.dataset.day),
    manage: (s) => BoardControls.editLinks(s),
    write: (s) => D.element(s).querySelector("textarea").focus(),
    copy: (s) => {
      const txt = s.state.value || "";
      if (!txt.trim()) return D.toast("便签为空");
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(txt).then(
          () => D.toast("已复制便签内容"),
          () => D.toast("复制失败"),
        );
      } else D.toast("已选中便签");
    },
    check: (s, btn) => {
      const t = s.state.items[btn.parentNode.dataset.index];
      t.done = !t.done;
      if (t.done) ports.get(s.id)?.done();
      change(s, {});
      syncCalendars();
    },
    delete: (s, btn) => {
      s.state.items.splice(+btn.parentNode.dataset.index, 1);
      change(s, {});
      syncCalendars();
    },
    clearDone: (s) => {
      s.state.items = s.state.items.filter((t) => !t.done);
      change(s, {});
      syncCalendars();
    },
    duration: (s) => BoardControls.duration(s),
    preset: (s, btn) => {
      const secs = Math.max(60, Number(btn.dataset.min) * 60);
      change(s, { duration: secs, left: secs, end: 0 });
    },
    restart: (s) => change(s, { end: 0, left: s.state.duration }),
    play: (s) => {
      const running = !!s.state.end;
      change(s, running ? { left: leftTime(s.state), end: 0 }
        : { end: Date.now() + (s.state.left || s.state.duration) * 1000 });
      if (!running) ports.get(s.id)?.started();
    },
  };

  function click(s, e) {
    const btn = e.target.closest("[data-do]");
    if (!btn) return;
    const act = btn.dataset.do;
    actions[act]?.(s, btn);
  }

  P.world.addEventListener("submit", (e) => {
    if (!e.target.matches(".task-add")) return;
    e.preventDefault();
    const s = D.surfaces.get(e.target.closest("article").dataset.surfaceId);
    const title = e.target.querySelector("input").value.trim();
    if (!title) return;
    s.state.items.push({ title });
    change(s, {});
    syncCalendars();
    const list = D.element(s).querySelector(".tasks-list");
    list.scrollTop = list.scrollHeight;
    D.element(s).querySelector(".task-add input").focus();
  }, { signal: ctx.signal });

  P.world.addEventListener("input", (e) => {
    const el = e.target,
      s = D.surfaces.get(el.closest("article")?.dataset.surfaceId);
    if (s?.local === "note") {
      s.state.value = el.value;
      s.state.updated = Date.now();
      const cardEl = D.element(s);
      const stamp = cardEl.querySelector(".note-foot small");
      const chars = cardEl.querySelector(".note-chars");
      if (stamp)
        stamp.textContent = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
      if (chars) chars.textContent = el.value.replace(/\s+/g, "").length + " 字";
    } else if (s?.local === "tasks" && el.matches(".task-input")) {
      s.state.items[el.parentNode.dataset.index].title = el.value;
    } else return;
    D.save();
  }, { signal: ctx.signal });

  ctx.board.on("removed", ({ surface }) => {
    detach(surface.id);
    if (surface.local === "sound" && audio && !D.all().some((c) => c.local === "sound")) noise();
    if (surface.local === "tasks") syncCalendars();
  });
  for (const ev of ["online", "offline", "resize"])
    window.addEventListener(ev, () => {
      for (const s of D.all()) if (s.local === "device") D.render(s);
    }, { signal: ctx.signal });

  function tick(s, el, now) {
    if (s.capsule && s.local !== "focus") return;
    if (s.local === "focus" && s.state.end) {
      const left = leftTime(s.state);
      if (!left) {
        change(s, { end: 0, left: s.state.duration, sessions: (Number(s.state.sessions) || 0) + 1 });
        ports.get(s.id)?.completed();
        if (!D.prefs.dnd) D.toast("本次专注已完成");
        return;
      }
      const strong = el.querySelector(".timer strong");
      const ring = el.querySelector(".ring");
      const bar = el.querySelector(".focus-bar i");
      const ratio = s.state.duration > 0 ? left / s.state.duration : 0;
      if (strong) strong.textContent = display(left);
      if (ring) ring.style.setProperty("--progress", ratio * 360 + "deg");
      if (bar) bar.style.width = Math.round(ratio * 100) + "%";
    }
    if (s.local === "clock") {
      const [time, sec] = timeParts(new Date(now));
      const strong = el.querySelector(".time strong");
      const secEl = el.querySelector(".clock-sec");
      if (strong && strong.textContent !== time) D.render(s);
      else if (secEl && secEl.textContent !== sec) secEl.textContent = sec;
    }
  }

  const ports = new Map();
  function detach(id) {
    const group = ports.get(id);
    if (!group) return;
    for (const port of Object.values(group)) port.dispose();
    ports.delete(id);
  }
  function attach({ surfaceId, local }) {
    if (!ctx.hasScope("runtime:connect") || ports.has(surfaceId)) return;
    const s = D.surfaces.get(surfaceId);
    if (!s) return;
    const event = (key, label) => ctx.events.declare(key, { label, instance: s.id });
    const command = (key, label, execute) => ctx.commands.register(key, { label, instance: s.id, execute });
    if (local === "tasks") ports.set(s.id, { done: event("done", "完成待办") });
    if (local === "focus") ports.set(s.id, {
      started: event("started", "开始专注"), completed: event("completed", "完成专注"),
      start: command("start", "开始计时", () => { if (!s.state.end) actions.play(s); }),
      pause: command("pause", "暂停计时", () => { if (s.state.end) actions.play(s); }),
    });
  }
  if (ctx.hasScope("runtime:connect")) {
    ctx.commands.register("quiet", { label: "开启勿扰", execute: () => D.api.setDnd(true) });
    ctx.commands.register("resume", { label: "关闭勿扰", execute: () => D.api.setDnd(false) });
    ctx.commands.register("dark", { label: "深色主题", execute: () => D.api.setAppearance({ surface: "dark" }) });
    ctx.commands.register("light", { label: "日光主题", execute: () => D.api.setAppearance({ surface: "daylight" }) });
  }
  ctx.onCleanup(() => { if (audio) noise(); });
  ctx.board.on("mounted", attach);
  ctx.cards.registerLegacy({ seed, layout, render, click, tick, add, types, syncCalendars });
  for (const s of D.all()) attach({ surfaceId: s.id, local: s.local });
});
