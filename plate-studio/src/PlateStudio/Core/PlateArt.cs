using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>اللوحة جاهزة للرسم أو التجسيم: القالب مع أشكال الأرقام والحروف في أماكنها.</summary>
public sealed class PlateArt
{
    // نسب القياس من ارتفاع الخانة، وهامش الخانة وأقل فراغ بين رمزين بوحدات القالب.
    const float NewHeight = 0.67f, OldHeight = 0.75f, Pad = 9, MinGap = 7;
    const float OldDigitPitch = 198, OldLetterPitch = 262, OldGroupGap = 80;

    public required PlateTemplate Template { get; init; }
    public required SKPath Text { get; init; }
    /// <summary>رموز غير موجودة في الخط المختار، فأُخذت من الخط المرفق.</summary>
    public required string Missing { get; init; }
    /// <summary>صُغّر النص عن المقاس المطلوب حتى لا يخرج من الخانة.</summary>
    public required bool Shrunk { get; init; }
    /// <summary>حدود كل رمز، للفحص.</summary>
    public required IReadOnlyList<(SKRect Ink, SKRect Cell)> Glyphs { get; init; }

    readonly record struct Item(SKPath Glyph, SKRect Box, float Middle, float Scale, float Pitch, float Before);

    public static PlateArt Build(PlateDesign d, PlateFont? arabic = null, PlateFont? latin = null)
    {
        var t = PlateTemplate.For(d.Kind);
        var text = new SKPath { FillType = SKPathFillType.Winding };
        var boxes = new List<(SKRect, SKRect)>();
        var missing = new List<char>();
        bool shrunk = false;

        IEnumerable<Item> Run(string chars, GlyphSet set, float height, double scale, float pitch, float before = 0)
        {
            bool ar = set is GlyphSet.ArabicDigits or GlyphSet.ArabicLetters;
            var bundled = ar ? PlateFont.Arabic : PlateFont.Latin;
            var chosen = (ar ? arabic : latin) ?? bundled;
            for (int i = 0; i < chars.Length; i++)
            {
                var font = chosen;
                if (!font.Has(chars[i])) { missing.Add(chars[i]); font = bundled; }
                var glyph = font.Glyph(chars[i])!;
                var (top, bottom) = font.Band(set);
                yield return new Item(glyph, glyph.TightBounds, (top + bottom) / 2,
                    height / (bottom - top) * (float)scale, pitch * (float)d.Spacing, i == 0 ? before : 0);
            }
        }
        void Put(IEnumerable<Item> items, SKRect cell) =>
            shrunk |= Place(items.ToList(), cell, (float)d.OffsetY, text, boxes);

        string arDigits = PlateText.ArabicDigits(d.Digits), arLetters = string.Concat(d.Letters.Reverse());
        if (t.Row is { } row)
        {
            float h = row.Height * OldHeight;
            var groups = d.LettersFirst
                ? Run(arLetters, GlyphSet.ArabicLetters, h, d.LetterScale, OldLetterPitch)
                    .Concat(Run(arDigits, GlyphSet.ArabicDigits, h, d.DigitScale, OldDigitPitch, arLetters == "" ? 0 : OldGroupGap))
                : Run(arDigits, GlyphSet.ArabicDigits, h, d.DigitScale, OldDigitPitch)
                    .Concat(Run(arLetters, GlyphSet.ArabicLetters, h, d.LetterScale, OldLetterPitch, arDigits == "" ? 0 : OldGroupGap));
            Put(groups, row);
        }
        else
        {
            float Pitch(SKRect c, int n) => (c.Width - 2 * Pad) / n;
            Put(Run(arDigits, GlyphSet.ArabicDigits, t.DigitsAr.Height * NewHeight, d.DigitScale, Pitch(t.DigitsAr, PlateText.MaxDigits)), t.DigitsAr);
            Put(Run(d.Digits, GlyphSet.LatinDigits, t.DigitsEn.Height * NewHeight, d.DigitScale, Pitch(t.DigitsEn, PlateText.MaxDigits)), t.DigitsEn);
            Put(Run(arLetters, GlyphSet.ArabicLetters, t.LettersAr.Height * NewHeight, d.LetterScale, Pitch(t.LettersAr, PlateText.MaxLetters)), t.LettersAr);
            Put(Run(PlateText.LatinRow(d.Letters), GlyphSet.LatinLetters, t.LettersEn.Height * NewHeight, d.LetterScale, Pitch(t.LettersEn, PlateText.MaxLetters)), t.LettersEn);
        }

        return new PlateArt
        {
            Template = t, Text = text, Shrunk = shrunk, Glyphs = boxes,
            Missing = string.Concat(missing.Distinct()),
        };
    }

