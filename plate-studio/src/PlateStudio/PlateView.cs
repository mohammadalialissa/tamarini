using Avalonia;
using Avalonia.Controls;
using Avalonia.Media;
using Avalonia.Platform;
using Avalonia.Rendering.SceneGraph;
using Avalonia.Skia;
using PlateStudio.Core;
using SkiaSharp;

namespace PlateStudio;

/// <summary>يعرض اللوحة بدالة الرسم نفسها التي تنتج ملف PNG.</summary>
public sealed class PlateView : Control
{
    public static readonly StyledProperty<PlateArt?> ArtProperty = AvaloniaProperty.Register<PlateView, PlateArt?>(nameof(Art));

    public PlateArt? Art { get => GetValue(ArtProperty); set => SetValue(ArtProperty, value); }

    static PlateView()
    {
        AffectsRender<PlateView>(ArtProperty);
        AffectsMeasure<PlateView>(ArtProperty); // الطويلة والمربعة تختلفان في النسبة
    }

    // النافذة من اليمين لليسار، والرسم داخلها كان سينعكس لولا هذا.
    public PlateView() => FlowDirection = FlowDirection.LeftToRight;

    protected override Size MeasureOverride(Size available)
    {
        double ratio = PlateTemplate.Width / (Art?.Template.Height ?? 800);
        double w = Math.Min(available.Width, available.Height * ratio);
        if (!double.IsFinite(w)) w = 320;
        return new Size(w, w / ratio);
    }

    public override void Render(DrawingContext context)
    {
        if (Art is { } art) context.Custom(new Operation(art, new Rect(Bounds.Size)));
    }

    sealed class Operation(PlateArt art, Rect bounds) : ICustomDrawOperation
    {
        public Rect Bounds => bounds;
        public void Dispose() { }
        public bool HitTest(Point p) => bounds.Contains(p);
        public bool Equals(ICustomDrawOperation? other) => false;

        public void Render(ImmediateDrawingContext context)
        {
            if (context.TryGetFeature<ISkiaSharpApiLeaseFeature>() is not { } feature) return;
            using var lease = feature.Lease();
            var canvas = lease.SkCanvas;
            float scale = (float)Math.Min(bounds.Width / PlateTemplate.Width, bounds.Height / art.Template.Height);
            canvas.Save();
            canvas.Translate((float)(bounds.Width - PlateTemplate.Width * scale) / 2, (float)(bounds.Height - art.Template.Height * scale) / 2);
            canvas.Scale(scale);
            art.Draw(canvas);
            canvas.Restore();
        }
    }
}
