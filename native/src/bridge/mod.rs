pub mod rpc;
mod panels;

use crate::feed_http::HttpFetchResult;
use crate::json_min::{json_escape, JsonVal};
use crate::paths_storage::{read_utf8_with_backup, write_atomic_utf8, AppPaths};
use crate::webview2_com::*;
use crate::win32_ffi::*;
use crate::window::{AppCore, LaunchOptions, ShellConfig, TIMER_VERIFY_FINALIZE_ID};
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::ffi::c_void;
use std::ptr;
use std::rc::Rc;

pub struct WebViewBridge {
    pub(crate) panels: panels::Panels,
    pub session_token: String,
    pub loader_dll: HMODULE,
    pub env: *mut c_void,
    pub controller: *mut c_void,
    pub webview: *mut c_void,
    pub page_ready: bool,
    pub verify_triggered: bool,
    pub transparent_ok: bool,
    pub pending_verify_payload: String,
}

impl WebViewBridge {
    pub fn new(_paths: AppPaths, _opts: LaunchOptions) -> Self {
        Self {
            panels: panels::Panels::default(),
            session_token: generate_token(),
            loader_dll: ptr::null_mut(),
            env: ptr::null_mut(),
            controller: ptr::null_mut(),
            webview: ptr::null_mut(),
            page_ready: false,
            verify_triggered: false,
            transparent_ok: false,
            pending_verify_payload: String::new(),
        }
    }

    pub fn is_ready(&self) -> bool {
        self.page_ready
    }

    pub fn shutdown(&mut self) {
        self.panels.clear();
        unsafe {
            if !self.controller.is_null() {
                ctrl_close(self.controller);
                com_release(self.controller);
                self.controller = ptr::null_mut();
            }
            if !self.webview.is_null() {
                com_release(self.webview);
                self.webview = ptr::null_mut();
            }
            if !self.env.is_null() {
                com_release(self.env);
                self.env = ptr::null_mut();
            }
            if !self.loader_dll.is_null() {
                FreeLibrary(self.loader_dll);
                self.loader_dll = ptr::null_mut();
            }
        }
    }

    pub fn resize(&self, bounds: RECT) {
        if !self.controller.is_null() && bounds.right > bounds.left && bounds.bottom > bounds.top {
            unsafe {
                let _ = ctrl_put_bounds(self.controller, bounds);
                let _ = ctrl_notify_parent_pos_changed(self.controller);
            }
        }
    }

    pub fn set_visible(&self, visible: bool) {
        if !self.controller.is_null() {
            unsafe {
                let _ = ctrl_put_visible(self.controller, visible);
            }
        }
    }

    pub fn request_flush_save(&self) {
        self.post_json("{\"type\":\"flush_save\"}");
    }

    pub fn notify_shell_state(&self, cfg: &ShellConfig, peeking: bool, visible: bool) {
        let mut obj = BTreeMap::new();
        obj.insert("type".to_string(), JsonVal::Str("shell_state".to_string()));
        obj.insert("config".to_string(), cfg.to_json_val());
        obj.insert("peeking".to_string(), JsonVal::Bool(peeking));
        obj.insert("visible".to_string(), JsonVal::Bool(visible));
        self.post_json(&JsonVal::Obj(obj).to_json());
    }

    pub fn deliver_http_result(&self, res: &HttpFetchResult) {
        let mut obj = BTreeMap::new();
        obj.insert("type".to_string(), JsonVal::Str("http_result".to_string()));
        obj.insert("requestId".to_string(), JsonVal::Str(res.request_id.clone()));
        obj.insert("ok".to_string(), JsonVal::Bool(res.ok));
        obj.insert("status".to_string(), JsonVal::Num(res.status as f64));
        obj.insert("body".to_string(), JsonVal::Str(res.body.clone()));
        obj.insert("error".to_string(), JsonVal::Str(res.error.clone()));
        self.post_json(&JsonVal::Obj(obj).to_json());
    }

    pub fn post_json(&self, json: &str) {
        if !self.webview.is_null() {
            unsafe {
                let _ = wv_post_json(self.webview, json);
            }
        }
    }

    pub fn execute_script(&self, js: &str, handler: *mut c_void) {
        if !self.webview.is_null() {
            unsafe {
                let _ = wv_execute_script(self.webview, js, handler);
            }
        }
    }
}

