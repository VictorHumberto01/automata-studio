// macOS takes the name in the menu bar from the app bundle, which in development is Electron's own.
// Renames that bundle (inside node_modules) so it shows ours. Packaged apps don't need this.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

if (process.platform === "darwin") {
  const { productName } = require("../package.json");
  const bundle = path.join(__dirname, "..", "node_modules", "electron", "dist", "Electron.app");
  const plist = path.join(bundle, "Contents", "Info.plist");
  const quiet = { stdio: ["ignore", "pipe", "ignore"] };
  try {
    const name = () => execFileSync("plutil", ["-extract", "CFBundleName", "raw", plist], quiet).toString().trim();
    if (name() !== productName) {
      for (const key of ["CFBundleName", "CFBundleDisplayName"]) execFileSync("plutil", ["-replace", key, "-string", productName, plist], quiet);
      // The name is covered by the signature, so sign again
      execFileSync("codesign", ["--force", "--sign", "-", "--preserve-metadata=entitlements", bundle], quiet);
    }
  } catch (e) {
    console.warn(`Could not rename the development app: ${e.message}`);
  }
}
