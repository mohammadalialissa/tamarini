using Avalonia;
using PlateStudio.Core;

namespace PlateStudio;

static class Program
{
    [STAThread]
    public static int Main(string[] args)
    {
        if (args is ["--self-test", var folder]) return SelfTest(folder);
        return BuildAvaloniaApp().StartWithClassicDesktopLifetime(args);
    }

    // الرسم بالمعالج: الواجهة خفيفة ولا تحتاج بطاقة رسومات، وبهذا لا تتأثر بتعريفاتها.
    public static AppBuilder BuildAvaloniaApp() => AppBuilder.Configure<App>().UsePlatformDetect()
        .With(new Win32PlatformOptions { RenderingMode = [Win32RenderingMode.Software] }).LogToTrace();

    /// <summary>يصدّر الأنواع الأربعة إلى مجلد دون فتح النافذة، للتأكد من سلامة الملفات على أي جهاز.</summary>
    static int SelfTest(string folder)
    {
        try
        {
            foreach (var kind in Enum.GetValues<PlateKind>())
            {
                var d = new PlateDesign { Kind = kind, Digits = kind is PlateKind.OldPrivate or PlateKind.OldPublic ? "573" : "1234" };
                var art = PlateArt.Build(d);
                var solid = PlateSolid.Build(art, d.WidthMm, d.BaseMm, d.ReliefMm);
                Library.Write(Path.Combine(folder, kind + ".png"), art.ToPng(d.PngWidth, d.PngTransparent));
                Library.Write(Path.Combine(folder, kind + ".stl"), solid.Whole.ToStl());
                foreach (var (name, mesh) in solid.Parts)
                    Library.Write(Path.Combine(folder, $"{kind}-{name}.stl"), mesh.ToStl());
            }
            Library.Write(Path.Combine(folder, "ok.txt"), "ok"u8.ToArray());
            return 0;
        }
        catch (Exception e)
        {
            Library.Write(Path.Combine(folder, "error.txt"), System.Text.Encoding.UTF8.GetBytes(e.ToString()));
            return 1;
        }
    }
}
