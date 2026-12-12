import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXAMPLES } from "../../src/lib/examples";
import { expect, fakeDesktop, test } from "./app";

test.describe("files", () => {
  test.beforeEach(async ({ app, page }) => {
    await fakeDesktop(page);
    await app.start();
  });

  for (const e of EXAMPLES)
    test(`${e.title} survives .jff and .automata`, async ({ app, page }) => {
      await app.example(e.title);
      const labels = (await app.labels()).sort();
      const names = await app.names();
      await app.menu("Arquivo", "Exportar como .jff");
      await app.menu("Arquivo", "Salvar como");
      await expect.poll(async () => (await app.desktop()).saved.length).toBe(2);
      for (const f of (await app.desktop()).saved) {
        await page.evaluate((o) => Object.assign(window, { __open: o }), { name: f.defaultName!, content: f.content });
        const open = await page.locator("header .group").count();
        await app.menu("Arquivo", "Abrir");
        await expect(page.locator("header .group")).toHaveCount(open + 1);
        expect((await app.labels()).sort()).toEqual(labels);
        expect(await app.names()).toEqual(names);
      }
    });

  test("saving again goes to the same file", async ({ app }) => {
    await app.example("AFD — termina");
    await app.menu("Arquivo", "Salvar");
    await app.menu("Arquivo", "Salvar");
    await expect.poll(async () => (await app.desktop()).saved.map((s) => s.filePath)).toEqual([undefined, "/tmp/AFD — termina em “ab”.automata"]);
  });

  for (const [kind, magic] of [["PNG", "89504e47"], ["JPG", "ffd8ff"], ["GIF", "47494638"], ["BMP", "424d"]])
    test(`image as ${kind}`, async ({ app, page }) => {
      await app.example("MT — aⁿbⁿcⁿ");
      await app.menu("Arquivo", "Salvar imagem como", kind);
      await expect.poll(async () => (await app.desktop()).saved.length).toBe(1);
      const { content, encoding } = (await app.desktop()).saved[0];
      const bytes = Buffer.from(content, "base64");
      expect([encoding, bytes.toString("hex").startsWith(magic)]).toEqual(["base64", true]);
      // It opens, at a plausible size, and isn't blank
      const size = await page.evaluate(async ([src]) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        const c = document.createElement("canvas");
        [c.width, c.height] = [i.width, i.height];
        const g = c.getContext("2d")!;
        g.drawImage(i, 0, 0);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        return { w: i.width, colours: new Set(Array.from({ length: px.length / 4 }, (_, k) => px[k * 4] * 65536 + px[k * 4 + 1] * 256 + px[k * 4 + 2])).size };
      }, [`data:image/${kind.toLowerCase()};base64,${content}`]);
      expect(size.w).toBeGreaterThan(300);
      expect(size.colours).toBeGreaterThan(2);
    });

  test("a broken file is reported", async ({ app, page }) => {
    for (const [name, content] of [["x.jff", "<structure><type>mealy</type></structure>"], ["x.automata", "{"], ["x.jff", "<a"]]) {
      await page.evaluate((o) => Object.assign(window, { __open: o }), { name, content });
      await app.menu("Arquivo", "Abrir");
      await expect(page.getByText("Erro ao abrir")).toBeVisible();
    }
  });

  test("a file from JFLAP itself", async ({ app, page }) => {
    await page.evaluate((o) => Object.assign(window, { __open: o }), { name: "jflap.jff", content: readFileSync(join(__dirname, "jflap.jff"), "utf8") });
    await app.menu("Arquivo", "Abrir");
    await expect(app.states()).toHaveCount(3);
    expect((await app.labels()).sort()).toEqual(["a", "b", "ε"]);
    await expect(app.canvas()).toContainText("uma nota");
  });
});

test.describe("menus", () => {
  test("on Windows and Linux, in a hamburger", async ({ app, page }) => {
    await fakeDesktop(page, { platform: "win32" });
    await app.start();
    await expect(app.button("Menu")).toBeVisible();
    expect((await app.desktop()).menus).toEqual([]);
  });

  test("on macOS, in the menu bar", async ({ app, page }) => {
    await fakeDesktop(page, { platform: "darwin" });
    await app.start();
    await app.example("AFN-ε — contém");
    await expect(app.button("Menu")).toHaveCount(0);
    await expect.poll(async () => (await app.desktop()).menus.length).toBe(7);
    const menus = async () => (await app.desktop()).menus;
    expect((await menus()).map((m) => m.label)).toEqual(["Arquivo", "Editar", "Entrada", "Testar", "Visualizar", "Converter", "Ajuda"]);
    // Choosing there works here
    const dfa = (await menus())[5].submenu.find((i) => i.label === "AFN → AFD")!;
    await page.evaluate((id) => (window as unknown as { __menu: (c: string) => void }).__menu(`item:${id}`), dfa.id);
    await expect(page.locator("header .group")).toHaveCount(2);
  });
});

