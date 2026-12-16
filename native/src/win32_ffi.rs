#![allow(dead_code, non_snake_case, non_camel_case_types)]

use std::ffi::c_void;
use std::ptr;

pub type BOOL = i32;
pub type BYTE = u8;
pub type WORD = u16;
pub type DWORD = u32;
pub type UINT = u32;
pub type ATOM = u16;
pub type HRESULT = i32;
pub type WPARAM = usize;
pub type LPARAM = isize;
pub type LRESULT = isize;
pub type HWND = *mut c_void;
pub type HINSTANCE = *mut c_void;
pub type HMODULE = *mut c_void;
pub type HICON = *mut c_void;
pub type HCURSOR = *mut c_void;
pub type HBRUSH = *mut c_void;
pub type HMENU = *mut c_void;
pub type HDC = *mut c_void;
pub type HANDLE = *mut c_void;
pub type HMONITOR = *mut c_void;
pub type HINTERNET = *mut c_void;
pub type HWINEVENTHOOK = *mut c_void;
pub type HRAWINPUT = *mut c_void;
pub type LPCWSTR = *const u16;
pub type LPWSTR = *mut u16;
pub type LPCSTR = *const u8;

pub const S_OK: HRESULT = 0;
pub const E_FAIL: HRESULT = 0x80004005u32 as i32;
pub const E_NOINTERFACE: HRESULT = 0x80004002u32 as i32;
pub const E_POINTER: HRESULT = 0x80004003u32 as i32;

pub const ERROR_ALREADY_EXISTS: DWORD = 183;
pub const ERROR_INSUFFICIENT_BUFFER: DWORD = 122;

pub const CS_HREDRAW: UINT = 0x0002;
pub const CS_VREDRAW: UINT = 0x0001;
pub const WS_POPUP: DWORD = 0x80000000;
pub const WS_VISIBLE: DWORD = 0x10000000;
pub const WS_MINIMIZE: DWORD = 0x20000000;
pub const WS_CAPTION: DWORD = 0x00C00000;
pub const WS_THICKFRAME: DWORD = 0x00040000;
pub const WS_EX_TOOLWINDOW: DWORD = 0x00000080;
pub const WS_EX_LAYERED: DWORD = 0x00080000;
pub const WS_EX_TRANSPARENT: DWORD = 0x00000020;
pub const WS_EX_APPWINDOW: DWORD = 0x00040000;
pub const WS_EX_TOPMOST: DWORD = 0x00000008;
pub const WS_EX_NOACTIVATE: DWORD = 0x08000000;

pub const LWA_ALPHA: DWORD = 0x00000002;
pub const GWLP_HWNDPARENT: i32 = -8;
pub const GWL_STYLE: i32 = -16;
pub const GWL_EXSTYLE: i32 = -20;
pub const GWLP_USERDATA: i32 = -21;

pub const SW_HIDE: i32 = 0;
pub const SW_SHOWNORMAL: i32 = 1;
pub const SW_SHOWNOACTIVATE: i32 = 4;
pub const SW_SHOW: i32 = 5;
pub const SW_RESTORE: i32 = 9;

pub const HWND_TOP: HWND = 0isize as HWND;
pub const HWND_BOTTOM: HWND = 1isize as HWND;
pub const HWND_TOPMOST: HWND = (-1isize) as HWND;
pub const HWND_NOTOPMOST: HWND = (-2isize) as HWND;

pub const SWP_NOSIZE: UINT = 0x0001;
pub const SWP_NOMOVE: UINT = 0x0002;
pub const SWP_NOZORDER: UINT = 0x0004;
pub const SWP_NOACTIVATE: UINT = 0x0010;
pub const SWP_FRAMECHANGED: UINT = 0x0020;
pub const SWP_SHOWWINDOW: UINT = 0x0040;
pub const SWP_NOOWNERZORDER: UINT = 0x0200;

