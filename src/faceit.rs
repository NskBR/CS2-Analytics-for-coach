use std::{sync::Mutex, time::Duration};

use reqwest::{Client, StatusCode, Url};
use serde_json::{json, Value};
use tauri::State;

pub struct FaceitState {
    client: Client,
    key: Mutex<Option<String>>,
}

impl FaceitState {
    pub fn new() -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()?;
        Ok(Self {
            client,
            key: Mutex::new(None),
        })
    }

    fn key(&self) -> Result<String, String> {
        self.key
            .lock()
            .map_err(|_| "A chave não está acessível.")?
            .clone()
            .ok_or_else(|| "Configure uma chave da FACEIT para pesquisar.".into())
    }
}

#[tauri::command]
pub fn faceit_key_status(state: State<'_, FaceitState>) -> Result<bool, String> {
    Ok(state
        .key
        .lock()
        .map_err(|_| "A chave não está acessível.")?
        .is_some())
}

#[tauri::command]
pub fn faceit_set_key(state: State<'_, FaceitState>, key: Option<String>) -> Result<(), String> {
    let key = key.map(|key| key.trim().to_owned());
    if key.as_ref().is_some_and(|value| {
        !(12..=512).contains(&value.len()) || !value.bytes().all(|c| c.is_ascii_graphic())
    }) {
        return Err("Informe uma chave FACEIT válida, sem espaços.".into());
    }
    *state
        .key
        .lock()
        .map_err(|_| "A chave não está acessível.")? = key;
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Player,
    Team,
}

impl Kind {
    fn parse(value: &str) -> Result<Self, String> {
        match value {
            "player" => Ok(Self::Player),
            "team" => Ok(Self::Team),
            _ => Err("Selecione jogador ou time.".into()),
        }
    }

    fn plural(self) -> &'static str {
        match self {
            Self::Player => "players",
            Self::Team => "teams",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Player => "player",
            Self::Team => "team",
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Query {
    Name(String),
    Link(Kind, String),
}

fn parse_query(raw: &str) -> Result<Query, String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 450 || raw.chars().any(char::is_control) {
        return Err("Informe um nome ou um link de jogador ou time da FACEIT.".into());
    }
    let is_link =
        raw.contains("://") || raw.starts_with("faceit.com/") || raw.starts_with("www.faceit.com/");
    if !is_link {
        return if raw.contains('/') {
            Err("Cole o link completo de jogador ou time da FACEIT.".into())
        } else {
            Ok(Query::Name(raw.to_owned()))
        };
    }
    let candidate = if raw.contains("://") {
        raw.to_owned()
    } else {
        format!("https://{raw}")
    };
    let url = Url::parse(&candidate).map_err(|_| "O link da FACEIT é inválido.")?;
    if !matches!(url.host_str(), Some("faceit.com" | "www.faceit.com"))
        || !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err("Use um link de jogador ou time em faceit.com.".into());
    }
    let segments: Vec<_> = url.path_segments().into_iter().flatten().collect();
    for (index, segment) in segments.iter().enumerate().take(2) {
        let kind = match *segment {
            "players" => Kind::Player,
            "teams" => Kind::Team,
            _ => continue,
        };
        if let Some(value) = segments.get(index + 1) {
            let decoded = percent_encoding::percent_decode_str(value).decode_utf8_lossy();
            if !decoded.is_empty()
                && decoded.len() <= 128
                && !decoded
                    .chars()
                    .any(|c| c.is_control() || matches!(c, '/' | '\\'))
            {
                return Ok(Query::Link(kind, decoded.into_owned()));
            }
        }
    }
    Err("O link precisa apontar para um perfil de jogador ou time da FACEIT.".into())
}

