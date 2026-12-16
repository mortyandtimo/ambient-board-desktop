use crate::json_min::{parse_json, JsonVal};
use crate::paths_storage::{read_utf8_with_backup, write_atomic_utf8, AppPaths};
use crate::win32_ffi::*;
use std::collections::BTreeMap;

#[derive(Clone, Debug)]
pub struct LaunchOptions {
    pub start_hidden: bool,
    pub allow_devtools: bool,
    pub verify_phase: String,
    pub verify_out: String,
    pub verify_back_hwnd: usize,
    pub verify_new_hwnd: usize,
}

#[derive(Clone, Debug)]
pub struct ShellConfig {
    pub layer_mode: String,            // "dynamic" | "desktop_pinned" | "normal"
    pub keep_on_show_desktop: bool,    // attach to SHELLDLL_DefView and survive Win+D
    pub show_in_taskbar: bool,         // explicit WS_EX_APPWINDOW taskbar icon toggle
    pub click_through: bool,           // explicit WS_EX_TRANSPARENT mouse passthrough
    pub click_through_hotkey: String,  // global hotkey to toggle click-through ("Ctrl+Alt+T" | ... | "None")
    pub always_on_top: bool,           // explicit persistent topmost ONLY when user chooses it
    pub peek_enabled: bool,            // optional temporary overlay peek; never persists topmost
    pub coverage: String,              // "workarea" | "workarea_padded" (legacy "fullscreen" migrates to "workarea")
    pub reserved_dock_edge: String,    // future custom taskbar/dock slot: "none" | "bottom" | "top" | "left" | "right"
    pub reserved_dock_px: i32,         // future custom taskbar/dock height/width in px (0..=240)
    pub opacity: i32,                  // 0..=100
    pub backdrop: String,              // "none" | "acrylic" | "mica"
    pub hotkey: String,                // global visibility hotkey ("F7" | ... | "None")
    pub close_to_tray: bool,
}

impl Default for ShellConfig {
    fn default() -> Self {
        Self {
            layer_mode: "dynamic".to_string(),
            keep_on_show_desktop: true,
            show_in_taskbar: false,
            click_through: false,
            click_through_hotkey: "Ctrl+Alt+T".to_string(),
            always_on_top: false,
            peek_enabled: false,
            coverage: "workarea".to_string(),
            reserved_dock_edge: "none".to_string(),
            reserved_dock_px: 0,
            opacity: 88,
            backdrop: "none".to_string(),
            hotkey: "F7".to_string(),
            close_to_tray: true,
        }
    }
}

impl ShellConfig {
    pub fn load(paths: &AppPaths) -> Self {
        let mut cfg = Self::default();
        if let Some(raw) = read_utf8_with_backup(&paths.shell_config_path) {
            if let Some(v) = parse_json(&raw) {
                if let Some(m) = v.get_str("layerMode") {
                    match m {
                        "dynamic" => cfg.layer_mode = "dynamic".to_string(),
                        "desktop_pinned" => cfg.layer_mode = "desktop_pinned".to_string(),
                        "normal" => cfg.layer_mode = "normal".to_string(),
                        // Legacy v3.0/v3.1 "overlay" and v3.2/v4.0 default "desktop" both upgrade
                        // cleanly to dynamic desktop layer without forcing topmost or bottom-lock.
                        "overlay" | "desktop" => cfg.layer_mode = "dynamic".to_string(),
                        _ => {}
                    }
                }
                if let Some(k) = v.get_bool("keepOnShowDesktop") {
                    cfg.keep_on_show_desktop = k;
                }
                if let Some(tb) = v.get_bool("showInTaskbar") {
                    cfg.show_in_taskbar = tb;
                }
                if let Some(ct) = v.get_bool("clickThrough") {
                    cfg.click_through = ct;
                }
                if let Some(cth) = v.get_str("clickThroughHotkey") {
                    cfg.click_through_hotkey = cth.to_string();
                }
                if let Some(aot) = v.get_bool("alwaysOnTop") {
                    cfg.always_on_top = aot;
                }
                if let Some(pk) = v.get_bool("peekEnabled") {
                    cfg.peek_enabled = pk;
                }
                if let Some(c) = v.get_str("coverage") {
                    match c {
                        "workarea" | "workarea_padded" => cfg.coverage = c.to_string(),
                        "fullscreen" => cfg.coverage = "workarea".to_string(),
                        _ => {}
                    }
                }
                if let Some(edge) = v.get_str("reservedDockEdge") {
                    if matches!(edge, "none" | "bottom" | "top" | "left" | "right") {
                        cfg.reserved_dock_edge = edge.to_string();
                    }
                }
                if let Some(px) = v.get_i64("reservedDockPx") {
                    cfg.reserved_dock_px = (px as i32).clamp(0, 240);
                }
                if let Some(op) = v.get_i64("opacity") {
                    cfg.opacity = (op as i32).clamp(0, 100);
                }
                if let Some(b) = v.get_str("backdrop") {
                    if matches!(b, "none" | "acrylic" | "mica") {
                        cfg.backdrop = b.to_string();
                    }
                }
                if let Some(hk) = v.get_str("hotkey") {
                    cfg.hotkey = hk.to_string();
                }
                if let Some(ct) = v.get_bool("closeToTray") {
                    cfg.close_to_tray = ct;
                }
            }
        }
        cfg
    }

