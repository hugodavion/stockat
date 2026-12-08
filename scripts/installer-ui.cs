using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using Microsoft.Win32;
using WinForms = System.Windows.Forms;

namespace StockatInstaller
{
    internal sealed class InstallDetection
    {
        public string MachineDir = "";
        public string MachineVersion = "";
        public bool MachineRegPresent = false;
        public string UserDir = "";
        public string UserVersion = "";
        public bool HasMachine { get { return !string.IsNullOrEmpty(MachineDir); } }
        public bool HasUser { get { return !string.IsNullOrEmpty(UserDir); } }
        public bool HasDuplicate { get { return HasMachine && HasUser; } }
        public bool IsUpdate { get { return HasMachine || HasUser; } }

        public string DetectedDir
        {
            get
            {
                if (HasMachine) return MachineDir;
                if (HasUser) return UserDir;
                return "";
            }
        }

        public bool IsDetectedRisky
        {
            get
            {
                return !string.IsNullOrEmpty(DetectedDir) && Program.IsRiskySyncFolder(DetectedDir);
            }
        }

        public string RecommendedTargetDir
        {
            get
            {
                if (IsDetectedRisky) return Program.DefaultUserInstallDir();
                if (HasMachine) return MachineDir;
                if (HasUser) return UserDir;
                return Program.DefaultUserInstallDir();
            }
        }

        public bool RecommendedAllUsers
        {
            get
            {
                return HasMachine && !IsDetectedRisky;
            }
        }

        public string DetectedVersion
        {
            get
            {
                if (HasMachine && !string.IsNullOrEmpty(MachineVersion)) return MachineVersion;
                if (!string.IsNullOrEmpty(UserVersion)) return UserVersion;
                return MachineVersion;
            }
        }
    }

    internal sealed class InstallException : Exception
    {
        public string Stage { get; private set; }
        public string FilePath { get; private set; }
        public string UserHint { get; private set; }

        public InstallException(string stage, string message, string filePath, string userHint, Exception inner)
            : base(message, inner)
        {
            Stage = stage ?? "install";
            FilePath = filePath ?? "";
            UserHint = userHint ?? "";
        }
    }

    internal sealed class InstallOptions
    {
        public string TargetDir = "";
        public bool AllUsers = false;
        public bool CreateDesktopShortcut = true;
        public bool Silent = false;
        public bool RelaunchApp = false;
        public bool IsUpdate = false;
        public string UserDesktopDir = "";
        public string UserStartMenuDir = "";
        public List<string> OldDirsToClean = new List<string>();
        public string LogFile = "";
        public string StatusFile = "";
    }

    internal sealed class InstallResult
    {
        public bool Success;
        public string FinalDir = "";
        public string Stage = "";
        public string FailedFile = "";
        public string ErrorMessage = "";
        public string UserHint = "";
        public bool CleanedOldFolder;
        public string LogPath = "";
    }

    internal static class Program
    {
        internal const string AppId = "fr.hugodavion.stockat";
        internal const string NewGuid = "d1724ade-ecf5-5512-a337-b75e9c4851e7";
        internal const string OldGuid = "929933bc-03b3-58be-bbe6-fb552bfcbab4";
        internal const string PayloadResourceName = "Stockat.Payload.zip";
        internal const string LogoResourceName = "Stockat.Logo.png";

        internal static string AppVersion
        {
            get
            {
                var info = Assembly.GetExecutingAssembly()
                    .GetCustomAttribute<AssemblyInformationalVersionAttribute>();
                if (info != null && !string.IsNullOrEmpty(info.InformationalVersion))
                {
                    return info.InformationalVersion;
                }
                var v = Assembly.GetExecutingAssembly().GetName().Version;
                return string.Format("{0}.{1}.{2}", v.Major, v.Minor, v.Build);
            }
        }

        internal static string DefaultUserInstallDir()
        {
            return System.IO.Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs",
                "Stockat"
            );
        }

        internal static string DefaultLogPath()
        {
            return System.IO.Path.Combine(System.IO.Path.GetTempPath(), "Stockat-install.log");
        }

        [STAThread]
        public static int Main(string[] args)
        {
            if (HasFlag(args, "--worker"))
            {
                return RunWorkerMode(args);
            }
            if (HasFlag(args, "--clean-hklm"))
            {
                InstallerEngine.CleanMachineLeftovers();
                return 0;
            }
            if (HasFlag(args, "/S") || HasFlag(args, "--silent") || HasFlag(args, "--updated"))
            {
                return RunSilentAutoUpdate(args);
            }

            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var window = new InstallerWindow();
            app.Run(window);
            return window.ExitCode;
        }

        private static int RunWorkerMode(string[] args)
        {
            var opts = new InstallOptions
            {
                TargetDir = GetArgValue(args, "--target") ?? DefaultUserInstallDir(),
                AllUsers = string.Equals(GetArgValue(args, "--mode"), "all", StringComparison.OrdinalIgnoreCase),
                CreateDesktopShortcut = !string.Equals(GetArgValue(args, "--desktop"), "0", StringComparison.OrdinalIgnoreCase),
                Silent = true,
                RelaunchApp = HasFlag(args, "--force-run"),
                IsUpdate = HasFlag(args, "--is-update"),
                UserDesktopDir = GetArgValue(args, "--desktop-dir") ?? Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                UserStartMenuDir = GetArgValue(args, "--startmenu-dir") ?? Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                LogFile = GetArgValue(args, "--log-file") ?? DefaultLogPath(),
                StatusFile = GetArgValue(args, "--status-file") ?? "",
            };
            var cleanRaw = GetArgValue(args, "--clean-dirs");
            if (!string.IsNullOrEmpty(cleanRaw))
            {
                foreach (var part in cleanRaw.Split('|'))
                {
                    if (!string.IsNullOrWhiteSpace(part)) opts.OldDirsToClean.Add(part.Trim());
                }
            }

            var result = InstallerEngine.Run(opts, (pct, text) =>
            {
                WriteStatusFile(opts.StatusFile, string.Format("PROGRESS|{0}|{1}", pct, SanitizeLine(text)));
            });

            if (result.Success)
            {
                WriteStatusFile(
                    opts.StatusFile,
                    string.Format("OK|{0}|{1}", SanitizeLine(result.FinalDir), result.CleanedOldFolder ? "1" : "0")
                );
                return 0;
            }

            WriteStatusFile(
                opts.StatusFile,
                string.Format(
                    "ERR|{0}|{1}|{2}|{3}",
                    SanitizeLine(result.Stage),
                    SanitizeLine(result.FailedFile),
                    SanitizeLine(result.ErrorMessage),
                    SanitizeLine(result.UserHint)
                )
            );
            return 1;
        }

        private static int RunSilentAutoUpdate(string[] args)
        {
            var detected = DetectExisting();
            var explicitDir = ExtractDParameter(args);
            var targetDir = !string.IsNullOrEmpty(explicitDir)
                ? explicitDir
                : detected.RecommendedTargetDir;
            var allUsers = string.IsNullOrEmpty(explicitDir)
                ? detected.RecommendedAllUsers
                : IsProtectedSystemDir(targetDir);
            var forceRun = HasFlag(args, "--force-run");
            var noDesktop = HasFlag(args, "/NODESKTOP") || HasFlag(args, "--no-desktop");

            var opts = new InstallOptions
            {
                TargetDir = targetDir,
                AllUsers = allUsers,
                CreateDesktopShortcut = !noDesktop,
                Silent = true,
                RelaunchApp = false, // Parent relaunches as current user after worker exits.
                IsUpdate = detected.IsUpdate,
                UserDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                UserStartMenuDir = Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                LogFile = DefaultLogPath(),
            };

            if (detected.HasMachine && !PathsEqual(detected.MachineDir, targetDir))
            {
                opts.OldDirsToClean.Add(detected.MachineDir);
            }
            if (detected.HasUser && !PathsEqual(detected.UserDir, targetDir))
            {
                opts.OldDirsToClean.Add(detected.UserDir);
            }

            bool needsAdmin = NeedsElevationFor(targetDir, allUsers);
            InstallResult result;
            if (needsAdmin && !IsAdministrator())
            {
                result = RunElevatedWorker(opts, null);
            }
            else
            {
                result = InstallerEngine.Run(opts, null);
            }

            if (result.Success && forceRun)
            {
                LaunchInstalledApp(result.FinalDir, "--updated");
            }
            return result.Success ? 0 : 1;
        }

