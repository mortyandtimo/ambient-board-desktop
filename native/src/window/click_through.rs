/* Ambient Board v4.7 — Selective Click-Through & Layer-Preserving Pass-Through Z-Order
 * 1. Keeps Settings / Shortcuts / CardSettings / Studio / Dialogs / Menus & native <select> popups
 *    interactive even when click-through is enabled (only sets WS_EX_TRANSPARENT outside those rects).
 * 2. When a mouse click passes through our surface onto a foreign window that was BEHIND our surface,
 *    preserves our Z-order layer above that background window (with SWP_NOACTIVATE, never forcing
 *    WS_EX_TOPMOST) while letting newly focused apps (new windows, Taskbar, Alt+Tab, or apps already
 *    above us) naturally move above and cover our surface.
 */
use crate::win32_ffi::*;
use crate::window::config::parse_hotkey;
use crate::window::{desktop_layer, AppCore, HOTKEY_CLICK_THROUGH_ID, HOTKEY_TOGGLE_ID};
use std::ffi::c_void;
use std::ptr;
use std::sync::atomic::{AtomicIsize, Ordering};

pub const TIMER_CLICK_THROUGH_ID: usize = 903;
const MAX_Z_WALK: usize = 4096;

static ACTIVE_MAIN_HWND: AtomicIsize = AtomicIsize::new(0);

unsafe extern "system" fn fg_win_event_proc(
    _hook: HWINEVENTHOOK,
    event: DWORD,
    hwnd: HWND,
    _id_object: i32,
    _id_child: i32,
    _event_thread: DWORD,
    _event_time: DWORD,
) {
    if event == EVENT_SYSTEM_FOREGROUND {
        let main = ACTIVE_MAIN_HWND.load(Ordering::Relaxed);
        if main != 0 {
            let _ = PostMessageW(main as HWND, WM_APP_FG_CHANGED, hwnd as WPARAM, 0);
        }
    }
}

pub struct ClickThroughState {
    pub ui_rects_css: Vec<[f64; 4]>,
    pub viewport_css_w: f64,
    pub viewport_css_h: f64,
    pub pointer_captured: bool,
    pub timer_active: bool,
    pub raw_mouse_registered: bool,
    pub fg_hook: HWINEVENTHOOK,
    pub steady_above: Vec<isize>,
    pub steady_below: Vec<isize>,
    pub passthrough_button_mask: u32,
    pub passthrough_until_ms: u64,
    pub passthrough_below_set: Vec<isize>,
}

impl Default for ClickThroughState {
    fn default() -> Self {
        Self {
            ui_rects_css: Vec::new(),
            viewport_css_w: 0.0,
            viewport_css_h: 0.0,
            pointer_captured: false,
            timer_active: false,
            raw_mouse_registered: false,
            fg_hook: ptr::null_mut(),
            steady_above: Vec::new(),
            steady_below: Vec::new(),
            passthrough_button_mask: 0,
            passthrough_until_ms: 0,
            passthrough_below_set: Vec::new(),
        }
    }
}

fn is_point_on_system_taskbar(pt: POINT) -> bool {
    unsafe {
        for cls in ["Shell_TrayWnd", "Shell_SecondaryTrayWnd"] {
            let h = FindWindowW(to_wide(cls).as_ptr(), ptr::null());
            if !h.is_null() && IsWindowVisible(h) != 0 {
                let mut cloaked: DWORD = 0;
                let ok_vis = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut c_void, 4) != S_OK
                    || cloaked == 0;
                if ok_vis {
                    let mut rc = RECT::default();
                    if GetWindowRect(h, &mut rc) != 0 && desktop_layer::point_in_rect(rc, pt) {
                        return true;
                    }
                }
            }
        }
    }
    false
}

