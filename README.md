# MNEMOSYNE OS

Aplicação da mesa de RPG Mnemosyne. A interface usa React, TypeScript e Vite. O Supabase fornece autenticação, dados e atualizações em tempo real.

## 2.0.0-beta.3 em homologação

[Andamento](UPDATE-2.md) · [Resultados e limites dos testes](HOMOLOGACAO-2.md) · [Instalação e reversão](INSTALL-2.md) · [PR em rascunho](https://github.com/guizotavares/mnemosyne-os/pull/1)

A branch `feat/mnemosyne-2.0` usa as migrações 018 a 031 e as 20 migrações posteriores documentadas em [INSTALL-2.md](INSTALL-2.md). Instalações novas devem usar o `setup.sql` consolidado. O endereço público abaixo continua na versão anterior. Para testar, use uma base isolada com configuração local e identidades fictícias. O arquivo `public/config.js` do repositório aponta para a mesa publicada.

- Na beta 2, a seta ao lado de um recurso mostra sua última variação confirmada e o horário do servidor. A ficha preserva a seção e a ordem dos registros. Selecione uma perícia para preparar uma jogada e ajuste a combinação antes de confirmar.
- Abra **Sessão** para solicitar um teste coletivo ou administrar um episódio. Os resultados usam o motor oficial, os recibos e as versões de cada jogada.
- A preparação de cena salva rascunhos privados. O Diretor pode revelar módulos, adicionar elementos ao vivo e reutilizar modelos. O Netrunning tem modo de leitura e histórico de invasão paginado. O Diretor pode duplicar a configuração ou copiar a rede com o progresso atual. A segunda opção começa oculta e sem jogadores autorizados.
- **Ctrl ou ⌘ + K** abre comandos, preferências e manutenção. **D**, **H** e **R** abrem o rolador, o histórico e a última configuração elegível. **Ctrl ou ⌘ + Z** desfaz e **Shift** refaz com o mesmo atalho. Use **Ctrl ou ⌘ + S** no editor de cenas. A edição de texto mantém o desfazer do navegador.
- Em **Preferências**, use **Instalar Mnemosyne OS** quando o navegador oferecer a ação. O aplicativo instalado evita guardar respostas de conta no cache do serviço. A rolagem de emergência permanece local.

## Versão publicada 1.3.0

[Abrir a mesa](https://mnemosyne-os.pages.dev) · [Roteiro de revisão, testes e recuperação](HOMOLOGACAO-V4.md)

Esta versão usa as migrações até 017 e a função `mesa`. Após atualizar, recarregue as abas antigas antes de iniciar uma roleta.

## Atualização 1.3.0

Na preparação de cenas, o Diretor pode abrir um módulo pelo índice ou usar o atalho de adição no celular. A prévia continua separada da publicação. Os campos privados mantêm as mesmas regras de acesso.

O ícone de alto-falante do rolador ativa sons locais e guarda a preferência no navegador. O padrão é silencioso. Os efeitos de sucesso respeitam a configuração de movimento reduzido do aparelho. Não há alteração de banco nem de regras.

## Atualização 1.2.2

Os dados e a moeda giram até a confirmação da mesa. Se a conexão falhar, o rolador interrompe a animação e permite consultar a mesma jogada. Com movimento reduzido, ele exibe uma mensagem de espera. As abas e os atalhos voltaram a usar os ícones originais. O Vite gera endereços com hash de conteúdo para as seis faces de `src/dice`, evitando misturar versões no cache.

Esta versão atualiza apenas a interface. A migração 017 e a função da versão 1.2.1 continuam válidas.

## Atualização 1.2.1

Em uma mesa com a versão 1.2.0, confira os atributos dos companheiros e NPCs existentes antes de aplicar [017_ally_traits.sql](migrations/017_ally_traits.sql). A migração valida os valores de 2 a 9 nas novas gravações e preserva os registros existentes. Atualize a função `mesa` antes de publicar a interface para liberar o cabeçalho `x-region` nas rolagens. A mesa principal usa a região do banco. Outras instalações continuam com a seleção automática.

Os PNGs são compartilhados entre rolador, moeda, avisos e histórico. O resultado vem do servidor.

## Atualização 1.2.0

Em uma mesa com as migrações até 015, aplique [016_allies.sql](migrations/016_allies.sql) antes do build da interface. Instalações novas usam `setup.sql`. O motor de dados não mudou desde a 1.1.1.

- A ficha guarda contatos, companheiros e armas brancas em registros individuais. A remoção de proteção esvazia o registro de armadura.
- Uma perseguição pode usar velocidade manual ou o veículo da ficha selecionada. O vínculo acompanha o veículo dessa ficha. A velocidade atual começa com a inicial até a primeira alteração. Desvincular restaura a velocidade manual da perseguição.
- O Diretor pode adicionar um NPC ou um companheiro na cena ao vivo. A mudança também entra no rascunho sem publicar o restante. O Fôlego do NPC pertence à cena e o do companheiro pertence à ficha.
- Em uma base descartável, execute `tests/scene-api.mjs`, `tests/browser_allies.py` e `tests/browser_scenes.py` em sequência. Eles criam personagens e publicam cenas de teste.

## Desenvolvimento

Use Node.js 24 e npm. Na raiz do repositório, execute `npm ci`, depois `npm run dev`. Antes de enviar mudanças, rode `npm run check` para executar os testes de unidade, conferir os tipos e gerar o site em `dist/`.

O arquivo `public/config.js` contém somente a configuração pública que o navegador recebe. Por padrão ela aponta para a mesa publicada. Para trabalhar com dados de teste, use uma cópia local apontada para uma base descartável. Não envie credenciais administrativas, dados de jogadores, convites ou arquivos de backup para o GitHub.

## Organização

- `src/` contém as telas e os estilos.
- `supabase/functions/mesa/` contém o código da função e o motor de rolagens.
- `setup.sql` instala o banco do zero. As atualizações incrementais ficam em `migrations/`.
- `tests/` contém testes de unidade, API e navegador. Os testes que gravam dados devem usar apenas a mesa local descartável.

## Publicação

O site da mesa é [mnemosyne-os.pages.dev](https://mnemosyne-os.pages.dev/). A branch de produção é `main`. O fluxo de publicação valida o código e envia somente `dist/` ao projeto existente. Pull requests executam as verificações sem publicar. O banco e a função do Supabase têm implantação separada. Aplique alterações compatíveis do servidor antes da interface que depende delas.

O fluxo precisa do segredo de repositório `CLOUDFLARE_API_TOKEN`, com permissão de edição de Cloudflare Pages na conta da mesa. Mantenha o token exclusivamente nos segredos do GitHub Actions. Depois de configurar o segredo, o fluxo também pode ser executado em **Actions → Pages → Run workflow**.

Se uma publicação precisar ser revertida, restaure a última versão funcional no painel do Cloudflare Pages e reverta a alteração correspondente na branch principal antes do próximo envio.
