# 왕궁 Lv1·2·3 (20·24·28칸, 16px 그림 → 게임에서 2배). 12/10 사용자: "깔끔하게 웅장한 (3번째 그림)" + "레벨 오를수록 커지니 3개"
# 배치만 사용자 설계도(둥근 망루 · 가운데 높은 본관 · 큰 계단)에서 참고, 그림은 전부 새로 그림. 회색 돌 · 청록 높은 창 · 파란 지붕.
# 실행: python3 compose_palace_lv.py <레벨 1~3> <출력 폴더>  →  palace<lv>.png · palace<lv>_meta.json · preview<lv>.png
import sys, json, math, random
from PIL import Image

LVL = int(sys.argv[1]); OUT = sys.argv[2]
CFG = {1: dict(F=20, KW=8, KB=7, KH=76, RH=44, SP=66, OYT=8),
       2: dict(F=24, KW=10, KB=8, KH=92, RH=52, SP=80, OYT=9),
       3: dict(F=28, KW=12, KB=9, KH=110, RH=62, SP=96, OYT=11)}[LVL]
T = 16; F = CFG['F']; OYT = CFG['OYT']; KW = CFG['KW']; KB = CFG['KB']
W, H = F * T, (F + OYT) * T; OY = OYT * T
def X(tx): return int(round(tx * T))
def Y(ty): return int(round(ty * T + OY))
CX = F // 2  # 가운데 줄 = 칸 CX-1 · CX 사이

# ── 색 (좀비고처럼 차분한 회색 돌 · 청록 유리 · 파란 슬레이트)
INK = (20, 22, 30, 255)
S_HI = (214, 216, 222, 255); S_L = (178, 182, 192, 255); S_M = (142, 147, 160, 255); S_D = (108, 113, 130, 255); S_DD = (78, 82, 98, 255); S_SH = (44, 44, 58, 255)
MORT = (98, 102, 118, 255)
GL_HI = (196, 246, 236, 255); GL_L = (128, 220, 210, 255); GL_M = (66, 168, 172, 255); GL_D = (34, 104, 118, 255)
RF_HI = (128, 158, 214, 255); RF_L = (92, 122, 186, 255); RF_M = (64, 92, 154, 255); RF_D = (44, 64, 116, 255); RF_DD = (28, 40, 78, 255)
GOLD = (244, 204, 104, 255); GOLD_D = (190, 136, 58, 255); GOLD_L = (255, 238, 170, 255)
WOOD = (96, 58, 50, 255); WOOD_D = (62, 36, 36, 255); WOOD_L = (132, 84, 62, 255)
PV_L = (150, 152, 158, 255); PV_M = (138, 140, 147, 255); PV_D = (126, 128, 136, 255); PV_J = (98, 100, 110, 255)
G_D = (40, 74, 56, 255); G_M = (56, 98, 64, 255); G_L = (88, 128, 70, 255)
FL = [(214, 70, 84, 255), (232, 226, 214, 255), (240, 200, 90, 255), (150, 120, 214, 255)]

LAYERS = {}
cur = None; P = None
def use(k):
    global cur, P
    if k not in LAYERS: LAYERS[k] = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    cur = LAYERS[k]; P = cur.load()
def px(x, y, c):
    if 0 <= x < W and 0 <= y < H and c is not None:
        if len(c) == 4 and c[3] < 255:
            b = P[x, y]
            if b[3] == 0: return
            a = c[3] / 255; P[x, y] = (int(b[0] * (1 - a) + c[0] * a), int(b[1] * (1 - a) + c[1] * a), int(b[2] * (1 - a) + c[2] * a), b[3])
        else: P[x, y] = c
def rect(x0, y0, x1, y1, c):
    for y in range(int(y0), int(y1) + 1):
        for x in range(int(x0), int(x1) + 1): px(x, y, c)
def hline(x0, x1, y, c): rect(x0, y, x1, y, c)
rnd = random.Random(20261210 + LVL)