fn is_point_in_webview_popup(self_hwnd: HWND, screen_pt: POINT) -> bool {
    if self_hwnd.is_null() {
        return false;
    }
    unsafe {
        let mut self_rc = RECT::default();
        if GetWindowRect(self_hwnd, &mut self_rc) == 0 {
            return false;
        }
        let self_w = (self_rc.right - self_rc.left).max(1);
        let self_h = (self_rc.bottom - self_rc.top).max(1);
        let mut cur = GetWindow(self_hwnd, GW_HWNDFIRST);
        let mut steps = 0;
        while !cur.is_null() && steps < 128 {
            if cur != self_hwnd && IsWindowVisible(cur) != 0 && GetParent(cur).is_null() {
                let style = GetWindowLongW(cur, GWL_STYLE) as DWORD;
                if (style & WS_POPUP) != 0 {
                    let cls = desktop_layer::get_class_name(cur);
                    if cls.starts_with("Chrome_WidgetWin_") {
                        let mut rc = RECT::default();
                        if GetWindowRect(cur, &mut rc) != 0 {
                            let w = rc.right - rc.left;
                            let h = rc.bottom - rc.top;
                            if w > 0 && h > 0 && (w < self_w || h < self_h) && desktop_layer::point_in_rect(rc, screen_pt) {
                                return true;
                            }
                        }
                    }
                }
            }
            cur = GetWindow(cur, GW_HWNDNEXT);
            steps += 1;
        }
    }
    false
}

impl AppCore {
    pub fn register_global_hotkey(&mut self) -> bool {
        if self.hwnd.is_null() {
            return false;
        }
        unsafe {
            let _ = UnregisterHotKey(self.hwnd, HOTKEY_TOGGLE_ID);
            let _ = UnregisterHotKey(self.hwnd, HOTKEY_CLICK_THROUGH_ID);
        }
        self.hotkey_registered = false;
        self.click_through_hotkey_registered = false;
        if !self.opts.verify_phase.is_empty() {
            return false;
        }
        let main_ok = if let Some((mods, vk)) = parse_hotkey(&self.config.hotkey) {
            let ok = unsafe { RegisterHotKey(self.hwnd, HOTKEY_TOGGLE_ID, mods, vk) != 0 };
            self.hotkey_registered = ok;
            ok
        } else {
            true
        };
        if let Some((mods, vk)) = parse_hotkey(&self.config.click_through_hotkey) {
            self.click_through_hotkey_registered =
                unsafe { RegisterHotKey(self.hwnd, HOTKEY_CLICK_THROUGH_ID, mods, vk) != 0 };
        }
        main_ok
    }

    pub fn set_interactive_rects(&mut self, vw: f64, vh: f64, captured: bool, rects: Vec<[f64; 4]>) {
        self.click_through_state.viewport_css_w = vw;
        self.click_through_state.viewport_css_h = vh;
        self.click_through_state.pointer_captured = captured;
        self.click_through_state.ui_rects_css = rects;
        if self.config.click_through {
            self.sync_click_through_hit_test();
        }
    }

    pub fn is_screen_point_in_interactive_ui(&self, screen_pt: POINT) -> bool {
        if self.click_through_state.pointer_captured {
            return true;
        }
        if self.hwnd.is_null() {
            return false;
        }
        if !self.click_through_state.ui_rects_css.is_empty() {
            unsafe {
                let mut crc = RECT::default();
                if GetClientRect(self.hwnd, &mut crc) != 0 {
                    let mut cpt = screen_pt;
                    if ScreenToClient(self.hwnd, &mut cpt) != 0 {
                        let cw = (crc.right - crc.left).max(1) as f64;
                        let ch = (crc.bottom - crc.top).max(1) as f64;
                        let vw = self.click_through_state.viewport_css_w;
                        let vh = self.click_through_state.viewport_css_h;
                        let sx = if vw > 1.0 { cw / vw } else { 1.0 };
                        let sy = if vh > 1.0 { ch / vh } else { 1.0 };
                        for r in &self.click_through_state.ui_rects_css {
                            let pl = (r[0] * sx).floor() as i32 - 2;
                            let pt = (r[1] * sy).floor() as i32 - 2;
                            let pr = (r[2] * sx).ceil() as i32 + 2;
                            let pb = (r[3] * sy).ceil() as i32 + 2;
                            if cpt.x >= pl && cpt.x <= pr && cpt.y >= pt && cpt.y <= pb {
                                return true;
                            }
                        }
                    }
                }
            }
            if is_point_in_webview_popup(self.hwnd, screen_pt) {
                return true;
            }
        }
        false
    }

    pub fn should_enable_win32_passthrough_at(&self, screen_pt: POINT) -> bool {
        self.config.click_through && !self.is_screen_point_in_interactive_ui(screen_pt)
    }

