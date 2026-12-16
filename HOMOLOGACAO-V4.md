# MNEMOSYNE OS — Homologação V4

**Branch de revisão `homologacao/v4` · Base `ea3a797` · Produção sem alterações**

A versão depende das migrações 008 a 013. A prévia usa contas temporárias e uma base descartável. Use dados fictícios. Não reutilize as senhas da mesa. O endereço da prévia dura enquanto o ambiente estiver ativo.

## Roteiro para o Diretor

1. Entre com a conta de Diretor. Abra **Equipe** e selecione **Ace**. Para acompanhar os dois lados, entre como Ace em outro perfil de navegador com acesso à prévia. Duas abas do mesmo perfil compartilham a sessão.
2. Na ficha, use **Limites dos recursos**. Confira Fôlego 14, o marcador L em 8 e G em 14. Marque Protagonismo 5/3 e Instabilidade 11/10. Confira os valores em Equipe depois de recarregar. Um clique no primeiro segmento aceso zera a trilha. A velocidade inicial do veículo fica entre 1 e 3.
3. Edite identidade, condições, vantagens, experiências, equipamentos e implantes pelo lápis ou pelo botão de adicionar. **Salvar nome** confirma a troca de nome. Os outros campos são salvos durante a edição. Anotações reúne Missão e Motivação pessoal na identidade e preserva os originais no backup. Os antigos textos de equipamento, reserva e munição extra permanecem no JSON exportado. Marque Guardado para mover itens. Confirmar **Remover** apaga os dados do veículo ou cyberdeck. Ao adicionar novamente, os campos ficam vazios. A carga neural exibida é a soma dos implantes, com limite seguro 4. Os antigos totais manuais continuam no backup como dados legados.
4. Em **Cena**, abra **Preparar cenas**, salve o rascunho e confira a prévia dos jogadores antes de publicar a cena na mesa de teste. Em **Visibilidade e permissões**, confira cada concessão. Use **Editar rede em tela cheia** e **Voltar à cena** para alternar sem perder o rascunho. Configure o Fôlego do Black ICE e adicione barras ou blocos nos nós. Depois de publicar a cena de teste, use **Abrir Netrunning**. O Diretor pode forçar Acessível ou Bloqueado. Desmarque a opção forçada para retomar o cálculo pelas conexões. Os nós privados e suas conexões ficam fora da projeção do jogador.
5. Abra **Dados** nas duas contas. Role, acompanhe as etapas no mesmo cartão e confira as ações disponíveis para o autor. Na ficha, marque de zero a seis câmaras e escolha **Roleta da Morte**. Chame a mesa, depois gire. Antes do giro o autor ou o Diretor pode cancelar. A chamada expira em 60 segundos. O giro não altera a ficha.

## Contas e recuperação

A mesa usa um projeto Supabase com um Diretor. O provisionamento inicial está em [INSTALL.md](INSTALL.md). Para jogar na mesa já instalada, use **Equipe → + Personagem → Gerar convite**. Entregue o convite individual apenas ao jogador. Ele vale por 24 horas e permite um único vínculo.

No primeiro acesso, prefira **Criar conta** ou **Já tenho conta** e conclua em **Vincular personagem**. Se houver confirmação por e-mail, volte ao convite após confirmar. Em outro aparelho, abra o endereço normal e informe e-mail e senha. Use **Esqueci minha senha** para redefini-la. A opção de acesso anônimo depende do navegador até vincular um e-mail. Sem vínculo recuperável, o Diretor pode substituir o acesso em **Gerenciar acesso**. **Revogar vínculo** encerra o acesso à mesa. **Sair** encerra a sessão local.

## Falhas e cópias

- **Salvando** indica uma escrita em andamento. **Salvo** confirma as edições de campos da ficha. Uma falha deixa o valor disponível para revisão. A fila local pertence à conta e à ficha naquele navegador. Volte à rede e entre com a mesma conta. Não limpe os dados do navegador enquanto houver pendências. O primeiro carregamento exige conexão.
- Em conflito, compare as duas versões antes de escolher a edição local ou o valor da mesa. A fila cobre campos da ficha. Renomear, administrar acessos, publicar cenas e salvar rascunhos exigem confirmação online.
- Se uma jogada perder a resposta, use **Verificar jogada** na mesma aba. O recibo permite repetir o pedido sem gerar um segundo resultado. A rolagem local é identificada, não entra no histórico e não será transmitida depois.
- Para cada ficha, espere a confirmação e use **Exportar ficha**. Guarde o JSON em local privado. Em **Equipe → Restaurar ficha**, o Diretor cria uma cópia independente sem vínculo. Compare os campos antes de emitir outro convite. Os limites aceitos na importação incluem até 5 MB por arquivo. Exportar uma ficha não copia contas, cenas, convites ou histórico.
- O limite de Instabilidade não corta seu valor. Reduzir máximos de Fôlego, Adrenalina ou Evoluções limita o valor atual na mesma transação. A interface mantém textos legados e não aplica dano, custo, conversões ou efeitos automaticamente.

