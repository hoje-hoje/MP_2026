"""중립 광장 6곳을 잇는 흙길 (좀비고 맵에서 배운 원칙: 큰 길이 구역을 잇고, 길 가운데는 비우고, 가장자리는 들쭉날쭉)
- 광장끼리 A* 로 길을 찾고(중립 땅을 좋아하고, 나라·몬스터 땅은 되도록 피함, 물·산은 못 지나감) 최소 신장 트리로 5개 길만 남긴다
- 결과는 maps/world.json 의 zoneInfo.roads = [[x0,y0,x1,y1,...], ...] (광장 아래 입구에서 출발)
- 지형·영토·버전은 안 바꿈 → 서버가 나라를 새로 시작하지 않음. 그림은 화면(client)에서만 그림
사용: python3 tools/mapgen/roads.py
"""
import base64, heapq, json, math, os, sys
P = os.path.join(os.path.dirname(__file__), '..', '..', 'maps', 'world.json')
m = json.load(open(P))
W, H = m['width'], m['height']
T = base64.b64decode(m['terrain_b64']); Z = base64.b64decode(m['zone_u8_b64'])
GRASS, FOREST, SAND = 1, 2, 3
def cost(i):
    t = T[i]
    if t not in (GRASS, FOREST, SAND): return None
    z = Z[i]; base = {GRASS: 1.0, SAND: 1.3, FOREST: 2.2}[t]
    return base * (1 if z == 1 else 9 if z == 2 else 14)
def astar(a, b):
    (ax, ay), (bx, by) = a, b; s, g0 = ay * W + ax, by * W + bx
    dist = {s: 0.0}; prev = {}; pq = [(0.0, s)]
    while pq:
        f, i = heapq.heappop(pq)
        if i == g0: break
        d = dist[i]; x, y = i % W, i // W
        if f - math.hypot(x - bx, y - by) > d + 1e-9: continue
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(1,-1),(-1,1),(-1,-1)):
            nx, ny = x + dx, y + dy
            if nx < 1 or ny < 1 or nx >= W - 1 or ny >= H - 1: continue
            j = ny * W + nx; c = cost(j)
            if c is None: continue
            if dx and dy and (cost(y * W + nx) is None or cost(ny * W + x) is None): continue  # 모서리 뚫기 금지
            nd = d + c * (1.4142 if dx and dy else 1)
            if nd < dist.get(j, 1e18): dist[j] = nd; prev[j] = i; heapq.heappush(pq, (nd + math.hypot(nx - bx, ny - by), j))
    if g0 not in dist: return None, 1e18
    path = [g0]
    while path[-1] != s: path.append(prev[path[-1]])
    return [(i % W, i // W) for i in reversed(path)], dist[g0]
def gate(sp):  # 광장 아래 입구 바로 밖 (가장 가까운 걸을 수 있는 칸)
    sx, sy = sp
    for r in range(0, 8):
        for dx in range(-r, r + 1):
            x, y = sx + dx, sy + 6 + r
            if 0 < x < W and 0 < y < H and cost(y * W + x) is not None: return (x, y)
    return (sx, sy + 6)
sp = [tuple(p) for p in m['zoneInfo']['spawns']]; G = [gate(p) for p in sp]
pairs = []
for a in range(len(G)):
    for b in range(a + 1, len(G)):
        path, d = astar(G[a], G[b]); print(f'{a}-{b}: {d:.0f}', file=sys.stderr)
        if path: pairs.append((d, a, b, path))
pairs.sort(key=lambda q: q[0]); par = list(range(len(G)))
def find(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
roads = []
for d, a, b, path in pairs:
    if find(a) != find(b): par[find(a)] = find(b); roads.append([v for p in path for v in p]); print(f'road {a}-{b} len {len(path)}', file=sys.stderr)
m['zoneInfo']['roads'] = roads
s = json.dumps(m, ensure_ascii=False, separators=(',', ':'))
open(P, 'w').write(s)
print('roads', len(roads), 'points', sum(len(r) // 2 for r in roads))
