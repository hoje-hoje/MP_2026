# 왕궁 Lv1 (20×20칸 · 16px, 위로 4칸 더 솟음). 성 배치만 사용자 설계도에서 참고, 그림은 전부 새로 그림 (닌자 어드벤처 색)
# 출력: palace.png (부분별로 잘라 세로로 쌓음), palace_meta.json, preview*.png
import sys, json, random
from PIL import Image
OUT = sys.argv[1]
T = 16; FW, FH, OYT = 20, 20, 4
W, H = FW * T, (FH + OYT) * T
OY = OYT * T
def X(tx): return int(round(tx * T))
def Y(ty): return int(round(ty * T + OY))

INK = (20, 27, 27, 255)
# 돌 (NA 회녹색 돌) — 좀비고처럼 차분하게
ST_HI = (196, 200, 190, 255); ST_L = (163, 166, 154, 255); ST_M = (128, 136, 118, 255); ST_D = (95, 108, 94, 255); ST_DD = (74, 80, 72, 255); ST_SH = (40, 38, 44, 255)
MORT = (84, 92, 80, 255)
# 지붕 (짙은 자주빛 빨강)
R_L = (196, 66, 78, 255); R_M = (156, 44, 68, 255); R_D = (110, 30, 56, 255); R_DD = (70, 20, 44, 255)
GOLD = (255, 200, 92, 255); GOLD_D = (214, 138, 58, 255)
WOOD = (122, 70, 54, 255); WOOD_D = (80, 46, 40, 255); WOOD_L = (158, 98, 70, 255)
GLOW = (255, 214, 130, 255); GLOW_D = (230, 156, 80, 255); GLOW_L = (255, 240, 196, 255)
PV_L = (136, 138, 128, 255); PV_M = (125, 128, 118, 255); PV_D = (114, 118, 109, 255); PV_J = (92, 97, 90, 255)
G_D = (46, 82, 58, 255); G_M = (62, 106, 66, 255); G_L = (92, 132, 70, 255)
FL_R = (214, 70, 84, 255); FL_W = (232, 226, 214, 255); FL_Y = (240, 200, 90, 255)

LAYERS = {k: Image.new('RGBA', (W, H), (0, 0, 0, 0)) for k in ('floor', 'back', 'keep', 'sides', 'south')}
cur = None; P = None
def use(k):
    global cur, P
    cur = LAYERS[k]; P = cur.load()
def px(x, y, c):
    if 0 <= x < W and 0 <= y < H and c is not None:
        if len(c) == 4 and c[3] < 255 and P[x, y][3] > 0:  # 반투명 = 섞기
            a = c[3] / 255; b = P[x, y]; P[x, y] = (int(b[0] * (1 - a) + c[0] * a), int(b[1] * (1 - a) + c[1] * a), int(b[2] * (1 - a) + c[2] * a), b[3])
        else: P[x, y] = c
def rect(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): px(x, y, c)
def clear(x0, y0, x1, y1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if 0 <= x < W and 0 <= y < H: P[x, y] = (0, 0, 0, 0)
def box(x0, y0, x1, y1, c, ink=INK):
    rect(x0, y0, x1, y1, ink); rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, c)
rnd = random.Random(20261210)

def bricks(x0, y0, x1, y1, base=ST_M, hi=ST_L, lo=ST_D, bw=8, bh=5):
    """돌 벽돌 면: 줄눈 어둡게, 돌 위 1px 밝게, 돌마다 밝기 조금 다름"""
    for y in range(y0, y1 + 1):
        row = (y - y0) // bh; off = (bw // 2) if row % 2 else 0
        for x in range(x0, x1 + 1):
            ry = (y - y0) % bh; cx = (x - x0 + off) % bw
            if ry == bh - 1 or cx == 0: px(x, y, MORT if base == ST_M else lo); continue
            k = rnd.random()
            c = base
            if ry == 0: c = hi
            elif k < 0.06: c = lo
            px(x, y, c)

def merlons(x0, x1, y, step=6, mw=4, mh=4, top=ST_L, face=ST_M):
    """총안(톱니) 한 줄: y = 톱니 밑동"""
    x = x0
    while x + mw - 1 <= x1:
        rect(x - 1, y - mh - 1, x + mw, y, INK)
        rect(x, y - mh, x + mw - 1, y - 1, face); rect(x, y - mh, x + mw - 1, y - mh, top)
        x += step

