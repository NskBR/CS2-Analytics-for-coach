use reqwest::{header::CACHE_CONTROL, redirect::Policy, Client, Response};
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::Path,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

const RELEASES: &str = "https://github.com/NskBR/CS2-Analytics-for-coach/releases";
const INSTALLER: &str = "Tactix-Windows-x64-setup.exe";
const MAX_INSTALLER: u64 = 512 * 1024 * 1024;
const MAX_MANIFEST: usize = 256 * 1024;
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Deserialize, Serialize)]
struct Notes {
    version: String,
    date: String,
    notes: Vec<String>,
}

#[derive(Deserialize)]
struct Manifest {
    schema: u8,
    version: String,
    file: String,
    size: u64,
    sha256: String,
    history: Vec<Notes>,
}

impl Manifest {
    fn validate(&self) -> Result<Version, String> {
        let version = Version::parse(&self.version).map_err(|_| "Versão inválida no manifesto.")?;
        if self.schema != 1
            || !version.pre.is_empty()
            || !version.build.is_empty()
            || self.file != INSTALLER
            || self.size == 0
            || self.size > MAX_INSTALLER
            || self.sha256.len() != 64
            || !self.sha256.bytes().all(|b| b.is_ascii_hexdigit())
            || self.history.first().map(|entry| entry.version.as_str())
                != Some(self.version.as_str())
        {
            return Err("O manifesto de atualização é inválido.".into());
        }
        Ok(version)
    }
}

#[derive(Serialize)]
pub struct UpdateInfo {
    current: String,
    latest: String,
    available: bool,
    history: Vec<Notes>,
}

#[tauri::command]
pub fn update_version(app: AppHandle) -> (String, bool) {
    (
        app.package_info().version.to_string(),
        !cfg!(debug_assertions),
    )
}

fn client() -> Result<Client, String> {
    Client::builder()
        .https_only(true)
        .redirect(Policy::custom(|attempt| {
            let allowed = matches!(
                attempt.url().host_str(),
                Some(
                    "github.com"
                        | "release-assets.githubusercontent.com"
                        | "objects.githubusercontent.com"
                )
            );
            if allowed && attempt.url().scheme() == "https" && attempt.previous().len() < 6 {
                attempt.follow()
            } else {
                attempt.error("Destino de atualização inválido")
            }
        }))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(|_| "Não foi possível iniciar a consulta de atualizações.".into())
}

async fn manifest(client: &Client) -> Result<Manifest, String> {
    let mut response = client
        .get(format!("{RELEASES}/latest/download/latest.json"))
        .header(CACHE_CONTROL, "no-cache")
        .send()
        .await
        .map_err(|_| "Não foi possível consultar o servidor de atualizações.")?
        .error_for_status()
        .map_err(|_| "O manifesto de atualização ainda não está disponível.")?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Falha ao ler o manifesto.")?
    {
        if bytes.len() + chunk.len() > MAX_MANIFEST {
            return Err("O manifesto de atualização é maior que o permitido.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let manifest: Manifest =
        serde_json::from_slice(&bytes).map_err(|_| "O manifesto de atualização é inválido.")?;
    manifest.validate()?;
    Ok(manifest)
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<UpdateInfo, String> {
    let manifest = manifest(&client()?).await?;
    let current = &app.package_info().version;
    let available = manifest.validate()? > *current;
    Ok(UpdateInfo {
        current: current.to_string(),
        latest: manifest.version,
        available,
        history: manifest.history,
    })
}

async fn save_verified(
    mut response: Response,
    path: &Path,
    manifest: &Manifest,
    app: &AppHandle,
) -> Result<(), String> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|_| "Não foi possível criar o arquivo da atualização.")?;
    let mut hash = Sha256::new();
    let mut received = 0u64;
    let mut last_percent = 0;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "O download da atualização foi interrompido.")?
    {
        received += chunk.len() as u64;
        if received > manifest.size {
            return Err("O tamanho do instalador difere do manifesto.".into());
        }
        file.write_all(&chunk)
            .map_err(|_| "Falha ao gravar a atualização.")?;
        hash.update(&chunk);
        let percent = received * 100 / manifest.size;
        if percent != last_percent {
            last_percent = percent;
            let _ = app.emit("tactix-update-progress", percent);
        }
    }
    if received != manifest.size
        || !format!("{:x}", hash.finalize()).eq_ignore_ascii_case(&manifest.sha256)
    {
        return Err("O instalador não passou na verificação de integridade.".into());
    }
    file.sync_all()
        .map_err(|_| "Não foi possível salvar o instalador.".into())
}

#[tauri::command]
pub async fn install_update(app: AppHandle, version: String) -> Result<(), String> {
    if cfg!(debug_assertions) {
        return Err("Use a versão instalada do Tactix para aplicar atualizações.".into());
    }
    if INSTALLING.swap(true, Ordering::AcqRel) {
        return Err("Uma atualização já está sendo instalada.".into());
    }
    let outcome = download_and_launch(&app, &version).await;
    if outcome.is_err() {
        INSTALLING.store(false, Ordering::Release);
    }
    outcome
}

async fn download_and_launch(app: &AppHandle, version: &str) -> Result<(), String> {
    let client = client()?;
    let manifest = manifest(&client).await?;
    if manifest.version != version || manifest.validate()? <= app.package_info().version {
        return Err("A versão anunciada mudou. Verifique as atualizações novamente.".into());
    }
    let url = format!("{RELEASES}/download/v{version}/{INSTALLER}");
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Não foi possível baixar a atualização.")?
        .error_for_status()
        .map_err(|_| "O instalador não está disponível na release.")?;
    let folder = app
        .path()
        .app_cache_dir()
        .map_err(|_| "Pasta de atualizações indisponível.")?
        .join("updates");
    fs::create_dir_all(&folder)
        .map_err(|_| "Não foi possível preparar a pasta de atualizações.")?;
    let path = folder.join(format!("tactix-{}.exe", uuid::Uuid::new_v4()));
    let result = async {
        save_verified(response, &path, &manifest, app).await?;
        Command::new(&path)
            .args(["/S", "/UPDATE", "/R"])
            .spawn()
            .map_err(|_| "Não foi possível iniciar o instalador.")?;
        app.exit(0);
        Ok(())
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}
