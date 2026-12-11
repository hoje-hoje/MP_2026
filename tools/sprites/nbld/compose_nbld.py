# 나라 건물 실내·바깥 그림 (12/10 밤 10) · 16px 그림 → 게임에서 2배
# 선생님: "여러 명이 왕국을 이용할 테니까 무조건 큼직하게 · 거의 20×20이 기본 · 가로·세로에 변형 ·
#         제작소는 제작대를 여러 개 두고 가로를 길게"
# 건물 (12/11 크게): sto 제작소(=저장소) 36×24 · frg 대장간 30×26 · pot 물약제작소 28×26 · trn 훈련소 36×26 · bld 건축 상점 26×22
# 바깥(지도 위 모습) = 선생님이 직접 그린 그림 그대로 (cut_user_bld.py) · 제작소 바깥은 원래 저장소 그림
# 원칙 (docs/MAKER_STUDY.md · 꾸미기 가게·제작소와 같은 틀): 벽 3칸 · 벽 밑 그늘 · 가운데 길(문 3칸)은 비움 ·
#   빛은 왼쪽 위 · "안 네모나게": 둥근 융단·창·통·모루·가마솥·허수아비
# 실내는 전부 코드로 직접 그림.
# 실행: python3 compose_nbld.py <출력 폴더> → <k>_in.png · <k>_out.png · nbld_art.js(그림 정보) · 미리보기
import sys, os, json, math, random
from PIL import Image, ImageFilter, ImageChops

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
T = 16
def C(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
FLOOR = [C(x) for x in ['34261c', '463222', '58402c', '6a4e36', '7c5e42', '8e6e4e', 'a07e5a', 'b28e68', 'c29e76']]
FLAG = [C(x) for x in ['1e1c22', '2a272e', '36323a', '433e46', '514b52', '5f5860', '6e666c', '7e757a', '8e8488']]   # 돌바닥 (대장간)
SAND = [C(x) for x in ['5a4630', '6e5638', '826842', '967a4e', 'a88c5c', 'b89c6a', 'c8ac7a']]
DW = [C(x) for x in ['1c1410', '281c16', '38281e', '4a3626', '5c4430', '70543a', '866646']]
LW = [C(x) for x in ['5a3e26', '74522e', '8e683a', 'a8804a', 'c09a5e', 'd6b276', 'e8ca94']]
PLAS = [C(x) for x in ['3e3630', '4c433a', '5a5044', '685e50', '766c5c', '847a68']]
STONE = [C(x) for x in ['242022', '322c2c', '403938', '4e4644', '5e5552', '6e6560', '80766e']]
IRON = [C(x) for x in ['1c1e24', '2c2f36', '40444c', '565b64', '70767e', '9298a0', 'c0c6cc']]
GOLD = [C(x) for x in ['5e3e1c', '8a5e2a', 'b8843c', 'dcac5a', 'f4d488', 'fff2c4']]
TEAL = [C(x) for x in ['142c2e', '1c3a3c', '264a4a', '30605c', '3e7670', '528c84', '6ea49a']]
PURP = [C(x) for x in ['24182e', '302040', '402a54', '523668', '66447c', '7c5690', 'a07cb4']]
RED = [C(x) for x in ['2e1214', '461a1c', '5e2424', '783030', '92403a', 'aa5446', 'c4705a']]
MUST = [C(x) for x in ['5a3e16', '7a5620', 'a0742e', 'c49440', 'deb25c']]
CREAM = [C(x) for x in ['7a6a5c', '9a8a78', 'b8a892', 'd4c6ac', 'ece0c8', 'faf4e4']]
GLASS = [C(x) for x in ['1e2a44', '2a3c5c', '3a5274', '50698c', '6e88a8', '9ab0c8', 'd0dcea']]
LEAF = [C(x) for x in ['1c3a2c', '264c34', '325e3c', '427446', '568a50', '70a05c']]
POT = [C(x) for x in ['4a2a22', '6a3a2a', '8a4e34', 'a86642', 'c27e52']]
SACK = [C(x) for x in ['4a3a26', '5e4a30', '74603e', '8a7650', 'a08c64', 'b8a47c']]
FIRE = [C(x) for x in ['5a1a0e', '8a2a10', 'c24a14', 'e8781e', 'fcb03c', 'ffe27a', 'fff6c8']]
BREW = [C(x) for x in ['123a24', '1a5430', '22703c', '34904a', '52b05c', '86d878', 'c8f4b0']]
SLATE = [C(x) for x in ['1a1e2a', '242a3a', '30384c', '3c465e', '4a5670', '5a6884', '6e7c98']]
OUTL = C('1a1014')
def hsh(*a):
    v = 2166136261
    for t in a: v = ((v ^ (int(t) & 0xffffffff)) * 16777619) & 0xffffffff
    return v
def cl(v, a=0.0, b=0.999): return a if v < a else b if v > b else v
def ri(R, v): return int(cl(v) * len(R))
def rc(R, i): return R[max(0, min(len(R) - 1, int(i)))]
def lcyl(n): n = max(-1.0, min(1.0, n)); z = math.sqrt(max(0.0, 1 - n * n)); return 0.16 + 0.8 * max(0.0, (-0.55 * n + 0.78 * z)) / 0.955
def vnoise(x, y, sc, seed):
    gx, gy = x / sc, y / sc; x0, y0 = int(math.floor(gx)), int(math.floor(gy)); fx, fy = gx - x0, gy - y0
    def r(a, b): return (hsh(a, b, seed) % 1000) / 1000.0
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = r(x0, y0) + (r(x0 + 1, y0) - r(x0, y0)) * sx; b = r(x0, y0 + 1) + (r(x0 + 1, y0 + 1) - r(x0, y0 + 1)) * sx
    return a + (b - a) * sy

class Cv:
    def __init__(s, W, H): s.W, s.H = W, H; s.im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); s.p = s.im.load()
    def put(s, x, y, c):
        x = int(x); y = int(y)
        if 0 <= x < s.W and 0 <= y < s.H: s.p[x, y] = c
    def mix(s, x, y, c, a):
        x = int(x); y = int(y)
        if not (0 <= x < s.W and 0 <= y < s.H): return
        b = s.p[x, y]
        if b[3] == 0: return
        s.p[x, y] = (int(b[0] + (c[0] - b[0]) * a), int(b[1] + (c[1] - b[1]) * a), int(b[2] + (c[2] - b[2]) * a), b[3])
def outline(cv, col=OUTL):
    m = cv.im.getchannel('A').point(lambda v: 255 if v > 0 else 0)
    ring = ImageChops.subtract(m.filter(ImageFilter.MaxFilter(3)), m)
    cv.im.paste(Image.new('RGBA', (cv.W, cv.H), col), (0, 0), ring)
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

class Room:  # 실내 하나: 바닥(한 장) + 부분 그림(사람과 앞뒤 정렬) + 막힘 격자 + 쓰는 곳(stations)
    def __init__(s, key, GW, GH, name):
        s.key, s.GW, s.GH, s.name = key, GW, GH, name; s.W, s.H = GW * T, GH * T
        s.BG = Image.new('RGBA', (s.W, s.H), (0, 0, 0, 0)); s.PARTS = []; s.LAMPS = []; s.GLOW = []; s.ST = []; s.FLAGS = []; s.NPC = []
        s.DOOR = (GW // 2 - 1, GW // 2 + 1); s.G = [[0] * GW for _ in range(GH)]
        s.B(0, 0, GW - 1, 2); s.B(0, 0, 0, GH - 1); s.B(GW - 1, 0, GW - 1, GH - 1); s.B(0, GH - 1, GW - 1, GH - 1)
        for dx in range(s.DOOR[0], s.DOOR[1] + 1): s.G[GH - 1][dx] = 'D'
        s.rnd = random.Random(hsh(GW, GH, len(key)))
    def cv(s): return Cv(s.W, s.H)
    def commit(s, cv, k=None, base=None, edge=True):
        if edge: outline(cv)
        s.BG.alpha_composite(cv.im)
        if k: s.PARTS.append((k, cv.im.copy(), base))
    def B(s, x0, y0, x1, y1):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1): s.G[y][x] = 1
    def st(s, k, x, y, **o): s.ST.append(dict(k=k, x=round(x, 2), y=round(y, 2), **o))
    def npc(s, who, tx, ty): s.NPC.append([tx, ty, who]); s.B(tx - 1, ty, tx, ty)  # 상인 (발 = 두 칸 사이 · 그 두 칸은 막힘) · 게임에서 그림

