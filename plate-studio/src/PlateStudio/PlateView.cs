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

    static PlateView() => AffectsRender<PlateView>(ArtProperty);

    // النافذة من اليمين لليسار، والرسم داخلها كان سينعكس لولا هذا.
    public PlateView() => FlowDirection = FlowDirection.LeftToRight;

    protected override Size MeasureOverride(Size available)
    {
        double w = Math.Min(available.Width, available.Height * 2);
        return double.IsFinite(w) ? new Size(w, w / 2) : new Size(320, 160);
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
            float scale = (float)Math.Min(bounds.Width / PlateTemplate.Width, bounds.Height / PlateTemplate.Height);
            canvas.Save();
            canvas.Translate((float)(bounds.Width - PlateTemplate.Width * scale) / 2, (float)(bounds.Height - PlateTemplate.Height * scale) / 2);
            canvas.Scale(scale);
            art.Draw(canvas);
            canvas.Restore();
        }
    }
}
