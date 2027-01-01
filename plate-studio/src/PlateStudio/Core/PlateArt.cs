using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>اللوحة جاهزة للرسم أو التجسيم: القالب مع أشكال الأرقام والحروف في أماكنها.</summary>
public sealed class PlateArt
{
    /// <summary>
    /// مقاس صنف من الرموز: تكبير الخط المرفق أفقيًا ورأسيًا (بكسل القالب لكل وحدة خط)، والخطوة بين رمزين، والإزاحة لأسفل.
    /// مقيسة من صورتي لوحتين حقيقيتين، قديمة وجديدة، بعد تصحيح ميلانهما على القالب.
    /// </summary>
    readonly record struct Size(float X, float Y, float Pitch, float Down = 0);

    static readonly Dictionary<GlyphSet, Size> NewSizes = new()
    {
        [GlyphSet.ArabicDigits] = new(0.402f, 0.407f, 169.6f),
        [GlyphSet.LatinDigits] = new(0.401f, 0.400f, 169.6f),
        [GlyphSet.ArabicLetters] = new(0.272f, 0.270f, 173.6f),
        [GlyphSet.LatinLetters] = new(0.283f, 0.263f, 173.6f),
    };
    static readonly Dictionary<GlyphSet, Size> OldSizes = new()
    {
        [GlyphSet.ArabicDigits] = new(0.567f, 0.548f, 217f),
        [GlyphSet.ArabicLetters] = new(0.403f, 0.430f, 220f, 5),
    };
    /// <summary>حروف يختلف قالبها في اللوحة القديمة عن الخط المرفق: نسبة العرض والارتفاع، والنزول بوحدات الخط.</summary>
    static readonly Dictionary<char, (float X, float Y, float Down)> OldLetters = new()
    {
        ['ب'] = (0.945f, 0.98f, 93), ['ك'] = (0.982f, 1f, -15), ['ه'] = (1.07f, 1.018f, 17),
    };
    const float OldGroupGap = 157, MinGroupGap = 40, Pad = 9, MinGap = 7;

    public required PlateTemplate Template { get; init; }
    public required SKPath Text { get; init; }
    /// <summary>رموز غير موجودة في الخط المختار، فأُخذت من الخط المرفق.</summary>
    public required string Missing { get; init; }
    /// <summary>صُغّر النص عن المقاس المطلوب حتى لا يخرج من الخانة.</summary>
    public required bool Shrunk { get; init; }
    /// <summary>حدود كل رمز، للفحص.</summary>
    public required IReadOnlyList<(SKRect Ink, SKRect Cell)> Glyphs { get; init; }

    readonly record struct Item(SKPath Glyph, SKRect Box, float Middle, float ScaleX, float ScaleY, float Pitch, float Before, float Down);

