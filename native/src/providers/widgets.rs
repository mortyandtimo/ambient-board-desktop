use crate::json_min::{parse_json, JsonVal};
use crate::paths_storage::{read_utf8_with_backup, write_atomic_utf8, AppPaths};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Clone, Debug)]
pub struct DiscoveredWidget {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub source: String, // "bundled" | "user"
    pub trusted: bool,
    pub enabled: bool,
    pub capabilities: Vec<String>,
    pub manifest_raw: String,
    pub schema_raw: String,
    pub view_raw: String,
    pub js_code: String,
    pub css_code: String,
    pub skins: BTreeMap<String, String>,
    pub has_rollback: bool,
}

pub struct WidgetPackageHost {
    paths: AppPaths,
    enabled_map: BTreeMap<String, bool>,
    widgets: BTreeMap<String, DiscoveredWidget>,
}

pub fn sanitize_pkg_id(raw: &str) -> Option<String> {
    let s = raw.trim().to_ascii_lowercase();
    if s.len() < 2 || s.len() > 48 {
        return None;
    }
    if !s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_' || b == b'.') {
        return None;
    }
    if s.starts_with('.') || s.ends_with('.') || s.contains("..") {
        return None;
    }
    Some(s)
}

fn sanitize_skin_id(raw: &str) -> Option<String> {
    let s = raw.trim().to_ascii_lowercase();
    if s.is_empty() || s.len() > 36 {
        return None;
    }
    if !s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_') {
        return None;
    }
    Some(s)
}

impl WidgetPackageHost {
    pub fn new(paths: AppPaths) -> Self {
        let mut h = Self {
            paths,
            enabled_map: BTreeMap::new(),
            widgets: BTreeMap::new(),
        };
        h.load_enabled_map();
        h.reload_all();
        h
    }

    fn load_enabled_map(&mut self) {
        self.enabled_map.clear();
        let Some(raw) = read_utf8_with_backup(&self.paths.widget_grants_path) else {
            return;
        };
        let Some(JsonVal::Obj(root)) = parse_json(&raw) else {
            return;
        };
        for (k, v) in root {
            if let Some(b) = v.get_bool("enabled") {
                self.enabled_map.insert(k, b);
            }
        }
    }

    fn save_enabled_map(&self) {
        let mut root = BTreeMap::new();
        for (k, en) in &self.enabled_map {
            let mut o = BTreeMap::new();
            o.insert("enabled".to_string(), JsonVal::Bool(*en));
            root.insert(k.clone(), JsonVal::Obj(o));
        }
        write_atomic_utf8(&self.paths.widget_grants_path, &JsonVal::Obj(root).to_json(), true);
    }

    pub fn reload_all(&mut self) {
        self.widgets.clear();
        self.scan_dir(&self.paths.bundled_widgets_dir.clone(), "bundled", true);
        self.scan_dir(&self.paths.user_widgets_dir.clone(), "user", false);
    }

