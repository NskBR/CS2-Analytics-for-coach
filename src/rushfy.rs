use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};

use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{Manager, State as TauriState};
use uuid::Uuid;

const PORT: u16 = 14319;
const MAX_ROWS: usize = 50;

#[derive(Clone)]
pub struct RushfyState(Arc<Inner>);
struct Inner {
    database: Mutex<Connection>,
    token: String,
    online: bool,
    revision: AtomicU64,
    latest: Mutex<Option<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Capture {
    profile_url: String,
    name: String,
    role: Option<String>,
    maps: Vec<MapRow>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MapRow {
    date: String,
    opponent: String,
    competition: Option<String>,
    map: String,
    won: u32,
    lost: u32,
    kills: u32,
    deaths: u32,
    adr: Option<f64>,
    kast: Option<f64>,
    rating: Option<f64>,
    match_ref: Option<String>,
    #[serde(default)]
    players: Vec<ScorePlayer>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScorePlayer {
    name: String,
    kills: u32,
    deaths: u32,
    assists: Option<u32>,
    headshots: Option<u32>,
    damage: Option<f64>,
    adr: Option<f64>,
    kast: Option<f64>,
    rating: Option<f64>,
}

fn open(path: PathBuf) -> Result<Connection, rusqlite::Error> {
    let database = Connection::open(path)?;
    database.busy_timeout(std::time::Duration::from_secs(3))?;
    database.execute_batch("
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS rushfy_profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT, updated_at INTEGER NOT NULL DEFAULT (unixepoch())
      );
      CREATE TABLE IF NOT EXISTS rushfy_maps (
        profile_id TEXT NOT NULL REFERENCES rushfy_profiles(id),
        match_key TEXT NOT NULL, date TEXT NOT NULL, opponent TEXT NOT NULL,
        competition TEXT, map TEXT NOT NULL, won INTEGER NOT NULL, lost INTEGER NOT NULL,
        kills INTEGER NOT NULL, deaths INTEGER NOT NULL, adr REAL, kast REAL, rating REAL,
        PRIMARY KEY (profile_id, match_key)
      );
      CREATE TABLE IF NOT EXISTS rushfy_map_players (
        profile_id TEXT NOT NULL, match_key TEXT NOT NULL, player_key TEXT NOT NULL, name TEXT NOT NULL,
        kills INTEGER NOT NULL, deaths INTEGER NOT NULL, assists INTEGER, headshots INTEGER,
        damage REAL, adr REAL, kast REAL, rating REAL,
        PRIMARY KEY(profile_id,match_key,player_key),
        FOREIGN KEY(profile_id,match_key) REFERENCES rushfy_maps(profile_id,match_key)
      );
      CREATE INDEX IF NOT EXISTS rushfy_maps_profile_date ON rushfy_maps(profile_id,date);
    ")?;
    Ok(database)
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let folder = app.path().app_local_data_dir()?;
    std::fs::create_dir_all(&folder)?;
    let database = open(folder.join("tactix.sqlite3"))?;
    let listener = std::net::TcpListener::bind(("127.0.0.1", PORT)).and_then(|listener| {
        listener.set_nonblocking(true)?;
        Ok(listener)
    });
    let state = RushfyState(Arc::new(Inner {
        database: Mutex::new(database),
        token: Uuid::new_v4().simple().to_string(),
        online: listener.is_ok(),
        revision: AtomicU64::new(0),
        latest: Mutex::new(None),
    }));
    app.manage(state.clone());
    if let Ok(listener) = listener {
        tauri::async_runtime::spawn(async move {
            if let Ok(listener) = tokio::net::TcpListener::from_std(listener) {
                let router = Router::new()
                    .route("/rushfy/import", post(receive).options(preflight))
                    .layer(DefaultBodyLimit::max(160 * 1024))
                    .with_state(state);
                let _ = axum::serve(listener, router).await;
            }
        });
    }
    Ok(())
}

fn extension_origin(headers: &HeaderMap) -> Option<HeaderValue> {
    // A regular webpage or another localhost service must not be able to submit captures.
    if headers.get(header::HOST)?.to_str().ok()? != format!("127.0.0.1:{PORT}") {
        return None;
    }
    let origin = headers.get(header::ORIGIN)?;
    let id = origin.to_str().ok()?.strip_prefix("chrome-extension://")?;
    if id.len() == 32 && id.bytes().all(|byte| matches!(byte, b'a'..=b'p')) {
        Some(origin.clone())
    } else {
        None
    }
}

fn with_origin(mut response: Response, origin: HeaderValue) -> Response {
    let headers = response.headers_mut();
    headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    headers.insert(header::VARY, HeaderValue::from_static("Origin"));
    response
}

async fn preflight(headers: HeaderMap) -> Response {
    let Some(origin) = extension_origin(&headers) else {
        return StatusCode::FORBIDDEN.into_response();
    };
    if headers
        .get(header::ACCESS_CONTROL_REQUEST_METHOD)
        .and_then(|method| method.to_str().ok())
        != Some("POST")
    {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let mut response = with_origin(StatusCode::NO_CONTENT.into_response(), origin);
    let headers = response.headers_mut();
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("POST"),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("authorization, content-type"),
    );
    headers.insert(
        "access-control-allow-private-network",
        HeaderValue::from_static("true"),
    );
    response
}

async fn receive(
    State(state): State<RushfyState>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Response {
    let Some(origin) = extension_origin(&headers) else {
        return StatusCode::FORBIDDEN.into_response();
    };
    let respond = |status, data| with_origin((status, Json(data)).into_response(), origin.clone());
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    if token != Some(state.0.token.as_str()) {
        return respond(
            StatusCode::UNAUTHORIZED,
            json!({"error":"O código não corresponde ao aplicativo aberto."}),
        );
    }
    if !headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.split(';').next() == Some("application/json"))
    {
        return respond(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            json!({"error":"Corpo da captura inválido."}),
        );
    }
    let Ok(capture) = serde_json::from_slice::<Capture>(&body) else {
        return respond(
            StatusCode::BAD_REQUEST,
            json!({"error":"Dados da extensão inválidos."}),
        );
    };
    let task_state = state.clone();
    let result = tokio::task::spawn_blocking(move || {
        let id = validate(&capture)?;
        let mut db = task_state
            .0
            .database
            .lock()
            .map_err(|_| "Banco local indisponível.")?;
        let (added, updated) = store(&mut db, &id, &capture)
            .map_err(|_| "Não foi possível gravar a captura no banco local.")?;
        if let Ok(mut latest) = task_state.0.latest.lock() {
            *latest = Some(id.clone());
        }
        task_state.0.revision.fetch_add(1, Ordering::Release);
        Ok::<_, &'static str>((id, added, updated))
    })
    .await;
    match result {
        Ok(Ok((id, added, updated))) => respond(
            StatusCode::OK,
            json!({"profileId":id,"added":added,"updated":updated}),
        ),
        Ok(Err(message)) => respond(StatusCode::UNPROCESSABLE_ENTITY, json!({"error":message})),
        Err(_) => respond(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({"error":"O banco local não respondeu."}),
        ),
    }
}

fn canonical_profile(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    if url.scheme() != "https"
        || !matches!(url.host_str(), Some("rushfy.gg" | "www.rushfy.gg"))
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let mut path = url.path_segments()?.filter(|part| !part.is_empty());
    let entity = path.next()?;
    if !matches!(entity, "jogador" | "time") {
        return None;
    }
    let slug = path.next()?;
    if slug.len() > 100
        || path.next().is_some()
        || !slug
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return None;
    }
    Some(format!(
        "https://rushfy.gg/{entity}/{}",
        slug.to_ascii_lowercase()
    ))
}

fn clean(value: &str, max: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max && !value.chars().any(char::is_control)
}

fn iso_date(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes
            .iter()
            .enumerate()
            .any(|(index, byte)| index != 4 && index != 7 && !byte.is_ascii_digit())
    {
        return false;
    }
    let year = value[0..4].parse::<u32>().unwrap_or(0);
    let month = value[5..7].parse::<u32>().unwrap_or(0);
    let day = value[8..10].parse::<u32>().unwrap_or(0);
    let limit = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        _ => 0,
    };
    (2012..=2100).contains(&year) && day > 0 && day <= limit
}

fn fold(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn match_key(row: &MapRow) -> String {
    let map = fold(&row.map);
    match &row.match_ref {
        Some(id) => json!(["match", id, map]).to_string(),
        None => json!([
            "date",
            row.date,
            fold(&row.opponent),
            fold(row.competition.as_deref().unwrap_or("")),
            map
        ])
        .to_string(),
    }
}

fn validate(capture: &Capture) -> Result<String, &'static str> {
    let id = canonical_profile(&capture.profile_url)
        .ok_or("Use um perfil ou uma equipe de rushfy.gg.")?;
    if !clean(&capture.name, 160)
        || capture.role.as_ref().is_some_and(|x| !clean(x, 80))
        || capture.maps.is_empty()
        || capture.maps.len() > MAX_ROWS
    {
        return Err("A captura não contém um perfil e uma lista de mapas válidos.");
    }
    let team = id.contains("/time/");
    let mut seen = std::collections::HashSet::new();
    for row in &capture.maps {
        if !iso_date(&row.date)
            || !clean(&row.opponent, 240)
            || !clean(&row.map, 60)
            || row.competition.as_ref().is_some_and(|x| !clean(x, 240))
            || row
                .match_ref
                .as_ref()
                .is_some_and(|x| !clean(x, 150) || !x.starts_with('/'))
            || row.won > 150
            || row.lost > 150
            || row.won + row.lost == 0
            || row.kills > 500
            || row.deaths > 300
            || [(row.adr, 1000.0), (row.kast, 100.0), (row.rating, 20.0)]
                .into_iter()
                .any(|(value, max)| value.is_some_and(|n| !(0.0..=max).contains(&n)))
        {
            return Err("Um dos mapas tem valores inválidos.");
        }

        if team != !row.players.is_empty()
            || row.players.len() > 12
            || team && row.match_ref.is_none()
        {
            return Err(
                "O placar precisa conter os jogadores da equipe e um identificador da partida.",
            );
        }
        let mut player_names = std::collections::HashSet::new();
        for player in &row.players {
            if !clean(&player.name, 160)
                || !player_names.insert(fold(&player.name))
                || player.kills > 500
                || player.deaths > 300
                || player.assists.is_some_and(|x| x > 500)
                || player.headshots.is_some_and(|x| x > player.kills)
                || [
                    (player.damage, 150000.0),
                    (player.adr, 1000.0),
                    (player.kast, 100.0),
                    (player.rating, 20.0),
                ]
                .into_iter()
                .any(|(v, max)| v.is_some_and(|x| !(0.0..=max).contains(&x)))
            {
                return Err("O placar contém jogadores ou métricas inválidas.");
            }
        }
        if !seen.insert(match_key(row)) {
            return Err("A captura contém mapas que não podem ser distinguidos com segurança.");
        }
    }
    Ok(id)
}

fn store(
    db: &mut Connection,
    id: &str,
    capture: &Capture,
) -> Result<(usize, usize), rusqlite::Error> {
    let tx = db.transaction()?;
    tx.execute("INSERT INTO rushfy_profiles(id,name,role) VALUES(?1,?2,?3)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=COALESCE(excluded.role,rushfy_profiles.role),updated_at=unixepoch()",params![id,capture.name,capture.role])?;
    let (mut added, mut updated) = (0, 0);
    for row in &capture.maps {
        let key = match_key(row);
        let exists: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM rushfy_maps WHERE profile_id=?1 AND match_key=?2)",
            params![id, key],
            |row| row.get(0),
        )?;
        tx.execute("INSERT INTO rushfy_maps VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
        ON CONFLICT(profile_id,match_key) DO UPDATE SET date=excluded.date,opponent=excluded.opponent,competition=COALESCE(excluded.competition,rushfy_maps.competition),map=excluded.map,won=excluded.won,lost=excluded.lost,kills=excluded.kills,deaths=excluded.deaths,adr=COALESCE(excluded.adr,rushfy_maps.adr),kast=COALESCE(excluded.kast,rushfy_maps.kast),rating=COALESCE(excluded.rating,rushfy_maps.rating)",
        params![id,key,row.date,row.opponent,row.competition,row.map,row.won,row.lost,row.kills,row.deaths,row.adr,row.kast,row.rating])?;

