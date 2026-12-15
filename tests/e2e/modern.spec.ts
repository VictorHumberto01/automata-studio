import { readFileSync } from "node:fs";
import { THEME_VARS, parseTheme } from "../../src/lib/theme";
import { EXAMPLES } from "../../src/lib/examples";
import { expect, test } from "./app";

test.beforeEach(({ app }) => app.start());

test.describe("examples", () => {
  for (const e of EXAMPLES)
    test(e.title, async ({ app, page }) => {
      await app.example(e.title);
      const a = e.make();
      await expect(app.states()).toHaveCount(a.states.length);
      expect((await app.labels()).length).toBe(a.transitions.length);
      // Its own inputs, all of them
      await app.button("Lote").click();
      await app.button("Executar todas").click();
      await expect(page.locator("aside tbody tr")).toHaveCount(e.tests.length);
      await expect(page.locator("aside tbody")).toContainText("ACEITA");
    });
});

test("draw an automaton by hand and run it", async ({ app, page }) => {
  await app.example("Autômato Finito");
  await app.draw(150, 350, 550);
  expect(await app.names()).toEqual(["q0", "q1", "q2"]);
  for (const [i, j, symbol] of [[0, 1, "a"], [1, 2, "b"], [2, 2, "a"]] as const) {
    await app.link(i, j);
    await page.keyboard.type(symbol);
    await page.keyboard.press("Enter");
  }
  expect((await app.labels()).sort()).toEqual(["a", "a", "b"]);
  await page.keyboard.press("v");
  await app.click(await app.state(2), "right");
  await page.getByText("Estado final").click();

  const input = page.getByPlaceholder("cadeia de entrada");
  for (const [s, verdict] of [["abaa", "Entrada aceita"], ["a", "Entrada rejeitada"]] as const) {
    await input.fill(s);
    await app.button("Executar").click();
    await expect(page.getByText(verdict)).toBeVisible();
  }
});

test("the last run stays when the input is cleared", async ({ app, page }) => {
  await app.example("MT — incremento");
  const input = page.getByPlaceholder("conteúdo inicial da fita");
  await input.fill("1011");
  await app.button("Executar").click();
  const output = page.getByText("1100", { exact: true }).first();
  await expect(output).toBeVisible();
  await input.fill("");
  await expect(output).toBeVisible();
  await expect(page.getByText("“1011”")).toBeVisible();
});

test("B is a symbol like any other on the tape", async ({ app, page }) => {
  await app.example("Máquina de Turing");
  await app.draw(200, 450);
  await app.link(0, 1);
  await page.keyboard.type("B");
  await page.keyboard.press("Tab");
  await page.keyboard.type("1");
  await page.getByRole("button", { name: "S", exact: true }).click();
  await page.keyboard.press("Enter");
  expect(await app.labels()).toEqual(["B → 1, S"]);
});

