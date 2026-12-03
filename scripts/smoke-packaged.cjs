const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

if (process.platform !== "win32") {
  console.log("Smoke test EXE ignoré hors de Windows.");
  process.exit(0);
}

// Only the Setup is published: the start-up test runs the packaged app that
// electron-builder leaves in win-unpacked (the same files the Setup installs).
const dir = path.join(__dirname, "..", "dist-exe", "win-unpacked");
const executable = "Stockat.exe";
if (!fs.existsSync(path.join(dir, executable))) throw new Error("Stockat.exe introuvable dans dist-exe/win-unpacked.");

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
