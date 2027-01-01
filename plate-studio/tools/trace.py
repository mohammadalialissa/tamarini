"""يحوّل الصور المرجعية الأربع إلى رسوم متجهة في src/PlateStudio/Assets/templates.

يحتاج: pip install opencv-python-headless numpy ، وأداة potrace.
التشغيل: python3 tools/trace.py
"""
import json, pathlib, re, subprocess, tempfile
import cv2
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
# أشكال الرسوم من الصور المرجعية، وأماكنها ومقاساتها مقيسة من صورتي لوحتين حقيقيتين بعد تصحيح ميلانهما
# على القالب (يسار، أعلى، يمين، أسفل). الصورتان غير محفوظتين هنا لأن فيهما أرقام سيارات.
STRIP_X = 1491.4  # وسط الشريط
STRIP = {  # العنصر: منطقته في الصورة المرجعية، ثم عرضه وأعلاه وأسفله على اللوحة الحقيقية
    "emblem": ((1414, 50, 1570, 212), 117.9, 38.3, 171.4),
    "name": ((1414, 222, 1570, 280), 142.0, 197.0, 239.4),
    "k": ((1414, 282, 1570, 356), 56.0, 272.4, 341.0),
    "s": ((1414, 364, 1570, 444), 54.2, 368.2, 438.4),
    "a": ((1414, 448, 1570, 522), 63.1, 465.2, 536.1),
}
MARK_DY = -4.5
HOLOGRAM = [1423.9, 555.0, 135.0, 54.5]
WORD = [  # أجزاء كلمة «السعودية» الكبيرة: منطقة كل جزء، ثم حدوده على اللوحة الحقيقية
    ((1135, 55, 1175, 245), (1148.9, 79.0, 1163.4, 208.1)),
    ((708, 55, 1135, 245), (684.5, 82.6, 1121.9, 245.7)),
    ((612, 98, 708, 206), (597.8, 120.1, 666.9, 200.1)),
    ((420, 98, 612, 206), (426.6, 107.3, 575.7, 196.5)),
    ((420, 55, 520, 95), (436.1, 72.1, 487.4, 100.2)),
    ((540, 207, 605, 245), (527.5, 210.0, 573.7, 239.3)),
]
AIN = (878.0, 842.0)  # رأس العين: مكانه في الصورة المرجعية وعلى اللوحة، لأن السين ممدودة أكثر

REF, OUT = ROOT / "reference", ROOT / "src/PlateStudio/Assets/templates"
UP = 8


def ink(name):
    """تغطية الحبر الأسود لكل بكسل بين 0 و1."""
    im = cv2.imread(str(REF / f"{name}.jpg")).astype(float)
    top = 255.0
    if name.endswith("public"):
        top = 146.0  # الأزرق في الصورة
    return np.clip(1 - im.max(axis=2) / top, 0, 1)


def edge(line, lo, hi):
    """موضع الحافة بدقة أقل من بكسل بين lo وhi، حيث تعبر التغطية 0.5."""
    seg = line[lo:hi]
    for i in range(len(seg) - 1):
        a, b = seg[i], seg[i + 1]
        if (a - 0.5) * (b - 0.5) < 0:
            return lo + i + 0.5 + (0.5 - a) / (b - a)
    raise ValueError("no edge")


def frame_only(cov):
    """الإطار وحده دون بقية الرسوم، ومعه نسخة مصمتة لقياس الزوايا الخارجية."""
    n, lab, st, _ = cv2.connectedComponentsWithStats((cov > 0.5).astype(np.uint8))
    k = np.ones((5, 5), np.uint8)
    frame = cov * cv2.dilate((lab == 1 + st[1:, 4].argmax()).astype(np.uint8), k)
    n, lab = cv2.connectedComponents((frame < 0.5).astype(np.uint8))
    outside = cv2.dilate((lab == lab[0, 0]).astype(np.uint8), k)
    return frame, np.where(outside, frame, 1.0)


