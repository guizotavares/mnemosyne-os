# Mnemosyne OS 2.0 · homologação

## Revisão da 2.0 para teste de mesa

A referência visual é a versão 1.3.0 da `main`, commit `14ea2fe`. A 2.0 reutiliza os títulos em Oswald, a navegação, as barras de seção e a ação principal violeta da mesa. No desktop, a área atual volta a ocupar a esquerda do cabeçalho. Sessão e Comandos ficam junto das ações à direita. No celular, Comandos usa um ícone com nome acessível.

| Área | O que mudou | Como conferir em homologação |
|---|---|---|
| Ficha | Seções sempre abertas, título à esquerda, ações à direita e lápis no card. | Abra Vantagens, Experiências, Armas, Itens e Aliados. Edite um registro pelo lápis, adicione uma arma de cada tipo e recarregue. Confira o resultado também com uma ficha antiga. |
| Cena do Diretor | A engrenagem abre ações sobre o card. Ocultar preserva a posição visível. | Role até um módulo no meio da cena. Abra e feche a engrenagem por clique e por Esc. O título deve ficar no lugar. Oculte e revele o módulo enquanto um jogador observa em outra janela. Confira também guardar e restaurar na visão do Diretor. |
| Criação e cópia | As notas privadas de módulo saíram da cena, do editor e dos modelos. As notas da cena continuam no editor. | Crie um módulo no rascunho, duplique-o, salve como modelo e insira uma cópia ao vivo. Confira nomes e valores iniciais. Em um contador, compare a duplicação da configuração com a dos valores atuais. |
| Netrunning | A seleção abre os detalhes e mantém a aparência dos nós e das linhas. | Selecione um nó ligado a um nó bloqueado. Confira o detalhe e depois selecione a linha. Como jogador, confira que os dados privados e as permissões continuam respeitados. |
| Biblioteca | Pastas recolhíveis com contagem, grupo Sem pasta, favorito no título e ação principal legível. | Combine tipo, busca e etiqueta. Confira o favorito dentro da pasta, use um modelo e depois arquive-o. Ligue Arquivados, restaure o modelo e desligue o filtro. |
| Pastas e etiquetas | O catálogo da campanha registra os termos já usados, inclusive após mover o último modelo. | Crie uma pasta e etiquetas usando Enter e vírgula. Salve, mova o modelo e remova suas etiquetas. Reabra a biblioteca e um formulário de salvamento. Os termos antigos devem continuar disponíveis para reutilização. |
| Comandos e sessão | Busca agrupada por Ações e Navegação, aviso de busca vazia e identificação do painel aberto. | Abra Comandos com Ctrl/⌘ + K, procure Histórico, teste uma busca vazia e feche com Esc. Abra Sessão, solicite um teste coletivo a um jogador e acompanhe a rolagem até a conclusão. |
| Continuidade | A 2.0 inclui fila de edições, histórico de jogadas, exportação e recuperação. | Em base de teste, altere um recurso em duas abas, interrompa e retome a conexão, confira a versão salva e a ausência de jogadas duplicadas. Teste a cópia preventiva e a restauração com dados fictícios. |
| Celular e PWA | Controles compactos e foco visível nos painéis. | Em iOS e Android físicos, use o teclado virtual no editor, alterne entre aplicativos, retome uma sessão instalada e confira o aviso de atualização com uma edição pendente. |

**Capturas com dados fictícios.** [Biblioteca de modelos](docs/homologacao/modelos.webp) · [Sessão no celular](docs/homologacao/sessao-celular.webp)

### Verificações desta revisão

- O check do projeto passou com 38 testes, TypeScript e build. O ensaio em PostgreSQL descartável partiu do esquema da 1.3.0 e aplicou cada migração de 018 a 031. Foram exercitados catálogo, gravação com versão, valor anterior de recurso, repetição da mesma solicitação de rolagem e participação em teste coletivo.
- No Chromium, os fluxos exercitados com dados fictícios incluíram os cabeçalhos e os controles de edição da ficha, ocultar e duplicar módulos, salvar e reutilizar modelos, agrupar por pasta, favoritar, arquivar, filtrar por etiqueta e selecionar nós. A barra superior teve suas áreas de clique verificadas em nove larguras de 320 a 1280 px com texto normal e grande.
- O axe-core avaliou Equipe, Sessão, Comandos, Modelos e o formulário móvel de teste coletivo pelas regras automatizadas WCAG A/AA selecionadas. As cinco amostras passaram. O contraste medido do botão **Usar modelo** foi de 7,9:1.
- A verificação desta rodada usou componentes reais e uma base descartável com adaptadores de autenticação e Realtime de teste. Conexão entre aparelhos físicos, atualização de PWA instalada e a suíte completa com Supabase Auth/Realtime são verificações separadas. A matriz da beta 1 abaixo tem seu próprio escopo.

## Beta 2 · continuação

