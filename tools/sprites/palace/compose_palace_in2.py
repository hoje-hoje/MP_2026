# 왕궁 실내 (12/11 다시) · 한 장 17×34칸 · 32px 그대로 (2배 아님)
#   위 = 2번 방 '왕좌의 방' (rows 0..20, 선생님 그림 구조 그대로: 날개 · 단 · 왕좌 · 의자 · 탁자 · 기둥 · 통로)
#   아래 = 1번 방 '현관 홀' (rows 21..33, 왕궁 문으로 들어오는 방 · 위 아치 → 통로 → 왕좌의 방)
#   그림은 전부 코드로 새로 그림 (색감만 선생님 그림처럼: 황금빛 대리석 · 진홍 융단·커튼 · 금 기둥)
# python3 compose_palace_in2.py <출력 폴더>  →  palace_in.png (부분 그림 세로로) + palace_in_meta.json + 미리보기
import sys, json, math, random
from PIL import Image
OUT = sys.argv[1]
T = 32; CW, CH = 17, 34; W, H = CW * T, CH * T
rnd = random.Random(11)

def C(h, a=255): return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), a)
def mix(a, b, k): return tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3)) + (255,)
def ramp_at(R, v): v = max(0.0, min(0.999, v)); return R[int(v * len(R))]

VOID = C('#0a0709')
INK = C('#1c0e06')
GOLD = [C(h) for h in ('#3a2208', '#5c3a0e', '#86601c', '#b08832', '#d4ac4e', '#ecca72', '#fbe7a6')]
BRONZE = [C(h) for h in ('#24160a', '#423014', '#6a4e22', '#94743a', '#bc9a54', '#dcc07a', '#f2deaa')]
RED = [C(h) for h in ('#260306', '#45070b', '#660c12', '#8a1418', '#ad1e20', '#c9342c', '#e2564a')]
CUR = [C(h) for h in ('#260306', '#46070b', '#680d12', '#8c1519', '#ae2120', '#c8382c', '#de5444')]
WOOD = [C(h) for h in ('#1e0f08', '#38200f', '#563419', '#764a26', '#966236')]
GREEN = [C(h) for h in ('#10220c', '#1f3e16', '#305e20', '#46802c', '#68a23a', '#90c45a')]
FL = {'a': C('#cdaa5e'), 'b': C('#c6a258'), 'grout': C('#7e5616'), 'in': C('#a07c36'), 'hi': C('#e2c27c'), 'lo': C('#b38f48')}
CREAM = C('#d6b676'); CREAM_D = C('#c2a062'); CREAM_L = C('#e6cc92')
GLASS = [C(h) for h in ('#141a2c', '#1e2840', '#2c3a58', '#465a80')]
STEEL = [C(h) for h in ('#1c1e26', '#33363f', '#4f535e', '#727782', '#9ca1ab', '#c9cdd4')]
PAPER = C('#e8d6a4'); PAPER_D = C('#c4aa70')

L = {}
P = None; CUR_K = None
def use(k):
    global P, CUR_K
    if k not in L: L[k] = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    P = L[k].load(); CUR_K = k
def put(x, y, c):
    x, y = int(x), int(y)
    if not (0 <= x < W and 0 <= y < H) or c is None: return
    if c[3] >= 255: P[x, y] = c; return
    if c[3] <= 0: return
    b = P[x, y]
    if b[3] == 0: P[x, y] = c; return
    a = c[3] / 255; P[x, y] = (int(b[0] * (1 - a) + c[0] * a), int(b[1] * (1 - a) + c[1] * a), int(b[2] * (1 - a) + c[2] * a), max(b[3], c[3]))
def rect(x0, y0, x1, y1, c):
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1): put(x, y, c)
def ell(cx, cy, rx, ry, c):
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            if ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1: put(x, y, c)
def ell_shade(cx, cy, rx, ry, R, lx=-0.5, ly=-0.6, ink=True):
    if ink: ell(cx, cy, rx + 1, ry + 1, INK)
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            u, v = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry
            d = u * u + v * v
            if d <= 1:
                n = math.sqrt(max(0, 1 - d)); s = 0.55 + 0.5 * (-(u * lx + v * ly) * 0.8 + n * 0.45) - 0.25
                put(x, y, ramp_at(R, s))
def cyl(cx, y0, y1, r, R, ink=True, spec=True):  # 세로 원통 (기둥): 왼쪽 위 빛
    if ink: rect(cx - r - 1, y0, cx + r, y1, INK)
    for x in range(int(cx - r), int(cx + r)):
        u = (x + 0.5 - cx) / r
        s = 0.62 - 0.55 * u - 0.35 * (u * u)
        for y in range(int(y0), int(y1) + 1): put(x, y, ramp_at(R, s + (0.04 if (x * 7 + y * 3) % 11 == 0 else 0)))
    if spec: rect(cx - r * 0.45, y0 + 1, cx - r * 0.45 + 1, y1 - 1, (255, 248, 210, 70))
def noise_rect(x0, y0, x1, y1, base, amp=6, seed=0):
    rr = random.Random(seed)
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1):
            d = rr.randint(-amp, amp); put(x, y, (max(0, min(255, base[0] + d)), max(0, min(255, base[1] + d)), max(0, min(255, base[2] + d)), 255))
def shadow_ell(cx, cy, rx, ry, a=90):
    for y in range(int(cy - ry), int(cy + ry) + 1):
        for x in range(int(cx - rx), int(cx + rx) + 1):
            d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
            if d < 1: put(x, y, (24, 10, 4, int(a * (1 - d) ** 0.7)))

# ───────────── 칸 (0 = 바닥 · 1 = 막힘 · D = 나가는 문)
rows = []
for r in range(CH):
    if 6 <= r <= 11: cols = range(1, 16)
    elif r == 12: cols = range(4, 13)
    elif 13 <= r <= 17: cols = range(5, 12)
    elif 18 <= r <= 23: cols = range(7, 10)   # 통로 (왕좌의 방 아래 ↔ 현관 홀 아치)
    elif 24 <= r <= 32: cols = range(1, 16)
    elif r == 33: cols = range(7, 10)
    else: cols = range(0)
    rows.append([0 if c in cols else 1 for c in range(CW)])
FLOOR = [[rows[r][c] == 0 for c in range(CW)] for r in range(CH)]
for c in range(7, 10): rows[33][c] = 10
WALLT = set()  # 벽 면 칸 (그림 = 방 안, 못 걸음)
for r in range(1, 6):
    for c in range(2, 15): WALLT.add((c, r))
