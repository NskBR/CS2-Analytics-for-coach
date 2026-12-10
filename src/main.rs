#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod faceit;
mod rushfy;
mod rushfy_extension;
mod updates;
mod demo_runtime;

#[tauri::command]
fn window_control(window: tauri::Window, action: &str) -> Result<bool, String> {
    let result = match action {
        "state" => return window.is_maximized().map_err(|error| error.to_string()),
        "minimize" => window.minimize(),
        "toggle" => {
            if window.is_maximized().map_err(|error| error.to_string())? {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        "close" => window.close(),
        _ => return Err("Unknown window action".into()),
    };
    result.map(|_| true).map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            rushfy::setup(app)?;
            if !cfg!(debug_assertions) {
                if let Err(error) = demo_runtime::start(app.handle()) {
                    eprintln!("Leitor de demos: {error}");
                }
            }
            if let Err(error) = rushfy_extension::refresh_exported(app) {
                eprintln!("Extensão Rushfy: {error}");
            }
            Ok(())
        })
        .manage(faceit::FaceitState::new().expect("failed to initialize FACEIT HTTP client"))
        .invoke_handler(tauri::generate_handler![
            window_control,
            updates::update_version,
            updates::check_update,
            updates::install_update,
            demo_runtime::demo_connection,
            faceit::faceit_key_status,
            faceit::faceit_set_key,
            faceit::faceit_search,
            faceit::faceit_detail,
            faceit::faceit_import,
            rushfy::rushfy_pairing,
            rushfy::rushfy_catalog,
            rushfy::rushfy_records,
            rushfy_extension::rushfy_extension_drag,
            rushfy_extension::rushfy_extension_open_folder
        ])
        .build(tauri::generate_context!())
        .expect("failed to launch CS2 Analytics")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                demo_runtime::stop(app);
            }
        });
}