    public static PlateArt Build(PlateDesign d, PlateFont? arabic = null, PlateFont? latin = null)
    {
        var t = PlateTemplate.For(d.Kind);
        var text = new SKPath { FillType = SKPathFillType.Winding };
        var boxes = new List<(SKRect, SKRect)>();
        var missing = new List<char>();
        bool shrunk = false;

        IEnumerable<Item> Run(string chars, GlyphSet set, double scale, float before = 0)
        {
            var size = (t.IsOld ? OldSizes : NewSizes)[set];
            bool ar = set is GlyphSet.ArabicDigits or GlyphSet.ArabicLetters;
            var bundled = ar ? PlateFont.Arabic : PlateFont.Latin;
            var chosen = (ar ? arabic : latin) ?? bundled;
            for (int i = 0; i < chars.Length; i++)
            {
                var font = chosen;
                if (!font.Has(chars[i])) { missing.Add(chars[i]); font = bundled; }
                var glyph = font.Glyph(chars[i])!;
                var box = font.Bounds(chars[i]);
                if (t.IsOld && font == bundled && OldLetters.TryGetValue(chars[i], out var own))
                {
                    var shaped = new SKPath();
                    var m = SKMatrix.CreateScaleTranslation(own.X, own.Y, 0, own.Down);
                    shaped.AddPath(glyph, ref m);
                    (glyph, box) = (shaped, m.MapRect(box));
                }
                // الخط البديل يأخذ ارتفاع الخط المرفق نفسه.
                var (top, bottom) = font.Band(set);
                var (refTop, refBottom) = bundled.Band(set);
                float fit = (refBottom - refTop) / (bottom - top) * (float)scale;
                yield return new Item(glyph, box, (top + bottom) / 2, size.X * fit, size.Y * fit,
                    size.Pitch * (float)d.Spacing, i == 0 ? before : 0, size.Down);
            }
        }
        void Put(IEnumerable<Item> items, SKRect cell) =>
            shrunk |= Place(items.ToList(), cell, (float)d.OffsetY, text, boxes);

        string arDigits = PlateText.ArabicDigits(d.Digits), arLetters = string.Concat(d.Letters.Reverse());
        if (t.Row is { } row)
        {
            var (first, last) = d.LettersFirst
                ? (Run(arLetters, GlyphSet.ArabicLetters, d.LetterScale), Run(arDigits, GlyphSet.ArabicDigits, d.DigitScale, arLetters == "" ? 0 : OldGroupGap))
                : (Run(arDigits, GlyphSet.ArabicDigits, d.DigitScale), Run(arLetters, GlyphSet.ArabicLetters, d.LetterScale, arDigits == "" ? 0 : OldGroupGap));
            Put(first.Concat(last), row);
        }
        else
        {
            Put(Run(arDigits, GlyphSet.ArabicDigits, d.DigitScale), t.DigitsAr);
            Put(Run(d.Digits, GlyphSet.LatinDigits, d.DigitScale), t.DigitsEn);
            Put(Run(arLetters, GlyphSet.ArabicLetters, d.LetterScale), t.LettersAr);
            Put(Run(PlateText.LatinRow(d.Letters), GlyphSet.LatinLetters, d.LetterScale), t.LettersEn);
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

        float Ink(float f) => items.Sum(i => i.Box.Width * i.ScaleX * f);
        float factor = Math.Min(1, (room - (n - 1) * MinGap) / Ink(1));
        foreach (var i in items)
            factor = Math.Min(factor, (cell.Height - 2 * Pad) / (i.Box.Height * i.ScaleY));

        // إذا ضاق المكان يصغر الفراغ بين المجموعتين أولًا، ثم الخطوة بين الرموز.
        float pitches = items.Sum(i => i.Pitch), between = items.Sum(i => i.Before);
        float loose = between == 0 ? 0 : Math.Clamp((room - pitches) / between, MinGroupGap / OldGroupGap, 1);
        items = items.Select(i => i with { Before = i.Before * loose }).ToList();
        float total = pitches + between * loose, squeeze = Math.Min(1, room / total);
        var centers = new float[n];
        float x = cell.MidX - total * squeeze / 2;
        for (int k = 0; k < n; k++)
        {
            x += items[k].Before * squeeze;
            centers[k] = x + items[k].Pitch * squeeze / 2;
            x += items[k].Pitch * squeeze;
        }

        float Half(int k) => items[k].Box.Width * items[k].ScaleX * factor / 2;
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
        float top = items.Min(i => (i.Box.Top - i.Middle) * i.ScaleY * factor + i.Down) + cell.MidY;
        float bottom = items.Max(i => (i.Box.Bottom - i.Middle) * i.ScaleY * factor + i.Down) + cell.MidY;
        float dy = Math.Max(Math.Min(offsetY, cell.Bottom - Pad - bottom), cell.Top + Pad - top);

        for (int k = 0; k < n; k++)
        {
            var i = items[k];
            float sx = i.ScaleX * factor, sy = i.ScaleY * factor;
            var m = SKMatrix.CreateScaleTranslation(sx, sy, centers[k] - i.Box.MidX * sx, cell.MidY + dy + i.Down - i.Middle * sy);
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
            // يمتد قليلًا تحت الإطار حتى لا يظهر خط فاتح بينهما.
            using var under = new SKPaint { IsAntialias = true, Color = Template.StripColor!.Value, Style = SKPaintStyle.StrokeAndFill, StrokeWidth = 4 };
            canvas.DrawPath(strip, under);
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
