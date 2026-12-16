/* Ambient Board v4.2 — Desktop Icon Layer & Win+D Z-Order Helpers
 * Keeps the desktop surface anchored above Explorer's SHELLDLL_DefView without locking
 * to HWND_BOTTOM or forcing WS_EX_TOPMOST, and preserves visibility across Win+D Show Desktop.
 */
use crate::win32_ffi::*;
use std::ffi::c_void;
use std::ptr;

const MAX_Z_WALK: usize = 4096;

pub fn get_class_name(hwnd: HWND) -> String {
    if hwnd.is_null() {
        return String::new();
    }
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if n <= 0 {
        String::new()
    } else {
        String::from_utf16_lossy(&buf[..n as usize])
    }
}

pub fn is_window_topmost(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    unsafe { ((GetWindowLongW(hwnd, GWL_EXSTYLE) as DWORD) & WS_EX_TOPMOST) != 0 }
}

pub fn is_verified_desktop_host(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    unsafe {
        let root = {
            let r = GetAncestor(hwnd, GA_ROOT);
            if r.is_null() { hwnd } else { r }
        };
        let cls = get_class_name(root);
        if cls != "Progman" && cls != "WorkerW" {
            return false;
        }
        let shell = GetShellWindow();
        if !shell.is_null() {
            let mut shell_pid: DWORD = 0;
            let mut root_pid: DWORD = 0;
            GetWindowThreadProcessId(shell, &mut shell_pid);
            GetWindowThreadProcessId(root, &mut root_pid);
            if shell_pid != 0 && root_pid != 0 && shell_pid != root_pid {
                return false;
            }
        }
        true
    }
}

unsafe fn find_def_view_child(top: HWND) -> HWND {
    let def_cls = to_wide("SHELLDLL_DefView");
    let direct = FindWindowExW(top, ptr::null_mut(), def_cls.as_ptr(), ptr::null());
    if !direct.is_null() {
        return direct;
    }
    // Windows 11 24H2 / wallpaper-engine tolerance: check 1-level child WorkerW.
    let worker_cls = to_wide("WorkerW");
    let mut child = FindWindowExW(top, ptr::null_mut(), worker_cls.as_ptr(), ptr::null());
    while !child.is_null() {
        let nested = FindWindowExW(child, ptr::null_mut(), def_cls.as_ptr(), ptr::null());
        if !nested.is_null() {
            return nested;
        }
        child = FindWindowExW(top, child, worker_cls.as_ptr(), ptr::null());
    }
    ptr::null_mut()
}

unsafe extern "system" fn enum_desktop_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if is_verified_desktop_host(hwnd) {
        let def_view = find_def_view_child(hwnd);
        if !def_view.is_null() {
            *(lparam as *mut HWND) = def_view;
            return 0;
        }
    }
    1
}

pub fn find_verified_desktop_icon_view() -> HWND {
    let mut found: HWND = ptr::null_mut();
    unsafe {
        EnumWindows(enum_desktop_cb, &mut found as *mut HWND as LPARAM);
    }
    found
}

pub fn is_desktop_shell_window(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    let cls = get_class_name(hwnd);
    if cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" {
        return true;
    }
    if is_verified_desktop_host(hwnd) {
        return true;
    }
    unsafe {
        let root = GetAncestor(hwnd, GA_ROOT);
        if !root.is_null() {
            let rcls = get_class_name(root);
            if rcls == "Shell_TrayWnd" || rcls == "Shell_SecondaryTrayWnd" {
                return true;
            }
            if cls == "SHELLDLL_DefView" && is_verified_desktop_host(root) {
                return true;
            }
        }
    }
    false
}

pub fn attach_desktop_owner(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    let def_view = find_verified_desktop_icon_view();
    if def_view.is_null() {
        return false;
    }
    unsafe {
        let cur = GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT);
        if cur != def_view as isize {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, def_view as isize);
        }
        GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) == def_view as isize
    }
}

pub fn detach_desktop_owner(hwnd: HWND) {
    if hwnd.is_null() {
        return;
    }
    unsafe {
        if GetWindowLongPtrW(hwnd, GWLP_HWNDPARENT) != 0 {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
        }
    }
}

