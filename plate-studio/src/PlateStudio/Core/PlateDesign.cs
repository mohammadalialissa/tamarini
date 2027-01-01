using System.Text.Json.Serialization;

namespace PlateStudio.Core;

/// <summary>الاسم هو ما يُحفظ في ملفات التصاميم، فلا يُغيَّر.</summary>
public enum PlateKind
{
    NewPrivate, OldPrivate, NewPublic, OldPublic, NewExport, OldExport,
    LongPrivate, LongPublic, LongEmblem, LongEmblemColor, LongVision, LongAlUla, LongDiriyah,
}

/// <summary>كل ما يلزم لإعادة فتح التصميم كما كان.</summary>
public sealed record PlateDesign
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N");
    public string Name { get; init; } = "";
    public DateTime SavedAt { get; init; }

    public PlateKind Kind { get; init; } = PlateKind.NewPrivate;
    public string Digits { get; init; } = "1234";
    public string Letters { get; init; } = "ابح";

    public double DigitScale { get; init; } = 1;
    public double LetterScale { get; init; } = 1;
    public double Spacing { get; init; } = 1;
    public double OffsetY { get; init; }
    public bool LettersFirst { get; init; }

    /// <summary>اسم ملف خط داخل مجلد البرنامج، أو null للخط المرفق.</summary>
    public string? ArabicFont { get; init; }
    public string? LatinFont { get; init; }

    public int PngWidth { get; init; } = 3200;
    public bool PngTransparent { get; init; } = true;

    public const double MinWidthMm = 60, MaxWidthMm = 520;
    public double WidthMm { get; init; } = 200;
    public double BaseMm { get; init; } = 2;
    public double ReliefMm { get; init; } = 1.2;
    public bool SplitColors { get; init; }

    /// <summary>يصحّح القيم القادمة من ملف عُدّل يدويًا أو تالف.</summary>
    public PlateDesign Cleaned() => this with
    {
        Id = Id is { Length: > 0 and <= 64 } && Id.All(char.IsAsciiLetterOrDigit) ? Id : Guid.NewGuid().ToString("N"),
        Name = Name ?? "",
        Kind = Enum.IsDefined(Kind) ? Kind : PlateKind.NewPrivate,
        Digits = PlateText.Digits(Digits),
        Letters = PlateText.Letters(Letters),
        DigitScale = Range(DigitScale, 0.6, 1.3, 1),
        LetterScale = Range(LetterScale, 0.6, 1.3, 1),
        Spacing = Range(Spacing, 0.7, 1.3, 1),
        OffsetY = Range(OffsetY, -40, 40, 0),
        ArabicFont = FileName(ArabicFont),
        LatinFont = FileName(LatinFont),
        PngWidth = Math.Clamp(PngWidth, 800, 9600),
        WidthMm = Range(WidthMm, MinWidthMm, MaxWidthMm, 200),
        BaseMm = Range(BaseMm, 0.8, 10, 2),
        ReliefMm = Range(ReliefMm, 1, 5, 1.2),
    };

    static double Range(double v, double min, double max, double fallback) =>
        double.IsFinite(v) ? Math.Clamp(v, min, max) : fallback;

    static string? FileName(string? f) => string.IsNullOrWhiteSpace(f) ? null : Path.GetFileName(f);
}

[JsonSourceGenerationOptions(WriteIndented = true, UseStringEnumConverter = true)]
[JsonSerializable(typeof(PlateDesign))]
public sealed partial class DesignJson : JsonSerializerContext;
