---
name: Mnemosyne OS
description: Cyberdeck tático expressivo para mesas de RPG
colors:
  background: "#0e1018"
  surface: "#181b28"
  raised: "#24283a"
  input: "#131622"
  border: "#454b63"
  control-border: "#858da8"
  text: "#edf0fa"
  muted: "#b2b9ce"
  primary: "#b49aef"
  primary-ink: "#181622"
  primary-hover: "#d39bff"
  success: "#50e879"
  danger: "#ff5268"
  warning: "#ffc247"
  info: "#40dfff"
  focus: "#d5a2ff"
  selected: "#30213f"
  danger-hover: "#382030"
  game-breath: "#ff5268"
  game-adrenaline: "#ffc247"
  game-evolution: "#40dfff"
  game-positive: "#43f0bc"
  game-neural: "#b49aef"
  scene-enemy: "#ff5268"
  scene-hack: "#40dfff"
  scene-chase: "#579bff"
  scene-npc: "#ff8a38"
  scene-companion: "#50e879"
  scene-counter: "#43f0bc"
  scene-objective: "#ffc247"
  scene-text: "#8582ff"
  scene-image: "#ff5bd1"
  scene-net: "#b49aef"
typography:
  display:
    fontFamily: "Chakra Petch, Barlow, system-ui, sans-serif"
    fontSize: "2rem"
    lineHeight: 1.25
  headline:
    fontFamily: "Chakra Petch, Barlow, system-ui, sans-serif"
    fontSize: "1.5rem"
    lineHeight: 1.25
  title:
    fontFamily: "Chakra Petch, Barlow, system-ui, sans-serif"
    fontSize: "1.25rem"
    lineHeight: 1.25
  body:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: "1rem"
    lineHeight: 1.5
  label:
    fontFamily: "Barlow, system-ui, sans-serif"
    fontSize: ".75rem"
  numeric:
    fontFamily: "IBM Plex Mono, monospace"
    fontSize: "16px"
rounded:
  control: "0px"
  card: "0px"
  modal: "0px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  input:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
---
# Design System: Mnemosyne OS

## Overview

**Creative North Star: "Tactical Cyberdeck"**

Um cyberdeck tático expressivo, futurista e modular, destinado à operação de mesas de RPG durante sessões prolongadas. A personalidade vem da tipografia técnica, dos símbolos, dos recursos mecânicos e da cor contextual; a estrutura permanece legível e previsível. A profundidade é tonal, não ornamental.

**Key Characteristics:**
- Geometria angular e compacta.
- Hierarquia operacional antes da ornamentação.
- Expressividade localizada em estados, símbolos e recursos.
- Paletas personalizáveis e semântica mecânica independentes.

Fonte de verdade executável: `src/styles/tokens.css` e `src/styles/components.css`. Este documento registra a fundação vigente e a direção aprovada, não substitui o CSS nem afirma uniformidade de todas as regras legadas.

## Colors

O violeta de interface orienta ações e seleção; superfícies grafite sustentam leitura prolongada. Texto claro e metadados cinza distinguem níveis de informação. Verde, rosa, amarelo e ciano comunicam sucesso, perigo, aviso e informação da interface. São tons vivos e contrastantes; a cor de ação/seleção permanece violeta. Títulos, superfícies, metadados e recursos inativos ficam neutros. O ciano de Netrunning marca seus comandos e a seleção de redes, não altera as cores de nós e conexões. Campos, cartões e botões se distinguem por superfície, espaçamento e tipografia. Reservar contornos de alto contraste para foco por teclado, validação e seleção.

**The Mechanical Color Rule.** Os recursos mantêm suas famílias cromáticas: vermelho para fôlego e balas letais, âmbar para adrenalina, violeta para instabilidade/protagonismo e ciano para evoluções. Usar a cor nos valores, segmentos preenchidos, marcos, ícones e bordas superiores mecânicas com 90% da cor original, não em toda a superfície. As categorias de cenas têm tokens próprios. A cor personalizada armazenada permanece intacta nos acentos e na paleta; metadados dos registros e títulos personalizados de cenas usam texto neutro; acentos decorativos preservam a cor original. Tintura de módulo de 9%; acentos e ícones decorativos usam a cor escolhida sem mistura. Dados do rolador, estados do mapa, retratos e arte não seguem automaticamente a paleta de interface.

