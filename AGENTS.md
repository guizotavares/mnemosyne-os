# AGENTS.md — Guia de trabalho do Mnemosyne OS

> Leia este arquivo antes de investigar, editar, testar ou propor mudanças no projeto.
> Ele registra decisões de produto e engenharia para manter continuidade entre sessões e agentes.
> Quando o código ou uma decisão mais recente do proprietário contradisser documentação antiga, não presuma: confira o estado atual e registre a divergência.

## 1. O que é o Mnemosyne OS

Mnemosyne OS é a aplicação operacional da mesa de RPG **Cyberpunk: Mnemosyne**. Não é apenas uma ficha digital nem um rolador de dados. É o ambiente compartilhado usado pelo Diretor e pelos jogadores para preparar e conduzir sessões, consultar personagens, administrar cenas, executar mecânicas e manter os dados sincronizados.

A aplicação combina:

- **Interface:** React, TypeScript e Vite.
- **Dados e serviços:** Supabase (PostgreSQL, Auth, Realtime e operações transacionais/RPC).
- **Fluxos de campanha:** fichas, recursos, rolagens, cenas, módulos, Netrunning, biblioteca, testes coletivos e episódios.
- **Ferramentas do Diretor:** preparação e publicação de cenas, controle de módulos e ferramentas de condução da sessão.

O objetivo de produto é reduzir a carga operacional do Diretor sem automatizar suas decisões narrativas. A aplicação deve executar e registrar as operações de forma consistente; o Diretor continua responsável pelas decisões do jogo.

## 2. Repositório, versões e ambientes

Repositório: `guizotavares/mnemosyne-os`

### Branches

- `main`: versão estável/publicada **1.3.0**. Não alterar como parte do desenvolvimento da 2.0.
- `feat/mnemosyne-2.0`: branch de desenvolvimento da versão **2.0.0-beta.3**. É a branch de trabalho atual.
- `backup/pre-hub-diretor-2026-12-18`: checkpoint de segurança criado antes do trabalho da Hub do Diretor. Deve permanecer preservado.

Checkpoint conhecido no início deste trabalho:
- HEAD da `feat/mnemosyne-2.0`: `77c9a11da20fd22d61b21d9e8ff473522faa293b`.
- O backup foi criado a partir desse mesmo commit.
- O PR #1 continua em rascunho; não fazer merge sem aprovação explícita.

Antes de qualquer alteração, confira o HEAD atual da branch e o diff. O SHA acima identifica o checkpoint de partida, não substitui a verificação do estado atual.

### Ambientes Supabase

Há projetos separados para teste e produção:

- Teste: `ydtdvlhlemzvgvxewqgd`.
- Produção: `runrlqtrnaamjaxkcjap`.

A versão publicada 1.3.0 e a versão local 2.0 não devem ser tratadas como o mesmo ambiente. O desenvolvimento e os testes da 2.0 devem usar o projeto de teste e dados/identidades fictícios. **Nunca executar testes de escrita, migrações experimentais ou homologação na produção.**

Há uma divergência documental que precisa ser respeitada: o proprietário confirmou que sua instalação local de desenvolvimento usa a configuração do Supabase de teste. Alguns documentos versionados mais antigos (incluindo trechos do README/INSTALL-2) afirmam que a configuração do repositório aponta para a mesa publicada. Não resolva essa divergência por suposição: confira a cópia local e a configuração efetivamente usada pelo ambiente antes de editar ou substituir arquivos de configuração. Não sobrescreva configuração local de teste com valores de produção.

Nunca registrar chaves, tokens, credenciais, convites, dados pessoais de jogadores ou exportações privadas no GitHub.

## 3. Estado atual do desenvolvimento 2.0

O trabalho abaixo já foi concluído e deve ser tratado como funcionalidade existente, não como tarefa pendente:

- Paleta personalizável do Netrunning.
- Drag-and-drop unificado entre os contextos de cena e dock.
- Divisores recursivos entre grids/colunas, inclusive divisores aninhados.
- Cores dos divisores e persistência correspondente.
- Infraestrutura anterior da 2.0: fichas, recursos, rolagens, recuperação, desfazer/refazer, cenas, módulos, biblioteca, Netrunning, testes coletivos, episódios e sincronização.

O histórico de conversas do ChatGPT chamado **“Hub do Diretor”** e a conversa **“Organização do Repositório”** contêm decisões de produto e etapas de implementação. “Organização do Repositório” é o nome de uma conversa, não uma branch Git.

### Próximo trabalho

O próximo grande trabalho é a **Hub do Diretor**. O checkpoint foi criado antes de iniciar essa frente.

A sequência acordada é:

1. Auditoria arquitetural focada na Hub, sem alterações de código ou banco.
2. Definir o contrato mecânico e de dados da primeira etapa.
3. Persistir Pressão e Adrenalina do Diretor no banco de teste e criar a nova aba da Hub, mantendo a identidade visual do Mnemosyne OS 2.0.
4. Homologar sincronização, persistência, permissões, limites e responsividade.
5. Só então avançar para a integração das caixas especiais dos inimigos e das ações especiais.