O build `npm run build` foi concluído com TypeScript, Vite e o rolador de emergência. O bundle da aplicação foi dividido em arquivos da interface, React e Supabase. O maior arquivo JavaScript é o de Netrunning, com aproximadamente 275 kB minificado. A transferência inicial total depende do cache.

As migrações 028, 029 e 030 foram instaladas somente na base privada de homologação. Após falha do serviço de dados da prévia, a página da beta 2, a autenticação do Diretor fictício e a consulta de acesso voltaram a responder com HTTP 200.

Sem nova rodada local das suítes de navegador e integração. A persistência da comparação de recursos, a cópia de rede com progresso, as novas consultas paginadas, a retomada de uma PWA instalada e o teclado virtual permanecem sem homologação funcional específica desta versão. A matriz e as capturas abaixo correspondem à primeira beta.

## Beta 1 · referência anterior

**Aguardando revisão da prévia.** Base 1.3.0 em `14ea2fe`, [branch de homologação](https://github.com/guizotavares/mnemosyne-os/tree/feat/mnemosyne-2.0), [PR #1](https://github.com/guizotavares/mnemosyne-os/pull/1). As execuções com escrita ocorreram exclusivamente em uma instalação local descartável, com dados fictícios. O acesso privado à prévia é entregue fora deste repositório.

## Resultado por cenário

“Passou” se refere à simulação indicada. Os testes foram acumulados por etapa e repetidos nas áreas alteradas. O CI executa a verificação do pacote. Os testes de integração e navegador são locais.

| Nº | Cenário | Evidência e limite |
|---|---|---|
| 1 | Diretor e cinco jogadores | Passou em seis contextos isolados do Chromium, com painel em 3 de 5 e encerramento antecipado. |
| 2 | Mesma conta em duas abas | Passou para armazenamento compartilhado. A recuperação reproduz dois registros para o mesmo campo com origens distintas e descarte observado pela outra aba. |
| 3 | Dois dispositivos | Passou em perfis separados com a mesma conta vinculada. Sem aparelhos físicos. |
| 4 | Edição concorrente | Passou para fichas, versões do rascunho e notas privadas. |
| 5 | Perda de rede ao salvar | Passou para edição sem rede e recuperação posterior da fila. A resposta perdida após confirmação foi simulada no rolador. |
| 6 | Encerramento inesperado | Passou ao fechar a aba com edição e ao reabrir um pedido de rolagem sem resposta. |
| 7 | Armazenamento corrompido | Passou ao misturar JSON inválido, registro de tipo incorreto e registros válidos. Limite físico de armazenamento não esgotado no aparelho. |
| 8 | Descarte definitivo | Passou com sincronização entre abas e recarga. |
| 9 | Restauração | Passou na API para campanha de origem com prévia, cópia preventiva e restauração. Ficha avulsa testada também na interface. Falta ensaio de recuperação administrativa externa. |
| 10 | Importação duplicada | Passou. O banco recusa o segundo uso do arquivo de campanha restaurado. |
| 11 | Edição durante o teste coletivo | Passou com alteração de Adrenalina e retorno de jogador desconectado. |
| 12 | Cinco rolagens | Passou com requisições em paralelo na API e participação em cinco navegadores isolados. |
| 13 | Rerrolagens e avisos | Duas rerrolagens permitidas em paralelo na API. Passaram agrupamento visual, aviso mais recente no celular e dispensa em cenário determinístico no Chromium. |
| 14 | Roleta durante outra ação | Passou com Roleta e moeda durante teste coletivo. |
| 15 | Desconexão na Roleta | Passou com perda breve de rede, reconexão e recarga durante o giro já confirmado. Uma só entrada no histórico. |
| 16 | Recuperação de jogada | Passou com resposta interrompida, identificação pelo recibo e ausência de segundo comando. A página offline mantém o resultado local. |
| 17 | Revelação progressiva | Passou com contador inicialmente oculto, bloqueio de alteração, revelação, mudança de valor, ocultação e nova revelação. |
| 18 | Improvisação privada | Passou com inserção ao vivo e confirmação de que o rascunho reservado permaneceu ausente da resposta do jogador. |
| 19 | Troca de cena e concorrência | Passou em duas abas do Diretor com prévia desatualizada, troca e reabertura. |
| 20 | Duplicação da rede | Passou com novos IDs de nós e arestas, remapeamento das conexões e remoção de permissões. |
| 21 | Desfazer | Passou para exclusão, recuperação pela mesma chave, refazer, reordenação e recusa após mudança do Diretor. |
| 22 | Encerrar episódio | Passou para confirmação das notas, conflito, fechamento e privacidade na API. |
| 23 | Retorno de suspensão | Passou com congelamento de aba via Chromium, alteração na outra e retomada. Falta suspensão prolongada em celular real. |
| 24 | Versão nova | Passou com resposta simulando outra versão e atualização bloqueada com pendência. Falta troca real de versão de uma PWA instalada. |
| 25 | Revogação | Passou para sessão ativa e revalidação da identidade. |

Também passaram a entrada tardia, a recarga durante o teste coletivo, o cancelamento, a repetição de pedido, a recusa de ações de outro participante e a jogada comum sem trocar o resultado coletivo. A navegação para Netrunning foi verificada durante a solicitação. A edição de um grafo com 501 nós foi exercitada separadamente. O teste de cópia de módulo ao vivo verificou versões inicial e corrente sem herdar permissões, incluindo recusa ao jogador e à revisão obsoleta. O histórico de invasão foi conferido pela API quanto a Rastreio, alerta de Black ICE e exclusão de nó secreto na visão do jogador.

## Verificações e reprodução

- Node 24, `npm ci` e `npm run check`. Passaram 38 testes unitários, TypeScript sem emissão, build Vite e empacotamento do rolador de emergência. Vite avisa sobre o script clássico de configuração e o pacote principal de cerca de 601 kB minificado ou 180 kB gzip.
- `deno lint --rules-exclude=no-window,no-window-prefix,no-sloppy-imports src` passou nos 32 arquivos. As exceções refletem o uso de APIs de navegador e resolução do Vite.
- `setup.sql` executado duas vezes com a última migração incluída. Migrações incrementais reaplicadas em ambiente descartável. Verificações de autorização em `tests/foundation.sql` na base inicial.
- Para reproduzir, siga [Instalação e reversão](INSTALL-2.md). Configure `MN_TEST_EMAIL` e `MN_TEST_PASSWORD` de um Diretor fictício. Para os testes Node, `MN_TEST_URL` é a API local e `MN_TEST_KEY` é a chave publicável local. Execute em série com `node tests/ARQUIVO.mjs`. Foram executados `access`, `sheet-api`, `team-api`, `scene-api`, `roll-api`, `net-api`, `session-api` e `direction-api`.
- Para Playwright com Python e Chromium, troque `MN_TEST_URL` pela origem local do site. `CHROMIUM_PATH` é opcional. Execute em série com `python tests/browser_NOME.py`. Foram exercitados `foundation`, `session`, `continuity`, `sheet`, `team`, `allies`, `scenes`, `publication`, `net`, `big_network`, `rolls`, `motion`, `feedback`, `v2`, `party` e `recovery_v2`. Execute `net-api` imediatamente antes de `big_network`. As suítes criam contas e personagens. Nunca use a campanha publicada.
- As simulações de resposta interrompida, versões e avisos usam interceptação de rede local. O teste de seis pessoas usa a API e o canal Realtime da base descartável.

## Comparação visual e acessibilidade

| Vista | 1.3.0 | 2.0 beta |
|---|---|---|
| Ficha | Edição nos segmentos | Perícia abre composição, segmentos continuam editáveis e listas guardam a ordem |
| Dados | Rolador e histórico | Preferências individuais, filtros, fixação e acesso à jogada coletiva |
| Cena | Preparação e prévia | Salvamento de rascunho, duplicação, biblioteca e revelação por módulo |
| Celular | Navegação original | Ações secundárias recolhíveis, alças de ordenação e painel de sessão |

O PDF entregue com a prévia inclui capturas da mesma personagem fictícia nas duas versões. O axe-core não encontrou violações automáticas nas quatro amostras da beta, com regras WCAG A e AA 2.0 e 2.1. Foram avaliadas ficha, rolador e cena a 1366 px e preparação de cena a 360 px. Esse resultado cobre apenas as regras automatizáveis nessas vistas.

Em `browser_v2.py`, a largura do documento ficou dentro da janela em 320, 360, 390, 430, 768, 1024, 1366, 1440 e 1920 px nas vistas de perícia, Operativo, Equipamentos, Cyberware, Aliados, comandos, painel coletivo, histórico, cena, editor e duplicação de contador ao vivo. A verificação de largura não detecta todas as sobreposições internas. O teste de teclado e movimento reduzido inclui a Roleta a 320 px. Defina `MN_SHOTS` como uma pasta local existente para gravar capturas de revisão de `v2` e `party`.

## Antes de aprovar

1. Revisar a prévia com os jogadores. Conferir teclado virtual, leitor de tela, foco, contraste, gestos e botão voltar em iOS e Android físicos. Completar a inspeção visual dos demais estados e larguras, com fontes ampliadas e textos extremos.
2. Ensaiar a atualização instalada por HTTPS e a retomada após suspensão prolongada. Medir tempo de carregamento e resposta em rede móvel real.
3. Ensaiar cópia de volume próximo ao da campanha, falha de infraestrutura, recuperação administrativa e reversão do deploy em ambiente separado. Não houve acesso aos dados de produção para esse ensaio.
4. Confirmar as limitações descritas no [acompanhamento](UPDATE-2.md). Manter o PR em rascunho até aprovação expressa.
