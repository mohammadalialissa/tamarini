using Clipper2Lib;
using SkiaSharp;

namespace PlateStudio.Core;

/// <summary>تحويل مسارات الرسم إلى مضلعات، والعمليات عليها. الوحدة جزء من ألف من بكسل القالب، والمحور Y إلى أعلى من height.</summary>
public static class Regions
{
    public const double Unit = 1000;

    public static Paths64 From(SKPath path, double tolerance, double height)
    {
        var result = new Paths64();
        var current = new Path64();
        Point64 P(double x, double y) => new(Math.Round(x * Unit), Math.Round((height - y) * Unit));
        void Flush()
        {
            if (current.Count > 2) result.Add(current);
            current = [];
        }
        void Curve(int steps, Func<double, (double, double)> at)
        {
            for (int k = 1; k <= steps; k++) { var (x, y) = at(k / (double)steps); current.Add(P(x, y)); }
        }
        // عدد القطع اللازم حتى لا يبتعد الخط المستقيم عن المنحنى أكثر من tolerance.
        int Steps(double deviation) => Math.Clamp((int)Math.Ceiling(Math.Sqrt(deviation / (8 * tolerance))), 1, 200);
        static double Bend(SKPoint a, SKPoint b, SKPoint c) =>
            Math.Sqrt(Math.Pow(a.X - 2 * b.X + c.X, 2) + Math.Pow(a.Y - 2 * b.Y + c.Y, 2));
        void Quad(SKPoint a, SKPoint b, SKPoint c) => Curve(Steps(2 * Bend(a, b, c)), t =>
        {
            double u = 1 - t, i = u * u, j = 2 * u * t, k = t * t;
            return (i * a.X + j * b.X + k * c.X, i * a.Y + j * b.Y + k * c.Y);
        });

        using var it = path.CreateRawIterator();
        var p = new SKPoint[4];
        SKPathVerb verb;
        while ((verb = it.Next(p)) != SKPathVerb.Done)
            switch (verb)
            {
                case SKPathVerb.Move: Flush(); current.Add(P(p[0].X, p[0].Y)); break;
                case SKPathVerb.Line: current.Add(P(p[1].X, p[1].Y)); break;
                case SKPathVerb.Quad: Quad(p[0], p[1], p[2]); break;
                case SKPathVerb.Conic:
                    var q = SKPath.ConvertConicToQuads(p[0], p[1], p[2], it.ConicWeight(), 3);
                    for (int i = 0; i + 2 < q.Length; i += 2) Quad(q[i], q[i + 1], q[i + 2]);
                    break;
                case SKPathVerb.Cubic:
                    SKPoint a = p[0], b = p[1], c = p[2], d = p[3];
                    Curve(Steps(6 * Math.Max(Bend(a, b, c), Bend(b, c, d))), t =>
                    {
                        double u = 1 - t, i = u * u * u, j = 3 * u * u * t, k = 3 * u * t * t, l = t * t * t;
                        return (i * a.X + j * b.X + k * c.X + l * d.X, i * a.Y + j * b.Y + k * c.Y + l * d.Y);
                    });
                    break;
                case SKPathVerb.Close: Flush(); break;
            }
        Flush();
        var rule = path.FillType == SKPathFillType.EvenOdd ? FillRule.EvenOdd : FillRule.NonZero;
        return Run(ClipType.Union, result, [], rule);
    }

    public static Paths64 Union(Paths64 a, Paths64 b) => Run(ClipType.Union, a, b, FillRule.NonZero);
    public static Paths64 Difference(Paths64 a, Paths64 b) => Run(ClipType.Difference, a, b, FillRule.NonZero);

    static Paths64 Run(ClipType type, Paths64 a, Paths64 b, FillRule rule)
    {
        var c = new Clipper64 { PreserveCollinear = true };
        c.AddSubject(a);
        if (b.Count > 0) c.AddClip(b);
        var solution = new Paths64();
        c.Execute(type, rule, solution);
        return solution;
    }

    /// <summary>
    /// يحذف النقاط شبه المتطابقة والزوائد الدقيقة، ويفصل الأجزاء التي تتلامس في نقطة واحدة
    /// لأنها تجعل المجسم غير صالح للطباعة.
    /// </summary>
    public static Paths64 Clean(Paths64 paths, double size)
    {
        double d = size * Unit;
        var open = Clipper.InflatePaths(paths, -d, JoinType.Miter, EndType.Polygon, 3);
        open = Clipper.InflatePaths(open, d, JoinType.Miter, EndType.Polygon, 3);
        open = Clipper.SimplifyPaths(open, d, false);
        return Union(open, []);
    }
}
