# godot-pilot

Permite que um agente (Claude Code, Codex ou outro) **jogue e teste** qualquer jogo feito na Godot 4: ele vê a tela, usa teclado, mouse, gamepad e toque, e confere o resultado.

| Modo | O que roda | Quando usar |
| --- | --- | --- |
| `engine` | o projeto, direto na Godot | no dia a dia: abre em segundos |
| `app` | o aplicativo exportado para este computador | antes de entregar para Mac, Windows ou Linux |
| `browser` | a exportação web, com eventos reais do navegador | jogos para navegador |
| `phone=true` | qualquer um acima, com tela pequena e só toque | jogos de celular, testados no computador |

O projeto do jogo **nunca é alterado**. O piloto trabalha em uma cópia em `~/.cache/godot-pilot`, onde acrescenta a ponte de controle, e usa uma pasta de saves separada. A ponte só aceita conexão local, com uma senha nova a cada partida.

## Instalar

Precisa de Node 22+, Godot 4.5+ e, para `app` e `browser`, os modelos de exportação da Godot.

```sh
npm install
npx playwright install chromium
node bin/godot-pilot.mjs doctor
```

No Claude Code:

```sh
claude mcp add godot-pilot -- node /caminho/godot-pilot/bin/godot-pilot.mjs mcp
```

No Codex:

```sh
codex mcp add godot-pilot -- node /caminho/godot-pilot/bin/godot-pilot.mjs mcp
```

O guia para o agente está em `skills/godot-pilot/SKILL.md`. Copie a pasta para `.claude/skills/` (Claude Code) ou `.agents/skills/` (Codex) do seu jogo.

## Usar pelo terminal

```sh
godot-pilot open project=./meu-jogo mode=browser
godot-pilot look
godot-pilot click text="Novo jogo"
godot-pilot key keys=ArrowRight ms=500
godot-pilot check text="Fase 1"
godot-pilot save_recording file=playtests/inicio.json
godot-pilot close
```

`godot-pilot help` lista todos os comandos. São os mesmos no MCP.

## Gamepad, jogos de ação e controles remapeáveis

| Comando | Para que serve |
| --- | --- |
| `pad` | botões, analógicos e gatilhos: `pad 'left=[1,0]' rt=0.8 ms=500` |
| `combo` | entradas sobrepostas, cada uma com seu início e duração, inclusive vários dedos |
| `hold` | define tudo o que o jogador está segurando agora |
| `plug` | conecta ou desconecta um controle |
| `pace` | `stepped=true` para o jogo entre um comando e outro; `speed=0.5` é câmera lenta |
| `actions` | mostra as teclas e os botões ligados a cada ação e as repetições |

`key`, `pad`, `combo` e `hold` devolvem as ações do jogo que dispararam. É assim que se confere um remapeamento: a tecla nova dispara a ação, a antiga não, e tudo continua igual depois de reabrir com `fresh=false`.

Um modelo leva mais de um segundo por decisão. Em jogos rápidos há dois caminhos: `pace stepped=true`, em que o jogo espera, ou um script com reflexos em tempo real, como `examples/playtests/arena-reflexes.mjs`.

## Fuzzing

`godot-pilot fuzz rules=./rules.mjs minutes=5` joga ações sorteadas e confere regras que nunca podem quebrar. Ao falhar, guarda a semente, a tela e a menor sequência que repete o erro. O arquivo de regras exporta:

- `open`: como abrir o jogo
- `reset(session)`: volta ao começo e devolve o estado
- `observe(session)`: lê o estado
- `actions`: lista de `{ name, weight, make(rng, state), play(session, args) }`
- `invariants`: funções que recebem `{ before, after, action }` e devolvem o motivo da quebra, ou nada

## Limites

- Fora do navegador, o jogo recebe os eventos do gamepad, mas `Input.get_connected_joypads()` continua vazio. Para testar telas que dependem dessa lista, use `browser`.
- Vibração e sensores de movimento do controle não são simulados.
- Nos modos `engine` e `app`, a janela abre sem foco, para que o que você digita em outro programa não entre no jogo. No Mac ela ainda vem para a frente. Um jogo que pausa ao perder o foco pode ficar pausado.
- O perfil de celular simula tamanho e toque, mas não o desempenho nem o sistema de um aparelho real.
- No modo `engine` com celular, `OS.has_feature("mobile")` continua falso.
- `webkit` e `firefox` aceitam só um toque simples, sem arrastar com o dedo.
- Uma página publicada (`url=`) não tem a ponte: só imagem e coordenadas.
- Duas partidas do mesmo projeto no mesmo modo não podem rodar ao mesmo tempo.

## Como funciona

`src/stage.mjs` prepara a cópia, `src/native-target.mjs` e `src/web-target.mjs` abrem o jogo, `src/bridge.mjs` conversa com `bridge/pilot.gd` dentro dele, e `src/session.mjs` tem as ações do jogador. `npm test` joga os exemplos em todos os modos.

Adaptado de [godot-playtest-harness](https://github.com/bshare/godot-playtest-harness), de Brandon Share (MIT).

Os modelos 3D de `examples/simple-room` são do Furniture Kit 2.0, de [Kenney](https://kenney.nl/assets/furniture-kit) (CC0).
