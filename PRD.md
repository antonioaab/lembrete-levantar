# PRD — Lembrete de Levantar (extensão do Chrome)

- **Autor:** Antonio Brasil
- **Data:** 2026-09-25
- **Status:** Aprovado — v1.1 implementada (modo ausente, 2026-09-28; alarme de 10 s, 2026-09-29)
- **Uso:** pessoal (instalada em modo desenvolvedor, sem publicar na Chrome Web Store)

## 1. Problema

Passo muitas horas sentado sem perceber o tempo passar. Preciso de um lembrete que interrompa de verdade (visual e sonoro), em intervalos regulares, e que não dependa de eu lembrar de ligá-lo.

## 2. Objetivo

Uma extensão do Chrome que roda sempre em segundo plano, conta um intervalo (padrão de 40 min) e, ao fim, abre um lembrete com alarme sonoro alto. Posso confirmar que levantei ou adiar por 5, 10 ou 15 min. Se eu não responder em 30 s, o ciclo recomeça sozinho.

### Fora do escopo (v1)

- Histórico, estatísticas ou metas diárias.
- Sincronizar entre computadores.
- Suspender o contador por ausência. O contador **sempre conta**; a ausência só muda como o lembrete toca (RF12).
- Rodar com o Chrome fechado (limitação da plataforma, ver §8).
- Publicar na Chrome Web Store.

## 3. Conceitos

| Termo | Definição |
|---|---|
| **Ciclo** | Contagem do intervalo configurado (ex.: 40 min) até disparar o lembrete. |
| **Lembrete** | Janela popup aberta por até 30 s, com alarme em loop nos primeiros 10 s. |
| **Adiamento** | Novo prazo curto (5, 10 ou 15 min) depois do qual o lembrete dispara de novo. |
| **Pausa manual** | Suspensão por tempo indeterminado até eu retomar. |
| **Parar até** | Suspensão com data/hora de retorno definida. |
| **Horário de trabalho** | Dias da semana e faixa de horário em que a extensão fica ativa. Fora dele, fica suspensa. |

## 4. Estados

```
            ┌──────────── fim do intervalo ────────────┐
            │                                          ▼
       [CONTANDO] ◄── Levantei / timeout 30s ── [LEMBRETE ATIVO]
         │  ▲  ▲                                   │
         │  │  └──── fim do adiamento ◄── [ADIADO] ◄┘ (Adiar 5/10/15)
         │  │
         │  └── Retomar / chegou a data / início do expediente
         ▼
  [PAUSADO] · [PARADO ATÉ data/hora] · [FORA DO EXPEDIENTE]
```

Regra de precedência quando há mais de uma suspensão: **Pausa manual > Parar até > Fora do expediente**. A extensão só volta a contar quando nenhuma delas se aplica.

## 5. Requisitos funcionais

### RF1 — Execução contínua
1. O ciclo começa sozinho quando o Chrome abre e quando a extensão é instalada ou atualizada, sem nenhum clique.
2. O estado (fase atual, horário previsto do próximo lembrete, suspensões) persiste em `chrome.storage`, para sobreviver ao service worker ser suspenso pelo Chrome.
3. Ao reabrir o Chrome, começa um ciclo novo do zero (o tempo com o Chrome fechado não conta).

### RF2 — Intervalo configurável
1. Padrão: **40 min**.
2. Pode ser alterado nas configurações: inteiro de **1 a 180 min**.
3. Alterar o intervalo reinicia o ciclo atual com o novo valor.

### RF3 — Lembrete
1. Ao fim do ciclo, abre uma **janela popup** do Chrome em primeiro plano e com foco (pequena, ~380×320, centralizada no monitor principal).
2. Conteúdo: mensagem ("Hora de levantar!"), barra ou número com a **contagem regressiva de 30 s** e os botões:
   - **Levantei**: fecha o lembrete e reinicia o ciclo completo.
   - **Adiar 5 min** / **Adiar 10 min** / **Adiar 15 min**: fecha o lembrete e agenda o próximo para daqui a N min.
3. O **alarme toca em loop** desde que a janela abre até eu clicar em um botão ou **10 s** passarem (o que vier primeiro). Depois disso a janela continua aberta, em silêncio, até completar os 30 s.
4. **Timeout (30 s sem resposta):** fecha a janela e reinicia o ciclo completo (mesmo efeito de "Levantei").
5. Fechar a janela no "X" tem o mesmo efeito de "Levantei".
6. Só pode existir um lembrete aberto por vez. Se um novo disparo acontecer com a janela já aberta, a janela existente é reaproveitada e ganha foco.
7. Se o lembrete disparar enquanto o Chrome estiver minimizado ou sem foco, a janela popup ainda assim aparece na frente.

