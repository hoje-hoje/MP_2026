# 나라 건물 바깥 그림 = 선생님이 직접 그린 그림 그대로 (12/10 · "내가 준 거 내가 그린 거야")
#   user/b1_cottage.png   → 물약제작소 pot (초가집)
#   user/b2_brickhall.png → 훈련소 trn (왼쪽 계단 박공 벽돌 건물 묶음 · 앞 낮은 담·오른쪽 작은 집은 뺌)
#   user/b3_timber.png    → 대장간 frg (키 큰 나무 뼈대 집 · 굴뚝 · 걸린 간판)
#   user/b2_brickhall.png → 건축 상점 bld (같은 그림 오른쪽 작은 집 · 왼쪽 담 포함)
#   user/b4_shop.png      → 꾸미기 가게 shop (초록 나무 집 · 중립 광장 · 아래 흙길은 잘라 냄)
# 받은 그림은 3배로 키운 픽셀 그림 → 원래 크기(1배)로 되돌리고 배경색만 투명 (그림 픽셀은 안 고침)
# 게임에서는 sc배로 그림 (frg 2 · trn 3 · pot 4 → 문 너비가 다 1.5칸쯤 되게)
# 바닥 칸(w×h) = 못 지나가는 땅 · 문 = 아래 줄 [door0, door1] 칸 (두 칸이면 그 사이가 문 가운데) · 문 앞 = 바로 아래 칸
# 실행: python3 cut_user_bld.py <출력 폴더>  (compose_nbld.py가 불러서 씀)
import os, sys
from collections import deque
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
T = 32  # 게임 한 칸 (px)
SPEC = {
    # k: 원본, 배경색(+ 가장자리 번진 색), 자를 곳(1배 좌표 x0,y0,x1,y1 · x1·y1 안 들어감), 배율, 바닥 칸 w·h, 문 두 칸, 문 가운데 x(1배), 땅에 닿는 마지막 줄 y(1배), 굴뚝 연기(1배)
    'frg': dict(src='b3_timber.png', bg=[(90, 84, 78)], crop=(48, 17, 163, 226), sc=2, w=8, h=4, door=[2, 3], dcx=81.5, foot=221, smoke=(70, 26)),
    'trn': dict(src='b2_brickhall.png', bg=[(90, 84, 78)], crop=(12, 11, 151, 146), sc=3, w=13, h=6, door=[2, 3], dcx=46, foot=144),
    'bld': dict(src='b2_brickhall.png', bg=[(90, 84, 78)], crop=(150, 64, 231, 162), sc=3, w=8, h=4, door=[5, 6], dcx=216, foot=160),
    'shop': dict(src='b4_shop.png', bg=[(144, 172, 105)], crop=(28, 0, 142, 106), sc=3, w=10, h=4, door=[3, 3], dcx=68.5, foot=100),  # 12/11 선생님: "외양 좀 더 크게" → 2배 → 3배 (바닥 7×3 → 10×4 · rules.js TOWN_SHOP 도 같이)
    'pot': dict(src='b1_cottage.png', bg=[(168, 191, 87), (174, 184, 103)], crop=(0, 0, 77, 64), sc=4, w=10, h=5, door=[6, 7], dcx=56.5, foot=62),
}

def native(fn):  # 3배 그림 → 1배 (칸 가운데 픽셀)
    im = Image.open(fn).convert('RGBA'); W, H = im.size; p = im.load()
    out = Image.new('RGBA', (W // 3, H // 3)); q = out.load()
    for y in range(H // 3):
        for x in range(W // 3): c = p[x * 3 + 1, y * 3 + 1]; q[x, y] = (c[0], c[1], c[2], 255)
    return out

def cut(k):
    S = SPEC[k]; im = native(os.path.join(HERE, 'user', S['src'])); W, H = im.size; q = im.load(); bg = set(S['bg'])
    seen = set(); dq = deque([(x, y) for x in range(W) for y in (0, H - 1)] + [(x, y) for y in range(H) for x in (0, W - 1)])
    while dq:  # 바깥에서 이어진 배경만 투명
        x, y = dq.popleft()
        if (x, y) in seen or not (0 <= x < W and 0 <= y < H): continue
        seen.add((x, y))
        if q[x, y][3] and q[x, y][:3] not in bg: continue
        q[x, y] = (0, 0, 0, 0); dq.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
    if k == 'pot':  # 초가집: 배경이 번진 연두 테두리 색은 안쪽까지 다 투명
        for y in range(H):
            for x in range(W):
                if q[x, y][:3] in bg: q[x, y] = (0, 0, 0, 0)
    x0, y0, x1, y1 = S['crop']; c = im.crop((x0, y0, x1, y1)); sc = S['sc']
    dx = round((S['door'][0] + S['door'][1] + 1) / 2 * T - (S['dcx'] - x0) * sc)  # 그림 왼쪽 = 바닥 칸 왼쪽 + dx
    dy = S['h'] * T - (S['foot'] - y0 + 1) * sc                    # 그림 위 = 바닥 칸 위 + dy (음수 = 위로 튀어나옴)
    meta = dict(w=S['w'], h=S['h'], door=S['door'], sc=sc, dx=dx, dy=dy, iw=c.width, ih=c.height)
    if 'smoke' in S: meta['smoke'] = [S['smoke'][0] - x0, S['smoke'][1] - y0]
    return c, meta

def build_outs(out_dir):
    metas = {}
    for k in SPEC:
        c, meta = cut(k); c.save(os.path.join(out_dir, k + '_out.png')); metas[k] = meta
        pv = Image.new('RGBA', (meta['w'] * T + 80, (meta['h'] * T - min(0, meta['dy'])) + 80), (58, 106, 58, 255))
        ox, oy = 40, 40 - min(0, meta['dy']); px = pv.load()
        for ty in range(meta['h']):
            for tx in range(meta['w']):
                for yy in range(T):
                    for xx in range(T):
                        if (xx + yy) % 6 == 0: px[ox + tx * T + xx, oy + ty * T + yy] = (200, 60, 60, 255) if tx not in meta['door'] or ty < meta['h'] - 1 else (60, 220, 120, 255)
        big = c.resize((c.width * meta['sc'], c.height * meta['sc']), Image.NEAREST)
        pv.alpha_composite(big, (ox + meta['dx'], oy + meta['dy']))
        for xx in range(-6, 7): px[ox + int((meta['door'][0] + meta['door'][1] + 1) / 2 * T) + xx, oy + meta['h'] * T + 16] = (255, 240, 0, 255)  # 문 앞 점
        pv.save(os.path.join(out_dir, 'pvo_' + k + '.png'))
    return metas

if __name__ == '__main__':
    o = sys.argv[1] if len(sys.argv) > 1 else '.'; os.makedirs(o, exist_ok=True)
    for k, m in build_outs(o).items(): print(k, m)