def shade_v(x0, y0, x1, y1, left=ST_HI, right=ST_D, w=2):
    """세로 면 양끝 명암 (빛은 왼쪽 위)"""
    for y in range(y0, y1 + 1):
        for i in range(w):
            if P[x0 + i, y][3]: px(x0 + i, y, left)
            if P[x1 - i, y][3]: px(x1 - i, y, right)

def arch_window(cx, y0, w, h, glow=True, ink=INK):
    """아치 창 (cx 가운데, y0 위)"""
    hw = w // 2
    for y in range(y0, y0 + h):
        k = y - y0
        inset = max(0, hw - int(((k + 0.5) * 2) ** 0.95)) if k < hw else 0
        for x in range(cx - hw + inset, cx + hw + (w % 2) - inset):
            edge = x == cx - hw + inset or x == cx + hw + (w % 2) - inset - 1 or k == 0 or y == y0 + h - 1
            if edge: px(x, y, ink)
            else:
                if glow: px(x, y, GLOW_L if k < h * 0.35 else GLOW if k < h * 0.7 else GLOW_D)
                else: px(x, y, ST_SH)
    if glow:  # 창살
        for y in range(y0 + 2, y0 + h - 1): px(cx, y, WOOD_D)
        for x in range(cx - hw + 1, cx + hw + (w % 2) - 1): px(x, y0 + h // 2 + 1, WOOD_D)
    rect(cx - hw - 1, y0 + h, cx + hw + (w % 2), y0 + h, ST_HI)  # 창턱

def slit(cx, y0, h):
    rect(cx - 1, y0 - 1, cx + 1, y0 + h, INK); rect(cx, y0, cx, y0 + h - 1, ST_SH)

def roof_tiles(x0, y0, x1, y1, ridge=True):
    """앞에서 본 기와 지붕 (줄 기와) — 위 마루, 아래 처마"""
    rect(x0, y0, x1, y1, INK)
    for y in range(y0 + 1, y1):
        k = (y - y0) / max(1, (y1 - y0))
        row = (y - y0 - 1) % 5
        for x in range(x0 + 1, x1):
            c = R_M
            if row == 0: c = R_L
            elif row == 4: c = R_D
            if (x - x0 + ((y - y0 - 1) // 5) * 3) % 6 == 0 and row in (1, 2, 3): c = R_D
            px(x, y, c)
    rect(x0 + 1, y1 - 2, x1 - 1, y1 - 1, R_DD)  # 처마 그림자
    if ridge:
        rect(x0 + 2, y0 + 1, x1 - 2, y0 + 2, R_DD); rect(x0 + 2, y0 + 1, x1 - 2, y0 + 1, R_D)
    # 양 끝 어둡게(둥근 느낌)
    for y in range(y0 + 1, y1):
        px(x0 + 1, y, R_D); px(x1 - 1, y, R_DD)

def tower(cx, base, w, face_h, top_h, win=True):
    """둥근 망루: 몸통(벽돌, 양끝 명암) + 위 원형 단 + 톱니. 반환 = 꼭대기 가운데(깃대 자리)"""
    x0, x1 = cx - w // 2, cx + w // 2 - 1
    fy0 = base - face_h
    # 몸통
    rect(x0, fy0, x1, base - 1, INK)
    bricks(x0 + 1, fy0, x1 - 1, base - 2)
    for y in range(fy0, base - 1):  # 둥근 명암: 왼쪽 밝고 오른쪽 어둡게
        for x in range(x0 + 1, x1):
            u = (x - x0) / (x1 - x0)
            if u < 0.12: px(x, y, ST_L if P[x, y] != MORT else ST_M)
            elif u > 0.82: px(x, y, ST_D if P[x, y] != MORT else ST_DD)
            elif u > 0.68 and P[x, y] == ST_M: px(x, y, (112, 122, 106, 255))
    rect(x0 + 1, base - 4, x1 - 1, base - 2, ST_DD)  # 어두운 발
    rect(x0 + 1, base - 4, x1 - 1, base - 4, ST_D)
    # 아래 둥근 끝
    px(x0, base - 1, (0, 0, 0, 0)); px(x1, base - 1, (0, 0, 0, 0)); px(x0 + 1, base - 1, INK); px(x1 - 1, base - 1, INK)
    # 띠 (몸통 위 처마돌)
    ty1 = fy0; rect(x0 - 2, ty1 - 3, x1 + 2, ty1 + 1, INK); rect(x0 - 1, ty1 - 2, x1 + 1, ty1, ST_L); rect(x0 - 1, ty1, x1 + 1, ty1, ST_D)
    # 꼭대기 원형 단: 두꺼운 밝은 테두리 + 움푹한 어두운 바닥 + 앞 톱니
    tx0, tx1, ty0 = x0 - 2, x1 + 2, ty1 - 3 - top_h
    def ins_at(y, a, b, r=6):
        k = y - a
        if k < r: return int(round(r - (r * r - (r - k) ** 2) ** 0.5))
        return 0
    for y in range(ty0, ty1 - 2):
        i = ins_at(y, ty0, ty1 - 3)
        rect(tx0 + i, y, tx1 - i, y, INK)
        if tx0 + i + 1 <= tx1 - i - 1: rect(tx0 + i + 1, y, tx1 - i - 1, y, ST_L)
    rect(tx0 + 6, ty0 + 1, tx1 - 6, ty0 + 1, ST_HI)
    iy0, iy1 = ty0 + 4, ty1 - 8
    for y in range(iy0, iy1 + 1):
        i = ins_at(y, iy0, iy1 + 1, 5) + 4
        rect(tx0 + i, y, tx1 - i, y, ST_DD)
        if y < iy0 + 3: rect(tx0 + i, y, tx1 - i, y, ST_SH if y == iy0 else (58, 60, 58, 255))
        else:
            for x in range(tx0 + i, tx1 - i + 1):
                if (x + (y // 4) * 3) % 7 == 0 or y % 4 == 0: px(x, y, (66, 72, 64, 255))
    hx = (tx0 + tx1) // 2 + 6; rect(hx - 3, iy1 - 4, hx + 3, iy1 - 1, INK); rect(hx - 2, iy1 - 3, hx + 2, iy1 - 2, WOOD)  # 뚜껑문
    rect(tx0 + 1, ty1 - 6, tx1 - 1, ty1 - 3, ST_M); rect(tx0 + 1, ty1 - 6, tx1 - 1, ty1 - 6, ST_L)
    merlons(tx0 + 1, tx1 - 3, ty1 - 5, step=6, mw=3, mh=4)
    for x in range(tx0 + 7, tx1 - 7, 6):
        rect(x - 1, ty0 - 2, x + 2, ty0 + 1, INK); rect(x, ty0 - 1, x + 1, ty0, ST_HI)
    if win:
        slit(cx, fy0 + 9, 9)
        slit(cx - w // 4 - 1, fy0 + 14, 6); slit(cx + w // 4, fy0 + 14, 6)
    return (cx, ty0 + (ty1 - ty0) // 2)

def wall_h(x0, x1, base, face_h, top_h, crenel_back=True):
    """가로 성벽: 윗길(위에서 봄) + 앞면(벽돌)"""
    fy0 = base - face_h
    rect(x0, fy0, x1, base - 1, INK)
    bricks(x0, fy0 + 1, x1, base - 2)
    rect(x0, base - 4, x1, base - 2, ST_DD); rect(x0, base - 4, x1, base - 4, ST_D)
    ty0 = fy0 - top_h
    rect(x0, ty0, x1, fy0, INK)
    rect(x0, ty0 + 1, x1, fy0 - 1, ST_L)
    for x in range(x0, x1 + 1, 7): rect(x, ty0 + 1, x, fy0 - 1, ST_M)  # 길 돌 줄
    rect(x0, fy0 - 2, x1, fy0 - 1, ST_M)
    merlons(x0 + 1, x1 - 3, fy0 - 1, step=7, mw=4, mh=4)  # 앞 톱니
    if crenel_back:
        for x in range(x0 + 3, x1 - 3, 7): rect(x - 1, ty0 - 2, x + 2, ty0 + 1, INK); rect(x, ty0 - 1, x + 1, ty0, ST_HI)

def wall_v(x0, x1, y0, y1):
    """세로 성벽: 위에서 본 윗길만"""
    rect(x0, y0, x1, y1, INK)
    bricks(x0 + 1, y0, x1 - 1, y1, base=ST_L, hi=ST_HI, lo=ST_M, bw=7, bh=6)
    for y in range(y0, y1 + 1):
        if P[x0 + 4, y] == MORT: pass
    rect(x0 + 1, y0, x0 + 3, y1, ST_M); rect(x1 - 3, y0, x1 - 1, y1, ST_D)  # 양쪽 턱 (안쪽 길)
    for y in range(y0 + 2, y1 - 2, 7):  # 양쪽 톱니
        rect(x0, y - 1, x0 + 3, y + 3, INK); rect(x0 + 1, y, x0 + 2, y + 2, ST_HI)
        rect(x1 - 3, y - 1, x1, y + 3, INK); rect(x1 - 2, y, x1 - 1, y + 2, ST_L)

# ───────────────────────── 바닥 (사람 밑)
use('floor')
cx0, cx1, cy0, cy1 = X(2), X(18) - 1, Y(4), Y(16) - 1
for y in range(cy0, cy1 + 1):  # 안뜰 판석 8×8
    for x in range(cx0, cx1 + 1):
        bx, by = (x - cx0) // 8, (y - cy0) // 8
        off = 4 if by % 2 else 0; bx = (x - cx0 + off) // 8
        lx, ly = (x - cx0 + off) % 8, (y - cy0) % 8
        h = ((bx * 73856093) ^ (by * 19349663)) & 7
        base = PV_L if h < 2 else PV_M if h < 6 else PV_D
        c = PV_J if (lx == 0 or ly == 0) else base
        if ly == 1 and lx > 0 and c is base: c = (min(255, base[0] + 7), min(255, base[1] + 7), min(255, base[2] + 6), 255)
        px(x, y, c)
# 가운데 길 (정문 ↔ 본관 문): 큰 판석 밝게
for y in range(Y(7), Y(16)):
    for x in range(X(8), X(12)):
        ly, lx = (y - Y(7)) % 12, (x - X(8)) % 16
        c = PV_J if ly == 0 or lx == 0 else ((146, 148, 138, 255) if ly < 2 else (138, 140, 130, 255))
        px(x, y, c)
for y in range(Y(7), Y(16)): px(X(8) - 1, y, PV_J); px(X(12), y, PV_J)
# 문장 바닥 (나라 문장 자리: 둥근 판 + 마름모)
import math
ecx, ecy, er = X(10), Y(11.2), 22
for y in range(ecy - er - 1, ecy + er + 2):
    for x in range(ecx - er - 1, ecx + er + 2):
        d = ((x - ecx) ** 2 + ((y - ecy) * 1.25) ** 2) ** 0.5
        if d <= er + 1:
            c = INK if d > er else (R_D if d > er - 3 else ((120, 124, 114, 255) if d > er - 5 else R_M))
            px(x, y, c)
for y in range(ecy - 14, ecy + 15):  # 금 마름모 (가로로 조금 넓게)
    hw = int((14 - abs(y - ecy)) * 1.15)
    if hw < 0: continue
    rect(ecx - hw - 1, y, ecx + hw, y, INK)
    if hw > 0: rect(ecx - hw, y, ecx + hw - 1, y, GOLD if y < ecy else GOLD_D)
for y in range(ecy - 7, ecy + 8):
    hw = int((7 - abs(y - ecy)) * 1.15)
    if hw > 0: rect(ecx - hw, y, ecx + hw - 1, y, R_M if y < ecy else R_D)
for (dx, dy) in ((-17, 0), (16, 0), (0, -13), (0, 13)): rect(ecx + dx - 1, ecy + dy - 1, ecx + dx, ecy + dy, GOLD)
# 본관 계단 (fy 7: 3단)
for k in range(3):
    y0 = Y(7) + k * 5
    rect(X(8) - 2, y0, X(12) + 1, y0 + 4, INK)
    rect(X(8) - 1, y0 + 1, X(12), y0 + 3, ST_L if k == 0 else ST_M); rect(X(8) - 1, y0 + 1, X(12), y0 + 1, ST_HI)
# 정문 통로 (어둡게) + 바깥 계단 (fy 19)
for y in range(Y(15), Y(19)):
    for x in range(X(9) - 2, X(11) + 2):
        px(x, y, PV_D if (x + y) % 9 else PV_J)
for k in range(3):
    y0 = Y(19) + k * 5
    rect(X(8) - 3 - k, y0, X(12) + 2 + k, y0 + 5, INK)
    rect(X(8) - 2 - k, y0 + 1, X(12) + 1 + k, y0 + 4, ST_L); rect(X(8) - 2 - k, y0 + 1, X(12) + 1 + k, y0 + 1, ST_HI); rect(X(8) - 2 - k, y0 + 4, X(12) + 1 + k, y0 + 4, ST_D)
# 꽃밭 2곳 (막힘): 돌 테두리 + 진초록 + 꽃
def bed(tx0, ty0, tw, th):
    x0, y0, x1, y1 = X(tx0) + 1, Y(ty0) + 2, X(tx0 + tw) - 2, Y(ty0 + th) - 2
    rect(x0, y0, x1, y1, INK); rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, ST_L); rect(x0 + 1, y1 - 2, x1 - 1, y1 - 1, ST_D)
    rect(x0 + 3, y0 + 3, x1 - 3, y1 - 4, G_D)
    for y in range(y0 + 3, y1 - 3):
        for x in range(x0 + 3, x1 - 2):
            h = ((x * 7 + y * 13) * 2654435761) & 0xffff
            if h % 5 == 0: px(x, y, G_M)
            if h % 11 == 0: px(x, y, G_L)
    for y in range(y0 + 5, y1 - 5, 4):
        for x in range(x0 + 5 + (y // 4 % 2) * 2, x1 - 4, 5):
            c = (FL_R, FL_W, FL_R, FL_Y)[(x + y) % 4]
            px(x, y, c); px(x + 1, y, c); px(x, y - 1, c); px(x, y + 1, (c[0] // 2, c[1] // 2, c[2] // 2, 255))
bed(3, 9, 3, 3); bed(14, 9, 3, 3)
# 그림자: 북쪽 건물 아래 · 서쪽 벽 오른쪽 · 본관 오른쪽 (빛 왼쪽 위 → 그림자 오른쪽 아래)
SH = (30, 26, 44, 90)
for y in range(Y(5), Y(5) + 7):
    for x in range(X(2), X(18)):
        if not (X(6) <= x < X(14)): px(x, y, SH)
for y in range(Y(7), Y(7) + 4):
    for x in range(X(6), X(14) + 4): px(x, y, (30, 26, 44, 60))
for y in range(Y(5), Y(15)):
    for x in range(X(2), X(2) + 5): px(x, y, SH)
for y in range(Y(4), Y(7) + 4):
    for x in range(X(14), X(14) + 5): px(x, y, SH)

# ───────────────────────── 뒤 (북벽 + 양쪽 별관 + 뒤 망루 2개)  기준 = fy 5
use('back')
wall_h(X(2), X(18) - 1, Y(1.4), 10, 8)
def wing(tx0, tx1):
    x0, x1, base = X(tx0), X(tx1) - 1, Y(5)
    fy0 = base - 34
    rect(x0, fy0, x1, base - 1, INK); bricks(x0 + 1, fy0 + 1, x1 - 1, base - 2)
    rect(x0 + 1, base - 4, x1 - 1, base - 2, ST_DD); rect(x0 + 1, base - 4, x1 - 1, base - 4, ST_D)
    shade_v(x0 + 1, fy0 + 1, x1 - 1, base - 5, ST_L, ST_D, 1)
    # 지붕
    roof_tiles(x0 - 2, fy0 - 26, x1 + 2, fy0 + 1)
    # 아치 창 2개 (빛)
    n = 2; sp = (x1 - x0) // (n + 1)
    for i in range(n): arch_window(x0 + sp * (i + 1), fy0 + 8, 9, 15)
wing(3, 6); wing(14, 17)
flags = []
flags.append(tower(X(2), Y(5), 58, 42, 26))
flags.append(tower(X(18), Y(5), 58, 42, 26))

# ───────────────────────── 본관 (가운데, 문 있음)  기준 = fy 7
use('keep')
kx0, kx1, kb = X(6), X(14) - 1, Y(7)
kf0 = kb - 54
# 가운데 높은 탑 (지붕 뒤로 솟음)
tcx = X(10); tw = 40
t0x, t1x = tcx - tw // 2, tcx + tw // 2 - 1
tf1 = kf0 - 20; tf0 = tf1 - 36
rect(t0x, tf0, t1x, tf1, INK); bricks(t0x + 1, tf0 + 1, t1x - 1, tf1 - 1)
shade_v(t0x + 1, tf0 + 1, t1x - 1, tf1 - 1, ST_L, ST_D, 2)
arch_window(tcx, tf0 + 9, 11, 17)
# 뾰족 지붕 (원뿔)
sh = 34
for y in range(tf0 - sh, tf0 + 2):
    k = (y - (tf0 - sh)) / sh
    hw = int(round(2 + k * (tw // 2 + 2)))
    rect(tcx - hw, y, tcx + hw - 1, y, INK)
    if hw > 1:
        for x in range(tcx - hw + 1, tcx + hw - 1):
            u = (x - (tcx - hw)) / (2 * hw)
            c = R_L if u < 0.3 else R_M if u < 0.7 else R_D
            if (y - tf0) % 5 == 0: c = R_D if u < 0.7 else R_DD
            px(x, y, c)
rect(tcx - tw // 2 - 3, tf0, tcx + tw // 2 + 2, tf0 + 2, INK); rect(tcx - tw // 2 - 2, tf0, tcx + tw // 2 + 1, tf0 + 1, R_DD)
spire = (tcx, tf0 - sh - 1)
# 큰 지붕 (본관 위)
roof_tiles(kx0 - 3, kf0 - 30, kx1 + 3, kf0 - 4)
# 지붕 위 문장 박공
gx0, gx1 = X(8.6), X(11.4) - 1
for y in range(kf0 - 30, kf0 - 4):
    k = (y - (kf0 - 30)) / 26
    hw = int((gx1 - gx0) / 2 * min(1, 0.35 + k))
    mid = (gx0 + gx1) // 2
    rect(mid - hw, y, mid + hw, y, INK)
    if hw > 1: rect(mid - hw + 1, y, mid + hw - 1, y, ST_L if k < 0.9 else ST_M)
rect(X(10) - 5, kf0 - 18, X(10) + 4, kf0 - 9, INK); rect(X(10) - 4, kf0 - 17, X(10) + 3, kf0 - 10, GOLD); rect(X(10) - 2, kf0 - 15, X(10) + 1, kf0 - 12, R_M)
# 앞 난간(톱니)
rect(kx0 - 2, kf0 - 4, kx1 + 2, kf0, INK); rect(kx0 - 1, kf0 - 3, kx1 + 1, kf0 - 1, ST_L)
merlons(kx0, kx1 - 3, kf0 - 3, step=8, mw=4, mh=4)
# 앞면
rect(kx0, kf0, kx1, kb - 1, INK); bricks(kx0 + 1, kf0 + 1, kx1 - 1, kb - 2)
shade_v(kx0 + 1, kf0 + 1, kx1 - 1, kb - 2, ST_L, ST_D, 2)
rect(kx0 + 1, kb - 5, kx1 - 1, kb - 2, ST_DD); rect(kx0 + 1, kb - 5, kx1 - 1, kb - 5, ST_D)
# 기둥 4개
for cxp in (X(8) - 3, X(12) + 2, X(6) + 4, X(14) - 5):
    rect(cxp - 3, kf0 + 2, cxp + 3, kb - 2, INK); rect(cxp - 2, kf0 + 3, cxp + 2, kb - 3, ST_L); rect(cxp + 1, kf0 + 3, cxp + 2, kb - 3, ST_M); rect(cxp - 2, kf0 + 3, cxp - 2, kb - 3, ST_HI)
    rect(cxp - 4, kf0 + 2, cxp + 4, kf0 + 4, INK); rect(cxp - 3, kf0 + 3, cxp + 3, kf0 + 3, ST_HI)
    rect(cxp - 4, kb - 5, cxp + 4, kb - 2, INK); rect(cxp - 3, kb - 4, cxp + 3, kb - 3, ST_L)
# 창 4개
for cxp in (X(7) + 2, X(13) - 2):
    arch_window(cxp, kf0 + 9, 9, 16)
# 큰 문 (2칸 폭 · 아치)
dx0, dx1, dy1 = X(9) + 1, X(11) - 2, kb - 2
dy0 = kb - 34
for y in range(dy0 - 4, dy1 + 1):  # 문틀 아치돌
    k = y - (dy0 - 4)
    hw = (dx1 - dx0) // 2 + 4
    ins = max(0, hw - int((k + 0.5) * 2.2)) if k < hw * 0.5 else 0
    mid = (dx0 + dx1) / 2
    a, b = int(mid - hw + ins), int(mid + hw - ins)
    rect(a, y, b, y, INK); rect(a + 1, y, b - 1, y, ST_HI if (y // 3) % 2 else ST_L)
for y in range(dy0, dy1 + 1):
    k = y - dy0
    hw = (dx1 - dx0) // 2
    ins = max(0, hw - int((k + 0.5) * 2.2)) if k < hw * 0.5 else 0
    mid = (dx0 + dx1) / 2
    a, b = int(mid - hw + ins), int(mid + hw - ins)
    rect(a, y, b, y, INK)
    for x in range(a + 1, b):
        c = WOOD if (x - a) % 5 else WOOD_D
        if y < dy0 + 3: c = WOOD_D
        px(x, y, c)
mid = (dx0 + dx1) // 2
rect(mid, dy0 + 2, mid, dy1, INK)  # 두 짝
for x in (mid - 4, mid + 3):
    for y in range(dy0 + 10, dy1 - 2, 7): px(x, y, GOLD); px(x, y + 1, GOLD_D)  # 징
rect(mid - 3, dy0 + 17, mid - 2, dy0 + 18, GOLD); rect(mid + 2, dy0 + 17, mid + 3, dy0 + 18, GOLD)  # 손잡이
# 문 양옆 깃발(천)
for bx in (X(8) + 4, X(12) - 5):
    rect(bx - 4, kf0 + 4, bx + 4, kf0 + 26, INK)
    rect(bx - 3, kf0 + 5, bx + 3, kf0 + 24, R_M); rect(bx - 3, kf0 + 5, bx - 2, kf0 + 24, R_L); rect(bx + 2, kf0 + 5, bx + 3, kf0 + 24, R_D)
    px(bx - 3, kf0 + 25, R_D); px(bx + 3, kf0 + 25, R_D); px(bx, kf0 + 25, R_M)
    rect(bx - 1, kf0 + 11, bx + 1, kf0 + 15, GOLD); px(bx, kf0 + 10, GOLD); px(bx, kf0 + 16, GOLD)
    rect(bx - 5, kf0 + 3, bx + 5, kf0 + 4, INK); rect(bx - 4, kf0 + 3, bx + 4, kf0 + 3, GOLD_D)

# ───────────────────────── 옆 벽 (서·동)  기준 = fy 5 (사람이 위에 그려짐)
use('sides')
wall_v(X(0), X(2) - 1, Y(4.6), Y(14.8))
wall_v(X(18), X(20) - 1, Y(4.6), Y(14.8))

# ───────────────────────── 앞 (남쪽 망루 4개 + 남벽 + 정문)  기준 = fy 19
use('south')
for (a, b) in ((X(4) - 6, X(6) + 4), (X(14) - 5, X(16) + 5)):
    wall_h(a, b - 1, Y(19), 36, 18)
# 정문 위 다리(통로 위 지붕길) + 아치 구멍
gx0, gx1 = X(8.5), X(11.5) - 1
wall_h(gx0, gx1, Y(19), 38, 18, crenel_back=True)
ax0, ax1, ay1 = X(9) - 1, X(11), Y(19) - 1
ay0 = Y(19) - 30
mid = (ax0 + ax1) / 2; hw = (ax1 - ax0) / 2
for y in range(ay0 - 3, ay1 + 1):  # 아치돌 테두리
    k = y - (ay0 - 3); ins = max(0, int(hw + 3 - (k + 0.5) * 2.1)) if k < (hw + 3) / 2 else 0
    a, b = int(mid - hw - 3 + ins), int(mid + hw + 3 - ins)
    rect(a, y, b, y, INK); rect(a + 1, y, b - 1, y, ST_HI if (y // 3) % 2 else ST_L)
for y in range(ay0, ay1 + 1):  # 구멍 = 투명 (사람·통로가 보임)
    k = y - ay0; ins = max(0, int(hw - (k + 0.5) * 2.1)) if k < hw / 2 else 0
    a, b = int(mid - hw + ins), int(mid + hw - ins)
    clear(a + 1, y, b - 1, y); px(a, y, INK); px(b, y, INK)
for x in range(int(mid - hw) + 2, int(mid + hw) - 1, 4):  # 내리닫이 쇠창살 끝 (위에 걸림)
    rect(x, ay0 + 3, x, ay0 + 8, ST_SH); px(x, ay0 + 9, (60, 60, 66, 255))
rect(int(mid - hw) + 2, ay0 + 4, int(mid + hw) - 2, ay0 + 4, ST_SH)
# 정문 위 문장 방패
rect(X(10) - 6, Y(19) - 50, X(10) + 5, Y(19) - 38, INK); rect(X(10) - 5, Y(19) - 49, X(10) + 4, Y(19) - 40, R_M)
rect(X(10) - 4, Y(19) - 49, X(10) - 3, Y(19) - 40, R_L); px(X(10) - 1, Y(19) - 39, R_D); px(X(10), Y(19) - 39, R_D)
rect(X(10) - 1, Y(19) - 47, X(10), Y(19) - 42, GOLD); rect(X(10) - 3, Y(19) - 45, X(10) + 2, Y(19) - 44, GOLD)
flags.append(tower(X(7.5), Y(19), 44, 48, 22))
flags.append(tower(X(12.5), Y(19), 44, 48, 22))
flags.append(tower(X(2), Y(19), 58, 44, 26))
flags.append(tower(X(18), Y(19), 58, 44, 26))
# 성문 양쪽 횃불 걸이 (불은 게임에서)
for tx in (X(9) - 6, X(11) + 5):
    rect(tx - 1, Y(19) - 26, tx + 1, Y(19) - 20, INK); rect(tx, Y(19) - 25, tx, Y(19) - 21, WOOD_L)
    rect(tx - 2, Y(19) - 28, tx + 2, Y(19) - 26, INK); rect(tx - 1, Y(19) - 27, tx + 1, Y(19) - 27, GOLD_D)

# ───────────────────────── 막힘 칸 (0 길 · 1 막힘 · 2 본관 문)
grid = [[0] * FW for _ in range(FH)]
def B(x0, y0, x1, y1, v=1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): grid[y][x] = v
B(0, 0, 19, 4)                      # 뒤 망루·북벽·별관
B(6, 0, 13, 6)                      # 본관
B(9, 6, 10, 6, 2)                   # 본관 문
B(0, 5, 1, 13); B(18, 5, 19, 13)    # 옆 벽
B(3, 9, 5, 11); B(14, 9, 16, 11)    # 꽃밭
B(7, 7, 7, 7); B(12, 7, 12, 7)      # 화로 (게임에서 그림)
B(0, 14, 19, 18)                    # 남쪽 망루·남벽
B(9, 14, 10, 18, 0)                 # 정문 통로
# 남쪽 벽 윗길이 fy 15 부터라 fy 14 의 벽 칸은 비워 둠 (망루는 막힘)
B(4, 14, 5, 14, 0); B(14, 14, 15, 14, 0)

# ───────────────────────── 저장: 부분별로 잘라 세로로 쌓기
BASE = {'floor': None, 'back': 5, 'keep': 7, 'sides': 5, 'south': 19}
parts, ims = [], []
yacc = 0
for k in ('floor', 'back', 'keep', 'sides', 'south'):
    im = LAYERS[k]; bb = im.getbbox()
    c = im.crop(bb); ims.append(c)
    parts.append({'k': k, 'sx': 0, 'sy': yacc, 'w': c.width, 'h': c.height, 'dx': bb[0], 'dy': bb[1] - OY, 'base': BASE[k]})
    yacc += c.height + 1
atlas = Image.new('RGBA', (max(i.width for i in ims), yacc), (0, 0, 0, 0))
for p, c in zip(parts, ims): atlas.alpha_composite(c, (0, p['sy']))
atlas.save(OUT + '/palace.png')
meta = {'w': FW, 'h': FH, 'parts': parts, 'grid': ''.join(''.join(str(v) for v in r) for r in grid),
        'flags': [[f[0], f[1] - OY] for f in flags] + [[spire[0], spire[1] - OY]],
        'torch': [[X(9) - 6, Y(19) - 30 - OY], [X(11) + 5, Y(19) - 30 - OY]], 'brazier': [[7, 7], [12, 7]],
        'glow': [[X(4.5), Y(3.3) - OY], [X(15.5), Y(3.3) - OY], [X(7) + 2, Y(5.2) - OY], [X(13) - 2, Y(5.2) - OY], [X(10), Y(1.2) - OY]]}
json.dump(meta, open(OUT + '/palace_meta.json', 'w'))

# ───────────────────────── 미리보기 (풀밭 위, 2배)
def grass(w, h):
    g = Image.new('RGBA', (w, h), G_M); gp = g.load()
    r2 = random.Random(5)
    for y in range(h):
        for x in range(w):
            v = r2.random()
            if v < 0.12: gp[x, y] = G_D
            elif v < 0.2: gp[x, y] = G_L
    return g
pv = grass(W + 64, H + 48); full = Image.new('RGBA', (W, H), (0, 0, 0, 0))
for k in ('floor', 'back', 'keep', 'sides', 'south'): full.alpha_composite(LAYERS[k])
pv.alpha_composite(full, (32, 8))
pv.resize((pv.width * 2, pv.height * 2), Image.NEAREST).save(OUT + '/preview.png')
ov = pv.copy(); op = ov.load()
for fy in range(FH):
    for fx in range(FW):
        v = grid[fy][fx]
        col = (255, 40, 40, 90) if v == 1 else (60, 200, 255, 140) if v == 2 else (60, 255, 90, 50)
        for y in range(fy * T + OY + 8, fy * T + OY + 8 + T):
            for x in range(fx * T + 32, fx * T + 32 + T):
                b = op[x, y]; a = col[3] / 255
                op[x, y] = (int(b[0] * (1 - a) + col[0] * a), int(b[1] * (1 - a) + col[1] * a), int(b[2] * (1 - a) + col[2] * a), 255)
ov.resize((ov.width * 2, ov.height * 2), Image.NEAREST).save(OUT + '/preview_grid.png')
print(json.dumps({k: v for k, v in meta.items() if k != 'grid'}))
