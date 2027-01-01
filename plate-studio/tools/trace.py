"""يحوّل الصور المرجعية إلى رسوم متجهة في src/PlateStudio/Assets/templates.

يحتاج: pip install opencv-python-headless numpy ، وأداة potrace.
التشغيل: python3 tools/trace.py
"""
import json, pathlib, re, subprocess, tempfile
import cv2
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
# أشكال الرسوم من الصور المرجعية، وأماكنها ومقاساتها مقيسة من صور لوحات حقيقية بعد تصحيح ميلانها
# على القالب (يسار، أعلى، يمين، أسفل). الصور غير محفوظة هنا لأن فيها أرقام سيارات.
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

# اللوحة الطويلة 520×110 مم. الصور المرجعية 1600×306، واللوحات الحقيقية أعرض من ذلك: 1600×338.
LONG_H = 338
LONG_X = 1541.0  # وسط الشريط الجانبي
LONG_STRIP = {"emblem": (59.7, 38.7, 108.8), "name": (66.8, 120.2, 144.1), "k": (28.1, 156.1, 191.3),
              "s": (26.4, 204.8, 241.2), "a": (31.8, 254.8, 291.2)}  # العرض وأعلاه وأسفله
LONG_MID_X = 853.5  # وسط الخانة الوسطى في الخصوصي والعمومي
LONG_MID = {"emblem": (77.6, 34.4, 127.9), "name": (128.2, 143.7, 184.1)}
LONG_KSA = {"k": ((796, 176, 840, 224), (790.4, 201.0, 830.6, 246.3)), "s": ((840, 176, 882, 224), (832.3, 200.4, 873.6, 247.0)),
            "a": ((882, 176, 930, 224), (873.4, 201.0, 917.6, 246.3))}
LONG_MARK = (911.8, 278.3, 22.8)  # الدائرة: المركز ونصف القطر
LONG_HOLOGRAM = [783.5, 265.0, 82.0, 33.0]
LOGO = (655.6, 42.7, 898.3, 293.5)  # النخلة والسيفان الكبيران
LOGO_X = 781.0   # وسط الشعار على اللوحات الحقيقية، وهو في الصور المرجعية عند 847
ROWS = (93.0, 248.5)  # وسط الصف العربي والصف الإنجليزي في لوحات الشعار
DIGITS_X, LETTERS_X = 318.6, 1268.0  # وسط الأرقام ووسط الحروف فيها

REF, OUT = ROOT / "reference", ROOT / "src/PlateStudio/Assets/templates"
UP = 8


def image(name):
    return cv2.imread(str(REF / f"{name}.jpg")).astype(float)


def ink(name):
    """تغطية الحبر الأسود لكل بكسل بين 0 و1."""
    im = image(name)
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


def trace(cov, x0, y0, x1, y1, alpha=1.0, warp=lambda x, y: (x, y), level=0.5, blur=0.35):
    """تتبّع منطقة بأداة potrace بعد تكبيرها، وإرجاع مسار SVG بإحداثيات القالب."""
    crop = cov[y0:y1, x0:x1].astype(np.float32)
    big = cv2.resize(crop, None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), UP * blur)
    bits = big > level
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


def strip_art(x, sizes):
    """الشعار والكلمات، من الصورة المرجعية الأكبر لأنها الأوضح."""
    g = ink("new-private")
    return {k: place(g, STRIP[k][0], (x - w / 2, t, x + w / 2, b), 0.9 if k in "ksa" else 1.0)
            for k, (w, t, b) in sizes.items()}


def circle(cx, cy, rad):
    return rrect_path([cx - rad, cy - rad, cx + rad, cy + rad] + [rad] * 4)


