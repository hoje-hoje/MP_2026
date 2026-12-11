# 꾸미기 가게 실내 (12/11 다시 · 크게) · 32×36칸 · 16px 그림 → 게임에서 2배
# 선생님: "그 꾸미기 상점 이런 구조로 해줘. 대신 옷 마네킹 두는걸로" (나무 가게 그림: 왼쪽 세로로 방 3개 + 오른쪽 날개 + 오른쪽 아래 문)
#  → 구조만 따라 함: 위 방 = 재봉실(마네킹·재봉틀·화장대) · 가운데 = 큰 홀(옷걸이·촛대) + 오른쪽 날개(계산대·실크·모자 선반) · 아래 방 = 탈의실(커튼 칸 2·긴 의자)
#  → 그림은 전부 코드로 새로 (옛 compose_shop_in.py 의 색·가구 함수를 이어 씀)
# 실행: python3 compose_shop_in2.py <출력 폴더> → shop_in.png · shop_in_meta.json · preview.png
import sys, os, json, math, random
from PIL import Image, ImageFilter, ImageChops

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
T = 16; GW, GH = 32, 36; W, H = GW * T, GH * T
DOOR = (22, 24); DOOR_ROW = 24   # 오른쪽 날개(계산대 방) 아래 벽 3칸
def C(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
FLOOR = [C(x) for x in ['3e2620', '50301f', '643c26', '78492c', '8c5832', 'a0683a', 'b27a46', 'c28c54', 'd09e64']]  # 꿀빛 나무
DW = [C(x) for x in ['1e1418', '2a1c1e', '3a2626', '4c3230', '5e3e38', '724c42', '885c4c']]             # 짙은 가구 나무
WALLP = [C(x) for x in ['2e2428', '3a2e30', '463836', '52423e', '5e4c46', '6c5850']]                     # 벽지 (따뜻한 흙빛)
RED = [C(x) for x in ['3c0f1a', '561424', '701c30', '8c263c', 'a8344a', 'c4485c', 'da6a78']]               # 진홍 벨벳 (강조색)
GOLD = [C(x) for x in ['5e3e1c', '8a5e2a', 'b8843c', 'dcac5a', 'f4d488', 'fff2c4']]
CREAM = [C(x) for x in ['7a6a5c', '9a8a78', 'b8a892', 'd4c6ac', 'ece0c8', 'faf4e4']]
WINE = [C(x) for x in ['2a0c16', '3a121e', '4c1828', '5e2032', '72283c']]                               # 융단 속
GLASS = [C(x) for x in ['1e2a44', '2a3c5c', '3a5274', '50698c', '6e88a8', '9ab0c8', 'd0dcea']]
MIRR = [C(x) for x in ['4a5664', '5e6c7a', '76848e', '909ca4', 'aab4ba', 'c8d0d4', 'eef2f2']]
LEAF = [C(x) for x in ['1c3a2c', '264c34', '325e3c', '427446', '568a50', '70a05c']]
POT = [C(x) for x in ['4a2a22', '6a3a2a', '8a4e34', 'a86642', 'c27e52']]
CLOTH = {'red': RED[2:7], 'teal': [C(x) for x in ['1e4a4a', '2a6262', '3a7a76', '52948c', '74aea2']],
         'mustard': [C(x) for x in ['6a4a18', '8e6422', 'b28232', 'd0a04a', 'e6c06c']], 'plum': [C(x) for x in ['3a2240', '503056', '68406c', '845a86', 'a07aa0']],
         'cream': CREAM[1:6], 'olive': [C(x) for x in ['3a4222', '4e582c', '646e38', '7c8648', '98a060']], 'navy': [C(x) for x in ['1c2240', '283056', '36406c', '4a5686', '6a76a2']]}
OUTL = C('1a1014')
rnd = random.Random(1210)
def hsh(*a):
    v = 2166136261
    for t in a: v = ((v ^ (int(t) & 0xffffffff)) * 16777619) & 0xffffffff
    return v
def cl(v, a=0.0, b=0.999): return a if v < a else b if v > b else v
def ri(R, v): return int(cl(v) * len(R))
def rc(R, i): return R[max(0, min(len(R) - 1, int(i)))]

class Cv:
    def __init__(s): s.im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); s.p = s.im.load()
    def put(s, x, y, c):
        x = int(x); y = int(y)
        if 0 <= x < W and 0 <= y < H: s.p[x, y] = c
    def get(s, x, y):
        x = int(x); y = int(y)
        return s.p[x, y] if 0 <= x < W and 0 <= y < H else (0, 0, 0, 0)
    def mix(s, x, y, c, a):
        x = int(x); y = int(y)
        if not (0 <= x < W and 0 <= y < H): return
        b = s.p[x, y]
        if b[3] == 0: return
        s.p[x, y] = (int(b[0] + (c[0] - b[0]) * a), int(b[1] + (c[1] - b[1]) * a), int(b[2] + (c[2] - b[2]) * a), b[3])
def outline(cv, col=OUTL):
    m = cv.im.getchannel('A').point(lambda v: 255 if v > 0 else 0)
    ring = ImageChops.subtract(m.filter(ImageFilter.MaxFilter(3)), m)
    cv.im.paste(Image.new('RGBA', (W, H), col), (0, 0), ring)

BG = Image.new('RGBA', (W, H), (0, 0, 0, 0))
PARTS = []   # (k, canvas, base 줄)
def commit(cv, k=None, base=None, edge=True, col=OUTL):  # k 있으면 = 사람과 앞뒤 정렬하는 부분 (바닥 그림에는 안 넣음)
    if edge: outline(cv, col)
    if k: PARTS.append((k, cv.im.copy(), base))
    else: BG.alpha_composite(cv.im)