### RF4 — Adiamento
1. Adiar agenda o próximo lembrete para agora + N min (5, 10 ou 15).
2. Não há limite de adiamentos seguidos.
3. Ao fim do adiamento, o lembrete segue as mesmas regras do RF3 (inclusive o timeout de 30 s).

### RF5 — Som
1. Alarme embutido na extensão, alto e perceptível (um único som, sem opções).
2. Configurações: **controle de volume** (0 a 100%, padrão 100%) e botão **Testar som**, que toca ~3 s no volume escolhido.
3. Ouve-se o som mesmo com o foco em outra aba ou em outro aplicativo.

### RF6 — Contagem no ícone
1. O badge do ícone mostra os **minutos restantes** até o próximo lembrete (ex.: `23`), atualizado a cada minuto.
2. No último minuto, mostra `<1`.
3. Durante o lembrete, mostra `!` com cor de destaque.
4. Suspensa (pausa, parar até ou fora do expediente), mostra `II` em cinza.
5. O tooltip do ícone descreve o estado (ex.: "Próximo lembrete às 14:32", "Pausado até 25/09 às 08:00").

### RF7 — Popup da extensão (clique no ícone)
Mostra o estado atual e as ações rápidas:
- Estado e tempo restante (ex.: "Contando: 23 min restantes, às 14:32").
- **Levantei agora**: reinicia o ciclo na hora.
- **Pausar** / **Retomar** (RF8).
- **Parar até…** (RF9).
- Link para **Configurações**.

### RF8 — Pausa manual
1. **Pausar** congela o ciclo por tempo indeterminado.
2. **Retomar** continua **de onde parou** (tempo restante preservado). Ver decisão D4.
3. A pausa manual vale inclusive dentro do horário de trabalho.

### RF9 — Parar até data/hora
1. Suspende tudo até uma data/hora escolhida.
2. Atalhos: **1 hora**, **Até amanhã no início do expediente** e **Escolher data/hora** (seletor de data e hora).
3. Data/hora no passado é rejeitada com mensagem.
4. Ao chegar a data/hora, começa um **ciclo novo do zero**.
5. Botão **Cancelar parada** retoma na hora, com ciclo novo.
6. Se o Chrome estiver fechado na hora do retorno, a extensão retoma ao abrir (se já passou da data).

### RF10 — Horário de trabalho
1. Ativável nas configurações (padrão: **desativado**, ou seja, roda 24/7).
2. Configuração: dias da semana (checkboxes, padrão seg–sex) e faixa **início–fim** (padrão 08:00–18:00), iguais para todos os dias marcados.
3. Fora do horário, a extensão fica suspensa (sem lembretes).
4. Ao entrar no horário, começa um **ciclo novo do zero**.
5. Se um ciclo estiver no meio quando o expediente acabar, ele é descartado.
6. Faixa que cruza a meia-noite (ex.: 22:00–02:00) não é suportada na v1: fim deve ser maior que início.

### RF11 — Configurações (página de opções)
| Campo | Tipo | Padrão |
|---|---|---|
| Intervalo | número (1–180 min) | 40 |
| Volume do alarme | slider 0–100% + Testar som | 100% |
| Horário de trabalho ativo | toggle | desligado |
| Dias | checkboxes seg–dom | seg–sex |
| Início / fim | hora | 08:00 / 18:00 |

As alterações são salvas na hora (sem botão Salvar) e confirmadas com um feedback discreto ("Salvo").

### RF12 — Modo ausente (v1.1)
Motivo: o alarme em loop tocou por 30 s com o usuário no almoço e incomodou os colegas.
1. O contador **continua contando** normalmente com o usuário ausente.
2. Quando o lembrete dispara, a extensão consulta `chrome.idle`. O usuário é considerado **ausente** se a tela estiver bloqueada (`locked`) ou se não houver uso de teclado/mouse no sistema há N min (`idle`).
3. **Presente:** comportamento do RF3 (alarme em loop por 10 s, timeout de 30 s).
4. **Ausente:** toca **um bip só**, abre a janela do lembrete e **espera sem timeout**. O ciclo só recomeça quando o usuário fechar a janela ou clicar em Levantei. Adiar continua disponível.
5. Se o usuário ficar ausente durante o alarme em loop (ex.: bloqueia a tela), o som para e o lembrete passa para o modo de espera.
6. N é configurável (1–30 min, padrão **1 min**). Um falso positivo (lendo sem mexer no mouse) só troca o alarme por um bip, então o limite é curto.
7. Durante a espera, o badge mostra `!` e o popup mostra "Aguardando você fechar o lembrete".

## 6. Requisitos não funcionais

- **Manifest V3**, sem dependências externas, sem build (HTML/CSS/JS puro).
- **Sem rede:** nenhuma requisição externa; tudo local.
- **Permissões mínimas:** `alarms`, `storage`, `offscreen` (áudio) e `idle` (ausência). Sem `tabs` ou acesso a sites.
- **Precisão:** o lembrete dispara com no máximo ~1 min de atraso em relação ao previsto (limite prático do `chrome.alarms`).
- **Idioma:** interface em português.
- **Consumo:** desprezível; nada de `setInterval` rodando no service worker.

