using System.Numerics;

namespace PlateStudio.Core;

/// <summary>رسّام بسيط لأجزاء المجسم نفسها التي تُصدَّر، بدون بطاقة رسومات.</summary>
public static class SolidRenderer
{
    /// <summary>يرسم في ذاكرة BGRA. الزوايا بالدرجات.</summary>
    public static void Render(PlateSolid solid, Span<uint> pixels, int width, int height, double yaw, double pitch, double zoom)
    {
        pixels.Clear();
        var depth = new float[width * height];
        Array.Fill(depth, float.NegativeInfinity);

        var (min, max) = solid.Whole.Bounds();
        var center = (min + max) / 2;
        var size = max - min;
        var rot = Matrix4x4.CreateRotationY((float)(yaw * Math.PI / 180)) * Matrix4x4.CreateRotationX((float)(pitch * Math.PI / 180));
        float distance = size.X * 3f;
        float focal = (float)(Math.Min(width / size.X, height / size.Y) * 0.86 * zoom * distance);

        var light = Vector3.Normalize(new Vector3(-0.3f, 0.6f, 0.9f));
        foreach (var (_, k, mesh) in solid.Parts)
        {
            var view = new Vector3[mesh.Vertices.Count];
            var screen = new Vector3[mesh.Vertices.Count];
            for (int i = 0; i < view.Length; i++)
            {
                var v = view[i] = Vector3.Transform(mesh.Vertices[i] - center, rot);
                float w = 1 / (distance - v.Z);
                screen[i] = new Vector3(width / 2f + v.X * focal * w, height / 2f - v.Y * focal * w, w);
            }

            foreach (var (a, b, c) in mesh.Triangles)
            {
                Vector3 p = screen[a], q = screen[b], r = screen[c];
                float area = (q.X - p.X) * (r.Y - p.Y) - (q.Y - p.Y) * (r.X - p.X);
                if (area >= 0) continue; // الوجه الخلفي (محور Y في الشاشة إلى أسفل)
                int x0 = Math.Max(0, (int)MathF.Ceiling(MathF.Min(p.X, MathF.Min(q.X, r.X)) - 0.5f));
                int x1 = Math.Min(width - 1, (int)MathF.Floor(MathF.Max(p.X, MathF.Max(q.X, r.X)) - 0.5f));
                int y0 = Math.Max(0, (int)MathF.Ceiling(MathF.Min(p.Y, MathF.Min(q.Y, r.Y)) - 0.5f));
                int y1 = Math.Min(height - 1, (int)MathF.Floor(MathF.Max(p.Y, MathF.Max(q.Y, r.Y)) - 0.5f));
                if (x0 > x1 || y0 > y1) continue;

                var n = Vector3.Cross(view[b] - view[a], view[c] - view[a]);
                n = n.LengthSquared() > 0 ? Vector3.Normalize(n) : Vector3.UnitZ;
                float shade = 0.48f + 0.52f * MathF.Max(0, Vector3.Dot(n, light));
                float gloss = 26 * MathF.Pow(MathF.Max(0, Vector3.Dot(n, Vector3.Normalize(light + Vector3.UnitZ))), 24);
                uint C(byte v) => (uint)Math.Clamp(Math.Max((byte)0x16, v) * shade + gloss, 0, 255); // الأسود الخالص يخفي البروز
                uint argb = 0xFF000000 | C(k.Red) << 16 | C(k.Green) << 8 | C(k.Blue);

                for (int y = y0; y <= y1; y++)
                {
                    float py = y + 0.5f;
                    for (int x = x0; x <= x1; x++)
                    {
                        float px = x + 0.5f;
                        float u = ((q.X - px) * (r.Y - py) - (q.Y - py) * (r.X - px)) / area;
                        float v = ((r.X - px) * (p.Y - py) - (r.Y - py) * (p.X - px)) / area;
                        float w = 1 - u - v;
                        if (u < 0 || v < 0 || w < 0) continue;
                        float z = u * p.Z + v * q.Z + w * r.Z;
                        int o = y * width + x;
                        if (z <= depth[o]) continue;
                        depth[o] = z;
                        pixels[o] = argb;
                    }
                }
            }
        }
    }
}
