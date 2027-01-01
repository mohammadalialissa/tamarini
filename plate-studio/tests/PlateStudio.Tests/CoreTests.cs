using PlateStudio.Core;
using SkiaSharp;
using Xunit;

namespace PlateStudio.Tests;

public class PlateTextTests
{
    [Theory]
    [InlineData("١٢٣٤", "1234")]
    [InlineData("۱۲", "12")]
    [InlineData(" 1 2-3 4 5", "1234")]
    [InlineData("abc", "")]
    [InlineData(null, "")]
    public void Digits(string? typed, string expected) => Assert.Equal(expected, PlateText.Digits(typed));

    [Theory]
    [InlineData("أ ب ح", "ابح")]
    [InlineData("يةؤ", "ىهو")]
    [InlineData("تاب", "اب")]
    [InlineData("jba", "حبا")]
    public void ArabicBox(string typed, string expected) => Assert.Equal(expected, PlateText.Letters(typed));

    [Fact]
    public void LatinRowSitsUnderItsArabicLetter()
    {
        // «ا ب ح» تُقرأ من اليمين، فالصف الإنجليزي من اليسار J B A.
        Assert.Equal("JBA", PlateText.LatinRow("ابح"));
        Assert.Equal("ابح", PlateText.Letters("JBA", latinRow: true));
    }

    [Fact]
    public void RejectsLettersNotOnSaudiPlates()
    {
        Assert.Equal('ت', PlateText.Rejected("ات"));
        Assert.Equal('C', PlateText.Rejected("AC"));
        Assert.Null(PlateText.Rejected("أبح 123 JBA"));
    }
}

public class ArtTests
{
    public static TheoryData<PlateKind> Kinds => [.. Enum.GetValues<PlateKind>()];
    public static TheoryData<PlateKind> SquareKinds => [.. PlateTemplate.Kinds.Where(k => !k.Long).Select(k => k.Kind)];

    [Fact]
    public void EveryKindHasATemplateAndALabel()
    {
        Assert.Equal(Enum.GetValues<PlateKind>().Order(), PlateTemplate.Kinds.Select(k => k.Kind).Order());
        Assert.All(PlateTemplate.Kinds, k => Assert.Equal(k.Long, PlateTemplate.For(k.Kind).IsLong));
    }

    [Theory, MemberData(nameof(SquareKinds))]
    public void EmptyPlateMatchesReferenceImage(PlateKind kind)
    {
        var file = PlateTemplate.Kinds.First(k => k.Kind == kind).File;
        using var reference = SKBitmap.Decode(Path.Combine(AppContext.BaseDirectory, "reference", file + ".jpg"));
        using var ours = SKBitmap.Decode(PlateArt.Build(new PlateDesign { Kind = kind, Digits = "", Letters = "" }).ToPng(1600, false));
        Assert.Equal((reference.Width, reference.Height), (ours.Width, ours.Height));
        int far = 0;
        for (int y = 0; y < 800; y++)
            for (int x = 0; x < 1600; x++)
            {
                // الإطار والمساحات الفارغة فقط: الشعار والكلمات نُقلت إلى أماكنها على اللوحات الحقيقية.
                if (!PlateTemplate.For(kind).IsOld ? x is > 1414 and < 1568 && y is > 32 and < 770 : x is > 420 and < 1180 && y is > 50 and < 255 && kind != PlateKind.OldExport) continue;
                if (x + y < 60 || 1599 - x + y < 60 || x + 799 - y < 60 || 1599 - x + 799 - y < 60) continue; // زوايا الصورة خارج اللوحة
                SKColor a = reference.GetPixel(x, y), b = ours.GetPixel(x, y);
                if (Math.Max(Math.Abs(a.Red - b.Red), Math.Max(Math.Abs(a.Green - b.Green), Math.Abs(a.Blue - b.Blue))) > 100) far++;
            }
        Assert.True(far < 400, $"{far} بكسل مختلف من 1280000");
    }

