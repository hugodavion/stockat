const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

if (process.platform !== "win32") {
  console.log("Smoke test EXE ignoré hors de Windows.");
  process.exit(0);
}

const dir = path.join(__dirname, "..", "dist-exe");
const executable = fs.readdirSync(dir)
  .filter((name) => /^Stockat-.*-Portable-x64\.exe$/i.test(name))
  .sort()
  .at(-1);
if (!executable) throw new Error("EXE portable Stockat introuvable.");

const child = spawn(path.join(dir, executable), [], {
  detached: false,
  stdio: "ignore",
  windowsHide: false,
});
let exited = false;
child.once("exit", (code) => {
  exited = true;
  if (code && code !== 0) process.exitCode = code;
});

setTimeout(() => {
  if (exited) {
    console.error("Stockat s’est fermé avant la fin du test de démarrage.");
    process.exit(process.exitCode || 1);
  }
  spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  console.log("EXE Stockat démarré avec succès.");
  process.exit(0);
}, 12_000);
