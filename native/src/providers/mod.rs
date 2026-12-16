pub mod widgets;

pub use widgets::WidgetPackageHost;

use crate::json_min::{parse_json, JsonVal};
use crate::paths_storage::{read_utf8_with_backup, write_atomic_utf8, AppPaths};
use std::collections::BTreeMap;
use std::fs;

fn safe_seg(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() || s.len() > 80 {
        return None;
    }
    if !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.') {
        return None;
    }
    if s.contains("..") {
        return None;
    }
    Some(s.to_string())
}

pub struct StorageProvider {
    paths: AppPaths,
}

impl StorageProvider {
    pub fn new(paths: AppPaths) -> Self {
        let sp = Self { paths };
        sp.ensure_legacy_backup();
        sp
    }

    // Non-destructive backup before v4 separated-storage migration runs.
    fn ensure_legacy_backup(&self) {
        let default_board = self.paths.boards_dir.join("default.json");
        let legacy_bak = self.paths.backups_dir.join("legacy-board-state.json");
        if !default_board.exists() && self.paths.board_state_path.exists() && !legacy_bak.exists() {
            let _ = fs::copy(&self.paths.board_state_path, &legacy_bak);
            if self.paths.shell_config_path.exists() {
                let _ = fs::copy(&self.paths.shell_config_path, self.paths.backups_dir.join("legacy-shell-config.json"));
            }
        }
    }

    pub fn load_settings(&self) -> Option<String> {
        read_utf8_with_backup(&self.paths.settings_path)
    }

    pub fn save_settings(&self, json: &str) -> bool {
        if json.len() > 2 * 1024 * 1024 {
            return false;
        }
        write_atomic_utf8(&self.paths.settings_path, json, true)
    }

    pub fn load_board(&self, board_id: &str) -> Option<String> {
        let id = safe_seg(board_id)?;
        read_utf8_with_backup(&self.paths.boards_dir.join(format!("{}.json", id)))
    }

    pub fn save_board(&self, board_id: &str, json: &str) -> bool {
        let Some(id) = safe_seg(board_id) else {
            return false;
        };
        if json.len() > 4 * 1024 * 1024 {
            return false;
        }
        write_atomic_utf8(&self.paths.boards_dir.join(format!("{}.json", id)), json, true)
    }

    pub fn save_instance_data(&self, instance_id: &str, json: &str) -> bool {
        let Some(id) = safe_seg(instance_id) else {
            return false;
        };
        if json.len() > 1024 * 1024 {
            return false;
        }
        let dir = self.paths.instance_data_dir.join(&id);
        let _ = fs::create_dir_all(&dir);
        write_atomic_utf8(&dir.join("state.json"), json, true)
    }

    pub fn load_all_instance_data_json(&self) -> JsonVal {
        let mut map = BTreeMap::new();
        if let Ok(entries) = fs::read_dir(&self.paths.instance_data_dir) {
            for e in entries.flatten() {
                let dir = e.path();
                if !dir.is_dir() {
                    continue;
                }
                let Some(id) = dir.file_name().and_then(|s| s.to_str()) else {
                    continue;
                };
                if let Some(raw) = read_utf8_with_backup(&dir.join("state.json")) {
                    if let Some(val) = parse_json(&raw) {
                        map.insert(id.to_string(), val);
                    }
                }
            }
        }
        JsonVal::Obj(map)
    }

    pub fn create_backup(&self, label: &str, json: &str) -> bool {
        let seg = safe_seg(label).unwrap_or_else(|| "manual-backup".to_string());
        write_atomic_utf8(&self.paths.backups_dir.join(format!("{}.json", seg)), json, false)
    }

    pub fn separated_snapshot_json(&self) -> JsonVal {
        let mut obj = BTreeMap::new();
        if let Some(s) = self.load_settings().and_then(|r| parse_json(&r)) {
            obj.insert("settings".to_string(), s);
        }
        if let Some(b) = self.load_board("default").and_then(|r| parse_json(&r)) {
            obj.insert("board".to_string(), b);
        }
        obj.insert("instanceData".to_string(), self.load_all_instance_data_json());
        JsonVal::Obj(obj)
    }
}