    [Theory, MemberData(nameof(Kinds))]
    public void WritingAreasAreClearOfTheLogoAndTheFrame(PlateKind kind)
    {
        var d = new PlateDesign { Kind = kind, Digits = "", Letters = "" };
        var t = PlateTemplate.For(kind);
        using var bmp = SKBitmap.Decode(PlateArt.Build(d).ToPng(1600, false));
        Assert.Equal((1600, (int)t.Height), (bmp.Width, bmp.Height));
        foreach (var c in t.Row is { } row ? [row] : new[] { t.DigitsAr, t.DigitsEn, t.LettersAr, t.LettersEn })
            for (int y = (int)c.Top + 10; y < c.Bottom - 10; y++)
                for (int x = (int)c.Left + 10; x < c.Right - 10; x++)
                {
                    bool corner = Math.Min(x - c.Left, c.Right - x) < 30 && Math.Min(y - c.Top, c.Bottom - y) < 30; // زوايا الخانة المدورة
                    Assert.True(corner || bmp.GetPixel(x, y) == t.Background, $"{x},{y}");
                }
    }

    [Theory]
    [InlineData(PlateKind.LongEmblemColor, 777, 120, "#01300C")]
    [InlineData(PlateKind.LongEmblemColor, 777, 240, "#C5780C")]
    [InlineData(PlateKind.LongEmblem, 777, 120, "#000000")]
    [InlineData(PlateKind.LongVision, 794, 36, "#328712")]
    [InlineData(PlateKind.LongAlUla, 690, 180, "#C3A17D")]
    [InlineData(PlateKind.LongAlUla, 690, 250, "#8E582D")]
    [InlineData(PlateKind.LongDiriyah, 905, 150, "#D9774B")]
    [InlineData(PlateKind.LongPublic, 750, 60, "#000C92")]
    [InlineData(PlateKind.NewExport, 1500, 720, "#000000")]
    [InlineData(PlateKind.OldExport, 800, 17, "#FFFFFF")]
    [InlineData(PlateKind.OldExport, 800, 300, "#000000")]
    public void ColorsMatchTheReferences(PlateKind kind, int x, int y, string color)
    {
        using var bmp = SKBitmap.Decode(PlateArt.Build(new PlateDesign { Kind = kind, Digits = "", Letters = "" }).ToPng(1600, false));
        Assert.Equal(SKColor.Parse(color), bmp.GetPixel(x, y));
    }

    [Theory, MemberData(nameof(Kinds))]
    public void EveryLetterCombinationStaysInsideItsCellWithoutTouching(PlateKind kind)
    {
        foreach (var a in PlateText.Arabic)
            foreach (var b in PlateText.Arabic)
                foreach (var c in PlateText.Arabic)
                    Check(new PlateDesign { Kind = kind, Letters = $"{a}{b}{c}", Digits = "0896" }, PlateTemplate.For(kind).IsOld ? null : false);
    }

    [Theory, MemberData(nameof(Kinds))]
    public void ExtremeAdjustmentsStayInsideTheCell(PlateKind kind)
    {
        foreach (var digits in new[] { "", "1", "12", "888", "0000" })
            foreach (var letters in new[] { "", "ا", "سص", "قسص" })
                foreach (var size in new[] { 0.6, 1.3 })
                    foreach (var gap in new[] { 0.7, 1.3 })
                        foreach (var y in new[] { -40, 40 })
                            Check(new PlateDesign { Kind = kind, Digits = digits, Letters = letters, DigitScale = size, LetterScale = size, Spacing = gap, OffsetY = y, LettersFirst = y > 0 }, null);
    }