## Verificação técnica

O ambiente descartável usou PostgreSQL, GoTrue, PostgREST, Realtime, a função de mesa em Deno e Chromium. O gateway local forneceu a configuração de teste em `/config.js`. O arquivo padrão do repositório aponta para a mesa real. Nunca execute as suítes de integração contra ela.

| Área | Resultado observado |
|---|---|
| `npm run check` | 36 testes unitários, TypeScript e build passaram. O Vite avisou sobre o tamanho do pacote principal e ignorou a diretiva de cliente do React Flow. |
| Instalação e atualização | `setup.sql` repetido em base nova, migrações incrementais reaplicadas e teste transacional de permissões passaram. |
| Seis suítes de API | Acesso, ficha, equipe, cenas, rede e rolagens passaram, incluindo RLS, concorrência, revogação, repetição de pedidos e projeções privadas. |
| Chromium | Fluxos de conta em outro dispositivo, sessão, fila após fechar a aba, exportação e restauração, ficha, equipe, cenas, duas abas do Diretor, NET com 501 nós, rolagens em três clientes, paginação e movimento reduzido passaram. |
| Prévia | Acesso por dois perfis, dados fictícios, eventos em tempo real, ICE e ausência de notas privadas na visão da jogadora. Larguras da ficha verificadas em 320, 390, 1024 e 1440 px. |
| Recuperação | Link local de recuperação, rejeição de link inválido, redefinição e novo login verificados. A entrega real de e-mail permanece pendente. |

Para reproduzir em ambiente isolado, configure as variáveis de teste descritas em [INSTALL.md](INSTALL.md). Antes do primeiro Diretor, rode `tests/foundation.sql`. Após o provisionamento, execute as seis suítes Node e os scripts Python de navegador com Playwright e Chromium. Execute `tests/net-api.mjs` imediatamente antes de `tests/browser_big_network.py`. O teste `tests/browser_continuity.py` usa confirmação automática somente na instância descartável. Os testes de cenas alteram a cena ativa e devem rodar em sequência. O lint Deno foi aplicado aos arquivos alterados da interface e ao motor com as regras de browser e resolução de módulos ajustadas para Vite.

Durante os testes foram corrigidos o retorno ao rascunho, o bloqueio da navegação por um giro vindo de outra aba, seletores antigos da ficha e uma simulação de paginação que usava um único identificador para jogadas diferentes.

**Limites da avaliação.** Não houve ensaio de vários dias, inspeção por leitor de tela, validação em aparelho físico, teste de entrega SMTP ou restauração integral de uma cópia real. O portrait com Storage privado e o overlay OBS são opcionais e ficaram fora deste candidato. A prévia usa iniciais. Nenhum link de transmissão foi criado.

## Liberação e reversão

A integração na main aciona o fluxo de produção. Manter esta branch isolada até a aprovação do Diretor e o encerramento de qualquer falha crítica.

1. Registrar a revisão atual da main, a versão da função de mesa e o deployment anterior do Pages. Pausar as edições. Fazer backup integral autorizado do projeto, inclusive Auth, esquemas público e privado, políticas e permissões. Guardar fora do Git, calcular o hash e verificar a restauração em outra instância. Comparar totais de fichas, campos, vínculos, eventos e revisões de cena.
2. Em cópia de homologação, aplicar em ordem `008_continuity.sql`, `009_roulette.sql`, `010_scene_cards.sql`, `011_annotations.sql`, `012_inventory.sql` e `013_node_controls.sql`. Revalidar logins, campos legados, permissões e roleta. Verificar SMTP, redirecionamentos e entrega do link de recuperação.
3. Só com aprovação e backup verificado, aplicar as migrações versionadas na mesa em janela sem jogadores. Integrar a revisão aprovada à main. Confirmar o deployment do mesmo commit no Cloudflare. Atualizar abas antigas, verificar login, cena, NET, fila e um giro compartilhado antes de liberar a mesa.
4. Em falha crítica, interromper escritas e guardar a situação atual. Reverter o deployment do Pages e restaurar as definições SQL anteriores de forma coordenada. O rolador anterior não cria a chamada exigida pela migração 009. Reverter só a interface é insuficiente. Preservar tabelas novas e dados gravados, reconciliar diferenças numa cópia antes de qualquer restauração integral. Retomar apenas após conferir permissões, contagens, acesso e histórico.