def inell(x, y, cx, cy, rx, ry): dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry; return dx * dx + dy * dy <= 1
def fill_ell(cv, cx, cy, rx, ry, f):
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            if inell(x, y, cx, cy, rx, ry): cv.put(x, y, f(x, y, (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry))
def shadow_ell(cv, cx, cy, rx, ry, a=0.38):
    for y in range(int(cy - ry) - 1, int(cy + ry) + 2):
        for x in range(int(cx - rx) - 1, int(cx + rx) + 2):
            if inell(x, y, cx, cy, rx, ry): cv.mix(x, y, C('1a1430'), a * (1 - 0.5 * (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2)))
def ell_y(cx, rx, ry, x):  # 타원 아래쪽 반 y 오프셋
    n = (x + 0.5 - cx) / rx; return ry * math.sqrt(max(0.0, 1 - n * n))
def lcyl(n): n = max(-1.0, min(1.0, n)); z = math.sqrt(max(0.0, 1 - n * n)); return 0.16 + 0.8 * max(0.0, (-0.55 * n + 0.78 * z)) / 0.955

def vnoise(x, y, sc, seed):
    gx, gy = x / sc, y / sc; x0, y0 = int(math.floor(gx)), int(math.floor(gy)); fx, fy = gx - x0, gy - y0
    def r(a, b): return (hsh(a, b, seed) % 1000) / 1000.0
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * sx; b = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * sx
    return a + (b - a) * sy
def candelabra(cv, cx, y, arms=3):  # 벽 촛대: 금 받침판 + 휜 팔 + 초 (불은 게임에서)
    fill_ell(cv, cx, y + 6, 2.6, 4, lambda x, yy, nx, ny: rc(GOLD, ri(GOLD, 0.7 - 0.35 * nx - 0.2 * ny)))
    tips = []
    for k in ([-1, 0, 1] if arms == 3 else [-1, 1]):
        if k == 0:
            for yy in range(y - 2, y + 4): cv.put(cx, yy, GOLD[3] if yy < y + 1 else GOLD[2])
            tips.append((cx, y - 3))
        else:
            for t in range(0, 9):
                xx = cx + k * t * 0.62; yy = y + 6 - 2.2 * math.sin(t / 8 * math.pi) - t * 0.42
                cv.put(round(xx), round(yy), GOLD[3] if k < 0 else GOLD[2])
            tips.append((round(cx + k * 5), y + 1))
    out = []
    for (tx, ty) in tips:
        cv.put(tx - 1, ty + 1, GOLD[2]); cv.put(tx, ty + 1, GOLD[3]); cv.put(tx + 1, ty + 1, GOLD[1])   # 초 받침
        for yy in range(ty - 4, ty + 1): cv.put(tx, yy, CREAM[5] if yy < ty - 2 else CREAM[4]); cv.put(tx + 1, yy, CREAM[3])
        out.append((tx + 0.5, ty - 5))
    return out
CANDLES = []
def arch_window(cv, cx, top, w, h):
    hw = w / 2
    for y in range(top, top + h):
        for x in range(int(cx - hw), int(cx + hw) + 1):
            dx = x + 0.5 - cx; dy = y + 0.5 - (top + hw)
            if abs(dx) > hw or (dy < 0 and dx * dx + dy * dy > hw * hw): continue
            u = (y - top) / h; v = 0.62 - 0.5 * u + (0.12 if (x - y) % 11 in (0, 1) and u < 0.7 else 0)
            c = rc(GLASS, ri(GLASS, v))
            if abs(dx) < 0.6 or y == top + int(h * 0.56): c = DW[3]
            if abs(dx) > hw - 1.3 or (dy < 0 and dx * dx + dy * dy > (hw - 1.3) ** 2): c = DW[4]
            cv.put(x, y, c)
    # 달 (밤하늘 창)
    fill_ell(cv, cx - hw * 0.4, top + 6, 1.6, 1.6, lambda x, y, nx, ny: CREAM[5])
def curtains(cv, cx, top, w, h):  # 진홍 벨벳 커튼 (양옆으로 묶음 · 위는 물결 가리개)
    hw = w / 2 + 3
    for side in (-1, 1):
        for y in range(top, top + h + 2):
            u = (y - top) / (h + 2)
            tie = 0.62
            wd = 4.6 - 2.6 * math.exp(-((u - tie) / 0.09) ** 2) + (1.6 * (u - tie) if u > tie else 0)
            xa = cx + side * hw; xb = xa - side * wd
            for x in range(int(min(xa, xb)) - 1, int(max(xa, xb)) + 1):
                t = abs(x + 0.5 - xb) / max(1, wd)
                fold = math.sin((x + 0.5 - xa) * 1.25 + u * 1.5)
                v = 0.5 + 0.22 * fold - 0.12 * side * 0.0 + (0.08 if side < 0 else -0.04) - 0.12 * u
                cv.put(x, y, rc(RED, ri(RED, v)))
        ty = top + int(h * 0.62)
        for k in range(-2, 3): cv.put(round(cx + side * (hw - 3)) + k, ty, GOLD[3] if k < 1 else GOLD[2])   # 금 끈
    for x in range(int(cx - hw) - 1, int(cx + hw) + 2):      # 물결 가리개
        u = (x + 0.5 - (cx - hw)) / (2 * hw); sc = 2.6 * abs(math.sin(u * math.pi * 3))
        for y in range(top - 3, top + 2 + int(sc)):
            cv.put(x, y, rc(RED, ri(RED, 0.62 - 0.08 * (y - top) - 0.1 * (x > cx))))
        cv.put(x, top + 2 + int(sc), GOLD[2])
    for x in range(int(cx - hw) - 2, int(cx + hw) + 3): cv.put(x, top - 4, GOLD[3]); cv.put(x, top - 5, GOLD[2])
def shelf(cv, x0, x1, y):   # 둥근 끝 선반판 + 금 받침 (모자는 게임에서 올림)
    for x in range(x0, x1 + 1):
        e = min(x - x0, x1 - x)
        cv.put(x, y, DW[5] if e > 0 else DW[4]); cv.put(x, y + 1, DW[3]); cv.put(x, y + 2, DW[2] if e > 0 else DW[1])
    for bx in (x0 + 4, x1 - 4):
        for t in range(5): cv.put(bx + (t // 2 if bx < (x0 + x1) / 2 else -(t // 2)), y + 3 + t, GOLD[2] if t < 3 else GOLD[1])
def mirror_arch(cv, cx, top, w, h):  # 계산대 뒤 큰 금 테 거울 (가운데 축 끝)
    hw = w / 2
    for y in range(top - 3, top + h + 3):
        for x in range(int(cx - hw) - 4, int(cx + hw) + 5):
            dx = x + 0.5 - cx; dy = y + 0.5 - (top + hw)
            def ins(m): return abs(dx) <= hw + m and (dy >= 0 or dx * dx + dy * dy <= (hw + m) ** 2) and y <= top + h + m
            if ins(0) and y < top + h:
                u = (y - top) / h; v = 0.55 - 0.3 * u + 0.1 * (dx < 0)
                if 0 <= (dx + dy * 0.8 + 6) % 15 < 2: v += 0.25
                cv.put(x, y, rc(MIRR, ri(MIRR, v)))
            elif ins(3.2):
                d = (dx * dx + dy * dy) ** 0.5 if dy < 0 else abs(dx)
                v = 0.62 - 0.3 * (dx / (hw + 3)) - (0.25 if (dy < 0 and d > hw + 2.2) or (dy >= 0 and abs(dx) > hw + 2.2) else 0)
                if y > top + h: v = 0.35
                if (hsh(x, y) % 6 == 0): v += 0.15
                cv.put(x, y, rc(GOLD, ri(GOLD, v)))
    # 꼭대기 장식 (모자 무늬 금 문장)
    ty = top - 5
    for (dx, dy) in [(-3, 0), (-2, 0), (-1, 0), (0, 0), (1, 0), (2, 0), (3, 0), (-2, -1), (2, -1), (-1, -1), (0, -1), (1, -1)]:
        cv.put(cx + dx - 0.5, ty + dy, GOLD[3])
    for yy in range(ty - 5, ty - 1):
        for dx in range(-2, 2): cv.put(cx + dx, yy, OUTL if dx > -2 else DW[2])
    for dx in range(-4, 4): cv.put(cx + dx, ty - 1, OUTL)
    for dx in range(-2, 2): cv.put(cx + dx, ty - 2, RED[4])
def stadium_counter(cv, x0, x1, ytop, depth, front):  # 둥근 끝 계산대: 윗면(밝은 나무 + 금 테) + 앞면(짙은 나무 판)
    r = depth / 2
    for x in range(x0, x1 + 1):
        if x < x0 + r: n = (x0 + r - x) / r; dyt = r - r * math.sqrt(max(0, 1 - n * n))
        elif x > x1 - r: n = (x - (x1 - r)) / r; dyt = r - r * math.sqrt(max(0, 1 - n * n))
        else: n = 0; dyt = 0
        yt0, yt1 = ytop + dyt, ytop + depth - dyt          # 윗면 위·아래 끝 (둥근 끝)
        for y in range(int(yt0), int(yt1) + 1):
            e = min(y - yt0, yt1 - y)
            c = GOLD[3] if e < 1 and y > yt0 + 0.5 else rc(DW, 5 + (1 if (x + y) % 9 == 0 else 0) - (1 if y < yt0 + 1 else 0))
            cv.put(x, y, c)
        side = -1 if x < (x0 + x1) / 2 else 1
        nn = side * n
        for y in range(int(yt1) + 1, int(yt1) + front + 1):
            u = y - yt1; v = lcyl(nn * 0.95) * 0.9
            c = rc(DW, ri(DW, v))
            if u <= 1: c = GOLD[2] if u == 1 else GOLD[3]
            elif u >= front - 1: c = DW[0]
            elif n < 0.5 and ((x - x0) % 16 in (3, 13)) and 3 <= u <= front - 3: c = DW[2]   # 판 줄
            elif n < 0.5 and ((x - x0) % 16 == 8) and u == front // 2: c = GOLD[2]          # 금 손잡이
            cv.put(x, y, c)
def cushion_pouf(cv, cx, by, r, h):  # 둥근 벨벳 의자 (단추 박음 · 볼록)
    shadow_ell(cv, cx + 2, by, r + 2, r * 0.5)
    ry = r * 0.62
    for x in range(int(cx - r), int(cx + r) + 1):
        n = (x + 0.5 - cx) / r
        if abs(n) > 1: continue
        e = ell_y(cx, r, ry, x)
        for y in range(int(by - h - ry), int(by + e)):
            if y <= by - h + e - 0.5 * ry * 0: pass
            u = (by + e - y)
            cv.put(x, y, rc(RED, ri(RED, lcyl(n) * 0.85 - (0.12 if u < 2 else 0))))
    fill_ell(cv, cx, by - h, r + 0.5, ry + 0.8, lambda x, y, nx, ny: rc(RED, ri(RED, 0.86 - 0.3 * nx - 0.32 * ny - 0.15 * (nx * nx + ny * ny))))
    for (bx, by2) in ((0, 0), (-0.45, 0.1), (0.45, 0.1), (0, -0.45)): cv.put(cx + bx * r, by - h + by2 * ry, RED[1])
    for x in range(int(cx - r) + 1, int(cx + r)):   # 금 발
        if abs(x - cx) > r - 2: cv.put(x, by + 1, GOLD[1])
def round_table(cv, cx, by, r, h, cloth=CREAM):  # 둥근 탁자 + 천 (치맛단 곡선 · 금 술)
    shadow_ell(cv, cx + 3, by + 1, r + 3, r * 0.42)
    ry = r * 0.45
    for x in range(int(cx - r) - 1, int(cx + r) + 2):
        n = (x + 0.5 - cx) / (r + 0.8)
        if abs(n) > 1: continue
        e = ell_y(cx, r + 0.8, ry, x); yt = by - h + e
        hem = by + e * 0.5 + 1.2 * math.sin((x - cx) * 0.9)
        for y in range(int(yt), int(hem) + 1):
            fold = math.sin((x - cx) * 0.9) * 0.08
            cv.put(x, y, rc(cloth, ri(cloth, lcyl(n) * 0.95 + fold - 0.06 * (y - yt) / h)))
        cv.put(x, int(hem) + 1, GOLD[2] if x % 2 else GOLD[3])
    fill_ell(cv, cx, by - h, r, ry, lambda x, y, nx, ny: rc(cloth, ri(cloth, 0.95 - 0.18 * nx - 0.2 * ny)))
def hat_stand(cv, cx, ty):  # 탁자 위 모자 받침 (금 기둥 + 둥근 머리)
    for y in range(ty, ty + 5): cv.put(cx, y, GOLD[2]); cv.put(cx - 1, y, GOLD[3])
    fill_ell(cv, cx, ty + 5, 3, 1.2, lambda x, y, nx, ny: GOLD[2])
    fill_ell(cv, cx - 0.5, ty - 1, 3.2, 3, lambda x, y, nx, ny: rc(CREAM, ri(CREAM, 0.8 - 0.3 * nx - 0.3 * ny)))
def plant(cv, cx, by, big=True):  # 큰 화분 (둥근 잎 덩어리)
    r = 6 if big else 4.5
    shadow_ell(cv, cx + 3, by, r + 2, 2.6)
    for x in range(int(cx - r), int(cx + r) + 1):
        n = (x + 0.5 - cx) / r
        if abs(n) > 1: continue
        for y in range(int(by - 9), int(by + ell_y(cx, r, r * 0.4, x))):
            tap = 1 - 0.18 * (by - y) / 9
            if abs(n) > tap: continue
            cv.put(x, y, rc(POT, ri(POT, lcyl(n / tap) * 0.9)))
    fill_ell(cv, cx, by - 9, r, r * 0.4, lambda x, y, nx, ny: POT[0])
    blobs = [(0, -16, 6.5), (-5, -12, 5), (5, -12, 5), (-3, -20, 4.5), (4, -19, 4.2), (0, -24, 3.6)] if big else [(0, -13, 5), (-3, -10, 3.6), (3, -10, 3.6), (0, -17, 3.2)]
    for (bx, byy, br) in blobs:
        for y in range(int(by + byy - br) - 1, int(by + byy + br) + 2):
            for x in range(int(cx + bx - br) - 1, int(cx + bx + br) + 2):
                dx, dy = (x + 0.5 - cx - bx) / br, (y + 0.5 - by - byy) / br
                if dx * dx + dy * dy <= 1:
                    v = 0.62 - 0.35 * dx - 0.38 * dy + (0.1 if (hsh(x, y) % 7 == 0) else 0)
                    cv.put(x, y, rc(LEAF, ri(LEAF, v)))
def rack(cv, x0, x1, by, garments):  # 옷걸이: 둥근 손잡이 기둥 2 + 휜 금 봉 + 옷 (어깨·밑단 곡선)
    top = by - 26
    shadow_ell(cv, (x0 + x1) / 2 + 3, by, (x1 - x0) / 2 + 3, 2.6)
    for px in (x0, x1):
        for y in range(top, by): cv.put(px, y, DW[5]); cv.put(px + 1, y, DW[3])
        fill_ell(cv, px + 0.5, top - 1, 1.8, 1.8, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.8 - 0.4 * nx - 0.4 * ny)))
        for k in range(-3, 4): cv.put(px + k, by - 1, DW[4] if k < 0 else DW[2])
    for x in range(x0, x1 + 2):
        y = top + 1 + 1.2 * math.sin((x - x0) / (x1 - x0) * math.pi)
        cv.put(x, round(y), GOLD[3]); cv.put(x, round(y) + 1, GOLD[1])
    n = len(garments); step = (x1 - x0 - 4) / n
    for i, g in enumerate(garments):
        P = CLOTH[g]; gx = x0 + 3 + step * (i + 0.5); gy = top + 3 + 1.2 * math.sin((gx - x0) / (x1 - x0) * math.pi)
        cv.put(gx, gy - 1, GOLD[2])
        L = 15 + (hsh(i, 3) % 4); sh = step * 0.62
        for y in range(int(gy), int(gy + L)):
            u = (y - gy) / L
            wd = sh * (0.55 + 0.45 * math.sin(min(1, u * 4) * math.pi / 2)) + u * 1.2
            hemc = 1.2 * math.sin((y) * 0.7) if u > 0.9 else 0
            for x in range(int(gx - wd), int(gx + wd) + 1):
                nx = (x + 0.5 - gx) / (wd + 0.5)
                v = 0.6 - 0.35 * nx + 0.12 * math.sin(nx * 5 + i)
                cv.put(x, y, rc(P, ri(P, v)))
def wardrobe(cv, x0, x1, by, h):  # 둥근 지붕 장식장: 열린 칸에 갠 옷 (색 띠)
    top = by - h
    for y in range(top - 5, by):
        for x in range(x0, x1 + 1):
            if y < top:   # 둥근 지붕(아치)
                u = (x + 0.5 - (x0 + x1) / 2) / ((x1 - x0) / 2)
                if top - y > 5 * math.sqrt(max(0, 1 - u * u)): continue
                cv.put(x, y, rc(DW, 5 - (1 if u > 0.3 else 0))); continue
            c = DW[4] if x - x0 < 2 else DW[2] if x1 - x < 2 else DW[3]
            if y >= by - 3: c = DW[1]
            cv.put(x, y, c)
    cols = ['red', 'teal', 'mustard', 'plum', 'cream', 'olive', 'navy']
    rows_ = 3; ch = (h - 6) // rows_
    for r_ in range(rows_):
        y0 = top + 2 + r_ * ch; y1 = y0 + ch - 2
        for y in range(y0, y1):
            for x in range(x0 + 3, x1 - 2): cv.put(x, y, DW[1] if y < y0 + 2 else DW[2])
        x = x0 + 4; k = r_ * 3
        while x < x1 - 6:   # 갠 옷 더미 (둥근 모서리 띠)
            P = CLOTH[cols[(k + hsh(r_, x) ) % len(cols)]]; wd = 5 + hsh(x, r_) % 3
            for j in range(3):
                yy = y1 - 1 - j * 2
                for xx in range(x, min(x + wd, x1 - 3)):
                    e = min(xx - x, x + wd - 1 - xx)
                    cv.put(xx, yy, rc(P, 3 if e else 2)); cv.put(xx, yy - 1, rc(P, 4 if e else 3))
            x += wd + 1; k += 1
        for x in range(x0 + 2, x1 - 1): cv.put(x, y1, DW[5]); cv.put(x, y1 + 1, DW[3])
def booth(cv, x0, x1, by, h):  # 탈의실: 둥근 아치 틀 + 진홍 커튼 (가운데 살짝 걷힘)
    top = by - h
    for y in range(top - 4, by):
        for x in range(x0, x1 + 1):
            u = (x + 0.5 - (x0 + x1) / 2) / ((x1 - x0) / 2)
            if y < top and top - y > 4 * math.sqrt(max(0, 1 - u * u)): continue
            edge = x - x0 < 2 or x1 - x < 2 or y < top + 1
            if edge: cv.put(x, y, DW[4] if x - x0 < 2 else DW[2]); continue
            fold = math.sin((x - x0) * 1.1); gap = abs(x + 0.5 - (x0 + x1) / 2 - 2) < 1.5 and y > top + h * 0.35
            if gap: cv.put(x, y, DW[0]); continue
            v = 0.52 + 0.24 * fold - 0.15 * (y - top) / h
            cv.put(x, y, rc(RED, ri(RED, v)))
    for x in range(x0 + 1, x1): cv.put(x, top + 1, GOLD[3]); cv.put(x, top + 2, GOLD[1])
    for x in range(x0 + 2, x1 - 1, 3): cv.put(x, top + 3, GOLD[2])
def stand_mirror(cv, cx, by):  # 서 있는 둥근 거울 (금 테 · 나무 다리)
    shadow_ell(cv, cx + 3, by, 7, 2.2)
    for k in (-4, 4):
        for t in range(8): cv.put(cx + k * (1 - t / 10), by - t, DW[4] if k < 0 else DW[2])
    for y in range(by - 9, by - 4): cv.put(cx, y, DW[4]); cv.put(cx + 1, y, DW[2])
    fill_ell(cv, cx + 0.5, by - 20, 7.5, 12, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.7 - 0.35 * nx - 0.3 * ny)))
    fill_ell(cv, cx + 0.5, by - 20, 5.5, 10, lambda x, y, nx, ny: rc(MIRR, ri(MIRR, 0.6 - 0.25 * ny + (0.3 if 0 <= (nx * 6 + ny * 5 + 2) % 7 < 1.2 else 0))))