    static void Check(PlateDesign d, bool? shrunk)
    {
        var art = PlateArt.Build(d);
        if (shrunk is { } s) Assert.Equal(s, art.Shrunk);
        foreach (var cell in art.Glyphs.GroupBy(g => g.Cell))
        {
            var inks = cell.Select(g => g.Ink).ToList();
            foreach (var i in inks)
                Assert.True(i.Left >= cell.Key.Left + 8 && i.Right <= cell.Key.Right - 8 && i.Top >= cell.Key.Top + 8 && i.Bottom <= cell.Key.Bottom - 8, $"{d} {i} خارج {cell.Key}");
            for (int k = 1; k < inks.Count; k++) Assert.True(inks[k].Left - inks[k - 1].Right > 5, $"{d} تلامس");
        }
    }

    [Theory]
    [InlineData(1600, true)]
    [InlineData(9600, false)]
    public void PngIsValidAndHasTheChosenBackground(int width, bool transparent)
    {
        var png = PlateArt.Build(new PlateDesign { Kind = PlateKind.OldPublic }).ToPng(width, transparent);
        using var bmp = SKBitmap.Decode(png);
        Assert.Equal((width, width / 2), (bmp.Width, bmp.Height));
        Assert.Equal(transparent ? (byte)0 : (byte)255, bmp.GetPixel(0, 0).Alpha);
        if (!transparent) Assert.Equal(SKColors.White, bmp.GetPixel(0, 0));
        Assert.Equal(new SKColor(0, 12, 146), bmp.GetPixel(width / 2, 3 * width / 1600));
    }

    [Theory]
    [InlineData(PlateKind.NewPrivate, 3, 281, 183)]
    [InlineData(PlateKind.NewPublic, 4, 281, 183)]
    [InlineData(PlateKind.OldPrivate, 3, 378, 0)]
    [InlineData(PlateKind.OldPublic, 3, 378, 0)]
    [InlineData(PlateKind.NewExport, 3, 281, 183)]
    [InlineData(PlateKind.LongPrivate, 3, 110, 111, 144.2)]
    [InlineData(PlateKind.LongPublic, 4, 110, 111, 144.2)]
    [InlineData(PlateKind.LongEmblem, 3, 110, 111, 108.9)]
    [InlineData(PlateKind.LongEmblem, 2, 110, 111, 138.4)]
    [InlineData(PlateKind.LongDiriyah, 4, 110, 111, 108.9)]
    public void SizesMatchTheMeasuredRealPlates(PlateKind kind, int digits, double digitHeight, double letterHeight, double pitch = 0)
    {
        // القياس من الصور بخطأ نحو 3 بكسل من 1600.
        var art = PlateArt.Build(new PlateDesign { Kind = kind, Digits = "1111"[..digits], Letters = "عسد" });
        Assert.False(art.Shrunk);
        Assert.Equal(digitHeight, art.Glyphs[0].Ink.Height, 4.0);
        Assert.Equal(pitch > 0 ? pitch : art.Template.IsOld ? 217 : 169.6, art.Glyphs[1].Ink.MidX - art.Glyphs[0].Ink.MidX, 0.5);
        if (letterHeight > 0) Assert.Equal(letterHeight, art.Glyphs[2 * digits + 2].Ink.Height, 4.0); // ع
    }

    [Theory]
    [InlineData(PlateKind.LongPrivate, 3, 379.8, 1290)]
    [InlineData(PlateKind.LongPublic, 4, 379.8, 1290)]
    [InlineData(PlateKind.LongEmblem, 3, 318.6, 1268)]
    [InlineData(PlateKind.LongEmblem, 2, 374.8, 1268)]
    [InlineData(PlateKind.LongEmblemColor, 4, 318.6, 1268)]
    [InlineData(PlateKind.LongVision, 1, 374.8, 1268)]
    public void WritingOnLongPlatesSitsWhereTheRealOnesHaveIt(PlateKind kind, int digits, double digitsX, double lettersX)
    {
        var g = PlateArt.Build(new PlateDesign { Kind = kind, Digits = "1111"[..digits], Letters = "ااا" }).Glyphs;
        for (int row = 0; row < 2; row++)
        {
            Assert.Equal(digitsX, g.Skip(row * digits).Take(digits).Average(b => b.Ink.MidX), 1.0);
            Assert.Equal(lettersX, g.Skip(2 * digits + row * 3).Take(3).Average(b => b.Ink.MidX), 1.0);
        }
    }