        internal static InstallResult RunElevatedWorker(InstallOptions opts, Action<int, string> onProgress)
        {
            var statusFile = System.IO.Path.Combine(
                System.IO.Path.GetTempPath(),
                string.Format("Stockat-status-{0}-{1}.txt", Process.GetCurrentProcess().Id, Guid.NewGuid().ToString("N").Substring(0, 8))
            );
            opts.StatusFile = statusFile;
            if (string.IsNullOrEmpty(opts.LogFile)) opts.LogFile = DefaultLogPath();

            var argList = new List<string>
            {
                "--worker",
                QuoteArg("--target=" + opts.TargetDir),
                "--mode=" + (opts.AllUsers ? "all" : "user"),
                "--desktop=" + (opts.CreateDesktopShortcut ? "1" : "0"),
                QuoteArg("--desktop-dir=" + opts.UserDesktopDir),
                QuoteArg("--startmenu-dir=" + opts.UserStartMenuDir),
                QuoteArg("--status-file=" + statusFile),
                QuoteArg("--log-file=" + opts.LogFile),
            };
            if (opts.IsUpdate) argList.Add("--is-update");
            if (opts.OldDirsToClean.Count > 0)
            {
                argList.Add(QuoteArg("--clean-dirs=" + string.Join("|", opts.OldDirsToClean)));
            }

            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = Assembly.GetExecutingAssembly().Location,
                    Arguments = string.Join(" ", argList),
                    UseShellExecute = true,
                    Verb = "runas",
                    WindowStyle = ProcessWindowStyle.Hidden,
                };
                using (var proc = Process.Start(psi))
                {
                    if (proc == null)
                    {
                        return new InstallResult
                        {
                            Success = false,
                            Stage = "elevation",
                            ErrorMessage = "Impossible de démarrer le processus administrateur.",
                            LogPath = opts.LogFile,
                        };
                    }

                    string lastRaw = "";
                    while (!proc.WaitForExit(150))
                    {
                        var raw = ReadStatusFile(statusFile);
                        if (!string.IsNullOrEmpty(raw) && raw != lastRaw)
                        {
                            lastRaw = raw;
                            if (raw.StartsWith("PROGRESS|", StringComparison.Ordinal) && onProgress != null)
                            {
                                var parts = raw.Split(new[] { '|' }, 3);
                                int pct;
                                if (parts.Length == 3 && int.TryParse(parts[1], out pct))
                                {
                                    onProgress(pct, parts[2]);
                                }
                            }
                        }
                    }

                    var finalRaw = ReadStatusFile(statusFile);
                    if (!string.IsNullOrEmpty(finalRaw))
                    {
                        if (finalRaw.StartsWith("OK|", StringComparison.Ordinal))
                        {
                            var parts = finalRaw.Split('|');
                            return new InstallResult
                            {
                                Success = true,
                                FinalDir = parts.Length > 1 ? parts[1] : opts.TargetDir,
                                CleanedOldFolder = parts.Length > 2 && parts[2] == "1",
                                LogPath = opts.LogFile,
                            };
                        }
                        if (finalRaw.StartsWith("ERR|", StringComparison.Ordinal))
                        {
                            var parts = finalRaw.Split(new[] { '|' }, 5);
                            return new InstallResult
                            {
                                Success = false,
                                Stage = parts.Length > 1 ? parts[1] : "worker",
                                FailedFile = parts.Length > 2 ? parts[2] : "",
                                ErrorMessage = parts.Length > 3 ? parts[3] : "Erreur inconnue pendant l'installation administrateur.",
                                UserHint = parts.Length > 4 ? parts[4] : "",
                                LogPath = opts.LogFile,
                            };
                        }
                    }

                    if (proc.ExitCode == 0 && File.Exists(System.IO.Path.Combine(opts.TargetDir, "Stockat.exe")))
                    {
                        return new InstallResult { Success = true, FinalDir = opts.TargetDir, LogPath = opts.LogFile };
                    }
                    return new InstallResult
                    {
                        Success = false,
                        Stage = "worker",
                        ErrorMessage = string.Format("Le processus administrateur s'est arrêté de façon inattendue (code {0}).", proc.ExitCode),
                        UserHint = "Vérifiez si votre antivirus a bloqué l'opération ou essayez d'installer dans le dossier standard.",
                        LogPath = opts.LogFile,
                    };
                }
            }
            catch (Win32Exception ex)
            {
                if (ex.NativeErrorCode == 1223)
                {
                    return new InstallResult
                    {
                        Success = false,
                        Stage = "uac",
                        ErrorMessage = "L'autorisation administrateur Windows a été refusée.",
                        UserHint = "Cliquez sur Oui dans la fenêtre Windows, ou installez Stockat dans votre dossier personnel (sans droits administrateur).",
                        LogPath = opts.LogFile,
                    };
                }
                return new InstallResult
                {
                    Success = false,
                    Stage = "elevation",
                    ErrorMessage = "Impossible d'obtenir les droits administrateur : " + ex.Message,
                    LogPath = opts.LogFile,
                };
            }
            finally
            {
                SafeDelete(statusFile);
            }
        }

        internal static void TryBestEffortCleanHklm()
        {
            if (IsAdministrator())
            {
                InstallerEngine.CleanMachineLeftovers();
                return;
            }
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = Assembly.GetExecutingAssembly().Location,
                    Arguments = "--clean-hklm",
                    UseShellExecute = true,
                    Verb = "runas",
                    WindowStyle = ProcessWindowStyle.Hidden,
                };
                using (var proc = Process.Start(psi))
                {
                    if (proc != null) proc.WaitForExit(15000);
                }
            }
            catch { }
        }

        internal static bool NeedsElevationFor(string targetDir, bool allUsers)
        {
            if (allUsers) return true;
            if (IsProtectedSystemDir(targetDir)) return true;
            return false;
        }

        internal static bool IsProtectedSystemDir(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir)) return false;
            var norm = NormalizeDir(dir);
            var roots = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            };
            foreach (var r in roots)
            {
                if (string.IsNullOrEmpty(r)) continue;
                var nr = NormalizeDir(r);
                if (norm.Equals(nr, StringComparison.OrdinalIgnoreCase) ||
                    norm.StartsWith(nr + "\\", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        internal static bool IsRiskySyncFolder(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir)) return false;
            var norm = NormalizeDir(dir);
            if (norm.IndexOf("\\OneDrive", StringComparison.OrdinalIgnoreCase) >= 0) return true;

            var riskyRoots = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
                Environment.GetEnvironmentVariable("OneDrive"),
                Environment.GetEnvironmentVariable("OneDriveConsumer"),
                Environment.GetEnvironmentVariable("OneDriveCommercial"),
            };
            foreach (var r in riskyRoots)
            {
                if (string.IsNullOrEmpty(r)) continue;
                var nr = NormalizeDir(r);
                if (norm.Equals(nr, StringComparison.OrdinalIgnoreCase) ||
                    norm.StartsWith(nr + "\\", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        internal static bool IsAdministrator()
        {
            try
            {
                using (var id = WindowsIdentity.GetCurrent())
                {
                    return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch
            {
                return false;
            }
        }

        internal static InstallDetection DetectExisting()
        {
            var result = new InstallDetection();
            bool machineReg;
            ScanHive(RegistryHive.LocalMachine, out result.MachineDir, out result.MachineVersion, out machineReg);
            result.MachineRegPresent = machineReg;

            if (string.IsNullOrEmpty(result.MachineDir))
            {
                foreach (var root in new[]
                {
                    Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                    Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                })
                {
                    if (string.IsNullOrEmpty(root)) continue;
                    var fallback = System.IO.Path.Combine(root, "Stockat");
                    if (File.Exists(System.IO.Path.Combine(fallback, "Stockat.exe")))
                    {
                        result.MachineDir = fallback;
                        result.MachineVersion = ReadExeVersion(System.IO.Path.Combine(fallback, "Stockat.exe"));
                        break;
                    }
                }
            }

            string userDir;
            string userVer;
            bool userReg;
            ScanHive(RegistryHive.CurrentUser, out userDir, out userVer, out userReg);
            if (string.IsNullOrEmpty(userDir))
            {
                var fallback = DefaultUserInstallDir();
                if (File.Exists(System.IO.Path.Combine(fallback, "Stockat.exe")))
                {
                    userDir = fallback;
                    userVer = ReadExeVersion(System.IO.Path.Combine(fallback, "Stockat.exe"));
                }
            }

            if (!string.IsNullOrEmpty(userDir) && !PathsEqual(userDir, result.MachineDir))
            {
                result.UserDir = userDir;
                result.UserVersion = userVer;
            }

            return result;
        }

        private static void ScanHive(RegistryHive hive, out string foundDir, out string foundVersion, out bool anyRegKey)
        {
            foundDir = "";
            foundVersion = "";
            anyRegKey = false;
            var guids = new[] { NewGuid, OldGuid };

            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (var root = RegistryKey.OpenBaseKey(hive, view))
                    {
                        // 1. Check Software\<NewGuid> and Software\<OldGuid> directly.
                        foreach (var guid in guids)
                        {
                            using (var appKey = root.OpenSubKey(@"Software\" + guid))
                            {
                                if (appKey == null) continue;
                                anyRegKey = true;
                                var loc = (appKey.GetValue("InstallLocation") as string ?? "").TrimEnd('\\');
                                if (string.IsNullOrEmpty(foundDir) && !string.IsNullOrEmpty(loc) &&
                                    File.Exists(System.IO.Path.Combine(loc, "Stockat.exe")))
                                {
                                    foundDir = loc;
                                    foundVersion = ReadExeVersion(System.IO.Path.Combine(loc, "Stockat.exe"));
                                }
                            }
                        }

                        // 2. Check Uninstall registry keys (exact GUIDs or DisplayName starting with Stockat).
                        using (var uninstall = root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (uninstall != null)
                            {
                                foreach (var subName in uninstall.GetSubKeyNames())
                                {
                                    using (var sub = uninstall.OpenSubKey(subName))
                                    {
                                        if (sub == null) continue;
                                        var display = sub.GetValue("DisplayName") as string ?? "";
                                        bool isStockatKey =
                                            display.StartsWith("Stockat", StringComparison.OrdinalIgnoreCase) ||
                                            string.Equals(subName, NewGuid, StringComparison.OrdinalIgnoreCase) ||
                                            string.Equals(subName, OldGuid, StringComparison.OrdinalIgnoreCase);
                                        if (!isStockatKey) continue;

                                        anyRegKey = true;
                                        var loc = (sub.GetValue("InstallLocation") as string ?? "").TrimEnd('\\');
                                        if (string.IsNullOrEmpty(loc))
                                        {
                                            using (var appKey = root.OpenSubKey(@"Software\" + subName))
                                            {
                                                if (appKey != null) loc = (appKey.GetValue("InstallLocation") as string ?? "").TrimEnd('\\');
                                            }
                                        }
                                        if (string.IsNullOrEmpty(loc))
                                        {
                                            var uninst = sub.GetValue("UninstallString") as string ?? "";
                                            loc = ExtractDirFromCommand(uninst);
                                        }
                                        if (!string.IsNullOrEmpty(loc) && File.Exists(System.IO.Path.Combine(loc, "Stockat.exe")))
                                        {
                                            if (string.IsNullOrEmpty(foundDir))
                                            {
                                                foundDir = loc;
                                            }
                                            var dispVer = sub.GetValue("DisplayVersion") as string ?? "";
                                            var exeVer = ReadExeVersion(System.IO.Path.Combine(loc, "Stockat.exe"));
                                            if (string.IsNullOrEmpty(foundVersion))
                                            {
                                                foundVersion = !string.IsNullOrEmpty(exeVer) ? exeVer : dispVer;
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }
        }

        internal static string ReadExeVersion(string exePath)
        {
            try
            {
                if (!File.Exists(exePath)) return "";
                var info = FileVersionInfo.GetVersionInfo(exePath);
                var raw = !string.IsNullOrEmpty(info.ProductVersion) ? info.ProductVersion : info.FileVersion;
                if (string.IsNullOrEmpty(raw)) return "";
                var dash = raw.IndexOf('-');
                if (dash > 0) raw = raw.Substring(0, dash);
                var plus = raw.IndexOf('+');
                if (plus > 0) raw = raw.Substring(0, plus);
                var parts = raw.Split('.');
                if (parts.Length >= 3) return string.Format("{0}.{1}.{2}", parts[0], parts[1], parts[2]);
                return raw;
            }
            catch
            {
                return "";
            }
        }

        internal static BitmapImage LoadEmbeddedLogo()
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(LogoResourceName))
            {
                if (stream == null) return null;
                var bmp = new BitmapImage();
                bmp.BeginInit();
                bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.StreamSource = stream;
                bmp.EndInit();
                bmp.Freeze();
                return bmp;
            }
        }

        internal static void LaunchInstalledApp(string dir, string arguments)
        {
            try
            {
                var exe = System.IO.Path.Combine(dir, "Stockat.exe");
                if (!File.Exists(exe)) return;
                Process.Start(new ProcessStartInfo
                {
                    FileName = exe,
                    Arguments = arguments ?? "",
                    WorkingDirectory = dir,
                    UseShellExecute = true,
                });
            }
            catch { }
        }

        internal static string NormalizeDir(string path)
        {
            if (string.IsNullOrWhiteSpace(path)) return "";
            try
            {
                return System.IO.Path.GetFullPath(path.Trim()).TrimEnd('\\', '/');
            }
            catch
            {
                return path.Trim().TrimEnd('\\', '/');
            }
        }

        internal static bool PathsEqual(string a, string b)
        {
            if (string.IsNullOrEmpty(a) || string.IsNullOrEmpty(b)) return false;
            return string.Equals(NormalizeDir(a), NormalizeDir(b), StringComparison.OrdinalIgnoreCase);
        }

        internal static void SafeDelete(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            try { if (File.Exists(path)) File.Delete(path); } catch { }
        }

        private static string ExtractDirFromCommand(string command)
        {
            if (string.IsNullOrWhiteSpace(command)) return "";
            var trimmed = command.Trim();
            string exe = "";
            if (trimmed.StartsWith("\""))
            {
                var end = trimmed.IndexOf('"', 1);
                if (end > 1) exe = trimmed.Substring(1, end - 1);
            }
            else
            {
                var idx = trimmed.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
                if (idx > 0) exe = trimmed.Substring(0, idx + 4);
            }
            try
            {
                return string.IsNullOrEmpty(exe) ? "" : (System.IO.Path.GetDirectoryName(exe) ?? "").TrimEnd('\\');
            }
            catch
            {
                return "";
            }
        }

        private static bool HasFlag(string[] args, string flag)
        {
            if (args == null) return false;
            foreach (var a in args)
            {
                if (string.Equals(a, flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static string GetArgValue(string[] args, string prefix)
        {
            if (args == null) return null;
            var match = prefix + "=";
            foreach (var a in args)
            {
                if (a != null && a.StartsWith(match, StringComparison.OrdinalIgnoreCase))
                {
                    return a.Substring(match.Length);
                }
            }
            return null;
        }

        private static string ExtractDParameter(string[] args)
        {
            if (args == null) return "";
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] != null && args[i].StartsWith("/D=", StringComparison.OrdinalIgnoreCase))
                {
                    var rest = new List<string> { args[i].Substring(3) };
                    for (int j = i + 1; j < args.Length; j++) rest.Add(args[j]);
                    return string.Join(" ", rest).Trim().Trim('"');
                }
            }
            return "";
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg)) return "\"\"";
            if (arg.IndexOf(' ') < 0 && arg.IndexOf('"') < 0) return arg;
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }

        private static string SanitizeLine(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("\r", " ").Replace("\n", " ").Replace("|", "/");
        }

        private static void WriteStatusFile(string path, string content)
        {
            if (string.IsNullOrEmpty(path)) return;
            try { File.WriteAllText(path, content, Encoding.UTF8); } catch { }
        }

        private static string ReadStatusFile(string path)
        {
            if (string.IsNullOrEmpty(path) || !File.Exists(path)) return "";
            try { return File.ReadAllText(path, Encoding.UTF8).Trim(); } catch { return ""; }
        }
    }

    internal static class InstallerEngine
    {
        private const int SHCNE_ASSOCCHANGED = 0x08000000;

        [DllImport("shell32.dll")]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        private static readonly string[] KnownAppFiles = new[]
        {
            "Stockat.exe",
            "Uninstall Stockat.exe",
            "chrome_100_percent.pak",
            "chrome_200_percent.pak",
            "d3dcompiler_47.dll",
            "dxcompiler.dll",
            "dxil.dll",
            "ffmpeg.dll",
            "icudtl.dat",
            "libEGL.dll",
            "libGLESv2.dll",
            "LICENSE.electron.txt",
            "LICENSES.chromium.html",
            "resources.pak",
            "snapshot_blob.bin",
            "uninstallerIcon.ico",
            "v8_context_snapshot.bin",
            "vk_swiftshader.dll",
            "vk_swiftshader_icd.json",
            "vulkan-1.dll",
        };

        private static readonly string[] KnownAppDirs = new[]
        {
            "locales",
            "resources",
            "swiftshader",
        };

        internal static InstallResult Run(InstallOptions opts, Action<int, string> onProgress)
        {
            var logPath = string.IsNullOrEmpty(opts.LogFile) ? Program.DefaultLogPath() : opts.LogFile;
            var log = new StringBuilder();
            Action<string> trace = msg =>
            {
                log.AppendFormat("[{0:HH:mm:ss}] {1}", DateTime.Now, msg).AppendLine();
                try { File.WriteAllText(logPath, log.ToString(), Encoding.UTF8); } catch { }
            };
            Action<int, string> progress = (pct, text) =>
            {
                if (onProgress != null) onProgress(pct, text);
            };

            trace(string.Format("Stockat installer v{0} start", Program.AppVersion));
            trace("OS=" + Environment.OSVersion);
            trace("IsAdmin=" + Program.IsAdministrator());
            trace("TargetDir=" + opts.TargetDir);
            trace("AllUsers=" + opts.AllUsers);
            trace("Silent=" + opts.Silent);
            trace("OldDirsToClean=" + string.Join("; ", opts.OldDirsToClean));

            try
            {
                // Step 1: Close any running Stockat or stale legacy installers cleanly.
                progress(5, "Fermeture de Stockat si ouvert…");
                trace("stage=close_app");
                CloseRunningApps(trace);

                // Step 2: Check write permission on target folder BEFORE modifying any existing files.
                progress(10, "Vérification des accès au dossier…");
                trace("stage=probe_write");
                var targetDir = Program.NormalizeDir(opts.TargetDir);
                try
                {
                    ProbeWritable(targetDir);
                }
                catch (InstallException)
                {
                    // In silent auto-update, if a OneDrive/Desktop folder is blocked, self-heal to LocalAppData.
                    if (opts.Silent && Program.IsRiskySyncFolder(targetDir))
                    {
                        var fallback = Program.DefaultUserInstallDir();
                        trace("Silent fallback from risky folder to " + fallback);
                        if (!opts.OldDirsToClean.Contains(targetDir)) opts.OldDirsToClean.Add(targetDir);
                        targetDir = fallback;
                        opts.TargetDir = fallback;
                        opts.AllUsers = false;
                        ProbeWritable(targetDir);
                    }
                    else
                    {
                        throw;
                    }
                }

                // Step 3: Stream-extract embedded ZIP payload directly into targetDir with retries.
                progress(14, "Extraction des fichiers de Stockat…");
                trace("stage=extract");
                long totalBytes = ExtractEmbeddedPayload(targetDir, (pct, msg) =>
                {
                    progress(14 + (int)(pct * 0.68), msg);
                }, trace);

                // Step 4: Remove obsolete LLM models (~450 MB from v1.2/1.3) and older versioned icon files.
                progress(84, "Nettoyage des fichiers obsolètes…");
                trace("stage=post_cleanup");
                CleanObsoleteFilesInside(targetDir, trace);

                // Step 5: Verify Stockat.exe is present and matches the new version.
                progress(88, "Vérification de l'installation…");
                trace("stage=verify_exe");
                var exePath = System.IO.Path.Combine(targetDir, "Stockat.exe");
                if (!File.Exists(exePath))
                {
                    throw new InstallException(
                        "verify",
                        "Stockat.exe est introuvable après l'extraction.",
                        exePath,
                        "Votre antivirus (ou Windows Defender) a probablement bloqué ou mis en quarantaine Stockat.exe.",
                        null
                    );
                }
                var diskVer = Program.ReadExeVersion(exePath);
                trace("verifiedExeVersion=" + diskVer);
                if (!string.IsNullOrEmpty(diskVer) &&
                    !string.Equals(diskVer, Program.AppVersion, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InstallException(
                        "verify",
                        string.Format("Stockat.exe est toujours en version {0} au lieu de {1}.", diskVer, Program.AppVersion),
                        exePath,
                        "Un processus ou OneDrive empêche de remplacer Stockat.exe. Essayez d'installer dans le dossier standard.",
                        null
                    );
                }

                // Step 6: Update Windows registry keys (Apps & Features) and clean legacy appId.
                progress(92, "Mise à jour du registre Windows…");
                trace("stage=registry");
                var iconPath = ResolveVersionedIconPath(targetDir, exePath);
                WriteRegistryEntries(targetDir, iconPath, opts.AllUsers, totalBytes, trace);

                // Step 7: Create/refresh Start Menu and Desktop shortcuts with versioned .ico + AppUserModelID.
                progress(95, "Mise à jour des raccourcis et de l'icône…");
                trace("stage=shortcuts");
                UpdateShortcuts(targetDir, exePath, iconPath, opts, trace);

                // Step 8: Safely remove ONLY known Stockat files from old/migrated/duplicate directories.
                bool cleanedAny = false;
                if (opts.OldDirsToClean.Count > 0)
                {
                    progress(98, "Nettoyage de l'ancien dossier…");
                    trace("stage=clean_old_dirs");
                    foreach (var oldDir in opts.OldDirsToClean)
                    {
                        if (CleanOldAppFolderSafely(oldDir, targetDir, trace))
                        {
                            cleanedAny = true;
                        }
                    }
                }

                progress(100, "Installation terminée.");
                trace("stage=done");
                return new InstallResult
                {
                    Success = true,
                    FinalDir = targetDir,
                    CleanedOldFolder = cleanedAny,
                    LogPath = logPath,
                };
            }
            catch (InstallException ex)
            {
                trace(string.Format("FAILED stage={0} file={1} msg={2}", ex.Stage, ex.FilePath, ex.Message));
                if (ex.InnerException != null) trace("Inner=" + ex.InnerException);
                return new InstallResult
                {
                    Success = false,
                    Stage = ex.Stage,
                    FailedFile = ex.FilePath,
                    ErrorMessage = ex.Message,
                    UserHint = ex.UserHint,
                    LogPath = logPath,
                };
            }
            catch (Exception ex)
            {
                trace("FAILED unexpected: " + ex);
                return new InstallResult
                {
                    Success = false,
                    Stage = "unexpected",
                    ErrorMessage = ex.Message,
                    UserHint = "Copiez le rapport ci-dessous pour identifier précisément la cause.",
                    LogPath = logPath,
                };
            }
        }

        private static void CloseRunningApps(Action<string> trace)
        {
            var running = Process.GetProcessesByName("Stockat");
            if (running.Length > 0)
            {
                trace("Found running Stockat processes: " + running.Length);
                foreach (var p in running)
                {
                    try { p.CloseMainWindow(); } catch { }
                }
                var deadline = DateTime.UtcNow.AddSeconds(5);
                while (DateTime.UtcNow < deadline)
                {
                    if (Process.GetProcessesByName("Stockat").Length == 0) break;
                    Thread.Sleep(250);
                }
                foreach (var p in Process.GetProcessesByName("Stockat"))
                {
                    try
                    {
                        if (!p.HasExited)
                        {
                            trace("Force-killing Stockat PID=" + p.Id);
                            p.Kill();
                            p.WaitForExit(3000);
                        }
                    }
                    catch (Exception ex)
                    {
                        trace("Could not kill Stockat PID=" + p.Id + ": " + ex.Message);
                    }
                }
                Thread.Sleep(400);
            }

            // Also terminate any stuck legacy NSIS uninstaller processes.
            foreach (var procName in new[] { "Uninstall Stockat", "old-uninstaller" })
            {
                foreach (var p in Process.GetProcessesByName(procName))
                {
                    try { if (!p.HasExited) p.Kill(); } catch { }
                }
            }

            if (Process.GetProcessesByName("Stockat").Length > 0)
            {
                throw new InstallException(
                    "close_app",
                    "Stockat est toujours en cours d'exécution et n'a pas pu être fermé automatiquement.",
                    "Stockat.exe",
                    "Fermez Stockat manuellement (ou via le Gestionnaire des tâches) puis cliquez sur Réessayer.",
                    null
                );
            }
        }

        private static void ProbeWritable(string targetDir)
        {
            if (string.IsNullOrWhiteSpace(targetDir))
            {
                throw new InstallException("probe", "Le dossier d'installation est vide.", "", "Choisissez un dossier d'installation valide.", null);
            }
            var probe = System.IO.Path.Combine(targetDir, ".stockat-write-test.tmp");
            try
            {
                Directory.CreateDirectory(targetDir);
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
            }
            catch (UnauthorizedAccessException ex)
            {
                var hint = Program.IsRiskySyncFolder(targetDir)
                    ? "Windows (Protection contre les ransomwares ou OneDrive) bloque l'écriture sur le Bureau. Cliquez sur « Installer dans le dossier standard »."
                    : "Les droits d'écriture dans ce dossier ont été refusés. Essayez le dossier standard ou relancez en administrateur.";
                throw new InstallException("probe", "Impossible d'écrire dans le dossier : " + targetDir, targetDir, hint, ex);
            }
            catch (IOException ex)
            {
                var hint = Program.IsRiskySyncFolder(targetDir)
                    ? "OneDrive ou l'Explorateur verrouille ce dossier. Cliquez sur « Installer dans le dossier standard »."
                    : "Le dossier est inaccessible ou verrouillé : " + ex.Message;
                throw new InstallException("probe", "Accès impossible au dossier : " + ex.Message, targetDir, hint, ex);
            }
        }

        private static long ExtractEmbeddedPayload(string targetDir, Action<int, string> onProgress, Action<string> trace)
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(Program.PayloadResourceName))
            {
                if (stream == null)
                {
                    throw new InstallException("extract", "Archive interne de Stockat introuvable dans l'installateur.", "", "Retéléchargez l'installateur depuis GitHub.", null);
                }

                var fullTarget = Program.NormalizeDir(targetDir);
                var fullTargetWithSep = fullTarget + System.IO.Path.DirectorySeparatorChar;

                using (var archive = new ZipArchive(stream, ZipArchiveMode.Read, false))
                {
                    long totalUncompressed = 0;
                    int fileCount = 0;
                    foreach (var entry in archive.Entries)
                    {
                        if (!string.IsNullOrEmpty(entry.Name))
                        {
                            totalUncompressed += entry.Length;
                            fileCount++;
                        }
                    }

                    // Check available disk space before extracting (require total + 50 MB buffer).
                    CheckDiskSpace(fullTarget, totalUncompressed + 50L * 1024 * 1024, trace);
                    trace(string.Format("Payload files={0} uncompressedBytes={1}", fileCount, totalUncompressed));

                    int processed = 0;
                    int lastPct = -1;
                    foreach (var entry in archive.Entries)
                    {
                        var relative = entry.FullName.Replace('/', System.IO.Path.DirectorySeparatorChar);
                        var destPath = System.IO.Path.GetFullPath(System.IO.Path.Combine(fullTarget, relative));

                        // Zip-Slip guard: never allow an archive entry to write outside targetDir.
                        if (!destPath.StartsWith(fullTargetWithSep, StringComparison.OrdinalIgnoreCase) &&
                            !destPath.Equals(fullTarget, StringComparison.OrdinalIgnoreCase))
                        {
                            throw new InstallException("extract", "Chemin invalide dans l'archive : " + entry.FullName, entry.FullName, "", null);
                        }

                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destPath);
                            continue;
                        }

                        var parent = System.IO.Path.GetDirectoryName(destPath);
                        if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

                        ExtractEntryWithRetry(entry, destPath, targetDir, trace);
                        processed++;

                        int pct = fileCount > 0 ? (processed * 100) / fileCount : 100;
                        if (pct != lastPct)
                        {
                            lastPct = pct;
                            onProgress(pct, string.Format("Copie des fichiers de Stockat… {0} %", pct));
                        }
                    }
                    return totalUncompressed;
                }
            }
        }

        private static void CheckDiskSpace(string targetDir, long requiredBytes, Action<string> trace)
        {
            try
            {
                var root = System.IO.Path.GetPathRoot(targetDir);
                if (string.IsNullOrEmpty(root)) return;
                var drive = new DriveInfo(root);
                if (drive.IsReady && drive.AvailableFreeSpace < requiredBytes)
                {
                    long needMb = requiredBytes / (1024 * 1024);
                    long freeMb = drive.AvailableFreeSpace / (1024 * 1024);
                    throw new InstallException(
                        "disk_space",
                        string.Format("Espace disque insuffisant sur {0} ({1} Mo libres, {2} Mo nécessaires).", root, freeMb, needMb),
                        root,
                        "Libérez un peu d'espace disque puis cliquez sur Réessayer.",
                        null
                    );
                }
            }
            catch (InstallException)
            {
                throw;
            }
            catch (Exception ex)
            {
                trace("Disk space check skipped: " + ex.Message);
            }
        }

        private static void ExtractEntryWithRetry(ZipArchiveEntry entry, string destPath, string targetDir, Action<string> trace)
        {
            const int maxAttempts = 6;
            for (int attempt = 1; attempt <= maxAttempts; attempt++)
            {
                try
                {
                    if (File.Exists(destPath))
                    {
                        var attrs = File.GetAttributes(destPath);
                        if ((attrs & FileAttributes.ReadOnly) != 0)
                        {
                            File.SetAttributes(destPath, attrs & ~FileAttributes.ReadOnly);
                        }
                    }
                    using (var src = entry.Open())
                    using (var dst = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        src.CopyTo(dst);
                    }
                    return;
                }
                catch (UnauthorizedAccessException ex)
                {
                    if (attempt < maxAttempts)
                    {
                        Thread.Sleep(attempt * 300);
                        continue;
                    }
                    var hint = Program.IsRiskySyncFolder(targetDir)
                        ? "OneDrive ou la protection Windows Defender du Bureau bloque ce fichier. Cliquez sur « Installer dans le dossier standard »."
                        : "Un programme (antivirus ou Stockat) empêche l'écriture de ce fichier.";
                    throw new InstallException(
                        "extract",
                        string.Format("Accès refusé sur « {0} » : {1}", entry.Name, ex.Message),
                        destPath,
                        hint,
                        ex
                    );
                }
                catch (IOException ex)
                {
                    if (attempt < maxAttempts)
                    {
                        trace(string.Format("Retry {0}/{1} for {2}: {3}", attempt, maxAttempts, entry.Name, ex.Message));
                        Thread.Sleep(attempt * 400);
                        continue;
                    }
                    var hint = Program.IsRiskySyncFolder(targetDir)
                        ? "Ce fichier est verrouillé (OneDrive ou fenêtre ouverte). Cliquez sur « Installer dans le dossier standard »."
                        : "Ce fichier est verrouillé par un autre programme. Fermez Stockat (ou redémarrez l'ordinateur) puis réessayez.";
                    throw new InstallException(
                        "extract",
                        string.Format("Impossible de remplacer « {0} » : {1}", entry.Name, ex.Message),
                        destPath,
                        hint,
                        ex
                    );
                }
            }
        }

        private static void CleanObsoleteFilesInside(string targetDir, Action<string> trace)
        {
            // Free ~450 MB of obsolete LLM model files left behind by v1.2 / v1.3 installs.
            var llmDir = System.IO.Path.Combine(targetDir, "resources", "llm");
            if (Directory.Exists(llmDir))
            {
                try
                {
                    Directory.Delete(llmDir, true);
                    trace("Removed obsolete resources\\llm");
                }
                catch (Exception ex)
                {
                    trace("Could not remove resources\\llm: " + ex.Message);
                }
            }

            // Remove old versioned icon files from previous versions so only the current icon remains.
            var resDir = System.IO.Path.Combine(targetDir, "resources");
            var currentIconName = string.Format("stockat-icon-{0}.ico", Program.AppVersion);
            if (Directory.Exists(resDir))
            {
                try
                {
                    foreach (var file in Directory.GetFiles(resDir, "stockat-icon-*.ico"))
                    {
                        if (!string.Equals(System.IO.Path.GetFileName(file), currentIconName, StringComparison.OrdinalIgnoreCase))
                        {
                            Program.SafeDelete(file);
                        }
                    }
                }
                catch { }
            }
        }

        private static string ResolveVersionedIconPath(string targetDir, string exePath)
        {
            var versioned = System.IO.Path.Combine(targetDir, "resources", string.Format("stockat-icon-{0}.ico", Program.AppVersion));
            return File.Exists(versioned) ? versioned : exePath;
        }

        private static void WriteRegistryEntries(string targetDir, string iconPath, bool allUsers, long totalBytes, Action<string> trace)
        {
            var hive = allUsers ? RegistryHive.LocalMachine : RegistryHive.CurrentUser;
            try
            {
                using (var root = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                {
                    using (var appKey = root.CreateSubKey(@"Software\" + Program.NewGuid))
                    {
                        if (appKey != null)
                        {
                            appKey.SetValue("InstallLocation", targetDir, RegistryValueKind.String);
                            appKey.SetValue("KeepShortcuts", "true", RegistryValueKind.String);
                            appKey.SetValue("ShortcutName", "Stockat", RegistryValueKind.String);
                        }
                    }

                    var uninstExe = System.IO.Path.Combine(targetDir, "Uninstall Stockat.exe");
                    using (var uninstKey = root.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Program.NewGuid))
                    {
                        if (uninstKey != null)
                        {
                            uninstKey.SetValue("DisplayName", "Stockat", RegistryValueKind.String);
                            uninstKey.SetValue("DisplayVersion", Program.AppVersion, RegistryValueKind.String);
                            uninstKey.SetValue("Publisher", "Hugo Davion", RegistryValueKind.String);
                            uninstKey.SetValue("InstallLocation", targetDir, RegistryValueKind.String);
                            uninstKey.SetValue("DisplayIcon", iconPath + ",0", RegistryValueKind.String);
                            uninstKey.SetValue("UninstallString", "\"" + uninstExe + "\"", RegistryValueKind.String);
                            uninstKey.SetValue("QuietUninstallString", "\"" + uninstExe + "\" /S", RegistryValueKind.String);
                            uninstKey.SetValue("NoModify", 1, RegistryValueKind.DWord);
                            uninstKey.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                            uninstKey.SetValue("EstimatedSize", (int)Math.Max(1, totalBytes / 1024), RegistryValueKind.DWord);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                trace("Warning writing registry: " + ex.Message);
            }

            // Always remove legacy fr.dariohd.comptoir keys from HKCU (and HKLM when admin).
            DeleteKeysForGuids(RegistryHive.CurrentUser, new[] { Program.OldGuid });
            if (allUsers)
            {
                // Avoid duplicate per-user entry when installed per-machine.
                DeleteKeysForGuids(RegistryHive.CurrentUser, new[] { Program.NewGuid });
            }
            if (Program.IsAdministrator())
            {
                DeleteKeysForGuids(RegistryHive.LocalMachine, new[] { Program.OldGuid });
                if (!allUsers)
                {
                    DeleteKeysForGuids(RegistryHive.LocalMachine, new[] { Program.NewGuid });
                }
            }
        }

        internal static void CleanMachineLeftovers()
        {
            if (!Program.IsAdministrator()) return;
            DeleteKeysForGuids(RegistryHive.LocalMachine, new[] { Program.NewGuid, Program.OldGuid });
            Program.SafeDelete(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "Stockat.lnk"));
            Program.SafeDelete(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "Stockat.lnk"));
            try { SHChangeNotify(SHCNE_ASSOCCHANGED, 0, IntPtr.Zero, IntPtr.Zero); } catch { }
        }

        private static void DeleteKeysForGuids(RegistryHive hive, string[] guids)
        {
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (var root = RegistryKey.OpenBaseKey(hive, view))
                    {
                        foreach (var guid in guids)
                        {
                            try { root.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + guid, false); } catch { }
                            try { root.DeleteSubKeyTree(@"Software\" + guid, false); } catch { }
                        }
                    }
                }
                catch { }
            }
        }

        private static void UpdateShortcuts(string targetDir, string exePath, string iconPath, InstallOptions opts, Action<string> trace)
        {
            var startMenuDir = opts.AllUsers
                ? Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms)
                : (!string.IsNullOrEmpty(opts.UserStartMenuDir) ? opts.UserStartMenuDir : Environment.GetFolderPath(Environment.SpecialFolder.Programs));
            var desktopDir = opts.AllUsers
                ? Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory)
                : (!string.IsNullOrEmpty(opts.UserDesktopDir) ? opts.UserDesktopDir : Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));

            var startMenuLink = System.IO.Path.Combine(startMenuDir, "Stockat.lnk");
            var desktopLink = System.IO.Path.Combine(desktopDir, "Stockat.lnk");

            // Remove duplicate shortcuts in the other scope when possible.
            if (opts.AllUsers && !string.IsNullOrEmpty(opts.UserDesktopDir))
            {
                Program.SafeDelete(System.IO.Path.Combine(opts.UserDesktopDir, "Stockat.lnk"));
            }
            if (opts.AllUsers && !string.IsNullOrEmpty(opts.UserStartMenuDir))
            {
                Program.SafeDelete(System.IO.Path.Combine(opts.UserStartMenuDir, "Stockat.lnk"));
            }
            if (!opts.AllUsers && Program.IsAdministrator())
            {
                Program.SafeDelete(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "Stockat.lnk"));
                Program.SafeDelete(System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "Stockat.lnk"));
            }

            try
            {
                ShortcutHelper.CreateShortcut(startMenuLink, exePath, targetDir, iconPath, "Stockat — Gestion de stock et ventes", Program.AppId);
                trace("StartMenu shortcut created: " + startMenuLink);
            }
            catch (Exception ex)
            {
                trace("Warning StartMenu shortcut: " + ex.Message);
            }

            if (opts.CreateDesktopShortcut)
            {
                try
                {
                    ShortcutHelper.CreateShortcut(desktopLink, exePath, targetDir, iconPath, "Stockat — Gestion de stock et ventes", Program.AppId);
                    trace("Desktop shortcut created: " + desktopLink);
                }
                catch (Exception ex)
                {
                    trace("Warning Desktop shortcut: " + ex.Message);
                }
            }
            else
            {
                Program.SafeDelete(desktopLink);
            }

            // Ask Windows Shell to refresh icons immediately.
            try { SHChangeNotify(SHCNE_ASSOCCHANGED, 0, IntPtr.Zero, IntPtr.Zero); } catch { }
            try
            {
                var ie4uinit = System.IO.Path.Combine(Environment.SystemDirectory, "ie4uinit.exe");
                if (File.Exists(ie4uinit))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = ie4uinit,
                        Arguments = "-show",
                        CreateNoWindow = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                        UseShellExecute = false,
                    });
                }
            }
            catch { }
        }

        // Removes ONLY known Stockat program files from an obsolete folder (never deletes user documents).
        private static bool CleanOldAppFolderSafely(string oldDir, string targetDir, Action<string> trace)
        {
            if (string.IsNullOrWhiteSpace(oldDir) || Program.PathsEqual(oldDir, targetDir)) return false;
            var norm = Program.NormalizeDir(oldDir);
            if (!Directory.Exists(norm)) return false;
            if (!IsSafeOldAppFolder(norm))
            {
                trace("Skipped unsafe cleanup path: " + norm);
                return false;
            }

            bool removedAny = false;
            foreach (var name in KnownAppFiles)
            {
                var full = System.IO.Path.Combine(norm, name);
                try
                {
                    if (File.Exists(full))
                    {
                        File.SetAttributes(full, FileAttributes.Normal);
                        File.Delete(full);
                        removedAny = true;
                    }
                }
                catch (Exception ex)
                {
                    trace("Non-fatal cleanup skip " + name + ": " + ex.Message);
                }
            }
            foreach (var dirName in KnownAppDirs)
            {
                var full = System.IO.Path.Combine(norm, dirName);
                try
                {
                    if (Directory.Exists(full))
                    {
                        Directory.Delete(full, true);
                        removedAny = true;
                    }
                }
                catch (Exception ex)
                {
                    trace("Non-fatal cleanup skip dir " + dirName + ": " + ex.Message);
                }
            }

            // Only remove the parent folder itself if it is completely empty (preserves any personal file).
            try
            {
                if (Directory.GetFileSystemEntries(norm).Length == 0)
                {
                    Directory.Delete(norm, false);
                    trace("Removed empty old folder: " + norm);
                }
                else
                {
                    trace("Kept old folder because non-Stockat files remain: " + norm);
                }
            }
            catch (Exception ex)
            {
                trace("Could not remove old folder itself: " + ex.Message);
            }
            return removedAny;
        }

        private static bool IsSafeOldAppFolder(string norm)
        {
            if (norm.Length <= 3) return false;
            if (norm.IndexOf("Le Comptoir", StringComparison.OrdinalIgnoreCase) >= 0) return false;
            if (norm.IndexOf("sauvegardes", StringComparison.OrdinalIgnoreCase) >= 0) return false;

            var forbiddenRoots = new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
                Environment.GetEnvironmentVariable("OneDrive"),
            };
            foreach (var f in forbiddenRoots)
            {
                if (!string.IsNullOrEmpty(f) && Program.PathsEqual(norm, f)) return false;
            }

            // Must look unmistakably like a Stockat Electron installation directory.
            return File.Exists(System.IO.Path.Combine(norm, "Stockat.exe")) &&
                   File.Exists(System.IO.Path.Combine(norm, "resources", "app.asar"));
        }
    }

    internal static class ShortcutHelper
    {
        [ComImport]
        [Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink { }

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("000214F9-0000-0000-C000-000000000046")]
        private interface IShellLinkW
        {
            void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cchMaxPath, IntPtr pfd, uint fFlags);
            void GetIDList(out IntPtr ppidl);
            void SetIDList(IntPtr pidl);
            void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cchMaxName);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
            void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cchMaxPath);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
            void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cchMaxPath);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
            void GetHotkey(out short pwHotkey);
            void SetHotkey(short wHotkey);
            void GetShowCmd(out int piShowCmd);
            void SetShowCmd(int iShowCmd);
            void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cchIconPath, out int piIcon);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
            void Resolve(IntPtr hwnd, uint fFlags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
        }

        [StructLayout(LayoutKind.Sequential, Pack = 4)]
        private struct PROPERTYKEY
        {
            public Guid fmtid;
            public uint pid;
        }

        [StructLayout(LayoutKind.Explicit, Size = 24)]
        private struct PROPVARIANT
        {
            [FieldOffset(0)] public ushort vt;
            [FieldOffset(8)] public IntPtr pointerValue;
        }

        [ComImport]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
        private interface IPropertyStore
        {
            uint GetCount(out uint propertyCount);
            uint GetAt(uint propertyIndex, out PROPERTYKEY key);
            uint GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
            uint SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
            uint Commit();
        }

        [DllImport("ole32.dll")]
        private static extern int PropVariantClear(ref PROPVARIANT pvar);

        private static readonly PROPERTYKEY PKEY_AppUserModel_ID = new PROPERTYKEY
        {
            fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),
            pid = 5,
        };

        internal static void CreateShortcut(string linkPath, string targetPath, string workingDir, string iconPath, string description, string appUserModelId)
        {
            var parent = System.IO.Path.GetDirectoryName(linkPath);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);

            // Delete existing shortcut first so Windows re-reads the new icon reference cleanly.
            if (File.Exists(linkPath))
            {
                try { File.Delete(linkPath); } catch { }
            }

            var shellLink = new ShellLink();
            try
            {
                var link = (IShellLinkW)shellLink;
                link.SetPath(targetPath);
                link.SetWorkingDirectory(workingDir);
                link.SetDescription(description);
                link.SetIconLocation(iconPath, 0);

                if (!string.IsNullOrEmpty(appUserModelId))
                {
                    var store = (IPropertyStore)shellLink;
                    var key = PKEY_AppUserModel_ID;
                    var pv = new PROPVARIANT
                    {
                        vt = 31, // VT_LPWSTR
                        pointerValue = Marshal.StringToCoTaskMemUni(appUserModelId),
                    };
                    try
                    {
                        store.SetValue(ref key, ref pv);
                        store.Commit();
                    }
                    finally
                    {
                        PropVariantClear(ref pv);
                    }
                }

                var file = (IPersistFile)shellLink;
                file.Save(linkPath, false);
            }
            finally
            {
                Marshal.FinalReleaseComObject(shellLink);
            }
        }
    }

    internal sealed class InstallerWindow : Window
    {
        private static readonly SolidColorBrush BrushHeader = HexBrush("#241C16");
        private static readonly SolidColorBrush BrushGold = HexBrush("#C4A574");
        private static readonly SolidColorBrush BrushBurgundy = HexBrush("#6C242E");
        private static readonly SolidColorBrush BrushBurgundyHover = HexBrush("#832D39");
        private static readonly SolidColorBrush BrushBg = HexBrush("#F6F1EA");
        private static readonly SolidColorBrush BrushCard = HexBrush("#FFFFFF");
        private static readonly SolidColorBrush BrushInk = HexBrush("#2A211B");
        private static readonly SolidColorBrush BrushMuted = HexBrush("#6B5D52");
        private static readonly SolidColorBrush BrushBorder = HexBrush("#E2D7CA");
        private static readonly SolidColorBrush BrushCream = HexBrush("#F7EFE6");
        private static readonly SolidColorBrush BrushCreamMuted = HexBrush("#D8C9B6");
        private static readonly SolidColorBrush BrushSoftTag = HexBrush("#EFE5D8");
        private static readonly SolidColorBrush BrushSuccess = HexBrush("#2F6B48");
        private static readonly SolidColorBrush BrushWarnBg = HexBrush("#FFF7EA");
        private static readonly SolidColorBrush BrushWarnBorder = HexBrush("#C88A32");
        private static readonly SolidColorBrush BrushWarnInk = HexBrush("#6B4208");

        private readonly InstallDetection _detected;
        private readonly Grid _bodyHost;
        private string _targetDir;
        private bool _allUsers;
        private CheckBox _desktopCheckbox;
        private CheckBox _launchCheckbox;
        private TextBox _pathBox;
        private TextBlock _progressLabel;
        private ProgressBar _progressBar;
        private bool _isBusy;

        public int ExitCode { get; private set; }

        public InstallerWindow()
        {
            _detected = Program.DetectExisting();
            _targetDir = _detected.RecommendedTargetDir;
            _allUsers = _detected.RecommendedAllUsers;

            Title = "Installation de Stockat " + Program.AppVersion;
            Width = 576;
            Height = 474;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.NoResize;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            FontFamily = new FontFamily("Segoe UI");

            var logo = Program.LoadEmbeddedLogo();
            if (logo != null) Icon = logo;

            var outer = new Border
            {
                Margin = new Thickness(12),
                CornerRadius = new CornerRadius(14),
                Background = BrushBg,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                Effect = new DropShadowEffect
                {
                    Color = Colors.Black,
                    Opacity = 0.24,
                    BlurRadius = 20,
                    ShadowDepth = 4,
                },
            };

            var root = new DockPanel { LastChildFill = true };
            var header = BuildHeader(logo);
            DockPanel.SetDock(header, Dock.Top);
            root.Children.Add(header);

            var accent = new Border { Height = 3, Background = BrushBurgundy };
            DockPanel.SetDock(accent, Dock.Top);
            root.Children.Add(accent);

            _bodyHost = new Grid { Margin = new Thickness(24, 18, 24, 18) };
            root.Children.Add(_bodyHost);

            outer.Child = root;
            Content = outer;

            ShowWelcomeView();
        }

        private UIElement BuildHeader(BitmapImage logo)
        {
            var header = new Border
            {
                Background = BrushHeader,
                CornerRadius = new CornerRadius(13, 13, 0, 0),
                Padding = new Thickness(20, 14, 14, 14),
            };
            header.MouseLeftButtonDown += (s, e) =>
            {
                if (e.ButtonState == MouseButtonState.Pressed) DragMove();
            };

            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            if (logo != null)
            {
                var img = new Image
                {
                    Source = logo,
                    Width = 50,
                    Height = 50,
                    Margin = new Thickness(0, 0, 14, 0),
                    VerticalAlignment = VerticalAlignment.Center,
                };
                RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.NearestNeighbor);
                Grid.SetColumn(img, 0);
                grid.Children.Add(img);
            }

            var titleStack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            var titleRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            titleRow.Children.Add(new TextBlock
            {
                Text = "Stockat",
                FontFamily = new FontFamily("Georgia"),
                FontSize = 22,
                FontWeight = FontWeights.Bold,
                Foreground = BrushCream,
                VerticalAlignment = VerticalAlignment.Center,
            });

            var badge = new Border
            {
                Background = HexBrush("#382B22"),
                BorderBrush = BrushGold,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(8, 2, 8, 2),
                Margin = new Thickness(10, 2, 0, 0),
                VerticalAlignment = VerticalAlignment.Center,
                Child = new TextBlock
                {
                    Text = "v" + Program.AppVersion,
                    FontSize = 11.5,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = BrushGold,
                },
            };
            titleRow.Children.Add(badge);
            titleStack.Children.Add(titleRow);

            titleStack.Children.Add(new TextBlock
            {
                Text = "Gestion de stock & ventes · 100 % local",
                FontSize = 12,
                Foreground = BrushCreamMuted,
                Margin = new Thickness(0, 2, 0, 0),
            });
            Grid.SetColumn(titleStack, 1);
            grid.Children.Add(titleStack);

            var controls = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Top,
            };
            var minBtn = MakeTitleButton("—", "Réduire", () => WindowState = WindowState.Minimized);
            var closeBtn = MakeTitleButton("✕", "Fermer", () => { if (!_isBusy) { ExitCode = 0; Close(); } });
            controls.Children.Add(minBtn);
            controls.Children.Add(closeBtn);
            Grid.SetColumn(controls, 2);
            grid.Children.Add(controls);

            header.Child = grid;
            return header;
        }

        private void ShowWelcomeView()
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            var actions = new Grid { Margin = new Thickness(0, 14, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var cancelBtn = MakeSecondaryButton("Annuler", () => { ExitCode = 0; Close(); });
            cancelBtn.HorizontalAlignment = HorizontalAlignment.Left;
            Grid.SetColumn(cancelBtn, 0);
            actions.Children.Add(cancelBtn);

            var primaryLabel = _detected.IsDetectedRisky
                ? "Migrer et mettre à jour"
                : (_detected.IsUpdate ? "Mettre à jour" : "Installer Stockat");
            var installBtn = MakePrimaryButton(primaryLabel, () => StartInstallation());
            Grid.SetColumn(installBtn, 1);
            actions.Children.Add(installBtn);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            var content = new StackPanel();

            // Status card
            var card = new Border
            {
                Background = _detected.IsDetectedRisky ? BrushWarnBg : BrushCard,
                BorderBrush = _detected.IsDetectedRisky ? BrushWarnBorder : BrushBorder,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 12, 16, 12),
                Margin = new Thickness(0, 0, 0, 12),
            };
            var cardStack = new StackPanel();
            string headline;
            string detail;
            if (_detected.IsDetectedRisky)
            {
                headline = string.IsNullOrEmpty(_detected.DetectedVersion)
                    ? "Installation sur le Bureau / OneDrive détectée"
                    : string.Format("Stockat {0} détecté sur le Bureau / OneDrive", _detected.DetectedVersion);
                detail = string.Format(
                    "Le dossier actuel ({0}) est synchronisé par OneDrive ou sur le Bureau, ce qui bloque souvent les mises à jour Windows. Stockat {1} va s'installer proprement dans votre dossier d'applications local et mettre à jour vos raccourcis.",
                    _detected.DetectedDir,
                    Program.AppVersion
                );
            }
            else if (_detected.HasDuplicate)
            {
                headline = "Deux installations de Stockat détectées";
                detail = string.Format(
                    "L'installation va nettoyer l'ancien doublon et installer proprement Stockat {0}.",
                    Program.AppVersion
                );
            }
            else if (_detected.IsUpdate)
            {
                if (string.Equals(_detected.DetectedVersion, Program.AppVersion, StringComparison.OrdinalIgnoreCase))
                {
                    headline = string.Format("Stockat {0} est déjà installé", Program.AppVersion);
                    detail = "Continuer réinstalle proprement le programme et rafraîchit les raccourcis.";
                }
                else
                {
                    headline = string.IsNullOrEmpty(_detected.DetectedVersion)
                        ? "Mise à jour de Stockat"
                        : string.Format("Mise à jour de Stockat {0} vers {1}", _detected.DetectedVersion, Program.AppVersion);
                    detail = _allUsers
                        ? "L'installation existante dans Program Files va être remplacée (l'autorisation administrateur Windows sera demandée)."
                        : "L'installation existante va être mise à jour directement, sans redémarrage.";
                }
            }
            else
            {
                headline = string.Format("Installer Stockat {0}", Program.AppVersion);
                detail = "Stockat sera installé pour votre session Windows, sans droits administrateur nécessaires.";
            }

            cardStack.Children.Add(new TextBlock
            {
                Text = headline,
                FontSize = 14.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = _detected.IsDetectedRisky ? BrushWarnInk : BrushInk,
                TextWrapping = TextWrapping.Wrap,
            });
            cardStack.Children.Add(new TextBlock
            {
                Text = detail,
                FontSize = 12.2,
                Foreground = _detected.IsDetectedRisky ? BrushWarnInk : BrushMuted,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 5, 0, 0),
                LineHeight = 17.5,
            });
            card.Child = cardStack;
            content.Children.Add(card);

            // Target directory picker
            content.Children.Add(new TextBlock
            {
                Text = "Dossier d'installation",
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushMuted,
                Margin = new Thickness(2, 0, 0, 5),
            });

            var dirRow = new Grid { Margin = new Thickness(0, 0, 0, 12) };
            dirRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            dirRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _pathBox = new TextBox
            {
                Text = _targetDir,
                IsReadOnly = true,
                Padding = new Thickness(10, 7, 10, 7),
                FontSize = 12.2,
                Background = BrushCard,
                Foreground = BrushInk,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                VerticalContentAlignment = VerticalAlignment.Center,
            };
            Grid.SetColumn(_pathBox, 0);
            dirRow.Children.Add(_pathBox);

            var browseBtn = MakeSecondaryButton("Parcourir…", () =>
            {
                using (var dlg = new WinForms.FolderBrowserDialog())
                {
                    dlg.Description = "Choisir le dossier d'installation de Stockat";
                    dlg.SelectedPath = _targetDir;
                    if (dlg.ShowDialog() == WinForms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                    {
                        var chosen = dlg.SelectedPath.TrimEnd('\\');
                        if (!chosen.EndsWith("\\Stockat", StringComparison.OrdinalIgnoreCase) &&
                            !chosen.Equals("Stockat", StringComparison.OrdinalIgnoreCase))
                        {
                            chosen = System.IO.Path.Combine(chosen, "Stockat");
                        }
                        _targetDir = chosen;
                        _allUsers = Program.IsProtectedSystemDir(_targetDir);
                        _pathBox.Text = _targetDir;
                    }
                }
            });
            browseBtn.Margin = new Thickness(8, 0, 0, 0);
            Grid.SetColumn(browseBtn, 1);
            dirRow.Children.Add(browseBtn);
            content.Children.Add(dirRow);

            // Desktop shortcut checkbox
            _desktopCheckbox = new CheckBox
            {
                Content = "Créer une icône sur le bureau",
                IsChecked = true,
                FontSize = 13,
                Foreground = BrushInk,
                Margin = new Thickness(2, 0, 0, 12),
                Cursor = Cursors.Hand,
            };
            content.Children.Add(_desktopCheckbox);

            // Data safety reassurance banner
            var safety = new Border
            {
                Background = BrushSoftTag,
                CornerRadius = new CornerRadius(8),
                Padding = new Thickness(12, 9, 12, 9),
            };
            safety.Child = new TextBlock
            {
                Text = "Vos articles, clients, ventes, photos et sauvegardes restent intacts (ils ne sont jamais dans le dossier du programme).",
                FontSize = 11.8,
                Foreground = BrushInk,
                TextWrapping = TextWrapping.Wrap,
            };
            content.Children.Add(safety);

            dock.Children.Add(content);
            _bodyHost.Children.Add(dock);
        }

        private void ShowProgressView()
        {
            _bodyHost.Children.Clear();
            var stack = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(10, 0, 10, 0),
            };

            stack.Children.Add(new TextBlock
            {
                Text = "Installation en cours…",
                FontSize = 18,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                HorizontalAlignment = HorizontalAlignment.Center,
            });

            _progressLabel = new TextBlock
            {
                Text = "Préparation des fichiers…",
                FontSize = 13,
                Foreground = BrushMuted,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 8, 0, 20),
            };
            stack.Children.Add(_progressLabel);

            _progressBar = new ProgressBar
            {
                Minimum = 0,
                Maximum = 100,
                Value = 5,
                IsIndeterminate = false,
                Height = 10,
                Foreground = BrushBurgundy,
                Background = BrushBorder,
                BorderThickness = new Thickness(0),
            };
            stack.Children.Add(_progressBar);

            stack.Children.Add(new TextBlock
            {
                Text = "Cela ne prend que quelques secondes. Ne fermez pas cette fenêtre.",
                FontSize = 11.5,
                Foreground = BrushMuted,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 16, 0, 0),
            });

            _bodyHost.Children.Add(stack);
        }

        private void ShowDoneView(InstallResult result)
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            var actions = new Grid { Margin = new Thickness(0, 16, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            _launchCheckbox = new CheckBox
            {
                Content = "Lancer Stockat maintenant",
                IsChecked = true,
                FontSize = 13,
                Foreground = BrushInk,
                VerticalAlignment = VerticalAlignment.Center,
                Cursor = Cursors.Hand,
            };
            Grid.SetColumn(_launchCheckbox, 0);
            actions.Children.Add(_launchCheckbox);

            var finishBtn = MakePrimaryButton("Terminer", () =>
            {
                if (_launchCheckbox != null && _launchCheckbox.IsChecked == true)
                {
                    Program.LaunchInstalledApp(result.FinalDir, "");
                }
                ExitCode = 0;
                Close();
            });
            Grid.SetColumn(finishBtn, 1);
            actions.Children.Add(finishBtn);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(22, 20, 22, 20),
                VerticalAlignment = VerticalAlignment.Center,
            };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center };

            var checkCircle = new Border
            {
                Width = 46,
                Height = 46,
                CornerRadius = new CornerRadius(23),
                Background = BrushSuccess,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 12),
                Child = new TextBlock
                {
                    Text = "✓",
                    FontSize = 24,
                    FontWeight = FontWeights.Bold,
                    Foreground = Brushes.White,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                },
            };
            stack.Children.Add(checkCircle);

            stack.Children.Add(new TextBlock
            {
                Text = string.Format("Stockat {0} est prêt !", Program.AppVersion),
                FontSize = 18,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                HorizontalAlignment = HorizontalAlignment.Center,
            });

            var summary = result.CleanedOldFolder
                ? string.Format("Installé dans {0}.\nL'ancien dossier du programme a été nettoyé et vos données sont intactes.", result.FinalDir)
                : string.Format("Installé dans {0}.\nVos articles, clients, ventes, photos et sauvegardes sont intacts.", result.FinalDir);

            stack.Children.Add(new TextBlock
            {
                Text = summary,
                FontSize = 12.5,
                Foreground = BrushMuted,
                HorizontalAlignment = HorizontalAlignment.Center,
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 8, 0, 0),
                LineHeight = 18,
            });

            card.Child = stack;
            dock.Children.Add(card);
            _bodyHost.Children.Add(dock);
        }

        private void ShowErrorView(InstallResult result)
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            var actions = new Grid { Margin = new Thickness(0, 14, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var leftBtns = new StackPanel { Orientation = Orientation.Horizontal };
            var closeBtn = MakeSecondaryButton("Fermer", () => { ExitCode = 1; Close(); });
            closeBtn.Margin = new Thickness(0, 0, 8, 0);
            leftBtns.Children.Add(closeBtn);

            Button copyBtn = null;
            copyBtn = MakeSecondaryButton("Copier le rapport", () =>
            {
                try
                {
                    var report = BuildDiagnosticReport(result);
                    Clipboard.SetText(report);
                    if (copyBtn != null) copyBtn.Content = "Rapport copié ✓";
                }
                catch { }
            });
            leftBtns.Children.Add(copyBtn);
            Grid.SetColumn(leftBtns, 0);
            actions.Children.Add(leftBtns);

            var rightBtns = new StackPanel { Orientation = Orientation.Horizontal };
            var standardDir = Program.DefaultUserInstallDir();
            if (!Program.PathsEqual(_targetDir, standardDir))
            {
                var stdBtn = MakePrimaryButton("Installer dans le dossier standard", () =>
                {
                    _targetDir = standardDir;
                    _allUsers = false;
                    StartInstallation();
                });
                rightBtns.Children.Add(stdBtn);
            }
            else
            {
                var retryBtn = MakePrimaryButton("Réessayer", () => ShowWelcomeView());
                rightBtns.Children.Add(retryBtn);
            }
            Grid.SetColumn(rightBtns, 2);
            actions.Children.Add(rightBtns);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBurgundy,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(18, 16, 18, 16),
                VerticalAlignment = VerticalAlignment.Center,
            };
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock
            {
                Text = "L'installation n'a pas abouti",
                FontSize = 15.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushBurgundy,
            });
            stack.Children.Add(new TextBlock
            {
                Text = !string.IsNullOrEmpty(result.ErrorMessage)
                    ? result.ErrorMessage
                    : "Erreur inattendue pendant l'installation.",
                FontSize = 12.8,
                FontWeight = FontWeights.Medium,
                Foreground = BrushInk,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 8, 0, 0),
                LineHeight = 18,
            });
            if (!string.IsNullOrEmpty(result.UserHint))
            {
                stack.Children.Add(new TextBlock
                {
                    Text = result.UserHint,
                    FontSize = 12.2,
                    Foreground = BrushMuted,
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(0, 8, 0, 0),
                    LineHeight = 17.5,
                });
            }
            stack.Children.Add(new TextBlock
            {
                Text = string.Format("Étape : {0} · Dossier : {1}", result.Stage ?? "inconnue", _targetDir),
                FontSize = 11.2,
                Foreground = BrushMuted,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 10, 0, 0),
            });

            card.Child = stack;
            dock.Children.Add(card);
            _bodyHost.Children.Add(dock);
        }

        private string BuildDiagnosticReport(InstallResult result)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Stockat Installer Report v" + Program.AppVersion);
            sb.AppendLine("Stage: " + result.Stage);
            sb.AppendLine("TargetDir: " + _targetDir);
            sb.AppendLine("AllUsers: " + _allUsers);
            sb.AppendLine("Error: " + result.ErrorMessage);
            if (!string.IsNullOrEmpty(result.FailedFile)) sb.AppendLine("File: " + result.FailedFile);
            if (!string.IsNullOrEmpty(result.LogPath) && File.Exists(result.LogPath))
            {
                sb.AppendLine("--- Log ---");
                try { sb.AppendLine(File.ReadAllText(result.LogPath, Encoding.UTF8)); } catch { }
            }
            return sb.ToString();
        }

        private async void StartInstallation()
        {
            if (_isBusy) return;
            _isBusy = true;

            var createDesktop = _desktopCheckbox == null || _desktopCheckbox.IsChecked != false;
            var targetDir = Program.NormalizeDir(_targetDir);
            var allUsers = _allUsers || Program.IsProtectedSystemDir(targetDir);

            var opts = new InstallOptions
            {
                TargetDir = targetDir,
                AllUsers = allUsers,
                CreateDesktopShortcut = createDesktop,
                Silent = false,
                IsUpdate = _detected.IsUpdate,
                UserDesktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                UserStartMenuDir = Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                LogFile = Program.DefaultLogPath(),
            };

            if (_detected.HasMachine && !Program.PathsEqual(_detected.MachineDir, targetDir))
            {
                opts.OldDirsToClean.Add(_detected.MachineDir);
            }
            if (_detected.HasUser && !Program.PathsEqual(_detected.UserDir, targetDir))
            {
                opts.OldDirsToClean.Add(_detected.UserDir);
            }

            ShowProgressView();

            try
            {
                bool needsAdmin = Program.NeedsElevationFor(targetDir, allUsers);
                if (needsAdmin && !Program.IsAdministrator())
                {
                    UpdateProgress(8, "En attente de l'autorisation administrateur Windows…");
                }

                InstallResult result = await Task.Run(() =>
                {
                    Action<int, string> report = (pct, msg) =>
                    {
                        Dispatcher.Invoke(() => UpdateProgress(pct, msg));
                    };

                    if (needsAdmin && !Program.IsAdministrator())
                    {
                        return Program.RunElevatedWorker(opts, report);
                    }
                    return InstallerEngine.Run(opts, report);
                });

                // If migrating from an old HKLM entry to a per-user folder, clean stale HKLM entries best-effort.
                if (result.Success && !allUsers && _detected.MachineRegPresent && !Program.IsAdministrator())
                {
                    await Task.Run(() => Program.TryBestEffortCleanHklm());
                }

                if (result.Success)
                {
                    ShowDoneView(result);
                }
                else
                {
                    ShowErrorView(result);
                }
            }
            catch (Exception ex)
            {
                ShowErrorView(new InstallResult
                {
                    Success = false,
                    Stage = "ui",
                    ErrorMessage = ex.Message,
                    LogPath = opts.LogFile,
                });
            }
            finally
            {
                _isBusy = false;
            }
        }

        private void UpdateProgress(int pct, string text)
        {
            if (_progressBar != null)
            {
                _progressBar.Value = Math.Max(0, Math.Min(100, pct));
            }
            if (_progressLabel != null && !string.IsNullOrEmpty(text))
            {
                _progressLabel.Text = text;
            }
        }

        private static Button MakeTitleButton(string symbol, string tooltip, Action onClick)
        {
            var btn = new Button
            {
                Content = symbol,
                ToolTip = tooltip,
                Width = 30,
                Height = 28,
                Margin = new Thickness(4, 0, 0, 0),
                Background = Brushes.Transparent,
                Foreground = BrushCreamMuted,
                BorderThickness = new Thickness(0),
                FontSize = 13,
                Cursor = Cursors.Hand,
                Template = FlatButtonTemplate(Brushes.Transparent, HexBrush("#3A2E25"), new CornerRadius(6)),
            };
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private static Button MakePrimaryButton(string text, Action onClick)
        {
            var btn = new Button
            {
                Content = text,
                Padding = new Thickness(18, 9, 18, 9),
                FontSize = 13.2,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushCream,
                Cursor = Cursors.Hand,
                Template = FlatButtonTemplate(BrushBurgundy, BrushBurgundyHover, new CornerRadius(8)),
            };
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private static Button MakeSecondaryButton(string text, Action onClick)
        {
            var btn = new Button
            {
                Content = text,
                Padding = new Thickness(14, 8.5, 14, 8.5),
                FontSize = 12.8,
                FontWeight = FontWeights.Medium,
                Foreground = BrushInk,
                Cursor = Cursors.Hand,
                Template = FlatButtonTemplate(BrushSoftTag, BrushBorder, new CornerRadius(8)),
            };
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private static ControlTemplate FlatButtonTemplate(Brush normal, Brush hover, CornerRadius radius)
        {
            var template = new ControlTemplate(typeof(Button));
            var border = new FrameworkElementFactory(typeof(Border), "bd");
            border.SetValue(Border.BackgroundProperty, normal);
            border.SetValue(Border.CornerRadiusProperty, radius);
            border.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Button.PaddingProperty));

            var presenter = new FrameworkElementFactory(typeof(ContentPresenter));
            presenter.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            presenter.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
            border.AppendChild(presenter);

            template.VisualTree = border;

            var over = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            over.Setters.Add(new Setter(Border.BackgroundProperty, hover, "bd"));
            template.Triggers.Add(over);

            return template;
        }

        private static SolidColorBrush HexBrush(string hex)
        {
            var brush = (SolidColorBrush)new BrushConverter().ConvertFromString(hex);
            brush.Freeze();
            return brush;
        }
    }
}