    fn scan_dir(&mut self, root: &Path, source: &str, trusted: bool) {
        let Ok(entries) = fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let Ok(manifest_raw) = fs::read_to_string(dir.join("manifest.json")) else {
                continue;
            };
            let Some(m) = parse_json(&manifest_raw) else {
                continue;
            };
            let Some(id) = m.get_str("id").and_then(sanitize_pkg_id) else {
                continue;
            };
            // User packages NEVER shadow a bundled widget ID directly.
            if source == "user" && self.widgets.get(&id).map(|w| w.source == "bundled").unwrap_or(false) {
                continue;
            }
            let name = m.get_str("name").unwrap_or(&id).to_string();
            let version = m.get_str("version").unwrap_or("1.0.0").to_string();
            let description = m.get_str("description").unwrap_or("").to_string();

            // Security boundary: user widget packages NEVER receive native capabilities by default.
            let capabilities = if trusted {
                m.get("capabilities")
                    .and_then(|v| v.as_arr())
                    .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                    .unwrap_or_default()
            } else {
                Vec::new()
            };

            let entry_name = m.get_str("entry").unwrap_or("main.js");
            let style_name = m.get_str("style").unwrap_or("style.css");
            let safe_entry = Path::new(entry_name).file_name().map(|f| dir.join(f));
            let safe_style = Path::new(style_name).file_name().map(|f| dir.join(f));
            let js_code = safe_entry.and_then(|p| fs::read_to_string(p).ok()).unwrap_or_default();
            let css_code = safe_style.and_then(|p| fs::read_to_string(p).ok()).unwrap_or_default();
            let schema_raw = fs::read_to_string(dir.join("settings.schema.json")).unwrap_or_else(|_| "{}".to_string());
            let view_raw = fs::read_to_string(dir.join("view.json")).unwrap_or_default();

            let mut skins = BTreeMap::new();
            if let Ok(skin_entries) = fs::read_dir(dir.join("skins")) {
                for se in skin_entries.flatten() {
                    let sp = se.path();
                    if sp.extension().and_then(|e| e.to_str()) == Some("css") {
                        if let Some(stem) = sp.file_stem().and_then(|s| s.to_str()).and_then(sanitize_skin_id) {
                            if let Ok(css) = fs::read_to_string(&sp) {
                                skins.insert(stem, css);
                            }
                        }
                    }
                }
            }

            let enabled = *self.enabled_map.get(&id).unwrap_or(&true);
            let has_rollback = source == "user" && self.paths.backups_dir.join("widgets").join(format!("{}.prev", id)).exists();

            self.widgets.insert(
                id.clone(),
                DiscoveredWidget {
                    id,
                    name,
                    version,
                    description,
                    source: source.to_string(),
                    trusted,
                    enabled,
                    capabilities,
                    manifest_raw,
                    schema_raw,
                    view_raw,
                    js_code,
                    css_code,
                    skins,
                    has_rollback,
                },
            );
        }
    }

    pub fn has_capability(&self, pkg_id: &str, cap: &str) -> bool {
        match self.widgets.get(pkg_id) {
            Some(w) => w.trusted && w.enabled && w.capabilities.iter().any(|c| c == cap),
            None => false,
        }
    }

    pub fn set_enabled(&mut self, pkg_id: &str, enabled: bool) -> bool {
        let Some(w) = self.widgets.get_mut(pkg_id) else {
            return false;
        };
        w.enabled = enabled;
        self.enabled_map.insert(pkg_id.to_string(), enabled);
        self.save_enabled_map();
        true
    }

    pub fn save_user_widget(&mut self, spec: &JsonVal) -> Result<JsonVal, String> {
        let raw_id = spec.get_str("id").unwrap_or("");
        let id = sanitize_pkg_id(raw_id).ok_or_else(|| "组件 ID 需为 2-48 位小写字母、数字、-、_ 或 .".to_string())?;
        if self.widgets.get(&id).map(|w| w.source == "bundled").unwrap_or(false) {
            return Err("不能覆盖内置组件 ID，请另存为新的组件 ID".to_string());
        }

        let dir = self.paths.user_widgets_dir.join(&id);
        let prev_dir = self.paths.backups_dir.join("widgets").join(format!("{}.prev", id));
        if dir.exists() {
            let _ = fs::remove_dir_all(&prev_dir);
            copy_dir_flat(&dir, &prev_dir);
        }
        fs::create_dir_all(dir.join("skins")).map_err(|e| format!("创建用户组件目录失败: {}", e))?;

        // Strip trust & native capabilities unconditionally on user save/clone!
        let mut manifest_obj = match spec.get_str("manifestRaw").and_then(parse_json) {
            Some(JsonVal::Obj(m)) => m,
            _ => BTreeMap::new(),
        };
        manifest_obj.insert("id".to_string(), JsonVal::Str(id.clone()));
        if let Some(name) = spec.get_str("name") {
            if !name.trim().is_empty() {
                manifest_obj.insert("name".to_string(), JsonVal::Str(name.trim().to_string()));
            }
        }
        if let Some(desc) = spec.get_str("description") {
            manifest_obj.insert("description".to_string(), JsonVal::Str(desc.trim().to_string()));
        }
        manifest_obj.insert("source".to_string(), JsonVal::Str("user".to_string()));
        manifest_obj.insert("trusted".to_string(), JsonVal::Bool(false));
        manifest_obj.insert("capabilities".to_string(), JsonVal::Arr(Vec::new()));
        manifest_obj.entry("version".to_string()).or_insert_with(|| JsonVal::Str("1.0.0".to_string()));
        manifest_obj.entry("sdk".to_string()).or_insert_with(|| JsonVal::Str("1.0".to_string()));
        manifest_obj.entry("entry".to_string()).or_insert_with(|| JsonVal::Str("main.js".to_string()));
        manifest_obj.entry("style".to_string()).or_insert_with(|| JsonVal::Str("style.css".to_string()));

        fs::write(dir.join("manifest.json"), JsonVal::Obj(manifest_obj).to_json().as_bytes())
            .map_err(|e| format!("写入 manifest.json 失败: {}", e))?;
        let schema_raw = spec.get_str("schemaRaw").unwrap_or("{}");
        fs::write(dir.join("settings.schema.json"), schema_raw.as_bytes())
            .map_err(|e| format!("写入 settings.schema.json 失败: {}", e))?;
        let js_code = spec.get_str("jsCode").unwrap_or("");
        fs::write(dir.join("main.js"), js_code.as_bytes()).map_err(|e| format!("写入 main.js 失败: {}", e))?;
        let css_code = spec.get_str("cssCode").unwrap_or("");
        fs::write(dir.join("style.css"), css_code.as_bytes()).map_err(|e| format!("写入 style.css 失败: {}", e))?;
        if let Some(view_raw) = spec.get_str("viewRaw") {
            if !view_raw.trim().is_empty() {
                let _ = fs::write(dir.join("view.json"), view_raw.as_bytes());
            }
        }
        if let Some(JsonVal::Obj(skin_map)) = spec.get("skins") {
            for (sk, val) in skin_map {
                if let (Some(clean_sk), Some(css)) = (sanitize_skin_id(sk), val.as_str()) {
                    let _ = fs::write(dir.join("skins").join(format!("{}.css", clean_sk)), css.as_bytes());
                }
            }
        }

        self.enabled_map.insert(id.clone(), true);
        self.save_enabled_map();
        self.reload_all();
        self.widgets
            .get(&id)
            .map(Self::widget_to_json)
            .ok_or_else(|| "用户组件保存后重载失败".to_string())
    }

    pub fn rollback_user_widget(&mut self, raw_id: &str) -> Result<JsonVal, String> {
        let id = sanitize_pkg_id(raw_id).ok_or_else(|| "无效组件 ID".to_string())?;
        let prev_dir = self.paths.backups_dir.join("widgets").join(format!("{}.prev", id));
        if !prev_dir.exists() {
            return Err("没有可回滚的上一版本".to_string());
        }
        let dir = self.paths.user_widgets_dir.join(&id);
        let _ = fs::remove_dir_all(&dir);
        copy_dir_flat(&prev_dir, &dir);
        self.reload_all();
        self.widgets
            .get(&id)
            .map(Self::widget_to_json)
            .ok_or_else(|| "回滚后重载失败".to_string())
    }

    pub fn uninstall_user_widget(&mut self, raw_id: &str) -> bool {
        let Some(id) = sanitize_pkg_id(raw_id) else {
            return false;
        };
        if self.widgets.get(&id).map(|w| w.source != "user").unwrap_or(true) {
            return false;
        }
        let _ = fs::remove_dir_all(self.paths.user_widgets_dir.join(&id));
        self.enabled_map.remove(&id);
        self.save_enabled_map();
        self.reload_all();
        true
    }

    pub fn widget_count(&self) -> usize {
        self.widgets.len()
    }

    pub fn all_to_json(&self) -> JsonVal {
        JsonVal::Arr(self.widgets.values().map(Self::widget_to_json).collect())
    }

    fn widget_to_json(w: &DiscoveredWidget) -> JsonVal {
        let mut o = BTreeMap::new();
        o.insert("id".to_string(), JsonVal::Str(w.id.clone()));
        o.insert("name".to_string(), JsonVal::Str(w.name.clone()));
        o.insert("version".to_string(), JsonVal::Str(w.version.clone()));
        o.insert("description".to_string(), JsonVal::Str(w.description.clone()));
        o.insert("source".to_string(), JsonVal::Str(w.source.clone()));
        o.insert("trusted".to_string(), JsonVal::Bool(w.trusted));
        o.insert("enabled".to_string(), JsonVal::Bool(w.enabled));
        o.insert("hasRollback".to_string(), JsonVal::Bool(w.has_rollback));
        o.insert(
            "capabilities".to_string(),
            JsonVal::Arr(w.capabilities.iter().cloned().map(JsonVal::Str).collect()),
        );
        o.insert("manifestRaw".to_string(), JsonVal::Str(w.manifest_raw.clone()));
        o.insert("schemaRaw".to_string(), JsonVal::Str(w.schema_raw.clone()));
        o.insert("viewRaw".to_string(), JsonVal::Str(w.view_raw.clone()));
        o.insert("jsCode".to_string(), JsonVal::Str(w.js_code.clone()));
        o.insert("cssCode".to_string(), JsonVal::Str(w.css_code.clone()));
        let mut sk = BTreeMap::new();
        for (k, v) in &w.skins {
            sk.insert(k.clone(), JsonVal::Str(v.clone()));
        }
        o.insert("skins".to_string(), JsonVal::Obj(sk));
        JsonVal::Obj(o)
    }
}

fn copy_dir_flat(src: &Path, dst: &Path) {
    let _ = fs::create_dir_all(dst);
    let Ok(rd) = fs::read_dir(src) else {
        return;
    };
    for e in rd.flatten() {
        let p = e.path();
        let target = dst.join(e.file_name());
        if p.is_dir() {
            copy_dir_flat(&p, &target);
        } else {
            let _ = fs::copy(&p, &target);
        }
    }
}
