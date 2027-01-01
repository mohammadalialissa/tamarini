using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
using Avalonia.Headless;
using Avalonia.Headless.XUnit;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Threading;
using Avalonia.VisualTree;
using PlateStudio.Core;
using Xunit;

[assembly: AvaloniaTestApplication(typeof(PlateStudio.Tests.TestApp))]

namespace PlateStudio.Tests;

public static class TestApp
{
    public static AppBuilder BuildAvaloniaApp() => AppBuilder.Configure<App>().UseSkia()
        .UseHeadless(new AvaloniaHeadlessPlatformOptions { UseHeadlessDrawing = false });
}

public class WindowTests
{
    static (MainWindow Window, Library Library) Open(string? dir = null)
    {
        var lib = new Library(dir ?? Path.Combine(Path.GetTempPath(), "plates-ui-" + Guid.NewGuid().ToString("N")));
        var w = new MainWindow(lib);
        w.Show();
        Dispatcher.UIThread.RunJobs();
        return (w, lib);
    }
    static T Get<T>(Control w, string name) where T : Control => w.FindControl<T>(name)!;
    static void Click(Button b) { b.RaiseEvent(new RoutedEventArgs(Button.ClickEvent)); Dispatcher.UIThread.RunJobs(); }
    static void Type(Window w, string box, string text)
    {
        Get<TextBox>(w, box).Focus();
        Get<TextBox>(w, box).SelectAll();
        Dispatcher.UIThread.RunJobs();
        foreach (var c in text) { w.KeyTextInput(c.ToString()); Dispatcher.UIThread.RunJobs(); }
    }
    static (string, string, string, string) Cells(Window w) =>
        (Get<TextBox>(w, "DigitsAr").Text!, Get<TextBox>(w, "LettersAr").Text!, Get<TextBox>(w, "DigitsEn").Text!, Get<TextBox>(w, "LettersEn").Text!);

    [AvaloniaFact]
    public void TypingInOneCellFillsTheOthers()
    {
        var (w, _) = Open();
        Type(w, "DigitsEn", "907");
        Type(w, "LettersAr", "سعد");
        Assert.Equal(("٩٠٧", "سعد", "907", "DES"), Cells(w));
        Type(w, "LettersEn", "KLR");
        Assert.Equal("رلك", Get<TextBox>(w, "LettersAr").Text);
        Type(w, "DigitsAr", "٥٥");
        Assert.Equal("55", Get<TextBox>(w, "DigitsEn").Text);
        Type(w, "LettersAr", "ت");
        Assert.Contains("«ت»", Get<TextBlock>(w, "Message").Text);
    }

    [AvaloniaFact]
    public void SavesAndReopensWithEverySetting()
    {
        var (w, lib) = Open();
        Type(w, "DigitsEn", "31");
        Get<Slider>(w, "DigitScale").Value = 0.8;
        Get<NumericUpDown>(w, "WidthMm").Value = 120;
        Get<CheckBox>(w, "SplitColors").IsChecked = true;
        Click(Get<Button>(w, "SaveDesign"));
        Click(Get<Button>(w, "NewDesign"));
        Assert.Equal("1234", Get<TextBox>(w, "DigitsEn").Text);
        Get<ListBox>(w, "Saved").SelectedIndex = 0;
        Dispatcher.UIThread.RunJobs();
        Assert.Equal("31", Get<TextBox>(w, "DigitsEn").Text);
        Assert.Equal((0.8, 120m, true), (Get<Slider>(w, "DigitScale").Value, Get<NumericUpDown>(w, "WidthMm").Value, Get<CheckBox>(w, "SplitColors").IsChecked!.Value));
        Type(w, "DigitsEn", "32");
        w.Close();

        var (again, _) = Open(lib.Root);
        Assert.Equal("32", Get<TextBox>(again, "DigitsEn").Text); // المسودة تعود بعد الإغلاق
        Directory.Delete(lib.Root, true);
    }

