use crate::bridge::{open_external, trigger_self_test, WebViewBridge};
use crate::feed_http::fetch_http_async;
use crate::json_min::{parse_json, JsonVal};
use crate::paths_storage::write_atomic_utf8;
use crate::win32_ffi::*;
use crate::window::{AppCore, TIMER_QUIT_ID};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ptr;
use std::rc::Rc;

fn reply_rpc(wv: &WebViewBridge, rid: &str, ok: bool, extra: BTreeMap<String, JsonVal>) {
    let mut obj = extra;
    obj.insert("type".to_string(), JsonVal::Str("rpc_result".to_string()));
    obj.insert("requestId".to_string(), JsonVal::Str(rid.to_string()));
    obj.insert("ok".to_string(), JsonVal::Bool(ok));
    wv.post_json(&JsonVal::Obj(obj).to_json());
}

pub fn handle_web_message(core: &Rc<RefCell<AppCore>>, raw: &str) {
    let Some(msg) = parse_json(raw) else { return; };
    let expected_tok = core.borrow().webview.session_token.clone();
    if msg.get_str("token") != Some(expected_tok.as_str()) {
        return;
    }
    let Some(mtype) = msg.get_str("type") else { return; };
    let rid = msg.get_str("requestId").unwrap_or("").to_string();

    match mtype {
        "sync_panel" => super::panels::update(core, &msg),
        "ready" => {
            let should_verify = {
                let mut c = core.borrow_mut();
                c.webview.page_ready = true;
                !c.opts.verify_phase.is_empty() && !c.opts.verify_out.is_empty() && !c.webview.verify_triggered
            };
            if should_verify {
                trigger_self_test(core.clone());
            }
        }
        "save_state" => {
            let c = core.borrow_mut();
            if let Some(data) = msg.get_str("data") {
                write_atomic_utf8(&c.paths.board_state_path, data, true);
            }
            if c.quitting && !c.hwnd.is_null() {
                unsafe {
                    KillTimer(c.hwnd, TIMER_QUIT_ID);
                    DestroyWindow(c.hwnd);
                }
            }
        }
        "save_settings" => {
            let c = core.borrow();
            if let Some(data) = msg.get_str("data") {
                c.storage.save_settings(data);
            }
        }
        "save_board" => {
            let c = core.borrow();
            let bid = msg.get_str("boardId").unwrap_or("default");
            if let Some(data) = msg.get_str("data") {
                c.storage.save_board(bid, data);
            }
        }
        "save_instance_data" => {
            let c = core.borrow();
            let iid = msg.get_str("instanceId").unwrap_or("");
            if let Some(data) = msg.get_str("data") {
                c.storage.save_instance_data(iid, data);
            }
        }
        "create_backup" => {
            let c = core.borrow();
            let label = msg.get_str("label").unwrap_or("manual");
            let data = msg.get_str("data").unwrap_or("{}");
            let ok = c.storage.create_backup(label, data);
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "set_shell_config" => {
            let mut c = core.borrow_mut();
            if let Some(patch) = msg.get("patch") {
                if let Some(m) = patch.get_str("layerMode") {
                    match m {
                        "dynamic" | "desktop_pinned" | "normal" => {
                            c.config.layer_mode = m.to_string();
                            c.peeking_topmost = false;
                        }
                        "desktop" => {
                            c.config.layer_mode = "desktop_pinned".to_string();
                            c.peeking_topmost = false;
                        }
                        _ => {}
                    }
                }
                if let Some(ksd) = patch.get_bool("keepOnShowDesktop") {
                    c.config.keep_on_show_desktop = ksd;
                }
                if let Some(tb) = patch.get_bool("showInTaskbar") {
                    c.config.show_in_taskbar = tb;
                }
                if let Some(ct) = patch.get_bool("clickThrough") {
                    c.config.click_through = ct;
                }
                let mut hk_changed = false;
                if let Some(hk) = patch.get_str("hotkey") {
                    c.config.hotkey = hk.to_string();
                    hk_changed = true;
                }
                if let Some(cth) = patch.get_str("clickThroughHotkey") {
                    c.config.click_through_hotkey = cth.to_string();
                    hk_changed = true;
                }
                if let Some(aot) = patch.get_bool("alwaysOnTop") {
                    c.config.always_on_top = aot;
                    c.peeking_topmost = false;
                }
                if let Some(pk) = patch.get_bool("peekEnabled") {
                    c.config.peek_enabled = pk;
                    if !pk {
                        c.peeking_topmost = false;
                    }
                }
                if let Some(cov) = patch.get_str("coverage") {
                    match cov {
                        "workarea" | "workarea_padded" => c.config.coverage = cov.to_string(),
                        "fullscreen" => c.config.coverage = "workarea".to_string(),
                        _ => {}
                    }
                }
                if let Some(edge) = patch.get_str("reservedDockEdge") {
                    if matches!(edge, "none" | "bottom" | "top" | "left" | "right") {
                        c.config.reserved_dock_edge = edge.to_string();
                    }
                }
                if let Some(px) = patch.get_i64("reservedDockPx") {
                    c.config.reserved_dock_px = (px as i32).clamp(0, 240);
                }
                if let Some(op) = patch.get_i64("opacity") {
                    c.config.opacity = (op as i32).clamp(0, 100);
                }
                if let Some(bd) = patch.get_str("backdrop") {
                    if matches!(bd, "none" | "acrylic" | "mica") {
                        c.config.backdrop = bd.to_string();
                    }
                }
                if let Some(ct) = patch.get_bool("closeToTray") {
                    c.config.close_to_tray = ct;
                }
                c.config.save(&c.paths);
                if hk_changed {
                    c.register_global_hotkey();
                }
                c.apply_shell_layout(false);
            }
            let mut extra = BTreeMap::new();
            extra.insert("config".to_string(), c.config.to_json_val());
            extra.insert("hotkeyRegistered".to_string(), JsonVal::Bool(c.hotkey_registered));
            extra.insert("clickThroughHotkeyRegistered".to_string(), JsonVal::Bool(c.click_through_hotkey_registered));
            extra.insert("backdropSupported".to_string(), JsonVal::Bool(c.backdrop_supported));
            reply_rpc(&c.webview, &rid, true, extra);
        }
        "set_interactive_rects" => {
            let vw = msg.get_f64("vw").unwrap_or(0.0);
            let vh = msg.get_f64("vh").unwrap_or(0.0);
            let captured = msg.get_bool("captured").unwrap_or(false);
            let mut rects: Vec<[f64; 4]> = Vec::new();
            if let Some(arr) = msg.get("rects").and_then(|v| v.as_arr()) {
                for item in arr.iter().take(32) {
                    if let Some(coords) = item.as_arr() {
                        if coords.len() == 4 {
                            if let (Some(l), Some(t), Some(r), Some(b)) = (
                                coords[0].as_f64(),
                                coords[1].as_f64(),
                                coords[2].as_f64(),
                                coords[3].as_f64(),
                            ) {
                                if r > l && b > t {
                                    rects.push([l, t, r, b]);
                                }
                            }
                        }
                    }
                }
            }
            core.borrow_mut().set_interactive_rects(vw, vh, captured, rects);
        }
        "dismiss_peek" => core.borrow_mut().dismiss_peek_or_hide(),
        "enter_peek" => core.borrow_mut().enter_temporary_peek(),
        "hide_surface" => core.borrow_mut().hide_surface(),
        "open_external" => {
            if let Some(url) = msg.get_str("url") {
                open_external(url);
            }
        }
        "open_plugins_dir" => {
            let p = to_wide(&core.borrow().paths.user_plugins_dir.to_string_lossy());
            unsafe {
                ShellExecuteW(ptr::null_mut(), to_wide("open").as_ptr(), p.as_ptr(), ptr::null(), ptr::null(), SW_SHOWNORMAL);
            }
        }
        "set_theme" => {
            if let Some(s) = msg.get_str("surface") {
                core.borrow().set_dark_mode(s == "dark");
            }
        }
        "set_title" => {
            if let Some(t) = msg.get_str("title") {
                let hwnd = core.borrow().hwnd;
                if !hwnd.is_null() {
                    unsafe {
                        SetWindowTextW(hwnd, to_wide(t).as_ptr());
                    }
                }
            }
        }
        "plugin_http_get" => {
            let pid = msg.get_str("pluginId").unwrap_or("");
            let url = msg.get_str("url").unwrap_or("");
            let c = core.borrow();
            if !c.plugin_host.has_active_scope(pid, "net:http") {
                let mut extra = BTreeMap::new();
                extra.insert("error".to_string(), JsonVal::Str("插件未获得 net:http 权限范围".to_string()));
                reply_rpc(&c.webview, &rid, false, extra);
                return;
            }
            fetch_http_async(c.hwnd, rid, url.to_string());
        }
        "widget_http_get" => {
            let pkg_id = msg.get_str("pkgId").unwrap_or("");
            let url = msg.get_str("url").unwrap_or("");
            let c = core.borrow();
            if !c.widget_host.has_capability(pkg_id, "net:http") {
                let mut extra = BTreeMap::new();
                extra.insert("error".to_string(), JsonVal::Str("组件包未获授原生 net:http 能力".to_string()));
                reply_rpc(&c.webview, &rid, false, extra);
                return;
            }
            fetch_http_async(c.hwnd, rid, url.to_string());
        }
        "plugin_storage_get" => {
            let pid = msg.get_str("pluginId").unwrap_or("");
            let c = core.borrow();
            if !c.plugin_host.has_active_scope(pid, "storage:kv") {
                let mut extra = BTreeMap::new();
                extra.insert("error".to_string(), JsonVal::Str("插件未获得 storage:kv 权限范围".to_string()));
                reply_rpc(&c.webview, &rid, false, extra);
                return;
            }
            let data = c.plugin_host.read_storage(pid).unwrap_or_else(|| "{}".to_string());
            let mut extra = BTreeMap::new();
            extra.insert("data".to_string(), JsonVal::Str(data));
            reply_rpc(&c.webview, &rid, true, extra);
        }
        "plugin_storage_set" => {
            let pid = msg.get_str("pluginId").unwrap_or("");
            let data = msg.get_str("data").unwrap_or("{}");
            let c = core.borrow();
            let ok = c.plugin_host.write_storage(pid, data);
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "plugin_set_grants" => {
            let pid = msg.get_str("pluginId").unwrap_or("");
            let enabled = msg.get_bool("enabled").unwrap_or(false);
            let scopes: Vec<String> = msg
                .get("scopes")
                .and_then(|v| v.as_arr())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let mut c = core.borrow_mut();
            let ok = c.plugin_host.set_grants(pid, enabled, scopes);
            if !c.plugin_host.has_active_scope(pid, "view:web") { c.webview.panels.close_owner(pid); }
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "plugin_install" => {
            let id = msg.get_str("id").unwrap_or("");
            let name = msg.get_str("name").unwrap_or(id);
            let desc = msg.get_str("description").unwrap_or("");
            let js = msg.get_str("jsCode").unwrap_or("");
            let css = msg.get_str("cssCode").unwrap_or("");
            let scopes: Vec<String> = msg
                .get("scopes")
                .and_then(|v| v.as_arr())
                .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let mut c = core.borrow_mut();
            match c.plugin_host.install_user_plugin(id, name, desc, scopes, msg.get("requires"), js, css) {
                Ok(plugin_val) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("plugin".to_string(), plugin_val);
                    reply_rpc(&c.webview, &rid, true, extra);
                }
                Err(err) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("error".to_string(), JsonVal::Str(err));
                    reply_rpc(&c.webview, &rid, false, extra);
                }
            }
        }
        "plugin_uninstall" => {
            let pid = msg.get_str("pluginId").unwrap_or("");
            let mut c = core.borrow_mut();
            let ok = c.plugin_host.uninstall_user_plugin(pid);
            if ok { c.webview.panels.close_owner(pid); }
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "plugin_reload_all" => {
            let mut c = core.borrow_mut();
            c.plugin_host.reload_all();
            let mut extra = BTreeMap::new();
            extra.insert("plugins".to_string(), c.plugin_host.all_to_json());
            reply_rpc(&c.webview, &rid, true, extra);
        }
        "widget_save_user" => {
            let mut c = core.borrow_mut();
            match c.widget_host.save_user_widget(&msg) {
                Ok(w) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("widget".to_string(), w);
                    reply_rpc(&c.webview, &rid, true, extra);
                }
                Err(err) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("error".to_string(), JsonVal::Str(err));
                    reply_rpc(&c.webview, &rid, false, extra);
                }
            }
        }
        "widget_rollback_user" => {
            let pid = msg.get_str("pkgId").unwrap_or("");
            let mut c = core.borrow_mut();
            match c.widget_host.rollback_user_widget(pid) {
                Ok(w) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("widget".to_string(), w);
                    reply_rpc(&c.webview, &rid, true, extra);
                }
                Err(err) => {
                    let mut extra = BTreeMap::new();
                    extra.insert("error".to_string(), JsonVal::Str(err));
                    reply_rpc(&c.webview, &rid, false, extra);
                }
            }
        }
        "widget_set_enabled" => {
            let pid = msg.get_str("pkgId").unwrap_or("");
            let en = msg.get_bool("enabled").unwrap_or(true);
            let mut c = core.borrow_mut();
            let ok = c.widget_host.set_enabled(pid, en);
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "widget_uninstall_user" => {
            let pid = msg.get_str("pkgId").unwrap_or("");
            let mut c = core.borrow_mut();
            let ok = c.widget_host.uninstall_user_widget(pid);
            reply_rpc(&c.webview, &rid, ok, BTreeMap::new());
        }
        "widget_reload_all" => {
            let mut c = core.borrow_mut();
            c.widget_host.reload_all();
            let mut extra = BTreeMap::new();
            extra.insert("widgets".to_string(), c.widget_host.all_to_json());
            reply_rpc(&c.webview, &rid, true, extra);
        }
        "quit_app" => core.borrow_mut().request_quit(),
        _ => {}
    }
}