pub fn initialize_webview(core: Rc<RefCell<AppCore>>) -> bool {
    let (hwnd, loader_path, user_data_dir) = {
        let c = core.borrow();
        (
            c.hwnd,
            c.paths.loader_dll_path.to_string_lossy().into_owned(),
            c.paths.webview_user_data_dir.to_string_lossy().into_owned(),
        )
    };

    unsafe {
        let dll = LoadLibraryW(to_wide(&loader_path).as_ptr());
        if dll.is_null() {
            if core.borrow().opts.verify_phase.is_empty() {
                MessageBoxW(
                    hwnd,
                    to_wide("未找到 WebView2Loader.dll，请保持便携目录完整。").as_ptr(),
                    to_wide("Ambient Board").as_ptr(),
                    0x10,
                );
            }
            return false;
        }
        core.borrow_mut().webview.loader_dll = dll;

        let proc = GetProcAddress(dll, b"CreateCoreWebView2EnvironmentWithOptions\0".as_ptr());
        if proc.is_null() {
            return false;
        }
        let create_env: CreateEnvWithOptionsFn = std::mem::transmute(proc);

        let core_env = core.clone();
        let env_handler = make_handler(IID_ENV_COMPLETED, move |hr: HRESULT, env: *mut c_void| -> HRESULT {
            if hr < 0 || env.is_null() {
                core_env.borrow_mut().request_quit();
                return hr;
            }
            com_add_ref(env);
            core_env.borrow_mut().webview.env = env;

            let core_ctrl = core_env.clone();
            let ctrl_handler = make_handler(IID_CTRL_COMPLETED, move |hr2: HRESULT, ctrl: *mut c_void| -> HRESULT {
                if hr2 < 0 || ctrl.is_null() {
                    core_ctrl.borrow_mut().request_quit();
                    return hr2;
                }
                com_add_ref(ctrl);
                let wv = ctrl_get_webview(ctrl);
                if wv.is_null() {
                    com_release(ctrl);
                    core_ctrl.borrow_mut().request_quit();
                    return E_FAIL;
                }

                let transparent_ok = ctrl_set_transparent_background(ctrl);
                let (www_dir, bundled_dir, allow_dev, bootstrap_js) = {
                    let mut c = core_ctrl.borrow_mut();
                    c.webview.controller = ctrl;
                    c.webview.webview = wv;
                    c.webview.transparent_ok = transparent_ok;
                    let js = build_bootstrap_script(&c);
                    (
                        c.paths.www_dir.to_string_lossy().into_owned(),
                        c.paths.bundled_dir.to_string_lossy().into_owned(),
                        c.opts.allow_devtools,
                        js,
                    )
                };

                let settings = wv_get_settings(wv);
                if !settings.is_null() {
                    settings_put_bool(settings, 4, true);
                    settings_put_bool(settings, 6, true);
                    settings_put_bool(settings, 8, true);
                    settings_put_bool(settings, 10, false);
                    settings_put_bool(settings, 12, allow_dev);
                    settings_put_bool(settings, 14, false);
                    settings_put_bool(settings, 16, false);
                    settings_put_bool(settings, 18, false);
                    com_release(settings);
                }

                let _ = wv_set_virtual_host_mapping(wv, "app.ambient.local", &www_dir);
                if std::path::Path::new(&bundled_dir).exists() {
                    let _ = wv_set_virtual_host_mapping(wv, "bundled.ambient.local", &bundled_dir);
                }

                let nav_handler = make_handler(IID_NAV_STARTING, move |_s: *mut c_void, args: *mut c_void| -> HRESULT {
                    let uri = args_get_wide_string(args, 3);
                    if !is_app_origin(&uri) {
                        args_put_bool(args, 8, true);
                        if is_safe_external_url(&uri) {
                            open_external(&uri);
                        }
                    }
                    S_OK
                });
                let _ = wv_add_nav_starting(wv, nav_handler);
                com_release(nav_handler);

                let nw_handler = make_handler(IID_NEW_WINDOW, move |_s: *mut c_void, args: *mut c_void| -> HRESULT {
                    args_put_bool(args, 6, true);
                    let uri = args_get_wide_string(args, 3);
                    if is_safe_external_url(&uri) {
                        open_external(&uri);
                    }
                    S_OK
                });
                let _ = wv_add_new_window_requested(wv, nw_handler);
                com_release(nw_handler);

                let core_msg = core_ctrl.clone();
                let msg_handler = make_handler(IID_WEB_MSG, move |_s: *mut c_void, args: *mut c_void| -> HRESULT {
                    let src = args_get_wide_string(args, 3);
                    let raw = args_get_wide_string(args, 5);
                    if is_app_origin(&src) {
                        rpc::handle_web_message(&core_msg, &raw);
                    }
                    S_OK
                });
                let _ = wv_add_web_message_received(wv, msg_handler);
                com_release(msg_handler);

                let mut rc = RECT::default();
                GetClientRect(hwnd, &mut rc);
                if rc.right <= rc.left || rc.bottom <= rc.top {
                    rc = RECT { left: 0, top: 0, right: 1280, bottom: 800 };
                }
                let _ = ctrl_put_bounds(ctrl, rc);
                let _ = ctrl_put_visible(ctrl, true);

                let wv_ptr = wv as usize;
                let script_done = make_handler(IID_ADD_SCRIPT_COMPLETED, move |_hr3: HRESULT, _id: LPCWSTR| -> HRESULT {
                    let _ = wv_navigate(wv_ptr as *mut c_void, "https://app.ambient.local/index.html");
                    S_OK
                });
                let _ = wv_add_script_on_doc_created(wv, &bootstrap_js, script_done);
                com_release(script_done);
                S_OK
            });

            let r2 = env_create_controller(env, hwnd, ctrl_handler);
            com_release(ctrl_handler);
            r2
        });

        let ud_w = to_wide(&user_data_dir);
        let hr = create_env(ptr::null(), ud_w.as_ptr(), ptr::null_mut(), env_handler);
        com_release(env_handler);
        hr >= 0
    }
}

