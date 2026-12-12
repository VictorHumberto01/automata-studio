import { expect, test } from "./app";

test.beforeEach(async ({ app }) => {
  await app.start();
  await app.example("AFD — termina");
});

const panel = (app: import("./app").App) => app.page.getByRole("complementary", { name: "Painel" });

test("the panel's width can be dragged, and is kept", async ({ app, page }) => {
  const before = (await panel(app).boundingBox())!;
  const handle = (await page.getByRole("separator", { name: "Largura do painel" }).boundingBox())!;
  await app.drag({ x: handle.x + handle.width / 2, y: handle.y + 200 }, { x: handle.x - 150, y: handle.y + 200 });
  const wider = (await panel(app).boundingBox())!;
  expect(wider.width).toBeGreaterThan(before.width + 120);
  // The canvas makes room
  expect((await app.canvas().boundingBox())!.width).toBeLessThan(1280 - 56 - wider.width + 10);
  await page.reload();
  await app.example("AFD — termina");
  expect((await panel(app).boundingBox())!.width).toBeCloseTo(wider.width, -1);
  // Back to normal
  await page.getByRole("separator", { name: "Largura do painel" }).dblclick();
  expect((await panel(app).boundingBox())!.width).toBeCloseTo(360, -1);
});

test("it can't be dragged too narrow or too wide", async ({ app, page }) => {
  const handle = (await page.getByRole("separator", { name: "Largura do painel" }).boundingBox())!;
  await app.drag({ x: handle.x + 3, y: 300 }, { x: 1270, y: 300 });
  expect((await panel(app).boundingBox())!.width).toBeGreaterThanOrEqual(280);
  await app.drag({ x: (await page.getByRole("separator").boundingBox())!.x + 3, y: 300 }, { x: 10, y: 300 });
  expect((await panel(app).boundingBox())!.width).toBeLessThanOrEqual(1280 * 0.6 + 1);
});

test("put away, a button brings it back, and it stays as it was left", async ({ app, page }) => {
  await page.getByRole("button", { name: "Recolher painel" }).click();
  await expect(panel(app)).toBeHidden();
  const back = page.getByTitle("Mostrar o painel");
  await expect(back).toHaveText("Simular");
  await expect(back).toBeVisible();
  await page.reload();
  await app.example("AFD — termina");
  await expect(panel(app)).toBeHidden();
  await back.click();
  await expect(panel(app)).toBeVisible();
  await expect(back).toBeHidden();
});

test("the menus show it, and asking for a panel opens it", async ({ app }) => {
  await app.menu("Visualizar", "Painel lateral");
  await expect(panel(app)).toBeHidden();
  await app.menu("Entrada", "Múltiplas entradas");
  await expect(panel(app)).toBeVisible();
  await expect(panel(app)).toContainText("Executar todas");
});
