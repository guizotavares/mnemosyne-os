# Instalar o MNEMOSYNE OS

## 2.0 beta · instalação, atualização e recuperação

O [site público](https://mnemosyne-os.pages.dev/) usa a versão anterior. O arquivo de configuração do repositório aponta para a campanha real. Prepare uma instalação **isolada** antes de testar. Mantenha a produção na versão anterior até aprovação.

### Instalação nova e homologação

1. Use Node 24 e o lockfile com `npm ci`. Configure um Supabase descartável conforme as seções 1 e 2. Execute **setup.sql** completo, que reúne a base até 031 e as 20 migrações posteriores da 2.0. Para atualizar uma instalação existente, aplique também os arquivos pós-031 na ordem indicada abaixo. Em uma base local vazia execute `tests/foundation.sql` antes do cadastro do Diretor. Crie somente contas fictícias para homologação.
2. Em `public/config.js`, configure `window.MNEMOSYNE_CONFIG` com `url` e `publishableKey` do projeto de teste. Confira também **dist/config.js** após o build. Nunca coloque chave de serviço no site nem envie dados de acesso ao Git. Habilite Realtime também para os sinais de cena e sessão. Mantenha apenas os esquemas públicos necessários na Data API.
3. Execute `npm run check`. Sirva **todo** o conteúdo de `dist/` na raiz do domínio, incluindo manifesto, ícones, página de emergência, service worker e cabeçalhos. HTTPS ou localhost são necessários para o modo instalável. Confira a URL de retorno de autenticação e o destino da API antes do primeiro login.
4. Execute as suítes locais descritas no [relatório 2.0](HOMOLOGACAO-2.md). Não aponte testes para o domínio da mesa. Faça a validação manual pendente em homologação.

### Atualização da 1.3.0 e publicação após aprovação

1. Programe uma pausa. Resolva pendências, feche os editores e guarde as exportações confirmadas, uma cópia administrativa recuperável do banco, identidades, configuração e função, além do build anterior. Ensaie a reversão em outra instalação antes de liberar a atualização.
2. Em uma base que já tenha 017, aplique os arquivos de `migrations/` em ordem. Execute cada arquivo em transação e interrompa no primeiro erro. Não execute em paralelo com edições de jogo.

| Arquivo | Mudança |
|---|---|
| 018_recovery.sql | Recibos e registro das cópias |
| 019_order.sql | Validação da ordem na ficha |
| 020_sessions.sql | Episódios, participações e identificação das jogadas |
| 021_direction.sql | Visibilidade, improvisação e modelos privados |
| 022_invasion.sql | Registro de rede e consulta filtrada |
| 023_complete_backup.sql | Exportação e restauração incluindo as novas tabelas |
| 024_session_recovery.sql | Atividade recente e notas privadas com verificação de concorrência |
| 025_restore_card.sql | Recuperação de registro apagado com a chave original |
| 026_ice_log.sql | Registro de ativação e desativação do alerta de Black ICE |
| 027_module_source.sql | Leitura restrita ao Diretor para cópias independentes da cena ao vivo |
| 028_recent_resources.sql | Última variação numérica e horário de confirmação sob a política da ficha |
| 029_network_snapshot.sql | Duplicação transacional da rede publicada com progresso e novos IDs |
| 030_history_pages.sql | Índices de consulta, paginação das jogadas completas e histórico de invasão |
| 031_model_catalog.sql | Registro persistente de pastas e etiquetas da biblioteca de modelos |

#### Migrações 2.0 posteriores à 031

Para uma instalação que já recebeu 031, aplique os arquivos abaixo **nesta ordem**. A lista corresponde às 20 migrações registradas na base de homologação.

1. `032_session_signal_guard.sql`
2. `033_shared_scene_layout.sql`
3. `034_scene_layout_per_scene.sql`
4. `035_sheet_palette_colors.sql`
5. `036_character_identity_color.sql`
6. `scene_module_colors.sql`
7. `037_scene_ability_palette.sql`
8. `038_scene_divider_palette.sql`
9. `model_folder_styles.sql`
10. `model_identity_edit.sql`
11. `retire_legacy_vehicle_fields.sql`
12. `live_module_config.sql`
13. `edit_live_module.sql`
14. `reconcile_live_network_nodes.sql`
15. `stable_scene_projection_identity.sql`
16. `sync_live_module_visibility.sql`
17. `counter_custom_label.sql`
18. `ally_portrait_validation.sql`
19. `scene_character_portraits.sql`
20. `recursive_scene_dividers.sql`

Se a instalação já recebeu parte dessa sequência, confira `supabase_migrations.schema_migrations` e continue a partir da primeira migração ausente; não repita uma sequência parcialmente aplicada sem conferir o estado do banco.

Para atualizar um ambiente que já recebeu a primeira beta até 027, aplique 028 a 031. A comparação de recursos passa a ser registrada na próxima alteração de cada valor. Os registros antigos permanecem sem um horário inventado.

3. Atualize o cache de esquema da Data API se necessário. Confirme o funcionamento de Auth, da função **mesa**, da publicação Realtime e das políticas de acesso. A função continua responsável pelas rolagens oficiais. A alteração do comando transacional fica no banco.
4. Só depois da aprovação da prévia e das verificações, integre o PR à `main`. O workflow Pages executa a verificação e envia o build ao Cloudflare no push da `main`. O PR executa as verificações sem publicar. Guarde o identificador do último deploy válido.
5. Verifique o identificador de versão, autenticação, sincronização e leitura de dados existentes. Não crie personagens de teste em produção. Oriente a atualização das abas quando estiverem sem pendências. Confira se uma instalação antiga recebe o aviso de versão.

### Instalação no dispositivo e atualização

Em **Comandos e preferências → Preferências**, escolha a instalação quando o navegador permitir. No Safari para iOS, use **Compartilhar → Adicionar à Tela de Início**. Abra a mesa online ao menos uma vez e aguarde o registro do serviço de emergência. Mantenha a página inicial, a configuração e o service worker com revalidação de cache.

Ao receber o aviso de atualização, salve rascunhos, confira as operações em andamento e resolva pedidos de rolagem pela opção **Verificar jogada**. Use **Recarregar** com conexão disponível. Feche as demais abas da versão antiga quando estiverem sem pendências para que o novo serviço de emergência possa assumir.

### Recuperação durante a sessão

- Abra **Comandos e preferências → Manutenção** para conferir versão, horário e estado, ressincronizar, administrar acessos ou consultar as opções de emergência. Um sinal recente de atividade indica os últimos 90 segundos. Uma aba suspensa pode ficar sem sinal.
- Use **Exportar ficha** para os valores confirmados. **Exportar versão local com pendências** identifica a cópia como local. Os arquivos mantêm o formato antigo, com versão, data, origem e identificador. **Restaurar ficha** cria uma ficha separada sem vínculo. Confira os valores antes de convidar o jogador.
- Para a campanha, use **Exportar campanha**. O arquivo inclui informações privadas do Diretor. Armazene-o com acesso restrito. Em **Conferir cópia**, verifique as quantidades e a origem. A restauração exige uma nova cópia preventiva e confirmação. Se a mesa mudar depois do download, confira as alterações e faça uma nova tentativa. Se a resposta cair, ressincronize e confira o estado antes de tentar outra vez.
- A operação é transacional. Ela atualiza registros por ID, substitui a cena ativa com seus estados e mantém registros adicionais, identidades, vínculos e encerramentos já confirmados. O histórico oficial é preservado. O banco rejeita cópias alteradas, já importadas ou de outra instalação. Para reverter uma restauração, use o arquivo preventivo, observando as mesmas regras de preservação.
- A cópia do jogo depende do registro de integridade da mesa de origem. Ela não contém credenciais, contas, convites, configurações de infraestrutura ou edições que só existem no navegador. Para reconstruir uma instalação perdida, é indispensável um backup administrativo independente.

### Reversão da implantação

Interrompa escritas, preserve pendências e registre o ponto de falha. Se apenas o frontend falhou, restaure o último deploy válido no Pages, confirme a compatibilidade com o banco e mantenha os novos módulos suspensos. Confira abas antigas e o serviço instalado. Se o esquema ou dados estiverem comprometidos, recupere o backup administrativo em ambiente separado, valide referências, políticas e recibos e reconcilie as alterações posteriores antes da troca. Não apague tabelas novas para tentar desfazer a migração. Retome a sessão somente após comparar os dados e confirmar os acessos.

## 1. Preparar o projeto Supabase

1. Crie um projeto gratuito para a mesa e aguarde o banco ficar disponível. Em **SQL Editor → New query**, cole o conteúdo de [setup.sql](setup.sql) e execute **Run**. O arquivo pode ser executado novamente no mesmo projeto.
2. Em **Authentication → Sign In / Providers**, habilite login por e-mail e **Anonymous Sign-Ins**. Deixe a criação de identidades habilitada para os convites. Em **Rate Limits**, mantenha um limite ativo para novas sessões anônimas. Uma mesa entrando pela mesma rede compartilha a cota por IP. O fluxo desta fase usa esse limite do Auth e um limite de 20 consultas/resgates de convite por identidade por minuto. A integração com desafio CAPTCHA não faz parte deste build.
3. Em **Authentication → Users → Add user → Create new user**, crie sua conta permanente de Diretor com e-mail e senha. Selecione a confirmação de e-mail ou conclua a confirmação pelo Auth. Copie o **User UID** da conta criada.
4. Em **Table Editor**, escolha o esquema **mesa_private**, abra **memberships** e use **Insert → Insert row**. Cole o UID em **user_id**, escreva **director** em **role**, deixe **character_id** nulo e **active** verdadeiro. Salve. O banco confere a identidade, o e-mail confirmado e o limite de um Diretor ativo.
5. Na configuração da **Data API**, mantenha **public** entre os esquemas expostos. **mesa_private** fica fora da lista. O SQL já adiciona **public.characters** à publicação **supabase_realtime**. Confirme essa entrada em **Database → Publications**.

## 2. Publicar a função de convites

Em **Edge Functions → Deploy a new function → Via Editor**, dê à função o nome **mesa**. Substitua o conteúdo de **index.ts** pelo [arquivo autocontido](supabase/mesa-editor.js) e publique. Em **Settings** dessa função, desative **Verify JWT with legacy secret**. A função valida o token do usuário diretamente no Auth em toda requisição e o banco revalida a autorização para cada operação.

A função usa as variáveis padrão do ambiente Supabase para a URL, a chave anon e a chave de serviço do projeto. A chave de serviço pertence ao runtime da função. Use a chave publicável no arquivo `public/config.js` do site.
