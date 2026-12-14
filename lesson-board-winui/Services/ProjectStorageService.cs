using System.Text.Json;
using LessonBoardWinUI.Models;

namespace LessonBoardWinUI.Services;

public sealed class SavedLessonProject
{
    public int Version { get; set; } = 2;
    public string LessonTitle { get; set; } = "Lesson";
    /// <summary>Version 1 files: the single PDF used by every pdf page.</summary>
    public string? PdfPath { get; set; }
    /// <summary>Version 2: every PDF the lesson uses.</summary>
    public List<PdfRef> Pdfs { get; set; } = [];
    public LowerThirdConfig LowerThird { get; set; } = new();
    public List<LessonPage> Pages { get; set; } = [];
    public int ActivePage { get; set; }
}

public static class ProjectStorageService
{
    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true,
    };

    /// <summary>The self-test keeps its settings and autosave away from the real ones.</summary>
    public static string? DataDirOverride { get; set; }

    public static string AppDataDir
    {
        get
        {
            var dir = DataDirOverride ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "LessonBoardStudio");
            Directory.CreateDirectory(dir);
            return dir;
        }
    }

    public static string AutosavePath => Path.Combine(AppDataDir, "autosave.lesson.json");
    public static string SettingsPath => Path.Combine(AppDataDir, "settings.json");

    public static async Task SaveAsync(string filePath, SavedLessonProject payload)
    {
        // Write to a temp file first so a crash mid-save never corrupts the lesson.
        string json = JsonSerializer.Serialize(payload, JsonOpts);
        string tmp = filePath + ".tmp";
        await File.WriteAllTextAsync(tmp, json);
        File.Move(tmp, filePath, overwrite: true);
    }

    public static async Task<SavedLessonProject?> LoadAsync(string filePath)
    {
        string json = await File.ReadAllTextAsync(filePath);
        var proj = JsonSerializer.Deserialize<SavedLessonProject>(json, JsonOpts);
        if (proj is null) return null;

        // Upgrade version 1 files (one PDF, pages without PdfId).
        if (proj.Pdfs.Count == 0 && !string.IsNullOrEmpty(proj.PdfPath))
        {
            proj.Pdfs.Add(new PdfRef("main", proj.PdfPath));
        }
        foreach (var p in proj.Pages)
        {
            if (p.Kind == "pdf" && p.PdfId is null && proj.Pdfs.Count > 0) p.PdfId = proj.Pdfs[0].Id;
            // Saved while a new text box was still open: nothing to see, but it would count and catch clicks.
            p.Items.RemoveAll(i => i is TextItem t && string.IsNullOrWhiteSpace(t.Text));
            p.ResetHistory();
        }
        return proj;
    }

    public static AppSettings LoadSettings()
    {
        try
        {
            if (File.Exists(SettingsPath))
            {
                return JsonSerializer.Deserialize<AppSettings>(File.ReadAllText(SettingsPath), JsonOpts) ?? new AppSettings();
            }
        }
        catch { }
        return new AppSettings();
    }

    public static void SaveSettings(AppSettings settings)
    {
        try
        {
            string tmp = SettingsPath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(settings, JsonOpts));
            File.Move(tmp, SettingsPath, overwrite: true);
        }
        catch { }
    }
}
