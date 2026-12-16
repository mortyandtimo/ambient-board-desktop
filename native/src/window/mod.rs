pub mod click_through;
pub mod config;
pub mod desktop_layer;
pub mod tray;

pub use config::{parse_hotkey, LaunchOptions, ShellConfig};

use crate::feed_http::HttpFetchResult;
use crate::paths_storage::{write_atomic_utf8, AppPaths};
use crate::plugin_host::PluginHost;
use crate::providers::{StorageProvider, WidgetPackageHost};
use crate::webview_bridge::WebViewBridge;
use crate::win32_ffi::*;
use std::cell::RefCell;
use std::ffi::c_void;
use std::ptr;
use std::rc::Rc;

pub const TIMER_QUIT_ID: usize = 901;
pub const TIMER_VERIFY_FINALIZE_ID: usize = 902;
pub(crate) const HOTKEY_TOGGLE_ID: i32 = 1;
pub(crate) const HOTKEY_CLICK_THROUGH_ID: i32 = 2;

pub struct AppCore {
    pub paths: AppPaths,
    pub opts: LaunchOptions,
    pub config: ShellConfig,
    pub plugin_host: PluginHost,
    pub widget_host: WidgetPackageHost,
    pub storage: StorageProvider,
    pub webview: WebViewBridge,
    pub hwnd: HWND,
    pub wake_msg: UINT,
    pub taskbar_msg: UINT,
    pub app_icon: HICON,
    pub small_icon: HICON,
    pub tray_created: bool,
    pub hotkey_registered: bool,
    pub click_through_hotkey_registered: bool,
    pub backdrop_supported: bool,
    pub peeking_topmost: bool,
    pub show_desktop_lifted: bool,
    pub applied_taskbar_state: Option<bool>,
    pub visible: bool,
    pub quitting: bool,
    pub wake_count: i32,
    pub hotkey_toggle_count: i32,
    pub tray_toggle_count: i32,
    pub last_tray_toggle_ms: u64,
    pub click_through_state: click_through::ClickThroughState,
}

impl AppCore {
    pub fn new(paths: AppPaths, opts: LaunchOptions, wake_msg: UINT) -> Rc<RefCell<Self>> {
        let config = ShellConfig::load(&paths);
        let plugin_host = PluginHost::new(paths.clone());
        let widget_host = WidgetPackageHost::new(paths.clone());
        let storage = StorageProvider::new(paths.clone());
        let webview = WebViewBridge::new(paths.clone(), opts.clone());
        let taskbar_msg = unsafe { RegisterWindowMessageW(to_wide("TaskbarCreated").as_ptr()) };
        Rc::new(RefCell::new(Self {
            paths,
            opts,
            config,
            plugin_host,
            widget_host,
            storage,
            webview,
            hwnd: ptr::null_mut(),
            wake_msg,
            taskbar_msg,
            app_icon: ptr::null_mut(),
            small_icon: ptr::null_mut(),
            tray_created: false,
            hotkey_registered: false,
            click_through_hotkey_registered: false,
            backdrop_supported: false,
            peeking_topmost: false,
            show_desktop_lifted: false,
            applied_taskbar_state: None,
            visible: false,
            quitting: false,
            wake_count: 0,
            hotkey_toggle_count: 0,
            tray_toggle_count: 0,
            last_tray_toggle_ms: 0,
            click_through_state: click_through::ClickThroughState::default(),
        }))
    }

