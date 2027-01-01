using System.Runtime.InteropServices;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Media;
using Avalonia.Media.Imaging;
using Avalonia.Platform;
using PlateStudio.Core;

namespace PlateStudio;

/// <summary>معاينة المجسم: السحب يديره، والعجلة تقرّبه.</summary>
public sealed class SolidView : Control
{
    public static readonly StyledProperty<PlateSolid?> SolidProperty = AvaloniaProperty.Register<SolidView, PlateSolid?>(nameof(Solid));

    const double StartYaw = 22, StartPitch = -30;
    double _yaw = StartYaw, _pitch = StartPitch, _zoom = 1;
    Point? _last;
    WriteableBitmap? _bitmap;
    uint[] _pixels = [];
    bool _stale = true;

    public PlateSolid? Solid { get => GetValue(SolidProperty); set => SetValue(SolidProperty, value); }

    public SolidView()
    {
        FlowDirection = FlowDirection.LeftToRight;
        Cursor = new Cursor(StandardCursorType.SizeAll);
        RenderOptions.SetBitmapInterpolationMode(this, BitmapInterpolationMode.HighQuality);
    }

    public void ResetView() => Turn(() => (_yaw, _pitch, _zoom) = (StartYaw, StartPitch, 1));

    void Turn(Action change)
    {
        change();
        _stale = true;
        InvalidateVisual();
    }

    protected override void OnPropertyChanged(AvaloniaPropertyChangedEventArgs e)
    {
        base.OnPropertyChanged(e);
        if (e.Property == SolidProperty || e.Property == BoundsProperty) Turn(() => { });
    }

    protected override void OnPointerPressed(PointerPressedEventArgs e)
    {
        _last = e.GetPosition(this);
        e.Pointer.Capture(this);
    }

    protected override void OnPointerCaptureLost(PointerCaptureLostEventArgs e) => Turn(() => _last = null);

    protected override void OnPointerMoved(PointerEventArgs e)
    {
        if (_last is not { } from) return;
        var to = e.GetPosition(this);
        _last = to;
        Turn(() =>
        {
            _yaw = Math.Clamp(_yaw + (to.X - from.X) * 0.35, -180, 180);
            _pitch = Math.Clamp(_pitch + (to.Y - from.Y) * 0.35, -89, 89);
        });
    }

    protected override void OnPointerWheelChanged(PointerWheelEventArgs e)
    {
        Turn(() => _zoom = Math.Clamp(_zoom * Math.Pow(1.15, e.Delta.Y), 0.5, 8));
        e.Handled = true;
    }

    public override void Render(DrawingContext context)
    {
        context.FillRectangle(Brushes.Transparent, new Rect(Bounds.Size)); // حتى تصل أحداث الفأرة لكل المساحة
        if (Solid is null || Bounds.Width < 2 || Bounds.Height < 2) return;
        if (_stale || _bitmap is null)
        {
            // ضعف الدقة ثم تصغير لتنعيم الحواف، ودقة عادية أثناء السحب ليبقى سلسًا.
            double scale = (_last is null ? 2 : 1) * (TopLevel.GetTopLevel(this)?.RenderScaling ?? 1);
            int w = Math.Clamp((int)(Bounds.Width * scale), 2, 3200), h = Math.Max(2, (int)(w * Bounds.Height / Bounds.Width));
            if (_pixels.Length != w * h) _pixels = new uint[w * h];
            SolidRenderer.Render(Solid, _pixels, w, h, _yaw, _pitch, _zoom);
            if (_bitmap?.PixelSize != new PixelSize(w, h))
            {
                _bitmap?.Dispose();
                _bitmap = new WriteableBitmap(new PixelSize(w, h), new Vector(96, 96), PixelFormat.Bgra8888, AlphaFormat.Premul);
            }
            using (var fb = _bitmap.Lock())
                for (int y = 0; y < h; y++)
                    Marshal.Copy(MemoryMarshal.Cast<uint, int>(_pixels.AsSpan(y * w, w)).ToArray(), 0, fb.Address + y * fb.RowBytes, w);
            _stale = false;
        }
        context.DrawImage(_bitmap, new Rect(Bounds.Size));
    }
}
