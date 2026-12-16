use crate::win32_ffi::*;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::ptr;

#[derive(Clone, Debug)]
pub struct AppPaths {
    pub www_dir: PathBuf,
    pub bundled_dir: PathBuf,
    pub bundled_widgets_dir: PathBuf,
    pub bundled_plugins_dir: PathBuf,
    pub loader_dll_path: PathBuf,
    pub data_dir: PathBuf,
    pub user_widgets_dir: PathBuf,
    pub user_plugins_dir: PathBuf,
    pub plugin_storage_dir: PathBuf,
    pub boards_dir: PathBuf,
    pub instance_data_dir: PathBuf,
    pub backups_dir: PathBuf,
    pub webview_user_data_dir: PathBuf,
    pub settings_path: PathBuf,
    pub board_state_path: PathBuf,
    pub shell_config_path: PathBuf,
    pub plugin_grants_path: PathBuf,
    pub widget_grants_path: PathBuf,
    pub instance_hash: String,
}

fn known_folder(id: &GUID) -> Option<PathBuf> {
    unsafe {
        let mut raw: LPWSTR = ptr::null_mut();
        if SHGetKnownFolderPath(id, KF_FLAG_CREATE, ptr::null_mut(), &mut raw) == S_OK && !raw.is_null() {
            let s = from_wide_ptr(raw);
            CoTaskMemFree(raw as *mut _);
            if !s.is_empty() {
                return Some(PathBuf::from(s));
            }
        }
        None
    }
}

fn hash_path_hex(path: &Path) -> String {
    let mut h: u64 = 14695981039346656037;
    for ch in path.to_string_lossy().chars() {
        let mut lo = ch.to_ascii_lowercase();
        if lo == '/' {
            lo = '\\';
        }
        h ^= lo as u64;
        h = h.wrapping_mul(1099511628211);
    }
    format!("{:016x}", h)
}

pub fn resolve_app_paths() -> AppPaths {
    let exe_path = env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    let exe_dir = exe_path.parent().unwrap_or_else(|| Path::new(".")).to_path_buf();
    let www_dir = exe_dir.join("www");
    let bundled_dir = exe_dir.join("bundled");
    let bundled_widgets_dir = bundled_dir.join("widgets");
    let bundled_plugins_dir = exe_dir.join("plugins");
    let loader_dll_path = exe_dir.join("WebView2Loader.dll");

    let (data_dir, webview_user_data_dir) = if let Ok(custom) = env::var("AMBIENT_BOARD_DATA_DIR") {
        if !custom.trim().is_empty() {
            let d = PathBuf::from(custom);
            (d.clone(), d.join("webview2"))
        } else {
            default_dirs(&exe_dir)
        }
    } else {
        default_dirs(&exe_dir)
    };

    let user_widgets_dir = data_dir.join("widgets");
    let user_plugins_dir = data_dir.join("plugins");
    let plugin_storage_dir = data_dir.join("plugin-storage");
    let boards_dir = data_dir.join("boards");
    let instance_data_dir = data_dir.join("data");
    let backups_dir = data_dir.join("backups");
    for d in [&data_dir, &user_widgets_dir, &user_plugins_dir, &plugin_storage_dir, &boards_dir, &instance_data_dir, &backups_dir, &webview_user_data_dir] {
        let _ = fs::create_dir_all(d);
    }

    let instance_hash = hash_path_hex(&data_dir);
    AppPaths {
        www_dir,
        bundled_dir,
        bundled_widgets_dir,
        bundled_plugins_dir,
        loader_dll_path,
        settings_path: data_dir.join("settings.json"),
        board_state_path: data_dir.join("board-state.json"),
        shell_config_path: data_dir.join("shell-config.json"),
        plugin_grants_path: data_dir.join("plugin-grants.json"),
        widget_grants_path: data_dir.join("widget-grants.json"),
        data_dir,
        user_widgets_dir,
        user_plugins_dir,
        plugin_storage_dir,
        boards_dir,
        instance_data_dir,
        backups_dir,
        webview_user_data_dir,
        instance_hash,
    }
}

fn default_dirs(exe_dir: &Path) -> (PathBuf, PathBuf) {
    let data = known_folder(&FOLDERID_ROAMING_APPDATA)
        .map(|p| p.join("AmbientBoard"))
        .unwrap_or_else(|| exe_dir.join("data"));
    let wv = known_folder(&FOLDERID_LOCAL_APPDATA)
        .map(|p| p.join("AmbientBoard").join("WebView2"))
        .unwrap_or_else(|| data.join("webview2"));
    (data, wv)
}