# ═════════ 바닥
def floor(R, kind):
    FX0, FX1, FY0, FY1 = T, R.W - T, 3 * T, R.H - T; cv = R.cv(); PH = 6 if kind == 'plank' else 12
    rows = {}
    for py in range(FY0 // PH - 1, R.H // PH + 2):
        xs, x = [], FX0 - R.rnd.randint(0, 40)
        while x < R.W + 60: xs.append(x); x += (R.rnd.randint(28, 58) if kind == 'plank' else R.rnd.randint(12, 22))
        rows[py] = xs
    PAL = FLOOR if kind == 'plank' else FLAG
    if kind == 'stone':  # 둥근 자갈 (네모 격자 금지): 흔든 점 사이 가장 가까운 점 → 돌 하나 · 가장자리 어둡게
        CS = 10; pts = {}
        def pt(i, j):
            if (i, j) not in pts: pts[(i, j)] = (i * CS + 2 + hsh(i, j, 1) % (CS - 4), j * CS + 2 + hsh(i, j, 2) % (CS - 4))
            return pts[(i, j)]
        for y in range(FY0, R.H):
            for x in range(FX0, FX1):
                if y >= FY1 and not (R.DOOR[0] * T <= x < (R.DOOR[1] + 1) * T): continue
                i0, j0 = x // CS, y // CS; best = []
                for j in range(j0 - 1, j0 + 2):
                    for i in range(i0 - 1, i0 + 2):
                        px_, py_ = pt(i, j); best.append((math.hypot(x + 0.5 - px_, (y + 0.5 - py_) * 1.15), i, j, px_, py_))
                best.sort(); d1, i, j, px_, py_ = best[0]; d2 = best[1][0]; e = d2 - d1
                v = 0.5 + (hsh(i, j, 5) % 7 - 3) * 0.045 - 0.04 * (x + 0.5 - px_) / CS - 0.06 * (y + 0.5 - py_) / CS
                if e < 1.1: v = 0.1
                elif e < 2.2: v -= 0.12
                v += (vnoise(x, y, 18, 9) - 0.5) * 0.08
                if y < FY0 + T: v -= 0.2 * (1 - (y - FY0) / T) ** 1.4
                if x < FX0 + 6: v -= 0.1 * (1 - (x - FX0) / 6)
                if x >= FX1 - 6: v -= 0.1 * (1 - (FX1 - 1 - x) / 6)
                dx, dy = (x - R.W / 2) / (R.W / 2), (y - (FY0 + FY1) / 2) / ((FY1 - FY0) / 2)
                v -= 0.06 * (dx * dx + dy * dy)
                cv.put(x, y, rc(PAL, ri(PAL, v)))
        R.commit(cv, edge=False); return
    for y in range(FY0, R.H):
        for x in range(FX0, FX1):
            if y >= FY1 and not (R.DOOR[0] * T <= x < (R.DOOR[1] + 1) * T): continue
            r = y // PH; fy = y % PH; xs = rows[r]
            j = max(i for i in range(len(xs)) if xs[i] <= x); pid = hsh(r, j, 9)
            v = 0.55 + ((pid % 7) - 3) * 0.035
            if kind == 'plank':
                g = math.sin((x + (pid % 50)) * 0.09 + fy * 1.7 + math.sin(x * 0.03 + pid) * 2.2)
                if g > 0.86: v -= 0.07
                elif g < -0.92: v += 0.04
                if fy == 0: v = 0.22
                elif fy == 1: v += 0.05
                if x == xs[j] and fy: v = 0.26
                elif x == xs[j] + 1 and fy: v += 0.05
            else:  # 둥근 판석: 모서리 둥글게 깎은 돌
                w2 = (xs[j + 1] if j + 1 < len(xs) else xs[j] + 16) - xs[j]; u = x - xs[j]
                ex, ey = min(u, w2 - 1 - u), min(fy, PH - 1 - fy)
                if ex < 3 and ey < 3 and math.hypot(3 - ex - 0.5, 3 - ey - 0.5) > 3: v = 0.12
                elif ex == 0 or ey == 0: v = 0.14
                elif ey == 1 and fy == 1 or ex == 1 and u == 1: v += 0.08
                elif ey == 1 and fy == PH - 2: v -= 0.06
            v += (vnoise(x, y, 18, 9) - 0.5) * 0.08
            if hsh(x, y, 3) % 97 == 0: v += 0.1
            if y < FY0 + T: v -= 0.2 * (1 - (y - FY0) / T) ** 1.4
            if x < FX0 + 6: v -= 0.1 * (1 - (x - FX0) / 6)
            if x >= FX1 - 6: v -= 0.1 * (1 - (FX1 - 1 - x) / 6)
            if FY1 - 4 <= y < FY1: v -= 0.06 * (y - FY1 + 5) / 4
            dx, dy = (x - R.W / 2) / (R.W / 2), (y - (FY0 + FY1) / 2) / ((FY1 - FY0) / 2)
            v -= 0.06 * (dx * dx + dy * dy)
            cv.put(x, y, rc(PAL, ri(PAL, v)))
    R.commit(cv, edge=False)
def rug(R, cx, cy, rx, ry, A, Bc):  # 둥근 짠 융단
    cv = R.cv()
    for y in range(int(cy - ry) - 2, int(cy + ry) + 3):
        for x in range(int(cx - rx) - 2, int(cx + rx) + 3):
            dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry; d = math.sqrt(dx * dx + dy * dy)
            if d > 1: continue
            a = math.atan2(dy, dx); bump = ((int((a + math.pi) * 22) + int(d * 30)) % 2)
            if d > 0.93: c = A[1] if bump else A[2]
            elif d > 0.88: c = Bc[2] if bump else Bc[3]
            elif d > 0.8: c = A[3] if bump else A[2]
            elif d > 0.75: c = CREAM[3] if bump else CREAM[2]
            elif d > 0.56: c = A[4] if (int(d * 60) % 3) else A[3]
            elif d > 0.5: c = Bc[3] if bump else Bc[2]
            elif d > 0.3: c = A[3] if (int(d * 60) % 3) else A[2]
            elif d > 0.24: c = CREAM[4] if bump else CREAM[3]
            else: c = Bc[3] if d > 0.1 else Bc[4]
            if 0.6 < d < 0.72 and abs(((a / (2 * math.pi)) * 16) % 1 - 0.5) < 0.12: c = CREAM[4]
            cv.put(x, y, c)
    R.commit(cv, edge=False)
def sand_ring(R, cx, cy, rx, ry):  # 훈련장 모래 원 (밧줄 테)
    cv = R.cv()
    for y in range(int(cy - ry) - 2, int(cy + ry) + 3):
        for x in range(int(cx - rx) - 2, int(cx + rx) + 3):
            dx, dy = (x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry; d = math.sqrt(dx * dx + dy * dy)
            if d > 1: continue
            if d > 0.965: c = MUST[1] if (int(math.atan2(dy, dx) * 40) % 2) else MUST[3]
            else: c = rc(SAND, ri(SAND, 0.6 + (vnoise(x, y, 7, 3) - 0.5) * 0.25 - 0.18 * d * d + (0.08 if hsh(x, y) % 13 == 0 else 0)))
            cv.put(x, y, c)
    R.commit(cv, edge=False)
def doormat(R):
    cv = R.cv(); MX, MY, MRX, MRY = R.W / 2, R.H - T, 1.7 * T, 0.75 * T
    for y in range(int(MY - MRY), int(MY)):
        for x in range(int(MX - MRX), int(MX + MRX) + 1):
            dx, dy = (x + 0.5 - MX) / MRX, (y + 0.5 - MY) / MRY; d = math.sqrt(dx * dx + dy * dy)
            if d <= 1: cv.put(x, y, MUST[1] if d > 0.86 else (SACK[3] if (x + y) % 3 else SACK[2]))
    R.commit(cv, edge=False)

# ═════════ 벽 (뒤 3칸: 윗면 · 회벽 + 기둥 + 휜 버팀대 · 둥근 돌 징두리) + 옆·아래 윗면
def walls(R, posts, plas=PLAS):
    cv = R.cv(); W, H = R.W, R.H
    def post_at(x): return any(abs(x + 0.5 - p) <= 2.5 for p in posts)
    for y in range(0, 3 * T):
        for x in range(T, W - T):
            if y <= 1: c = DW[1]
            elif y <= 4: c = DW[3] if y < 4 else DW[2]
            elif y == 5: c = DW[4]
            elif y < 31:
                c = rc(plas, ri(plas, 0.55 + (vnoise(x, y, 6, 4) - 0.5) * 0.22 - (0.25 * (10 - y) / 4 if y < 10 else 0)))
                if hsh(x // 2, y // 2, 5) % 41 == 0: c = plas[1]
                for p in posts:
                    for side in (-1, 1):
                        cx2, cy2, R0 = p + side * 13, 6, 13; dd = math.hypot(x + 0.5 - cx2, y + 0.5 - cy2)
                        if (x - p) * side > 0 and y > 6 and R0 - 1.4 <= dd <= R0 + 1.4 and abs(x - p) < 14: c = DW[4] if dd < R0 else DW[2]
                if post_at(x):
                    p = min(posts, key=lambda q: abs(x + 0.5 - q)); u = x + 0.5 - p
                    c = DW[5] if u < -1 else DW[4] if u < 1 else DW[2]
            elif y == 31: c = DW[3]
            elif y == 32: c = DW[1]
            elif y < 46:
                row = 0 if y < 39 else 1; yy = y - (33 if row == 0 else 39)
                off = 0 if row == 0 else 5; k = (x - T + off) // 10; u = (x - T + off) % 10
                hh = 6 if row == 0 else 7; jit = hsh(k, row, 7) % 3
                nx, ny = (u - 4.5) / 4.8, (yy - (hh - 1) / 2) / (hh / 2 + 0.4)
                c = STONE[0] if nx * nx + ny * ny > 1 else rc(STONE, ri(STONE, 0.6 - 0.28 * nx - 0.32 * ny + jit * 0.05))
            elif y == 46: c = DW[2]
            else: c = DW[1]
            if (x < T + 3 or x >= W - T - 3) and 6 < y < 46 and not post_at(x): c = rc(plas if y < 31 else STONE, 1)
            cv.put(x, y, c)
    def cap_px(x, y, inner):
        if inner == 0: return DW[3]
        if inner == 1: return DW[2]
        return DW[1] if (hsh(x // 4, y // 4) % 5) else DW[0]
    for y in range(0, H):
        for x in list(range(0, T)) + list(range(W - T, W)): cv.put(x, y, cap_px(x, y, (T - 1 - x) if x < T else (x - (W - T))))
    for y in range(H - T, H):
        for x in range(T, W - T):
            if R.DOOR[0] * T <= x < (R.DOOR[1] + 1) * T: continue
            cv.put(x, y, cap_px(x, y, y - (H - T)))
    for y in range(H - T, H):
        for x in (R.DOOR[0] * T - 1, (R.DOOR[1] + 1) * T): cv.put(x, y, LW[3] if y > H - T + 1 else LW[4])
    R.commit(cv, edge=False)
def round_window(cv, cx, cy, r, glass=GLASS):
    for y in range(int(cy - r) - 3, int(cy + r) + 4):
        for x in range(int(cx - r) - 3, int(cx + r) + 4):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if d <= r:
                u = (y + 0.5 - (cy - r)) / (2 * r); v = 0.62 - 0.45 * u + (0.14 if (x - y) % 9 in (0, 1) and u < 0.7 else 0)
                c = rc(glass, ri(glass, v))
                if abs(x + 0.5 - cx) < 0.7 or abs(y + 0.5 - cy) < 0.7: c = DW[3]
                cv.put(x, y, c)
            elif d <= r + 2.6:
                a = math.atan2(y + 0.5 - cy, x + 0.5 - cx); cv.put(x, y, rc(DW, ri(DW, 0.62 - 0.3 * math.cos(a + 0.8) - (0.2 if d > r + 1.8 else 0))))
def wall_lamp(R, cv, cx, y):
    for t in range(6): cv.put(cx - 3 + t, y, IRON[3])
    for yy in range(y - 6, y + 1): cv.put(cx, yy, IRON[2])
    fill_ell(cv, cx, y + 5, 3.2, 4, lambda x, yy, nx, ny: rc(GOLD, ri(GOLD, 0.95 - 0.3 * nx - 0.2 * ny)) if nx * nx + ny * ny < 0.45 else rc(IRON, ri(IRON, 0.5 - 0.3 * nx)))
    for xx in range(cx - 3, cx + 4): cv.put(xx, y + 1, IRON[4])
    R.LAMPS.append([round(cx + 0.5, 1), y + 5])
def wall_deco(R, windows, lamps, glass=GLASS):
    cv = R.cv()
    for wx in windows: round_window(cv, wx, 17, 8.5, glass)
    R.commit(cv)
    cv = R.cv()
    for lx in lamps: wall_lamp(R, cv, int(lx), 12)
    R.commit(cv)
def tool_board(cv, x0, x1, y0, y1):
    rr = 4
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            ex, ey = min(x - x0, x1 - x), min(y - y0, y1 - y)
            if ex < rr and ey < rr and math.hypot(rr - ex - 0.5, rr - ey - 0.5) > rr: continue
            e = min(ex, ey); c = DW[2] if e == 0 else DW[4] if e == 1 else rc(LW, 1 + (1 if (y - y0) % 6 == 0 else 0))
            if e > 1 and (x - x0) % 6 == 3 and (y - y0) % 6 == 3: c = DW[2]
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
    def axe(px, py):
        for yy in range(py, py + 13): cv.put(px, yy, LW[4]); cv.put(px + 1, yy, LW[2])
        for yy in range(py - 1, py + 6):
            w2 = 3 + int(2.4 * math.sin((yy - py + 1) / 6 * math.pi))
            for xx in range(px + 2, px + 2 + w2): cv.put(xx, yy, IRON[5] if xx == px + 1 + w2 else IRON[3])
    def pick(px, py):
        for yy in range(py, py + 13): cv.put(px, yy, LW[4]); cv.put(px + 1, yy, LW[2])
        for xx in range(px - 6, px + 8):
            yy = py + int(((xx - px - 0.5) / 7) ** 2 * 4) - 1; cv.put(xx, yy, IRON[4]); cv.put(xx, yy + 1, IRON[2])
    w = x1 - x0
    hammer(x0 + 6, y0 + 7); saw(x0 + 12, y0 + 4)
    if w > 40: axe(x0 + w - 30, y0 + 4); pick(x0 + w - 14, y0 + 6)
def weapon_rack(cv, x0, y0):  # 벽 무기 걸이 (둥근 방패 + 칼 2 + 창)
    for x in range(x0, x0 + 40): cv.put(x, y0 + 4, DW[4]); cv.put(x, y0 + 5, DW[2]); cv.put(x, y0 + 20, DW[4]); cv.put(x, y0 + 21, DW[2])
    for sx in (x0 + 6, x0 + 13):  # 칼
        for yy in range(y0, y0 + 24): cv.put(sx, yy, IRON[5] if yy < y0 + 18 else LW[3]); cv.put(sx + 1, yy, IRON[3] if yy < y0 + 18 else LW[1])
        for xx in range(sx - 2, sx + 4): cv.put(xx, y0 + 18, GOLD[3])
    fill_ell(cv, x0 + 26, y0 + 12, 7, 8, lambda x, y, nx, ny: GOLD[3] if nx * nx + ny * ny > 0.75 else rc(RED, ri(RED, 0.7 - 0.3 * nx - 0.3 * ny)) if nx * nx + ny * ny > 0.12 else GOLD[4])
    for yy in range(y0 - 2, y0 + 26): cv.put(x0 + 36, yy, LW[4] if yy > y0 + 3 else IRON[5]); cv.put(x0 + 37, yy, LW[2] if yy > y0 + 3 else IRON[3])

# ═════════ 가구 (부분마다 따로 → 게임에서 사람과 앞뒤 정렬)
def workbench(cv, x0, x1, ytop, depth, front):
    r = depth / 2
    shadow_ell(cv, (x0 + x1) / 2 + 3, ytop + depth + front + 1, (x1 - x0) / 2 + 2, 3.2, 0.45)
    for x in range(x0, x1 + 1):
        n = (x0 + r - x) / r if x < x0 + r else (x - (x1 - r)) / r if x > x1 - r else 0
        dyt = r - r * math.sqrt(max(0, 1 - n * n)); yt0, yt1 = ytop + dyt, ytop + depth - dyt
        for y in range(int(yt0), int(yt1) + 1):
            e = min(y - yt0, yt1 - y); plank = int((y - ytop) / 4.7)
            cv.put(x, y, rc(LW, 4 + (1 if (x + plank * 7) % 23 == 0 else 0) - (1 if (y - ytop) % 5 == 0 else 0) - (1 if e < 1 else 0)))
        side = -1 if x < (x0 + x1) / 2 else 1
        for y in range(int(yt1) + 1, int(yt1) + front + 1):
            u = y - yt1; c = rc(DW, ri(DW, lcyl(side * n * 0.95) * 0.9))
            if u <= 1: c = LW[2] if u == 1 else LW[3]
            elif u >= front - 1: c = DW[0]
            elif n < 0.4 and (x - x0) % 20 in (2, 18) and 3 <= u <= front - 3: c = DW[2]
            elif n < 0.4 and (x - x0) % 20 == 10 and u == front // 2: c = GOLD[2]
            cv.put(x, y, c)
    for y in range(ytop + depth - 1, ytop + depth + 6):
        for x in range(x0 + 2, x0 + 8): cv.put(x, y, IRON[4] if y < ytop + depth + 1 else IRON[2])
    fill_ell(cv, x0 + 5, ytop + depth + 7, 1.5, 1.5, lambda x, y, nx, ny: IRON[5])
def bench_top(cv, x0, ytop, v=0):
    if v % 2 == 0:
        for y in range(ytop + 3, ytop + 8):
            for x in range(x0 + 12, x0 + 34): cv.put(x, y, LW[5] if y == ytop + 3 else LW[3] if y < ytop + 6 else LW[2])
        for x in range(x0 + 14, x0 + 36): cv.put(x, ytop + 2, LW[6]); cv.put(x, ytop + 1, LW[4])
    fill_ell(cv, x0 + 44 - v * 6, ytop + 6, 4.5, 3.2, lambda x, y, nx, ny: rc(LW, ri(LW, 0.85 - 0.2 * nx)) if (nx * nx + ny * ny) % 0.25 > 0.05 else LW[3])
    fill_ell(cv, x0 + 44 - v * 6, ytop + 6, 1.2, 0.9, lambda x, y, nx, ny: LW[2])
    for y in range(ytop + 2, ytop + 8):
        for x in range(x0 + 52, x0 + 57): cv.put(x, y, rc(IRON, ri(IRON, lcyl((x - x0 - 54.5) / 2.5) * 0.9)))
    for y in range(ytop + 4, ytop + 6):
        for x in range(x0 + 3, x0 + 10): cv.put(x, y, LW[4] if y == ytop + 4 else LW[2])
    for y in range(ytop + 2, ytop + 8):
        for x in range(x0 + 9, x0 + 12): cv.put(x, y, IRON[4] if x < x0 + 11 else IRON[2])
def chest(cv, x0, x1, by, h):
    shadow_ell(cv, (x0 + x1) / 2 + 3, by + 1, (x1 - x0) / 2 + 2, 3, 0.45)
    lid = 9; cx = (x0 + x1) / 2; hw = (x1 - x0) / 2
    for x in range(x0, x1 + 1):
        n = (x + 0.5 - cx) / hw
        for y in range(by - h, by + 1):
            c = rc(DW, ri(DW, lcyl(n) * 0.95))
            if y >= by - 1: c = DW[0]
            if (by - h + 2) <= y <= (by - h + 3): c = rc(DW, 1)
            cv.put(x, y, c)
        top = by - h - lid * math.sqrt(max(0, 1 - n * n)) * 0.9
        for y in range(int(top), by - h + 2):
            v = 0.42 + 0.4 * (1 - (y - top) / (by - h + 2 - top)) - 0.25 * n; cv.put(x, y, rc(DW, ri(DW, v + 0.15)))
    for bx in (x0 + 3, cx - 0.5, x1 - 3):
        for x in range(int(bx) - 1, int(bx) + 2):
            n = (x + 0.5 - cx) / hw; top = by - h - lid * math.sqrt(max(0, 1 - n * n)) * 0.9
            for y in range(int(top), by): cv.put(x, y, IRON[4] if x == int(bx) - 1 else IRON[3] if x == int(bx) else IRON[2])
    for y in range(by - h + 1, by - h + 7):
        for x in range(int(cx) - 3, int(cx) + 3):
            if math.hypot(x + 0.5 - cx, y + 0.5 - (by - h + 4)) <= 3.2: cv.put(x, y, GOLD[4] if y < by - h + 3 else GOLD[2])
def barrel(cv, cx, by, r, h, top=None):
    shadow_ell(cv, cx + 3, by + 1, r + 2, 2.6, 0.42)
    for x in range(int(cx - r) - 1, int(cx + r) + 2):
        for y in range(by - h, by + 1):
            u = (y - (by - h)) / h; bulge = 1 + 0.12 * math.sin(u * math.pi); n = (x + 0.5 - cx) / (r * bulge)
            if abs(n) > 1: continue
            c = rc(LW, ri(LW, lcyl(n) * 0.75))
            if abs(u - 0.22) < 0.07 or abs(u - 0.8) < 0.07: c = rc(IRON, ri(IRON, lcyl(n) * 0.9))
            elif int((n + 1) * 4) != int((n + 1.08) * 4): c = LW[1]
            cv.put(x, y, c)
    fill_ell(cv, cx, by - h, r, r * 0.42, lambda x, y, nx, ny: LW[1] if nx * nx + ny * ny > 0.6 else (top[3] if top else LW[3]))
def sack(cv, cx, by, r):
    shadow_ell(cv, cx + 2, by, r + 1.5, 2.2)
    fill_ell(cv, cx, by - r * 0.85, r, r * 0.9, lambda x, y, nx, ny: rc(SACK, ri(SACK, 0.62 - 0.32 * nx - 0.3 * ny)))
    fill_ell(cv, cx, by - r * 1.75, r * 0.38, r * 0.3, lambda x, y, nx, ny: SACK[2])
    for x in range(int(cx - r * 0.45), int(cx + r * 0.45) + 1): cv.put(x, by - r * 1.55, MUST[1])
def logs(cv, cx, by):
    shadow_ell(cv, cx + 3, by + 1, 15, 3)
    for (dx, dy) in [(-9, 0), (0, 0), (9, 0), (-4.5, -7.5), (4.5, -7.5), (0, -15)]:
        lx, ly = cx + dx, by - 4.6 + dy
        fill_ell(cv, lx, ly, 4.6, 4.6, lambda x, y, nx, ny: (LW[1] if nx * nx + ny * ny > 0.72 else rc(LW, 4 if (int(math.sqrt(nx * nx + ny * ny) * 5)) % 2 else 5)))
        fill_ell(cv, lx, ly, 0.9, 0.9, lambda x, y, nx, ny: LW[2])
def coal(cv, cx, by):  # 석탄 더미 (둥근 덩어리)
    shadow_ell(cv, cx + 3, by + 1, 13, 3)
    for k in range(22):
        a = hsh(k, 3) % 628 / 100; d = (hsh(k, 4) % 100) / 100
        x, y = cx + math.cos(a) * 9 * d, by - 3 - (1 - d) * 7 + math.sin(a) * 2.5
        fill_ell(cv, x, y, 2.6, 2.2, lambda X, Y, nx, ny: rc(IRON, ri(IRON, 0.35 - 0.3 * nx - 0.3 * ny)))
def grindstone(cv, cx, by):
    shadow_ell(cv, cx + 3, by + 1, 10, 2.6)
    for x in range(int(cx - 9), int(cx + 10)):
        for y in range(by - 6, by + 1):
            if abs(x + 0.5 - cx) <= 8: cv.put(x, y, DW[4] if y == by - 6 else DW[2])
    fill_ell(cv, cx, by - 12, 7.5, 7.5, lambda x, y, nx, ny: STONE[1] if nx * nx + ny * ny > 0.82 else rc(STONE, ri(STONE, 0.72 - 0.3 * nx - 0.3 * ny)))
    fill_ell(cv, cx, by - 12, 1.6, 1.6, lambda x, y, nx, ny: IRON[4])
    for t in range(7): cv.put(cx + 2 + t, by - 12 + t * 0.2, IRON[3])
def plant(cv, cx, by):
    r = 5
    shadow_ell(cv, cx + 3, by, r + 2, 2.4)
    for x in range(int(cx - r), int(cx + r) + 1):
        n = (x + 0.5 - cx) / r
        if abs(n) > 1: continue
        for y in range(int(by - 8), int(by + ell_y(cx, r, r * 0.4, x))):
            tap = 1 - 0.18 * (by - y) / 8
            if abs(n) <= tap: cv.put(x, y, rc(POT, ri(POT, lcyl(n / tap) * 0.9)))
    fill_ell(cv, cx, by - 8, r, r * 0.4, lambda x, y, nx, ny: POT[0])
    for (bx, byy, br) in [(0, -14, 5.5), (-4, -11, 4.2), (4, -11, 4.2), (-2, -18, 3.8), (3, -17, 3.6)]:
        for y in range(int(by + byy - br) - 1, int(by + byy + br) + 2):
            for x in range(int(cx + bx - br) - 1, int(cx + bx + br) + 2):
                dx, dy = (x + 0.5 - cx - bx) / br, (y + 0.5 - by - byy) / br
                if dx * dx + dy * dy <= 1: cv.put(x, y, rc(LEAF, ri(LEAF, 0.62 - 0.35 * dx - 0.38 * dy + (0.1 if (hsh(x, y) % 7 == 0) else 0))))
def anvil(cv, cx, by):  # 둥근 나무 받침 + 쇠 모루 (뿔)
    shadow_ell(cv, cx + 3, by + 1, 13, 3.4, 0.45)
    for x in range(int(cx - 8), int(cx + 9)):  # 통나무 받침
        n = (x + 0.5 - cx) / 8.5
        if abs(n) > 1: continue
        for y in range(by - 12, by + 1): cv.put(x, y, rc(LW, ri(LW, lcyl(n) * 0.7)) if (y - by) % 5 else LW[1])
    fill_ell(cv, cx, by - 12, 8.5, 3, lambda x, y, nx, ny: LW[4] if (nx * nx + ny * ny) % 0.3 > 0.06 else LW[2])
    for y in range(by - 22, by - 12):  # 모루 몸
        u = (y - (by - 22)) / 10; w = 10 if u < 0.35 else 5 + 3 * (u - 0.35) ** 2 * 6
        for x in range(int(cx - w), int(cx + w) + 1): cv.put(x, y, IRON[5] if y == by - 22 else IRON[4] if u < 0.35 and x < cx else IRON[3] if u < 0.35 else IRON[2])
    for t in range(9):  # 뿔 (둥글게 좁아짐)
        for y in range(by - 22, by - 19 + int(t * 0.2)): cv.put(cx - 10 - t, y + int(t * 0.15), IRON[4] if y == by - 22 else IRON[3])
    for x in range(int(cx - 2), int(cx + 9)): cv.put(x, by - 23, IRON[6])
    for y in range(by - 27, by - 23): cv.put(cx + 5, y, LW[4]); cv.put(cx + 6, y, LW[2])  # 망치 손잡이
    for x in range(int(cx + 2), int(cx + 10)): cv.put(x, by - 28, IRON[4]); cv.put(x, by - 27, IRON[3])
def furnace(R, cv, x0, x1, by):  # 벽 가마: 둥근 돌 아치 + 이글거리는 불 + 굴뚝 (불빛은 게임에서)
    cx = (x0 + x1) / 2; hw = (x1 - x0) / 2; top = by - 44
    shadow_ell(cv, cx + 3, by + 2, hw + 3, 4, 0.5)
    for y in range(0, by + 1):
        for x in range(x0, x1 + 1):
            n = (x + 0.5 - cx) / hw
            if y < top:  # 굴뚝
                if abs(x + 0.5 - cx) > hw * 0.45: continue
                c = rc(STONE, ri(STONE, lcyl((x + 0.5 - cx) / (hw * 0.45)) * 0.9)); c = STONE[1] if (y + (x // 7) * 3) % 7 == 0 else c
            else:
                rr2 = hw - 2 * (1 - math.sqrt(max(0, 1 - ((y - top) / 10) ** 2))) * 3 if y - top < 10 else hw
                if abs(x + 0.5 - cx) > rr2: continue
                row = (y - top) // 6; off = 0 if row % 2 else 5; k = (x - x0 + off) // 10; u = (x - x0 + off) % 10
                nx, ny = (u - 4.5) / 4.8, ((y - top) % 6 - 2.5) / 3.4
                c = STONE[0] if nx * nx + ny * ny > 1 else rc(STONE, ri(STONE, 0.6 - 0.28 * nx - 0.3 * ny + (hsh(k, row) % 3) * 0.05 - 0.15 * abs(n)))
            cv.put(x, y, c)
    ax, ay, arx, ary = cx, by - 4, hw * 0.58, 20  # 아치 입구 (불)
    for y in range(int(ay - ary), int(ay) + 1):
        for x in range(int(ax - arx), int(ax + arx) + 1):
            dx, dy = (x + 0.5 - ax) / arx, (y + 0.5 - ay) / ary
            if dx * dx + dy * dy > 1: continue
            d = math.sqrt(dx * dx + dy * dy); ed = 1 - d
            if ed < 0.12: c = IRON[1]
            else:
                fl = (ay - y) / ary + (vnoise(x, y, 4, 7) - 0.5) * 0.5
                c = rc(FIRE, ri(FIRE, 0.95 - fl * 0.9)) if fl < 0.75 else IRON[0]
            cv.put(x, y, c)
    for x in range(int(ax - arx) - 2, int(ax + arx) + 3): cv.put(x, by, IRON[3]); cv.put(x, by - 1, IRON[4])
    R.GLOW.append([round(cx, 1), by - 10, 120, '#ff8a3c'])
def cauldron(cv, cx, by, liq=BREW):  # 둥근 쇠 가마솥 + 다리 + 끓는 물약 (거품)
    shadow_ell(cv, cx + 3, by + 1, 13, 3.4, 0.45)
    for t in (-7, 7):  # 다리
        for y in range(by - 4, by + 1): cv.put(cx + t, y, IRON[2]); cv.put(cx + t + 1, y, IRON[1])
    fill_ell(cv, cx, by - 11, 11, 9, lambda x, y, nx, ny: rc(IRON, ri(IRON, lcyl(nx) * 0.75 - 0.25 * ny)))
    for x in range(int(cx - 11), int(cx + 12)): cv.put(x, by - 16, IRON[5])
    fill_ell(cv, cx, by - 17, 10.5, 3.6, lambda x, y, nx, ny: IRON[2] if nx * nx + ny * ny > 0.72 else rc(liq, ri(liq, 0.55 - 0.3 * nx - 0.2 * ny + (0.35 if hsh(int(x), int(y)) % 9 == 0 else 0))))
    for (bx, byy, br) in [(-3, -19, 1.6), (3, -18, 1.2), (0, -21, 1.0)]:
        fill_ell(cv, cx + bx, by + byy, br, br, lambda x, y, nx, ny: liq[6] if nx < 0 else liq[4])
    for t in (-1, 1):  # 손잡이 고리
        for a in range(10): cv.put(cx + t * (11 + math.sin(a / 9 * math.pi) * 2.5), by - 14 + a * 0.35, IRON[4])
def shelf(cv, x0, x1, y0, n=7):  # 벽 선반 2단 + 둥근 물약 병
    for row in (0, 1):
        yy = y0 + row * 13
        for x in range(x0, x1 + 1): cv.put(x, yy + 10, LW[4]); cv.put(x, yy + 11, LW[2]); cv.put(x, yy + 12, DW[1])
        for k in range(n):
            bx = x0 + 4 + k * ((x1 - x0 - 8) / max(1, n - 1)); col = [BREW, PURP, RED, GLASS][(k + row * 2) % 4]
            fill_ell(cv, bx, yy + 6.5, 2.8, 3.2, lambda x, y, nx, ny: col[5] if nx < -0.2 and ny < -0.1 else col[3] if nx * nx + ny * ny < 0.6 else col[1])
            for y in range(yy + 1, yy + 4): cv.put(bx - 0.5, y, CREAM[3])
            cv.put(bx - 0.5, yy, LW[2])
def herb_table(cv, x0, x1, ytop):  # 약초 탁자 (둥근 끝) + 사발 · 약초 다발
    workbench(cv, x0, x1, ytop, 13, 9)
    fill_ell(cv, x0 + 14, ytop + 6, 5, 3.4, lambda x, y, nx, ny: STONE[5] if nx * nx + ny * ny > 0.5 else LEAF[3])
    for k in range(3):
        bx = x0 + 28 + k * 9
        for t in range(8): cv.put(bx + t * 0.3, ytop + 3 + t * 0.6, LEAF[4 - (t % 2)]); cv.put(bx + 2 + t * 0.2, ytop + 3 + t * 0.6, LEAF[2])
        fill_ell(cv, bx + 1, ytop + 3, 2.4, 1.8, lambda x, y, nx, ny: [PURP, GOLD, RED][k][4])
def dummy(cv, cx, by):  # 허수아비 (나무 기둥 + 짚 몸 + 둥근 과녁 머리 + 팔)
    shadow_ell(cv, cx + 3, by + 1, 9, 2.8, 0.45)
    for y in range(by - 20, by + 1): cv.put(cx - 1, y, LW[3]); cv.put(cx, y, LW[2])
    fill_ell(cv, cx, by - 4, 5, 2, lambda x, y, nx, ny: DW[3])  # 받침
    for x in range(int(cx - 11), int(cx + 12)): cv.put(x, by - 20, LW[4]); cv.put(x, by - 19, LW[1])  # 팔
    for t in (-11, 11): fill_ell(cv, cx + t, by - 19.5, 2.2, 2.2, lambda x, y, nx, ny: rc(SACK, ri(SACK, 0.7 - 0.3 * nx - 0.3 * ny)))
    fill_ell(cv, cx, by - 14, 6, 8, lambda x, y, nx, ny: rc(SACK, ri(SACK, 0.66 - 0.3 * nx - 0.28 * ny + (0.12 if (int(y) + int(x) // 2) % 3 == 0 else 0))))
    for x in range(int(cx - 6), int(cx + 7)): cv.put(x, by - 10, MUST[1])
    fill_ell(cv, cx, by - 27, 6.5, 6.5, lambda x, y, nx, ny: (lambda d: CREAM[5] if d > 0.8 else RED[4] if d > 0.55 else CREAM[4] if d > 0.3 else RED[5])(math.sqrt(nx * nx + ny * ny)))
def bench_seat(cv, x0, x1, by):  # 긴 나무 의자 (둥근 끝)
    shadow_ell(cv, (x0 + x1) / 2 + 3, by + 1, (x1 - x0) / 2 + 2, 2.6)
    for x in range(x0, x1 + 1):
        n = (x - x0) / (x1 - x0)
        for y in range(by - 8, by - 4): cv.put(x, y, LW[5] if y == by - 8 else LW[3])
        if x - x0 in (2, 3) or x1 - x in (2, 3):
            for y in range(by - 4, by + 1): cv.put(x, y, DW[3])

# ═════════ 실내 4곳
def build_sto():  # 제작소 36×24 (12/11 크게): 제작대 8개 (뒤 벽 4 + 양옆 4) · 나라 상자 2 (뒤 가운데) · 통·자루·통나무·숫돌
    R = Room('sto', 36, 24, '제작소'); floor(R, 'plank'); rug(R, R.W / 2, 12.5 * T, 4.8 * T, 3.2 * T, TEAL, MUST); doormat(R)
    walls(R, [T + 2, 9 * T, 18 * T, 27 * T, R.W - T - 4]); wall_deco(R, [5 * T, 13.5 * T, 22.5 * T, 31 * T], [9 * T, 18 * T, 27 * T])
    benches = [(2, 3), (8, 3), (23, 3), (29, 3), (3, 10), (28, 10), (3, 16), (28, 16)]
    for i, (bx, by) in enumerate(benches):
        cv = R.cv(); x0, x1, yt = bx * T + 4, (bx + 5) * T - 4, by * T + 3; workbench(cv, x0, x1, yt, 15, 11); bench_top(cv, x0, yt, i % 3); R.commit(cv, 'bench%d' % i, by + 2)
        R.B(bx, by, bx + 4, by + 1); R.st('bench', bx + 2.5, by + 2.4, n=i)
    for i, (cx0, cy0) in enumerate([(14, 3), (19, 3)]):
        cv = R.cv(); chest(cv, cx0 * T + 3, (cx0 + 3) * T - 3, (cy0 + 2) * T - 2, 13); R.commit(cv, 'chest%d' % i, cy0 + 2)
        R.B(cx0, cy0, cx0 + 2, cy0 + 1); R.st('chest', cx0 + 1.5, cy0 + 2.4, n=i); R.FLAGS.append([cx0 + 1.5, cy0 + 0.2])
    for i, (bx, by) in enumerate([(1, 7), (34, 7), (1, 14), (34, 14)]):
        cv = R.cv(); barrel(cv, bx * T + (10 if bx < 18 else 6), (by + 1) * T - 1, 6.5, 17); R.commit(cv, 'barrel%d' % i, by + 1); R.B(bx, by, bx, by)
    cv = R.cv(); sack(cv, 2 * T, 22 * T - 2, 6.5); sack(cv, 2 * T + 10, 22 * T + 1, 5.5); R.commit(cv, 'sacks', 22); R.B(1, 21, 2, 21)
    cv = R.cv(); logs(cv, 33 * T + 4, 22 * T + 4); R.commit(cv, 'logs', 23); R.B(32, 21, 34, 22)
    cv = R.cv(); grindstone(cv, 7 * T, 22 * T + 4); R.commit(cv, 'grind', 23); R.B(6, 21, 7, 22)
    cv = R.cv(); grindstone(cv, 29 * T, 22 * T + 4); R.commit(cv, 'grind2', 23); R.B(28, 21, 29, 22)
    for i, px in enumerate((12, 23)): cv = R.cv(); plant(cv, px * T + 8, 23 * T - 1); R.commit(cv, 'plant%d' % i, 23); R.B(px, 22, px, 22)
    return R
def build_frg():  # 대장간 30×26 (12/11 크게): 큰 가마 (뒤 벽 가운데) · 모루 6 · 무기 걸이 4 · 석탄 2 · 물통 · 숫돌 2 · 통
    R = Room('frg', 30, 26, '대장간'); floor(R, 'stone'); doormat(R)
    walls(R, [T + 2, 9 * T, 21 * T, R.W - T - 4], STONE); wall_deco(R, [], [9 * T, 21 * T])
    cv = R.cv(); weapon_rack(cv, int(2.2 * T), 10); weapon_rack(cv, int(5.4 * T), 10); weapon_rack(cv, int(22 * T), 10); weapon_rack(cv, int(25.2 * T), 10); R.commit(cv)
    cv = R.cv(); furnace(R, cv, 12 * T + 2, 18 * T - 2, 5 * T - 2); R.commit(cv, 'furnace', 5); R.B(12, 3, 17, 4)
    for i, (ax, ay) in enumerate([(6, 9), (22, 9), (6, 14), (22, 14), (6, 19), (22, 19)]):
        cv = R.cv(); anvil(cv, ax * T + 16, (ay + 1) * T + 6); R.commit(cv, 'anvil%d' % i, ay + 1)
        R.B(ax, ay, ax + 1, ay); R.st('anvil', ax + 1, ay + 1.6, n=i)
    cv = R.cv(); coal(cv, 2 * T + 6, 5 * T + 6); R.commit(cv, 'coal', 5); R.B(1, 3, 3, 4)
    cv = R.cv(); coal(cv, 9 * T + 6, 5 * T + 6); R.commit(cv, 'coal2', 5); R.B(8, 3, 10, 4)
    R.npc('smith', 15, 5)  # 대장장이 볼트 (무기·작업대) · 가마 앞
    cv = R.cv(); barrel(cv, 20 * T + 8, 5 * T + 4, 7, 15, GLASS); R.commit(cv, 'quench', 5); R.B(19, 3, 21, 4)
    cv = R.cv(); barrel(cv, 27 * T + 8, 5 * T + 4, 6.5, 16); barrel(cv, 26 * T + 2, 5 * T + 6, 5.5, 13); R.commit(cv, 'barrels', 5); R.B(25, 3, 28, 4)
    cv = R.cv(); grindstone(cv, 2 * T + 6, 24 * T + 4); R.commit(cv, 'grind', 25); R.B(1, 23, 3, 24)
    cv = R.cv(); grindstone(cv, 27 * T + 6, 24 * T + 4); R.commit(cv, 'grind2', 25); R.B(26, 23, 28, 24)
    cv = R.cv(); logs(cv, 2 * T + 8, 14 * T + 4); R.commit(cv, 'logs', 15); R.B(1, 13, 3, 14)
    cv = R.cv(); barrel(cv, 27 * T + 8, 15 * T - 1, 6.5, 16); R.commit(cv, 'barrel', 15); R.B(27, 14, 28, 14)
    return R
def build_pot():  # 물약제작소 28×26 (12/11 크게): 가마솥 6 · 병 선반 2 · 약초 탁자(플로라는 오른쪽 앞) · 화분 4 · 자루 2
    R = Room('pot', 28, 26, '물약제작소'); floor(R, 'plank'); rug(R, R.W / 2, 14 * T, 4.4 * T, 3.6 * T, PURP, GOLD); doormat(R)
    walls(R, [T + 2, 14 * T, R.W - T - 4], PURP[1:]); wall_deco(R, [], [14 * T - 34, 14 * T + 34], BREW)
    cv = R.cv(); shelf(cv, int(1.5 * T), int(10.5 * T), 6, 9); shelf(cv, int(17.5 * T), int(26.5 * T), 6, 9); R.commit(cv)
    cv = R.cv(); herb_table(cv, 11 * T + 4, 17 * T - 4, 3 * T + 3); R.commit(cv, 'herbs', 5); R.B(11, 3, 16, 4)
    AMBER = [C(x) for x in ['4a2c0c', '6e4412', '96601a', 'c08426', 'e0a838', 'f4cc5c', 'fff0a8']]   # 금빛 물약
    LIQ = [BREW, PURP, RED, GLASS, AMBER, TEAL]; GC = ['#7cf08a', '#c48cff', '#ff7a6a', '#8ac8ff', '#ffd36a', '#6ae0d0']
    for i, (ax, ay) in enumerate([(4, 9), (22, 9), (4, 14), (22, 14), (4, 19), (22, 19)]):
        cv = R.cv(); cauldron(cv, ax * T + 16, (ay + 1) * T + 8, LIQ[i]); R.commit(cv, 'cauldron%d' % i, ay + 1)
        R.B(ax, ay, ax + 1, ay); R.st('cauldron', ax + 1, ay + 1.7, n=i); R.GLOW.append([ax * T + 16, (ay + 1) * T - 8, 70, GC[i]])
    for i, (px, py) in enumerate([(1, 4), (26, 4), (1, 23), (26, 23)]): cv = R.cv(); plant(cv, px * T + 8, (py + 1) * T - 1); R.commit(cv, 'plant%d' % i, py + 1); R.B(px, py, px, py)
    for i, (sx, sy) in enumerate([(2, 12), (25, 12)]): cv = R.cv(); sack(cv, sx * T + 12, (sy + 1) * T, 6); R.commit(cv, 'sack%d' % i, sy + 1); R.B(sx, sy, sx, sy)
    R.npc('seed', 17, 5)  # 정원 천사 플로라 (씨앗·작물 팔기) · 약초 탁자 오른쪽 앞 (12/11: 탁자 뒤에선 몸이 가려져서 옮김)
    return R
def build_trn():  # 훈련소 36×26 (12/11 크게): 모래 원 2 · 허수아비 14 (rules.js TRN_DUMMY 와 같음) · 무기 걸이 4 · 긴 의자 2 · 통
    R = Room('trn', 36, 26, '훈련소'); floor(R, 'plank'); doormat(R)
    walls(R, [T + 2, 12 * T, 24 * T, R.W - T - 4], RED[1:]); wall_deco(R, [18 * T], [15 * T, 21 * T])
    cv = R.cv(); weapon_rack(cv, int(1.6 * T), 10); weapon_rack(cv, int(7.2 * T), 10); weapon_rack(cv, int(R.W / T - 9.7) * T, 10); weapon_rack(cv, int(R.W - 4.1 * T), 10); R.commit(cv)
    sand_ring(R, 9.5 * T, 12.8 * T, 7 * T, 6.4 * T); sand_ring(R, R.W - 9.5 * T, 12.8 * T, 7 * T, 6.4 * T)
    spots = [(5, 8), (9, 7), (13, 8), (6, 12), (12, 12), (7, 16), (11, 16), (30, 8), (26, 7), (22, 8), (29, 12), (23, 12), (28, 16), (24, 16)]
    for i, (dx, dy) in enumerate(spots):
        cv = R.cv(); dummy(cv, dx * T + 8, (dy + 1) * T - 2); R.commit(cv, 'dummy%d' % i, dy + 1); R.B(dx, dy, dx, dy); R.st('dummy', dx + 0.5, dy + 0.5, n=i)
    for i, (sx, sy) in enumerate([(2, 22), (30, 22)]): cv = R.cv(); bench_seat(cv, sx * T + 2, (sx + 4) * T - 2, (sy + 1) * T - 2); R.commit(cv, 'seat%d' % i, sy + 1); R.B(sx, sy, sx + 3, sy)
    cv = R.cv(); barrel(cv, 17 * T + 4, 4 * T + 8, 6, 15); barrel(cv, 18 * T + 10, 4 * T + 8, 6, 15); R.commit(cv, 'barrels', 4); R.B(17, 3, 18, 3)
    for i, px in enumerate((1, 34)): cv = R.cv(); plant(cv, px * T + 8, 4 * T - 1); R.commit(cv, 'plant%d' % i, 4); R.B(px, 3, px, 3)
    return R

def build_bld():  # 건축 상점 26×22 (12/11 크게): 계산대(아라엘은 오른쪽 앞) · 벽 공구판 2 · 상자 4 · 통나무 · 돌 · 통 2 · 화분 2
    R = Room('bld', 26, 22, '건축 상점'); floor(R, 'plank'); rug(R, R.W / 2, 13 * T, 4.4 * T, 2.8 * T, SLATE, MUST); doormat(R)
    walls(R, [T + 2, 13 * T, R.W - T - 4], LW[1:]); wall_deco(R, [6 * T, R.W - 6 * T], [13 * T - 44, 13 * T + 44])
    cv = R.cv(); tool_board(cv, int(1.4 * T), int(4.2 * T), 14, 40); tool_board(cv, int(R.W - 4.2 * T), int(R.W - 1.4 * T), 14, 40); R.commit(cv)
    cv = R.cv(); workbench(cv, 10 * T + 4, 16 * T - 4, 4 * T + 3, 15, 11); bench_top(cv, 10 * T + 4, 4 * T + 3, 1); R.commit(cv, 'counter', 6); R.B(10, 4, 15, 5)
    R.npc('build', 16, 6)  # 건축 천사 아라엘 · 계산대 오른쪽 앞 (12/11: 계산대 뒤에선 몸이 가려져서 옮김)
    for i, (cx0, cy0) in enumerate([(1, 4), (22, 4), (1, 8), (22, 8)]):
        cv = R.cv(); chest(cv, cx0 * T + 3, (cx0 + 3) * T - 3, (cy0 + 2) * T - 2, 13); R.commit(cv, 'crate%d' % i, cy0 + 2); R.B(cx0, cy0, cx0 + 2, cy0 + 1)
    cv = R.cv(); logs(cv, 2 * T + 8, 16 * T + 4); R.commit(cv, 'logs', 17); R.B(1, 15, 3, 16)
    cv = R.cv(); coal(cv, 23 * T + 8, 16 * T + 4); R.commit(cv, 'stones', 17); R.B(22, 15, 24, 16)
    cv = R.cv(); barrel(cv, 1 * T + 10, 21 * T - 1, 6.5, 17); R.commit(cv, 'barrelA', 21); R.B(1, 20, 1, 20)
    cv = R.cv(); barrel(cv, 24 * T + 6, 21 * T - 1, 6.5, 17); R.commit(cv, 'barrelB', 21); R.B(24, 20, 24, 20)
    for i, px in enumerate((8, 17)): cv = R.cv(); plant(cv, px * T + 8, 21 * T - 1); R.commit(cv, 'plant%d' % i, 21); R.B(px, 20, px, 20)
    return R

def pack(R):
    atlas_parts = [('floor', R.BG, None, 0, 0)]
    for (k, im, base) in R.PARTS:
        bb = im.getbbox()
        if bb: atlas_parts.append((k, im.crop(bb), base, bb[0], bb[1]))
    AW = max(p[1].width for p in atlas_parts); AH = sum(p[1].height + 1 for p in atlas_parts)
    atlas = Image.new('RGBA', (AW, AH), (0, 0, 0, 0)); meta_parts = []; sy = 0
    for (k, im, base, dx, dy) in atlas_parts:
        atlas.paste(im, (0, sy)); meta_parts.append({'k': k, 'sy': sy, 'w': im.width, 'h': im.height, 'dx': dx, 'dy': dy, 'base': base}); sy += im.height + 1
    grid = ''.join(''.join(str(c) for c in row) for row in R.G)
    meta = {'w': R.GW, 'h': R.GH, 'name': R.name, 'door': list(R.DOOR), 'enter': [R.GW // 2, R.GH - 3], 'parts': meta_parts, 'st': R.ST, 'flags': R.FLAGS, 'lamps': R.LAMPS, 'glow': R.GLOW, 'npc': R.NPC, 'grid': grid}
    return atlas, meta

os.makedirs(OUT, exist_ok=True); ALL = {}
for f in (build_sto, build_frg, build_pot, build_trn, build_bld):
    R = f(); atlas, meta = pack(R); atlas.save(os.path.join(OUT, R.key + '_in.png')); ALL[R.key] = meta
    pv = Image.new('RGBA', (R.W, R.H), C('17131f')); pv.alpha_composite(R.BG); pv.resize((R.W * 2, R.H * 2), Image.NEAREST).save(os.path.join(OUT, 'pv_' + R.key + '.png'))
    g2 = pv.copy(); px = g2.load()
    for y in range(R.GH):
        for x in range(R.GW):
            if R.G[y][x] != 0:
                for yy in range(y * T, y * T + T):
                    for xx in range(x * T, x * T + T):
                        if (xx + yy) % 4 == 0: px[xx, yy] = (255, 60, 60, 255) if R.G[y][x] == 1 else (60, 255, 120, 255)
    for s in R.ST:
        for yy in range(int(s['y'] * T) - 2, int(s['y'] * T) + 3):
            for xx in range(int(s['x'] * T) - 2, int(s['x'] * T) + 3):
                if 0 <= xx < R.W and 0 <= yy < R.H: px[xx, yy] = (255, 230, 60, 255)
    g2.resize((R.W * 2, R.H * 2), Image.NEAREST).save(os.path.join(OUT, 'pvg_' + R.key + '.png'))
    print(R.key, R.GW, R.GH, 'atlas', atlas.size, 'parts', len(meta['parts']), 'st', len(R.ST))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cut_user_bld import build_outs  # 바깥 = 선생님 그림 그대로
OUTS = build_outs(OUT)
with open(os.path.join(OUT, 'nbld_art.js'), 'w') as fh:
    fh.write('// 만든 파일 (tools/sprites/nbld/compose_nbld.py) · 고치지 말고 다시 만들기\nwindow.NBLD_ART = ' + json.dumps({'in': ALL, 'out': OUTS}, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('ok')