    [AvaloniaFact]
    public void AsksBeforeLosingUnsavedWorkOrDeleting()
    {
        var (w, lib) = Open();
        Click(Get<Button>(w, "SaveDesign"));
        Assert.Single(lib.All());
        Type(w, "DigitsEn", "9");
        Click(Get<Button>(w, "NewDesign"));
        var ask = Get<Border>(w, "Ask");
        Assert.True(ask.IsVisible);
        Assert.Equal("9", Get<TextBox>(w, "DigitsEn").Text);
        Click((Button)Get<StackPanel>(w, "AskButtons").Children[0]); // حفظ ومتابعة
        Assert.False(ask.IsVisible);
        Assert.Equal("9", Assert.Single(lib.All()).Digits);
        Assert.Equal("1234", Get<TextBox>(w, "DigitsEn").Text);

        var delete = Get<ListBox>(w, "Saved").GetVisualDescendants().OfType<Button>().First();
        Click(delete);
        Assert.True(ask.IsVisible);
        Assert.Single(lib.All());
        Click((Button)Get<StackPanel>(w, "AskButtons").Children[0]);
        Assert.Empty(lib.All());
        Directory.Delete(lib.Root, true);
    }

    [AvaloniaFact]
    public void CopyKeepsTheOriginalAndFollowsTheNewPlateNumber()
    {
        var (w, lib) = Open();
        Assert.False(Get<Button>(w, "SaveCopy").IsEnabled);
        Click(Get<Button>(w, "SaveDesign"));
        Type(w, "DigitsEn", "55");
        Click(Get<Button>(w, "SaveCopy"));
        Assert.Equal(["ا ب ح 1234", "ا ب ح 55"], lib.All().Select(d => d.Name).Order());
        Directory.Delete(lib.Root, true);
    }

    [AvaloniaFact]
    public void KeypadAndKindCardsWork()
    {
        var (w, _) = Open();
        var keys = Get<UniformGrid>(w, "Keys").Children.OfType<Button>().ToList();
        Assert.Equal(18, keys.Count);
        for (int i = 0; i < 4; i++) Click(keys[17]);
        Click(keys[5]);
        Click(keys[0]);
        Assert.Equal("سا", Get<TextBox>(w, "LettersAr").Text);
        List<RadioButton> Cards(string name) => Get<UniformGrid>(w, name).Children.OfType<RadioButton>().ToList();
        var kinds = Cards("SquareKinds").Concat(Cards("LongKinds")).ToList();
        Assert.Equal(13, kinds.Count);
        kinds[3].IsChecked = true;
        Dispatcher.UIThread.RunJobs();
        Assert.True(Get<PlateView>(w, "Flat").Art!.Template.IsOld);
        Assert.Single(kinds, k => k.IsChecked == true);

        // تبويب «طويلة» يعرض بطاقاتها دون تغيير اللوحة، واختيار بطاقة يغيّر المقاسات معها.
        Assert.False(Get<UniformGrid>(w, "LongKinds").IsVisible);
        Get<RadioButton>(w, "LongTab").IsChecked = true;
        Dispatcher.UIThread.RunJobs();
        Assert.True(Get<UniformGrid>(w, "LongKinds").IsVisible);
        Assert.False(Get<UniformGrid>(w, "SquareKinds").IsVisible);
        Assert.False(Get<PlateView>(w, "Flat").Art!.Template.IsLong);
        kinds[6].IsChecked = true;
        Dispatcher.UIThread.RunJobs();
        Assert.True(Get<PlateView>(w, "Flat").Art!.Template.IsLong);
        Assert.Contains("200 × 42.3", Get<TextBlock>(w, "SolidInfo").Text);
        Assert.Contains("3200 × 676", (string)Get<ComboBox>(w, "PngWidth").SelectedItem!);
        Assert.Single(kinds, k => k.IsChecked == true);
        Click(Get<Button>(w, "NewDesign"));
        Click((Button)Get<StackPanel>(w, "AskButtons").Children[1]); // متابعة بدون حفظ
        Assert.True(Get<UniformGrid>(w, "SquareKinds").IsVisible);
    }
}