test.describe("JFLAP windows", () => {
  const automaton = EXAMPLES[0].make();
  const doc = { id: "d", title: "untitled1", automaton, past: [], future: [], dirty: false, sim: null, batch: "", fitNonce: 0 };

  test("a document has its own window, and says when it is closed", async ({ app, page }) => {
    await fakeDesktop(page, { jflap: true, docs: [doc] });
    await app.start();
    await expect(page.getByText("JFLAP : <untitled1>")).toBeVisible();
    await expect(app.states()).toHaveCount(3);
    await app.jmenu("File", "New...");
    expect((await app.desktop()).opened).toEqual([null]);
    await page.getByRole("button", { name: "Minimize" }).click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    expect((await app.desktop()).controls).toEqual(["minimize", "close"]);
  });

  test("closing what wasn't saved asks first, and Save writes .jff", async ({ app, page }) => {
    await fakeDesktop(page, { jflap: true, docs: [doc] });
    await app.start();
    // The editor answers to keys once it is there
    await expect(app.states()).toHaveCount(3);
    await page.keyboard.press("s");
    await app.click(await app.at(100, 60));
    await expect(app.states()).toHaveCount(4);
    await expect.poll(async () => (await app.desktop()).session.length).toBe(1);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("before closing?");
    await page.getByRole("dialog").getByRole("button", { name: "Yes" }).click();
    await expect.poll(async () => (await app.desktop()).controls).toEqual(["close"]);
    expect((await app.desktop()).saved[0].content).toContain("<type>fa</type>");
  });

  test("the start window opens others", async ({ app, page }) => {
    await fakeDesktop(page, { jflap: true });
    await app.start();
    await app.button("Pushdown Automaton").click();
    await app.button("Regular Expression").click();
    const { opened } = await app.desktop();
    expect(opened.map((d) => d?.regex)).toEqual([undefined, ""]);
    await app.jmenu("Preferences", "Return to Automata Studio");
    expect((await app.desktop()).jflap).toEqual([false]);
  });

  test("documents from JFLAP windows reach the modern one", async ({ app, page }) => {
    await fakeDesktop(page, { docs: [doc, { ...doc, id: "e", title: "re", regex: "a*" }] });
    await app.start();
    await expect(page.locator("header .group")).toHaveCount(1);
    await expect(app.states()).toHaveCount(3);
  });
});

test.describe("the window's own bar", () => {
  for (const platform of ["win32", "linux"])
    test(`on ${platform}, the app draws the window's buttons`, async ({ app, page }) => {
      await fakeDesktop(page, { platform });
      await app.start();
      for (const name of ["Minimizar", "Maximizar", "Fechar"]) await page.getByRole("button", { name, exact: true }).click();
      expect((await app.desktop()).controls).toEqual(["minimize", "maximize", "close"]);
    });

  test("on macOS, the system does", async ({ app, page }) => {
    await fakeDesktop(page, { platform: "darwin" });
    await app.start();
    await expect(page.getByRole("button", { name: "Minimizar" })).toHaveCount(0);
  });

  test("in a browser, there is no window to control", async ({ app, page }) => {
    await app.start();
    await expect(page.getByRole("button", { name: "Minimizar" })).toHaveCount(0);
  });
});

test.describe("updates", () => {
  /** Pretends to be the Tauri app, with a new version out */
  const fakeTauri = (page: import("@playwright/test").Page, found: string | null) =>
    page.addInitScript((v) => {
      const calls: string[] = [];
      Object.assign(window, {
        __calls: calls,
        __TAURI_INTERNALS__: {
          metadata: { currentWindow: { label: "w1" }, currentWebview: { label: "w1" } },
          transformCallback: () => Math.random(),
          invoke: async (cmd: string) => {
            calls.push(cmd);
            return ({ session_take: { jflap: false, docs: [] }, theme_set: false, update_check: v } as Record<string, unknown>)[cmd] ?? null;
          },
        },
      });
    }, found);
  const calls = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { __calls: string[] }).__calls);

  test("a new version is offered, and installed when asked", async ({ app, page }) => {
    await page.clock.install();
    await fakeTauri(page, "9.9.9");
    await app.start();
    await expect(page.getByRole("heading", { name: "Automata Studio" })).toBeVisible();
    await page.clock.runFor(5000);
    const notice = page.getByRole("status").filter({ hasText: "Versão 9.9.9 disponível" });
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Atualizar e reiniciar" }).click();
    await expect.poll(() => calls(page)).toContain("update_install");
  });

  test("what isn't saved is asked about first", async ({ app, page }) => {
    await page.clock.install();
    await fakeTauri(page, "9.9.9");
    await app.start();
    await app.example("Autômato Finito");
    await app.draw(150);
    await page.clock.runFor(5000);
    await page.getByRole("button", { name: "Atualizar e reiniciar" }).click();
    await expect(page.getByRole("dialog")).toContainText("não salvo");
    await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
    expect(await calls(page)).not.toContain("update_install");
  });

  test("nothing is said when there is nothing new", async ({ app, page }) => {
    await page.clock.install();
    await fakeTauri(page, null);
    await app.start();
    await expect(page.getByRole("heading", { name: "Automata Studio" })).toBeVisible();
    await page.clock.runFor(5000);
    await expect.poll(() => calls(page)).toContain("update_check");
    await expect(page.getByText("disponível")).toHaveCount(0);
  });
});
