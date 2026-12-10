# 왕궁 Lv1·2·3 (20·24·28칸, 16px 그림 → 게임에서 2배)
# 12/10 밤 다시: 사용자 "너무 네모네모해서 짜침 · 픽셀 그림은 최대한 안 네모하게 만들어서 이쁜 것"
#  → 벽돌 격자 없앰(매끈한 돌 + 드문 돌줄) · 둥근 것은 띠·지붕 줄까지 곡선(원통·원뿔 명암) · 검은 테 대신 물체마다 짙은 테 하나
#  → 안뜰 = 풀밭 + 둥근 자갈길 + 분수 + 둥근 꽃밭 + 나무 · 반원 계단 · 담쟁이
# 배치만 사용자 설계도(둥근 망루 · 가운데 높은 본관 · 큰 계단)에서 참고, 그림은 전부 새로 그림.
# 실행: python3 compose_palace_lv.py <레벨 1~3> <출력 폴더>  →  palace<lv>.png · palace<lv>_meta.json · preview<lv>.png
import sys, json, math, random
from PIL import Image, ImageFilter, ImageChops

LVL = int(sys.argv[1]); OUT = sys.argv[2]
CFG = {1: dict(F=20, KW=8, KB=7, OYT=12, KH=60, DON=50, TR=17, KT=12),
       2: dict(F=24, KW=10, KB=8, OYT=14, KH=72, DON=64, TR=19, KT=13),
       3: dict(F=28, KW=12, KB=9, OYT=16, KH=86, DON=78, TR=21, KT=15)}[LVL]
T = 16; F = CFG['F']; KW = CFG['KW']; KB = CFG['KB']; OYT = CFG['OYT']
W, H = F * T, (F + OYT) * T; OY = OYT * T
def X(tx): return int(round(tx * T))
def Y(ty): return int(round(ty * T + OY))
CX = F // 2
K = 0.42  # 위에서 비스듬히 본 동그라미의 납작함 (세로/가로)

def C(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
# 색 줄 (어두움 → 밝음)
STONE = [C('383a4c'), C('4e5164'), C('666a7e'), C('7f8397'), C('999daf'), C('b3b6c4'), C('cbcdd7'), C('e0e2e8')]
ROOF = [C('1e2a56'), C('2b3c76'), C('3a5294'), C('4d6ab0'), C('6585c8'), C('85a3dc'), C('aac2ec')]
GRASS = [C('2c4a36'), C('385c40'), C('466e48'), C('568250'), C('68955a'), C('7ea866')]
PATH = [C('6e6658'), C('8a8170'), C('a59c88'), C('bdb49f'), C('d2cab5'), C('e4ddca')]
WATER = [C('24527e'), C('2f6c9c'), C('4288b8'), C('62a8d0'), C('94cce6'), C('d4f0f8')]
GLASS = [C('183c52'), C('225e70'), C('348a94'), C('5cb8b8'), C('9ee0d6'), C('d8faf0')]
GOLD = [C('7c5426'), C('b07e3a'), C('dcac5a'), C('f4d488'), C('fff2c4')]
WOOD = [C('3a2426'), C('583634'), C('764a40'), C('94604c')]
LEAF = [C('1c3a2c'), C('264c34'), C('325e3c'), C('427446'), C('568a50'), C('70a05c'), C('92b86e')]
SOIL = [C('3e2e2a'), C('54403a')]
FLOW = [C('e0566a'), C('f2eee4'), C('f4c85a'), C('a88ae0'), C('f08aa8')]
OUTL = C('2a2b3e'); INK = C('1c1c2a')
rnd = random.Random(20261210 + LVL)
def hsh(*a):
    v = 2166136261
    for t in a: v = ((v ^ (int(t) & 0xffffffff)) * 16777619) & 0xffffffff
    return v
def cl(v, a=0.0, b=0.999): return a if v < a else b if v > b else v
def ri(R, v): return int(cl(v) * len(R))
def rc(R, i): return R[max(0, min(len(R) - 1, i))]
def light_cyl(n):  # 원통 표면: n = -1(왼쪽 끝) ~ 1(오른쪽 끝) · 빛은 왼쪽 위 앞
    n = max(-1.0, min(1.0, n)); z = math.sqrt(max(0.0, 1 - n * n))
    return 0.16 + 0.8 * max(0.0, (-0.55 * n + 0.78 * z)) / 0.955

# ───────── 그림판: 물체 하나씩 따로 그리고 → 짙은 테 → 층에 붙임
class Cv:
    def __init__(s): s.im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); s.p = s.im.load()
    def put(s, x, y, c):
        x = int(x); y = int(y)
        if 0 <= x < W and 0 <= y < H: s.p[x, y] = c
    def get(s, x, y):
        x = int(x); y = int(y)
        return s.p[x, y] if 0 <= x < W and 0 <= y < H else (0, 0, 0, 0)
    def tint(s, x, y, c, a):  # 이미 칠한 곳만 섞기
        x = int(x); y = int(y)
        if not (0 <= x < W and 0 <= y < H): return
        b = s.p[x, y]
        if b[3] == 0: return
        s.p[x, y] = (int(b[0] + (c[0] - b[0]) * a), int(b[1] + (c[1] - b[1]) * a), int(b[2] + (c[2] - b[2]) * a), b[3])
LAYERS = {}
def layer(k):
    if k not in LAYERS: LAYERS[k] = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    return LAYERS[k]
def commit(cv, k, col=OUTL, edge=True):
    if edge:
        m = cv.im.getchannel('A').point(lambda v: 255 if v > 0 else 0)
        ring = ImageChops.subtract(m.filter(ImageFilter.MaxFilter(3)), m)
        cv.im.paste(Image.new('RGBA', (W, H), col), (0, 0), ring)
    layer(k).alpha_composite(cv.im)

# ───────── 모양 도구
def ell_dy(r, ry, dx):
    n = dx / (r + 0.5); return ry * math.sqrt(max(0.0, 1 - n * n))

def cyl(cv, cx, base, r, h, R=STONE, dv=0.0, course=8, tex=True, ao=6, lip=True):
    """원통 몸통: 아래·위 테두리와 돌줄이 모두 곡선 (가운데가 아래로 휨)"""
    ry = r * K
    for dx in range(-r, r + 1):
        n = dx / (r + 0.5); e = ell_dy(r, ry, dx)
        yb = int(round(base - ry + e)); yt = yb - h
        ang = math.asin(max(-1, min(1, n))) * r
        for y in range(yt, yb + 1):
            u = yb - y; v = light_cyl(n) + dv
            if u < ao: v -= 0.045 * (ao - u)
            if lip and u >= h - 1: v += 0.08
            i = ri(R, v)
            if tex and 2 < u < h - 3 and u % course == course - 1:
                row = u // course
                if hsh(row, int((ang + 50) / 9 + (row % 2) * 0.5), LVL) % 4: i -= 1
            cv.put(cx + dx, y, rc(R, i))
    return ry

