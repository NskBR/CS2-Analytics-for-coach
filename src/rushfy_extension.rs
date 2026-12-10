use std::path::PathBuf;
use tauri::{Manager, WebviewWindow};

const ASSETS: &[(&str, &[u8])] = &[
    (
        "manifest.json",
        include_bytes!("../extension/rushfy/manifest.json"),
    ),
    (
        "popup.html",
        include_bytes!("../extension/rushfy/popup.html"),
    ),
    ("popup.css", include_bytes!("../extension/rushfy/popup.css")),
    ("popup.js", include_bytes!("../extension/rushfy/popup.js")),
    ("tactix.png", include_bytes!("../icons/icon.png")),
];

fn extension_folder(app_data: PathBuf) -> PathBuf {
    app_data.join("extension").join("rushfy-chromium")
}

pub fn refresh_exported(app: &tauri::App) -> Result<(), String> {
    let root = extension_folder(
        app.path()
            .app_local_data_dir()
            .map_err(|_| "Não foi possível acessar a pasta local do Tactix.")?,
    );
    if root.is_dir() {
        write_package(&root)?;
    }
    Ok(())
}

fn write_package(root: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(root).map_err(|_| "Não foi possível preparar a pasta da extensão.")?;
    for (name, contents) in ASSETS {
        let path = root.join(name);
        if std::fs::read(&path).ok().as_deref() != Some(*contents) {
            std::fs::write(path, contents)
                .map_err(|_| "Não foi possível preparar os arquivos da extensão.")?;
        }
    }
    Ok(())
}

fn package(window: &WebviewWindow) -> Result<PathBuf, String> {
    let root = extension_folder(
        window
            .path()
            .app_local_data_dir()
            .map_err(|_| "Não foi possível acessar a pasta local do Tactix.")?,
    );
    write_package(&root)?;
    Ok(root)
}

#[tauri::command]
pub fn rushfy_extension_drag(window: WebviewWindow) -> Result<(), String> {
    let root = package(&window)?;
    drag::start_drag(
        &window,
        drag::DragItem::Files(vec![root.clone()]),
        drag::Image::File(root.join("tactix.png")),
        |_result, _cursor| {},
        drag::Options::default(),
    )
    .map_err(|_| "O Windows não conseguiu iniciar o arraste da extensão.".into())
}

#[tauri::command]
pub fn rushfy_extension_open_folder(window: WebviewWindow) -> Result<(), String> {
    let root = package(&window)?;
    std::process::Command::new("explorer.exe")
        .arg(root)
        .spawn()
        .map(|_| ())
        .map_err(|_| "Não foi possível abrir a pasta da extensão.".into())
}
