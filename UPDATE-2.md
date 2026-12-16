# MNEMOSYNE 2.0 · acompanhamento
Base 14ea2fe (1.3.0). Branch feat/mnemosyne-2.0. Sem merge nem operação na mesa real antes da aprovação.

- [x] Conferir origin/main, instruções, arquitetura, regras, instalação, homologação, migrações 002–017, dependências e testes. Reaproveitar save_sheet, save_scene, roll_command, roll_feed, recibos, React Flow e o isolamento de mesa_private.
- [ ] A · Fila concorrente, corrupção e conflitos, exportações, restauração de campanha, recuperação de cenas e pedidos, avisos, conexão, atualização, manutenção.
- [ ] B · Preferências, histórico, comparação e desfazer/refazer.
- [ ] C · Perícias, ordem, memória, recursos, apresentação, filtros, pin e repetição.
- [ ] D · Testes coletivos, participação, resultados, episódios e revisão.
- [ ] E · Improvisação, contadores, revelação, cópias e biblioteca privada.
- [ ] F · Rede, atalhos, acessibilidade, celular e PWA.
- [ ] G · Regressão, cenários 1–25, nove larguras, instalação, rollback, prévia e PR.

Os itens em aberto incluem as respectivas verificações do escopo. Não inferir aprovação pelo build. Homologação usa exclusivamente dados fictícios em localhost.

A · Fila por origem, comparação por campo, quarentena e exportações da ficha, RPCs de cópia e recuperação, salvamento local e remoto de cenas, recibos, avisos e manutenção integrados. Migração 018 aplicada duas vezes em base descartável. 37 testes unitários passaram. Pendente ensaio de recuperação e cobertura de navegador. A cópia requer a mesa de origem e seu registro de assinaturas.
B · Pilhas limitadas por sessão e rascunho. O desfazer de ficha verifica a versão e o valor e utiliza save_sheet. Atalhos não capturam edição de texto.
C · Perícias com composição livre, ordem por lista e alça, seção, filtro, memória de personagem, avisos de recursos, filtros com paginação automática, fixação, áudio e apresentação. Migrações 019 e 020 (base transacional de D) aplicadas duas vezes. Passaram os testes de API de acesso, ficha, equipe, cena, rolagem, rede e rede grande, além de feedback e continuidade em navegador na build A.
D · Painel de testes, episódios, notas privadas e histórico integrados. API com 5 usuários, 2 rerrolagens simultâneas, recibos, negações, fechamento, cancelamento, restauração e repetição passou. Pendente matriz de navegador.
E · Migração 021 aplicada duas vezes, preservando scene_shows e o sinal compartilhado. Contadores, imagens, objetivos, texto, improvisação, visibilidade, modelos privados e duplicação. Grupo usa o registro de inimigo do sistema.
F · Visão de rede, leitura estrutural, histórico filtrado na projeção, controles de teclado e retorno móvel. PWA usa o motor existente também na página local. O conjunto 018–023 e setup.sql foram aplicados duas vezes. Capturas da primeira passada revelaram competição entre avisos e o painel no celular e um botão sem texto visível. Ajustado o empilhamento e o tamanho da fonte.