    [Fact]
    public void SmoothingKeepsTheShapeOfEveryGlyph()
    {
        var raw = new[] { "AbuZayedArabic-Regular.ttf", "AbuZayed-Regular.ttf" }.Select(f => PlateFont.FromBytes(PlateTemplate.Resource(f))!).ToArray();
        double worst = 0;
        foreach (var set in Enum.GetValues<GlyphSet>())
            foreach (var c in PlateFont.Characters(set))
            {
                bool ar = set is GlyphSet.ArabicDigits or GlyphSet.ArabicLetters;
                var before = raw[ar ? 0 : 1].Glyph(c)!;
                var after = (ar ? PlateFont.Arabic : PlateFont.Latin).Glyph(c)!;
                // متوسط تحرك الحافة أقل من نصف وحدة من ألف.
                Clipper2Lib.Paths64 a = Regions.From(before, 0.05, 0), b = Regions.From(after, 0.05, 0);
                double length = 0;
                using var outline = new SKPathMeasure(after);
                do length += outline.Length; while (outline.NextContour());
                double shift = (Area(Regions.Difference(a, b)) + Area(Regions.Difference(b, a))) / length;
                worst = Math.Max(worst, shift);
                Assert.True(shift < 0.5, $"{c}: {shift:0.00}");
                Assert.Equal(before.TightBounds.Height, after.TightBounds.Height, 2.5);
                Assert.Equal(before.TightBounds.Width, after.TightBounds.Width, 2.5);
            }
        Assert.True(worst > 0); // المقارنة بالخط الأصلي وليست بنفسه
        static double Area(Clipper2Lib.Paths64 p) => Math.Abs(Clipper2Lib.Clipper.Area(p)) / (Regions.Unit * Regions.Unit);
    }

    [Fact]
    public void MissingGlyphsComeFromTheAttachedFont()
    {
        var ui = PlateFont.FromBytes(PlateTemplate.Resource("AbuZayed-Regular.ttf"))!;
        Assert.Equal("", PlateArt.Build(new PlateDesign(), ui, ui).Missing);
        Assert.Null(PlateFont.FromBytes([1, 2, 3, 4]));
    }
}

public class SolidTests
{
    public static TheoryData<PlateKind, string, string, double> Cases
    {
        get
        {
            var data = new TheoryData<PlateKind, string, string, double>();
            string[] letters = ["ابح", "درس", "صطع", "قكل", "منه", "وىا", "سصق"], digits = ["1234", "5678", "9012", "0", "88", "360", "4569"];
            foreach (var kind in Enum.GetValues<PlateKind>())
                for (int i = 0; i < letters.Length; i++)
                    data.Add(kind, digits[i], letters[i], (PlateTemplate.For(kind).IsLong ? new[] { 60, 120, 300, 520, 400, 200, 250 } : [60, 120, 200, 310, 400, 80, 250])[i]);
            data.Add(PlateKind.NewPublic, "", "", 200);
            return data;
        }
    }

    [Theory, MemberData(nameof(Cases))]
    public void SolidIsClosedAndHasTheRequestedSize(PlateKind kind, string digits, string letters, double width)
    {
        var art = PlateArt.Build(new PlateDesign { Kind = kind, Digits = digits, Letters = letters });
        var s = PlateSolid.Build(art, width, 2, 1.2);
        Assert.True(s.Whole.IsWatertight());
        var (min, max) = s.Whole.Bounds();
        Assert.Equal(width, max.X - min.X, 0.01);
        Assert.Equal(width * art.Template.Height / 1600, max.Y - min.Y, 0.01);
        Assert.Equal(0, min.Z, 0.0001);
        Assert.Equal(3.2, max.Z, 0.0001);
        Assert.All(s.Parts, p => Assert.True(p.Mesh.IsWatertight(), p.Name));
        Assert.Equal(s.Parts.Count, s.Parts.Select(p => p.Name).Distinct().Count()); // كل اسم ملف مستقل
        // مجموع أجزاء الألوان يساوي القطعة الواحدة: لا تداخل ولا فراغ. الفضي فوق الأزرق مباشرة.
        Assert.Equal(1, s.Parts.Sum(p => p.Mesh.Volume()) / s.Whole.Volume(), 0.0005);

        var stl = s.Whole.ToStl();
        Assert.Equal(84 + 50 * s.Whole.Triangles.Count, stl.Length);
        Assert.Equal(s.Whole.Triangles.Count, BitConverter.ToInt32(stl, 80));
    }

