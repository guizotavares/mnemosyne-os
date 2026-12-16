# MNEMOSYNE 2.0 · acompanhamento

**2.0.0-beta.1 em homologação** · [Branch](https://github.com/guizotavares/mnemosyne-os/tree/feat/mnemosyne-2.0) · [PR #1 em rascunho](https://github.com/guizotavares/mnemosyne-os/pull/1)

Base 1.3.0 em `14ea2fe`. A campanha publicada continua na versão anterior. Nenhum merge ou alteração na mesa real nesta rodada.

## Implementação preservada e ampliada

- [x] Inspeção inicial de instruções, arquitetura, dependências, instalação, regras, permissões, migrations 002 a 017 e testes. Manter esta base para a continuação.
- [x] A · Reconciliação por conta, mesa, personagem e origem, conflitos legíveis, quarentena, cópias confirmadas e locais, exportação de campanha e recuperação, manutenção, rascunhos privados, sincronização e recibos. A cópia de campanha exige o registro de integridade da mesa de origem.
- [x] B · Preferências, operações em pilhas limitadas, comparação recente, desfazer e refazer com proteção de versão. Desfazer a remoção restaura o mesmo ID, preservando referências. Há 48 posições por sessão para ficha e 30 para rascunho. O desfazer de texto continua nativo.
- [x] C · Rolagem pela perícia, configurações anteriores, ordem manual e alças, memória de navegação, indicadores de recursos, filtros, fixação, imagens e som. O histórico abre diretamente a jogada do teste e preserva filtros anteriores. Recibos pendentes sobrevivem à reabertura por até 24 h.
- [x] D · Testes coletivos associados ao roll_id, painel recolhível, estados de participação, episódios, histórico, revisão, sinal de atividade recente e notas privadas protegidas contra gravação concorrente.
- [x] E · Improvisação, objetivos, texto, imagem, contadores, revelação por módulo e biblioteca privada. Cópias de módulos ao vivo permitem escolher configuração ou valores correntes, sem conceder permissões ou vínculo pessoal. Capacidades e Black ICE podem virar modelos separados. Grupos usam o registro de inimigo existente.
- [x] F · Enquadramento e seleção em rede, modo de leitura e histórico filtrado, atalhos, retorno móvel, preferências e PWA com rolador local. O alerta do Black ICE registra ativação e desativação. A duplicação remapeia também os controles de cada nó.
- [x] G · Integração em base descartável, migrações 018 a 027 e instalação repetida, verificações de navegador, comparação visual e documentação. [Resultados por cenário e limites](HOMOLOGACAO-2.md) · [Instalação e rollback](INSTALL-2.md).

## Limites a observar

- A comparação de recursos mostra a alteração mais recente observada pela aba. O histórico de desfazer não atravessa recargas nem altera dados oficiais, acessos ou resultados aleatórios.
- A cópia do jogo restaura registros correspondentes e a cena ativa. Preserva históricos, episódios encerrados e registros adicionais. Uma reconstrução integral da infraestrutura requer cópia administrativa.
- O modo de cópia de rede com valor atual traz o Rastreio. O progresso interno dos nós começa pela configuração inicial. Companheiros permanecem referências pessoais e precisam ser selecionados na ficha de origem.
- A aplicação continua usando o motor oficial e a regra original de rerrolagem da última jogada elegível. Uma jogada individual posterior não substitui o resultado do teste.
- O histórico de invasão exibe os últimos 60 eventos visíveis. O carregamento completo dos filtros de histórico pode levar tempo em campanhas longas. O pacote principal ultrapassa o aviso de 500 kB do Vite.
- A prévia depende do ambiente Cloud e da base temporária local. Credenciais de teste foram mantidas fora do repositório. Uma página inicial com erro 503 indica que o serviço local da prévia precisa ser reativado.

## Próxima etapa

- [ ] Validar em dispositivos físicos o teclado virtual, a navegação assistiva, a suspensão prolongada e a atualização da PWA. Completar inspeção visual dos estados e larguras fora da amostra já testada.
- [ ] Ensaiar recuperação de infraestrutura, volume de campanha e reversão de deploy fora de produção. Verificar compatibilidade do provedor de autenticação no ambiente de homologação.
- [ ] Obter aprovação da prévia antes de promover o PR ou alterar produção. Só então seguir o procedimento de publicação. Nenhuma ação de produção está autorizada nesta etapa.

Não repetir as suítes já concluídas sem mudança na área correspondente. Para retomar, conferir o último commit e o CI do PR, depois avançar nos itens em aberto. As suítes com gravação usam somente localhost descartável.
