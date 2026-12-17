# Recuperação do Mnemosyne OS

Versão de referência: 1.3.0 — `14ea2fe4bf395ed52f8bbc9cdae169ff2bb8bf06`. Publicação Pages confirmada pelo GitHub Actions em 17/12/2026. Branch `backup/v1.3.0` preserva esse commit. A versão 2.0 permanece em `feat/mnemosyne-2.0`.

## Sem terminal
1. Abra https://github.com/guizotavares/mnemosyne-os/tree/backup/v1.3.0 e use Code > Download ZIP para guardar o código.
2. No Cloudflare Dashboard, abra Workers & Pages, selecione o projeto Mnemosyne OS e abra Deployments. Localize a publicação de produção correspondente ao commit 14ea2fe e use a opção de rollback, se disponível. Confira o site após a operação. Isso não reverte o GitHub nem o banco.
3. Antes de publicar novamente a main, confira se ela ainda aponta para o commit estável. Se não apontar, peça uma reversão por commit que preserve o histórico; não faça merge da 2.0 nem force push sem revisão.
4. No Supabase Dashboard, abra o projeto runrlqtrnaamjaxkcjap e Database > Backups. Verifique a disponibilidade de backups e exporte/guarde uma cópia privada quando disponível. Não restaure o banco automaticamente: isso pode apagar progresso dos jogadores. O backup do GitHub não inclui dados, autenticação ou Storage do Supabase.
5. Teste login, fichas, rolagens, cenas e sincronização com dois dispositivos.

## Limitações
Não foi criado backup do banco nem tag Git por esta operação. Não publique segredos, dados de jogadores ou backups do banco no repositório público. A branch de backup não deve receber alterações. A assinatura do ChatGPT não é necessária para acessar GitHub, Cloudflare ou Supabase; os serviços têm seus próprios limites e condições.