struct RankProbe {
    target: HWND,
    host: HWND,
    def_view: HWND,
    target_rank: Option<usize>,
    host_rank: Option<usize>,
    seen: usize,
}

unsafe extern "system" fn enum_rank_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let st = &mut *(lparam as *mut RankProbe);
    let idx = st.seen;
    st.seen += 1;
    if hwnd == st.target {
        st.target_rank = Some(idx);
    }
    if hwnd == st.host || hwnd == st.def_view {
        if st.host_rank.is_none() {
            st.host_rank = Some(idx);
        }
    }
    if (st.target_rank.is_some() && st.host_rank.is_some()) || st.seen >= MAX_Z_WALK {
        return 0;
    }
    1
}

pub fn is_above_desktop_shell(hwnd: HWND) -> bool {
    if hwnd.is_null() {
        return false;
    }
    let def_view = find_verified_desktop_icon_view();
    if def_view.is_null() {
        return true;
    }
    unsafe {
        let host = GetAncestor(def_view, GA_ROOT);
        if host.is_null() {
            return true;
        }
        let mut st = RankProbe {
            target: hwnd,
            host,
            def_view,
            target_rank: None,
            host_rank: None,
            seen: 0,
        };
        EnumWindows(enum_rank_cb, &mut st as *mut RankProbe as LPARAM);
        match (st.target_rank, st.host_rank) {
            (Some(t), Some(h)) => t < h,
            (_, None) => true,
            _ => false,
        }
    }
}

fn is_cloaked(hwnd: HWND) -> bool {
    let mut cloaked: DWORD = 0;
    unsafe {
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut c_void, 4) == S_OK
            && cloaked != 0
    }
}

