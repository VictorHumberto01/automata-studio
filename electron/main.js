const { app, BrowserWindow, ipcMain, dialog, Menu, protocol, net, shell, nativeTheme } = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { pathToFileURL } = require("node:url");

const NAME = "Automata Studio";
app.setName(NAME);
app.setAboutPanelOptions({
  applicationName: NAME,
  applicationVersion: app.getVersion(),
  version: "", // macOS would repeat the version in parentheses
  credits: [
    "Editor e simulador de autômatos finitos, autômatos de pilha e máquinas de Turing, para estudar Teoria da Computação.",
    "O tema e o modo JFLAP são um tributo ao JFLAP 7.1, de Susan H. Rodger e alunos da Duke University, sem vínculo com os autores.",
    "github.com/VictorHumberto01/automata-studio",
  ].join("\n\n"),
  copyright: "Feito por VictorHumberto01 · Software livre (GPL-2.0)",
});
if (process.platform === "win32") app.setAppUserModelId("com.automatastudio.app");

const isDev = process.env.ELECTRON_DEV === "1";
const DEV_URL = "http://localhost:3123";
const ICON = path.join(__dirname, "..", "build", "icon.png");
const OUT_DIR = path.join(__dirname, "..", "out");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/** What each window shows, by webContents id: { win, jflap, docs, menus } */
const sessions = new Map();
/** Set while windows are being swapped, so closing them has no side effects */
let switching = false;

// ── Appearance (persisted so the window opens with the right colours) ──
const SETTINGS_FILE = () => path.join(app.getPath("userData"), "settings.json");
const BG = { light: "#f6f6f8", dark: "#0a0b0f" };
const appearance = { mode: "system", accent: "violet", lightOnly: false, darkOnly: false, jflap: false };

// Some themes only exist in light (or dark); the chosen mode is kept for when the user leaves them
function applyNativeTheme() {
  nativeTheme.themeSource = appearance.lightOnly ? "light" : appearance.darkOnly ? "dark" : appearance.mode;
}

function loadAppearance() {
  try {
    const data = JSON.parse(require("node:fs").readFileSync(SETTINGS_FILE(), "utf8"));
    if (["system", "light", "dark"].includes(data.mode)) appearance.mode = data.mode;
    if (typeof data.accent === "string") appearance.accent = data.accent;
    appearance.lightOnly = data.lightOnly === true;
    appearance.darkOnly = data.darkOnly === true;
    appearance.jflap = data.jflap === true && data.accent === "jflap";
  } catch {}
  applyNativeTheme();
}

function saveAppearance() {
  fs.writeFile(SETTINGS_FILE(), JSON.stringify({ mode: appearance.mode, accent: appearance.accent, lightOnly: appearance.lightOnly, darkOnly: appearance.darkOnly, jflap: appearance.jflap })).catch(() => {});
}

const currentBg = () => (nativeTheme.shouldUseDarkColors ? BG.dark : BG.light);

const MODERN_WINDOW = {
  width: 1440,
  height: 900,
  minWidth: 960,
  minHeight: 600,
  // On macOS the system's buttons sit over the app's bar; elsewhere the app draws them (WindowControls)
  ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" } : { frame: false }),
  trafficLightPosition: { x: 14, y: 14 },
};
// JFLAP mode: square windows whose frame the page draws; a small one to start, one per document
const JFLAP_WINDOW = { frame: false, roundedCorners: false, fullscreenable: false };
const JFLAP_NEW = { ...JFLAP_WINDOW, width: 273, height: 353, resizable: false, maximizable: false };
const JFLAP_DOC = { ...JFLAP_WINDOW, width: 800, height: 600, minWidth: 420, minHeight: 300 };