    pub fn compute_surface_rect(&self) -> RECT {
        unsafe {
            let mon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as DWORD,
                rcMonitor: RECT::default(),
                rcWork: RECT::default(),
                dwFlags: 0,
            };
            let mut rc = if !mon.is_null() && GetMonitorInfoW(mon, &mut mi) != 0 {
                desktop_layer::clamp_workarea_excluding_taskbar(mi.rcMonitor, mi.rcWork)
            } else {
                let mut work = RECT::default();
                SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut work as *mut _ as *mut c_void, 0);
                if work.right <= work.left || work.bottom <= work.top {
                    RECT { left: 0, top: 0, right: 1280, bottom: 800 }
                } else {
                    work
                }
            };
            if self.config.coverage == "workarea_padded" && (rc.right - rc.left) > 480 && (rc.bottom - rc.top) > 360 {
                rc.left += 8;
                rc.top += 8;
                rc.right -= 8;
                rc.bottom -= 8;
            }
            let dock_px = self.config.reserved_dock_px.clamp(0, 240);
            if dock_px > 0 {
                match self.config.reserved_dock_edge.as_str() {
                    "bottom" => rc.bottom = (rc.bottom - dock_px).max(rc.top + 320),
                    "top" => rc.top = (rc.top + dock_px).min(rc.bottom - 320),
                    "left" => rc.left = (rc.left + dock_px).min(rc.right - 420),
                    "right" => rc.right = (rc.right - dock_px).max(rc.left + 420),
                    _ => {}
                }
            }
            rc
        }
    }

    pub fn apply_dwm_transparency(&mut self) {
        if self.hwnd.is_null() {
            return;
        }
        unsafe {
            SetLayeredWindowAttributes(self.hwnd, 0, 255, LWA_ALPHA);
            let margins = MARGINS { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
            let _ = DwmExtendFrameIntoClientArea(self.hwnd, &margins);
            let backdrop: i32 = match self.config.backdrop.as_str() {
                "mica" => 2,
                "acrylic" => 3,
                _ => 1,
            };
            let hr = DwmSetWindowAttribute(
                self.hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                &backdrop as *const _ as *const c_void,
                4,
            );
            self.backdrop_supported = hr >= 0;
        }
    }

    pub fn set_dark_mode(&self, dark: bool) {
        if self.hwnd.is_null() {
            return;
        }
        let val: i32 = if dark { 1 } else { 0 };
        unsafe {
            let _ = DwmSetWindowAttribute(
                self.hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                &val as *const _ as *const c_void,
                4,
            );
        }
    }

    pub fn want_topmost(&self) -> bool {
        self.config.always_on_top || (self.config.peek_enabled && self.peeking_topmost)
    }

    pub fn is_win32_topmost(&self) -> bool {
        !self.hwnd.is_null() && unsafe { ((GetWindowLongW(self.hwnd, GWL_EXSTYLE) as DWORD) & WS_EX_TOPMOST) != 0 }
    }

    pub fn is_win32_click_through(&self) -> bool {
        !self.hwnd.is_null() && unsafe { ((GetWindowLongW(self.hwnd, GWL_EXSTYLE) as DWORD) & WS_EX_TRANSPARENT) != 0 }
    }

    pub fn is_win32_taskbar_shown(&self) -> bool {
        if self.hwnd.is_null() {
            return false;
        }
        let ex = unsafe { GetWindowLongW(self.hwnd, GWL_EXSTYLE) as DWORD };
        (ex & WS_EX_APPWINDOW) != 0 && (ex & WS_EX_TOOLWINDOW) == 0
    }

    pub fn set_click_through(&mut self, enabled: bool) {
        self.config.click_through = enabled;
        self.config.save(&self.paths);
        self.apply_shell_layout(false);
        self.webview.notify_shell_state(&self.config, self.peeking_topmost, self.visible);
    }

    pub fn apply_shell_layout(&mut self, activate: bool) {
        if self.hwnd.is_null() {
            return;
        }
        let rc = self.compute_surface_rect();
        let w = (rc.right - rc.left).max(420);
        let h = (rc.bottom - rc.top).max(320);
        let want_top = self.want_topmost();
        let was_topmost = self.is_win32_topmost() && !self.show_desktop_lifted;
        let pinned_bottom = self.config.layer_mode == "desktop_pinned" && !want_top;
        let want_taskbar = self.config.show_in_taskbar || self.config.layer_mode == "normal";

        unsafe {
            let mut ex = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as DWORD;
            ex |= WS_EX_LAYERED;
            if want_taskbar {
                ex |= WS_EX_APPWINDOW;
                ex &= !WS_EX_TOOLWINDOW;
            } else {
                ex |= WS_EX_TOOLWINDOW;
                ex &= !WS_EX_APPWINDOW;
            }
            if self.should_enable_win32_passthrough() {
                ex |= WS_EX_TRANSPARENT;
            } else {
                ex &= !WS_EX_TRANSPARENT;
            }
            if pinned_bottom && !activate {
                ex |= WS_EX_NOACTIVATE;
            } else {
                ex &= !WS_EX_NOACTIVATE;
            }

            let tb_changed = self.applied_taskbar_state.is_some() && self.applied_taskbar_state != Some(want_taskbar);
            SetWindowLongW(self.hwnd, GWL_EXSTYLE, ex as i32);
            self.applied_taskbar_state = Some(want_taskbar);

            // Attach owner to Explorer's SHELLDLL_DefView so the surface stays above wallpaper
            // and survives Win+D without locking to HWND_BOTTOM.
            if !self.quitting && !want_top && self.config.keep_on_show_desktop && self.config.layer_mode != "normal" {
                let _ = desktop_layer::attach_desktop_owner(self.hwnd);
            } else {
                desktop_layer::detach_desktop_owner(self.hwnd);
            }

            if !want_top && (was_topmost || self.show_desktop_lifted) {
                self.show_desktop_lifted = false;
                SetWindowPos(
                    self.hwnd,
                    HWND_NOTOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
            }

            let mut flags = SWP_FRAMECHANGED | SWP_NOOWNERZORDER;
            let insert_after = if want_top {
                if !activate || self.opts.start_hidden {
                    flags |= SWP_NOACTIVATE;
                }
                HWND_TOPMOST
            } else if pinned_bottom && !activate {
                flags |= SWP_NOACTIVATE;
                desktop_layer::find_lowest_foreign_window(self.hwnd)
            } else if activate {
                if self.opts.start_hidden {
                    flags |= SWP_NOACTIVATE;
                }
                HWND_TOP
            } else if was_topmost {
                flags |= SWP_NOACTIVATE;
                if self.config.layer_mode == "desktop_pinned" {
                    desktop_layer::find_lowest_foreign_window(self.hwnd)
                } else {
                    let fg = GetForegroundWindow();
                    if !fg.is_null() && fg != self.hwnd && !desktop_layer::is_desktop_shell_window(fg) {
                        fg
                    } else {
                        flags |= SWP_NOZORDER;
                        HWND_TOP
                    }
                }
            } else if self.config.layer_mode == "dynamic" && !desktop_layer::is_above_desktop_shell(self.hwnd) {
                flags |= SWP_NOACTIVATE;
                desktop_layer::find_lowest_foreign_window(self.hwnd)
            } else {
                flags |= SWP_NOZORDER | SWP_NOACTIVATE;
                HWND_TOP
            };

            SetWindowPos(self.hwnd, insert_after, rc.left, rc.top, w, h, flags);
            if tb_changed && self.visible && !self.opts.start_hidden {
                let _ = desktop_layer::sync_taskbar_tab(self.hwnd, want_taskbar);
            }
            self.apply_dwm_transparency();
            self.update_tray_tip();
            self.webview.resize(RECT { left: 0, top: 0, right: w, bottom: h });
            self.sync_click_through_runtime();
        }
    }

    pub fn show_surface(&mut self, activate: bool) {
        if self.hwnd.is_null() { return; }
        self.visible = true;
        self.peeking_topmost = false;
        let want_raise = activate && self.config.layer_mode != "desktop_pinned";
        self.apply_shell_layout(want_raise);
        unsafe {
            if !self.opts.start_hidden {
                ShowWindow(self.hwnd, if want_raise { SW_SHOW } else { SW_SHOWNOACTIVATE });
                let _ = desktop_layer::sync_taskbar_tab(self.hwnd, self.config.show_in_taskbar || self.config.layer_mode == "normal");
                if want_raise {
                    SetForegroundWindow(self.hwnd);
                    BringWindowToTop(self.hwnd);
                }
            }
        }
        self.refresh_steady_z_snapshot();
        self.sync_click_through_runtime();
        self.webview.set_visible(true);
        self.webview.notify_shell_state(&self.config, false, self.visible);
    }

    pub fn is_shown_at_top(&self) -> bool {
        if !self.visible || self.hwnd.is_null() { return false; }
        if !self.opts.start_hidden && unsafe { IsWindowVisible(self.hwnd) == 0 || IsIconic(self.hwnd) != 0 } {
            return false;
        }
        !desktop_layer::is_covered_by_foreign_window(self.hwnd, self.want_topmost())
    }

    pub fn summon_to_top(&mut self) {
        if self.hwnd.is_null() { return; }
        self.visible = true;
        self.peeking_topmost = false;
        let keep_top = self.config.always_on_top;
        self.apply_shell_layout(true);
        unsafe {
            if !keep_top {
                desktop_layer::detach_desktop_owner(self.hwnd);
            }
            let no_act = self.should_enable_win32_passthrough() || self.opts.start_hidden;
            let swp = SWP_NOMOVE
                | SWP_NOSIZE
                | SWP_NOOWNERZORDER
                | if self.opts.start_hidden { 0 } else { SWP_SHOWWINDOW }
                | if no_act { SWP_NOACTIVATE } else { 0 };
            if !self.opts.start_hidden {
                ShowWindow(self.hwnd, if no_act { SW_SHOWNOACTIVATE } else { SW_SHOW });
                let _ = desktop_layer::sync_taskbar_tab(self.hwnd, self.config.show_in_taskbar || self.config.layer_mode == "normal");
            }
            // Instant Topmost-Bounce: raise above all normal apps, then immediately drop WS_EX_TOPMOST
            // unless Always-on-Top is explicitly enabled, so clicking another app naturally covers us.
            SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, swp);
            if !keep_top {
                SetWindowPos(self.hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, swp);
            }
            if !no_act {
                SetForegroundWindow(self.hwnd);
                BringWindowToTop(self.hwnd);
            }
            if !self.quitting && !keep_top && self.config.keep_on_show_desktop && self.config.layer_mode != "normal" {
                let _ = desktop_layer::attach_desktop_owner(self.hwnd);
            }
        }
        self.refresh_steady_z_snapshot();
        self.sync_click_through_runtime();
        self.webview.set_visible(true);
        self.webview.notify_shell_state(&self.config, false, self.visible);
    }

    pub fn enter_temporary_peek(&mut self) {
        if self.hwnd.is_null() { return; }
        if !self.config.peek_enabled {
            self.summon_to_top();
            return;
        }
        self.visible = true;
        self.peeking_topmost = true;
        self.apply_shell_layout(true);
        unsafe {
            if !self.opts.start_hidden {
                ShowWindow(self.hwnd, SW_SHOW);
                SetForegroundWindow(self.hwnd);
                BringWindowToTop(self.hwnd);
            }
        }
        self.webview.set_visible(true);
        self.webview.notify_shell_state(&self.config, self.peeking_topmost, self.visible);
    }

    pub fn exit_temporary_peek(&mut self) {
        if !self.peeking_topmost { return; }
        self.peeking_topmost = false;
        self.apply_shell_layout(false);
        self.webview.notify_shell_state(&self.config, false, self.visible);
    }

    pub fn hide_surface(&mut self) {
        if self.hwnd.is_null() { return; }
        self.visible = false;
        self.peeking_topmost = false;
        self.shutdown_click_through();
        self.apply_shell_layout(false);
        self.webview.request_flush_save();
        self.webview.set_visible(false);
        unsafe { ShowWindow(self.hwnd, SW_HIDE); }
        self.webview.notify_shell_state(&self.config, false, self.visible);
    }

    pub fn dismiss_peek_or_hide(&mut self) {
        if self.peeking_topmost {
            self.exit_temporary_peek();
        }
    }

    pub fn toggle_surface_visibility(&mut self) {
        if self.is_shown_at_top() {
            self.hide_surface();
        } else {
            self.summon_to_top();
        }
    }

    pub fn handle_hotkey_toggle(&mut self) {
        self.hotkey_toggle_count += 1;
        self.toggle_surface_visibility();
    }

    pub fn request_quit(&mut self) {
        if self.quitting {
            return;
        }
        self.quitting = true;
        self.shutdown_click_through();
        self.config.save(&self.paths);
        if !self.hwnd.is_null() {
            desktop_layer::detach_desktop_owner(self.hwnd);
            unsafe {
                let _ = UnregisterHotKey(self.hwnd, HOTKEY_TOGGLE_ID);
                let _ = UnregisterHotKey(self.hwnd, HOTKEY_CLICK_THROUGH_ID);
            }
        }
        self.remove_tray();
        if !self.hwnd.is_null() {
            unsafe {
                ShowWindow(self.hwnd, SW_HIDE);
            }
        }
        if self.webview.is_ready() && !self.hwnd.is_null() {
            self.webview.request_flush_save();
            unsafe {
                SetTimer(self.hwnd, TIMER_QUIT_ID, 140, ptr::null_mut());
            }
        } else if !self.hwnd.is_null() {
            unsafe {
                DestroyWindow(self.hwnd);
            }
        }
    }
}

