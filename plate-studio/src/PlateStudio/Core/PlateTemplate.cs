using System.Reflection;
using System.Text.Json;
using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>مساحة ملونة من شعار اللوحة.</summary>
public sealed record LogoLayer(string Name, SKColor Color, SKPath Path);

/// <summary>
/// رسم اللوحة الفارغة، مأخوذ من الصور المرجعية بأداة tools/trace.py.
/// العرض 1600 دائمًا، والارتفاع 800 للمربعة و338 للطويلة.
/// </summary>
public sealed class PlateTemplate
{
    public const float Width = 1600, HologramCorner = 5;

    /// <summary>كل أنواع اللوحات بترتيب عرضها: المربعة ثم الطويلة.</summary>
    public static readonly IReadOnlyList<(PlateKind Kind, string File, string Label, bool Long)> Kinds =
    [
        (PlateKind.NewPrivate, "new-private", "خصوصي جديد", false),
        (PlateKind.NewPublic, "new-public", "عمومي جديد", false),
        (PlateKind.NewExport, "new-export", "تصدير جديد", false),
        (PlateKind.OldPrivate, "old-private", "خصوصي قديم", false),
        (PlateKind.OldPublic, "old-public", "عمومي قديم", false),
        (PlateKind.OldExport, "old-export", "تصدير قديم", false),
        (PlateKind.LongPrivate, "long-private", "خصوصي", true),
        (PlateKind.LongPublic, "long-public", "عمومي", true),
        (PlateKind.LongEmblem, "long-emblem", "السيفين والنخلة", true),
        (PlateKind.LongEmblemColor, "long-emblem-color", "السيفين والنخلة ملوّن", true),
        (PlateKind.LongVision, "long-vision", "رؤية 2030", true),
        (PlateKind.LongAlUla, "long-alula", "مدائن صالح", true),
        (PlateKind.LongDiriyah, "long-diriyah", "الدرعية", true),
    ];

    public required float Height { get; init; }
    public required float Corner { get; init; }
    public required SKColor Background { get; init; }
    /// <summary>لون الإطار والكتابة.</summary>
    public required SKColor Ink { get; init; }
    public required SKPath Frame { get; init; }
    public required SKPath Art { get; init; }
    public SKPath? Strip { get; init; }
    public SKColor? StripColor { get; init; }
    public SKRect? Hologram { get; init; }
    /// <summary>مساحات الشعار الملونة من الأسفل للأعلى. الخطوط السوداء فوقها ضمن Art.</summary>
    public required IReadOnlyList<LogoLayer> Logo { get; init; }
    /// <summary>الشعار بارز بارتفاع الكتابة، أو طبقة رقيقة تحت خطوط الرسم السوداء.</summary>
    public bool LogoRaised { get; init; }
    /// <summary>لوحات الشعار: الرقم والرقمان أوسع مسافة وأقرب للشعار من ثلاثة وأربعة.</summary>
    public bool FewDigitsApart { get; init; }
    public SKRect DigitsAr { get; init; }
    public SKRect DigitsEn { get; init; }
    public SKRect LettersAr { get; init; }
    public SKRect LettersEn { get; init; }
    /// <summary>صف واحد بالعربي فقط في اللوحات القديمة.</summary>
    public SKRect? Row { get; init; }

    public bool IsOld => Row is not null;
    public bool IsLong => Height < 500;
    public int HeightFor(int width) => (int)Math.Round(width * Height / Width);

    static readonly Dictionary<PlateKind, PlateTemplate> Cache = [];
    static readonly Lazy<SKImage> HologramLazy = new(() => SKImage.FromEncodedData(Resource("hologram.png")));
    public static SKImage HologramImage => HologramLazy.Value;

    public static PlateTemplate For(PlateKind kind)
    {
        lock (Cache)
            return Cache.TryGetValue(kind, out var t) ? t : Cache[kind] = Load(Kinds.First(k => k.Kind == kind).File);
    }

    static PlateTemplate Load(string name)
    {
        using var doc = JsonDocument.Parse(Resource(name + ".json"));
        var root = doc.RootElement;

        SKPath Svg(string d)
        {
            var p = SKPath.ParseSvgPathData(d);
            p.FillType = SKPathFillType.EvenOdd;
            return p;
        }
        SKRect Box(JsonElement e)
        {
            var v = e.EnumerateArray().Select(x => x.GetSingle()).ToArray();
            return SKRect.Create(v[0], v[1], v[2], v[3]);
        }
        SKRect? Cell(string group, string row) =>
            root.TryGetProperty(group, out var g) ? Box(g.GetProperty(row)) : null;

        var art = new SKPath { FillType = SKPathFillType.EvenOdd };
        foreach (var p in root.GetProperty("art").EnumerateObject()) art.AddPath(Svg(p.Value.GetString()!));
        bool hasStrip = root.TryGetProperty("strip", out var strip);
        string? stripColor = hasStrip ? strip.GetProperty("color").GetString() : null;

        bool hasLogo = root.TryGetProperty("logo", out var logo);

        return new PlateTemplate
        {
            Height = root.GetProperty("size")[1].GetSingle(),
            Corner = root.GetProperty("corner").GetSingle(),
            Ink = root.TryGetProperty("ink", out var ink) ? SKColor.Parse(ink.GetString()) : SKColors.Black,
            Logo = !hasLogo ? [] : logo.GetProperty("layers").EnumerateArray().Select(l => new LogoLayer(
                l.GetProperty("name").GetString()!, SKColor.Parse(l.GetProperty("color").GetString()), Svg(l.GetProperty("path").GetString()!))).ToList(),
            LogoRaised = hasLogo && logo.GetProperty("raised").GetBoolean(),
            FewDigitsApart = root.TryGetProperty("few", out _),
            Background = SKColor.Parse(root.GetProperty("background").GetString()),
            Frame = Svg(root.GetProperty("frame").GetString()!),
            Art = art,
            Strip = stripColor is null ? null : Svg(strip.GetProperty("path").GetString()!),
            StripColor = stripColor is null ? null : SKColor.Parse(stripColor),
            Hologram = root.TryGetProperty("hologram", out var h) ? Box(h) : null,
            DigitsAr = Cell("digits", "ar") ?? default,
            DigitsEn = Cell("digits", "en") ?? default,
            LettersAr = Cell("letters", "ar") ?? default,
            LettersEn = Cell("letters", "en") ?? default,
            Row = root.TryGetProperty("row", out var row) ? Box(row) : null,
        };
    }

    public static byte[] Resource(string name)
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name)
            ?? throw new FileNotFoundException(name);
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        return ms.ToArray();
    }
}
