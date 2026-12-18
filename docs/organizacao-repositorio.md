# Organização do repositório — 18/12/2026

Produção de referência no GitHub: `main`, 1.3.0, `14ea2fe4bf395ed52f8bbc9cdae169ff2bb8bf06`. Não confundir com a versão efetivamente publicada sem verificar o deployment.

| Branch | À frente da main | Atrás |
|---|---:|---:|
| backup/v1.3.0 | 0 | 0 |
| backup/v2.0-homologada | 26 | 0 |
| backup/v2.0-pre-finalizacao | 23 | 0 |
| docs/recuperacao (antes desta auditoria) | 1 | 0 |
| feat/mnemosyne-2.0 | 261 | 0 |
| feat/recursive-scene-layout | 290 | 0 |
| feat/shared-scene-layout | 264 | 0 |
| fix/scene-layout-persistence-4-1 | 268 | 0 |
| homologacao/v4 | 0 | 9 |

A branch recursiva não é um superset das demais: em comparação com ela, feat/mnemosyne-2.0 tem 3 commits exclusivos, shared-scene-layout tem 6 e fix/scene-layout-persistence-4-1 tem 10. Não excluir nem fazer merge automático. A branch backup/v2.0-homologada é ancestral da recursiva. Preservar todos os checkpoints.

## Consolidação
1. Identificar o SHA efetivamente homologado e publicado.
2. Comparar conteúdo final das branches divergentes, incluindo migrações 033/034, persistência, componentes e testes. Não reaplicar migrações automaticamente.
3. Em ambiente descartável, executar npm ci e npm run check, além dos testes de API e navegador relevantes. Validar diretor e jogadores em dois dispositivos, recarga e troca de cena.
4. Abrir PR de integração somente após definir a base correta; preservar histórico publicado. Não alterar produção ou banco sem validação.
5. Após integração, arquivar checkpoints e remover apenas branches comprovadamente integradas, com autorização quando houver trabalho exclusivo.

Nenhum teste executado nesta auditoria documental. Nenhuma alteração de código, banco ou produção.