fn generate_token() -> String {
    let mut raw = [0u8; 16];
    unsafe {
        BCryptGenRandom(ptr::null_mut(), raw.as_mut_ptr(), raw.len() as DWORD, BCRYPT_USE_SYSTEM_PREFERRED_RNG);
    }
    let mut out = String::with_capacity(32);
    for b in raw {
        out.push_str(&format!("{:02x}", b));
    }
    out
}

pub fn is_app_origin(uri: &str) -> bool {
    let lo = uri.to_ascii_lowercase();
    lo.starts_with("https://app.ambient.local/")
        || lo == "https://app.ambient.local"
        || lo.starts_with("https://bundled.ambient.local/")
}

pub fn is_safe_external_url(uri: &str) -> bool {
    if uri.len() < 8 || uri.len() > 4096 {
        return false;
    }
    let lo = uri.to_ascii_lowercase();
    (lo.starts_with("https://") || lo.starts_with("http://")) && !is_app_origin(&lo)
}

pub fn open_external(uri: &str) {
    if !is_safe_external_url(uri) {
        return;
    }
    unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            to_wide("open").as_ptr(),
            to_wide(uri).as_ptr(),
            ptr::null(),
            ptr::null(),
            SW_SHOWNORMAL,
        );
    }
}

fn build_bootstrap_script(c: &AppCore) -> String {
    let initial_board = read_utf8_with_backup(&c.paths.board_state_path).unwrap_or_default();
    let separated_json = c.storage.separated_snapshot_json().to_json();
    let shell_cfg_json = c.config.to_json_val().to_json();
    let plugins_json = c.plugin_host.all_to_json().to_json();
    let widgets_json = c.widget_host.all_to_json().to_json();
    let data_dir = c.paths.data_dir.to_string_lossy().into_owned();
    let plugins_dir = c.paths.user_plugins_dir.to_string_lossy().into_owned();
    let widgets_dir = c.paths.user_widgets_dir.to_string_lossy().into_owned();

    format!(
        r#"(function(){{
"use strict";
const TOKEN="{token}";
const INITIAL_STATE="{board}";
const SEPARATED_STATE={sep};
const SHELL_CONFIG={cfg};
const INITIAL_PLUGINS={plugins};
const INITIAL_WIDGETS={widgets};
const APP_INFO={{version:"0.1.0",sdkVersion:"1.0",engine:"rust",desktop:true,dataDir:"{data_dir}",pluginsDir:"{plugins_dir}",widgetsDir:"{widgets_dir}",bundledOrigin:"https://bundled.ambient.local/",hotkeyRegistered:{hk_ok},clickThroughHotkeyRegistered:{ct_hk_ok},backdropSupported:{bd_ok}}};
const wv=window.chrome&&window.chrome.webview;
const rawPost=wv&&typeof wv.postMessage==="function"?wv.postMessage.bind(wv):null;
let panelFailure=null, flushFn=null, shellStateFn=null, openSettingsFn=null, openShortcutsFn=null;
const pending=new Map();
let seq=1;
if(wv&&typeof wv.addEventListener==="function"){{
  wv.addEventListener("message",function(ev){{
    const m=ev&&ev.data; if(!m) return;
    if(m.type==="panel_error"&&panelFailure) panelFailure(m.panelId);
    else if(m.type==="flush_save"&&typeof flushFn==="function"){{ try{{flushFn();}}catch(_){{}} }}
    else if(m.type==="shell_state"&&typeof shellStateFn==="function"){{ try{{shellStateFn(m);}}catch(_){{}} }}
    else if(m.type==="open_settings"&&typeof openSettingsFn==="function"){{ try{{openSettingsFn();}}catch(_){{}} }}
    else if(m.type==="open_shortcuts"&&typeof openShortcutsFn==="function"){{ try{{openShortcutsFn();}}catch(_){{}} }}
    else if((m.type==="http_result"||m.type==="rpc_result")&&m.requestId&&pending.has(m.requestId)){{
      const cb=pending.get(m.requestId); pending.delete(m.requestId); cb(m);
    }}
  }});
}}
try{{ if(window.chrome) Object.defineProperty(window.chrome,"webview",{{value:undefined,configurable:false,writable:false}}); }}catch(_){{}}
function post(type,extra){{ if(!rawPost) return false; rawPost(JSON.stringify(Object.assign({{token:TOKEN,type:type}},extra||{{}}))); return true; }}
function rpc(type,extra,timeoutMs){{
  return new Promise(function(resolve){{
    const rid="r-"+(seq++);
    const t=setTimeout(function(){{ if(pending.has(rid)){{ pending.delete(rid); resolve({{ok:false,error:"请求超时"}}); }} }}, timeoutMs||10000);
    pending.set(rid,function(res){{ clearTimeout(t); resolve(res); }});
    if(!post(type,Object.assign({{requestId:rid}},extra||{{}}))){{ clearTimeout(t); pending.delete(rid); resolve({{ok:false,error:"宿主通道不可用"}}); }}
  }});
}}
let claimed=false;
Object.defineProperty(window,"__claimAmbientDesktopVault",{{
  configurable:true,enumerable:false,
  value:function(){{
    if(claimed) return null; claimed=true; delete window.__claimAmbientDesktopVault;
    return Object.freeze({{
      loadInitialState:function(){{ return INITIAL_STATE||null; }},
      loadSeparatedState:function(){{ return SEPARATED_STATE; }},
      loadShellConfig:function(){{ return Object.assign({{}},SHELL_CONFIG); }},
      loadInitialPlugins:function(){{ return INITIAL_PLUGINS; }},
      loadInitialWidgets:function(){{ return INITIAL_WIDGETS; }},
      saveBoardState:function(str){{ return post("save_state",{{data:String(str||"")}}); }},
      saveSettings:function(str){{ return post("save_settings",{{data:String(str||"{{}}")}}); }},
      saveBoard:function(boardId,str){{ return post("save_board",{{boardId:String(boardId||"default"),data:String(str||"{{}}")}}); }},
      saveInstanceData:function(instanceId,str){{ return post("save_instance_data",{{instanceId:String(instanceId||""),data:String(str||"{{}}")}}); }},
      createBackup:function(label,str){{ return rpc("create_backup",{{label:String(label||"manual"),data:String(str||"{{}}")}},4000); }},
      setShellConfig:function(patch){{ return rpc("set_shell_config",{{patch:patch||{{}}}},5000); }},
      setInteractiveRects:function(payload){{ return post("set_interactive_rects",payload||{{}}); }},
      dismissSurface:function(){{ return post("dismiss_peek"); }},
      enterPeek:function(){{ return post("enter_peek"); }},
      hideSurface:function(){{ return post("hide_surface"); }},
      openExternalUrl:function(url){{ return post("open_external",{{url:String(url||"")}}); }},
      openPluginsDir:function(){{ return post("open_plugins_dir"); }},
      setTheme:function(surface){{ return post("set_theme",{{surface:String(surface||"daylight")}}); }},
      setTitle:function(title){{ return post("set_title",{{title:String(title||"")}}); }},
      syncPanel:function(data){{return post("sync_panel",data);}},
      onPanelError:function(fn){{panelFailure=fn;}},
      pluginHttpGet:function(pluginId,url){{ return rpc("plugin_http_get",{{pluginId:String(pluginId||""),url:String(url||"")}},12000); }},
      pluginStorageGet:function(pluginId){{ return rpc("plugin_storage_get",{{pluginId:String(pluginId||"")}},4000); }},
      pluginStorageSet:function(pluginId,data){{ return rpc("plugin_storage_set",{{pluginId:String(pluginId||""),data:String(data||"{{}}")}},4000); }},
      pluginSetGrants:function(pluginId,enabled,scopes){{ return rpc("plugin_set_grants",{{pluginId:String(pluginId||""),enabled:!!enabled,scopes:scopes||[]}},4000); }},
      pluginInstall:function(spec){{ return rpc("plugin_install",spec||{{}},5000); }},
      pluginUninstall:function(pluginId){{ return rpc("plugin_uninstall",{{pluginId:String(pluginId||"")}},4000); }},
      pluginReloadAll:function(){{ return rpc("plugin_reload_all",{{}},4000); }},
      widgetSaveUser:function(spec){{ return rpc("widget_save_user",spec||{{}},5000); }},
      widgetRollbackUser:function(pkgId){{ return rpc("widget_rollback_user",{{pkgId:String(pkgId||"")}},4000); }},
      widgetSetEnabled:function(pkgId,enabled){{ return rpc("widget_set_enabled",{{pkgId:String(pkgId||""),enabled:!!enabled}},4000); }},
      widgetUninstallUser:function(pkgId){{ return rpc("widget_uninstall_user",{{pkgId:String(pkgId||"")}},4000); }},
      widgetReloadAll:function(){{ return rpc("widget_reload_all",{{}},4000); }},
      widgetHttpGet:function(pkgId,url){{ return rpc("widget_http_get",{{pkgId:String(pkgId||""),url:String(url||"")}},12000); }},
      quitApp:function(){{ return post("quit_app"); }},
      notifyReady:function(){{ return post("ready"); }},
      onFlush:function(fn){{ flushFn=fn; }},
      onShellState:function(fn){{ shellStateFn=fn; }},
      onOpenSettings:function(fn){{ openSettingsFn=fn; }},
      onOpenShortcuts:function(fn){{ openShortcutsFn=fn; }},
      getAppInfo:function(){{ return Object.assign({{}},APP_INFO); }}
    }});
  }}
}});
}})();"#,
        token = c.webview.session_token,
        board = json_escape(&initial_board),
        sep = separated_json,
        cfg = shell_cfg_json,
        plugins = plugins_json,
        widgets = widgets_json,
        data_dir = json_escape(&data_dir),
        plugins_dir = json_escape(&plugins_dir),
        widgets_dir = json_escape(&widgets_dir),
        hk_ok = if c.hotkey_registered { "true" } else { "false" },
        ct_hk_ok = if c.click_through_hotkey_registered { "true" } else { "false" },
        bd_ok = if c.backdrop_supported { "true" } else { "false" },
    )
}

