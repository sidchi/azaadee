fn main() {
    // Declaring the app's own commands makes each one subject to an explicit permission in `capabilities/`.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["app_info"])),
    )
    .expect("failed to run the Tauri build script");
}
