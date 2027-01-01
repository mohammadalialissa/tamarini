using System.Reflection;
using System.Text.Json;
using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>رسم اللوحة الفارغة، مأخوذ من الصور المرجعية بأداة tools/trace.py. الإحداثيات 1600×800.</summary>
public sealed class PlateTemplate
{
    public const float Width = 1600, Height = 800, Corner = 62;

    public required SKColor Background { get; init; }
    public required SKPath Frame { get; init; }
    public required SKPath Art { get; init; }
    public SKPath? Strip { get; init; }
    public SKColor? StripColor { get; init; }
    public SKRect? Hologram { get; init; }
    public SKRect DigitsAr { get; init; }
    public SKRect DigitsEn { get; init; }
    public SKRect LettersAr { get; init; }
    public SKRect LettersEn { get; init; }
    /// <summary>صف واحد بالعربي فقط في اللوحات القديمة.</summary>
    public SKRect? Row { get; init; }

    public bool IsOld => Row is not null;

    static readonly Dictionary<PlateKind, PlateTemplate> Cache = [];
    static readonly Lazy<SKImage> HologramLazy = new(() => SKImage.FromEncodedData(Resource("hologram.png")));
    public static SKImage HologramImage => HologramLazy.Value;

    public static PlateTemplate For(PlateKind kind)
    {
        lock (Cache)
            return Cache.TryGetValue(kind, out var t) ? t : Cache[kind] = Load(kind switch
            {
                PlateKind.NewPrivate => "new-private",
                PlateKind.OldPrivate => "old-private",
                PlateKind.NewPublic => "new-public",
                _ => "old-public",
            });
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

        return new PlateTemplate
        {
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
