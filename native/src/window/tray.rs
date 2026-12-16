use crate::win32_ffi::*;
use crate::window::AppCore;
use std::ptr;

impl AppCore {
    pub fn create_tray(&mut self) {
        if self.hwnd.is_null() {
            return;
        }
        let mut nid: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
        nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as DWORD;
        nid.hWnd = self.hwnd;
        nid.uID = 1;
        nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        nid.uCallbackMessage = WM_APP_TRAY;
        nid.hIcon = self.small_icon;
        let tip = to_wide(if self.config.click_through {
            "我的桌面 · 点击穿透已开启"
        } else {
            "我的桌面 · Ambient Board"
        });
        let n = tip.len().min(nid.szTip.len());
        nid.szTip[..n].copy_from_slice(&tip[..n]);
        self.tray_created = unsafe { Shell_NotifyIconW(NIM_ADD, &mut nid) != 0 };
    }

    pub fn update_tray_tip(&self) {
        if !self.tray_created || self.hwnd.is_null() {
            return;
        }
        let mut nid: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
        nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as DWORD;
        nid.hWnd = self.hwnd;
        nid.uID = 1;
        nid.uFlags = NIF_TIP;
        let tip = to_wide(if self.config.click_through {
            "我的桌面 · 点击穿透已开启"
        } else {
            "我的桌面 · Ambient Board"
        });
        let n = tip.len().min(nid.szTip.len());
        nid.szTip[..n].copy_from_slice(&tip[..n]);
        unsafe {
            Shell_NotifyIconW(NIM_MODIFY, &mut nid);
        }
    }

    pub fn remove_tray(&mut self) {
        if !self.tray_created || self.hwnd.is_null() {
            return;
        }
        let mut nid: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
        nid.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as DWORD;
        nid.hWnd = self.hwnd;
        nid.uID = 1;
        unsafe {
            Shell_NotifyIconW(NIM_DELETE, &mut nid);
        }
        self.tray_created = false;
    }

