# Automata Studio

Editor e simulador de autômatos para desktop (Tauri + Next.js), inspirado no JFLAP.

## Recursos

- **Autômatos finitos** (AFD, AFN, AFN-ε): simulação, AFN → AFD (subconjuntos), minimização,
  completar com estado armadilha, complemento, AF → ER (eliminação de estados), ER → AFN (Glushkov)
- **Autômatos de pilha** não determinísticos, aceitação por estado final ou pilha vazia
- **Da linguagem ao autômato**: escreva `{aⁿbⁿ | n ≥ 0}`, `{wwᴿ | w ∈ {a,b}*}` ou "termina com ab e tem número par de a's"
  e o app gera um AFD, um AP ou uma MT, conferindo o resultado com centenas de palavras
- **Máquinas de Turing** de uma fita (L/R/S), com saída da fita
- **Redução MPCP → PCP** (Hopcroft–Motwani–Ullman): visualização em dominós, conversão em 3 etapas com destaque de `*` e `$`, busca em largura limitada e reprodução passo a passo
- Simulação passo a passo (todas as configurações, pilha e fita visíveis), execução rápida com
  caminho de aceitação, e execução em lote
- Definição formal e tabela δ, detecção de não determinismo e estados inalcançáveis
- Abrir/exportar arquivos `.jff` do JFLAP, salvar `.automata`, exportar SVG
- Abas, desfazer/refazer
- Aparência: Sistema (segue o SO ao vivo), Claro ou Escuro, 7 temas de cor e o tema JFLAP, que copia o visual clássico do JFLAP (inclusive o desenho do canvas); também no menu Visualizar → Aparência
- Temas próprios em `.json`: importe, exporte o tema atual como ponto de partida, ou remova (veja [Temas](#temas))
- Modo JFLAP (com o tema JFLAP ativo): troca a interface inteira pela do JFLAP 7.1, em janelas próprias
- Tela inicial com a hierarquia de Chomsky em diagrama de Venn: cada card mostra a classe de linguagens que a máquina reconhece

## Uso

```bash
npm install
npm run dev       # Next dev server + Electron com hot reload
npm start         # build estático + Electron
npm run dist      # gera instalador com electron-builder
npm run dev:web   # apenas no navegador (http://localhost:3123)
```

A redução **MPCP → PCP** fica em **Converter → Redução MPCP → PCP**, com uma instância vazia e os exemplos A–D. Como o PCP é indecidível, o solucionador usa busca em largura limitada: não encontrar solução até o limite não prova que ela não existe.

## Temas

Em **Aparência** (ou **Visualizar → Tema de cor**), *Importar .json* adiciona um tema e *Exportar atual* salva o tema
na tela como `.json`, com todas as cores, para servir de modelo. Os temas importados ficam guardados no app até serem removidos.

```json
{
  "name": "Solarizado",
  "light": { "accent": "#268bd2", "bg": "#fdf6e3", "canvas": "#fdf6e3", "text": "#586e75" },
  "dark": { "accent": "#2aa198", "bg": "#002b36", "canvas": "#002b36", "text": "#93a1a1" }
}
```

- `name` é obrigatório. Importar outro tema com o mesmo nome substitui o anterior.
- `light` e `dark` são opcionais, mas é preciso pelo menos um. Com um só, o tema fica sempre naquele modo.
- Cada modo só muda as cores que lista; as outras ficam como no tema padrão. As cores possíveis são:
  `bg`, `panel`, `panel-2`, `elev`, `border`, `border-strong`, `text`, `muted`, `faint`,
  `accent`, `accent-fg`, `accent-soft`, `ok`, `ok-soft`, `bad`, `bad-soft`, `warn`, `warn-soft`,
  `canvas`, `grid`, `state-fill`, `state-stroke`, `edge`, `edge-label`, `active-fill`.
- Valores em CSS: `#rgb`, `#rrggbb`, nomes (`white`), `rgb()`, `hsl()`, `oklch()`, `color-mix()`, `var(--accent)`…

## Desktop

O app que sai nos releases usa o [Tauri](https://tauri.app), que aproveita o navegador do sistema e por isso gasta
menos memória. Para compilar, precisa do [Rust](https://rustup.rs). O Electron (comandos acima) continua funcionando.

```bash
npm run tauri:dev     # com hot reload
npm run tauri:build   # gera o app em src-tauri/target/release/bundle
```

A interface é a mesma nos dois: `src-tauri/` faz o papel de `electron/`, e `src/lib/tauri.ts` faz a ponte.

## Testes

```bash
npm test              # tudo: tipos, lógica e interface
npm run test:unit     # só a lógica (precisa do Bun)
npm run test:e2e      # só a interface (antes: npx playwright install chromium webkit)
```

Um release só sai se todos passarem, e se o app abrir e funcionar no Windows, no Linux e no macOS.

## Atalhos do editor

| Tecla | Ação |
|---|---|
| V / S / T / D | Selecionar · Estado · Transição · Apagar |
| Duplo clique | Criar estado (vazio) · renomear estado · editar transição |
| Clique direito | Inicial, final, rótulo, excluir |
| Espaço + arrastar / rolar | Mover a vista |
| ⌘ + rolar / pinça | Zoom |
| ⌘Z / ⇧⌘Z | Desfazer / refazer |

Em transições, campo vazio significa ε (ou □ na Máquina de Turing). `λ`, `ε` e `!` também são aceitos.
