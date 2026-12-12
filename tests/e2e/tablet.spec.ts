import { expect, fakeDesktop, test } from "./app";

test.describe("on a tablet held upright", () => {
  test.use({ viewport: { width: 800, height: 1280 }, hasTouch: true });

  test("the side panel is a drawer", async ({ app, page }) => {
    await app.start();
    await app.example("AFD — termina");
    await expect(page.locator("aside")).toBeHidden();
    await page.getByRole("button", { name: "Simular", exact: true }).click();
    await expect(page.locator("aside")).toBeVisible();
    await page.getByPlaceholder("cadeia de entrada").fill("aab");
    await app.button("Executar").click();
    await expect(page.getByText("Entrada aceita")).toBeVisible();
    await page.getByRole("button", { name: "Fechar painel" }).click();
    await expect(page.locator("aside")).toBeHidden();
    // The canvas has the room
    expect((await app.canvas().boundingBox())!.width).toBeGreaterThan(700);
  });
});

test.describe("on a tablet held sideways", () => {
  test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true });

  test("canvas and side panel side by side, and targets a finger can hit", async ({ app, page }) => {
    await app.start();
    await app.example("AFD — termina");
    await expect(page.locator("aside")).toBeVisible();
    for (const tool of ["Selecionar e mover", "Criar estado"]) {
      const box = (await page.getByRole("button", { name: tool }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe("in the Android app", () => {
  test.beforeEach(async ({ app, page }) => {
    await fakeDesktop(page, { platform: "android" });
    await app.start();
  });

  test("JFLAP mode draws its windows inside the app's single one", async ({ app, page }) => {
    await app.menu("Visualizar", "Tema de cor", "JFLAP");
    await app.menu("Visualizar", "Entrar no modo JFLAP");
    await expect(page.getByText("JFLAP 7.1")).toBeVisible();
    await app.button("Finite Automaton").click();
    await expect(page.getByText("JFLAP : <untitled1>")).toBeVisible();
    await app.draw(150, 350);
    await app.jmenu("File", "New...");
    // The start window lists what is open, to go back to it
    await page.getByRole("button", { name: "JFLAP : <untitled1>" }).click();
    await expect(app.states()).toHaveCount(2);
    // and it is still JFLAP mode when the app opens again
    await page.reload();
    await expect(page.getByText("JFLAP 7.1")).toBeVisible();
    await app.jmenu("Preferences", "Return to Automata Studio");
    await expect(page.getByRole("heading", { name: "Automata Studio" })).toBeVisible();
  });

  test("what is open is kept, and saving says so", async ({ app, page }) => {
    await app.example("AFD — termina");
    await expect.poll(async () => (await app.desktop()).session.length).toBe(1);
    await app.menu("Arquivo", "Salvar");
    await expect(page.getByText("ficam guardados no próprio app")).toBeVisible();
    await expect(page.getByRole("button", { name: "Minimizar" })).toHaveCount(0);
  });
});
