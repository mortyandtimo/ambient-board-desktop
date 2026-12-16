/* Ambient Board v4.0 — Separated Storage & Legacy Migration Provider
 * Persists global settings (settings.json), board layout/skin/overrides (boards/default.json,
 * stripping packaged widget content state), and migrates legacy board-state.json non-destructively.
 */
(function () {
  "use strict";

  const LEGACY_KEY = "ambient.canvas.v9";
  const WEB_SETTINGS_KEY = "ambient.v4.settings";
  const WEB_BOARD_KEY = "ambient.v4.board.default";

  function safeJson(raw) {
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function migrateCards(cards) {
    const hasPkg = (id) => !!(window.AmbientSDK && AmbientSDK.v1.getPackage(id));
    return cards.map((raw) => {
      const c = { ...raw };
      if (!c.packageId && (c.local === "clock" || c.local === "note") && hasPkg(c.local)) {
        const pkgId = c.local;
        if (pkgId === "note" && c.state && Object.keys(c.state).length) {
          const cur = AmbientSDK.v1.getInstanceData(c.id);
          if (!Object.keys(cur).length) AmbientSDK.v1.setInstanceData(c.id, c.state, true);
        }
        c.packageId = pkgId;
        c.skin = c.skin || (pkgId === "clock" ? "native" : "warm");
        c.config = c.config || {};
        c.source = "bundled";
        c.local = null;
      }
      return c;
    });
  }

  function load(vault) {
    let sep = null;
    if (vault && typeof vault.loadSeparatedState === "function") {
      sep = vault.loadSeparatedState();
    } else {
      const s = safeJson(localStorage.getItem(WEB_SETTINGS_KEY));
      const b = safeJson(localStorage.getItem(WEB_BOARD_KEY));
      if (s || b) sep = { settings: s, board: b };
    }

    const legacyRaw = vault ? vault.loadInitialState() : localStorage.getItem(LEGACY_KEY);
    const legacy = safeJson(legacyRaw);

    if (sep && sep.board && Array.isArray(sep.board.cards)) {
      const settingsObj = sep.settings || {};
      if (vault && settingsObj.inputBindings && window.InputBindings) {
        InputBindings.set(settingsObj.inputBindings);
      }
      const prefs = settingsObj.prefs || (legacy && legacy.prefs) || {};
      return {
        prefs,
        cards: migrateCards(sep.board.cards),
        customized: !!sep.board.customized,
        pan: sep.board.pan || null,
        width: sep.board.width || innerWidth,
        migrated: false,
      };
    }

    if (legacy && Array.isArray(legacy.cards)) {
      return {
        prefs: legacy.prefs || {},
        cards: migrateCards(legacy.cards),
        customized: !!legacy.customized,
        pan: legacy.pan || null,
        width: legacy.width || innerWidth,
        migrated: true,
      };
    }

    return null;
  }

  function save(vault, snap) {
    const settingsPayload = {
      version: "0.1.0",
      prefs: snap.prefs,
      inputBindings: window.InputBindings ? InputBindings.get() : undefined,
    };
    const boardCards = snap.cards.map((c) => {
      if (!c.packageId) return c;
      const copy = { ...c };
      copy.state = {};
      return copy;
    });
    const boardPayload = {
      version: "0.1.0",
      boardId: "default",
      customized: !!snap.customized,
      cards: boardCards,
      pan: snap.pan,
      width: snap.width,
    };
    const settingsJson = JSON.stringify(settingsPayload);
    const boardJson = JSON.stringify(boardPayload);
    const legacyJson = JSON.stringify(snap);

    if (vault) {
      // Write separated files BEFORE legacy save_state (which completes quit-flush DestroyWindow).
      if (typeof vault.saveSettings === "function") vault.saveSettings(settingsJson);
      if (typeof vault.saveBoard === "function") vault.saveBoard("default", boardJson);
      vault.saveBoardState(legacyJson);
    }
    try {
      localStorage.setItem(WEB_SETTINGS_KEY, settingsJson);
      localStorage.setItem(WEB_BOARD_KEY, boardJson);
      localStorage.setItem(LEGACY_KEY, legacyJson);
      return true;
    } catch {
      return !!vault;
    }
  }

  window.BoardStorage = { load, save };
})();
