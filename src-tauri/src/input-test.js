// Runs in the app on Android when it is opened with the "input" test (see .github/android-smoke.sh), which then
// sends real mouse and keyboard events through adb. It opens an automaton, waits for F12, checks what those events
// did, and covers the screen in green (all good) or red, with the reasons. F11 before F12 says the device can't send a
// mouse wheel, so that check is reported as not done rather than failed.
(async () => {
  const seen = { mouse: 0, touch: 0, keys: [], wheel: 0 };
  addEventListener("pointerdown", (e) => (e.pointerType === "mouse" ? seen.mouse++ : seen.touch++), true);
  addEventListener("keydown", (e) => seen.keys.push(e.key), true);
  addEventListener("wheel", () => seen.wheel++, true);
  const until = async (what, get, ms = 60000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      const v = get();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`waited in vain for ${what}`);
  };
  const svg = () => [...document.querySelectorAll("svg[data-canvas]")].find((s) => s.getClientRects().length);
  const states = () => [...(svg()?.querySelectorAll("[data-state]") ?? [])];
  const labels = () => [...(svg()?.querySelectorAll("text[data-edge]") ?? [])].map((t) => t.textContent);
  const show = (ok, lines) => {
    const d = document.createElement("div");
    d.style.cssText = `position:fixed;inset:0;z-index:99999;background:${ok ? "#00c853" : "#d50000"};color:#fff;font:600 28px sans-serif;padding:60px;white-space:pre-line`;
    d.textContent = `${ok ? "INPUT TEST OK" : "INPUT TEST FAILED"}\n\n${lines.join("\n")}`;
    document.body.append(d);
    console.log(d.textContent.replace(/\n+/g, " | "));
  };
  try {
    if (document.readyState === "loading") await new Promise((r) => document.addEventListener("DOMContentLoaded", r));
    (await until("the start screen", () => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Autômato Finito")))).click();
    await until("the canvas", svg);
    const world = () => svg().querySelector("[data-world]").getAttribute("transform");
    const view = world();
    // How many transitions there were, as the events came: an undo and a redo leave 1, 0, 1
    const counts = [];
    setInterval(() => {
      const n = labels().length;
      if (counts[counts.length - 1] !== n) counts.push(n);
    }, 50);
    await until("F12", () => seen.keys.includes("F12"), 180000);
    await new Promise((r) => setTimeout(r, 300));
    const centre = (g) => {
      const b = g.querySelector("text").getBoundingClientRect();
      return b.top + b.height / 2;
    };
    const s = states();
    const checks = [
      ["mouse clicks arrive as a mouse", seen.mouse >= 6, `${seen.mouse} mouse, ${seen.touch} touch`],
      ["S, T and V choose tools; three clicks make three states", s.length === 3, `${s.length} states`],
      ["dragging with T makes a transition, typed in with the keyboard", labels().join() === "a", JSON.stringify(labels())],
      ["Ctrl+Z undoes it and Ctrl+Shift+Z brings it back", counts.join().includes("1,0,1"), counts.join()],
      ["dragging with V moves a state", s.length === 3 && centre(s[2]) - centre(s[0]) > 60, s.length === 3 ? `${Math.round(centre(s[2]) - centre(s[0]))}px lower` : "-"],
      seen.keys.includes("F11")
        ? ["the wheel moves the view", null, "not tested: this device can't send a mouse wheel"]
        : ["the wheel moves the view", seen.wheel > 0 && world() !== view, `${seen.wheel} wheel events`],
    ];
    show(checks.every((c) => c[1] !== false), checks.map(([what, ok, info]) => `${ok === null ? "–" : ok ? "✓" : "✗"} ${what} (${info})`));
  } catch (e) {
    show(false, [String(e?.message ?? e)]);
  }
})();