pub(crate) fn is_significant_foreign_window(hwnd: HWND, self_hwnd: HWND, self_pid: DWORD) -> bool {
    if hwnd.is_null() || hwnd == self_hwnd {
        return false;
    }
    unsafe {
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 || is_cloaked(hwnd) {
            return false;
        }
        let style = GetWindowLongW(hwnd, GWL_STYLE) as DWORD;
        if (style & WS_MINIMIZE) != 0 {
            return false;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as DWORD;
        // Ignore click-through transparent overlays (e.g. GPU/game/HUD overlays).
        if (ex & WS_EX_TRANSPARENT) != 0 {
            return false;
        }
        if (ex & WS_EX_LAYERED) != 0 {
            let mut cr: DWORD = 0;
            let mut alpha: BYTE = 255;
            let mut lflags: DWORD = 0;
            if GetLayeredWindowAttributes(hwnd, &mut cr, &mut alpha, &mut lflags) != 0
                && (lflags & LWA_ALPHA) != 0
                && alpha <= 8
            {
                return false;
            }
        }
        if IsChild(self_hwnd, hwnd) != 0 || GetWindow(hwnd, GW_OWNER) == self_hwnd {
            return false;
        }
        let mut pid: DWORD = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 || pid == self_pid {
            return false;
        }
        if is_desktop_shell_window(hwnd) {
            return false;
        }
        let mut rc = RECT::default();
        if GetWindowRect(hwnd, &mut rc) == 0 {
            return false;
        }
        (rc.right - rc.left) >= 160 && (rc.bottom - rc.top) >= 100
    }
}

fn rects_intersect(a: RECT, b: RECT) -> bool {
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

pub fn is_covered_by_foreign_window(self_hwnd: HWND, include_topmost: bool) -> bool {
    if self_hwnd.is_null() {
        return false;
    }
    unsafe {
        let mut self_pid: DWORD = 0;
        GetWindowThreadProcessId(self_hwnd, &mut self_pid);
        let mut self_rc = RECT::default();
        if GetWindowRect(self_hwnd, &mut self_rc) == 0 {
            return false;
        }
        let fg = GetForegroundWindow();
        let mut cur = GetWindow(self_hwnd, GW_HWNDPREV);
        let mut steps = 0;
        while !cur.is_null() && steps < MAX_Z_WALK {
            if !include_topmost && is_window_topmost(cur) && cur != fg {
                cur = GetWindow(cur, GW_HWNDPREV);
                steps += 1;
                continue;
            }
            if is_significant_foreign_window(cur, self_hwnd, self_pid) {
                let mut rc = RECT::default();
                if GetWindowRect(cur, &mut rc) != 0 && rects_intersect(self_rc, rc) {
                    return true;
                }
            }
            cur = GetWindow(cur, GW_HWNDPREV);
            steps += 1;
        }
        false
    }
}

pub fn find_lowest_foreign_window(self_hwnd: HWND) -> HWND {
    if self_hwnd.is_null() {
        return HWND_TOP;
    }
    unsafe {
        let mut self_pid: DWORD = 0;
        GetWindowThreadProcessId(self_hwnd, &mut self_pid);
        let mut cur = GetWindow(self_hwnd, GW_HWNDFIRST);
        let mut lowest: HWND = ptr::null_mut();
        let mut steps = 0;
        while !cur.is_null() && steps < MAX_Z_WALK {
            if is_verified_desktop_host(cur) && !is_window_topmost(cur) {
                break;
            }
            if !is_window_topmost(cur) && is_significant_foreign_window(cur, self_hwnd, self_pid) {
                lowest = cur;
            }
            cur = GetWindow(cur, GW_HWNDNEXT);
            steps += 1;
        }
        if lowest.is_null() { HWND_TOP } else { lowest }
    }
}

pub fn guard_show_desktop_windowpos(wp: &mut WINDOWPOS, keep_visible: bool, is_normal_mode: bool, quitting: bool) -> bool {
    if !quitting && keep_visible && !is_normal_mode && (wp.flags & SWP_NOMOVE) == 0 && (wp.x <= -30000 || wp.y <= -30000) {
        wp.flags |= SWP_NOMOVE | SWP_NOSIZE;
        return true;
    }
    false
}

pub fn sync_show_desktop_zorder(
    self_hwnd: HWND,
    keep_visible: bool,
    want_user_topmost: bool,
    lifted: &mut bool,
) {
    if self_hwnd.is_null() {
        return;
    }
    unsafe {
        let def_view = find_verified_desktop_icon_view();
        let host = if def_view.is_null() { ptr::null_mut() } else { GetAncestor(def_view, GA_ROOT) };
        if !keep_visible || want_user_topmost || host.is_null() {
            if *lifted {
                *lifted = false;
                if !want_user_topmost && is_window_topmost(self_hwnd) {
                    SetWindowPos(
                        self_hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                    );
                }
            }
            return;
        }

        if is_window_topmost(host) {
            if IsWindowVisible(self_hwnd) == 0 {
                return;
            }
            let _ = attach_desktop_owner(self_hwnd);
            // Check if self_hwnd is already above the promoted desktop host.
            let mut cur = GetWindow(host, GW_HWNDPREV);
            let mut above = false;
            let mut steps = 0;
            while !cur.is_null() && steps < 64 {
                if cur == self_hwnd {
                    above = true;
                    break;
                }
                cur = GetWindow(cur, GW_HWNDPREV);
                steps += 1;
            }
            if !above {
                let prev = GetWindow(host, GW_HWNDPREV);
                let anchor = if prev.is_null() || prev == self_hwnd { HWND_TOPMOST } else { prev };
                SetWindowPos(
                    self_hwnd,
                    anchor,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
                if is_window_topmost(self_hwnd) {
                    *lifted = true;
                }
            }
        } else if *lifted {
            *lifted = false;
            if is_window_topmost(self_hwnd) {
                SetWindowPos(
                    self_hwnd,
                    HWND_NOTOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
            }
        }
    }
}

/// Sync taskbar button visibility directly via Windows Shell ITaskbarList COM
/// without ever hiding the window (avoiding focus loss or Z-order drop).
pub fn sync_taskbar_tab(hwnd: HWND, show: bool) -> bool {
    if hwnd.is_null() {
        return false;
    }
    unsafe {
        let mut raw: *mut c_void = ptr::null_mut();
        let hr = CoCreateInstance(
            &CLSID_TASKBAR_LIST,
            ptr::null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_ITASKBAR_LIST,
            &mut raw,
        );
        if hr < 0 || raw.is_null() {
            return false;
        }
        let vt = *(raw as *const *const *const c_void);
        let release: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vt.add(2));
        let hr_init: unsafe extern "system" fn(*mut c_void) -> HRESULT = std::mem::transmute(*vt.add(3));
        let ok = if hr_init(raw) >= 0 {
            let slot = if show { 4 } else { 5 };
            let op: unsafe extern "system" fn(*mut c_void, HWND) -> HRESULT = std::mem::transmute(*vt.add(slot));
            op(raw, hwnd) >= 0
        } else {
            false
        };
        let _ = release(raw);
        ok
    }
}

/// Clamp work area so the desktop board never covers the Windows system taskbar
/// and never triggers Win32 borderless-fullscreen auto-hide taskbar suppression.
pub fn clamp_workarea_excluding_taskbar(mon_rc: RECT, work_rc: RECT) -> RECT {
    let mut rc = RECT {
        left: work_rc.left.max(mon_rc.left),
        top: work_rc.top.max(mon_rc.top),
        right: work_rc.right.min(mon_rc.right),
        bottom: work_rc.bottom.min(mon_rc.bottom),
    };
    if rc.right <= rc.left || rc.bottom <= rc.top {
        rc = mon_rc;
    }
    let mon_w = (mon_rc.right - mon_rc.left).max(1);
    let mon_h = (mon_rc.bottom - mon_rc.top).max(1);
    unsafe {
        let tray = FindWindowW(to_wide("Shell_TrayWnd").as_ptr(), ptr::null());
        if !tray.is_null() && IsWindowVisible(tray) != 0 && !is_cloaked(tray) {
            let mut tb = RECT::default();
            if GetWindowRect(tray, &mut tb) != 0 && rects_intersect(rc, tb) {
                let tb_w = tb.right - tb.left;
                let tb_h = tb.bottom - tb.top;
                if tb_w > 0 && tb_h > 0 {
                    if tb_w >= tb_h && tb_h < mon_h / 2 {
                        if tb.top >= (mon_rc.top + mon_rc.bottom) / 2 {
                            rc.bottom = rc.bottom.min(tb.top);
                        } else if tb.bottom <= (mon_rc.top + mon_rc.bottom) / 2 {
                            rc.top = rc.top.max(tb.bottom);
                        }
                    } else if tb_h > tb_w && tb_w < mon_w / 2 {
                        if tb.right <= (mon_rc.left + mon_rc.right) / 2 {
                            rc.left = rc.left.max(tb.right);
                        } else if tb.left >= (mon_rc.left + mon_rc.right) / 2 {
                            rc.right = rc.right.min(tb.left);
                        }
                    }
                }
            }
        }
    }
    // Auto-hide taskbar guard: never match exact rcMonitor so DWM will not suppress taskbar reveal.
    if rc.left <= mon_rc.left
        && rc.top <= mon_rc.top
        && rc.right >= mon_rc.right
        && rc.bottom >= mon_rc.bottom
    {
        rc.bottom = (mon_rc.bottom - 1).max(rc.top + 320);
    }
    rc
}

pub fn point_in_rect(rc: RECT, pt: POINT) -> bool {
    pt.x >= rc.left && pt.x < rc.right && pt.y >= rc.top && pt.y < rc.bottom
}

pub fn get_visible_frame_rect(hwnd: HWND) -> Option<RECT> {
    if hwnd.is_null() {
        return None;
    }
    unsafe {
        let mut rc = RECT::default();
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS,
            &mut rc as *mut _ as *mut c_void,
            std::mem::size_of::<RECT>() as DWORD,
        );
        if hr != S_OK || rc.right <= rc.left || rc.bottom <= rc.top {
            if GetWindowRect(hwnd, &mut rc) == 0 || rc.right <= rc.left || rc.bottom <= rc.top {
                return None;
            }
        }
        Some(rc)
    }
}

pub fn is_hwnd_above(upper: HWND, lower: HWND) -> bool {
    if upper.is_null() || lower.is_null() || upper == lower {
        return false;
    }
    unsafe {
        let mut cur = GetWindow(upper, GW_HWNDNEXT);
        let mut steps = 0;
        while !cur.is_null() && steps < MAX_Z_WALK {
            if cur == lower {
                return true;
            }
            cur = GetWindow(cur, GW_HWNDNEXT);
            steps += 1;
        }
    }
    false
}