def hatboxes(cv, cx, by):  # 둥근 모자 상자 3단 (줄무늬 · 리본)
    specs = [(cx, by, 9, 8, [C('b8566e'), C('ecc0ca')], True), (cx - 1, by - 8, 7, 6, [C('2e6a62'), C('9ccfc0')], False), (cx + 0.5, by - 14, 5.5, 5, [C('8a6a3a'), C('e6d2a8')], True)]
    shadow_ell(cv, cx + 3, by + 1, 10, 3)
    for (bx, bby, r, hh, Pc, stripe) in specs:
        ry = r * 0.42
        for x in range(int(bx - r), int(bx + r) + 1):
            n = (x + 0.5 - bx) / r
            if abs(n) > 1: continue
            e = ell_y(bx, r, ry, x)
            for y in range(int(bby - hh), int(bby + e)):
                c = Pc[1] if (not stripe or int((x - bx + 20) / 3) % 2) else Pc[0]
                lv = lcyl(n)
                if lv < 0.45: c = (int(c[0] * 0.8), int(c[1] * 0.8), int(c[2] * 0.82), 255)
                if abs(x - bx) < 1 and stripe: c = RED[4]
                cv.put(x, y, c)
        for x in range(int(bx - r) - 1, int(bx + r) + 2):
            e = ell_y(bx, r + 0.8, ry + 0.4, x)
            if e > 0: cv.put(x, round(bby - hh + e), Pc[0]); cv.put(x, round(bby - hh + e) - 1, Pc[0])
        fill_ell(cv, bx, bby - hh - 1, r + 0.8, ry + 0.4, lambda x, y, nx, ny: (Pc[1] if ny < 0.3 else Pc[0]))
        if stripe:
            for k in (-1, 0, 1): cv.put(bx + k, bby - hh - 1, RED[5])