pub const WM_NULL: UINT = 0x0000;
pub const WM_NCCREATE: UINT = 0x0081;
pub const WM_CREATE: UINT = 0x0001;
pub const WM_DESTROY: UINT = 0x0002;
pub const WM_SIZE: UINT = 0x0005;
pub const WM_ACTIVATE: UINT = 0x0006;
pub const WA_INACTIVE: usize = 0;
pub const GW_HWNDFIRST: UINT = 0;
pub const GW_HWNDNEXT: UINT = 2;
pub const GW_HWNDPREV: UINT = 3;
pub const GW_OWNER: UINT = 4;
pub const GA_ROOT: UINT = 2;
pub const WM_CLOSE: UINT = 0x0010;
pub const WM_QUERYENDSESSION: UINT = 0x0011;
pub const WM_ENDSESSION: UINT = 0x0016;
pub const WM_ERASEBKGND: UINT = 0x0014;
pub const WM_SETTINGCHANGE: UINT = 0x001A;
pub const WM_WINDOWPOSCHANGING: UINT = 0x0046;
pub const WM_WINDOWPOSCHANGED: UINT = 0x0047;
pub const WM_DISPLAYCHANGE: UINT = 0x007E;
pub const WM_COMMAND: UINT = 0x0111;
pub const WM_SYSCOMMAND: UINT = 0x0112;
pub const SC_MINIMIZE: usize = 0xF020;
pub const WM_TIMER: UINT = 0x0113;
pub const WM_INPUT: UINT = 0x00FF;
pub const WM_LBUTTONUP: UINT = 0x0202;
pub const WM_LBUTTONDBLCLK: UINT = 0x0203;
pub const WM_RBUTTONUP: UINT = 0x0205;
pub const WM_CONTEXTMENU: UINT = 0x007B;
pub const WM_DPICHANGED: UINT = 0x02E0;
pub const WM_HOTKEY: UINT = 0x0312;
pub const WM_APP: UINT = 0x8000;

pub const WM_APP_TRAY: UINT = WM_APP + 101;
pub const WM_APP_QUIT: UINT = WM_APP + 102;
pub const WM_APP_HTTP_RESULT: UINT = WM_APP + 103;
pub const WM_APP_FG_CHANGED: UINT = WM_APP + 104;
pub const WM_APP_HELPER_RAISE: UINT = WM_APP + 250;
pub const WM_APP_HELPER_HIDE: UINT = WM_APP + 251;
pub const NIN_SELECT: UINT = 0x0400;
pub const NIN_KEYSELECT: UINT = 0x0401;

pub const IDI_APP_ICON: WORD = 101;
pub const IDM_TRAY_SHOW: UINT = 2001;
pub const IDM_TRAY_HIDE: UINT = 2002;
pub const IDM_TRAY_DATADIR: UINT = 2003;
pub const IDM_TRAY_QUIT: UINT = 2004;
pub const IDM_TRAY_PLUGINS: UINT = 2005;
pub const IDM_TRAY_LAYER_DESKTOP: UINT = 2006;
pub const IDM_TRAY_LAYER_OVERLAY: UINT = 2007;
pub const IDM_TRAY_LAYER_NORMAL: UINT = 2008;
pub const IDM_TRAY_TOPMOST: UINT = 2009;
pub const IDM_TRAY_SETTINGS: UINT = 2010;
pub const IDM_TRAY_LAYER_DYNAMIC: UINT = 2011;
pub const IDM_TRAY_CLICK_THROUGH: UINT = 2012;
pub const IDM_TRAY_SHORTCUTS: UINT = 2013;
pub const IDM_TRAY_TASKBAR: UINT = 2014;

pub const IMAGE_ICON: UINT = 1;
pub const LR_DEFAULTCOLOR: UINT = 0x0000;
pub const IDC_ARROW: LPCWSTR = 32512usize as LPCWSTR;
pub const IDI_APPLICATION: LPCWSTR = 32512usize as LPCWSTR;
pub const BLACK_BRUSH: i32 = 4;

pub const SPI_GETWORKAREA: UINT = 0x0030;
pub const MONITOR_DEFAULTTOPRIMARY: DWORD = 1;
pub const MONITOR_DEFAULTTONEAREST: DWORD = 2;

pub const DWMWA_EXTENDED_FRAME_BOUNDS: DWORD = 9;
pub const DWMWA_CLOAKED: DWORD = 14;
pub const DWMWA_USE_IMMERSIVE_DARK_MODE: DWORD = 20;
pub const DWMWA_SYSTEMBACKDROP_TYPE: DWORD = 38;