    pub fn save(&self, paths: &AppPaths) {
        write_atomic_utf8(&paths.shell_config_path, &self.to_json_val().to_json(), true);
    }

    pub fn to_json_val(&self) -> JsonVal {
        let mut m = BTreeMap::new();
        m.insert("layerMode".to_string(), JsonVal::Str(self.layer_mode.clone()));
        m.insert("keepOnShowDesktop".to_string(), JsonVal::Bool(self.keep_on_show_desktop));
        m.insert("showInTaskbar".to_string(), JsonVal::Bool(self.show_in_taskbar));
        m.insert("clickThrough".to_string(), JsonVal::Bool(self.click_through));
        m.insert("clickThroughHotkey".to_string(), JsonVal::Str(self.click_through_hotkey.clone()));
        m.insert("alwaysOnTop".to_string(), JsonVal::Bool(self.always_on_top));
        m.insert("peekEnabled".to_string(), JsonVal::Bool(self.peek_enabled));
        m.insert("coverage".to_string(), JsonVal::Str(self.coverage.clone()));
        m.insert("reservedDockEdge".to_string(), JsonVal::Str(self.reserved_dock_edge.clone()));
        m.insert("reservedDockPx".to_string(), JsonVal::Num(self.reserved_dock_px as f64));
        m.insert("opacity".to_string(), JsonVal::Num(self.opacity as f64));
        m.insert("backdrop".to_string(), JsonVal::Str(self.backdrop.clone()));
        m.insert("hotkey".to_string(), JsonVal::Str(self.hotkey.clone()));
        m.insert("closeToTray".to_string(), JsonVal::Bool(self.close_to_tray));
        JsonVal::Obj(m)
    }
}

pub fn parse_hotkey(spec: &str) -> Option<(UINT, UINT)> {
    let s = spec.trim();
    if s.is_empty() || s.eq_ignore_ascii_case("none") {
        return None;
    }
    let mut mods: UINT = MOD_NOREPEAT;
    let mut vk: UINT = 0;
    for part in s.split('+') {
        let p = part.trim().to_ascii_uppercase();
        match p.as_str() {
            "ALT" => mods |= MOD_ALT,
            "CTRL" | "CONTROL" => mods |= MOD_CONTROL,
            "SHIFT" => mods |= MOD_SHIFT,
            "WIN" | "SUPER" | "META" | "CMD" => mods |= MOD_WIN,
            "SPACE" => vk = 0x20,
            "TAB" => vk = 0x09,
            "ENTER" | "RETURN" => vk = 0x0D,
            "ESCAPE" | "ESC" => vk = 0x1B,
            "BACKSPACE" => vk = 0x08,
            "DELETE" | "DEL" => vk = 0x2E,
            "INSERT" | "INS" => vk = 0x2D,
            "HOME" => vk = 0x24,
            "END" => vk = 0x23,
            "PAGEUP" => vk = 0x21,
            "PAGEDOWN" => vk = 0x22,
            "ARROWUP" | "UP" => vk = 0x26,
            "ARROWDOWN" | "DOWN" => vk = 0x28,
            "ARROWLEFT" | "LEFT" => vk = 0x25,
            "ARROWRIGHT" | "RIGHT" => vk = 0x27,
            "`" | "~" | "BACKQUOTE" => vk = 0xC0,
            "-" | "MINUS" => vk = 0xBD,
            "=" | "EQUAL" => vk = 0xBB,
            "[" | "BRACKETLEFT" => vk = 0xDB,
            "]" | "BRACKETRIGHT" => vk = 0xDD,
            "\\" | "BACKSLASH" => vk = 0xDC,
            ";" | "SEMICOLON" => vk = 0xBA,
            "'" | "QUOTE" => vk = 0xDE,
            "," | "COMMA" => vk = 0xBC,
            "." | "PERIOD" => vk = 0xBE,
            "/" | "SLASH" => vk = 0xBF,
            other if other.starts_with('F') && other.len() <= 3 => {
                if let Ok(n) = other[1..].parse::<UINT>() {
                    if (1..=24).contains(&n) {
                        vk = 0x6F + n;
                    }
                }
            }
            other if other.len() == 1 => {
                let b = other.as_bytes()[0];
                if b.is_ascii_uppercase() || b.is_ascii_digit() {
                    vk = b as UINT;
                }
            }
            _ => {}
        }
    }
    if vk == 0 { None } else { Some((mods, vk)) }
}
