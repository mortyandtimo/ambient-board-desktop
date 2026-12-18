/* Shared contracts for extensions. Routing policies belong to subscribers. */
(function () {
  "use strict";
  const events = new Map(), commands = new Map(), services = new Map();
  const listeners = new Set(), observers = new Set();
  const valid = {
    pulse: () => true,
    text: (v) => typeof v === "string",
    number: Number.isFinite,
    boolean: (v) => typeof v === "boolean",
    json: (v) => v !== undefined,
  };
  const clone = (x) => x === undefined ? undefined : structuredClone(x);
  const describe = ({ id, owner, label, type, instance }) => ({ id, owner, label, type, instance });
  const list = (map) => Array.from(map.values(), describe);
  function call(fn, ...values) {
    try {
      const result = fn(...values);
      if (result?.catch) result.catch(console.error);
    } catch (e) { console.error(e); }
  }
  let scheduled = false;
  function changed() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      for (const fn of [...observers]) call(fn);
    });
  }

  function connect(owner, signal, allowed, localInstance = "") {
    function check() {
      if (signal.aborted || !allowed()) throw Error("扩展未启用或未授权通信：" + owner);
    }
    function own(remove) {
      signal.addEventListener("abort", remove, { once: true });
      return () => {
        signal.removeEventListener("abort", remove);
        remove();
      };
    }
    function subscribe(set, fn) {
      check();
      set.add(fn);
      return own(() => set.delete(fn));
    }
    function register(map, key, spec) {
      check();
      const type = spec.type || "pulse", instance = localInstance || spec.instance || "";
      if (!/^[a-z0-9_.-]+$/i.test(key) || !Object.hasOwn(valid, type)) throw Error("无效的端口或类型");
      const id = owner + "/" + encodeURIComponent(instance) + "/" + key;
      if (map.has(id)) throw Error("端口重复：" + id);
      const entry = { id, owner, instance, label: spec.label || key, type, execute: spec.execute };
      map.set(id, entry);
      changed();
      const dispose = own(() => {
        if (map.get(id) === entry) { map.delete(id); changed(); }
      });
      return { id, entry, dispose };
    }
    function declare(key, spec = {}) {
      const { id, entry, dispose } = register(events, key, spec);
      function emit(value) {
        check();
        if (events.get(id) !== entry) return false;
        if (!valid[entry.type](value)) throw TypeError(id);
        for (const fn of [...listeners]) call(fn, id, clone(value));
        return true;
      }
      return Object.assign(emit, { id, dispose });
    }
    function command(key, spec) {
      if (typeof spec?.execute !== "function") throw TypeError(key);
      const { id, dispose } = register(commands, key, spec);
      return { id, dispose };
    }
    // Widgets can expose their own ports without gaining read access to other instances.
    if (localInstance) return { events: { declare }, commands: { register: command } };
    return {
      events: {
        declare,
        list() { check(); return list(events); },
        on: (id, fn) => subscribe(listeners, (name, value) => {
          if (name === id || id === "*") return fn(value, name);
        }),
      },
      commands: {
        register: command,
        list() { check(); return list(commands); },
        run(id, value) {
          check();
          const c = commands.get(id);
          if (!c || !valid[c.type](value)) throw Error("命令不可用或参数类型错误：" + id);
          return c.execute(c.type === "pulse" ? undefined : clone(value));
        },
      },
      services: {
        observe: (fn) => subscribe(observers, fn),
        provide(name, api, version = 1) {
          check();
          if (!name || services.has(name)) throw Error("服务已注册：" + name);
          const entry = { api, version, owner };
          services.set(name, entry);
          changed();
          return own(() => {
            if (services.get(name) === entry) { services.delete(name); changed(); }
          });
        },
        get(name, version = 1) {
          check();
          const entry = services.get(name);
          if (entry?.version !== version) return null;
          return new Proxy(entry.api, {
            get(target, key) {
              const value = target[key];
              if (typeof value !== "function") return clone(value);
              return (...args) => {
                check();
                if (services.get(name) !== entry) throw Error("服务已停用：" + name);
                return value.apply(target, args);
              };
            },
            set: () => false,
          });
        },
      },
    };
  }

  // Stable topological pass: missing, disabled and cyclic dependencies stay dormant.
  function reconcile(records, activate, stop, restart) {
    const order = new Set(), dirty = new Set(restart ? [restart] : []);
    const ready = (rec) => Object.entries(rec.meta.requires).every(([name, version]) => {
      const dep = records.get(name);
      return order.has(dep) && (version === "*" || String(version) === dep.meta.version.split(".")[0]);
    });
    let previous;
    do {
      previous = order.size;
      for (const rec of records.values()) {
        if (!order.has(rec) && rec.meta.enabled && ready(rec)) {
          order.add(rec);
          if (Object.keys(rec.meta.requires).some((id) => dirty.has(id))) dirty.add(rec.meta.id);
        }
      }
    } while (previous !== order.size);
    for (const rec of [...records.values()].sort((a, b) => b.rank - a.rank)) {
      if (rec.live && (dirty.has(rec.meta.id) || !order.has(rec))) stop(rec);
      if (!order.has(rec)) rec.meta.status = rec.meta.enabled ? "blocked" : "disabled";
    }
    let rank = 0;
    for (const rec of order) {
      rec.rank = ++rank;
      if (!Object.keys(rec.meta.requires).every((id) => records.get(id)?.live)) {
        if (rec.live) stop(rec);
        rec.meta.status = "blocked";
      } else if (!rec.live) activate(rec);
    }
  }
  // Keep legacy callers working when an optional window provider is replaced.
  for (const [alias, key] of [["WidgetStudio", "shell.widget-studio"], ["ShortcutsWindow", "shell.shortcut-editor"]]) {
    Object.defineProperty(window, alias, { configurable: true, get: () => services.get(key)?.api });
  }
  window.AmbientExtensions = Object.freeze({ connect, reconcile, resolve: (name) => services.get(name)?.api });
})();