Não reiniciar uma auditoria genérica da aplicação. O escopo inicial é a arquitetura necessária à Hub.

## 4. Hub do Diretor: propósito e escopo

A Hub do Diretor será a central mecânica de condução da sessão. Deve reunir os recursos globais do Diretor e, em etapas posteriores, conectar esses recursos às fichas dos inimigos e às ações especiais.

A Hub não deve ser um painel isolado que mantém cópias próprias dos dados. Ela precisa integrar-se ao modelo de sessão/campanha, às operações do servidor, à persistência Supabase e aos mecanismos de sincronização já existentes.

### Etapa 1 — fundação

Escopo atual:

- Criar uma aba/área própria da **Hub do Diretor** na versão 2.0.
- Administrar **Pressão**, um estado/recurso compartilhado da sessão.
- Administrar **Adrenalina do Diretor**, um recurso global separado da Adrenalina individual dos personagens.
- Persistir ambos no banco de dados de teste.
- Fazer o estado ser consistente para Diretor e participantes autorizados.
- Manter identidade visual, componentes, navegação, tipografia, cores e padrões de interação existentes no Mnemosyne OS 2.0.
- Garantir limites, validação no servidor, concorrência, histórico/feedback e recuperação de falhas de acordo com os padrões já adotados no projeto.

A primeira etapa não deve implementar antecipadamente toda a economia de ações especiais ou as caixas dos inimigos.

### Decisões mecânicas recuperadas

**Pressão**
- É compartilhada pela sessão, não um valor individual por personagem.
- O valor inicial foi descrito como correspondente ao número de jogadores.
- A Pressão deve ser visível aos jogadores.
- A escala/limite foi mencionada em registros anteriores como “1 a 2”, mas a interpretação exata não está confirmada neste documento. Não deduzir se isso representa limite, nível, faixa, incremento ou outra regra.
- Antes de codificar limites e transições, confirmar a regra exata na conversa original/manual com o proprietário.

**Adrenalina do Diretor**
- É um recurso global do Diretor, separado dos recursos de Adrenalina nas fichas dos personagens.
- A escala registrada é de 1 a 12.
- O valor inicial ainda precisa ser confirmado.
- Custos, ganhos passivos e outras regras de recuperação não devem ser inventados.

**Importante — homônimos:** a 2.0 já possui Adrenalina como recurso de personagem/ficha. A Adrenalina do Diretor é outro recurso e precisa ter identidade própria no modelo de dados, nas operações e na interface. Não reutilize nem sobrescreva o campo individual.

### Etapa 2 — integração com inimigos

Decisões recuperadas para uma etapa posterior:

- Determinados inimigos possuem Caixas Especiais associadas ao Fôlego.
- O preenchimento de uma Caixa Especial gera +1 Adrenalina do Diretor.
- A geração deve ocorrer uma única vez por evento confirmado, mesmo com re-renderização, retry, reconexão ou concorrência.
- O fluxo precisa considerar regras como **Difícil de Matar** e o comportamento real de Fôlego/dano.
- A ficha do inimigo também pode conter ações especiais individuais.
- A Hub contém as ações globais; as ações específicas permanecem associadas ao inimigo, mas consomem/consultam o recurso global quando a regra determinar.

Antes de implementar, confirmar no manual a definição das caixas, a condição exata de preenchimento, exceções, limites e relação com dano/Fôlego. Não assumir que toda caixa de Fôlego é uma Caixa Especial.

### Ações especiais

Há dois escopos:

- **Globais:** administradas pela Hub e capazes de afetar a sessão, jogadores ou combate.
- **Individuais:** pertencem à ficha do inimigo que as possui.

A existência desses dois escopos está definida. A lista oficial de ações, seus custos, efeitos, alvos, limites e restrições deve ser recuperada do manual/conversa original antes de codificar. Exemplos provisórios não são regras aprovadas.

### Etapas futuras / fora do primeiro escopo

Testes coletivos, episódios, histórico, notas privadas, reputação, fundo da Crew, esconderijo, instalações e Trauma Team foram discutidos como possíveis partes de uma Hub mais ampla. Não incluir automaticamente tudo isso na primeira entrega de Pressão e Adrenalina. Tratar cada domínio como escopo próprio e só ampliar mediante definição explícita.

## 5. Auditoria arquitetural obrigatória antes da implementação

A auditoria deve ser direcionada e somente leitura. Não criar tabelas, migrações, componentes ou commits durante essa etapa.

Investigar e documentar:

