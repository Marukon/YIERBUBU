fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let config: serde_json::Value = serde_json::from_str(include_str!("tauri.conf.json"))
        .expect("invalid tauri.conf.json");
    let identifier = config["identifier"].as_str().expect("missing bundle identifier");
    println!("cargo:rustc-env=WINDOWS_APP_IDENTIFIER={identifier}");
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.icns");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=icons/yier-tray.png");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/dock_menu.m");
        println!("cargo:rerun-if-changed=src/music_macos.m");
        cc::Build::new()
            .file("src/dock_menu.m")
            .file("src/music_macos.m")
            .flag("-fobjc-arc")
            .compile("pet_dock_menu");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=CoreAudio");
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
    }
    tauri_build::build();
}
