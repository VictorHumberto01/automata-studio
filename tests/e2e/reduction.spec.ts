import { INCONCLUSIVE_MESSAGE, NONE_MESSAGE } from "../../src/lib/pcp";
import { expect, test } from "./app";

test.beforeEach(({ app }) => app.start());

test("MPCP -> PCP card: load example A, convert in 3 steps, solve, replay, and see mapped solution", async ({ app, page }) => {
  // Open the Reduction card from Home
  await page.getByRole("button", { name: /Redução MPCP → PCP/ }).click();
  await expect(page.getByRole("heading", { name: "Redução MPCP → PCP", exact: true })).toBeVisible();

  // Load Example A inside the editor
  await page.getByRole("button", { name: /Exemplo A/ }).click();
  await expect(page.getByText("início fixo", { exact: true })).toBeVisible();

  // Convert to PCP and navigate through all 3 steps
  await page.getByRole("button", { name: "Converter para PCP", exact: true }).click();
  await expect(page.getByText("wᵢ → yᵢ (* depois)")).toBeVisible();
  await expect(page.getByText("Por que funciona")).toBeVisible();

  await page.getByRole("button", { name: "Próxima etapa", exact: true }).click();
  await expect(page.getByText("Par 0 =")).toBeVisible();
  await expect(page.getByText("Par 4 =")).toBeVisible();

  await page.getByRole("button", { name: "Próxima etapa", exact: true }).click();
  await expect(page.getByText("Lista final do PCP derivado (5 pares, índices 0..4)")).toBeVisible();

  // Search solution in MPCP
  await page.getByRole("button", { name: "Buscar solução", exact: true }).click();
  await expect(page.getByText("Solução encontrada")).toBeVisible();
  await expect(page.getByText("1, 2, 2, 3").first()).toBeVisible();
  await expect(page.getByText("101111110").first()).toBeVisible();

  // Verify side-by-side mapped solution in derived PCP
  await expect(page.getByText("Solução mapeada no PCP")).toBeVisible();
  await expect(page.getByText("0, 2, 2, 3, 4")).toBeVisible();
  await expect(page.getByText("*1*0*1*1*1*1*1*1*0*$")).toBeVisible();

  // Step-by-step replay
  await page.getByRole("button", { name: "Reproduzir passo a passo", exact: true }).click();
  await expect(page.getByText("Passo 1 de 4")).toBeVisible();
  await expect(page.getByText("Sobra no topo:")).toBeVisible();
  await page.getByRole("button", { name: "Fim", exact: true }).click();
  await expect(page.getByText("Passo 4 de 4")).toBeVisible();
  await expect(page.getByText("Topo e base empataram!")).toBeVisible();

  // Open derived instance as PCP tab and verify it solves without allowing reconversion
  await page.getByRole("button", { name: "Abrir como PCP", exact: true }).click();
  await expect(page.getByText("PCP derivado (0..k+1)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Converter para PCP", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Buscar solução", exact: true }).click();
  await expect(page.getByText("Solução encontrada")).toBeVisible();
  await expect(page.getByText("0, 2, 2, 3, 4")).toBeVisible();
  await expect(page.getByText("*1*0*1*1*1*1*1*1*0*$")).toBeVisible();
});

test("examples C and D show exact none and inconclusive messages, and editing clears old results", async ({ page }) => {
  // Example C from Home: provably no solution
  await page.getByRole("button", { name: /Exemplo C — Sem solução/ }).click();
  await page.getByRole("button", { name: "Buscar solução", exact: true }).click();
  await expect(page.getByText(NONE_MESSAGE)).toBeVisible();

  // Switch to Example D inside ReductionView: inconclusive
  await page.getByRole("button", { name: /Exemplo D/ }).click();
  await expect(page.getByText(NONE_MESSAGE)).toHaveCount(0);
  await page.getByRole("button", { name: "Buscar solução", exact: true }).click();
  await expect(page.getByText(INCONCLUSIVE_MESSAGE)).toBeVisible();

  // Typing reserved character '*' triggers live Portuguese validation and clears previous result
  const topInput = page.getByLabel("Topo do par 1");
  await topInput.fill("1*");
  await expect(page.getByText(INCONCLUSIVE_MESSAGE)).toHaveCount(0);
  await expect(page.locator("main [role=alert]")).toContainText('"*"');
  await expect(page.getByRole("button", { name: "Buscar solução", exact: true })).toBeDisabled();
});

test("reduction tab does not break automaton tabs, menus, save/export, or closing", async ({ app, page }) => {
  // Open an automaton and draw one state so it becomes dirty
  await app.example("Autômato Finito");
  await app.draw(150);
  await expect(app.states()).toHaveCount(1);

  // Return to Home and open a Reduction tab
  await page.getByRole("button", { name: "Início", exact: true }).first().click();
  await page.getByRole("button", { name: /Exemplo B — PCP reordenado/ }).click();

  // Save and Export must be disabled on the reduction tab
  await expect(page.getByRole("button", { name: /^Salvar \(/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Exportar", exact: true })).toBeDisabled();

  // Solve Example B in PCP mode
  await page.getByRole("button", { name: "Buscar solução", exact: true }).click();
  await expect(page.getByText("2, 1, 1, 3")).toBeVisible();

  // Closing the reduction tab via menu closes it directly (no unsaved dialog) and restores the automaton tab
  await app.menu("Arquivo", "Fechar aba");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(app.states()).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Salvar \(/ })).toBeEnabled();
});