def floor_candelabra(cv, cx, by):  # 서 있는 큰 촛대 (불은 게임에서)
    shadow_ell(cv, cx + 3, by, 6, 2)
    fill_ell(cv, cx, by - 1, 4.5, 1.8, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.7 - 0.4 * nx)))
    for y in range(by - 26, by - 1): cv.put(cx, y, GOLD[3]); cv.put(cx + 1, y, GOLD[1])
    for k in (-1, 1):
        for t in range(7):
            cv.put(cx + k * t * 0.8 + (1 if k > 0 else 0), by - 26 + 2.4 * math.cos(t / 6 * math.pi / 2) * -1 + t * 0.3 + 2, GOLD[3] if k < 0 else GOLD[2])
    out = []
    for (tx, ty) in ((cx, by - 30), (cx - 5, by - 27), (cx + 6, by - 27)):
        cv.put(tx - 1, ty + 3, GOLD[2]); cv.put(tx, ty + 3, GOLD[3]); cv.put(tx + 1, ty + 3, GOLD[1])
        for yy in range(ty - 1, ty + 3): cv.put(tx, yy, CREAM[5]); cv.put(tx + 1, yy, CREAM[3])
        out.append((tx + 0.5, ty - 2))
    return out
def hat_tree(cv, cx, by):  # 모자 걸이 나무 (휜 갈고리 · 모자는 게임에서)
    shadow_ell(cv, cx + 3, by, 6, 2)
    for k in (-1, 0, 1):
        for t in range(5): cv.put(cx + k * t, by - 1 + (t // 3), DW[4] if k <= 0 else DW[2])
    for y in range(by - 34, by): cv.put(cx, y, DW[5]); cv.put(cx + 1, y, DW[3])
    fill_ell(cv, cx + 0.5, by - 35, 1.8, 1.8, lambda x, y, nx, ny: GOLD[3])
    hooks = []
    for (k, hy) in ((-1, by - 30), (1, by - 25), (-1, by - 20)):
        for t in range(6):
            cv.put(cx + (1 if k > 0 else 0) + k * t, hy + 2 - 2.2 * math.sin(t / 5 * math.pi * 0.9), GOLD[2])
        hooks.append((cx + k * 6 + (1 if k > 0 else 0), hy))
    return hooks

TABLE_HATS = []

# ═════════ 칸 지도 (# 바깥·벽 윗면 · F 벽 면 · . 바닥 · D 문) · 32×36
#  왼쪽 세로 3방: 위 재봉실 A (16×9) · 가운데 큰 홀 B (16×10) · 아래 탈의실 C (16×9) · 방 사이 통로 4칸
#  오른쪽 날개 D (14×10) = 계산대 방 · 홀 B와 이어짐 · 아래 벽 가운데 문 3칸
MAP = (['#' * 32]
       + ['#' + 'F' * 16 + '#' * 15] * 2
       + ['#' + '.' * 16 + '#' * 15] * 9
       + ['#' + 'F' * 6 + '.' * 4 + 'F' * 6 + 'F' * 14 + '#'] * 2
       + ['#' + '.' * 30 + '#'] * 10
       + ['#' + 'F' * 6 + '.' * 4 + 'F' * 6 + '#' * 5 + 'DDD' + '#' * 7]
       + ['#' + 'F' * 6 + '.' * 4 + 'F' * 6 + '#' * 15]
       + ['#' + '.' * 16 + '#' * 15] * 9
       + ['#' * 32])
assert all(len(r) == GW for r in MAP) and len(MAP) == GH, [len(r) for r in MAP]
at = lambda c, r: MAP[r][c] if 0 <= c < GW and 0 <= r < GH else '#'
isfloor = lambda c, r: at(c, r) in '.D'
isroom = lambda c, r: at(c, r) in '.DF'
PL = [C(x) for x in ['3a2218', '4a2c1e', '5a3624', '6a402a', '7a4c32', '8a5a3c']]     # 벽 나무판
VOIDC = C('120c10')

# ═════════ 바닥 (나무 널빤지 · 벽 밑 그늘)
cv = Cv(); PH = 6
for y in range(H):
    for x in range(W): cv.put(x, y, VOIDC)
rows = {}
for py in range(-1, H // PH + 2):
    xs, x = [], -rnd.randint(0, 40)
    while x < W + 60: xs.append(x); x += rnd.randint(30, 66)
    rows[py] = xs
for y in range(H):
    for x in range(W):
        c, r = x // T, y // T
        if not isfloor(c, r): continue
        rr = y // PH; fy = y % PH; xs = rows[rr]
        j = max(i for i in range(len(xs)) if xs[i] <= x); pid = hsh(rr, j)
        v = 0.56 + ((pid % 7) - 3) * 0.035
        g = math.sin((x + (pid % 50)) * 0.09 + fy * 1.7 + math.sin(x * 0.03 + pid) * 2.2)
        if g > 0.86: v -= 0.07
        elif g < -0.92: v += 0.04
        v += (vnoise(x, y, 18, 7) - 0.5) * 0.08
        if fy == 0: v = 0.22
        elif fy == 1: v += 0.05
        if x == xs[j] and fy: v = 0.26
        elif x == xs[j] + 1 and fy: v += 0.05
        ly = y % T
        if at(c, r - 1) == 'F' or at(c, r - 1) == '#': v -= 0.2 * (1 - ly / T) ** 1.4      # 벽 밑 그늘
        if not isfloor(c - 1, r) and x % T < 5: v -= 0.1 * (1 - (x % T) / 5)
        if not isfloor(c + 1, r) and x % T > 10: v -= 0.1 * ((x % T) - 10) / 5
        if at(c, r) == 'D': v += 0.06 * (ly / T)
        cv.put(x, y, rc(FLOOR, ri(FLOOR, v)))
commit(cv, edge=False)

# ═════════ 융단: 재봉실 둥근 융단(자두) · 홀 세로 길(진홍, 위 방 ↔ 아래 방) · 계산대 앞 둥근 융단(진홍) · 탈의실 둥근 융단(청록) · 문 앞 초록 깔개
cv = Cv()
def oval_rug(cx, cy, rx, ry, P, ring=GOLD[2]):
    fill_ell(cv, cx, cy, rx, ry, lambda x, y, nx, ny: ring if 0.78 < nx * nx + ny * ny < 0.86 else (P[0] if nx * nx + ny * ny >= 0.95 else rc(P, 1 + (1 if (nx * nx + ny * ny) < 0.5 else 0) + (1 if (hsh(x // 2, y // 2) % 9 == 0) else 0))))
oval_rug(9 * T, 7.9 * T, 5.4 * T, 2.6 * T, CLOTH['plum'])
oval_rug(24 * T, 20.2 * T, 4.6 * T, 1.9 * T, RED[0:5])
oval_rug(9 * T, 31.4 * T, 4.4 * T, 2.2 * T, CLOTH['teal'])
RX0, RX1 = 7 * T + 3, 11 * T - 4
for y in range(12 * T, 29 * T):   # 가운데 세로 길 (재봉실 통로 → 홀 → 탈의실)
    for x in range(RX0, RX1 + 1):
        e = min(x - RX0, RX1 - x)
        c = RED[1] if e == 0 else GOLD[2] if e == 2 else RED[2] if e in (1, 3) else RED[3]
        m = (y - 12 * T) % 14; cx2 = 9 * T
        if e > 3 and abs(abs(x + 0.5 - cx2) + abs(m - 7) - 5) < 0.8: c = GOLD[2]
        if y >= 29 * T - 2: c = RED[1] if y == 29 * T - 1 else GOLD[2]
        cv.put(x, y, c)
GRN = [C(x) for x in ['1e3a24', '2a4e2e', '3a6638', '4e7e44', '6a9a56']]
for y in range(22 * T + 2, 24 * T):  # 문 앞 초록 깔개
    for x in range(DOOR[0] * T + 1, (DOOR[1] + 1) * T - 1):
        e = min(x - (DOOR[0] * T + 1), ((DOOR[1] + 1) * T - 2) - x, y - (22 * T + 2))
        c = GRN[0] if e == 0 else GRN[3] if e == 2 else GRN[1] if e == 1 else (GRN[2] if ((x // 3 + y // 3) % 2) else GRN[1])
        cv.put(x, y, c)
commit(cv, edge=False)

# ═════════ 벽 면 (나무판 · 의자 띠 · 징두리 판 · 걸레받이) + 벽 윗면 (위에서 본 두꺼운 벽)
cv = Cv()
for r in range(GH):
    for c in range(GW):
        if at(c, r) != 'F': continue
        top = r if at(c, r - 1) != 'F' else r - 1
        capped = isfloor(c, top - 1)                                      # 칸막이 벽 (위가 바닥) → 위에 두께
        for y in range(r * T, r * T + T):
            ly = y - top * T
            for x in range(c * T, c * T + T):
                if capped and ly < 5: col = DW[3] if ly == 4 else DW[1] if ly == 0 else DW[2]
                elif ly < 2: col = DW[1]
                elif ly < 20:
                    pl = (x // 8) % 2; col = PL[3 if pl else 2]
                    if x % 8 == 0: col = PL[1]
                    elif x % 8 == 1: col = PL[4 if pl else 3]
                    if ly < 6: col = rc(PL, (3 if pl else 2) - (6 - ly) // 2)
                    if hsh(x, y // 3) % 23 == 0: col = PL[1]
                elif ly == 20: col = DW[5]
                elif ly == 21: col = DW[3]
                elif ly < 29:
                    px_ = x % 16; col = DW[3]
                    if 2 <= px_ <= 13 and 23 <= ly <= 27: col = DW[4] if (px_ == 2 or ly == 23) else DW[2] if (px_ == 13 or ly == 27) else DW[3]
                elif ly < 31: col = DW[1]
                else: col = DW[0]
                if not isroom(c - 1, r) and x % T < 2: col = DW[1]
                if not isroom(c + 1, r) and x % T > 13: col = DW[1]
                if isfloor(c - 1, r) and x % T < 3: col = DW[4] if x % T == 2 else DW[1]      # 문틀 (칸막이 끝)
                if isfloor(c + 1, r) and x % T > 12: col = DW[2] if x % T == 13 else DW[1]
                cv.put(x, y, col)
def band_px(i): return [DW[0], DW[1], DW[1], DW[2], DW[2], DW[4]][i]
for r in range(GH):
    for c in range(GW):
        if isroom(c, r): continue
        x0, y0 = c * T, r * T
        for i in range(6):
            if isroom(c + 1, r): [cv.put(x0 + T - 6 + i, y, band_px(i)) for y in range(y0, y0 + T)]
            if isroom(c - 1, r): [cv.put(x0 + 5 - i, y, band_px(i)) for y in range(y0, y0 + T)]
            if isroom(c, r + 1): [cv.put(x, y0 + T - 6 + i, band_px(i)) for x in range(x0, x0 + T)]
            if isroom(c, r - 1): [cv.put(x, y0 + 5 - i, band_px(i)) for x in range(x0, x0 + T)]
        for (dx, dy) in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
            if isroom(c + dx, r + dy) and not isroom(c + dx, r) and not isroom(c, r + dy):
                for j in range(6):
                    for i in range(6):
                        xx = x0 + (T - 6 + i if dx > 0 else 5 - i); yy = y0 + (T - 6 + j if dy > 0 else 5 - j)
                        cv.put(xx, yy, band_px(min(i, j)))
for x in (DOOR[0] * T - 1, (DOOR[1] + 1) * T):   # 문틀
    for y in range(DOOR_ROW * T, DOOR_ROW * T + T): cv.put(x, y, GOLD[2] if y > DOOR_ROW * T + 1 else GOLD[3])
commit(cv, edge=False)

# ═════════ 벽 장식
#  재봉실 벽(y 16~47): 창 · 모자 선반 2단 · 촛대 · 천 두루마리 칸 · 촛대 · 모자 선반 2단 · 창
#  홀 벽(y 192~223): 액자 · 촛대 | 통로 | 촛대 · 액자  +  계산대 방 벽: 창 · 선반 2단 · 큰 금 거울 · 선반 2단 · 창
#  탈의실 벽(y 384~415): 탈의 칸 사이 촛대 · 통로 옆 갈고리 옷
AW_Y, HW_Y, CW_Y = 1 * T, 12 * T, 24 * T          # 벽 면 꼭대기
WINS = [(3 * T, AW_Y + 4, 18, 22), (15 * T, AW_Y + 4, 18, 22), (19 * T, HW_Y + 6, 14, 18), (29 * T, HW_Y + 6, 14, 18)]
cv = Cv(); [arch_window(cv, *w) for w in WINS]; commit(cv, edge=True)
cv = Cv(); [curtains(cv, *w) for w in WINS]; commit(cv, edge=True)
cv = Cv(); SHELVES = []
for (x0, x1, y) in ((4 * T + 6, 6 * T + 14, AW_Y + 9), (4 * T + 6, 6 * T + 14, AW_Y + 21), (11 * T + 2, 13 * T + 10, AW_Y + 9), (11 * T + 2, 13 * T + 10, AW_Y + 21),
                    (20 * T + 2, 22 * T + 14, HW_Y + 10), (20 * T + 2, 22 * T + 14, HW_Y + 21), (25 * T + 2, 27 * T + 14, HW_Y + 10), (25 * T + 2, 27 * T + 14, HW_Y + 21)):
    shelf(cv, x0, x1, y); SHELVES.append([(x0 + x1) / 2, y])
commit(cv, edge=True)
cv = Cv(); mirror_arch(cv, 24 * T, HW_Y + 8, 16, 18); commit(cv, edge=True)
cv = Cv()
for (sx, sy) in ((7.5 * T, AW_Y + 6), (10.5 * T, AW_Y + 6), (5.5 * T, HW_Y + 6), (12.5 * T, HW_Y + 6), (3.5 * T, CW_Y + 6), (14.5 * T, CW_Y + 6)): CANDLES += candelabra(cv, round(sx), sy)
commit(cv, edge=True)
cv = Cv()   # 천 두루마리 칸 (재봉실 벽 가운데)
bx0, bx1, by0, by1 = 9 * T - 14, 9 * T + 14, AW_Y + 2, AW_Y + 30
for y in range(by0, by1 + 1):
    for x in range(bx0, bx1 + 1):
        e = min(x - bx0, bx1 - x)
        cv.put(x, y, DW[4] if e < 1 else DW[2] if (y - by0) % 9 == 0 else DW[1])
cols_ = ['red', 'teal', 'mustard', 'plum', 'cream', 'olive', 'navy', 'red', 'teal']
for i in range(9):
    rr, cc = i // 3, i % 3; cx_ = bx0 + 5 + cc * 9; cy_ = by0 + 5 + rr * 9
    P = CLOTH[cols_[i]]
    fill_ell(cv, cx_, cy_, 3.6, 3.4, lambda x, y, nx, ny, P=P: rc(P, ri(P, 0.8 - 0.35 * nx - 0.35 * ny)))
    cv.put(cx_, cy_, P[0])
commit(cv, edge=True)
cv = Cv()   # 홀 벽 액자 (옷 그림) · 탈의실 벽 갈고리 옷
def frame(cv, cx, cy, w, h, P):
    for y in range(int(cy - h / 2), int(cy + h / 2) + 1):
        for x in range(int(cx - w / 2), int(cx + w / 2) + 1):
            e = min(x - (cx - w / 2), (cx + w / 2) - x, y - (cy - h / 2), (cy + h / 2) - y)
            cv.put(x, y, GOLD[3] if e < 1 else GOLD[1] if e < 2 else CREAM[4])
    for y in range(int(cy - h / 2) + 3, int(cy + h / 2) - 2):   # 드레스 실루엣
        u = (y - (cy - h / 2) - 3) / (h - 5); wd = 1.5 + u * (w / 2 - 3.5)
        for x in range(int(cx - wd), int(cx + wd) + 1): cv.put(x, y, rc(P, 2 + (1 if x < cx else 0)))
frame(cv, 3 * T, HW_Y + 14, 12, 14, CLOTH['red']); frame(cv, 15 * T, HW_Y + 14, 12, 14, CLOTH['teal'])
for (hx, P) in ((6.4 * T, CLOTH['mustard']), (11.6 * T, CLOTH['plum'])):
    cv.put(hx, CW_Y + 9, GOLD[3]); cv.put(hx, CW_Y + 10, GOLD[2])
    for y in range(CW_Y + 11, CW_Y + 24):
        u = (y - CW_Y - 11) / 13; wd = 2 + u * 2.5
        for x in range(int(hx - wd), int(hx + wd) + 1): cv.put(x, y, rc(P, 3 - (1 if x > hx else 0)))
commit(cv, edge=True)

# ═════════ 가구 (부분 = 사람과 앞뒤 정렬 · base = 발 줄)
def sewing_table(cv, x0, x1, by):
    top = by - 10
    shadow_ell(cv, (x0 + x1) / 2 + 3, by, (x1 - x0) / 2 + 3, 2.6)
    for y in range(top, top + 5):
        for x in range(x0, x1 + 1): cv.put(x, y, DW[5] if y == top else DW[4] if y < top + 3 else DW[3])
    for x in (x0 + 1, x1 - 2):
        for y in range(top + 5, by): cv.put(x, y, DW[3]); cv.put(x + 1, y, DW[2])
    for x in range(x0 + 2, x1 - 1): cv.put(x, top + 5, DW[1])
    mx = x0 + 10   # 재봉틀 (검은 몸 + 금 줄)
    for y in range(top - 9, top):
        for x in range(mx - 6, mx + 8):
            arm = y < top - 5 and x > mx - 2 and x < mx + 8
            col_ = y >= top - 3 or arm or x < mx - 2
            if col_: cv.put(x, y, C('2a2a34') if (x + y) % 5 else C('3a3a48'))
    for x in range(mx - 6, mx + 8): cv.put(x, top - 6, GOLD[3])
    cv.put(mx + 6, top - 3, CREAM[5]); cv.put(mx + 6, top - 2, C('9aa0b0'))
    fill_ell(cv, x1 - 6, top - 2, 2, 2, lambda x, y, nx, ny: RED[4])   # 실패
    fill_ell(cv, x1 - 11, top - 2, 2, 2, lambda x, y, nx, ny: CLOTH['teal'][3])
def vanity(cv, x0, x1, by):  # 화장대 + 둥근 거울
    top = by - 9
    shadow_ell(cv, (x0 + x1) / 2 + 3, by, (x1 - x0) / 2 + 3, 2.4)
    for y in range(top, by):
        for x in range(x0, x1 + 1):
            c = DW[5] if y == top else DW[4] if y < top + 2 else DW[3]
            if y > top + 2 and (x - x0) % 8 == 0: c = DW[2]
            if y == top + 5 and (x - x0) % 8 == 4: c = GOLD[3]
            cv.put(x, y, c)
    cx = (x0 + x1) / 2
    fill_ell(cv, cx, top - 9, 7, 8, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.7 - 0.35 * nx - 0.3 * ny)))
    fill_ell(cv, cx, top - 9, 5, 6, lambda x, y, nx, ny: rc(MIRR, ri(MIRR, 0.6 - 0.25 * ny + (0.3 if 0 <= (nx * 6 + ny * 5 + 2) % 7 < 1.2 else 0))))
    fill_ell(cv, x0 + 4, top - 1, 1.5, 1.5, lambda x, y, nx, ny: C('d888c0'))   # 향수병
    for y in range(top - 4, top): cv.put(x1 - 4, y, CREAM[4])
def long_bench(cv, x0, x1, by):  # 긴 벨벳 의자
    shadow_ell(cv, (x0 + x1) / 2 + 3, by, (x1 - x0) / 2 + 3, 2.2)
    for y in range(by - 9, by - 2):
        for x in range(x0, x1 + 1):
            u = (y - (by - 9)) / 7
            c = rc(RED, ri(RED, 0.82 - 0.4 * u)) if y < by - 5 else rc(RED, ri(RED, 0.45 - 0.2 * u))
            if y == by - 9 and (x == x0 or x == x1): continue
            cv.put(x, y, c)
    for bx in range(x0 + 5, x1 - 3, 7): cv.put(bx, by - 7, RED[1])
    for x in (x0 + 1, x1 - 1):
        for y in range(by - 2, by): cv.put(x, y, GOLD[2])
def part(k, base, fn, *a):
    cv = Cv(); r = fn(cv, *a); commit(cv, k, base); return r

# ─ 재봉실 A (칸 1~16 · 줄 3~11)
part('sewL', 4.2, sewing_table, T + 4, 4 * T - 2, 4 * T + 2)
part('sewR', 4.2, sewing_table, 14 * T + 2, 17 * T - 4, 4 * T + 2)
part('vanity', 4.15, vanity, 4 * T + 4, 6 * T - 2, 4 * T + 1)
part('hatboxA', 3.9, hatboxes, 12 * T + 8, 4 * T - 2)
part('tableL', 8.0, round_table, 2.5 * T, 8 * T, 12, 9, CLOTH['cream'])
part('tableR', 8.0, round_table, 15.5 * T, 8 * T, 12, 9, CLOTH['mustard'])
part('poufL', 9.2, cushion_pouf, 2.5 * T, 9 * T + 4, 5, 5)
part('poufR', 9.2, cushion_pouf, 15.5 * T, 9 * T + 4, 5, 5)
part('wardL', 11.9, wardrobe, T + 2, 4 * T - 2, 12 * T - 2, 34)
part('wardR', 11.9, wardrobe, 14 * T + 2, 17 * T - 2, 12 * T - 2, 34)
FLOOR_CANDLES = []
for (x, by) in ((6 * T + 8, 12 * T - 4), (11 * T + 8, 12 * T - 4), (6 * T + 8, 15 * T - 4), (11 * T + 8, 15 * T - 4), (6 * T + 8, 24 * T - 4), (11 * T + 8, 24 * T - 4), (21 * T + 8, 24 * T - 4), (25 * T + 8, 24 * T - 4)):
    FLOOR_CANDLES.append([[round(a, 1), round(b, 1)] for a, b in part('cand%d' % len(FLOOR_CANDLES), by / T - 0.1, floor_candelabra, round(x), by)])
# ─ 큰 홀 B (칸 1~16 · 줄 14~23)
part('plantB1', 14.9, plant, 1 * T + 8, 15 * T - 2)
part('plantB2', 14.9, plant, 16 * T + 8, 15 * T - 2, False)
part('rackL1', 16.95, rack, 3 * T + 4, 6 * T - 4, 17 * T - 2, ['red', 'cream', 'teal', 'mustard', 'plum'])
part('rackR1', 16.95, rack, 12 * T + 4, 15 * T - 4, 17 * T - 2, ['navy', 'olive', 'red', 'cream', 'teal'])
part('rackL2', 20.95, rack, 3 * T + 4, 6 * T - 4, 21 * T - 2, ['plum', 'mustard', 'navy', 'red', 'olive'])
part('rackR2', 20.95, rack, 12 * T + 4, 15 * T - 4, 21 * T - 2, ['teal', 'red', 'plum', 'mustard', 'cream'])
part('hatboxB', 23.9, hatboxes, 1 * T + 8, 24 * T - 2)
part('plantB3', 23.9, plant, 16 * T + 8, 24 * T - 2)
# ─ 계산대 방 D (칸 17~30 · 줄 14~23)
cv = Cv(); stadium_counter(cv, 19 * T + 2, 29 * T - 2, 16 * T, 7, 11)
for (bx, P) in ((20 * T + 4, CLOTH['teal']), (20 * T + 10, CLOTH['cream']), (20 * T + 16, CLOTH['plum'])):   # 갠 옷
    for y in range(16 * T - 1, 16 * T + 4):
        for x in range(bx - 3, bx + 3): cv.put(x, y, rc(P, 3 if (y % 2) else 2))
fill_ell(cv, 28 * T - 2, 16 * T + 1, 4, 2.5, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.8 - 0.3 * nx - 0.3 * ny)))   # 금 계산기
for x in range(28 * T - 5, 28 * T + 2): cv.put(x, 16 * T - 2, GOLD[2])
for hx in (22 * T, 26 * T): hat_stand(cv, hx, 16 * T - 3); TABLE_HATS.append([hx, 16 * T - 4])
commit(cv, 'counter', 17.25)
TREE_HATS = [part('hattree0', 15.9, hat_tree, 17 * T + 8, 16 * T - 2), part('hattree1', 15.9, hat_tree, 30 * T + 8, 16 * T - 2)]
part('mirrorL', 18.9, stand_mirror, 17 * T + 8, 19 * T - 2)
part('mirrorR', 18.9, stand_mirror, 30 * T + 8, 19 * T - 2)
part('plantD', 23.9, plant, 30 * T + 8, 24 * T - 2)
part('poufD1', 21.1, cushion_pouf, 18 * T + 8, 22 * T, 5, 5)
part('poufD2', 21.1, cushion_pouf, 29 * T + 8, 22 * T, 5, 5)
# ─ 탈의실 C (칸 1~16 · 줄 26~34)
for i, (x0, x1) in enumerate(((T + 2, 3 * T - 2), (4 * T + 2, 6 * T - 2), (12 * T + 2, 14 * T - 2), (15 * T + 2, 17 * T - 2))):
    part('booth%d' % i, 27.9, booth, x0, x1, 28 * T - 2, 40)
part('benchL', 30.9, long_bench, 1 * T + 3, 4 * T - 3, 31 * T - 2)
part('benchR', 30.9, long_bench, 14 * T + 3, 17 * T - 3, 31 * T - 2)
part('tableC', 32.0, round_table, 9 * T, 32 * T, 13, 10, CLOTH['plum'])
part('poufC1', 32.2, cushion_pouf, 6.5 * T, 32 * T + 4, 5, 5)
part('poufC2', 32.2, cushion_pouf, 11.5 * T, 32 * T + 4, 5, 5)
part('mirrorC1', 34.9, stand_mirror, 1 * T + 8, 35 * T - 2)
part('mirrorC2', 34.9, stand_mirror, 16 * T + 8, 35 * T - 2)

# ═════════ 막힘 격자 (0 길 · 1 막힘 · D 문)
G = [[0 if at(c, r) == '.' else ('D' if at(c, r) == 'D' else 1) for c in range(GW)] for r in range(GH)]
def B(x0, y0, x1, y1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): G[y][x] = 1
B(1, 3, 3, 3); B(14, 3, 16, 3); B(4, 3, 5, 3); B(12, 3, 12, 3)   # 재봉틀 2 · 화장대 · 모자 상자
B(1, 7, 3, 7); B(14, 7, 16, 7); B(2, 9, 2, 9); B(15, 9, 15, 9)   # 둥근 탁자 2 · 둥근 의자 2
B(1, 11, 3, 11); B(14, 11, 16, 11)                               # 장식장 2
for (x, by) in ((6, 11), (11, 11), (6, 14), (11, 14), (6, 23), (11, 23), (21, 23), (25, 23)): B(x, by, x, by)   # 큰 촛대 8
B(1, 14, 1, 14); B(16, 14, 16, 14)                               # 홀 화분
B(3, 16, 5, 16); B(12, 16, 14, 16); B(3, 20, 5, 20); B(12, 20, 14, 20)   # 옷걸이 4
B(1, 23, 1, 23); B(16, 23, 16, 23)                               # 모자 상자 · 화분
B(19, 15, 28, 16); B(27, 17, 27, 17)                             # 계산대 · 실크 (계산대 오른쪽 앞, 금 계산기 옆 · 12/11: 뒤에선 몸이 가려져서 옮김)
B(17, 15, 17, 15); B(30, 15, 30, 15); B(17, 18, 17, 18); B(30, 18, 30, 18); B(30, 23, 30, 23)   # 모자 걸이 2 · 거울 2 · 화분
B(18, 21, 18, 21); B(29, 21, 29, 21)                             # 둥근 의자 2
B(1, 26, 2, 27); B(4, 26, 5, 27); B(12, 26, 13, 27); B(15, 26, 16, 27)   # 탈의 칸 4
B(1, 30, 3, 30); B(14, 30, 16, 30)                               # 긴 의자 2
B(8, 31, 9, 32); B(6, 32, 6, 32); B(11, 32, 11, 32)              # 둥근 탁자 · 둥근 의자 2
B(1, 34, 1, 34); B(16, 34, 16, 34)                               # 서 있는 거울 2
MANNEQ = [[5.5, 8.6], [7.5, 7.2], [10.5, 7.2], [12.5, 8.6],      # 재봉실: 자두 융단 위 반원
          [4.5, 18.7], [13.5, 18.7], [1.5, 18.7], [16.5, 18.7],  # 홀: 옷걸이 사이
          [20.5, 20.6], [27.5, 20.6],                            # 계산대 방: 융단 양끝
          [5.5, 34.6], [12.5, 34.6]]                             # 탈의실: 아래
for (mx, my) in MANNEQ: G[int(my)][int(mx)] = 1
grid = ''.join(''.join(str(c) for c in row) for row in G)

# ═════════ 그림 묶기: [바닥 전체] + 부분들 (세로로 쌓음)
atlas_parts = [('floor', BG, None, 0, 0)]
for (k, im, base) in PARTS:
    bb = im.getbbox()
    if not bb: continue
    atlas_parts.append((k, im.crop(bb), base, bb[0], bb[1]))
AW = max(p[1].width for p in atlas_parts); AH = sum(p[1].height + 1 for p in atlas_parts)
atlas = Image.new('RGBA', (AW, AH), (0, 0, 0, 0)); meta_parts = []; sy = 0
for (k, im, base, dx, dy) in atlas_parts:
    atlas.paste(im, (0, sy)); meta_parts.append({'k': k, 'sy': sy, 'w': im.width, 'h': im.height, 'dx': dx, 'dy': dy, 'base': base}); sy += im.height + 1
os.makedirs(OUT, exist_ok=True)
atlas.save(os.path.join(OUT, 'shop_in.png'))
meta = {'w': GW, 'h': GH, 'door': list(DOOR), 'doorRow': DOOR_ROW, 'enter': [(DOOR[0] + DOOR[1]) // 2, DOOR_ROW - 2], 'parts': meta_parts, 'shelves': SHELVES, 'tableHats': TABLE_HATS,
        'treeHats': [[list(map(float, h)) for h in hs] for hs in TREE_HATS], 'mannequins': MANNEQ, 'silk': [27.5, 17.9], 'mirror': [24 * T, HW_Y + 12],
        'candles': [[round(a, 1), round(b, 1)] for a, b in CANDLES], 'floorCandles': FLOOR_CANDLES, 'grid': grid}
json.dump(meta, open(os.path.join(OUT, 'shop_in_meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
pv = Image.new('RGBA', (W, H), C('17131f')); pv.alpha_composite(BG)
for (k, im, base) in sorted(PARTS, key=lambda p: p[2]): pv.alpha_composite(im)
pv.resize((W * 2, H * 2), Image.NEAREST).save(os.path.join(OUT, 'preview.png'))
g2 = pv.copy(); px = g2.load()
for y in range(GH):
    for x in range(GW):
        if G[y][x] != 0:
            for yy in range(y * T, y * T + T):
                for xx in range(x * T, x * T + T):
                    if (xx + yy) % 4 == 0: px[xx, yy] = (255, 60, 60, 255) if G[y][x] == 1 else (60, 255, 120, 255)
for (mx, my) in MANNEQ:   # 마네킹 자리 (게임이 그림) 표시
    for yy in range(int(my * T) - 22, int(my * T)):
        for xx in range(int(mx * T) - 5, int(mx * T) + 5): px[xx, yy] = (240, 220, 120, 255)
g2.resize((W * 2, H * 2), Image.NEAREST).save(os.path.join(OUT, 'preview_grid.png'))
print('atlas', atlas.size, 'parts', len(meta_parts), 'candles', len(CANDLES), len(FLOOR_CANDLES), 'floor tiles', sum(1 for ch in grid if ch == '0'))