Os tokens de texto e estado são testados contra as quatro superfícies de leitura e contra a seleção. Os pares de texto usam mínimo de 4,5:1 e bordas/foco, 3:1. Isso é uma verificação da paleta, não de toda a interface renderizada. A aplicação é escura por intenção; não há tema claro.

## Typography

Chakra Petch para títulos e identidade; Barlow para leitura, formulários e comandos; IBM Plex Mono para valores e identificadores técnicos. A escala normativa da fundação está no frontmatter; superfícies legadas podem usar tamanhos locais. Controles usam .875rem, registros 1rem, metadados secundários 13px. Usar números tabulares nos indicadores e permitir quebra de nomes extensos sem comprimir ações.

## Layout

Ritmo de 4, 8, 12, 16, 24 e 32px. Preferir alinhamento, proximidade e largura intrínseca a caixas adicionais. A ficha responde à largura disponível; retrato de referência 180px e proporção 3:4. Navegação lateral passa a inferior em 900px; a barra lateral reduz em 1100px. Controles compartilhados têm mínimo de 36px, passando a 44px em 760px ou ponteiro coarse. Campos móveis usam pelo menos 16px. Modais de imagem preservam proporção e se ajustam ao conteúdo. Netrunning móvel usa inspetor modal, sem comando redundante de recolher painel desktop.

## Elevation & Depth

Separar fundo, superfície, superfície elevada e campos por tonalidade. Sombra de popover: `0 8px 24px #0008`. Usar `--ui-shadow-card` nos cartões elevados. Evitar contornos sólidos de 1px, inclusive os simulados com sombras internas. Separar grupos com espaço e alternar superfícies entre níveis. Em Fôlego, usar segmentos vazios em grafite azulado sobre fundo escuro, vermelho para perdas e âmbar com raio para posições especiais.

## Shapes

Controles, cartões e modais compartilhados são angulares (0px). Preservar silhuetas mecânicas, dados, mostradores circulares, trilhas segmentadas e bordas de canvas. Metadados passivos devem parecer texto, não comandos.

## Netrunning

- Na projeção, o mapa abaixo de 62% de zoom prioriza nome, acesso e alerta. Preservar as dimensões dos nós e os pontos de conexão. O editor mantém o conteúdo completo em qualquer escala.
- Os cantos claros marcam o nó selecionado. Destacar somente as conexões diretas e manter as cores escolhidas para os fios. A seleção é estática após uma transição breve.
- Entrada, acesso liberado, nó hackeado e bloqueio compartilham símbolos entre mapa, lista e detalhes. Reservar a hachura cinza para bloqueio e o alerta vermelho para Black ICE ativo. Defesa e ataque seguem as cores de combate.
- Em telas estreitas, o botão de detalhes identifica o nó selecionado. Exibir o valor e o estado do rastreio junto à trilha, inclusive com o painel aberto.

## Direção artística das cenas

- O diretor e os jogadores compartilham o título com as duas diagonais do Mnemosyne e a silhueta urbana em SVG. A ilustração é estática, decorativa e fica fora da grade que mede os módulos.
- O cabeçalho identifica a família do módulo e herda a cor personalizada. A direção do contador acompanha o nome. Em colunas estreitas, os comandos podem ocupar uma linha própria para preservar a leitura.
- No combate, combinar escudo e ciano para defesa, mira e vermelho para ataque. Manter o texto visível e os valores claros. O fôlego conserva as cores mecânicas e as ações especiais usam âmbar. A largura do cartão determina a composição, inclusive quando há retrato.

## Iconografia da ficha

