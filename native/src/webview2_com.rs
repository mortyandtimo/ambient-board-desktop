#![allow(dead_code, non_snake_case, non_camel_case_types)]

use crate::win32_ffi::*;
use std::ffi::c_void;
use std::ptr;
use std::sync::atomic::{AtomicU32, Ordering};

// Exact IIDs verified against third_party/webview2/sdk/build/native/include/WebView2.h
pub const IID_ENV_COMPLETED: GUID = GUID::from_u128(0x4e8a3389_c9d8_4bd2_b6b5_124fee6cc14d);
pub const IID_CTRL_COMPLETED: GUID = GUID::from_u128(0x6c4819f3_c9b7_4260_8127_c9f5bde7f68c);
pub const IID_ADD_SCRIPT_COMPLETED: GUID = GUID::from_u128(0xb99369f3_9b11_47b5_bc6f_8e7895fcea17);
pub const IID_EXEC_SCRIPT_COMPLETED: GUID = GUID::from_u128(0x49511172_cc67_4bca_9923_137112f4c4cc);
pub const IID_NAV_STARTING: GUID = GUID::from_u128(0x9adbe429_f36d_432b_9ddc_f8881fbd76e3);
pub const IID_NEW_WINDOW: GUID = GUID::from_u128(0xd4c185fe_c81c_4989_97af_2d3fa7ab5651);
pub const IID_WEB_MSG: GUID = GUID::from_u128(0x57213f19_00e6_49fa_8e07_898ea01ecbd2);

pub const IID_CONTROLLER2: GUID = GUID::from_u128(0xc979903e_d4ca_4228_92eb_47ee3fa96eab);
pub const IID_WEBVIEW2_3: GUID = GUID::from_u128(0xa0d6df20_3b92_416d_aa0c_437a9c727857);

pub const COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW: i32 = 1;

#[repr(C)]
#[derive(Copy, Clone, Debug)]
pub struct CoreWebView2Color {
    pub a: u8,
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
pub struct EventRegistrationToken {
    pub value: i64,
}

pub type CreateEnvWithOptionsFn = unsafe extern "system" fn(
    browser_exe: LPCWSTR,
    user_data_dir: LPCWSTR,
    env_options: *mut c_void,
    handler: *mut c_void,
) -> HRESULT;

#[inline]
unsafe fn vtable_slot(obj: *mut c_void, slot: usize) -> *const c_void {
    let vt = *(obj as *const *const *const c_void);
    *vt.add(slot)
}

pub unsafe fn com_query_interface(obj: *mut c_void, iid: &GUID) -> *mut c_void {
    if obj.is_null() {
        return ptr::null_mut();
    }
    let f: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(obj, 0));
    let mut out: *mut c_void = ptr::null_mut();
    if f(obj, iid as *const GUID, &mut out) == S_OK {
        out
    } else {
        ptr::null_mut()
    }
}

pub unsafe fn com_add_ref(obj: *mut c_void) {
    if !obj.is_null() {
        let f: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(vtable_slot(obj, 1));
        f(obj);
    }
}

pub unsafe fn com_release(obj: *mut c_void) {
    if !obj.is_null() {
        let f: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(vtable_slot(obj, 2));
        f(obj);
    }
}

// --- ICoreWebView2Environment (slot 3 = CreateCoreWebView2Controller) ---
pub unsafe fn env_create_controller(env: *mut c_void, hwnd: HWND, handler: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, HWND, *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(env, 3));
    f(env, hwnd, handler)
}

// --- ICoreWebView2Controller & Controller2 ---
pub unsafe fn ctrl_put_visible(ctrl: *mut c_void, visible: bool) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT = std::mem::transmute(vtable_slot(ctrl, 4));
    f(ctrl, if visible { 1 } else { 0 })
}

pub unsafe fn ctrl_put_bounds(ctrl: *mut c_void, bounds: RECT) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, RECT) -> HRESULT = std::mem::transmute(vtable_slot(ctrl, 6));
    f(ctrl, bounds)
}

pub unsafe fn ctrl_notify_parent_pos_changed(ctrl: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void) -> HRESULT = std::mem::transmute(vtable_slot(ctrl, 23));
    f(ctrl)
}

