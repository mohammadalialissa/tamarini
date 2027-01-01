using SkiaSharp;

namespace PlateStudio.Core;

public enum GlyphSet { ArabicDigits, ArabicLetters, LatinDigits, LatinLetters }

/// <summary>خط أرقام وحروف اللوحة. يُقاس كل صنف من الرموز ككتلة واحدة حتى تبقى المحاذاة صحيحة مع أي خط.</summary>
public sealed class PlateFont
{
    readonly SKTypeface _face;
    readonly SKFont _font;
    readonly Dictionary<char, SKPath?> _glyphs = [];
    readonly Dictionary<char, SKRect> _bounds = [];
    readonly Dictionary<GlyphSet, (float Top, float Bottom)> _bands = [];

    readonly bool _smooth;

    PlateFont(SKTypeface face, bool smooth)
    {
        _face = face;
        _smooth = smooth;
        _font = new SKFont(face, 1000) { Hinting = SKFontHinting.None, Subpixel = true, LinearMetrics = true };
    }

    public static readonly PlateFont Arabic = Embedded("AbuZayedArabic-Regular.ttf");
    public static readonly PlateFont Latin = Embedded("AbuZayed-Regular.ttf");

    static PlateFont Embedded(string name) => FromBytes(PlateTemplate.Resource(name), smooth: true)!;

    /// <summary>يرجع null إذا لم يكن الملف خطًا صالحًا.</summary>
    public static PlateFont? FromBytes(byte[] bytes, bool smooth = false)
    {
        using var data = SKData.CreateCopy(bytes);
        var face = SKTypeface.FromData(data);
        return face is null || face.GlyphCount == 0 ? null : new PlateFont(face, smooth);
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
            if (_smooth && path is not null) path = Outline.Smooth(path);
            if (path is not null) _bounds[c] = path.TightBounds;
            return _glyphs[c] = path;
        }
    }

    public SKRect Bounds(char c)
    {
        lock (_glyphs) return Glyph(c) is null ? SKRect.Empty : _bounds[c];
    }

    /// <summary>أعلى وأسفل نقطة بين كل رموز الصنف.</summary>
    public (float Top, float Bottom) Band(GlyphSet set)
    {
        lock (_bands)
        {
            if (_bands.TryGetValue(set, out var b)) return b;
            float top = float.MaxValue, bottom = float.MinValue;
            foreach (var c in Characters(set))
                if (Has(c))
                {
                    var r = Bounds(c);
                    top = Math.Min(top, r.Top);
                    bottom = Math.Max(bottom, r.Bottom);
                }
            return _bands[set] = bottom > top ? (top, bottom) : (-700, 0);
        }
    }
}
