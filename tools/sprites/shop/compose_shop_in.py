# 꾸미기 가게 실내 (23×19칸 · 12/10 밤: 가운데 길 3칸, 16px 그림 → 게임에서 2배) · 12/10 밤 다시 그림
# 사용자: "꾸미기 상점 크게크게 · 바닥 나무 재질로" + "내가 준 이미지(좀비고 실내 호텔 화면)·좀비고 공부한 것 늘 염두"
#  → 참고 그림에서 '느낌'만: 어두운 방 + 벽 촛대의 따뜻한 빛 웅덩이 · 진홍 벨벳 · 무늬 융단 · 나무 바닥 · 두꺼운 어두운 벽 윗면
#  → MAKER_STUDY 원칙: 벽 2~3칸 + 윗장식 · 벽 밑 바닥 1칸 어둡게 · 방 하나에 주인공 하나(가운데 축 끝 계산대+실크) · 좌우 대칭 ·
#     가운데 길은 비우고 가구는 벽에 · 나무 바닥은 외곽선 대신 가장자리 어둡게 · 빛은 왼쪽 위 · 강조색 1가족(진홍+금) · 조명은 게임에서 따로 덮음
#  → 12/10 "안 네모나게": 둥근 탁자·둥근 융단·곡선 커튼·둥근 모자 상자·둥근 끝 계산대
# 픽셀은 하나도 가져오지 않고 전부 코드로 직접 그림.
# 실행: python3 compose_shop_in.py <출력 폴더> → shop_in.png(세로로 쌓은 부분 그림) · shop_in_meta.json · preview.png
import sys, os, json, math, random
from PIL import Image, ImageFilter, ImageChops

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
T = 16; GW, GH = 23, 19; W, H = GW * T, GH * T   # 12/10: "좀 더 세로로 길게" → 15 → 19줄 · "가운데가 2칸이라 불편 → 3칸" → 22 → 23칸 (홀수 = 가운데 한 줄)
DOOR = (10, 12)            # 아래 벽 가운데 3칸 (문 · 길 융단 · 계산대 앞 통로)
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
def commit(cv, k=None, base=None, edge=True, col=OUTL):
    if edge: outline(cv, col)
    BG.alpha_composite(cv.im)
    if k: PARTS.append((k, cv.im.copy(), base))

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

# ═════════ 바닥 (나무 널빤지 · 가장자리 어둡게 · 벽 밑 1칸 그늘)
FX0, FX1, FY0, FY1 = T, W - T, 3 * T, H - T
def vnoise(x, y, sc, seed):
    gx, gy = x / sc, y / sc; x0, y0 = int(math.floor(gx)), int(math.floor(gy)); fx, fy = gx - x0, gy - y0
    def r(a, b): return (hsh(a, b, seed) % 1000) / 1000.0
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * sx; b = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * sx
    return a + (b - a) * sy
