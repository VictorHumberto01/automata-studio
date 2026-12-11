import { App, expect, test } from "./app";

test.beforeEach(async ({ app }) => {
  await app.start();
  await app.enterJflap();
});

const row = (app: App, text: string) => app.page.locator(".jf-bar:visible").getByRole("button", { name: text, exact: true });
const ok = (app: App) => app.page.getByRole("dialog").getByRole("button", { name: "OK" }).click();
const tabs = (app: App) => app.page.getByRole("tab").allTextContents();

/** a*ab: q0 loops on a, goes to q1 on a, then to the final q2 on b */
async function drawFa(app: App) {
  const { page } = app;
  await app.button("Finite Automaton").click();
  await app.draw(150, 350, 550);
  for (const [i, j, s] of [[0, 0, "a"], [0, 1, "a"], [1, 2, "b"]] as const) {
    await app.link(i, j);
    await page.keyboard.type(s);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.press("a");
  await app.click(await app.state(0), "right");
  await page.getByRole("menuitem", { name: "Initial" }).click();
  await app.click(await app.state(2), "right");
  await page.getByRole("menuitem", { name: "Final" }).click();
  expect((await app.labels()).sort()).toEqual(["a", "a", "b"]);
}

test("the start window has JFLAP's twelve kinds", async ({ app, page }) => {
  await expect(page.locator(".jf-frame > .jf-btn")).toHaveCount(12);
  await expect(app.button("Mealy Machine")).toBeDisabled();
});

test("step with closure, trace, freeze and thaw", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("Input", "Step with Closure");
  await app.answer("aab");
  expect(await tabs(app)).toEqual(["Editor", "Simulate: aab"]);
  await expect(page.getByRole("tab", { name: "Editor" })).toBeDisabled();
  for (let i = 0; i < 3; i++) await row(app, "Step").click();
  const configs = page.locator(".jf-configs button");
  expect(await configs.evaluateAll((l) => l.map((b) => (b as HTMLElement).style.getPropertyValue("--tint")))).toContain("rgb(0 150 0 / .31)");
  await row(app, "Trace").click();
  await expect(page.getByRole("dialog")).toContainText("Select at least one configuration");
  await ok(app);
  await configs.first().click();
  await row(app, "Trace").click();
  await page.getByRole("dialog", { name: "Traceback" }).getByRole("button", { name: "Close" }).click();
  await row(app, "Reset").click();
  await expect(configs).toHaveCount(1);
  await configs.first().click();
  await row(app, "Freeze").click();
  await row(app, "Step").click();
  await expect(configs).toHaveCount(1);
  await row(app, "Thaw").click();
  await row(app, "Step").click();
  await expect(configs).toHaveCount(2);
  await app.button("Dismiss Tab").click();
  expect(await tabs(app)).toEqual(["Editor"]);
});

test("fast run and multiple run", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("Input", "Fast Run");
  await app.answer("aab");
  await expect(page.getByRole("dialog")).toContainText("Accepting configuration found!");
  await page.getByRole("button", { name: "Keep looking" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 configuration accepted");
  await ok(app);
  await app.jmenu("Input", "Fast Run");
  await app.answer("ba");
  await expect(page.getByRole("dialog")).toContainText("The input was rejected.");
  await ok(app);
  await app.jmenu("Input", "Multiple Run");
  for (const [i, s] of ["ab", "b", "aaab"].entries()) await page.getByLabel(`Input ${i + 1}`).fill(s);
  await row(app, "Run Inputs").click();
  expect((await page.locator(".jf-table:visible td:last-child").allTextContents()).slice(0, 3)).toEqual(["Accept", "Reject", "Accept"]);
});

test("without an initial state it explains why it can't run", async ({ app, page }) => {
  await app.button("Finite Automaton").click();
  await app.draw(200);
  await app.jmenu("Input", "Multiple Run");
  await expect(page.getByRole("dialog")).toContainText("initial state");
});

test("to DFA, step by step, then minimized", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("Convert", "Convert to DFA");
  await row(app, "Done?").click();
  await expect(page.getByRole("dialog")).toContainText("has not been completed");
  await ok(app);
  await row(app, "Complete").click();
  await row(app, "Done?").click();
  await expect(page.getByRole("dialog")).toContainText("fully built");
  await ok(app);
  await expect(app.states()).toHaveCount(3);
  await app.jmenu("Test", "Compare Equivalence");
  await ok(app);
  await expect(page.getByRole("dialog")).toContainText("They ARE equivalent!");
  await ok(app);
  await app.jmenu("Convert", "Miniminize DFA");
  await row(app, "Finish").click();
  await expect(page.getByRole("dialog")).toContainText("Distinguishable groups still exist");
  await ok(app);
  await row(app, "Complete Subtree").click();
  await row(app, "Finish").click();
  await ok(app);
  // The trap state stays, as in JFLAP
  await expect(app.states()).toHaveCount(4);
});