pub fn create_desktop_window(core: Rc<RefCell<AppCore>>, h_inst: HINSTANCE) -> bool {
    let class_name = format!("AmbientBoardWindow_{}", core.borrow().paths.instance_hash);
    let class_w = to_wide(&class_name);
    let title_w = to_wide("我的桌面");

    unsafe {
        let app_icon = LoadImageW(h_inst, IDI_APP_ICON as usize as LPCWSTR, IMAGE_ICON, 32, 32, LR_DEFAULTCOLOR);
        let small_icon = LoadImageW(h_inst, IDI_APP_ICON as usize as LPCWSTR, IMAGE_ICON, 16, 16, LR_DEFAULTCOLOR);
        let app_icon = if app_icon.is_null() { LoadIconW(ptr::null_mut(), IDI_APPLICATION) } else { app_icon };
        let small_icon = if small_icon.is_null() { app_icon } else { small_icon };

        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as UINT,
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: h_inst,
            hIcon: app_icon,
            hCursor: LoadCursorW(ptr::null_mut(), IDC_ARROW),
            hbrBackground: GetStockObject(BLACK_BRUSH),
            lpszMenuName: ptr::null(),
            lpszClassName: class_w.as_ptr(),
            hIconSm: small_icon,
        };
        RegisterClassExW(&wc);

        let (rc, ex_style) = {
            let mut c = core.borrow_mut();
            c.app_icon = app_icon;
            c.small_icon = small_icon;
            let rc = c.compute_surface_rect();
            let want_tb = c.config.show_in_taskbar || c.config.layer_mode == "normal";
            let ex = WS_EX_LAYERED
                | if want_tb { WS_EX_APPWINDOW } else { WS_EX_TOOLWINDOW }
                | if c.config.click_through { WS_EX_TRANSPARENT } else { 0 };
            (rc, ex)
        };

        let raw_core = Rc::into_raw(core.clone()) as *mut c_void;
        let hwnd = CreateWindowExW(
            ex_style,
            class_w.as_ptr(),
            title_w.as_ptr(),
            WS_POPUP,
            rc.left,
            rc.top,
            (rc.right - rc.left).max(420),
            (rc.bottom - rc.top).max(320),
            ptr::null_mut(),
            ptr::null_mut(),
            h_inst,
            raw_core,
        );
        if hwnd.is_null() {
            drop(Rc::from_raw(raw_core as *const RefCell<AppCore>));
            return false;
        }

        {
            let mut c = core.borrow_mut();
            c.hwnd = hwnd;
            c.create_tray();
            c.register_global_hotkey();
            c.apply_shell_layout(false);
            if !c.opts.start_hidden {
                let activate = c.config.layer_mode != "desktop_pinned";
                c.show_surface(activate);
                UpdateWindow(hwnd);
            }
        }
        true
    }
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: UINT, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if msg == WM_NCCREATE {
        let cs = &*(lparam as *const CREATESTRUCTW);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, cs.lpCreateParams as isize);
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }

    let raw = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const RefCell<AppCore>;
    if raw.is_null() {
        return DefWindowProcW(hwnd, msg, wparam, lparam);
    }
    let core_ref = &*raw;

    if msg == WM_ERASEBKGND {
        let mut rc = RECT::default();
        GetClientRect(hwnd, &mut rc);
        FillRect(wparam as HDC, &rc, GetStockObject(BLACK_BRUSH));
        return 1;
    }

    if msg == WM_WINDOWPOSCHANGING {
        if let Ok(c) = core_ref.try_borrow() {
            let wp = &mut *(lparam as *mut WINDOWPOS);
            desktop_layer::guard_show_desktop_windowpos(
                wp,
                c.config.keep_on_show_desktop,
                c.config.layer_mode == "normal",
                c.quitting,
            );
        }
        return 0;
    }

    if msg == WM_WINDOWPOSCHANGED {
        if let Ok(mut c) = core_ref.try_borrow_mut() {
            let keep = !c.quitting && c.config.keep_on_show_desktop && c.config.layer_mode != "normal";
            let want_top = c.want_topmost();
            desktop_layer::sync_show_desktop_zorder(hwnd, keep, want_top, &mut c.show_desktop_lifted);
        }
    }

    if msg == WM_SYSCOMMAND {
        if (wparam & 0xFFF0) == SC_MINIMIZE {
            if let Ok(c) = core_ref.try_borrow() {
                if !c.quitting && c.config.keep_on_show_desktop && c.config.layer_mode != "normal" {
                    return 0;
                }
            }
        }
    }

    if msg == WM_ACTIVATE {
        if (wparam & 0xFFFF) == WA_INACTIVE {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                if c.peeking_topmost {
                    c.exit_temporary_peek();
                }
            }
        }
        return 0;
    }

    let (wake_msg, taskbar_msg) = core_ref
        .try_borrow()
        .map(|c| (c.wake_msg, c.taskbar_msg))
        .unwrap_or((0, 0));

    if wake_msg != 0 && msg == wake_msg {
        if let Ok(mut c) = core_ref.try_borrow_mut() {
            c.wake_count += 1;
            let no_activate = wparam == 1;
            if c.opts.verify_phase == "hold" && !c.opts.verify_out.is_empty() {
                let out = format!(
                    "{{\"ready\":true,\"wakeCount\":{},\"trayActive\":{},\"win32Topmost\":{}}}\n",
                    c.wake_count,
                    if c.tray_created { "true" } else { "false" },
                    if c.is_win32_topmost() { "true" } else { "false" }
                );
                write_atomic_utf8(std::path::Path::new(&c.opts.verify_out), &out, false);
                c.request_quit();
                return 0;
            }
            if !c.opts.start_hidden {
                c.show_surface(!no_activate);
            }
        }
        return 0;
    }

    if taskbar_msg != 0 && msg == taskbar_msg {
        if let Ok(mut c) = core_ref.try_borrow_mut() {
            c.create_tray();
            if c.visible && !c.opts.start_hidden {
                let want_tb = c.config.show_in_taskbar || c.config.layer_mode == "normal";
                let _ = desktop_layer::sync_taskbar_tab(hwnd, want_tb);
            }
        }
        return 0;
    }

    match msg {
        WM_SIZE => {
            if let Ok(c) = core_ref.try_borrow() {
                let mut rc = RECT::default();
                GetClientRect(hwnd, &mut rc);
                c.webview.resize(rc);
            }
            return 0;
        }
        WM_DISPLAYCHANGE | WM_SETTINGCHANGE | WM_DPICHANGED => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                c.apply_shell_layout(false);
            }
            return 0;
        }
        WM_HOTKEY => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                if wparam as i32 == HOTKEY_TOGGLE_ID {
                    c.handle_hotkey_toggle();
                } else if wparam as i32 == HOTKEY_CLICK_THROUGH_ID {
                    let next = !c.config.click_through;
                    c.set_click_through(next);
                }
            }
            return 0;
        }
        WM_APP_TRAY => {
            let ev = (lparam & 0xFFFF) as UINT;
            if matches!(ev, WM_LBUTTONUP | NIN_KEYSELECT) {
                if let Ok(mut c) = core_ref.try_borrow_mut() {
                    c.handle_tray_primary_click();
                }
            } else if matches!(ev, WM_RBUTTONUP | WM_CONTEXTMENU) {
                if let Ok(c) = core_ref.try_borrow() {
                    c.show_tray_menu();
                }
            }
            return 0;
        }
        WM_COMMAND => {
            let id = (wparam & 0xFFFF) as UINT;
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                c.handle_tray_command(id);
            }
            return 0;
        }
        WM_APP_HTTP_RESULT => {
            let res_ptr = lparam as *mut HttpFetchResult;
            if !res_ptr.is_null() {
                let res = Box::from_raw(res_ptr);
                if let Ok(c) = core_ref.try_borrow() {
                    c.webview.deliver_http_result(&res);
                }
            }
            return 0;
        }
        WM_INPUT => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                c.handle_raw_mouse_input(lparam);
            }
            return DefWindowProcW(hwnd, msg, wparam, lparam);
        }
        WM_APP_FG_CHANGED => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                let _ = c.enforce_passthrough_zorder();
            }
            return 0;
        }
        WM_TIMER => {
            if wparam == click_through::TIMER_CLICK_THROUGH_ID {
                if let Ok(mut c) = core_ref.try_borrow_mut() {
                    c.handle_click_through_timer();
                }
                return 0;
            }
            if wparam == TIMER_QUIT_ID {
                KillTimer(hwnd, TIMER_QUIT_ID);
                DestroyWindow(hwnd);
                return 0;
            }
            if wparam == TIMER_VERIFY_FINALIZE_ID {
                KillTimer(hwnd, TIMER_VERIFY_FINALIZE_ID);
                if let Ok(mut c) = core_ref.try_borrow_mut() {
                    crate::self_test::finalize_verify_report(&mut c);
                }
                return 0;
            }
        }
        WM_APP_QUIT => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                c.request_quit();
            }
            return 0;
        }
        WM_CLOSE => {
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                if !c.quitting && c.config.close_to_tray && c.tray_created {
                    c.hide_surface();
                    return 0;
                }
                c.request_quit();
            }
            return 0;
        }
        WM_QUERYENDSESSION => {
            if let Ok(c) = core_ref.try_borrow() {
                c.config.save(&c.paths);
                c.webview.request_flush_save();
            }
            return 1;
        }
        WM_ENDSESSION => {
            if wparam != 0 {
                if let Ok(mut c) = core_ref.try_borrow_mut() {
                    c.request_quit();
                }
            }
            return 0;
        }
        WM_DESTROY => {
            desktop_layer::detach_desktop_owner(hwnd);
            if let Ok(mut c) = core_ref.try_borrow_mut() {
                c.shutdown_click_through();
                c.remove_tray();
                c.webview.shutdown();
                if !c.app_icon.is_null() {
                    DestroyIcon(c.app_icon);
                    c.app_icon = ptr::null_mut();
                }
                if !c.small_icon.is_null() {
                    DestroyIcon(c.small_icon);
                    c.small_icon = ptr::null_mut();
                }
            }
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(Rc::from_raw(raw));
            PostQuitMessage(0);
            return 0;
        }
        _ => {}
    }

    DefWindowProcW(hwnd, msg, wparam, lparam)
}