cv = Cv(); PH = 6
rows = {}
for py in range(FY0 // PH - 1, H // PH + 2):  # 널빤지 줄마다 이음새 자리
    xs, x = [], FX0 - rnd.randint(0, 40)
    while x < W + 60: xs.append(x); x += rnd.randint(30, 66)
    rows[py] = xs
for y in range(FY0, H):
    for x in range(FX0, FX1):
        if y >= FY1 and not (DOOR[0] * T <= x < (DOOR[1] + 1) * T): continue
        r = y // PH; fy = y % PH; xs = rows[r]
        j = max(i for i in range(len(xs)) if xs[i] <= x); pid = hsh(r, j)
        v = 0.56 + ((pid % 7) - 3) * 0.035                       # 널빤지마다 톤
        g = math.sin((x + (pid % 50)) * 0.09 + fy * 1.7 + math.sin(x * 0.03 + pid) * 2.2)   # 결
        if g > 0.86: v -= 0.07
        elif g < -0.92: v += 0.04
        v += (vnoise(x, y, 18, 7) - 0.5) * 0.08
        if fy == 0: v = 0.22                                     # 줄 이음새
        elif fy == 1: v += 0.05                                  # 이음새 아래 살짝 밝게
        if x == xs[j] and fy: v = 0.26                           # 끝 이음새
        elif x == xs[j] + 1 and fy: v += 0.05
        kx, ky = (pid >> 8) % 44, (pid >> 4) % PH                # 옹이 (드물게)
        if pid % 5 == 0 and fy and abs(x - xs[j] - 6 - kx) <= 1 and abs(fy - 3) <= 0 and ky < 3: v -= 0.12
        # 가장자리 어둡게 (외곽선 대신) · 벽 밑 1칸 그늘
        if y < FY0 + T: v -= 0.2 * (1 - (y - FY0) / T) ** 1.4
        if x < FX0 + 6: v -= 0.1 * (1 - (x - FX0) / 6)
        if x >= FX1 - 6: v -= 0.1 * (1 - (FX1 - 1 - x) / 6)
        if FY1 - 4 <= y < FY1: v -= 0.06 * (y - FY1 + 5) / 4
        dx, dy = (x - W / 2) / (W / 2), (y - (FY0 + FY1) / 2) / ((FY1 - FY0) / 2)
        v -= 0.05 * (dx * dx + dy * dy)                          # 가운데가 조금 밝게
        cv.put(x, y, rc(FLOOR, ri(FLOOR, v)))
commit(cv, edge=False)

# ═════════ 융단: 가운데 둥근 융단(포도주색 무늬 + 금 고리) + 문 → 융단 → 계산대 진홍 길 융단
RCX, RCY, RRX, RRY = W / 2, 10.6 * T, 5.5 * T, 2.8 * T
cv = Cv()
def runner(y0, y1, round_top, round_bot):
    x0, x1 = DOOR[0] * T + 1, (DOOR[1] + 1) * T - 1
    for y in range(y0, y1):
        for x in range(x0, x1):
            u = (x + 0.5 - x0) / (x1 - x0)
            if round_top and y < y0 + 4 and ((u - 0.5) ** 2 * 4 + ((y0 + 4 - y) / 4) ** 2) > 1: continue
            if round_bot and y >= y1 - 4 and ((u - 0.5) ** 2 * 4 + ((y - y1 + 4) / 4) ** 2) > 1: continue
            e = min(x - x0, x1 - 1 - x)
            if e == 0: c = RED[1]
            elif e == 2: c = GOLD[2] if (y // 2) % 3 else GOLD[3]
            elif e == 1 or e == 3: c = RED[2]
            else:
                c = RED[3]; m = (y - y0) % 14; cx2 = (x0 + x1) / 2
                if abs(abs(x + 0.5 - cx2) + abs(m - 7) - 4) < 0.8: c = GOLD[2]        # 마름모 무늬
                elif abs(x + 0.5 - cx2) + abs(m - 7) < 2: c = RED[5]
            cv.put(x, y, c)
runner(int(RCY + RRY) - 6, H, False, False)
runner(5 * T + 4, int(RCY - RRY) + 6, True, False)
for y in range(int(RCY - RRY) - 2, int(RCY + RRY) + 3):
    for x in range(int(RCX - RRX) - 2, int(RCX + RRX) + 3):
        dx, dy = (x + 0.5 - RCX) / RRX, (y + 0.5 - RCY) / RRY; d = math.sqrt(dx * dx + dy * dy)
        if d > 1: continue
        if d > 0.94: c = RED[1]
        elif d > 0.89: c = GOLD[2] if (int(math.atan2(dy, dx) * 18) % 3) else GOLD[3]
        elif d > 0.84: c = RED[3]
        elif d > 0.8: c = GOLD[1]
        else:
            c = WINE[2]
            a = math.atan2(dy, dx); petal = 0.2 + 0.16 * abs(math.cos(a * 4)) ** 0.6   # 가운데 8잎 꽃
            if d < 0.07: c = GOLD[3]
            elif d < 0.11: c = RED[5]
            elif d < petal - 0.04: c = RED[4] if abs(math.sin(a * 4)) > 0.25 else RED[3]
            elif d < petal: c = GOLD[2]
            elif 0.52 < d < 0.55: c = GOLD[1]
            elif 0.6 < d < 0.74 and abs(((a / (2 * math.pi)) * 24) % 1 - 0.5) < 0.16 and abs(d - 0.67) < 0.04: c = GOLD[2]   # 점 고리
            elif 0.36 < d < 0.5 and abs(math.cos(a * 8)) > 0.93: c = WINE[4]
            elif (hsh(x // 2, y // 2) % 11 == 0): c = WINE[3]
        cv.put(x, y, c)
commit(cv, edge=False)
# 융단 가장자리 술 (문 쪽 끝)

# ═════════ 벽 (뒤 벽 3칸: 윗면 · 벽지 · 의자 띠 · 징두리 판 · 걸레받이) + 옆·아래 벽 윗면
cv = Cv()
for y in range(0, 3 * T):
    for x in range(T, W - T):
        if y <= 1: c = DW[1]
        elif y <= 4: c = DW[3] if y < 4 else DW[2]
        elif y == 5: c = GOLD[2] if (x // 3) % 4 else GOLD[3]
        elif y == 6: c = DW[1]
        elif y < 35:
            st = (x // 7) % 2; c = WALLP[3 if st else 2]
            if y < 10: c = rc(WALLP, (3 if st else 2) - (10 - y) // 2)                  # 윗면 밑 그늘
            m, n = (x + 7 * ((y // 14) % 2)) % 14, (y - 7) % 14                         # 작은 금빛 무늬 (마름모 꽃)
            if abs(m - 7) + abs(n - 7) == 2 and y >= 10: c = rc(WALLP, 4)
            if m == 7 and n == 7 and y >= 10: c = GOLD[1]
        elif y == 35: c = DW[4]
        elif y == 36: c = DW[5]
        elif y == 37: c = DW[3]
        elif y < 46:
            px = (x - T) % 24; c = DW[3]
            if 3 <= px <= 20 and 39 <= y <= 43:                                           # 둥근 모서리 판
                cnr = (px in (3, 20)) and y in (39, 43)
                if not cnr: c = DW[4] if (px == 3 or y == 39) else DW[2] if (px == 20 or y == 43) else DW[3]
        elif y == 46: c = DW[2]
        else: c = DW[1]
        if x < T + 3 and 6 < y < 46: c = rc(WALLP if y < 35 else DW, 1)                  # 안쪽 모서리 어두운 띠
        if x >= W - T - 3 and 6 < y < 46: c = rc(WALLP if y < 35 else DW, 1)
        cv.put(x, y, c)
def cap_px(x, y, inner):   # 벽 윗면 (위에서 본 두꺼운 어두운 벽)
    if inner == 0: return DW[3]
    if inner == 1: return DW[2]
    return DW[1] if (hsh(x // 4, y // 4) % 5) else DW[0]
for y in range(0, H):
    for x in list(range(0, T)) + list(range(W - T, W)):
        inner = (T - 1 - x) if x < T else (x - (W - T))
        cv.put(x, y, cap_px(x, y, inner))
for y in range(H - T, H):
    for x in range(T, W - T):
        if DOOR[0] * T <= x < (DOOR[1] + 1) * T: continue
        cv.put(x, y, cap_px(x, y, y - (H - T)))
for y in range(H - T, H):   # 문틀 (양옆 기둥 끝)
    for x in (DOOR[0] * T - 1, (DOOR[1] + 1) * T): cv.put(x, y, GOLD[2] if y > H - T + 1 else GOLD[3])
for y in range(0, 3 * T):   # 옆 벽 윗면 위 끝 둥글게 정리
    pass
commit(cv, edge=False)

# ═════════ 뒤 벽 장식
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
cv = Cv()
for wx in (2.5 * T, W - 2.5 * T):
    arch_window(cv, wx, 10, 24, 24)
commit(cv, edge=True)
cv = Cv()
for wx in (2.5 * T, W - 2.5 * T): curtains(cv, wx, 10, 24, 24)
commit(cv, edge=True)
cv = Cv()
SHELVES = []
for (x0, x1) in ((5 * T + 1, 8 * T - 2), (15 * T + 1, 18 * T - 2)):
    for y in (20, 31): shelf(cv, x0, x1, y); SHELVES.append([(x0 + x1) / 2, y])
commit(cv, edge=True)
cv = Cv(); mirror_arch(cv, W / 2, 10, 30, 32); commit(cv, edge=True)
cv = Cv()
for sx in (4.5 * T, 9 * T - 2, 14 * T + 2, W - 4.5 * T): CANDLES += candelabra(cv, round(sx), 14)
commit(cv, edge=True)

# ═════════ 가구 (부분마다 따로 → 게임에서 사람과 앞뒤 정렬)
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

TABLE_HATS, TREE_HATS = [], []
# 계산대 (가운데 축 끝 주인공 · 실크는 뒤 3줄)
cv = Cv(); stadium_counter(cv, 8 * T + 6, 15 * T - 6, 4 * T + 3, 7, 11)
for (ix, iy, kind) in ((9 * T + 4, 4 * T + 4, 'bell'), (13 * T + 8, 4 * T + 3, 'box'), (14 * T - 2, 4 * T + 5, 'rose'), (10 * T, 4 * T + 6, 'roll')):
    if kind == 'bell':
        fill_ell(cv, ix, iy + 1, 2.4, 2, lambda x, y, nx, ny: rc(GOLD, ri(GOLD, 0.8 - 0.4 * nx - 0.3 * ny))); cv.put(ix, iy - 1, GOLD[4])
    elif kind == 'box':
        for y in range(iy - 3, iy + 2):
            for x in range(ix - 3, ix + 4): cv.put(x, y, GOLD[3] if y == iy - 3 else GOLD[2] if x < ix + 2 else GOLD[1])
        cv.put(ix, iy - 1, DW[1])
    elif kind == 'rose':
        for y in range(iy - 4, iy + 2): cv.put(ix, y, MIRR[5] if y > iy - 2 else LEAF[3])
        fill_ell(cv, ix, iy - 5, 1.6, 1.6, lambda x, y, nx, ny: RED[5 if nx < 0 else 4])
    else:
        for k, g in enumerate(['teal', 'mustard', 'plum']):
            for x in range(ix - 5, ix + 5): cv.put(x, iy - k * 2, rc(CLOTH[g], 3)); cv.put(x, iy - k * 2 + 1, rc(CLOTH[g], 2))
commit(cv, 'counter', 5)
# 뒤 왼쪽 장식장 · 뒤 오른쪽 탈의실
cv = Cv(); wardrobe(cv, T + 2, 4 * T - 4, 5 * T - 1, 34); commit(cv, 'wardrobe', 5)
cv = Cv(); booth(cv, W - 4 * T + 3, W - T - 2, 6 * T - 1, 44); commit(cv, 'booth', 6)
# 왼쪽 옷걸이 2 · 오른쪽 거울 · 모자 걸이
cv = Cv(); rack(cv, T + 3, 4 * T - 3, 8 * T - 1, ['red', 'cream', 'teal', 'mustard', 'plum']); commit(cv, 'rackA', 8)
cv = Cv(); rack(cv, T + 3, 4 * T - 3, 11 * T - 1, ['navy', 'olive', 'red', 'cream', 'teal']); commit(cv, 'rackB', 11)
cv = Cv(); rack(cv, T + 3, 4 * T - 3, 14 * T - 1, ['plum', 'mustard', 'navy', 'red', 'cream']); commit(cv, 'rackC', 14)
cv = Cv(); stand_mirror(cv, W - 2.5 * T, 8 * T - 1); commit(cv, 'mirror', 8)
cv = Cv(); TREE_HATS = hat_tree(cv, W - 2.5 * T, 11 * T - 1); commit(cv, 'hattree', 11)
cv = Cv(); rack(cv, W - 4 * T + 3, W - T - 3, 14 * T - 1, ['teal', 'red', 'olive', 'plum', 'cream']); commit(cv, 'rackD', 14)
# 가운데 양옆 둥근 진열 탁자 (모자 받침 · 모자는 게임에서)
TB = 12 * T - 2
for (k, tx) in (('tableL', 6 * T), ('tableR', 17 * T)):
    cv = Cv(); round_table(cv, tx, TB, 13, 13); hat_stand(cv, tx, TB - 13 - 6); commit(cv, k, 12)
    TABLE_HATS.append([tx - 0.5, TB - 13 - 9])
# 앞 왼쪽 쉼터 (둥근 벨벳 의자 2 + 작은 둥근 나무 탁자) · 앞 오른쪽 모자 상자 · 구석 화분 · 문 옆 큰 촛대
DY = 4 * T
cv = Cv(); tx0, tb0 = 4 * T + 2, 12 * T + 7 + DY
shadow_ell(cv, tx0 + 3, tb0, 7, 2.2)
for y in range(tb0 - 9, tb0): cv.put(tx0, y, DW[4]); cv.put(tx0 + 1, y, DW[2])
fill_ell(cv, tx0 + 0.5, tb0 - 1, 3.5, 1.3, lambda x, y, nx, ny: DW[3])
fill_ell(cv, tx0 + 0.5, tb0 - 10, 7, 3, lambda x, y, nx, ny: rc(DW, ri(DW, 0.9 - 0.25 * nx - 0.3 * ny)))
for x in range(tx0 - 6, tx0 + 8): cv.put(x, tb0 - 10 + round(ell_y(tx0 + 0.5, 7, 3, x)), DW[2])
fill_ell(cv, tx0, tb0 - 12, 2.2, 1.4, lambda x, y, nx, ny: CREAM[5] if ny < 0 else CREAM[3]); cv.put(tx0 + 2, tb0 - 12, CREAM[4])   # 찻잔
commit(cv, 'sidetable', 17)
cv = Cv(); cushion_pouf(cv, 2 * T + 8, 13 * T + 2 + DY, 7, 4); commit(cv, 'poufA', 17)
cv = Cv(); cushion_pouf(cv, 6 * T + 4, 13 * T + 4 + DY, 7, 4); commit(cv, 'poufB', 18)
cv = Cv(); hatboxes(cv, W - 3 * T - 2, 13 * T + 4 + DY); commit(cv, 'hatbox', 18)
cv = Cv(); plant(cv, T + 8, 14 * T - 1 + DY); commit(cv, 'plantL', 18)
cv = Cv(); plant(cv, W - T - 8, 14 * T - 1 + DY); commit(cv, 'plantR', 18)
FLOOR_CANDLES = []
for (k, x) in (('candL', 8 * T + 8), ('candR', 15 * T - 8)):
    cv = Cv(); FLOOR_CANDLES.append([[round(a, 1), round(b, 1)] for a, b in floor_candelabra(cv, round(x), 14 * T - 2 + DY)]); commit(cv, k, 18)

# ═════════ 막힘 격자 (0 길 · 1 막힘 · D 문)
G = [[0] * GW for _ in range(GH)]
def B(x0, y0, x1, y1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): G[y][x] = 1
B(0, 0, GW - 1, 2); B(0, 0, 0, GH - 1); B(GW - 1, 0, GW - 1, GH - 1); B(0, GH - 1, GW - 1, GH - 1)
for dx in range(DOOR[0], DOOR[1] + 1): G[GH - 1][dx] = 'D'
B(8, 3, 14, 4)          # 계산대 + 실크 자리
B(1, 3, 3, 4)           # 장식장
B(19, 3, 21, 5)         # 탈의실
B(6, 3, 6, 4); B(16, 3, 16, 4)       # 마네킹 위 2 (게임에서 그림)
B(6, 14, 6, 15); B(16, 14, 16, 15)   # 마네킹 아래 2
B(1, 7, 3, 7); B(1, 10, 3, 10); B(1, 13, 3, 13)   # 왼쪽 옷걸이 3
B(20, 7, 21, 7); B(20, 10, 21, 10); B(19, 13, 21, 13)   # 거울 · 모자 걸이 · 오른쪽 옷걸이
B(5, 10, 6, 11); B(16, 10, 17, 11)   # 진열 탁자
B(1, 16, 2, 17); B(3, 15, 4, 16); B(6, 16, 6, 17)   # 화분 · 작은 탁자 · 의자
B(20, 16, 21, 17); B(18, 16, 19, 17)                # 화분 · 모자 상자
B(8, 17, 8, 17); B(14, 17, 14, 17)                  # 문 옆 촛대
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
meta = {'w': GW, 'h': GH, 'door': list(DOOR), 'enter': [11, GH - 3], 'parts': meta_parts, 'shelves': SHELVES, 'tableHats': TABLE_HATS, 'treeHats': [list(map(float, h)) for h in TREE_HATS],
        'mannequins': [[6.5, 4.8], [16.5, 4.8], [6.5, 15.8], [16.5, 15.8]], 'silk': [11.5, 4.05], 'candles': [[round(a, 1), round(b, 1)] for a, b in CANDLES], 'floorCandles': FLOOR_CANDLES, 'grid': grid}
json.dump(meta, open(os.path.join(OUT, 'shop_in_meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
pv = Image.new('RGBA', (W, H), C('17131f')); pv.alpha_composite(BG); pv.resize((W * 3, H * 3), Image.NEAREST).save(os.path.join(OUT, 'preview.png'))
g2 = pv.copy(); px = g2.load()
for y in range(GH):
    for x in range(GW):
        if G[y][x] != 0:
            for yy in range(y * T, y * T + T):
                for xx in range(x * T, x * T + T):
                    if (xx + yy) % 4 == 0: px[xx, yy] = (255, 60, 60, 255) if G[y][x] == 1 else (60, 255, 120, 255)
g2.resize((W * 3, H * 3), Image.NEAREST).save(os.path.join(OUT, 'preview_grid.png'))
print('atlas', atlas.size, 'parts', len(meta_parts), 'candles', len(CANDLES), len(FLOOR_CANDLES))