for r in range(4, 6): WALLT.update({(1, r), (15, r)})
for r in range(21, 24):
    for c in list(range(1, 7)) + list(range(10, 16)): WALLT.add((c, r))
ROOM = lambda c, r: 0 <= c < CW and 0 <= r < CH and (FLOOR[r][c] or (c, r) in WALLT)
BLOCK = []
def block(*tiles):
    for (c, r) in tiles: rows[r][c] = 1

# ───────────── 바닥 층
use('floor')
rect(0, 0, W - 1, H - 1, VOID)
def floor_tile(c, r, dark=0.0):
    for y in range(r * T, r * T + T):
        for x in range(c * T, c * T + T):
            lx, ly = x % 16, y % 16; sq = ((x // 16) + (y // 16)) % 2
            col = FL['a'] if sq == 0 else FL['b']
            if lx == 15 or ly == 15: col = FL['grout']
            elif lx == 0 or ly == 0: col = FL['hi']
            elif (lx in (3, 12) and 3 <= ly <= 12) or (ly in (3, 12) and 3 <= lx <= 12): col = FL['in'] if (lx == 3 or ly == 3) else FL['hi']
            elif lx == 14 or ly == 14: col = FL['lo']
            n = ((x * 73856093) ^ (y * 19349663)) % 9 - 4
            col = (col[0] + n, col[1] + n, col[2] + n // 2, 255)
            if dark: col = mix(col, (40, 20, 10), dark)
            put(x, y, col)
for r in range(CH):
    for c in range(CW):
        if FLOOR[r][c]: floor_tile(c, r, 0.35 if 18 <= r <= 23 else 0.0)

# 단 (왕좌의 방 · cols 5..11 · rows 6..9)
DX0, DX1, DY0, DY1 = 160, 383, 192, 319
for y in range(DY0, DY1 + 1):
    for x in range(DX0, DX1 + 1):
        n = ((x * 31 + y * 17) % 7) - 3
        c0 = CREAM if (x - DX0) % 64 and (y - DY0) % 64 else CREAM_D
        put(x, y, (c0[0] + n, c0[1] + n, c0[2] + n, 255))
rect(DX0, DY0, DX1, DY0 + 1, CREAM_L); rect(DX0, DY0, DX0 + 1, DY1, CREAM_L)
rect(DX1 - 1, DY0, DX1, DY1, CREAM_D); rect(DX0, DY1 - 7, DX1, DY1, mix(CREAM_D, (60, 30, 10), 0.35))  # 앞면 (그늘)
rect(DX0, DY1 - 8, DX1, DY1 - 8, CREAM_L); rect(DX0, DY1 + 1, DX1, DY1 + 2, (40, 20, 8, 120))
for (a, b, e, f) in ((DX0 + 12, DY0 + 10, DX1 - 12, DY1 - 18),):  # 안쪽 판 (홈)
    rect(a, b, e, b, CREAM_D); rect(a, b, a, f, CREAM_D); rect(a + 1, f, e, f, CREAM_L); rect(e, b + 1, e, f, CREAM_L)
    rect(a + 3, b + 3, e - 3, b + 3, CREAM_D); rect(a + 3, b + 3, a + 3, f - 3, CREAM_D); rect(a + 4, f - 3, e - 3, f - 3, CREAM_L); rect(e - 3, b + 4, e - 3, f - 3, CREAM_L)

# 융단 (cols 7..9 · 왕좌 앞 → 맨 아래 문)
CX0, CX1 = 224, 319
def carpet(y0, y1, dark=0.0):
    for y in range(y0, y1 + 1):
        for x in range(CX0, CX1 + 1):
            u = x - CX0; v = CX1 - x; m = min(u, v)
            n = ((x * 13 + y * 7) % 5) - 2
            if m <= 1: col = RED[1]
            elif m == 2: col = RED[2]
            elif m in (3, 6): col = GOLD[3]
            elif m in (4, 5): col = GOLD[4] if (y // 3) % 2 == 0 else RED[2]
            elif m == 7: col = RED[2]
            else: col = RED[3] if (y + x // 5) % 9 else RED[2]
            col = (max(0, col[0] + n * 2), col[1], col[2], 255)
            if dark: col = mix(col, (20, 4, 4), dark)
            put(x, y, col)
carpet(212, 575); carpet(576, 767, 0.3); carpet(768, H - 1)
# 단 앞 계단 (융단 위)
for k, y in enumerate((DY1 - 22, DY1 - 9)):
    rect(CX0, y, CX1, y + 1, RED[1]); rect(CX0, y + 2, CX1, y + 2, RED[5])
# 탁자 밑 깔개 (왕좌의 방 양옆)
def rug(x0, y0, x1, y1):
    rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, INK)
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            m = min(x - x0, x1 - x, y - y0, y1 - y)
            col = RED[1] if m < 2 else GOLD[3] if m == 3 else RED[2] if m < 6 else (RED[3] if (x + y) % 7 else RED[2])
            if m == 8 and (x + y) % 3 == 0: col = GOLD[4]
            put(x, y, col)
    for (cx, cy) in ((x0 + 10, y0 + 10), (x1 - 10, y0 + 10), (x0 + 10, y1 - 10), (x1 - 10, y1 - 10)):  # 귀퉁이 무늬
        for a in range(8): put(cx + int(4 * math.cos(a * 0.785)), cy + int(4 * math.sin(a * 0.785)), GOLD[5])
rug(78, 276, 142, 380); rug(W - 143, 276, W - 79, 380)
def rug_oval(cx, cy, rx, ry):
    ell(cx, cy, rx + 1, ry + 1, INK); ell(cx, cy, rx, ry, RED[1]); ell(cx, cy, rx - 2, ry - 2, GOLD[3]); ell(cx, cy, rx - 3, ry - 3, RED[2]); ell(cx, cy, rx - 6, ry - 5, RED[3])
    for a in range(36):
        t = a / 36 * 6.283; put(cx + (rx - 9) * math.cos(t), cy + (ry - 8) * math.sin(t), GOLD[4])
rug_oval(104, 924, 54, 40); rug_oval(W - 104, 924, 54, 40)

# 벽 아래 그늘
def wall_shade(x0, x1, y):
    for k in range(12): rect(x0, y + k, x1, y + k, (30, 12, 4, int(120 * (1 - k / 12) ** 1.6)))
wall_shade(32, 511, 192); wall_shade(32, 223, 768); wall_shade(320, 511, 768)

# ───────────── 벽
def wall_face(x0, x1, y0, y1, trim=True):
    # 위 몰딩 · 진홍 띠 · 크림 벽 · 금 굽도리
    noise_rect(x0, y0, x1, y1, CREAM, 4, seed=x0 * 7 + y0)
    for y in range(y0, y1 + 1):
        k = (y - y0) / max(1, (y1 - y0))
        if k < 0.25: rect(x0, y, x1, y, (40, 16, 4, int(70 * (1 - k / 0.25))))
    if trim:
        rect(x0, y0, x1, y0 + 1, GOLD[5]); rect(x0, y0 + 2, x1, y0 + 4, GOLD[3]); rect(x0, y0 + 5, x1, y0 + 5, GOLD[1])
        rect(x0, y0 + 6, x1, y0 + 12, RED[2]); rect(x0, y0 + 6, x1, y0 + 6, RED[4])
        for x in range(x0 + 3, x1, 8): put(x, y0 + 9, GOLD[5]); put(x + 1, y0 + 9, GOLD[3])
        rect(x0, y0 + 13, x1, y0 + 14, GOLD[4]); rect(x0, y0 + 15, x1, y0 + 15, GOLD[1])
    # 금 굽도리 (아래 22px)
    b0 = y1 - 21
    rect(x0, b0, x1, b0, GOLD[1]); rect(x0, b0 + 1, x1, b0 + 2, GOLD[5])
    for y in range(b0 + 3, y1 - 2):
        for x in range(x0, x1 + 1):
            u = (x - x0) % 16; v = y - b0 - 3
            r2 = (u - 8) ** 2 + (v - 7.5) ** 2
            col = GOLD[3]
            if 16 < r2 < 30: col = GOLD[1]
            elif r2 <= 9: col = GOLD[5]
            elif v in (0, 14): col = GOLD[2]
            put(x, y, col)
    rect(x0, y1 - 2, x1, y1 - 1, GOLD[2]); rect(x0, y1, x1, y1, INK)
wall_face(64, 479, 32, 191); wall_face(32, 63, 128, 191, trim=False); wall_face(480, 511, 128, 191, trim=False)
rect(32, 128, 63, 129, GOLD[3]); rect(480, 128, 511, 129, GOLD[3])
wall_face(32, 223, 672, 767); wall_face(320, 511, 672, 767)

def window(cx, y0, y1, hw):
    rect(cx - hw - 3, y0 - 3, cx + hw + 2, y1 + 3, INK); rect(cx - hw - 2, y0 - 2, cx + hw + 1, y1 + 2, GOLD[2]); rect(cx - hw - 2, y0 - 2, cx + hw + 1, y0 - 2, GOLD[4])
    for y in range(y0, y1 + 1):
        for x in range(cx - hw, cx + hw):
            k = (y - y0) / (y1 - y0)
            col = ramp_at(GLASS, 0.75 - k * 0.6)
            d = (x - cx + y * 0.8) % 34
            if d < 3 or 9 < d < 11: col = mix(col, (120, 140, 180), 0.45)
            put(x, y, col)
    rect(cx - 1, y0, cx, y1, WOOD[1]); rect(cx - hw, (y0 + y1) // 2, cx + hw - 1, (y0 + y1) // 2 + 1, WOOD[1])
    rect(cx - hw - 4, y1 + 3, cx + hw + 3, y1 + 5, GOLD[4]); rect(cx - hw - 4, y1 + 6, cx + hw + 3, y1 + 6, INK)
def drape(xa, xb, y0, y1, tie, inner_right, folds=3):  # 묶은 커튼 (안쪽 = 창 쪽)
    for y in range(y0, y1 + 1):
        if y < tie: k = (y - y0) / (tie - y0); w = 1 - 0.45 * k ** 1.3
        else: k = (y - tie) / max(1, (y1 - tie)); w = 0.55 + 0.45 * k ** 0.8
        full = xb - xa; ww = max(4, int(full * w))
        if inner_right: a, b = xa, xa + ww
        else: a, b = xb - ww, xb
        put(a - 1, y, INK); put(b + 1, y, INK)
        for x in range(a, b + 1):
            t = (x - a) / max(1, (b - a))
            s = 0.5 + 0.38 * math.sin(t * folds * 6.283 + (0.6 if inner_right else 2.2)) - 0.18 * abs(t - 0.5) * 2
            if y < y0 + 18: s -= 0.15 * (1 - (y - y0) / 18)
            put(x, y, ramp_at(CUR, s))
    tx = xa + int((xb - xa) * (0.25 if inner_right else 0.75))
    rect(tx - 5, tie - 2, tx + 5, tie + 2, INK); rect(tx - 4, tie - 1, tx + 4, tie + 1, GOLD[4]); put(tx - 4, tie - 1, GOLD[6])
    for k in range(6): put(tx + (k - 3), tie + 3 + abs(k - 3), GOLD[3])
def swag(x0, x1, y0, depth, n=2):  # 위 늘어진 휘장 + 금 술
    sw = (x1 - x0) / n
    for x in range(x0, x1 + 1):
        u = ((x - x0) % sw) / sw
        bot = y0 + int(depth * (0.35 + 0.65 * math.sin(u * math.pi)))
        for y in range(y0, bot + 1):
            s = 0.6 - 0.5 * ((y - y0) / max(1, depth)) + 0.12 * math.sin(u * 9.4)
            put(x, y, ramp_at(CUR, s))
        put(x, bot + 1, GOLD[4]); put(x, bot + 2, GOLD[2] if x % 3 else GOLD[5]); put(x, bot + 3, INK if x % 3 == 0 else None)
def wall_pillar(cx, y0, y1, r=9):
    cyl(cx, y0 + 14, y1 - 8, r, GOLD)
    rect(cx - r - 3, y0, cx + r + 2, y0 + 13, INK); rect(cx - r - 2, y0 + 1, cx + r + 1, y0 + 5, GOLD[5]); rect(cx - r - 2, y0 + 6, cx + r + 1, y0 + 10, RED[3]); rect(cx - r - 2, y0 + 11, cx + r + 1, y0 + 12, GOLD[3])
    rect(cx - r - 1, y1 - 14, cx + r, y1 - 9, RED[3]); rect(cx - r - 1, y1 - 14, cx + r, y1 - 14, RED[5])
    rect(cx - r - 3, y1 - 8, cx + r + 2, y1, INK); rect(cx - r - 2, y1 - 7, cx + r + 1, y1 - 1, GOLD[4]); rect(cx - r - 2, y1 - 7, cx + r + 1, y1 - 6, GOLD[6])
CRESTS = []
def banner(cx, y0, h, w=24):
    hw = w // 2
    CRESTS.append([cx, y0 + h // 2 - 9 + 3])
    rect(cx - hw - 3, y0 - 3, cx + hw + 2, y0, INK); rect(cx - hw - 2, y0 - 2, cx + hw + 1, y0 - 1, GOLD[4])
    for y in range(y0, y0 + h):
        k = (y - y0 - (h - 10)) if y > y0 + h - 10 else -1
        a, b = cx - hw, cx + hw - 1
        if k >= 0: a += k; b -= k
        if a > b: continue
        put(a - 1, y, INK); put(b + 1, y, INK)
        for x in range(a, b + 1):
            m = min(x - (cx - hw), (cx + hw - 1) - x)
            col = GOLD[4] if m in (1, 2) else RED[4] if x < cx - 3 else RED[3]
            if m == 0: col = GOLD[2]
            put(x, y, col)
    # 방패 문장
    sy = y0 + h // 2 - 9
    for y in range(sy, sy + 16):
        k = y - sy; hw2 = 7 if k < 9 else max(0, 7 - (k - 8))
        rect(cx - hw2, y, cx + hw2 - 1, y, GOLD[5] if k < 2 else GOLD[4])
    rect(cx - 4, sy + 3, cx + 3, sy + 9, RED[2]); rect(cx - 1, sy + 3, cx, sy + 11, GOLD[6])
    for k in range(5): put(cx - hw + 1 + k * 5, y0 + h + 1, GOLD[4]); put(cx - hw + 1 + k * 5, y0 + h + 2, GOLD[2])
def sconce(cx, cy):  # 촛대 받침 (불은 게임에서)
    rect(cx - 2, cy - 4, cx + 1, cy + 8, INK); rect(cx - 1, cy - 3, cx, cy + 7, STEEL[2])
    for dx in (-8, 0, 8):
        rect(cx + dx - 3, cy, cx + dx + 2, cy + 3, INK); rect(cx + dx - 2, cy + 1, cx + dx + 1, cy + 2, GOLD[4])
        rect(cx + dx - 1, cy - 6, cx + dx, cy, (238, 230, 210, 255))
    rect(cx - 9, cy + 3, cx + 9, cy + 4, STEEL[1])
    for k in range(10): put(cx - 9 + k * 2, cy + 5 + int(2 * math.sin(k)), STEEL[2])

# 왕좌의 방 뒷벽 장식
for cx in (112, 432):
    window(cx, 86, 166, 25)
for cx, inner in ((112, None), (432, None)):
    drape(cx - 48, cx - 14, 48, 200, 134, True, 4); drape(cx + 14, cx + 48, 48, 200, 134, False, 4)
    swag(cx - 48, cx + 48, 48, 26)
# 가운데 움푹 들어간 곳 (왕좌 뒤): 어두운 창 + 진홍 커튼 + 샹들리에
rect(233, 48, 311, 190, CUR[0])
window(272, 108, 168, 20)
drape(233, 256, 48, 192, 150, True, 3); drape(288, 311, 48, 192, 150, False, 3)
swag(233, 311, 48, 30, 1)
for cx in (68, 476): cyl(cx, 48, 184, 6, GOLD)
for cx in (160, 224, 320, 384): wall_pillar(cx, 40, 206)
for cx in (192, 352): banner(cx, 52, 46); sconce(cx, 126)
# 샹들리에 (금 고리 2단 + 수정 구슬 줄 + 초 7개)
rect(271, 48, 272, 66, GOLD[2]); ell_shade(271.5, 68, 5, 3, GOLD)
for i in range(-22, 23, 3):  # 수정 줄 (가운데가 길게)
    ln = int(30 - abs(i) * 0.8)
    for j in range(0, ln, 2):
        put(272 + i, 88 + j, GOLD[5] if j % 4 == 0 else (255, 246, 214, 255) if (i + j) % 6 == 0 else GOLD[3])
for (yy, rx, ry) in ((86, 24, 5), (104, 16, 4)):
    ell(272, yy, rx + 1, ry + 1, INK)
    for y in range(yy - ry, yy + ry + 1):
        for x in range(272 - rx, 272 + rx + 1):
            u, v = (x - 272) / rx, (y - yy) / ry
            if u * u + v * v <= 1: put(x, y, ramp_at(GOLD, 0.75 - 0.35 * u - 0.3 * v))
    ell(272, yy - 1, rx - 4, max(1, ry - 2), GOLD[2])
for y in range(106, 124):
    hw = max(1, int(6 * (1 - (y - 106) / 18)))
    put(272 - hw - 1, y, INK); put(272 + hw, y, INK)
    for x in range(272 - hw, 272 + hw): put(x, y, ramp_at(GOLD, 0.8 - 0.6 * (x - 272 + hw) / (2 * hw)))
ell_shade(271.5, 126, 3, 3, GOLD)
CHAND = []
for i in range(7):
    a = math.pi * (0.08 + 0.84 * i / 6); x = 272 - int(21 * math.cos(a)); y = 86 - int(4 * math.sin(a))
    rect(x - 1, y - 7, x, y - 1, (240, 232, 214, 255)); put(x - 1, y - 7, (255, 255, 255, 255)); CHAND.append([x, y - 8])
# 날개 벽 등잔 (옆벽)
for (cx, cy) in ((40, 296), (W - 41, 296), (40, 900), (W - 41, 900)):
    rect(cx - 3, cy - 2, cx + 2, cy + 6, INK); rect(cx - 2, cy - 1, cx + 1, cy + 5, GOLD[3])
    rect(cx - 5, cy - 4, cx + 4, cy - 2, GOLD[4]); rect(cx - 1, cy - 10, cx, cy - 4, (240, 232, 214, 255))

# 현관 홀 뒷벽 (rows 21..23 · 가운데 아치)
for cx in (96, 448):
    window(cx, 698, 738, 20)
    drape(cx - 40, cx - 12, 688, 770, 736, True, 3); drape(cx + 12, cx + 40, 688, 770, 736, False, 3)
    swag(cx - 38, cx + 38, 688, 16)
for cx in (200, 344): sconce(cx, 712)
# 아치 (가운데 3칸): 양옆 금 기둥 + 둥근 머리 (머리는 'arch' 부분 = 사람 위에 그림)
for cx in (218, 326): wall_pillar(cx, 672, 774, 7)

# ───────────── 천장 테 (검은 곳과 방 사이 · 검은 쪽에 8px)
B = [C('#d8b878'), C('#b48e4c'), C('#9c783c'), C('#9c783c'), C('#8a6830'), C('#7a5a28'), C('#5a3e18'), C('#20120a')]
def band(c, r, side):
    x0, y0 = c * T, r * T
    for i in range(8):
        col = B[i]
        if side == 'E':  # 방이 오른쪽 → 테는 칸 오른쪽 끝
            rect(x0 + T - 8 + i, y0, x0 + T - 8 + i, y0 + T - 1, col)
        elif side == 'W': rect(x0 + 7 - i, y0, x0 + 7 - i, y0 + T - 1, col)
        elif side == 'S': rect(x0, y0 + T - 8 + i, x0 + T - 1, y0 + T - 8 + i, col)
        elif side == 'N': rect(x0, y0 + 7 - i, x0 + T - 1, y0 + 7 - i, col)
def corner(c, r, cx, cy):  # 바깥 귀퉁이 (대각선만 방)
    x0, y0 = c * T + (T - 8 if cx else 0), r * T + (T - 8 if cy else 0)
    for j in range(8):
        for i in range(8):
            di = i if cx else 7 - i; dj = j if cy else 7 - j
            put(x0 + i, y0 + j, B[min(di, dj)])
for r in range(CH):
    for c in range(CW):
        if ROOM(c, r): continue
        e, w_, s, n = ROOM(c + 1, r), ROOM(c - 1, r), ROOM(c, r + 1), ROOM(c, r - 1)
        if e: band(c, r, 'E')
        if w_: band(c, r, 'W')
        if s: band(c, r, 'S')
        if n: band(c, r, 'N')
        for (dx, dy) in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
            if ROOM(c + dx, r + dy) and not ROOM(c + dx, r) and not ROOM(c, r + dy): corner(c, r, dx > 0, dy > 0)
# 맨 아래 문 (빛)
for y in range(33 * T, H):
    k = (y - 33 * T) / T
    rect(CX0, y, CX1, y, (int(150 + 90 * k), int(110 + 80 * k), int(60 + 70 * k), 255))
for cx in (CX0 - 3, CX1 + 1): rect(cx, 33 * T - 4, cx + 2, H - 1, WOOD[1])

# ───────────── 물체 (사람과 앞뒤 정렬: base = 발 y)
BASE = {}; PROP = {}
def obj(k, base, prop=None):
    use(k); BASE[k] = base
    if prop: PROP[k] = prop

# 왕좌
obj('throne', 222, 'throne')
shadow_ell(272, 220, 30, 6, 110)
for cx in (250, 294):  # 옆 금 기둥 2개
    cyl(cx, 158, 214, 4, GOLD); rect(cx - 5, 150, cx + 4, 158, INK); rect(cx - 4, 151, cx + 3, 157, GOLD[5]); ell(cx - 0.5, 147, 4, 4, GOLD[5]); ell(cx - 0.5, 147, 2, 2, GOLD[6])
    rect(cx - 3, 174, cx + 2, 196, RED[3])
rect(255, 150, 289, 200, INK); rect(256, 151, 288, 199, GOLD[3]); rect(256, 151, 288, 152, GOLD[5])
for y in range(156, 196):
    for x in range(260, 285):
        u = (x - 272) / 12; put(x, y, ramp_at(RED, 0.62 - 0.25 * u - 0.3 * ((y - 156) / 40) + (0.08 if (x + y) % 6 == 0 else 0)))
for (x, y) in ((266, 166), (278, 166), (272, 176), (266, 186), (278, 186)): put(x, y, GOLD[5])
for y in range(140, 151):  # 꼭대기 왕관
    k = 150 - y
    for cx, hh in ((262, 6), (272, 10), (282, 6)):
        if k < hh: hw = max(1, 4 - k // 2); rect(cx - hw, y, cx + hw - 1, y, GOLD[5] if k > hh - 3 else GOLD[4])
rect(260, 147, 284, 150, GOLD[4]); put(272, 136, (230, 60, 60, 255)); put(271, 137, (230, 60, 60, 255))
rect(247, 194, 297, 216, INK); rect(248, 195, 296, 214, GOLD[3])
for y in range(197, 212):
    for x in range(252, 293): put(x, y, ramp_at(RED, 0.75 - 0.4 * ((y - 197) / 15) - 0.1 * abs(x - 272) / 20))
rect(248, 195, 255, 214, GOLD[4]); rect(289, 195, 296, 214, GOLD[4]); rect(248, 195, 255, 196, GOLD[6]); rect(289, 195, 296, 196, GOLD[6])
rect(250, 214, 294, 221, WOOD[1]); rect(250, 214, 294, 215, GOLD[4])

# 단 위 석상 2 (왕좌 양옆)
def statue(k, cx, base):
    obj(k, base)
    shadow_ell(cx + 4, base - 2, 16, 5, 100)
    ell_shade(cx, base - 6, 12, 5, BRONZE)
    cyl(cx, base - 26, base - 7, 9, BRONZE); rect(cx - 11, base - 28, cx + 10, base - 25, INK); rect(cx - 10, base - 27, cx + 9, base - 26, BRONZE[5])
    # 날개 (뒤) + 몸 + 머리
    for s in (-1, 1):
        for y in range(base - 58, base - 30):
            k2 = (y - (base - 58)) / 28; w = int(13 * math.sin(k2 * math.pi) ** 0.7)
            for i in range(w):
                x = cx + s * (4 + i); put(x, y, ramp_at(BRONZE, 0.35 + 0.35 * (1 - i / 13) - 0.2 * k2 + (0.1 if (i + y) % 4 == 0 else 0)))
            put(cx + s * (4 + w), y, INK)
    for y in range(base - 52, base - 27):
        k2 = (y - (base - 52)) / 25; hw = int(4 + 4 * k2)
        put(cx - hw - 1, y, INK); put(cx + hw, y, INK)
        for x in range(cx - hw, cx + hw): put(x, y, ramp_at(BRONZE, 0.75 - 0.5 * (x - cx + hw) / (2 * hw) - 0.15 * k2 + (0.12 if (x - cx) % 3 == 0 and k2 > 0.4 else 0)))
    ell_shade(cx - 0.5, base - 56, 4.5, 5, BRONZE)
statue('statL', 230, 254); statue('statR', 314, 254)

# 단 위 의자 2
def chair(k, cx, base, face=0):
    obj(k, base)
    shadow_ell(cx + 3, base - 1, 15, 5, 100)
    rect(cx - 13, base - 62, cx + 12, base - 2, INK)
    rect(cx - 12, base - 61, cx + 11, base - 30, WOOD[2]); rect(cx - 12, base - 61, cx + 11, base - 60, WOOD[4])
    for y in range(base - 57, base - 32):
        for x in range(cx - 9, cx + 9): put(x, y, ramp_at(RED, 0.66 - 0.3 * (x - cx + 9) / 18 - 0.2 * (y - base + 57) / 25))
    for x in (cx - 12, cx + 10): ell(x + 0.5, base - 63, 3, 3, GOLD[4])
    rect(cx - 13, base - 31, cx + 12, base - 16, INK); rect(cx - 12, base - 30, cx + 11, base - 17, RED[3]); rect(cx - 12, base - 30, cx + 11, base - 28, RED[5])
    rect(cx - 14, base - 33, cx - 10, base - 18, WOOD[3]); rect(cx + 9, base - 33, cx + 13, base - 18, WOOD[3]); rect(cx - 14, base - 33, cx - 10, base - 32, GOLD[4]); rect(cx + 9, base - 33, cx + 13, base - 32, GOLD[4])
    rect(cx - 12, base - 16, cx + 11, base - 14, WOOD[1])
    for x in (cx - 11, cx + 8): rect(x, base - 14, x + 2, base - 2, WOOD[2])
chair('chairL', 208, 346); chair('chairR', 336, 346)

# 계단 끝 작은 그리핀 2
def griffin(k, cx, base, s):
    obj(k, base)
    shadow_ell(cx + 2, base - 1, 10, 3, 90)
    rect(cx - 8, base - 8, cx + 7, base - 1, INK); rect(cx - 7, base - 7, cx + 6, base - 2, BRONZE[3]); rect(cx - 7, base - 7, cx + 6, base - 6, BRONZE[5])
    ell_shade(cx, base - 16, 7, 7, BRONZE)
    for i in range(8): rect(cx - s * (3 + i), base - 28 + i, cx - s * (3 + i), base - 16, ramp_at(BRONZE, 0.7 - i * 0.06))
    ell_shade(cx + s * 3, base - 24, 4, 4, BRONZE); put(cx + s * 5, base - 25, INK)
griffin('grifL', 240, 302, 1); griffin('grifR', 304, 302, -1)

# 탁자 2 (왼쪽 = 전략 테이블 · 오른쪽 = 책·꽃병)
def table(k, x0, x1, y0, y1, chairs_left, prop=None, top='map'):
    obj(k, y1 + 2, prop)
    shadow_ell((x0 + x1) / 2 + 4, y1, (x1 - x0) / 2 + 6, 6, 90)
    cx = x0 - 9 if chairs_left else x1 + 9
    for cy in (y0 + 18, y1 - 14):  # 의자 (옆에서 본)
        rect(cx - 7, cy - 12, cx + 6, cy + 10, INK); rect(cx - 6, cy - 6, cx + 5, cy + 4, RED[3]); rect(cx - 6, cy - 6, cx + 5, cy - 5, RED[5])
        bx = cx - 7 if chairs_left else cx + 4
        rect(bx, cy - 12, bx + 3, cy + 6, WOOD[2]); rect(bx, cy - 12, bx + 3, cy - 11, GOLD[4])
        rect(cx - 6, cy + 5, cx + 5, cy + 9, WOOD[1])
    rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, INK)
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            m = min(x - x0, x1 - x, y - y0, y1 - y)
            col = GOLD[3] if m == 1 else WOOD[3] if m < 4 else (WOOD[2] if (y // 6 + x // 9) % 2 else WOOD[3])
            put(x, y, col)
    rect(x0, y1 - 4, x1, y1, WOOD[1]); rect(x0, y1 - 4, x1, y1 - 4, GOLD[3])
    if top == 'map':  # 지도 (양피지 + 길·성 표시)
        a, b, e, f = x0 + 6, y0 + 8, x1 - 6, y1 - 12
        rect(a - 1, b - 1, e + 1, f + 1, PAPER_D); rect(a, b, e, f, PAPER)
        for i in range(0, f - b, 2): put(a + 4 + int(5 * math.sin(i * 0.3)), b + i, (120, 160, 120, 255))
        for i in range(0, e - a, 2): put(a + i, b + (f - b) // 2 + int(3 * math.sin(i * 0.5)), (110, 140, 190, 255))
        for (px_, py_) in ((a + 10, b + 12), (e - 8, f - 14), (a + 14, f - 10)): rect(px_ - 1, py_ - 1, px_ + 1, py_ + 1, RED[3])
        rect(e - 6, b + 4, e - 3, b + 9, (120, 90, 50, 255))
    else:  # 꽃병 + 책
        vx, vy = (x0 + x1) // 2, y0 + 22
        ell_shade(vx, vy, 7, 9, GOLD); rect(vx - 3, vy - 15, vx + 2, vy - 9, GOLD[4]); rect(vx - 4, vy - 16, vx + 3, vy - 15, GOLD[6])
        for (bx, by, bc) in ((x0 + 7, y1 - 26, (60, 70, 130, 255)), (x0 + 9, y1 - 22, (40, 100, 70, 255))):
            rect(bx - 1, by - 1, bx + 18, by + 8, INK); rect(bx, by, bx + 17, by + 7, bc); rect(bx, by, bx + 17, by, (255, 255, 255, 60))
table('tableL', 100, 138, 290, 366, True, 'table', 'map')
table('tableR', W - 139, W - 101, 290, 366, False, None, 'vase')
block((2, 9), (2, 10), (3, 9), (3, 10), (3, 11), (4, 9), (4, 10), (4, 11))
block((14, 9), (14, 10), (13, 9), (13, 10), (13, 11), (12, 9), (12, 10), (12, 11))

# 화분 (야자) · 등불 단지
def palm(k, cx, base):
    obj(k, base)
    shadow_ell(cx + 3, base - 1, 13, 4, 100)
    for y in range(base - 18, base):
        kk = (y - base + 18) / 18; hw = int(8 + 3 * math.sin(kk * math.pi))
        put(cx - hw - 1, y, INK); put(cx + hw, y, INK)
        for x in range(cx - hw, cx + hw): put(x, y, ramp_at(WOOD, 0.75 - 0.6 * (x - cx + hw) / (2 * hw)))
    rect(cx - 10, base - 20, cx + 9, base - 17, INK); rect(cx - 9, base - 19, cx + 8, base - 18, GOLD[4])
    rr = random.Random(cx * 3 + base)
    for a in range(9):
        ang = -math.pi / 2 + (a - 4) * 0.42 + rr.uniform(-0.1, 0.1); ln = rr.randint(18, 24)
        for i in range(ln):
            t = i / ln; x = cx + math.cos(ang) * i * 1.1; y = base - 20 + math.sin(ang) * i * 0.85 + (t * t) * 10
            put(x, y, GREEN[1])
            for s in (-1, 1):
                for j in range(1, int(5 * math.sin(t * math.pi)) + 1): put(x + s * j * math.sin(ang) * 0.9, y - s * j * math.cos(ang) * 0.6 + j * 0.4, ramp_at(GREEN, 0.75 - j * 0.1 - t * 0.25 + (0.1 if s < 0 else 0)))
for i, (cx, b) in enumerate(((48, 222), (W - 48, 222), (48, 380), (W - 48, 380), (48, 798), (W - 48, 798), (48, 1052), (W - 48, 1052))): palm('palm%d' % i, cx, b)
block((1, 6), (15, 6), (1, 11), (15, 11), (1, 24), (15, 24), (1, 32), (15, 32))
URN = []
def urn(k, cx, base):
    obj(k, base)
    shadow_ell(cx + 3, base - 1, 12, 4, 100)
    rect(cx - 7, base - 6, cx + 6, base - 1, INK); rect(cx - 6, base - 5, cx + 5, base - 2, GOLD[2])
    ell_shade(cx, base - 16, 10, 10, GOLD)
    rect(cx - 6, base - 27, cx + 5, base - 24, INK); rect(cx - 5, base - 26, cx + 4, base - 25, GOLD[5])
    rect(cx - 2, base - 34, cx + 1, base - 27, (240, 232, 214, 255)); rect(cx - 2, base - 34, cx - 1, base - 27, (255, 255, 255, 255))
    URN.append([cx, base - 36])
urn('urnL', 48, 254); urn('urnR', W - 48, 254)
block((1, 7), (15, 7))

# 왕좌·석상·의자·그리핀 칸
block((8, 6), (7, 6), (9, 6), (7, 7), (9, 7), (6, 9), (6, 10), (10, 9), (10, 10), (7, 9), (9, 9))

# 아래쪽 큰 기둥 (+ 가로대 · 깃발) · 짧은 기둥
def big_pillar(k, cx, base, flag=0):
    obj(k, base)
    shadow_ell(cx + 10, base - 2, 18, 6, 110)
    r = 9
    cyl(cx, base - 118, base - 14, r, GOLD)
    rect(cx - r - 3, base - 130, cx + r + 2, base - 117, INK); rect(cx - r - 2, base - 129, cx + r + 1, base - 125, GOLD[5]); rect(cx - r - 2, base - 124, cx + r + 1, base - 120, RED[3]); rect(cx - r - 2, base - 119, cx + r + 1, base - 118, GOLD[3])
    rect(cx - r - 1, base - 26, cx + r, base - 20, RED[3]); rect(cx - r - 1, base - 26, cx + r, base - 26, RED[5])
    rect(cx - r - 4, base - 14, cx + r + 3, base, INK); rect(cx - r - 3, base - 13, cx + r + 2, base - 1, GOLD[4]); rect(cx - r - 3, base - 13, cx + r + 2, base - 12, GOLD[6]); rect(cx - r - 3, base - 3, cx + r + 2, base - 1, GOLD[2])
    if flag:  # 가로대 + 깃발 (융단 가장자리 위에 걸림)
        ry = base - 112; fx = cx + flag * 46
        a, b = (cx + r, fx + 4) if flag > 0 else (fx - 4, cx - r)
        rect(a, ry - 1, b, ry + 2, INK); rect(a, ry, b, ry + 1, GOLD[3])
        ell(fx + flag * 6, ry + 0.5, 3, 3, GOLD[5])
        banner(fx, ry + 4, 52, 26)
big_pillar('pilL', 190, 500, 1); big_pillar('pilR', 354, 500, -1)
block((5, 15), (11, 15))
def stub(k, cx, base):
    obj(k, base)
    shadow_ell(cx + 6, base - 2, 14, 4, 90)
    cyl(cx, base - 26, base - 8, 9, GOLD)
    ell_shade(cx - 0.5, base - 27, 10, 4, GOLD)
    rect(cx - 10, base - 18, cx + 9, base - 14, RED[3])
    rect(cx - 12, base - 8, cx + 11, base, INK); rect(cx - 11, base - 7, cx + 10, base - 1, GOLD[4])
stub('stubL', 190, 574); stub('stubR', 354, 574)
block((5, 17), (11, 17))
# 통로 깃발 (통로 입구 위에 걸림)
obj('cban', 640)
for fx in (237, 307):
    rect(fx - 16, 578, fx + 15, 581, INK); rect(fx - 15, 579, fx + 14, 580, GOLD[3])
    banner(fx, 584, 46, 24)

# 현관 홀: 기둥 4 · 아치 머리 · 기사 갑옷 2 · 응접 탁자 2 · 쓰레기통
for i, (cx, b) in enumerate(((190, 926), (354, 926))): big_pillar('hpil%d' % i, cx, b)
block((5, 28), (11, 28))
obj('arch', 772)
for y in range(664, 708):
    for x in range(216, 329):
        dx = abs(x + 0.5 - 272); top = 676 + 28 - math.sqrt(max(0, 48 * 48 - dx * dx)) * 28 / 48 if dx < 48 else 708
        if y < top - 1:
            put(x, y, GOLD[3] if y < 668 else (CREAM if y > top - 7 else GOLD[2] if (x + y) % 9 == 0 else CREAM_D))
        elif y < top + 1: put(x, y, INK)
    put(216, y, INK); put(328, y, INK)
rect(216, 664, 328, 667, GOLD[5]); rect(216, 662, 328, 663, INK)
ell_shade(272, 674, 9, 7, GOLD)  # 아치 머리 문장 받침
ARCH_CREST = [272, 674]
def knight(k, cx, base):
    obj(k, base)
    shadow_ell(cx + 3, base - 1, 13, 4, 110)
    rect(cx - 9, base - 7, cx + 8, base, INK); rect(cx - 8, base - 6, cx + 7, base - 1, WOOD[2]); rect(cx - 8, base - 6, cx + 7, base - 5, GOLD[3])
    for x in (cx - 5, cx + 2): cyl(x + 1.5, base - 22, base - 7, 3, STEEL, spec=False)
    for y in range(base - 42, base - 21):
        kk = (y - base + 42) / 21; hw = int(9 - 3 * kk)
        put(cx - hw - 1, y, INK); put(cx + hw, y, INK)
        for x in range(cx - hw, cx + hw): put(x, y, ramp_at(STEEL, 0.8 - 0.55 * (x - cx + hw) / (2 * hw)))
    rect(cx - 2, base - 40, cx + 1, base - 24, RED[3])
    for s in (-1, 1): ell_shade(cx + s * 10, base - 40, 4, 4, STEEL)
    ell_shade(cx - 0.5, base - 49, 6, 7, STEEL); rect(cx - 4, base - 50, cx + 3, base - 49, INK)
    rect(cx - 1, base - 60, cx, base - 55, RED[4]); rect(cx - 2, base - 58, cx + 1, base - 56, RED[4])
    sx = cx + 13; rect(sx - 1, base - 62, sx, base - 8, STEEL[4]); rect(sx - 4, base - 30, sx + 3, base - 28, GOLD[4])
knight('knL', 208, 1050); knight('knR', 336, 1050)
block((6, 32), (10, 32))
def lounge(k, cx, cy):
    obj(k, cy + 18)
    shadow_ell(cx + 4, cy + 16, 34, 6, 80)
    for sx in (-28, 28):  # 의자
        x = cx + sx; rect(x - 9, cy - 16, x + 8, cy + 14, INK); rect(x - 8, cy - 15, x + 7, cy - 4, WOOD[2]); rect(x - 8, cy - 15, x + 7, cy - 14, GOLD[4])
        for y in range(cy - 12, cy - 4):
            for xx in range(x - 6, x + 6): put(xx, y, ramp_at(RED, 0.6 - 0.2 * (xx - x + 6) / 12))
        rect(x - 8, cy - 4, x + 7, cy + 6, RED[3]); rect(x - 8, cy - 4, x + 7, cy - 3, RED[5]); rect(x - 7, cy + 7, x + 6, cy + 13, WOOD[1])
    ell(cx, cy + 12, 6, 3, WOOD[1]); rect(cx - 2, cy, cx + 1, cy + 12, WOOD[2])
    ell_shade(cx, cy - 2, 16, 9, WOOD); ell(cx, cy - 4, 12, 6, WOOD[3]); ell(cx - 3, cy - 6, 5, 2, WOOD[4])
    ell_shade(cx + 2, cy - 9, 3, 4, GOLD); rect(cx + 1, cy - 16, cx + 2, cy - 12, (240, 232, 214, 255))
    return [cx + 2, cy - 17]
TCANDLE = [lounge('lgL', 104, 912), lounge('lgR', W - 104, 912)]
block((2, 28), (3, 28), (4, 28), (12, 28), (13, 28), (14, 28))
obj('bin', 1018, 'bin')
cx, b = W - 72, 1018
shadow_ell(cx + 3, b - 1, 12, 4, 100)
for y in range(b - 24, b):
    kk = (y - b + 24) / 24; hw = int(9 - 2 * kk)
    put(cx - hw - 1, y, INK); put(cx + hw, y, INK)
    for x in range(cx - hw, cx + hw): put(x, y, ramp_at(BRONZE, 0.75 - 0.55 * (x - cx + hw) / (2 * hw) + (0.15 if (y - b) % 6 == 0 else 0)))
ell(cx - 0.5, b - 25, 10, 3, INK); ell(cx - 0.5, b - 25, 9, 2, BRONZE[1]); rect(cx - 10, b - 27, cx + 9, b - 26, BRONZE[5])
block((14, 31))

# ───────────── 내보내기
parts, ims, yacc = [], [], 0
for k, im in L.items():
    bb = im.getbbox()
    if not bb: continue
    c = im.crop(bb); ims.append(c)
    parts.append({'k': k, 'sy': yacc, 'w': c.width, 'h': c.height, 'dx': bb[0], 'dy': bb[1], 'base': BASE.get(k), 'prop': PROP.get(k)})
    yacc += c.height + 1
atlas = Image.new('RGBA', (max(i.width for i in ims), yacc), (0, 0, 0, 0))
for p, c in zip(parts, ims): atlas.alpha_composite(c, (0, p['sy']))
atlas.save(OUT + '/palace_in.png')
grid = ''.join(''.join('D' if v >= 10 else str(v) for v in r) for r in rows)
meta = {'w': CW, 'h': CH, 'sc': 1, 'parts': parts, 'grid': grid, 'enter': [8, 32], 'split': [21.25, 21.9],
        'flames': [[x, y, 1.0] for (x, y) in CHAND] + [[x, y, 1.3] for (x, y) in URN] + [[x, y, 1.0] for (x, y) in TCANDLE]
                  + [[cx + dx, cy - 7, 1.1] for (cx, cy) in ((192, 126), (352, 126), (200, 712), (344, 712)) for dx in (-8, 0, 8)]
                  + [[cx, cy - 11, 1.2] for (cx, cy) in ((40, 296), (W - 41, 296), (40, 900), (W - 41, 900))],
        'lights': [[272, 100, 'chand'], [192, 116, 'torch'], [352, 116, 'torch'], [48, 226, 'torch'], [W - 48, 226, 'torch'], [40, 284, 'torch'], [W - 41, 284, 'torch'],
                   [200, 702, 'torch'], [344, 702, 'torch'], [40, 888, 'torch'], [W - 41, 888, 'torch'], [TCANDLE[0][0], TCANDLE[0][1], 'candle'], [TCANDLE[1][0], TCANDLE[1][1], 'candle']],
        'crests': CRESTS, 'flags': [[176, 690], [368, 690]], 'archCrest': ARCH_CREST}
json.dump(meta, open(OUT + '/palace_in_meta.json', 'w'))
full = Image.new('RGBA', (W, H), (16, 12, 18, 255)); full.alpha_composite(L['floor'])
for k in sorted([k for k in L if k != 'floor' and L[k].getbbox()], key=lambda k: BASE[k]): full.alpha_composite(L[k])
full.save(OUT + '/preview_in.png')
ov = full.copy(); op = ov.load()
for gy in range(CH):
    for gx in range(CW):
        v = rows[gy][gx]; col = (255, 40, 40, 80) if v == 1 else (60, 200, 255, 140) if v >= 10 else (60, 255, 90, 40)
        for y in range(gy * T, gy * T + T):
            for x in range(gx * T, gx * T + T):
                b = op[x, y]; a = col[3] / 255; op[x, y] = (int(b[0] * (1 - a) + col[0] * a), int(b[1] * (1 - a) + col[1] * a), int(b[2] * (1 - a) + col[2] * a), 255)
ov.save(OUT + '/preview_in_grid.png')
print(len(parts), 'parts', atlas.size)
