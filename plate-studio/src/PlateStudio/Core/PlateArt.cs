using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>اللوحة جاهزة للرسم أو التجسيم: القالب مع أشكال الأرقام والحروف في أماكنها.</summary>
public sealed class PlateArt
{
    /// <summary>
    /// مقاس صنف من الرموز: تكبير الخط المرفق أفقيًا ورأسيًا (بكسل القالب لكل وحدة خط)، والخطوة بين رمزين، والإزاحة لأسفل.
    /// مقيسة من صور لوحات حقيقية، قديمة وجديدة وطويلة، بعد تصحيح ميلانها على القالب.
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
    static readonly Dictionary<GlyphSet, Size> LongSizes = new()
    {
        [GlyphSet.ArabicDigits] = new(0.158f, 0.160f, 144.2f),
        [GlyphSet.LatinDigits] = new(0.156f, 0.157f, 144.2f),
        [GlyphSet.ArabicLetters] = new(0.166f, 0.163f, 145f),
        [GlyphSet.LatinLetters] = new(0.1665f, 0.1575f, 145f),
    };
    /// <summary>خطوة الأرقام في لوحات الشعار الطويلة: ثلاثة وأربعة أرقام، ثم الرقمان وإزاحتهما نحو الشعار.</summary>
    const float LogoPitch = 108.9f, LogoFewPitch = 138.4f, LogoFewShift = 56, LogoLetterPitch = 141.5f;
    /// <summary>في الطويلة ذات الخانات الأربع الكتابة على اللوحة الحقيقية أقرب لليمين قليلًا من وسط الخانة.</summary>
    const float LongDigitsShift = 7, LongLettersShift = 10;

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
        bool shrunk = false, few = t.FewDigitsApart && d.Digits.Length <= 2;

        IEnumerable<Item> Run(string chars, GlyphSet set, double scale, float before = 0)
        {
            var size = (t.IsOld ? OldSizes : t.IsLong ? LongSizes : NewSizes)[set];
            if (t.FewDigitsApart)
                size = size with { Pitch = set is GlyphSet.ArabicLetters or GlyphSet.LatinLetters ? LogoLetterPitch : few ? LogoFewPitch : LogoPitch };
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
        // الرفع والخفض نسبة من ارتفاع اللوحة، فيبقى مداه مناسبًا للطويلة.
        void Put(IEnumerable<Item> items, SKRect cell, float shift = 0) =>
            shrunk |= Place(items.ToList(), cell, (float)d.OffsetY * t.Height / 800, shift, text, boxes);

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
            bool cells = t.IsLong && !t.FewDigitsApart;
            float digits = cells ? LongDigitsShift : few ? LogoFewShift : 0, letters = cells ? LongLettersShift : 0;
            Put(Run(arDigits, GlyphSet.ArabicDigits, d.DigitScale), t.DigitsAr, digits);
            Put(Run(d.Digits, GlyphSet.LatinDigits, d.DigitScale), t.DigitsEn, digits);
            Put(Run(arLetters, GlyphSet.ArabicLetters, d.LetterScale), t.LettersAr, letters);
            Put(Run(PlateText.LatinRow(d.Letters), GlyphSet.LatinLetters, d.LetterScale), t.LettersEn, letters);
        }

