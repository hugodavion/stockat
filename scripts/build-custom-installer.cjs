const crypto = require("crypto");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist-exe");
const BUILD_DIR = path.join(ROOT, "build");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

if (process.platform !== "win32") {
  console.log("Custom Windows installer skipped outside Windows.");
  process.exit(0);
}

const coreExe = path.join(DIST_DIR, `Stockat-${version}-Core-x64.exe`);
const finalExe = path.join(DIST_DIR, `Stockat-${version}-Setup-x64.exe`);
const logoPng = path.join(ROOT, "public", "logo.png");
const iconIco = path.join(BUILD_DIR, "icon.ico");
const sourceCs = path.join(__dirname, "installer-ui.cs");

if (!fs.existsSync(coreExe)) {
  throw new Error(`Installateur NSIS introuvable : ${coreExe}`);
}
if (!fs.existsSync(iconIco)) {
  throw new Error(`Icône Windows introuvable : ${iconIco}`);
}

const frameworkDir = path.join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319");
const csc = path.join(frameworkDir, "csc.exe");
const wpfDir = path.join(frameworkDir, "WPF");

if (!fs.existsSync(csc)) {
  throw new Error(`Compilateur C# introuvable : ${csc}`);
}

// Temporary assembly metadata so the compiled Setup carries the exact Stockat version and publisher info.
const asmInfo = path.join(BUILD_DIR, "InstallerAssemblyInfo.cs");
fs.writeFileSync(
  asmInfo,
  [
    "using System.Reflection;",
    '[assembly: AssemblyTitle("Installation de Stockat")]',
    '[assembly: AssemblyDescription("Installateur Windows de Stockat")]',
    '[assembly: AssemblyProduct("Stockat")]',
    '[assembly: AssemblyCompany("Hugo Davion")]',
    '[assembly: AssemblyCopyright("© 2026 Hugo Davion")]',
    `[assembly: AssemblyVersion("${version}.0")]`,
    `[assembly: AssemblyFileVersion("${version}.0")]`,
    `[assembly: AssemblyInformationalVersion("${version}")]`,
    "",
  ].join("\r\n"),
  "utf8",
);

const args = [
  "/nologo",
  "/target:winexe",
  "/platform:x64",
  "/optimize+",
  "/utf8output",
  `/win32icon:${iconIco}`,
  `/out:${finalExe}`,
  `/r:${path.join(wpfDir, "PresentationFramework.dll")}`,
  `/r:${path.join(wpfDir, "PresentationCore.dll")}`,
  `/r:${path.join(wpfDir, "WindowsBase.dll")}`,
  `/r:${path.join(frameworkDir, "System.Xaml.dll")}`,
  `/r:${path.join(frameworkDir, "System.Windows.Forms.dll")}`,
  `/resource:${coreExe},Stockat.CoreSetup.exe`,
  `/resource:${logoPng},Stockat.Logo.png`,
  sourceCs,
  asmInfo,
];

console.log(`Compiling custom Stockat ${version} installer UI...`);
execFileSync(csc, args, { stdio: "inherit" });

// Compute SHA-512 and byte size of the final Setup and update latest.yml for auto-updates.
const hash = crypto.createHash("sha512");
const stream = fs.readFileSync(finalExe);
hash.update(stream);
const sha512 = hash.digest("base64");
const size = stream.length;
const filename = path.basename(finalExe);
const latestYml = [
  `version: ${version}`,
  "files:",
  `  - url: ${filename}`,
  `    sha512: ${sha512}`,
  `    size: ${size}`,
  `path: ${filename}`,
  `sha512: ${sha512}`,
  `releaseDate: '${new Date().toISOString()}'`,
  "",
].join("\n");
fs.writeFileSync(path.join(DIST_DIR, "latest.yml"), latestYml, "utf8");

// Remove intermediate NSIS core artifacts so dist-exe only exposes the final Setup.
for (const leftover of [coreExe, `${coreExe}.blockmap`, asmInfo]) {
  if (fs.existsSync(leftover)) fs.rmSync(leftover, { force: true });
}

console.log(`Custom installer ready: ${filename} (${Math.round(size / (1024 * 1024))} MB)`);
