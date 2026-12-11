# Lembrete de Levantar

Extensão do Chrome que lembra você de levantar da cadeira a cada N minutos (padrão: 40), com alarme sonoro e opção de adiar por 5, 10 ou 15 minutos. Requisitos em [PRD.md](PRD.md).

## Instalar

A extensão não está na Chrome Web Store: você baixa a pasta e carrega no Chrome em modo desenvolvedor.

1. Baixe o código: no topo desta página, clique em **Code → Download ZIP** e extraia o arquivo numa pasta que vai ficar onde está (por exemplo, `Documentos`). Quem usa git pode clonar: `git clone https://github.com/antonioaab/lembrete-levantar.git`.
2. Abra `chrome://extensions`.
3. Ligue o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e escolha a pasta que tem o `manifest.json`. Pelo ZIP ela se chama `lembrete-levantar-main`; no Windows, a extração às vezes cria uma pasta com o mesmo nome dentro de outra, e a certa é a de dentro.
5. Fixe o ícone na barra (ícone de quebra-cabeça → alfinete) para ver os minutos restantes.

O contador começa sozinho. Para mudar o intervalo, o volume ou o horário de trabalho, clique com o botão direito no ícone → **Opções** (ou use o link **Configurações** no popup).

Não apague nem mova a pasta depois de instalar: o Chrome lê a extensão dela, e sem a pasta a extensão para de funcionar.

### Atualizar

Baixe o ZIP de novo e substitua os arquivos na mesma pasta (ou rode `git pull` no clone). Depois clique em **↻ Recarregar** no card da extensão em `chrome://extensions`. O mesmo vale depois de editar o código.

### Contribuições

O repositório é aberto só para leitura: não recebe pull requests nem issues.

## Como funciona

| Situação | O que acontece |
|---|---|
| Fim do intervalo | Abre uma janela por até 30 s, com o alarme em loop nos primeiros 10 s |
| **Levantei** ou fechar no "X" | Reinicia o ciclo completo |
| **Adiar 5/10/15** | Novo lembrete em N min |
| 30 s sem resposta | Para o som, fecha a janela e reinicia o ciclo |
| Fim do intervalo com você **ausente** (tela bloqueada ou sem teclado/mouse há 1 min) | Um bip só; a janela espera você fechar, sem os 30 s |
| Bloqueou a tela durante o alarme | O som para e a janela passa a esperar |
| **Pausar** / **Retomar** | Congela e continua de onde parou |
| **Parar até…** | Suspende até a data/hora; na volta, ciclo novo |
| Fora do horário de trabalho | Suspenso; ao entrar no horário, ciclo novo |

Badge do ícone: minutos restantes (azul), adiado (laranja), `!` com lembrete ativo e `II` quando suspenso.

## Dicas

- **Rodar com todas as janelas fechadas:** em `chrome://settings/system`, ligue "Continuar executando apps em segundo plano quando o Google Chrome for fechado". Com o Chrome encerrado por completo, a extensão não roda (limitação do Chrome); ao reabrir, começa um ciclo novo.
- **Janela na frente:** o Windows às vezes impede um app de roubar o foco. Nesses casos, a janela abre e o ícone do Chrome pisca na barra de tarefas, e o alarme toca de qualquer forma.
- O som sai pelo volume do Windows: com o sistema no mudo, o alarme não é ouvido.

## Testes

A máquina de estados do `background.js` é testada com as APIs do Chrome simuladas e o relógio controlado (sem dependências):

```bash
node tests/state-machine.test.mjs
```

## Estrutura

```
manifest.json      MV3, permissões: alarms, storage, offscreen, idle
background.js      service worker: máquina de estados, alarmes, badge
shared.js          padrões, horário de trabalho, formatação
offscreen.*        alarme sintetizado com Web Audio
reminder.*         janela do lembrete (Levantei / Adiar / contagem 30 s)
popup.*            popup do ícone (estado, pausar, parar até)
options.*          configurações
icons/             ícones gerados
tests/             simulação da máquina de estados
```

## Licença

[MIT](LICENSE): qualquer pessoa pode usar, copiar, modificar e distribuir o código para qualquer fim, inclusive comercial, desde que mantenha o aviso de copyright e o texto da licença. O código vem sem garantia.
