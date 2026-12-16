use crate::win32_ffi::*;
use std::ffi::c_void;
use std::net::Ipv4Addr;
use std::ptr;
use std::thread;

const MAX_BODY_BYTES: usize = 1536 * 1024;
const TIMEOUT_MS: i32 = 8000;
const MAX_REDIRECTS: usize = 3;

pub struct HttpFetchResult {
    pub request_id: String,
    pub ok: bool,
    pub status: i32,
    pub body: String,
    pub error: String,
}

fn is_private_or_loopback_host(host_raw: &str) -> bool {
    let mut h = host_raw.trim().to_ascii_lowercase();
    if h.starts_with('[') && h.ends_with(']') && h.len() >= 2 {
        h = h[1..h.len() - 1].to_string();
    }
    if h.is_empty() || h == "localhost" || h == "::1" || h == "::" {
        return true;
    }
    if h.ends_with(".local") || h.ends_with(".localhost") {
        return true;
    }
    if h.starts_with("fe80:") || h.starts_with("fc") || h.starts_with("fd") {
        return true;
    }
    if let Some(mapped) = h.strip_prefix("::ffff:") {
        h = mapped.to_string();
    }
    if let Ok(ip) = h.parse::<Ipv4Addr>() {
        let [a, b, _, _] = ip.octets();
        if a == 0 || a == 10 || a == 127 {
            return true;
        }
        if a == 169 && b == 254 {
            return true;
        }
        if a == 192 && b == 168 {
            return true;
        }
        if a == 172 && (16..=31).contains(&b) {
            return true;
        }
        if a == 100 && (64..=127).contains(&b) {
            return true;
        }
    }
    false
}

struct CrackedUrl {
    scheme: i32,
    host: String,
    port: u16,
    path: String,
}

fn crack_safe_url(url: &str) -> Option<CrackedUrl> {
    if url.len() < 8 || url.len() > 2048 {
        return None;
    }
    let w = to_wide(url);
    let mut host_buf = [0u16; 256];
    let mut path_buf = [0u16; 1800];
    let mut uc = URL_COMPONENTSW {
        dwStructSize: std::mem::size_of::<URL_COMPONENTSW>() as DWORD,
        lpszScheme: ptr::null_mut(),
        dwSchemeLength: 0,
        nScheme: 0,
        lpszHostName: host_buf.as_mut_ptr(),
        dwHostNameLength: host_buf.len() as DWORD,
        nPort: 0,
        lpszUserName: ptr::null_mut(),
        dwUserNameLength: 0,
        lpszPassword: ptr::null_mut(),
        dwPasswordLength: 0,
        lpszUrlPath: path_buf.as_mut_ptr(),
        dwUrlPathLength: path_buf.len() as DWORD,
        lpszExtraInfo: ptr::null_mut(),
        dwExtraInfoLength: 0,
    };
    let ok = unsafe { WinHttpCrackUrl(w.as_ptr(), (w.len() - 1) as DWORD, 0, &mut uc) };
    if ok == 0 {
        return None;
    }
    if uc.nScheme != INTERNET_SCHEME_HTTPS && uc.nScheme != INTERNET_SCHEME_HTTP {
        return None;
    }
    let host = String::from_utf16_lossy(&host_buf[..uc.dwHostNameLength as usize]);
    if is_private_or_loopback_host(&host) {
        return None;
    }
    let mut path = String::from_utf16_lossy(&path_buf[..uc.dwUrlPathLength as usize]);
    if path.is_empty() {
        path = "/".to_string();
    }
    Some(CrackedUrl {
        scheme: uc.nScheme,
        host,
        port: uc.nPort,
        path,
    })
}

pub fn is_safe_http_url(url: &str) -> bool {
    crack_safe_url(url).is_some()
}

fn resolve_redirect(cur: &CrackedUrl, loc: &str) -> String {
    let lo = loc.to_ascii_lowercase();
    if lo.starts_with("https://") || lo.starts_with("http://") {
        return loc.to_string();
    }
    let proto = if cur.scheme == INTERNET_SCHEME_HTTPS { "https:" } else { "http:" };
    if loc.starts_with("//") {
        return format!("{}{}", proto, loc);
    }
    let def_port = (cur.scheme == INTERNET_SCHEME_HTTPS && cur.port == 443)
        || (cur.scheme == INTERNET_SCHEME_HTTP && cur.port == 80);
    let origin = if def_port {
        format!("{}//{}", proto, cur.host)
    } else {
        format!("{}//{}:{}", proto, cur.host, cur.port)
    };
    if loc.starts_with('/') {
        format!("{}{}", origin, loc)
    } else {
        format!("{}/{}", origin, loc)
    }
}

unsafe fn query_location_header(req: HINTERNET) -> Option<String> {
    let mut size: DWORD = 0;
    WinHttpQueryHeaders(req, WINHTTP_QUERY_LOCATION, ptr::null(), ptr::null_mut(), &mut size, ptr::null_mut());
    if GetLastError() != ERROR_INSUFFICIENT_BUFFER || size < 2 || size > 4096 {
        return None;
    }
    let mut buf = vec![0u16; (size as usize) / 2];
    let ok = WinHttpQueryHeaders(
        req,
        WINHTTP_QUERY_LOCATION,
        ptr::null(),
        buf.as_mut_ptr() as *mut c_void,
        &mut size,
        ptr::null_mut(),
    );
    if ok == 0 {
        return None;
    }
    while buf.last() == Some(&0) {
        buf.pop();
    }
    Some(String::from_utf16_lossy(&buf))
}