        return new PlateArt
        {
            Template = t, Text = text, Shrunk = shrunk, Glyphs = boxes,
            Missing = string.Concat(missing.Distinct()),
        };
    }

    /// <summary>يوزّع الرموز بخطوة ثابتة حول وسط الخانة، ولا يسمح بتلامسها ولا بخروجها من الخانة.</summary>
    static bool Place(List<Item> items, SKRect cell, float offsetY, float shiftX, SKPath output, List<(SKRect, SKRect)> boxes)
    {
        if (items.Count == 0) return false;
        int n = items.Count;
        float room = cell.Width - 2 * Pad;

        float Ink(float f) => items.Sum(i => i.Box.Width * i.ScaleX * f);
        float factor = Math.Min(1, (room - (n - 1) * MinGap) / Ink(1));
        foreach (var i in items)
            factor = Math.Min(factor, (cell.Height - 2 * Pad) / (i.Box.Height * i.ScaleY));

        float Half(int k) => items[k].Box.Width * items[k].ScaleX * factor / 2;
        // المسافة بين أول مركز وآخر مركز، وما يتسع له المكان منها. إذا ضاق يصغر الفراغ بين المجموعتين أولًا ثم الخطوة.
        float steps = items.Sum(i => i.Pitch) - (items[0].Pitch + items[^1].Pitch) / 2, between = items.Sum(i => i.Before);
        float span = room - 2 * Math.Max(Half(0), Half(n - 1));
        float loose = between == 0 ? 0 : Math.Clamp((span - steps) / between, MinGroupGap / OldGroupGap, 1);
        items = items.Select(i => i with { Before = i.Before * loose }).ToList();
        float total = steps + between * loose, squeeze = total > span ? span / total : 1;
        var centers = new float[n];
        centers[0] = cell.MidX - total * squeeze / 2;
        for (int k = 1; k < n; k++)
            centers[k] = centers[k - 1] + ((items[k - 1].Pitch + items[k].Pitch) / 2 + items[k].Before) * squeeze;

        bool tight = centers[0] - Half(0) < cell.Left + Pad - 0.01f || centers[^1] + Half(n - 1) > cell.Right - Pad + 0.01f;
        for (int k = 1; k < n; k++)
            tight |= centers[k] - Half(k) - (centers[k - 1] + Half(k - 1)) < MinGap;
        if (tight)
        {
            // الرموز عريضة على الخطوة الثابتة: فراغات متساوية بينها بدلًا منها.
            float gap = n > 1 ? Math.Min((room - Ink(factor)) / (n - 1), 40) : 0;
            float x = cell.MidX - (Ink(factor) + gap * (n - 1)) / 2;
            for (int k = 0; k < n; k++)
            {
                centers[k] = x + Half(k);
                x += 2 * Half(k) + gap;
            }
        }

        float dx = Math.Min(shiftX, cell.Right - Pad - centers[^1] - Half(n - 1));

        // إزاحة واحدة لكل الصف حتى لا يتجاوز أي رمز حافة الخانة.
        float top = items.Min(i => (i.Box.Top - i.Middle) * i.ScaleY * factor + i.Down) + cell.MidY;
        float bottom = items.Max(i => (i.Box.Bottom - i.Middle) * i.ScaleY * factor + i.Down) + cell.MidY;
        float dy = Math.Max(Math.Min(offsetY, cell.Bottom - Pad - bottom), cell.Top + Pad - top);

        for (int k = 0; k < n; k++)
        {
            var i = items[k];
            float sx = i.ScaleX * factor, sy = i.ScaleY * factor;
            var m = SKMatrix.CreateScaleTranslation(sx, sy, centers[k] + dx - i.Box.MidX * sx, cell.MidY + dy + i.Down - i.Middle * sy);
            output.AddPath(i.Glyph, ref m);
            boxes.Add((m.MapRect(i.Box), cell));
        }
        return factor < 0.995f;
    }

    /// <summary>يرسم اللوحة بإحداثيات القالب. الرسم نفسه للمعاينة ولملف PNG.</summary>
    public void Draw(SKCanvas canvas)
    {
        using var paint = new SKPaint { IsAntialias = true, Color = Template.Background };
        canvas.DrawRoundRect(0, 0, PlateTemplate.Width, Template.Height, Template.Corner, Template.Corner, paint);
        if (Template.Strip is { } strip)
        {
            // يمتد قليلًا تحت الإطار حتى لا يظهر خط فاتح بينهما.
            using var under = new SKPaint { IsAntialias = true, Color = Template.StripColor!.Value, Style = SKPaintStyle.StrokeAndFill, StrokeWidth = 4 };
            canvas.DrawPath(strip, under);
        }
        foreach (var layer in Template.Logo)
        {
            paint.Color = layer.Color;
            canvas.DrawPath(layer.Path, paint);
        }
        paint.Color = Template.Ink;
        canvas.DrawPath(Template.Frame, paint);
        canvas.DrawPath(Template.Art, paint);
        canvas.DrawPath(Text, paint);
        if (Template.Hologram is { } holo)
        {
            canvas.Save();
            using var clip = new SKRoundRect(holo, PlateTemplate.HologramCorner);
            canvas.ClipRoundRect(clip, SKClipOperation.Intersect, true);
            using var cubic = new SKPaint { IsAntialias = true, FilterQuality = SKFilterQuality.High };
            canvas.DrawImage(PlateTemplate.HologramImage, holo, cubic);
            canvas.Restore();
        }
    }

    public byte[] ToPng(int width, bool transparent)
    {
        int height = Template.HeightFor(width);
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