1. **Modelo de sessão/campanha:** como a aplicação identifica a sessão ativa, a campanha, o Diretor e os participantes; qual entidade é a dona do estado compartilhado.
2. **Persistência Supabase:** tabelas, esquemas, RPCs, Edge Function `mesa`, migrations, permissões/RLS e operações transacionais relevantes.
3. **Sincronização:** como Diretor e jogadores recebem atualizações; uso de Realtime, sinais, polling, cache ou ressincronização.
4. **Operações existentes:** examinar o mecanismo de sessão já usado por testes coletivos e episódios (incluindo, onde aplicável, `session_action`, `session_view`, `session_sync` e `episode_notes`). Determinar se pode ser estendido com segurança ou se há uma razão concreta para outra operação.
5. **Histórico e desfazer/refazer:** descobrir quais alterações são reversíveis, quais são eventos oficiais e como impedir duplicação/replay.
6. **Permissões e privacidade:** separar leitura compartilhada para jogadores de mutações exclusivas do Diretor.
7. **Navegação e identidade visual:** identificar o ponto de integração da nova aba, padrões de navegação, componentes, tokens, ícones, estados vazios, responsividade e acessibilidade.
8. **Testes:** identificar testes unitários, API e navegador existentes e quais precisam ser adicionados para a Hub.

O relatório deve apresentar o fluxo atual com referências a arquivos/funções reais, os pontos de extensão recomendados, riscos, lacunas e uma proposta de modelo de dados/operações. Não concluir que algo existe apenas porque parece conveniente.

## 6. Regras de engenharia — Protocolo Evitar Pelanca do Homer

Estas regras são obrigatórias:

- Inspecione a arquitetura e os padrões existentes antes de editar.
- Reutilize componentes, hooks, operações e infraestrutura quando forem adequados.
- Mantenha uma única fonte de verdade para cada estado compartilhado.
- Não duplique regras de negócio entre componentes, fichas, Hub e servidor.
- Não mantenha contadores locais concorrentes com o valor persistido.
- Não use efeitos React como gatilhos não idempotentes para conceder recursos.
- Operações mecânicas críticas devem ser validadas no servidor e protegidas contra repetição/concorrência.
- Não esconda falhas com condicionais, fallbacks silenciosos ou exceções genéricas.
- Não introduza abstrações sem necessidade demonstrável.
- Não faça refatorações amplas apenas por estética.
- Não misture implementação funcional e limpeza de código em um único diff sem justificativa.
- Não alterar `main`, produção, deploy ou dados reais sem aprovação explícita.
- Não afirmar que testes, build, migração, homologação ou deploy passaram sem executar e observar o resultado.
- Preservar o backup `backup/pre-hub-diretor-2026-12-18`.

### Processo de trabalho

Para cada etapa:

1. Explicar o objetivo e os critérios de aceitação.
2. Examinar os arquivos e dados envolvidos.
3. Fazer mudanças pequenas e coesas.
4. Revisar o diff procurando duplicação, acoplamento, regressões e caminhos incompletos.
5. Rodar as verificações pertinentes.
6. Informar o que foi alterado, o que foi testado, o que não foi testado e limitações conhecidas.
7. Aguardar homologação do proprietário antes de avançar quando a etapa depender de validação manual.

Uma compilação bem-sucedida não significa que a funcionalidade está completa.

## 7. Comandos locais

Ambiente de desenvolvimento conhecido do proprietário: Windows, pasta `C:\mnemosyne-dev`, Node.js 24 e npm.

Atualizar a branch de trabalho e verificar:

```bat
cd /d C:\mnemosyne-dev
git switch feat/mnemosyne-2.0
git pull origin feat/mnemosyne-2.0
npm ci
npm run check
npm run dev
```

O comando `npm run check` executa os testes Node e o build (incluindo verificação TypeScript e Vite). Testes de API/navegador que gravam dados exigem ambiente local descartável e variáveis de teste apropriadas. Nunca executar esses testes contra produção.

Ao orientar uma atualização local após commits remotos, sempre fornecer os comandos exatos para Windows CMD. Não assumir que o ambiente local está limpo: antes de trocar de branch ou fazer pull, verificar alterações locais com `git status`.

## 8. Formato dos relatórios

Todo relatório de implementação deve conter:

- Objetivo e escopo.
- Arquivos/componentes/migrações alterados.
- Decisões arquiteturais e por que foram tomadas.
- Commit(s) e branch, quando aplicável.
- Testes executados e resultados observados.
- Testes não executados e motivo.
- Riscos, pendências e critérios para homologação.
- Comandos exatos de Windows CMD para atualizar e testar localmente.

Se uma regra mecânica não estiver confirmada, marque-a como pendente e pergunte ao proprietário. Não preencha lacunas com invenções.

---

## 9. Ponto de retomada

**Estamos começando a Hub do Diretor.** A paleta do Netrunning e o drag-and-drop unificado já estão concluídos. O backup pré-Hub existe. Ainda não se deve presumir que a Hub, a Pressão ou a Adrenalina do Diretor já tenham sido implementadas no banco ou na interface.

**Próxima ação autorizada:** realizar a auditoria arquitetural focada na Hub, em modo somente leitura, na branch `feat/mnemosyne-2.0`. Depois da auditoria, apresentar a proposta de contrato mecânico/de dados para Pressão e Adrenalina do Diretor e a integração da nova aba, antes de iniciar as alterações.
