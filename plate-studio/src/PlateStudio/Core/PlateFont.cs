using SkiaSharp;

namespace PlateStudio.Core;

public enum GlyphSet { ArabicDigits, ArabicLetters, LatinDigits, LatinLetters }

/// <summary>خط أرقام وحروف اللوحة. يُقاس كل صنف من الرموز ككتلة واحدة حتى تبقى المحاذاة صحيحة مع أي خط.</summary>
public sealed class PlateFont
{
    readonly SKTypeface _face;
    readonly SKFont _font;
    readonly Dictionary<char, SKPath?> _glyphs = [];
    readonly Dictionary<GlyphSet, (float Top, float Bottom)> _bands = [];

    PlateFont(SKTypeface face)
    {
        _face = face;
        _font = new SKFont(face, 1000) { Hinting = SKFontHinting.None, Subpixel = true, LinearMetrics = true };
    }

    public static readonly PlateFont Arabic = Embedded("AbuZayedArabic-Regular.ttf");
    public static readonly PlateFont Latin = Embedded("AbuZayed-Regular.ttf");

    static PlateFont Embedded(string name) => FromBytes(PlateTemplate.Resource(name))!;

    /// <summary>يرجع null إذا لم يكن الملف خطًا صالحًا.</summary>
    public static PlateFont? FromBytes(byte[] bytes)
    {
        using var data = SKData.CreateCopy(bytes);
        var face = SKTypeface.FromData(data);
        return face is null || face.GlyphCount == 0 ? null : new PlateFont(face);
    }

    public string FamilyName => _face.FamilyName;

    public static string Characters(GlyphSet set) => set switch
    {
        GlyphSet.ArabicDigits => "٠١٢٣٤٥٦٧٨٩",
        GlyphSet.ArabicLetters => PlateText.Arabic,
        GlyphSet.LatinDigits => "0123456789",
        _ => PlateText.Latin,
    };

    public bool Has(char c) => Glyph(c) is not null;

    /// <summary>شكل الرمز بمقاس 1000، أو null إذا لم يكن في الخط.</summary>
    public SKPath? Glyph(char c)
    {
        lock (_glyphs)
        {
            if (_glyphs.TryGetValue(c, out var cached)) return cached;
            ushort id = _font.GetGlyph(c);
            var path = id == 0 ? null : _font.GetGlyphPath(id);
            if (path is { IsEmpty: true }) path = null;
            return _glyphs[c] = path;
        }
    }

    /// <summary>أعلى وأسفل نقطة بين كل رموز الصنف.</summary>
    public (float Top, float Bottom) Band(GlyphSet set)
    {
        lock (_bands)
        {
            if (_bands.TryGetValue(set, out var b)) return b;
            float top = float.MaxValue, bottom = float.MinValue;
            foreach (var c in Characters(set))
                if (Glyph(c) is { } g)
                {
                    var r = g.TightBounds;
                    top = Math.Min(top, r.Top);
                    bottom = Math.Max(bottom, r.Bottom);
                }
            return _bands[set] = bottom > top ? (top, bottom) : (-700, 0);
        }
    }
}
