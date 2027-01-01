using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using Avalonia.Layout;
using Avalonia.Media;
using Avalonia.Platform.Storage;
using Avalonia.Threading;
using PlateStudio.Core;

namespace PlateStudio;

public sealed record SavedItem(PlateDesign Design, PlateArt Art)
{
    public string Title => Design.Name;
}

public sealed partial class MainWindow : Window
{
    static readonly int[] PngWidths = [1600, 3200, 6400, 9600];
    static readonly (string Label, int Width)[] SquareSizes = [("ميدالية 80", 80), ("مكتب 200", 200), ("كامل 310", 310)];
    static readonly (string Label, int Width)[] LongSizes = [("ميدالية 120", 120), ("مكتب 300", 300), ("كامل 520", 520)];

    readonly Library _library;
    readonly Dictionary<PlateKind, (RadioButton Button, PlateView View)> _kinds = [];
    readonly DispatcherTimer _solidTimer = new() { Interval = TimeSpan.FromMilliseconds(180) };
    PlateDesign _design;
    PlateDesign? _savedAs;
    PlateArt _art = null!;
    PlateFont? _arabic, _latin;
    PlateKind? _shownKind;
    string _notice = "";
    bool _syncing;
    int _solidRun;

    public MainWindow() : this(Library.Default) { }

    public MainWindow(Library library)
    {
        InitializeComponent();
        _library = library;
        BuildLists();
        Wire();

        var saved = _library.All();
        _design = _library.Draft ?? new PlateDesign();
        _savedAs = saved.FirstOrDefault(d => d.Id == _design.Id);
        LoadFonts();
        Refresh();
        ShowSaved();
    }

    // ---------- البناء والربط ----------

    void BuildLists()
    {
        foreach (var (kind, _, label, isLong) in PlateTemplate.Kinds)
        {
            var view = new PlateView { Height = isLong ? 28 : 40, HorizontalAlignment = HorizontalAlignment.Center };
            var button = new RadioButton
            {
                GroupName = "kind", Margin = new Thickness(4),
                Content = new StackPanel
                {
                    Spacing = 4,
                    Children = { view, new TextBlock { Text = label, FontSize = 12, HorizontalAlignment = HorizontalAlignment.Center } },
                },
            };
            button.Classes.Add("kind");
            button.IsCheckedChanged += (_, _) => { if (button.IsChecked == true) Change(d => d with { Kind = kind }); };
            (isLong ? LongKinds : SquareKinds).Children.Add(button);
            _kinds[kind] = (button, view);
        }

        Button Key(object content, Action press, string tip)
        {
            var b = new Button
            {
                Content = content, Margin = new Thickness(2), Padding = new Thickness(0, 4),
                HorizontalAlignment = HorizontalAlignment.Stretch, VerticalAlignment = VerticalAlignment.Stretch,
            };
            ToolTip.SetTip(b, tip);
            b.Click += (_, _) => press();
            Keys.Children.Add(b);
            return b;
        }
        for (int i = 0; i < PlateText.Arabic.Length; i++)
        {
            char ar = PlateText.Arabic[i], en = PlateText.Latin[i];
            Key(new StackPanel
            {
                Orientation = Orientation.Horizontal, Spacing = 7, HorizontalAlignment = HorizontalAlignment.Center,
                Children =
                {
                    new TextBlock { Text = ar.ToString(), FontSize = 17, FontWeight = FontWeight.Medium },
                    new TextBlock { Text = en.ToString(), FontSize = 12, Foreground = Brushes.DimGray, VerticalAlignment = VerticalAlignment.Center },
                },
            }, () => Change(d => d with { Letters = d.Letters.Length < PlateText.MaxLetters ? d.Letters + ar : d.Letters[..^1] + ar }), $"{ar} = {en}");
        }
        Key(new TextBlock { Text = "مسح", FontSize = 13 }, () => Change(d => d with { Letters = d.Letters.Length > 0 ? d.Letters[..^1] : "" }), "مسح آخر حرف");

        for (int i = 0; i < SquareSizes.Length; i++)
        {
            int at = i;
            var b = new Button { Margin = new Thickness(3, 0), HorizontalAlignment = HorizontalAlignment.Stretch, Padding = new Thickness(2, 5) };
            b.Classes.Add("small");
            b.Click += (_, _) => WidthMm.Value = Presets[at].Width;
            Sizes.Children.Add(b);
        }
    }

