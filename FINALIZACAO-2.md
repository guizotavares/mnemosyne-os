# Finalização 2.0

Produção 1.3 homologada pelo proprietário. Backup: backup/v1.3.0. Snapshot da beta: backup/v2.0-pre-finalizacao. Não alterar main, publicar ou migrar produção sem aprovação. Banco de testes: mnemosyne-test. Backup integral dos dados ainda pendente; não publicar dados privados no GitHub.

## Homologação manual relatada
Aprovados: edição de personagens, recursos, persistência, undo/redo, cenas, módulos, biblioteca, NET, duplicação com progresso, conflitos, recuperação ao fechar e reconectar. Modo Sessão voltou a funcionar após correção SQL 032, aplicada e registrada no banco de testes. Homologação de 17/12/2026 relatada pelo proprietário: npm run check com 38/38 testes, TypeScript e build aprovados; 35/38 verificações manuais aprovadas, três revisões de UX (navegação, rolagem da página, orientação). Exportação/restauração, estresse e PWA no túnel aprovados. Checkpoint backup/v2.0-homologada (85de7df). PWA de produção e regressão após mudanças pendentes.

## Escopo final
- Hub do Diretor: Pressão compartilhada, Adrenalina e ações especiais conforme manual, testes coletivos, episódios e histórico.
- Testes coletivos: abrir rolador diretamente, finalizar no rolador, encerrar automaticamente após todos concluírem; encerramento antecipado disponível. Não exigir episódio ativo.
- Refazer rolagem inteira: substituir resultado válido, preservar auditoria, não duplicar participação ou gastos.
- Episódios: simplificar histórico e notas; remover Recursos e Conexões; transferir atividade recente para Equipe, exclusiva do Diretor. Preservar histórico de rolagens do episódio.
- NET: recuperar contorno de seleção da 1.3 sem opacidade ou bloqueio dos outros nós, preservar funcionalidades 2.0.
- Undo/redo no cabeçalho mobile; preservar atalhos desktop. Comandos vira Configurações. Separar ataque e defesa de inimigos.
- Não reintroduzir reordenação manual, rolagem por perícia ou histórico de invasão removidos pelo proprietário.

## Refinamento mobile
- Corrigir navegação, orientação, enquadramento NET e apresentação de conflitos/avisos sem alterar mecanismos de persistência.
- Contorno NET restaurado via CSS no commit 0302c93; homologação visual e build pendentes.

## Método
Uma tarefa por commit, alterações mínimas, verificar diff e testes, documentar falhas reais. Não refatorar por estética. Não usar produção em testes. Não declarar homologação sem evidência. Verificar alterações locais ainda não enviadas antes de editar os mesmos arquivos.
