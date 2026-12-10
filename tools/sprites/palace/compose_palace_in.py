# 왕궁 실내 (왕좌의 방) 18×13칸 · 16px. 전부 새로 그림 (닌자 어드벤처 색 + 차분한 돌)
import sys, json, random
from PIL import Image
OUT = sys.argv[1]
T = 16; RW, RH = 18, 13; OYT = 2   # 위로 2칸 (기둥·왕좌 머리)
W, H = RW * T, (RH + OYT) * T; OY = OYT * T
def X(tx): return int(round(tx * T))
def Y(ty): return int(round(ty * T + OY))
INK = (20, 27, 27, 255)
ST_HI = (196, 200, 190, 255); ST_L = (163, 166, 154, 255); ST_M = (128, 136, 118, 255); ST_D = (95, 108, 94, 255); ST_DD = (74, 80, 72, 255); ST_SH = (40, 38, 44, 255)
MORT = (84, 92, 80, 255)
FL_A = (92, 96, 104, 255); FL_B = (78, 82, 92, 255); FL_J = (58, 60, 70, 255); FL_HI = (110, 114, 122, 255)
R_L = (196, 66, 78, 255); R_M = (156, 44, 68, 255); R_D = (110, 30, 56, 255); R_DD = (70, 20, 44, 255)
GOLD = (255, 200, 92, 255); GOLD_D = (214, 138, 58, 255); GOLD_L = (255, 236, 160, 255)
WOOD = (122, 70, 54, 255); WOOD_D = (80, 46, 40, 255); WOOD_L = (158, 98, 70, 255)
GLOW = (190, 214, 236, 255); GLOW_L = (226, 238, 248, 255); GLOW_D = (140, 170, 200, 255)  # 창 = 차가운 하늘빛
PAPER = (232, 214, 170, 255); PAPER_D = (196, 172, 124, 255)
G_D = (46, 82, 58, 255); G_M = (62, 106, 66, 255); G_L = (92, 132, 70, 255)
L = {k: Image.new('RGBA', (W, H), (0, 0, 0, 0)) for k in ('floor', 'throne', 'pil0', 'pil1', 'pil2', 'pil3', 'table', 'shelfL', 'knightR', 'bin', 'plantL', 'plantR', 'knightL2', 'knightR2')}
P = None
def use(k):
    global P; P = L[k].load()
def px(x, y, c):
    if 0 <= x < W and 0 <= y < H and c is not None:
        if len(c) == 4 and c[3] < 255 and P[x, y][3] > 0:
            a = c[3] / 255; b = P[x, y]; P[x, y] = (int(b[0] * (1 - a) + c[0] * a), int(b[1] * (1 - a) + c[1] * a), int(b[2] * (1 - a) + c[2] * a), b[3])
        else: P[x, y] = c
def rect(x0, y0, x1, y1, c):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): px(x, y, c)
rnd = random.Random(7)
def bricks(x0, y0, x1, y1, base=ST_M, hi=ST_L, lo=ST_D, mort=MORT, bw=10, bh=6):
    for y in range(y0, y1 + 1):
        row = (y - y0) // bh; off = (bw // 2) if row % 2 else 0
        for x in range(x0, x1 + 1):
            ry = (y - y0) % bh; cx = (x - x0 + off) % bw
            if ry == bh - 1 or cx == 0: px(x, y, mort); continue
            px(x, y, hi if ry == 0 else (lo if rnd.random() < 0.05 else base))

# ───────────── 바닥·벽 (floor 층)
use('floor')
rect(0, 0, W - 1, H - 1, (0, 0, 0, 0))
# 바닥: 어두운 돌 체크 (16×16 판, 가장자리 어둡게)
for y in range(Y(3), Y(12)):
    for x in range(X(1), X(17)):
        bx, by = x // 16, (y - OY) // 16; lx, ly = x % 16, (y - OY) % 16
        c = FL_A if (bx + by) % 2 == 0 else FL_B
        if lx == 0 or ly == 0: c = FL_J
        elif ly == 1: c = FL_HI if c == FL_A else (88, 92, 100, 255)
        px(x, y, c)
