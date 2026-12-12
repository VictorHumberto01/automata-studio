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

  test("there is no JFLAP mode, which needs windows", async ({ app, page }) => {
    await app.menu("Visualizar", "Tema de cor", "JFLAP");
    await page.getByRole("button", { name: "Aparência" }).click();
    await expect(page.getByText("Entrar no modo JFLAP")).toHaveCount(0);
  });

  test("what is open is kept, and saving says so", async ({ app, page }) => {
    await app.example("AFD — termina");
    await expect.poll(async () => (await app.desktop()).session.length).toBe(1);
    await app.menu("Arquivo", "Salvar");
    await expect(page.getByText("ficam guardados no próprio app")).toBeVisible();
    await expect(page.getByRole("button", { name: "Minimizar" })).toHaveCount(0);
  });
});