def triangle(cov, region, cx, cy=None, top=None, scale=1.0):
    x0, y0, x1, y1 = region
    _, _, st, _ = cv2.connectedComponentsWithStats((cov[y0:y1, x0:x1] > 0.5).astype(np.uint8))
    _, t, w, h, _ = st[1 + st[1:, 4].argmax()] * scale
    t = cy - h / 2 if top is None else t + y0 + top
    return f"M{cx - w / 2:g} {t:g}L{cx + w / 2:g} {t:g}L{cx:g} {t + h:g}Z"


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
    art = strip_art(STRIP_X, {k: v[1:] for k, v in STRIP.items()})
    if mark == "circle":
        ys_, xs_ = np.mgrid[636:766, 1430:1560]
        w = g[636:766, 1430:1560]
        art["mark"] = circle(STRIP_X, ((ys_ + .5) * w).sum() / w.sum() + MARK_DY, np.sqrt(w.sum() / np.pi))
    elif mark == "triangle":
        art["mark"] = triangle(c, (1414, 636, 1570, 760), STRIP_X, top=MARK_DY)
    frame_path = rrect_path(outer) + "".join(map(rrect_path, numbers + letters))
    if mark:
        frame_path += rrect_path(side)
    else:  # الشريط أسود كالإطار، والرسوم مفرّغة فيه
        frame_path, art = frame_path + "".join(art.values()), {}
    return {
        **SQUARE,
        "background": "#FFFFFF",
        "frame": frame_path,
        "strip": {"path": rrect_path(side), "color": strip},
        "art": art,
        "hologram": HOLOGRAM,
        "digits": {"ar": box(numbers[0]), "en": box(numbers[1])},
        "letters": {"ar": box(letters[0]), "en": box(letters[1])},
    }


def old_template(name, color, text="#000000"):
    g = ink("old-private") if text == "#000000" else 1 - ink(name)
    l, r = edge(g[500], 0, 20), edge(g[500], 1580, 1600)
    t, b = edge(g[:, 200], 0, 20), edge(g[:, 200], 785, 800)
    L, R = edge(g[500], 20, 40), edge(g[500], 1560, 1580)
    T, B = edge(g[:, 200], 20, 40), edge(g[:, 200], 765, 785)
    frame, solid = frame_only(g)
    return {
        **SQUARE,
        "background": color,
        "ink": text,
        "frame": rrect_path(rounded(solid, l, t, r, b, "black")) + rrect_path(rounded(frame, L, T, R, B, "white")),
        "art": {"name": trace(g, 110, 70, 1490, 262)} if text != "#000000" else
               {f"name{i}": place(g, region, target, pin=AIN if i == 1 else None)
                for i, (region, target) in enumerate(WORD)},
        "row": [40, 262, 1520, 500],
    }


SQUARE = {"size": [1600, 800], "corner": 62}


# ---------- اللوحات الطويلة ----------

def long_frame(cells):
    """إطار 9 حول اللوحة وخانات بزوايا مدورة: أكبر عند أركان اللوحة."""
    path = rrect_path([3, 3, 1597, LONG_H - 3] + [32] * 4)
    for l, t, r, b in cells:
        big = [(l < 20 and t < 20), (r > 1580 and t < 20), (r > 1580 and b > LONG_H - 20), (l < 20 and b > LONG_H - 20)]
        path += rrect_path([l, t, r, b] + [20 if x else 13 for x in big])
    return path


def around(cx, left, right, cy, half):
    """خانة حول وسط محدد، بأوسع ما يسمح به يسارها ويمينها."""
    w = min(cx - left, right - cx)
    return [round(v, 2) for v in (cx - w, cy - half, 2 * w, 2 * half)]


def long_cells(mark, strip):
    t, b, m0, m1 = 12, LONG_H - 12, 166.8, 171.2
    a, c, e, f = 733.3, 737.4, 966.8, 970.9
    side = [c, t, e, b]
    cells = {("digits", "ar"): [12, t, a, m0], ("digits", "en"): [12, m1, a, b],
             ("letters", "ar"): [f, t, 1588, m0], ("letters", "en"): [f, m1, 1588, b]}
    art = strip_art(LONG_MID_X, LONG_MID)
    g = ink("long-private")
    art |= {k: place(g, region, target, 0.9) for k, (region, target) in LONG_KSA.items()}
    cx, cy, rad = LONG_MARK
    region = (870, 226, 960, 290)
    _, _, st, _ = cv2.connectedComponentsWithStats((g[region[1]:region[3], region[0]:region[2]] > 0.5).astype(np.uint8))
    art["mark"] = circle(cx, cy, rad) if mark == "circle" else \
        triangle(ink("long-public"), region, cx, cy, scale=2 * rad / st[1 + st[1:, 4].argmax()][2])
    out = {"size": [1600, LONG_H], "corner": 35, "background": "#FFFFFF",
           "frame": long_frame([*cells.values(), side]),
           "strip": {"path": rrect_path(side + [13] * 4), "color": strip},
           "art": art, "hologram": LONG_HOLOGRAM, "digits": {}, "letters": {}}
    for (group, row), (l, t, r, b) in cells.items():
        out[group][row] = [round(v, 2) for v in (l, t, r - l, b - t)]
    return out


