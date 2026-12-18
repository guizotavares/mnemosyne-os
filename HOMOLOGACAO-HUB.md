# HOMOLOGAÇÃO — Mnemosyne OS 2.0 · Hub do Diretor

> Documento vivo de planejamento, execução e homologação. Atualize os estados somente após verificar a implementação e registrar evidências. Uma tarefa implementada não está automaticamente homologada.

## 1. Identificação e proteção do projeto

- Repositório: `guizotavares/mnemosyne-os`
- Branch de trabalho: `feat/mnemosyne-2.0`
- Versão em desenvolvimento: Mnemosyne OS 2.0
- Branch estável: `main` — preservar.
- Backup pré-Hub: `backup/pre-hub-diretor-2026-12-18` — preservar.
- Supabase de teste: `ydtdvlhlemzvgvxewqgd`.
- Supabase de produção: `runrlqtrnaamjaxkcjap` — não usar para desenvolvimento, testes ou homologação.

A branch de desenvolvimento deve continuar isolada da produção. Não fazer merge do PR #1, publicar o site ou aplicar migrações na mesa real sem aprovação explícita.

O último HEAD confirmado ao criar este documento é `fd395c06949412bc8bfcfa7d918af4ba988833fd`. Esse SHA é um ponto de referência, não substitui a conferência do HEAD atual antes de cada execução.

Leia também [AGENTS.md](AGENTS.md), que contém as regras operacionais e o contexto técnico do projeto.

## 2. Objetivo da homologação

Conduzir a evolução da 2.0 até uma versão consistente, testável e pronta para aprovação, com foco inicial na Hub do Diretor e em sua integração com as mecânicas de sessão e inimigos.

A homologação precisa verificar mais do que aparência e build. Deve cobrir:

- Regras mecânicas e limites.
- Persistência e integridade dos dados.
- Sincronização entre Diretor e jogadores.
- Permissões e privacidade.
- Concorrência, repetição de operações e recuperação de falhas.
- Histórico, desfazer e refazer.
- Responsividade, acessibilidade e comportamento como PWA.
- Qualidade interna do código, sem duplicações ou soluções provisórias acumuladas.

**Estado inicial deste documento:** planejamento registrado; auditoria arquitetural e homologações descritas abaixo ainda precisam ser executadas e comprovadas. Nenhum item deve ser marcado como concluído apenas por existir no código ou por compilar.

## 3. Sequência geral do trabalho

### Etapa 00 — Preparação e auditoria arquitetural

**Objetivo:** entender o que já existe e definir pontos de extensão antes de implementar a Hub.

- [ ] Confirmar HEAD, estado do working tree e diff da branch de desenvolvimento.
- [ ] Confirmar que `main` e o backup permanecem intactos.
- [ ] Ler `AGENTS.md` e a documentação de instalação/homologação relevante.
- [ ] Mapear o modelo de sessão/campanha, sessão ativa, Diretor e participantes.
- [ ] Mapear tabelas, RPCs, migrations, RLS e operações do Supabase relacionadas à sessão.
- [ ] Inspecionar `session_action`, `session_view`, `session_sync` e `episode_notes`, quando presentes e relevantes.
- [ ] Mapear Realtime, ressincronização, cache, recuperação e tratamento de conflitos.
- [ ] Mapear histórico, recibos, idempotência, desfazer e refazer.
- [ ] Mapear permissões: leitura dos participantes e mutações exclusivas do Diretor.
- [ ] Identificar navegação, componentes compartilhados, tokens visuais e padrões responsivos.
- [ ] Identificar testes unitários, de API e de navegador que cobrem esses fluxos.
- [ ] Registrar arquitetura encontrada com caminhos de arquivos/funções, riscos e lacunas.
- [ ] Apresentar proposta de contrato de dados e operações para a Hub antes de alterar código ou banco.

**Critério de saída:** relatório de auditoria baseado no código atual, com fluxo de dados real, pontos de extensão justificados, riscos e proposta de implementação. Esta etapa é somente leitura: não criar migrações, tabelas ou componentes durante a auditoria.

### Etapa 01 — Fundação da Hub do Diretor

**Objetivo:** estabelecer a infraestrutura compartilhada e a nova área de controle do Diretor.

- [x] Criar a aba/área própria da Hub na navegação da 2.0 (implementada; CI e homologação visual/manual ainda pendentes).
- [ ] Implementar Pressão como estado compartilhado da sessão.
- [ ] Implementar Adrenalina do Diretor como recurso global, separado da Adrenalina individual das fichas.
- [ ] Persistir os estados no Supabase de teste.
- [ ] Integrar a Hub à fonte de verdade e às operações de sessão existentes, evitando estado paralelo.
- [ ] Definir validação no servidor, limites e autorização de mutações.
- [ ] Garantir leitura coerente para participantes autorizados e visibilidade de Pressão para os jogadores.
- [ ] Garantir sincronização entre dispositivos e recuperação após reconexão.
- [ ] Registrar alterações no mecanismo de histórico/recibos já adotado pelo projeto, quando aplicável.
- [ ] Tratar concorrência, repetição de requisições, falhas de rede e feedback de erro.
- [ ] Manter identidade visual e padrões de interação do Mnemosyne OS 2.0.