for y in range(Y(3), Y(3) + 10): # 벽 바로 아래 어둡게
    a = int(110 * (1 - (y - Y(3)) / 10)); rect(X(1), y, X(17) - 1, y, (16, 14, 26, a))
# 뒷벽 (rows 0..2): 위 테두리 + 돌벽 + 굽도리
rect(0, Y(0) - OY, W - 1, Y(0) + 3, INK)
rect(0, Y(0) + 4, W - 1, Y(0) + 7, WOOD_D); rect(0, Y(0) + 4, W - 1, Y(0) + 4, WOOD)
bricks(X(1), Y(0) + 8, X(17) - 1, Y(3) - 5, base=(110, 116, 108, 255), hi=(132, 138, 128, 255), lo=(92, 98, 90, 255), mort=(70, 74, 68, 255))
rect(X(1), Y(3) - 4, X(17) - 1, Y(3) - 1, INK); rect(X(1), Y(3) - 3, X(17) - 1, Y(3) - 2, ST_DD); rect(X(1), Y(3) - 3, X(17) - 1, Y(3) - 3, ST_D)
# 높은 창 3개 (가운데는 왕좌 뒤라 문장, 양옆 4개)
def tall_win(cx, y0, w, h):
    hw = w // 2
    for y in range(y0, y0 + h):
        k = y - y0; ins = max(0, hw - int((k + 0.5) * 1.6)) if k < hw * 0.7 else 0
        a, b = cx - hw + ins, cx + hw - 1 - ins
        rect(a - 1, y, b + 1, y, INK)
        if a <= b: rect(a, y, b, y, GLOW_L if k < h * 0.3 else GLOW if k < h * 0.75 else GLOW_D)
    for y in range(y0 + 3, y0 + h - 1): px(cx, y, ST_DD)
    for yy in (y0 + h // 3, y0 + 2 * h // 3): rect(cx - hw + 1, yy, cx + hw - 2, yy, ST_DD)
    rect(cx - hw - 2, y0 + h, cx + hw + 1, y0 + h + 1, INK); rect(cx - hw - 1, y0 + h, cx + hw, y0 + h, ST_L)
for cx in (X(2.5), X(5.5), X(12.5), X(15.5)): tall_win(cx, Y(0) + 11, 12, 25)
# 벽 횃불 걸이 4개 (불은 게임에서)
for cx in (X(4), X(14)):
    rect(cx - 2, Y(1.6), cx + 1, Y(1.6) + 7, INK); rect(cx - 1, Y(1.6) + 1, cx, Y(1.6) + 6, WOOD_L)
    rect(cx - 3, Y(1.6) - 2, cx + 2, Y(1.6), INK); rect(cx - 2, Y(1.6) - 1, cx + 1, Y(1.6) - 1, GOLD_D)
# 옆벽 (cols 0, 17) + 아래벽 (row 12, 문 8..9)
for (a, b) in ((0, X(1) - 1), (X(17), W - 1)):
    rect(a, Y(0), b, Y(13) - 1, (34, 32, 42, 255)); rect(a + (b - a) // 2, Y(0), a + (b - a) // 2, Y(13) - 1, (46, 44, 54, 255))
rect(X(1) - 1, Y(0) + 8, X(1) - 1, Y(13) - 1, INK); rect(X(17), Y(0) + 8, X(17), Y(13) - 1, INK)
rect(0, Y(12), X(8) - 1, Y(13) - 1, (34, 32, 42, 255)); rect(X(10), Y(12), W - 1, Y(13) - 1, (34, 32, 42, 255))
rect(X(1), Y(12), X(8) - 1, Y(12) + 1, INK); rect(X(10), Y(12), X(17) - 1, Y(12) + 1, INK)
# 문 (바닥 빛)
for y in range(Y(12), Y(13)):
    k = (y - Y(12)) / 16
    rect(X(8), y, X(10) - 1, y, (int(120 + 80 * k), int(110 + 70 * k), int(90 + 40 * k), 255))
rect(X(8) - 2, Y(12), X(8) - 1, Y(13) - 1, INK); rect(X(10), Y(12), X(10) + 1, Y(13) - 1, INK)
# 단 (rows 3..4, cols 5..12) + 계단 (row 5 위)
dx0, dx1 = X(5), X(13) - 1
rect(dx0 - 1, Y(3), dx1 + 1, Y(5) + 1, INK)
for y in range(Y(3), Y(5)):
    for x in range(dx0, dx1 + 1):
        lx, ly = (x - dx0) % 16, (y - Y(3)) % 16
        c = (124, 128, 136, 255) if (lx and ly) else (96, 100, 110, 255)
        px(x, y, c)
rect(dx0, Y(5) - 2, dx1, Y(5) - 1, (150, 154, 160, 255))
for k in range(2):  # 계단 2단 (단 앞)
    y0 = Y(5) + k * 4
    rect(X(7) - 1 - k * 2, y0, X(11) + k * 2, y0 + 4, INK)
    rect(X(7) - k * 2, y0 + 1, X(11) - 1 + k * 2, y0 + 3, (140, 144, 150, 255)); rect(X(7) - k * 2, y0 + 1, X(11) - 1 + k * 2, y0 + 1, (170, 174, 178, 255))
# 빨간 융단 (문 → 단): cols 8..9, rows 5.5..12 + 단 위 짧게
def carpet(x0, x1, y0, y1):
    rect(x0, y0, x1, y1, R_M)
    rect(x0, y0, x0 + 1, y1, GOLD_D); rect(x1 - 1, y0, x1, y1, GOLD_D)
    rect(x0 + 2, y0, x0 + 2, y1, R_DD); rect(x1 - 2, y0, x1 - 2, y1, R_DD)
    for y in range(y0 + 4, y1, 10):
        cx = (x0 + x1) // 2; px(cx, y, GOLD); px(cx - 1, y + 1, GOLD); px(cx + 1, y + 1, GOLD); px(cx, y + 2, GOLD)
carpet(X(8) - 2, X(10) + 1, Y(5) + 8, Y(12) - 1)
carpet(X(8) - 2, X(10) + 1, Y(3) + 4, Y(5) - 3)
# 바닥 그림자: 기둥·테이블 자리 (빛 = 창, 위)
# ───────────── 왕좌 (throne 층) cols 8..9 row 3, 위로 솟음
use('throne')
tx0, tx1, tb = X(8) - 3, X(10) + 2, Y(4) - 2
rect(tx0, tb - 40, tx1, tb, INK)
rect(tx0 + 1, tb - 39, tx1 - 1, tb - 1, GOLD_D)
rect(tx0 + 4, tb - 36, tx1 - 4, tb - 14, R_M); rect(tx0 + 4, tb - 36, tx0 + 5, tb - 14, R_L); rect(tx1 - 5, tb - 36, tx1 - 4, tb - 14, R_D)  # 등받이 쿠션
for y in range(tb - 46, tb - 39):  # 꼭대기 장식 (뾰족 3개)
    k = tb - 39 - y
    for cx in (tx0 + 3, (tx0 + tx1) // 2, tx1 - 3):
        hw = max(0, 3 - k // 2) if cx != (tx0 + tx1) // 2 else max(0, 4 - k // 2)
        if hw: rect(cx - hw, y, cx + hw, y, INK); rect(cx - hw + 1, y, cx + hw - 1, y, GOLD)
rect(tx0 + 1, tb - 39, tx1 - 1, tb - 38, GOLD_L)
rect(tx0 - 3, tb - 18, tx1 + 3, tb - 8, INK); rect(tx0 - 2, tb - 17, tx1 + 2, tb - 9, GOLD_D); rect(tx0 - 2, tb - 17, tx1 + 2, tb - 16, GOLD)  # 팔걸이
rect(tx0 + 2, tb - 14, tx1 - 2, tb - 7, R_M); rect(tx0 + 2, tb - 14, tx1 - 2, tb - 13, R_L)  # 앉는 쿠션
rect(tx0, tb - 7, tx1, tb, INK); rect(tx0 + 1, tb - 6, tx1 - 1, tb - 1, GOLD_D); rect(tx0 + 1, tb - 6, tx1 - 1, tb - 6, GOLD)
px((tx0 + tx1) // 2, tb - 27, GOLD_L); rect((tx0 + tx1) // 2 - 1, tb - 26, (tx0 + tx1) // 2 + 1, tb - 24, GOLD)
# ───────────── 기둥 4개 (cols 5, 12 · rows 6, 9)
PILS = [(5, 6), (12, 6), (5, 9), (12, 9)]
for i, (cx_t, ry) in enumerate(PILS):
    use('pil%d' % i)
    cx, b = X(cx_t + 0.5), Y(ry + 1) - 3
    w = 12; x0, x1 = cx - w // 2, cx + w // 2 - 1; top = b - 52
    rect(x0 - 2, b - 5, x1 + 2, b, INK); rect(x0 - 1, b - 4, x1 + 1, b - 1, ST_L); rect(x0 - 1, b - 1, x1 + 1, b - 1, ST_D)  # 받침
    rect(x0, top, x1, b - 5, INK)
    for y in range(top + 1, b - 5):
        for x in range(x0 + 1, x1):
            u = (x - x0) / (x1 - x0)
            c = ST_HI if u < 0.25 else ST_L if u < 0.55 else ST_M if u < 0.8 else ST_D
            if (x - x0) in (3, 7) and c in (ST_L, ST_M): c = ST_M if c == ST_L else ST_D  # 세로 홈
            px(x, y, c)
    rect(x0 - 3, top - 5, x1 + 3, top, INK); rect(x0 - 2, top - 4, x1 + 2, top - 1, ST_L); rect(x0 - 2, top - 4, x1 + 2, top - 4, ST_HI)  # 머리
    rect(x0 - 1, top + 6, x1 + 1, top + 13, INK); rect(x0, top + 7, x1, top + 12, R_M); rect(x0, top + 7, x0 + 1, top + 12, R_L)  # 빨간 띠
    rect(cx - 1, top + 8, cx, top + 11, GOLD)
# ───────────── 전략 테이블 (cols 1..3, rows 6..7): 큰 지도 탁자
use('table')
x0, x1, y0, b = X(1) + 2, X(4) - 3, Y(6) + 2, Y(8) - 2
rect(x0, y0, x1, b - 8, INK); rect(x0 + 1, y0 + 1, x1 - 1, b - 9, WOOD); rect(x0 + 1, y0 + 1, x1 - 1, y0 + 1, WOOD_L)
rect(x0 + 1, b - 8, x1 - 1, b - 5, INK); rect(x0 + 2, b - 8, x1 - 2, b - 6, WOOD_D)  # 앞판
for lx in (x0 + 2, x1 - 3): rect(lx, b - 6, lx + 1, b - 1, INK)  # 다리
mx0, my0, mx1, my1 = x0 + 4, y0 + 4, x1 - 4, b - 12  # 지도
rect(mx0, my0, mx1, my1, PAPER_D); rect(mx0 + 1, my0 + 1, mx1 - 1, my1 - 1, PAPER)
r2 = random.Random(3)
for _ in range(26):
    x, y = r2.randint(mx0 + 2, mx1 - 3), r2.randint(my0 + 2, my1 - 3)
    rect(x, y, x + 1, y + 1, (G_L, (120, 160, 200, 255), PAPER_D, G_M)[r2.randint(0, 3)])
for (x, y, c) in ((mx0 + 8, my0 + 6, R_M), (mx1 - 9, my0 + 9, (60, 110, 200, 255)), (mx0 + 18, my1 - 5, GOLD)):  # 말(깃발)
    rect(x, y - 5, x, y, INK); rect(x + 1, y - 5, x + 3, y - 3, c)
rect(mx1 - 6, my1 - 6, mx1 - 3, my1 - 3, (220, 220, 230, 255))  # 컴퍼스
# ───────────── 책장 (cols 1..2, row 3)
use('shelfL')
x0, x1, b = X(1) + 1, X(3) - 2, Y(4) - 1
rect(x0, b - 34, x1, b, INK); rect(x0 + 1, b - 33, x1 - 1, b - 1, WOOD)
for sy in (b - 26, b - 16, b - 6):
    rect(x0 + 2, sy - 6, x1 - 2, sy, WOOD_D)
    x = x0 + 3
    while x < x1 - 3:
        bw = r2.randint(2, 3); c = (R_M, (60, 110, 160, 255), G_M, GOLD_D, (120, 80, 150, 255))[r2.randint(0, 4)]
        rect(x, sy - 5 + r2.randint(0, 1), x + bw - 1, sy - 1, c); x += bw + 1
    rect(x0 + 1, sy, x1 - 1, sy + 1, WOOD_L)
# ───────────── 기사 갑옷 석상 (row 3 오른쪽, rows 10 양옆)
def knight(layer, cx_t, ry):
    use(layer); cx, b = X(cx_t + 0.5), Y(ry + 1) - 2
    rect(cx - 7, b - 4, cx + 6, b, INK); rect(cx - 6, b - 3, cx + 5, b - 1, ST_M); rect(cx - 6, b - 3, cx + 5, b - 3, ST_L)  # 받침
    rect(cx - 5, b - 24, cx + 4, b - 4, INK); rect(cx - 4, b - 23, cx + 3, b - 5, (150, 156, 168, 255)); rect(cx - 4, b - 23, cx - 3, b - 5, (190, 196, 206, 255)); rect(cx + 2, b - 23, cx + 3, b - 5, (110, 116, 130, 255))  # 몸
    rect(cx - 4, b - 14, cx + 3, b - 13, (90, 96, 110, 255))
    rect(cx - 4, b - 33, cx + 3, b - 24, INK); rect(cx - 3, b - 32, cx + 2, b - 25, (170, 176, 188, 255)); rect(cx - 3, b - 29, cx + 2, b - 29, ST_SH)  # 투구
    rect(cx - 1, b - 37, cx, b - 33, R_M)  # 깃털
    rect(cx + 5, b - 30, cx + 6, b - 4, INK); rect(cx + 5, b - 29, cx + 5, b - 5, (200, 206, 216, 255)); rect(cx + 3, b - 18, cx + 8, b - 17, GOLD_D)  # 칼
    rect(cx - 9, b - 22, cx - 4, b - 12, INK); rect(cx - 8, b - 21, cx - 5, b - 13, R_M); rect(cx - 7, b - 19, cx - 6, b - 15, GOLD)  # 방패
knight('knightR', 15, 3); knight('knightL2', 1, 10); knight('knightR2', 16, 10)
# ───────────── 쓰레기통 (col 15, row 7)
use('bin')
cx, b = X(15.5), Y(8) - 3
rect(cx - 7, b - 16, cx + 6, b, INK); rect(cx - 6, b - 15, cx + 5, b - 1, (96, 102, 110, 255)); rect(cx - 6, b - 15, cx - 5, b - 1, (130, 136, 146, 255)); rect(cx + 4, b - 15, cx + 5, b - 1, (70, 74, 82, 255))
for x in range(cx - 3, cx + 4, 3): rect(x, b - 13, x, b - 3, (70, 74, 82, 255))
rect(cx - 8, b - 19, cx + 7, b - 15, INK); rect(cx - 7, b - 18, cx + 6, b - 16, (140, 146, 156, 255)); rect(cx - 2, b - 21, cx + 1, b - 19, INK)
# ───────────── 화분 (cols 1, 16 · row 11)
def plant(layer, cx_t, ry):
    use(layer); cx, b = X(cx_t + 0.5), Y(ry + 1) - 2
    rect(cx - 5, b - 9, cx + 4, b, INK); rect(cx - 4, b - 8, cx + 3, b - 1, WOOD); rect(cx - 4, b - 8, cx + 3, b - 7, WOOD_L)
    for (dx, dy, r) in ((0, -16, 6), (-5, -12, 4), (5, -12, 4), (0, -22, 4)):
        for y in range(b + dy - r, b + dy + r + 1):
            for x in range(cx + dx - r, cx + dx + r + 1):
                d = ((x - cx - dx) ** 2 + (y - b - dy) ** 2) ** 0.5
                if d <= r: px(x, y, INK if d > r - 1 else (G_L if (x - cx - dx) < -1 and (y - b - dy) < -1 else G_M if d < r - 2.5 else G_D))
plant('plantL', 1, 11); plant('plantR', 16, 11)

# ───────────── 막힘 칸 (0 바닥 · 1 막힘 · 10 문)
grid = [[0] * RW for _ in range(RH)]
def B(x0, y0, x1, y1, v=1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): grid[y][x] = v
B(0, 0, 17, 2); B(0, 0, 0, 12); B(17, 0, 17, 12); B(0, 12, 17, 12)
B(8, 12, 9, 12, 10)
B(8, 3, 9, 3)                         # 왕좌
B(5, 3, 5, 3); B(12, 3, 12, 3)        # 화로 (게임에서 그림)
for (cx_t, ry) in PILS: B(cx_t, ry, cx_t, ry)
B(1, 6, 3, 7)                         # 전략 테이블
B(1, 3, 2, 3); B(15, 3, 15, 3)        # 책장 · 기사
B(1, 10, 1, 10); B(16, 10, 16, 10)    # 기사 2
B(15, 7, 15, 7)                       # 쓰레기통
B(1, 11, 1, 11); B(16, 11, 16, 11)    # 화분
# ───────────── 저장
BASE = {'floor': None, 'throne': 4, 'table': 8, 'shelfL': 4, 'knightR': 4, 'knightL2': 11, 'knightR2': 11, 'bin': 8, 'plantL': 12, 'plantR': 12}
for i, (cx_t, ry) in enumerate(PILS): BASE['pil%d' % i] = ry + 1
parts, ims, yacc = [], [], 0
for k, im in L.items():
    bb = im.getbbox()
    if not bb: continue
    c = im.crop(bb); ims.append(c)
    parts.append({'k': k, 'sx': 0, 'sy': yacc, 'w': c.width, 'h': c.height, 'dx': bb[0], 'dy': bb[1] - OY, 'base': BASE[k]})
    yacc += c.height + 1
atlas = Image.new('RGBA', (max(i.width for i in ims), yacc), (0, 0, 0, 0))
for p, c in zip(parts, ims): atlas.alpha_composite(c, (0, p['sy']))
atlas.save(OUT + '/palace_in.png')
meta = {'w': RW, 'h': RH, 'parts': parts, 'grid': ''.join(''.join(str(min(v, 9)) if v < 10 else 'D' for v in r) for r in grid),
        'banners': [[X(7), Y(0) + 9 - OY], [X(11), Y(0) + 9 - OY]], 'brazier': [[5, 3], [12, 3]],
        'sconce': [[X(4) - 1, Y(1.6) - 4 - OY], [X(14) - 1, Y(1.6) - 4 - OY]],
        'enter': [8.5, 11], 'table': [1, 6, 3, 7], 'bin': [15, 7], 'throne': [8, 3]}
json.dump(meta, open(OUT + '/palace_in_meta.json', 'w'))
# 미리보기 (2배, y 정렬해서 합치기)
full = Image.new('RGBA', (W, H), (23, 19, 31, 255))
full.alpha_composite(L['floor'])
for k in sorted([k for k in L if k != 'floor' and L[k].getbbox()], key=lambda k: BASE[k]): full.alpha_composite(L[k])
full.resize((W * 2, H * 2), Image.NEAREST).save(OUT + '/preview_in.png')
ov = full.copy(); op = ov.load()
for gy in range(RH):
    for gx in range(RW):
        v = grid[gy][gx]; col = (255, 40, 40, 90) if v == 1 else (60, 200, 255, 140) if v == 10 else (60, 255, 90, 45)
        for y in range(gy * T + OY, gy * T + OY + T):
            for x in range(gx * T, gx * T + T):
                b = op[x, y]; a = col[3] / 255; op[x, y] = (int(b[0] * (1 - a) + col[0] * a), int(b[1] * (1 - a) + col[1] * a), int(b[2] * (1 - a) + col[2] * a), 255)
ov.resize((W * 2, H * 2), Image.NEAREST).save(OUT + '/preview_in_grid.png')
print(json.dumps({k: v for k, v in meta.items() if k not in ('grid', 'parts')}), len(parts))
