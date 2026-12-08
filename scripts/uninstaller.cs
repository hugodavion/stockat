using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using Microsoft.Win32;

namespace StockatUninstaller
{
    internal static class Program
    {
        private const string NewGuid = "d1724ade-ecf5-5512-a337-b75e9c4851e7";
        private const string OldGuid = "929933bc-03b3-58be-bbe6-fb552bfcbab4";
        private const int SHCNE_ASSOCCHANGED = 0x08000000;

        [DllImport("shell32.dll")]
        private static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

        private static readonly string[] KnownAppFiles = new[]
        {
            "Stockat.exe",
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

        [STAThread]
        public static int Main(string[] args)
        {
            bool silent = HasFlag(args, "/S") || HasFlag(args, "--silent");
            string installDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? "";
            if (string.IsNullOrEmpty(installDir) || !Directory.Exists(installDir))
            {
                return 0;
            }

            // Request elevation if installed in Program Files or a protected folder.
            if (NeedsElevation(installDir) && !IsAdministrator())
            {
                return RelaunchElevated(args);
            }

            if (silent)
            {
                PerformUninstall(installDir);
                return 0;
            }

            var app = new Application();
            app.ShutdownMode = ShutdownMode.OnMainWindowClose;
            var win = new UninstallWindow(installDir);
            app.Run(win);
            return win.ExitCode;
        }

        private static bool HasFlag(string[] args, string flag)
        {
            if (args == null) return false;
            foreach (var arg in args)
            {
                if (string.Equals(arg, flag, StringComparison.OrdinalIgnoreCase)) return true;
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

        private static bool NeedsElevation(string dir)
        {
            var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            var pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            if (!string.IsNullOrEmpty(pf) && dir.StartsWith(pf, StringComparison.OrdinalIgnoreCase)) return true;
            if (!string.IsNullOrEmpty(pf86) && dir.StartsWith(pf86, StringComparison.OrdinalIgnoreCase)) return true;
            try
            {
                var probe = Path.Combine(dir, ".stockat-uninst-probe.tmp");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return false;
            }
            catch (UnauthorizedAccessException)
            {
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static int RelaunchElevated(string[] args)
        {
            try
            {
                var quoted = new List<string>();
                if (args != null)
                {
                    foreach (var a in args)
                    {
                        quoted.Add(a.IndexOf(' ') >= 0 ? "\"" + a.Replace("\"", "\\\"") + "\"" : a);
                    }
                }
                var psi = new ProcessStartInfo
                {
                    FileName = Assembly.GetExecutingAssembly().Location,
                    Arguments = string.Join(" ", quoted),
                    UseShellExecute = true,
                    Verb = "runas",
                };
                using (var p = Process.Start(psi))
                {
                    if (p == null) return 1;
                    p.WaitForExit();
                    return p.ExitCode;
                }
            }
            catch (Win32Exception ex)
            {
                return ex.NativeErrorCode == 1223 ? 0 : 1;
            }
            catch
            {
                return 1;
            }
        }

        internal static void PerformUninstall(string installDir)
        {
            CloseRunningStockat();
            RemoveShortcuts();
            RemoveRegistryEntries();
            RemoveKnownAppFiles(installDir);
            SHChangeNotify(SHCNE_ASSOCCHANGED, 0, IntPtr.Zero, IntPtr.Zero);
            ScheduleSelfDelete(Assembly.GetExecutingAssembly().Location, installDir);
        }

        private static void CloseRunningStockat()
        {
            try
            {
                var running = Process.GetProcessesByName("Stockat");
                if (running.Length == 0) return;
                foreach (var p in running)
                {
                    try { p.CloseMainWindow(); } catch { }
                }
                var deadline = DateTime.UtcNow.AddSeconds(5);
                while (DateTime.UtcNow < deadline)
                {
                    if (Process.GetProcessesByName("Stockat").Length == 0) return;
                    Thread.Sleep(250);
                }
                foreach (var p in Process.GetProcessesByName("Stockat"))
                {
                    try { if (!p.HasExited) p.Kill(); } catch { }
                }
                Thread.Sleep(500);
            }
            catch { }
        }

        private static void RemoveShortcuts()
        {
            var targets = new[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Stockat.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Stockat.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory), "Stockat.lnk"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonPrograms), "Stockat.lnk"),
            };
            foreach (var link in targets)
            {
                try { if (!string.IsNullOrEmpty(link) && File.Exists(link)) File.Delete(link); } catch { }
            }
        }

        private static void RemoveRegistryEntries()
        {
            var guids = new[] { NewGuid, OldGuid };
            var hives = IsAdministrator()
                ? new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine }
                : new[] { RegistryHive.CurrentUser };
            var views = new[] { RegistryView.Registry64, RegistryView.Registry32 };

            foreach (var hive in hives)
            {
                foreach (var view in views)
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
        }

        // Only removes Stockat's own application files so any user document placed in the folder stays safe.
        private static void RemoveKnownAppFiles(string installDir)
        {
            if (!IsSafeAppDirectory(installDir)) return;

            foreach (var name in KnownAppFiles)
            {
                var full = Path.Combine(installDir, name);
                try { if (File.Exists(full)) File.Delete(full); } catch { }
            }
            foreach (var dirName in KnownAppDirs)
            {
                var full = Path.Combine(installDir, dirName);
                try { if (Directory.Exists(full)) Directory.Delete(full, true); } catch { }
            }
        }

        private static bool IsSafeAppDirectory(string dir)
        {
            if (string.IsNullOrWhiteSpace(dir)) return false;
            var norm = Path.GetFullPath(dir).TrimEnd('\\');
            if (norm.Length <= 3) return false;
            // Never delete user data folders.
            if (norm.IndexOf("Le Comptoir", StringComparison.OrdinalIgnoreCase) >= 0) return false;
            if (norm.IndexOf("sauvegardes", StringComparison.OrdinalIgnoreCase) >= 0) return false;
            return File.Exists(Path.Combine(norm, "Stockat.exe")) ||
                   Directory.Exists(Path.Combine(norm, "resources"));
        }

        // Deletes Uninstall Stockat.exe after exit and removes the folder only if it is completely empty.
        private static void ScheduleSelfDelete(string exePath, string installDir)
        {
            try
            {
                var cmd = string.Format(
                    "/C timeout /t 2 /nobreak > nul & del /f /q \"{0}\" & rd \"{1}\"",
                    exePath.Replace("\"", ""),
                    installDir.Replace("\"", "")
                );
                Process.Start(new ProcessStartInfo
                {
                    FileName = Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                    Arguments = cmd,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                    UseShellExecute = false,
                });
            }
            catch { }
        }
    }

    internal sealed class UninstallWindow : Window
    {
        private static readonly SolidColorBrush BrushHeader = HexBrush("#241C16");
        private static readonly SolidColorBrush BrushBg = HexBrush("#F6F1EA");
        private static readonly SolidColorBrush BrushCard = HexBrush("#FFFFFF");
        private static readonly SolidColorBrush BrushInk = HexBrush("#2A211B");
        private static readonly SolidColorBrush BrushMuted = HexBrush("#6B5D52");
        private static readonly SolidColorBrush BrushBorder = HexBrush("#E2D7CA");
        private static readonly SolidColorBrush BrushBurgundy = HexBrush("#6C242E");
        private static readonly SolidColorBrush BrushBurgundyHover = HexBrush("#832D39");
        private static readonly SolidColorBrush BrushCream = HexBrush("#F7EFE6");
        private static readonly SolidColorBrush BrushSoftTag = HexBrush("#EFE5D8");

        private readonly string _installDir;
        public int ExitCode { get; private set; }

        public UninstallWindow(string installDir)
        {
            _installDir = installDir;
            Title = "Désinstallation de Stockat";
            Width = 480;
            Height = 310;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            ResizeMode = ResizeMode.NoResize;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            FontFamily = new FontFamily("Segoe UI");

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
                    Opacity = 0.22,
                    BlurRadius = 18,
                    ShadowDepth = 4,
                },
            };

            var root = new DockPanel { LastChildFill = true };

            var header = new Border
            {
                Background = BrushHeader,
                CornerRadius = new CornerRadius(13, 13, 0, 0),
                Padding = new Thickness(20, 14, 16, 14),
            };
            header.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            header.Child = new TextBlock
            {
                Text = "Désinstaller Stockat",
                FontSize = 17,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushCream,
            };
            DockPanel.SetDock(header, Dock.Top);
            root.Children.Add(header);

            var body = new DockPanel { Margin = new Thickness(22, 18, 22, 18), LastChildFill = true };
            var actions = new StackPanel
            {
                Orientation = Orientation.Horizontal,
                HorizontalAlignment = HorizontalAlignment.Right,
                Margin = new Thickness(0, 14, 0, 0),
            };
            var cancelBtn = MakeButton("Annuler", BrushSoftTag, BrushBorder, BrushInk, () => { ExitCode = 0; Close(); });
            cancelBtn.Margin = new Thickness(0, 0, 10, 0);
            var confirmBtn = MakeButton("Désinstaller", BrushBurgundy, BrushBurgundyHover, BrushCream, () =>
            {
                Program.PerformUninstall(_installDir);
                MessageBox.Show(
                    "Stockat a été désinstallé.\n\nVos articles, clients, ventes, photos et sauvegardes ont été conservés sur cet ordinateur.",
                    "Stockat désinstallé",
                    MessageBoxButton.OK,
                    MessageBoxImage.Information
                );
                ExitCode = 0;
                Close();
            });
            actions.Children.Add(cancelBtn);
            actions.Children.Add(confirmBtn);
            DockPanel.SetDock(actions, Dock.Bottom);
            body.Children.Add(actions);

            var card = new Border
            {
                Background = BrushCard,
                BorderBrush = BrushBorder,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(16, 14, 16, 14),
            };
            var stack = new StackPanel();
            stack.Children.Add(new TextBlock
            {
                Text = "Voulez-vous retirer le programme Stockat de cet ordinateur ?",
                FontSize = 14,
                FontWeight = FontWeights.SemiBold,
                Foreground = BrushInk,
                TextWrapping = TextWrapping.Wrap,
            });
            stack.Children.Add(new TextBlock
            {
                Text = "Vos articles, clients, ventes, photos et sauvegardes ne sont jamais supprimés (ils restent dans votre session Windows et Documents\\Stockat).",
                FontSize = 12.5,
                Foreground = BrushMuted,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 10, 0, 0),
                LineHeight = 18,
            });
            card.Child = stack;
            body.Children.Add(card);

            root.Children.Add(body);
            outer.Child = root;
            Content = outer;
        }

        private static Button MakeButton(string text, Brush bg, Brush hover, Brush fg, Action onClick)
        {
            var template = new ControlTemplate(typeof(Button));
            var bd = new FrameworkElementFactory(typeof(Border), "bd");
            bd.SetValue(Border.BackgroundProperty, bg);
            bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(8));
            bd.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Button.PaddingProperty));
            var cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
            bd.AppendChild(cp);
            template.VisualTree = bd;
            var over = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            over.Setters.Add(new Setter(Border.BackgroundProperty, hover, "bd"));
            template.Triggers.Add(over);

            var btn = new Button
            {
                Content = text,
                Padding = new Thickness(16, 9, 16, 9),
                FontSize = 13,
                FontWeight = FontWeights.SemiBold,
                Foreground = fg,
                Cursor = Cursors.Hand,
                Template = template,
            };
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private static SolidColorBrush HexBrush(string hex)
        {
            var brush = (SolidColorBrush)new BrushConverter().ConvertFromString(hex);
            brush.Freeze();
            return brush;
        }
    }
}