pub const RID_INPUT: UINT = 0x10000003;
pub const RIM_TYPEMOUSE: DWORD = 0;
pub const RIDEV_REMOVE: DWORD = 0x00000001;
pub const RIDEV_INPUTSINK: DWORD = 0x00000100;
pub const RI_MOUSE_LEFT_BUTTON_DOWN: WORD = 0x0001;
pub const RI_MOUSE_LEFT_BUTTON_UP: WORD = 0x0002;
pub const RI_MOUSE_RIGHT_BUTTON_DOWN: WORD = 0x0004;
pub const RI_MOUSE_RIGHT_BUTTON_UP: WORD = 0x0008;
pub const RI_MOUSE_MIDDLE_BUTTON_DOWN: WORD = 0x0010;
pub const RI_MOUSE_MIDDLE_BUTTON_UP: WORD = 0x0020;
pub const RI_MOUSE_BUTTON_4_DOWN: WORD = 0x0040;
pub const RI_MOUSE_BUTTON_4_UP: WORD = 0x0080;
pub const RI_MOUSE_BUTTON_5_DOWN: WORD = 0x0100;
pub const RI_MOUSE_BUTTON_5_UP: WORD = 0x0200;

pub const VK_LBUTTON: i32 = 0x01;
pub const VK_RBUTTON: i32 = 0x02;
pub const VK_MBUTTON: i32 = 0x04;
pub const VK_XBUTTON1: i32 = 0x05;
pub const VK_XBUTTON2: i32 = 0x06;

pub const EVENT_SYSTEM_FOREGROUND: DWORD = 0x0003;
pub const WINEVENT_OUTOFCONTEXT: DWORD = 0x0000;
pub const WINEVENT_SKIPOWNPROCESS: DWORD = 0x0002;

pub const MOD_ALT: UINT = 0x0001;
pub const MOD_CONTROL: UINT = 0x0002;
pub const MOD_SHIFT: UINT = 0x0004;
pub const MOD_WIN: UINT = 0x0008;
pub const MOD_NOREPEAT: UINT = 0x4000;

pub const NIM_ADD: DWORD = 0x00000000;
pub const NIM_MODIFY: DWORD = 0x00000001;
pub const NIM_DELETE: DWORD = 0x00000002;
pub const NIF_MESSAGE: UINT = 0x00000001;
pub const NIF_ICON: UINT = 0x00000002;
pub const NIF_TIP: UINT = 0x00000004;
pub const MF_STRING: UINT = 0x00000000;
pub const MF_SEPARATOR: UINT = 0x00000800;
pub const MF_CHECKED: UINT = 0x00000008;
pub const TPM_RIGHTBUTTON: UINT = 0x0002;
pub const TPM_BOTTOMALIGN: UINT = 0x0020;

pub const COINIT_APARTMENTTHREADED: DWORD = 0x2;
pub const CLSCTX_INPROC_SERVER: DWORD = 0x1;
pub const KF_FLAG_CREATE: DWORD = 0x00008000;
pub const BCRYPT_USE_SYSTEM_PREFERRED_RNG: DWORD = 0x00000002;
pub const PROCESS_QUERY_LIMITED_INFORMATION: DWORD = 0x1000;
pub const SYNCHRONIZE: DWORD = 0x00100000;

pub const WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY: DWORD = 4;
pub const WINHTTP_FLAG_SECURE: DWORD = 0x00800000;
pub const WINHTTP_OPTION_REDIRECT_POLICY: DWORD = 88;
pub const WINHTTP_OPTION_REDIRECT_POLICY_NEVER: DWORD = 0;
pub const WINHTTP_QUERY_STATUS_CODE: DWORD = 19;
pub const WINHTTP_QUERY_LOCATION: DWORD = 33;
pub const WINHTTP_QUERY_FLAG_NUMBER: DWORD = 0x20000000;
pub const INTERNET_SCHEME_HTTP: i32 = 1;
pub const INTERNET_SCHEME_HTTPS: i32 = 2;