def bricks(x0, y0, x1, y1, base=S_M, hi=S_L, lo=S_D, bw=8, bh=5, mort=MORT):
    for y in range(y0, y1 + 1):
        row = (y - y0) // bh; off = (bw // 2) if row % 2 else 0
        for x in range(x0, x1 + 1):
            ry = (y - y0) % bh; cx = (x - x0 + off) % bw
            if ry == bh - 1 or cx == 0: px(x, y, mort); continue
            c = hi if ry == 0 else (lo if rnd.random() < 0.05 else base)
            px(x, y, c)

def cyl_shade(x0, x1, y0, y1):
    """둥근 몸통 명암: 왼쪽 밝게 · 오른쪽 어둡게 (빛은 왼쪽 위)"""
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if not (0 <= x < W and 0 <= y < H) or P[x, y][3] == 0 or P[x, y] == INK: continue
            u = (x - x0) / max(1, x1 - x0)
            if u < 0.14: px(x, y, (255, 255, 255, 60))
            elif u > 0.8: px(x, y, (16, 18, 34, 110))
            elif u > 0.62: px(x, y, (16, 18, 34, 50))

def lancet(cx, y0, w, h, two=True):
    """뾰족 아치 높은 창 (청록 유리 · 돌 창살)"""
    hw = w // 2
    for y in range(y0, y0 + h):
        k = y - y0
        ins = max(0, hw - int(round(math.sqrt(max(0, (k + 1) * w * 0.9))))) if k < w else 0
        xa, xb = cx - hw + ins, cx + hw - 1 + (w % 2) - ins
        for x in range(xa - 1, xb + 2):
            if x == xa - 1 or x == xb + 1 or (k == 0): px(x, y, INK); continue
            u = (y - y0) / h
            c = GL_HI if (x - xa) < 1 and u < 0.7 else GL_L if u < 0.3 else GL_M if u < 0.75 else GL_D
            px(x, y, c)
    hline(cx - hw - 1, cx + hw + (w % 2), y0 + h, INK)
    hline(cx - hw - 1, cx + hw + (w % 2), y0 + h + 1, S_HI)  # 창턱
    if two and w >= 6:
        for y in range(y0 + 3, y0 + h): px(cx - (0 if w % 2 else 1) + (w % 2) * 0, y, S_DD)
        hline(cx - hw, cx + hw - 1 + (w % 2), y0 + int(h * 0.55), S_DD)

def rose(cx, cy, r):
    for y in range(cy - r - 1, cy + r + 2):
        for x in range(cx - r - 1, cx + r + 2):
            d = math.hypot(x - cx, y - cy)
            if d <= r + 1.2:
                if d > r: px(x, y, INK)
                elif d > r - 1.6: px(x, y, S_L)
                else:
                    a = math.atan2(y - cy, x - cx); spoke = abs(((a / (math.pi / 4)) % 1) - 0.5) < 0.1
                    px(x, y, S_DD if (spoke and d > 2) else (GL_L if y < cy - d * 0.2 else GL_M if d < r * 0.6 else GL_D))
    px(cx, cy, GOLD)

