# Ambient Board Public Widget SDK v1

Both built-in widgets (`bundled/widgets/*`) and user-created / cloned widgets (`%APPDATA%/AmbientBoard/widgets/<user.id>/`) run on the exact same `window.AmbientSDK.v1` contract.

## Package Structure
- `manifest.json` — `id`, `name`, `version`, `sdk: "1.0"`, `entry`, `style`, `defaultSkin`, `skins[]`, `defaultW/H`, `minW/H`, `capabilities: []`
- `settings.schema.json` — declarative config fields rendered automatically by `SchemaForm`
- `main.js` (or `view.json`) — calls `AmbientSDK.v1.defineWidget(id, { mount(el, ctx) })`
- `style.css` + `skins/<skinId>.css` — automatically scoped to `[data-widget-pkg="<id>"]` (never leaks across widgets)
- `assets/` — local images/fonts resolved via `ctx.ui.assetUrl("assets/...")`

## Isolation & Security Guarantees
- Per-instance content data (`ctx.data.get/set`) persists in `data/<instance-id>/state.json`, fully decoupled from `boards/<board-id>.json` and layout Undo/Redo.
- Cloning a bundled widget copies ONLY editable package files (`manifest.json`, `settings.schema.json`, `main.js`/`view.json`, `style.css`, `skins/`). It NEVER copies bundled trust identity, native capabilities (`net:http`), or user instance content.
