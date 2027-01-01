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

    [Theory, MemberData(nameof(Kinds))]
    public void EmptyPlateMatchesReferenceImage(PlateKind kind)
    {
        var file = kind switch { PlateKind.NewPrivate => "new-private", PlateKind.OldPrivate => "old-private", PlateKind.NewPublic => "new-public", _ => "old-public" };
        using var reference = SKBitmap.Decode(Path.Combine(AppContext.BaseDirectory, "reference", file + ".jpg"));
        using var ours = SKBitmap.Decode(PlateArt.Build(new PlateDesign { Kind = kind, Digits = "", Letters = "" }).ToPng(1600, false));
        Assert.Equal((reference.Width, reference.Height), (ours.Width, ours.Height));
        int far = 0;
        for (int y = 0; y < 800; y++)
            for (int x = 0; x < 1600; x++)
            {
                // الإطار والمساحات الفارغة فقط: الشعار والكلمات نُقلت إلى أماكنها على اللوحات الحقيقية.
                if (kind is PlateKind.NewPrivate or PlateKind.NewPublic ? x is > 1414 and < 1568 && y is > 32 and < 770 : x is > 420 and < 1180 && y is > 50 and < 255) continue;
                if (x + y < 60 || 1599 - x + y < 60 || x + 799 - y < 60 || 1599 - x + 799 - y < 60) continue; // زوايا الصورة خارج اللوحة
                SKColor a = reference.GetPixel(x, y), b = ours.GetPixel(x, y);
                if (Math.Max(Math.Abs(a.Red - b.Red), Math.Max(Math.Abs(a.Green - b.Green), Math.Abs(a.Blue - b.Blue))) > 100) far++;
            }
        Assert.True(far < 400, $"{far} بكسل مختلف من 1280000");
    }

    [Theory, MemberData(nameof(Kinds))]
    public void EveryLetterCombinationStaysInsideItsCellWithoutTouching(PlateKind kind)
    {
        foreach (var a in PlateText.Arabic)
            foreach (var b in PlateText.Arabic)
                foreach (var c in PlateText.Arabic)
                    Check(new PlateDesign { Kind = kind, Letters = $"{a}{b}{c}", Digits = "0896" }, kind is PlateKind.OldPrivate or PlateKind.OldPublic ? null : false);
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
    public void SizesMatchTheMeasuredRealPlates(PlateKind kind, int digits, double digitHeight, double letterHeight)
    {
        // القياس من الصور بخطأ نحو 3 بكسل من 1600.
        var art = PlateArt.Build(new PlateDesign { Kind = kind, Digits = "1111"[..digits], Letters = "عسد" });
        Assert.False(art.Shrunk);
        Assert.Equal(digitHeight, art.Glyphs[0].Ink.Height, 4.0);
        Assert.Equal(kind is PlateKind.NewPrivate or PlateKind.NewPublic ? 169.6 : 217, art.Glyphs[1].Ink.MidX - art.Glyphs[0].Ink.MidX, 0.5);
        if (letterHeight > 0) Assert.Equal(letterHeight, art.Glyphs[2 * digits + 2].Ink.Height, 4.0); // ع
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
                Clipper2Lib.Paths64 a = Regions.From(before, 0.05), b = Regions.From(after, 0.05);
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
                    data.Add(kind, digits[i], letters[i], new[] { 60, 120, 200, 310, 400, 80, 250 }[i]);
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
        Assert.Equal(width / 2, max.Y - min.Y, 0.01);
        Assert.Equal(0, min.Z, 0.0001);
        Assert.Equal(3.2, max.Z, 0.0001);
        Assert.All(s.Parts, p => Assert.True(p.Mesh.IsWatertight(), p.Name));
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
        Assert.Equal(("1299", "اب", 400.0, "x.ttf"), (d.Digits, d.Letters, d.WidthMm, d.ArabicFont));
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