    /// <summary>يوزّع الرموز بخطوة ثابتة حول وسط الخانة، ولا يسمح بتلامسها ولا بخروجها من الخانة.</summary>
    static bool Place(List<Item> items, SKRect cell, float offsetY, SKPath output, List<(SKRect, SKRect)> boxes)
    {
        if (items.Count == 0) return false;
        int n = items.Count;
        float room = cell.Width - 2 * Pad;

        float Ink(float f) => items.Sum(i => i.Box.Width * i.Scale * f);
        float factor = Math.Min(1, (room - (n - 1) * MinGap) / Ink(1));
        foreach (var i in items)
            factor = Math.Min(factor, (cell.Height - 2 * Pad) / (i.Box.Height * i.Scale));

        float total = items.Sum(i => i.Pitch + i.Before);
        float squeeze = Math.Min(1, room / total);
        var centers = new float[n];
        float x = cell.MidX - total * squeeze / 2;
        for (int k = 0; k < n; k++)
        {
            x += items[k].Before * squeeze;
            centers[k] = x + items[k].Pitch * squeeze / 2;
            x += items[k].Pitch * squeeze;
        }

        float Half(int k) => items[k].Box.Width * items[k].Scale * factor / 2;
        bool tight = centers[0] - Half(0) < cell.Left + Pad - 0.01f || centers[^1] + Half(n - 1) > cell.Right - Pad + 0.01f;
        for (int k = 1; k < n; k++)
            tight |= centers[k] - Half(k) - (centers[k - 1] + Half(k - 1)) < MinGap;
        if (tight)
        {
            // الرموز عريضة على الخطوة الثابتة: فراغات متساوية بينها بدلًا منها.
            float gap = n > 1 ? Math.Min((room - Ink(factor)) / (n - 1), 40) : 0;
            x = cell.MidX - (Ink(factor) + gap * (n - 1)) / 2;
            for (int k = 0; k < n; k++)
            {
                centers[k] = x + Half(k);
                x += 2 * Half(k) + gap;
            }
        }

        // إزاحة واحدة لكل الصف حتى لا يتجاوز أي رمز حافة الخانة.
        float top = items.Min(i => (i.Box.Top - i.Middle) * i.Scale * factor) + cell.MidY;
        float bottom = items.Max(i => (i.Box.Bottom - i.Middle) * i.Scale * factor) + cell.MidY;
        float dy = Math.Max(Math.Min(offsetY, cell.Bottom - Pad - bottom), cell.Top + Pad - top);

        for (int k = 0; k < n; k++)
        {
            var i = items[k];
            float s = i.Scale * factor;
            var m = SKMatrix.CreateScaleTranslation(s, s, centers[k] - i.Box.MidX * s, cell.MidY + dy - i.Middle * s);
            output.AddPath(i.Glyph, ref m);
            boxes.Add((m.MapRect(i.Box), cell));
        }
        return factor < 0.995f;
    }

    /// <summary>يرسم اللوحة بإحداثيات القالب. الرسم نفسه للمعاينة ولملف PNG.</summary>
    public void Draw(SKCanvas canvas)
    {
        using var paint = new SKPaint { IsAntialias = true, Color = Template.Background };
        canvas.DrawRoundRect(0, 0, PlateTemplate.Width, PlateTemplate.Height, PlateTemplate.Corner, PlateTemplate.Corner, paint);
        if (Template.Strip is { } strip)
        {
            paint.Color = Template.StripColor!.Value;
            canvas.DrawPath(strip, paint);
        }
        if (Template.Hologram is { } holo)
        {
            canvas.Save();
            using var clip = new SKRoundRect(holo, 5);
            canvas.ClipRoundRect(clip, SKClipOperation.Intersect, true);
            using var cubic = new SKPaint { IsAntialias = true, FilterQuality = SKFilterQuality.High };
            canvas.DrawImage(PlateTemplate.HologramImage, holo, cubic);
            canvas.Restore();
        }
        paint.Color = SKColors.Black;
        canvas.DrawPath(Template.Frame, paint);
        canvas.DrawPath(Template.Art, paint);
        canvas.DrawPath(Text, paint);
    }

    public byte[] ToPng(int width, bool transparent)
    {
        int height = (int)Math.Round(width * PlateTemplate.Height / PlateTemplate.Width);
        using var surface = SKSurface.Create(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul))
            ?? throw new OutOfMemoryException("لا تكفي الذاكرة لصورة بهذا المقاس.");
        surface.Canvas.Clear(transparent ? SKColors.Transparent : SKColors.White);
        surface.Canvas.Scale(width / PlateTemplate.Width);
        Draw(surface.Canvas);
        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Png, 100);
        return data.ToArray();
    }
}
