/* Compatibility facade for saved local card IDs and v1 callers. */
(function () {
  const providers = new Map();
  const types = Object.create(null);
  function register(provider) {
    const ids = Object.keys(provider.types);
    if (ids.some((id) => providers.has(id))) throw Error("组件类型冲突");
    function refresh() {
      for (const s of Desk.all()) if (ids.includes(s.local)) Desk.render(s);
    }
    for (const id of ids) {
      providers.set(id, provider);
      types[id] = provider.types[id];
    }
    refresh();
    return () => {
      for (const id of ids) {
        providers.delete(id);
        delete types[id];
      }
      refresh();
    };
  }
  function add(type, options = {}, state, id) {
    if (AmbientSDK.v1.getPackage(type)?.enabled) {
      return AmbientSDK.v1.addWidgetInstance(type, { ...options, id, initialData: state, skipHistory: true });
    }
    const provider = providers.get(type);
    if (!provider) return null;
    return provider.add(type, options, state, id);
  }
  function render(s, el) {
    const provider = providers.get(s.local);
    if (provider) provider.render(s, el);
    else el.replaceChildren();
  }
  function broadcast(method) {
    for (const plugin of new Set(providers.values())) plugin[method]?.();
  }
  window.LocalCards = {
    register, types, render, add,
    click: (s, e) => providers.get(s.local)?.click(s, e),
    tick: (s, el, now) => providers.get(s.local)?.tick(s, el, now),
    seed: () => broadcast("seed"),
    layout: () => broadcast("layout"),
    syncCalendars: () => broadcast("syncCalendars"),
  };
  window.RssCard = { openConfig: (s) => providers.get("rss")?.openConfig(s) };
})();