fn execute_get(request_id: String, initial_url: String) -> HttpFetchResult {
    let mut res = HttpFetchResult {
        request_id,
        ok: false,
        status: 0,
        body: String::new(),
        error: String::new(),
    };
    unsafe {
        let agent = to_wide("AmbientBoard/3.0 (Rust Windows Desktop Shell)");
        let session = WinHttpOpen(agent.as_ptr(), WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, ptr::null(), ptr::null(), 0);
        if session.is_null() {
            res.error = "网络会话初始化失败".to_string();
            return res;
        }
        WinHttpSetTimeouts(session, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS, TIMEOUT_MS);

        let mut cur_url = initial_url;
        for hop in 0..=MAX_REDIRECTS {
            let Some(cracked) = crack_safe_url(&cur_url) else {
                WinHttpCloseHandle(session);
                res.error = "无效或不允许的请求地址".to_string();
                return res;
            };
            let host_w = to_wide(&cracked.host);
            let conn = WinHttpConnect(session, host_w.as_ptr(), cracked.port, 0);
            if conn.is_null() {
                WinHttpCloseHandle(session);
                res.error = "无法连接到目标主机".to_string();
                return res;
            }
            let verb_w = to_wide("GET");
            let path_w = to_wide(&cracked.path);
            let flags = if cracked.scheme == INTERNET_SCHEME_HTTPS { WINHTTP_FLAG_SECURE } else { 0 };
            let req = WinHttpOpenRequest(conn, verb_w.as_ptr(), path_w.as_ptr(), ptr::null(), ptr::null(), ptr::null(), flags);
            if req.is_null() {
                WinHttpCloseHandle(conn);
                WinHttpCloseHandle(session);
                res.error = "创建 HTTP 请求失败".to_string();
                return res;
            }
            let no_redir = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
            WinHttpSetOption(req, WINHTTP_OPTION_REDIRECT_POLICY, &no_redir as *const _ as *const c_void, 4);

            let hdrs = to_wide("Accept: application/rss+xml, application/atom+xml, application/xml, application/json, text/xml, */*;q=0.5\r\n");
            let sent = WinHttpSendRequest(req, hdrs.as_ptr(), u32::MAX, ptr::null_mut(), 0, 0, 0) != 0
                && WinHttpReceiveResponse(req, ptr::null_mut()) != 0;
            if !sent {
                let err = GetLastError();
                WinHttpCloseHandle(req);
                WinHttpCloseHandle(conn);
                WinHttpCloseHandle(session);
                res.error = format!("请求超时或网络不可达 ({})", err);
                return res;
            }

            let mut status: DWORD = 0;
            let mut sz: DWORD = 4;
            WinHttpQueryHeaders(
                req,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                ptr::null(),
                &mut status as *mut _ as *mut c_void,
                &mut sz,
                ptr::null_mut(),
            );
            res.status = status as i32;

            if matches!(status, 301 | 302 | 303 | 307 | 308) {
                let loc = query_location_header(req);
                WinHttpCloseHandle(req);
                WinHttpCloseHandle(conn);
                match loc {
                    Some(l) if hop < MAX_REDIRECTS => {
                        cur_url = resolve_redirect(&cracked, &l);
                        continue;
                    }
                    _ => {
                        WinHttpCloseHandle(session);
                        res.error = "重定向次数过多或目标无效".to_string();
                        return res;
                    }
                }
            }

            if !(200..300).contains(&status) {
                WinHttpCloseHandle(req);
                WinHttpCloseHandle(conn);
                WinHttpCloseHandle(session);
                res.error = format!("HTTP {}", status);
                return res;
            }

            let mut raw = Vec::<u8>::with_capacity(16384);
            let mut chunk = [0u8; 16384];
            loop {
                let mut avail: DWORD = 0;
                if WinHttpQueryDataAvailable(req, &mut avail) == 0 || avail == 0 {
                    break;
                }
                let to_read = (avail as usize).min(chunk.len()) as DWORD;
                let mut got: DWORD = 0;
                if WinHttpReadData(req, chunk.as_mut_ptr() as *mut c_void, to_read, &mut got) == 0 || got == 0 {
                    break;
                }
                if raw.len() + (got as usize) > MAX_BODY_BYTES {
                    res.error = "响应内容超过 1.5MB 限制".to_string();
                    raw.clear();
                    break;
                }
                raw.extend_from_slice(&chunk[..got as usize]);
            }

            WinHttpCloseHandle(req);
            WinHttpCloseHandle(conn);
            WinHttpCloseHandle(session);

            if !res.error.is_empty() {
                return res;
            }
            if raw.is_empty() {
                res.error = "目标返回空内容".to_string();
                return res;
            }
            res.ok = true;
            res.body = String::from_utf8_lossy(&raw).into_owned();
            return res;
        }

        WinHttpCloseHandle(session);
        res.error = "请求未完成".to_string();
        res
    }
}

pub fn fetch_http_async(target_hwnd: HWND, request_id: String, url: String) {
    let hwnd_raw = target_hwnd as usize;
    thread::spawn(move || {
        let boxed = Box::new(execute_get(request_id, url));
        let ptr = Box::into_raw(boxed);
        let hwnd = hwnd_raw as HWND;
        unsafe {
            if IsWindow(hwnd) == 0 || PostMessageW(hwnd, WM_APP_HTTP_RESULT, 0, ptr as LPARAM) == 0 {
                drop(Box::from_raw(ptr));
            }
        }
    });
}
