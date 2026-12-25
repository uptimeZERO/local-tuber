fn main() {
    println!("cargo:rerun-if-changed=../overlay-dist");
    tauri_build::build()
}