async fn fetch(
    client: &Client,
    key: &str,
    path: &[&str],
    query: &[(&str, &str)],
) -> Result<Value, String> {
    let mut url = Url::parse("https://open.faceit.com/data/v4/").expect("valid FACEIT API URL");
    url.path_segments_mut()
        .expect("base URL")
        .pop_if_empty()
        .extend(path.iter().copied());
    if !query.is_empty() {
        url.query_pairs_mut().extend_pairs(query.iter().copied());
    }
    let mut response =
        client.get(url).bearer_auth(key).send().await.map_err(|_| {
            "Não foi possível acessar a FACEIT. Verifique a conexão e tente novamente."
        })?;
    let message = match response.status() {
        StatusCode::OK => None,
        StatusCode::UNAUTHORIZED => {
            Some("A FACEIT recusou a chave da API. Confira a chave configurada.")
        }
        StatusCode::FORBIDDEN => Some("A chave não tem acesso a esses dados da FACEIT."),
        StatusCode::NOT_FOUND => Some("A FACEIT não encontrou dados para esta consulta."),
        StatusCode::TOO_MANY_REQUESTS => {
            Some("A FACEIT limitou as consultas. Aguarde antes de tentar novamente.")
        }
        _ => Some("A FACEIT não conseguiu concluir a consulta."),
    };
    if let Some(message) = message {
        return Err(message.into());
    }
    let mut bytes = Vec::new();
    const MAX_BYTES: usize = 2 * 1024 * 1024;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "A resposta da FACEIT foi interrompida.")?
    {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err("A resposta da FACEIT excedeu o tamanho aceito.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "A FACEIT retornou uma resposta inválida.".into())
}

#[tauri::command]
pub async fn faceit_search(
    state: State<'_, FaceitState>,
    query: String,
    kind: String,
) -> Result<Value, String> {
    let request = parse_query(&query)?;
    let key = state.key()?;
    let client = &state.client;
    let (kind, name) = match request {
        Query::Name(name) => (Kind::parse(&kind)?, name),
        Query::Link(Kind::Player, nickname) => {
            let profile = fetch(client, &key, &["players"], &[("nickname", &nickname)]).await?;
            return detail(client, &key, Kind::Player, profile).await;
        }
        Query::Link(Kind::Team, id) => {
            let profile = fetch(client, &key, &["teams", &id], &[]).await?;
            return detail(client, &key, Kind::Team, profile).await;
        }
    };
    let result = fetch(
        client,
        &key,
        &["search", kind.plural()],
        &[("nickname", &name), ("game", "cs2"), ("limit", "12")],
    )
    .await?;
    Ok(json!({"type":"results","kind":kind.label(),"items":result["items"]}))
}

#[tauri::command]
pub async fn faceit_detail(
    state: State<'_, FaceitState>,
    kind: String,
    id: String,
) -> Result<Value, String> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
    {
        return Err("O identificador da FACEIT é inválido.".into());
    }
    let kind = Kind::parse(&kind)?;
    let key = state.key()?;
    let profile = fetch(&state.client, &key, &[kind.plural(), &id], &[]).await?;
    detail(&state.client, &key, kind, profile).await
}

async fn detail(client: &Client, key: &str, kind: Kind, profile: Value) -> Result<Value, String> {
    let id_field = match kind {
        Kind::Player => "player_id",
        Kind::Team => "team_id",
    };
    let id = profile[id_field]
        .as_str()
        .ok_or("A FACEIT retornou um perfil sem identificador.")?;
    match kind {
        Kind::Player => {
            let stats_path = ["players", id, "stats", "cs2"];
            let teams_path = ["players", id, "teams"];
            let recent_path = ["players", id, "games", "cs2", "stats"];
            let (stats, teams, recent) = tokio::join!(
                fetch(client, key, &stats_path, &[]),
                fetch(client, key, &teams_path, &[("limit", "20")]),
                fetch(client, key, &recent_path, &[("limit", "8")])
            );
            Ok(json!({"type":"detail","kind":"player","profile":profile,
                "stats":stats.ok(),"teams":teams.ok(),"recent":recent.ok()}))
        }
        Kind::Team => {
            let stats = fetch(client, key, &["teams", id, "stats", "cs2"], &[])
                .await
                .ok();
            Ok(json!({"type":"detail","kind":"team","profile":profile,"stats":stats}))
        }
    }
}

fn json_list(value: &Value) -> &[Value] {
    value.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn valid_faceit_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
}

fn has_team(history: &Value, team_id: &str) -> bool {
    history["teams"].as_object().is_some_and(|teams| {
        teams
            .values()
            .any(|team| team["team_id"].as_str() == Some(team_id))
    })
}

async fn recent_history(client: &Client, key: &str, player_id: &str) -> Result<Value, String> {
    fetch(
        client,
        key,
        &["players", player_id, "history"],
        &[("game", "cs2"), ("limit", "30")],
    )
    .await
}