    [Fact]
    public void WorksWithAnotherFont()
    {
        var font = PlateFont.FromBytes(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "reference", "IBMPlexSansArabic-SemiBold.ttf")))!;
        foreach (var kind in Enum.GetValues<PlateKind>())
            foreach (var letters in new[] { "قصس", "ىهن", "طكع" })
            {
                var art = PlateArt.Build(new PlateDesign { Kind = kind, Letters = letters, Digits = "4680" }, font, font);
                Assert.Equal("", art.Missing);
                Assert.True(PlateSolid.Build(art, 200, 2, 1.2).Whole.IsWatertight());
            }
    }

    [Fact]
    public void LowestReliefStillKeepsEveryLayer()
    {
        var s = PlateSolid.Build(PlateArt.Build(new PlateDesign { Kind = PlateKind.NewPublic }), 100, 0.8, 1);
        Assert.True(s.Whole.IsWatertight());
        Assert.Equal(1.8, s.Whole.Bounds().Max.Z, 0.0001);
    }
}

public sealed class LibraryTests : IDisposable
{
    readonly string _dir = Path.Combine(Path.GetTempPath(), "plates-" + Guid.NewGuid().ToString("N"));
    public void Dispose() { if (Directory.Exists(_dir)) Directory.Delete(_dir, true); }

    [Fact]
    public void SavesReopensUpdatesAndDeletes()
    {
        var lib = new Library(_dir);
        Assert.Empty(lib.All());
        var saved = lib.Save(new PlateDesign { Name = "لوحتي", Digits = "77", Letters = "سعد", Kind = PlateKind.OldPublic, WidthMm = 150, OffsetY = -3 });
        Assert.Equal(saved, Assert.Single(lib.All()));
        lib.Save(saved with { Digits = "78" });
        Assert.Equal("78", Assert.Single(lib.All()).Digits);
        lib.Delete(saved);
        Assert.Empty(lib.All());
    }

    [Fact]
    public void IgnoresBrokenFilesAndRepairsBadValues()
    {
        var lib = new Library(_dir);
        Library.Write(Path.Combine(_dir, "design-x.json"), "{ broken"u8.ToArray());
        Library.Write(Path.Combine(_dir, "design-y.json"),
            """{"Id":"../../evil","Digits":"12x999","Letters":"تاب","WidthMm":9999,"ArabicFont":"../../x.ttf"}"""u8.ToArray());
        var d = Assert.Single(lib.All());
        Assert.DoesNotContain("/", d.Id);
        Assert.Equal(("1299", "اب", 520.0, "x.ttf"), (d.Digits, d.Letters, d.WidthMm, d.ArabicFont));
        Assert.Null(lib.Font(d.ArabicFont));
    }

    [Fact]
    public void KeepsACopyOfAddedFonts()
    {
        var lib = new Library(_dir);
        var bytes = PlateTemplate.Resource("AbuZayed-Regular.ttf");
        var name = lib.AddFont("My Font.ttf", bytes);
        Assert.Equal(name, lib.AddFont("My Font.ttf", bytes));
        Assert.NotEqual(name, lib.AddFont("My Font.ttf", PlateTemplate.Resource("AbuZayedArabic-Regular.ttf")));
        Assert.Equal("Abu Zayed", lib.Font(name)!.FamilyName);
    }
}
