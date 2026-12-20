# Mnemosyne — Anatomia HUD

Asset vetorial original para VTT. Anatomia frontal estilizada, não destinada a uso médico.

## Integração
- Todos os SVGs têm dimensões intrínsecas idênticas: **560 × 1000**, e `viewBox="0 0 560 1000"`.
- Fundo transparente. Nenhum texto, imagem incorporada, filtro raster ou fonte externa.
- `categorias/`: 10 corpos inteiros intercambiáveis. Basta alterar o `src` da mesma imagem ao selecionar uma categoria.
- `sistemas/`: 6 corpos inteiros com destaque para cada sistema (muscular, esquelético, órgãos, circulatório, nervoso e pele).
- `camadas/`: silhueta e sobreposições anatômicas independentes com o mesmo enquadramento. Empilhe com posicionamento absoluto, largura/altura iguais e `object-fit: contain`. A camada vascular inclui o coração, e a neural inclui o cérebro; evite duplicá-los ao compor com a camada de órgãos.
- `Mnemosyne-corpo-mestre.svg`: arquivo editável por grupos/camadas nomeados. Por padrão, mostra base + sistema muscular; as demais camadas ficam ocultas. Abra no Inkscape ou altere `style="display:none"` dos grupos desejados para visualizá-los. O grupo circulatório contém somente os vasos no mestre, para evitar duplicar o coração ao ativar órgãos.
- `manifest.json`: correspondência entre categorias, caminhos, cores, dimensões e pontos de ancoragem sugeridos em coordenadas SVG. Para coordenadas relativas, divida x por 560 e y por 1000.

## Exemplo (troca de categoria)
```html
<img id="anatomia" src="categorias/cerebro.svg" width="560" height="1000" alt="Anatomia HUD">
<script>
  const selecionarCategoria = (slug) => {
    document.querySelector('#anatomia').src = `categorias/${slug}.svg`;
  };
</script>
```

## Composição visual
As variantes de braços, mãos e pernas destacam músculos e articulações; Corpo revela órgãos torácicos e abdominais; Pele mostra a malha superficial; Esqueleto revela ossos. Cada arquivo é um SVG vetorial independente, com a mesma silhueta e paleta Mnemosyne. Use preferencialmente sobre fundos escuros.