def cap(cv, cx, yc, r, R=STONE, dv=0.0):
    """평평한 동그란 윗면"""
    ry = r * K
    for y in range(int(yc - ry) - 1, int(yc + ry) + 2):
        for x in range(cx - r - 1, cx + r + 2):
            dx, dy = (x + 0.5 - cx) / (r + 0.5), (y + 0.5 - yc) / (ry + 0.5)
            if dx * dx + dy * dy <= 1: cv.put(x, y, rc(R, ri(R, 0.74 - 0.18 * dx - 0.1 * dy + dv)))

def cone(cv, cx, eave, Rr, h, P=ROOF, flare=1.32, row_h=4.6, finial=True):
    """원뿔 지붕: 아래가 살짝 퍼지는 곡선 · 기와 줄도 곡선 · 비늘 무늬. 반환 = 꼭대기 (x, y)"""
    ry = Rr * K; steps = int(h * 5)
    for i in range(steps + 1):
        t = i / steps; rr = Rr * (t ** flare); yc = eave - h * (1 - t)
        if rr < 0.6: cv.put(cx, round(yc), P[3]); continue
        row = t * h / row_h; fr = row - int(row)
        for dx in range(-int(rr), int(rr) + 1):
            n = dx / (rr + 0.5); y = yc + rr * K * math.sqrt(max(0.0, 1 - n * n))
            idx = ri(P, light_cyl(n))
            if fr > 0.8: idx -= 1                                  # 줄 아래 그늘 (곡선)
            ang = math.asin(max(-1, min(1, n))) * rr
            if fr > 0.35 and ((ang / 4.0 + (int(row) % 2) * 0.5) % 1) < 0.14: idx -= 1   # 비늘 틈
            if fr < 0.18 and t > 0.12: idx += 1                     # 비늘 끝 반짝
            cv.put(cx + dx, round(y), rc(P, idx))
    for dx in range(-Rr, Rr + 1):  # 처마 밑 그늘
        y = eave + ell_dy(Rr, ry, dx); cv.put(cx + dx, round(y) + 1, P[0])
    ap = (cx, round(eave - h))
    if finial:
        cv.put(cx, ap[1] - 1, GOLD[1])
        for yy in range(ap[1] - 7, ap[1] - 1): cv.put(cx, yy, GOLD[1] if yy > ap[1] - 4 else GOLD[2])
        for (dx, dy, c) in ((-1, -4, GOLD[2]), (0, -4, GOLD[4]), (1, -4, GOLD[1]), (-1, -3, GOLD[1]), (0, -3, GOLD[3]), (1, -3, GOLD[0]), (0, -5, GOLD[3]), (0, -2, GOLD[2])): cv.put(cx + dx, ap[1] + dy, c)
    return (ap[0], ap[1] - 7)

def arch_win(cv, cx, ytop, w, h, frame=True, bars=True):
    """반원 아치 창 (청록 유리 · 밝은 돌 테 · 안쪽 깊이 그늘)"""
    hw = w / 2.0
    for y in range(ytop - 1, ytop + h + 1):
        for x in range(int(cx - hw - 2), int(cx + hw + 2)):
            dx = x + 0.5 - cx; dy = y + 0.5 - (ytop + hw)
            ins = abs(dx) <= hw and (dy >= 0 or dx * dx + dy * dy <= hw * hw) and y < ytop + h
            fr = abs(dx) <= hw + 1.2 and (dy >= 0 or dx * dx + dy * dy <= (hw + 1.2) ** 2) and y <= ytop + h
            if ins:
                u = (y - ytop) / h; v = 0.86 - 0.62 * u
                if dx < -hw + 1.6 or (dy < 0 and dx * dx + dy * dy > (hw - 1.4) ** 2 and dx < 0): v = 0.12  # 왼쪽·위 안쪽 그늘
                elif dx > hw - 1.2: v -= 0.18
                c = rc(GLASS, ri(GLASS, v))
                if bars and w >= 6 and (abs(dx) < 0.6 or (y - ytop) == int(h * 0.55)): c = STONE[2]
                cv.put(x, y, c)
            elif fr and frame: cv.put(x, y, STONE[6] if dx < 0 else STONE[5])
    for x in range(int(cx - hw - 2), int(cx + hw + 2)): cv.put(x, ytop + h + 1, STONE[7]); cv.put(x, ytop + h + 2, STONE[3])

