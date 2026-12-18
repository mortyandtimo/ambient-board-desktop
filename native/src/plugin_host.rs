use crate::json_min::{parse_json, JsonVal};
use crate::paths_storage::{read_utf8_with_backup, write_atomic_utf8, AppPaths};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

pub const VALID_SCOPES: &[&str] = &[
    "runtime:connect",
    "shell:overlay",
    "view:web",
    "card:dom",
    "style:theme",
    "style:global",
    "board:cards",
    "shell:menu",
    "shell:settings",
    "storage:kv",
    "net:http",
];

#[derive(Clone, Debug)]
pub struct PluginGrant {
    pub enabled: bool,
    pub granted_scopes: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct DiscoveredPlugin {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub source: String, // "bundled" | "user"
    pub enabled: bool,
    pub declared_scopes: Vec<String>,
    pub granted_scopes: Vec<String>,
    pub requires: JsonVal,
    pub js_code: String,
    pub css_code: String,
}

pub struct PluginHost {
    paths: AppPaths,
    grants: BTreeMap<String, PluginGrant>,
    plugins: BTreeMap<String, DiscoveredPlugin>,
}

fn sanitize_id(raw: &str) -> Option<String> {
    let s = raw.trim().to_ascii_lowercase();
    if s.len() < 2 || s.len() > 48 {
        return None;
    }
    if !s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_') {
        return None;
    }
    Some(s)
}

fn filter_scopes(raw: &[String]) -> Vec<String> {
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    for s in raw {
        if VALID_SCOPES.contains(&s.as_str()) && seen.insert(s.clone()) {
            out.push(s.clone());
        }
    }
    out
}

impl PluginHost {
    pub fn new(paths: AppPaths) -> Self {
        let mut host = Self {
            paths,
            grants: BTreeMap::new(),
            plugins: BTreeMap::new(),
        };
        host.load_grants();
        host.reload_all();
        host
    }

    fn load_grants(&mut self) {
        self.grants.clear();
        let Some(raw) = read_utf8_with_backup(&self.paths.plugin_grants_path) else {
            return;
        };
        let Some(JsonVal::Obj(root)) = parse_json(&raw) else {
            return;
        };
        for (id, val) in root {
            let enabled = val.get_bool("enabled").unwrap_or(false);
            let scopes = val
                .get("grantedScopes")
                .and_then(|v| v.as_arr())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            self.grants.insert(
                id,
                PluginGrant {
                    enabled,
                    granted_scopes: filter_scopes(&scopes),
                },
            );
        }
    }

    fn save_grants(&self) {
        let mut root = BTreeMap::new();
        for (id, g) in &self.grants {
            let mut obj = BTreeMap::new();
            obj.insert("enabled".to_string(), JsonVal::Bool(g.enabled));
            obj.insert(
                "grantedScopes".to_string(),
                JsonVal::Arr(g.granted_scopes.iter().cloned().map(JsonVal::Str).collect()),
            );
            root.insert(id.clone(), JsonVal::Obj(obj));
        }
        let raw = JsonVal::Obj(root).to_json();
        write_atomic_utf8(&self.paths.plugin_grants_path, &raw, true);
    }

    pub fn reload_all(&mut self) {
        self.plugins.clear();
        self.scan_dir(&self.paths.bundled_plugins_dir.clone(), "bundled");
        self.scan_dir(&self.paths.user_plugins_dir.clone(), "user");
    }

