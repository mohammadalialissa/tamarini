using Clipper2Lib;
using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>جزء بلون واحد، بإحداثيات اللوحة نفسها ليتراكب مع بقية الأجزاء في برنامج التقطيع.</summary>
public sealed record SolidPart(string Name, SKColor Color, Mesh Mesh);

/// <summary>اللوحة مجسمة: قاعدة بسماكة حقيقية، وفوقها الإطار والشعار والأرقام والحروف بارزة.</summary>
public sealed class PlateSolid
{
    /// <summary>بروز المساحات الملونة ثم الملصق الفضي فوقها: طبقتان بارتفاع 0.2 مم لكل لون. لذلك لا يقل بروز الكتابة عن 1 مم.</summary>
    public const double StripMm = 0.4;
    static readonly SKColor SilverColor = new(0xA9, 0xAB, 0xAE);

    /// <summary>قطعة واحدة مغلقة.</summary>
    public required Mesh Whole { get; init; }
    public required IReadOnlyList<SolidPart> Parts { get; init; }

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
        Paths64 Area(SKPath p) => Regions.From(p, tol, t.Height);

        using var bodyPath = new SKPath();
        bodyPath.AddRoundRect(SKRect.Create(PlateTemplate.Width, t.Height), t.Corner, t.Corner);
        var body = Area(bodyPath);

        var silver = new Paths64();
        if (t.Hologram is { } h)
        {
            using var p = new SKPath();
            p.AddRoundRect(h, PlateTemplate.HologramCorner, PlateTemplate.HologramCorner);
            silver = Area(p);
        }
        var ink = Regions.Clean(Regions.Union(Regions.Union(Area(t.Frame), Area(t.Art)), Area(art.Text)), clean);
        if (silver.Count > 0) ink = Regions.Difference(ink, silver); // الملصق منخفض داخل الشريط الأسود في لوحة التصدير

        // كل لون يأخذ ما لم يغطّه لون بعده ولا الكتابة والإطار.
        var colors = new List<(string Name, SKColor Color, Paths64 Area)>();
        // الشريط يمتد تحت الإطار حتى لا تنطبق حافتاهما.
        if (t.Strip is not null)
            colors.Add(("blue", t.StripColor!.Value, Clipper.InflatePaths(Area(t.Strip), 3 * Regions.Unit, JoinType.Round, EndType.Polygon)));
        foreach (var layer in t.Logo) colors.Add((layer.Name, layer.Color, Regions.Clean(Area(layer.Path), clean)));
        var painted = new Paths64();
        foreach (var c in colors) painted = Regions.Union(painted, c.Area);
        // حدود الرسمة الملونة تقطع خطوطها السوداء، فيفصل بينهما شق أدق من أن يُطبع (أجزاء من مئة من المليمتر) ليبقى المجسم مغلقًا.
        if (t.Logo.Count > 0 && !t.LogoRaised)
            painted = Regions.Clean(Regions.Difference(painted,
                Clipper.InflatePaths(ink, Math.Max(2 * clean, 0.004 / mm) * Regions.Unit, JoinType.Miter, EndType.Polygon)), clean);
        var covered = ink;
        for (int i = colors.Count - 1; i >= 0; i--)
        {
            var (name, color, area) = colors[i];
            colors[i] = (name, color, Regions.Clean(Regions.Difference(area, covered), clean));
            covered = Regions.Union(covered, area);
        }

        bool low = colors.Count > 0 && !t.LogoRaised;
        double top = baseMm + reliefMm, level = baseMm;
        var raised = t.LogoRaised ? Regions.Union(ink, painted) : ink;
        var layers = new List<(Paths64, double)> { (body, baseMm) };
        if (low) layers.Add((Regions.Union(Regions.Union(painted, silver), raised), level += StripMm));
        if (silver.Count > 0) layers.Add((Regions.Union(silver, raised), level += StripMm));
        layers.Add((raised, top));

        double scale = mm / Regions.Unit;
        var whole = Mesh.Stack(scale, 0, layers);
        if (!whole.IsWatertight()) return null;

        var parts = new List<SolidPart> { new(NameOf(t.Background), t.Background, Mesh.Stack(scale, 0, [(body, baseMm)])) };
        foreach (var (name, color, area) in colors)
            if (area.Count > 0) parts.Add(new(name, color, Mesh.Stack(scale, baseMm, [(area, low ? baseMm + StripMm : top)])));
        if (silver.Count > 0) parts.Add(new("silver", SilverColor, Mesh.Stack(scale, level - StripMm, [(silver, level)])));
        parts.Add(new(NameOf(t.Ink), t.Ink, Mesh.Stack(scale, baseMm, [(ink, top)])));
        return parts.All(p => p.Mesh.IsWatertight()) ? new PlateSolid { Whole = whole, Parts = parts } : null;
    }

    static string NameOf(SKColor c) => c == SKColors.White ? "white" : c == SKColors.Black ? "black" : "blue";
}