def long_logo(layers, left, right, raised, lines=None):
    """layers: (الاسم، اللون، المسار) من الأسفل للأعلى، وlines خطوط سوداء فوقها."""
    main, side = [12, 12, 1483, LONG_H - 12], [1489, 12, 1588, LONG_H - 12]
    art = strip_art(LONG_X, LONG_STRIP)
    if lines:
        art["lines"] = lines
    return {"size": [1600, LONG_H], "corner": 35, "background": "#FFFFFF",
            "frame": long_frame([main, side]), "art": art,
            "logo": {"raised": raised, "layers": [{"name": n, "color": c, "path": p} for n, c, p in layers]},
            "digits": {k: around(DIGITS_X, 14, left - 8, y, 77) for k, y in zip(("ar", "en"), ROWS)},
            "letters": {k: around(LETTERS_X, right + 8, 1481, y, 77) for k, y in zip(("ar", "en"), ROWS)},
            "few": True}


def rgb(color):
    return np.array([int(color[i:i + 2], 16) for i in (5, 3, 1)], float)


def emblem_logo(colors):
    """النخلة والسيفان: قطعتان منفصلتان في الصورة السوداء، ولكل قطعة لونها."""
    g, region = ink("long-emblem"), (735, 30, 960, 275)
    x0, y0, x1, y1 = region
    ys, xs = np.nonzero(g[y0:y1, x0:x1] > 0.5)
    l, t, r, b = xs.min() + x0, ys.min() + y0, xs.max() + 1 + x0, ys.max() + 1 + y0
    L, T, R, B = LOGO
    warp = lambda x, y: (L + (x - l) * (R - L) / (r - l), T + (y - t) * (B - T) / (b - t))
    _, lab, st, mid = cv2.connectedComponentsWithStats((g > 0.5).astype(np.uint8))
    parts = [i for i in range(1, len(st)) if x0 < mid[i][0] < x1 and st[i][2] < 300 and st[i][4] > 100]
    assert len(parts) == 2, parts
    parts.sort(key=lambda i: st[i][1])
    only = lambda i: g * cv2.dilate((lab == i).astype(np.uint8), np.ones((5, 5)))
    return [(n, c, trace(only(i), *region, warp=warp)) for i, (n, c) in zip(parts, colors)], L, R


def scaled(x0, x1):
    """يكبّر شعار الصورة المرجعية بنسبة ارتفاع اللوحة الحقيقية، حول وسط الشعار."""
    k = (LONG_H - 24) / (295.6 - 10.4)
    f = lambda x, y: (LOGO_X + (x - 847) * k, 12 + (y - 10.4) * k)
    return f, f(x0, 0)[0], f(x1, 0)[0]