        if !row.players.is_empty() {
            for player in &row.players {
                tx.execute("INSERT INTO rushfy_map_players VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
                ON CONFLICT(profile_id,match_key,player_key) DO UPDATE SET name=excluded.name,kills=excluded.kills,
                deaths=excluded.deaths,assists=COALESCE(excluded.assists,rushfy_map_players.assists),
                headshots=COALESCE(excluded.headshots,rushfy_map_players.headshots),
                damage=COALESCE(excluded.damage,rushfy_map_players.damage),adr=COALESCE(excluded.adr,rushfy_map_players.adr),
                kast=COALESCE(excluded.kast,rushfy_map_players.kast),rating=COALESCE(excluded.rating,rushfy_map_players.rating)",
                params![id,key,fold(&player.name),player.name,player.kills,player.deaths,player.assists,player.headshots,player.damage,player.adr,player.kast,player.rating])?;
            }
        }
        if exists {
            updated += 1;
        } else {
            added += 1
        }
    }
    tx.commit()?;
    Ok((added, updated))
}

#[tauri::command]
pub fn rushfy_pairing(state: TauriState<'_, RushfyState>) -> Value {
    json!({"online":state.0.online,"code":state.0.online.then_some(&state.0.token)})
}

#[tauri::command]
pub fn rushfy_catalog(state: TauriState<'_, RushfyState>) -> Result<Value, String> {
    let db = state
        .0
        .database
        .lock()
        .map_err(|_| "Banco Rushfy indisponível.")?;
    let mut statement = db
        .prepare("SELECT id,name,updated_at FROM rushfy_profiles ORDER BY updated_at DESC,name")
        .map_err(|_| "Não foi possível listar perfis.")?;
    let rows = statement
        .query_map([], |r| {
            let id=r.get::<_,String>(0)?;
            Ok(json!({"kind":if id.contains("/time/") {"team"} else {"player"},"id":id,"name":r.get::<_,String>(1)?}))
        })
        .map_err(|_| "Não foi possível listar perfis.")?;
    let profiles = rows
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "Não foi possível ler os perfis.")?;
    Ok(
        json!({"revision":state.0.revision.load(Ordering::Acquire),"profiles":profiles,"latest":state.0.latest.lock().ok().and_then(|value|value.clone())}),
    )
}

