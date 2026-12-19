---
name: Mnemosyne OS
description: Cyberdeck tático expressivo para mesas de RPG
colors:
  background: "#0e1018"
  surface: "#181b28"
  raised: "#24283a"
  input: "#131622"
  border: "#41465c"
  control-border: "#8089a3"
  text: "#edf0fa"
  muted: "#b2b9ce"
  primary: "#b78aff"
  primary-ink: "#181622"
  primary-hover: "#d0afff"
  success: "#82d3a3"
  danger: "#ff8295"
  warning: "#e6c16f"
  info: "#79cee6"
  focus: "#d1b0ff"
  selected: "#30283f"
  danger-hover: "#402332"
  game-breath: "#f36b83"
  game-adrenaline: "#efc45f"
  game-evolution: "#70ccdf"
  game-positive: "#72d6a3"
  game-neural: "#b78aff"
  scene-enemy: "#f18a9d"
  scene-hack: "#79cee6"
  scene-chase: "#8faef0"
  scene-npc: "#ddb88d"
  scene-companion: "#82d3a3"
  scene-counter: "#75d5b1"
  scene-objective: "#e6c16f"
  scene-text: "#9bbcf0"
  scene-image: "#c4adea"
  scene-net: "#b78aff"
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

O violeta de interface orienta ações e seleção; superfícies grafite sustentam leitura prolongada. Texto claro e metadados cinza distinguem níveis de informação. Verde, rosa, amarelo e ciano comunicam sucesso, perigo, aviso e informação da interface. São tons moderados; a cor de ação/seleção permanece violeta. Títulos, superfícies, metadados e recursos inativos ficam neutros. O ciano de Netrunning marca seus comandos e a seleção de redes, não altera as cores de nós e conexões. Bordas de controles são mais contrastantes que divisórias estruturais.

**The Mechanical Color Rule.** Os recursos mantêm suas famílias cromáticas: vermelho para fôlego e balas letais, âmbar para adrenalina, violeta para instabilidade/protagonismo e ciano para evoluções. Usar a cor nos valores, segmentos preenchidos, marcos e ícones mecânicos, não em toda a superfície. As categorias de cenas têm tokens próprios. A cor personalizada armazenada permanece intacta nos acentos e na paleta; texto e indicadores que precisam de contraste misturam 40% da cor com 60% do texto claro. Tintura de módulo de 16%; contornos e ícones decorativos usam a cor escolhida sem mistura. Dados do rolador, estados do mapa, retratos e arte não seguem automaticamente a paleta de interface.

Os tokens de texto e estado são testados contra as quatro superfícies de leitura e contra a seleção. Os pares de texto usam mínimo de 4,5:1 e bordas/foco, 3:1. Isso é uma verificação da paleta, não de toda a interface renderizada. A aplicação é escura por intenção; não há tema claro.

## Typography

Chakra Petch para títulos e identidade; Barlow para leitura, formulários e comandos; IBM Plex Mono para valores e identificadores técnicos. A escala normativa da fundação está no frontmatter; superfícies legadas podem usar tamanhos locais. Controles usam .875rem, registros 1rem, metadados secundários 13px. Usar números tabulares nos indicadores e permitir quebra de nomes extensos sem comprimir ações.

## Layout

Ritmo de 4, 8, 12, 16, 24 e 32px. Preferir alinhamento, proximidade e largura intrínseca a caixas adicionais. A ficha responde à largura disponível; retrato de referência 180px e proporção 3:4. Navegação lateral passa a inferior em 900px; a barra lateral reduz em 1100px. Controles compartilhados têm mínimo de 36px, passando a 44px em 760px ou ponteiro coarse. Campos móveis usam pelo menos 16px. Modais de imagem preservam proporção e se ajustam ao conteúdo. Netrunning móvel usa inspetor modal, sem comando redundante de recolher painel desktop.

## Elevation & Depth

Separar fundo, superfície, superfície elevada e campos por tonalidade. Sombra de popover: `0 8px 24px #0008`. Reservar elevação para sobreposições; não adicionar brilho permanente a cada cartão.

## Shapes

Controles, cartões e modais compartilhados são angulares (0px). Preservar silhuetas mecânicas, dados, mostradores circulares, trilhas segmentadas e bordas de canvas. Metadados passivos devem parecer texto, não comandos.

## Components

- Botões: primário violeta, secundário elevado, ghost e ações de linha transparentes, perigo com cor semântica. Hover e foco distinguíveis; foco compartilhado de 2px com offset de 2px. Desabilitado com opacidade .58.
- Comandos de ícone: área de 36/44px, ícone de 18px, sem moldura permanente; seleção contextual.
- Campos e selects: borda de controle, largura flexível, foco visível; menus acomodam opções e viewport. Campos legados podem usar a superfície input.
- Cartões: superfície tonal, borda discreta quando estrutural; títulos longos não devem disputar espaço com comandos. Condições da equipe mantêm caixas quando úteis.
- Inventário: quantidade e armazenamento agrupados; mão representa carregado, caixa representa guardado.
- Navegação: estado ativo evidente, navegação inferior no celular. Não duplicar comandos desktop em modais móveis.
- Rolador: preservar dados, cores de resultado, animações e transações; priorizar reserva, aposta e ação de rolar.
- Movimento: fundação usa 120ms e 180ms; ambos zerados com prefers-reduced-motion. Novas microinterações devem comunicar mudança real, sem bloquear operações.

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