## 7. Arquitetura proposta

```
lembrete-levantar/
├── manifest.json
├── background.js        # service worker: máquina de estados, chrome.alarms, badge
├── offscreen.html/.js   # toca o alarme (Audio em loop, volume)
├── reminder.html/.js/.css  # janela do lembrete (botões + contagem 30s)
├── popup.html/.js/.css  # popup do ícone (estado + ações rápidas)
├── options.html/.js/.css   # configurações
└── icons/16,32,48,128.png
```

- **Agendamento:** `chrome.alarms` com nomes distintos (`cycle`, `snooze`, `reminder-timeout`, `resume-at`, `badge-tick`, `workhours-check`). O service worker é stateless; toda decisão lê o `chrome.storage.local`.
- **Som:** documento offscreen (`reason: AUDIO_PLAYBACK`), que contorna o bloqueio de autoplay e toca independente da janela. O background manda `play`/`stop` com o volume.
- **Timeout de 30 s:** controlado pelo background (alarme ou timestamp gravado) como fonte da verdade; a janela só exibe a contagem. Se o service worker acordar depois do prazo, ele encerra o lembrete.
- **Horário de trabalho:** recalculado a cada tick do badge (1 min) e no `onStartup`.

## 8. Limitações conhecidas

- **Chrome fechado = extensão parada.** Extensões MV3 não rodam com o navegador fechado. Mitigação: o ciclo reinicia ao abrir o Chrome.
- **Computador em suspensão:** alarmes atrasados disparam ao acordar. Como a ausência não é detectada (decisão do usuário), pode aparecer um lembrete logo depois de a máquina acordar.
- **Modo Não Perturbe do Windows** não afeta a janela popup nem o som (não usamos notificação nativa).
- **Volume do sistema no mudo** silencia o alarme; a extensão não controla o volume do Windows.

## 9. Critérios de aceite

1. Instalar a extensão: sem nenhum clique, o badge mostra `40` e passa a decrementar a cada minuto.
2. Com intervalo de 1 min, depois de ~1 min abre a janela com o alarme em loop e a contagem de 30 s.
3. Clicar em **Adiar 5 min**: o som para, a janela fecha e o badge mostra `5`; depois de 5 min o lembrete volta.
4. Não clicar em nada: o som para aos 10 s; aos 30 s a janela fecha e o badge volta ao intervalo configurado.
5. **Levantei** e fechar no "X" reiniciam o ciclo completo.
6. Mudar o intervalo para 25: o ciclo reinicia com 25 min.
7. **Testar som** toca no volume do slider; volume 0% fica mudo.
8. **Pausar**: badge `II` e nenhum lembrete; **Retomar** continua com os minutos que faltavam.
9. **Parar até** daqui a 2 min: badge `II`; depois de 2 min, ciclo novo do zero.
10. Horário de trabalho ativo e hora atual fora da faixa: badge `II` e nenhum lembrete; ao entrar na faixa, ciclo novo.
11. Fechar e reabrir o Chrome: ciclo novo, e as configurações e a "parada até" são preservadas.
12. Com foco em outro aplicativo (ex.: VS Code), o lembrete aparece na frente e o som é audível.

## 10. Decisões registradas

| # | Decisão | Motivo |
|---|---|---|
| D1 | Janela popup em vez de notificação nativa | Notificação do Chrome aceita no máximo 2 botões; precisamos de 4. |
| D2 | Alarme em loop por até 10 s (era 30 s na v1); janela segue 30 s | Escolha do usuário; reduzido em 2026-09-29 para incomodar menos. |
| D3 | ~~Ausência não é detectada; conta sempre~~ Substituída pela D8 | Escolha do usuário na v1. |
| D4 | Pausa manual retoma de onde parou; "Parar até" e início do expediente começam do zero | Pausa é curta (ex.: reunião) e o tempo sentado continua valendo; as outras suspensões são longas. Validado. |
| D5 | Timeout e fechar no "X" equivalem a "Levantei" | Requisito: "se não adiar em 30 s, reinicia o contador". |
| D6 | Horário de trabalho desligado por padrão | Mantém o comportamento "sempre roda" até eu configurar. |
| D7 | Alarme sintetizado (Web Audio), sem arquivo de áudio | Escolha do usuário; nada de assets binários. |
| D8 | Ausência não pausa o contador; só muda o lembrete para um bip + espera sem timeout (RF12) | Proposta do usuário em 2026-09-28, depois do alarme tocar no almoço. |

## 11. Perguntas em aberto

Nenhuma. Resolvidas em 2026-09-25: D4 validada; alarme sintetizado com Web Audio (D7).