pub fn write_atomic_utf8(path: &Path, content: &str, keep_backup: bool) -> bool {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("json.tmp");
    if fs::write(&tmp, content.as_bytes()).is_err() {
        return false;
    }
    if keep_backup && path.exists() {
        let bak = path.with_extension("json.bak");
        let _ = fs::copy(path, bak);
    }
    if fs::rename(&tmp, path).is_err() {
        let _ = fs::remove_file(path);
        if fs::rename(&tmp, path).is_err() {
            let _ = fs::remove_file(&tmp);
            return false;
        }
    }
    true
}

pub fn read_utf8_with_backup(path: &Path) -> Option<String> {
    if let Ok(s) = fs::read_to_string(path) {
        if !s.trim().is_empty() {
            return Some(s);
        }
    }
    let bak = path.with_extension("json.bak");
    if let Ok(s) = fs::read_to_string(bak) {
        if !s.trim().is_empty() {
            return Some(s);
        }
    }
    None
}

pub struct SingleInstanceGuard {
    mutex: HANDLE,
    pub wake_msg: UINT,
}

impl SingleInstanceGuard {
    pub fn acquire_or_wake(instance_hash: &str, window_class: &str, no_activate: bool) -> Option<Self> {
        unsafe {
            let mutex_name = to_wide(&format!("Local\\AmbientBoard_SingleInstance_{}", instance_hash));
            let msg_name = to_wide(&format!("AmbientBoard_Wake_{}", instance_hash));
            let wake_msg = RegisterWindowMessageW(msg_name.as_ptr());

            let mut mutex = CreateMutexW(ptr::null_mut(), 1, mutex_name.as_ptr());
            if mutex.is_null() {
                return Some(Self { mutex: ptr::null_mut(), wake_msg });
            }

            if GetLastError() == ERROR_ALREADY_EXISTS {
                CloseHandle(mutex);

                let cls_w = to_wide(window_class);
                let mut existing: HWND = ptr::null_mut();
                for _ in 0..20 {
                    existing = FindWindowW(cls_w.as_ptr(), ptr::null());
                    if !existing.is_null() {
                        break;
                    }
                    Sleep(50);
                }

                if !existing.is_null() {
                    let mut pid: DWORD = 0;
                    GetWindowThreadProcessId(existing, &mut pid);
                    let h_proc = if pid != 0 {
                        OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, 0, pid)
                    } else {
                        ptr::null_mut()
                    };

                    let other_exe = process_exe_lower(h_proc);
                    let self_exe = current_exe_lower();

                    // Cross-version seamless handoff (e.g. upgrading v1/v2 tray instance to v3 Rust shell)
                    if !other_exe.is_empty() && !self_exe.is_empty() && other_exe != self_exe {
                        PostMessageW(existing, WM_COMMAND, IDM_TRAY_QUIT as WPARAM, 0);
                        if !h_proc.is_null() {
                            WaitForSingleObject(h_proc, 2500);
                            CloseHandle(h_proc);
                        }
                        for _ in 0..10 {
                            mutex = CreateMutexW(ptr::null_mut(), 1, mutex_name.as_ptr());
                            if !mutex.is_null() && GetLastError() != ERROR_ALREADY_EXISTS {
                                return Some(Self { mutex, wake_msg });
                            }
                            if !mutex.is_null() {
                                CloseHandle(mutex);
                            }
                            Sleep(60);
                        }
                        return None;
                    }

                    if !h_proc.is_null() {
                        CloseHandle(h_proc);
                    }
                    if wake_msg != 0 {
                        if !no_activate && pid != 0 {
                            AllowSetForegroundWindow(pid);
                        }
                        PostMessageW(existing, wake_msg, if no_activate { 1 } else { 0 }, 0);
                    }
                }
                return None;
            }

            Some(Self { mutex, wake_msg })
        }
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            if !self.mutex.is_null() {
                ReleaseMutex(self.mutex);
                CloseHandle(self.mutex);
                self.mutex = ptr::null_mut();
            }
        }
    }
}

fn normalize_lower(s: &str) -> String {
    s.to_ascii_lowercase().replace('/', "\\")
}

fn current_exe_lower() -> String {
    unsafe {
        let mut buf = [0u16; 1024];
        let n = GetModuleFileNameW(ptr::null_mut(), buf.as_mut_ptr(), buf.len() as DWORD);
        normalize_lower(&String::from_utf16_lossy(&buf[..n as usize]))
    }
}

fn process_exe_lower(h_proc: HANDLE) -> String {
    if h_proc.is_null() {
        return String::new();
    }
    unsafe {
        let mut buf = [0u16; 1024];
        let mut sz = buf.len() as DWORD;
        if QueryFullProcessImageNameW(h_proc, 0, buf.as_mut_ptr(), &mut sz) != 0 {
            normalize_lower(&String::from_utf16_lossy(&buf[..sz as usize]))
        } else {
            String::new()
        }
    }
}
