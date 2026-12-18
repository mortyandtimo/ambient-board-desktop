use crate::window::AppCore;
use crate::feed_http::is_safe_http_url;
use crate::paths_storage::write_atomic_utf8;
use crate::win32_ffi::*;
use std::path::Path;
use std::ptr;

unsafe extern "system" fn verify_helper_wnd_proc(hwnd: HWND, msg: UINT, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_APP_HELPER_RAISE => {
            let swp = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_NOOWNERZORDER;
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, swp);
            SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, swp);
            return 0;
        }
        WM_APP_HELPER_HIDE => {
            ShowWindow(hwnd, SW_HIDE);
            return 0;
        }
        WM_TIMER => {
            if wparam == 1 {
                KillTimer(hwnd, 1);
                DestroyWindow(hwnd);
                return 0;
            }
        }
        WM_CLOSE => {
            DestroyWindow(hwnd);
            return 0;
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            return 0;
        }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, wparam, lparam)
}

pub fn run_verify_helper_window(out_path: &str) {
    let cls = to_wide("AmbientVerifyHelperWin");
    let title = to_wide("AmbientVerifyHelper");
    unsafe {
        let h_inst = GetModuleHandleW(ptr::null());
        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as UINT,
            style: 0,
            lpfnWndProc: Some(verify_helper_wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: h_inst,
            hIcon: ptr::null_mut(),
            hCursor: LoadCursorW(ptr::null_mut(), IDC_ARROW),
            hbrBackground: GetStockObject(BLACK_BRUSH),
            lpszMenuName: ptr::null(),
            lpszClassName: cls.as_ptr(),
            hIconSm: ptr::null_mut(),
        };
        RegisterClassExW(&wc);
        let hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            cls.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            140,
            140,
            220,
            150,
            ptr::null_mut(),
            ptr::null_mut(),
            h_inst,
            ptr::null_mut(),
        );
        if hwnd.is_null() {
            return;
        }
        SetLayeredWindowAttributes(hwnd, 0, 12, LWA_ALPHA);
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        SetTimer(hwnd, 1, 15000, ptr::null_mut());
        let info = format!("{{\"hwnd\":{},\"pid\":{}}}\n", hwnd as usize, std::process::id());
        write_atomic_utf8(Path::new(out_path), &info, false);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

pub fn verify_script_for_phase(phase: &str) -> String {
    match phase {
        "panels" => r#"(function(){
  const ids = ["https://example.org/", "https://example.com/"].map(url => {
    const id = AmbientShell.addPluginCard("web-panels:panel");
    Desk.api.update(id, { state: { url } });
    return id;
  });
  return { phase: "panels", ok: ids.every(Boolean) && document.querySelectorAll(".ap-view").length === 2 };
})()"#.to_string(),
        "phase1" => r##"(function(){
  const res = { phase: "phase1", ok: false, errors: [] };
  try {
    const H = window.AmbientBoardHost;
    const S = window.AmbientShell;
    const SDK = window.AmbientSDK && window.AmbientSDK.v1;
    res.hasHost = !!H;
    res.hasShell = !!S;
    res.hasSdk = !!SDK;
    res.vaultHidden = typeof window.__claimAmbientDesktopVault === "undefined";
    res.rawWebViewHidden = !(window.chrome && window.chrome.webview);
    res.noHeaderBar = !document.querySelector("header");
    res.rootTransparent = getComputedStyle(document.documentElement).backgroundColor === "rgba(0, 0, 0, 0)";
    res.pluginCount = S.listPlugins().length;
    res.widgetPkgCount = SDK ? SDK.listPackages().length : 0;
    res.settingsProvider = window.SettingsPanel && window.SettingsPanel.activeProviderId ? window.SettingsPanel.activeProviderId() : null;

    // Verify default bundled clock uses SDK v1 native skin and second instance uses matrix skin simultaneously
    const clk0 = H.get("home-clock");
    res.clockIsPackage = !!(clk0 && clk0.packageId === "clock" && clk0.skin === "native");
    const clk2Id = SDK.addWidgetInstance("clock", {
      id: "clock-matrix-verify",
      title: "点阵时钟",
      skin: "matrix",
      config: { format24: false, showSeconds: true, dotColor: "#38bdf8" }
    });
    res.dualClockRendered = !!clk2Id
      && !!document.querySelector('[data-surface-id="home-clock"] .clk-native')
      && !!document.querySelector('[data-surface-id="clock-matrix-verify"] .clk-matrix');

    // Test style:global plugin override -> instant CSS rollback on scope revoke
    S.setPluginGrants("theme-frosted-acrylic", true, ["style:theme", "style:global", "shell:menu"]);
    res.acrylicApplied = document.querySelectorAll('style[data-plugin-id="theme-frosted-acrylic"]').length > 0;
    S.setPluginGrants("theme-frosted-acrylic", true, ["style:theme"]);
    res.acrylicRevoked = document.querySelectorAll('style[data-plugin-id="theme-frosted-acrylic"]').length === 0;
    S.setPluginGrants("theme-frosted-acrylic", true, ["style:theme", "style:global", "shell:menu"]);

    // Test custom DOM card plugin persistence
    const boxId = H.create({
      id: "plug-box-verify",
      title: "桌面收纳格",
      pluginCard: "desk-organizer-box:organizer",
      w: 310,
      h: 220,
      pinned: true,
      state: { label: "常用工具", view: "grid", items: [{ name: "Rust 文档", url: "https://doc.rust-lang.org" }] }
    });
    res.pluginCardAdded = !!H.get(boxId) && !!document.querySelector('[data-surface-id="plug-box-verify"] .org-box');

    // P0 regression check on packaged home-note: move clock -> write note -> undo -> redo -> persist separated data
    const clk = window.Desk.surfaces.get("home-clock");
    const clkOrigX = clk.x;
    const beforeMove = window.BoardHistory.capture();
    clk.x = clkOrigX - 120;
    window.Desk.paint(clk);
    window.Desk.manual();
    window.BoardHistory.commit(beforeMove, "移动组件");

    const noteEl = document.querySelector('[data-surface-id="home-note"] textarea');
    noteEl.value = "写入新的便签";
    noteEl.dispatchEvent(new Event("input", { bubbles: true }));

    window.BoardHistory.undo();
    const afterUndoClockOk = Math.abs(window.Desk.surfaces.get("home-clock").x - clkOrigX) < 0.5;
    const afterUndoNoteOk = document.querySelector('[data-surface-id="home-note"] textarea').value === "写入新的便签"
      && H.get("home-note").state.value === "写入新的便签"
      && SDK.getInstanceData("home-note").value === "写入新的便签";

    window.BoardHistory.redo();
    const afterRedoClockOk = Math.abs(window.Desk.surfaces.get("home-clock").x - (clkOrigX - 120)) < 0.5;
    const afterRedoNoteOk = document.querySelector('[data-surface-id="home-note"] textarea').value === "写入新的便签"
      && H.get("home-note").state.value === "写入新的便签"
      && SDK.getInstanceData("home-note").value === "写入新的便签";
    res.p0UndoNotePreserved = afterUndoClockOk && afterUndoNoteOk && afterRedoClockOk && afterRedoNoteOk;

    // Kick off async user-widget clone save (verified on disk in finalize_verify_report & phase2 restart)
    const cloneSpec = SDK.buildCloneSpec("clock", "my-clock-verify");
    cloneSpec.name = "我的点阵钟";
    SDK.saveUserWidget(cloneSpec);

    window.Desk.setShellConfig({ opacity: 55, layerMode: "dynamic", keepOnShowDesktop: true, coverage: "workarea" });

    // Open Settings and sync interactive rects to verify live WebView -> Rust hit-test IPC
    if (window.SettingsPanel) window.SettingsPanel.open("window");
    const hitPayload = window.WindowStack && window.WindowStack.syncInteractiveRectsNow
      ? window.WindowStack.syncInteractiveRectsNow()
      : { rects: [] };
    res.settingsRectSynced = Array.isArray(hitPayload.rects) && hitPayload.rects.length >= 1;
    res.versionOk = !!(window.Desk && window.Desk.appInfo && window.Desk.appInfo.version === "0.1.0");

    window.dispatchEvent(new Event("pagehide"));
    res.ok = res.hasHost && res.hasShell && res.hasSdk && res.vaultHidden && res.rawWebViewHidden &&
             res.noHeaderBar && res.rootTransparent && res.pluginCount >= 5 && res.widgetPkgCount >= 3 &&
             res.settingsProvider === "system-settings" && res.settingsRectSynced && res.versionOk &&
             res.clockIsPackage && res.dualClockRendered &&
             res.acrylicApplied && res.acrylicRevoked && res.pluginCardAdded &&
             res.p0UndoNotePreserved;
  } catch (e) {
    res.errors.push(String(e));
  }
  return res;
})()"##
            .to_string(),
        "phase2" => r#"(function(){
  const res = { phase: "phase2", ok: false, errors: [] };
  try {
    const H = window.AmbientBoardHost;
    const S = window.AmbientShell;
    const SDK = window.AmbientSDK && window.AmbientSDK.v1;
    const note = H.get("home-note");
    const clk2 = H.get("clock-matrix-verify");
    const uw = SDK ? SDK.getPackage("my-clock-verify") : null;
    const box = H.get("plug-box-verify");
    const cfg = window.Desk.shellConfig();
    res.noteRestored = !!(note && note.packageId === "note" && note.state && note.state.value === "写入新的便签"
      && SDK && SDK.getInstanceData("home-note").value === "写入新的便签");
    res.dualClockRestored = !!(clk2 && clk2.packageId === "clock" && clk2.skin === "matrix"
      && document.querySelector('[data-surface-id="clock-matrix-verify"] .clk-matrix'));
    res.userWidgetRestored = !!(uw && uw.source === "user" && uw.trusted === false
      && Array.isArray(uw.capabilities) && uw.capabilities.length === 0);
    res.pluginCardRestored = !!(box && box.pluginCard === "desk-organizer-box:organizer" && box.state && box.state.label === "常用工具");
    res.opacityRestored = cfg && cfg.opacity === 55;
    res.acrylicPersisted = S.listPlugins().some((p) => p.id === "theme-frosted-acrylic" && p.enabled);
    res.ok = res.noteRestored && res.dualClockRestored && res.userWidgetRestored
      && res.pluginCardRestored && res.opacityRestored && res.acrylicPersisted;
  } catch (e) {
    res.errors.push(String(e));
  }
  return res;
})()"#
            .to_string(),
        "v1compat" => r#"(function(){
  const res = { phase: "v1compat", ok: false, errors: [] };
  try {
    const H = window.AmbientBoardHost;
    const note = H.get("home-note");
    const tasks = H.get("home-tasks");
    res.noteRestored = !!(note && note.packageId === "note" && note.state && note.state.value === "来自v1旧版数据的便签");
    res.taskRestored = !!(tasks && tasks.state && tasks.state.items && tasks.state.items[0].title === "旧版待办保留");
    res.ok = res.noteRestored && res.taskRestored;
  } catch (e) {
    res.errors.push(String(e));
  }
  return res;
})()"#
            .to_string(),
        "legacycfg" => r#"(function(){
  const res = { phase: "legacycfg", ok: false, errors: [] };
  try {
    const cfg = window.Desk.shellConfig();
    res.notForcedTopmost = cfg.alwaysOnTop === false && cfg.layerMode === "dynamic" && cfg.keepOnShowDesktop === true;
    res.coverageMigrated = cfg.coverage === "workarea";
    res.opacityKept = cfg.opacity === 62;
    res.hotkeyKept = cfg.hotkey === "Alt+Q";
    res.ok = res.notForcedTopmost && res.coverageMigrated && res.opacityKept && res.hotkeyKept;
  } catch (e) {
    res.errors.push(String(e));
  }
  return res;
})()"#
            .to_string(),
        _ => String::new(),
    }
}

