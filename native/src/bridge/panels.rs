//! Separate windowed WebViews. No local virtual hosts, init script or desktop RPC.
use super::{is_safe_external_url, open_external};
use crate::json_min::{json_escape, JsonVal};
use crate::webview2_com::*;
use crate::win32_ffi::*;
use crate::window::AppCore;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ffi::c_void;
use std::ptr;
use std::rc::Rc;

#[derive(Default)]
pub struct Panels {
    items: BTreeMap<(String, String), Panel>,
    sequence: u64,
}

struct Panel {
    ctrl: *mut c_void,
    url: String,
    generation: u64,
    rect: RECT,
    visible: bool,
}

impl Drop for Panel {
    fn drop(&mut self) {
        if !self.ctrl.is_null() {
            unsafe {
                ctrl_close(self.ctrl);
                com_release(self.ctrl);
            }
        }
    }
}

impl Panel {
    fn sync(&self) {
        if self.ctrl.is_null() { return; }
        unsafe {
            if self.visible {
                ctrl_put_bounds(self.ctrl, self.rect);
                ctrl_notify_parent_pos_changed(self.ctrl);
            }
            ctrl_put_visible(self.ctrl, self.visible);
        }
    }
}

impl Panels {
    pub fn ready_count(&self) -> usize {
        self.items.values().filter(|panel| !panel.ctrl.is_null()).count()
    }

    pub fn close_owner(&mut self, owner: &str) {
        self.items.retain(|(id, _), _| id != owner);
    }

    pub fn clear(&mut self) { self.items.clear(); }
}

fn allowed(url: &str) -> bool {
    if !is_safe_external_url(url) || !url.starts_with("https://") { return false; }
    let host = url[8..].split(['/', '?', '#']).next().unwrap_or("");
    !host.is_empty() && !host.contains(['@', '\\']) &&
        !host.to_ascii_lowercase().contains("ambient.local") &&
        !url.chars().any(char::is_control)
}

unsafe fn configure(ctrl: *mut c_void, url: &str) -> bool {
    let view = ctrl_get_webview(ctrl);
    if view.is_null() { return false; }
    let settings = wv_get_settings(view);
    if !settings.is_null() {
        settings_put_bool(settings, 6, false);
        settings_put_bool(settings, 16, false);
        com_release(settings);
    }
    let nav = make_handler(IID_NAV_STARTING, |_: *mut c_void, args: *mut c_void| {
        if !allowed(&args_get_wide_string(args, 3)) { args_put_bool(args, 8, true); }
        S_OK
    });
    let pop = make_handler(IID_NEW_WINDOW, |_: *mut c_void, args: *mut c_void| {
        args_put_bool(args, 6, true);
        let uri = args_get_wide_string(args, 3);
        if allowed(&uri) { open_external(&uri); }
        S_OK
    });
    let ok = wv_add_nav_starting(view, nav) >= 0 &&
        wv_add_new_window_requested(view, pop) >= 0 && wv_navigate(view, url) >= 0;
    com_release(nav);
    com_release(pop);
    com_release(view);
    ok
}

pub fn update(core: &Rc<RefCell<AppCore>>, msg: &JsonVal) {
    let owner = msg.get_str("pluginId").unwrap_or("");
    let id = msg.get_str("panelId").unwrap_or("");
    if id.is_empty() || id.len() > 128 { return; }
    let key = (owner.to_owned(), id.to_owned());
    let (env, hwnd, generation) = {
        let mut app = core.borrow_mut();
        if msg.get_bool("close") == Some(true) {
            app.webview.panels.items.remove(&key);
            return;
        }
        if !app.plugin_host.has_active_scope(owner, "view:web") || app.quitting { return; }
        let url = msg.get_str("url").unwrap_or("");
        if !allowed(url) { return; }
        let hwnd = app.hwnd;
        let env = app.webview.env;
        if env.is_null() { return; }
        let mut frame = RECT::default();
        unsafe { GetClientRect(hwnd, &mut frame); }
        let px = |name: &str, span: i32| {
            (msg.get_f64(name).unwrap_or(0.0).clamp(-2.0, 3.0) * span as f64).round() as i32
        };
        let rect = RECT {
            left: px("left", frame.right), right: px("right", frame.right),
            top: px("top", frame.bottom), bottom: px("bottom", frame.bottom),
        };
        let visible = msg.get_bool("visible") == Some(true) &&
            rect.right > rect.left && rect.bottom > rect.top;
        let panels = &mut app.webview.panels;
        if let Some(existing) = panels.items.get_mut(&key) {
            if existing.url == url {
                existing.rect = rect;
                existing.visible = visible;
                existing.sync();
                return;
            }
        } else if panels.items.len() >= 16 {
            app.webview.post_json(&format!(r#"{{"type":"panel_error","panelId":"{}"}}"#, json_escape(id)));
            return;
        }
        panels.sequence += 1;
        let generation = panels.sequence;
        panels.items.insert(key.clone(), Panel {
            ctrl: ptr::null_mut(), url: url.to_owned(), generation, rect, visible,
        });
        (env, hwnd, generation)
    };
    // A card may have been removed or replaced while COM was starting.
    let weak = Rc::downgrade(core);
    let pending = key.clone();
    unsafe {
        let done = make_handler(IID_CTRL_COMPLETED, move |hr: HRESULT, ctrl: *mut c_void| {
            let Some(shared) = weak.upgrade() else { return S_OK; };
            let mut app = shared.borrow_mut();
            let Some(panel) = app.webview.panels.items.get_mut(&pending)
                .filter(|p| p.generation == generation) else {
                if !ctrl.is_null() { ctrl_close(ctrl); }
                return S_OK;
            };
            if hr < 0 || ctrl.is_null() || !configure(ctrl, &panel.url) {
                if !ctrl.is_null() { ctrl_close(ctrl); }
                app.webview.panels.items.remove(&pending);
                app.webview.post_json(&format!(r#"{{"type":"panel_error","panelId":"{}"}}"#, json_escape(&pending.1)));
                return S_OK;
            }
            com_add_ref(ctrl);
            panel.ctrl = ctrl;
            panel.sync();
            S_OK
        });
        let hr = env_create_controller(env, hwnd, done);
        com_release(done);
        if hr < 0 {
            let mut app = core.borrow_mut();
            app.webview.panels.items.remove(&key);
            app.webview.post_json(&format!(r#"{{"type":"panel_error","panelId":"{}"}}"#, json_escape(id)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::allowed;
    #[test]
    fn panels_accept_remote_https_only() {
        assert!(allowed("https://example.org/chat"));
        for url in ["javascript:void(0)", "file:///x", "https://app.ambient.local/",
                    "https://bundled.ambient.local", "http://example.org", "https://user@example.org"] {
            assert!(!allowed(url));
        }
    }
}
