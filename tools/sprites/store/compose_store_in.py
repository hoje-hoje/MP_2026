# 제작소(= 나라 저장소) 실내 (15×12칸 · 16px 그림 → 게임에서 2배) · 12/10 밤 9
# 선생님: "건물 시스템 먼저" · "제작대는 제작소 안으로" → 저장소 문으로 들어가면 작업장: 가운데 큰 제작대 + 왼쪽 나라 상자
# 원칙 (docs/MAKER_STUDY.md · 꾸미기 가게와 같은 틀): 벽 3칸(윗면·회벽+기둥·둥근 돌 징두리) · 벽 밑 바닥 1칸 그늘 ·
#   방 하나에 주인공 하나(가운데 축 끝 제작대) · 가운데 길(문 3칸)은 비우고 가구는 벽에 · 빛은 왼쪽 위 · 조명은 게임에서 덮음 ·
#   "안 네모나게": 둥근 융단 · 둥근 창 · 둥근 통 · 둥근 뚜껑 상자 · 둥근 끝 제작대 · 통나무 둥근 끝 · 둥근 숫돌
# 픽셀은 하나도 가져오지 않고 전부 코드로 직접 그림.
# 실행: python3 compose_store_in.py <출력 폴더> → store_in.png(세로로 쌓은 부분 그림) · store_in_meta.json · preview.png
import sys, os, json, math, random
from PIL import Image, ImageFilter, ImageChops

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
T = 16; GW, GH = 15, 12; W, H = GW * T, GH * T
DOOR = (6, 8)              # 아래 벽 가운데 3칸
def C(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
FLOOR = [C(x) for x in ['34261c', '463222', '58402c', '6a4e36', '7c5e42', '8e6e4e', 'a07e5a', 'b28e68', 'c29e76']]   # 참나무 판자
DW = [C(x) for x in ['1c1410', '281c16', '38281e', '4a3626', '5c4430', '70543a', '866646']]                        # 짙은 나무 (기둥·가구)
LW = [C(x) for x in ['5a3e26', '74522e', '8e683a', 'a8804a', 'c09a5e', 'd6b276', 'e8ca94']]                        # 밝은 나무 (제작대 윗면·널빤지)
PLAS = [C(x) for x in ['3e3630', '4c433a', '5a5044', '685e50', '766c5c', '847a68']]                              # 회벽 (흙빛 · 어두운 방)
STONE = [C(x) for x in ['242022', '322c2c', '403938', '4e4644', '5e5552', '6e6560', '80766e']]                     # 둥근 돌 징두리
IRON = [C(x) for x in ['1c1e24', '2c2f36', '40444c', '565b64', '70767e', '9298a0', 'c0c6cc']]
GOLD = [C(x) for x in ['5e3e1c', '8a5e2a', 'b8843c', 'dcac5a', 'f4d488', 'fff2c4']]
TEAL = [C(x) for x in ['142c2e', '1c3a3c', '264a4a', '30605c', '3e7670', '528c84', '6ea49a']]                       # 융단 (진홍 가게와 다른 색)
MUST = [C(x) for x in ['5a3e16', '7a5620', 'a0742e', 'c49440', 'deb25c']]
CREAM = [C(x) for x in ['7a6a5c', '9a8a78', 'b8a892', 'd4c6ac', 'ece0c8', 'faf4e4']]
GLASS = [C(x) for x in ['1e2a44', '2a3c5c', '3a5274', '50698c', '6e88a8', '9ab0c8', 'd0dcea']]
LEAF = [C(x) for x in ['1c3a2c', '264c34', '325e3c', '427446', '568a50', '70a05c']]
POT = [C(x) for x in ['4a2a22', '6a3a2a', '8a4e34', 'a86642', 'c27e52']]
SACK = [C(x) for x in ['4a3a26', '5e4a30', '74603e', '8a7650', 'a08c64', 'b8a47c']]
OUTL = C('1a1014')
rnd = random.Random(1210 + 9)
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
PARTS = []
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
def ell_y(cx, rx, ry, x): n = (x + 0.5 - cx) / rx; return ry * math.sqrt(max(0.0, 1 - n * n))
def lcyl(n): n = max(-1.0, min(1.0, n)); z = math.sqrt(max(0.0, 1 - n * n)); return 0.16 + 0.8 * max(0.0, (-0.55 * n + 0.78 * z)) / 0.955
def vnoise(x, y, sc, seed):
    gx, gy = x / sc, y / sc; x0, y0 = int(math.floor(gx)), int(math.floor(gy)); fx, fy = gx - x0, gy - y0
    def r(a, b): return (hsh(a, b, seed) % 1000) / 1000.0
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * sx; b = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * sx
    return a + (b - a) * sy

# ═════════ 바닥 (참나무 널빤지 · 가장자리 어둡게 · 벽 밑 1칸 그늘)
FX0, FX1, FY0, FY1 = T, W - T, 3 * T, H - T
cv = Cv(); PH = 6; rows = {}
for py in range(FY0 // PH - 1, H // PH + 2):
    xs, x = [], FX0 - rnd.randint(0, 40)
    while x < W + 60: xs.append(x); x += rnd.randint(28, 58)
    rows[py] = xs
for y in range(FY0, H):
    for x in range(FX0, FX1):
        if y >= FY1 and not (DOOR[0] * T <= x < (DOOR[1] + 1) * T): continue
        r = y // PH; fy = y % PH; xs = rows[r]
        j = max(i for i in range(len(xs)) if xs[i] <= x); pid = hsh(r, j, 9)
        v = 0.55 + ((pid % 7) - 3) * 0.035
        g = math.sin((x + (pid % 50)) * 0.09 + fy * 1.7 + math.sin(x * 0.03 + pid) * 2.2)
        if g > 0.86: v -= 0.07
        elif g < -0.92: v += 0.04
        v += (vnoise(x, y, 18, 9) - 0.5) * 0.08
        if fy == 0: v = 0.22
        elif fy == 1: v += 0.05
        if x == xs[j] and fy: v = 0.26
        elif x == xs[j] + 1 and fy: v += 0.05
        if pid % 6 == 0 and fy == 3 and abs(x - xs[j] - 8 - (pid >> 8) % 30) <= 1: v -= 0.12        # 옹이
        if hsh(x, y, 3) % 97 == 0: v += 0.1                                                          # 톱밥 부스러기
        if y < FY0 + T: v -= 0.2 * (1 - (y - FY0) / T) ** 1.4
        if x < FX0 + 6: v -= 0.1 * (1 - (x - FX0) / 6)
        if x >= FX1 - 6: v -= 0.1 * (1 - (FX1 - 1 - x) / 6)
        if FY1 - 4 <= y < FY1: v -= 0.06 * (y - FY1 + 5) / 4
        dx, dy = (x - W / 2) / (W / 2), (y - (FY0 + FY1) / 2) / ((FY1 - FY0) / 2)
        v -= 0.06 * (dx * dx + dy * dy)
        cv.put(x, y, rc(FLOOR, ri(FLOOR, v)))
commit(cv, edge=False)

# ═════════ 둥근 짠 융단 (청록 + 겨자 고리 + 땋은 테) · 문 앞 반달 깔개
RCX, RCY, RRX, RRY = W / 2, 7.7 * T, 4.4 * T, 2.15 * T
cv = Cv()
for y in range(int(RCY - RRY) - 2, int(RCY + RRY) + 3):
    for x in range(int(RCX - RRX) - 2, int(RCX + RRX) + 3):
        dx, dy = (x + 0.5 - RCX) / RRX, (y + 0.5 - RCY) / RRY; d = math.sqrt(dx * dx + dy * dy)
        if d > 1: continue
        a = math.atan2(dy, dx); bump = ((int((a + math.pi) * 22) + int(d * 30)) % 2)
        if d > 0.93: c = TEAL[1] if bump else TEAL[2]                                  # 땋은 테
        elif d > 0.88: c = MUST[2] if bump else MUST[3]
        elif d > 0.8: c = TEAL[3] if bump else TEAL[2]
        elif d > 0.75: c = CREAM[3] if bump else CREAM[2]
        elif d > 0.56: c = TEAL[4] if (int(d * 60) % 3) else TEAL[3]                     # 짠 고리 결
        elif d > 0.5: c = MUST[3] if bump else MUST[2]
        elif d > 0.3: c = TEAL[3] if (int(d * 60) % 3) else TEAL[2]
        elif d > 0.24: c = CREAM[4] if bump else CREAM[3]
        else: c = MUST[3] if d > 0.1 else MUST[4]
        if 0.6 < d < 0.72 and abs(((a / (2 * math.pi)) * 16) % 1 - 0.5) < 0.12: c = CREAM[4]   # 점 무늬
        cv.put(x, y, c)
MX, MY, MRX, MRY = W / 2, H - T, 1.7 * T, 0.75 * T      # 문 앞 반달 깔개
for y in range(int(MY - MRY), int(MY)):
    for x in range(int(MX - MRX), int(MX + MRX) + 1):
        dx, dy = (x + 0.5 - MX) / MRX, (y + 0.5 - MY) / MRY; d = math.sqrt(dx * dx + dy * dy)
        if d > 1: continue
        cv.put(x, y, MUST[1] if d > 0.86 else (SACK[3] if (x + y) % 3 else SACK[2]))
commit(cv, edge=False)

# ═════════ 벽 (뒤 벽 3칸: 윗면 · 회벽 + 기둥 + 휜 버팀대 · 둥근 돌 징두리) + 옆·아래 벽 윗면
cv = Cv()
POSTS = [T + 2, 4.5 * T, 10.5 * T, W - T - 4]
def post_at(x): return any(abs(x + 0.5 - p) <= 2.5 for p in POSTS)
for y in range(0, 3 * T):
    for x in range(T, W - T):
        if y <= 1: c = DW[1]
        elif y <= 4: c = DW[3] if y < 4 else DW[2]
        elif y == 5: c = DW[4]
        elif y < 31:
            c = rc(PLAS, ri(PLAS, 0.55 + (vnoise(x, y, 6, 4) - 0.5) * 0.22 - (0.25 * (10 - y) / 4 if y < 10 else 0)))
            if hsh(x // 2, y // 2, 5) % 41 == 0: c = PLAS[1]
            for p in POSTS:                                                    # 휜 버팀대 (기둥에서 둥글게)
                for side in (-1, 1):
                    cx2, cy2, R0 = p + side * 13, 6, 13
                    dd = math.hypot(x + 0.5 - cx2, y + 0.5 - cy2)
                    if (x - p) * side > 0 and y > 6 and R0 - 1.4 <= dd <= R0 + 1.4 and abs(x - p) < 14:
                        c = DW[4] if dd < R0 else DW[2]
            if post_at(x):
                p = min(POSTS, key=lambda q: abs(x + 0.5 - q)); u = x + 0.5 - p
                c = DW[5] if u < -1 else DW[4] if u < 1 else DW[2]
        elif y == 31: c = DW[3]
        elif y == 32: c = DW[1]
        elif y < 46:                                                            # 둥근 돌 징두리 (둥근 돌 두 줄)
            row = 0 if y < 39 else 1; yy = y - (33 if row == 0 else 39)
            off = 0 if row == 0 else 5; k = (x - T + off) // 10; u = (x - T + off) % 10
            hh = 6 if row == 0 else 7; jit = hsh(k, row, 7) % 3
            nx, ny = (u - 4.5) / 4.8, (yy - (hh - 1) / 2) / (hh / 2 + 0.4)
            if nx * nx + ny * ny > 1: c = STONE[0]
            else: c = rc(STONE, ri(STONE, 0.6 - 0.28 * nx - 0.32 * ny + jit * 0.05))
        elif y == 46: c = DW[2]
        else: c = DW[1]
        if x < T + 3 and 6 < y < 46 and not post_at(x): c = rc(PLAS if y < 31 else STONE, 1)
        if x >= W - T - 3 and 6 < y < 46 and not post_at(x): c = rc(PLAS if y < 31 else STONE, 1)
        cv.put(x, y, c)
def cap_px(x, y, inner):
    if inner == 0: return DW[3]
    if inner == 1: return DW[2]
    return DW[1] if (hsh(x // 4, y // 4) % 5) else DW[0]
for y in range(0, H):
    for x in list(range(0, T)) + list(range(W - T, W)):
        cv.put(x, y, cap_px(x, y, (T - 1 - x) if x < T else (x - (W - T))))
for y in range(H - T, H):
    for x in range(T, W - T):
        if DOOR[0] * T <= x < (DOOR[1] + 1) * T: continue
        cv.put(x, y, cap_px(x, y, y - (H - T)))
for y in range(H - T, H):
    for x in (DOOR[0] * T - 1, (DOOR[1] + 1) * T): cv.put(x, y, LW[3] if y > H - T + 1 else LW[4])
commit(cv, edge=False)

# ═════════ 뒤 벽 장식: 둥근 창 2 · 도구 걸이판 · 벽 등불 2 (불은 게임에서)
def round_window(cv, cx, cy, r):
    for y in range(int(cy - r) - 3, int(cy + r) + 4):
        for x in range(int(cx - r) - 3, int(cx + r) + 4):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if d <= r:
                u = (y + 0.5 - (cy - r)) / (2 * r); v = 0.62 - 0.45 * u + (0.14 if (x - y) % 9 in (0, 1) and u < 0.7 else 0)
                c = rc(GLASS, ri(GLASS, v))
                if abs(x + 0.5 - cx) < 0.7 or abs(y + 0.5 - cy) < 0.7: c = DW[3]
                cv.put(x, y, c)
            elif d <= r + 2.6:
                a = math.atan2(y + 0.5 - cy, x + 0.5 - cx); cv.put(x, y, rc(DW, ri(DW, 0.62 - 0.3 * math.cos(a + 0.8) - (0.2 if d > r + 1.8 else 0))))
    fill_ell(cv, cx - r * 0.45, cy - r * 0.42, 1.5, 1.5, lambda x, y, nx, ny: CREAM[5])    # 달
TOOLS = []
def tool_board(cv, x0, x1, y0, y1):  # 둥근 모서리 걸이판 + 도구 (망치 · 톱 · 도끼 · 곡괭이 · 집게 · 자)
    rr = 4
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            ex, ey = min(x - x0, x1 - x), min(y - y0, y1 - y)
            if ex < rr and ey < rr and math.hypot(rr - ex - 0.5, rr - ey - 0.5) > rr: continue
            e = min(ex, ey)
            c = DW[2] if e == 0 else DW[4] if e == 1 else rc(LW, 1 + (1 if (y - y0) % 6 == 0 else 0))
            if e > 1 and (x - x0) % 6 == 3 and (y - y0) % 6 == 3: c = DW[2]                      # 구멍
            cv.put(x, y, c)
    def hammer(px, py):
        for yy in range(py, py + 12): cv.put(px, yy, LW[4]); cv.put(px + 1, yy, LW[2])
        for xx in range(px - 3, px + 5):
            for yy in range(py - 3, py + 1): cv.put(xx, yy, IRON[4] if yy == py - 3 else IRON[3] if xx < px + 3 else IRON[2])
    def saw(px, py):
        for yy in range(py, py + 5):
            for xx in range(px, px + 4): cv.put(xx, yy, LW[3] if xx < px + 2 else LW[2])
        for xx in range(px + 4, px + 15):
            h2 = 5 - (xx - px - 4) * 0.25
            for yy in range(py, py + int(h2) + 1): cv.put(xx, yy, IRON[5] if yy == py else IRON[4])
            if (xx % 2) == 0: cv.put(xx, py + int(h2) + 1, IRON[3])
    def axe(px, py):
        for yy in range(py, py + 13): cv.put(px, yy, LW[4]); cv.put(px + 1, yy, LW[2])
        for yy in range(py - 1, py + 6):
            w2 = 3 + int(2.4 * math.sin((yy - py + 1) / 6 * math.pi))
            for xx in range(px + 2, px + 2 + w2): cv.put(xx, yy, IRON[5] if xx == px + 1 + w2 else IRON[3])
    def pick(px, py):
        for yy in range(py, py + 13): cv.put(px, yy, LW[4]); cv.put(px + 1, yy, LW[2])
        for xx in range(px - 6, px + 8):
            yy = py + int(((xx - px - 0.5) / 7) ** 2 * 4) - 1
            cv.put(xx, yy, IRON[4]); cv.put(xx, yy + 1, IRON[2])
    def tongs(px, py):
        for t in range(12):
            cv.put(px + t * 0.25, py + t, IRON[4]); cv.put(px + 4 - t * 0.25, py + t, IRON[3])
        fill_ell(cv, px + 2, py + 5, 1.2, 1.2, lambda x, y, nx, ny: GOLD[2])
    hammer(x0 + 6, y0 + 7); saw(x0 + 12, y0 + 4); axe(x0 + 33, y0 + 4); pick(x0 + 47, y0 + 6); tongs(x0 + 22, y0 + 9)
    for xx in range(x0 + 10, x0 + 30): cv.put(xx, y1 - 3, MUST[3] if (xx - x0) % 3 else DW[2])     # 자 (눈금)
cv = Cv()
for wx in (2.5 * T, W - 2.5 * T): round_window(cv, wx, 17, 8.5)
commit(cv, edge=True)
cv = Cv(); tool_board(cv, int(5.3 * T), int(9.7 * T), 8, 29); commit(cv, edge=True)
LAMPS = []
def wall_lamp(cv, cx, y):  # 쇠 받침 + 둥근 유리 등 (불빛은 게임에서)
    for t in range(6): cv.put(cx - 3 + t, y, IRON[3])
    for yy in range(y - 6, y + 1): cv.put(cx, yy, IRON[2])
    fill_ell(cv, cx, y + 5, 3.2, 4, lambda x, yy, nx, ny: rc(GOLD, ri(GOLD, 0.95 - 0.3 * nx - 0.2 * ny)) if nx * nx + ny * ny < 0.45 else rc(IRON, ri(IRON, 0.5 - 0.3 * nx)))
    for xx in range(cx - 3, cx + 4): cv.put(xx, y + 1, IRON[4])
    LAMPS.append([round(cx + 0.5, 1), y + 5])
cv = Cv()
for lx in (4.5 * T, 10.5 * T): wall_lamp(cv, int(lx), 12)
commit(cv, edge=True)

# ═════════ 가구 (부분마다 따로 → 게임에서 사람과 앞뒤 정렬)
def workbench(cv, x0, x1, ytop, depth, front):  # 둥근 끝 큰 제작대: 밝은 윗면(널빤지·도구) + 앞면 서랍 + 쇠 바이스
    r = depth / 2
    shadow_ell(cv, (x0 + x1) / 2 + 3, ytop + depth + front + 1, (x1 - x0) / 2 + 2, 3.2, 0.45)
    for x in range(x0, x1 + 1):
        if x < x0 + r: n = (x0 + r - x) / r
        elif x > x1 - r: n = (x - (x1 - r)) / r
        else: n = 0
        dyt = r - r * math.sqrt(max(0, 1 - n * n))
        yt0, yt1 = ytop + dyt, ytop + depth - dyt
        for y in range(int(yt0), int(yt1) + 1):
            e = min(y - yt0, yt1 - y); plank = int((y - ytop) / 4.7)
            c = rc(LW, 4 + (1 if (x + plank * 7) % 23 == 0 else 0) - (1 if (y - ytop) % 5 == 0 else 0) - (1 if e < 1 else 0))
            cv.put(x, y, c)
        side = -1 if x < (x0 + x1) / 2 else 1
        for y in range(int(yt1) + 1, int(yt1) + front + 1):
            u = y - yt1; c = rc(DW, ri(DW, lcyl(side * n * 0.95) * 0.9))
            if u <= 1: c = LW[2] if u == 1 else LW[3]
            elif u >= front - 1: c = DW[0]
            elif n < 0.4 and (x - x0) % 20 in (2, 18) and 3 <= u <= front - 3: c = DW[2]
            elif n < 0.4 and (x - x0) % 20 == 10 and u == front // 2: c = GOLD[2]       # 서랍 손잡이
            cv.put(x, y, c)
    # 바이스 (왼쪽 끝 · 쇠)
    for y in range(ytop + depth - 1, ytop + depth + 6):
        for x in range(x0 + 2, x0 + 8): cv.put(x, y, IRON[4] if y < ytop + depth + 1 else IRON[2])
    fill_ell(cv, x0 + 5, ytop + depth + 7, 1.5, 1.5, lambda x, y, nx, ny: IRON[5])
def bench_top(cv, x0, ytop):  # 윗면 위 물건: 널빤지 묶음 · 망치 · 둥근 나무 토막 · 못 통 · 둥근 숫자 쪽지
    for y in range(ytop + 3, ytop + 8):                                                  # 널빤지 2장
        for x in range(x0 + 12, x0 + 34): cv.put(x, y, LW[5] if y == ytop + 3 else LW[3] if y < ytop + 6 else LW[2])
    for x in range(x0 + 14, x0 + 36): cv.put(x, ytop + 2, LW[6]); cv.put(x, ytop + 1, LW[4])
    fill_ell(cv, x0 + 44, ytop + 6, 4.5, 3.2, lambda x, y, nx, ny: rc(LW, ri(LW, 0.85 - 0.2 * nx)) if (nx * nx + ny * ny) % 0.25 > 0.05 else LW[3])   # 둥근 나무 토막 (나이테)
    fill_ell(cv, x0 + 44, ytop + 6, 1.2, 0.9, lambda x, y, nx, ny: LW[2])
    for y in range(ytop + 2, ytop + 8):                                                 # 못 통 (둥근)
        for x in range(x0 + 52, x0 + 57): cv.put(x, y, rc(IRON, ri(IRON, lcyl((x - x0 - 54.5) / 2.5) * 0.9)))
    fill_ell(cv, x0 + 54.5, ytop + 2, 2.5, 1.1, lambda x, y, nx, ny: IRON[1])
    for y in range(ytop + 4, ytop + 6):                                                 # 망치
        for x in range(x0 + 3, x0 + 10): cv.put(x, y, LW[4] if y == ytop + 4 else LW[2])
    for y in range(ytop + 2, ytop + 8):
        for x in range(x0 + 9, x0 + 12): cv.put(x, y, IRON[4] if x < x0 + 11 else IRON[2])
def chest(cv, x0, x1, by, h):  # 둥근 뚜껑 큰 나라 상자: 짙은 나무 + 쇠 띠 3 + 금 자물쇠 (나라 천은 게임에서)
    shadow_ell(cv, (x0 + x1) / 2 + 3, by + 1, (x1 - x0) / 2 + 2, 3, 0.45)
    lid = 9; cx = (x0 + x1) / 2; hw = (x1 - x0) / 2
    for x in range(x0, x1 + 1):
        n = (x + 0.5 - cx) / hw
        for y in range(by - h, by + 1):                                                  # 몸통
            c = rc(DW, ri(DW, lcyl(n) * 0.95))
            if y >= by - 1: c = DW[0]
            if (by - h + 2) <= y <= (by - h + 3): c = rc(DW, 1)
            cv.put(x, y, c)
        top = by - h - lid * math.sqrt(max(0, 1 - n * n)) * 0.9                          # 뚜껑 (반원 통)
        for y in range(int(top), by - h + 2):
            v = 0.42 + 0.4 * (1 - (y - top) / (by - h + 2 - top)) - 0.25 * n
            cv.put(x, y, rc(DW, ri(DW, v + 0.15)))
    for bx in (x0 + 3, cx - 0.5, x1 - 3):                                               # 쇠 띠
        for x in range(int(bx) - 1, int(bx) + 2):
            n = (x + 0.5 - cx) / hw; top = by - h - lid * math.sqrt(max(0, 1 - n * n)) * 0.9
            for y in range(int(top), by): cv.put(x, y, IRON[4] if x == int(bx) - 1 else IRON[3] if x == int(bx) else IRON[2])
    for y in range(by - h + 1, by - h + 7):                                             # 금 자물쇠 (둥근)
        for x in range(int(cx) - 3, int(cx) + 3):
            if math.hypot(x + 0.5 - cx, y + 0.5 - (by - h + 4)) <= 3.2: cv.put(x, y, GOLD[4] if y < by - h + 3 else GOLD[2])
    cv.put(cx - 0.5, by - h + 4, DW[0]); cv.put(cx - 0.5, by - h + 5, DW[0])
def barrel(cv, cx, by, r, h):  # 둥근 통 (배불뚝 · 쇠 테 2)
    shadow_ell(cv, cx + 3, by + 1, r + 2, 2.6, 0.42)
    for x in range(int(cx - r) - 1, int(cx + r) + 2):
        for y in range(by - h, by + 1):
            u = (y - (by - h)) / h; bulge = 1 + 0.12 * math.sin(u * math.pi); n = (x + 0.5 - cx) / (r * bulge)
            if abs(n) > 1: continue
            c = rc(LW, ri(LW, lcyl(n) * 0.75))
            if abs(u - 0.22) < 0.07 or abs(u - 0.8) < 0.07: c = rc(IRON, ri(IRON, lcyl(n) * 0.9))
            elif int((n + 1) * 4) != int((n + 1.08) * 4): c = LW[1]                     # 널 이음
            cv.put(x, y, c)
    fill_ell(cv, cx, by - h, r, r * 0.42, lambda x, y, nx, ny: LW[1] if nx * nx + ny * ny > 0.6 else LW[3])
def sack(cv, cx, by, r):  # 둥근 자루 (묶은 목)
    shadow_ell(cv, cx + 2, by, r + 1.5, 2.2)
    fill_ell(cv, cx, by - r * 0.85, r, r * 0.9, lambda x, y, nx, ny: rc(SACK, ri(SACK, 0.62 - 0.32 * nx - 0.3 * ny)))
    fill_ell(cv, cx, by - r * 1.75, r * 0.38, r * 0.3, lambda x, y, nx, ny: SACK[2])
    for x in range(int(cx - r * 0.45), int(cx + r * 0.45) + 1): cv.put(x, by - r * 1.55, MUST[1])
def logs(cv, cx, by):  # 통나무 더미 (둥근 끝 · 나이테) 3-2-1
    pos = [(-9, 0), (0, 0), (9, 0), (-4.5, -7.5), (4.5, -7.5), (0, -15)]
    shadow_ell(cv, cx + 3, by + 1, 15, 3)
    for (dx, dy) in pos:
        lx, ly = cx + dx, by - 4.6 + dy
        fill_ell(cv, lx, ly, 4.6, 4.6, lambda x, y, nx, ny: (LW[1] if nx * nx + ny * ny > 0.72 else rc(LW, 4 if (int(math.sqrt(nx * nx + ny * ny) * 5)) % 2 else 5)))
        fill_ell(cv, lx, ly, 0.9, 0.9, lambda x, y, nx, ny: LW[2])
def grindstone(cv, cx, by):  # 둥근 숫돌 (나무 틀 · 손잡이)
    shadow_ell(cv, cx + 3, by + 1, 10, 2.6)
    for x in range(int(cx - 9), int(cx + 10)):
        for y in range(by - 6, by + 1):
            if abs(x + 0.5 - cx) > 8: continue
            cv.put(x, y, DW[4] if y == by - 6 else DW[2])
    for lx in (cx - 8, cx + 7):
        for y in range(by - 6, by + 1): cv.put(lx, y, DW[1])
    fill_ell(cv, cx, by - 12, 7.5, 7.5, lambda x, y, nx, ny: STONE[1] if nx * nx + ny * ny > 0.82 else rc(STONE, ri(STONE, 0.72 - 0.3 * nx - 0.3 * ny)))
    fill_ell(cv, cx, by - 12, 1.6, 1.6, lambda x, y, nx, ny: IRON[4])
    for t in range(7): cv.put(cx + 2 + t, by - 12 + t * 0.2, IRON[3])
    for y in range(by - 12, by - 8): cv.put(cx + 9, y, LW[4])
def plant(cv, cx, by):
    r = 5
    shadow_ell(cv, cx + 3, by, r + 2, 2.4)
    for x in range(int(cx - r), int(cx + r) + 1):
        n = (x + 0.5 - cx) / r
        if abs(n) > 1: continue
        for y in range(int(by - 8), int(by + ell_y(cx, r, r * 0.4, x))):
            tap = 1 - 0.18 * (by - y) / 8
            if abs(n) > tap: continue
            cv.put(x, y, rc(POT, ri(POT, lcyl(n / tap) * 0.9)))
    fill_ell(cv, cx, by - 8, r, r * 0.4, lambda x, y, nx, ny: POT[0])
    for (bx, byy, br) in [(0, -14, 5.5), (-4, -11, 4.2), (4, -11, 4.2), (-2, -18, 3.8), (3, -17, 3.6)]:
        for y in range(int(by + byy - br) - 1, int(by + byy + br) + 2):
            for x in range(int(cx + bx - br) - 1, int(cx + bx + br) + 2):
                dx, dy = (x + 0.5 - cx - bx) / br, (y + 0.5 - by - byy) / br
                if dx * dx + dy * dy <= 1: cv.put(x, y, rc(LEAF, ri(LEAF, 0.62 - 0.35 * dx - 0.38 * dy + (0.1 if (hsh(x, y) % 7 == 0) else 0))))

BX0, BX1, BTOP = int(5.4 * T), int(9.6 * T), 3 * T + 3
cv = Cv(); workbench(cv, BX0, BX1, BTOP, 15, 11); bench_top(cv, BX0, BTOP); commit(cv, 'bench', 5)
cv = Cv(); chest(cv, int(1.2 * T), int(3.8 * T), int(4.9 * T), 13); commit(cv, 'chest', 5)
cv = Cv(); barrel(cv, 12 * T + 4, int(4.9 * T), 6.5, 17); commit(cv, 'barrelA', 5)
cv = Cv(); barrel(cv, 13 * T + 6, int(4.9 * T) + 2, 6, 15); commit(cv, 'barrelB', 5)
cv = Cv(); sack(cv, int(1.5 * T), int(7.1 * T), 6.5); sack(cv, int(1.5 * T) + 9, int(7.1 * T) + 3, 5.5); commit(cv, 'sacks', 7)
cv = Cv(); logs(cv, int(12.6 * T), int(9.8 * T)); commit(cv, 'logs', 10)
cv = Cv(); grindstone(cv, int(2.5 * T), int(9.8 * T)); commit(cv, 'grind', 10)
cv = Cv(); plant(cv, int(4.6 * T), int(10.9 * T)); commit(cv, 'plantL', 11)
cv = Cv(); plant(cv, int(10.4 * T), int(10.9 * T)); commit(cv, 'plantR', 11)

# ═════════ 막힘 격자 (0 길 · 1 막힘 · D 문)
G = [[0] * GW for _ in range(GH)]
def B(x0, y0, x1, y1):
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1): G[y][x] = 1
B(0, 0, GW - 1, 2); B(0, 0, 0, GH - 1); B(GW - 1, 0, GW - 1, GH - 1); B(0, GH - 1, GW - 1, GH - 1)
for dx in range(DOOR[0], DOOR[1] + 1): G[GH - 1][dx] = 'D'
B(5, 3, 9, 4)      # 제작대
B(1, 3, 3, 4)      # 나라 상자
B(12, 3, 13, 4)    # 통 2
B(1, 6, 2, 6)      # 자루
B(11, 8, 13, 9)    # 통나무 더미
B(2, 8, 3, 9)      # 숫돌
B(4, 10, 4, 10); B(10, 10, 10, 10)   # 화분
grid = ''.join(''.join(str(c) for c in row) for row in G)

atlas_parts = [('floor', BG, None, 0, 0)]
for (k, im, base) in PARTS:
    bb = im.getbbox()
    if bb: atlas_parts.append((k, im.crop(bb), base, bb[0], bb[1]))
AW = max(p[1].width for p in atlas_parts); AH = sum(p[1].height + 1 for p in atlas_parts)
atlas = Image.new('RGBA', (AW, AH), (0, 0, 0, 0)); meta_parts = []; sy = 0
for (k, im, base, dx, dy) in atlas_parts:
    atlas.paste(im, (0, sy)); meta_parts.append({'k': k, 'sy': sy, 'w': im.width, 'h': im.height, 'dx': dx, 'dy': dy, 'base': base}); sy += im.height + 1
os.makedirs(OUT, exist_ok=True)
atlas.save(os.path.join(OUT, 'store_in.png'))
meta = {'w': GW, 'h': GH, 'door': list(DOOR), 'enter': [7, GH - 3], 'parts': meta_parts, 'bench': [7.5, 5.4], 'chest': [2.5, 5.4], 'flag': [2.5, 3.2], 'lamps': LAMPS, 'grid': grid}
json.dump(meta, open(os.path.join(OUT, 'store_in_meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
pv = Image.new('RGBA', (W, H), C('17131f')); pv.alpha_composite(BG); pv.resize((W * 3, H * 3), Image.NEAREST).save(os.path.join(OUT, 'preview.png'))
g2 = pv.copy(); px = g2.load()
for y in range(GH):
    for x in range(GW):
        if G[y][x] != 0:
            for yy in range(y * T, y * T + T):
                for xx in range(x * T, x * T + T):
                    if (xx + yy) % 4 == 0: px[xx, yy] = (255, 60, 60, 255) if G[y][x] == 1 else (60, 255, 120, 255)
g2.resize((W * 3, H * 3), Image.NEAREST).save(os.path.join(OUT, 'preview_grid.png'))
print('atlas', atlas.size, 'parts', len(meta_parts), 'lamps', LAMPS)
