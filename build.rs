use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=src/app.rc");
    println!("cargo:rerun-if-changed=src/app.ico");
    println!("cargo:rerun-if-changed=src/resource.h");

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR missing"));
    let res_obj = out_dir.join("app_res.o");

    let status = Command::new("windres")
        .args(["src/app.rc", "-I", "src", "-O", "coff", "-o"])
        .arg(&res_obj)
        .status()
        .expect("failed to execute windres");
    if !status.success() {
        panic!("windres failed with status {:?}", status);
    }

    println!("cargo:rustc-link-arg-bins={}", res_obj.display());
    for lib in [
        "user32", "gdi32", "shell32", "ole32", "dwmapi", "winhttp", "bcrypt", "shlwapi",
    ] {
        println!("cargo:rustc-link-lib={}", lib);
    }
}