/** @param {{ jflap?: boolean, docs?: object[] }} session */
function createWindow({ jflap = false, docs = [] } = {}) {
  const shape = !jflap ? MODERN_WINDOW : docs.length ? JFLAP_DOC : JFLAP_NEW;
  // Cascade document windows, as a desktop would
  const from = jflap && docs.length ? BrowserWindow.getFocusedWindow() : null;
  const [fx, fy] = from && sessions.get(from.webContents.id)?.docs.length ? from.getPosition() : [];
  const win = new BrowserWindow({
    ...shape,
    ...(fx === undefined ? {} : { x: fx + 24, y: fy + 24 }),
    title: NAME,
    // Packaged apps get their icon from the installer
    ...(app.isPackaged ? {} : { icon: ICON }),
    backgroundColor: currentBg(),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const id = win.webContents.id;
  sessions.set(id, { win, jflap, docs });
  win.on("focus", buildMenu);
  win.on("closed", () => {
    const { docs: had } = sessions.get(id);
    sessions.delete(id);
    if (switching || !jflap || sessions.size) return;
    // Closing the last document brings JFLAP's start window back; closing that one quits
    if (had.length) createWindow({ jflap: true });
    else app.quit();
  });
  win.loadURL(isDev ? DEV_URL : "app://local/index.html");

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

function send(channel) {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (win) win.webContents.send("menu", channel);
}

const openWindows = () => createWindow({ jflap: appearance.jflap });

/** Runs `fn`, which creates windows, then closes the ones that were open before. */
function replaceWindows(fn) {
  const old = [...sessions.values()].map((s) => s.win);
  switching = true;
  fn();
  for (const w of old) w.destroy();
  switching = false;
}

ipcMain.handle("session:take", (e) => {
  const { jflap = false, docs = [] } = sessions.get(e.sender.id) ?? {};
  return { jflap, docs };
});

ipcMain.on("session:put", (e, docs) => {
  const s = sessions.get(e.sender.id);
  if (s && Array.isArray(docs)) s.docs = docs;
});

ipcMain.handle("session:others", (e) =>
  [...sessions].filter(([id]) => id !== e.sender.id).flatMap(([, s]) => s.docs)
);

ipcMain.handle("jflap:set", (e, { on, docs }) => {
  const own = sessions.get(e.sender.id);
  if (own) own.docs = docs;
  const all = [...sessions.values()].flatMap((s) => s.docs);
  appearance.jflap = !!on;
  saveAppearance();
  replaceWindows(() => {
    if (!on) createWindow({ docs: all });
    else if (all.length) for (const d of all) createWindow({ jflap: true, docs: [d] });
    else createWindow({ jflap: true });
  });
});

ipcMain.handle("jflap:open", (_e, doc) => {
  const starts = [...sessions.values()].filter((s) => !s.docs.length).map((s) => s.win);
  if (!doc) {
    if (starts.length) starts[0].focus();
    else createWindow({ jflap: true });
    return;
  }
  createWindow({ jflap: true, docs: [{ ...doc, title: doc.title || `untitled${++untitled}` }] });
  for (const w of starts) w.destroy();
});
let untitled = 0;

ipcMain.on("window:control", (e, action) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return;
  if (action === "minimize") win.minimize();
  else if (action === "maximize") win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (action === "close") win.destroy();
  else if (action === "quit") app.quit();
});

/**
 * On macOS, the menu bar shows the menus of the focused window (the page sends them, see src/lib/menu.ts).
 * Elsewhere they are inside the window, and the page handles their shortcuts.
 */
function buildMenu() {
  if (process.platform !== "darwin") {
    Menu.setApplicationMenu(isDev ? Menu.buildFromTemplate([{ role: "viewMenu" }]) : null);
    return;
  }
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const { menus = [], jflap = false } = (win && sessions.get(win.webContents.id)) || {};
  const withClicks = (items) =>
    items.map((it) => ({
      ...it,
      ...(it.submenu && { submenu: withClicks(it.submenu) }),
      ...(it.id && !it.submenu && { click: () => send(`item:${it.id}`) }),
    }));
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: NAME,
        submenu: [
          { role: "about", label: `Sobre o ${NAME}` },
          { type: "separator" },
          { role: "services", label: "Serviços" },
          { type: "separator" },
          { role: "hide", label: `Ocultar ${NAME}` },
          { role: "hideOthers", label: "Ocultar Outros" },
          { role: "unhide", label: "Mostrar Tudo" },
          { type: "separator" },
          { role: "quit", label: `Encerrar ${NAME}` },
        ],
      },
      ...withClicks(menus),
      // JFLAP's own shortcuts clash with the ones in this menu
      ...(jflap ? [] : [{ role: "windowMenu", label: "Janela" }]),
    ])
  );
}

ipcMain.on("menus:set", (e, menus) => {
  const s = sessions.get(e.sender.id);
  if (!s || !Array.isArray(menus)) return;
  s.menus = menus;
  if (s.win.isFocused() || !BrowserWindow.getFocusedWindow()) buildMenu();
});

const FILTERS = [
  { name: "Autômatos", extensions: ["automata", "jff", "json"] },
  { name: "JFLAP", extensions: ["jff"] },
  { name: "Todos os arquivos", extensions: ["*"] },
];

ipcMain.handle("file:open", async (e) => {
  const res = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { properties: ["openFile"], filters: FILTERS });
  if (res.canceled || !res.filePaths[0]) return null;
  const filePath = res.filePaths[0];
  const content = await fs.readFile(filePath, "utf8");
  return { filePath, name: path.basename(filePath), content };
});

ipcMain.handle("file:save", async (e, { filePath, defaultName, content, filters, encoding }) => {
  let target = filePath;
  if (!target) {
    const res = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender), {
      defaultPath: defaultName,
      filters: filters || FILTERS,
    });
    if (res.canceled || !res.filePath) return null;
    target = res.filePath;
  }
  await fs.writeFile(target, content, encoding === "base64" ? "base64" : "utf8");
  return { filePath: target, name: path.basename(target) };
});

ipcMain.handle("theme:set", (_e, { mode, accent, lightOnly, darkOnly }) => {
  const changed = mode !== appearance.mode || accent !== appearance.accent;
  if (["system", "light", "dark"].includes(mode)) appearance.mode = mode;
  if (typeof accent === "string") appearance.accent = accent;
  appearance.lightOnly = lightOnly === true;
  appearance.darkOnly = darkOnly === true;
  applyNativeTheme();
  for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(currentBg());
  if (changed) saveAppearance();
  return nativeTheme.shouldUseDarkColors;
});

nativeTheme.on("updated", () => {
  for (const w of BrowserWindow.getAllWindows()) w.setBackgroundColor(currentBg());
});

app.whenReady().then(() => {
  loadAppearance();
  protocol.handle("app", (request) => {
    const { pathname } = new URL(request.url);
    let rel = decodeURIComponent(pathname);
    if (rel === "/" || rel === "") rel = "/index.html";
    const filePath = path.normalize(path.join(OUT_DIR, rel));
    if (!filePath.startsWith(OUT_DIR)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(filePath).toString());
  });

  if (!app.isPackaged) app.dock?.setIcon(ICON);
  buildMenu();
  openWindows();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindows();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