    pub fn should_enable_win32_passthrough(&self) -> bool {
        if !self.config.click_through {
            return false;
        }
        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) } == 0 {
            return !self.click_through_state.pointer_captured;
        }
        self.should_enable_win32_passthrough_at(pt)
    }

    pub fn apply_passthrough_exstyle(&self, pass_through: bool) {
        if self.hwnd.is_null() {
            return;
        }
        unsafe {
            let ex = GetWindowLongW(self.hwnd, GWL_EXSTYLE) as DWORD;
            let cur = (ex & WS_EX_TRANSPARENT) != 0;
            if cur == pass_through {
                return;
            }
            let next = if pass_through { ex | WS_EX_TRANSPARENT } else { ex & !WS_EX_TRANSPARENT };
            SetWindowLongW(self.hwnd, GWL_EXSTYLE, next as i32);
            SetWindowPos(
                self.hwnd,
                ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_FRAMECHANGED,
            );
        }
    }

    pub fn sync_click_through_hit_test_at(&self, screen_pt: POINT) {
        self.apply_passthrough_exstyle(self.should_enable_win32_passthrough_at(screen_pt));
    }

    pub fn sync_click_through_hit_test(&self) {
        self.apply_passthrough_exstyle(self.should_enable_win32_passthrough());
    }

    pub fn refresh_steady_z_snapshot(&mut self) {
        self.click_through_state.steady_above.clear();
        self.click_through_state.steady_below.clear();
        if self.hwnd.is_null() {
            return;
        }
        unsafe {
            let mut self_pid: DWORD = 0;
            GetWindowThreadProcessId(self.hwnd, &mut self_pid);
            let mut cur = GetWindow(self.hwnd, GW_HWNDFIRST);
            let mut seen_self = false;
            let mut steps = 0;
            while !cur.is_null() && steps < MAX_Z_WALK {
                if cur == self.hwnd {
                    seen_self = true;
                } else {
                    if seen_self && desktop_layer::is_verified_desktop_host(cur) && !desktop_layer::is_window_topmost(cur) {
                        break;
                    }
                    if desktop_layer::is_significant_foreign_window(cur, self.hwnd, self_pid) {
                        if !seen_self {
                            self.click_through_state.steady_above.push(cur as isize);
                        } else {
                            self.click_through_state.steady_below.push(cur as isize);
                        }
                    }
                }
                cur = GetWindow(cur, GW_HWNDNEXT);
                steps += 1;
            }
        }
    }

    pub fn is_passthrough_guard_active(&self, now_ms: u64) -> bool {
        self.click_through_state.passthrough_button_mask != 0
            || (self.click_through_state.passthrough_until_ms != 0
                && now_ms <= self.click_through_state.passthrough_until_ms)
    }

    pub fn disarm_passthrough_guard(&mut self) {
        self.click_through_state.passthrough_button_mask = 0;
        self.click_through_state.passthrough_until_ms = 0;
        self.click_through_state.passthrough_below_set.clear();
    }

    pub fn is_passthrough_click_point(&self, screen_pt: POINT) -> bool {
        if self.hwnd.is_null()
            || !self.visible
            || !self.config.click_through
            || self.want_topmost()
            || self.config.layer_mode == "desktop_pinned"
        {
            return false;
        }
        let mut self_rc = RECT::default();
        if unsafe { GetWindowRect(self.hwnd, &mut self_rc) } == 0 || !desktop_layer::point_in_rect(self_rc, screen_pt) {
            return false;
        }
        if self.is_screen_point_in_interactive_ui(screen_pt) || is_point_on_system_taskbar(screen_pt) {
            return false;
        }
        for &raw_h in &self.click_through_state.steady_above {
            let h = raw_h as HWND;
            if !h.is_null() && unsafe { IsWindow(h) != 0 && IsWindowVisible(h) != 0 && IsIconic(h) == 0 } {
                if let Some(rc) = desktop_layer::get_visible_frame_rect(h) {
                    if desktop_layer::point_in_rect(rc, screen_pt) {
                        return false;
                    }
                }
            }
        }
        true
    }

    pub fn arm_passthrough_at(&mut self, screen_pt: POINT, down_mask: u32, now_ms: u64) -> bool {
        if self.is_passthrough_click_point(screen_pt) {
            if !self.is_passthrough_guard_active(now_ms) || self.click_through_state.passthrough_below_set.is_empty() {
                self.click_through_state.passthrough_below_set = self.click_through_state.steady_below.clone();
            }
            self.click_through_state.passthrough_button_mask |= down_mask;
            self.click_through_state.passthrough_until_ms = now_ms + 450;
            true
        } else {
            self.disarm_passthrough_guard();
            false
        }
    }

    pub fn enforce_passthrough_zorder(&mut self) -> bool {
        if self.hwnd.is_null()
            || !self.visible
            || !self.config.click_through
            || self.want_topmost()
            || self.config.layer_mode == "desktop_pinned"
        {
            return false;
        }
        let now = unsafe { GetTickCount64() };
        if !self.is_passthrough_guard_active(now) || self.click_through_state.passthrough_below_set.is_empty() {
            self.refresh_steady_z_snapshot();
            return false;
        }

        let mut above_now: Vec<HWND> = Vec::new();
        unsafe {
            let mut self_pid: DWORD = 0;
            GetWindowThreadProcessId(self.hwnd, &mut self_pid);
            let mut cur = GetWindow(self.hwnd, GW_HWNDFIRST);
            let mut steps = 0;
            while !cur.is_null() && steps < MAX_Z_WALK {
                if cur == self.hwnd {
                    break;
                }
                if !desktop_layer::is_window_topmost(cur)
                    && desktop_layer::is_significant_foreign_window(cur, self.hwnd, self_pid)
                {
                    above_now.push(cur);
                }
                cur = GetWindow(cur, GW_HWNDNEXT);
                steps += 1;
            }
        }

        for &w in &above_now {
            let raw = w as isize;
            if !self.click_through_state.passthrough_below_set.contains(&raw)
                && !self.click_through_state.steady_above.contains(&raw)
            {
                self.click_through_state.steady_above.push(raw);
            }
        }

        let Some(first_jumped) = above_now
            .iter()
            .position(|&w| self.click_through_state.passthrough_below_set.contains(&(w as isize)))
        else {
            return false;
        };

        unsafe {
            desktop_layer::detach_desktop_owner(self.hwnd);
            let swp = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
            if first_jumped > 0 {
                let anchor = above_now[first_jumped - 1];
                SetWindowPos(self.hwnd, anchor, 0, 0, 0, 0, swp);
            } else {
                SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, swp);
                SetWindowPos(self.hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, swp);
            }
            if !self.quitting && self.config.keep_on_show_desktop && self.config.layer_mode != "normal" {
                let _ = desktop_layer::attach_desktop_owner(self.hwnd);
            }
        }
        true
    }

    pub fn handle_raw_mouse_input(&mut self, lparam: LPARAM) {
        if !self.config.click_through || !self.visible {
            return;
        }
        let mut raw: RAWINPUTMOUSE = unsafe { std::mem::zeroed() };
        let mut size = std::mem::size_of::<RAWINPUTMOUSE>() as UINT;
        let hdr_size = std::mem::size_of::<RAWINPUTHEADER>() as UINT;
        let got = unsafe {
            GetRawInputData(
                lparam as HRAWINPUT,
                RID_INPUT,
                &mut raw as *mut _ as *mut c_void,
                &mut size,
                hdr_size,
            )
        };
        if got == u32::MAX || raw.header.dwType != RIM_TYPEMOUSE {
            return;
        }
        let mut pt = POINT::default();
        if unsafe { GetCursorPos(&mut pt) } == 0 {
            return;
        }
        self.sync_click_through_hit_test_at(pt);

        let f = raw.mouse.usButtonFlags;
        let mut down_mask = 0u32;
        if (f & RI_MOUSE_LEFT_BUTTON_DOWN) != 0 { down_mask |= 1; }
        if (f & RI_MOUSE_RIGHT_BUTTON_DOWN) != 0 { down_mask |= 2; }
        if (f & RI_MOUSE_MIDDLE_BUTTON_DOWN) != 0 { down_mask |= 4; }
        if (f & RI_MOUSE_BUTTON_4_DOWN) != 0 { down_mask |= 8; }
        if (f & RI_MOUSE_BUTTON_5_DOWN) != 0 { down_mask |= 16; }

        let mut up_mask = 0u32;
        if (f & RI_MOUSE_LEFT_BUTTON_UP) != 0 { up_mask |= 1; }
        if (f & RI_MOUSE_RIGHT_BUTTON_UP) != 0 { up_mask |= 2; }
        if (f & RI_MOUSE_MIDDLE_BUTTON_UP) != 0 { up_mask |= 4; }
        if (f & RI_MOUSE_BUTTON_4_UP) != 0 { up_mask |= 8; }
        if (f & RI_MOUSE_BUTTON_5_UP) != 0 { up_mask |= 16; }

        let now = unsafe { GetTickCount64() };
        if down_mask != 0 && self.arm_passthrough_at(pt, down_mask, now) {
            let _ = self.enforce_passthrough_zorder();
        }
        if up_mask != 0 {
            let was_active = self.is_passthrough_guard_active(now);
            self.click_through_state.passthrough_button_mask &= !up_mask;
            if was_active && !self.click_through_state.passthrough_below_set.is_empty() {
                self.click_through_state.passthrough_until_ms =
                    self.click_through_state.passthrough_until_ms.max(now + 280);
                let _ = self.enforce_passthrough_zorder();
            }
        }
    }

    pub fn handle_click_through_timer(&mut self) {
        if !self.config.click_through || !self.visible {
            self.shutdown_click_through();
            return;
        }
        self.sync_click_through_hit_test();
        if self.click_through_state.passthrough_button_mask != 0 {
            let any_down = unsafe {
                ((GetAsyncKeyState(VK_LBUTTON) as u16) & 0x8000) != 0
                    || ((GetAsyncKeyState(VK_RBUTTON) as u16) & 0x8000) != 0
                    || ((GetAsyncKeyState(VK_MBUTTON) as u16) & 0x8000) != 0
                    || ((GetAsyncKeyState(VK_XBUTTON1) as u16) & 0x8000) != 0
                    || ((GetAsyncKeyState(VK_XBUTTON2) as u16) & 0x8000) != 0
            };
            if !any_down {
                self.click_through_state.passthrough_button_mask = 0;
            }
        }
        let now = unsafe { GetTickCount64() };
        if self.is_passthrough_guard_active(now) {
            let _ = self.enforce_passthrough_zorder();
        } else {
            self.refresh_steady_z_snapshot();
        }
    }

    pub fn sync_click_through_runtime(&mut self) {
        let want_active = !self.quitting
            && !self.hwnd.is_null()
            && self.visible
            && self.config.click_through
            && !self.opts.start_hidden;
        if !want_active {
            self.shutdown_click_through();
            return;
        }
        unsafe {
            if !self.click_through_state.timer_active {
                SetTimer(self.hwnd, TIMER_CLICK_THROUGH_ID, 16, ptr::null_mut());
                self.click_through_state.timer_active = true;
            }
            if !self.click_through_state.raw_mouse_registered {
                let rid = RAWINPUTDEVICE {
                    usUsagePage: 0x01,
                    usUsage: 0x02,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: self.hwnd,
                };
                if RegisterRawInputDevices(&rid, 1, std::mem::size_of::<RAWINPUTDEVICE>() as UINT) != 0 {
                    self.click_through_state.raw_mouse_registered = true;
                }
            }
            if self.click_through_state.fg_hook.is_null() {
                ACTIVE_MAIN_HWND.store(self.hwnd as isize, Ordering::Relaxed);
                self.click_through_state.fg_hook = SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    ptr::null_mut(),
                    Some(fg_win_event_proc),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
                );
            }
        }
        let now = unsafe { GetTickCount64() };
        if !self.is_passthrough_guard_active(now) {
            self.refresh_steady_z_snapshot();
        }
        self.sync_click_through_hit_test();
    }

    pub fn shutdown_click_through(&mut self) {
        if self.click_through_state.timer_active && !self.hwnd.is_null() {
            unsafe { KillTimer(self.hwnd, TIMER_CLICK_THROUGH_ID); }
            self.click_through_state.timer_active = false;
        }
        if self.click_through_state.raw_mouse_registered {
            let rid = RAWINPUTDEVICE {
                usUsagePage: 0x01,
                usUsage: 0x02,
                dwFlags: RIDEV_REMOVE,
                hwndTarget: ptr::null_mut(),
            };
            unsafe {
                let _ = RegisterRawInputDevices(&rid, 1, std::mem::size_of::<RAWINPUTDEVICE>() as UINT);
            }
            self.click_through_state.raw_mouse_registered = false;
        }
        if !self.click_through_state.fg_hook.is_null() {
            unsafe {
                let _ = UnhookWinEvent(self.click_through_state.fg_hook);
            }
            self.click_through_state.fg_hook = ptr::null_mut();
        }
        ACTIVE_MAIN_HWND.store(0, Ordering::Relaxed);
        self.disarm_passthrough_guard();
    }
}
