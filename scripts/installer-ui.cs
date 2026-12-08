using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Security.Principal;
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
        public string UserDir = "";
        public string UserVersion = "";
        public bool HasMachine { get { return !string.IsNullOrEmpty(MachineDir); } }
        public bool HasUser { get { return !string.IsNullOrEmpty(UserDir); } }
        public bool HasDuplicate { get { return HasMachine && HasUser; } }
        public bool IsUpdate { get { return HasMachine || HasUser; } }
        public bool NeedsAdmin { get { return HasMachine; } }
        public string TargetDir
        {
            get
            {
                if (HasMachine) return MachineDir;
                if (HasUser) return UserDir;
                return System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs",
                    "Stockat"
                );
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

    internal static class Program
    {
        private const string OldGuid = "929933bc-03b3-58be-bbe6-fb552bfcbab4";
        private const string CoreResourceName = "Stockat.CoreSetup.exe";
        private const string LogoResourceName = "Stockat.Logo.png";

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

        [STAThread]
        public static int Main(string[] args)
        {
            // Silent auto-update path (--updated /S --force-run): delegate straight to the embedded NSIS core.
            if (IsSilentArgs(args))
            {
                return RunSilentPassthrough(args);
            }

            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var window = new InstallerWindow();
            app.Run(window);
            return window.ExitCode;
        }

        private static bool IsSilentArgs(string[] args)
        {
            if (args == null) return false;
            foreach (var arg in args)
            {
                if (string.Equals(arg, "/S", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(arg, "--updated", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }
            return false;
        }

        private static int RunSilentPassthrough(string[] args)
        {
            string tempCore = null;
            try
            {
                tempCore = ExtractEmbeddedCore();
                var joined = QuoteArgs(args);
                var psi = new ProcessStartInfo
                {
                    FileName = tempCore,
                    Arguments = joined,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                };
                using (var proc = Process.Start(psi))
                {
                    if (proc == null) return 1;
                    proc.WaitForExit();
                    return proc.ExitCode;
                }
            }
            catch
            {
                return 1;
            }
            finally
            {
                SafeDelete(tempCore);
            }
        }

        internal static string ExtractEmbeddedCore()
        {
            var tempPath = System.IO.Path.Combine(
                System.IO.Path.GetTempPath(),
                string.Format("Stockat-core-{0}-{1}.exe", Process.GetCurrentProcess().Id, Guid.NewGuid().ToString("N").Substring(0, 8))
            );
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(CoreResourceName))
            {
                if (stream == null) throw new InvalidOperationException("Installateur interne introuvable.");
                using (var output = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    stream.CopyTo(output);
                }
            }
            return tempPath;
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

        internal static void SafeDelete(string path)
        {
            if (string.IsNullOrEmpty(path)) return;
            try { if (File.Exists(path)) File.Delete(path); } catch { }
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
            ScanHive(RegistryHive.LocalMachine, out result.MachineDir, out result.MachineVersion);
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
            ScanHive(RegistryHive.CurrentUser, out userDir, out userVer);
            if (string.IsNullOrEmpty(userDir))
            {
                var fallback = System.IO.Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs",
                    "Stockat"
                );
                if (File.Exists(System.IO.Path.Combine(fallback, "Stockat.exe")))
                {
                    userDir = fallback;
                    userVer = ReadExeVersion(System.IO.Path.Combine(fallback, "Stockat.exe"));
                }
            }

            // Ignore a stray HKCU key pointing to the same per-machine Program Files folder.
            if (!string.IsNullOrEmpty(userDir) &&
                !string.Equals(NormalizeDir(userDir), NormalizeDir(result.MachineDir), StringComparison.OrdinalIgnoreCase))
            {
                result.UserDir = userDir;
                result.UserVersion = userVer;
            }

            return result;
        }

        private static void ScanHive(RegistryHive hive, out string foundDir, out string foundVersion)
        {
            foundDir = "";
            foundVersion = "";
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
            {
                try
                {
                    using (var root = RegistryKey.OpenBaseKey(hive, view))
                    {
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
                                        if (!display.StartsWith("Stockat", StringComparison.OrdinalIgnoreCase) &&
                                            !string.Equals(subName, OldGuid, StringComparison.OrdinalIgnoreCase))
                                        {
                                            continue;
                                        }
                                        var loc = sub.GetValue("InstallLocation") as string ?? "";
                                        if (string.IsNullOrEmpty(loc))
                                        {
                                            using (var appKey = root.OpenSubKey(@"Software\" + subName))
                                            {
                                                if (appKey != null) loc = appKey.GetValue("InstallLocation") as string ?? "";
                                            }
                                        }
                                        if (string.IsNullOrEmpty(loc))
                                        {
                                            var uninst = sub.GetValue("UninstallString") as string ?? "";
                                            loc = ExtractDirFromCommand(uninst);
                                        }
                                        if (!string.IsNullOrEmpty(loc) && File.Exists(System.IO.Path.Combine(loc, "Stockat.exe")))
                                        {
                                            foundDir = loc.TrimEnd('\\');
                                            foundVersion = sub.GetValue("DisplayVersion") as string
                                                ?? ReadExeVersion(System.IO.Path.Combine(foundDir, "Stockat.exe"));
                                            return;
                                        }
                                    }
                                }
                            }
                        }

                        // Fallback: check legacy Software\OLD_GUID directly.
                        using (var legacy = root.OpenSubKey(@"Software\" + OldGuid))
                        {
                            if (legacy != null)
                            {
                                var loc = (legacy.GetValue("InstallLocation") as string ?? "").TrimEnd('\\');
                                if (!string.IsNullOrEmpty(loc) && File.Exists(System.IO.Path.Combine(loc, "Stockat.exe")))
                                {
                                    foundDir = loc;
                                    foundVersion = ReadExeVersion(System.IO.Path.Combine(loc, "Stockat.exe"));
                                    return;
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
                return string.IsNullOrEmpty(exe) ? "" : System.IO.Path.GetDirectoryName(exe) ?? "";
            }
            catch
            {
                return "";
            }
        }

        private static string NormalizeDir(string path)
        {
            return string.IsNullOrWhiteSpace(path) ? "" : path.Trim().TrimEnd('\\');
        }

        private static string QuoteArgs(string[] args)
        {
            var list = new List<string>();
            foreach (var arg in args)
            {
                if (arg.IndexOf(' ') >= 0 && !arg.StartsWith("\""))
                {
                    list.Add("\"" + arg + "\"");
                }
                else
                {
                    list.Add(arg);
                }
            }
            return string.Join(" ", list);
        }
    }

    internal sealed class InstallerWindow : Window
    {
        // Stockat brand palette (espresso, warm linen, burgundy, antique gold, forest).
        private static readonly Brush BrushEspresso = HexBrush("#241C16");
        private static readonly Brush BrushLinen = HexBrush("#F8F3EB");
        private static readonly Brush BrushCard = HexBrush("#FFFAF2");
        private static readonly Brush BrushBorder = HexBrush("#DDD1BF");
        private static readonly Brush BrushInk = HexBrush("#1D1712");
        private static readonly Brush BrushMuted = HexBrush("#6B5F55");
        private static readonly Brush BrushCream = HexBrush("#FBF6EE");
        private static readonly Brush BrushCreamMuted = HexBrush("#CBBBA6");
        private static readonly Brush BrushGold = HexBrush("#C4A574");
        private static readonly Brush BrushBurgundy = HexBrush("#6C242E");
        private static readonly Brush BrushBurgundyHover = HexBrush("#842E3A");
        private static readonly Brush BrushForest = HexBrush("#2F4A3C");
        private static readonly Brush BrushBadgeBg = HexBrush("#362A21");
        private static readonly Brush BrushSoftTag = HexBrush("#EFE6D8");

        public int ExitCode { get; private set; }

        private readonly InstallDetection _detected;
        private string _targetDir;
        private bool _isBusy;

        private readonly Grid _bodyHost;
        private CheckBox _desktopCheckbox;
        private TextBlock _folderText;
        private TextBlock _progressLabel;

        public InstallerWindow()
        {
            _detected = Program.DetectExisting();
            _targetDir = _detected.TargetDir;

            Title = "Installation de Stockat";
            Width = 540;
            Height = 468;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            FontFamily = new FontFamily("Segoe UI");

            var logo = Program.LoadEmbeddedLogo();
            if (logo != null) Icon = logo;

            var shadowWrap = new Border
            {
                Margin = new Thickness(14),
                CornerRadius = new CornerRadius(14),
                Background = BrushLinen,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                Effect = new DropShadowEffect
                {
                    BlurRadius = 22,
                    ShadowDepth = 6,
                    Opacity = 0.28,
                    Color = Color.FromRgb(20, 14, 10),
                },
            };

            var root = new DockPanel { LastChildFill = true };

            // Top custom Stockat brand bar (draggable)
            var header = BuildHeader(logo);
            DockPanel.SetDock(header, Dock.Top);
            root.Children.Add(header);

            _bodyHost = new Grid { Margin = new Thickness(26, 22, 26, 22) };
            root.Children.Add(_bodyHost);

            shadowWrap.Child = root;
            Content = shadowWrap;

            ShowWelcomeView();
        }

        private Border BuildHeader(BitmapImage logo)
        {
            var headerBorder = new Border
            {
                Background = BrushEspresso,
                CornerRadius = new CornerRadius(13, 13, 0, 0),
                BorderBrush = BrushGold,
                BorderThickness = new Thickness(0, 0, 0, 2),
                Padding = new Thickness(24, 18, 16, 18),
            };
            headerBorder.MouseLeftButtonDown += (s, e) =>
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
                    Width = 66,
                    Height = 66,
                    Margin = new Thickness(0, 0, 16, 0),
                    VerticalAlignment = VerticalAlignment.Center,
                };
                RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.NearestNeighbor);
                Grid.SetColumn(img, 0);
                grid.Children.Add(img);
            }

            var titles = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            var titleRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            titleRow.Children.Add(new TextBlock
            {
                Text = "Stockat",
                FontFamily = new FontFamily("Georgia"),
                FontSize = 26,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushCream,
                VerticalAlignment = VerticalAlignment.Center,
            });
            titleRow.Children.Add(new Border
            {
                Background = BrushBadgeBg,
                BorderBrush = BrushGold,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(9, 2, 9, 2),
                Margin = new Thickness(12, 3, 0, 0),
                VerticalAlignment = VerticalAlignment.Center,
                Child = new TextBlock
                {
                    Text = "v" + Program.AppVersion,
                    FontSize = 11.5,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = BrushGold,
                },
            });
            titles.Children.Add(titleRow);
            titles.Children.Add(new TextBlock
            {
                Text = "Gestion de stock & ventes · 100 % local",
                FontSize = 12.5,
                Foreground = BrushCreamMuted,
                Margin = new Thickness(0, 4, 0, 0),
            });
            Grid.SetColumn(titles, 1);
            grid.Children.Add(titles);

            // Custom window controls (minimize + close)
            var controls = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                VerticalAlignment = VerticalAlignment.Top,
                HorizontalAlignment = HorizontalAlignment.Right,
            };
            var minBtn = MakeTitleButton("—", "Réduire", () => WindowState = WindowState.Minimized);
            var closeBtn = MakeTitleButton("✕", "Fermer", () => { if (!_isBusy) Close(); });
            controls.Children.Add(minBtn);
            controls.Children.Add(closeBtn);
            Grid.SetColumn(controls, 2);
            grid.Children.Add(controls);

            headerBorder.Child = grid;
            return headerBorder;
        }

        private void ShowWelcomeView()
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            // Bottom action buttons
            var actions = new Grid { Margin = new Thickness(0, 18, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var cancelBtn = MakeSecondaryButton("Annuler", () => { ExitCode = 0; Close(); });
            cancelBtn.HorizontalAlignment = HorizontalAlignment.Left;
            Grid.SetColumn(cancelBtn, 0);
            actions.Children.Add(cancelBtn);

            var primaryLabel = _detected.IsUpdate
                ? "Mettre à jour vers " + Program.AppVersion
                : "Installer Stockat " + Program.AppVersion;
            var installBtn = MakePrimaryButton(primaryLabel, () => StartInstallation());
            Grid.SetColumn(installBtn, 1);
            actions.Children.Add(installBtn);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            // Middle content
            var stack = new StackPanel();

            // Status summary card
            string heading;
            string detail;
            if (_detected.HasDuplicate)
            {
                heading = "Nettoyage automatique et mise à jour";
                detail = string.Format(
                    "Deux anciennes installations ont été détectées sur cet ordinateur. Stockat {0} va supprimer le doublon et mettre à jour proprement votre programme. Vos articles, clients, ventes, photos et sauvegardes restent intacts.",
                    Program.AppVersion
                );
            }
            else if (_detected.IsUpdate)
            {
                heading = string.IsNullOrEmpty(_detected.DetectedVersion)
                    ? "Stockat est déjà installé sur cet ordinateur"
                    : string.Format("Stockat {0} est déjà installé", _detected.DetectedVersion);
                detail = string.Format(
                    "Continuer met à jour le programme vers la version {0}. Vos articles, clients, ventes, photos et sauvegardes ne bougent pas.",
                    Program.AppVersion
                );
            }
            else
            {
                heading = "Bienvenue dans Stockat " + Program.AppVersion;
                detail = "Stockat va être installé pour votre session Windows. Si vous l'avez déjà utilisé sur cet ordinateur, votre registre et vos sauvegardes sont automatiquement retrouvés.";
            }

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(18, 15, 18, 15),
            };
            var cardStack = new StackPanel();
            cardStack.Children.Add(new TextBlock
            {
                Text = heading,
                FontSize = 15.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                TextWrapping = TextWrapping.Wrap,
            });
            cardStack.Children.Add(new TextBlock
            {
                Text = detail,
                FontSize = 13,
                Foreground = BrushMuted,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 19,
                Margin = new Thickness(0, 7, 0, 0),
            });

            if (_detected.NeedsAdmin)
            {
                cardStack.Children.Add(new Border
                {
                    Background = BrushSoftTag,
                    CornerRadius = new CornerRadius(6),
                    Padding = new Thickness(10, 5, 10, 5),
                    Margin = new Thickness(0, 10, 0, 0),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Child = new TextBlock
                    {
                        Text = "Autorisation administrateur Windows demandée automatiquement",
                        FontSize = 11.5,
                        FontWeight = FontWeights.Medium,
                        Foreground = BrushBurgundy,
                    },
                });
            }

            card.Child = cardStack;
            stack.Children.Add(card);

            // Folder row
            var folderGrid = new Grid { Margin = new Thickness(2, 16, 2, 0) };
            folderGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            folderGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var folderStack = new StackPanel();
            folderStack.Children.Add(new TextBlock
            {
                Text = "Dossier d'installation",
                FontSize = 11.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushMuted,
            });
            _folderText = new TextBlock
            {
                Text = _targetDir,
                FontSize = 12.5,
                Foreground = BrushInk,
                TextTrimming = TextTrimming.CharacterEllipsis,
                Margin = new Thickness(0, 2, 8, 0),
            };
            folderStack.Children.Add(_folderText);
            Grid.SetColumn(folderStack, 0);
            folderGrid.Children.Add(folderStack);

            if (!_detected.IsUpdate)
            {
                var browseBtn = MakeSecondaryButton("Modifier…", BrowseFolder);
                browseBtn.Padding = new Thickness(12, 5, 12, 5);
                browseBtn.FontSize = 12;
                browseBtn.VerticalAlignment = VerticalAlignment.Center;
                Grid.SetColumn(browseBtn, 1);
                folderGrid.Children.Add(browseBtn);
            }
            stack.Children.Add(folderGrid);

            // Desktop shortcut checkbox
            _desktopCheckbox = new CheckBox
            {
                Content = "Créer une icône Stockat sur le bureau",
                IsChecked = true,
                FontSize = 13,
                Foreground = BrushInk,
                Margin = new Thickness(2, 16, 0, 0),
                VerticalContentAlignment = VerticalAlignment.Center,
            };
            stack.Children.Add(_desktopCheckbox);

            dock.Children.Add(stack);
            _bodyHost.Children.Add(dock);
        }

        private void BrowseFolder()
        {
            using (var dlg = new WinForms.FolderBrowserDialog())
            {
                dlg.Description = "Choisissez le dossier où installer Stockat";
                dlg.SelectedPath = _targetDir;
                if (dlg.ShowDialog() == WinForms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                {
                    var chosen = dlg.SelectedPath.TrimEnd('\\');
                    if (!chosen.EndsWith("\\Stockat", StringComparison.OrdinalIgnoreCase) &&
                        !string.Equals(chosen, "Stockat", StringComparison.OrdinalIgnoreCase))
                    {
                        chosen = System.IO.Path.Combine(chosen, "Stockat");
                    }
                    _targetDir = chosen;
                    if (_folderText != null) _folderText.Text = _targetDir;
                }
            }
        }

        private void ShowProgressView()
        {
            _bodyHost.Children.Clear();
            var center = new StackPanel
            {
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(8, 0, 8, 12),
            };

            center.Children.Add(new TextBlock
            {
                Text = _detected.IsUpdate
                    ? "Mise à jour de Stockat en cours…"
                    : "Installation de Stockat en cours…",
                FontSize = 17,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                HorizontalAlignment = HorizontalAlignment.Center,
            });

            _progressLabel = new TextBlock
            {
                Text = "Préparation de l'installateur…",
                FontSize = 13,
                Foreground = BrushMuted,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 8, 0, 22),
            };
            center.Children.Add(_progressLabel);

            var bar = new ProgressBar
            {
                IsIndeterminate = true,
                Height = 10,
                Foreground = BrushBurgundy,
                Background = BrushSoftTag,
                BorderThickness = new Thickness(0),
            };
            center.Children.Add(bar);

            center.Children.Add(new TextBlock
            {
                Text = "Ne fermez pas cette fenêtre pendant quelques secondes.",
                FontSize = 12,
                Foreground = BrushMuted,
                HorizontalAlignment = HorizontalAlignment.Center,
                Margin = new Thickness(0, 18, 0, 0),
            });

            _bodyHost.Children.Add(center);
        }

        private void ShowDoneView(string installedDir)
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            var actions = new Grid { Margin = new Thickness(0, 18, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var closeBtn = MakeSecondaryButton("Fermer", () => { ExitCode = 0; Close(); });
            closeBtn.HorizontalAlignment = HorizontalAlignment.Left;
            Grid.SetColumn(closeBtn, 0);
            actions.Children.Add(closeBtn);

            var launchBtn = MakePrimaryButton("Lancer Stockat", () =>
            {
                LaunchInstalledApp(installedDir);
                ExitCode = 0;
                Close();
            });
            Grid.SetColumn(launchBtn, 1);
            actions.Children.Add(launchBtn);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(22, 24, 22, 24),
                VerticalAlignment = VerticalAlignment.Center,
            };
            var stack = new StackPanel { HorizontalAlignment = HorizontalAlignment.Center };

            var badge = new Border
            {
                Width = 46,
                Height = 46,
                CornerRadius = new CornerRadius(23),
                Background = BrushForest,
                Margin = new Thickness(0, 0, 0, 14),
                Child = new TextBlock
                {
                    Text = "✓",
                    FontSize = 24,
                    FontWeight = FontWeights.Bold,
                    Foreground = BrushCream,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center,
                },
            };
            stack.Children.Add(badge);

            stack.Children.Add(new TextBlock
            {
                Text = "Stockat " + Program.AppVersion + " est prêt !",
                FontSize = 18,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                HorizontalAlignment = HorizontalAlignment.Center,
            });
            stack.Children.Add(new TextBlock
            {
                Text = "Votre programme a été installé proprement et vos données de boutique sont intactes.",
                FontSize = 13,
                Foreground = BrushMuted,
                TextAlignment = TextAlignment.Center,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 8, 0, 0),
            });

            card.Child = stack;
            dock.Children.Add(card);
            _bodyHost.Children.Add(dock);
        }

        private void ShowErrorView(string message)
        {
            _bodyHost.Children.Clear();
            var dock = new DockPanel { LastChildFill = true };

            var actions = new Grid { Margin = new Thickness(0, 18, 0, 0) };
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            actions.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var closeBtn = MakeSecondaryButton("Fermer", () => { ExitCode = 1; Close(); });
            closeBtn.HorizontalAlignment = HorizontalAlignment.Left;
            Grid.SetColumn(closeBtn, 0);
            actions.Children.Add(closeBtn);

            var retryBtn = MakePrimaryButton("Réessayer", () => ShowWelcomeView());
            Grid.SetColumn(retryBtn, 1);
            actions.Children.Add(retryBtn);

            DockPanel.SetDock(actions, Dock.Bottom);
            dock.Children.Add(actions);

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBurgundy,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(20, 18, 20, 18),
                VerticalAlignment = VerticalAlignment.Center,
            };
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock
            {
                Text = "L'installation n'a pas abouti",
                FontSize = 16,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushBurgundy,
            });
            stack.Children.Add(new TextBlock
            {
                Text = message,
                FontSize = 13,
                Foreground = BrushInk,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 19,
                Margin = new Thickness(0, 10, 0, 0),
            });
            card.Child = stack;
            dock.Children.Add(card);
            _bodyHost.Children.Add(dock);
        }

        private async void StartInstallation()
        {
            if (_isBusy) return;
            _isBusy = true;
            var createDesktop = _desktopCheckbox == null || _desktopCheckbox.IsChecked != false;
            var targetDir = _targetDir;
            var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            var needsAdmin = _detected.NeedsAdmin ||
                (!string.IsNullOrEmpty(pf) && targetDir.StartsWith(pf, StringComparison.OrdinalIgnoreCase)) ||
                (!string.IsNullOrEmpty(pf86) && targetDir.StartsWith(pf86, StringComparison.OrdinalIgnoreCase));

            ShowProgressView();

            string tempCore = null;
            try
            {
                SetProgress("Fermeture de Stockat si ouvert…");
                await Task.Run(() => CloseRunningStockat());

                SetProgress("Préparation des fichiers…");
                tempCore = await Task.Run(() => Program.ExtractEmbeddedCore());

                var argList = new List<string>();
                if (_detected.IsUpdate) argList.Add("--updated");
                argList.Add("/S");
                if (!createDesktop) argList.Add("/NODESKTOP");
                if (!_detected.IsUpdate && !string.IsNullOrWhiteSpace(targetDir))
                {
                    // NSIS requires /D= to be the last parameter without quotes.
                    argList.Add("/D=" + targetDir);
                }
                var args = string.Join(" ", argList);

                SetProgress(needsAdmin
                    ? "En attente de l'autorisation administrateur Windows…"
                    : "Installation de Stockat en cours…");

                int exitCode = await Task.Run(() =>
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = tempCore,
                        Arguments = args,
                        UseShellExecute = true,
                        WindowStyle = ProcessWindowStyle.Hidden,
                    };
                    if (needsAdmin && !Program.IsAdministrator())
                    {
                        psi.Verb = "runas";
                    }
                    using (var proc = Process.Start(psi))
                    {
                        if (proc == null) return 1;
                        Dispatcher.Invoke(() => SetProgress("Copie des fichiers et mise à jour des raccourcis…"));
                        proc.WaitForExit();
                        return proc.ExitCode;
                    }
                });

                SetProgress("Vérification de la version installée…");
                var after = Program.DetectExisting();
                var finalDir = !string.IsNullOrEmpty(after.TargetDir) && File.Exists(System.IO.Path.Combine(after.TargetDir, "Stockat.exe"))
                    ? after.TargetDir
                    : targetDir;
                var exePath = System.IO.Path.Combine(finalDir, "Stockat.exe");
                var installedVer = Program.ReadExeVersion(exePath);

                // Even if an outer UAC wrapper returned code 2, accept success if the target executable
                // on disk is confirmed to be the new version.
                if (exitCode != 0 && !string.Equals(installedVer, Program.AppVersion, StringComparison.OrdinalIgnoreCase))
                {
                    var reason = ReadInstallLogReason();
                    var detail = !string.IsNullOrEmpty(reason)
                        ? reason
                        : "L'installateur s'est arrêté avant la fin (code " + exitCode + "). Fermez Stockat puis réessayez.";
                    ShowErrorView(detail);
                    return;
                }

                if (!File.Exists(exePath))
                {
                    ShowErrorView("Stockat.exe est introuvable dans " + finalDir + " après l'installation. Vérifiez votre antivirus ou réessayez.");
                    return;
                }
                if (!string.IsNullOrEmpty(installedVer) && !string.Equals(installedVer, Program.AppVersion, StringComparison.OrdinalIgnoreCase))
                {
                    ShowErrorView(string.Format(
                        "La version sur le disque est toujours {0} au lieu de {1}. Fermez complètement Stockat (y compris dans le gestionnaire des tâches) puis réessayez.",
                        installedVer,
                        Program.AppVersion
                    ));
                    return;
                }

                ShowDoneView(finalDir);
            }
            catch (Win32Exception ex)
            {
                if (ex.NativeErrorCode == 1223)
                {
                    ShowErrorView("L'autorisation administrateur Windows a été refusée. Elle est nécessaire pour remplacer Stockat dans Program Files.");
                }
                else
                {
                    ShowErrorView("Erreur pendant l'installation : " + ex.Message);
                }
            }
            catch (Exception ex)
            {
                ShowErrorView("Erreur pendant l'installation : " + ex.Message);
            }
            finally
            {
                Program.SafeDelete(tempCore);
                _isBusy = false;
            }
        }

        private static void CloseRunningStockat()
        {
            try
            {
                var running = Process.GetProcessesByName("Stockat");
                if (running.Length == 0) return;
                // Ask gracefully first so Stockat runs its final close backup.
                foreach (var p in running)
                {
                    try { p.CloseMainWindow(); } catch { }
                }
                var deadline = DateTime.UtcNow.AddSeconds(4);
                while (DateTime.UtcNow < deadline)
                {
                    if (Process.GetProcessesByName("Stockat").Length == 0) return;
                    System.Threading.Thread.Sleep(250);
                }
                foreach (var p in Process.GetProcessesByName("Stockat"))
                {
                    try { if (!p.HasExited) p.Kill(); } catch { }
                }
                System.Threading.Thread.Sleep(500);
            }
            catch { }
        }

        private static string ReadInstallLogReason()
        {
            try
            {
                var logPath = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "Stockat-install.log");
                if (!File.Exists(logPath)) return "";
                var text = File.ReadAllText(logPath);
                if (text.IndexOf("stage=app_still_running", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    return "Stockat est toujours ouvert en arrière-plan et verrouille ses fichiers. Fermez Stockat (ou redémarrez l'ordinateur) puis relancez l'installateur.";
                }
                return "";
            }
            catch
            {
                return "";
            }
        }

        private void SetProgress(string text)
        {
            if (_progressLabel != null) _progressLabel.Text = text;
        }

        private static void LaunchInstalledApp(string dir)
        {
            try
            {
                var exe = System.IO.Path.Combine(dir, "Stockat.exe");
                if (!File.Exists(exe)) return;
                Process.Start(new ProcessStartInfo
                {
                    FileName = exe,
                    WorkingDirectory = dir,
                    UseShellExecute = true,
                });
            }
            catch { }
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
                Padding = new Thickness(20, 10, 20, 10),
                FontSize = 13.5,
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
                Padding = new Thickness(16, 9, 16, 9),
                FontSize = 13,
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
