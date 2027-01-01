using System.Buffers.Binary;
using System.Numerics;
using System.Text;
using Clipper2Lib;

namespace PlateStudio.Core;

/// <summary>مجسم مغلق بالمليمتر. لكل مثلث رقم لون للمعاينة.</summary>
public sealed class Mesh
{
    public readonly List<Vector3> Vertices = [];
    public readonly List<(int A, int B, int C, byte Color)> Triangles = [];
    readonly Dictionary<(long, long, int), int> _index = [];

    /// <summary>
    /// يبني طبقات فوق بعضها: كل طبقة مساحة ثنائية الأبعاد تمتد من ارتفاع ما تحتها إلى ارتفاعها،
    /// وكل طبقة داخل التي تحتها. السطح الناتج واحد ومغلق بلا وجوه داخلية.
    /// </summary>
    public static Mesh Stack(double scale, double bottom, IReadOnlyList<(Paths64 Area, double Top, byte Color)> layers)
    {
        var m = new Mesh();
        int V(Point64 p, int level)
        {
            if (m._index.TryGetValue((p.X, p.Y, level), out int i)) return i;
            double z = level == 0 ? bottom : layers[level - 1].Top;
            m.Vertices.Add(new Vector3((float)(p.X * scale), (float)(p.Y * scale), (float)z));
            return m._index[(p.X, p.Y, level)] = m.Vertices.Count - 1;
        }
        void Cap(Paths64 area, int level, bool up, byte color)
        {
            if (area.Count == 0) return;
            if (Clipper.Triangulate(area, out var tris) != TriangulateResult.success)
                throw new InvalidOperationException("تعذّر تقسيم سطح المجسم إلى مثلثات.");
            foreach (var t in tris)
            {
                int a = V(t[0], level), b = V(t[1], level), c = V(t[2], level);
                m.Triangles.Add(Clipper.Area(t) > 0 == up ? (a, b, c, color) : (a, c, b, color));
            }
        }

        for (int i = 0; i < layers.Count; i++)
        {
            var (area, _, color) = layers[i];
            if (i == 0) Cap(area, 0, false, color);
            foreach (var path in area)
                for (int k = 0; k < path.Count; k++)
                {
                    var p = path[k];
                    var q = path[(k + 1) % path.Count];
                    int a0 = V(p, i), b0 = V(q, i), a1 = V(p, i + 1), b1 = V(q, i + 1);
                    m.Triangles.Add((a0, b0, b1, color));
                    m.Triangles.Add((a0, b1, a1, color));
                }
            Cap(i + 1 < layers.Count ? Regions.Difference(area, layers[i + 1].Area) : area, i + 1, true, color);
        }
        return m;
    }

    /// <summary>كل حافة يجب أن يشترك فيها مثلثان بالضبط وباتجاهين متعاكسين، وإلا فالمجسم غير مغلق.</summary>
    public bool IsWatertight()
    {
        var edges = new HashSet<(int, int)>();
        foreach (var (a, b, c, _) in Triangles)
            if (a == b || b == c || c == a || !edges.Add((a, b)) || !edges.Add((b, c)) || !edges.Add((c, a)))
                return false;
        return Triangles.Count > 0 && edges.All(e => edges.Contains((e.Item2, e.Item1)));
    }

    public double Volume() => Triangles.Sum(t =>
        (double)Vector3.Dot(Vertices[t.A], Vector3.Cross(Vertices[t.B], Vertices[t.C]))) / 6;

    public (Vector3 Min, Vector3 Max) Bounds() =>
        (Vertices.Aggregate(Vector3.Min), Vertices.Aggregate(Vector3.Max));

    /// <summary>STL ثنائي بوحدة المليمتر.</summary>
    public byte[] ToStl()
    {
        var bytes = new byte[84 + 50 * Triangles.Count];
        Encoding.ASCII.GetBytes("Saudi Plate Studio - units: mm").CopyTo(bytes, 0);
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(80), (uint)Triangles.Count);
        int o = 84;
        void Write(Vector3 v)
        {
            BinaryPrimitives.WriteSingleLittleEndian(bytes.AsSpan(o), v.X);
            BinaryPrimitives.WriteSingleLittleEndian(bytes.AsSpan(o + 4), v.Y);
            BinaryPrimitives.WriteSingleLittleEndian(bytes.AsSpan(o + 8), v.Z);
            o += 12;
        }
        foreach (var (a, b, c, _) in Triangles)
        {
            Vector3 p = Vertices[a], q = Vertices[b], r = Vertices[c];
            var n = Vector3.Cross(q - p, r - p);
            Write(n.LengthSquared() > 0 ? Vector3.Normalize(n) : Vector3.UnitZ);
            Write(p); Write(q); Write(r);
            o += 2;
        }
        return bytes;
    }
}