    (string Label, int Width)[] Presets => _art.Template.IsLong ? LongSizes : SquareSizes;

    /// <summary>ما يتبع شكل اللوحة: البطاقات الظاهرة ودقة الصورة والمقاسات الجاهزة.</summary>
    void ShowShape()
    {
        bool isLong = _art.Template.IsLong;
        (SquareTab.IsChecked, LongTab.IsChecked) = (!isLong, isLong);
        PngWidth.ItemsSource = PngWidths.Select(w => $"{Ltr($"{w} × {_art.Template.HeightFor(w)}")} بكسل").ToList();
        for (int i = 0; i < Presets.Length; i++) ((Button)Sizes.Children[i]).Content = Presets[i].Label;
    }

    void ShowCards()
    {
        bool isLong = LongTab.IsChecked == true;
        (SquareKinds.IsVisible, LongKinds.IsVisible) = (!isLong, isLong);
        foreach (var (kind, _, _, itsLong) in PlateTemplate.Kinds)
            if (itsLong == isLong)
                _kinds[kind].View.Art = kind == _design.Kind ? _art : PlateArt.Build(_design with { Kind = kind }, _arabic, _latin);
    }

    /// <summary>خانات اللوحة الأربع: ما تعرضه كل واحدة، وما تغيّره إذا كُتب فيها.</summary>
    (TextBox Box, Func<PlateDesign, string> Show, Func<PlateDesign, string, PlateDesign> Set)[] Cells =>
    [
        (DigitsAr, d => PlateText.ArabicDigits(d.Digits), (d, t) => d with { Digits = PlateText.Digits(t) }),
        (DigitsEn, d => d.Digits, (d, t) => d with { Digits = PlateText.Digits(t) }),
        (LettersAr, d => d.Letters, (d, t) => d with { Letters = PlateText.Letters(t) }),
        (LettersEn, d => PlateText.LatinRow(d.Letters), (d, t) => d with { Letters = PlateText.Letters(t, latinRow: true) }),
    ];

