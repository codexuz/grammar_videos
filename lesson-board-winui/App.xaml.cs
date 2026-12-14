using Microsoft.UI.Xaml;

namespace LessonBoardWinUI;

public partial class App : Application
{
    public static Window? MainAppWindow { get; private set; }

    private static string CrashLogPath => Path.Combine(Services.ProjectStorageService.AppDataDir, "crash.log");

    public App()
    {
        InitializeComponent();
        UnhandledException += (_, e) =>
        {
            WriteCrash($"Unhandled: {e.Message}\n{e.Exception}");
            // Keep the app alive for non-fatal UI exceptions so a lesson in progress isn't lost.
            e.Handled = true;
        };
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            WriteCrash($"Unobserved task: {e.Exception}");
            e.SetObserved();
        };
    }

    private static void WriteCrash(string text)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(CrashLogPath)!);
            File.AppendAllText(CrashLogPath, $"{DateTime.Now:O}\n{text}\n\n");
        }
        catch { }
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        var argv = Environment.GetCommandLineArgs();
        // --data-dir <folder>: keep settings and autosave somewhere else (testing, portable use).
        int dd = Array.IndexOf(argv, "--data-dir");
        if (dd >= 0 && argv.ElementAtOrDefault(dd + 1) is { Length: > 0 } dataDir) Services.ProjectStorageService.DataDirOverride = Path.GetFullPath(dataDir);

        int st = Array.IndexOf(argv, "--selftest");
        if (st >= 0)
        {
            MainWindow.SelfTestMode = true;
            MainWindow.SelfTestPdf = argv.ElementAtOrDefault(st + 1);
            MainWindow.SelfTestOut = argv.ElementAtOrDefault(st + 2);
            Services.ProjectStorageService.DataDirOverride = Path.Combine(MainWindow.SelfTestOut ?? Path.Combine(Path.GetTempPath(), "lb_selftest"), "data");
        }

        try
        {
            MainAppWindow = new MainWindow();
            MainAppWindow.Activate();
        }
        catch (Exception ex)
        {
            WriteCrash($"OnLaunched:\n{ex}");
            throw;
        }
    }
}