def squares(cov, warp):
    """مربعات مائلة بحواف مستقيمة: الاتجاه من المحيط، والمساحة من التغطية."""
    big = cv2.resize(cov.astype(np.float32), None, fx=UP, fy=UP, interpolation=cv2.INTER_CUBIC)
    path = ""
    for c in cv2.findContours((big > 0.5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0]:
        center, size, angle = cv2.minAreaRect(c)
        fill = cv2.contourArea(c) / (size[0] * size[1])
        assert fill > 0.85, fill
        corners = cv2.boxPoints((center, [v * fill ** 0.5 for v in size], angle)) / UP
        path += "M" + "L".join("{:.2f} {:.2f}".format(*warp(x + 0.5 / UP, y + 0.5 / UP)) for x, y in corners) + "Z"
    return path


def vision_logo():
    im, (x0, x1) = image("long-vision"), (722, 1000)
    palette = [("green", "#328712"), ("lime", "#AABA0B"), ("teal", "#06858E"), ("blue", "#08499D"),
               ("navy", "#050B36"), ("gray", "#7A777E"), ("charcoal", "#333A42")]
    near = im.copy()
    near[:, :x0] = near[:, x1:] = near[:11] = near[294:] = 255
    _, lab, st, _ = cv2.connectedComponentsWithStats((near.min(axis=2) < 150).astype(np.uint8))
    owner = {}
    for i in range(1, len(st)):
        if st[i][4] < 12:
            continue
        core = near[lab == i]
        c = np.median(core, axis=0)
        owner[i] = int(np.argmin([np.abs(rgb(p) - c).sum() for _, p in palette]))
    warp, l, r = scaled(729, 991)
    layers = []
    for k, (n, color) in enumerate(palette):
        mine = cv2.dilate(np.isin(lab, [i for i, o in owner.items() if o == k]).astype(np.uint8), np.ones((3, 3)))
        d = 255 - rgb(color)
        cov = np.clip(((255 - near) * d).sum(axis=2) / (d * d).sum(), 0, 1) * mine
        layers.append((n, color, trace(cov, x0, 11, x1, 294, 1.0, warp) if n == "charcoal" else squares(cov, warp)))
    return layers, l, r


def drawn_logo(name, x0, x1, palette):
    """رسم بخطوط سوداء فوق مساحات ملونة: كل مساحة تمتد تحت الخطوط وتحت المساحات التي بعدها."""
    im = image(name)[:294]
    im = np.vstack([im, np.repeat(im[-1:], 6, axis=0)])  # يمتد تحت الإطار
    im[:11] = np.clip(im[10] * 255 / np.median(im[10]), 0, 255)  # قمة الرسمة تلامس الإطار
    colors = [rgb("#FFFFFF")] + [rgb(c) for _, c in palette]

    def nearest(seed, value):
        """كل بكسل يأخذ قيمة أقرب بكسل معروف، فتلتقي المساحات تحت منتصف الخطوط."""
        _, lab = cv2.distanceTransformWithLabels((~seed).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        of = np.zeros(lab.max() + 1, int)
        of[lab[seed]] = value[seed]
        return of[lab]

    # التشبّع يفرّق الملوّن عن الأبيض حتى في الشقوق الضيقة بين خطين، فالأسود فوق اللون لا يغيّر نسبته.
    red = im[:, :, 2]
    sat = (red - im[:, :, 0]) / np.maximum(red, 1)
    tinted = nearest(red > 75, (sat > 0.5 * min((c[2] - c[0]) / c[2] for c in colors[1:])).astype(int))
    flat = cv2.morphologyEx(im.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3))).max(axis=2) < 16
    far = np.stack([np.abs(im - c).sum(axis=2) for c in colors[1:]])
    kind = np.where(tinted, 1 + nearest(flat & (far.min(axis=0) < 50), far.argmin(axis=0)), 0)
    light = np.array([c.sum() for c in colors])[kind]
    lines = np.clip((light - im.sum(axis=2)) / (light - 20), 0, 1)
    fills = []
    for i in range(len(palette)):
        cov, d = (kind > i).astype(float), colors[i + 1] - colors[i]
        k = np.ones((3, 3), np.uint8)
        border = (cv2.dilate(cov, k) > cv2.erode(cov, k)) & (cv2.dilate(lines, k) < 0.5)
        part = np.clip(((im - colors[i]) * d).sum(axis=2) / (d * d).sum(), 0, 1)
        fills.append(np.where(border, part, cov))  # الحد بين لونين بلا خط: تدرّج الصورة يعطي موضعه بدقة
    warp, l, r = scaled(x0 + 8, x1 - 8)
    region = (x0, 8, x1, 300)
    layers = [(n, c, trace(fills[i], *region, warp=warp, blur=0.6)) for i, (n, c) in enumerate(palette)]
    return layers, l, r, trace(lines, *region, warp=warp, level=0.38, blur=0.25)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    blue, green, gold = "#000C92", "#01300C", "#C5780C"
    alula, l1, r1, lines1 = drawn_logo("long-alula", 695, 1034, [("tan", "#C3A17D"), ("brown", "#8E582D")])
    diriyah, l2, r2, lines2 = drawn_logo("long-diriyah", 655, 1042, [("orange", "#D9774B"), ("rust", "#AD542A"), ("umber", "#6E2409")])
    black, *edges = emblem_logo([("black", "#000000")] * 2)
    for name, t in {
        "new-private": new_template("new-private", "circle", None),
        "new-public": new_template("new-public", "triangle", blue),
        "new-export": new_template("new-export", None, None),
        "old-private": old_template("old-private", "#FFFFFF"),
        "old-public": old_template("old-public", blue),
        "old-export": old_template("old-export", "#000000", "#FFFFFF"),
        "long-private": long_cells("circle", None),
        "long-public": long_cells("triangle", blue),
        "long-emblem": long_logo([], *edges, True, "".join(p for _, _, p in black)),
        "long-emblem-color": long_logo(*emblem_logo([("green", green), ("gold", gold)]), True),
        "long-vision": long_logo(*vision_logo(), True),
        "long-alula": long_logo(alula, l1, r1, False, lines1),
        "long-diriyah": long_logo(diriyah, l2, r2, False, lines2),
    }.items():
        (OUT / f"{name}.json").write_text(json.dumps(t, ensure_ascii=False, indent=1))
    im = cv2.imread(str(REF / "new-private.jpg"))
    cv2.imwrite(str(OUT / "hologram.png"), im[554:606, 1427:1556])