**Regras já recuperadas, ainda sujeitas à confirmação final no manual/conversa de origem:**

- Pressão é compartilhada pela sessão e seu valor inicial foi descrito como igual ao número de jogadores.
- A escala/limite de Pressão foi mencionada como “1 a 2”, mas a interpretação exata não está confirmada. Não codificar uma interpretação presumida.
- Adrenalina do Diretor é global, distinta da Adrenalina de personagem, e sua escala registrada é de 1 a 12.
- O valor inicial, ganhos passivos, custos e demais transições da Adrenalina do Diretor precisam de confirmação antes de serem tratados como regra.

**Critério de saída:** Diretor e participantes autorizados observam o mesmo estado persistido; somente quem tem permissão pode alterá-lo; operações críticas são validadas no servidor e resistem a repetição, concorrência e reconexão.

### Etapa 02 — Integração das mecânicas dos inimigos

**Objetivo:** conectar as fichas dos inimigos aos recursos e às ações da Hub sem duplicar regras.

- [ ] Implementar Caixas Especiais de Fôlego conforme a regra oficial.
- [ ] Definir e implementar a condição exata que concede +1 Adrenalina do Diretor.
- [ ] Garantir concessão única por evento confirmado, inclusive com retry, re-renderização, reconexão ou concorrência.
- [ ] Integrar o comportamento com dano, Fôlego e a regra **Difícil de Matar**.
- [ ] Diferenciar caixas comuns de Fôlego e Caixas Especiais.
- [ ] Implementar Ações Especiais individuais nas fichas dos inimigos.
- [ ] Conectar custos/efeitos das ações individuais ao recurso global quando a regra determinar.
- [ ] Implementar ícones personalizados das vantagens conforme a definição visual e funcional aprovada.
- [ ] Registrar ganhos, gastos e ativações no histórico de forma auditável e reversível quando aplicável.

**Critério de saída:** cada evento mecânico produz exatamente os efeitos previstos, uma única vez, com registro coerente e sem divergência entre ficha do inimigo, Hub e estado do servidor.

### Etapa 03 — Finalização da Hub e fluxos de sessão

**Objetivo:** concluir a experiência operacional da Hub e integrar ferramentas de condução da sessão.

- [ ] Integrar testes coletivos à Hub sem quebrar o fluxo oficial de rolagem.
- [ ] Integrar solicitações contextuais e seus estados de conclusão/cancelamento, conforme regras existentes.
- [ ] Garantir conclusão no rolador e atualização coerente da sessão.
- [ ] Validar encerramento automático somente quando as condições reais do fluxo forem satisfeitas.
- [ ] Revisar episódios e anotações, incluindo seus vínculos com a sessão.
- [ ] Validar histórico e recuperação das operações da Hub.
- [ ] Avaliar a migração/centralização da área Sessão somente após mapear dependências e preservar fluxos existentes.
- [ ] Revisar se a Hub é o ponto de acesso adequado sem transformar a tela em um painel excessivamente carregado.

**Critério de saída:** fluxos integrados funcionam de ponta a ponta, preservando os comportamentos existentes e sem criar uma segunda fonte de verdade.

### Etapa 04 — Paletas e edição de módulos

**Objetivo:** concluir os ajustes de autoria e edição que foram planejados para depois da Hub.

- [ ] Permitir editar paletas nos contextos previstos sem duplicar configuração.
- [ ] Permitir editar módulos sem obrigar o usuário a entrar no fluxo de criação de cena.
- [ ] Preservar compatibilidade com cenas, módulos existentes, cores e layouts salvos.
- [ ] Validar persistência, permissões, drag-and-drop e comportamento responsivo.
- [ ] Homologar os fluxos de edição em desktop e dispositivos móveis.

**Critério de saída:** edição direta é previsível, reutiliza os mesmos componentes/regras da criação e não altera dados não relacionados.

## 4. Conferência das mecânicas

Esta seção consolida a lista de conferência recebida para a revisão mecânica. Cada item exige validação de regra, implementação, persistência, interface e histórico quando aplicável.

### 07 — Conferência das mecânicas

- [ ] **Caixas especiais de Fôlego dos inimigos**
  - Confirmar quais inimigos possuem caixas especiais e como elas diferem das caixas comuns.
  - Confirmar gatilho, preenchimento, limites, exceções e interação com dano/Fôlego.
  - Verificar concessão única de recurso e histórico.

