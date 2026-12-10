# Tactix para Windows

Modo de desenvolvimento: execute dev.cmd pelo CMD, ou abra o iniciador "Tactix - Desenvolvedor.cmd" na pasta outputs deste workspace. Para instalar as dependências do leitor de demos em um checkout novo, rode `npm ci` nesta pasta.

## Instalador e atualizações

No Windows x64, rode `npm ci` e `npm run release:windows`. O build grava o instalador NSIS, `latest.json` e as notas em `release/<versão>/`. O instalador inclui o leitor local de demos.

Para uma nova versão, alinhe `Cargo.toml` e `tauri.conf.json`, coloque as notas no início de `ui/settings/release-history.json` e gere o instalador novamente. Publique a tag `v<versão>` com `Tactix-Windows-x64-setup.exe` e `latest.json` anexados na mesma release. O app consulta o arquivo da release mais recente a cada dois minutos, compara a versão e valida o tamanho e o SHA-256 do instalador antes de aplicar a atualização silenciosamente a pedido do usuário.

O CMD inicia o Tauri CLI do checkout local do SFDownloader e o servidor Bun instalado em work/bun-tool. O servidor escuta em 127.0.0.1:1428. Salve ui/index.html para recarregar a janela automaticamente. Ctrl+C no CMD encerra a sessão.

Na aba Demo Test, selecione um arquivo `.dem` descompactado de CS2 de até 512 MiB. O leitor processa a demo no servidor Bun local. A biblioteca guarda as análises em `%LOCALAPPDATA%\local.cs2.analytics\demo-library.sqlite`. A opção de mostrar fotos consulta os avatares públicos da Steam usando os SteamIDs da partida.

O Replay 2D salva os estados e eventos por round, sem guardar o arquivo original. Demos analisadas antes dessa opção precisam ser importadas novamente para preparar o replay. Os radares e a calibração de mapas incluídos são da Valve, obtidos via [cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons). Quando falta o radar de um mapa, o visualizador usa uma grade de coordenadas.

As fotos dos mapas na Visão Geral usam as capturas disponíveis no mesmo repositório, convertidas localmente para WebP.

As trajetórias das granadas usam as posições registradas dos projéteis. Reimporte a demo original para adicionar trajetórias a um replay salvo antes desse recurso. Disparos com impacto registrado desenham o traço até o ponto registrado. Nas demais gravações, o efeito parte da arma e segue brevemente a direção da mira.

O painel Economia usa os valores da gravação para mostrar saldo inicial, saldo no tick atual, gasto acumulado no round e valor do equipamento no fim da fase de compra. Demos importadas antes desse painel precisam ser reimportadas para preencher os campos adicionais.

Os SVGs de equipamento e headshot do feed são ícones do CS2 extraídos dos arquivos da Valve pelo projeto [counter-strike-icons](https://github.com/Juknum/counter-strike-icons), fixado em `887f3e5fc9191000c762fda393327b0552998e95`. O material usa a licença de ativos incluída pelo projeto em `ui/demo/equipment/LICENSE-upstream.txt`.

Vetores da interface: PulsoIcon 6.2.0, licença ISC em ui/PulsoIcon-LICENSE.txt.