    fn scan_dir(&mut self, root: &Path, source: &str) {
        let Ok(entries) = fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            if !dir.is_dir() {
                continue;
            }
            let manifest_path = dir.join("plugin.json");
            let Ok(manifest_raw) = fs::read_to_string(&manifest_path) else {
                continue;
            };
            let Some(m) = parse_json(&manifest_raw) else {
                continue;
            };
            let Some(id) = m.get_str("id").and_then(sanitize_id) else {
                continue;
            };
            let name = m.get_str("name").unwrap_or(&id).to_string();
            let version = m.get_str("version").unwrap_or("1.0.0").to_string();
            let description = m.get_str("description").unwrap_or("").to_string();
            let default_enabled = m.get_bool("defaultEnabled").unwrap_or(false);
            let declared_raw: Vec<String> = m
                .get("scopes")
                .and_then(|v| v.as_arr())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.to_string()))
                        .collect()
                })
                .unwrap_or_default();
            let declared_scopes = filter_scopes(&declared_raw);

            let entry_file = m.get_str("entry").unwrap_or("main.js");
            let style_file = m.get_str("style").unwrap_or("style.css");
            // Prevent path traversal outside plugin folder
            let safe_entry = Path::new(entry_file).file_name().map(|f| dir.join(f));
            let safe_style = Path::new(style_file).file_name().map(|f| dir.join(f));

            let js_code = safe_entry
                .and_then(|p| fs::read_to_string(p).ok())
                .unwrap_or_default();
            let css_code = safe_style
                .and_then(|p| fs::read_to_string(p).ok())
                .unwrap_or_default();

            let (enabled, granted_scopes) = if let Some(g) = self.grants.get(&id) {
                (g.enabled, g.granted_scopes.clone())
            } else {
                (default_enabled, declared_scopes.clone())
            };

            self.plugins.insert(
                id.clone(),
                DiscoveredPlugin {
                    id,
                    name,
                    version,
                    description,
                    source: source.to_string(),
                    enabled,
                    declared_scopes,
                    granted_scopes,
                    requires: m.get("requires").cloned().unwrap_or(JsonVal::Null),
                    js_code,
                    css_code,
                },
            );
        }
    }

    pub fn plugin_count(&self) -> usize {
        self.plugins.len()
    }

    pub fn has_active_scope(&self, plugin_id: &str, scope: &str) -> bool {
        match self.plugins.get(plugin_id) {
            Some(p) => p.enabled && p.granted_scopes.iter().any(|s| s == scope),
            None => false,
        }
    }

    pub fn set_grants(&mut self, plugin_id: &str, enabled: bool, scopes: Vec<String>) -> bool {
        let Some(p) = self.plugins.get_mut(plugin_id) else {
            return false;
        };
        let clean = filter_scopes(&scopes);
        p.enabled = enabled;
        p.granted_scopes = clean.clone();
        self.grants.insert(
            plugin_id.to_string(),
            PluginGrant {
                enabled,
                granted_scopes: clean,
            },
        );
        self.save_grants();
        true
    }

    pub fn install_user_plugin(
        &mut self,
        raw_id: &str,
        name: &str,
        description: &str,
        scopes: Vec<String>,
        requires: Option<&JsonVal>,
        js_code: &str,
        css_code: &str,
    ) -> Result<JsonVal, String> {
        let id = sanitize_id(raw_id).ok_or_else(|| "插件 ID 仅支持 2-48 位小写字母、数字、- 或 _".to_string())?;
        let clean_scopes = filter_scopes(&scopes);
        let dir = self.paths.user_plugins_dir.join(&id);
        fs::create_dir_all(&dir).map_err(|e| format!("创建插件目录失败: {}", e))?;

        let mut manifest = BTreeMap::new();
        manifest.insert("id".to_string(), JsonVal::Str(id.clone()));
        manifest.insert(
            "name".to_string(),
            JsonVal::Str(if name.trim().is_empty() { id.clone() } else { name.trim().to_string() }),
        );
        manifest.insert("version".to_string(), JsonVal::Str("1.0.0".to_string()));
        manifest.insert("description".to_string(), JsonVal::Str(description.trim().to_string()));
        manifest.insert("defaultEnabled".to_string(), JsonVal::Bool(true));
        manifest.insert(
            "scopes".to_string(),
            JsonVal::Arr(clean_scopes.iter().cloned().map(JsonVal::Str).collect()),
        );
        if let Some(JsonVal::Obj(deps)) = requires {
            manifest.insert("requires".into(), JsonVal::Obj(deps.clone()));
        }
        manifest.insert("entry".to_string(), JsonVal::Str("main.js".to_string()));
        manifest.insert("style".to_string(), JsonVal::Str("style.css".to_string()));

        fs::write(dir.join("plugin.json"), JsonVal::Obj(manifest).to_json().as_bytes())
            .map_err(|e| format!("写入 plugin.json 失败: {}", e))?;
        fs::write(dir.join("main.js"), js_code.as_bytes()).map_err(|e| format!("写入 main.js 失败: {}", e))?;
        fs::write(dir.join("style.css"), css_code.as_bytes()).map_err(|e| format!("写入 style.css 失败: {}", e))?;

        self.grants.insert(
            id.clone(),
            PluginGrant {
                enabled: true,
                granted_scopes: clean_scopes,
            },
        );
        self.save_grants();
        self.reload_all();

        self.plugins
            .get(&id)
            .map(Self::plugin_to_json)
            .ok_or_else(|| "插件重载失败".to_string())
    }

    pub fn uninstall_user_plugin(&mut self, plugin_id: &str) -> bool {
        let Some(id) = sanitize_id(plugin_id) else {
            return false;
        };
        let dir = self.paths.user_plugins_dir.join(&id);
        if !dir.exists() {
            return false;
        }
        let _ = fs::remove_dir_all(&dir);
        self.grants.remove(&id);
        self.save_grants();
        self.reload_all();
        true
    }

    pub fn read_storage(&self, plugin_id: &str) -> Option<String> {
        let id = sanitize_id(plugin_id)?;
        if !self.has_active_scope(&id, "storage:kv") {
            return None;
        }
        let p = self.paths.plugin_storage_dir.join(format!("{}.json", id));
        read_utf8_with_backup(&p)
    }

    pub fn write_storage(&self, plugin_id: &str, data_json: &str) -> bool {
        let Some(id) = sanitize_id(plugin_id) else {
            return false;
        };
        if !self.has_active_scope(&id, "storage:kv") {
            return false;
        }
        if data_json.len() > 512 * 1024 {
            return false;
        }
        let p = self.paths.plugin_storage_dir.join(format!("{}.json", id));
        write_atomic_utf8(&p, data_json, true)
    }

    pub fn all_to_json(&self) -> JsonVal {
        JsonVal::Arr(self.plugins.values().map(Self::plugin_to_json).collect())
    }

    fn plugin_to_json(p: &DiscoveredPlugin) -> JsonVal {
        let mut obj = BTreeMap::new();
        obj.insert("id".to_string(), JsonVal::Str(p.id.clone()));
        obj.insert("name".to_string(), JsonVal::Str(p.name.clone()));
        obj.insert("version".to_string(), JsonVal::Str(p.version.clone()));
        obj.insert("description".to_string(), JsonVal::Str(p.description.clone()));
        obj.insert("source".to_string(), JsonVal::Str(p.source.clone()));
        obj.insert("enabled".to_string(), JsonVal::Bool(p.enabled));
        obj.insert(
            "declaredScopes".to_string(),
            JsonVal::Arr(p.declared_scopes.iter().cloned().map(JsonVal::Str).collect()),
        );
        obj.insert(
            "grantedScopes".to_string(),
            JsonVal::Arr(p.granted_scopes.iter().cloned().map(JsonVal::Str).collect()),
        );
        obj.insert("requires".into(), p.requires.clone());
        obj.insert("jsCode".to_string(), JsonVal::Str(p.js_code.clone()));
        obj.insert("cssCode".to_string(), JsonVal::Str(p.css_code.clone()));
        JsonVal::Obj(obj)
    }
}