- Usar `UiIcon` na grade de 24 × 24 com traço de 1,8, junções arredondadas e `currentColor`. Ações e recursos usam 18 px, condições 20 px e categorias de registro 22 px. Manter nomes acessíveis nos comandos e ocultar SVGs decorativos dos leitores de tela.
- Reconhecer equipamento pela silhueta. Pistola, lâmina, colete, cyberdeck e caixa distinguem os tipos. O implante usa um núcleo conectado. O editor e o cartão exibem o mesmo padrão e respeitam o ícone escolhido pelo jogador.
- Usar a cor da ficha nas superfícies e nos títulos com `--sheet-accent` e `--sheet-ink`. O símbolo do registro herda `--accent` e o recurso herda `--tone`. Até 350 px de largura da ficha, omitir o raio e a estrela dos títulos, já presentes nas trilhas.

## Components

- Botões: primário violeta, secundário elevado, ghost e ações de linha transparentes, perigo com cor semântica. Hover e foco distinguíveis; foco compartilhado de 2px com offset de 2px. Desabilitado com opacidade .58.
- Comandos de ícone: área de 36/44px, ícone de 18px, sem moldura permanente; seleção contextual.
- Campos e selects: fundo contrastante, largura flexível, foco visível; menus acomodam opções e viewport. Campos legados podem usar a superfície input.
- Cartões: superfície tonal e sombra suave; títulos longos não devem disputar espaço com comandos. Condições da equipe mantêm caixas quando úteis.
- Inventário: quantidade e armazenamento agrupados; mão representa carregado, caixa representa guardado.
- Navegação: estado ativo evidente, navegação inferior no celular. Não duplicar comandos desktop em modais móveis.
- Rolador: preservar dados, cores de resultado, animações e transações; priorizar reserva, aposta e ação de rolar.
- Movimento: fundação usa 120ms e 180ms; ambos zerados com prefers-reduced-motion. Curva de chegada compartilhada cubic-bezier(.16,1,.3,1). Acordeões e menus usam revelação breve por opacidade; inventário e abas da ficha usam deslocamento curto. Modais e painéis entram em 300ms, sem atrasar o fechamento; segmentos mecânicos interpolam cor e ícones de armazenamento sinalizam a troca.  condições e risco têm pulsos finitos. O mapa não interpola a largura do canvas ao recolher o inspetor. Cartões de cena revelam por opacidade sem deslocar a grade; seleção de nós contrai o contorno de foco, e o inspetor móvel entra sem substituir o transform do gesto de arrastar. O resultado do rolador permanece o momento expressivo principal. Novas microinterações devem comunicar mudança real, sem bloquear operações.

## Do's and Don'ts

### Do
- Reutilizar tokens e componentes compartilhados antes de criar variantes.
- Preservar cores mecânicas, paletas personalizadas e geometria dos recursos.
- Validar desktop e celular, nomes longos, foco e movimento reduzido.
- Editar a regra responsável e remover declarações obsoletas; manter mudanças pequenas e reversíveis.

### Don't
- Não adicionar dependências, CSS duplicado ou código órfão para acabamento visual.
- Não transformar metadados passivos em botões nem encaixotar toda informação.
- Não ocultar ações essenciais nem alterar mecânicas, persistência ou permissões em mudanças visuais.
- Não impor cores decorativas sobre estados mecânicos ou paletas do usuário.

### Diagnóstico anatômico de cyberware

A HUD biomédica utiliza as variantes SVG originais do pacote em `src/assets/anatomy`, todas com o mesmo quadro vetorial 560 × 1000. O manifesto é a fonte única das categorias, variante geral, cores de sistema e coordenadas anatômicas. As imagens externas isolam IDs internos de gradientes e máscaras, preservando a arte original. As camadas disponíveis são pré-carregadas quando a HUD é aberta; a mudança de modo usa opacidade em 200 ms sem alterar o quadro. O movimento é desativado quando o usuário solicita movimento reduzido.

A cor de identidade do personagem controla moldura, seleção e marcadores; as cores anatômicas originais continuam indicando sistemas distintos e vermelho/verde preservam a semântica das cargas e avarias. Marcadores agrupam implantes da mesma categoria e usam as âncoras do manifesto, com controles de 44 px nas margens do quadro. A seleção sincroniza o filtro existente e oferece acesso ao painel de edição/consulta original, sem persistir novos dados.

A grade de regiões responde à largura disponível (duas colunas abaixo do quadro estreito, lista lateral acima de 420 px); o enquadramento mantém a proporção original em todos os tamanhos.
