using System.Text.Json;

namespace PlateStudio.Core;

/// <summary>التصاميم المحفوظة: ملف JSON لكل تصميم في مجلد المستندات، والخطوط المضافة بجانبها.</summary>
public sealed class Library(string root)
{
    public static Library Default { get; } = new(Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments, Environment.SpecialFolderOption.Create), "Saudi Plate Studio"));

    public string Root => root;
    string FontsDir => Path.Combine(root, "fonts");
    string DraftFile => Path.Combine(root, "draft.json");
    string FileOf(string id) => Path.Combine(root, "design-" + id + ".json");

    public List<PlateDesign> All() =>
        !Directory.Exists(root) ? [] :
        Directory.EnumerateFiles(root, "design-*.json").Select(Read).OfType<PlateDesign>()
            .OrderByDescending(d => d.SavedAt).ToList();

    public PlateDesign Save(PlateDesign design)
    {
        var saved = design with { SavedAt = DateTime.UtcNow };
        Write(FileOf(saved.Id), JsonSerializer.SerializeToUtf8Bytes(saved, DesignJson.Default.PlateDesign));
        return saved;
    }

    public void Delete(PlateDesign design) => File.Delete(FileOf(design.Id));

    /// <summary>آخر ما كان على الشاشة، ليعود عند فتح البرنامج.</summary>
    public PlateDesign? Draft
    {
        get => File.Exists(DraftFile) ? Read(DraftFile) : null;
        set => Write(DraftFile, JsonSerializer.SerializeToUtf8Bytes(value!, DesignJson.Default.PlateDesign));
    }

    /// <summary>ينسخ الخط إلى مجلد البرنامج حتى يبقى لو حُذف الأصل، ويرجع اسم ملفه.</summary>
    public string AddFont(string fileName, byte[] bytes)
    {
        string stem = Path.GetFileNameWithoutExtension(fileName), ext = Path.GetExtension(fileName), name = Path.GetFileName(fileName);
        for (int i = 2; File.Exists(Path.Combine(FontsDir, name)) && !File.ReadAllBytes(Path.Combine(FontsDir, name)).AsSpan().SequenceEqual(bytes); i++)
            name = $"{stem}-{i}{ext}";
        Write(Path.Combine(FontsDir, name), bytes);
        return name;
    }

    /// <summary>الخط المحفوظ، أو null إذا لم يُحدَّد أو فُقد ملفه.</summary>
    public PlateFont? Font(string? name)
    {
        if (name is null) return null;
        var path = Path.Combine(FontsDir, name);
        try { return File.Exists(path) ? PlateFont.FromBytes(File.ReadAllBytes(path)) : null; }
        catch (IOException) { return null; }
    }

    static PlateDesign? Read(string file)
    {
        try { return JsonSerializer.Deserialize(File.ReadAllBytes(file), DesignJson.Default.PlateDesign)?.Cleaned(); }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>يكتب في ملف مؤقت ثم يستبدل، حتى لا يتلف الملف إذا انقطع الحفظ.</summary>
    public static void Write(string path, byte[] bytes)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temp = path + ".tmp";
        File.WriteAllBytes(temp, bytes);
        File.Move(temp, path, true);
    }
}
