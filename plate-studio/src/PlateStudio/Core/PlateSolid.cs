using Clipper2Lib;
using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>اللوحة مجسمة: قاعدة بسماكة حقيقية، وفوقها الإطار والشعار والأرقام والحروف بارزة.</summary>
public sealed class PlateSolid
{
    /// <summary>بروز الشريط الأزرق ثم الملصق الفضي فوقه: طبقتان بارتفاع 0.2 مم لكل لون. لذلك لا يقل بروز الكتابة عن 1 مم.</summary>
    public const double StripMm = 0.4;
    public const byte Body = 0, Strip = 1, Silver = 2, Black = 3;

    /// <summary>قطعة واحدة مغلقة.</summary>
    public required Mesh Whole { get; init; }
    /// <summary>جزء مستقل لكل لون، بالإحداثيات نفسها ليتراكبوا في برنامج التقطيع.</summary>
    public required IReadOnlyList<(string Name, Mesh Mesh)> Parts { get; init; }
    public required SKColor[] Colors { get; init; }

    public static PlateSolid Build(PlateArt art, double widthMm, double baseMm, double reliefMm)
    {
        // إذا أنتج الرسم حوافًا متلامسة بعد التنظيف الخفيف فتنظيف أقوى قليلًا، وأقصاه أجزاء من مئة من المليمتر.
        foreach (double clean in new[] { 0.02, 0.06, 0.15 })
        {
            var s = TryBuild(art, widthMm, baseMm, reliefMm, clean);
            if (s is not null) return s;
        }
        throw new InvalidOperationException("شكل الخط المختار لا ينتج مجسمًا مغلقًا. جرّب خطًا آخر.");
    }

    static PlateSolid? TryBuild(PlateArt art, double widthMm, double baseMm, double reliefMm, double clean)
    {
        var t = art.Template;
        double mm = widthMm / PlateTemplate.Width, tol = Math.Clamp(0.01 / mm, 0.02, 0.1);
        Paths64 Area(SKPath p) => Regions.From(p, tol);

        using var bodyPath = new SKPath();
        bodyPath.AddRoundRect(SKRect.Create(PlateTemplate.Width, PlateTemplate.Height), PlateTemplate.Corner, PlateTemplate.Corner);
        var body = Area(bodyPath);
        var black = Regions.Clean(Regions.Union(Regions.Union(Area(t.Frame), Area(t.Art)), Area(art.Text)), clean);

        var silver = new Paths64();
        if (t.Hologram is { } h)
        {
            using var p = new SKPath();
            p.AddRoundRect(h, 5, 5);
            silver = Area(p);
        }
        // الشريط يمتد تحت الإطار الأسود حتى لا تنطبق حافتاهما.
        var strip = t.Strip is null ? [] : Clipper.InflatePaths(Area(t.Strip), 3 * Regions.Unit, JoinType.Round, EndType.Polygon);

        double top = baseMm + reliefMm, level = baseMm;
        var layers = new List<(Paths64, double, byte)> { (body, baseMm, Body) };
        if (strip.Count > 0) layers.Add((Regions.Union(Regions.Union(strip, silver), black), level += StripMm, Strip));
        if (silver.Count > 0) layers.Add((Regions.Union(silver, black), level += StripMm, Silver));
        layers.Add((black, top, Black));

        double scale = mm / Regions.Unit;
        var whole = Mesh.Stack(scale, 0, layers);
        if (!whole.IsWatertight()) return null;

        var parts = new List<(string, Mesh)> { (t.Background == SKColors.White ? "white" : "blue", Mesh.Stack(scale, 0, [(body, baseMm, Body)])) };
        double z = baseMm;
        if (strip.Count > 0)
            parts.Add(("blue", Mesh.Stack(scale, z, [(Regions.Difference(strip, black), z += StripMm, Strip)])));
        if (silver.Count > 0) parts.Add(("silver", Mesh.Stack(scale, z, [(silver, level, Silver)])));
        parts.Add(("black", Mesh.Stack(scale, baseMm, [(black, top, Black)])));
        if (parts.Any(p => !p.Item2.IsWatertight())) return null;

        return new PlateSolid
        {
            Whole = whole, Parts = parts,
            Colors = [t.Background, t.StripColor ?? t.Background, new SKColor(0xA9, 0xAB, 0xAE), new SKColor(0x16, 0x16, 0x18)],
        };
    }
}