- [ ] **Geração e consumo de Adrenalina do Diretor**
  - Confirmar valor inicial, escala, limite, fontes de ganho, custos e condições de consumo.
  - Distinguir sempre o recurso global da Adrenalina individual dos personagens.
  - Testar limites, concorrência, idempotência e reversão.

- [ ] **Ações Especiais dos inimigos**
  - Conferir catálogo oficial, custos, efeitos, alvos, requisitos e restrições.
  - Confirmar vínculo com a ficha do inimigo e integração com a Hub.
  - Testar execução, falha, cancelamento e registro.

- [ ] **Ícones personalizados das vantagens**
  - Conferir mapeamento, consistência visual, fallback e persistência.
  - Verificar exibição em todos os componentes que representam vantagens.

- [ ] **Pressão e sua visibilidade para todos**
  - Confirmar regra, valor inicial, escala e limites.
  - Verificar leitura por todos os participantes autorizados.
  - Confirmar que somente os papéis autorizados alteram o valor.

- [ ] **Hub do Diretor e testes coletivos**
  - Validar integração de ponta a ponta com o motor oficial de rolagens.
  - Verificar estados pendentes, conclusão, cancelamento e sincronização.
  - Preservar recibos, resultados e histórico.

- [ ] **Psicoses e Diretrizes**
  - Conferir regras, gatilhos, estados, efeitos, duração e encerramento no material oficial.
  - Validar apresentação e registro sem automatizar decisões narrativas do Diretor.
  - Não inventar efeitos ou penalidades ausentes da regra aprovada.

- [ ] **Refazer rolagem inteira e histórico**
  - Confirmar o significado de “refazer rolagem inteira” e suas condições de elegibilidade.
  - Verificar preservação do resultado original, novo recibo, vínculo entre tentativas e histórico.
  - Testar desfazer/refazer, repetição, concorrência e recuperação após falha.
  - Não substituir silenciosamente uma rolagem já confirmada.

**Critério de aprovação da seção 07:** cada regra tem fonte identificada, comportamento reproduzível, resultado persistido, permissões corretas e histórico coerente. Regras ainda ambíguas permanecem explicitamente pendentes.

## 5. Auditoria Homer definitiva

A auditoria final deve acontecer depois da conferência mecânica e das correções funcionais. O objetivo é remover dívida técnica comprovada sem introduzir uma refatoração ampla ou alterar comportamentos aprovados.

### 08 — Auditoria Homer definitiva

- [ ] **Eliminar CSS redundante e código órfão**
  - Localizar duplicações e seletores sem uso por evidência de busca/execução.
  - Remover somente após confirmar ausência de dependências e regressões visuais.
  - Não apagar código apenas por parecer antigo.

- [ ] **Revisar componentes compartilhados**
  - Identificar componentes duplicados ou divergentes que representam o mesmo padrão.
  - Consolidar apenas quando houver ganho claro e risco controlado.
  - Preservar APIs e comportamentos utilizados por telas existentes.

- [ ] **Auditar permissões e privacidade**
  - Revisar autorização no servidor, RLS, operações privilegiadas e exposição de dados.
  - Testar acessos de Diretor, jogador autorizado e usuário sem autorização.
  - Verificar especialmente notas privadas, rascunhos e dados individuais.

- [ ] **Testar sincronização e conflitos**
  - Testar múltiplas abas/dispositivos, reconexão, atualizações simultâneas e respostas fora de ordem.
  - Verificar idempotência, resolução de conflito e ressincronização.
  - Confirmar que falhas não produzem perda silenciosa ou duplicação.

- [ ] **Validar backup e restauração**
  - Identificar o que cada backup realmente contém e o que fica de fora.
  - Executar restauração em ambiente descartável.
  - Confirmar integridade e documentar limites; não tratar branch Git como backup de banco.

- [ ] **Validar responsividade e PWA**
  - Testar desktop, tablet e celular, teclado virtual, orientação e áreas de toque.
  - Testar instalação, retomada, cache, atualização e comportamento offline previsto.
  - Respeitar movimento reduzido e acessibilidade.

- [ ] **Consolidar commits e preparar publicação**
  - Revisar histórico e separar commits funcionais de limpeza quando possível.
  - Consolidar commits experimentais/repetidos somente após homologação.
  - Remover branches temporárias apenas depois de integração e preservação dos checkpoints.
  - Revisar migrations, setup consolidado, documentação, CI e instruções de rollback.
  - Preparar PR e publicação como etapas separadas; não publicar sem aprovação explícita.

**Critério de aprovação da seção 08:** não restam defeitos conhecidos de severidade bloqueadora; verificações automatizadas e manuais pertinentes foram executadas; riscos residuais estão documentados; restauração foi demonstrada em ambiente de teste; publicação tem plano de rollback.