#[repr(C)]
#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub struct GUID {
    pub data1: u32,
    pub data2: u16,
    pub data3: u16,
    pub data4: [u8; 8],
}

impl GUID {
    pub const fn from_u128(v: u128) -> Self {
        Self {
            data1: (v >> 96) as u32,
            data2: (v >> 80) as u16,
            data3: (v >> 64) as u16,
            data4: (v as u64).to_be_bytes(),
        }
    }
}

pub const IID_IUNKNOWN: GUID = GUID::from_u128(0x00000000_0000_0000_C000_000000000046);
pub const CLSID_TASKBAR_LIST: GUID = GUID::from_u128(0x56FDF344_FD6D_11D0_958A_006097C9A090);
pub const IID_ITASKBAR_LIST: GUID = GUID::from_u128(0x56FDF342_FD6D_11D0_958A_006097C9A090);
pub const FOLDERID_ROAMING_APPDATA: GUID = GUID::from_u128(0x3EB685DB_65F9_4CF6_A03A_E3EF65729F3D);
pub const FOLDERID_LOCAL_APPDATA: GUID = GUID::from_u128(0xF1B32785_6FBA_4FCF_9D55_7B8E7F157091);

#[repr(C)]
#[derive(Copy, Clone, Default, Debug)]
pub struct POINT {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
#[derive(Copy, Clone, Default, Debug)]
pub struct RECT {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
#[derive(Copy, Clone, Default)]
pub struct MARGINS {
    pub cxLeftWidth: i32,
    pub cxRightWidth: i32,
    pub cyTopHeight: i32,
    pub cyBottomHeight: i32,
}

#[repr(C)]
#[derive(Copy, Clone)]
pub struct MONITORINFO {
    pub cbSize: DWORD,
    pub rcMonitor: RECT,
    pub rcWork: RECT,
    pub dwFlags: DWORD,
}

#[repr(C)]
pub struct WINDOWPOS {
    pub hwnd: HWND,
    pub hwndInsertAfter: HWND,
    pub x: i32,
    pub y: i32,
    pub cx: i32,
    pub cy: i32,
    pub flags: UINT,
}

#[repr(C)]
pub struct CREATESTRUCTW {
    pub lpCreateParams: *mut c_void,
    pub hInstance: HINSTANCE,
    pub hMenu: HMENU,
    pub hwndParent: HWND,
    pub cy: i32,
    pub cx: i32,
    pub y: i32,
    pub x: i32,
    pub style: i32,
    pub lpszName: LPCWSTR,
    pub lpszClass: LPCWSTR,
    pub dwExStyle: DWORD,
}

pub type WNDPROC = unsafe extern "system" fn(HWND, UINT, WPARAM, LPARAM) -> LRESULT;
pub type WNDENUMPROC = unsafe extern "system" fn(HWND, LPARAM) -> BOOL;
pub type WINEVENTPROC = unsafe extern "system" fn(HWINEVENTHOOK, DWORD, HWND, i32, i32, DWORD, DWORD);

#[repr(C)]
#[derive(Copy, Clone)]
pub struct RAWINPUTDEVICE {
    pub usUsagePage: WORD,
    pub usUsage: WORD,
    pub dwFlags: DWORD,
    pub hwndTarget: HWND,
}

#[repr(C)]
#[derive(Copy, Clone)]
pub struct RAWINPUTHEADER {
    pub dwType: DWORD,
    pub dwSize: DWORD,
    pub hDevice: HANDLE,
    pub wParam: WPARAM,
}

#[repr(C)]
#[derive(Copy, Clone)]
pub struct RAWMOUSE {
    pub usFlags: WORD,
    pub _pad: WORD,
    pub usButtonFlags: WORD,
    pub usButtonData: WORD,
    pub ulRawButtons: DWORD,
    pub lLastX: i32,
    pub lLastY: i32,
    pub ulExtraInformation: DWORD,
}

#[repr(C)]
#[derive(Copy, Clone)]
pub struct RAWINPUTMOUSE {
    pub header: RAWINPUTHEADER,
    pub mouse: RAWMOUSE,
}

#[repr(C)]
pub struct WNDCLASSEXW {
    pub cbSize: UINT,
    pub style: UINT,
    pub lpfnWndProc: Option<WNDPROC>,
    pub cbClsExtra: i32,
    pub cbWndExtra: i32,
    pub hInstance: HINSTANCE,
    pub hIcon: HICON,
    pub hCursor: HCURSOR,
    pub hbrBackground: HBRUSH,
    pub lpszMenuName: LPCWSTR,
    pub lpszClassName: LPCWSTR,
    pub hIconSm: HICON,
}

#[repr(C)]
pub struct MSG {
    pub hwnd: HWND,
    pub message: UINT,
    pub wParam: WPARAM,
    pub lParam: LPARAM,
    pub time: DWORD,
    pub pt: POINT,
}

#[repr(C)]
pub struct NOTIFYICONDATAW {
    pub cbSize: DWORD,
    pub hWnd: HWND,
    pub uID: UINT,
    pub uFlags: UINT,
    pub uCallbackMessage: UINT,
    pub hIcon: HICON,
    pub szTip: [u16; 128],
    pub dwState: DWORD,
    pub dwStateMask: DWORD,
    pub szInfo: [u16; 256],
    pub uTimeoutOrVersion: UINT,
    pub szInfoTitle: [u16; 64],
    pub dwInfoFlags: DWORD,
    pub guidItem: GUID,
    pub hBalloonIcon: HICON,
}

#[repr(C)]
pub struct URL_COMPONENTSW {
    pub dwStructSize: DWORD,
    pub lpszScheme: LPWSTR,
    pub dwSchemeLength: DWORD,
    pub nScheme: i32,
    pub lpszHostName: LPWSTR,
    pub dwHostNameLength: DWORD,
    pub nPort: WORD,
    pub lpszUserName: LPWSTR,
    pub dwUserNameLength: DWORD,
    pub lpszPassword: LPWSTR,
    pub dwPasswordLength: DWORD,
    pub lpszUrlPath: LPWSTR,
    pub dwUrlPathLength: DWORD,
    pub lpszExtraInfo: LPWSTR,
    pub dwExtraInfoLength: DWORD,
}

extern "system" {
    pub fn GetModuleHandleW(lpModuleName: LPCWSTR) -> HMODULE;
    pub fn GetModuleFileNameW(hModule: HMODULE, lpFilename: LPWSTR, nSize: DWORD) -> DWORD;
    pub fn LoadLibraryW(lpLibFileName: LPCWSTR) -> HMODULE;
    pub fn FreeLibrary(hLibModule: HMODULE) -> BOOL;
    pub fn GetProcAddress(hModule: HMODULE, lpProcName: LPCSTR) -> *mut c_void;
    pub fn GetLastError() -> DWORD;
    pub fn GetTickCount64() -> u64;
    pub fn Sleep(dwMilliseconds: DWORD);
    pub fn CreateMutexW(lpMutexAttributes: *mut c_void, bInitialOwner: BOOL, lpName: LPCWSTR) -> HANDLE;
    pub fn ReleaseMutex(hMutex: HANDLE) -> BOOL;
    pub fn CloseHandle(hObject: HANDLE) -> BOOL;
    pub fn OpenProcess(dwDesiredAccess: DWORD, bInheritHandle: BOOL, dwProcessId: DWORD) -> HANDLE;
    pub fn QueryFullProcessImageNameW(hProcess: HANDLE, dwFlags: DWORD, lpExeName: LPWSTR, lpdwSize: *mut DWORD) -> BOOL;
    pub fn WaitForSingleObject(hHandle: HANDLE, dwMilliseconds: DWORD) -> DWORD;

    pub fn RegisterClassExW(lpwcx: *const WNDCLASSEXW) -> ATOM;
    pub fn RegisterWindowMessageW(lpString: LPCWSTR) -> UINT;
    pub fn CreateWindowExW(
        dwExStyle: DWORD, lpClassName: LPCWSTR, lpWindowName: LPCWSTR, dwStyle: DWORD,
        X: i32, Y: i32, nWidth: i32, nHeight: i32, hWndParent: HWND, hMenu: HMENU,
        hInstance: HINSTANCE, lpParam: *mut c_void,
    ) -> HWND;
    pub fn DestroyWindow(hWnd: HWND) -> BOOL;
    pub fn DefWindowProcW(hWnd: HWND, Msg: UINT, wParam: WPARAM, lParam: LPARAM) -> LRESULT;
    pub fn GetMessageW(lpMsg: *mut MSG, hWnd: HWND, wMsgFilterMin: UINT, wMsgFilterMax: UINT) -> BOOL;
    pub fn TranslateMessage(lpMsg: *const MSG) -> BOOL;
    pub fn DispatchMessageW(lpMsg: *const MSG) -> LRESULT;
    pub fn PostQuitMessage(nExitCode: i32);
    pub fn PostMessageW(hWnd: HWND, Msg: UINT, wParam: WPARAM, lParam: LPARAM) -> BOOL;
    pub fn SendMessageW(hWnd: HWND, Msg: UINT, wParam: WPARAM, lParam: LPARAM) -> LRESULT;
    pub fn ShowWindow(hWnd: HWND, nCmdShow: i32) -> BOOL;
    pub fn UpdateWindow(hWnd: HWND) -> BOOL;
    pub fn IsWindow(hWnd: HWND) -> BOOL;
    pub fn IsWindowVisible(hWnd: HWND) -> BOOL;
    pub fn IsChild(hWndParent: HWND, hWnd: HWND) -> BOOL;
    pub fn IsIconic(hWnd: HWND) -> BOOL;
    pub fn SetForegroundWindow(hWnd: HWND) -> BOOL;
    pub fn GetForegroundWindow() -> HWND;
    pub fn GetWindow(hWnd: HWND, uCmd: UINT) -> HWND;
    pub fn AllowSetForegroundWindow(dwProcessId: DWORD) -> BOOL;
    pub fn BringWindowToTop(hWnd: HWND) -> BOOL;
    pub fn SetWindowTextW(hWnd: HWND, lpString: LPCWSTR) -> BOOL;
    pub fn SetWindowPos(hWnd: HWND, hWndInsertAfter: HWND, X: i32, Y: i32, cx: i32, cy: i32, uFlags: UINT) -> BOOL;
    pub fn GetClientRect(hWnd: HWND, lpRect: *mut RECT) -> BOOL;
    pub fn GetWindowRect(hWnd: HWND, lpRect: *mut RECT) -> BOOL;
    pub fn GetWindowLongW(hWnd: HWND, nIndex: i32) -> i32;
    pub fn SetWindowLongW(hWnd: HWND, nIndex: i32, dwNewLong: i32) -> i32;
    pub fn GetWindowLongPtrW(hWnd: HWND, nIndex: i32) -> isize;
    pub fn SetWindowLongPtrW(hWnd: HWND, nIndex: i32, dwNewLong: isize) -> isize;
    pub fn SetLayeredWindowAttributes(hwnd: HWND, crKey: DWORD, bAlpha: BYTE, dwFlags: DWORD) -> BOOL;
    pub fn GetLayeredWindowAttributes(hwnd: HWND, pcrKey: *mut DWORD, pbAlpha: *mut BYTE, pdwFlags: *mut DWORD) -> BOOL;
    pub fn FindWindowW(lpClassName: LPCWSTR, lpWindowName: LPCWSTR) -> HWND;
    pub fn FindWindowExW(hWndParent: HWND, hWndChildAfter: HWND, lpszClass: LPCWSTR, lpszWindow: LPCWSTR) -> HWND;
    pub fn EnumWindows(lpEnumFunc: WNDENUMPROC, lParam: LPARAM) -> BOOL;
    pub fn GetClassNameW(hWnd: HWND, lpClassName: LPWSTR, nMaxCount: i32) -> i32;
    pub fn GetShellWindow() -> HWND;
    pub fn GetAncestor(hwnd: HWND, gaFlags: UINT) -> HWND;
    pub fn GetParent(hWnd: HWND) -> HWND;
    pub fn GetWindowThreadProcessId(hWnd: HWND, lpdwProcessId: *mut DWORD) -> DWORD;
    pub fn SetTimer(hWnd: HWND, nIDEvent: usize, uElapse: UINT, lpTimerFunc: *mut c_void) -> usize;
    pub fn KillTimer(hWnd: HWND, uIDEvent: usize) -> BOOL;
    pub fn RegisterHotKey(hWnd: HWND, id: i32, fsModifiers: UINT, vk: UINT) -> BOOL;
    pub fn UnregisterHotKey(hWnd: HWND, id: i32) -> BOOL;
    pub fn SystemParametersInfoW(uiAction: UINT, uiParam: UINT, pvParam: *mut c_void, fWinIni: UINT) -> BOOL;
    pub fn MonitorFromPoint(pt: POINT, dwFlags: DWORD) -> HMONITOR;
    pub fn GetMonitorInfoW(hMonitor: HMONITOR, lpmi: *mut MONITORINFO) -> BOOL;
    pub fn GetCursorPos(lpPoint: *mut POINT) -> BOOL;
    pub fn ScreenToClient(hWnd: HWND, lpPoint: *mut POINT) -> BOOL;
    pub fn GetAsyncKeyState(vKey: i32) -> i16;
    pub fn RegisterRawInputDevices(pRawInputDevices: *const RAWINPUTDEVICE, uiNumDevices: UINT, cbSize: UINT) -> BOOL;
    pub fn GetRawInputData(hRawInput: HRAWINPUT, uiCommand: UINT, pData: *mut c_void, pcbSize: *mut UINT, cbSizeHeader: UINT) -> UINT;
    pub fn SetWinEventHook(
        eventMin: DWORD,
        eventMax: DWORD,
        hmodWinEventProc: HMODULE,
        pfnWinEventProc: Option<WINEVENTPROC>,
        idProcess: DWORD,
        idThread: DWORD,
        dwFlags: DWORD,
    ) -> HWINEVENTHOOK;
    pub fn UnhookWinEvent(hWinEventHook: HWINEVENTHOOK) -> BOOL;
    pub fn LoadCursorW(hInstance: HINSTANCE, lpCursorName: LPCWSTR) -> HCURSOR;
    pub fn LoadIconW(hInstance: HINSTANCE, lpIconName: LPCWSTR) -> HICON;
    pub fn LoadImageW(hInst: HINSTANCE, name: LPCWSTR, r#type: UINT, cx: i32, cy: i32, fuLoad: UINT) -> HANDLE;
    pub fn DestroyIcon(hIcon: HICON) -> BOOL;
    pub fn CreatePopupMenu() -> HMENU;
    pub fn AppendMenuW(hMenu: HMENU, uFlags: UINT, uIDNewItem: usize, lpNewItem: LPCWSTR) -> BOOL;
    pub fn TrackPopupMenu(hMenu: HMENU, uFlags: UINT, x: i32, y: i32, nReserved: i32, hWnd: HWND, prcRect: *const RECT) -> BOOL;
    pub fn DestroyMenu(hMenu: HMENU) -> BOOL;
    pub fn MessageBoxW(hWnd: HWND, lpText: LPCWSTR, lpCaption: LPCWSTR, uType: UINT) -> i32;

    pub fn GetStockObject(i: i32) -> HBRUSH;
    pub fn FillRect(hDC: HDC, lprc: *const RECT, hbr: HBRUSH) -> i32;

    pub fn Shell_NotifyIconW(dwMessage: DWORD, lpData: *mut NOTIFYICONDATAW) -> BOOL;
    pub fn ShellExecuteW(hwnd: HWND, lpOperation: LPCWSTR, lpFile: LPCWSTR, lpParameters: LPCWSTR, lpDirectory: LPCWSTR, nShowCmd: i32) -> HINSTANCE;
    pub fn SHGetKnownFolderPath(rfid: *const GUID, dwFlags: DWORD, hToken: HANDLE, ppszPath: *mut LPWSTR) -> HRESULT;

    pub fn CoInitializeEx(pvReserved: *mut c_void, dwCoInit: DWORD) -> HRESULT;
    pub fn CoCreateInstance(
        rclsid: *const GUID,
        pUnkOuter: *mut c_void,
        dwClsContext: DWORD,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> HRESULT;
    pub fn CoUninitialize();
    pub fn CoTaskMemFree(pv: *mut c_void);

    pub fn DwmExtendFrameIntoClientArea(hWnd: HWND, pMarInset: *const MARGINS) -> HRESULT;
    pub fn DwmSetWindowAttribute(hwnd: HWND, dwAttribute: DWORD, pvAttribute: *const c_void, cbAttribute: DWORD) -> HRESULT;
    pub fn DwmGetWindowAttribute(hwnd: HWND, dwAttribute: DWORD, pvAttribute: *mut c_void, cbAttribute: DWORD) -> HRESULT;

    pub fn BCryptGenRandom(hAlgorithm: *mut c_void, pbBuffer: *mut u8, cbBuffer: DWORD, dwFlags: DWORD) -> i32;

    pub fn WinHttpCrackUrl(pwszUrl: LPCWSTR, dwUrlLength: DWORD, dwFlags: DWORD, lpUrlComponents: *mut URL_COMPONENTSW) -> BOOL;
    pub fn WinHttpOpen(pszAgentW: LPCWSTR, dwAccessType: DWORD, pszProxyW: LPCWSTR, pszProxyBypassW: LPCWSTR, dwFlags: DWORD) -> HINTERNET;
    pub fn WinHttpSetTimeouts(hInternet: HINTERNET, nResolve: i32, nConnect: i32, nSend: i32, nReceive: i32) -> BOOL;
    pub fn WinHttpConnect(hSession: HINTERNET, pswzServerName: LPCWSTR, nServerPort: WORD, dwReserved: DWORD) -> HINTERNET;
    pub fn WinHttpOpenRequest(hConnect: HINTERNET, pwszVerb: LPCWSTR, pwszObjectName: LPCWSTR, pwszVersion: LPCWSTR, pwszReferrer: LPCWSTR, ppwszAcceptTypes: *const LPCWSTR, dwFlags: DWORD) -> HINTERNET;
    pub fn WinHttpSetOption(hInternet: HINTERNET, dwOption: DWORD, lpBuffer: *const c_void, dwBufferLength: DWORD) -> BOOL;
    pub fn WinHttpSendRequest(hRequest: HINTERNET, lpszHeaders: LPCWSTR, dwHeadersLength: DWORD, lpOptional: *mut c_void, dwOptionalLength: DWORD, dwTotalLength: DWORD, dwContext: usize) -> BOOL;
    pub fn WinHttpReceiveResponse(hRequest: HINTERNET, lpReserved: *mut c_void) -> BOOL;
    pub fn WinHttpQueryHeaders(hRequest: HINTERNET, dwInfoLevel: DWORD, pwszName: LPCWSTR, lpBuffer: *mut c_void, lpdwBufferLength: *mut DWORD, lpdwIndex: *mut DWORD) -> BOOL;
    pub fn WinHttpQueryDataAvailable(hRequest: HINTERNET, lpdwNumberOfBytesAvailable: *mut DWORD) -> BOOL;
    pub fn WinHttpReadData(hRequest: HINTERNET, lpBuffer: *mut c_void, dwNumberOfBytesToRead: DWORD, lpdwNumberOfBytesRead: *mut DWORD) -> BOOL;
    pub fn WinHttpCloseHandle(hInternet: HINTERNET) -> BOOL;
}

pub fn to_wide(s: &str) -> Vec<u16> {
    let mut v: Vec<u16> = s.encode_utf16().collect();
    v.push(0);
    v
}

pub unsafe fn from_wide_ptr(ptr: LPCWSTR) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while *ptr.add(len) != 0 {
        len += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len))
}

pub fn enable_per_monitor_v2_dpi() {
    unsafe {
        let user32 = GetModuleHandleW(to_wide("user32.dll").as_ptr());
        if user32.is_null() {
            return;
        }
        let proc = GetProcAddress(user32, b"SetProcessDpiAwarenessContext\0".as_ptr());
        if !proc.is_null() {
            let f: unsafe extern "system" fn(*mut c_void) -> BOOL = std::mem::transmute(proc);
            let _ = f((-4isize) as *mut c_void);
        }
    }
}

pub fn null_w() -> LPCWSTR {
    ptr::null()
}
