# Automata Studio

Editor e simulador de autômatos para desktop (Tauri + Next.js), inspirado no JFLAP.

## Recursos

- **Autômatos finitos** (AFD, AFN, AFN-ε): simulação, AFN → AFD (subconjuntos), minimização,
  completar com estado armadilha, complemento, AF → ER (eliminação de estados), ER → AFN (Glushkov)
- **Autômatos de pilha** não determinísticos, aceitação por estado final ou pilha vazia
- **Da linguagem ao autômato**: escreva `{aⁿbⁿ | n ≥ 0}`, `{wwᴿ | w ∈ {a,b}*}` ou "termina com ab e tem número par de a's"
  e o app gera um AFD, um AP ou uma MT, conferindo o resultado com centenas de palavras
- **Máquinas de Turing** de uma fita (L/R/S), com saída da fita
- **Redução MPCP → PCP** (Hopcroft–Motwani–Ullman): visualização em dominós, conversão em 3 etapas com destaque de `*` e `$`, busca em largura limitada, reprodução passo a passo e guia de estudo
- Simulação passo a passo (todas as configurações, pilha e fita visíveis), execução rápida com
  caminho de aceitação, e execução em lote
- Definição formal e tabela δ, detecção de não determinismo e estados inalcançáveis
- Abrir/exportar arquivos `.jff` do JFLAP, salvar `.automata`, exportar SVG
- Abas, desfazer/refazer
- Aparência: Sistema (segue o SO ao vivo), Claro ou Escuro, 7 temas de cor e o tema JFLAP, que copia o visual clássico do JFLAP (inclusive o desenho do canvas); também no menu Visualizar → Aparência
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

Para estudar a redução **MPCP → PCP**, clique em **Redução MPCP → PCP** (ou em um dos exemplos A–D) na tela inicial. Como o PCP é indecidível, o solucionador usa busca em largura limitada: não encontrar solução até o limite não prova que ela não existe.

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