## 6. Matriz de testes e evidências

Preencher a cada entrega. Registrar o commit exato testado e o ambiente utilizado.

| Área | Evidência mínima | Estado |
|---|---|---|
| Regras mecânicas | Referência da regra + cenário reproduzível | Pendente |
| Interface | Evidência desktop e mobile | Pendente |
| Persistência | Leitura após recarregar/reabrir sessão | Pendente |
| Sincronização | Duas sessões/dispositivos observando a mesma alteração | Pendente |
| Permissões | Testes com papéis distintos | Pendente |
| Concorrência/idempotência | Requisições repetidas e simultâneas sem duplicação | Pendente |
| Histórico/undo/redo | Evento original, reversão e repetição rastreáveis | Pendente |
| Testes automatizados | Comando, saída e commit | Pendente |
| Build/TypeScript | Saída de `npm run check` | Pendente |
| PWA/responsividade | Roteiro e dispositivos/navegadores usados | Pendente |
| Backup/restauração | Restauração concluída em ambiente descartável | Pendente |
| Auditoria de código | Achados, correções e riscos residuais | Pendente |

### Registro de execução

Para cada rodada, adicionar:

- Data:
- Commit/branch:
- Ambiente (teste/local):
- Escopo:
- Comandos executados:
- Cenários manuais:
- Resultado observado:
- Falhas encontradas:
- Correções realizadas:
- Itens não testados e motivo:
- Responsável pela homologação:
- Decisão: aprovado / aprovado com ressalvas / reprovado.

Não incluir chaves, tokens, credenciais, dados pessoais ou informações privadas de jogadores nas evidências.

## 7. Política de aprovação e avanço

1. Cada etapa deve ser implementada em incrementos pequenos e coesos.
2. Cada incremento termina com revisão do diff e testes adequados.
3. Uma etapa que exige validação manual só avança após homologação explícita.
4. Falhas bloqueadoras retornam para correção antes da próxima etapa.
5. Mudanças de regra exigem confirmação do proprietário e atualização deste documento.
6. Não misturar limpeza estética com implementação funcional sem justificativa.
7. Não considerar build verde como prova de sincronização, segurança, persistência ou experiência real.
8. Não alterar `main`, Supabase de produção ou deploy como parte desta homologação.

## 8. Comandos locais

Ambiente conhecido: Windows CMD, Node.js 24, npm, diretório `C:\mnemosyne-dev`.

Antes de atualizar, confira alterações locais com `git status`. Depois, quando for seguro atualizar:

```bat
cd /d C:\mnemosyne-dev
git status
git switch feat/mnemosyne-2.0
git pull origin feat/mnemosyne-2.0
npm ci
npm run check
npm run dev
```

Testes de API ou navegador que gravem dados devem usar exclusivamente a base descartável de teste e identidades fictícias. Não executar migrações experimentais nem testes de escrita na produção.

---

## 9. Ponto atual de retomada

- [x] Branch de desenvolvimento identificada: `feat/mnemosyne-2.0`.
- [x] Backup pré-Hub identificado e preservado.
- [x] Guia operacional `AGENTS.md` presente na branch.
- [x] Paleta personalizável do Netrunning concluída.
- [x] Drag-and-drop unificado concluído.
- [ ] Auditoria arquitetural focada na Hub (primeira passada realizada; falta consolidar os pontos restantes e registrar relatório final).
- [ ] Contrato mecânico/de dados aprovado.
- [ ] Fundação da Hub implementada e homologada (a área visual e a migração da Sessão foram implementadas; recursos globais e validação ainda não fazem parte desta entrega).
- [ ] Integração das mecânicas dos inimigos homologada.
- [ ] Finalização da Hub homologada.
- [ ] Paletas e edição de módulos homologadas.
- [ ] Conferência das mecânicas (seção 07) aprovada.
- [ ] Auditoria Homer definitiva (seção 08) aprovada.

**Progresso mais recente:** a antiga área flutuante de Sessão foi migrada para uma página Hub na navegação principal. A entrada foi movida para a seção **Diretor**, logo abaixo de **Preparar cena**; tanto a navegação quanto a montagem da página agora são condicionadas ao papel `director`, sem renderização da Hub para jogadores. No mobile, o atalho permanece disponível apenas para o Diretor. Testes coletivos, episódios, histórico, notas e revisão de recursos/conexões continuam usando as operações existentes. A Hub é acessível aos participantes, enquanto ações administrativas continuam protegidas pelo papel de Diretor. O CI do commit da interface está em execução; a homologação manual ainda não foi realizada.\n\n**Próxima ação:** concluir a auditoria arquitetural focada na Hub e homologar visualmente a nova área em desktop e mobile. Só então avançar para o contrato de dados e os recursos globais de Pressão e Adrenalina do Diretor.
