// Runs inside the app's windows when it is started with AUTOMATA_SMOKE set, to check that the packaged app works:
// the interface loads, files can be written, and JFLAP mode can swap the windows there and back.
// It changes the app's theme, so it is meant for a build machine.
(async () => {
  const { invoke } = window.__TAURI_INTERNALS__;
  const fail = (e) => invoke("smoke_done", { error: `${localStorage.smoke ?? "start"}: ${e?.message ?? e}` });
  window.addEventListener("error", (e) => fail(e.message));
  window.addEventListener("unhandledrejection", (e) => fail(e.reason));

  const until = async (what, get) => {
    // By the clock: in a window behind others, timers run slow
    for (const end = Date.now() + 20_000; Date.now() < end; ) {
      const v = get();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`waited in vain for ${what}`);
  };
  const visible = (selector) => [...document.querySelectorAll(selector)].filter((e) => e.getClientRects().length || e.role === "menuitem");
  const press = async (text, selector = "button") =>
    (await until(text, () => visible(selector).find((b) => b.title === text || b.textContent.trim().startsWith(text) || b.querySelector("span span")?.textContent === text))).click();
  const states = (n) => until(`${n} states`, () => visible("svg[data-canvas]").some((s) => s.querySelectorAll("[data-state]").length === n));

  try {
    if (document.readyState === "loading") await new Promise((r) => document.addEventListener("DOMContentLoaded", r));
    if (!localStorage.smoke) {
      await press("AFN-ε — contém “aba”");
      await states(5);
      const box = visible("svg[data-canvas]")[0].getBoundingClientRect();
      if (box.width < 300 || box.height < 200) throw new Error(`the canvas is ${box.width}×${box.height}`);
      const path = await invoke("smoke_file");
      for (const [opts, size] of [[{ content: "acentuação ε" }, 15], [{ content: "AAEC", encoding: "base64" }, 3]]) {
        await invoke("file_save", { opts: { filePath: path, ...opts } });
        if ((await invoke("smoke_size")) !== size) throw new Error("a file wasn't saved as it should");
      }
      await press("Aparência");
      await press("JFLAP");
      localStorage.smoke = "jflap";
      await press("Entrar no modo JFLAP");
    } else if (localStorage.smoke === "jflap") {
      await until("JFLAP's menus", () => visible(".jf-menubar .top").length === 6);
      await states(5);
      await until("the title", () => document.title.startsWith("JFLAP :"));
      localStorage.smoke = "back";
      await press("View", ".jf-menubar .top");
      await press("Return to Automata Studio", "[role=menuitem]");
    } else {
      await states(5);
      localStorage.removeItem("smoke");
      localStorage.removeItem("accent");
      await invoke("smoke_done", { error: null });
    }
  } catch (e) {
    fail(e);
  }
})();
