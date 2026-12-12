import { Page, expect, test as base } from "@playwright/test";

type Point = { x: number; y: number };

/** What a desktop shell was asked to do, as seen by the fake one below */
interface Desktop {
  saved: { filePath?: string; defaultName?: string; content: string; encoding?: string }[];
  menus: { label: string; submenu: { label: string; id?: string }[] }[];
  controls: string[];
  opened: ({ title: string; regex?: string } | null)[];
  session: unknown[];
  jflap: boolean[];
}

export class App {
  constructor(public page: Page) {}

  start = () => this.page.goto("/");
  canvas = () => this.page.locator("svg[data-canvas]:visible");
  states = () => this.canvas().locator("[data-state]");
  labels = () => this.canvas().locator("text[data-edge]").allTextContents();
  names = () => this.states().locator("text:first-of-type").allTextContents();
  button = (name: string) => this.page.getByRole("button", { name, exact: true });
  example = (title: string) => this.page.getByRole("button", { name: title }).first().click();

  async state(i: number): Promise<Point> {
    const b = (await this.states().nth(i).locator("text").first().boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }

  /** A point of the canvas, from its top left corner */
  async at(x: number, y: number): Promise<Point> {
    const b = (await this.canvas().boundingBox())!;
    return { x: b.x + x, y: b.y + y };
  }

  async click(p: Point, button: "left" | "right" = "left") {
    await this.page.mouse.click(p.x, p.y, { button });
  }

  async drag(a: Point, b: Point) {
    await this.page.mouse.move(a.x, a.y);
    await this.page.mouse.down();
    await this.page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2 - 5, { steps: 4 });
    await this.page.mouse.move(b.x, b.y, { steps: 4 });
    await this.page.mouse.up();
  }

  /** Draws states in a row, with the tool's key */
  async draw(...xs: number[]) {
    await this.page.keyboard.press("s");
    for (const x of xs) await this.click(await this.at(x, 250));
    await expect(this.states()).toHaveCount(xs.length);
  }

  /** Draws a transition and leaves its editor open */
  async link(i: number, j: number) {
    await this.page.keyboard.press("t");
    await this.drag(await this.state(i), await this.state(j));
  }

  /** Modern interface: hamburger → menu → items */
  async menu(...path: string[]) {
    await this.button("Menu").click();
    for (const label of path.slice(0, -1)) await this.page.locator(".flyout > button:visible", { hasText: new RegExp(`^${label}$`) }).hover();
    await this.page.locator(".flyout-menu button:visible", { hasText: path[path.length - 1] }).first().click();
  }

  /** JFLAP mode: menu bar → items */
  async jmenu(menu: string, ...items: string[]) {
    await this.page.locator(".jf-menubar .top:visible", { hasText: menu }).click();
    for (const i of items.slice(0, -1)) await this.page.getByRole("menuitem", { name: i }).first().hover();
    await this.page.locator(".jf-menubar [role=menuitem]:visible", { hasText: items[items.length - 1] }).last().click();
  }

  /** JFLAP mode: answers the dialog showing */
  async answer(text: string) {
    const d = this.page.getByRole("dialog");
    await d.getByRole("textbox").fill(text);
    await d.getByRole("button", { name: "OK" }).click();
  }

  async enterJflap() {
    await this.page.evaluate(() => {
      localStorage.setItem("accent", "jflap");
      localStorage.setItem("jflapMode", "1");
    });
    await this.page.reload();
    await expect(this.page.getByText("JFLAP 7.1")).toBeVisible();
  }

  desktop = () => this.page.evaluate(() => (window as unknown as { __desktop: unknown }).__desktop) as Promise<Desktop>;
}

/** Tests fail on any error of the page, even if what they look at is fine */
export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const app = new App(page);
    await use(app);
    expect(errors, "errors in the page").toEqual([]);
  },
});

/** Pretends to be the desktop app (Electron or Tauri): files come from `open` and everything asked is recorded. */
export async function fakeDesktop(page: Page, opts: { platform?: string; jflap?: boolean; docs?: unknown[]; open?: { name: string; content: string } } = {}) {
  await page.addInitScript((o) => {
    const d = { saved: [] as unknown[], menus: [] as unknown[], controls: [] as string[], opened: [] as unknown[], session: [] as unknown[], jflap: [] as boolean[] };
    let onMenu = (_: string) => {};
    Object.assign(window, {
      __desktop: d,
      __menu: (c: string) => onMenu(c),
      __open: o.open,
      electronAPI: {
        isElectron: true,
        platform: o.platform ?? "win32",
        openFile: async () => {
          const f = (window as unknown as { __open?: { name: string } }).__open;
          return f ? { filePath: `/tmp/${f.name}`, ...f } : null;
        },
        saveFile: async (s: { filePath?: string; defaultName?: string }) => {
          d.saved.push(s);
          const filePath = s.filePath ?? `/tmp/${s.defaultName}`;
          return { filePath, name: filePath.split("/").pop() };
        },
        onMenu: (cb: (c: string) => void) => {
          onMenu = cb;
          return () => {};
        },
        setTheme: async () => false,
        takeSession: async () => ({ jflap: o.jflap ?? false, docs: o.docs ?? [] }),
        putSession: (docs: unknown[]) => (d.session = docs),
        otherDocs: async () => [],
        setJflap: async (s: { on: boolean }) => void d.jflap.push(s.on),
        jflapOpen: async (doc: unknown) => void d.opened.push(doc),
        setMenus: (m: unknown[]) => (d.menus = m),
        windowControl: (a: string) => d.controls.push(a),
      },
    });
    // As src/lib/tauri.ts: Android has one window, and keeps JFLAP mode itself
    if (o.platform === "android") {
      const api = (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI;
      for (const k of ["otherDocs", "setJflap", "jflapOpen", "windowControl"]) delete api[k];
      api.takeSession = async () => ({ jflap: localStorage.getItem("jflapMode") === "1" && localStorage.getItem("accent") === "jflap", docs: o.docs ?? [] });
    }
  }, opts);
}

export { expect };
