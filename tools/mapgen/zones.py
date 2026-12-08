#!/usr/bin/env python3
"""12/8 대개편: 지도를 세 영역(나라 · 몬스터 · 중립)으로 나눈다.

지형·물·나무는 그대로 두고, 영토 묶음만 다시 나눈다 (REDESIGN 3-4, QUESTIONS B1~B3).
- 나라 덩어리 9개 (덩어리끼리 안 붙음). 나라 영토는 작게 다시 나누고, 덩어리마다 수도 후보 3~4곳.
- 몬스터 덩어리 7개. 바깥쪽 = 약함, 안쪽 = 강함, 큰 덩어리 3곳에 보스 구역.
- 나머지는 중립 (덩어리를 잇는 길). 중립·몬스터 칸은 영토가 아님 (영토 번호 없음).

입력: maps/world_base.json (대개편 전 지도, 바꾸지 않음)
출력: maps/world.json (+ zone_u8_b64, zoneInfo) · tools/mapgen/zones_preview.png

사용법:  python3 tools/mapgen/zones.py
"""
import base64
import json
import math
import os
from collections import deque

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SRC = os.path.join(ROOT, 'maps', 'world_base.json')
DST = os.path.join(ROOT, 'maps', 'world.json')
PREVIEW = os.path.join(ROOT, 'tools', 'mapgen', 'zones_preview.png')

N_NATION, N_MONSTER = 9, 7
SHARE = {'nation': 0.35, 'monster': 0.25}  # 나머지 40% = 중립
SPLIT_AREA = 1050      # 이보다 큰 나라 영토는 둘로 나눔
MIN_PART = 330         # 나눈 조각의 최소 크기
CAP_NEUTRAL_D = 30     # 수도 후보 비석: 중립에서 이 칸 수 안
MON_INNER_D = 16       # 몬스터 영역: 경계에서 이만큼 들어가면 '강함'
Z_VOID, Z_NEUTRAL, Z_NATION, Z_MON1, Z_MON2, Z_BOSS = 0, 1, 2, 3, 4, 5
T_GRASS, T_FOREST, T_SAND = 1, 2, 3
N4 = ((1, 0), (-1, 0), (0, 1), (0, -1))


