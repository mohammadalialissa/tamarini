using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>
/// تنعيم حدود رموز الخط المرفق: بعضها مرسوم من صورة وحوافه مسنّنة بنحو وحدة أو وحدتين من ألف، وتظهر عند التكبير والطباعة.
/// الزوايا والأطراف تبقى كما هي.
/// </summary>
public static class Outline
{
    const float Step = 2.5f;   // المسافة بين النقاط
    const int Arm = 6;         // نقاط كل ذراع عند قياس الانعطاف (15 وحدة)
    const float Sigma = 2.4f;  // مدى التنعيم بالنقاط (6 وحدات)

    public static SKPath Smooth(SKPath path)
    {
        var result = new SKPath { FillType = path.FillType };
        using var measure = new SKPathMeasure(path, true, 8);
        do
        {
            int n = (int)(measure.Length / Step);
            if (n < 8 * Arm) { measure.GetSegment(0, measure.Length, result, true); result.Close(); continue; }
            var p = new SKPoint[n];
            for (int i = 0; i < n; i++) p[i] = measure.GetPosition(measure.Length * i / n);

            var soft = Blur(p);
            // الانعطاف الكبير زاوية مقصودة: تبقى نقاطها الأصلية، وينتقل الأثر حولها بالتدريج.
            var keep = new float[n];
            for (int i = 0; i < n; i++)
            {
                SKPoint a = p[i] - p[(i - Arm + n) % n], b = p[(i + Arm) % n] - p[i];
                double turn = Math.Abs(Math.Atan2(a.X * b.Y - a.Y * b.X, a.X * b.X + a.Y * b.Y)) * 180 / Math.PI;
                keep[i] = (float)Math.Clamp((turn - 28) / 20, 0, 1);
            }
            var q = new SKPoint[n];
            for (int i = 0; i < n; i++)
            {
                float k = 0;
                for (int j = -Arm; j <= Arm; j++) k = Math.Max(k, keep[(i + j + n) % n] * (1 - Math.Abs(j) / (Arm + 1f)));
                q[i] = new SKPoint(soft[i].X + (p[i].X - soft[i].X) * k, soft[i].Y + (p[i].Y - soft[i].Y) * k);
            }

            SKPoint Mid(int i) => new((q[i % n].X + q[(i + 1) % n].X) / 2, (q[i % n].Y + q[(i + 1) % n].Y) / 2);
            result.MoveTo(Mid(n - 1));
            for (int i = 0; i < n; i++) result.QuadTo(q[i], Mid(i));
            result.Close();
        } while (measure.NextContour());
        return result;
    }

    static SKPoint[] Blur(SKPoint[] p)
    {
        int n = p.Length, reach = (int)Math.Ceiling(3 * Sigma);
        var weights = Enumerable.Range(-reach, 2 * reach + 1).Select(j => MathF.Exp(-j * j / (2 * Sigma * Sigma))).ToArray();
        float sum = weights.Sum();
        var result = new SKPoint[n];
        for (int i = 0; i < n; i++)
        {
            float x = 0, y = 0;
            for (int j = -reach; j <= reach; j++)
            {
                var s = p[(i + j + n) % n];
                x += s.X * weights[j + reach];
                y += s.Y * weights[j + reach];
            }
            result[i] = new SKPoint(x / sum, y / sum);
        }
        return result;
    }
}