def rounded(cov, l, t, r, b, inside, n=60):
    """نصف قطر كل زاوية من المساحة الناقصة فيها: (1 - pi/4) r^2."""
    radii = []
    for cx, cy, sx, sy in ((l, t, 1, 1), (r, t, -1, 1), (r, b, -1, -1), (l, b, 1, -1)):
        x0, x1 = sorted((cx, cx + sx * n))
        y0, y1 = sorted((cy, cy + sy * n))
        area = 0.0
        for y in range(int(y0), int(np.ceil(y1))):
            hy = min(y + 1, y1) - max(y, y0)
            for x in range(int(x0), int(np.ceil(x1))):
                hx = min(x + 1, x1) - max(x, x0)
                v = cov[y, x] if inside == "white" else 1 - cov[y, x]
                area += v * hx * hy
        radii.append(round(float(np.sqrt(area / (1 - np.pi / 4))), 1))
    return [round(float(v), 2) for v in (l, t, r, b)] + radii


def rrect_path(v):
    l, t, r, b, tl, tr, br, bl = v
    k = lambda q: round(q * 0.4477, 3)  # 1 - 0.5523
    f = lambda *p: " ".join(f"{round(x, 3):g}" for x in p)
    return (f"M{f(l + tl, t)}L{f(r - tr, t)}C{f(r - k(tr), t, r, t + k(tr), r, t + tr)}"
            f"L{f(r, b - br)}C{f(r, b - k(br), r - k(br), b, r - br, b)}"
            f"L{f(l + bl, b)}C{f(l + k(bl), b, l, b - k(bl), l, b - bl)}"
            f"L{f(l, t + tl)}C{f(l, t + k(tl), l + k(tl), t, l + tl, t)}Z")


def place(cov, region, target, alpha=1.0, pin=None):
    """يتتبّع منطقة ثم ينقل رسمها ليملأ target. وpin نقطة أفقية وسطى (من، إلى)."""
    x0, y0, x1, y1 = region
    ys, xs = np.nonzero(cov[y0:y1, x0:x1] > 0.5)
    l, t, r, b = xs.min() + x0, ys.min() + y0, xs.max() + 1 + x0, ys.max() + 1 + y0
    src, dst = [l, r], [target[0], target[2]]
    if pin:
        src.insert(1, pin[0])
        dst.insert(1, pin[1])

    def warp(x, y):
        i = 0 if x < src[1] else len(src) - 2
        u = dst[i] + (x - src[i]) * (dst[i + 1] - dst[i]) / (src[i + 1] - src[i])
        return u, target[1] + (y - t) * (target[3] - target[1]) / (b - t)

    return trace(cov, *region, alpha, warp)


def trace(cov, x0, y0, x1, y1, alpha=1.0, warp=lambda x, y: (x, y)):
    """تتبّع منطقة بأداة potrace بعد تكبيرها، وإرجاع مسار SVG بإحداثيات 1600×800."""
    crop = cov[y0:y1, x0:x1].astype(np.float32)
    big = cv2.resize(crop, None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), UP * 0.35)
    bits = big > 0.5
    h, w = bits.shape
    with tempfile.TemporaryDirectory() as d:
        pbm, svg = pathlib.Path(d, "a.pbm"), pathlib.Path(d, "a.svg")
        pbm.write_bytes(b"P4\n%d %d\n" % (w, h) + np.packbits(bits, axis=1).tobytes())
        subprocess.run(["potrace", "-b", "svg", "--flat", "-a", str(alpha), "-t", str(6 * UP),
                        "-O", "0.6", "-u", "10", "-o", svg, pbm], check=True)
        d_attr = " ".join(re.findall(r'<path d="([^"]+)"', svg.read_text()))
    return to_absolute(d_attr, lambda x, y: warp(x0 + x / 10 / UP, y0 + (h - y / 10) / UP))


def to_absolute(d, fn):
    tok = re.findall(r"[MmLlCcZz]|-?\d+\.?\d*", d)
    out, i, cmd, x, y, sx, sy = [], 0, "", 0.0, 0.0, 0.0, 0.0
    while i < len(tok):
        if tok[i].isalpha():
            cmd = tok[i]
            i += 1
            if cmd in "Zz":
                out.append("Z")
                x, y = sx, sy
                continue
        n = 6 if cmd in "Cc" else 2
        v = [float(t) for t in tok[i:i + n]]
        i += n
        pts = [(v[j] + (x if cmd.islower() else 0), v[j + 1] + (y if cmd.islower() else 0)) for j in range(0, n, 2)]
        x, y = pts[-1]
        out.append(cmd.upper() + " ".join(f"{q:.2f}" for p in pts for q in fn(*p)))
        if cmd in "Mm":
            sx, sy, cmd = x, y, "l" if cmd == "m" else "L"
    return "".join(out)