def main():
    m = json.load(open(SRC, encoding='utf-8'))
    W, H = m['width'], m['height']
    T = np.frombuffer(base64.b64decode(m['terrain_b64']), dtype=np.uint8).reshape(H, W)
    R = np.frombuffer(base64.b64decode(m['territory_u16le_b64']), dtype='<u2').reshape(H, W).astype(np.int32)
    R[R == 65535] = 0
    passable = np.isin(T, [T_GRASS, T_FOREST, T_SAND])
    terrs = {t['id']: t for t in m['territories']}
    ids = sorted(terrs)
    area = {i: terrs[i]['area'] for i in ids}
    adj = {i: set(terrs[i]['neighbors']) for i in ids}
    cen = {i: np.array(terrs[i]['center']) for i in ids}
    total = sum(area.values())

    # ---------------------------------------------- 1. 씨앗: 넓이 가중 k-평균으로 고르게 16곳
    K = N_NATION + N_MONSTER
    P = np.array([cen[i] for i in ids]); wts = np.array([area[i] for i in ids], dtype=float)
    rng = np.random.default_rng(2026)
    C = P[rng.choice(len(ids), K, replace=False, p=wts / wts.sum())]
    for _ in range(40):
        lab = np.argmin(((P[:, None, :] - C[None]) ** 2).sum(-1), axis=1)
        for k in range(K):
            if (lab == k).any():
                C[k] = (P[lab == k] * wts[lab == k, None]).sum(0) / wts[lab == k].sum()
    seeds = []
    for k in range(K):
        d = ((P - C[k]) ** 2).sum(-1)
        for j in np.argsort(d):
            if ids[j] not in seeds and not any(ids[j] in adj[s] for s in seeds):
                seeds.append(ids[j]); break
    # 몬스터: 지도 가운데에서 가장 가까운 씨앗부터, 서로 멀리 떨어지게 7곳
    mid = (P * wts[:, None]).sum(0) / wts.sum()
    mon = [min(seeds, key=lambda s: np.hypot(*(cen[s] - mid)))]
    while len(mon) < N_MONSTER:
        mon.append(max((s for s in seeds if s not in mon), key=lambda s: min(np.hypot(*(cen[s] - cen[q])) for q in mon)))
    kind = {s: ('monster' if s in mon else 'nation') for s in seeds}

    # ---------------------------------------------- 2. 덩어리 키우기 (다른 덩어리와 안 붙게 한 칸씩 띄움)
    blob_of = {s: b for b, s in enumerate(seeds)}
    blobs = [{'id': b, 'kind': kind[s], 'seed': s, 'terrs': [s], 'area': area[s]} for b, s in enumerate(seeds)]
    target = {k: SHARE[k] * total / (N_NATION if k == 'nation' else N_MONSTER) for k in SHARE}
    def n_comps(excl):
        seen, n = set(), 0
        for i in ids:
            if i in blob_of or i in excl or i in seen:
                continue
            n += 1; q = deque([i]); seen.add(i)
            while q:
                x = q.popleft()
                for y in adj[x]:
                    if y not in blob_of and y not in excl and y not in seen:
                        seen.add(y); q.append(y)
        return n
    base_comps = n_comps(set())
    grew = True
    while grew:
        grew = False
        for B in sorted(blobs, key=lambda B: B['area'] / target[B['kind']]):
            if B['area'] >= target[B['kind']]:
                continue
            cand = set()
            for t in B['terrs']:
                cand |= adj[t]
            ok = [c for c in cand if c not in blob_of and all(blob_of.get(n, B['id']) == B['id'] for n in adj[c])]
            c0 = cen[B['seed']]
            pick = None
            for c in sorted(ok, key=lambda c: np.hypot(*(cen[c] - c0))):  # 중립이 끊기지 않게
                if n_comps({c}) <= base_comps:
                    pick = c; break
            if pick is None:
                continue
            blob_of[pick] = B['id']; B['terrs'].append(pick); B['area'] += area[pick]; grew = True

    # ---------------------------------------------- 3. 중립: 나머지. 갇힌 작은 중립 조각은 둘러싼 덩어리에 붙임
    def neutral_comps():
        seen, comps = set(), []
        for i in ids:
            if i in blob_of or i in seen:
                continue
            comp, q = [], deque([i]); seen.add(i)
            while q:
                x = q.popleft(); comp.append(x)
                for n in adj[x]:
                    if n not in blob_of and n not in seen:
                        seen.add(n); q.append(n)
            comps.append(comp)
        return sorted(comps, key=lambda c: -sum(area[x] for x in c))
    comps = neutral_comps()
    for comp in comps[1:]:
        touch = {blob_of[n] for x in comp for n in adj[x] if n in blob_of}
        if len(touch) == 1:
            b = touch.pop()
            for x in comp:
                blob_of[x] = b; blobs[b]['terrs'].append(x); blobs[b]['area'] += area[x]
    comps = neutral_comps()
    neutral = set(comps[0]) if comps else set()
    for B in blobs:
        B['touchesNeutral'] = any(n in neutral for t in B['terrs'] for n in adj[t])

    # ---------------------------------------------- 4. 칸 단위 영역
    zone = np.zeros((H, W), dtype=np.uint8)
    blob_tile = np.full((H, W), -1, dtype=np.int32)
    lut_blob = np.full(max(ids) + 1, -1, dtype=np.int32)
    for t, b in blob_of.items():
        lut_blob[t] = b
    blob_tile = np.where(R > 0, lut_blob[R], -1)
    is_nation = np.zeros(len(blobs), dtype=bool)
    for B in blobs:
        is_nation[B['id']] = B['kind'] == 'nation'
    has = blob_tile >= 0
    zone[(R > 0) & ~has] = Z_NEUTRAL
    zone[has & is_nation[np.clip(blob_tile, 0, None)]] = Z_NATION
    zone[has & ~is_nation[np.clip(blob_tile, 0, None)]] = Z_MON1
    # 몬스터 안쪽 (경계에서 MON_INNER_D 칸 넘게 들어간 곳)
    dmon = bfs_dist(H, W, zone == Z_MON1, sources=None, src_mask=(zone == Z_MON1) & touches(zone != Z_MON1, passable))
    zone[(zone == Z_MON1) & (dmon > MON_INNER_D)] = Z_MON2
    # 보스 구역: 큰 몬스터 덩어리 3곳, 가장 깊은 곳이 든 옛 영토
    bosses = []
    for B in sorted([B for B in blobs if B['kind'] == 'monster'], key=lambda B: -B['area'])[:3]:
        mask = blob_tile == B['id']
        dd = np.where(mask, dmon, -1)
        y, x = np.unravel_index(int(np.argmax(dd)), dd.shape)
        t = int(R[y, x])
        zone[(R == t)] = Z_BOSS
        bosses.append({'blob': B['id'], 'terr': t, 'x': int(x), 'y': int(y)})
    # 산·물: 가장 가까운 영역을 따라감 (산 캐기 철 확률 등)
    fill_nearest(zone, T)

    # ---------------------------------------------- 5. 나라 영토 다시 나누기
    newR = np.where(zone == Z_NATION, R, 0).astype(np.int32)
    nation_ids = sorted(t for t, b in blob_of.items() if blobs[b]['kind'] == 'nation')
    next_id = max(ids) + 1
    parent = {t: t for t in nation_ids}
    blob_of_new = {t: blob_of[t] for t in nation_ids}
    for t in nation_ids:
        if area[t] < SPLIT_AREA:
            continue
        ys, xs = np.nonzero(newR == t)
        pts = np.stack([xs, ys], 1).astype(float)
        # 길쭉한 방향으로 둘로 (주성분 기준 2-평균)
        mu = pts.mean(0); u = np.linalg.svd(pts - mu, full_matrices=False)[2][0]
        proj = (pts - mu) @ u
        c = np.array([mu + u * np.percentile(proj, 25), mu + u * np.percentile(proj, 75)])
        for _ in range(12):
            lab = np.argmin(((pts[:, None] - c[None]) ** 2).sum(-1), 1)
            c = np.array([pts[lab == k].mean(0) for k in (0, 1)])
        part = np.zeros((H, W), dtype=np.int8); part[ys, xs] = lab + 1
        fix_parts(part)
        a1, a2 = int((part == 1).sum()), int((part == 2).sum())
        if min(a1, a2) < MIN_PART:
            continue
        newR[part == 2] = next_id; parent[next_id] = t; blob_of_new[next_id] = blob_of[t]; next_id += 1
    final_ids = sorted(set(np.unique(newR).tolist()) - {0})

    # ---------------------------------------------- 6. 영토 정보 (비석 자리 · 이웃 · 수도 후보)
    dneu = bfs_dist(H, W, passable, sources=None, src_mask=passable & (zone == Z_NEUTRAL))
    adjn = adjacency(newR)
    out = []
    by_id = {}
    for t in final_ids:
        ys, xs = np.nonzero(newR == t)
        mx, my = float(xs.mean()), float(ys.mean())
        ax, ay = altar_spot(newR, t, xs, ys, mx, my)
        p = terrs[parent[t]]
        e = {'id': int(t), 'center': [round(mx, 1), round(my, 1)], 'altar': [int(ax), int(ay)], 'area': int(len(xs)), 'ring': p['ring'], 'region': p['region'], 'dc': p['dc'],
             'neighbors': sorted(int(v) for v in adjn.get(t, ())), 'type': p['type'], 'rift': 0, 'capitalCandidate': False, 'blob': int(blob_of_new[t]),
             'neutralD': int(dneu[ay, ax]) if dneu[ay, ax] >= 0 else 999}
        out.append(e); by_id[t] = e
    caps = []
    for B in blobs:
        if B['kind'] != 'nation':
            continue
        mine = [e for e in out if e['blob'] == B['id']]
        B['terrs'] = [e['id'] for e in mine]; B['area'] = sum(e['area'] for e in mine)
        want = 4 if len(mine) >= 12 else 3 if len(mine) >= 8 else 2
        pool = [e for e in mine if e['neutralD'] <= CAP_NEUTRAL_D and e['area'] >= 450] or sorted(mine, key=lambda e: e['neutralD'])[:want * 2]
        picked = [min(pool, key=lambda e: e['neutralD'])]
        while len(picked) < want:
            rest = [e for e in pool if e not in picked and not any(e['id'] in q['neighbors'] for q in picked)]
            if not rest:
                break
            picked.append(max(rest, key=lambda e: min(math.hypot(e['center'][0] - q['center'][0], e['center'][1] - q['center'][1]) for q in picked)))
        for e in picked:
            e['capitalCandidate'] = True; e['portal'] = [e['altar'][0], e['altar'][1] + 3]
        caps += picked
        B['caps'] = [e['id'] for e in picked]
    for e in out:
        del e['blob'], e['neutralD']

    # ---------------------------------------------- 7. 중립 출발 자리 (유랑민·새로 온 사람)
    spawns = []
    dvoid = bfs_dist(H, W, T != 0, sources=None, src_mask=(T != 0) & touches(T == 0, T != 0))  # 지도 끝에서 떨어진 정도
    dother = bfs_dist(H, W, passable, sources=None, src_mask=passable & (zone != Z_NEUTRAL))
    ys, xs = np.nonzero((zone == Z_NEUTRAL) & passable & open3(passable) & (dother >= 8) & (dvoid >= 25))
    if len(xs):
        cy0, cx0 = H / 2, W / 2
        k0 = int(np.argmin((xs - cx0) ** 2 + (ys - cy0) ** 2)); spawns.append([int(xs[k0]), int(ys[k0])])
        for _ in range(5):
            d = np.min([(xs - sx) ** 2 + (ys - sy) ** 2 for sx, sy in spawns], axis=0)
            k = int(np.argmax(d)); spawns.append([int(xs[k]), int(ys[k])])

    land = int(passable.sum())
    share = {name: round(float(((zone == z) & passable).sum()) / land, 3) for name, z in (('neutral', Z_NEUTRAL), ('nation', Z_NATION))}
    share['monster'] = round(float((np.isin(zone, [Z_MON1, Z_MON2, Z_BOSS]) & passable).sum()) / land, 3)
    names, used = {}, set()
    for B in blobs:  # 덩어리 이름: 그 안에서 가장 많은 지역 이름 (겹치지 않게)
        regs = [terrs[parent.get(t, t)]['region'] for t in B['terrs']]
        reg = next((r for r in sorted(set(regs), key=lambda r: -regs.count(r)) if r not in used), regs[0]); used.add(reg)
        names[B['id']] = reg + (' 들판' if B['kind'] == 'nation' else ' 마물 숲')
    info = {
        'zones': {'0': 'void', '1': 'neutral', '2': 'nation', '3': 'monster', '4': 'monsterDeep', '5': 'boss'},
        'share': share,
        'blobs': [{'id': B['id'], 'kind': B['kind'], 'name': names[B['id']], 'center': [round(float(np.mean([by_id[t]['center'][0] for t in B['terrs']] if B['kind'] == 'nation' else [terrs[t]['center'][0] for t in B['terrs']])), 1),
                                                                                      round(float(np.mean([by_id[t]['center'][1] for t in B['terrs']] if B['kind'] == 'nation' else [terrs[t]['center'][1] for t in B['terrs']])), 1)],
                   'terrs': B['terrs'] if B['kind'] == 'nation' else [], 'caps': B.get('caps', [])} for B in blobs],
        'bosses': bosses,
        'spawns': spawns,
    }
    m2 = dict(m)
    m2['version'] = 3
    m2['neutral'] = '중립 지역: 나라 덩어리를 잇는 흰 길 (PvP 없음 · 채집 안 됨 · 거래는 중립에서). 하늘도 중립.'
    m2['territories'] = out
    m2['territory_u16le_b64'] = base64.b64encode(np.where(newR > 0, newR, 65535).astype('<u2').tobytes()).decode()
    m2['zone_u8_b64'] = base64.b64encode(zone.tobytes()).decode()
    m2['zoneInfo'] = info
    for k in ('riftAnnounce', 'riftSchedule', 'riftNote'):
        m2.pop(k, None)
    json.dump(m2, open(DST, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('영역 넓이:', share)
    print('나라 덩어리:', [(names[B['id']], len(B['terrs']), B['area'], len(B.get('caps', []))) for B in blobs if B['kind'] == 'nation'])
    print('몬스터 덩어리:', [(names[B['id']], B['area']) for B in blobs if B['kind'] == 'monster'])
    print('나라 영토', len(out), '수도 후보', len(caps), '보스', len(bosses), '출발 자리', spawns)
    print('중립 조각 수', len(comps), '중립과 안 닿은 덩어리', [B['id'] for B in blobs if not B['touchesNeutral']])
    preview(T, zone, newR, out, spawns, bosses, W, H)


def touches(mask_other, passable):
    o = np.zeros_like(mask_other)
    o[:, :-1] |= mask_other[:, 1:]; o[:, 1:] |= mask_other[:, :-1]; o[:-1, :] |= mask_other[1:, :]; o[1:, :] |= mask_other[:-1, :]
    return o & passable


def bfs_dist(H, W, allow, sources=None, src_mask=None):
    d = np.full((H, W), -1, dtype=np.int32)
    q = deque()
    ys, xs = np.nonzero(src_mask)
    for y, x in zip(ys.tolist(), xs.tolist()):
        d[y, x] = 0; q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in N4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and allow[ny, nx] and d[ny, nx] < 0:
                d[ny, nx] = d[y, x] + 1; q.append((nx, ny))
    return d


def fill_nearest(zone, T):
    H, W = zone.shape
    q = deque()
    ys, xs = np.nonzero(zone > 0)
    for y, x in zip(ys.tolist(), xs.tolist()):
        q.append((x, y))
    while q:
        x, y = q.popleft()
        for dx, dy in N4:
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H and zone[ny, nx] == 0 and T[ny, nx] != 0:
                zone[ny, nx] = Z_MON1 if zone[y, x] in (Z_MON2, Z_BOSS) else zone[y, x]; q.append((nx, ny))


def fix_parts(part):
    """두 조각이 각각 한 덩어리가 되게: 떨어진 작은 조각은 다른 쪽에 붙임"""
    for lab in (1, 2):
        ys, xs = np.nonzero(part == lab)
        if not len(xs):
            continue
        seen = np.zeros(part.shape, dtype=bool); comps = []
        for y0, x0 in zip(ys.tolist(), xs.tolist()):
            if seen[y0, x0]:
                continue
            comp, q = [], deque([(x0, y0)]); seen[y0, x0] = True
            while q:
                x, y = q.popleft(); comp.append((x, y))
                for dx, dy in N4:
                    nx, ny = x + dx, y + dy
                    if 0 <= nx < part.shape[1] and 0 <= ny < part.shape[0] and part[ny, nx] == lab and not seen[ny, nx]:
                        seen[ny, nx] = True; q.append((nx, ny))
            comps.append(comp)
        comps.sort(key=len, reverse=True)
        for comp in comps[1:]:
            for x, y in comp:
                part[y, x] = 3 - lab


def adjacency(own):
    pairs = set()
    for a, b in ((own[:, :-1], own[:, 1:]), (own[:-1, :], own[1:, :])):
        mk = (a != b) & (a != 0) & (b != 0)
        pairs |= set(zip(a[mk].tolist(), b[mk].tolist()))
    adj = {}
    for p, q in pairs:
        adj.setdefault(p, set()).add(q); adj.setdefault(q, set()).add(p)
    return adj


def open3(passable):
    o = passable.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            o &= np.roll(np.roll(passable, dy, 0), dx, 1)
    return o


def altar_spot(R, t, xs, ys, mx, my):
    """비석 자리: 가운데에서 가까운 칸 중 5×5가 모두 이 영토인 곳"""
    order = np.argsort((xs - mx) ** 2 + (ys - my) ** 2)
    H, W = R.shape
    for k in order[:4000]:
        x, y = int(xs[k]), int(ys[k])
        if 2 <= x < W - 2 and 2 <= y < H - 2 and (R[y - 2:y + 3, x - 2:x + 3] == t).all():
            return x, y
    return int(xs[order[0]]), int(ys[order[0]])


def preview(T, zone, R, out, spawns, bosses, W, H):
    col = np.zeros((H, W, 3), dtype=np.uint8)
    col[:] = (24, 22, 34)
    col[zone == Z_NEUTRAL] = (232, 228, 214)
    col[zone == Z_NATION] = (126, 196, 120)
    col[zone == Z_MON1] = (214, 140, 120)
    col[zone == Z_MON2] = (186, 86, 74)
    col[zone == Z_BOSS] = (120, 30, 36)
    col[T == 4] = (70, 120, 200)
    mt = T == 5
    col[mt] = (col[mt] * 0.55).astype(np.uint8)
    # 나라 영토 경계
    b = np.zeros((H, W), dtype=bool)
    b[:, :-1] |= (R[:, :-1] != R[:, 1:]) & (R[:, :-1] > 0) & (R[:, 1:] > 0)
    b[:-1, :] |= (R[:-1, :] != R[1:, :]) & (R[:-1, :] > 0) & (R[1:, :] > 0)
    col[b] = (60, 110, 60)
    im = Image.fromarray(col).resize((W * 2, H * 2), Image.NEAREST)
    g = ImageDraw.Draw(im)
    for e in out:
        x, y = e['altar'][0] * 2, e['altar'][1] * 2
        if e['capitalCandidate']:
            g.ellipse((x - 6, y - 6, x + 6, y + 6), fill=(255, 210, 60), outline=(40, 30, 10), width=2)
        else:
            g.rectangle((x - 2, y - 2, x + 2, y + 2), fill=(40, 70, 40))
    for sx, sy in spawns:
        g.ellipse((sx * 2 - 7, sy * 2 - 7, sx * 2 + 7, sy * 2 + 7), fill=(60, 140, 255), outline=(255, 255, 255), width=2)
    for B in bosses:
        g.text((B['x'] * 2 - 10, B['y'] * 2 - 6), 'BOSS', fill=(255, 255, 255))
    im.save(PREVIEW)
    print('미리보기:', PREVIEW)


if __name__ == '__main__':
    main()