def plane(cv, x0, y0, x1, y1, v0=0.7, R=STONE, course=9, seed=0, ao=7):
    """평평한 벽 앞면: 매끈한 돌 + 드문 돌줄 + 아래 그늘 (빛 왼쪽 위)"""
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            u, w2 = (y - y0) / max(1, y1 - y0), (x - x0) / max(1, x1 - x0)
            v = v0 - 0.1 * w2 - 0.06 * u
            if y1 - y < ao: v -= 0.05 * (ao - (y1 - y))
            i = ri(R, v)
            if (y - y0) % course == course - 1 and y1 - y > 3:
                rw = (y - y0) // course
                if hsh(rw, (x - x0 + (rw % 2) * 7) // 14, seed) % 3: i -= 1
            elif (y - y0) % course < course - 1 and (x - x0 + ((y - y0) // course % 2) * 7) % 14 == 0 and hsh(x, (y - y0) // course, seed) % 3 == 0 and y1 - y > 3: i -= 1
            cv.put(x, y, rc(R, i))

def blob_lumps(cv, lumps, P=LEAF, gx=0, gy=0, gr=20, dk=0.0):
    """잎 덩어리: 동그라미 여러 개를 뒤→앞 순서로, 각자 왼쪽 위가 밝게 (+ 전체 오른쪽 아래 어둡게)"""
    for (lx, ly, lr) in sorted(lumps, key=lambda q: q[1]):
        for y in range(int(ly - lr) - 1, int(ly + lr) + 2):
            for x in range(int(lx - lr) - 1, int(lx + lr) + 2):
                dx, dy = (x + 0.5 - lx) / lr, (y + 0.5 - ly) / lr
                d = dx * dx + dy * dy
                if d > 1: continue
                z = math.sqrt(1 - d); v = 0.15 + 0.85 * max(0, -0.5 * dx - 0.55 * dy + 0.67 * z)
                v -= 0.22 * max(0, ((x - gx) + (y - gy)) / (gr * 2.2)) + dk
                cv.put(x, y, rc(P, ri(P, v)))

def ivy(cv, x, ytop, w, hang, seed):
    r2 = random.Random(seed); lumps = []
    for k in range(max(3, w // 2)):
        lumps.append((x + r2.uniform(0, w), ytop + r2.uniform(-1, 4), r2.uniform(2.6, 4.2)))
    for k in range(max(1, w // 8)):
        sx = x + r2.uniform(3, w - 3); L = r2.uniform(hang * 0.5, hang); wd = r2.uniform(3.2, 4.4)
        for j in range(int(L / 2.5)): lumps.append((sx + r2.uniform(-2, 2), ytop + 4 + j * 2.5, wd * (1 - j * 2.5 / (L + 4)) + 1))
    blob_lumps(cv, lumps, gx=x, gy=ytop, gr=max(6, w))

def shadow(cv_layer_im, pts_fn, a=0.32, col=(22, 20, 40)):
    """바닥 그림자 (이미 칠한 곳만 어둡게)"""
    p = cv_layer_im.load()
    for (x, y, k) in pts_fn():
        if 0 <= x < W and 0 <= y < H:
            b = p[x, y]
            if b[3]: aa = a * k; p[x, y] = (int(b[0] + (col[0] - b[0]) * aa), int(b[1] + (col[1] - b[1]) * aa), int(b[2] + (col[2] - b[2]) * aa), b[3])

FLAGS, GLOW, TORCH, BRAZ = [], [], [], []
def rel(x, y): return [int(x), int(y - OY)]

def tower(k, cx, base, r, body_h, roof_h, wins=1, flag=False, glow=False, dv=0.0):
    """둥근 망루 = 원통 몸통 + 아치 창 + 내민 띠(받침 곡선) + 원뿔 지붕"""
    cv = Cv(); top = base - body_h
    cyl(cv, cx, base, r, body_h, dv=dv)
    if wins: arch_win(cv, cx - 1, top + 12, 5, 11, bars=False)
    if wins > 1 and body_h > 52: arch_win(cv, cx - 1, top + 34, 5, 9, bars=False)
    # 내민 띠: 받침 (작은 아치들이 곡선 따라)
    rb = r + 3; ryb = rb * K; bb = top + 1
    cyl(cv, cx, bb, rb, 6, dv=0.08, tex=False, ao=2)
    for j in range(-6, 7):
        th = j * (math.pi / 2) / 6.5; dx = int(round(math.sin(th) * rb))
        yy = bb + int(round(ell_dy(rb, ryb, dx)))
        for q in range(2): cv.put(cx + dx, yy + 1 + q, STONE[1])
    for dx in range(-rb, rb + 1): cv.put(cx + dx, round(bb - 6 + ell_dy(rb, ryb, dx)) , STONE[7])
    ap = cone(cv, cx, bb - 6, rb + 2, roof_h)
    if flag: FLAGS.append(rel(*ap) + [k])
    if glow: GLOW.append(rel(cx, top + 18) + [52, k])
    commit(cv, k)
    return ap

def round_stairs(cv, cx, top, r0, n, dr=6, dry=4, R=STONE):
    """반원 계단 (아래로 갈수록 넓게)"""
    for j in range(n - 1, -1, -1):
        rx, ry = r0 + j * dr, 4 + j * dry
        for y in range(top, top + ry + 3):
            for x in range(cx - rx - 1, cx + rx + 2):
                dx, dy = (x + 0.5 - cx) / (rx + 0.5), (y + 0.5 - top) / (ry + 0.5)
                if dx * dx + dy * dy <= 1:
                    edge = dx * dx + ((y + 2.5 - top) / (ry + 0.5)) ** 2 > 1
                    v = (0.42 if edge else 0.78 - 0.1 * dx) - j * 0.03
                    cv.put(x, y, rc(R, ri(R, v)))

# ───────── 값 노이즈 (풀밭 얼룩)
def vnoise(sc, seed):
    gw, gh = W // sc + 3, H // sc + 3; r2 = random.Random(seed)
    g = [[r2.random() for _ in range(gw)] for _ in range(gh)]
    def f(x, y):
        fx, fy = (x / sc) % (gw - 2), (y / sc) % (gh - 2); ix, iy = int(fx), int(fy); tx, ty = fx - ix, fy - iy
        tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
        a = g[iy][ix] + (g[iy][ix + 1] - g[iy][ix]) * tx; b = g[iy + 1][ix] + (g[iy + 1][ix + 1] - g[iy + 1][ix]) * tx
        return a + (b - a) * ty
    return f
N1, N2 = vnoise(14, 11 + LVL), vnoise(5, 29 + LVL)

# ═════════════════ 바닥 (사람 밑)
fl = Cv()
c_x0, c_x1, c_y0, c_y1 = X(2), X(F - 2) - 1, Y(5) - 4, Y(F - 5) - 1
for y in range(c_y0, c_y1 + 1):
    for x in range(c_x0, c_x1 + 1):
        v = 0.25 + 0.5 * N1(x, y) + 0.25 * N2(x, y)
        fl.put(x, y, rc(GRASS, ri(GRASS, v * 0.95 + 0.05)))
# 풀 포기 · 작은 꽃
for k in range((c_x1 - c_x0) * (c_y1 - c_y0) // 90):
    x, y = rnd.randint(c_x0 + 2, c_x1 - 2), rnd.randint(c_y0 + 3, c_y1 - 2)
    if rnd.random() < 0.82: fl.put(x, y, GRASS[5]); fl.put(x - 1, y + 1, GRASS[4]); fl.put(x + 1, y + 1, GRASS[4]); fl.put(x, y + 1, GRASS[2])
    else: c = FLOW[rnd.randrange(len(FLOW))]; fl.put(x, y, c); fl.put(x, y + 1, GRASS[1])

# 자갈길: 정문 → 가운데 둥근 마당(분수) → 본관 계단 (가장자리는 물결)
PCX = X(CX); FY = (KB + 2 + F - 6) / 2.0 + 0.5            # 분수 가운데 (칸)
FCY = Y(FY); PR = int((3.1 + LVL * 0.5) * T)                # 마당 반지름 (px)
PRY = PR * 0.62
pw = 1.75 * T
def in_band(x, y):
    wob = 2.2 * (N2(x * 1.3, y * 1.7) - 0.5)
    return Y(KB) - 2 <= y <= Y(F - 5) + 2 and abs(x + 0.5 - PCX) <= pw + wob + (3 if y > Y(F - 7) else 0) * (y - Y(F - 7)) / (2 * T)
def plaza_d(x, y):
    dx, dy = (x + 0.5 - PCX) / PR, (y + 0.5 - FCY) / PRY
    return math.sqrt(dx * dx + dy * dy)
def on_path(x, y): return in_band(x, y) or plaza_d(x, y) <= 1
# 자갈 (보로노이: 둥근 돌)
SP = 7; seeds = {}
def seed_at(i, j):
    if (i, j) not in seeds: r2 = random.Random(hsh(i, j, 5)); seeds[(i, j)] = (i * SP + r2.uniform(0.5, SP - 0.5), j * SP * 0.8 + r2.uniform(0.5, SP * 0.8 - 0.5), r2.random())
    return seeds[(i, j)]
PM = {}
for y in range(c_y0, c_y1 + 1):
    for x in range(c_x0, c_x1 + 1):
        if not on_path(x, y): continue
        i, j = int(x // SP), int(y // (SP * 0.8)); best = None
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                sx, sy, sv = seed_at(i + a, j + b); d = (x - sx) ** 2 + ((y - sy) * 1.25) ** 2
                if best is None or d < best[0]: best = (d, sx, sy, sv, d)
        d1 = best[0]; sec = None
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                sx, sy, sv = seed_at(i + a, j + b); d = (x - sx) ** 2 + ((y - sy) * 1.25) ** 2
                if d > d1 and (sec is None or d < sec): sec = d
        gap = math.sqrt(sec) - math.sqrt(d1) if sec is not None else 9
        v = 0.42 + 0.34 * best[3]
        if gap < 1.1: v = 0.12
        elif x - best[1] < -1 and y - best[2] < -1 and d1 < 9: v += 0.14     # 돌 왼쪽 위 반짝
        elif x - best[1] > 1 and y - best[2] > 0.5: v -= 0.08
        pd = plaza_d(x, y)
        if 0.86 < pd <= 1.0 and not (in_band(x, y) and abs(x + 0.5 - PCX) < pw - 3):   # 마당 둘레 돌 테 (둥글게)
            a = math.atan2((y + 0.5 - FCY) / PRY, (x + 0.5 - PCX) / PR); seg = int((a + math.pi) / (math.tau / 44))
            v = (0.86 if pd < 0.93 else 0.62) - (0.12 if seg % 2 else 0) - 0.18 * max(0, math.sin(a)) * (pd > 0.93)
            if abs(((a + math.pi) / (math.tau / 44)) % 1) < 0.08: v = 0.2
        PM[(x, y)] = 1; fl.put(x, y, rc(PATH, ri(PATH, v)))
for (x, y) in list(PM):  # 길 가장자리: 짙은 테 + 풀이 살짝 덮음
    if any((x + a, y + b) not in PM for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))):
        fl.put(x, y, PATH[0] if hsh(x, y) % 5 else GRASS[3])

# 반원 계단 (본관 앞)
round_stairs(fl, PCX, Y(KB) - 2, KW * T // 2 - 18, 3, dr=7, dry=4)
# 정문 통로 (어두운 판석) + 바깥 반원 계단
for y in range(Y(F - 5), Y(F - 1) + 2):
    for x in range(X(CX - 1) - 3, X(CX + 1) + 3):
        fl.put(x, y, rc(PATH, 1 if (x // 8 + y // 6) % 3 else 0))
round_stairs(fl, PCX, Y(F - 1) - 1, 2 * T - 4, 3, dr=5, dry=3)

# 둥근 꽃밭 (막힘)
BEDS = []
if LVL == 1: BEDS = [(3, KB + 2, 3, 3), (F - 6, KB + 2, 3, 3)]
else: BEDS = [(3, KB + 2, 3, 3), (F - 6, KB + 2, 3, 3), (3, F - (13 if LVL >= 3 else 10), 3, 3), (F - 6, F - (13 if LVL >= 3 else 10), 3, 3)]
def bed(tx0, ty0, tw, th):
    cx, cy = X(tx0 + tw / 2), Y(ty0 + th / 2) + 2; rx, ry = tw * T // 2 - 2, int(th * T * 0.36)
    cv = fl
    for y in range(cy - ry - 4, cy + ry + 4):   # 낮은 돌 테 (앞쪽 두께)
        for x in range(cx - rx - 1, cx + rx + 2):
            dx, dy = (x + 0.5 - cx) / (rx + 0.5), (y + 0.5 - cy) / (ry + 0.5)
            d = dx * dx + dy * dy; d2 = dx * dx + ((y - 3.5 - cy) / (ry + 0.5)) ** 2
            if d <= 1: cv.put(x, y, rc(STONE, ri(STONE, 0.78 - 0.2 * dx)))
            elif d2 <= 1 and y > cy: cv.put(x, y, rc(STONE, ri(STONE, 0.42 - 0.12 * dx)))
    irx, iry = rx - 3, ry - 2
    for y in range(cy - iry - 1, cy + iry + 1):
        for x in range(cx - irx - 1, cx + irx + 1):
            dx, dy = (x + 0.5 - cx) / (irx + 0.5), (y + 0.5 - cy) / (iry + 0.5)
            if dx * dx + dy * dy <= 1: cv.put(x, y, SOIL[(x + y) % 2 if dy < -0.6 else 0])
    r2 = random.Random(hsh(tx0, ty0)); lumps = []
    for k in range(int(irx * iry / 9)):
        a, d = r2.uniform(0, math.tau), math.sqrt(r2.random()) * 0.85
        lumps.append((cx + math.cos(a) * irx * d, cy + math.sin(a) * iry * d - 2, r2.uniform(2.6, 3.6)))
    blob_lumps(cv, lumps, gx=cx - irx, gy=cy - iry, gr=irx)
    for (lx, ly, lr) in lumps:
        if r2.random() < 0.85:
            c = FLOW[r2.randrange(len(FLOW))]; x, y = int(lx - 1), int(ly - 1)
            cv.put(x, y, c); cv.put(x + 1, y, c); cv.put(x, y - 1, c); cv.put(x + 1, y + 1, (c[0] * 2 // 3, c[1] * 2 // 3, c[2] * 2 // 3, 255))
for b in BEDS: bed(*b)
layer('floor').alpha_composite(fl.im)

# ═════════════════ 분수 (따로 층: 기준 = 분수 아래 줄)
FT = (int(FY) - 1, int(FY))  # 막힘 칸 줄 2개
fv = Cv()
fr_ = int((1.05 + 0.18 * LVL) * T)
for y in range(FCY - 2, FCY + int(fr_ * K) + 10):  # 바닥 그림자
    pass
cyl(fv, PCX, FCY + int(fr_ * K), fr_, 8, dv=0.05, course=99, ao=3)
cap(fv, PCX, FCY - 8, fr_, dv=0.08)
wr = fr_ - 4
for y in range(int(FCY - 8 - wr * K) - 1, int(FCY - 8 + wr * K) + 2):  # 물
    for x in range(PCX - wr - 1, PCX + wr + 2):
        dx, dy = (x + 0.5 - PCX) / (wr + 0.5), (y + 0.5 - (FCY - 8)) / (wr * K + 0.5)
        d = dx * dx + dy * dy
        if d <= 1:
            v = 0.3 + 0.35 * (dy + 1) / 2 + (0.3 if abs(math.sqrt(d) - 0.62) < 0.07 and dy > -0.2 else 0) + (0.18 if abs(math.sqrt(d) - 0.35) < 0.06 else 0)
            fv.put(x, y, rc(WATER, ri(WATER, v)))
# 가운데 기둥 + 접시 (Lv2부터 2단)
cyl(fv, PCX, FCY - 9, 4, 13 + LVL * 2, course=99, ao=2)
bw = 9 + LVL; by = FCY - 9 - 13 - LVL * 2
cyl(fv, PCX, by + 3, bw, 4, dv=0.06, course=99, ao=1)
cap(fv, PCX, by - 1, bw - 1, R=WATER, dv=-0.05)
top_y = by - 2
if LVL >= 2:
    cyl(fv, PCX, by - 2, 3, 9, course=99, ao=1); by2 = by - 11
    cyl(fv, PCX, by2 + 2, 6, 3, dv=0.06, course=99, ao=1); cap(fv, PCX, by2 - 1, 5, R=WATER, dv=-0.05); top_y = by2 - 2
for yy in range(top_y - 6, top_y + 1): fv.put(PCX, yy, WATER[5] if yy % 3 else WATER[4])
fv.put(PCX - 1, top_y - 5, WATER[4]); fv.put(PCX + 1, top_y - 5, WATER[4])
for s in (-1, 1):  # 떨어지는 물줄기
    for j in range(10):
        x = PCX + s * (bw - 1 + j // 4); y = by + j
        fv.put(x, y, WATER[5] if j % 3 else WATER[4])
commit(fv, 'fount')
GLOW.append(rel(PCX, FCY - 14) + [40, 'fount'])

# ═════════════════ 나무 (따로 층: 기준 = 줄기 밑 줄)
TREES = []
if LVL >= 1: TREES += [(3, KB - 1), (F - 4, KB - 1)]
if LVL >= 3: TREES += [(3, F - 7), (F - 4, F - 7)]
def tree(tx, ty, key):
    cv = Cv(); cx, by = X(tx) + 8, Y(ty) + 14; rr = 15 + LVL * 2
    for y in range(by - 10, by + 1):  # 줄기
        for x in range(cx - 3, cx + 3): cv.put(x, y, rc(WOOD, 1 + (x < cx - 1) - (x > cx + 1)))
    r2 = random.Random(hsh(tx, ty, 3)); ccy = by - 10 - rr * 0.8; lumps = [(cx, ccy, rr * 0.82)]
    for k in range(9):
        a = -math.pi / 2 + (k - 4) * 0.42 + r2.uniform(-0.1, 0.1)
        lumps.append((cx + math.cos(a) * rr * 0.62, ccy + math.sin(a) * rr * 0.5 + r2.uniform(-1, 2), rr * r2.uniform(0.42, 0.55)))
    for k in range(4): lumps.append((cx + r2.uniform(-rr * 0.55, rr * 0.55), ccy + rr * r2.uniform(0.2, 0.5), rr * r2.uniform(0.38, 0.48)))
    blob_lumps(cv, lumps, gx=cx - rr, gy=ccy - rr, gr=rr)
    commit(cv, key)
    # 바닥 그림자 (오른쪽 아래로)
    shadow(layer('floor'), lambda: [(x, y, 1.0 if ((x - cx - 6) / (rr + 2)) ** 2 + ((y - by - 1) / (rr * 0.38)) ** 2 < 0.6 else 0.55)
                                     for y in range(by - int(rr * 0.4), by + int(rr * 0.4) + 2) for x in range(cx - rr, cx + rr + 14)
                                     if ((x - cx - 6) / (rr + 2)) ** 2 + ((y - by - 1) / (rr * 0.38)) ** 2 <= 1], a=0.42)
TREE_PARTS = []
for i, (tx, ty) in enumerate(TREES):
    key = 'tree%d' % i; tree(tx, ty, key); TREE_PARTS.append((key, ty, tx))

def wall_side(k, x0, x1, y0, y1, west, seed):
    cv = Cv(); wv = 0.0
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            u = (x - x0) / max(1, x1 - x0)
            out = u < 0.28 if west else u > 0.72          # 바깥 난간 (높음)
            if out: v = 0.86 - 0.3 * abs(u - (0.14 if west else 0.86)) * 3
            else: v = 0.6 - 0.12 * u + (0.0 if west else 0.08)   # 윗길 (낮음)
            if not out and abs(u - (0.28 if west else 0.72)) < 0.08: v = 0.3   # 난간 그늘
            if (y - y0) % 12 == 11 and hsh(y // 12, seed) % 3: v -= 0.12
            cv.put(x, y, rc(STONE, ri(STONE, v)))
    ex = x1 - 2 if west else x0 + 2                        # 안쪽 낮은 톱니 (둥근 덩이)
    for y in range(y0 + 6, y1 - 4, 10):
        for yy in range(y - 3, y + 3):
            for xx in range(ex - 2, ex + 3):
                if (xx - ex) ** 2 + ((yy - y) * 0.8) ** 2 <= 6: cv.put(xx, yy, rc(STONE, ri(STONE, 0.84 - 0.08 * (xx - ex) - 0.08 * (yy - y))))
    r2 = random.Random(seed)
    for k2 in range(2 + LVL):
        yy = r2.randint(y0 + 20, y1 - 30); xs = x0 if west else x1 - 6
        ivy(cv, xs - (3 if west else -3), yy, 10, 8, seed + k2)
    commit(cv, k)

# ═════════════════ 뒤 (북벽 + 뒤 모서리 망루 + Lv2부터 본관 옆 망루)  기준 = 5
def wall_front(k, x0, x1, base, face_h, walk_h, seed, ivys=2, merl=True):
    cv = Cv(); fy0 = base - face_h; ty0 = fy0 - walk_h
    # 윗길 (위에서 봄)
    for y in range(ty0, fy0):
        for x in range(x0, x1 + 1): cv.put(x, y, rc(STONE, ri(STONE, 0.76 - 0.08 * (x - x0) / max(1, x1 - x0) - (0.12 if y < ty0 + 2 else 0))))
    # 뒤 톱니 (둥근 머리)
    for x in range(x0 + 3, x1 - 3, 9):
        for yy in range(ty0 - 4, ty0 + 1):
            for xx in range(x, x + 5):
                if yy == ty0 - 4 and xx in (x, x + 4): continue
                cv.put(xx, yy, rc(STONE, ri(STONE, 0.6 - (0.1 if xx > x + 2 else 0))))
    plane(cv, x0, fy0, x1, base - 1, v0=0.66, seed=seed)
    if merl:  # 앞 톱니 (둥근 머리)
        for x in range(x0 + 2, x1 - 4, 9):
            for yy in range(fy0 - 6, fy0 + 1):
                for xx in range(x, x + 6):
                    if yy == fy0 - 6 and xx in (x, x + 5): continue
                    v = 0.82 if yy < fy0 - 4 else 0.68
                    cv.put(xx, yy, rc(STONE, ri(STONE, v - (0.14 if xx >= x + 4 else 0))))
    r2 = random.Random(seed)
    for k2 in range(ivys):
        ivy(cv, r2.randint(x0 + 10, max(x0 + 11, x1 - 30)), fy0 + 1, r2.randint(14, 24), face_h - 6, seed + k2)
    commit(cv, k)

wall_side('back', X(0) + 1, X(2) - 2, Y(5) - 10, Y(F - 5) - 1, True, 51)
wall_side('back', X(F - 2) + 1, X(F) - 2, Y(5) - 10, Y(F - 5) - 1, False, 52)
wall_front('back', X(1), X(F - 1) - 1, Y(5), 22, 10, 101, ivys=2 + LVL // 2)
tower('back', X(2), Y(5) + 6, CFG['TR'], 48 + LVL * 6, 44 + LVL * 6, flag=True, glow=True)
tower('back', X(F - 2), Y(5) + 6, CFG['TR'], 48 + LVL * 6, 44 + LVL * 6, flag=True, glow=True)
if LVL >= 2:
    for sx in (CX - KW // 2 - 2, CX + KW // 2 + 2): tower('back', X(sx), Y(5) + 2, CFG['TR'] - 5, 58 + LVL * 6, 50 + LVL * 5, dv=-0.04)

# ═════════════════ 본관  기준 = KB
KH, DON, TR, KT = CFG['KH'], CFG['DON'], CFG['TR'], CFG['KT']
kb = Y(KB); kt = kb - KH
kx0, kx1 = X(CX - KW // 2), X(CX + KW // 2) - 1
# 가운데 큰 둥근 탑 (지붕 뒤로 높이) — 제일 높은 곳
dcv = Cv(); dr = KT + 2; dbase = kt + 4
cyl(dcv, X(CX), dbase, dr, DON + 12)
arch_win(dcv, X(CX) - 1, dbase - DON - 2, 7, 15)
GLOW.append(rel(X(CX), dbase - DON + 6) + [60, 'keep'])
rb = dr + 3; bb = dbase - DON - 11
cyl(dcv, X(CX), bb, rb, 6, dv=0.08, tex=False, ao=2)
for dx in range(-rb, rb + 1): dcv.put(X(CX) + dx, round(bb - 6 + ell_dy(rb, rb * K, dx)), STONE[7])
ap = cone(dcv, X(CX), bb - 6, rb + 3, int(DON * 1.25), flare=1.42)
FLAGS.append(rel(*ap) + ['keep'])
commit(dcv, 'keep')
# 지붕 (앞면 뒤 파란 경사면, 양옆이 곡선으로 휨)
rcv = Cv(); RH = int(KH * 0.55); rt = kt - RH
rx0, rx1 = kx0 + TR - 4, kx1 - TR + 4
for y in range(rt, kt + 1):
    k2 = (y - rt) / RH; ins = int((1 - k2) ** 1.6 * (rx1 - rx0) * 0.24)
    xa, xb = rx0 + ins, rx1 - ins
    row = (kt - y) / 4.4; fr = row - int(row)
    for x in range(xa, xb + 1):
        u = (x - xa) / max(1, xb - xa); v = 0.62 - 0.22 * u + 0.18 * (1 - k2) * (u < 0.15)
        i = ri(ROOF, v)
        if fr > 0.78: i -= 1
        if fr > 0.3 and ((x + int(row) % 2 * 3) % 6) == 0: i -= 1
        rcv.put(x, y, rc(ROOF, i))
for x in range(rx0 + int((rx1 - rx0) * 0.24) + 2, rx1 - int((rx1 - rx0) * 0.24) - 1, 5):  # 마루 금 장식
    rcv.put(x, rt - 1, GOLD[2]); rcv.put(x, rt - 2, GOLD[3])
commit(rcv, 'keep')
# Lv2부터 지붕 위 작은 뾰족탑 둘
if LVL >= 2:
    for sx in (X(CX) - (rx1 - rx0) // 4, X(CX) + (rx1 - rx0) // 4):
        tcv = Cv(); cyl(tcv, sx, kt - RH // 3, 6, 18, course=99); arch_win(tcv, sx - 1, kt - RH // 3 - 15, 3, 6, frame=False, bars=False)
        cone(tcv, sx, kt - RH // 3 - 18, 8, 26); commit(tcv, 'keep')
# 앞면 (매끈한 돌) + 처마 띠
fcv = Cv()
plane(fcv, kx0 + 4, kt, kx1 - 4, kb - 1, v0=0.74, seed=202)
for x in range(kx0 + 2, kx1 - 1):  # 처마 띠 (밝은 돌 · 아래 작은 아치 줄)
    for q, v in ((0, 0.92), (1, 0.84), (2, 0.84), (3, 0.6)): fcv.put(x, kt - 3 + q, rc(STONE, ri(STONE, v - 0.08 * (x - kx0) / (kx1 - kx0))))
    if (x - kx0) % 6 in (2, 3): fcv.put(x, kt + 1, STONE[2])
# 둥근 박공 (반원 · 장미창)
gr = (kx1 - kx0) // 5 + 4; gcy = kt - 2
for y in range(gcy - gr - 2, gcy + 1):
    for x in range(X(CX) - gr - 2, X(CX) + gr + 3):
        dx, dy = (x + 0.5 - X(CX)), (y + 0.5 - gcy); d = math.hypot(dx, dy * 1.05)
        if d <= gr + 1.5:
            if d > gr - 1.2: fcv.put(x, y, rc(STONE, ri(STONE, 0.95 - 0.25 * (dx > 0))))
            else: fcv.put(x, y, rc(STONE, ri(STONE, 0.72 - 0.12 * dx / gr)))
rr_ = max(7, gr // 2 + 2); rcy = gcy - gr // 2 + 1
for y in range(rcy - rr_ - 2, rcy + rr_ + 3):
    for x in range(X(CX) - rr_ - 2, X(CX) + rr_ + 3):
        dx, dy = x + 0.5 - X(CX), y + 0.5 - rcy; d = math.hypot(dx, dy)
        if d <= rr_ + 1.4:
            if d > rr_: fcv.put(x, y, STONE[7] if dx < 0 else STONE[5])
            else:
                a = math.atan2(dy, dx); petal = abs(((a / (math.pi / 6)) % 1) - 0.5) < 0.12 and d > 2.5
                if petal: c = STONE[3]
                elif abs(d - rr_ * 0.55) < 0.7: c = STONE[4]
                else: c = rc(GLASS, ri(GLASS, 0.75 - 0.5 * (dy + rr_) / (2 * rr_) - 0.15 * (dx > 0)))
                fcv.put(x, y, c)
fcv.put(X(CX), rcy, GOLD[3])
# 큰 문 (반원 아치 · 겹 테 · 나무 문 · 금 징)
dcx, dw, dh = X(CX), 26, 36 + LVL * 4
for k2, v in ((7, 0.98), (5, 0.66), (3, 0.86)):
    hw = dw / 2 + k2
    for y in range(kb - dh - k2, kb):
        for x in range(int(dcx - hw - 1), int(dcx + hw + 1)):
            dx, dy = x + 0.5 - dcx, y + 0.5 - (kb - dh + dw / 2)
            if abs(dx) <= hw and (dy >= 0 or dx * dx + dy * dy <= hw * hw): fcv.put(x, y, rc(STONE, ri(STONE, v - 0.12 * (dx > 0))))
hw = dw / 2
for y in range(kb - dh, kb):
    for x in range(int(dcx - hw - 1), int(dcx + hw + 1)):
        dx, dy = x + 0.5 - dcx, y + 0.5 - (kb - dh + dw / 2)
        if abs(dx) <= hw and (dy >= 0 or dx * dx + dy * dy <= hw * hw):
            i = 2 if (int(dx + 30) % 6) else 3
            if abs(dx) < 1: i = 0
            if dy < 0 and dx * dx + dy * dy > (hw - 1.5) ** 2: i = 0
            fcv.put(x, y, WOOD[i])
for yy in range(kb - dh + 16, kb - 3, 7):
    for xx in (dcx - 9, dcx - 4, dcx + 3, dcx + 8): fcv.put(xx, yy, GOLD[3]); fcv.put(xx, yy + 1, GOLD[1])
for xx in (dcx - 3, dcx + 2): fcv.put(xx, kb - dh // 2, GOLD[4]); fcv.put(xx, kb - dh // 2 + 1, GOLD[2])
# 높은 창 (문 양옆) · Lv3은 두 줄
span = (kx1 - TR) - (dcx + dw // 2 + 8); nwin = 1 if LVL == 1 else 2
for s in (-1, 1):
    for j in range(nwin):
        mx = dcx + s * (dw // 2 + 10 + (j + 0.5) * span / nwin)
        if LVL < 3: arch_win(fcv, int(mx), kt + 10, 8, KH - 30)
        else: arch_win(fcv, int(mx), kt + 9, 8, 34); arch_win(fcv, int(mx), kt + 52, 8, KH - 62)
        GLOW.append(rel(mx, kt + 20) + [44, 'keep'])
commit(fcv, 'keep')
# 앞면 양 끝 둥근 탑 (앞면보다 높이)
for sx in (kx0 + TR - 3, kx1 - TR + 3):
    tower('keep', sx, kb + 2, TR, KH + 18, 46 + LVL * 8, wins=2, flag=True, glow=True)
FLAGS.append(rel(dcx - dw // 2 - 13, kb - 22) + ['keep']); FLAGS.append(rel(dcx + dw // 2 + 13, kb - 22) + ['keep'])

# ═════════════════ 옆 벽 (위에서 본 윗길 · 둥근 톱니)  기준 = 5
MIDS = []
if LVL >= 3:
    my = (5 + F - 5) // 2 + 1
    for sx, key in ((1, 'midW'), (F - 1, 'midE')):
        tower(key, X(sx), Y(my), 18, 44, 44, flag=True); MIDS.append((key, my, sx))

# ═════════════════ 앞 (앞벽 + 정문 + 정문 망루 2 + 앞 모서리 망루 2)  기준 = F-1
fb = Y(F - 1)
wall_front('south', X(0), X(F) - 1, fb, 30, 2 * T - 2, 303, ivys=2 + LVL)
gcv = Cv()  # 정문 아치 구멍 + 문장 방패
gx0, gx1 = X(CX - 1) - 3, X(CX + 1) + 2; ghw = (gx1 - gx0) / 2; gcx = (gx0 + gx1) / 2
for y in range(fb - 32, fb + 1):
    for x in range(gx0 - 4, gx1 + 5):
        dx, dy = x + 0.5 - gcx, y + 0.5 - (fb - 30 + ghw)
        o = abs(dx) <= ghw + 3 and (dy >= 0 or dx * dx + dy * dy <= (ghw + 3) ** 2)
        i_ = abs(dx) <= ghw and (dy >= 0 or dx * dx + dy * dy <= ghw * ghw)
        if i_: gcv.put(x, y, (32, 30, 46, 255) if (y - (fb - 30)) < 12 or dx < -ghw + 3 else (50, 46, 62, 255))
        elif o: gcv.put(x, y, rc(STONE, ri(STONE, 0.95 - 0.3 * (dx > 0))))
for yy in range(fb - 26, fb - 3, 4):  # 내린 쇠창살 끝
    for x in range(int(gx0 + 4), int(gx1 - 3)):
        if (x - gx0) % 4 == 1: gcv.put(x, yy, (78, 70, 74, 255)); gcv.put(x, yy + 1, (40, 36, 46, 255))
sx, sy = X(CX), fb - 46
for y in range(sy - 10, sy + 13):  # 둥근 방패
    k2 = y - (sy - 10); hw2 = 9 if k2 < 10 else 9 * math.sqrt(max(0, 1 - ((k2 - 10) / 13) ** 2))
    for x in range(int(sx - hw2), int(sx + hw2) + 1):
        gcv.put(x, y, rc(ROOF, ri(ROOF, 0.66 - 0.3 * (x - sx) / 10 - 0.15 * (k2 / 23))))
for y in range(sy - 6, sy + 8): gcv.put(sx, y, GOLD[3]); gcv.put(sx - 1, y, GOLD[2])
for x in range(sx - 5, sx + 5): gcv.put(x, sy - 1, GOLD[3]); gcv.put(x, sy, GOLD[1])
commit(gcv, 'south')
GT = []
for gcx2 in (X(CX - 3) + 2, X(CX + 3) - 2):
    tower('south', gcx2, fb + 3, 18, 64 + LVL * 4, 50 + LVL * 6, wins=2, flag=True, glow=True); GT.append(gcx2)
for ccx in (X(1) + 6, X(F - 1) - 6):
    tower('south', ccx, fb + 3, 18, 56 + LVL * 4, 46 + LVL * 6, wins=1)
TORCH += [rel(gx0 - 6, fb - 22), rel(gx1 + 6, fb - 22)]
BRAZ += [[CX - KW // 2 - 1, KB], [CX + KW // 2, KB]]
if LVL >= 2: BRAZ += [[CX - 3, F - 7], [CX + 2, F - 7]]

# ═════════════════ 바닥 그림자 (빛 왼쪽 위 → 오른쪽 아래)
fli = layer('floor')
shadow(fli, lambda: [(x, y, 1.0 if y < Y(5) + 6 else 0.5) for y in range(Y(5) - 4, Y(5) + 12) for x in range(X(2), X(F - 2))], a=0.36)
shadow(fli, lambda: [(x, y, 1.0 if x < X(2) + 5 else 0.5) for y in range(Y(5), Y(F - 5)) for x in range(X(2), X(2) + 10)], a=0.3)
shadow(fli, lambda: [(x, y, 1.0 if x < kx1 + 8 else 0.5) for y in range(Y(5), kb + 8) for x in range(kx1 - 2, kx1 + 16) if y - Y(5) < (kx1 + 16 - x) * 3], a=0.34)
shadow(fli, lambda: [(x, y, 1.0 if ((x - PCX - 8) / fr_) ** 2 + ((y - FCY - 4) / (fr_ * 0.5)) ** 2 < 0.65 else 0.5) for y in range(FCY - 10, FCY + 20) for x in range(PCX - fr_, PCX + fr_ + 20) if ((x - PCX - 8) / (fr_ + 4)) ** 2 + ((y - FCY - 4) / (fr_ * 0.5 + 2)) ** 2 <= 1], a=0.4)

# ═════════════════ 막힘 칸 (0 길 · 1 막힘 · 2 본관 문)
grid = [[1] * F for _ in range(F)]
def B(x0, y0, x1, y1, v=1):
    for y in range(max(0, y0), min(F, y1 + 1)):
        for x in range(max(0, x0), min(F, x1 + 1)): grid[y][x] = v
B(2, 5, F - 3, F - 6, 0)                       # 안뜰
B(CX - KW // 2, 0, CX + KW // 2 - 1, KB - 1)   # 본관
B(CX - 1, KB - 1, CX, KB - 1, 2)                # 본관 문
B(2, 5, 3, 5); B(F - 4, 5, F - 3, 5)           # 뒤 모서리 망루 발
if LVL >= 2:
    for sx2 in (CX - KW // 2 - 2, CX + KW // 2 + 2): B(sx2 - 1, 5, sx2, 5)
for b in BEDS: B(b[0], b[1], b[0] + b[2] - 1, b[1] + b[3] - 1)
for bx, by in BRAZ: B(bx, by, bx, by)
B(CX - (1 if LVL == 1 else 2), FT[0], CX + (0 if LVL == 1 else 1), FT[1])   # 분수
for tx, ty in TREES: B(tx, ty, tx, ty)          # 나무 줄기
B(2, F - 6, 3, F - 6); B(F - 4, F - 6, F - 3, F - 6)
B(CX - 4, F - 6, CX - 2, F - 6); B(CX + 1, F - 6, CX + 3, F - 6)
B(CX - 1, F - 5, CX, F - 2, 0)                  # 정문 통로
B(0, F - 1, F - 1, F - 1, 0)                    # 바깥 계단 줄
for key, my, sx2 in MIDS: B(sx2 - 1 if sx2 < CX else sx2 - 2, my - 1, sx2 + 1 if sx2 < CX else sx2, my - 1); B(2 if sx2 < CX else F - 4, my - 1, 3 if sx2 < CX else F - 3, my - 1)

# ═════════════════ 저장: 부분별로 잘라 세로로 쌓기
BASE = {'floor': None, 'back': 5, 'keep': KB, 'south': F - 1, 'fount': FT[1] + 1}
for key, my, sx2 in MIDS: BASE[key] = my
for key, ty, tx in TREE_PARTS: BASE[key] = ty + 1
order = ['floor', 'back', 'keep'] + [m[0] for m in MIDS] + [t[0] for t in TREE_PARTS] + ['fount', 'south']
parts, ims, yacc = [], [], 0
for k in order:
    im = LAYERS[k]; bb = im.getbbox(); c = im.crop(bb); ims.append(c)
    parts.append({'k': k, 'w': c.width, 'h': c.height, 'dx': bb[0], 'dy': bb[1] - OY, 'base': BASE[k]}); yacc += c.height + 1
atlas = Image.new('RGBA', (max(c.width for c in ims), yacc), (0, 0, 0, 0)); y = 0
for c in ims: atlas.alpha_composite(c, (0, y)); y += c.height + 1
atlas.save(f'{OUT}/palace{LVL}.png')
meta = {'lv': LVL, 'w': F, 'h': F, 'oy': OYT, 'door': [CX - 1, KB - 1], 'gate': [CX - 4, CX + 3], 'parts': parts, 'flags': FLAGS, 'glow': GLOW, 'torch': TORCH, 'brazier': BRAZ,
        'grid': ''.join(''.join(str(v) for v in r) for r in grid)}
json.dump(meta, open(f'{OUT}/palace{LVL}_meta.json', 'w'))
full = Image.new('RGBA', (W, H), (70, 110, 60, 255))
for k in order: full.alpha_composite(LAYERS[k])
full.resize((W * 2, H * 2), Image.NEAREST).save(f'{OUT}/preview{LVL}.png')
ov = full.copy(); op = ov.load()
for ty in range(F):
    for tx in range(F):
        v = grid[ty][tx]; col = (255, 0, 0, 70) if v == 1 else (0, 120, 255, 110) if v == 2 else None
        if col:
            for yy in range(Y(ty), Y(ty) + T):
                for xx in range(X(tx), X(tx) + T):
                    b = op[xx, yy]; a = col[3] / 255; op[xx, yy] = (int(b[0] * (1 - a) + col[0] * a), int(b[1] * (1 - a) + col[1] * a), int(b[2] * (1 - a) + col[2] * a), 255)
ov.resize((W * 2, H * 2), Image.NEAREST).save(f'{OUT}/preview{LVL}_grid.png')
print(json.dumps({k: v for k, v in meta.items() if k not in ('grid', 'parts')}))