def cone(cx, eave, r, h, shade=True):
    """원뿔 지붕 (파란 슬레이트): eave = 처마 줄, r = 처마 반폭. 반환 = 꼭대기 y"""
    apex = eave - h
    for y in range(apex, eave + 1):
        k = (y - apex) / max(1, h)
        hw = max(0, int(round(r * (k ** 0.92))))
        for x in range(cx - hw - 1, cx + hw + 2):
            if x == cx - hw - 1 or x == cx + hw + 1: px(x, y, INK); continue
            u = (x - (cx - hw)) / max(1, 2 * hw)
            row = (eave - y) % 5
            c = RF_L if row == 0 else RF_M
            if u < 0.2: c = RF_HI if row == 0 else RF_L
            elif u > 0.78: c = RF_D if row else RF_M
            if row == 4 and 0.2 <= u <= 0.78 and (x + (eave - y) // 5 * 2) % 4 == 0: c = RF_D
            px(x, y, c)
    hline(cx - r - 2, cx + r + 2, eave + 1, INK); hline(cx - r - 1, cx + r + 1, eave, RF_DD)
    px(cx, apex - 1, INK); rect(cx - 1, apex - 4, cx + 1, apex - 2, INK); px(cx, apex - 3, GOLD); rect(cx, apex - 9, cx, apex - 5, INK)
    px(cx - 1, apex - 7, GOLD_D); px(cx + 1, apex - 7, GOLD_D); px(cx, apex - 8, GOLD_L)
    return apex - 9

def round_tower(cx, base, r, body_h, cone_h, wins=2):
    """둥근 망루: 몸통(벽돌 · 원통 명암 · 높은 창) + 내민 띠(받침돌) + 파란 원뿔 지붕. 반환 = (깃대 x, y)"""
    x0, x1 = cx - r, cx + r - 1; top = base - body_h
    rect(x0, top, x1, base - 1, INK)
    bricks(x0 + 1, top + 1, x1 - 1, base - 2)
    rect(x0 + 1, base - 5, x1 - 1, base - 2, S_DD); hline(x0 + 1, x1 - 1, base - 5, S_D)
    px(x0, base - 1, (0, 0, 0, 0)); px(x1, base - 1, (0, 0, 0, 0))
    if wins:
        lancet(cx, top + 10, 4, 12, two=False)
        if wins > 1 and body_h > 46: lancet(cx, top + 30, 4, 9, two=False)
    cyl_shade(x0 + 1, x1 - 1, top, base - 2)
    # 내민 띠 + 받침돌
    by = top - 1; rect(x0 - 3, by - 5, x1 + 3, by + 1, INK); rect(x0 - 2, by - 4, x1 + 2, by, S_L); hline(x0 - 2, x1 + 2, by - 4, S_HI)
    for x in range(x0 - 1, x1 + 2, 4): rect(x, by + 1, x + 1, by + 3, INK); px(x, by + 1, S_D)
    cyl_shade(x0 - 2, x1 + 2, by - 4, by)
    ap = cone(cx, by - 5, r + 4, cone_h)
    return (cx, ap)

def wall_h(x0, x1, base, face_h, walk_h, front_merlons=True):
    """가로 성벽: 위에서 본 윗길 + 앞면 벽돌 + 앞 톱니"""
    fy0 = base - face_h
    rect(x0, fy0, x1, base - 1, INK); bricks(x0, fy0 + 1, x1, base - 2)
    rect(x0, base - 4, x1, base - 2, S_DD); hline(x0, x1, base - 4, S_D)
    ty0 = fy0 - walk_h
    rect(x0, ty0, x1, fy0, INK); rect(x0, ty0 + 1, x1, fy0 - 1, S_L)
    for x in range(x0 + 3, x1, 9): rect(x, ty0 + 1, x, fy0 - 1, S_M)
    hline(x0, x1, ty0 + 1, S_HI); rect(x0, fy0 - 2, x1, fy0 - 1, S_M)
    if front_merlons:
        x = x0 + 1
        while x + 3 <= x1:
            rect(x - 1, fy0 - 6, x + 4, fy0, INK); rect(x, fy0 - 5, x + 3, fy0 - 1, S_M); hline(x, x + 3, fy0 - 5, S_HI); x += 8
    for x in range(x0 + 4, x1 - 2, 8): rect(x - 1, ty0 - 2, x + 2, ty0 + 1, INK); rect(x, ty0 - 1, x + 1, ty0, S_HI)  # 뒤 톱니

def wall_v(x0, x1, y0, y1):
    """세로 성벽 윗길 (위에서 봄)"""
    rect(x0, y0, x1, y1, INK); bricks(x0 + 1, y0, x1 - 1, y1, base=S_L, hi=S_HI, lo=S_M, bw=7, bh=6)
    rect(x0 + 1, y0, x0 + 3, y1, S_M); rect(x1 - 3, y0, x1 - 1, y1, S_D)
    for y in range(y0 + 3, y1 - 3, 8):
        rect(x0, y - 1, x0 + 3, y + 3, INK); rect(x0 + 1, y, x0 + 2, y + 2, S_HI)
        rect(x1 - 3, y - 1, x1, y + 3, INK); rect(x1 - 2, y, x1 - 1, y + 2, S_L)

FLAGS, GLOW, TORCH, BRAZ = [], [], [], []
def rel(x, y): return [x, y - OY]

# ───────────────────────── 바닥 (사람 밑): 안뜰 판석 · 가운데 길 · 문장 · 꽃밭 · 계단 · 정문 통로
use('floor')
cy0, cy1 = Y(5), Y(F - 5) - 1
for y in range(cy0, cy1 + 1):
    for x in range(X(2), X(F - 2)):
        by = (y - cy0) // 8; off = 4 if by % 2 else 0; bx = (x - X(2) + off) // 8
        lx, ly = (x - X(2) + off) % 8, (y - cy0) % 8
        h = ((bx * 73856093) ^ (by * 19349663)) & 7
        base = PV_L if h < 2 else PV_M if h < 6 else PV_D
        c = PV_J if (lx == 0 or ly == 0) else base
        if ly == 1 and lx > 0 and c is base: c = tuple(min(255, v + 7) for v in base[:3]) + (255,)
        px(x, y, c)
pw0, pw1 = X(CX - 2), X(CX + 2)  # 가운데 길 (4칸 폭)
for y in range(Y(KB), Y(F - 5)):
    for x in range(pw0, pw1):
        ly, lx = (y - Y(KB)) % 12, (x - pw0) % 16
        px(x, y, PV_J if ly == 0 or lx == 0 else ((168, 170, 176, 255) if ly < 2 else (156, 158, 165, 255)))
for y in range(Y(KB), Y(F - 5)): px(pw0 - 1, y, INK); px(pw1, y, INK)
# 문장 (나라 문장 자리): 둥근 판 + 금 마름모 + 파란 테
ecx, ecy = X(CX), Y(KB + (F - 5 - KB) * 0.52); er = 20 + LVL * 3
for y in range(ecy - er - 2, ecy + er + 3):
    for x in range(ecx - er - 2, ecx + er + 3):
        d = math.hypot(x - ecx, (y - ecy) * 1.25)
        if d <= er + 1: px(x, y, INK if d > er else (RF_D if d > er - 3 else (S_M if d > er - 5 else RF_M)))
for y in range(ecy - 14, ecy + 15):
    hw = int((14 - abs(y - ecy)) * 1.2)
    if hw < 0: continue
    hline(ecx - hw - 1, ecx + hw, y, INK)
    if hw > 0: hline(ecx - hw, ecx + hw - 1, y, GOLD if y < ecy else GOLD_D)
for y in range(ecy - 7, ecy + 8):
    hw = int((7 - abs(y - ecy)) * 1.2)
    if hw > 0: hline(ecx - hw, ecx + hw - 1, y, RF_L if y < ecy else RF_M)
# 본관 계단 (KB 줄, 3단 · 넓게)
for k in range(3):
    y0 = Y(KB) + k * 5; w2 = KW // 2 * T - 10 + k * 4
    rect(X(CX) - w2 - 1, y0, X(CX) + w2, y0 + 5, INK); rect(X(CX) - w2, y0 + 1, X(CX) + w2 - 1, y0 + 4, S_L if k == 0 else S_M); hline(X(CX) - w2, X(CX) + w2 - 1, y0 + 1, S_HI)
# 꽃밭 (막힘)
BEDS = [(3, KB + 2, 3, 3), (F - 6, KB + 2, 3, 3)]
if LVL >= 2: BEDS += [(3, F - 10, 3, 3), (F - 6, F - 10, 3, 3)]
def bed(tx0, ty0, tw, th):
    x0, y0, x1, y1 = X(tx0) + 1, Y(ty0) + 2, X(tx0 + tw) - 2, Y(ty0 + th) - 2
    rect(x0, y0, x1, y1, INK); rect(x0 + 1, y0 + 1, x1 - 1, y1 - 1, S_L); rect(x0 + 1, y1 - 2, x1 - 1, y1 - 1, S_D)
    rect(x0 + 3, y0 + 3, x1 - 3, y1 - 4, G_D)
    for y in range(y0 + 3, y1 - 3):
        for x in range(x0 + 3, x1 - 2):
            h = ((x * 7 + y * 13) * 2654435761) & 0xffff
            if h % 5 == 0: px(x, y, G_M)
            if h % 11 == 0: px(x, y, G_L)
    for y in range(y0 + 5, y1 - 5, 4):
        for x in range(x0 + 5 + (y // 4 % 2) * 2, x1 - 4, 5):
            c = FL[(x + y) % 4]; px(x, y, c); px(x + 1, y, c); px(x, y - 1, c); px(x, y + 1, (c[0] // 2, c[1] // 2, c[2] // 2, 255))
for b in BEDS: bed(*b)
HEDGE = []
if LVL >= 3:  # 옆 벽 따라 낮은 울타리 나무 (꽃밭 사이 · 막힘)
    for hx in (2, F - 3):
        for hy in range(KB + 5, F - 10): HEDGE.append((hx, hy))
def hedge(tx, ty):
    x0, y0 = X(tx) + 1, Y(ty)
    rect(x0, y0, x0 + 13, y0 + 15, INK); rect(x0 + 1, y0 + 1, x0 + 12, y0 + 14, G_D)
    for y in range(y0 + 1, y0 + 12):
        for x in range(x0 + 1, x0 + 13):
            h = ((x * 31 + y * 17) * 2654435761) & 0xffff
            if h % 4 == 0: px(x, y, G_M)
            if h % 13 == 0: px(x, y, G_L)
    rect(x0 + 1, y0 + 12, x0 + 12, y0 + 14, (28, 52, 40, 255))
for hx, hy in HEDGE: hedge(hx, hy)
# 정문 통로 (어둡게) + 바깥 큰 계단 (F-1 줄, 아래로 넓어짐)
for y in range(Y(F - 5), Y(F - 1)):
    for x in range(X(CX - 1) - 2, X(CX + 1) + 2): px(x, y, PV_D if (x + y) % 9 else PV_J)
for k in range(3):
    y0 = Y(F - 1) + k * 5; w2 = 2 * T + 4 + k * 3
    rect(X(CX) - w2 - 1, y0, X(CX) + w2, y0 + 5, INK); rect(X(CX) - w2, y0 + 1, X(CX) + w2 - 1, y0 + 4, S_L); hline(X(CX) - w2, X(CX) + w2 - 1, y0 + 1, S_HI); hline(X(CX) - w2, X(CX) + w2 - 1, y0 + 4, S_D)
# 그림자 (빛 왼쪽 위 → 오른쪽 아래): 뒤 벽 아래 · 서쪽 벽 오른쪽 · 본관 오른쪽
for y in range(Y(5), Y(5) + 8):
    for x in range(X(2), X(F - 2)): px(x, y, (24, 22, 40, 80))
for y in range(Y(5), Y(F - 5)):
    for x in range(X(2), X(2) + 5): px(x, y, (24, 22, 40, 70))
kx0, kx1 = X(CX - KW // 2), X(CX + KW // 2) - 1
for y in range(Y(5), Y(KB) + 6):
    for x in range(kx1 + 1, kx1 + 9): px(x, y, (24, 22, 40, 70))
BRAZ += [[CX - KW // 2 - 1, KB], [CX + KW // 2, KB]]
if LVL >= 2: BRAZ += [[CX - 3, F - 7], [CX + 2, F - 7]]

# ───────────────────────── 뒤 (북벽 + 뒤 모서리 망루 + Lv2부터 본관 옆 망루)  기준 = 5
use('back')
wall_h(X(1), X(F - 1) - 1, Y(5), 22, 10)
TB = round_tower(X(2), Y(5) + 6, 18, 50 + LVL * 6, 40 + LVL * 6); FLAGS.append(rel(*TB) + ['back'])
TB = round_tower(X(F - 2), Y(5) + 6, 18, 50 + LVL * 6, 40 + LVL * 6); FLAGS.append(rel(*TB) + ['back'])
GLOW.append(rel(X(2), Y(5) - 30) + [70, 'back']); GLOW.append(rel(X(F - 2), Y(5) - 30) + [70, 'back'])
if LVL >= 2:
    for sx in (CX - KW // 2 - 2, CX + KW // 2 + 2):
        TB = round_tower(X(sx), Y(5) + 2, 14, 56 + LVL * 6, 46 + LVL * 4); FLAGS.append(rel(*TB) + ['back'])

# ───────────────────────── 본관 (가운데: 고딕 앞면 · 높은 청록 창 · 장미창 · 큰 문 · 파란 지붕 · 가운데 첨탑)  기준 = KB
use('keep')
KH, RH, SPH = CFG['KH'], CFG['RH'], CFG['SP']
kb = Y(KB); kt = kb - KH
# 지붕 (앞면 뒤로 보이는 파란 경사면)
rt = kt - RH
for y in range(rt, kt + 1):
    k = (y - rt) / RH; ins = int((1 - k) * KW * T * 0.22)
    xa, xb = kx0 + 2 + ins, kx1 - 2 - ins
    for x in range(xa - 1, xb + 2):
        if x in (xa - 1, xb + 1) or y == rt: px(x, y, INK); continue
        row = (kt - y) % 5; u = (x - xa) / max(1, xb - xa)
        c = RF_L if row == 0 else RF_M
        if u < 0.12: c = RF_HI if row == 0 else RF_L
        elif u > 0.88: c = RF_D
        if row == 3 and (x + (kt - y) // 5 * 3) % 6 == 0: c = RF_D
        px(x, y, c)
for x in range(kx0 + 2 + int(KW * T * 0.22) + 2, kx1 - 2 - int(KW * T * 0.22) - 1, 4): rect(x, rt - 3, x + 1, rt - 1, INK); px(x, rt - 2, GOLD)  # 마루 금 장식
# 가운데 첨탑 (지붕 뒤로 높이)
dx0, dx1, dtop = X(CX) - 9, X(CX) + 8, rt - 18
rect(dx0, dtop, dx1, rt + 6, INK); bricks(dx0 + 1, dtop + 1, dx1 - 1, rt + 5, bw=6, bh=4); lancet(X(CX), dtop + 4, 4, 10, two=False); cyl_shade(dx0 + 1, dx1 - 1, dtop, rt + 5)
rect(dx0 - 2, dtop - 4, dx1 + 2, dtop, INK); rect(dx0 - 1, dtop - 3, dx1 + 1, dtop - 1, S_L)
ap = cone(X(CX), dtop - 4, 13, SPH); FLAGS.append(rel(X(CX), ap) + ['keep'])
GLOW.append(rel(X(CX), dtop + 9) + [60, 'keep'])
# 앞면
rect(kx0, kt, kx1, kb - 1, INK); bricks(kx0 + 1, kt + 1, kx1 - 1, kb - 2)
rect(kx0 + 1, kb - 6, kx1 - 1, kb - 2, S_DD); hline(kx0 + 1, kx1 - 1, kb - 6, S_D)
rect(kx0, kt - 2, kx1, kt + 2, INK); rect(kx0 + 1, kt - 1, kx1 - 1, kt + 1, S_L); hline(kx0 + 1, kx1 - 1, kt - 1, S_HI)  # 처마 띠
x = kx0 + 1
while x + 3 <= kx1 - 1:  # 앞 난간 톱니
    rect(x - 1, kt - 7, x + 4, kt - 2, INK); rect(x, kt - 6, x + 3, kt - 3, S_M); hline(x, x + 3, kt - 6, S_HI); x += 8
# 가운데 박공 (돌 삼각형)
gw = KW * T // 4 + 6; gh = int(RH * 0.95)
for y in range(kt - gh, kt):
    k = (y - (kt - gh)) / gh; hw = int(gw * k)
    if hw < 1: continue
    for xx in range(X(CX) - hw - 1, X(CX) + hw + 1):
        if xx in (X(CX) - hw - 1, X(CX) + hw): px(xx, y, INK)
        else: px(xx, y, S_L if (y // 5) % 2 == 0 and (xx // 8) % 2 == 0 else S_M)
rose(X(CX), kt - gh // 2 + 3, max(6, gh // 4))
rect(X(CX) - 1, kt - gh - 6, X(CX), kt - gh, INK); px(X(CX) - 1, kt - gh - 5, GOLD); px(X(CX), kt - gh - 4, GOLD_L)
# 버팀벽 (밝은 세로 띠 + 작은 뾰족 지붕)
nb = KW // 2 + 1; bays = []
for i in range(nb):
    bx = kx0 + int(round(i * (kx1 - kx0) / (nb - 1)))
    bx = min(max(bx, kx0 + 3), kx1 - 3)
    rect(bx - 3, kt + 2, bx + 3, kb - 1, INK); rect(bx - 2, kt + 3, bx + 2, kb - 2, S_L); rect(bx + 1, kt + 3, bx + 2, kb - 2, S_M); rect(bx - 2, kt + 3, bx - 2, kb - 2, S_HI)
    for yy in range(kt + 12, kb - 6, 14): hline(bx - 2, bx + 2, yy, S_D)
    cone(bx, kt + 1, 4, 14)
    bays.append(bx)
# 높은 창 (버팀벽 사이) · Lv3은 두 줄
for a, b in zip(bays, bays[1:]):
    mx = (a + b) // 2
    if abs(mx - X(CX)) < 18: continue
    if LVL < 3: lancet(mx, kt + 10, 8, KH - 34)
    else: lancet(mx, kt + 10, 8, 40); lancet(mx, kt + 60, 8, 34)
    GLOW.append(rel(mx, kt + 22) + [44, 'keep'])
# 큰 문 (2칸 · 뾰족 아치 · 금 징) + 문 둘레 몰딩
dcx, dw, dh = X(CX), 26, 38 + LVL * 4
for k2, col in ((5, INK), (4, S_HI), (3, S_L), (2, INK)):
    lw = dw // 2 + k2
    for y in range(kb - dh - k2, kb - 1):
        kk = y - (kb - dh - k2); ins = max(0, lw - int(round(math.sqrt(max(0, (kk + 1) * lw * 2.0))))) if kk < lw else 0
        hline(dcx - lw + ins, dcx + lw - 1 - ins, y, col)
lw = dw // 2
for y in range(kb - dh, kb - 1):
    kk = y - (kb - dh); ins = max(0, lw - int(round(math.sqrt(max(0, (kk + 1) * lw * 2.0))))) if kk < lw else 0
    for xx in range(dcx - lw + ins, dcx + lw - ins):
        c = WOOD_L if (xx - dcx) % 6 == 0 else WOOD
        if xx == dcx or xx == dcx - 1: c = WOOD_D
        px(xx, y, c)
for yy in range(kb - dh + 14, kb - 3, 7):
    for xx in (dcx - 9, dcx - 4, dcx + 3, dcx + 8): px(xx, yy, GOLD)
rect(dcx - 3, kb - dh // 2, dcx - 2, kb - dh // 2 + 2, GOLD); rect(dcx + 1, kb - dh // 2, dcx + 2, kb - dh // 2 + 2, GOLD)
# 문 옆 깃발 자리 (게임에서 나라 색 천)
FLAGS.append(rel(dcx - dw // 2 - 12, kb - 22) + ['keep']); FLAGS.append(rel(dcx + dw // 2 + 12, kb - 22) + ['keep'])
# 모서리 작은 망루 (Lv2부터)
if LVL >= 2:
    for sx in (kx0 + 1, kx1 - 1):
        TB = round_tower(sx, kb - KH + 26, 8, 30, 26, wins=0)

# ───────────────────────── 옆 벽 (서·동)  기준 = 5
use('sides')
wall_v(X(0), X(2) - 1, Y(5) - 10, Y(F - 5) - 1)
wall_v(X(F - 2), X(F) - 1, Y(5) - 10, Y(F - 5) - 1)
MIDS = []
if LVL >= 3:  # 옆 가운데 망루 (따로 기준 줄)
    my = (5 + F - 5) // 2 + 1
    for sx, key in ((1, 'midW'), (F - 1, 'midE')):
        use(key); TB = round_tower(X(sx), Y(my), 16, 46, 40); FLAGS.append(rel(*TB) + [key]); MIDS.append((key, my, sx))

# ───────────────────────── 앞 (앞벽 + 정문 위 다리 + 정문 망루 2 + 앞 모서리 망루 2)  기준 = F-1
use('south')
fb = Y(F - 1)
wall_h(X(0), X(F) - 1, fb, 30, 2 * T - 2)
# 정문: 아치 구멍 (통로)
gx0, gx1 = X(CX - 1) - 2, X(CX + 1) + 1
for y in range(fb - 30, fb):
    kk = y - (fb - 30); lw = (gx1 - gx0) // 2
    ins = max(0, lw - int(round(math.sqrt(max(0, (kk + 1) * lw * 2.2))))) if kk < lw else 0
    for xx in range(gx0 + ins, gx1 - ins + 1):
        if xx in (gx0 + ins, gx1 - ins) or kk == 0: px(xx, y, INK)
        else: px(xx, y, (34, 30, 44, 255) if kk < 8 else (52, 48, 60, 255))
for yy in range(fb - 24, fb - 2, 4): hline(gx0 + 4, gx1 - 4, yy, (70, 62, 66, 255))  # 내린 쇠창살 끝
# 정문 위 문장 방패
sx, sy = X(CX), fb - 44
for y in range(sy - 10, sy + 12):
    k = y - (sy - 10); hw = 9 if k < 12 else max(1, 9 - (k - 12))
    hline(sx - hw - 1, sx + hw, y, INK)
    if hw > 1: hline(sx - hw, sx + hw - 1, y, RF_M if (y // 4) % 2 else RF_L)
rect(sx - 1, sy - 6, sx, sy + 6, GOLD); rect(sx - 5, sy - 1, sx + 4, sy, GOLD)
GT = []
for gcx in (X(CX - 3) + 2, X(CX + 3) - 2):  # 정문 망루
    TB = round_tower(gcx, fb + 2, 18, 66 + LVL * 4, 48 + LVL * 5); FLAGS.append(rel(*TB) + ['south']); GT.append(gcx)
for ccx in (X(1) + 6, X(F - 1) - 6):  # 앞 모서리 망루
    TB = round_tower(ccx, fb + 2, 18, 58 + LVL * 4, 44 + LVL * 5); FLAGS.append(rel(*TB) + ['south'])
TORCH += [rel(gx0 - 5, fb - 22), rel(gx1 + 5, fb - 22)]
GLOW.append(rel(GT[0], fb - 50) + [60, 'south']); GLOW.append(rel(GT[1], fb - 50) + [60, 'south'])

# ───────────────────────── 막힘 칸 (0 길 · 1 막힘 · 2 본관 문)
grid = [[1] * F for _ in range(F)]
def B(x0, y0, x1, y1, v=1):
    for y in range(max(0, y0), min(F, y1 + 1)):
        for x in range(max(0, x0), min(F, x1 + 1)): grid[y][x] = v
B(2, 5, F - 3, F - 6, 0)                       # 안뜰
B(CX - KW // 2, 0, CX + KW // 2 - 1, KB - 1)   # 본관
B(CX - 1, KB - 1, CX, KB - 1, 2)                # 본관 문 (위로 걸어 들어가면 실내)
B(2, 5, 3, 5); B(F - 4, 5, F - 3, 5)           # 뒤 모서리 망루 발
if LVL >= 2:
    for sx in (CX - KW // 2 - 2, CX + KW // 2 + 2): B(sx - 1, 5, sx, 5)
for b in BEDS: B(b[0], b[1], b[0] + b[2] - 1, b[1] + b[3] - 1)
for hx, hy in HEDGE: B(hx, hy, hx, hy)
for bx, by in BRAZ: B(bx, by, bx, by)
B(2, F - 6, 3, F - 6); B(F - 4, F - 6, F - 3, F - 6)           # 앞 모서리 망루 발
B(CX - 4, F - 6, CX - 2, F - 6); B(CX + 1, F - 6, CX + 3, F - 6)  # 정문 망루 발
B(CX - 1, F - 5, CX, F - 2, 0)                  # 정문 통로
B(0, F - 1, F - 1, F - 1, 0)                    # 바깥 계단 줄
for key, my, sx in MIDS: B(sx - 1 if sx < CX else sx - 2, my - 1, sx + 1 if sx < CX else sx, my - 1); B(2 if sx < CX else F - 4, my - 1, 3 if sx < CX else F - 3, my - 1)

# ───────────────────────── 저장: 부분별로 잘라 세로로 쌓기
BASE = {'floor': None, 'back': 5, 'keep': KB, 'sides': 5, 'south': F - 1}
for key, my, sx in MIDS: BASE[key] = my
order = ['floor', 'back', 'keep', 'sides'] + [m[0] for m in MIDS] + ['south']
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
# 미리보기 (풀밭 위 · 2배) + 칸 겹침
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