test("renaming every state doesn't bring q0 back", async ({ app, page }) => {
  await app.example("Autômato Finito");
  await app.draw(150, 350, 550);
  await page.keyboard.press("v");
  for (let i = 0; i < 3; i++) {
    const p = await app.state(i);
    await page.mouse.dblclick(p.x, p.y);
    await page.keyboard.type("ABC"[i]);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("s");
  await app.click(await app.at(350, 450));
  expect(await app.names()).toEqual(["A", "B", "C", "q3"]);
});

test("a transition that is cancelled isn't created", async ({ app, page }) => {
  await app.example("Autômato Finito");
  await app.draw(150, 350);
  await app.link(0, 1);
  await page.keyboard.press("Escape");
  expect(await app.labels()).toEqual([]);
});

test("move, select, delete, undo and redo", async ({ app, page }) => {
  await app.example("Autômato Finito");
  await app.draw(150, 350, 550);
  await page.keyboard.press("v");
  const before = await app.state(0);
  await app.drag(before, { x: before.x, y: before.y + 100 });
  expect((await app.state(0)).y - before.y).toBeCloseTo(100, -1);
  await app.drag(await app.at(250, 150), await app.at(650, 320));
  await page.keyboard.press("Delete");
  await expect(app.states()).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(app.states()).toHaveCount(3);
  await page.keyboard.press("ControlOrMeta+z");
  expect((await app.state(0)).y).toBeCloseTo(before.y, -1);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  expect((await app.state(0)).y - before.y).toBeCloseTo(100, -1);
  await page.keyboard.press("d");
  await app.click(await app.state(1));
  await expect(app.states()).toHaveCount(2);
});

test("undo in a text field is the field's own", async ({ app, page }) => {
  await app.example("AFD — termina");
  const n = await app.states().count();
  await app.page.keyboard.press("s");
  await app.click(await app.at(60, 60));
  await page.getByPlaceholder("cadeia de entrada").pressSequentially("abc");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(app.states()).toHaveCount(n + 1);
});

test("zoom", async ({ app, page }) => {
  await app.example("AFD — termina");
  const zoom = page.getByTitle("Ajustar à tela", { exact: true });
  // Once it has been fitted to the screen
  await expect(zoom).not.toHaveText("100%");
  const before = await zoom.textContent();
  await page.getByRole("button", { name: "+", exact: true }).click();
  await expect(zoom).not.toHaveText(before!);
  await zoom.click();
  await expect(zoom).toHaveText(before!);
});

test("closing asks about what wasn't saved", async ({ app, page }) => {
  await app.example("Autômato Finito");
  await app.draw(150);
  await app.menu("Arquivo", "Fechar aba");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(app.states()).toHaveCount(1);
  await app.menu("Arquivo", "Fechar aba");
  await page.getByRole("dialog").getByRole("button", { name: "Fechar", exact: true }).last().click();
  await expect(page.getByRole("heading", { name: "Automata Studio" })).toBeVisible();
});

test.describe("menus", () => {
  test.beforeEach(({ app }) => app.example("AFN-ε — contém"));

  test("NFA → DFA → minimal → complement, each in its own tab", async ({ app }) => {
    await app.menu("Converter", "AFN → AFD");
    await app.menu("Converter", "Minimizar AFD");
    await expect(app.states()).toHaveCount(4);
    await app.menu("Converter", "Complemento");
    await expect(app.page.locator("header nav")).toContainText("complemento");
  });
  test("expression and grammar", async ({ app, page }) => {
    await app.menu("Converter", "Converter para expressão regular");
    await expect(page.getByRole("dialog").locator("pre")).toContainText("aba");
    await page.keyboard.press("Escape");
    await app.menu("Converter", "Converter para gramática");
    await expect(page.getByRole("dialog").locator("pre")).toContainText("S → aA");
  });
  test("equivalence and combination with another tab", async ({ app, page }) => {
    await app.menu("Converter", "AFN → AFD");
    await app.menu("Testar", "Comparar equivalência");
    await page.getByRole("dialog").getByRole("button", { name: "contém" }).click();
    await expect(page.getByText("são equivalentes")).toBeVisible();
    const n = await app.states().count();
    await app.menu("Converter", "Combinar");
    await page.getByRole("dialog").getByRole("button", { name: "contém" }).click();
    await expect(app.states()).toHaveCount(n + 5);
  });
  for (const l of ["Círculo", "Forças", "Aleatório", "Espiral", "Árvore por grau", "Árvore hierárquica", "Dois círculos"])
    test(`layout: ${l}`, async ({ app }) => {
      const before = await app.state(1);
      await app.menu("Visualizar", "Aplicar layout", l);
      await expect.poll(async () => JSON.stringify(await app.state(1))).not.toBe(JSON.stringify(before));
      await app.page.keyboard.press("ControlOrMeta+z");
    });
  test("highlights", async ({ app, page }) => {
    await app.menu("Testar", "Destacar não-determinismo");
    await expect(app.canvas().locator("[stroke-dasharray='4 3']")).toHaveCount(2);
    await app.menu("Testar", "Destacar transições");
    await app.menu("Ajuda", "Sobre");
    await expect(page.getByRole("dialog")).toContainText("GPL-2.0");
  });
});

test("an expression becomes an automaton", async ({ app, page }) => {
  await app.example("Expressão Regular");
  await page.getByPlaceholder("(a+b)*abb").fill("(a+b)*abb");
  await page.keyboard.press("Enter");
  await expect(app.states()).toHaveCount(6);
});

test.describe("themes", () => {
  test("only JFLAP's changes the shapes, and it is always light", async ({ app, page }) => {
    await app.example("AFD — termina");
    await app.menu("Visualizar", "Aparência", "Escuro");
    await expect(page.locator("html")).toHaveClass(/dark/);
    const radius = () => app.states().first().locator("circle").last().getAttribute("r");
    for (const t of ["Oceano", "Ciano", "Floresta", "Âmbar", "Rosa", "Grafite", "Violeta"]) {
      await app.menu("Visualizar", "Tema de cor", t);
      expect([t, await radius()]).toEqual([t, "24"]);
    }
    await app.menu("Visualizar", "Tema de cor", "JFLAP");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    expect(await radius()).toBe("20");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "jflap");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await app.menu("Visualizar", "Tema de cor", "Violeta");
    await expect(page.locator("html")).toHaveClass(/dark/);
  });

  test("a theme comes from a .json file, and stays until removed", async ({ app, page }) => {
    await app.example("AFD — termina");
    await app.menu("Visualizar", "Aparência", "Claro");
    const html = page.locator("html");
    const canvas = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim());
    const theme = { name: "Noite Azul", dark: { accent: "#ff8800", canvas: "#001122" } };
    const chooser = page.waitForEvent("filechooser");
    await app.menu("Visualizar", "Tema de cor", "Importar tema");
    await (await chooser).setFiles({ name: "noite.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(theme)) });
    await expect(page.getByText("Tema importado: Noite Azul")).toBeVisible();
    // It only has a dark variant, whatever the mode says
    await expect(html).toHaveAttribute("data-accent", "custom-noite-azul");
    await expect(html).toHaveClass(/dark/);
    await expect.poll(canvas).toBe("#001122");

    await page.reload();
    await expect(html).toHaveAttribute("data-accent", "custom-noite-azul");
    await expect(html).toHaveClass(/dark/);
    await expect.poll(canvas).toBe("#001122");

    await app.menu("Visualizar", "Tema de cor", "Remover tema Noite Azul");
    await page.getByRole("dialog").getByRole("button", { name: "Remover" }).click();
    await expect(html).toHaveAttribute("data-accent", "violet");
    await expect(html).not.toHaveClass(/dark/);
    await page.reload();
    await expect(html).toHaveAttribute("data-accent", "violet");
  });

  test("a file that is not a theme is refused", async ({ app, page }) => {
    await app.example("AFD — termina");
    const chooser = page.waitForEvent("filechooser");
    await app.menu("Visualizar", "Tema de cor", "Importar tema");
    await (await chooser).setFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"name":"X","light":{"bg":"red;}"}}') });
    await expect(page.getByText('Tema inválido: "light.bg" não é uma cor válida')).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-accent", "violet");
  });

  test("the theme on screen is exported as a file that imports back", async ({ app, page }) => {
    await app.example("AFD — termina");
    for (const [theme, modes] of [["Violeta", ["light", "dark"]], ["JFLAP", ["light"]]] as const) {
      await app.menu("Visualizar", "Tema de cor", theme);
      const download = page.waitForEvent("download");
      await app.menu("Visualizar", "Tema de cor", "Exportar tema atual");
      const d = await download;
      const file = JSON.parse(readFileSync(await d.path(), "utf8"));
      expect([d.suggestedFilename(), Object.keys(file)]).toEqual([`${theme.toLowerCase()}-personalizado.json`, ["name", ...modes]]);
      const t = parseTheme(file);
      expect(Object.keys(t.vars!.light!).length).toBe(THEME_VARS.length);
      // The mode that is not on screen too
      if (theme === "Violeta") expect([file.light.bg, file.light.accent, file.dark.bg, file.dark.accent]).toEqual(["#f6f6f8", "#5b4cf0", "#0a0b0f", "#8b7dff"]);
    }
  });
});
