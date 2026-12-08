# Changelog

As mudanças notáveis do LocalNeuron estão neste arquivo, no estilo [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

Cada entrada vem de uma fonte conferível: notas em `docs/localneuron-*.md`, a revisão `docs/release-readiness.md`, tags Git, `catalog/downloads.json`, `catalog/releases.json` ou `package.json` (versão atual `0.29.0`). Não há notas separadas da 0.22 à 0.26. As notas da 0.8 à 0.21 entraram no Git juntas no commit `26d2165` (14/09/2026); a data de criação do arquivo não é a data de cada versão, e por isso essas versões ficam sem data.

O fluxo de release só continua quando três valores são iguais: a tag `vX.Y.Z`, o campo `version` de `package.json` e a seção datada `## [X.Y.Z]` deste arquivo. A data pode usar hífen ou travessão.

## [Não publicado]

## [0.29.0] - 2026-12-06

### Adicionado

- A interface do aplicativo passa a ter inglês, além do português do Brasil. O padrão segue o idioma do sistema: o que começa com `pt` continua em pt-BR. Em Configurações, Idioma oferece Automático, Português (Brasil) e English. Também dá para forçar com `?lang=en` ou `LOCALNEURON_LANG`. O Chat, a navegação (incluindo o caminho Trabalhar / Conta) e Configurações entram na tradução.
- O Pro passa a oferecer plano mensal ou anual, com 7 dias grátis, uma vez por pessoa e por cartão. O teste só fica reservado quando a assinatura existe. Cartão ou e-mail repetido, guardados só como HMAC, encerra o teste na hora. O portal só cancela a renovação e atualiza o pagamento. A cobrança roda em Edge Functions e Postgres no Supabase (`sa-east-1`) e continua desligada até `subscription-config.json` receber o serviço. O passo a passo está em `docs/billing-deploy.md`.
- A biblioteca quantiza um modelo já instalado, em GGUF com llama-quantize ou em MLX no Mac, e salva o resultado como outro modelo. O original permanece. A comparação das abordagens está em `docs/quantizacao.md`.
- Anexos de texto e PDF passam a ser divididos em trechos, indexados no computador e consultados na conversa. Sem um modelo de embeddings, os trechos ficam guardados e a busca semântica avisa que não está disponível (#46).
- O Modo servidor começa desligado e distingue Contribuir, Gerenciar e Só usar. O mapa lê o estado do EXO. RDMA permanece só como caminho futuro; a conexão desta fase é TCP (#57).
- O gateway do Modo servidor escuta só na rede local, na porta 52416, com pareamento por código de seis dígitos e chave por máquina. Enquanto o EXO está ligado, a porta 52415 continua sem senha (#59).
- O site ganha SEO, página 404 e a escolha do idioma pelo navegador (#62).
- A especificação da tela Equipes entra em `docs/design/equipes/`, com marcas e mockup. Minha equipe permanece (#66).
- Quem ainda tem cofre com senha fica com uma cópia datada. O Chat abre com a chave da máquina. O botão Importar cópia com a senha só aparece em Configurações se a cópia tiver a pasta do banco. Importar substitui as conversas atuais: elas ficam guardadas à parte e somem do aplicativo. Para trazer as conversas de volta, vá em Configurações e use Importar cópia com a senha, com a senha de antes (#69).
- No chat vazio, uma linha discreta diz “Funciona sem internet: tudo roda no seu computador” (#103).
- No primeiro uso da narração, o Estúdio mostra um teste de cerca de 5 segundos com a voz em português brasileiro do sistema e o botão **Ouvir amostra**. Sem voz pt-BR, a tela indica onde instalá-la. Quem já escolheu uma voz, ouviu a amostra ou gerou uma narração não vê o teste outra vez (#109).
- Na primeira sessão, com o chat vazio, aparece o card **Comece sem conta** com três pedidos prontos: resumir um texto, escrever um e-mail e explicar um conceito. Um clique envia o pedido ao chat neste computador, sem conta. O card some depois da primeira conversa ou quando a pessoa fecha (#110).
- Quando o primeiro modelo local termina de instalar, o aplicativo seleciona esse modelo, abre o Chat se a pessoa ainda está na biblioteca e mostra “Pronto. Escreve algo abaixo.”. Da segunda instalação em diante, continua só o aviso “Pronto.” (#122).
- Em Configurações, “Onde ficam minhas conversas” mostra a pasta local do histórico, e **Abrir pasta** abre essa pasta no sistema (#125).
- Sem modelo selecionado, o Chat não envia a mensagem e não troca de página. O compositor avisa “Nenhum modelo carregado.” e oferece **Escolher modelo** (#126).
- Quando a conversa já tem mensagens, o Chat mostra “Enter envia · Shift+Enter quebra linha”. A dica some depois de três envios concluídos (#127).
- A página Modelos passa a usar as chaves de pt-BR e de inglês. Os filtros comparam um id estável, e só o rótulo é traduzido (#128).
- Com o filtro **Cabe agora** vazio, sem busca e com a família em Todas, a biblioteca explica que nenhum modelo cabe na memória livre e oferece **Ver modelos para este PC** (#130).
- O título da janela mostra o nome da conversa no Chat. Fora do Chat, volta a LocalNeuron. Se a resposta termina com a janela fora de foco, o título avisa que a resposta está pronta (#132).
- Dá para fixar uma conversa. As fixadas ficam no grupo **Fixadas**, no topo da lista, e o estado permanece neste computador (#134).
- No Chat, Ctrl+N no Windows e no Linux, e ⌘N no Mac, abre uma conversa nova e devolve o foco ao campo (#136).
- A última mensagem de quem escreve ganha **Editar**. Enviar substitui essa mensagem e gera outra resposta; Esc restaura o rascunho (#140).
- Soltar arquivos na janela do Chat anexa pelo mesmo caminho do botão de anexar, com os mesmos limites e tipos (#142).
- Esc para a resposta que está sendo gerada, do mesmo jeito que o botão Parar, quando nenhum outro painel está usando essa tecla (#146).
- O Chat chama ferramentas de servidores MCP por HTTP JSON-RPC. A lista fica em Configurações, começa vazia e é gravada neste computador. HTTP só neste computador; na internet, o endereço precisa ser HTTPS (#148).
- A busca da lista de conversas casa com o título ou com o texto de uma mensagem, sem diferenciar maiúsculas nem acentos (#150).
- Se a pessoa sobe no histórico, o Chat mostra **Ir para o fim**. O clique volta à mensagem mais recente (#153).
- O README responde se o Chat lê PDF, texto, DOCX, planilha e código, e em quais sistemas o aplicativo funciona (#157).
- O README explica que não é preciso criar conta para conversar com um modelo local. O backup é a pasta de dados inteira, com o aplicativo fechado, e a restauração usa **Abrir uma pasta de dados existente**. Desinstalar não apaga essa pasta (#158).
- O README explica que a placa de vídeo não é obrigatória: o motor de texto usa Metal no Mac com Apple Silicon e a CPU nos pacotes de Windows e Linux x64. O aplicativo avisa de uma versão nova e não instala sozinho; em Configurações, Atualizações, dá para ligar o aviso ou verificar na hora (#160).

### Alterado

- As mensagens ao abrir um espaço dizem “banco de dados”.
- No Chat, o seletor de modelo e o nome da IA na mensagem traduzem os sufixos curtos integrado, MLX integrado, pasta externa e Rede EXO. Em inglês, integrado fica built-in.
- Os textos fixos do Chat assistido passam ao catálogo de pt-BR e de inglês. Trechos consultados, trechos locais e mensagens encontradas concordam no singular e no plural. Também entram ramificar, memória, busca, comandos reutilizáveis, a rejeição de anexo e a falha de leitura (#161).
- Uma conexão MCP pode ser editada em Conexões. Dá para corrigir o comando, os argumentos e a opção rede confiável. A validação é a mesma de uma conexão nova. O token permanece se o campo ficar vazio e o endereço não mudar de origem. Trocar a origem sem um token novo apaga o antigo. Remover token apaga o token guardado. A lista de conexões não devolve comando nem argumentos; eles só aparecem ao editar.
- O navegador da IA aplica a mesma política de endereço público ao WebSocket (`ws` e `wss`).
- Uma conexão MCP local deixa de aceitar um shell como comando (`/bin/bash`, `cmd.exe` e equivalentes). O comando precisa ser o caminho absoluto do programa, e os argumentos vão no campo separado. Uma conexão já salva que apontava para um shell falha no próximo teste até ser editada em Conexões: aponte o comando para o programa e passe os argumentos à parte.
- HTTPS de uma conexão MCP para IP privado ou VPN (Tailscale) só funciona se a conexão estiver marcada como rede confiável. A opção nasce desligada. Uma conexão antiga nessa situação pode ser editada em Conexões e marcada.
- O aplicativo abre direto no Chat, na primeira execução e na atualização. A confirmação da senha do cofre antigo deixa de aparecer: a cópia datada é guardada sozinha, sem pedir senha, código ou PIN. O botão Importar cópia com a senha só aparece se a cópia tiver a pasta do banco. Importar substitui as conversas atuais: elas ficam guardadas à parte e somem do aplicativo. Para trazer as conversas de volta, vá em Configurações e use Importar cópia com a senha, com a senha de antes (#77).
- O aplicativo abre direto, sem tela de desbloqueio; a chave do cofre fica no armazenamento seguro do sistema, e a interface deixa de oferecer desbloqueio e senha (#50).
- A tela Equipes passa a esse nome, em pt-BR, com o visual grafite. Os identificadores internos continuam `crews` e `/v1/crews` (#58).
- O download de Linux no site oferece o AppImage da 0.28.1, junto do DEB e do pacote Arch (#60).
- Os tokens de cor da página Equipes passam a usar os mesmos nomes do mockup (#61).
- O aplicativo passa ao visual grafite compartilhado (`public/tokens.css`). A tela Preferências passa a se chamar Configurações (#63).
- A pasta `website/` em main fica vazia de propósito e deixa de ser o site. O site publicado mora na branch `gh-pages` (#64).
- O site em `gh-pages` adota o visual sóbrio e o guia de instalação do Linux deixa de citar o ZIP antigo (`Instalar.zip`) (#65).
- A tela Equipes segue a especificação visual: visão, lista, conversa, painel e marcas. O menor modelo local vem primeiro, e modelos grandes ficam só para o coordenador, em Avançado (#67).
- Os guias passam a chamar essa tela de Configurações, e esta seção registra os PRs já na main (#74).
- Os recursos avançados exigem uma assinatura Pro ativa, com o diálogo de upgrade, antes de executar. O Grátis continua para conversar, baixar e rodar modelos, voz, Estúdio básico e uma chave de API. **Meu plano** deixa de dizer que o Pro está “Em preparação” e explica que a compra abre neste aplicativo quando a URL e a chave pública desta instalação estiverem configuradas. Esta compilação não inicia cobrança (#104).
- O Electron e o `@electron/fuses` sobem de versão, e WasmTrapHandlers fica explícito em Enabled (#94).
- Quando a consulta de versões falha, Configurações explica o que aconteceu e oferece **Tentar de novo** (#101).
- O item da página atual volta a mostrar **Atual**. O foco visível da navegação e da tela Equipes fica acima do contraste pedido (#102).
- Oito pacotes npm sobem de versão. O major 4 do `postgres` fica para um PR próprio (#120).
- As atualizações automáticas de dependências sobem pacotes npm e as ações do CodeQL. O Electron fica em 45.6.0 e o pacote npm `postgres` no patch 3.4.10 (#118, #129, #139, #151, #152, #159).

### Corrigido

- Salvar os membros de uma equipe volta a funcionar (#75).
- Importar um PDF deixa de derrubar o backend do aplicativo de mesa (#98).
- Excluir uma conversa deixa de falhar com o aviso de corpo JSON vazio (#131).
- Excluir uma conversa também apaga o índice do anexo, na mesma transação. Se essa consulta falha, a conversa continua. O texto enviado que já está no registro `chat.sent` permanece. Enquanto uma resposta está em geração, a exclusão continua recusada. A busca da lista ignora espaços no começo e no fim; uma busca só com espaços mostra todas as conversas (#154).

### Segurança

- Electron e servidor local mais protegidos. Os registros não guardam conversas, caminhos nem chaves, e a consulta automática de versão vem desligada em instalação nova (#78).

### Avisos de atualização

- Os recursos avançados passam a exigir uma assinatura Pro ativa, com o diálogo de upgrade, antes de executar. Enquanto a cobrança desta instalação não está ligada, Meu plano explica que a compra abre neste aplicativo só quando a URL e a chave pública estiverem configuradas, e que esta compilação não inicia cobrança (#104).
- Quem ainda tem o cofre antigo fica com uma cópia datada. O botão Importar cópia com a senha só aparece se a cópia tiver a pasta do banco. Importar substitui as conversas atuais: elas ficam guardadas à parte e somem do aplicativo. Para trazer as conversas de volta, vá em Configurações e use Importar cópia com a senha, com a senha de antes (#69, #77).
- O Electron do aplicativo passa à versão 45.
- Uma conexão MCP local deixa de aceitar um shell como comando. Uma conexão já salva que apontava para um shell falha no próximo teste até ser editada em Conexões.
- A consulta automática de versão vem desligada em instalação nova (#78).

## [0.28.1] - 2026-10-19

- A 0.28.0 não chegou a publicar binários. O empacotamento instala o `Electron.app` no macOS e entrega os caminhos do NSIS com barra invertida, gerando DMG, ZIP, Setup, AppImage, DEB, pacote Arch e `SHA256SUMS.txt` (#42).
- A narração usa a voz do sistema e o instalador deixa de embutir o eSpeak (#11).
- A primeira utilização sugere um único modelo de acordo com a RAM (#31).
- Os restos visíveis de Colmeia passam a LocalNeuron (#15).
- O formulário de bug em português acompanha os pacotes reais e deixa de citar RPM (#5).
- A instalação guarda um backup offline, e os testes cobrem migrações e os aliases de ambiente (#34).
- A biblioteca acompanha o download sem baixar o catálogo inteiro (#18).
- Os testes aceitam a mensagem opcional do `assert` no TypeScript 7 (#40).
- O CI ganha ESLint e Prettier (#10).
- O SDK MCP sobe de versão e o OAuth deixa de aceitar qualquer host HTTPS (#13).

## [0.28.0] - 2026-10-19

- O aviso de atualização reconhece DMG, ZIP, AppImage, DEB, pacote Arch e o Setup NSIS, inclusive as tags já publicadas (`v0.27.0-linux.3` e `v0.26.0`), e só aparece quando há pacote mais novo para o sistema atual (#20).
- `website/downloads.json` e `website/releases.json` passam a sair de um único catálogo, e a conferência ignora CRLF no Windows (#20).
- O EXO gerenciado fica no loopback, salvo quando a exposição na rede local é explícita (#21).
- A landing ganha traduções e a versão visível do site permanece alinhada aos pacotes publicados da 0.27.0 (#17).
- A documentação corrige a restauração, os títulos e este changelog (#16).
- Ilhas de navegação, mascote e contraste ficam mais fáceis de reconhecer (#9).
- O esquema do PGlite passa a ter versão e as bases antigas são preservadas (#24).
- `LOCALNEURON_*` vira o alias preferido das variáveis `COLMEIA_*` (#23).
- O nome do pacote e o iniciador ficam LocalNeuron, e o CI deixa de compilar duas vezes (#19).
- O CI ganha gitleaks, CodeQL e npm audit (#14).
- O Dependabot semanal cobre npm e GitHub Actions (#12).
- Dependências apontadas pelo npm audit são atualizadas (#8).
- O projeto fica marcado como software proprietário (#7).
- Os testes do CI passam a rodar em macOS, Windows e Linux (#6).
- A primeira visita e a comparação com o LM Studio ganham texto novo (#4).
- A documentação corrige a contagem de testes, o índice e as pastas de dados (#3, #2).
- O repositório ganha `.env.example` e a tabela de variáveis (#1).
- As ações do GitHub Actions usadas no CI e na release sobem de versão: checkout, setup-node e setup-python para a 7, upload-artifact para a 7 e download-artifact para a 8 (#37).
- As janelas Electron ficam isoladas: navegação externa só em http/https e o preload só chama a lista fechada de canais (#26).
- A Minha API responde 429 com Retry-After quando a chave ou o IP passa do limite, e a interface avisa se a Minha API ou o EXO local escuta fora do loopback (#29).
- O workflow de release no GitHub Actions dispara com a tag `vX.Y.Z`. O disparo manual não publica. Ele gera ZIP e DMG de macOS Apple Silicon com a assinatura ad hoc já existente, DEB, pacote Arch e AppImage no Linux, e o instalador NSIS no Windows, anexa `SHA256SUMS.txt` e abre a GitHub Release em rascunho. Não usa segredo nem notarização (#20).

## [0.27.0] — 2026-09-17

Nota: [LocalNeuron 0.27](docs/localneuron-0.27.md), commit `2e37cfb`. O `website/releases.json` resume: acesso lembrado opcional, wizard que preserva a conclusão, equipes em um clique, tarefas por especialista, melhor uso do contexto e avisos de novas versões.

Não existe tag `v0.27.0`. As tags leves abaixo apontam para commits do instalador Linux, posteriores a essa nota:

- `v0.27.0-linux.1` (2026-09-20, `dd20c50`) — “Repair damaged Linux installations and record runtime validation”.
- `v0.27.0-linux.2` (2026-09-20, `0e8b42b`) — “Add clickable Linux installer with automatic launch and cancellation”.
- `v0.27.0-linux.3` (2026-09-27, `c27fcae`) — “Keep native downloads gated until release assets finish uploading”. É a tag do instalador Linux em `website/downloads.json`.

## [0.26.0] — 2026-09-14

Tag leve `v0.26.0` (`42bf83d`, “Show current LocalNeuron interface in public documentation”). Não existe `docs/localneuron-0.26.md`. Mac e Windows em `website/downloads.json` usam esta tag. O commit `26d2165`, no mesmo dia, publica o código, a documentação e o site.

## [0.23.0]

Revisão de 13/09/2026 em [release-readiness.md](docs/release-readiness.md). A data está no próprio documento. Não há tag Git nem `docs/localneuron-0.23.md`.

## [0.21]

[Interface profissional](docs/localneuron-0.21.md).

## [0.20]

[Mascote 2D e expressões](docs/localneuron-0.20.md).

## [0.19]

[Mascote](docs/localneuron-0.19.md).

## [0.18]

[Um Pro mais fácil de reconhecer e usar](docs/localneuron-0.18.md).

## [0.17]

[Central Pro](docs/localneuron-0.17.md).

## [0.16]

[Imagem, vídeo e identificação visual](docs/localneuron-0.16.md).

## [0.15]

[Biblioteca e acesso](docs/localneuron-0.15.md).

## [0.14]

[Assinatura Pro mensal](docs/localneuron-0.14.md).

## [0.13]

[Chat e ferramentas](docs/localneuron-0.13.md).

## [0.12]

[Pro e Estúdio](docs/localneuron-0.12.md).

## [0.11]

[Estúdio de criação](docs/localneuron-0.11.md).

## [0.10]

[Interface](docs/localneuron-0.10.md).

## [0.9]

[Voz e biblioteca](docs/localneuron-0.9.md).

## [0.8]

[Motores e uso local](docs/localneuron-0.8.md).
