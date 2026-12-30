//! The native side of Azaadee. File access and document validation belong here, not in the web view.

mod annotations;
mod document;
mod library;
mod open;
mod transfer;

use serde::Serialize;
use tauri::Manager;

/// What the UI shows about the running app. Mirrors `AppInfo` in `src/appInfo.ts`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub os: &'static str,
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri passes commands an owned handle"
)]
fn app_info<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> AppInfo {
    let package = app.package_info();
    AppInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
        os: std::env::consts::OS,
    }
}

/// Starts the application and blocks until its last window closes.
///
/// # Panics
///
/// If the platform web view cannot be created, in which case there is no UI to report the error in.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Used from Rust only: the web view is granted none of the dialog plugin's commands.
        .plugin(tauri_plugin_dialog::init())
        .manage(open::DocumentStore::default())
        .invoke_handler(tauri::generate_handler![
            app_info,
            open::pick_document,
            open::read_document,
            open::open_recent,
            open::remember_document,
            open::recent_documents,
            open::save_position,
            open::remove_recent,
            open::clear_history,
            annotations::list_annotations,
            annotations::set_page_bookmark,
            annotations::create_highlight,
            annotations::delete_highlight,
            transfer::export_annotations,
            transfer::import_annotations
        ])
        .setup(|app| {
            let file = app
                .path()
                .app_data_dir()
                .map(|directory| directory.join("library.sqlite3"));
            app.manage(library::Library::open(file));
            Ok(())
        })
        .on_window_event(open::handle_window_event)
        .run(tauri::generate_context!())
        .expect("failed to start Azaadee");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_reports_the_packaged_name_version_and_platform() {
        let app = tauri::test::mock_app();

        let info = app_info(app.handle().clone());

        assert_eq!(info.name, app.package_info().name);
        assert_eq!(info.version, app.package_info().version.to_string());
        assert_eq!(info.os, std::env::consts::OS);
    }

    #[test]
    fn app_info_serializes_with_the_field_names_the_ui_reads() {
        let info = AppInfo {
            name: "Azaadee".into(),
            version: "0.1.0".into(),
            os: "linux",
        };

        assert_eq!(
            serde_json::to_value(info).expect("AppInfo is serializable"),
            serde_json::json!({ "name": "Azaadee", "version": "0.1.0", "os": "linux" })
        );
    }
}