    void Wire()
    {
        LongTab.IsCheckedChanged += (_, _) => { if (!_syncing) ShowCards(); };
        foreach (var cell in Cells)
        {
            cell.Box.TextChanged += (_, _) =>
            {
                // الحدث يصل متأخرًا، فقد يكون عن نص كتبه البرنامج نفسه.
                var text = cell.Box.Text ?? "";
                if (text == cell.Show(_design)) return;
                _design = cell.Set(_design, text);
                _notice = PlateText.Rejected(text) is { } c ? $"الحرف «{c}» غير مستخدم في لوحات السيارات السعودية." : "";
                Refresh();
            };
            cell.Box.GotFocus += (_, _) => Dispatcher.UIThread.Post(cell.Box.SelectAll);
        }

        void Slide(Slider s, Func<PlateDesign, double, PlateDesign> set) =>
            s.ValueChanged += (_, e) => { if (!_syncing) Change(d => set(d, Math.Round(e.NewValue, 2))); };
        Slide(DigitScale, (d, v) => d with { DigitScale = v });
        Slide(LetterScale, (d, v) => d with { LetterScale = v });
        Slide(Spacing, (d, v) => d with { Spacing = v });
        Slide(OffsetY, (d, v) => d with { OffsetY = Math.Round(v) });
        LettersFirst.IsCheckedChanged += (_, _) => Change(d => d with { LettersFirst = LettersFirst.IsChecked == true });
        ResetFine.Click += (_, _) => Change(d => d with { DigitScale = 1, LetterScale = 1, Spacing = 1, OffsetY = 0, LettersFirst = false });

        PickArabicFont.Click += async (_, _) => await PickFont(true);
        PickLatinFont.Click += async (_, _) => await PickFont(false);
        ResetArabicFont.Click += (_, _) => SetFonts(d => d with { ArabicFont = null });
        ResetLatinFont.Click += (_, _) => SetFonts(d => d with { LatinFont = null });

        PngWidth.SelectionChanged += (_, _) => { if (PngWidth.SelectedIndex >= 0) Change(d => d with { PngWidth = PngWidths[PngWidth.SelectedIndex] }); };
        PngTransparent.IsCheckedChanged += (_, _) => Change(d => d with { PngTransparent = PngTransparent.IsChecked == true });
        void Number(NumericUpDown n, Func<PlateDesign, double, PlateDesign> set) =>
            n.ValueChanged += (_, e) => { if (e.NewValue is { } v) Change(d => set(d, (double)v)); };
        Number(WidthMm, (d, v) => d with { WidthMm = v });
        Number(BaseMm, (d, v) => d with { BaseMm = v });
        Number(ReliefMm, (d, v) => d with { ReliefMm = v });
        SplitColors.IsCheckedChanged += (_, _) => Change(d => d with { SplitColors = SplitColors.IsChecked == true });

        DesignName.TextChanged += (_, _) => Change(d => d with { Name = DesignName.Text?.Trim() ?? "" });
        SaveDesign.Click += (_, _) => Save();
        SaveCopy.Click += (_, _) => Save(copy: true);
        NewDesign.Click += (_, _) => Replace(() => Open(new PlateDesign(), false));
        Saved.SelectionChanged += (_, _) =>
        {
            if (_syncing || Saved.SelectedItem is not SavedItem item || item.Design.Id == _design.Id) return;
            Replace(() => Open(item.Design, true));
        };

        SolidTab.IsCheckedChanged += (_, _) =>
        {
            bool solid = SolidTab.IsChecked == true;
            (Flat.IsVisible, Solid.IsVisible, ResetView.IsVisible) = (!solid, solid, solid);
            _notice = "";
            if (solid) QueueSolid();
            ShowMessage();
        };
        ResetView.Click += (_, _) => Solid.ResetView();
        _solidTimer.Tick += async (_, _) => { _solidTimer.Stop(); await UpdateSolid(); };

        ExportPng.Click += async (_, _) => await Export(ExportPng, SavePng);
        ExportStl.Click += async (_, _) => await Export(ExportStl, SaveStl);

        KeyDown += (_, e) =>
        {
            if (Ask.IsVisible) return;
            if (e.KeyModifiers == KeyModifiers.Control && e.Key == Key.S) { Save(); e.Handled = true; }
            if (e.KeyModifiers == KeyModifiers.Control && e.Key == Key.N) { Replace(() => Open(new PlateDesign(), false)); e.Handled = true; }
        };
        Opened += (_, _) =>
        {
            if (Screens.ScreenFromWindow(this) is not { } screen) return;
            var area = screen.WorkingArea.Size.ToSize(screen.Scaling);
            if (Width > area.Width || Height + 40 > area.Height) WindowState = WindowState.Maximized;
        };
        Closing += (_, _) => Try(() => _library.Draft = _design);
    }

    /// <summary>يعزل نصًا من اليسار لليمين داخل جملة عربية حتى لا ينقلب ترتيبه.</summary>
    static string Ltr(string s) => "\u2066" + s + "\u2069";

    // ---------- الحالة ----------

    void Change(Func<PlateDesign, PlateDesign> change)
    {
        if (_syncing) return;
        var next = change(_design);
        if (next == _design) return;
        _design = next;
        _notice = "";
        Refresh();
    }

