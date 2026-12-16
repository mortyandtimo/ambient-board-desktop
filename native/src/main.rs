#![windows_subsystem = "windows"]

mod bridge;
mod desktop_window;
mod feed_http;
mod json_min;
mod paths_storage;
mod plugin_host;
mod providers;
mod self_test;
mod webview2_com;
mod webview_bridge;
mod win32_ffi;
mod window;

use desktop_window::{create_desktop_window, AppCore, LaunchOptions};
use paths_storage::{resolve_app_paths, SingleInstanceGuard};
use std::env;
use std::ptr;
use webview_bridge::initialize_webview;
use win32_ffi::*;

fn parse_args() -> LaunchOptions {
    let mut opts = LaunchOptions {
        start_hidden: false,
        allow_devtools: false,
        verify_phase: String::new(),
        verify_out: String::new(),
        verify_back_hwnd: 0,
        verify_new_hwnd: 0,
    };
    for arg in env::args().skip(1) {
        if arg == "--start-hidden" {
            opts.start_hidden = true;
        } else if arg == "--devtools" {
            opts.allow_devtools = true;
        } else if let Some(v) = arg.strip_prefix("--verify-phase=") {
            opts.verify_phase = v.to_string();
            opts.start_hidden = true;
        } else if let Some(v) = arg.strip_prefix("--verify-out=") {
            opts.verify_out = v.to_string();
        } else if let Some(v) = arg.strip_prefix("--verify-back-hwnd=") {
            opts.verify_back_hwnd = v.parse::<usize>().unwrap_or(0);
        } else if let Some(v) = arg.strip_prefix("--verify-new-hwnd=") {
            opts.verify_new_hwnd = v.parse::<usize>().unwrap_or(0);
        }
    }
    opts
}

fn main() {
    enable_per_monitor_v2_dpi();
    for arg in env::args().skip(1) {
        if let Some(out_path) = arg.strip_prefix("--verify-helper-win=") {
            self_test::run_verify_helper_window(out_path);
            return;
        }
    }
    let opts = parse_args();
    let paths = resolve_app_paths();

    let class_name = format!("AmbientBoardWindow_{}", paths.instance_hash);
    let no_activate = opts.start_hidden || !opts.verify_phase.is_empty();
    let Some(guard) = SingleInstanceGuard::acquire_or_wake(&paths.instance_hash, &class_name, no_activate) else {
        return;
    };

    unsafe {
        let _ = CoInitializeEx(ptr::null_mut(), COINIT_APARTMENTTHREADED);
    }

    let h_inst = unsafe { GetModuleHandleW(ptr::null()) };
    let core = AppCore::new(paths, opts, guard.wake_msg);

    if !create_desktop_window(core.clone(), h_inst) {
        unsafe { CoUninitialize() };
        std::process::exit(1);
    }

    if !initialize_webview(core.clone()) {
        core.borrow_mut().request_quit();
    }

    unsafe {
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        CoUninitialize();
    }
}