pub unsafe fn ctrl_close(ctrl: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void) -> HRESULT = std::mem::transmute(vtable_slot(ctrl, 24));
    f(ctrl)
}

pub unsafe fn ctrl_get_webview(ctrl: *mut c_void) -> *mut c_void {
    let f: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(ctrl, 25));
    let mut out: *mut c_void = ptr::null_mut();
    if f(ctrl, &mut out) == S_OK { out } else { ptr::null_mut() }
}

pub unsafe fn ctrl_set_transparent_background(ctrl: *mut c_void) -> bool {
    let ctrl2 = com_query_interface(ctrl, &IID_CONTROLLER2);
    if ctrl2.is_null() {
        return false;
    }
    let f: unsafe extern "system" fn(*mut c_void, CoreWebView2Color) -> HRESULT =
        std::mem::transmute(vtable_slot(ctrl2, 27));
    let hr = f(ctrl2, CoreWebView2Color { a: 0, r: 0, g: 0, b: 0 });
    com_release(ctrl2);
    hr == S_OK
}

// --- ICoreWebView2, ICoreWebView2_3, ICoreWebView2Settings ---
pub unsafe fn wv_get_settings(wv: *mut c_void) -> *mut c_void {
    let f: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 3));
    let mut out: *mut c_void = ptr::null_mut();
    if f(wv, &mut out) == S_OK { out } else { ptr::null_mut() }
}

pub unsafe fn settings_put_bool(settings: *mut c_void, slot: usize, val: bool) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT = std::mem::transmute(vtable_slot(settings, slot));
    f(settings, if val { 1 } else { 0 })
}

pub unsafe fn wv_navigate(wv: *mut c_void, uri: &str) -> HRESULT {
    let w = to_wide(uri);
    let f: unsafe extern "system" fn(*mut c_void, LPCWSTR) -> HRESULT = std::mem::transmute(vtable_slot(wv, 5));
    f(wv, w.as_ptr())
}

pub unsafe fn wv_add_nav_starting(wv: *mut c_void, handler: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, *mut c_void, *mut EventRegistrationToken) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 7));
    let mut tok = EventRegistrationToken::default();
    f(wv, handler, &mut tok)
}

pub unsafe fn wv_add_script_on_doc_created(wv: *mut c_void, js: &str, handler: *mut c_void) -> HRESULT {
    let w = to_wide(js);
    let f: unsafe extern "system" fn(*mut c_void, LPCWSTR, *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 27));
    f(wv, w.as_ptr(), handler)
}

pub unsafe fn wv_execute_script(wv: *mut c_void, js: &str, handler: *mut c_void) -> HRESULT {
    let w = to_wide(js);
    let f: unsafe extern "system" fn(*mut c_void, LPCWSTR, *mut c_void) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 29));
    f(wv, w.as_ptr(), handler)
}

pub unsafe fn wv_post_json(wv: *mut c_void, json: &str) -> HRESULT {
    let w = to_wide(json);
    let f: unsafe extern "system" fn(*mut c_void, LPCWSTR) -> HRESULT = std::mem::transmute(vtable_slot(wv, 32));
    f(wv, w.as_ptr())
}

pub unsafe fn wv_add_web_message_received(wv: *mut c_void, handler: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, *mut c_void, *mut EventRegistrationToken) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 34));
    let mut tok = EventRegistrationToken::default();
    f(wv, handler, &mut tok)
}

pub unsafe fn wv_add_new_window_requested(wv: *mut c_void, handler: *mut c_void) -> HRESULT {
    let f: unsafe extern "system" fn(*mut c_void, *mut c_void, *mut EventRegistrationToken) -> HRESULT =
        std::mem::transmute(vtable_slot(wv, 44));
    let mut tok = EventRegistrationToken::default();
    f(wv, handler, &mut tok)
}

