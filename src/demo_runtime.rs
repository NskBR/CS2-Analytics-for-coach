use serde::Serialize;
use std::{
    io::{BufRead, BufReader},
    process::Child,
    sync::Mutex,
};
use tauri::{AppHandle, Manager};

#[derive(Clone, Serialize)]
pub struct DemoRuntimeInfo {
    port: u16,
    token: String,
}

pub struct DemoRuntime {
    info: DemoRuntimeInfo,
    child: Mutex<Child>,
}

impl Drop for DemoRuntime {
    fn drop(&mut self) {
        if let Ok(child) = self.child.get_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    use std::{
        process::{Command, Stdio},
        sync::mpsc,
        time::Duration,
    };
    let root = app.path().resource_dir()?.join("demo-runtime");
    let token = uuid::Uuid::new_v4().simple().to_string();
    let mut command = Command::new(root.join("bun.exe"));
    command
        .arg(root.join("dev-server.ts"))
        .current_dir(&root)
        .env("TACTIX_DEMO_TOKEN", &token)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or("Saída do leitor de demos indisponível.")?;
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let mut line = String::new();
        if BufReader::new(stdout).read_line(&mut line).is_ok() {
            let _ = send.send(line.trim().parse::<u16>().ok());
        }
    });
    let port = receive.recv_timeout(Duration::from_secs(8)).ok().flatten();
    if let Some(port) = port {
        app.manage(DemoRuntime {
            info: DemoRuntimeInfo { port, token },
            child: Mutex::new(child),
        });
        Ok(())
    } else {
        let _ = child.kill();
        let _ = child.wait();
        Err("O leitor de demos do Tactix não iniciou.".into())
    }
}

pub fn stop(app: &AppHandle) {
    if let Some(runtime) = app.try_state::<DemoRuntime>() {
        if let Ok(mut child) = runtime.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[tauri::command]
pub fn demo_connection(app: AppHandle) -> Result<DemoRuntimeInfo, String> {
    app.try_state::<DemoRuntime>()
        .map(|state| state.info.clone())
        .ok_or_else(|| "O leitor local de demos não está disponível.".into())
}
