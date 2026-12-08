const crypto = require("crypto");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist-exe");
const UNPACKED_DIR = path.join(DIST_DIR, "win-unpacked");
const BUILD_DIR = path.join(ROOT, "build");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const version = pkg.version;

if (process.platform !== "win32") {
  console.log("Custom Windows installer skipped outside Windows.");
  process.exit(0);
}

const finalExe = path.join(DIST_DIR, `Stockat-${version}-Setup-x64.exe`);
const uninstallerExe = path.join(UNPACKED_DIR, "Uninstall Stockat.exe");
const payloadZip = path.join(BUILD_DIR, "app-payload.zip");
const logoPng = path.join(ROOT, "public", "logo.png");
const iconIco = path.join(BUILD_DIR, "icon.ico");
const installerCs = path.join(__dirname, "installer-ui.cs");
const uninstallerCs = path.join(__dirname, "uninstaller.cs");

if (!fs.existsSync(path.join(UNPACKED_DIR, "Stockat.exe"))) {
  throw new Error(`Application empaquetée introuvable : ${UNPACKED_DIR}`);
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

/** Writes temporary assembly metadata for the compiled installer/uninstaller executable. */
function writeAssemblyInfo(outPath, title, description) {
  fs.writeFileSync(
    outPath,
    [
      "using System.Reflection;",
      `[assembly: AssemblyTitle("${title}")]`,
      `[assembly: AssemblyDescription("${description}")]`,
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
}

const uninstAsmInfo = path.join(BUILD_DIR, "UninstallerAssemblyInfo.cs");
const instAsmInfo = path.join(BUILD_DIR, "InstallerAssemblyInfo.cs");

// 1. Place a versioned .ico inside resources/ so shortcuts immediately bypass Windows Explorer's icon cache.
const resourcesDir = path.join(UNPACKED_DIR, "resources");
fs.mkdirSync(resourcesDir, { recursive: true });
for (const name of fs.readdirSync(resourcesDir)) {
  if (/^stockat-icon-.*\.ico$/i.test(name)) {
    fs.rmSync(path.join(resourcesDir, name), { force: true });
  }
}
fs.copyFileSync(iconIco, path.join(resourcesDir, `stockat-icon-${version}.ico`));

// 2. Compile the standalone ~20 KB C# uninstaller directly into win-unpacked/Uninstall Stockat.exe.
writeAssemblyInfo(uninstAsmInfo, "Désinstallation de Stockat", "Désinstalleur Windows de Stockat");
console.log(`Compiling Stockat ${version} uninstaller...`);
execFileSync(
  csc,
  [
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/optimize+",
    "/utf8output",
    `/win32icon:${iconIco}`,
    `/out:${uninstallerExe}`,
    `/r:${path.join(wpfDir, "PresentationFramework.dll")}`,
    `/r:${path.join(wpfDir, "PresentationCore.dll")}`,
    `/r:${path.join(wpfDir, "WindowsBase.dll")}`,
    `/r:${path.join(frameworkDir, "System.Xaml.dll")}`,
    uninstallerCs,
    uninstAsmInfo,
  ],
  { stdio: "inherit" },
);

// 3. Compress win-unpacked/ into a single ZIP payload streamed directly by the C# installer.
if (fs.existsSync(payloadZip)) fs.rmSync(payloadZip, { force: true });
console.log(`Packaging Stockat ${version} payload archive...`);
const psScript = [
  "Add-Type -AssemblyName System.IO.Compression.FileSystem",
  "[System.IO.Compression.ZipFile]::CreateFromDirectory($env:STOCKAT_ZIP_SRC, $env:STOCKAT_ZIP_DST, [System.IO.Compression.CompressionLevel]::Optimal, $false)",
].join("; ");
execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
  stdio: "inherit",
  env: {
    ...process.env,
    STOCKAT_ZIP_SRC: UNPACKED_DIR,
    STOCKAT_ZIP_DST: payloadZip,
  },
});

// 4. Compile the standalone C# WPF installer embedding the ZIP payload and pixel logo (zero NSIS).
writeAssemblyInfo(instAsmInfo, "Installation de Stockat", "Installateur Windows de Stockat");
console.log(`Compiling standalone Stockat ${version} installer...`);
execFileSync(
  csc,
  [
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
    `/r:${path.join(frameworkDir, "System.IO.Compression.dll")}`,
    `/r:${path.join(frameworkDir, "System.IO.Compression.FileSystem.dll")}`,
    `/resource:${payloadZip},Stockat.Payload.zip`,
    `/resource:${logoPng},Stockat.Logo.png`,
    installerCs,
    instAsmInfo,
  ],
  { stdio: "inherit" },
);

// 5. Compute SHA-512 and byte size of the final Setup and update latest.yml for auto-updates.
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

// 6. Clean up temporary build files.
for (const leftover of [payloadZip, instAsmInfo, uninstAsmInfo]) {
  if (fs.existsSync(leftover)) fs.rmSync(leftover, { force: true });
}

console.log(`Standalone installer ready: ${filename} (${Math.round(size / (1024 * 1024))} MB)`);