    pub fn show_tray_menu(&self) {
        unsafe {
            let menu = CreatePopupMenu();
            if menu.is_null() {
                return;
            }
            let add_item = |id: UINT, text: &str, checked: bool| {
                let w = to_wide(text);
                let flags = MF_STRING | if checked { MF_CHECKED } else { 0 };
                AppendMenuW(menu, flags, id as usize, w.as_ptr());
            };
            let at_top = self.is_shown_at_top();
            let hk_suffix = if self.config.hotkey.is_empty()
                || self.config.hotkey.eq_ignore_ascii_case("none")
            {
                String::new()
            } else {
                format!(" ({})", self.config.hotkey)
            };
            if at_top {
                add_item(IDM_TRAY_HIDE, &format!("隐藏桌面{}", hk_suffix), false);
            } else {
                add_item(IDM_TRAY_SHOW, &format!("显示桌面{}", hk_suffix), false);
            }
            add_item(IDM_TRAY_SHORTCUTS, "快捷键设置…", false);
            add_item(IDM_TRAY_SETTINGS, "打开设置…", false);
            AppendMenuW(menu, MF_SEPARATOR, 0, ptr::null());
            add_item(
                IDM_TRAY_LAYER_DYNAMIC,
                "动态桌面层（默认）",
                self.config.layer_mode == "dynamic" && !self.config.always_on_top,
            );
            add_item(
                IDM_TRAY_LAYER_DESKTOP,
                "固定贴合桌面底层",
                self.config.layer_mode == "desktop_pinned" && !self.config.always_on_top,
            );
            add_item(
                IDM_TRAY_LAYER_NORMAL,
                "普通应用窗口（任务栏显示）",
                self.config.layer_mode == "normal" && !self.config.always_on_top,
            );
            add_item(IDM_TRAY_TOPMOST, "始终置顶", self.config.always_on_top);
            AppendMenuW(menu, MF_SEPARATOR, 0, ptr::null());
            let ct_label = if self.config.click_through_hotkey.is_empty()
                || self.config.click_through_hotkey.eq_ignore_ascii_case("none")
            {
                "点击穿透".to_string()
            } else {
                format!("点击穿透 ({})", self.config.click_through_hotkey)
            };
            add_item(IDM_TRAY_CLICK_THROUGH, &ct_label, self.config.click_through);
            add_item(
                IDM_TRAY_TASKBAR,
                "在任务栏显示图标",
                self.config.show_in_taskbar || self.config.layer_mode == "normal",
            );
            AppendMenuW(menu, MF_SEPARATOR, 0, ptr::null());
            add_item(IDM_TRAY_PLUGINS, "打开插件目录", false);
            add_item(IDM_TRAY_DATADIR, "打开数据目录", false);
            AppendMenuW(menu, MF_SEPARATOR, 0, ptr::null());
            add_item(IDM_TRAY_QUIT, "退出程序", false);

            let mut pt = POINT::default();
            GetCursorPos(&mut pt);
            SetForegroundWindow(self.hwnd);
            TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, self.hwnd, ptr::null());
            PostMessageW(self.hwnd, WM_NULL, 0, 0);
            DestroyMenu(menu);
        }
    }

    pub fn handle_tray_primary_click(&mut self) -> bool {
        let now = unsafe { GetTickCount64() };
        if self.last_tray_toggle_ms != 0 && now.saturating_sub(self.last_tray_toggle_ms) < 240 {
            return false;
        }
        self.last_tray_toggle_ms = now;
        self.tray_toggle_count += 1;
        self.toggle_surface_visibility();
        true
    }

    pub fn handle_tray_command(&mut self, id: UINT) {
        match id {
            IDM_TRAY_SHOW => self.summon_to_top(),
            IDM_TRAY_HIDE => self.hide_surface(),
            IDM_TRAY_SETTINGS | IDM_TRAY_SHORTCUTS => {
                self.summon_to_top();
                unsafe {
                    if !self.opts.start_hidden && !self.hwnd.is_null() {
                        SetForegroundWindow(self.hwnd);
                        BringWindowToTop(self.hwnd);
                    }
                }
                self.webview.post_json(if id == IDM_TRAY_SHORTCUTS {
                    "{\"type\":\"open_shortcuts\"}"
                } else {
                    "{\"type\":\"open_settings\"}"
                });
            }
            IDM_TRAY_CLICK_THROUGH => {
                let next = !self.config.click_through;
                self.set_click_through(next);
            }
            IDM_TRAY_TASKBAR => {
                self.config.show_in_taskbar = !self.config.show_in_taskbar;
                self.config.save(&self.paths);
                self.apply_shell_layout(false);
                self.webview.notify_shell_state(&self.config, self.peeking_topmost, self.visible);
            }
            IDM_TRAY_LAYER_DYNAMIC => {
                self.config.layer_mode = "dynamic".to_string();
                self.config.always_on_top = false;
                self.peeking_topmost = false;
                self.config.save(&self.paths);
                self.show_surface(true);
            }
            IDM_TRAY_LAYER_DESKTOP => {
                self.config.layer_mode = "desktop_pinned".to_string();
                self.config.always_on_top = false;
                self.peeking_topmost = false;
                self.config.save(&self.paths);
                self.show_surface(false);
            }
            IDM_TRAY_LAYER_NORMAL => {
                self.config.layer_mode = "normal".to_string();
                self.config.always_on_top = false;
                self.peeking_topmost = false;
                self.config.save(&self.paths);
                self.show_surface(true);
            }
            IDM_TRAY_TOPMOST => {
                self.config.always_on_top = !self.config.always_on_top;
                self.peeking_topmost = false;
                self.config.save(&self.paths);
                self.apply_shell_layout(false);
                self.webview.notify_shell_state(&self.config, self.peeking_topmost, self.visible);
            }
            IDM_TRAY_PLUGINS => unsafe {
                let p = to_wide(&self.paths.user_plugins_dir.to_string_lossy());
                ShellExecuteW(ptr::null_mut(), to_wide("open").as_ptr(), p.as_ptr(), ptr::null(), ptr::null(), SW_SHOWNORMAL);
            },
            IDM_TRAY_DATADIR => unsafe {
                let p = to_wide(&self.paths.data_dir.to_string_lossy());
                ShellExecuteW(ptr::null_mut(), to_wide("open").as_ptr(), p.as_ptr(), ptr::null(), ptr::null(), SW_SHOWNORMAL);
            },
            IDM_TRAY_QUIT => self.request_quit(),
            _ => {}
        }
    }
}