#[tauri::command]
pub fn rushfy_records(
    state: TauriState<'_, RushfyState>,
    id: String,
) -> Result<Vec<Value>, String> {
    let db = state
        .0
        .database
        .lock()
        .map_err(|_| "Banco Rushfy indisponível.")?;
    let mut statement=db.prepare("SELECT m.match_key,m.date,m.opponent,m.competition,m.map,m.won,m.lost,m.kills,m.deaths,m.adr,m.kast,m.rating,p.name,p.role
      FROM rushfy_maps m JOIN rushfy_profiles p ON p.id=m.profile_id WHERE p.id=?1 ORDER BY m.date,m.match_key").map_err(|_|"Não foi possível carregar os mapas.")?;
    let rows=statement.query_map([&id],|r|{

        let match_key=r.get::<_,String>(0)?;
        let stats=if id.contains("/time/") {
            let mut query=db.prepare("SELECT name,kills,deaths,assists,headshots,damage,adr,kast,rating FROM rushfy_map_players WHERE profile_id=?1 AND match_key=?2 ORDER BY kills DESC, name")?;
            let entries=query.query_map(params![id,match_key],|player|
                Ok(json!({"name":player.get::<_,String>(0)?,"role":"—","k":player.get::<_,u32>(1)?,"d":player.get::<_,u32>(2)?,
                  "assists":player.get::<_,Option<u32>>(3)?,"headshots":player.get::<_,Option<u32>>(4)?,
                  "damage":player.get::<_,Option<f64>>(5)?,"adr":player.get::<_,Option<f64>>(6)?,
                  "kastPercent":player.get::<_,Option<f64>>(7)?,"rating":player.get::<_,Option<f64>>(8)?})))?;
            entries.collect::<Result<Vec<_>,_>>()?
        } else {
            vec![json!({"name":r.get::<_,String>(12)?,"role":r.get::<_,Option<String>>(13)?.unwrap_or_else(||"—".into()),
           "k":r.get::<_,u32>(7)?,"d":r.get::<_,u32>(8)?,"adr":r.get::<_,Option<f64>>(9)?,
           "kastPercent":r.get::<_,Option<f64>>(10)?,"rating":r.get::<_,Option<f64>>(11)?})]
        };
        Ok(json!({"id":json!(["rushfy",id,match_key]).to_string(),"date":r.get::<_,String>(1)?,
          "opponent":r.get::<_,String>(2)?,"league":r.get::<_,Option<String>>(3)?.unwrap_or_else(||"Rushfy".into()),
          "map":r.get::<_,String>(4)?,"kind":"Rushfy","won":r.get::<_,u32>(5)?,"lost":r.get::<_,u32>(6)?,
          "stats":stats}))
    }).map_err(|_|"Não foi possível carregar os mapas.")?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| "Não foi possível ler os mapas.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn updates_a_map_without_duplicating_or_losing_optional_values() {
        let mut db = open(PathBuf::from(":memory:")).unwrap();
        let mut capture:Capture=serde_json::from_value(json!({"profileUrl":"https://www.rushfy.gg/jogador/Tester","name":"Tester","maps":[
            {"date":"2026-11-15","opponent":"Rival","competition":"Liga","map":"Nuke","won":13,"lost":8,"kills":18,"deaths":10,"adr":81.5}
        ]})).unwrap();
        let id = validate(&capture).unwrap();
        assert_eq!(store(&mut db, &id, &capture).unwrap(), (1, 0));
        capture.maps[0].kills = 19;
        capture.maps[0].adr = None;
        assert_eq!(store(&mut db, &id, &capture).unwrap(), (0, 1));
        assert_eq!(
            db.query_row("SELECT count(*),kills,adr FROM rushfy_maps", [], |r| Ok((
                r.get::<_, u32>(0)?,
                r.get::<_, u32>(1)?,
                r.get::<_, f64>(2)?
            )))
            .unwrap(),
            (1, 19, 81.5)
        );
    }

    #[tokio::test]
    async fn local_bridge_rejects_web_origins_and_updates_on_repeat() {
        let db = open(PathBuf::from(":memory:")).unwrap();
        let state = RushfyState(Arc::new(Inner {
            database: Mutex::new(db),
            token: "secret-for-test-only".into(),
            online: true,
            revision: AtomicU64::new(0),
            latest: Mutex::new(None),
        }));
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/rushfy/import", post(receive).options(preflight))
            .with_state(state);
        let server = tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        let endpoint = format!("http://{address}/rushfy/import");
        let client = reqwest::Client::new();
        let capture=json!({"profileUrl":"https://rushfy.gg/jogador/tester","name":"Tester","maps":[
          {"date":"2026-11-15","opponent":"Rival","map":"Nuke","won":13,"lost":8,"kills":18,"deaths":10,"kast":77}
        ]}).to_string();
        let extension = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        let send = |origin: &str, token: &str| {
            client
                .post(&endpoint)
                .header("Host", "127.0.0.1:14319")
                .header("Origin", origin)
                .header("Content-Type", "application/json")
                .bearer_auth(token)
                .body(capture.clone())
        };
        assert_eq!(
            send("https://example.org", "secret-for-test-only")
                .send()
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            send(extension, "wrong").send().await.unwrap().status(),
            StatusCode::UNAUTHORIZED
        );
        for expected in ["\"added\":1", "\"updated\":1"] {
            let result = send(extension, "secret-for-test-only")
                .send()
                .await
                .unwrap();
            assert_eq!(result.status(), StatusCode::OK);
            assert_eq!(
                result.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN],
                extension
            );
            assert!(result.text().await.unwrap().contains(expected));
        }
        server.abort();
    }

    #[test]
    fn scoreboard_updates_the_team_map_and_keeps_existing_player_values() {
        let mut db = open(PathBuf::from(":memory:")).unwrap();
        let mut capture:Capture=serde_json::from_value(json!({
          "profileUrl":"https://rushfy.gg/time/juventus-red","name":"Juventus Red","maps":[
           {"date":"2026-12-07","opponent":"BnC Clan","map":"Mirage","won":9,"lost":13,"kills":0,"deaths":0,"matchRef":"/partida/123","players":[
            {"name":"jNrz","kills":22,"deaths":13,"assists":1,"rating":1.49,"kast":77},
            {"name":"Maanga","kills":11,"deaths":17,"rating":0.89,"kast":77}
           ]}
          ]
        })).unwrap();
        let id = validate(&capture).unwrap();
        assert_eq!(store(&mut db, &id, &capture).unwrap(), (1, 0));
        capture.maps[0].players.truncate(1);
        capture.maps[0].players[0].rating = None;
        capture.maps[0].players[0].kills = 23;
        assert_eq!(store(&mut db, &id, &capture).unwrap(), (0, 1));
        let (kills, rating) = db
            .query_row(
                "SELECT kills,rating FROM rushfy_map_players WHERE player_key='jnrz'",
                [],
                |r| Ok((r.get::<_, u32>(0)?, r.get::<_, f64>(1)?)),
            )
            .unwrap();
        assert_eq!((kills, rating), (23, 1.49));
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM rushfy_map_players", [], |r| r
                .get::<_, u32>(0))
                .unwrap(),
            2
        );
    }
}
