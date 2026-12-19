# MNEMOSYNE 2.0 · acompanhamento

**2.0.0-beta.3 em homologação** · [Branch](https://github.com/guizotavares/mnemosyne-os/tree/feat/mnemosyne-2.0) · [PR #1 em rascunho](https://github.com/guizotavares/mnemosyne-os/pull/1)

Base 1.3.0 em `14ea2fe`. A campanha publicada continua na versão anterior. Nenhum merge ou alteração na mesa real nesta rodada.

## Revisão visual da beta 3

- [x] Seções recolhíveis para todos. O Diretor guarda módulos individualmente na visão local até a projeção ser desmontada. Arraste ou clique para restaurar.
- [x] Teste coletivo com descrição e participantes. A descrição curta serve de título para manter compatibilidade. Preferências, controles e cores revisados.
- [x] Build e verificação pontual no Chromium local. Formulário sem overflow a 390 px, menu de módulo de 28 px e restauração por arraste a 1366 px. Pendente conferir toque em aparelho físico.

## Implementação preservada e ampliada

- [x] Inspeção inicial de instruções, arquitetura, dependências, instalação, regras, permissões, migrations 002 a 017 e testes. Manter esta base para a continuação.
- [x] A · Reconciliação por conta, mesa, personagem e origem, conflitos legíveis, quarentena, cópias confirmadas e locais, exportação de campanha e recuperação, manutenção, rascunhos privados, sincronização e recibos. A cópia de campanha exige o registro de integridade da mesa de origem.
- [x] B · Preferências, operações em pilhas limitadas, comparação recente, desfazer e refazer com proteção de versão. Desfazer a remoção restaura o mesmo ID, preservando referências. Há 48 posições por sessão para ficha e 30 para rascunho. O desfazer de texto continua nativo.
- [x] C · Rolagem pela perícia, configurações anteriores, ordem manual e alças, memória de navegação, indicadores de recursos, filtros, fixação, imagens e som. O histórico abre diretamente a jogada do teste e preserva filtros anteriores. Recibos pendentes sobrevivem à reabertura por até 24 h.
- [x] D · Testes coletivos associados ao roll_id, painel recolhível, estados de participação, episódios, histórico, revisão, sinal de atividade recente e notas privadas protegidas contra gravação concorrente.
- [x] E · Improvisação, objetivos, texto, imagem, contadores, revelação por módulo e biblioteca privada. Cópias de módulos ao vivo permitem escolher configuração ou valores correntes, sem conceder permissões ou vínculo pessoal. Capacidades e Black ICE podem virar modelos separados. Grupos usam o registro de inimigo existente.
- [x] F · Enquadramento e seleção em rede, modo de leitura e histórico filtrado, atalhos, retorno móvel, preferências e PWA com rolador local. O alerta do Black ICE registra ativação e desativação. A duplicação remapeia também os controles de cada nó.
- [x] G · Integração em base descartável, migrações 018 a 027 e instalação repetida, verificações de navegador, comparação visual e documentação. [Resultados por cenário e limites](HOMOLOGACAO-2.md) · [Instalação e rollback](INSTALL-2.md).

## Continuação · beta 2

- [x] A e B · O servidor mantém a última variação de Fôlego, Adrenalina, Instabilidade, Protagonismo, Evoluções, EGO, balas, velocidades e blindagem. Mantém somente o número anterior e o horário, com a mesma visibilidade da ficha.
- [x] C · Busca paginada por rolagem, com todas as versões do mesmo roll_id. Personagem, episódio, tipo e aposta são filtrados na base. A classificação de sucesso continua no motor existente. Abrir uma notificação leva ao respectivo grupo.
- [x] E e F · A cópia ao vivo da rede conserva Rastreio, acessos manuais, nós hackeados, alertas, Fôlego do ICE e controles. Os identificadores são novos e os jogadores precisam ser autorizados de novo. O histórico de invasão pode ser percorrido além das 60 entradas mais recentes.
- [x] F · Instalação pelo navegador, altura dos painéis com teclado virtual, retomada de sincronização, proteção contra recarga com operações em curso e diagnóstico da mesa. Dependências estáveis em arquivos próprios.
- [x] G · Incrementos 028 a 030 instalados na base privada, instalador consolidado e build gerado. Servidor local da prévia recuperado após suspensão. Página, login fictício e consulta do acesso responderam HTTP 200. As suítes de integração da beta 1 não foram repetidas.

## Limites a observar

- Valores anteriores à migração 028 passam a mostrar comparação após uma nova alteração. O histórico de desfazer não atravessa recargas nem altera dados oficiais, acessos ou resultados aleatórios.
- A cópia do jogo restaura registros correspondentes e a cena ativa. Preserva históricos, episódios encerrados e registros adicionais. Uma reconstrução integral da infraestrutura requer cópia administrativa.
- A cópia com progresso reproduz a rede na cena atual. A configuração inicial continua separada para uma nova publicação. Companheiros permanecem referências pessoais e precisam ser selecionados na ficha de origem.
- A aplicação continua usando o motor oficial e a regra original de rerrolagem da última jogada elegível. Uma jogada individual posterior não substitui o resultado do teste.
- Os históricos usam páginas de 30 rolagens e 60 eventos de invasão. Buscar um nível de sucesso raro ainda pode exigir várias páginas. O maior arquivo JavaScript do build ficou em cerca de 275 kB minificado.
- A prévia depende do ambiente Cloud e da base temporária local. Credenciais de teste foram mantidas fora do repositório. As credenciais temporárias podem expirar. A retomada automática após uma suspensão longa ainda precisa de validação.

## Próxima etapa

- [ ] Validar em dispositivos físicos o teclado virtual, a navegação assistiva, a suspensão prolongada e a atualização da PWA. Completar inspeção visual dos estados e larguras fora da amostra já testada.
- [ ] Ensaiar recuperação de infraestrutura, volume de campanha e reversão de deploy fora de produção. Verificar compatibilidade do provedor de autenticação no ambiente de homologação.
- [ ] Obter aprovação da prévia antes de promover o PR ou alterar produção. Só então seguir o procedimento de publicação. Nenhuma ação de produção está autorizada nesta etapa.

Não repetir as suítes já concluídas sem mudança na área correspondente. Para retomar, conferir o último commit e o CI do PR, depois avançar nos itens em aberto. As suítes com gravação usam somente localhost descartável.
