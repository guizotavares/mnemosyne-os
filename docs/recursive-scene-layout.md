# Organização de cenas — layout recursivo

## Arquitetura

- Uma única árvore canônica: folhas com IDs estáveis de cartões/divisores; subdivisões horizontais e verticais.
- Operações imutáveis. Cada cartão existente aparece uma única vez. Cartões novos são anexados ao fim; removidos são reconciliados.
- Subdivisões horizontais têm no máximo três filhos diretos. O cálculo de geometria empilha colunas sem espaço suficiente.
- A geometria posiciona irmãos React com chaves estáveis; não cria wrappers concorrentes nem reorganiza o quadro durante o arraste.
- O ponteiro tem apenas um destino selecionado. A finalização aplica exatamente o destino indicado; cancelar ou perder a captura não realiza a mudança.
- O editor mantém um histórico de até 50 operações para desfazer/refazer, separado do layout salvo. Editar campos de texto mantém os atalhos nativos de edição.

## Divisores

Divisores são fronteiras de largura total da raiz. Cada seção contém as linhas seguintes até o próximo divisor; as linhas anteriores ao primeiro ficam independentes. Mover uma fronteira redefine a seção, sem transportar os cartões nem alterar sua subdivisão. Excluir um divisor remove apenas o título; seus cartões permanecem.

Em jogo, o título recolhe/expande os cartões subordinados. A árvore não muda e os cartões recolhidos permanecem montados, mas saem da geometria visível. Na organização todas as seções ficam temporariamente expandidas para permitir destinos de arraste; concluir/cancelar preserva o estado de recolhimento. Se não houver divisores, o comportamento anterior é mantido.

## Persistência e compatibilidade

Somente preferências de apresentação do diretor são persistidas, localmente, por campanha/escopo/diretor/cena. O formato v1 mantém `tree` e `dividers` e aceita o novo campo `collapsed` (ausente em versões anteriores = tudo expandido). Validação rejeita IDs duplicados, divisores aninhados e árvores inválidas. Não há migração SQL, gravação em RPC, mudança na visão dos jogadores ou publicação em produção.

## Validação

- `npm run check`: testes unitários e compilação TypeScript/Vite.
- `python tests/browser_scene_layout.py`, com Vite local e Playwright/Chromium (opcionalmente `CHROMIUM_PATH`): arraste real de mouse/toque, indicador único, atalhos, desfazer/refazer, seções, persistência após reload, alterações de estado, NET, módulos guardados, seis larguras de tela e isolamento da visão de jogador.
- Homologação manual final: arraste em subdivisões profundas, no limite direito e entre seções; recolhimento/expansão em cenas reais.

Checkpoint anterior à limpeza: `12181455634e36ec6eb3f790394050c46b1971ae`.