pub fn trigger_self_test(core: Rc<RefCell<AppCore>>) {
    let (phase, out_path, tray_active, hwnd, topmost) = {
        let mut c = core.borrow_mut();
        c.webview.verify_triggered = true;
        (c.opts.verify_phase.clone(), c.opts.verify_out.clone(), c.tray_created, c.hwnd, c.is_win32_topmost())
    };
    if phase == "hold" {
        let report = format!(
            "{{\"ready\":true,\"wakeCount\":0,\"trayActive\":{},\"win32Topmost\":{}}}\n",
            if tray_active { "true" } else { "false" },
            if topmost { "true" } else { "false" }
        );
        write_atomic_utf8(std::path::Path::new(&out_path), &report, false);
        return;
    }
    let js = crate::self_test::verify_script_for_phase(&phase);
    if js.is_empty() {
        return;
    }
    let core_done = core.clone();
    let handler = make_handler(IID_EXEC_SCRIPT_COMPLETED, move |hr: HRESULT, raw: LPCWSTR| -> HRESULT {
        let payload = if hr >= 0 && !raw.is_null() {
            unsafe { from_wide_ptr(raw) }
        } else {
            "{\"ok\":false,\"error\":\"ExecuteScript failed\"}".to_string()
        };
        {
            let mut c = core_done.borrow_mut();
            c.webview.pending_verify_payload = payload;
        }
        if (phase == "phase1" || phase == "panels") && !hwnd.is_null() {
            unsafe {
                SetTimer(hwnd, TIMER_VERIFY_FINALIZE_ID, if phase == "panels" { 2500 } else { 380 }, ptr::null_mut());
            }
        } else {
            let mut c = core_done.borrow_mut();
            crate::self_test::finalize_verify_report(&mut c);
        }
        S_OK
    });
    core.borrow().webview.execute_script(&js, handler);
    unsafe {
        com_release(handler);
    }
}