pub unsafe fn wv_set_virtual_host_mapping(wv: *mut c_void, host: &str, folder: &str) -> bool {
    let wv3 = com_query_interface(wv, &IID_WEBVIEW2_3);
    if wv3.is_null() {
        return false;
    }
    let hw = to_wide(host);
    let fw = to_wide(folder);
    let f: unsafe extern "system" fn(*mut c_void, LPCWSTR, LPCWSTR, i32) -> HRESULT =
        std::mem::transmute(vtable_slot(wv3, 71));
    let hr = f(wv3, hw.as_ptr(), fw.as_ptr(), COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
    com_release(wv3);
    hr == S_OK
}

// --- Event Args helpers ---
pub unsafe fn args_get_wide_string(args: *mut c_void, slot: usize) -> String {
    let f: unsafe extern "system" fn(*mut c_void, *mut LPWSTR) -> HRESULT = std::mem::transmute(vtable_slot(args, slot));
    let mut raw: LPWSTR = ptr::null_mut();
    if f(args, &mut raw) == S_OK && !raw.is_null() {
        let s = from_wide_ptr(raw);
        CoTaskMemFree(raw as *mut c_void);
        s
    } else {
        String::new()
    }
}

pub unsafe fn args_put_bool(args: *mut c_void, slot: usize, val: bool) {
    let f: unsafe extern "system" fn(*mut c_void, BOOL) -> HRESULT = std::mem::transmute(vtable_slot(args, slot));
    let _ = f(args, if val { 1 } else { 0 });
}

// --- Generic COM Callback Objects (Invoke(arg1, arg2)) ---
#[repr(C)]
struct HandlerVtbl<A, B> {
    query_interface: unsafe extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT,
    add_ref: unsafe extern "system" fn(*mut c_void) -> u32,
    release: unsafe extern "system" fn(*mut c_void) -> u32,
    invoke: unsafe extern "system" fn(*mut c_void, A, B) -> HRESULT,
}

#[repr(C)]
struct ComHandler<A, B, F: FnMut(A, B) -> HRESULT> {
    vtbl: *const HandlerVtbl<A, B>,
    iid: GUID,
    refs: AtomicU32,
    cb: F,
}

pub fn make_handler<A: Copy + 'static, B: Copy + 'static, F: FnMut(A, B) -> HRESULT + 'static>(
    iid: GUID,
    cb: F,
) -> *mut c_void {
    unsafe extern "system" fn qi<A, B, F: FnMut(A, B) -> HRESULT>(
        this: *mut c_void,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT {
        if ppv.is_null() {
            return E_POINTER;
        }
        let h = &*(this as *const ComHandler<A, B, F>);
        if !riid.is_null() && (*riid == IID_IUNKNOWN || *riid == h.iid) {
            *ppv = this;
            h.refs.fetch_add(1, Ordering::Relaxed);
            S_OK
        } else {
            *ppv = ptr::null_mut();
            E_NOINTERFACE
        }
    }
    unsafe extern "system" fn add_ref<A, B, F: FnMut(A, B) -> HRESULT>(this: *mut c_void) -> u32 {
        let h = &*(this as *const ComHandler<A, B, F>);
        h.refs.fetch_add(1, Ordering::Relaxed) + 1
    }
    unsafe extern "system" fn release<A, B, F: FnMut(A, B) -> HRESULT>(this: *mut c_void) -> u32 {
        let h = &*(this as *const ComHandler<A, B, F>);
        let prev = h.refs.fetch_sub(1, Ordering::AcqRel);
        if prev == 1 {
            drop(Box::from_raw(this as *mut ComHandler<A, B, F>));
            0
        } else {
            prev - 1
        }
    }
    unsafe extern "system" fn invoke<A, B, F: FnMut(A, B) -> HRESULT>(this: *mut c_void, a: A, b: B) -> HRESULT {
        let h = &mut *(this as *mut ComHandler<A, B, F>);
        (h.cb)(a, b)
    }

    let vtbl = Box::leak(Box::new(HandlerVtbl::<A, B> {
        query_interface: qi::<A, B, F>,
        add_ref: add_ref::<A, B, F>,
        release: release::<A, B, F>,
        invoke: invoke::<A, B, F>,
    }));
    let obj = Box::new(ComHandler {
        vtbl: vtbl as *const _,
        iid,
        refs: AtomicU32::new(1),
        cb,
    });
    Box::into_raw(obj) as *mut c_void
}