pub fn finalize_verify_report(c: &mut AppCore) {
    if c.opts.verify_out.is_empty() {
        return;
    }
    let style = unsafe { GetWindowLongW(c.hwnd, GWL_STYLE) as DWORD };
    let frameless = (style & WS_CAPTION) == 0 && (style & WS_THICKFRAME) == 0 && (style & WS_POPUP) != 0;
    let mut rc = RECT::default();
    unsafe {
        GetWindowRect(c.hwnd, &mut rc);
    }

    // Native Rust scope-gate & SSRF self-checks
    let ssrf_ok = !is_safe_http_url("http://127.0.0.1/rss")
        && !is_safe_http_url("http://localhost:8080/feed.xml")
        && !is_safe_http_url("http://192.168.1.10/feed")
        && !is_safe_http_url("http://169.254.169.254/latest/meta-data/")
        && !is_safe_http_url("http://[::1]/feed")
        && !is_safe_http_url("file:///C:/Windows/win.ini")
        && is_safe_http_url("https://linux.do/latest.rss");

    // Verify Rust scope enforcement: style-tuner does NOT declare net:http, must be denied in Rust
    let rust_scope_gate_ok =
        !c.plugin_host.has_active_scope("style-tuner", "net:http") && c.plugin_host.has_active_scope("style-tuner", "style:global");
    let settings_plugin_ok = c.plugin_host.has_active_scope("system-settings", "shell:settings");

    // Real Win32 Dynamic Z-order, SHELLDLL_DefView floor, Win+D guard, click-through & taskbar checks!
    let default_layer_dynamic = c.config.layer_mode == "dynamic" && c.config.keep_on_show_desktop;
    let desktop_icon_view_found = !crate::window::desktop_layer::find_verified_desktop_icon_view().is_null();
    let mut above_desktop_shell = crate::window::desktop_layer::is_above_desktop_shell(c.hwnd);
    let mut boot_not_topmost = !c.is_win32_topmost();
    let boot_no_focus_steal = unsafe { GetForegroundWindow() != c.hwnd };
    let mut tray_show_not_topmost = true;
    let mut dynamic_show_not_topmost = true;
    let mut hotkey_unified_toggle_ok = true;
    let mut hotkey_no_topmost_lock_ok = true;
    let mut tray_debounce_ok = true;
    let mut topmost_cleared_ok = true;
    let mut temp_peek_restored_ok = true;
    let mut win_d_minimize_blocked = true;
    let mut win32_click_through_ok = true;
    let mut selective_click_through_ok = true;
    let mut passthrough_zorder_ok = true;
    let mut win32_taskbar_toggle_ok = true;
    let mut workarea_excludes_taskbar_ok = true;
    let custom_hotkey_parse_ok = crate::window::parse_hotkey("Ctrl+Alt+T").is_some()
        && crate::window::parse_hotkey("Meta+Shift+Space").is_some()
        && crate::window::parse_hotkey("Alt+Backquote").is_some()
        && crate::window::parse_hotkey("F9").is_some();

    if c.opts.verify_phase == "phase1" {
        let orig_cfg = c.config.clone();

        // 1. Default dynamic desktop layer must NOT have WS_EX_TOPMOST and must stay above Progman/SHELLDLL_DefView
        c.config.layer_mode = "dynamic".to_string();
        c.config.keep_on_show_desktop = true;
        c.config.always_on_top = false;
        c.config.peek_enabled = false;
        c.peeking_topmost = false;
        c.apply_shell_layout(false);
        boot_not_topmost = !c.is_win32_topmost();
        above_desktop_shell = crate::window::desktop_layer::is_above_desktop_shell(c.hwnd);

        // 2. IDM_TRAY_SHOW / show_surface(true) raises in normal band WITHOUT forcing WS_EX_TOPMOST
        c.show_surface(true);
        tray_show_not_topmost = !c.is_win32_topmost() && c.visible;
        dynamic_show_not_topmost = !c.is_win32_topmost() && crate::window::desktop_layer::is_above_desktop_shell(c.hwnd);

        // 3. Unified Show (Topmost-Bounce without locking WS_EX_TOPMOST) / Hide hotkey state machine:
        //    - Hidden -> Press 1: appears at top of normal band AND WS_EX_TOPMOST is immediately FALSE
        //    - Shown & at top -> Press 2: hides immediately
        //    - Visible but covered -> Press 3: rises to top of normal band WITHOUT locking WS_EX_TOPMOST, Press 4 hides
        c.hide_surface();
        c.handle_hotkey_toggle();
        let show_top_ok = c.visible && !c.is_win32_topmost() && c.is_shown_at_top();
        let no_lock_1 = !c.is_win32_topmost();
        c.handle_hotkey_toggle();
        let hide_ok = !c.visible && !c.is_win32_topmost();
        c.show_surface(false);
        let (covered_ok, no_lock_2) = if !c.is_shown_at_top() {
            c.handle_hotkey_toggle();
            let raised = c.visible && !c.is_win32_topmost() && c.is_shown_at_top();
            let nl = !c.is_win32_topmost();
            c.handle_hotkey_toggle();
            let then_hid = !c.visible && !c.is_win32_topmost();
            (raised && then_hid, nl)
        } else {
            (true, true)
        };
        hotkey_unified_toggle_ok = show_top_ok && hide_ok && covered_ok;
        hotkey_no_topmost_lock_ok = no_lock_1 && no_lock_2;

        // 4. Tray single-click debounce: two immediate calls within 240ms must toggle ONLY once
        c.show_surface(false);
        let before_tray = c.tray_toggle_count;
        let first_did = c.handle_tray_primary_click();
        let second_did = c.handle_tray_primary_click();
        tray_debounce_ok = first_did && !second_did && (c.tray_toggle_count == before_tray + 1);
        c.show_surface(false);

        // 5. Explicit always_on_top = true -> Win32 WS_EX_TOPMOST set -> switch back to dynamic -> truly cleared!
        c.config.always_on_top = true;
        c.apply_shell_layout(false);
        let did_set_topmost = c.is_win32_topmost();
        c.config.always_on_top = false;
        c.config.layer_mode = "dynamic".to_string();
        c.apply_shell_layout(false);
        let did_clear_topmost = !c.is_win32_topmost();
        topmost_cleared_ok = did_set_topmost && did_clear_topmost;

        // 6. Optional temporary peek -> sets topmost while peeking -> exit clears WS_EX_TOPMOST, never persisted!
        c.config.peek_enabled = true;
        c.enter_temporary_peek();
        let peek_was_topmost = c.is_win32_topmost() && c.peeking_topmost;
        c.exit_temporary_peek();
        let peek_cleared = !c.is_win32_topmost() && !c.peeking_topmost;
        temp_peek_restored_ok = peek_was_topmost && peek_cleared;

        // 7. Win+D off-screen minimize (-32000, -32000) guard blocks minimize in dynamic mode, allows in normal mode
        let mut wp_dyn = WINDOWPOS { hwnd: c.hwnd, hwndInsertAfter: std::ptr::null_mut(), x: -32000, y: -32000, cx: 160, cy: 28, flags: 0 };
        let blocked_dyn = crate::window::desktop_layer::guard_show_desktop_windowpos(&mut wp_dyn, true, false, false)
            && (wp_dyn.flags & (SWP_NOMOVE | SWP_NOSIZE)) == (SWP_NOMOVE | SWP_NOSIZE);
        let mut wp_norm = WINDOWPOS { hwnd: c.hwnd, hwndInsertAfter: std::ptr::null_mut(), x: -32000, y: -32000, cx: 160, cy: 28, flags: 0 };
        let allowed_norm = !crate::window::desktop_layer::guard_show_desktop_windowpos(&mut wp_norm, true, true, false)
            && wp_norm.flags == 0;
        win_d_minimize_blocked = blocked_dyn && allowed_norm;

        // 8. Selective click-through (Settings UI NOT passed through; canvas IS passed through; drag capture preserved)
        let webview_delivered_rect = !c.click_through_state.ui_rects_css.is_empty();
        c.config.click_through = true;
        c.set_interactive_rects(1440.0, 870.0, false, vec![[200.0, 150.0, 900.0, 650.0]]);
        let mut self_rc = RECT::default();
        let mut crc = RECT::default();
        unsafe {
            GetWindowRect(c.hwnd, &mut self_rc);
            GetClientRect(c.hwnd, &mut crc);
        }
        let cw = (crc.right - crc.left).max(1) as f64;
        let ch = (crc.bottom - crc.top).max(1) as f64;
        let pt_in_settings = POINT {
            x: self_rc.left + (450.0 * cw / 1440.0) as i32,
            y: self_rc.top + (350.0 * ch / 870.0) as i32,
        };
        let pt_on_canvas = POINT {
            x: self_rc.left + (60.0 * cw / 1440.0) as i32,
            y: self_rc.top + (60.0 * ch / 870.0) as i32,
        };
        c.sync_click_through_hit_test_at(pt_in_settings);
        let settings_not_passthrough = !c.is_win32_click_through();
        c.sync_click_through_hit_test_at(pt_on_canvas);
        let canvas_is_passthrough = c.is_win32_click_through();
        c.click_through_state.pointer_captured = true;
        c.sync_click_through_hit_test_at(pt_on_canvas);
        let drag_capture_blocks_passthrough = !c.is_win32_click_through();
        c.set_interactive_rects(1440.0, 870.0, false, Vec::new());
        c.set_click_through(false);
        let ct_cleared_after = !c.is_win32_click_through();
        selective_click_through_ok = webview_delivered_rect
            && settings_not_passthrough
            && canvas_is_passthrough
            && drag_capture_blocks_passthrough
            && ct_cleared_after;

        // 8b. Plain Win32 click-through toggle ON -> OFF (no interactive UI rects open)
        c.set_click_through(true);
        let ct_on = c.is_win32_click_through();
        c.set_click_through(false);
        let ct_off = !c.is_win32_click_through();
        win32_click_through_ok = ct_on && ct_off;

        // 8c. Real cross-process Win32 Z-order test for pass-through clicks vs newly focused apps
        if c.opts.verify_back_hwnd != 0 && c.opts.verify_new_hwnd != 0 {
            let back_h = c.opts.verify_back_hwnd as HWND;
            let new_h = c.opts.verify_new_hwnd as HWND;
            unsafe {
                SendMessageW(new_h, WM_APP_HELPER_HIDE, 0, 0);
                SendMessageW(back_h, WM_APP_HELPER_RAISE, 0, 0);
            }
            c.config.layer_mode = "dynamic".to_string();
            c.config.always_on_top = false;
            c.config.click_through = true;
            c.summon_to_top();
            c.refresh_steady_z_snapshot();
            let init_above_back = crate::window::desktop_layer::is_hwnd_above(c.hwnd, back_h)
                && c.click_through_state.steady_below.contains(&(back_h as isize))
                && !c.click_through_state.steady_below.contains(&(new_h as isize));

            let mut back_rc = RECT::default();
            unsafe { GetWindowRect(back_h, &mut back_rc); }
            let pt_back = POINT { x: back_rc.left + 40, y: back_rc.top + 40 };
            let now = unsafe { GetTickCount64() };
            let armed = c.arm_passthrough_at(pt_back, 1, now);
            unsafe { SendMessageW(back_h, WM_APP_HELPER_RAISE, 0, 0); }
            let enforced_a = c.enforce_passthrough_zorder();
            let stay_above_back = armed
                && enforced_a
                && crate::window::desktop_layer::is_hwnd_above(c.hwnd, back_h)
                && !c.is_win32_topmost();

            // Brand-new focused window (new_h) moves above our layer while back_h also tries to raise -> new_h > self > back_h
            unsafe {
                SendMessageW(back_h, WM_APP_HELPER_RAISE, 0, 0);
                SendMessageW(new_h, WM_APP_HELPER_RAISE, 0, 0);
            }
            let _ = c.enforce_passthrough_zorder();
            let new_covers_self_keep_back_below = crate::window::desktop_layer::is_hwnd_above(new_h, c.hwnd)
                && crate::window::desktop_layer::is_hwnd_above(c.hwnd, back_h)
                && !c.is_win32_topmost();

            // Non-passthrough focus switch (e.g. Taskbar / Alt+Tab) onto back_h -> back_h covers self
            c.disarm_passthrough_guard();
            unsafe { SendMessageW(back_h, WM_APP_HELPER_RAISE, 0, 0); }
            let _ = c.enforce_passthrough_zorder();
            let non_passthrough_covers = crate::window::desktop_layer::is_hwnd_above(back_h, c.hwnd);

            c.disarm_passthrough_guard();
            c.config.click_through = false;
            passthrough_zorder_ok = init_above_back
                && stay_above_back
                && new_covers_self_keep_back_below
                && non_passthrough_covers;
        }

        // 9. Real Win32 show-in-taskbar (WS_EX_APPWINDOW vs WS_EX_TOOLWINDOW) + ITaskbarList COM toggle ON -> OFF without hiding
        c.show_surface(false);
        c.config.show_in_taskbar = true;
        c.apply_shell_layout(false);
        let tb_on = c.is_win32_taskbar_shown() && c.visible;
        let tb_com_on = crate::window::desktop_layer::sync_taskbar_tab(c.hwnd, true);
        c.config.show_in_taskbar = false;
        c.apply_shell_layout(false);
        let tb_off = !c.is_win32_taskbar_shown() && c.visible;
        let tb_com_off = crate::window::desktop_layer::sync_taskbar_tab(c.hwnd, false);
        win32_taskbar_toggle_ok = tb_on && tb_off && tb_com_on && tb_com_off;

        // 10. Screen coverage excludes Windows system taskbar, supports workarea_padded + reserved dock slot, and guards auto-hide taskbar
        let mon = unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as DWORD,
            rcMonitor: RECT::default(),
            rcWork: RECT::default(),
            dwFlags: 0,
        };
        let has_mon = !mon.is_null() && unsafe { GetMonitorInfoW(mon, &mut mi) != 0 };
        c.config.coverage = "workarea".to_string();
        c.config.reserved_dock_edge = "none".to_string();
        c.config.reserved_dock_px = 0;
        let work_rc = c.compute_surface_rect();
        let strictly_inside_mon = !has_mon || (
            work_rc.left >= mi.rcMonitor.left
            && work_rc.top >= mi.rcMonitor.top
            && work_rc.right <= mi.rcMonitor.right
            && work_rc.bottom <= mi.rcMonitor.bottom
            && (work_rc.left > mi.rcMonitor.left
                || work_rc.top > mi.rcMonitor.top
                || work_rc.right < mi.rcMonitor.right
                || work_rc.bottom < mi.rcMonitor.bottom)
        );
        c.config.coverage = "workarea_padded".to_string();
        let pad_rc = c.compute_surface_rect();
        let padded_smaller = (pad_rc.right - pad_rc.left) < (work_rc.right - work_rc.left)
            && (pad_rc.bottom - pad_rc.top) < (work_rc.bottom - work_rc.top);
        c.config.coverage = "workarea".to_string();
        c.config.reserved_dock_edge = "bottom".to_string();
        c.config.reserved_dock_px = 56;
        let dock_rc = c.compute_surface_rect();
        let dock_reserved_ok = dock_rc.bottom == work_rc.bottom - 56;
        let fake_mon = RECT { left: 0, top: 0, right: 1920, bottom: 1080 };
        let clamped_auto = crate::window::desktop_layer::clamp_workarea_excluding_taskbar(fake_mon, fake_mon);
        workarea_excludes_taskbar_ok = strictly_inside_mon && padded_smaller && dock_reserved_ok && clamped_auto.bottom < fake_mon.bottom;

        // Restore user's phase1 saved config (no topmost persisted!)
        c.config = orig_cfg;
        c.peeking_topmost = false;
        c.apply_shell_layout(false);
    }

    let payload = if c.webview.pending_verify_payload.is_empty() {
        "{}".to_string()
    } else {
        c.webview.pending_verify_payload.clone()
    };

    let report = format!(
        "{{\"engine\":\"rust\",\"webview\":{},\"readyPanels\":{},\"frameless\":{},\"transparentController2\":{},\"trayActive\":{},\"pluginCount\":{},\"widgetCount\":{},\"ssrfSelfCheck\":{},\"rustScopeGateOk\":{},\"settingsPluginOk\":{},\"userWidgetNetDenied\":{},\"userWidgetSaved\":{},\"hotkeyToggleCount\":{},\"defaultLayerDynamic\":{},\"desktopIconViewFound\":{},\"aboveDesktopShell\":{},\"dynamicShowNotTopmost\":{},\"winDMinimizeBlocked\":{},\"win32ClickThroughToggleOk\":{},\"selectiveClickThroughOk\":{},\"passthroughZOrderOk\":{},\"win32TaskbarToggleOk\":{},\"workareaExcludesTaskbarOk\":{},\"customHotkeyParseOk\":{},\"bootNotTopmost\":{},\"bootNoFocusSteal\":{},\"trayShowNotTopmost\":{},\"hotkeyUnifiedToggleOk\":{},\"hotkeyNoTopmostLockOk\":{},\"trayDebounceOk\":{},\"topmostClearedOk\":{},\"tempPeekRestoredOk\":{},\"finalWin32Topmost\":{},\"boardStateExists\":{},\"shellConfigExists\":{},\"settingsFileExists\":{},\"defaultBoardExists\":{},\"noteDataExists\":{},\"legacyBackupExists\":{},\"winW\":{},\"winH\":{}}}\n",
        payload,
        c.webview.panels.ready_count(),
        frameless,
        c.webview.transparent_ok,
        c.tray_created,
        c.plugin_host.plugin_count(),
        c.widget_host.widget_count(),
        ssrf_ok,
        rust_scope_gate_ok,
        settings_plugin_ok,
        !c.widget_host.has_capability("my-clock-verify", "net:http"),
        c.paths.user_widgets_dir.join("my-clock-verify").join("manifest.json").exists(),
        c.hotkey_toggle_count,
        default_layer_dynamic,
        desktop_icon_view_found,
        above_desktop_shell,
        dynamic_show_not_topmost,
        win_d_minimize_blocked,
        win32_click_through_ok,
        selective_click_through_ok,
        passthrough_zorder_ok,
        win32_taskbar_toggle_ok,
        workarea_excludes_taskbar_ok,
        custom_hotkey_parse_ok,
        boot_not_topmost,
        boot_no_focus_steal,
        tray_show_not_topmost,
        hotkey_unified_toggle_ok,
        hotkey_no_topmost_lock_ok,
        tray_debounce_ok,
        topmost_cleared_ok,
        temp_peek_restored_ok,
        c.is_win32_topmost(),
        c.paths.board_state_path.exists(),
        c.paths.shell_config_path.exists(),
        c.paths.settings_path.exists(),
        c.paths.boards_dir.join("default.json").exists(),
        c.paths.instance_data_dir.join("home-note").join("state.json").exists(),
        c.paths.backups_dir.join("legacy-board-state.json").exists(),
        rc.right - rc.left,
        rc.bottom - rc.top
    );
    write_atomic_utf8(Path::new(&c.opts.verify_out), &report, false);
    unsafe {
        PostMessageW(c.hwnd, WM_APP_QUIT, 0, 0);
    }
}