test("to expression and back", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("Convert", "Convert FA to RE");
  const finished = page.getByText("Generalized Transition Graph Finished!");
  for (let i = 0; i < 5 && !(await finished.isVisible()); i++) await row(app, "Do It").click();
  await row(app, "Export").click();
  await expect(page.getByLabel("Regular expression")).toHaveValue("a*ab");
  await app.jmenu("Convert", "Convert to NFA");
  await row(app, "Do All").click();
  await row(app, "Export").click();
  await expect(app.states().first()).toBeVisible();
  await app.jmenu("Input", "Multiple Run");
  for (const [i, s] of ["ab", "b", "aaab"].entries()) await page.getByLabel(`Input ${i + 1}`).fill(s);
  await row(app, "Run Inputs").click();
  expect((await page.locator(".jf-table:visible td:last-child").allTextContents()).slice(0, 3)).toEqual(["Accept", "Reject", "Accept"]);
});

test("to grammar, and the grammar's window", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("Convert", "Convert to Grammar");
  await row(app, "Export").click();
  await expect(page.getByRole("dialog")).toContainText("Conversion unfinished");
  await ok(app);
  await row(app, "Show All").click();
  await row(app, "Export").click();
  await expect(page.getByLabel("LHS 1")).toHaveValue("S");
  await app.jmenu("Test", "Test for Grammar Type");
  await expect(page.getByRole("dialog")).toContainText("right-linear");
  await ok(app);
  await app.jmenu("Input", "Brute Force Parse");
  for (const [s, verdict] of [["aab", "String accepted!"], ["ba", "String rejected!"]] as const) {
    await page.getByLabel("Input", { exact: true }).fill(s);
    await app.button("Start").click();
    await expect(page.getByText(verdict)).toBeVisible();
  }
  await app.button("Dismiss Tab").click();
  await app.jmenu("Convert", "Convert Right-Linear Grammar to FA");
  await expect(app.states()).toHaveCount(4);
});

test("a grammar typed in becomes a pushdown automaton", async ({ app, page }) => {
  await app.button("Grammar").click();
  for (const [i, r] of [["S", "aSb"], ["S", "ab"]].entries()) {
    await page.getByLabel(`LHS ${i + 1}`).fill(r[0]);
    await page.getByLabel(`RHS ${i + 1}`).fill(r[1]);
  }
  await app.jmenu("Convert", "Convert CFG to PDA (LL)");
  await expect(app.states()).toHaveCount(3);
  expect(await app.labels()).toContain("λ , Z ; SZ");
  await app.jmenu("Input", "Multiple Run");
  for (const [i, s] of ["aabb", "aab"].entries()) await page.getByLabel(`Input ${i + 1}`).fill(s);
  await row(app, "Run Inputs").click();
  expect((await page.locator(".jf-table:visible td:last-child").allTextContents()).slice(0, 2)).toEqual(["Accept", "Reject"]);
});

test("Turing machine", async ({ app, page }) => {
  await app.button("Turing Machine").click();
  await app.draw(150, 400);
  await app.link(0, 1);
  await page.keyboard.type("B");
  await page.keyboard.press("Tab");
  await page.keyboard.type("1");
  await page.keyboard.press("Enter");
  expect(await app.labels()).toEqual(["B ; 1 , R"]);
  await page.keyboard.press("a");
  await app.click(await app.state(0), "right");
  await page.getByRole("menuitem", { name: "Initial" }).click();
  await app.click(await app.state(1), "right");
  await page.getByRole("menuitem", { name: "Final" }).click();
  await app.jmenu("Input", "Multiple Run (Transducer)");
  await page.getByLabel("Input 1").fill("B");
  await row(app, "Run Inputs").click();
  expect((await page.locator(".jf-table:visible tbody tr").first().locator("td").allTextContents()).slice(1)).toEqual(["1", "Accept"]);
});

test("highlights, layouts, notes and names", async ({ app, page }) => {
  await drawFa(app);
  for (const [item, title] of [["Highlight Nondeterminism", "Nondeterminism"], ["Highlight λ-Transitions", "λ-Transitions"]]) {
    await app.jmenu("Test", item);
    expect(await tabs(app)).toEqual(["Editor", title]);
    await app.button("Dismiss Tab").click();
  }
  const before = await app.state(1);
  await app.jmenu("View", "Apply A Specific Layout Algorithm", "Circle");
  expect(await app.state(1)).not.toEqual(before);
  await page.keyboard.press("ControlOrMeta+z");
  expect(await app.state(1)).toEqual(before);
  await app.click(await app.at(400, 400), "right");
  await page.getByRole("menuitem", { name: "Add Note" }).click();
  await expect(app.canvas().locator("[data-note]")).toHaveCount(1);
  await page.keyboard.press("d");
  await app.click(await app.state(1));
  await expect(app.states()).toHaveCount(2);
});

test("leaving keeps the automata, and turns expressions away", async ({ app, page }) => {
  await drawFa(app);
  await app.jmenu("File", "New...");
  await app.button("Regular Expression").click();
  await app.jmenu("View", "Return to Automata Studio");
  await expect(app.states()).toHaveCount(3);
  await expect(page.locator("header .group")).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Automata Studio" })).toBeVisible();
});