    void Refresh()
    {
        _syncing = true;
        _art = PlateArt.Build(_design, _arabic, _latin);
        Flat.Art = _art;
        if (_shownKind != _design.Kind) ShowShape();
        _shownKind = _design.Kind;
        foreach (var (kind, (button, _)) in _kinds) button.IsChecked = kind == _design.Kind;
        ShowCards();

        foreach (var (box, show, _) in Cells)
        {
            var text = show(_design);
            if ((box.Text ?? "") == text) continue;
            box.Text = text;
            box.CaretIndex = text.Length;
        }
        if ((DesignName.Text?.Trim() ?? "") != _design.Name) DesignName.Text = _design.Name;

        DigitScale.Value = _design.DigitScale;
        LetterScale.Value = _design.LetterScale;
        Spacing.Value = _design.Spacing;
        OffsetY.Value = _design.OffsetY;
        DigitScaleText.Text = $"{_design.DigitScale * 100:0}%";
        LetterScaleText.Text = $"{_design.LetterScale * 100:0}%";
        SpacingText.Text = $"{_design.Spacing * 100:0}%";
        OffsetYText.Text = _design.OffsetY == 0 ? "0" : _design.OffsetY < 0 ? $"أعلى {-_design.OffsetY:0}" : $"أسفل {_design.OffsetY:0}";
        LettersFirst.IsEnabled = _art.Template.IsOld;
        LettersFirst.IsChecked = _design.LettersFirst;
        ArabicFontName.Text = _arabic?.FamilyName ?? "Abu Zayed Arabic (المرفق)";
        LatinFontName.Text = _latin?.FamilyName ?? "Abu Zayed (المرفق)";
        ResetArabicFont.IsEnabled = _design.ArabicFont is not null;
        ResetLatinFont.IsEnabled = _design.LatinFont is not null;

        PngWidth.SelectedIndex = Math.Max(0, Array.IndexOf(PngWidths, _design.PngWidth));
        (PngTransparent.IsChecked, PngWhite.IsChecked) = (_design.PngTransparent, !_design.PngTransparent);
        WidthMm.Value = (decimal)_design.WidthMm;
        BaseMm.Value = (decimal)_design.BaseMm;
        ReliefMm.Value = (decimal)_design.ReliefMm;
        SplitColors.IsChecked = _design.SplitColors;
        SaveCopy.IsEnabled = _savedAs is not null;

        SolidInfo.Text = $"المقاس {Ltr($"{_design.WidthMm:0.#} × {_design.WidthMm * _art.Template.Height / PlateTemplate.Width:0.#}")} مم، والسماكة {_design.BaseMm + _design.ReliefMm:0.##} مم.";
        // أدق خطوط الشعار وكلمة «السعودية» الصغيرة نحو 3 بكسل من 1600، وفوهة الطابعة المعتادة 0.4 مم.
        // وفي الطويلة الشعار الجانبي نصف ذلك، وخطوط رسمة مدائن صالح والدرعية نحو بكسل ونصف.
        bool drawing = _art.Template is { Logo.Count: > 0, LogoRaised: false };
        int fine = _art.Template.IsOld ? 0 : drawing ? 440 : _art.Template.IsLong ? 300 : 150;
        // الأسطر مقسومة يدويًا، لأن اللف التلقائي يخطئ في عرض السطر العربي الذي ينتهي برقم.
        SolidWarning.Text = string.Join("\n", new[]
        {
            _design.WidthMm > 256 ? "تأكد أن سرير الطابعة يتسع لهذا العرض.\nكثير من الطابعات حدّها 220 أو 256 مم." : "",
            _design.WidthMm < fine ? "بهذا العرض قد لا تظهر التفاصيل الدقيقة.\nاستخدم فوهة 0.2 مم أو عرضًا أكبر." : "",
        }.Where(s => s != ""));
        SolidWarning.IsVisible = SolidWarning.Text != "";
        _syncing = false;

        ShowMessage();
        if (Solid.IsVisible) QueueSolid();
    }

    void Say(string notice)
    {
        _notice = notice;
        ShowMessage();
    }

    void ShowMessage()
    {
        var lines = new List<string>();
        if (_notice != "") lines.Add(_notice);
        if (_art.Missing != "") lines.Add($"الخط المختار لا يحتوي: {string.Join(" ", _art.Missing.ToCharArray())}، فأُخذت من الخط المرفق.");
        if (_art.Shrunk) lines.Add("صُغّرت الكتابة حتى لا تخرج من الخانة.");
        if (_design.Kind is PlateKind.OldPrivate or PlateKind.OldPublic && _design.Digits.Length > 3) lines.Add("اللوحات القديمة ثلاثة أرقام فقط.");
        if (_notice == "" && Solid.IsVisible) lines.Add("اسحب لتدوير المجسم، وحرّك العجلة للتقريب.");
        Message.Text = string.Join("\n", lines);
    }

    void QueueSolid()
    {
        _solidTimer.Stop();
        _solidTimer.Start();
    }

    async Task UpdateSolid()
    {
        int run = ++_solidRun;
        var (art, d) = (_art, _design);
        try
        {
            var solid = await Task.Run(() => PlateSolid.Build(art, d.WidthMm, d.BaseMm, d.ReliefMm));
            if (run == _solidRun) Solid.Solid = solid;
        }
        catch (InvalidOperationException e)
        {
            if (run == _solidRun) Say(e.Message);
        }
    }

    // ---------- الخطوط ----------

    void LoadFonts() => (_arabic, _latin) = (_library.Font(_design.ArabicFont), _library.Font(_design.LatinFont));

    void SetFonts(Func<PlateDesign, PlateDesign> change)
    {
        _design = change(_design);
        _notice = "";
        LoadFonts();
        Refresh();
    }

    async Task PickFont(bool arabic)
    {
        var files = await StorageProvider.OpenFilePickerAsync(new FilePickerOpenOptions
        {
            Title = "اختر ملف الخط",
            FileTypeFilter = [new FilePickerFileType("خطوط TrueType وOpenType") { Patterns = ["*.ttf", "*.otf"] }],
        });
        if (files.Count == 0) return;
        try
        {
            await using var stream = await files[0].OpenReadAsync();
            using var ms = new MemoryStream();
            await stream.CopyToAsync(ms);
            if (PlateFont.FromBytes(ms.ToArray()) is null) { Say("هذا الملف ليس خطًا صالحًا."); return; }
            var name = _library.AddFont(files[0].Name, ms.ToArray());
            SetFonts(d => arabic ? d with { ArabicFont = name } : d with { LatinFont = name });
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say("تعذّر قراءة الخط: " + e.Message); }
    }

    // ---------- الحفظ والفتح ----------

    bool Dirty => _savedAs is null
        ? _design with { Id = "" } != new PlateDesign { Id = "" }
        : _design with { SavedAt = default } != _savedAs with { SavedAt = default };

    static string AutoName(PlateDesign d) =>
        $"{string.Join(' ', d.Letters.ToCharArray())} {d.Digits}".Trim() is { Length: > 0 } s ? s : "لوحة";

    bool Save(bool copy = false)
    {
        var d = copy ? _design with { Id = new PlateDesign().Id } : _design;
        // الاسم التلقائي يتبع الأرقام والحروف ما لم يكتب المستخدم اسمًا غيره.
        if (d.Name == "" || _savedAs is not null && d.Name == AutoName(_savedAs)) d = d with { Name = AutoName(d) };
        if (!Try(() => _savedAs = _library.Save(d))) return false;
        _design = _savedAs!;
        _notice = copy ? "حُفظت نسخة جديدة." : "حُفظ التصميم.";
        Refresh();
        ShowSaved();
        return true;
    }

    void Open(PlateDesign design, bool saved)
    {
        _design = design;
        _savedAs = saved ? design : null;
        _notice = "";
        LoadFonts();
        Refresh();
        SelectCurrent();
    }

    /// <summary>ينفّذ الفتح مباشرة، أو يسأل أولًا إذا كان سيُضيّع تعديلات غير محفوظة.</summary>
    void Replace(Action open)
    {
        if (!Dirty) { open(); return; }
        AskUser("في اللوحة الحالية تعديلات لم تُحفظ.",
            ("حفظ ومتابعة", true, () => { if (Save()) open(); }),
            ("متابعة بدون حفظ", false, open),
            ("إلغاء", false, SelectCurrent));
    }

    void ShowSaved()
    {
        _syncing = true;
        Saved.ItemsSource = _library.All()
            .Select(d => new SavedItem(d, PlateArt.Build(d, _library.Font(d.ArabicFont), _library.Font(d.LatinFont)))).ToList();
        Saved.IsVisible = Saved.ItemCount > 0;
        SavedEmpty.IsVisible = !Saved.IsVisible;
        _syncing = false;
        SelectCurrent();
    }

    void SelectCurrent()
    {
        _syncing = true;
        Saved.SelectedItem = Saved.Items.OfType<SavedItem>().FirstOrDefault(i => i.Design.Id == _design.Id);
        _syncing = false;
    }

    void OnDelete(object? sender, RoutedEventArgs e)
    {
        if ((sender as Button)?.Tag is not SavedItem item) return;
        AskUser($"حذف التصميم «{item.Title}»؟ لا يمكن التراجع بعد الحذف.",
            ("حذف", true, () =>
            {
                if (!Try(() => _library.Delete(item.Design))) return;
                if (_savedAs?.Id == item.Design.Id) _savedAs = null;
                ShowSaved();
            }),
            ("إلغاء", false, () => { }));
    }

    void AskUser(string question, params (string Label, bool Primary, Action Run)[] answers)
    {
        AskText.Text = question;
        AskButtons.Children.Clear();
        foreach (var (label, primary, run) in answers)
        {
            var b = new Button { Content = label };
            if (primary) b.Classes.Add("primary");
            b.Click += (_, _) => { Ask.IsVisible = false; run(); };
            AskButtons.Children.Add(b);
        }
        Ask.IsVisible = true;
        ((Button)AskButtons.Children[^1]).Focus();
    }

    bool Try(Action action)
    {
        try { action(); return true; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Say("تعذّر الحفظ: " + e.Message); return false; }
    }

    // ---------- التصدير ----------

    string FileStem => $"plate-{PlateText.LatinRow(_design.Letters)}-{_design.Digits}".Replace("--", "-").TrimEnd('-');

    async Task Export(Button button, Func<Task<string?>> save)
    {
        button.IsEnabled = false;
        try
        {
            if (await save() is { } path) Say("حُفظ في: " + Ltr(path));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or OutOfMemoryException)
        {
            Say("لم يكتمل التصدير: " + e.Message);
        }
        finally { button.IsEnabled = true; }
    }

    async Task<string?> AskPath(string title, string extension, string kind)
    {
        var file = await StorageProvider.SaveFilePickerAsync(new FilePickerSaveOptions
        {
            Title = title, SuggestedFileName = FileStem, DefaultExtension = extension, ShowOverwritePrompt = true,
            FileTypeChoices = [new FilePickerFileType(kind) { Patterns = ["*." + extension] }],
        });
        return file?.TryGetLocalPath() is { } p ? Path.HasExtension(p) ? p : p + "." + extension : null;
    }

    async Task<string?> SavePng()
    {
        var (art, d) = (_art, _design);
        if (await AskPath("حفظ صورة اللوحة", "png", "صورة PNG") is not { } path) return null;
        await Task.Run(() => Library.Write(path, art.ToPng(d.PngWidth, d.PngTransparent)));
        return path;
    }

    async Task<string?> SaveStl()
    {
        var (art, d) = (_art, _design);
        if (await AskPath("حفظ مجسم اللوحة", "stl", "مجسم STL") is not { } path) return null;
        return await Task.Run(() =>
        {
            var solid = PlateSolid.Build(art, d.WidthMm, d.BaseMm, d.ReliefMm);
            if (!d.SplitColors)
            {
                Library.Write(path, solid.Whole.ToStl());
                return path;
            }
            // نافذة الحفظ لا تنبّه إلا عن الاسم المكتوب، فلا نستبدل ملفات ألوان موجودة.
            string start = Path.Combine(Path.GetDirectoryName(path)!, Path.GetFileNameWithoutExtension(path)), stem = start;
            for (int i = 2; solid.Parts.Any(p => File.Exists($"{stem}-{p.Name}.stl")); i++) stem = $"{start}-{i}";
            foreach (var (name, _, mesh) in solid.Parts) Library.Write($"{stem}-{name}.stl", mesh.ToStl());
            return $"{stem}-({string.Join(", ", solid.Parts.Select(p => p.Name))}).stl";
        });
    }
}
