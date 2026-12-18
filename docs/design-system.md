# Interface do Mnemosyne OS

A migração visual é incremental. Os estilos antigos permanecem ativos até a migração de cada consumidor; não altere seletores globais para corrigir um único componente.

- `src/styles/tokens.css`: cores, tipografia, espaçamento, tamanhos e movimento.
- `src/styles/components.css`: classes explícitas dos componentes reutilizáveis.
- `src/ui/`: componentes React de apresentação. Estado, persistência e ações continuam nos módulos que os consomem.
- CSS específico de cada área: layout e particularidades do jogo, não redefinição de controles compartilhados.

O primeiro consumidor é Configurações, incluindo o diálogo renderizado por portal. Use `Button`, `Accordion` e `Select` ao migrar a próxima área. Prefira variantes existentes a sobrescritas contextuais; mantenha rótulos acessíveis e foco visível. Cores mecânicas e dimensões dos nós NET ficam fora desta etapa.

## Verificação

`npm run check` executa testes, TypeScript e build. O teste visual isolado não usa banco, configuração de produção ou contas:

1. Execute `npm run dev`.
2. Com Python + Playwright instalados, execute `python tests/browser_settings_ui.py` (opcional: `CHROMIUM_PATH` e `MN_TEST_URL` local).
3. Homologue manualmente na mesa de testes antes da próxima etapa.

Não adicione dependências de interface apenas para reproduzir controles simples. Não remova regras legadas sem verificar todos os consumidores.
