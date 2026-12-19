# Interface do Mnemosyne OS

A migração visual é incremental. Os estilos antigos permanecem ativos até a migração de cada consumidor; não altere seletores globais para corrigir um único componente.

- `src/styles/tokens.css`: cores, tipografia, espaçamento, tamanhos e movimento.
- `src/styles/components.css`: classes explícitas dos componentes reutilizáveis.
- `src/ui/`: componentes React de apresentação. Estado, persistência e ações continuam nos módulos que os consomem.
- CSS específico de cada área: layout e particularidades do jogo, não redefinição de controles compartilhados.

Configurações (inclusive seu portal), Cenas e Ficha são consumidores do sistema. O mapa, nós e lógica do React Flow não foram migrados. Use `Button`, `Accordion` e `Select` ao migrar a próxima área. Prefira variantes existentes a sobrescritas contextuais; mantenha rótulos acessíveis e foco visível. Cores mecânicas e dimensões dos nós NET ficam fora desta etapa.

## Coloração operacional

- Superfícies neutras grafite; violeta para ação, seleção e foco. Semântica de interface, categorias de cena e recursos de jogo são papéis independentes.
- Valores, segmentos ativos e bordas superiores retêm a cor mecânica; títulos dos recursos e trilhas vazias são neutros. A paleta personalizável não é regravada; textos sobre cores livres usam mistura de contraste, enquanto bordas e amostras conservam a cor escolhida.
- `tests/theme.test.ts` verifica os pares de contraste da paleta (inclusive seleção, foco e o pior caso de cor personalizada), e a presença dos indicadores das abas NET. Não substitui a inspeção visual em navegador.

## Verificação

`npm run check` executa testes, TypeScript e build. O teste visual isolado não usa banco, configuração de produção ou contas:

1. Execute `npm run dev`.
2. Com Python + Playwright instalados, execute `python tests/browser_settings_ui.py` (opcional: `CHROMIUM_PATH` e `MN_TEST_URL` local).
3. Execute também `python tests/browser_scenes_ui.py` para os módulos de Cenas e a abertura da arquitetura NET, usando as mesmas opções.
4. Execute `python tests/browser_sheet_ui.py` para os quatro painéis da ficha, controles de recursos, edição e consulta somente leitura. A fixture mantém dados fictícios exclusivamente em memória.
5. Homologue manualmente na mesa de testes antes da próxima etapa.

Não adicione dependências de interface apenas para reproduzir controles simples. Não remova regras legadas sem verificar todos os consumidores.

### Cartões operacionais de cena

- Contadores: 16 cores harmonizadas (mais seletor livre) como acento de todo o cartão; o valor existente de `color` permanece a fonte de verdade, inclusive na projeção.
- Inimigos: Defesa/Ataque em pares, Fôlego segmentado, vantagens compactas em lista editável e ações especiais em campo próprio. O texto legado `ability` permanece intacto e é apresentado como ações especiais; `abilities` preserva os objetos nome/efeito. A permissão de visibilidade continua compartilhada entre vantagens e ações especiais.
- Quickhacking: uma superfície por cena, com linhas independentes por alvo. A expansão do editor, a duplicação, a visibilidade, o estado e o armazenamento continuam vinculados ao ID original de cada alvo (sem migração). A projeção não agrupa nem expõe dados que o servidor omite.
- As cores de categorias são padrões visuais. A personalização persistente de outras categorias, ícones personalizados por vantagem e caixas de adrenalina aguardam extensão explícita da projeção e/ou modelo de dados.

### Ficha do mercenário

- Preservar contorno angular dos painéis, títulos Chakra Petch com marcador lateral, cores mecânicas, barras segmentadas, tambor da roleta e mapa corporal.
- Usar tokens compartilhados nas superfícies internas, bordas, espaçamento, foco e controles de ação. Os refinamentos específicos são delimitados por `.sheet`, evitando modificar os medidores compartilhados por Cenas e Equipe.
- Valores de recursos ganham destaque tipográfico; EGO reúne quantidade e estado do episódio. Cartões de vantagens/experiências preservam suas cores; armas, equipamentos, implantes e aliados seguem a mesma hierarquia de ícone, nome, edição e descrição.
- Nenhuma alteração de persistência, permissões, regras de jogo ou esquema de dados.
