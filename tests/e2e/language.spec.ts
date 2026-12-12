import { expect, fakeDesktop, test } from "./app";

const field = "Linguagem";

test.beforeEach(async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: /A partir da linguagem/ }).click();
});

for (const [text, machine, states, accepted] of [
  ["{a^n b^n | n >= 0}", "Autômato de Pilha", 3, "aabb"],
  ["termina com ab e tem número par de a's", "Autômato Finito", 4, "aab"],
  ["{aⁿbⁿcⁿ | n ≥ 1}", "Máquina de Turing", 11, "aabbcc"],
] as const)
  test(`${text} shows what it is, and becomes an automaton`, async ({ app, page }) => {
    await page.getByLabel(field, { exact: true }).fill(text);
    const status = page.getByRole("status");
    await expect(status).toContainText(machine);
    await expect(status).toContainText(accepted);
    await page.keyboard.press("Enter");
    await expect(app.states()).toHaveCount(states);
    // The words it was tried with are there to try again, and the first ones are accepted
    await app.button("Lote").click();
    await app.button("Executar todas").click();
    await expect(page.locator("aside tbody tr").first()).toContainText("ACEITA");
    await expect(page.locator("aside tbody tr").last()).toContainText("REJEITADA");
  });

test("Enter doesn't wait for the preview", async ({ app, page }) => {
  await page.getByLabel(field, { exact: true }).pressSequentially("contém aba", { delay: 0 });
  await page.keyboard.press("Enter");
  await expect(app.states()).toHaveCount(4);
});

test("an example is one click away", async ({ app, page }) => {
  await page.getByRole("button", { name: "{wwᴿ | w ∈ {a,b}*}" }).click();
  await expect(page.getByLabel(field, { exact: true })).toHaveValue("{wwᴿ | w ∈ {a,b}*}");
  await app.button("Gerar autômato").click();
  await expect(app.states()).toHaveCount(3);
});

test("what it doesn't understand stays on the screen, with the reason", async ({ app, page }) => {
  await page.getByLabel(field, { exact: true }).fill("{a^n b^{n^2}}");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Não sei gerar expoentes");
  await expect(page.getByLabel(field, { exact: true })).toHaveValue("{a^n b^{n^2}}");
  await expect(app.canvas()).toHaveCount(0);
});

test("from the menu, over an open automaton", async ({ app, page }) => {
  await page.keyboard.press("Escape");
  await app.example("AFD — termina");
  await app.menu("Arquivo", "Novo a partir da linguagem");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(field, { exact: true }).fill("{w ∈ {a,b}* | #a(w) = #b(w)}");
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("header .group")).toHaveCount(2);
  await expect(app.states()).toHaveCount(2);
});

test("on macOS, from the menu bar", async ({ app, page }) => {
  await fakeDesktop(page, { platform: "darwin" });
  await app.start();
  // The menus reach the menu bar once the page is up
  await expect.poll(async () => (await app.desktop()).menus.length).toBeGreaterThan(0);
  const item = (await app.desktop()).menus[0].submenu.find((i) => i.label === "Novo a partir da linguagem…")!;
  await page.evaluate((id) => (window as unknown as { __menu: (c: string) => void }).__menu(`item:${id}`), item.id);
  await expect(page.getByRole("dialog").getByLabel(field, { exact: true })).toBeFocused();
});

test("the kind of machine can be chosen, among those that can be made", async ({ app, page }) => {
  const kinds = page.getByRole("radiogroup", { name: "Tipo de autômato" });
  await page.getByLabel(field, { exact: true }).fill("{a^n b^n | n ≥ 1}");
  await expect(page.getByRole("status")).toContainText("Autômato de Pilha");
  await expect(kinds.getByRole("radio", { name: "AFD" })).toHaveAttribute("title", /não é regular/);
  await kinds.getByRole("radio", { name: "MT" }).click();
  await expect(page.getByRole("status")).toContainText("Máquina de Turing");
  await app.button("Gerar autômato").click();
  await expect(page.locator("header nav")).toContainText("MT");
  await app.button("Lote").click();
  await app.button("Executar todas").click();
  await expect(page.locator("aside tbody tr").first()).toContainText("ACEITA");
});