#[tauri::command]
pub async fn faceit_import(
    state: State<'_, FaceitState>,
    kind: String,
    id: String,
) -> Result<Value, String> {
    if !valid_faceit_id(&id) {
        return Err("O identificador da FACEIT é inválido.".into());
    }
    let kind = Kind::parse(&kind)?;
    let key = state.key()?;
    let client = &state.client;
    let profile = fetch(client, &key, &[kind.plural(), &id], &[]).await?;
    let mut history = Vec::new();
    let mut warnings = 0;
    match kind {
        Kind::Player => {
            let result = recent_history(client, &key, &id).await?;
            history.extend_from_slice(json_list(&result["items"]));
        }
        Kind::Team => {
            let members: Vec<_> = json_list(&profile["members"])
                .iter()
                .filter_map(|member| member["user_id"].as_str().or(member["player_id"].as_str()))
                .filter(|id| valid_faceit_id(id))
                .take(8)
                .collect();
            if members.is_empty() {
                return Err(
                    "A FACEIT não retornou membros para localizar partidas deste time.".into(),
                );
            }
            let mut lookups = tokio::task::JoinSet::new();
            for member in members {
                let (client, key, member) = (client.clone(), key.clone(), member.to_owned());
                lookups.spawn(async move { recent_history(&client, &key, &member).await });
            }
            let mut successful = 0;
            let mut error = None;
            while let Some(response) = lookups.join_next().await {
                match response {
                    Ok(Ok(value)) => {
                        successful += 1;
                        history.extend(
                            json_list(&value["items"])
                                .iter()
                                .filter(|item| has_team(item, &id))
                                .cloned(),
                        );
                    }
                    Ok(Err(message)) => {
                        warnings += 1;
                        error = Some(message);
                    }
                    Err(_) => warnings += 1,
                }
            }
            if successful == 0 {
                return Err(error
                    .unwrap_or_else(|| "Não foi possível consultar os membros do time.".into()));
            }
        }
    }
    history.retain(|item| {
        item["finished_at"].as_u64().is_some_and(|time| time > 0)
            && item["match_id"].as_str().is_some_and(valid_faceit_id)
    });
    history.sort_by_key(|item| std::cmp::Reverse(item["finished_at"].as_u64().unwrap_or_default()));
    let mut seen = std::collections::HashSet::new();
    history.retain(|item| seen.insert(item["match_id"].as_str().unwrap_or_default().to_owned()));
    if history.is_empty() {
        return Err(match kind {
            Kind::Player => "A FACEIT não retornou partidas de CS2 finalizadas para este jogador.",
            Kind::Team => {
                "O histórico recente dos membros não contém partidas com o ID oficial deste time."
            }
        }
        .into());
    }
    history.truncate(12);
    let mut matches = Vec::new();
    let mut error = None;
    for batch in history.chunks(4) {
        let mut downloads = tokio::task::JoinSet::new();
        for game in batch {
            let (client, key, game) = (client.clone(), key.clone(), game.clone());
            downloads.spawn(async move {
                let match_id = game["match_id"].as_str().unwrap_or_default();
                let stats = fetch(&client, &key, &["matches", match_id, "stats"], &[]).await?;
                Ok::<_, String>(json!({"match":game,"rounds":stats["rounds"]}))
            });
        }
        while let Some(result) = downloads.join_next().await {
            match result {
                Ok(Ok(item)) => matches.push(item),
                Ok(Err(message)) => {
                    warnings += 1;
                    error = Some(message);
                }
                Err(_) => warnings += 1,
            }
        }
    }
    if matches.is_empty() {
        return Err(error.unwrap_or_else(|| "Nenhuma partida retornou estatísticas.".into()));
    }
    let name = profile["name"]
        .as_str()
        .or(profile["nickname"].as_str())
        .unwrap_or(&id);
    Ok(json!({"kind":kind.label(),"id":id,"name":name,"matches":matches,"warnings":warnings}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_names_and_faceit_profile_links() {
        assert_eq!(parse_query("  jNrz  "), Ok(Query::Name("jNrz".into())));
        assert_eq!(
            parse_query("https://www.faceit.com/pt/players/jNrz/stats/cs2"),
            Ok(Query::Link(Kind::Player, "jNrz".into()))
        );
        assert_eq!(
            parse_query("faceit.com/en/teams/abc-def?source=test"),
            Ok(Query::Link(Kind::Team, "abc-def".into()))
        );
    }

    #[test]
    fn rejects_other_domains_and_non_profile_routes() {
        for input in [
            "https://faceit.com.example.org/en/players/test",
            "https://faceit.com/en/room/test",
            "https://a@faceit.com/en/players/test",
            "https://faceit.com/en/players/a%2fb",
        ] {
            assert!(parse_query(input).is_err(), "{input}");
        }
    }
}