def new_template(name, mark, strip):
    c = ink(name)
    g = ink("new-private")  # الأبيض أوضح تباينًا، والرسم نفسه في الصورتين
    l, r = edge(g[200], 0, 20), edge(g[200], 1580, 1600)
    t, b = edge(g[:, 400], 0, 20), edge(g[:, 400], 785, 800)
    xs = [edge(g[200], 20, 40), edge(g[200], 830, 843), edge(g[200], 843, 855),
          edge(g[200], 1390, 1405), edge(g[200], 1405, 1420), edge(g[200], 1560, 1580)]
    ys = [edge(g[:, 400], 20, 40), edge(g[:, 400], 390, 400), edge(g[:, 400], 400, 410), edge(g[:, 400], 765, 785)]
    frame, solid = frame_only(g)
    cell = lambda x0, y0, x1, y1: rounded(frame, x0, y0, x1, y1, "white", 50)
    outer = rounded(solid, l, t, r, b, "black")
    numbers = [cell(xs[0], ys[0], xs[1], ys[1]), cell(xs[0], ys[2], xs[1], ys[3])]
    letters = [cell(xs[2], ys[0], xs[3], ys[1]), cell(xs[2], ys[2], xs[3], ys[3])]
    side = cell(xs[4], ys[0], xs[5], ys[3])
    box = lambda v: [round(v[0], 2), round(v[1], 2), round(v[2] - v[0], 2), round(v[3] - v[1], 2)]
    x0, x1 = 1414, 1570
    if mark == "circle":
        ys_, xs_ = np.mgrid[636:766, 1430:1560]
        w = g[636:766, 1430:1560]
        cx, cy = STRIP_X, ((ys_ + .5) * w).sum() / w.sum() + MARK_DY
        rad = np.sqrt(w.sum() / np.pi)
        v = [cx - rad, cy - rad, cx + rad, cy + rad] + [rad] * 4
        mark_path = rrect_path(v)
    else:
        _, _, st, _ = cv2.connectedComponentsWithStats((c[636:760, x0:x1] > 0.5).astype(np.uint8))
        _, top, w, h, _ = st[1 + st[1:, 4].argmax()]
        top += 636 + MARK_DY
        mark_path = f"M{STRIP_X - w / 2:g} {top:g}L{STRIP_X + w / 2:g} {top:g}L{STRIP_X:g} {top + h:g}Z"
    return {
        "background": "#FFFFFF",
        "frame": rrect_path(outer) + "".join(map(rrect_path, numbers + letters + [side])),
        "strip": {"path": rrect_path(side), "color": strip},
        "art": {
            **{k: place(g, region, (STRIP_X - w / 2, t, STRIP_X + w / 2, b), 0.9 if k in "ksa" else 1.0)
               for k, (region, w, t, b) in STRIP.items()},
            "mark": mark_path,
        },
        "hologram": HOLOGRAM,
        "digits": {"ar": box(numbers[0]), "en": box(numbers[1])},
        "letters": {"ar": box(letters[0]), "en": box(letters[1])},
    }


def old_template(name, color):
    g = ink("old-private")
    l, r = edge(g[500], 0, 20), edge(g[500], 1580, 1600)
    t, b = edge(g[:, 200], 0, 20), edge(g[:, 200], 785, 800)
    L, R = edge(g[500], 20, 40), edge(g[500], 1560, 1580)
    T, B = edge(g[:, 200], 20, 40), edge(g[:, 200], 765, 785)
    frame, solid = frame_only(g)
    return {
        "background": color,
        "frame": rrect_path(rounded(solid, l, t, r, b, "black")) + rrect_path(rounded(frame, L, T, R, B, "white")),
        "art": {f"name{i}": place(g, region, target, pin=AIN if i == 1 else None)
                for i, (region, target) in enumerate(WORD)},
        "row": [40, 262, 1520, 500],
    }


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    blue = "#000C92"
    for name, t in {
        "new-private": new_template("new-private", "circle", None),
        "new-public": new_template("new-public", "triangle", blue),
        "old-private": old_template("old-private", "#FFFFFF"),
        "old-public": old_template("old-public", blue),
    }.items():
        (OUT / f"{name}.json").write_text(json.dumps(t, ensure_ascii=False, indent=1))
    im = cv2.imread(str(REF / "new-private.jpg"))
    cv2.imwrite(str(OUT / "hologram.png"), im[554:606, 1427:1556])
