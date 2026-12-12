/* MP 2026 — 세계 지도 걷기 프로토타입 (혼자 걷기 + 가짜 참가자들)
 * 지도 데이터: world.json (tools/mapgen/gen_map.py 로 생성)
 */
(() => {
  'use strict';

  const TILE = 32;
  const CHUNK = 16;
  const CPX = TILE * CHUNK;
  const T = { VOID: 0, GRASS: 1, FOREST: 2, SAND: 3, WATER: 4, MOUNTAIN: 5, HOLY: 6, WALL: 7 };
  const WALK = 5 * TILE;          // 초당 5칸
  const TYPES = ['기하', '대수', '확통', '미적분', '수열', '논리'];
  const TYPE_FILL = { 기하: '#5b7fd6', 대수: '#e86a5c', 확통: '#3fa37a', 미적분: '#b06fd8', 수열: '#e2a33b', 논리: '#4bb3c4' };
  const TYPE_TAG = { 기하: '#3d5fb8', 대수: '#c94a3c', 확통: '#277a58', 미적분: '#8a4fc0', 수열: '#9a5f10', 논리: '#1f7f8f' };
  const TYPE_RGB = {};
  for (const k of TYPES) TYPE_RGB[k] = hexRgb(TYPE_FILL[k]);
  const RING = { inner: '중심부', middle: '중부', frontier: '변방' };
  const HAIRS = ['#4a3428', '#2b2340', '#f2c14e', '#c45a7a', '#e8e2d6', '#2f4f8f'];
  const OUTFITS = ['#5b7fd6', '#e86a5c', '#3fa37a', '#b06fd8', '#e2a33b', '#4bb3c4'];
  const SKINS = ['#ffe1cc', '#f6d2b8', '#eec3a3'];

  // 날짜 미리보기: 주소 끝 #day1 ~ #day15 (기본 1일차). [ ] 키로도 바꿀 수 있다.
  // 날짜: 온라인이면 서버의 게임 시계(setClock), 미리보기면 주소 끝 #day1~#day15
  let DAY = (() => { const m = /^#day(\d{1,2})$/.exec(location.hash); return Math.max(1, Math.min(15, m ? +m[1] : 1)); })();
  let CLOCK_MANUAL = false, ROOM_NIGHT = false, MY_ADMIN = false; let SLOT = 'lunch', DOOM_DAY = 5, LAST_DAY = 15;
  let DOOM = DAY >= 5;                                     // 멸망 선포 뒤
  const phaseOf = (d) => d <= 2 ? '건국기' : d <= 4 ? '확장기' : d <= 14 ? '멸망기' : '최종 결전';
  let PHASE = phaseOf(DAY);
  addEventListener('hashchange', () => location.reload());
  let gone = new Uint8Array(1);                            // 무너진 영토

  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, terrain = null, terr = null, terrs = [], home = null;
  let zone = null, ZINFO = null; // 지도 세 영역: 1 중립 · 2 나라 · 3~5 몬스터
  const zoneAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : zone ? zone[y * W + x] : 2;
  const zoneMe = () => (player.scene !== 'ground' ? 1 : zoneAt(player.x / TILE | 0, player.y / TILE | 0));
  let solid = null;      // 건물·제단 등 막힌 칸
  let sprites = [];      // 깊이 정렬해서 그리는 큰 물체
  let VILLAGE = [], RUINS = [], TOWNB = []; // 중립 마을 건물 문 { k: 광장, kind, d0·d1 = 문 칸 x, yb = 문 줄, fx·fy = 문 앞 } · 몬스터 지역 폐가 자리 · TOWNB = 마을 건물 (그리기)
  const nodes = [];      // 금광 (온라인 자원 지점)
  let ulleung = null;    // 울릉도 (신들의 섬, 중립) — 본토에서 걸어갈 수 없음
  let names = [];

  // ------------------------------------------------------------ 유틸
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function shade(h, a) { const [r, g, b] = hexRgb(h); const f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 + a)))); return `rgb(${f(r)},${f(g)},${f(b)})`; }
  function hash(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function b64bytes(s) { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  const GCLEAR = new Set(); // 관리자가 '나무·산 없애기'로 비운 칸: 산은 풀밭이 되고 나무는 안 생김
  const tileAt = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return T.VOID; const i = y * W + x, t = terrain[i]; return t === T.MOUNTAIN && GCLEAR.has(i) ? T.GRASS : t; };
  const terrAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? -1 : (terr[y * W + x] === 65535 ? -1 : terr[y * W + x]);
  function blocked(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return true;
    const t = tileAt(x, y), o = terr[y * W + x];
    if (o !== 65535 && o > 0 && gone[o]) return true;
    if (t === T.WATER && TILES[y * W + x] && TILES[y * W + x].k === 'bridge') return false; // 다리 위는 걸을 수 있음
    if (t === T.VOID || t === T.HOLY || t === T.WATER || t === T.MOUNTAIN || t === T.WALL || solid[y * W + x] === 1 || treeAt(x, y) !== null) return true;
    if (GWALL.has(y * W + x)) return true; // 관리자가 칠한 장벽
    if (GFLOOR.size && isWater(GFLOOR.get(y * W + x))) return true; // 관리자가 깐 물 타일
    { const pr = GPROPS.get(y * W + x); if (pr && pr.b) return true; } // 관리자가 놓은 막힘 소품
    const e = TILES[y * W + x]; if (e && ((e.k === 'wall' && e.n !== MY_NID) || e.k === 'water')) return true; // 남의 방벽 · 수로
    return STORE_AT.has(y * W + x);
  }
  // ---- 영지: 설치물(바닥·방벽), 우리 덫, 저장소 자리
  let TILES = {};                 // 칸 번호 -> { k: 'floor'|'wall', n: 나라 }
  let BATTLES = [];               // 선포된 전투 (모두에게 보임): { id, target, att, def, f: [[x,y]×3] }
  function applyMines(mines) { for (const n of nodes) { const o = mines && mines[n.id]; n.tx = o ? o[0] : n.dx; n.ty = o ? o[1] : n.dy; if (o) clearTrees(o[0], o[1], 1); } }
  let MY_TRAPS = new Set();       // 우리 나라 덫 (다른 나라엔 안 보임)
  let STORE_AT = new Map();       // 칸 번호 -> 나라 (수도 저장소)
  const FACE_D = [[0, 1], [0, -1], [-1, 0], [1, 0]];
  // 바닥 색 (돌 무늬에 색을 입힌 6가지)
  const FLOOR_COLORS = [['돌', null], ['나무', '#c98a4a'], ['벽돌', '#d4553f'], ['모래', '#f0d48a'], ['파랑', '#5b9cf0'], ['보라', '#b07ae6']];
  const floorCache = [];
  function floorArt(c) {
    if (floorCache[c]) return floorCache[c];
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    g.drawImage(ART.x_stonefloor, 0, 0, 32, 32);
    const col = (FLOOR_COLORS[c] || FLOOR_COLORS[0])[1];
    if (col) { g.globalCompositeOperation = 'color'; g.fillStyle = col; g.fillRect(0, 0, 32, 32); g.globalCompositeOperation = 'soft-light'; g.fillStyle = col; g.fillRect(0, 0, 32, 32); g.globalCompositeOperation = 'destination-in'; g.drawImage(ART.x_stonefloor, 0, 0, 32, 32); g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, 0, 32, 32); }
    return (floorCache[c] = cv);
  }
  // 나무: 바닥에 굽지 않고 따로 그려서(깊이 정렬) 뒤로 지나갈 수 있게, 줄기 칸은 못 지나가게.
  let noTree = new Uint8Array(1);
  // ------------------------------------------------------------ 단차 (시험 구역): 산 둘레가 고원(1·2단), 남쪽으로 떨어지는 곳에 돌 절벽, 군데군데 계단
  // 높이·절벽·계단·돌층계·나무 자리는 MPRules.makeTerrace (서버와 같음). 원래 지형으로만 계산
  const PILOT = MPRules.TERRACE_BOX, FH = 2; let TER = null;
  const ter = () => TER || (TER = MPRules.makeTerrace((x, y) => (x < 0 || y < 0 || x >= W || y >= H ? T.VOID : terrain[y * W + x]), terrs.filter((t) => t && t.altar).map((t) => t.altar), ZINFO && ZINFO.roads));
  const hgt = (x, y) => ter().hgt(x, y), wallRow = (x, y) => ter().wallRow(x, y), isStair = (x, y) => ter().isStair(x, y), rampAt = (x, y) => ter().ramp(x, y);
  const heightBlocked = (cx, cy, nx, ny) => ter().blocked(cx, cy, nx, ny);
  function treeAt(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H || noTree[y * W + x] || GCLEAR.has(y * W + x) || !ter().treeOK(x, y)) return null; // 절벽·바로 위·2단 돌바닥·층계 둘레엔 나무 없음
    const t = tileAt(x, y);
    if (t !== T.FOREST && t !== T.GRASS) return null;
    if (ART.w_wsh && (!isLand(x - 1, y) || !isLand(x + 1, y) || !isLand(x, y - 1) || !isLand(x, y + 1) || !isLand(x - 1, y + 1) || !isLand(x + 1, y + 1))) return null; // 물가 바로 옆엔 나무 없음 (물 위에 선 것처럼 보임)
    const o = terr[y * W + x]; if (o !== 65535 && o > 0 && gone[o]) return null;
    const h = hash(x, y, 7);
    if (t === T.FOREST) {
      if (h < 0.07 && (x + y) % 3 === 0) return h < 0.035 ? 'treeA' : 'treeB';
      if (h < 0.26 && (x + 2 * y) % 2 === 0) return h < 0.17 ? 'midA' : 'midB';
      return null;
    }
    return h < 0.004 ? 'midA' : null;
  }
  function clearTrees(cx, cy, r) { for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x >= 0 && y >= 0 && x < W && y < H) noTree[y * W + x] = 1; }
  const DROWN = { t: 0, sent: -1e9, msg: '' };
  let LAKE = null; function isLake(x, y) { if (x < 0 || y < 0 || x >= W || y >= H) return false; if (!LAKE) { // 맵 밖 바다에서 물길로 이어진 물 = 바다, 나머지 물 = 호수
      const sea = new Uint8Array(W * H), q = []; for (let i = 0; i < W * H; i++) { const ix = i % W, iy = (i / W) | 0; if (terrain[i] === T.VOID || ((ix === 0 || iy === 0 || ix === W - 1 || iy === H - 1) && terrain[i] === T.WATER)) { sea[i] = 1; q.push(i); } }
      while (q.length) { const i = q.pop(), ix = i % W, iy = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = ix + dx, b = iy + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue; const j = b * W + a; if (!sea[j] && (terrain[j] === T.WATER || terrain[j] === T.VOID)) { sea[j] = 1; q.push(j); } } }
      LAKE = sea; } const i = y * W + x; return terrain[i] === T.WATER && !LAKE[i]; }
  function swimmable(x, y) { if (x >= 0 && y >= 0 && x < W && y < H && frozenAt(y * W + x)) return true; if (x < 0 || y < 0 || x >= W || y >= H || !ART.w_wsh) return false; const t = tileAt(x, y), e = TILES[y * W + x]; return (t === T.VOID || (t === T.WATER && !isLake(x, y) && !narrowWater(x, y))) && !(e && e.k === 'water') && !GWALL.has(y * W + x); } // 바다만 들어갈 수 있음 (호수·강은 다리로)
  const narrowC = new Map(); function narrowWater(x, y) { const k = y * W + x; let v = narrowC.get(k); if (v != null) return v; const landIn = (dx, dy) => { for (let i = 1; i <= 4; i++) if (isLand(x + dx * i, y + dy * i)) return true; return false; };
    v = (landIn(1, 0) && landIn(-1, 0)) || (landIn(0, 1) && landIn(0, -1)); narrowC.set(k, v); return v; } // 양쪽에 땅이 가까운 좁은 물 = 강 // 물에 들어갈 수 있음 (깊으면 잠김)
  function depthAtPx(px, py) { const fx = px / TILE - 0.5, fy = py / TILE - 0.5, x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, dd = (a, b) => (TILES[b * W + a] && TILES[b * W + a].k === 'bridge' ? 0 : waterDepth(a, b));
    return dd(x, y) * (1 - u) * (1 - v) + dd(x + 1, y) * u * (1 - v) + dd(x, y + 1) * (1 - u) * v + dd(x + 1, y + 1) * u * v; }
  const sinkOf = (o) => (player.scene === 'ground' && ART.w_wsh && !isLand(Math.floor(o.x / TILE), Math.floor(o.y / TILE)) && !frozenAt(Math.floor(o.y / TILE) * W + Math.floor(o.x / TILE)) ? Math.pow(Math.max(0, Math.min(1, (depthAtPx(o.x, o.y) - 0.75) / 3.75)), 2.4) : 0);
  function sinkSmooth(o) { const g = sinkOf(o), nw = performance.now(), dt = Math.min(0.1, (nw - (o._skT || nw)) / 1000); o._skT = nw; const c = o._sk || 0; o._sk = g > c ? Math.min(g, c + dt * 0.35) : Math.max(g, c - dt * 1.2); return o._sk; } // 천천히 잠기고 나올 땐 빨리 // 모래 위에선 안 잠김, 첫 물칸은 발만 // 0 = 안 잠김, 1 = 머리만
  function speedAt(x, y) { const sw = performance.now() < BUFF.swift ? BUFF.swiftMul || MPRules.POTIONS.p_swift.mul : 1; if (performance.now() < BUFF.speed) return 1.6 * sw * speedAt0(x, y); return sw * speedAt0(x, y); } // 순풍·신속 물약: 빨라짐
  function speedAt0(x, y) { if (frozenAt(y * W + x)) return 1; if (swimmable(x, y) && !(TILES[y * W + x] && TILES[y * W + x].k === 'bridge')) return 0.55; const e = TILES[y * W + x]; if (e && (e.k === 'floor' || e.under) && e.n === MY_NID) return MPRules.NUM.floorSpeed; const t = tileAt(x, y); return t === T.FOREST ? 0.7 : t === T.SAND ? 0.85 : 1; }

  const money = (n) => `<span class="money"><span class="coinIco"></span><b>${(+n || 0).toLocaleString()}</b></span>`; // 돈 표시는 어디서나 이것 하나: 코인 그림 + 숫자
  const terrName = (t) => MPRules.terrName(t); // 영토 이름 (rules.js 와 같은 규칙)

  // ------------------------------------------------------------ 불러오기
  async function loadWorld() {
    for (const u of ['world.json', '../maps/world.json']) {
      try { const r = await fetch(u); if (r.ok) return await r.json(); } catch (e) { /* 다음 경로 */ }
    }
    throw new Error('world.json 을 찾지 못했어요. maps/world.json 이 있는지 확인해 주세요.');
  }

  function setupWorld(data) {
    W = data.width; H = data.height;
    terrain = b64bytes(data.terrain_b64);
    terr = new Uint16Array(b64bytes(data.territory_u16le_b64).buffer);
    terrs = [null]; TER = null;
    zone = data.zone_u8_b64 ? b64bytes(data.zone_u8_b64) : null; ZINFO = data.zoneInfo || null;
    gone = new Uint8Array(data.territories.reduce((m, t) => Math.max(m, t.id), 0) + 2);
    const NM = MPRules.nameAll(data.territories);
    for (const t of data.territories) { terrs[t.id] = t; t.name = NM[t.id]; }
    solid = new Uint8Array(W * H);
    noTree = new Uint8Array(W * H);
    for (const t of data.territories) if (t.portal) t.portal = MPRules.portalSpot(Object.assign({}, t, { portal: null }), tileAt); // 포털 기본 자리: 비석 옆
    for (const t of data.territories) { clearTrees(t.altar[0], t.altar[1], 3); if (t.portal) clearTrees(t.portal[0], t.portal[1], 3); }
    ulleung = data.ulleung;
    // 프로토타입: 지도 가운데에서 가장 가까운 수도 후보를 '우리 수도'로 삼는다
    const caps = terrs.filter((t) => t && t.capitalCandidate && !gone[t.id]);
    home = caps.sort((a, b) => Math.hypot(a.center[0] - W / 2, a.center[1] - H / 2) - Math.hypot(b.center[0] - W / 2, b.center[1] - H / 2))[0];
    buildSprites();
  }

  // ------------------------------------------------------------ 큰 물체 (건물, 시계탑, 제단, 깃발)
  function block(x0, y0, w, h) { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (x >= 0 && y >= 0 && x < W && y < H) solid[y * W + x] = 1; }

  function buildSprites() {
    const P = (tx) => tx * TILE;
    sprites = [];
    if (ulleung) {
      const [ux, uy] = ulleung.center;
      sprites.push({ x: P(ux) + 16, y: P(uy) + 16, draw: (g, x, y) => { drawTower(g, x, y); sign(g, x, y - 330, '울릉도 · 신들의 섬'); } });
    }
    for (const t of terrs) {
      if (!t || gone[t.id]) continue;
      const [ax, ay] = t.altar;
      block(ax, ay, 1, 1);
      sprites.push({ x: P(ax) + 16, y: P(ay) + 28, draw: (g, x, y) => drawAltar(g, x, y, t) });
      // 깃발은 없앰 (영토마다 의미가 없어서). 하늘 포털은 나라마다 옮길 수 있어서 drawGround 에서 그때그때 그림
      // 금광 (온라인 자원 지점): 영토마다 1곳, 하루 1번 캘 수 있음
      // 위치는 서버와 같은 규칙(MPRules.mineSpot), 옮긴 금광은 MINES 로 바뀜 → 그림은 drawGround 에서
      const ms = MPRules.mineSpot(t, tileAt, terrAt);
      if (ms) { clearTrees(ms[0], ms[1], 1); nodes.push({ id: t.id, t, tx: ms[0], ty: ms[1], dx: ms[0], dy: ms[1], get x() { return this.tx * TILE + 16; }, get y() { return this.ty * TILE + 24; } }); }
    }
    placeBuildings();
    if (PAL_PENDING) { const l = PAL_PENDING; PAL_PENDING = null; applyPalaces(l); }
  }
  // 건물 그림 (닌자 어드벤처 CC0, assets/na/bld): 중립 광장 = 꾸미기 가게 + 집 두 채, 몬스터 지역 = 이끼 낀 폐가
  // 안 부서지는 장식. 아래 두 줄만 막고(지붕 뒤로는 지나감), 서버는 벽 충돌을 따로 안 봄
  // 중립 광장 꾸미기 (좀비고 맵에서 배운 원칙: 구역은 1칸 테두리로 감싸고 · 가운데는 비우고 장식은 가장자리 · 좌우 대칭 · 빛 웅덩이로 길 안내)
  // 바닥: 돌길(cobble) 17×7칸 + 둘레 1칸 벽돌 연석(아래·좌·우 가운데는 3칸 입구) · 네 귀퉁이 + 가게 양옆 등불 · 아래 줄 화분 · 둘레 나무 비움. 모두 지나갈 수 있는 장식
  const PAVE = new Map(); // 칸 번호 → 바닥 그림 (관리자가 깐 타일이 있으면 그게 먼저)
  const ROAD = new Set(); // 광장끼리 잇는 흙길 칸 (MPRules.roadCells · 가장자리는 drawRoad 가 들쭉날쭉하게)
  function drawRoad(g, x, y, px, py) { // 4px 칸 8×8 로 나눠 길 아닌 쪽은 1~3칸 들여 깎기 + 바깥 모서리 둥글게 + 깎인 경계에 어두운 선
    const R = (a, b) => ROAD.has(b * W + a) || PAVE.has(b * W + a), C = 4, N = TILE / C;
    const n = R(x, y - 1), s = R(x, y + 1), w = R(x - 1, y), e = R(x + 1, y);
    const d = (on, a, b, k) => (on ? 0 : 1 + Math.round(2 * hash(a, b, k)));
    const dN = (c) => d(n, x * 4 + (c >> 1), y, 61), dS = (c) => d(s, x * 4 + (c >> 1), y, 62), dW = (r) => d(w, x, y * 4 + (r >> 1), 63), dE = (r) => d(e, x, y * 4 + (r >> 1), 64);
    const cut = (cx, cy) => { const a = !n && !w && cx + cy < dN(cx) + dW(cy) + 2, b = !n && !e && (N - 1 - cx) + cy < dN(cx) + dE(cy) + 2, c = !s && !w && cx + (N - 1 - cy) < dS(cx) + dW(cy) + 2, f = !s && !e && (N - 1 - cx) + (N - 1 - cy) < dS(cx) + dE(cy) + 2; return a || b || c || f; };
    const on = (cx, cy) => cx >= 0 && cy >= 0 && cx < N && cy < N && cy >= dN(cx) && cy < N - dS(cx) && cx >= dW(cy) && cx < N - dE(cy) && !cut(cx, cy);
    g.save(); g.beginPath(); for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) if (on(cx, cy)) g.rect(px + cx * C, py + cy * C, C, C); g.clip();
    drawPat(g, 'path', px, py, x * TILE, y * TILE, TILE); g.restore();
    g.fillStyle = 'rgba(92,62,32,0.35)';
    for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) { if (!on(cx, cy)) continue; const X = px + cx * C, Y = py + cy * C;
      if (cy > 0 && !on(cx, cy - 1)) g.fillRect(X, Y, C, 2); if (cy < N - 1 && !on(cx, cy + 1)) g.fillRect(X, Y + C - 2, C, 2);
      if (cx > 0 && !on(cx - 1, cy)) g.fillRect(X, Y, 2, C); if (cx < N - 1 && !on(cx + 1, cy)) g.fillRect(X + C - 2, Y, 2, C); }
    for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) { if (!on(cx, cy) || hash(x * 8 + cx, y * 8 + cy, 65) > 0.3) continue; const up = cy > 0 ? !on(cx, cy - 1) : !n, lf = cx > 0 ? !on(cx - 1, cy) : !w, rt = cx < N - 1 ? !on(cx + 1, cy) : !e; if (!up && !lf && !rt) continue; // 길 가장자리 풀 술 (잔디가 흙 위로 덮임)
      const X = px + cx * C + (rt && !lf ? 2 : 0), Y = py + cy * C; g.fillStyle = '#3f7a3a'; g.fillRect(X, Y - 2, 2, 6); g.fillRect(X + 2, Y, 2, 4); g.fillStyle = '#6cae52'; g.fillRect(X, Y - 2, 2, 2); g.fillRect(X + 2, Y, 2, 2); }
  }
  function plazaSquare(sx, sy, groundOk) {
    const x0 = sx - 8, x1 = sx + 8, y0 = sy - 2, y1 = sy + 4;
    for (let y = sy - 7; y <= y1 + 4; y++) for (let x = x0 - 3; x <= x1 + 3; x++) if (x >= 0 && y >= 0 && x < W && y < H) noTree[y * W + x] = 1; // 큰 나무 윗부분이 광장을 덮지 않게 아래로 넉넉히
    const ok = (x, y) => x > 0 && y > 0 && x < W - 1 && y < H - 1 && groundOk(x, y) && zoneAt(x, y) === 1;
    const gate = (x, y) => (y === y1 + 1 && Math.abs(x - sx) <= 1) || ((x === x0 - 1 || x === x1 + 1) && Math.abs(y - (y0 + 3)) <= 1);
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (!ok(x, y)) continue; const edge = x < x0 || x > x1 || y > y1 || y < y0;
      if (y < y0) continue; // 위쪽은 건물 앞이라 테두리 없음
      PAVE.set(y * W + x, edge && !gate(x, y) ? 'base:20' : 'base:19');
    }
    const lamp = (x, y) => { if (!ok(x, y)) return; sprites.push({ x: x * TILE + 16, y: y * TILE + 26, draw: (g, X, Y) => { lantern(g, X, Y); addLight(g, X, Y - 34, 'd_lantern'); } }); };
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [sx - 2, y0], [sx + 2, y0]]) lamp(x, y);
    const pot = (x, y) => { if (!ok(x, y)) return; sprites.push({ x: x * TILE + 16, y: y * TILE + 28, draw: (g, X, Y) => { g.fillStyle = 'rgba(0,0,0,0.16)'; ell(g, X, Y, 12, 4); spr(g, 'bush', X, Y); } }); };
    for (const dx of [-5, 5]) { pot(sx + dx, y1); pot(sx + dx, y0); }
  }
  // 선생님이 직접 그린 건물 그림 (assets/na/bld/<k>_out.png · 자르기 = tools/sprites/nbld/cut_user_bld.py · 정보 = nbld_art.js out)
  // 바닥 칸 w×h (왼쪽 위 x0, 맨 아래 줄 yb) · 그림 왼쪽 위 = 바닥 칸 왼쪽 위 + (dx, dy) · sc배로 크게
  function drawUserBld(g, k, x0, yb) { const M = (window.NBLD_ART || {}).out && window.NBLD_ART.out[k], im = ART['x_b_' + k + '_out']; if (!M || !im) return;
    const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im, x0 * TILE + M.dx, (yb - M.h + 1) * TILE + M.dy, im.width * M.sc, im.height * M.sc); g.imageSmoothingEnabled = pv; }
  function placeBuildings() {
    VILLAGE = [];
    if (!zone) return;
    const groundOk = (x, y) => { const t = tileAt(x, y); return t !== T.VOID && t !== T.WATER && t !== T.MOUNTAIN && t !== T.HOLY && t !== T.WALL && !solid[y * W + x]; };
    const fits = (x0, yb, w, rows, zs) => { for (let y = yb - rows + 1; y <= yb; y++) for (let x = x0; x < x0 + w; x++) if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || !groundOk(x, y) || !zs.includes(zoneAt(x, y)) || hgt(x, y) || wallRow(x, y)) return false; return true; }; // 돌 고원 위·절벽엔 안 놓음
    const put = (key, x0, yb, w, onDraw) => { const im = ART['x_b_' + key], rows = im ? Math.ceil(im.height * 2 / TILE) : 3;
      block(x0, yb - 1, w, 2); for (let y = yb - rows; y <= yb + 1; y++) for (let x = x0 - 1; x <= x0 + w; x++) clearTrees(x, y, 0);
      sprites.push({ x: (x0 + w / 2) * TILE, y: (yb + 1) * TILE, draw: (g, x, y) => { pix(g, 'b_' + key, x, y, 2); if (onDraw) onDraw(g, x, y, rows * TILE); } }); };
    PAVE.clear();
    for (const [k, [sx, sy]] of ((ZINFO && ZINFO.spawns) || []).entries()) {
      clearTrees(sx, sy, 4); // 광장
      plazaSquare(sx, sy, groundOk);
    }
    TOWNB = []; if (ZINFO && ZINFO.spawns) { // 12/10 중립 마을: 광장마다 꾸미기 가게·대장간·물약제작소·훈련소·건축 상점 = 선생님 그림 (자리 = rules.js townLayout · 서버와 같음)
      const rawT = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? T.VOID : terrain[y * W + x]);
      const L = MPRules.townAll(ZINFO.spawns, MPRules.townFns(rawT, zoneAt, ter(), new Set(MPRules.roadCells(ZINFO.roads, W).road), W, H));
      L.forEach((list, i) => { for (const b of list) { const D = b.k === 'shop' ? MPRules.TOWN_SHOP : MPRules.NBLD[b.k], yb = b.y + b.h - 1;
        block(b.x, b.y, b.w, b.h);
        for (let y = b.y - D.top; y <= yb + 3; y++) for (let x = b.x - 1; x <= b.x + b.w; x++) if (x >= 0 && y >= 0 && x < W && y < H) noTree[y * W + x] = 1; // 지붕 그림·둘레·문 앞엔 나무 없음 (서버 TOWN_CLEAR와 같음)
        for (let y = yb + 1; y <= yb + 2; y++) for (let x = b.x + b.door[0] - 1; x <= b.x + b.door[1] + 1; x++) if (groundOk(x, y) && !PAVE.has(y * W + x)) PAVE.set(y * W + x, 'base:19'); // 문 앞 돌바닥
        const v = Object.assign({ i, yb, kind: b.k, d0: b.x + b.door[0], d1: b.x + b.door[1] }, b); TOWNB.push(v); VILLAGE.push({ k: i, kind: b.k, d0: v.d0, d1: v.d1, yb, fx: b.dx, fy: b.dy, door: [v.d0, yb] }); } }); }
    ROAD.clear(); { const rc = MPRules.roadCells(ZINFO && ZINFO.roads, W); // 흙길: 둘레 나무 비우고(서버도 같음), 걸을 수 있는 칸만 길
      for (const i of rc.clear) if (i >= 0 && i < W * H) noTree[i] = 1;
      for (const i of rc.road) if (i >= 0 && i < W * H && !PAVE.has(i) && groundOk(i % W, Math.floor(i / W))) ROAD.add(i); }
    { // 흙길 등불: 9걸음마다 길 바로 옆(좌우 번갈아) · 광장 근처 제외 → 밤에 빛 웅덩이로 길 안내
      const sp = (ZINFO && ZINFO.spawns) || []; let side = 1;
      for (const r of (ZINFO && ZINFO.roads) || []) for (let k = 9; k + 9 < r.length / 2; k += 9) { const ax = r[2 * (k - 1)], ay = r[2 * (k - 1) + 1], bx = r[2 * (k + 1)], by = r[2 * (k + 1) + 1], px0 = r[2 * k], py0 = r[2 * k + 1];
        if (sp.some(([sx, sy]) => Math.abs(sx - px0) < 13 && Math.abs(sy + 2 - py0) < 9)) continue;
        side = -side; const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1; let lx = Math.round(px0 - (dy / L) * 2 * side), ly = Math.round(py0 + (dx / L) * 2 * side);
        if (ROAD.has(ly * W + lx)) { lx = Math.round(px0 + (dy / L) * 2 * side); ly = Math.round(py0 - (dx / L) * 2 * side); }
        if (ROAD.has(ly * W + lx) || !groundOk(lx, ly) || zoneAt(lx, ly) !== 1) continue; noTree[ly * W + lx] = 1;
        sprites.push({ x: lx * TILE + 16, y: ly * TILE + 26, draw: (g, X, Y) => { lantern(g, X, Y); addLight(g, X, Y - 34, 'd_lantern'); } }); } }
    const r = rng(20261209), kinds = ['ruin_a', 'ruin_b', 'ruin_c'], placed = [], boss = (ZINFO && ZINFO.bosses) || [];
    for (let k = 0; k < 6000 && placed.length < 36; k++) {
      const x0 = 4 + ((r() * (W - 12)) | 0), yb = 8 + ((r() * (H - 12)) | 0), key = kinds[(r() * 3) | 0];
      if (!fits(x0, yb, 4, 3, [3, 4])) continue;
      if (placed.some(([px, py]) => Math.hypot(px - x0, py - yb) < 18) || boss.some((b) => Math.hypot(b.x - x0, b.y - yb) < 10)) continue;
      placed.push([x0, yb]); put(key, x0, yb, 4);
    }
    RUINS = placed;
    // 돌 고원 2단: 가장자리 안쪽 한 바퀴에 돌기둥 (6칸 간격 · 몇 개는 부러짐). 기둥 칸만 막힘
    const d2 = (x, y) => { for (let r = 1; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && hgt(x + dx, y + dy) < 2) return r; return 9; }, pil = [];
    for (let y = PILOT.y0; y < PILOT.y1; y++) for (let x = PILOT.x0; x < PILOT.x1; x++) {
      if (hgt(x, y) < 2 || (x + y) % 5 || d2(x, y) !== 2 || pil.some(([a, b]) => Math.abs(a - x) + Math.abs(b - y) < 5)) continue;
      let near = false; for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 2; dx++) if (rampAt(x + dx, y + dy) || isStair(x + dx, y + dy)) near = true; if (near) continue; // 층계·계단 앞은 비움
      pil.push([x, y]); block(x, y, 1, 1); const broken = hash(x, y, 93) < 0.35; sprites.push({ x: x * TILE + 16, y: y * TILE + 28, draw: (g, sx, sy) => drawPillar(g, sx, sy, broken, x, y) });
    }
    placeBossLairs();
  }
  // 보스 자리 = 마물 제단: 반지름 5.5칸 원형 돌 무대 + 보라 룬 고리 + 대각선 검은 돌기둥 4개 (기둥 칸만 막힘). 바닥은 renderChunk 의 bossFloor
  let LAIRS = []; // { x, y, r } 보스 제단(r 5.5) + 보스 없는 몬스터 숲 가운데 둥지(r 3.3)
  function placeBossLairs() { LAIRS = ((ZINFO && ZINFO.bosses) || []).map((b) => ({ x: b.x, y: b.y, r: 5.5 }));
    for (const bl of (ZINFO && ZINFO.blobs) || []) { if (bl.kind !== 'monster' || LAIRS.some((l) => Math.hypot(l.x - bl.center[0], l.y - bl.center[1]) < 40)) continue; // 보스 없는 몬스터 숲: 가운데 가까운 빈 땅 7×7
      let best = null; for (let r = 0; r <= 14 && !best; r++) for (let dy = -r; dy <= r && !best; dy++) for (let dx = -r; dx <= r; dx++) { if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; const cx = Math.round(bl.center[0]) + dx, cy = Math.round(bl.center[1]) + dy; let ok = true;
        for (let yy = -3; yy <= 3 && ok; yy++) for (let xx = -3; xx <= 3; xx++) if (!groundOkG(cx + xx, cy + yy) || zoneAt(cx + xx, cy + yy) < 3) { ok = false; break; } if (ok) { best = [cx, cy]; break; } }
      if (best) { LAIRS.push({ x: best[0], y: best[1], r: 3.3 }); clearTrees(best[0], best[1], 4); block(best[0], best[1], 1, 1); sprites.push({ x: best[0] * TILE + 16, y: best[1] * TILE + 28, draw: (g, sx, sy) => drawObelisk(g, sx, sy) }); } }
    for (const b of (ZINFO && ZINFO.bosses) || []) { clearTrees(b.x, b.y, 7);
    for (const [dx, dy] of [[-4, -3], [4, -3], [-4, 3], [4, 3]]) { const x = b.x + dx, y = b.y + dy; if (blocked(x, y)) continue; block(x, y, 1, 1); sprites.push({ x: x * TILE + 16, y: y * TILE + 28, draw: (g, sx, sy) => drawObelisk(g, sx, sy) }); } } }
  const groundOkG = (x, y) => { if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false; const t = tileAt(x, y); return (t === T.GRASS || t === T.FOREST || t === T.SAND) && !solid[y * W + x] && !hgt(x, y) && !wallRow(x, y); };
  function drawObelisk(g, x, y) {
    const R = (c, a, b, w, h) => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); }, t = (Date.now() / 600) % (Math.PI * 2), glow = 0.55 + Math.sin(t) * 0.25;
    g.fillStyle = 'rgba(10,6,20,0.35)'; ell(g, x + 4, y + 2, 20, 6);
    R('#2c2440', -12, -8, 24, 8); R('#4a3f66', -12, -8, 24, 2);
    R('#382e52', -8, -66, 16, 58); R('#4f4470', -8, -66, 4, 58); R('#241c36', 4, -66, 4, 58); R('#382e52', -6, -72, 12, 6); R('#382e52', -4, -76, 8, 4); R('#161024', -10, -66, 2, 58); R('#161024', 8, -66, 2, 58);
    g.fillStyle = `rgba(200,130,255,${glow.toFixed(2)})`; g.fillRect(x - 2, y - 56, 4, 4); g.fillRect(x - 2, y - 46, 4, 8); g.fillRect(x - 4, y - 42, 8, 2); g.fillRect(x - 2, y - 30, 4, 4);
    g.fillStyle = `rgba(190,120,255,${(glow * 0.25).toFixed(2)})`; ell(g, x, y - 44, 14, 20);
  }
  function monEdge(g, x, y, px, py) { // 12/10 "몬스터 영역도 좀 표시해놓고": 몬스터 영역 안쪽 가장자리 = 진한 띠 + 붉은 점선 (밖 = 나라·중립 땅)
    const out = (dx, dy) => { const q = zoneAt(x + dx, y + dy), t = tileAt(x + dx, y + dy); return q > 0 && q < 3 && t !== T.WATER && t !== T.VOID; };
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      if (!out(dx, dy)) continue;
      const hz = dy !== 0, ex = dx > 0 ? px + TILE - 6 : px, ey = dy > 0 ? py + TILE - 6 : py;
      g.fillStyle = 'rgba(70,16,48,0.5)'; if (hz) g.fillRect(px, ey, TILE, 6); else g.fillRect(ex, py, 6, TILE);
      const lx = dx > 0 ? px + TILE - 5 : px + 1, ly = dy > 0 ? py + TILE - 5 : py + 1;
      for (let i = 0; i < TILE; i += 2) { const w = (hz ? x * TILE + i : y * TILE + i) % 16; if (w < 10) { g.fillStyle = 'rgba(40,6,24,0.9)'; if (hz) g.fillRect(px + i, ly, 2, 4); else g.fillRect(lx, py + i, 4, 2); g.fillStyle = 'rgba(255,120,160,1)'; if (hz) g.fillRect(px + i, ly + 1, 2, 2); else g.fillRect(lx + 1, py + i, 2, 2); } }
    }
  }
  function bossFloor(g, x, y, px, py) { // 보스 둘레 칸: 원래 그림 위에 돌 고리·어둠·룬
    let B = null; for (const b of LAIRS) if (Math.abs(b.x - x) <= 6 && Math.abs(b.y - y) <= 6) B = b; if (!B) return;
    const id = g.getImageData(px, py, TILE, TILE), d = id.data, cx0 = B.x * TILE + 16, cy0 = B.y * TILE + 16, sc = 5.5 / B.r;
    for (let cy = 0; cy < TILE; cy += 2) for (let cx = 0; cx < TILE; cx += 2) { const dx = x * TILE + cx + 1 - cx0, dy = y * TILE + cy + 1 - cy0, r = Math.hypot(dx, dy) / TILE * sc; if (r > 5.75) continue;
      let c; const ang = Math.atan2(dy, dx), i0 = (cy * TILE + cx) * 4, o = [d[i0], d[i0 + 1], d[i0 + 2]];
      if (r > 5.5) c = [30, 24, 44];
      else if (r > 4.3) { const band = r > 4.9 ? 1 : 0, seg = Math.floor((ang + Math.PI) / (Math.PI * 2) * 28 + band * 0.5), segF = ((ang + Math.PI) / (Math.PI * 2) * 28 + band * 0.5) % 1, sh = hash(seg, band, 211);
        c = segF < 0.07 || Math.abs(r - 4.9) < 0.05 ? [34, 28, 48] : r < 4.4 ? [124, 114, 150] : sh < 0.5 ? [78, 72, 98] : [90, 84, 112]; }
      else { const k = 0.5; c = [o[0] * k + 40 * (1 - k) * 0.6, o[1] * k + 20 * (1 - k) * 0.6, o[2] * k + 60 * (1 - k) * 0.6];
        if (Math.abs(r - 2.75) < 0.12) c = [184, 120, 250]; else if (Math.abs(r - 2.75) < 0.22) c = [110, 70, 160];
        else if (r < 2.6 && hash(Math.round(ang * 4), 0, 212) < 0.5 && Math.abs(r - 1.6) < 0.1) c = [140, 90, 200];
        if (r < 4.2 && r > 3.0 && Math.abs(((ang + Math.PI) * 8 / Math.PI) % 2 - 1) < 0.08) c = [160, 100, 230]; } // 바퀴살 룬
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((cy + oy) * TILE + cx + ox) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; } }
    g.putImageData(id, px, py);
  }
  function drawPillar(g, x, y, broken, tx, ty) { // 이끼 낀 돌기둥 (2px 도트)
    const R = (c, a, b, w, h) => { g.fillStyle = c; g.fillRect(x + a, y + b, w, h); };
    g.fillStyle = 'rgba(16,24,36,0.3)'; ell(g, x + 4, y + 2, 22, 7);
    R('#5c6a72', -14, -8, 28, 8); R('#a9b4b0', -14, -8, 28, 2); R('#3c4a54', -14, -2, 28, 2); // 받침
    const hgt2 = broken ? 20 + ((hash(tx, ty, 94) * 3) | 0) * 4 : 48;
    R('#7f8e94', -9, -8 - hgt2, 18, hgt2); R('#b8c2be', -9, -8 - hgt2, 4, hgt2); R('#5c6a72', 3, -8 - hgt2, 6, hgt2); R('#94a2a4', -3, -8 - hgt2, 2, hgt2); // 기둥 (왼쪽 밝게)
    R('#28343c', -11, -8 - hgt2, 2, hgt2); R('#28343c', 9, -8 - hgt2, 2, hgt2);
    if (broken) { R('#5c6a72', -9, -10 - hgt2, 6, 2); R('#7f8e94', -3, -12 - hgt2, 6, 4); R('#5c6a72', 3, -10 - hgt2, 6, 2); R('#a9b4b0', -3, -12 - hgt2, 6, 2); R('#7f8e94', 14, -6, 8, 6); R('#a9b4b0', 14, -6, 8, 2); R('#5c6a72', -22, -4, 6, 4); } // 부러진 끝 · 떨어진 돌
    else { R('#5c6a72', -13, -64, 26, 8); R('#c9d2cc', -13, -64, 26, 2); R('#3c4a54', -13, -58, 26, 2); } // 머리돌
    R('#6c9a4c', -9, -14, 6, 4); R('#86b45a', 1, -20 - (hgt2 >> 2), 6, 4); R('#6c9a4c', -5, -8 - (hgt2 >> 1), 4, 4); // 이끼
  }

  function drawOre(g, x, y, empty) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y, 24, 7);
    pix(g, 'boulder', x, y + 2);
    if (empty) return;
    const bob = Math.sin(performance.now() / 300 + x) * 2;
    pix(g, 'coinA', x - 10, y - 18 + bob, 0, 16); pix(g, 'coinA', x + 8, y - 24 - bob, 0, 14);
    pix(g, 'burst', x + 14, y - 30, 0, 14 + Math.sin(performance.now() / 200 + x) * 4, 0.8);
  }

  // 하늘로 가는 빛기둥
  function drawPortal(g, x, y, mine) { const im = ART.x_portal_blue; if (im) { // 받은 소용돌이 포털 그림 (움직임)
      const n = 9, fw = im.width / n, f = Math.floor(performance.now() / 100) % n, t = performance.now() / 1000, bob = Math.round(Math.sin(t * 1.6) * 1) * 2, k = 2, w = fw * k, h = im.height * k;
      
      const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im, f * fw, 0, fw, im.height, Math.round(x - w / 2), Math.round(y - h + bob - 4), w, h); g.imageSmoothingEnabled = pv;
      if (mine) { g.font = `700 15px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#2b2340'; g.strokeText('수도', x, y - h - 14); g.fillStyle = '#fff6c8'; g.fillText('수도', x, y - h - 14); }
      return; }
    drawPortalOld(g, x, y, mine); }
  function drawPortalOld(g, x, y, mine) { // 하늘 포털: 구름 받침 위에 떠 있는 금빛 고리 문 + 안쪽 하늘 소용돌이 + 위로 오르는 빛 알갱이
    const t = performance.now() / 1000, bob = Math.round(Math.sin(t * 1.6) * 2), cy = y - 46 + bob;
    g.fillStyle = 'rgba(255,236,140,0.28)'; ell(g, x, y, 34, 10);
    g.fillStyle = '#dbe7fb'; for (const [dx, r] of [[-22, 9], [-8, 12], [8, 12], [22, 9]]) pxDisc(g, x + dx, y - 6, r); g.fillStyle = '#ffffff'; for (const [dx, r] of [[-22, 7], [-8, 10], [8, 10], [22, 7]]) pxDisc(g, x + dx, y - 9, r);
    const grd = g.createRadialGradient(x, cy, 4, x, cy, 30); grd.addColorStop(0, 'rgba(255,250,210,0.95)'); grd.addColorStop(0.5, 'rgba(150,215,255,0.85)'); grd.addColorStop(1, 'rgba(110,170,240,0.75)');
    g.fillStyle = grd; g.beginPath(); g.ellipse(x, cy, 22, 28, 0, 0, Math.PI * 2); g.fill();
    g.save(); g.beginPath(); g.ellipse(x, cy, 22, 28, 0, 0, Math.PI * 2); g.clip(); // 소용돌이
    for (let k = 0; k < 3; k++) { g.strokeStyle = `rgba(255,255,255,${0.55 - k * 0.12})`; g.lineWidth = 2; g.beginPath(); for (let a = 0; a < 5.5; a += 0.25) { const r = 3 + a * 3.4, an = a + t * (1.6 + k * 0.4) + k * 2.1; const px = x + Math.cos(an) * r * 0.8, py = cy + Math.sin(an) * r; if (a === 0) g.moveTo(px, py); else g.lineTo(px, py); } g.stroke(); }
    g.restore();
    g.strokeStyle = '#2b2340'; g.lineWidth = 8; g.beginPath(); g.ellipse(x, cy, 25, 31, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#e8c260'; g.lineWidth = 5; g.beginPath(); g.ellipse(x, cy, 25, 31, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = '#fff0b0'; g.lineWidth = 2; g.beginPath(); g.ellipse(x, cy, 25, 31, 0, Math.PI * 1.1, Math.PI * 1.6); g.stroke();
    for (let k = 0; k < 8; k++) { const an = k / 8 * Math.PI * 2 + t * 0.5, px = x + Math.cos(an) * 25, py = cy + Math.sin(an) * 31; g.fillStyle = k % 2 ? '#7fd0ff' : '#ffffff'; g.fillRect(Math.round(px) - 2, Math.round(py) - 2, 4, 4); } // 고리의 보석
    g.fillStyle = '#ffd84d'; g.fillRect(x - 3, cy - 40, 6, 6); g.fillStyle = '#fff6c8'; g.fillRect(x - 1, cy - 44, 2, 14); g.fillRect(x - 7, cy - 38, 14, 2); // 꼭대기 별
    for (let k = 0; k < 6; k++) { const u = (t * 0.5 + k / 6) % 1; g.globalAlpha = 1 - u; g.fillStyle = k % 2 ? '#fff6c8' : '#bfe9ff'; g.fillRect(Math.round(x + Math.sin(k * 2.3 + t) * 16), Math.round(cy - 10 - u * 70), 3, 3); }
    g.globalAlpha = 1;
    if (mine) { g.font = `700 15px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#2b2340'; g.strokeText('수도', x, cy - 58); g.fillStyle = '#fff6c8'; g.fillText('수도', x, cy - 58); }
  }

  function drawTower(g, x, y) {
    g.fillStyle = 'rgba(0,0,0,0.16)'; ell(g, x, y - 4, 76, 16);
    g.fillStyle = '#9d8fc2'; rr(g, x - 64, y - 64, 128, 64, 8);
    g.fillStyle = '#b9acd6'; rr(g, x - 64, y - 70, 128, 20, 8);
    g.fillStyle = '#d9d0f0'; rr(g, x - 44, y - 200, 88, 140, 8);
    g.fillStyle = '#c6bbe4'; g.fillRect(x + 16, y - 200, 28, 140);
    g.fillStyle = '#6b4fb3'; tri(g, x - 54, y - 192, x, y - 262, x + 54, y - 192);
    g.fillStyle = '#5a3f9e'; tri(g, x, y - 262, x + 54, y - 192, x + 26, y - 192);
    const now = performance.now() / 1000;
    const orb = DOOM ? '#ff5d7a' : '#b9acd6';
    g.fillStyle = DOOM ? 'rgba(255,93,122,0.25)' : 'rgba(185,172,214,0.25)'; circ(g, x, y - 272, 22 + Math.sin(now * (DOOM ? 4 : 1)) * 3);
    g.fillStyle = orb; circ(g, x, y - 272, 11);
    g.fillStyle = '#ffd0da'; circ(g, x - 4, y - 276, 3);
    g.fillStyle = '#fffaf0'; circ(g, x, y - 150, 30); g.lineWidth = 5; g.strokeStyle = '#6b4fb3'; g.stroke();
    g.strokeStyle = '#2b2340'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y - 150); g.lineTo(x, y - 170); g.stroke();
    g.strokeStyle = '#e5486a'; g.beginPath(); g.moveTo(x, y - 150); g.lineTo(x + 13, y - 141); g.stroke();
    g.strokeStyle = '#e5486a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x - 30, y - 112); g.lineTo(x - 20, y - 100); g.lineTo(x - 28, y - 90); g.lineTo(x - 18, y - 78); g.stroke();
    g.fillStyle = '#5a3f9e'; rr(g, x - 16, y - 54, 32, 54, 16);
  }

  function drawBuilding(g, x, y, wTiles, roof, label, mark) {
    const w = wTiles * TILE, h = 150;
    g.fillStyle = 'rgba(0,0,0,0.14)'; ell(g, x, y - 2, w / 2 + 16, 16);
    g.fillStyle = '#fff4e2'; g.fillRect(x - w / 2, y - h, w, h);
    g.fillStyle = '#f0e0c4'; g.fillRect(x - w / 2, y - 22, w, 22);
    g.fillStyle = roof; tri(g, x - w / 2 - 20, y - h + 8, x, y - h - 80, x + w / 2 + 20, y - h + 8);
    g.fillStyle = shade(roof, -0.15); rr(g, x - w / 2 - 24, y - h, w + 48, 18, 9);
    const win = Math.max(2, Math.floor(wTiles / 3));
    for (let i = 0; i < win; i++) {
      const wx = x - w / 2 + (i + 0.5) * (w / win) - 20;
      if (Math.abs(wx + 20 - x) < 36) continue;
      g.fillStyle = '#cfeaff'; rr(g, wx, y - h + 44, 40, 36, 5); g.strokeStyle = shade(roof, -0.15); g.lineWidth = 4; g.stroke();
    }
    g.fillStyle = '#8b5e3c'; rr(g, x - 26, y - 76, 52, 76, 8);
    g.fillStyle = '#ffffff'; circ(g, x, y - h - 28, 22); g.strokeStyle = shade(roof, -0.15); g.lineWidth = 4; g.stroke();
    g.fillStyle = shade(roof, -0.25); g.font = '700 24px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(mark === 'cathedral' ? '∞' : mark, x, y - h - 27);
    sign(g, x, y - h - 70 - 40, label);
  }

  function drawAltar(g, x, y, t) {
    if (gone[t.id]) return;
    const f = Math.floor(performance.now() / 260 + t.id) % 3;
    g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, x, y + 2, 22, 7);
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    const fl = HITFX.get(t.id), hot = fl && performance.now() < fl; // 맞으면 0.12초 빨갛게 + 흔들림
    const sx = hot ? Math.round(Math.sin(performance.now() / 12) * 3) : 0;
    const ob = ART.x_obelisk; let top = y - 60, bx = x - 32 + sx, bw = 64, bh = 64;
    if (ob) { const n0 = 32, fw0 = ob.width / n0; if (!OBSIL.c) { const c = document.createElement('canvas'); c.width = fw0; c.height = ob.height; const q = c.getContext('2d'); q.drawImage(ob, 0, 0, fw0, ob.height, 0, 0, fw0, ob.height); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#000'; q.fillRect(0, 0, fw0, ob.height); OBSIL.c = c; } // 비석 그림자 (해 방향 따라)
      const [sk, len, al] = sunShadow(); g.save(); g.globalAlpha = al; g.translate(x + sx, y - 1); g.transform(1, 0, sk, len, 0, 0); g.scale(1, -1); g.drawImage(OBSIL.c, -44, -142, fw0 * 2, ob.height * 2); g.restore(); /* 그림자가 밑동 안쪽에서 시작해야 끊기지 않음 */
      g.fillStyle = 'rgba(0,0,0,0.28)'; ell(g, x + sx, y - 1, 32, 9); }
    if (ob) { const n = 32, fw = ob.width / n, fo = Math.floor(performance.now() / 80 + t.id * 5) % n; bw = fw * 2; bh = ob.height * 2; bx = x - 44 + sx; top = y + 6 - 156; g.drawImage(ob, fo * fw, 0, fw, ob.height, bx, top, bw, bh); } /* 2배로 크게 */ // 수정 대신 룬 비석
    else g.drawImage(altarSheet(t.type), f * 32, 0, 32, 32, x - 32 + sx, y - 60, 64, 64);
    const hn = HITN.get(t.id); // 내가 때린 횟수
    if (hn && performance.now() - hn.at < 60000 && hn.n < MPRules.NUM.scoutHits) { g.font = `700 16px ${PFONT}`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#2b2340'; g.strokeText(`${hn.n}/${MPRules.NUM.scoutHits}`, x, top - 10); g.fillStyle = '#ffd34d'; g.fillText(`${hn.n}/${MPRules.NUM.scoutHits}`, x, top - 10); }
    if (owners[t.id] && CHP.has(t.id)) { const mx = crystalMaxC(t.id), hp = Math.max(0, crystalHpC(t.id)), bw2 = 64, bx2 = Math.round(x - bw2 / 2), by2 = Math.round(top - 14); // 수정 체력
      g.fillStyle = '#2b2340'; g.fillRect(bx2 - 2, by2 - 2, bw2 + 4, 10); g.fillStyle = '#4a3a5a'; g.fillRect(bx2, by2, bw2, 6); g.fillStyle = hp / mx > 0.5 ? '#7fd0ff' : hp / mx > 0.25 ? '#ffd34d' : '#ff5a4a'; g.fillRect(bx2, by2, Math.round(bw2 * hp / mx), 6);
      g.font = `700 11px ${PFONT}`; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#2b2340'; g.strokeText(`💎 ${Math.round(hp)}/${mx}`, x, by2 - 6); g.fillStyle = '#fff'; g.fillText(`💎 ${Math.round(hp)}/${mx}`, x, by2 - 6); }
    if (hot) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(255,40,60,0.55)'; g.fillRect(bx, top, bw, bh); g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(255,60,80,0.35)'; ell(g, x + sx, y - 34, 22, 26); }
    g.imageSmoothingEnabled = prev;
  }
  const HITFX = new Map(), HITN = new Map(), OBSIL = { c: null };
  const CHP = new Map(); // 수정 체력 (깎인 것만): 영토 → 체력
  const crystalMaxC = (tid) => { const own = owners[tid]; return own && nationsPub[own] && nationsPub[own].capital === tid ? MPRules.NUM.crystal.capHp : MPRules.NUM.crystal.hp; };
  const crystalHpC = (tid) => (CHP.has(tid) ? CHP.get(tid) : crystalMaxC(tid));
  function drawWall(g, x, y, nid) { // 방벽: 벽돌 덩어리 + 나라 색 띠
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 17, y - 4, 34, 6);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) g.drawImage(ART.x_brick, 0, 0, 16, 16, x - 16 + c * 16, y - 46 + r * 14, 16, 14);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - 16, y - 8, 32, 6);
    g.fillStyle = natColor(nid); g.fillRect(x - 16, y - 50, 32, 6); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x - 16, y - 50, 32, 2);
    g.imageSmoothingEnabled = prev;
  }
  function drawTrap(g, x, y) { // 우리 덫 (우리 나라에만 보임)
    g.fillStyle = 'rgba(80,60,40,0.55)'; ell(g, x, y - 6, 12, 5);
    g.fillStyle = '#c9c2b6'; for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x + k * 5 - 2, y - 4); g.lineTo(x + k * 5, y - 12); g.lineTo(x + k * 5 + 2, y - 4); g.fill(); }
  }
  const BLD = ['palace1', 'palace2', 'palace3', 'palace_in', 'barn', 'shop', 'shop_out', 'shop_in', 'sto_in', 'frg_in', 'pot_in', 'trn_in', 'bld_in', 'frg_out', 'pot_out', 'trn_out', 'bld_out', 'house', 'ruin_a', 'ruin_b', 'ruin_c', 'barrel', 'crate']; // 건물 그림 (assets/na/bld · 닌자 어드벤처 CC0)
  let BENCH_CV = null;
  function benchArt() { if (BENCH_CV) return BENCH_CV; const c = document.createElement('canvas'); c.width = 22; c.height = 20; const g = c.getContext('2d'), R = (col, x, y, w, h) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    const O = '#2b1a10'; R(O, 1, 4, 20, 9); R('#b9824a', 2, 5, 18, 3); R('#d9a566', 2, 5, 18, 1); R('#8a5a2e', 2, 8, 18, 4); // 상판 + 앞판
    for (const x of [7, 13]) R('#7a4a22', x, 5, 1, 3); R('#7a4a22', 2, 6, 18, 1); // 상판 위 칸 무늬 (조합 칸)
    R(O, 2, 12, 3, 7); R(O, 17, 12, 3, 7); R('#6e4422', 3, 12, 1, 6); R('#6e4422', 18, 12, 1, 6); // 다리
    R('#5a3a1c', 5, 10, 12, 1); // 앞판 홈
    R(O, 4, 0, 2, 5); R('#9a9a9a', 3, 0, 4, 2); R('#cfcfcf', 3, 0, 4, 1); // 망치
    R(O, 15, 1, 5, 4); R('#c9c9c9', 15, 2, 4, 2); R('#8a5a2e', 18, 1, 2, 2); // 톱
    return (BENCH_CV = c); }
  const BENCH_IMG = new Image(); BENCH_IMG.src = 'assets/extra/workbench.png'; // 사용자 그림 (나무 가구 모음 13번)
  function drawBench(g, x, y) { const prev = g.imageSmoothingEnabled; g.fillStyle = 'rgba(0,0,0,0.25)'; ell(g, x, y - 2, 34, 7);
    if (BENCH_IMG.complete && BENCH_IMG.naturalWidth) { const w = 70, h = Math.round(w * BENCH_IMG.naturalHeight / BENCH_IMG.naturalWidth); g.imageSmoothingEnabled = true; g.drawImage(BENCH_IMG, x - w / 2, y - h + 2, w, h); }
    else { g.imageSmoothingEnabled = false; g.drawImage(benchArt(), x - 22, y - 40, 44, 40); } g.imageSmoothingEnabled = prev; }
  function drawStore(g, x, y, nid) { // 수도 저장소 = 나무 창고. 레벨(목재 500 · 1000)마다 오른쪽에 통·상자가 늘어남 (왼쪽은 제작대 자리)
    const lv = (nationsPub[nid] && nationsPub[nid].storeLv) | 0, im = ART.x_b_barn, w = im ? im.width * 2 : 96, h = im ? im.height * 2 : 80;
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y + 2, w / 2 - 4, 7);
    pix(g, 'b_barn', x, y + 4, 2); pix(g, 'woodpile', x + w / 2 + 12, y + 4, 2);
    if (lv >= 1) pix(g, 'b_barrel', x + w / 2 + 52, y + 4, 2);
    if (lv >= 2) { pix(g, 'b_crate', x + w / 2 + 84, y + 4, 2); pix(g, 'b_crate', x + w / 2 + 84, y - 28, 2); }
    pix(g, 'coinA', x - 34, y - h + 30, 0, 18);
    sign(g, x, y - h - 16, nid === MY_NID ? '우리 제작소' : `${natName(nid)} 저장소`);
  }

  function drawFlag(g, x, y, mine) {
    const f = Math.floor(performance.now() / 160) % 4;
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.drawImage(ART.flags, f * 16, (mine ? 1 : 0) * 16, 16, 16, x - 20, y - 46, 48, 48);
    g.imageSmoothingEnabled = prev;
  }

  // 팻말: 각진 픽셀 나무판 + 픽셀 글꼴
  function sign(g, x, y, text) { // 팻말: 사용자 명찰 그림
    const c = plateTag(text, '#c9915c'); if (!c) return; const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true; g.drawImage(c.cv, Math.round(x - c.w / 2), Math.round(y - c.h / 2), c.w, c.h); g.imageSmoothingEnabled = p;
  }
  const PFONT = "'Galmuri11', 'Galmuri11Full', sans-serif";

  // 도형 도우미
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); g.fill(); }
  function ell(g, x, y, rx, ry) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); }
  function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  function tri(g, a, b, c, d, e, f) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.lineTo(e, f); g.closePath(); g.fill(); }

  // ------------------------------------------------------------ 그림 (Ninja Adventure, CC0)
  const ART = {};
  { // 배포마다 그림 주소에 ?v=배포번호 (12/10: 새 코드 + 브라우저에 남은 옛 그림이 섞여 꾸미기 가게가 어긋났던 것)
    const D = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), V = window.MP_BUILD;
    if (D && D.set && V) Object.defineProperty(HTMLImageElement.prototype, 'src', { ...D, set(v) { D.set.call(this, typeof v === 'string' && v.startsWith('assets/') && !v.includes('?') ? v + '?v=' + V : v); } }); }
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('그림 파일을 불러오지 못했어요: ' + src)); i.src = src; }); }
  async function loadArt() {
    const names = { w_wsh: 'world/water_shallow.png', w_wmd: 'world/water_mid.png', w_wdp: 'world/water_deep.png', w_grass: 'world/grass.png', w_forest: 'world/forest.png', ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => ['wt_big' + i, 'world/big' + i + '.png'])), ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ['wt_mid' + i, 'world/mid' + i + '.png'])), aether: 'aether/aether.png', k_winter: 'winter/winter.png', k_town: 'kenney/town.png', k_dungeon: 'kenney/dungeon.png', k_onebit: 'kenney/onebit.png', water: 'na/water.png', floor: 'ninja/floor.png', village: 'ninja/village.png', chars: 'na/chars.png', faces: 'na/faces.png', towers: 'na/towers.png', flags: 'na/flags.png', n_silk: 'npc/silk.png' }; // n_ = 선생님이 직접 그린 NPC 그림 (대화창·상점 창)
    const meta = fetch('assets/na/chars.json' + (window.MP_BUILD ? '?v=' + window.MP_BUILD : '')).then((r) => r.json()).then((j) => { CHARS.cols = j.cols; CHARS.names = j.names; });
    const users = fetch('assets/user/users.json' + (window.MP_BUILD ? '?v=' + window.MP_BUILD : '')).then((r) => r.json()).then((j) => {
      USER.chars = j.chars; USER.animals = j.animals; USER.monsters = j.monsters;
      if ((player.look.char | 0) < USER.chars.length) { player.look.char = USER.chars.length + 25; setTimeout(saveLook, 0); } // 싸움 모션 없는 동아리 캐릭터 → 기사로
      return Promise.all([...j.chars, ...j.animals, ...j.monsters].map(async (k) => { ART['u_' + k] = await loadImg('assets/user/' + k + '.png'); }));
    });
    for (const k of EXTRA) names['x_' + k] = 'extra/' + k + '.png';
    for (const k of ['cliff_a','cliff_b','cliff_c','bridge_h','bridge_v','crystal_big','crystal','crystal_plant','crystal_plant2','crystal_flower','lily','lily2','bloomtree_a','bloomtree_b','bloomtree_c','crystaltree','twisttree_a','twisttree_b','twisttree_c','bonsai_a','bonsai_b','bonsai_c','angel_statue','ghost_statue','agave_a','agave_b','agave_c','bush_a','bush_b','bush_c','cairn_a','cairn_b','ruins_a','ruins_b','ruins_c','rock_a','rock_b','floor_teal','floor_cream_raw','rim','tuft_a','tuft_b','tuft_c','bush_d','teal_patch','isle_teal','isle_cream','dragon','cliff_tex']) names['i_' + k] = 'isle/' + k + '.png'; // Flying Islands 타일셋 (하늘섬)
    for (const k of ['lily', 'whitelily', 'lavender', 'marigold']) names['x_fl_' + k] = 'flora/' + k + '.png'; // 받은 꽃 그림
    for (const k of TEMPLE) names['x_' + k] = 'na/' + k + '.png';
    for (const k of BLD) names['x_b_' + k] = 'na/bld/' + k + '.png';
    const fonts = document.fonts ? Promise.all([document.fonts.load("11px Galmuri11"), document.fonts.load("700 22px Galmuri11")]).catch(() => {}) : Promise.resolve();
    await Promise.all([meta, users, fonts, ...Object.entries(names).map(async ([k, f]) => { ART[k] = await loadImg('assets/' + f); })]);
  }
  const EXTRA = ['coin_spin', 'door_isaac', 'door_isaac_down', 'sky_floor', 'obelisk', 'portal_red', 'portal_blue', 'door_gold', 'door_cloud', 'coin', 'cloud', 'burst', 'pin', 'tower', 'marble', 'stonefloor', 'carpet', 'grass', 'dirt', 'pillar', 'candelabra', 'rosewin', 'tomb', 'altar', 'book', 'candles', 'chalice', 'key', 'bishop', 'keeper', 'tent', 'cabin', 'campfire', 'woodpile', 'log', 'boulder', 'boulder_sm', 'flower_r', 'flower_y', 'mushroom', 'fern', 'stump', 'berry', 'skycloud_0', 'skycloud_1', 'skycloud_2', 'skycloud_3'];
  const TEMPLE = ['emote0', 'emote1', 'emote2', 'emote3', 'emote4', 'emote5', 'emote6', 'emote7', 'statue_orb', 'statue_lion', 'pillar_na', 'plant', 'arch', 'pool', 'floor_palace', 'brick', 'banner0', 'banner1', 'banner2', 'banner3', 'banner4', 'banner5', 'banner6'];
  // 픽셀 그림 하나를 '바닥 가운데'에 맞춰 그린다. k: 배율 / fitH: 높이(px)에 맞추기 (큰 그림용)
  function pix(g, key, cx, bottom, k = 2, fitH = 0, alpha = 1) {
    if (key === 'coinA' && ART.x_coin_spin) { const im2 = ART.x_coin_spin, f = Math.floor(performance.now() / 110) % 8, sc = fitH ? fitH / 8 : k, w = 8 * sc, pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im2, f * 8, 0, 8, 8, Math.round(cx - w / 2), Math.round(bottom - w), Math.round(w), Math.round(w)); g.imageSmoothingEnabled = pv; return; } // 땅 위 코인: 빙글빙글
    if (key === 'coinA') key = 'coin';
    const im = key.startsWith('u:') ? ART['u_' + key.slice(2)] : ART['x_' + key]; if (!im) return;
    const sc = fitH ? fitH / im.height : k, w = im.width * sc, h = im.height * sc;
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    if (alpha !== 1) g.globalAlpha = alpha;
    g.drawImage(im, Math.round(cx - w / 2), Math.round(bottom - h), Math.round(w), Math.round(h));
    g.globalAlpha = 1; g.imageSmoothingEnabled = prev;
  }
  const tentCache = {};
  function tintedTent(deg) {
    if (tentCache[deg]) return tentCache[deg];
    const im = ART.x_tent, cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const g = cv.getContext('2d'); g.drawImage(im, 0, 0); hueShift(g, cv.width, cv.height, deg);
    return (tentCache[deg] = cv);
  }
  // 바닥 타일 (floor.png 의 16px 칸 좌표)
  const TL = {
    grass: [[0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [0, 12], [1, 12], [2, 12], [3, 12]],
    forest: [[11, 12], [11, 12], [11, 12], [12, 12], [13, 12], [14, 12]],
    sand: [[0, 5], [0, 5], [0, 5], [1, 5], [2, 5], [3, 5]],
    water: [[1, 22]],
    // water.png 의 작은 연못(3x3): 물가 자동 타일
    shore: { c: [1, 7], n: [1, 6], s: [1, 8], w: [0, 7], e: [2, 7], nw: [0, 6], ne: [2, 6], sw: [0, 8], se: [2, 8] },
    rock: [[13, 16]],
  };
  function tile(g, list, h, px, py) { const [cx, cy] = list[(h * list.length) | 0]; g.drawImage(ART.floor, cx * 16, cy * 16, 16, 16, px, py, TILE, TILE); }
  // 큰 그림 (village.png 잘라 쓰기): [x, y, w, h]
  const SP = { treeA: [0, 96, 64, 48], treeB: [0, 144, 64, 48], midA: [64, 96, 32, 32], midB: [64, 144, 32, 32], stone: [112, 80, 32, 32], bush: [64, 80, 32, 16], house: [192, 97, 64, 79], house2: [256, 96, 64, 70] };
  // 새 나무: 큰 나무(treeA·B) 6종 / 작은 나무(midA·B) 8종 중 칸마다 하나. 그림자는 해 방향으로 눕히고, 잎(위쪽 절반)만 바람에 살랑
  const WT = { big: [], mid: [] };
  function worldTrees() { if (WT.ready || !ART.wt_big0) return WT.ready; for (const kind of ['big', 'mid']) for (let i = 0; ART['wt_' + kind + i]; i++) { const im = ART['wt_' + kind + i], c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const q = c.getContext('2d'); q.drawImage(im, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = 'rgba(20,30,40,1)'; q.fillRect(0, 0, c.width, c.height); WT[kind].push({ im, sil: c }); } return (WT.ready = true); }
  const SHADOW = { morning: [0.75, 0.5, 0.3], lunch: [0.15, 0.32, 0.32], night: [-0.3, 0.38, 0.16] }; // [기울기, 길이, 진하기]: 아침은 길게, 점심은 짧게, 밤은 달빛으로 옅게
  let sunCache = { t: 0, v: SHADOW.lunch };
  function sunShadow() { // 실제 시각(한국)을 따라 해가 동→서로: 아침엔 그림자가 서쪽으로 길게, 낮엔 짧게, 저녁엔 동쪽으로 길게, 밤엔 옅은 달 그림자
    const now = Date.now(); if (now - sunCache.t < 1000) return sunCache.v; const d = new Date(now + 9 * 3600e3), h = d.getUTCHours() + d.getUTCMinutes() / 60;
    let v; if (h >= 6 && h <= 19) { const a = (h - 6) / 13; v = [(0.5 - a) * 1.8, 0.22 + Math.abs(a - 0.5) * 0.9, 0.3]; } else v = SHADOW.night;
    if (SLOT === 'night' && ONLINE) v = SHADOW.night; sunCache = { t: now, v }; return v; }
  // 캐릭터가 나무 그림자에 들어가면 겹친 부분만 어둡게: 보이는 나무 그림자를 한 장(그림자 지도)에 모아 두고, 캐릭터를 그릴 때 그 지도와 겹치는 곳만 칠함
  const SHADE = { on: false, cv: document.createElement('canvas'), x0: 0, y0: 0, tmp: document.createElement('canvas'), al: 0.3, box: null, at: 0, any: false, cells: new Set() };
  function buildShadeMask(tx0, tx1, ty0, ty1) {
    SHADE.on = false; if (!worldTrees()) return; const B = SHADE.box, [sk0, len0] = sunShadow(), nw = performance.now();
    if (B && tx0 >= B[0] && tx1 <= B[1] && ty0 >= B[2] && ty1 <= B[3] && nw - SHADE.at < 1000 && SHADE.sk === sk0 && SHADE.len === len0) { SHADE.on = SHADE.any; return; } // 그려 둔 그대로 씀
    tx0 -= 4; tx1 += 4; ty0 -= 4; ty1 += 4; SHADE.box = [tx0, tx1, ty0, ty1]; SHADE.at = nw; SHADE.sk = sk0; SHADE.len = len0; SHADE.cells.clear();
    const x0 = tx0 * TILE, y0 = ty0 * TILE - 80, w = (tx1 - tx0 + 1) * TILE, h = (ty1 - ty0 + 1) * TILE + 160;
    if (SHADE.cv.width !== w || SHADE.cv.height !== h) { SHADE.cv.width = w; SHADE.cv.height = h; }
    const g = SHADE.cv.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); const [sk, len, al] = sunShadow(); SHADE.al = al; SHADE.x0 = x0; SHADE.y0 = y0; let any = false;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { const k = treeAt(tx, ty); if (!k) continue; const set = k === 'treeA' || k === 'treeB' ? WT.big : WT.mid, T2 = set[Math.floor(hash(tx, ty, 13) * set.length)], tw = T2.im.width * 2, th = T2.im.height * 2;
      g.save(); g.translate(tx * TILE + 16 - x0, ty * TILE + 30 - y0); g.transform(1, 0, sk, len, 0, 0); g.scale(1, -1); g.drawImage(T2.sil, -tw / 2, -th, tw, th); g.restore(); any = true;
      { const X = tx * TILE + 16, Y = ty * TILE + 30, dx = sk * th * len, ax = X - tw / 2 + Math.min(0, dx), bx = X + tw / 2 + Math.max(0, dx); for (let cy = Math.floor(Y / 64); cy <= Math.floor((Y + th * len) / 64); cy++) for (let cx = Math.floor(ax / 64); cx <= Math.floor(bx / 64); cx++) SHADE.cells.add(cy * 100000 + cx); } } // 그림자가 있는 64px 칸 표시
    SHADE.any = any; SHADE.on = any;
  }
  function shadeBegin(o) { if (!SHADE.on || SHADE.disabled || player.scene !== 'ground') return null; const T3 = SHADE.tmp, L = Math.round(o.x - 64), Tp = Math.round(o.y - 112);
    { let hit = false; for (let cy = Math.floor((Tp + 16) / 64); cy <= Math.floor((Tp + 124) / 64) && !hit; cy++) for (let cx = Math.floor((L + 32) / 64); cx <= Math.floor((L + 96) / 64); cx++) if (SHADE.cells.has(cy * 100000 + cx)) { hit = true; break; } if (!hit) return null; } if (T3.width !== 128) { T3.width = 128; T3.height = 128; } const g = T3.getContext('2d'); g.setTransform(1, 0, 0, 1, -L, -Tp); g.clearRect(L, Tp, 128, 128); g.imageSmoothingEnabled = false; return { g, L, Tp }; }
  function shadeEnd(S2) { const g = S2.g; g.save(); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = Math.min(0.6, SHADE.al * 1.25); g.drawImage(SHADE.cv, S2.L - SHADE.x0, S2.Tp - SHADE.y0, 128, 128, S2.L, S2.Tp, 128, 128); g.restore(); const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(SHADE.tmp, S2.L, S2.Tp); ctx.imageSmoothingEnabled = pv; }
  const treeU = (tr) => Math.max(0, (Date.now() - tr.at) / tr.d);
  function drawSapling(g, tr, tx, ty, X, Y, t) { // 묘목 → 어린 나무 → 다 자란 나무
    const u = treeU(tr), sw = Math.round(Math.sin(t * 2 + tx) * 1);
    if (u >= 0.66) { const k = u >= 1 ? 1 : 0.45 + (u - 0.66) * 1.2; g.save(); g.translate(Math.round(X), Math.round(Y)); g.scale(k, k); g.translate(-Math.round(X), -Math.round(Y)); drawWorldTree(g, (tx + ty) % 2 ? 'midA' : 'midB', tx, ty, X, Y, t); g.restore();
      if (u >= 1 && Math.sin(t * 3 + tx) > 0.96) { g.fillStyle = '#fff8a0'; g.fillRect(X - 10, Y - 50, 2, 2); } return; }
    g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, X, Y - 1, 7, 2);
    if (u < 0.33) { g.fillStyle = '#2b4a2e'; g.fillRect(X - 1, Y - 8, 2, 7); g.fillStyle = '#5fbf5a'; g.fillRect(X - 4 + sw, Y - 10, 3, 2); g.fillRect(X + 1 + sw, Y - 11, 3, 2); g.fillStyle = '#9cf06a'; g.fillRect(X - 3 + sw, Y - 10, 1, 1); return; }
    g.fillStyle = '#5a3a1e'; g.fillRect(X - 1, Y - 18, 3, 17); g.fillStyle = '#7a4e28'; g.fillRect(X - 1, Y - 18, 1, 17);
    for (const [dx, dy, r] of [[-5, -18, 5], [5, -20, 5], [0, -25, 6]]) { g.fillStyle = '#2f6b34'; pxDisc(g, X + dx + sw, Y + dy, r); g.fillStyle = '#4c9a44'; pxDisc(g, X + dx + sw - 1, Y + dy - 1, r - 2); }
    g.fillStyle = '#9cf06a'; g.fillRect(X - 2 + sw, Y - 28, 2, 2);
  }
  // 잎 흔들림 그림 캐시: 흔들림을 0.25 단계로 나눠 나무 그림마다 한 번만 만들어 둠 (예전엔 나무 하나에 2줄씩 수십 번 그려서 느렸음)
  function swayFrame(T2, sw, base) { const q = Math.round(sw * 4) / 4, c0 = T2.sway || (T2.sway = {}); let c = c0[q]; if (c) return c; const im = T2.im;
    c = document.createElement('canvas'); c.width = im.width + 8; c.height = im.height; const cg = c.getContext('2d'); cg.imageSmoothingEnabled = false;
    for (let sy = 0; sy < im.height; sy += 2) { const k = sy >= base ? 0 : (base - sy) / base, o = Math.round(q * k * k); /* 2칸씩 잘게: 위로 갈수록 조금씩 더 휘어서 이음매 없음, 줄기는 고정 */
      cg.drawImage(im, 0, sy, im.width, Math.min(2, im.height - sy), 4 + o, sy, im.width, Math.min(2, im.height - sy)); }
    return (c0[q] = c); }
  function drawWorldTree(g, k, tx, ty, X, Y, t) {
    if (!worldTrees()) { spr(g, k, X, Y); return; }
    const set = k === 'treeA' || k === 'treeB' ? WT.big : WT.mid, T2 = set[Math.floor(hash(tx, ty, 13) * set.length)], im = T2.im, w = im.width * 2, h = im.height * 2;
    const [sk, len, al] = sunShadow();
    g.save(); g.globalAlpha = al; g.translate(Math.round(X), Math.round(Y)); g.transform(1, 0, sk, len, 0, 0); g.scale(1, -1); g.drawImage(T2.sil, -w / 2, -h, w, h); g.restore();
    const ti = ty * W + tx, gt = GROW.get(ti); let gsc = 1; if (gt != null) { const gu = (performance.now() - gt) / 900; if (gu >= 1) GROW.delete(ti); else { gsc = 0.15 + 0.85 * (1 - Math.pow(1 - gu, 3)); g.save(); g.translate(Math.round(X), Math.round(Y)); g.scale(gsc, gsc); g.translate(-Math.round(X), -Math.round(Y));
      for (let n = 0; n < 10; n++) { g.fillStyle = n % 2 ? '#9cf06a' : '#fff8a0'; g.globalAlpha = 1 - gu; g.fillRect(Math.round(X + (hash(n, ti, 6) - 0.5) * w), Math.round(Y - hash(n, ti, 7) * h), 3, 3); } g.globalAlpha = 1; } } // 다시 자라는 나무: 작게 시작해 쑥 커짐
    const sw = Math.sin(t * 1.4 + tx * 0.7 + ty * 1.3) * 3, base = Math.round(im.height * 0.6), pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.drawImage(swayFrame(T2, sw, base), Math.round(X - w / 2) - 8, Math.round(Y - h), w + 16, h); // 흔들림 단계 그림 (한 번에)
    { const fu = FROST.get(ti); if (fu != null) { if (performance.now() > fu) FROST.delete(ti); else { if (!T2.frost) { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const fg = c.getContext('2d'); fg.drawImage(im, 0, 0); fg.globalCompositeOperation = 'source-atop'; fg.fillStyle = 'rgba(225,245,255,0.62)'; fg.fillRect(0, 0, c.width, c.height); T2.frost = c; } // 서리: 하얗게 덮이고 끝날 무렵 서서히 녹음
      g.globalAlpha = Math.min(1, (fu - performance.now()) / 2500); g.drawImage(T2.frost, Math.round(X - w / 2), Math.round(Y - h), w, h); g.globalAlpha = 1; } } }
    g.imageSmoothingEnabled = pv; if (gsc !== 1) g.restore();
  }
  // 나무 쓰러짐: 베인 나무가 플레이어 반대쪽으로 점점 빠르게 넘어가 → 쿵(살짝 튐 + 나뭇잎·나무 조각·먼지) → 스르르 사라짐
  const FALLING = [], DROPS = [];
  const FROST = new Map(), GROW = new Map(); // 서리 앉은 나무 (끝 시각) · 다시 자라는 나무 (시작 시각)
  function treeFall(i, how) { const tx = i % W, ty = Math.floor(i / W), k = treeAt(tx, ty); if (!k) return;
    const x = tx * TILE + 16, y = ty * TILE + 30, dir = x >= player.x ? 1 : -1; FALLING.push({ i, k, tx, ty, x, y, dir, how: how || 'chop', t0: performance.now(), fx: null }); FROST.delete(i); if (FALLING.length > 12) FALLING.shift(); }
  function drawGoneTree(g, f, X, Y, t) { // 불·바람·어둠으로 사라지는 나무
    const set = f.k === 'treeA' || f.k === 'treeB' ? WT.big : WT.mid, T2 = worldTrees() ? set[Math.floor(hash(f.tx, f.ty, 13) * set.length)] : null, im = T2 && T2.im, w = im ? im.width * 2 : 64, h = im ? im.height * 2 : 90, pv = g.imageSmoothingEnabled;
    const body = (alpha, sx, sy, rot, dark) => { if (!im) return; g.save(); g.globalAlpha = alpha; g.translate(Math.round(X), Math.round(Y)); g.rotate(rot); g.scale(sx, sy); g.imageSmoothingEnabled = false; g.drawImage(im, -w / 2, -h, w, h);
      if (dark > 0) { g.globalAlpha = alpha * dark; g.globalCompositeOperation = 'source-atop'; g.drawImage(T2.sil, -w / 2, -h, w, h); } g.restore(); g.imageSmoothingEnabled = pv; };
    const u = Math.min(1, t / 1600);
    if (f.how === 'burn') { body(1 - Math.max(0, u - 0.55) / 0.45, 1 - u * 0.35, 1 - u * 0.6, 0, Math.min(1, u * 1.6)); // 검게 타며 줄어듦
      for (let n = 0; n < 26; n++) { const ph = (n * 0.137 + t / 650) % 1, px = X + (hash(n, f.i, 3) - 0.5) * w * 0.8 * (1 - u * 0.4), py = Y - ph * h * (1 - u * 0.5), r = (1 - ph) * 5 + 2;
        g.globalAlpha = (1 - ph) * (1 - Math.max(0, u - 0.7) / 0.3); g.fillStyle = ph < 0.3 ? '#fff2a0' : ph < 0.6 ? '#ff9a2a' : '#c8401a'; g.fillRect(Math.round(px - r / 2), Math.round(py - r / 2), Math.ceil(r), Math.ceil(r)); }
      if (u > 0.5) { g.globalAlpha = Math.min(1, (u - 0.5) * 3) * (1 - Math.max(0, u - 0.85) / 0.15); g.fillStyle = '#3a3330'; ell(g, X, Y - 3, 16, 5); g.fillStyle = '#ff7a2a'; g.fillRect(X - 4, Y - 5, 2, 2); g.fillRect(X + 5, Y - 4, 2, 2); } // 재
      g.globalAlpha = 1; return; }
    if (f.how === 'wind') { const e = u * u; body(1 - u, 1 - u * 0.5, 1 - u * 0.5, f.dir * e * 6, 0); g.save(); g.translate(f.dir * e * 120, -e * 160); g.restore(); // 빙글 돌며 날아감
      for (let n = 0; n < 14; n++) { const a = n / 14 * 6.28 + t / 180, r = 18 + u * 50; g.globalAlpha = (1 - u) * 0.8; g.fillStyle = n % 2 ? '#8ccf52' : '#e8f2e0'; g.fillRect(Math.round(X + Math.cos(a) * r), Math.round(Y - h * 0.4 + Math.sin(a) * r * 0.5 - u * 60), 3, 2); } g.globalAlpha = 1; return; }
    if (f.how === 'break') { if (!im) return; const step = 4; g.save(); g.imageSmoothingEnabled = false; // 보랏빛 조각으로 흩어짐
      for (let sy2 = 0; sy2 < im.height; sy2 += step) for (let sx2 = 0; sx2 < im.width; sx2 += step) { const r = hash(sx2, sy2, f.i), lu = Math.max(0, (u - r * 0.5) / 0.5); if (lu >= 1) continue;
        g.globalAlpha = 1 - lu; g.drawImage(im, sx2, sy2, step, step, Math.round(X - w / 2 + sx2 * 2 + (r - 0.5) * 40 * lu), Math.round(Y - h + sy2 * 2 - lu * 50 * (0.5 + r)), step * 2, step * 2); }
      g.globalAlpha = 0.6 * (1 - u); g.fillStyle = '#b57bff'; for (let n = 0; n < 12; n++) g.fillRect(Math.round(X + (hash(n, 9, f.i) - 0.5) * w), Math.round(Y - hash(n, 8, f.i) * h - u * 40), 3, 3); g.restore(); g.globalAlpha = 1; return; }
  }
  function drawFallingTree(g, f, X, Y, now) {
    const t = now - f.t0; if (t > 1700) return false;
    if (f.how === 'burn' || f.how === 'wind' || f.how === 'break') { drawGoneTree(g, f, X, Y, t); return true; }
    if (f.how === 'bolt' && t < 260) { g.save(); g.globalAlpha = 1 - t / 260; g.strokeStyle = '#fff6b0'; g.lineWidth = 4; g.beginPath(); let bx = X, by = Y - 400; g.moveTo(bx, by); for (let n = 0; n < 8; n++) { bx = X + (hash(n, f.i, 5) - 0.5) * 40; by += 50; g.lineTo(bx, by); } g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#ffffff'; g.stroke(); g.restore(); } // 번개가 내리꽂힘
    let ang = 0, a = 1;
    if (t < 140) ang = Math.sin(t / 140 * Math.PI * 3) * 0.035 * f.dir; // 금 가는 떨림
    else if (t < 860) { const u = (t - 140) / 720; ang = f.dir * Math.PI / 2 * Math.pow(u, 2.3); }
    else if (t < 1020) ang = f.dir * (Math.PI / 2 - 0.09 * Math.sin(Math.PI * (t - 860) / 160)); // 쿵 하고 살짝 튐
    else { ang = f.dir * Math.PI / 2; a = Math.max(0, 1 - (t - 1020) / 680); }
    if (t >= 860 && !f.fx) { f.fx = []; SND.play('place', 0.7); const set = f.k === 'treeA' || f.k === 'treeB' ? WT.big : WT.mid, T2 = worldTrees() && set[Math.floor(hash(f.tx, f.ty, 13) * set.length)], len = T2 ? T2.im.height * 2 : 80;
      for (let n = 0; n < 34; n++) { const along = Math.random(), kind = n < 18 ? 'leaf' : n < 26 ? 'chip' : 'dust';
        f.fx.push({ kind, x: f.dir * along * len * 0.95, y: -4 - Math.random() * 10, vx: (Math.random() - 0.5) * (kind === 'dust' ? 30 : 90), vy: kind === 'dust' ? -10 - Math.random() * 15 : -60 - Math.random() * 90, r: kind === 'dust' ? 4 + Math.random() * 5 : 2 + Math.random() * 2, c: kind === 'leaf' ? ['#3f8f3a', '#5fae3e', '#8ccf52', '#2d6e33'][n % 4] : kind === 'chip' ? ['#8a5a2e', '#b07a42', '#5e3a1c'][n % 3] : '#e8dcc0', spin: Math.random() * 6 }); } }
    const set = f.k === 'treeA' || f.k === 'treeB' ? WT.big : WT.mid, T2 = worldTrees() ? set[Math.floor(hash(f.tx, f.ty, 13) * set.length)] : null;
    g.save(); g.globalAlpha = a; g.translate(Math.round(X), Math.round(Y)); g.rotate(ang); g.scale(1, 1 - 0.12 * Math.abs(Math.sin(ang)));
    if (T2) { const im = T2.im, w = im.width * 2, h = im.height * 2, pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im, -w / 2, -h, w, h); g.imageSmoothingEnabled = pv; } else spr(g, f.k, 0, 0);
    g.restore();
    if (f.fx) { const dt = (t - 860) / 1000; for (const p of f.fx) { // 나뭇잎·조각은 튀었다 떨어지고, 먼지는 퍼지며 옅어짐
        const px = X + p.x + p.vx * dt, py = Y + p.y + (p.kind === 'dust' ? p.vy * dt : Math.min(10, p.vy * dt + 260 * dt * dt)), al = Math.max(0, (p.kind === 'dust' ? 0.35 : 1) * (1 - dt / 0.84));
        if (al <= 0) continue; g.globalAlpha = al; g.fillStyle = p.c;
        if (p.kind === 'dust') { g.beginPath(); g.arc(px, py, p.r * (1 + dt * 2.2), 0, 7); g.fill(); }
        else { g.save(); g.translate(px, py); g.rotate(p.spin + dt * 9); g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); g.restore(); } }
      g.globalAlpha = 1; }
    return true; }
  function spr(g, name, cx, bottom, k = 2) { const [x, y, w, h] = SP[name]; g.drawImage(ART.village, x, y, w, h, Math.round(cx - w * k / 2), Math.round(bottom - h * k), w * k, h * k); }

  // 캐릭터: 16px 칸, 열 = 방향(아래·위·왼쪽·오른쪽), 행 = 걷기 프레임. 팀/꾸미기 색은 색상 회전으로.
  const CHARS = { cols: 10, names: ['NinjaBlue'] };   // assets/na/chars.json
  const USER = { chars: [], animals: [], monsters: [] }; // assets/user/users.json (동아리 제공 캐릭터, 앞번호)
  const charCount = () => USER.chars.length + CHARS.names.length;
  const userTint = new Map();
  function userSprite(k, hi) {
    const key = k + ':' + hi; let cv = userTint.get(key); if (cv) return cv;
    const im = ART['u_' + k]; cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const g = cv.getContext('2d'); g.drawImage(im, 0, 0); hueShift(g, cv.width, cv.height, HUES[hi] || 0);
    userTint.set(key, cv); return cv;
  }
  const HUES = [0, 50, 110, 170, 230, 300];
  const sheets = new Map();
  // 피부색 팔레트 (0 = 원래 색)
  const SKINS_PAL = [null, '#ffe2c8', '#f7c9a2', '#e9a879', '#cf8c5c', '#a86a42', '#7a4a2c', '#9edb86', '#a9d6ff'];
  const SKIN_NAME = ['원래', '밝은', '살구', '복숭아', '구릿빛', '갈색', '진갈색', '연두', '하늘'];
  function charSheet(c, hi, sk = 0) {
    const key = c + ':' + hi + ':' + sk; let cv = sheets.get(key); if (cv) return cv;
    c = Math.max(0, Math.min(CHARS.names.length - 1, c | 0));
    cv = document.createElement('canvas'); cv.width = 64; cv.height = 112;
    const g = cv.getContext('2d'); g.drawImage(ART.chars, (c % CHARS.cols) * 64, Math.floor(c / CHARS.cols) * 112, 64, 112, 0, 0, 64, 112);
    hueShift(g, cv.width, cv.height, HUES[hi] || 0, SKINS_PAL[sk] || null);
    sheets.set(key, cv); return cv;
  }
  function hueShift(g, w, h, deg, skin) { // 옷 색 바꾸기 (피부 픽셀은 빼고) + 피부색 바꾸기
    const sk = skin && [parseInt(skin.slice(1, 3), 16), parseInt(skin.slice(3, 5), 16), parseInt(skin.slice(5, 7), 16)];
    if (deg || sk) {
      const d = g.getImageData(0, 0, w, h), px = d.data;
      for (let i = 0; i < px.length; i += 4) {
        if (!px[i + 3]) continue;
        const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, dd = mx - mn;
        if (dd < 0.12) continue; // 회색·검정·흰색(얼굴, 윤곽)은 그대로
        const sat = dd / (1 - Math.abs(2 * l - 1));
        let hh = mx === r ? ((gg - b) / dd) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4;
        const h0 = (hh * 60 + 360) % 360, isSkin = h0 >= 12 && h0 <= 42 && sat >= 0.25 && sat <= 0.9 && l >= 0.5 && l <= 0.9; // 살구·주황빛 = 피부
        if (isSkin) { if (sk) { const k = l / 0.72; px[i] = Math.min(255, sk[0] * k); px[i + 1] = Math.min(255, sk[1] * k); px[i + 2] = Math.min(255, sk[2] * k); } continue; }
        if (!deg) continue;
        hh = (hh * 60 + deg + 360) % 360;
        const C = (1 - Math.abs(2 * l - 1)) * sat, X = C * (1 - Math.abs((hh / 60) % 2 - 1)), m = l - C / 2;
        const [r1, g1, b1] = hh < 60 ? [C, X, 0] : hh < 120 ? [X, C, 0] : hh < 180 ? [0, C, X] : hh < 240 ? [0, X, C] : hh < 300 ? [X, 0, C] : [C, 0, X];
        px[i] = (r1 + m) * 255; px[i + 1] = (g1 + m) * 255; px[i + 2] = (b1 + m) * 255;
      }
      g.putImageData(d, 0, 0);
    }
  }
  // 제단: 수정 신전(towers.png 3행 10~12열, 3프레임)을 속성 색으로
  const TYPE_HUE = { 기하: 135, 대수: -95, 확통: 45, 미적분: 185, 수열: -60, 논리: 95 };
  const altarCache = {};
  function altarSheet(type) {
    if (altarCache[type]) return altarCache[type];
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 32;
    const g = cv.getContext('2d'); g.drawImage(ART.towers, 288, 64, 96, 32, 0, 0, 96, 32);
    hueShift(g, 96, 32, TYPE_HUE[type] || 0);
    return (altarCache[type] = cv);
  }
  const CH_K = 3; // 16px → 48px
  function drawSprite(g, x, y, look, t, moving, face, atk) {
    if (look.red) { g.fillStyle = look.red >= 2 ? 'rgba(230,20,50,0.85)' : 'rgba(235,50,70,0.6)'; ell(g, x, y, 24, 9); g.fillStyle = 'rgba(120,0,20,0.5)'; ell(g, x, y, 15, 5); } // 체포당한 사람은 그림자가 빨갛게 (2번이면 더 진하게)
    else { g.fillStyle = 'rgba(0,0,0,0.22)'; ell(g, x, y, 15, 5); }
    if (look.me) { g.strokeStyle = '#ffd23f'; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); g.ellipse(x, y, 20, 7, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    const c = look.char | 0;
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    if (c < USER.chars.length) {
      // 동아리 캐릭터: 한 장짜리 그림 → 걸을 때 통통 튀고, 왼쪽으로 가면 좌우 뒤집기
      const im = userSprite(USER.chars[c], look.hue | 0);
      const k = 2, w = im.width * k, h = im.height * k;
      const ph = Math.floor(t * 9 + (look.seed || 0)) % 2;
      const bob = moving ? (ph ? 3 : 0) : Math.round(Math.sin(t * 2 + (look.seed || 0)) * 0.6);
      g.save(); g.translate(Math.round(x), Math.round(y + 2 - bob));
      if (face === 2) g.scale(-1, 1);
      if (moving && ph) g.rotate(face === 2 ? 0.06 : -0.06);
      g.drawImage(im, -Math.round(w / 2), -h, w, h);
      g.restore();
    } else {
      const sheet = charSheet(c - USER.chars.length, look.hue | 0, look.sk | 0);
      const row = atk ? 4 : moving ? (Math.floor(t * 8 + (look.seed || 0)) % 4) : 0; // 4번 줄 = 공격 동작
      g.drawImage(sheet, (face | 0) * 16, row * 16, 16, 16, Math.round(x - 8 * CH_K), Math.round(y - 16 * CH_K + 2), 16 * CH_K, 16 * CH_K);
      if (look.hat) drawHat(g, x, y - 16 * CH_K + 2 + CH_K * 3, look.hat, CH_K, face === 2); // 머리 장식
    }
    g.imageSmoothingEnabled = prev;
  }
  // 머리 장식 (어몽어스처럼 모자를 씀) — 직접 그린 도트, 아래쪽이 머리 꼭대기에 닿게
  const HAT_PAL = { Y: '#ffd84d', O: '#b8862b', R: '#e8423c', B: '#5b9cf0', W: '#ffffff', K: '#2b2340', k: '#4a3f5e', P: '#ff7fb1', p: '#c94a8a', G: '#5fbf6a', g: '#3f9a52', V: '#8a5fd6', v: '#5a3fa0', C: '#3d6fd6', c: '#2a4fa8', S: '#f4f8ff', s: '#cfd8ea', N: '#d6455b', n: '#a8303f', T: '#c98a4a' };
  const HATS = {
    crown: { name: '왕관', px: ['Y...YY...Y', 'YY.YYYY.YY', 'YYYYYYYYYY', 'YRYYBYYRYY', 'OOOOOOOOOO'] },
    party: { name: '파티 모자', px: ['...W...', '...P...', '..PPY..', '..YPP..', '.PPPYP.', '.PYPPP.', 'PPPPYPP', 'OOOOOOO'] },
    tophat: { name: '실크햇', px: ['..KKKKKK..', '..KkKKKK..', '..KkKKKK..', '..NNNNNN..', '..KKKKKK..', 'KKKKKKKKKK'] },
    cap: { name: '야구 모자', flip: true, px: ['..CCCCCC..', '.CCCWWCCC.', '.CCCCCCCC.', 'ccccccccccccc'] },
    beanie: { name: '털모자', px: ['....WW....', '..NNNNNN..', '.NNNNNNNN.', '.NnNnNnNn.', 'WWWWWWWWWW'] },
    flower: { name: '꽃핀', flip: true, px: ['.......PP...', '......PYYP..', '.......PP...', '............'] },
    bow: { name: '리본', px: ['PP.....PP', 'PPP.p.PPP', 'PPPpppPPP', 'PPP.p.PPP', 'PP.....PP'] },
    horns: { name: '악마 뿔', px: ['N..........N', 'NN........NN', '.NN......NN.', '.nN......Nn.'] },
    halo: { name: '천사 고리', lift: 4, px: ['..YYYYYY..', '.Y......Y.', '..YYYYYY..'] },
    wizard: { name: '마법사 모자', px: ['......V...', '.....VV...', '....VVV...', '....VYV...', '...VVVVV..', '...VVVYV..', '..VVVVVVV.', 'vvvvvvvvvv'] },
    sprout: { name: '새싹', px: ['GG.GG', 'GGgGG', '..g..', '..g..'] },
    cat: { name: '고양이 귀', px: ['K..........K', 'KK........KK', 'KPK......KPK', 'KKK......KKK'] },
    chef: { name: '요리사 모자', px: ['.SSSSSSS.', 'SSSsSSsSS', 'SSSSSSSSS', '.SSSSSSS.', '.sSSSSSs.', '.SSSSSSS.'] },
    viking: { name: '바이킹 투구', px: ['S..........S', 'SS..TTTT..SS', '.STTTTTTTTS.', '..TTTTTTTT..', '..OOOOOOOO..'] },
  };
  for (const k in HATS) HATS[k].cv = pxRows(HATS[k].px, HAT_PAL);
  function drawHat(g, x, top, id, k, flip) { const H = HATS[id]; if (!H || !H.cv) return; const w = H.cv.width * k, hh = H.cv.height * k, p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.save(); g.translate(Math.round(x), Math.round(top + 2 * k - (H.lift || 0) * k)); if (flip && H.flip) g.scale(-1, 1); g.drawImage(H.cv, Math.round(-w / 2), -hh, w, hh); g.restore(); g.imageSmoothingEnabled = p; }
  const faceOf = (dx, dy, prev) => (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) ? prev : (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 1 : 0));

  // ------------------------------------------------------------ 바닥 청크
  const chunks = new Map();
  let chunkBudget = 0;

  // 칸이 바뀌면 그 칸이 들어 있는 청크만 바로 다시 그린다 (깜빡임 없게)
  const staleChunks = new Map();
  const PICKED = new Map(); const pickedNow = (i) => MPRules.stillPicked(PICKED.get(i)); let REGEN_AT = MPRules.lastRegen(); setInterval(() => { const r = MPRules.lastRegen(); if (r !== REGEN_AT) { REGEN_AT = r; PICKED.clear(); invalidateChunks(); if (player.scene === 'ground' && !TITLE.on) toast('🌿 풀과 꽃이 다시 자랐어요'); } }, 30000); // 뜯은 풀·꽃 (다시 자랄 때까지 안 보임)
  // 바닥 재료 (나뭇가지·돌멩이·잡초): 주운 칸 → 시각 (10분 뒤 다시 생김) · 캔 산 칸 → 시각 (3분 쉼, 금 간 모습)
  const BIT_AT = new Map(), ROCK_AT = new Map(); const bitGoneC = (i) => MPRules.bitGone(BIT_AT.get(i));
  function bitPicked(i, at, quiet) { BIT_AT.set(i, at); if (!quiet) dirtyTile(i); setTimeout(() => { if (!bitGoneC(i)) dirtyTile(i); }, Math.max(0, at + MPRules.BIT_MIN * 60e3 - Date.now()) + 800); }
  const BIT_CV = (() => { // 16칸 안쪽 도트 그림 + 테두리 #2b2340 자동
    const art = { twig: ['..........d.', '.........dm.', '........dh..', '.......dh...', '...d..dh....', '....ddh.....', '....dh......', '...dh.......', '..dh........', '.dh.........'],
      pebble: ['....llll....', '..llllllgg..', '.lllllggggg.', 'llllggggggdd', 'lggggggggddd', '.ggggggdddd.', '..dddddddd..'],
      weed: ['....g.....', '.g..g..g..', '.gg.g.gg..', '..gLgLg...', '..gggggg..', '.ddgggdd..'],
      thread: ['...llll...', '..lmllml..', '.lmllmllm.', '.llmllmll.', '.lmllmllm.', '..lmllml..', '...llll.mm', '.........m'],
      sapling: ['.gg...gg.', 'gLgg.gLgg', '.ggg.ggg.', '...gdg...', '....d....', '....d....', '.bbbbbbb.'] };
    const col = { d: '#7a4e24', m: '#9a6a35', h: '#c98c4a', l: '#d4d0e0', g: '#9a96aa', L: '#a8e888' }, wcol = { g: '#5fbf5a', d: '#2f7a3a', L: '#a8e888', b: '#7a4e24' }, tcol = { l: '#e4ecb0', m: '#a8b060' }, out = {};
    for (const [k, rows] of Object.entries(art)) { const w = rows[0].length + 2, h = rows.length + 2, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
      const at = (x, y) => (rows[y - 1] || '')[x - 1] || '.';
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const ch = at(x, y); if (ch !== '.') { g.fillStyle = (k === 'weed' || k === 'sapling' ? wcol : k === 'thread' ? tcol : k === 'pebble' && ch === 'd' ? { d: '#6d6880' } : col)[ch] || col[ch]; g.fillRect(x, y, 1, 1); }
        else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => at(x + a, y + b) !== '.')) { g.fillStyle = '#2b2340'; g.fillRect(x, y, 1, 1); } }
      out[k] = c; }
    return out; })();
  const HOLE_CV = (() => { // 삽으로 판 구덩이 (16칸 도트 → 2배)
    const rows = ['................', '................', '..c.............', '.cc..mmmmmm.....', '...mmhhhhhhmm...', '..mhhddddddhhm..', '..mhddkkkkddhm..', '.mhddkkkkkkddhm.', '.mhddkkkkkkddhm.', '..mhddkkkkddhm..', '..mmhhddddhhmm..', '....mmhhhhmm.cc.', '......mmmm..ccc.', '................', '................', '................'];
    const col = { c: '#a8723e', m: '#8a5a30', h: '#6e4422', d: '#4a2c16', k: '#2a180c' }, c = document.createElement('canvas'); c.width = 16; c.height = 16; const g = c.getContext('2d');
    rows.forEach((r, y) => [...r].forEach((ch, x) => { if (col[ch]) { g.fillStyle = col[ch]; g.fillRect(x, y, 1, 1); } })); return c; })();
  function drawBit(g, k, px, py, x, y) { const c = BIT_CV[k]; if (!c) return; if (k === 'pebble') { g.drawImage(c, px + 16 - c.width, py + 18 - c.height, c.width * 2, c.height * 2); return; } const ox = Math.round((hash(x, y, 29) - 0.5) * 10), oy = Math.round((hash(x, y, 31) - 0.5) * 6); g.drawImage(c, px + 16 - c.width + ox, py + 28 - c.height * 2 + oy, c.width * 2, c.height * 2); }
  function drawRocks(g) { const t0 = Date.now(); for (const [i, at] of ROCK_AT) { const left = MPRules.MINE_REST - (t0 - at); if (left <= 0) { ROCK_AT.delete(i); continue; } // 금 간 바위 (3분 쉼)
      const x = (i % W) * TILE, y = Math.floor(i / W) * TILE; g.globalAlpha = Math.min(1, left / 20000) * 0.85; g.fillStyle = '#2b2340';
      for (const [a, b, w2, h2] of [[15, 6, 2, 6], [13, 11, 2, 5], [16, 13, 2, 4], [11, 15, 2, 4], [18, 16, 4, 2], [9, 18, 2, 4], [21, 17, 2, 5]]) g.fillRect(x + a, y + b, w2, h2);
      g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x + 17, y + 7, 1, 5); g.globalAlpha = 1; } }
  function dirtyTile(i) {
    const x = i % W, y = Math.floor(i / W), keys = new Set();
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) keys.add(Math.floor((x + dx * 3) / CHUNK) + ',' + Math.floor((y + dy * 3) / CHUNK));
    for (const k of keys) if (chunks.has(k)) { const [ci, cj] = k.split(',').map(Number); chunks.set(k, renderChunk(ci, cj)); }
  }
  // 땅 주인이 바뀌었을 때: 새로 그리는 동안엔 이전 그림을 그대로 보여 준다
  function invalidateChunks() { for (const [k, c] of chunks) staleChunks.set(k, c); chunks.clear(); while (staleChunks.size > 80) staleChunks.delete(staleChunks.keys().next().value); }
  function getChunk(ci, cj) {
    const k = ci + ',' + cj;
    let c = chunks.get(k);
    if (c) { chunks.delete(k); chunks.set(k, c); return c; }
    if (chunkBudget <= 0) return staleChunks.get(k) || null;
    chunkBudget--;
    c = renderChunk(ci, cj);
    chunks.set(k, c); staleChunks.delete(k);
    if (chunks.size > 64) chunks.delete(chunks.keys().next().value);
    return c;
  }

  const GRASS = ['#9fd88a', '#a5db90', '#9ad485'];
  const FOREST_G = ['#8acb77', '#86c773'];
  const SAND = ['#ecdcb4', '#e8d6aa'];

  // ------------------------------------------------------------ 새 해변: 해변 그림의 색 (물 5단계 + 거품 2 + 모래 3). 2px 칸 = 도트 1칸
  const BEACH = { foam: [252, 252, 252], foam2: [189, 238, 242], w1: [122, 228, 204], w2: [109, 220, 203], w3: [84, 188, 212], w4: [68, 169, 211], w5: [58, 130, 203], wet: [222, 172, 96], sand: [252, 206, 102], sand2: [246, 192, 93], sand3: [227, 166, 80], line: [28, 113, 107] };
  const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const isLand = (a, b) => { const q = tileAt(a, b); return q !== T.WATER && q !== T.VOID; };
  const depthCache = new Map();
  function waterDepth(x, y) { // 이 칸에서 가장 가까운 땅까지 거리 (칸, 최대 4.5). 땅이면 0
    if (isLand(x, y)) return 0; const k = y * W + x; let v = depthCache.get(k); if (v != null) return v; v = 4.5;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (isLand(x + dx, y + dy)) { const d = Math.hypot(dx, dy); if (d < v) v = d; }
    if (depthCache.size > 200000) depthCache.clear(); depthCache.set(k, v); return v; }
  const isGrassy = (a, b) => { const q = tileAt(a, b); return q === T.GRASS || q === T.FOREST; };
  const texPx = {}; function texPixel(key, wx, wy) { let T2 = texPx[key]; if (!T2) { const im = ART[key], c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const q = c.getContext('2d'); q.drawImage(im, 0, 0); T2 = texPx[key] = { d: q.getImageData(0, 0, im.width, im.height).data, w: im.width, h: im.height }; } const i = (((wy >> 1) % T2.h) * T2.w + ((wx >> 1) % T2.w)) * 4; return [T2.d[i], T2.d[i + 1], T2.d[i + 2]]; }
  const grassPixel = (wx, wy) => texPixel('w_grass', wx, wy);
  const jag = (wx, wy, s = 0) => (hash(wx >> 1, wy >> 1, 71 + s) - 0.5) * 0.3 + (hash(wx >> 3, wy >> 3, 73 + s) - 0.5) * 0.35; // 도트식 들쭉날쭉: 2칸 단위 잡음 + 8칸 단위 덩어리 (매끈한 곡선 대신)
  const isForest = (a, b) => tileAt(a, b) === T.FOREST;
  function grassForestTile(x, y) { // 잔디 ↔ 숲 바닥: 모서리 비율 + 들쭉날쭉 + 체크무늬 디더로 섞기
    const [f00, f10, f01, f11] = cornerVal((a, b) => (isForest(a, b) ? 1 : 0), x, y);
    return tileImage((cx, cy) => { const u = (cx + 1) / TILE, v = (cy + 1) / TILE, wx = x * TILE + cx, wy = y * TILE + cy;
      const fv = f00 * (1 - u) * (1 - v) + f10 * u * (1 - v) + f01 * (1 - u) * v + f11 * u * v + jag(wx, wy, 1) + (BAY[((cy >> 1) & 3) * 4 + ((cx >> 1) & 3)] / 16 - 0.5) * 0.3;
      return fv > 0.5 ? texPixel('w_forest', wx, wy) : grassPixel(wx, wy); }); }
  const wave = (wx, wy) => 0.17 * Math.sin(wx * 0.045 + wy * 0.021) + 0.11 * Math.sin(wy * 0.06 - wx * 0.028) + 0.06 * Math.sin((wx + wy) * 0.13); // 이어지는 물결 (칸 경계에서 끊기지 않게 세계 좌표로)
  function tileImage(fill) { const id = new ImageData(TILE, TILE), d = id.data; for (let cy = 0; cy < TILE; cy += 2) for (let cx = 0; cx < TILE; cx += 2) { const c = fill(cx, cy); for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = ((cy + oy) * TILE + cx + ox) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; } } return id; }
  function cornerVal(f, x, y) { return [f(x - 1, y - 1) + f(x, y - 1) + f(x - 1, y) + f(x, y), f(x, y - 1) + f(x + 1, y - 1) + f(x, y) + f(x + 1, y), f(x - 1, y) + f(x, y) + f(x - 1, y + 1) + f(x, y + 1), f(x, y) + f(x + 1, y) + f(x, y + 1) + f(x + 1, y + 1)].map((v) => v / 4); }
  const SEA = [[0.3, [79, 183, 154]], [1.2, [23, 196, 170]], [2.2, [3, 196, 180]], [3.2, [10, 166, 192]], [4.5, [31, 98, 192]]]; // 영상 속 바다: 얕은 초록빛 청록 → 청록 → 파랑 (부드러운 그라데이션)
  function seaPixel(d, wx, wy) { let i = 1; while (i < SEA.length - 1 && d > SEA[i][0]) i++; const [a0, c0] = SEA[i - 1], [a1, c1] = SEA[i], k = Math.max(0, Math.min(1, (d - a0) / (a1 - a0)));
    if (SEA_MASK) { SEAD = d; const a = Math.round(255 * Math.max(0.5, Math.min(1, 1.15 - d * 0.14))); return (SEAHIT = [a, a, a]); } // 높이(깊이) 지도: 얕을수록 빛 그물이 진하게
    return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k)); }
  let SEA_MASK = false, SEAHIT = null, SEAD = 0, SEAREC = null, SHLV = -1, SHREC = null;
  function seaMaskTile(x, y) { SEA_MASK = true; const id = beachWaterTile(x, y); SEA_MASK = false; const d = id.data; for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 255; } return id; }
  // 움직이는 빛 그물: 물 무늬를 8장으로 조금씩 일렁이게 미리 만들어 두고 돌려 그림 (도트 1칸 단위 유지)
  const WAVE = { frames: null, P: 0 };
  function buildWaveFrames() { const P = ART.w_wsh.width, F = 8, src = []; for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const r = texPixel('w_wsh', x * 2, y * 2)[0]; src.push(r > 200 ? 3 : r > 150 ? 2 : r < 10 ? 0 : 1); }
    WAVE.P = P; WAVE.frames = [];
    for (let f = 0; f < F; f++) { const ph = (f / F) * Math.PI * 2, c = document.createElement('canvas'); c.width = c.height = P; const q = c.getContext('2d'), id = q.createImageData(P, P), d = id.data;
      for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const sx = (x + Math.round(1.6 * Math.sin(ph + (4 * Math.PI * y) / P)) + P) % P, sy = (y + Math.round(1.6 * Math.sin(ph + (4 * Math.PI * x) / P + 1.3)) + P) % P, v = src[sy * P + sx], i = (y * P + x) * 4;
        if (v >= 2) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = v === 3 ? 46 : 22; } else if (v === 0) { d[i + 3] = 16; } }
      q.putImageData(id, 0, 0); const big = document.createElement('canvas'); big.width = big.height = P * 2; const bq = big.getContext('2d'); bq.imageSmoothingEnabled = false; bq.drawImage(c, 0, 0, P * 2, P * 2);
      WAVE.frames.push(ctx.createPattern(big, 'repeat')); } }
  const waveTmp = document.createElement('canvas');
  function drawWaves(ts, chunkList) { if (!ART.w_wsh) return; const t = ts * 1000; /* 초 → ms */ if (!WAVE.frames) buildWaveFrames(); const pat = WAVE.frames[Math.floor(t / 170) % WAVE.frames.length], P2 = WAVE.P * 2, dr = 0; // 제자리에서 일렁임 (방향 흐름 없음)
    for (const [i, j, c] of chunkList) { if (!c || !c.seaMask) continue; const X = i * CPX, Y = j * CPX;
      if (c.seaFull) { pat.setTransform(new DOMMatrix().translate(dr % P2, (dr >> 1) % P2)); ctx.globalAlpha = 0.5; ctx.fillStyle = pat; ctx.fillRect(X, Y, CPX, CPX); ctx.globalAlpha = 1; continue; }
      if (waveTmp.width !== CPX) waveTmp.width = waveTmp.height = CPX; const wg = waveTmp.getContext('2d');
      wg.globalCompositeOperation = 'copy'; pat.setTransform(new DOMMatrix().translate(((dr - X) % P2 + P2) % P2, (((dr >> 1) - Y) % P2 + P2) % P2)); wg.fillStyle = pat; wg.fillRect(0, 0, CPX, CPX);
      wg.globalCompositeOperation = 'destination-in'; wg.drawImage(c.seaMask, 0, 0); wg.globalCompositeOperation = 'source-over'; ctx.drawImage(waveTmp, X, Y);
      if (c.seaD) { if (!c.crest) c.crest = buildCrests(c.seaD, i, j); ctx.drawImage(c.crest[Math.floor(t / 230) % c.crest.length], X, Y, CPX, CPX); }
      if (c.shoreL) { if (!c.swash) c.swash = buildSwash(c.shoreL); ctx.drawImage(c.swash[Math.floor(t / 200) % c.swash.length], X, Y, CPX, CPX); } } }
  function buildSwash(L) { const HN = CPX / 2, F = 18, out = [], W0 = seaPixel(0.4, 0, 0); SEA_MASK = false; // sin파로 파도가 젖은 모래 위를 올라갔다 내려감
    for (let f = 0; f < F; f++) { const s = 0.5 - 0.5 * Math.cos((f / F) * Math.PI * 2), reach = 0.43 + 0.18 * s, c = document.createElement('canvas'); c.width = c.height = HN; const q = c.getContext('2d'), id = q.createImageData(HN, HN), d = id.data;
      for (let k = 0; k < L.length; k++) { const l = L[k]; if (l < 0 || l > reach) continue; const i = k * 4;
        if (l > reach - 0.03) { d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 235; } else { d[i] = W0[0]; d[i + 1] = W0[1]; d[i + 2] = W0[2]; d[i + 3] = Math.round(200 * Math.min(1, (reach - l) / 0.08 + 0.35)); } }
      q.putImageData(id, 0, 0); out.push(c); } return out; }
  function buildCrests(D, ci, cj) { const HN = CPX / 2, F = 12, out = []; // 깊이 등고선 = 해안선과 평행한 줄 → 프레임마다 해안 쪽으로 밀려옴
    for (let f = 0; f < F; f++) { const c = document.createElement('canvas'); c.width = c.height = HN; const q = c.getContext('2d'), id = q.createImageData(HN, HN), d = id.data;
      for (let k = 0; k < D.length; k++) { const z = D[k]; if (z < 0.35 || z > 3.4) continue; const ph = (z * 0.85 + f / F) % 1; if (ph > 0.09) continue; const ax = ci * HN + (k % HN), ay = cj * HN + ((k / HN) | 0); if (hash(ax >> 3, ay >> 2, 97) < 0.22) continue;
        const i = k * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(150 * (1 - z / 3.4)); }
      q.putImageData(id, 0, 0); out.push(c); } return out; }
  const deepCache = {}; function deepTile(x, y) { const P = ART.w_wdp.width, n = P / (P % 16 ? (P % 8 ? 1 : 8) : 16), k = ((x % n) + '_' + (y % n)); /* 무늬 주기마다 반복되는 칸 그림을 한 번만 만들어 둠 */
    if (!deepCache[k]) { const c = document.createElement('canvas'); c.width = c.height = TILE; c.getContext('2d').putImageData(tileImage((cx, cy) => seaPixel(9, x * TILE + cx, y * TILE + cy)), 0, 0); deepCache[k] = c; } return deepCache[k]; }
  function beachWaterTile(x, y, own) {
    if (SEA_MASK) { const f0 = beachWaterFill(x, y); return tileImage((cx, cy) => { SEAHIT = null; SHLV = -1; f0(cx, cy); if (SEAHIT && SEAREC) SEAREC(cx, cy, SEAD); if (SHLV >= 0 && SHREC) SHREC(cx, cy, SHLV); return SEAHIT || [0, 0, 0]; }); }
    return tileImage(beachWaterFill(x, y, own)); }
  function beachWaterFill(x, y, own) {
    const [c00, c10, c01, c11] = cornerVal(waterDepth, x, y), [l00, l10, l01, l11] = cornerVal((a, b) => (isLand(a, b) ? 1 : 0), x, y), shore = l00 + l10 + l01 + l11 > 0;
    const sandy = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dy]) => tileAt(x + dx, y + dy) === T.SAND);
    return ((cx0, cy0) => { const cx = cx0 & ~1, cy = cy0 & ~1, u = (cx + 1) / TILE, v = (cy + 1) / TILE, wx = x * TILE + cx, wy = y * TILE + cy; // 2px 단위로 계산 → 도트 1칸씩 깔끔하게
      if (shore) { const lv = (l00 * (1 - u) * (1 - v) + l10 * u * (1 - v) + l01 * (1 - u) * v + l11 * u * v) * 1.25 + wave(wx, wy) * 0.4 + (hash(wx >> 3, wy >> 3, 73) - 0.5) * 0.18; /* 잔 점박이 없이 굵은 들쭉날쭉만 */ // 땅이 물 쪽으로 구불구불 튀어나옴 → 해안선이 칸 모양으로 안 보이게
        if (sandy && !SEA_MASK && lv > 0.41 && lv <= 0.6) return BEACH.wet; // 파도가 오르내리는 진한(젖은) 모래 띠
        if (sandy && SEA_MASK && lv > 0.41 && lv <= 0.6) { SHLV = lv; return BEACH.wet; }
        if (lv > 0.6) { if (own) return own(cx, cy); if (sandy) { const hh = hash(wx >> 1, wy >> 1, 61); return hh < 0.05 ? BEACH.sand2 : BEACH.sand; } return grassPixel(wx, wy); }
        if (lv > 0.54) return sandy ? BEACH.wet : BEACH.line; if (lv > 0.47) return BEACH.foam; if (lv > 0.41) return BEACH.foam2; } // 모래 → 젖은 모래 → 흰 거품 → 옅은 거품 → 물
      const d = c00 * (1 - u) * (1 - v) + c10 * u * (1 - v) + c01 * (1 - u) * v + c11 * u * v + wave(wx, wy) + (BAY[((cy >> 1) & 3) * 4 + ((cx >> 1) & 3)] / 16 - 0.5) * 0.14;
      if (ART.w_wsh) return d < 0.3 ? BEACH.foam2 : seaPixel(isLake(x, y) ? 2.3 + d * 1.0 : d, wx, wy); // 호수는 얕은 하늘색 없이 중간 깊이 색부터 // 물 그림의 빛 그물 무늬: 얕은 곳 청록 / 깊은 곳 파랑 (경계는 디더로 섞임)
      return d < 0.3 ? BEACH.foam2 : d < 1.1 ? BEACH.w1 : d < 1.5 ? BEACH.w2 : d < 2.0 ? BEACH.w3 : d < 2.7 ? BEACH.w4 : BEACH.w5; });
  }
  const nearSea = (x, y) => [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dy]) => !isLand(x + dx, y + dy));
  function beachSandTile(x, y) { return tileImage(beachSandFill(x, y)); }
  function beachSandFill(x, y) { // 모래 + 알갱이 + 잔디가 모래 위로 삐죽 넘어오는 가장자리 (어두운 청록 테두리)
    const [g00, g10, g01, g11] = cornerVal((a, b) => (isGrassy(a, b) ? 1 : 0), x, y), any = g00 + g10 + g01 + g11 > 0;
    return ((cx, cy) => { const wx = x * TILE + cx, wy = y * TILE + cy, hh = hash(wx >> 1, wy >> 1, 61);
      if (any) { const u = (cx + 1) / TILE, v = (cy + 1) / TILE, gv = (g00 * (1 - u) * (1 - v) + g10 * u * (1 - v) + g01 * (1 - u) * v + g11 * u * v) * 1.25 + wave(wx, wy) * 0.4 + jag(wx, wy, 2);
        if (gv > 0.5) return grassPixel(wx, wy); if (gv > 0.42) return BEACH.line; }
      return hh < 0.05 ? BEACH.sand2 : hh < 0.07 ? BEACH.sand3 : BEACH.sand; });
  }
  // 돌 고원 그림 (12/10): 절벽 = 엇갈린 돌벽돌 · 아래로 갈수록 어둡게 · 밑동 그림자 / 2단 위 = 이끼 낀 판석 / 1단 둘레 = 돌 턱 / 층계·계단 = 밝은 디딤판
  // 빛은 왼쪽 위에서: 오른쪽·아래로 그림자. 2px = 도트 1칸
  const CL = { s1: [128, 146, 150], s2: [106, 124, 131], s3: [84, 100, 110], s4: [60, 74, 86], line: [28, 44, 54], hi: [176, 190, 186], cap: [196, 204, 192] };
  const FL = { a: [170, 172, 156], b: [158, 162, 146], c: [146, 152, 138], hi: [200, 202, 184], dk: [118, 124, 114], line: [92, 98, 92], moss: [104, 146, 78], moss2: [84, 124, 64] };
  const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  function brickPx(wx, wy, k) { // 엇갈린 돌벽돌 (도트 기준 높이 5 · 너비 9~11)
    const dy = wy >> 1, course = Math.floor(dy / 5), iy = dy - course * 5, dx = (wx >> 1) + ((course & 1) ? 5 : 0) + Math.floor(hash(course, 0, 86) * 4), col = Math.floor(dx / 10), ix = dx - col * 10, sh = hash(col, course, 87);
    if (iy === 4) return dim(CL.line, k + 0.1); if (ix === 0) return dim(CL.s4, k); if (iy === 0) return dim(CL.hi, k * 0.95);
    if (ix === 9 || iy === 3) return dim(CL.s3, k);
    return dim(sh < 0.3 ? CL.s3 : sh < 0.72 ? CL.s2 : CL.s1, k);
  }
  function flagPx(wx, wy) { // 판석 (도트 7×7, 줄마다 엇갈림) + 틈 이끼
    const dy = wy >> 1, row = Math.floor(dy / 7), dx = (wx >> 1) + Math.floor(hash(row, 0, 88) * 7), col = Math.floor(dx / 7), ix = dx - col * 7, iy = dy - row * 7, h = hash(col, row, 89), m = hash(wx >> 1, wy >> 1, 90);
    if (ix === 0 || iy === 0) return m < 0.3 ? FL.moss2 : FL.line;
    if (hash(col >> 1, row >> 1, 91) < 0.22 && m < 0.45) return m < 0.2 ? FL.moss2 : FL.moss; // 이끼 덩이
    if (ix === 1 || iy === 1) return FL.hi; if (ix === 6 || iy === 6) return FL.dk;
    return h < 0.33 ? FL.a : h < 0.66 ? FL.b : FL.c;
  }
  function drawCliff(g, x, y, px, py) {
    const row = wallRow(x, y), h0 = hgt(x, y);
    if (row) { const stair = isStair(x, y), top = y - row + 1, upH = hgt(x, top - 1), bottom = wallRow(x, y + 1) !== row + 1, k = 1 - (row - 1) * 0.07;
      const endL = !wallRow(x - 1, y), endR = !wallRow(x + 1, y), cheekL = stair && !isStair(x - 1, y), cheekR = stair && !isStair(x + 1, y);
      g.putImageData(tileImage((cx, cy) => { const wx = x * TILE + cx, wy = y * TILE + cy;
        if (row === 1) { const lip = 6 + Math.round((hash(wx >> 1, 0, 84) - 0.5) * 4); // 윗단 모서리: 2단 = 돌 갓돌, 1단 = 잔디가 걸침
          if (upH >= 2 && !stair) { if (cy < 4) return CL.cap; if (cy < 6) return CL.line; }
          else if (cy < lip && !stair) return cy > lip - 3 && hash(wx >> 1, wy >> 1, 85) < 0.6 ? CL.line : grassPixel(wx, wy); }
        if (stair && !((cheekL && cx < 6) || (cheekR && cx >= TILE - 6))) { const ph = (cy + (row - 1) * TILE) & 7; // 계단 디딤판
          if ((cheekL && cx < 8) || (cheekR && cx >= TILE - 8)) return CL.line; return ph < 4 ? dim(FL.hi, k) : ph < 6 ? dim(CL.s2, k) : dim(CL.s4, k); }
        if (bottom && cy >= TILE - 4) return CL.line; if (bottom && cy >= TILE - 8) return dim(CL.s4, 0.9); // 밑동
        if ((endL && cx < 2) || (endR && cx >= TILE - 2)) return CL.line; // 절벽 끝 윤곽
        return brickPx(wx, wy, k); }), px, py);
      return; }
    // 절벽 바로 아래 땅: 그림자 (높은 절벽일수록 길게)
    const above = wallRow(x, y - 1); if (above && !isStair(x, y - 1)) { const big = above >= 3 ? 1.35 : 1; g.fillStyle = `rgba(16,24,36,${0.4 * big})`; g.fillRect(px, py, TILE, 6); g.fillStyle = `rgba(16,24,36,${0.24 * big})`; g.fillRect(px, py + 6, TILE, 8); g.fillStyle = `rgba(16,24,36,${0.1 * big})`; g.fillRect(px, py + 14, TILE, 10); }
    // 높은 칸 오른쪽 낮은 땅: 왼쪽 가장자리에 그림자 (빛이 왼쪽 위)
    if ((hgt(x - 1, y) > h0 && !wallRow(x - 1, y)) || (wallRow(x - 1, y) && !isStair(x - 1, y))) { const k2 = hgt(x - 1, y) - h0 >= 2 ? 1.4 : 1; g.fillStyle = `rgba(16,24,36,${0.34 * k2})`; g.fillRect(px, py, 8, TILE); g.fillStyle = `rgba(16,24,36,${0.16 * k2})`; g.fillRect(px + 8, py, 8, TILE); }
    if (!h0) return;
    if (h0 >= 2) g.putImageData(tileImage((cx, cy) => flagPx(x * TILE + cx, y * TILE + cy)), px, py); // 2단: 판석 바닥
    else { g.fillStyle = 'rgba(255,246,200,0.1)'; g.fillRect(px, py, TILE, TILE); } // 1단: 살짝 밝게
    const rp = rampAt(x, y);
    if (rp) { // 돌층계: 낮은 쪽으로 세 칸 디딤판
      g.putImageData(tileImage((cx, cy) => { const along = rp === 'n' ? cy : rp === 'e' ? TILE - 1 - cx : cx, across = rp === 'n' ? cx : cy, ph = along & 7, sideA = rampAt(...(rp === 'n' ? [x - 1, y] : [x, y - 1])) !== rp, sideB = rampAt(...(rp === 'n' ? [x + 1, y] : [x, y + 1])) !== rp;
        if ((sideA && across < 4) || (sideB && across >= TILE - 4)) return across < 2 || across >= TILE - 2 ? CL.line : CL.s3;
        const lvl = 0.86 + (along >> 3) * 0.05; return ph < 4 ? dim(FL.hi, lvl) : ph < 6 ? dim(CL.s2, lvl) : dim(CL.s4, lvl); }), px, py);
      return; }
    // 가장자리 돌 턱 (낮은 쪽이 북·서·동, 절벽 없는 곳)
    const curb = (sx, sy, cw, chh) => { for (let yy = 0; yy < chh; yy += 2) for (let xx = 0; xx < cw; xx += 2) { const c = brickPx(x * TILE + sx + xx, y * TILE + sy + yy, 1.02); g.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; g.fillRect(px + sx + xx, py + sy + yy, 2, 2); } };
    const lowN = hgt(x, y - 1) < h0 && !wallRow(x, y), lowW = hgt(x - 1, y) < h0 && !wallRow(x - 1, y), lowE = hgt(x + 1, y) < h0 && !wallRow(x + 1, y);
    const CW = 12; // 돌 턱 두께
    if (lowN) curb(0, 0, TILE, CW - 2); if (lowW) curb(0, 0, CW, TILE); if (lowE) curb(TILE - CW, 0, CW, TILE);
    g.fillStyle = 'rgb(176,190,186)'; if (lowN) g.fillRect(px + (lowW ? 2 : 0), py + 2, TILE - (lowW ? 2 : 0) - (lowE ? 2 : 0), 2); if (lowW) g.fillRect(px + 2, py + 2, 2, TILE - 2); // 빛 받는 윗면
    g.fillStyle = 'rgb(28,44,54)'; if (lowN) g.fillRect(px, py, TILE, 2); if (lowW) g.fillRect(px, py, 2, TILE); if (lowE) g.fillRect(px + TILE - 2, py, 2, TILE); // 바깥 윤곽
    g.fillStyle = 'rgba(16,24,36,0.25)'; if (lowN) g.fillRect(px + (lowW ? CW : 0), py + CW - 2, TILE - (lowW ? CW : 0) - (lowE ? CW : 0), 2); if (lowW) g.fillRect(px + CW, py + (lowN ? CW - 2 : 0), 2, TILE - (lowN ? CW - 2 : 0)); if (lowE) g.fillRect(px + TILE - CW - 2, py + (lowN ? CW - 2 : 0), 2, TILE - (lowN ? CW - 2 : 0)); // 안쪽 턱 그림자
  }
  // 넓은 들판 분위기 (좀비고에서 배운 '덩어리 리듬'): 11칸 크기 잡음으로 밝은 풀밭·짙은 풀밭·모래 언덕 무늬, 7칸 잡음으로 꽃밭·풀숲 무리
  const fieldN = (x, y, sc, salt) => { const gx = Math.floor(x / sc), gy = Math.floor(y / sc), sm = (t) => t * t * (3 - 2 * t), u = sm(x / sc - gx), v = sm(y / sc - gy), a = hash(gx, gy, salt), b = hash(gx + 1, gy, salt), c = hash(gx, gy + 1, salt), e = hash(gx + 1, gy + 1, salt); return (a + (b - a) * u) * (1 - v) + (c + (e - c) * u) * v; };
  function fieldTint(g, x, y, px, py, sand) { // 칸을 4×4로 나눠 부드럽게
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) { const fx = x + (sx + 0.5) / 4, fy = y + (sy + 0.5) / 4, v = fieldN(fx, fy, 11, 201) * 0.8 + fieldN(fx, fy, 4, 202) * 0.2;
      let c = null, a = 0; if (v > 0.58) { a = Math.min(0.16, (v - 0.58) * 0.9); c = sand ? '255,236,190' : '236,240,150'; } else if (v < 0.4) { a = Math.min(0.16, (0.4 - v) * 0.9); c = sand ? '150,96,40' : '16,58,44'; }
      if (c && a > 0.01) { g.fillStyle = `rgba(${c},${a.toFixed(3)})`; g.fillRect(px + sx * 8, py + sy * 8, 8, 8); } }
  }
  function meadowDots(g, x, y, px, py, bloom, mon) {
    const n = 2 + ((hash(x, y, 205) * 4) | 0), cols = mon ? ['#5b4a6e', '#7a6a58', '#3e3550'] : ['#fff6d8', '#ffe066', '#ffb3c7', '#c8b6ff'];
    for (let k = 0; k < n; k++) { const qx = px + 2 + ((hash(x * 5 + k, y, 206) * 14) | 0) * 2, qy = py + 4 + ((hash(x, y * 5 + k, 207) * 12) | 0) * 2;
      if (bloom) { g.fillStyle = cols[(hash(x, y, 208 + k) * cols.length) | 0]; g.fillRect(qx, qy, 2, 2); if (!mon) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(qx + 2, qy, 2, 2); } }
      else { g.fillStyle = mon ? 'rgba(40,30,50,0.45)' : 'rgba(30,80,40,0.55)'; g.fillRect(qx, qy, 2, 6); g.fillRect(qx + 2, qy + 2, 2, 4); g.fillStyle = 'rgba(160,210,110,0.5)'; g.fillRect(qx, qy, 2, 2); } }
  }
  // 산 = 높은 바위 지대 (12/10): 잡음 무늬 바위 + 갈라진 틈 + 이끼, 남쪽 가장자리는 바위 절벽 면(세로 결 · 어두운 밑동), 북쪽은 밝은 테, 옆은 윤곽선
  const MT = { a: [156, 134, 110], b: [138, 118, 98], c: [120, 102, 86], d: [100, 84, 72], hi: [192, 172, 142], line: [52, 40, 36], moss: [116, 146, 78], f1: [118, 98, 82], f2: [100, 82, 70], f3: [86, 70, 60] };
  let ROCK = null; // 돌덩이 무늬 128×128 도트 (8칸마다 반복, 이어 붙여도 이음새 없음) — 한 번만 계산
  function rockTex() { if (ROCK) return ROCK; const N = 128, S = 8, C = N / S; ROCK = new Uint8Array(N * N); const hh = (i, j, k) => hash(((i % C) + C) % C, ((j % C) + C) % C, k);
    for (let dy = 0; dy < N; dy++) for (let dx = 0; dx < N; dx++) { const gx = Math.floor(dx / S), gy = Math.floor(dy / S); let d1 = 1e9, d2 = 1e9, bx = 0, by = 0, bk = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = (gx + i) * S + hh(gx + i, gy + j, 231) * S, cy = (gy + j) * S + hh(gx + i, gy + j, 232) * S, d = (dx - cx) ** 2 + (dy - cy) ** 2; if (d < d1) { d2 = d1; d1 = d; bx = cx; by = cy; bk = hh(gx + i, gy + j, 233); } else if (d < d2) d2 = d; }
      const gap = Math.sqrt(d2) - Math.sqrt(d1), lit = (bx - dx) + (by - dy);
      ROCK[dy * N + dx] = gap < 0.5 ? 0 : gap < 1.2 ? 1 : lit > 3.2 ? 5 : lit < -3.6 ? 1 : bk > 0.62 ? 4 : bk > 0.3 ? 3 : 2; }
    return ROCK; }
  const ROCK_PAL = () => [MT.line, MT.d, MT.c, MT.b, MT.a, MT.hi];
  function drawMountain(g, x, y, px, py) {
    const open = (a, b) => tileAt(a, b) !== T.MOUNTAIN, oN = open(x, y - 1), oS = open(x, y + 1), oW = open(x - 1, y), oE = open(x + 1, y);
    const rk = rockTex(), pal = ROCK_PAL();
    g.putImageData(tileImage((cx, cy) => { const wx = x * TILE + cx, wy = y * TILE + cy;
      if (oS) { const top = TILE - 18 + Math.round((hash(wx >> 2, y, 221) - 0.5) * 6); if (cy >= top) { // 남쪽 바위 절벽 면
        if (cy >= TILE - 4) return MT.line; if (cy < top + 2) return MT.hi; const col = hash((wx + Math.floor(hash(0, wy >> 3, 222) * 4)) >> 3, y, 223); if (((wx + (wy >> 3)) & 7) === 0) return MT.line;
        return cy >= TILE - 8 ? MT.f3 : col < 0.33 ? MT.f1 : col < 0.7 ? MT.f2 : MT.f3; } }
      if (oN && cy < 4) return cy < 2 ? MT.line : MT.hi; if (oW && cx < 2) return MT.line; if (oE && cx >= TILE - 2) return MT.line; if (oW && cx < 4) return MT.hi;
      return pal[rk[((wy >> 1) & 127) * 128 + ((wx >> 1) & 127)]]; }), px, py);
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) { if ((oS && sy >= 2) || (oN && sy === 0)) continue; const fx = x + (sx + 0.5) / 4, fy = y + (sy + 0.5) / 4, v = fieldN(fx, fy, 3, 224), m = fieldN(fx, fy, 3.5, 227); // 능선 밝기 · 이끼
      if (m > 0.78) { g.fillStyle = 'rgba(96,140,64,0.16)'; g.fillRect(px + sx * 8, py + sy * 8, 8, 8); } else if (v > 0.6) { g.fillStyle = `rgba(255,236,200,${((v - 0.6) * 0.6).toFixed(3)})`; g.fillRect(px + sx * 8, py + sy * 8, 8, 8); } else if (v < 0.4) { g.fillStyle = `rgba(30,20,20,${((0.4 - v) * 0.7).toFixed(3)})`; g.fillRect(px + sx * 8, py + sy * 8, 8, 8); } }
  }
  function renderChunk(ci, cj) {
    const c = document.createElement('canvas');
    c.width = c.height = CPX;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const x0 = ci * CHUNK, y0 = cj * CHUNK; let deepN = 0;
    const seaM = () => { if (!c.seaMask) { c.seaMask = document.createElement('canvas'); c.seaMask.width = c.seaMask.height = CPX; } return c.seaMask.getContext('2d'); }; // 움직이는 빛 그물이 그려질 자리 (바다만)
    const HN = CPX / 2, seaRec = (px, py) => { if (!c.seaD) c.seaD = new Float32Array(HN * HN).fill(-1); const D = c.seaD; SEAREC = (cx, cy, d) => { D[((py + cy) >> 1) * HN + ((px + cx) >> 1)] = d; }; SHREC = (cx, cy, l) => { if (!c.shoreL) c.shoreL = new Float32Array(HN * HN).fill(-1); c.shoreL[((py + cy) >> 1) * HN + ((px + cx) >> 1)] = l; }; }; // 해안 근처 깊이 기록 → 해안선 따라 밀려오는 물결
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = x0 + tx, y = y0 + ty, px = tx * TILE, py = ty * TILE;
        const t = tileAt(x, y), h = hash(x, y);
        const og = terrAt(x, y);
        if (og > 0 && gone[og]) { // (예전) 균열에 삼켜진 칸: 보라색으로 오염된 바닥 + 빛나는 금 + 독웅덩이
          g.fillStyle = ['#2a1040', '#321450', '#26103c', '#2e1248'][(h * 4) | 0]; g.fillRect(px, py, TILE, TILE);
          for (let k = 0; k < 6; k++) { const hh = hash(x * 7 + k, y * 3, 51); g.fillStyle = hh > 0.5 ? '#3d1860' : '#1e0b30'; g.fillRect(px + ((hh * 16) | 0) * 2, py + ((hash(x, y * 5 + k, 52) * 16) | 0) * 2, 4, 2); }
          if (h < 0.22) { // 갈라진 금 (자홍색으로 빛남)
            let cx = px + 4 + ((h * 97) % 1) * 24 | 0, cy = py + 2; g.fillStyle = '#c040ff';
            for (let k = 0; k < 7; k++) { g.fillRect(cx, cy, 2, 4); cx += ((hash(x, y, 60 + k) * 3) | 0) * 2 - 2; cy += 4; }
            g.fillStyle = 'rgba(255,140,255,0.6)'; g.fillRect(px + 4 + ((h * 97) % 1) * 24 | 0, py + 2, 1, 4);
          } else if (h < 0.32) { g.fillStyle = '#16061f'; g.fillRect(px + 6, py + 12, 20, 10); g.fillRect(px + 9, py + 10, 14, 14); g.fillStyle = '#7a2bb8'; g.fillRect(px + 10, py + 13, 6, 2); } // 독웅덩이
          const alive = (a, b) => { const q = terrAt(a, b); return q >= 0 && !gone[q] && tileAt(a, b) !== T.VOID; };
          for (const [ax, ay, rx, ry, rw, rh] of [[x, y - 1, 0, 0, TILE, 6], [x, y + 1, 0, TILE - 6, TILE, 6], [x - 1, y, 0, 0, 6, TILE], [x + 1, y, TILE - 6, 0, 6, TILE]]) if (alive(ax, ay)) { g.fillStyle = '#9b3fd8'; g.fillRect(px + rx, py + ry, rw, rh); g.fillStyle = '#e48cff'; g.fillRect(px + rx + (rw === 6 && rx ? 4 : 0), py + ry + (rh === 6 && ry ? 4 : 0), rw === 6 ? 2 : rw, rh === 6 ? 2 : rh); }
          continue;
        }
        switch (t) {
          case T.VOID:
            if (ART.w_grass) { if (waterDepth(x, y) >= 4.5 && waterDepth(x - 1, y) >= 4 && waterDepth(x + 1, y) >= 4 && waterDepth(x, y - 1) >= 4 && waterDepth(x, y + 1) >= 4) { if (ART.w_wdp) g.drawImage(deepTile(x, y), px, py); else { g.fillStyle = 'rgb(58,130,203)'; g.fillRect(px, py, TILE, TILE); } const m = seaM(); m.fillStyle = 'rgba(255,255,255,0.5)'; m.fillRect(px, py, TILE, TILE); deepN++; } else { g.putImageData(beachWaterTile(x, y), px, py); seaRec(px, py); seaM().putImageData(seaMaskTile(x, y), px, py); SEAREC = SHREC = null; } break; } // 경북 밖도 바다 → 섬처럼 (먼 바다는 한 색으로 빠르게)
            g.fillStyle = '#1b1430'; g.fillRect(px, py, TILE, TILE);
            if (h < 0.03) { g.fillStyle = h < 0.01 ? '#f3dcff' : '#8d7ab8'; g.fillRect(px + (h * 997 % 28), py + (h * 577 % 28), 2, 2); }
            break;
          case T.GRASS: case T.FOREST: { if (ART.w_wsh && nearSea(x, y)) { const tk = t === T.FOREST && ART.w_forest ? 'w_forest' : 'w_grass'; g.putImageData(beachWaterTile(x, y, (cx, cy) => texPixel(tk, x * TILE + cx, y * TILE + cy)), px, py); seaRec(px, py); seaM().putImageData(seaMaskTile(x, y), px, py); SEAREC = SHREC = null; break; } /* 바다 옆 잔디도 해안선이 파고듦 */ const mixed = ART.w_forest && [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].some(([dx, dy]) => { const q = tileAt(x + dx, y + dy); return (q === T.GRASS || q === T.FOREST) && q !== t; }); if (mixed) { g.putImageData(grassForestTile(x, y), px, py); break; } const im = ART[t === T.FOREST && ART.w_forest ? 'w_forest' : 'w_grass']; /* 숲 바닥은 조금 어둡게 (느려지는 곳이 보이게) */ if (im) g.drawImage(im, (x * 16) % im.width, (y * 16) % im.height, 16, 16, px, py, TILE, TILE); else tile(g, t === T.GRASS ? TL.grass : TL.forest, h, px, py); break; } // 새 잔디: 48칸 무늬를 이어 붙임
          case T.SAND: if (ART.w_grass) { if (nearSea(x, y)) { g.putImageData(beachWaterTile(x, y, beachSandFill(x, y)), px, py); seaRec(px, py); seaM().putImageData(seaMaskTile(x, y), px, py); SEAREC = SHREC = null; } else g.putImageData(beachSandTile(x, y), px, py); } else tile(g, TL.sand, h, px, py); break;
          case T.WATER: {
            if (ART.w_grass) { g.putImageData(beachWaterTile(x, y), px, py); seaRec(px, py); seaM().putImageData(seaMaskTile(x, y), px, py); SEAREC = SHREC = null; break; } // 새 물: 해안까지 거리로 얕은·깊은 색 + 해안선 따라 거품
            const land = (a, b) => { const q = tileAt(a, b); return q !== T.WATER && q !== T.VOID; };
            const N = land(x, y - 1), S = land(x, y + 1), Wd = land(x - 1, y), E = land(x + 1, y);
            const sh = TL.shore;
            const key = N && Wd ? 'nw' : N && E ? 'ne' : S && Wd ? 'sw' : S && E ? 'se' : N ? 'n' : S ? 's' : Wd ? 'w' : E ? 'e' : 'c';
            const [cx, cy] = sh[key];
            g.drawImage(ART.water, cx * 16, cy * 16, 16, 16, px, py, TILE, TILE);
            break;
          }
          case T.MOUNTAIN: {
            drawMountain(g, x, y, px, py);
            break;
          }
          case T.HOLY: {
            g.fillStyle = '#f3ecdc'; g.fillRect(px, py, TILE, TILE);
            if (tileAt(x, y - 1) === T.VOID || tileAt(x - 1, y) === T.VOID || tileAt(x + 1, y) === T.VOID || tileAt(x, y + 1) === T.VOID) { g.fillStyle = '#efdcae'; g.fillRect(px, py, TILE, TILE); }
            g.fillStyle = '#e2d8c4';
            g.fillRect(px, py + TILE - 2, TILE, 2);
            g.fillRect(px + ((y & 1) ? 0 : TILE / 2), py, 2, TILE);
            break;
          }
          case T.WALL:
            g.fillStyle = '#6b4fb3'; g.fillRect(px, py, TILE, TILE);
            g.fillStyle = '#8467c9'; g.fillRect(px, py, TILE, 12);
            if ((x + y) % 2 === 0) { g.fillStyle = '#5a3f9e'; g.fillRect(px + 4, py + 18, TILE - 8, 3); }
            break;
        }
        if ((t === T.GRASS || t === T.FOREST || t === T.SAND) && !nearSea(x, y)) fieldTint(g, x, y, px, py, t === T.SAND); // 들판 무늬
        if (t !== T.MOUNTAIN && t !== T.WATER && t !== T.VOID) { if (tileAt(x, y - 1) === T.MOUNTAIN) { g.fillStyle = 'rgba(30,22,20,0.36)'; g.fillRect(px, py, TILE, 6); g.fillStyle = 'rgba(30,22,20,0.18)'; g.fillRect(px, py + 6, TILE, 8); } if (tileAt(x - 1, y) === T.MOUNTAIN) { g.fillStyle = 'rgba(30,22,20,0.24)'; g.fillRect(px, py, 8, TILE); } } // 산 그림자 (빛은 왼쪽 위)
        { const gf = GFLOOR.get(y * W + x) || PAVE.get(y * W + x); if (gf) drawSheetTile(g, gf, px, py, TILE, x * TILE, y * TILE); else if (ROAD.has(y * W + x)) drawRoad(g, x, y, px, py); } // 관리자가 깐 타일 · 광장 돌바닥 · 흙길
        if (x >= PILOT.x0 - 1 && y >= PILOT.y0 - 1 && x <= PILOT.x1 && y < PILOT.y1 + 5) drawCliff(g, x, y, px, py); // 돌 고원
        if (t !== T.WATER && t !== T.VOID) bossFloor(g, x, y, px, py); // 마물 제단
        if (t !== T.WATER && t !== T.VOID && zoneAt(x, y) >= 3) { let a = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = zoneAt(x + dx, y + dy); a += q >= 5 ? 0.17 : q >= 3 ? 0.1 : 0; } g.fillStyle = `rgba(52,26,72,${(a / 9).toFixed(3)})`; g.fillRect(px, py, TILE, TILE); monEdge(g, x, y, px, py); } // 몬스터 지역: 어둡고 흐린 보랏빛 (보스 둘레는 더 진하게 · 둘레 9칸 평균이라 경계가 부드러움)
        { const e = TILES[y * W + x]; if (e && (e.k === 'floor' || e.under)) g.drawImage(floorArtId(e.k === 'floor' ? tileItem(e) : e.under), px, py, TILE, TILE); else if (e && e.k === 'farm') g.drawImage(farmArt(nearCanal(x, y) || (e.wet || 0) > Date.now() || WEATHER === 'rain'), px, py, TILE, TILE); else if (e && e.k === 'water') g.drawImage(canalArt(canalMask(x, y)), px, py, TILE, TILE); else if (e && e.k === 'hole') g.drawImage(HOLE_CV, px, py, TILE, TILE); else if (e && e.k === 'bridge') { if (e.canal) g.drawImage(canalArt(canalMask(x, y)), px, py, TILE, TILE); drawBridgeTile(g, x, y, px, py, e.id); } } // 벽·장식 밑의 바닥도 · 밭 · 수로
        // 영토 색 + 국경선: 우리 나라는 진하게, 경계는 우리 나라 색 띠 / 나머지 경계는 흰 선
        const o = terrAt(x, y);
        const own = o > 0 ? ownerOf(o) : null;
        const mine = !!own && own === MY_NID;
        /* 영토 칸을 색으로 덮는 건 뺌 (바닥 그림이 그대로 보이게) → 경계선만 */
        if (o > 0) {
          // 흰 경계선 (오른쪽·아래 칸과 영토가 다르면). 주인이 다르면 실선, 같으면 점선
          const right = terrAt(x + 1, y), down = terrAt(x, y + 1);
          for (const [q, vert] of [[right, true], [down, false]]) {
            if (!(q > 0) || q === o) continue;
            const solidB = ownerOf(q) !== own;
            g.fillStyle = solidB ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.5)';
            if (vert) { if (solidB) g.fillRect(px + TILE - 3, py, 3, TILE); else for (let k = 0; k < TILE; k += 8) g.fillRect(px + TILE - 2, py + k, 2, 4); }
            else { if (solidB) g.fillRect(px, py + TILE - 3, TILE, 3); else for (let k = 0; k < TILE; k += 8) g.fillRect(px + k, py + TILE - 2, 4, 2); }
          }
          // 우리 나라 바깥 경계: 안쪽으로 굵은 우리 색 띠 + 바깥 테두리
          if (mine) {
            const out = (a, b) => { const q = terrAt(a, b); return q > 0 && q !== o && ownerOf(q) !== MY_NID; };
            const col = natColor(own);
            const N = out(x, y - 1), S = out(x, y + 1), Wd = out(x - 1, y), E = out(x + 1, y);
            g.fillStyle = col; // 우리 나라 경계: 우리 색 선 하나만
            if (N) g.fillRect(px, py, TILE, 4); if (S) g.fillRect(px, py + TILE - 4, TILE, 4);
            if (Wd) g.fillRect(px, py, 4, TILE); if (E) g.fillRect(px + TILE - 4, py, 4, TILE);
          }
        }
      }
    }
    // 장식 (나무, 바위) — 아래쪽 줄이 앞에 오도록, 이웃 청크까지 걸쳐 그린다
    for (let y = y0 - 1; y < y0 + CHUNK + 4; y++) {
      for (let x = x0 - 3; x < x0 + CHUNK + 3; x++) {
        const t = tileAt(x, y), h = hash(x, y, 7);
        const px = (x - x0) * TILE, py = (y - y0) * TILE;
        const og = terrAt(x, y);
        if (og > 0 && gone[og]) continue;
        if (treeAt(x, y)) continue;
        if (PAVE.has(y * W + x) || ROAD.has(y * W + x)) continue; // 광장 돌바닥·흙길 위엔 풀·그루터기 없음
        if (x >= PILOT.x0 && y >= PILOT.y0 && x < PILOT.x1 && y < PILOT.y1 + 5 && (wallRow(x, y) || hgt(x, y) >= 2 || rampAt(x, y))) continue; // 절벽·돌바닥·층계 위엔 풀 없음
        if (t === T.FOREST) {
          if (h >= 0.26 && h < 0.29) pix(g, h < 0.275 ? 'stump' : 'berry', px + 16, py + 30);
        } else if (t === T.GRASS) {
          if (pickedNow(y * W + x)) { /* 뜯은 자리 */ }
          else if (h < 0.004) { /* 나무 자리 */ }
          else if (h < 0.010) spr(g, 'bush', px + 16, py + 30);
          else if (h < 0.016) { const fl = ['flower_r', 'fl_lavender', 'flower_y', 'fl_marigold', 'fl_lily', 'fl_whitelily'][Math.floor((h - 0.010) / 0.001)] || 'flower_r'; if (fl.startsWith('fl_')) pix(g, fl, px + 16, py + 31, 2, fl === 'fl_marigold' ? 22 : 28); else pix(g, fl, px + 16, py + 30); }
          else if (h < 0.019) pix(g, 'mushroom', px + 16, py + 30);
          else if (h < 0.023) pix(g, 'fern', px + 16, py + 30);
          else { const pn = fieldN(x, y, 7, 203); if (pn > 0.66 || pn < 0.22) meadowDots(g, x, y, px, py, pn > 0.66, zoneAt(x, y) >= 3); } // 무리: 잔꽃 점·풀잎 (배경 무늬, 뜯는 물건 아님)
        } else if (t === T.SAND && !nearSea(x, y)) { if (h < 0.006) spr(g, 'stone', px + 16, py + 30); else if (h < 0.014 && fieldN(x, y, 7, 203) < 0.35) pix(g, 'fern', px + 16, py + 30, 2, 0, 0.7); // 모래땅: 바위·마른 풀
        }
        if ((t === T.GRASS && h >= 0.023) || (t === T.FOREST && (h < 0.26 || h >= 0.29))) { const hz = hash(x, y, 77); if (hz < 0.012 && zoneAt(x, y) >= 3 && !MPRules.groundBit(tileAt, x, y)) monDeco(g, px + 16, py + 26, hz); } // 몬스터 지역: 해골·뼈·마른 가지 (가끔)
        if (t !== T.MOUNTAIN && ONLINE && !TILES[y * W + x]) { const b = MPRules.groundBit(tileAt, x, y); if (b && !bitGoneC(y * W + x)) drawBit(g, b, px, py, x, y); } // 바닥 재료
      }
    }
    c.seaFull = deepN === CHUNK * CHUNK; return c;
  }

  function tree(g, x, y, r) {
    g.fillStyle = 'rgba(0,0,0,0.14)'; ell(g, x, y + 2, r, r * 0.35);
    g.fillStyle = '#8b5e3c'; g.fillRect(x - 3, y - 12, 6, 13);
    g.fillStyle = '#4f9e5b'; circ(g, x, y - 12 - r * 0.8, r);
    g.fillStyle = '#68bd74'; circ(g, x - r * 0.35, y - 15 - r, r * 0.45);
  }
  // 몬스터 지역 장식 (코드 도트, 1점 = 2px, 어두운 테두리 + 그림자): o = 눈·틈, # = 몸, + = 아래 그늘
  const MON_ART = {
    skull: ['.####.', '######', '#o##o#', '######', '+#..#+'],
    bones: ['#.....#', '#######', '+.....+'],
    twig: ['#..#..#', '.#.#.#.', '..###..', '...#...'],
  };
  function monDeco(g, x, y, hz) {
    const k = hz < 0.004 ? 'skull' : hz < 0.008 ? 'bones' : 'twig', rows = MON_ART[k], w = rows[0].length, hgt = rows.length, P = 2, X0 = x - w, Y0 = y - hgt * P;
    const body = k === 'twig' ? '#6b5845' : '#e8e0cc', low = k === 'twig' ? '#54443a' : '#b9ad94';
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y + 1, w + 2, 3);
    g.fillStyle = 'rgba(40,24,40,0.85)'; for (let r = 0; r < hgt; r++) for (let c = 0; c < w; c++) if (rows[r][c] !== '.') for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.fillRect(X0 + (c + dx) * P, Y0 + (r + dy) * P, P, P);
    for (let r = 0; r < hgt; r++) for (let c = 0; c < w; c++) { const ch = rows[r][c]; if (ch === '.') continue; g.fillStyle = ch === 'o' ? '#3a2e3e' : ch === '+' ? low : body; g.fillRect(X0 + c * P, Y0 + r * P, P, P); }
  }
  function rock(g, x, y, h) {
    const s = 14 + (h * 50 % 10);
    g.fillStyle = '#7f7690'; tri(g, x - s, y, x, y - s * 1.6, x + s, y);
    g.fillStyle = '#6d6580'; tri(g, x, y - s * 1.6, x + s, y, x + s * 0.3, y);
    if (h < 0.15) { g.fillStyle = '#f4f1fa'; tri(g, x - s * 0.35, y - s * 1.05, x, y - s * 1.6, x + s * 0.35, y - s * 1.05); }
  }

  // ------------------------------------------------------------ 캐릭터 (SD 2.5등신)
  const P_LONG = new Path2D('M11 30 Q11 7 32 7 Q53 7 53 30 L55 62 Q49 67 44 61 L44 42 L20 42 L20 61 Q15 67 9 62 Z');
  const P_BODY = new Path2D('M21 52 Q21 47 26 47 L38 47 Q43 47 43 52 L45 68 Q45 70 43 70 L21 70 Q19 70 19 68 Z');
  const P_BANGS = new Path2D('M12.5 31 Q12 9 32 9 Q52 9 51.5 31 Q48 23 42 21 Q39 26 33 22 Q27 27 22 21 Q16 24 12.5 31 Z');
  const CH_S = 0.62; // 64x84 → 약 40x52px

  function drawChibi(g, x, y, look, t, moving, dir) {
    const ph = t * 11;
    const sw = moving ? Math.sin(ph) : 0;
    const bob = moving ? Math.abs(Math.sin(ph)) * 1.6 : Math.sin(t * 2) * 0.4;
    g.save();
    g.translate(x, y);
    g.scale(CH_S, CH_S);
    g.translate(-32, -79);
    if (dir < 0) { g.translate(64, 0); g.scale(-1, 1); }
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, 32, 79, 14, 3.5);
    if (look.me) { g.strokeStyle = look.accent; g.lineWidth = 2; g.setLineDash([4, 3]); g.beginPath(); g.ellipse(32, 79, 19, 5, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
    g.translate(0, -bob);
    if (look.long) { g.fillStyle = look.hair; g.fill(P_LONG); }
    // 다리
    g.fillStyle = '#3b3552';
    rr(g, 24 + sw * 2.5, 64 + bob - Math.max(0, sw) * 2, 7, 13, 3.5);
    rr(g, 33 - sw * 2.5, 64 + bob - Math.max(0, -sw) * 2, 7, 13, 3.5);
    g.fillStyle = '#2b2340';
    rr(g, 23 + sw * 2.5, 73 + bob - Math.max(0, sw) * 2, 9, 5, 2.5);
    rr(g, 32 - sw * 2.5, 73 + bob - Math.max(0, -sw) * 2, 9, 5, 2.5);
    // 팔
    const dark = look._dark || (look._dark = shade(look.outfit, -0.18));
    for (const [ax, base] of [[17.5, 10], [46.5, -10]]) {
      g.save(); g.translate(ax, 50); g.rotate((base + (ax < 32 ? sw : -sw) * 22) * Math.PI / 180);
      g.fillStyle = dark; rr(g, -3.5, 0, 7, 15, 3.5);
      g.fillStyle = look.skin; circ(g, 0, 15, 3.2);
      g.restore();
    }
    g.fillStyle = look.outfit; g.fill(P_BODY);
    g.fillStyle = '#ffffff'; tri(g, 27, 47, 32, 54, 37, 47);
    g.fillStyle = look.accent; circ(g, 32, 60, 2);
    // 머리
    g.fillStyle = look.hair; ell(g, 32, 28, 21, 20);
    g.fillStyle = look.skin; ell(g, 32, 31, 18.5, 17.5);
    g.fillStyle = look.hair; g.fill(P_BANGS);
    g.strokeStyle = look.hair; g.lineWidth = 2.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(32, 9); g.quadraticCurveTo(30, 3, 35, 2); g.stroke();
    g.fillStyle = look.accent; circ(g, 46, 18, 3.4);
    // 눈 (가끔 깜빡)
    const blink = ((t + look.seed) % 3.4) < 0.12;
    g.fillStyle = '#2b2340';
    if (blink) { g.fillRect(22, 34, 6.5, 1.8); g.fillRect(35.5, 34, 6.5, 1.8); }
    else {
      ell(g, 25.5, 34, 3.2, 4.2); ell(g, 39.5, 34, 3.2, 4.2);
      g.fillStyle = '#ffffff'; circ(g, 26.7, 32.4, 1.3); circ(g, 40.7, 32.4, 1.3);
    }
    g.fillStyle = 'rgba(255,143,168,0.55)'; ell(g, 20.5, 39.5, 3.2, 1.7); ell(g, 43.5, 39.5, 3.2, 1.7);
    g.strokeStyle = '#9a4a52'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(29.5, 41); g.quadraticCurveTo(32, 43.5, 34.5, 41); g.stroke();
    g.restore();
  }

  const tagW = new Map();
  // 머리 위 이름표: 사용자 명찰 그림(assets/ui/nameplate.png)을 이름 길이만큼 늘이고 나라 색을 살짝 입힘 (이름·색마다 한 번 그려 둠)
  const PLATE = new Image(); PLATE.src = 'assets/ui/nameplate.png'; const plateCache = new Map();
  function plateTag(text, color) { const key = text + '|' + color; let c = plateCache.get(key); if (c) return c; if (!PLATE.complete || !PLATE.naturalWidth) return null;
    const S = 2, H = 22 * S, k = H / PLATE.naturalHeight, Lw = Math.round(58 * k), Rw = Math.round(150 * k), cv = document.createElement('canvas'), g = cv.getContext('2d');
    g.font = `${11 * S}px ${PFONT}`; const tw = g.measureText(text).width, W = Math.ceil(Math.max(Lw + Rw, tw + 2 * Math.max(Lw, Rw) * 0.6 + 8 * S));
    cv.width = W; cv.height = H; const g2 = cv.getContext('2d'); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = 'high';
    g2.drawImage(PLATE, 0, 0, 58, PLATE.naturalHeight, 0, 0, Lw, H); g2.drawImage(PLATE, 58, 0, 192, PLATE.naturalHeight, Lw, 0, W - Lw - Rw, H); g2.drawImage(PLATE, 250, 0, 150, PLATE.naturalHeight, W - Rw, 0, Rw, H);
    if (color) { g2.globalCompositeOperation = 'source-atop'; g2.globalAlpha = 0.32; g2.fillStyle = color; g2.fillRect(0, 0, W, H); g2.globalAlpha = 1; g2.globalCompositeOperation = 'source-over'; }
    g2.font = `${11 * S}px ${PFONT}`; g2.textAlign = 'center'; g2.textBaseline = 'middle'; const tx = W / 2, ty = H / 2 + S;
    g2.fillStyle = '#3a2210'; g2.fillText(text, tx, ty + S); g2.fillStyle = '#fff3d6'; g2.fillText(text, tx, ty);
    c = { cv, w: W / S, h: H / S }; if (plateCache.size > 400) plateCache.clear(); plateCache.set(key, c); return c; }
  function nameTag(g, x, y, text, color) {
    const P = plateTag(text, color); if (P) { // 화면 좌표로 바꿔서 그림: 확대해도 캐릭터와 같이 부드럽게 움직임 (월드 1칸 단위로 끊기지 않게)
      const m = g.getTransform(), sx = m.a * x + m.e, sy = m.d * (y + 1) + m.f, w = P.w * m.a, h = P.h * m.d;
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(P.cv, Math.round(sx - w / 2), Math.round(sy - h / 2), Math.round(w), Math.round(h)); g.restore(); return; }
    g.font = `11px ${PFONT}`;
    let w = tagW.get(text);
    if (!w) { w = Math.ceil(g.measureText(text).width) + 10; tagW.set(text, w); }
    const L = Math.round(x - w / 2), T = Math.round(y - 8);
    g.fillStyle = '#1b1430'; g.fillRect(L - 1, T - 1, w + 2, 18);
    g.fillStyle = color; g.fillRect(L, T, w, 16);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(L, T, w, 2);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, Math.round(x), T + 9);
  }
  function bubble(g, x, y, text) { if (window.MP_TX) return MP_TX.off(() => bubble0(g, x, y, text)); return bubble0(g, x, y, text); } // 학생 말풍선은 말투 바꾸기 안 함
  function bubble0(g, x, y, text) {
    const ei = EMOTE_LIST.indexOf(text);
    if (ei >= 0 && ART['x_emote' + ei]) { pix(g, 'emote' + ei, x, y + 14, 3); return; }
    g.font = `11px ${PFONT}`;
    const w = Math.ceil(g.measureText(text).width) + 14, h = 20;
    const L = Math.round(x - w / 2), T = Math.round(y - 12);
    g.fillStyle = '#2b2340'; g.fillRect(L - 2, T - 2, w + 4, h + 4); g.fillRect(x - 3, T + h, 6, 6);
    g.fillStyle = '#fffdf8'; g.fillRect(L, T, w, h); g.fillRect(x - 1, T + h, 2, 3);
    g.fillStyle = '#2b2340'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, Math.round(x), T + 11);
  }



  // ------------------------------------------------------------ 하늘 (신들의 땅, 중립 지역, 방으로 나뉨)
  // 각 나라 수도의 포털로 올라오고, 내려갈 땐 올라온 포털(=자기 나라 수도)로만 내려간다.
  // 직접 그린 바닥 무늬 (64×64, 2px 도트): 잔디·꽃밭·자갈길·나무 판자
  const GEN_FLOOR = {
    // 광장 돌길: 따뜻한 돌색 · 검은 테두리 없이 더 어두운 같은 색으로 틈 · 왼쪽 위 밝은 면 (좀비고 맵에서 배운 칠하기)
    plaza: (g) => { g.fillStyle = '#8f7f6f'; g.fillRect(0, 0, 64, 64); const C = ['#c4b19a', '#b8a48c', '#cdbba3', '#bfab93'];
      for (let r = 0; r < 4; r++) for (let k = -1; k < 4; k++) { const w = 14 + ((hash(k, r, 51) * 3) | 0) * 2, x = k * 16 + (r % 2) * 8 + 1, y = r * 16 + 1; g.fillStyle = C[(hash(k, r, 52) * 4) | 0]; g.fillRect(x, y, w, 14); g.fillStyle = 'rgba(255,244,222,0.35)'; g.fillRect(x, y, w, 2); g.fillRect(x, y, 2, 14); g.fillStyle = 'rgba(80,60,40,0.22)'; g.fillRect(x, y + 12, w, 2); if (hash(k, r, 53) > 0.7) { g.fillStyle = 'rgba(120,150,80,0.45)'; g.fillRect(x + w - 4, y + 10, 4, 2); } } },
    plaza_edge: (g) => { g.fillStyle = '#6f5a4a'; g.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) for (let k = -1; k < 3; k++) { const x = k * 32 + (r % 2) * 16 + 1, y = r * 16 + 1; g.fillStyle = hash(k, r, 54) > 0.5 ? '#9a7a62' : '#8c6e58'; g.fillRect(x, y, 30, 14); g.fillStyle = 'rgba(255,230,200,0.25)'; g.fillRect(x, y, 30, 2); g.fillStyle = 'rgba(40,25,15,0.25)'; g.fillRect(x, y + 12, 30, 2); } },
    // 흙길: 따뜻한 흙색 + 밝고 어두운 2px 점 + 작은 자갈 (가장자리는 drawRoad 가 깎음)
    path: (g) => { g.fillStyle = '#c29a66'; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 64; i++) { const x = (hash(i, 1, 71) * 32 | 0) * 2, y = (hash(i, 2, 71) * 32 | 0) * 2, h = hash(i, 3, 71); g.fillStyle = h < 0.5 ? '#b38a58' : h < 0.85 ? '#d0a972' : '#a3794b'; g.fillRect(x, y, h > 0.7 ? 4 : 2, 2); }
      for (let i = 0; i < 5; i++) { const x = (hash(i, 4, 71) * 28 | 0) * 2 + 2, y = (hash(i, 5, 71) * 28 | 0) * 2 + 2; g.fillStyle = '#8c7a66'; g.fillRect(x, y, 4, 4); g.fillStyle = '#c2b39c'; g.fillRect(x, y, 2, 2); } },
    lawn: (g) => { g.fillStyle = '#9edb86'; g.fillRect(0, 0, 64, 64); for (let i = 0; i < 70; i++) { const x = (hash(i, 1, 41) * 32 | 0) * 2, y = (hash(i, 2, 41) * 32 | 0) * 2; g.fillStyle = hash(i, 3, 41) > 0.5 ? '#8fd078' : '#b2e69a'; g.fillRect(x, y, 2, hash(i, 4, 41) > 0.6 ? 4 : 2); } },
    meadow: (g) => { GEN_FLOOR.lawn(g); g.fillStyle = 'rgba(70,140,60,0.18)'; g.fillRect(0, 0, 64, 64); const cols = ['#ff8fb1', '#ffd84d', '#ffffff', '#b197fc', '#ff6b6b']; for (let i = 0; i < 16; i++) { const x = (hash(i, 5, 41) * 30 | 0) * 2, y = (hash(i, 6, 41) * 30 | 0) * 2; g.fillStyle = cols[i % cols.length]; g.fillRect(x + 2, y, 2, 2); g.fillRect(x, y + 2, 2, 2); g.fillRect(x + 4, y + 2, 2, 2); g.fillRect(x + 2, y + 4, 2, 2); g.fillStyle = '#ffe066'; g.fillRect(x + 2, y + 2, 2, 2); } },
    cobble: (g) => { g.fillStyle = '#e9e2d4'; g.fillRect(0, 0, 64, 64); for (let y = 0; y < 64; y += 16) for (let x = (y / 16 % 2) * 8; x < 72; x += 16) { g.fillStyle = hash(x, y, 43) > 0.5 ? '#f6f1e6' : '#ddd4c2'; g.fillRect(x - 6, y + 2, 12, 12); g.fillStyle = '#c9bea8'; g.fillRect(x - 6, y + 12, 12, 2); } },
    planks: (g) => { for (let y = 0; y < 64; y += 8) { g.fillStyle = (y / 8) % 2 ? '#c98f55' : '#d9a066'; g.fillRect(0, y, 64, 8); g.fillStyle = '#9a6a3a'; g.fillRect(0, y + 6, 64, 2); const off = (y * 13) % 48; g.fillRect(off, y, 2, 6); g.fillRect((off + 32) % 64, y, 2, 6); } },
  };
  // 구름 광장 꾸미기: 꽃밭 소품, 이벤트 무대(무지개), 유랑민 모집 게시판
  const ISLE_K = {}; // 하늘섬 그림은 모두 원래 도트의 정확히 2배 (타일 16px → 32px)
  const isleProp = (key, x, y, w = 1, h = 1, walk = false) => ({ x, y, w, h, walk, draw: (g, X, Y) => drawArt(g, ART['i_' + key], X, Y + 4, ISLE_K[key] || 2) }); // 하늘섬 소품 (Flying Islands)
  function gardenProps(x0, y0) {
    const kinds = ['lily2', 'bush_a', 'crystal_plant', 'bush_b', 'cairn_b', 'lily2', 'bush_c', 'crystal_plant'];
    const out = [];
    for (let k = 0; k < 8; k++) out.push({ x: x0 + 1 + (k % 4) * 3, y: y0 + 1 + Math.floor(k / 4) * 4, w: 1, h: 1, walk: true, draw: (g, X, Y) => drawArt(g, ART['i_' + kinds[k]], X, Y + 4, 2) });
    out.push(isleProp(['bloomtree_a', 'twisttree_a', 'bloomtree_b', 'bonsai_a'][(x0 + y0) % 4], x0 + 6, y0 + 3, 2, 1));
    return out;
  }
  function plazaStage(g, x, y) {
    for (const dx of [-200, -120, 120, 200]) pix(g, dx < 0 ? 'banner3' : 'banner6', x + dx, y + 4, 2);
    sign(g, x, y - 40, '이벤트 무대');
  }
  let BOARD = [];
  function bigBoard(g, x, y) { // 하늘 신전 자유 게시판: 최근 글 4개가 쪽지로 붙어 보임
    g.fillStyle = '#5a4630'; g.fillRect(x - 128, y - 50, 8, 50); g.fillRect(x + 120, y - 50, 8, 50);
    g.fillStyle = '#2b2340'; g.fillRect(x - 140, y - 150, 280, 108); g.fillStyle = '#8a6a44'; g.fillRect(x - 136, y - 146, 272, 100); g.fillStyle = '#6b5034'; g.fillRect(x - 128, y - 138, 256, 84);
    g.fillStyle = '#e8c260'; g.fillRect(x - 136, y - 146, 272, 4); g.fillRect(x - 136, y - 50, 272, 4);
    const last = BOARD.slice(-4).reverse(), cols = ['#fff6d6', '#ffe3e3', '#e3f6ff', '#e8ffe3'];
    g.font = `700 10px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 4; i++) { const px = x - 122 + i * 62, py = y - 132 + (i % 2) * 6, q = last[i];
      g.fillStyle = q ? cols[i] : 'rgba(255,255,255,0.18)'; g.fillRect(px, py, 54, 64); g.fillStyle = '#c0392b'; g.fillRect(px + 25, py - 2, 4, 4);
      if (q) { g.fillStyle = q.color || '#2b2340'; const t = q.title; for (let L = 0; L < 4; L++) { const seg = t.slice(L * 5, L * 5 + 5); if (!seg) break; g.fillText(seg, px + 27, py + 12 + L * 13); } } }
    plaque(g, x, y - 166, '자유 게시판');
  }
  function posterBoard(g, x, y) {
    g.fillStyle = '#5a4630'; g.fillRect(x - 56, y - 60, 6, 60); g.fillRect(x + 50, y - 60, 6, 60);
    g.fillStyle = '#8a6a44'; g.fillRect(x - 60, y - 96, 120, 50); g.fillStyle = '#6b5034'; g.fillRect(x - 60, y - 50, 120, 4);
    const papers = [['용병', '구함', '#fff6d6'], ['건국', '동료', '#ffe3e3'], ['귀화', '환영', '#e3f6ff']];
    papers.forEach(([a, b, c], i) => { const px = x - 52 + i * 38; g.fillStyle = c; g.fillRect(px, y - 90, 32, 38); g.fillStyle = '#c0392b'; g.fillRect(px + 14, y - 92, 4, 4); g.fillStyle = '#2b2340'; g.font = `700 11px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a, px + 16, y - 77); g.fillText(b, px + 16, y - 63); });
    sign(g, x, y - 112, '모집 게시판');
  }
  // 감옥 창살: 가로 줄(y=8)과 방 사이 세로 줄(x=5,10,15,20,25), 방 이름표
  const drawBars = (g, x, y) => { const t = recolor(kTile('k_dungeon', 77), 'brightness(1.05)'); drawArt(g, t, x, y + 4, 2); }; // 감옥 창살: 타이니 던전 쇠울타리
  const JAIL_BARS = [];
  for (let x = 1; x <= 29; x++) JAIL_BARS.push({ x, y: 8, w: 1, h: 1, draw: x % 5 === 3 ? (g, X, Y) => { drawBars(g, X, Y); sign(g, X, Y - 40, `감옥 ${Math.floor(x / 5) + 1}`); } : drawBars });
  for (let k = 1; k <= 5; k++) for (let y = 9; y <= 14; y++) JAIL_BARS.push({ x: 5 * k, y, w: 1, h: 1, draw: drawBars });
  // ------------------------------------------------------------ 천상계 도트 (직접 그림: 기둥·화분·등불·깃발·천사·상점 정자·분수)
  function artCanvas(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; fn(g, w, h); return c; }
  function pxRows(rows, pal) { return artCanvas(rows[0].length, rows.length, (g) => rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) { const c = pal[r[x]]; if (c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); } } })); }
  function blit(g, c, x, bottom, k = 2, flip = false) { const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; const w = c.width * k, h = c.height * k; if (flip) { g.save(); g.translate(Math.round(x), 0); g.scale(-1, 1); g.drawImage(c, Math.round(-w / 2), Math.round(bottom - h), w, h); g.restore(); } else g.drawImage(c, Math.round(x - w / 2), Math.round(bottom - h), w, h); g.imageSmoothingEnabled = p; }
  // ---- 받은 픽셀 그림을 색만 바꿔 쓰는 도우미 (하늘은 직접 그린 그림 대신 이걸로)
  const RECOL = new Map();
  function recolor(src, filter) { if (!src) return null; const key = (src.src || src.id || '') + '|' + filter; let c = RECOL.get(key); if (c) return c; c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.filter = filter; g.drawImage(src, 0, 0); RECOL.set(key, c); return c; }
  function kTile(sheet, i) { const im = ART[sheet]; if (!im) return null; const key = sheet + ':' + i; let c = RECOL.get(key); if (c) return c; c = document.createElement('canvas'); c.width = c.height = 16; c.getContext('2d').drawImage(im, (i % 12) * 16, Math.floor(i / 12) * 16, 16, 16, 0, 0, 16, 16); c.src = key; RECOL.set(key, c); return c; }
  function tilesTo(g, sheet, ids, filter) { g.imageSmoothingEnabled = false; ids.forEach((id, k) => { let t = kTile(sheet, id); if (filter) t = recolor(t, filter); if (t) g.drawImage(t, (k % 2) * 32, Math.floor(k / 2) * 32, 32, 32); }); }
  function imgTo(g, im, filter) { if (!im) return; const t = filter ? recolor(im, filter) : im, k = im.width <= 32 ? 2 : 1, w = im.width * k, h = im.height * k; g.imageSmoothingEnabled = false; for (let y = 0; y < 64; y += h) for (let x = 0; x < 64; x += w) g.drawImage(t, x, y, w, h); }
  const hueOf = (hex) => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, gg = ((n >> 8) & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((gg - b) / d) % 6 : mx === gg ? (b - r) / d + 2 : (r - gg) / d + 4; return (h * 60 + 360) % 360; };
  function drawArt(g, im, x, bottom, k = 2, flip = false) { if (!im) return; const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; const w = im.width * k, h = im.height * k; if (flip) { g.save(); g.translate(Math.round(x), 0); g.scale(-1, 1); g.drawImage(im, Math.round(-w / 2), Math.round(bottom - h), w, h); g.restore(); } else g.drawImage(im, Math.round(x - w / 2), Math.round(bottom - h), w, h); g.imageSmoothingEnabled = p; }
  function pxDisc(g, cx, cy, r, wrap) { for (let y = -r; y <= r; y += 2) for (let x = -r; x <= r; x += 2) if (x * x + y * y <= r * r) { const X = cx + x, Y = cy + y; g.fillRect(X, Y, 2, 2); if (wrap) { g.fillRect(X - 64, Y, 2, 2); g.fillRect(X + 64, Y, 2, 2); g.fillRect(X, Y - 64, 2, 2); g.fillRect(X, Y + 64, 2, 2); } } }
  Object.assign(GEN_FLOOR, {
    marble_w: (g) => { // 흰 대리석 + 금 장식
      g.fillStyle = '#f4efe6'; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 4; i++) { const x = (i % 2) * 32, y = (i >> 1) * 32; g.fillStyle = i === 0 || i === 3 ? '#faf7f1' : '#f1ebe1'; g.fillRect(x + 2, y + 2, 30, 30); g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(x + 2, y + 2, 30, 2); }
      g.fillStyle = '#e6dccb'; for (let k = 0; k < 12; k++) { const x = (hash(k, 1, 77) * 28 | 0) * 2 + 2, y = (hash(k, 2, 77) * 28 | 0) * 2 + 2; g.fillRect(x, y, 4, 2); g.fillRect(x + 4, y + 2, 2, 2); }
      g.fillStyle = '#ddd0b8'; g.fillRect(0, 0, 64, 2); g.fillRect(0, 32, 64, 2); g.fillRect(0, 0, 2, 64); g.fillRect(32, 0, 2, 64);
      for (const [x, y] of [[0, 0], [64, 0], [0, 64], [64, 64], [32, 32]]) { g.fillStyle = '#e8c260'; g.fillRect(x - 4, y, 10, 2); g.fillRect(x, y - 4, 2, 10); g.fillStyle = '#fff3c4'; g.fillRect(x, y, 2, 2); }
    },
    aisle: (g) => { // 하늘색 융단 + 금별
      g.fillStyle = '#93b4f0'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#88aaea'; for (let y = 0; y < 64; y += 8) for (let x = (y / 8 % 2) * 8; x < 64; x += 16) g.fillRect(x, y, 8, 8);
      for (const [x, y] of [[14, 14], [46, 46]]) { g.fillStyle = '#ffd84d'; g.fillRect(x, y - 4, 2, 10); g.fillRect(x - 4, y, 10, 2); g.fillStyle = '#fff6c8'; g.fillRect(x, y, 2, 2); }
    },
    cloud: (g) => { // 폭신한 구름 바닥
      g.fillStyle = '#eaf2ff'; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 12; i++) { const x = (hash(i, 1, 91) * 32 | 0) * 2, y = (hash(i, 2, 91) * 32 | 0) * 2, r = 6 + (hash(i, 3, 91) * 4 | 0) * 2; g.fillStyle = '#d9e5fa'; pxDisc(g, x, y + 2, r, true); g.fillStyle = '#ffffff'; pxDisc(g, x, y, r - 2, true); }
    },
    silver: (g) => { // 감옥: 차가운 은빛 돌
      g.fillStyle = '#9aa2bb'; g.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 64; y += 16) for (let x = (y / 16 % 2) * 16; x < 80; x += 32) { g.fillStyle = hash(x, y, 5) > 0.5 ? '#a7afc6' : '#a2aac1'; g.fillRect(x - 14, y + 2, 28, 12); g.fillStyle = '#8890a8'; g.fillRect(x - 14, y + 14, 28, 2); }
    },
  });
  Object.assign(GEN_FLOOR, { // 하늘 바닥: 받은 타일(kenney 타이니 타운·고딕·숲)을 색만 바꿔서
    lawn: (g) => { const t = ART.i_floor_teal; if (!t) return; g.imageSmoothingEnabled = false; for (let y = 0; y < 64; y += 32) for (let x = 0; x < 64; x += 32) g.drawImage(t, x, y, 32, 32); // 하늘섬 잔디 + 풀 무더기 (Flying Islands)
      for (const [k, x, y] of [['tuft_a', 4, 8], ['tuft_b', 40, 22], ['tuft_c', 22, 44], ['tuft_b', 50, 54], ['tuft_c', 10, 28]]) { const im = ART['i_' + k]; if (im) g.drawImage(im, x, y, im.width * 2, im.height * 2); } }, // 하늘섬 청록 잔디 (Flying Islands)
    meadow: (g) => { GEN_FLOOR.lawn(g); g.fillStyle = 'rgba(255,255,230,0.10)'; g.fillRect(0, 0, 64, 64); },
    cobble: (g) => { const t = ART.i_floor_cream_raw; if (t) { g.imageSmoothingEnabled = false; for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) g.drawImage(t, x, y, 16, 16); } }, // 흰 자갈 바닥
    planks: (g) => tilesTo(g, 'k_town', [25, 25, 25, 25]),
    marble_w: (g) => imgTo(g, ART.x_marble, 'brightness(1.25) saturate(0.5)'),
    cloud: (g) => imgTo(g, ART.x_marble, 'brightness(1.35) saturate(0.3) hue-rotate(190deg)'),
    aisle: (g) => { GEN_FLOOR.lawn(g); g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(0, 0, 64, 64); }, // 길: 밝은 하늘섬 잔디
    silver: (g) => imgTo(g, ART.x_stonefloor, 'saturate(0.3) brightness(0.85) hue-rotate(200deg)'),
  });

  const ART_COL = artCanvas(12, 46, (g) => { // 흰 기둥 + 금 머리
    g.fillStyle = '#e8c260'; g.fillRect(0, 0, 12, 4); g.fillStyle = '#fff0b0'; g.fillRect(1, 0, 10, 1); g.fillStyle = '#b8862b'; g.fillRect(0, 4, 12, 1); g.fillStyle = '#e8c260'; g.fillRect(1, 5, 10, 2);
    for (let y = 7; y < 40; y++) { g.fillStyle = '#fffdf8'; g.fillRect(2, y, 8, 1); g.fillStyle = '#e9e3f2'; g.fillRect(4, y, 1, 1); g.fillRect(7, y, 1, 1); g.fillStyle = '#d4cce2'; g.fillRect(9, y, 1, 1); }
    g.fillStyle = '#e8c260'; g.fillRect(1, 40, 10, 2); g.fillStyle = '#f3eee6'; g.fillRect(0, 42, 12, 3); g.fillStyle = '#d6ccbb'; g.fillRect(0, 45, 12, 1);
  });
  const ART_URN = artCanvas(14, 20, (g) => { // 흰 화분 + 꽃
    g.fillStyle = '#5fbf6a'; for (const [x, y] of [[2, 6], [4, 4], [9, 4], [11, 6], [6, 3], [3, 8], [10, 8]]) g.fillRect(x, y, 2, 2);
    g.fillStyle = '#3f9a52'; for (const [x, y] of [[5, 6], [8, 6], [7, 5]]) g.fillRect(x, y, 2, 2);
    for (const [c, x, y] of [['#ff8fb1', 3, 2], ['#ffd84d', 7, 1], ['#9fd3ff', 10, 3], ['#ff8fb1', 5, 0], ['#ffffff', 9, 0], ['#c9a7ff', 1, 5]]) { g.fillStyle = c; g.fillRect(x, y, 2, 2); }
    g.fillStyle = '#e8c260'; g.fillRect(2, 9, 10, 1); g.fillStyle = '#fffdf8'; g.fillRect(3, 10, 8, 5); g.fillRect(4, 15, 6, 2); g.fillRect(3, 17, 8, 2);
    g.fillStyle = '#ddd5e8'; g.fillRect(9, 10, 2, 5); g.fillRect(8, 15, 2, 2); g.fillStyle = '#e8c260'; g.fillRect(3, 12, 8, 1); g.fillStyle = '#cfc6dc'; g.fillRect(3, 19, 8, 1);
  });
  const artBanner = (c1, c2) => artCanvas(12, 26, (g) => { // 금 막대 깃발 + 해 무늬
    g.fillStyle = '#b8862b'; g.fillRect(0, 0, 12, 2); g.fillStyle = '#e8c260'; g.fillRect(0, 0, 12, 1);
    g.fillStyle = c1; g.fillRect(1, 2, 10, 18); for (let i = 0; i < 5; i++) g.fillRect(1 + i, 20 + i, 10 - 2 * i, 1);
    g.fillStyle = c2; g.fillRect(1, 2, 1, 18); g.fillRect(10, 2, 1, 18);
    g.fillStyle = '#ffd84d'; g.fillRect(4, 8, 4, 4); g.fillRect(5, 6, 2, 8); g.fillRect(3, 9, 6, 2); g.fillStyle = '#fff3b0'; g.fillRect(5, 9, 2, 2); g.fillStyle = '#e8c260'; g.fillRect(1, 17, 10, 1);
  });
  const BANNERS = { blue: artBanner('#5b7fd6', '#3f5fb0'), white: artBanner('#fffaf0', '#e6dccb'), red: artBanner('#d6455b', '#a8303f'), green: artBanner('#3fa37a', '#2b7a58') };
  const WING = pxRows([
    '........OOO...', '......OOWWWO..', '....OOWWWWWWO.', '...OWWWWWWWWWO', '..OWWwWWWWWWWO', '.OWWwWWwWWWWO.',
    '.OWwWWwWWWWO..', 'OWwWWwWWWWO...', 'OWwWwWWWOO....', '.OwOwWOO......', '..O.OO........',
  ], { O: '#b3c1e2', W: '#ffffff', w: '#e1e9fa' });
  const HALO = pxRows(['.YYYYYY.', 'Y......Y', '.YYYYYY.'], { Y: '#ffd84d' });
  // 천사: 게임 캐릭터 + 날개 + 금빛 고리 (statue면 하얀 돌 조각상)
  function drawAngel(g, name, x, y, statue = false) {
    const t = performance.now() / 1000, bob = statue ? 0 : Math.round(Math.sin(t * 2 + x * 0.01) * 1.5) * 2, flap = !statue && Math.sin(t * 3 + x) > 0.55 ? 2 : 0;
    g.fillStyle = 'rgba(40,40,90,0.18)'; ell(g, x, y + 1, 18, 5);
    if (statue) g.filter = 'grayscale(1) contrast(0.55) brightness(1.9)';
    const human = name === 'Noble'; // 꾸미기 신사 실크는 천사가 아님 → 날개·고리 없음
    if (!human) { blit(g, WING, x - 12, y - 10 + bob - flap, 2); blit(g, WING, x + 12, y - 10 + bob - flap, 2, true); }
    const k = Math.max(0, CHARS.names.indexOf(name));
    if (ART.chars) { const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(ART.chars, (k % CHARS.cols) * 64, Math.floor(k / CHARS.cols) * 112, 16, 16, Math.round(x - 16), Math.round(y - 30 + bob), 32, 32); g.imageSmoothingEnabled = p; }
    g.filter = 'none';
    if (!statue && !human) { g.fillStyle = 'rgba(255,230,120,0.25)'; ell(g, x, y - 36 + bob, 14, 5); blit(g, HALO, x, y - 32 + bob, 2); }
  }
  function holyAltar(g, x, y, wide = 40, top = 'book') { // 흰 대리석 제단 + 금 띠 + 하늘색 천 + 위에 책/성배
    const t = performance.now() / 1000;
    g.fillStyle = 'rgba(40,40,90,0.16)'; ell(g, x, y + 2, wide + 10, 8);
    g.fillStyle = '#2b2340'; g.fillRect(x - wide - 2, y - 38, wide * 2 + 4, 40);
    g.fillStyle = '#efe8dc'; g.fillRect(x - wide, y - 30, wide * 2, 30); g.fillStyle = '#fffdf8'; g.fillRect(x - wide, y - 36, wide * 2, 8);
    g.fillStyle = '#e8c260'; g.fillRect(x - wide, y - 28, wide * 2, 3); g.fillRect(x - wide, y - 4, wide * 2, 3);
    g.fillStyle = '#7fa6ec'; g.fillRect(x - 12, y - 36, 24, 30); g.fillStyle = '#e8c260'; for (let i = 0; i < 6; i++) g.fillRect(x - 12 + i * 4, y - 6, 2, 4);
    g.fillStyle = '#ffd84d'; g.fillRect(x - 3, y - 24, 6, 6); g.fillRect(x - 1, y - 28, 2, 14); g.fillRect(x - 6, y - 22, 12, 2);
    const grd = g.createRadialGradient(x, y - 46, 2, x, y - 46, 34); grd.addColorStop(0, `rgba(255,240,170,${0.45 + Math.sin(t * 2) * 0.1})`); grd.addColorStop(1, 'rgba(255,240,170,0)'); g.fillStyle = grd; g.fillRect(x - 34, y - 80, 68, 68);
    if (top === 'book') { g.fillStyle = '#b8862b'; g.fillRect(x - 16, y - 44, 32, 8); g.fillStyle = '#ffffff'; g.fillRect(x - 15, y - 48, 14, 8); g.fillRect(x + 1, y - 48, 14, 8); g.fillStyle = '#c9c0d8'; g.fillRect(x - 12, y - 46, 8, 2); g.fillRect(x + 4, y - 46, 8, 2); g.fillRect(x - 1, y - 48, 2, 10); }
    else { g.fillStyle = '#e8c260'; g.fillRect(x - 8, y - 56, 16, 10); g.fillRect(x - 2, y - 46, 4, 6); g.fillRect(x - 6, y - 40, 12, 4); g.fillStyle = '#fff0b0'; g.fillRect(x - 6, y - 56, 4, 6); g.fillStyle = '#d6455b'; g.fillRect(x - 6, y - 58, 12, 2); }
  }
  function plaque(g, x, y, text) { // 이름판: 사용자 명찰 그림 (금빛으로)
    const c = plateTag(text, '#e8c260'); if (!c) return; const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true; g.drawImage(c.cv, Math.round(x - c.w / 2), Math.round(y - c.h / 2), c.w, c.h); g.imageSmoothingEnabled = p;
  }
  function lantern(g, x, y) { // 등불: 고딕 쇠 촛대 (받은 그림)
    g.fillStyle = 'rgba(40,40,90,0.16)'; ell(g, x, y + 1, 10, 3); drawArt(g, ART.i_crystal_plant || ART.x_candelabra, x, y + 2, 2); // 빛나는 크리스털 (Flying Islands)
  }
  function urn(g, x, y) { g.fillStyle = 'rgba(40,40,90,0.14)'; ell(g, x, y + 1, 14, 4); drawArt(g, ART.i_lily || ART.x_plant, x, y + 2, 2); } // 파란 꽃 (Flying Islands)
  function column(g, x, y) { g.fillStyle = 'rgba(40,40,90,0.14)'; ell(g, x, y + 1, 14, 4); drawArt(g, ART.i_crystal_big || ART.x_pillar, x, y + 4, 2); } // 큰 크리스털 기둥 (Flying Islands)
  function lightFountain(g, x, y) { // 2단 분수: 아래 큰 못 + 가운데 기둥 위 작은 그릇 + 물줄기가 아치로 떨어짐
    const t = performance.now() / 1000;
    g.fillStyle = 'rgba(40,40,90,0.15)'; ell(g, x, y + 2, 78, 20);
    // 아래 못
    g.fillStyle = '#cfc4b0'; ell(g, x, y - 4, 74, 22); g.fillStyle = '#fffdf8'; ell(g, x, y - 8, 72, 21); g.fillStyle = '#e8c260'; ell(g, x, y - 10, 66, 18); g.fillStyle = '#fffaf0'; ell(g, x, y - 11, 62, 16);
    g.fillStyle = '#6cc4ee'; ell(g, x, y - 11, 58, 14); g.fillStyle = '#9fdcff'; ell(g, x - 10, y - 14, 36, 7);
    for (let i = 0; i < 3; i++) { const k = (t * 0.6 + i / 3) % 1; g.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`; g.lineWidth = 2; g.beginPath(); g.ellipse(x, y - 11, 14 + k * 40, 4 + k * 10, 0, 0, Math.PI * 2); g.stroke(); }
    // 기둥
    g.fillStyle = '#2b2340'; g.fillRect(x - 9, y - 46, 18, 36); g.fillStyle = '#fffdf8'; g.fillRect(x - 7, y - 44, 14, 34); g.fillStyle = '#e9e3f2'; g.fillRect(x + 3, y - 44, 4, 34); g.fillStyle = '#e8c260'; g.fillRect(x - 9, y - 28, 18, 3);
    // 위 그릇
    g.fillStyle = '#2b2340'; ell(g, x, y - 48, 26, 9); g.fillStyle = '#fffdf8'; ell(g, x, y - 50, 25, 8); g.fillStyle = '#e8c260'; ell(g, x, y - 51, 22, 6); g.fillStyle = '#7fd0f4'; ell(g, x, y - 52, 19, 5);
    // 물줄기: 꼭대기에서 솟아 네 방향 아치로 아래 못에 떨어짐
    const top = y - 72 + Math.sin(t * 6) * 2;
    g.fillStyle = '#bfe9ff'; g.fillRect(x - 2, top, 4, y - 52 - top); g.fillStyle = '#ffffff'; g.fillRect(x - 1, top, 2, y - 52 - top);
    for (const s2 of [-1, 1]) for (let k = 0; k < 14; k++) { const u = ((t * 1.4 + k / 14) % 1), px = x + s2 * (6 + u * 46), py = top + 4 - Math.sin(u * Math.PI) * 6 + u * u * 66; g.fillStyle = k % 3 ? '#a9e4ff' : '#ffffff'; g.fillRect(Math.round(px) - 1, Math.round(py) - 1, 3, 3); }
    for (let k = 0; k < 6; k++) { const a = t * 2 + k, px = x + Math.cos(a) * 18, py = y - 52 + Math.sin(a) * 4; g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(Math.round(px), Math.round(py), 2, 2); }
    if (Math.sin(t * 3) > 0.7) { g.fillStyle = '#fff6c8'; g.fillRect(x + 22, y - 30, 2, 6); g.fillRect(x + 20, y - 28, 6, 2); }
  }
  function cloudBench(g, x, y) { // 쉼터 의자: 숲 통나무 그림
    g.fillStyle = 'rgba(40,40,90,0.14)'; ell(g, x, y + 1, 36, 5); drawArt(g, ART.i_cairn_a || ART.x_log, x - 16, y + 2, 2); drawArt(g, ART.i_rock_b || ART.x_log, x + 18, y + 2, 2);
  }
  function pavilion(g, x, y, c1, label, keeper, nid) { // 상점 정자: 줄무늬 차양 + 금 지붕 + 대리석 계산대 + 천사 상인
    g.fillStyle = 'rgba(40,40,90,0.16)'; ell(g, x, y + 2, 72, 10);
    blit(g, ART_COL, x - 56, y - 8, 2); blit(g, ART_COL, x + 56, y - 8, 2);
    if (keeper) drawAngel(g, keeper, x, y - 44);
    // 지붕
    g.fillStyle = '#b8862b'; g.fillRect(x - 70, y - 124, 140, 6);
    g.fillStyle = '#e8c260'; for (let i = 0; i < 9; i++) g.fillRect(x - 66 + i * 6, y - 130 - i * 3, 132 - i * 12, 6);
    g.fillStyle = '#fff0b0'; for (let i = 0; i < 9; i++) g.fillRect(x - 66 + i * 6, y - 130 - i * 3, 132 - i * 12, 2);
    g.fillStyle = '#ffd84d'; pxDisc(g, x, y - 162, 6); g.fillStyle = '#ffffff'; g.fillRect(x - 2, y - 166, 2, 2);
    // 줄무늬 차양 + 물결 끝
    for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#ffffff' : c1; g.fillRect(x - 72 + i * 16, y - 118, 16, 22); pxDisc(g, x - 64 + i * 16, y - 96, 8); g.fillRect(x - 72 + i * 16, y - 104, 16, 8); }
    g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x - 72, y - 100, 144, 4);
    // 계산대
    g.fillStyle = '#2b2340'; g.fillRect(x - 58, y - 36, 116, 30); g.fillStyle = '#fffdf8'; g.fillRect(x - 56, y - 34, 112, 26);
    g.fillStyle = '#e8c260'; g.fillRect(x - 58, y - 38, 116, 6); g.fillStyle = '#fff0b0'; g.fillRect(x - 58, y - 38, 116, 2);
    g.fillStyle = '#efe6d4'; for (let i = -2; i <= 2; i++) { g.fillRect(x + i * 22 - 4, y - 24, 8, 8); } g.fillStyle = '#e8c260'; for (let i = -2; i <= 2; i++) g.fillRect(x + i * 22 - 2, y - 22, 4, 4);
    g.fillStyle = '#e6dccb'; g.fillRect(x - 56, y - 10, 112, 2);
    plaque(g, x, y - 108, label);
    if (nid) npcName(g, x, y - 80, nid, false); // 상인 이름 (차양 아래 · 머리 위)
  }
  // ------------------------------------------------------------ NPC 말 걸기 (대화창) · 천상 상점 · 영역전 규칙서
  const NPCS = { // 말은 짧게: [조건] ➔ [결과] · 한 줄에 하나
    priest: { name: '신의 사제 루미엘', ch: 'Monk', color: '#6b4fb3', lines: ['어서 오세요, 하늘 신전에.', '신탁 제단 ➔ 마지막 날 소식', '남쪽 구름 문 ➔ 올라온 자리로 내려가요'] },
    build: { name: '건축 천사 아라엘', ch: 'Woman', color: '#3d5fb8', shop: 'build', lines: ['어서 와요! 바닥 · 벽 · 기둥 · 장식이 있어요.', '테마 = 모양만 달라요 · 효과는 같아요', '산 물건 ➔ 나라 저장소 ➔ 설치(G)로 우리 땅에', '벽 · 기둥 내구도 100 · ⚔ 맞으면 닳아요'] },
    vaccine: { name: '치유 천사 세라', ch: 'Princess', color: '#d64f86', lines: ['어서 와요. 여기선 쉬어 가요.', '도구 = 가방 ➔ 🔨 만들기 (나뭇가지 · 돌)', '마지막 날 ➔ 레이드 · 미리 준비해요'] },
    seed: { name: '정원 천사 플로라', ch: 'Villager2', color: '#3fa37a', shop: 'seed', lines: ['어서 와요! 밭 · 수로 · 씨앗 · 비료가 있어요.', '우리 땅 풀밭 + 괭이 ➔ 밭 ➔ 씨앗 심기', '수로 2칸 안 ➔ 20% 빨리 · 비료 ➔ 남은 시간 ½', '다 자람 ➔ R 수확 ➔ 저한테 팔기', '물고기도 사요 · 🌧 비 ➔ 귀한 물고기 ↑'] },
    smith: { name: '대장장이 천사 볼트', ch: 'Knight', color: '#c8503c', shop: 'weapon', from: 3, lines: ['대장간 불꽃으로 벼린 무기들이에요. 마음껏 골라 봐요!', '산 무기 ➔ 바로 들어요 · 여기서 바꿔 들기', '무기 없음 ➔ 맨주먹 · R 공격 · 꾹 = 차징'], closed: ['3일차에 문을 엽니다.', '그때 무기를 잔뜩 가져올게요!'] },
    stylist: { name: '꾸미기 신사 실크', ch: 'Noble', color: '#b07ae6', shop: 'hat', art: 'silk', artFace: [0.06, 0.02, 0.77], lines: ['어서 오시죠, 손님. 꾸밈의 방에 온 걸 환영합니다.', '물고기와 작물을 가져오면, 하늘의 코인으로 바꿔 드릴게요.', '한 번 맞이한 모자는 늘 그대 곁에 · 꾸미기 창에서 언제든 바꿔 써요.'] },
    war: { name: '길잡이 천사 미카', ch: 'KnightGold', color: '#c22f53', rules: true, lines: ['모르는 게 있으면 나한테 와.', '아래 [📖 게임 방법] · 아무 데서나 H'] },
    clerk: { name: '등록 천사 노엘', ch: 'Villager', color: '#277a58', desk: true, lines: ['나라가 없나요? ➔ 귀화 · 용병 · 건국 등록', '나라가 있나요? ➔ 인재 모집 올리기'] },
    rest: { name: '쉼터지기 하루', ch: 'Monk2', color: '#4bb3c4', lines: ['조용히 쉬어 가요.', '지금은 쉼터예요.'] },
  };
  const npcNameCache = new Map(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => npcNameCache.clear());
  function npcNameCv(id, role) { // NPC 이름: 상자 없이 금색 글자 + 위에 작은 하는 일 (12/10 사용자: 좀비고처럼 머리 위 금색 이름)
    const key = id + (role ? '|r' : ''); let c = npcNameCache.get(key); if (c) return c;
    const parts = NPCS[id].name.split(' '), nm = parts.pop(), rl = role ? parts.join(' ') : '', S = 2, F1 = `800 ${14 * S}px ${PFONT}`, F2 = `600 ${10 * S}px ${PFONT}`, cv = document.createElement('canvas'), g = cv.getContext('2d');
    g.font = F1; const w1 = g.measureText(nm).width; g.font = F2; const w2 = rl ? g.measureText(rl).width : 0;
    cv.width = Math.ceil(Math.max(w1, w2) + 10 * S); cv.height = (rl ? 32 : 20) * S; const W = cv.width, g2 = cv.getContext('2d'); g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.lineJoin = 'round';
    if (rl) { g2.font = F2; g2.lineWidth = 3 * S; g2.strokeStyle = 'rgba(20,12,28,0.92)'; g2.strokeText(rl, W / 2, 7 * S); g2.fillStyle = '#efe3c2'; g2.fillText(rl, W / 2, 7 * S); }
    const y1 = (rl ? 22 : 10) * S; g2.font = F1; g2.lineWidth = 4 * S; g2.strokeStyle = '#1a1020'; g2.strokeText(nm, W / 2, y1);
    const gr = g2.createLinearGradient(0, y1 - 7 * S, 0, y1 + 7 * S); gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.5, '#ffd34d'); gr.addColorStop(1, '#e0962a'); g2.fillStyle = gr; g2.fillText(nm, W / 2, y1);
    c = { cv, w: W / S, h: cv.height / S }; npcNameCache.set(key, c); return c;
  }
  function npcName(g, x, y, id, role = true) { // x = 가운데, y = 글자 아래 (화면 좌표로 그려서 또렷하게)
    const P = npcNameCv(id, role), m = g.getTransform(), sx = m.a * x + m.e, sy = m.d * y + m.f, w = P.w * m.a, h = P.h * m.d;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(P.cv, Math.round(sx - w / 2), Math.round(sy - h), Math.round(w), Math.round(h));
    if (!NPC_MET.has(id)) { // 아직 말 안 건 NPC = 이름 위에 통통 튀는 금색 ❗ (12/12 · 들어가면 누구한테 갈지 바로 보이게)
      const M = npcMarkCv(), k = m.a * 0.6, mw = M.width * k / 2, mh = M.height * k / 2, bob = Math.sin(performance.now() / 1000 * 4.5) * 3 * m.a;
      g.drawImage(M, Math.round(sx - mw / 2), Math.round(sy - h - mh - 2 * m.a + bob), Math.round(mw), Math.round(mh));
    }
    g.restore();
  }
  let NPC_MET; try { NPC_MET = new Set(JSON.parse(localStorage.getItem('mpNpcMet') || '[]')); } catch { NPC_MET = new Set(); }
  const npcMet = (id) => { if (NPC_MET.has(id)) return; NPC_MET.add(id); try { localStorage.setItem('mpNpcMet', JSON.stringify([...NPC_MET])); } catch {} };
  let npcMarkC = null;
  function npcMarkCv() { // 동그란 금 배지 + 아래 꼬리 + 가운데 진한 ! (2배로 그려 둠 · 화면 좌표로 붙임)
    if (npcMarkC) return npcMarkC;
    const S = 4, W = 20 * S, H = 26 * S, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), cx = W / 2, cy = 10 * S, r = 8 * S;
    g.fillStyle = 'rgba(255,214,90,0.28)'; g.beginPath(); g.arc(cx, cy, r + 2 * S, 0, Math.PI * 2); g.fill(); // 은은한 빛
    g.fillStyle = '#1a1020'; g.beginPath(); g.arc(cx, cy, r + 1.2 * S, 0, Math.PI * 2); g.moveTo(cx - 4 * S, cy + 6 * S); g.lineTo(cx, cy + 14 * S); g.lineTo(cx + 4 * S, cy + 6 * S); g.fill(); // 테두리 + 꼬리
    const gr = g.createLinearGradient(0, cy - r, 0, cy + r); gr.addColorStop(0, '#fff3b0'); gr.addColorStop(0.5, '#ffd34d'); gr.addColorStop(1, '#e0962a');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.moveTo(cx - 2.6 * S, cy + 6 * S); g.lineTo(cx, cy + 11.5 * S); g.lineTo(cx + 2.6 * S, cy + 6 * S); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.ellipse(cx - 3 * S, cy - 4.2 * S, 2.6 * S, 1.4 * S, -0.5, 0, Math.PI * 2); g.fill(); // 반짝
    g.fillStyle = '#5a2a10'; g.beginPath(); g.roundRect(cx - 1.4 * S, cy - 5.6 * S, 2.8 * S, 7.4 * S, 1.4 * S); g.fill(); g.beginPath(); g.arc(cx, cy + 4.2 * S, 1.5 * S, 0, Math.PI * 2); g.fill(); // !
    return (npcMarkC = cv);
  }
  const npcProp = (id, x, y, w = 1, lift = 0) => ({ x, y, w, h: 1, npc: id, draw: (g, X, Y) => { drawAngel(g, NPCS[id].ch, X, Y - lift); npcName(g, X, Y - lift - 44, id); } }); // w 2 = 두 칸 가운데에 섬 · lift = 제단 뒤로 조금 더 (얼굴이 보이게)
  const TALK = { npc: null, i: 0 };
  const faceCache = {};
  function cleanFace(k) { // 얼굴 그림의 검은 배경을 지우고 테두리 한 줄 (가장자리에서 같은 색만 지움)
    if (faceCache[k]) return faceCache[k];
    const c = artCanvas(40, 40, (g) => g.drawImage(ART.faces, (k % CHARS.cols) * 38, Math.floor(k / CHARS.cols) * 38, 38, 38, 1, 1, 38, 38));
    const g = c.getContext('2d'), im = g.getImageData(0, 0, 40, 40), d = im.data, bg = [d[(1 * 40 + 1) * 4], d[(1 * 40 + 1) * 4 + 1], d[(1 * 40 + 1) * 4 + 2]];
    const same = (i) => d[i * 4 + 3] === 0 || (Math.abs(d[i * 4] - bg[0]) < 8 && Math.abs(d[i * 4 + 1] - bg[1]) < 8 && Math.abs(d[i * 4 + 2] - bg[2]) < 8);
    const seen = new Uint8Array(1600), st = [];
    for (let i = 0; i < 40; i++) st.push(i, 1560 + i, i * 40, i * 40 + 39);
    while (st.length) { const i = st.pop(); if (seen[i] || !same(i)) continue; seen[i] = 1; d[i * 4 + 3] = 0; const x = i % 40, y = (i / 40) | 0; if (x > 0) st.push(i - 1); if (x < 39) st.push(i + 1); if (y > 0) st.push(i - 40); if (y < 39) st.push(i + 40); }
    const out = new Uint8ClampedArray(d);
    for (let i = 0; i < 1600; i++) if (!d[i * 4 + 3]) { const x = i % 40, y = (i / 40) | 0; if ((x > 0 && d[(i - 1) * 4 + 3]) || (x < 39 && d[(i + 1) * 4 + 3]) || (y > 0 && d[(i - 40) * 4 + 3]) || (y < 39 && d[(i + 40) * 4 + 3])) { out[i * 4] = 43; out[i * 4 + 1] = 35; out[i * 4 + 2] = 64; out[i * 4 + 3] = 255; } }
    g.putImageData(new ImageData(out, 40, 40), 0, 0);
    return (faceCache[k] = c);
  }
  function facePortrait(cv, npc) { // 큰 얼굴: 하늘 배경 + 날개 + 얼굴 + 고리
    const ill = npc.art && ART['n_' + npc.art];
    if (ill) { // 직접 그린 그림이 있는 NPC: 진홍 배경 + 그림의 얼굴 쪽 (부드럽게)
      cv.width = cv.height = 240; cv.style.imageRendering = 'auto'; const g = cv.getContext('2d'), [fx, fy, fw] = npc.artFace || [0, 0, 1];
      const bg = g.createRadialGradient(120, 110, 10, 120, 120, 170); bg.addColorStop(0, '#9a3346'); bg.addColorStop(1, '#2a0a12'); g.fillStyle = bg; g.fillRect(0, 0, 240, 240);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; const s = fw * ill.width; g.drawImage(ill, fx * ill.width, fy * ill.height, s, s, 0, 0, 240, 240); return; }
    cv.width = cv.height = 120; cv.style.imageRendering = '';
    const g = cv.getContext('2d'), W2 = cv.width, H2 = cv.height; g.imageSmoothingEnabled = false;
    const grd = g.createLinearGradient(0, 0, 0, H2); grd.addColorStop(0, '#bfe6ff'); grd.addColorStop(1, '#fff6e0'); g.fillStyle = grd; g.fillRect(0, 0, W2, H2);
    g.fillStyle = '#ffffff'; for (const [x, y, r] of [[18, 96, 16], [40, 104, 14], [100, 98, 18], [80, 108, 12]]) pxDisc(g, x * W2 / 120, y * H2 / 120, r);
    g.drawImage(WING, 0, 0, 14, 11, 2, 34, 42, 33); g.save(); g.translate(W2, 0); g.scale(-1, 1); g.drawImage(WING, 0, 0, 14, 11, 2, 34, 42, 33); g.restore();
    const k = Math.max(0, CHARS.names.indexOf(npc.ch));
    if (ART.faces) g.drawImage(cleanFace(k), 0, 0, 40, 40, 20, 24, 80, 80);
    else if (ART.chars) g.drawImage(ART.chars, (k % CHARS.cols) * 64, Math.floor(k / CHARS.cols) * 112, 16, 16, 28, 34, 64, 64);
    g.drawImage(HALO, 0, 0, 8, 3, 36, 8, 48, 18);
  }
  function talkPortrait(cv, npc) { // 대화창 큰 얼굴 (닌자 어드벤처 얼굴 CC0 확대) + 금 아치 액자 · 진홍 배경 · 날개 · 고리
    const ill = npc.art && ART['n_' + npc.art]; $('talk').classList.toggle('ill', !!ill);
    if (ill) { talkIllust(cv, ill); return; }
    if (cv.width !== 160) { cv.width = 160; cv.height = 176; }
    const g = cv.getContext('2d'), W2 = cv.width, H2 = cv.height, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }; g.imageSmoothingEnabled = false; g.clearRect(0, 0, W2, H2);
    const fx = 14, fy = 22, fw = W2 - 28, fh = H2 - 30, arch = (x, y, w, h) => { g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath(); };
    arch(fx - 6, fy - 6, fw + 12, fh + 10); g.fillStyle = '#1a0609'; g.fill(); arch(fx - 4, fy - 4, fw + 8, fh + 6); const gg = g.createLinearGradient(0, fy, 0, fy + fh); gg.addColorStop(0, '#fff0a8'); gg.addColorStop(0.5, '#e3b04a'); gg.addColorStop(1, '#8a5c1c'); g.fillStyle = gg; g.fill();
    arch(fx, fy, fw, fh); const bg = g.createRadialGradient(W2 / 2, fy + fh * 0.42, 6, W2 / 2, fy + fh * 0.5, fw * 0.75); bg.addColorStop(0, '#9a3346'); bg.addColorStop(0.55, '#4d1422'); bg.addColorStop(1, '#1e060c'); g.fillStyle = bg; g.fill();
    g.save(); arch(fx, fy, fw, fh); g.clip();
    g.globalAlpha = 0.18; g.fillStyle = '#ffd76a'; for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.32; g.beginPath(); g.moveTo(W2 / 2, fy + fh * 0.4); g.lineTo(W2 / 2 + Math.cos(a - 0.07) * 160, fy + fh * 0.4 + Math.sin(a - 0.07) * 160); g.lineTo(W2 / 2 + Math.cos(a + 0.07) * 160, fy + fh * 0.4 + Math.sin(a + 0.07) * 160); g.fill(); } g.globalAlpha = 1; // 뒤 빛줄기
    g.drawImage(WING, 0, 0, 14, 11, fx - 6, fy + 54, 56, 44); g.save(); g.translate(W2, 0); g.scale(-1, 1); g.drawImage(WING, 0, 0, 14, 11, fx - 6, fy + 54, 56, 44); g.restore();
    const k = Math.max(0, CHARS.names.indexOf(npc.ch)), S = 3.2, sz = Math.round(40 * S);
    if (ART.faces) g.drawImage(cleanFace(k), 0, 0, 40, 40, Math.round(W2 / 2 - sz / 2), fy + fh - sz - 6, sz, sz);
    else if (ART.chars) g.drawImage(ART.chars, (k % CHARS.cols) * 64, Math.floor(k / CHARS.cols) * 112, 16, 16, W2 / 2 - 56, fy + fh - 106, 112, 112);
    const sh = g.createLinearGradient(0, fy + fh - 20, 0, fy + fh); sh.addColorStop(0, 'rgba(36,10,18,0)'); sh.addColorStop(1, 'rgba(36,10,18,0.8)'); g.fillStyle = sh; g.fillRect(fx, fy + fh - 20, fw, 20); // 아래는 상자 색으로 스며듦
    g.restore();
    g.drawImage(HALO, 0, 0, 8, 3, W2 / 2 - 16, 6, 32, 12);
    R('#1a0609', fx - 8, fy + fh + 2, fw + 16, 6); R('#e3b04a', fx - 6, fy + fh + 2, fw + 12, 3); R('#fff0a8', fx - 6, fy + fh + 2, fw + 12, 1); // 액자 아래 받침
    for (const x of [fx - 2, fx + fw + 2]) { R('#1a0609', x - 4, fy + fh - 10, 8, 10); R('#ffe08a', x - 3, fy + fh - 9, 6, 6); }
  }
  function ovalFrame(g, ill, o) { // 동그란 금 액자 (코드로 그림: 구슬 · 소용돌이 · 잎 · 진홍 보석) + 진홍 배경 + 직접 그린 그림. 모자·손 등 위쪽은 액자 밖으로 튀어나오고 몸은 액자 안
    const { cx, cy, rx, ry, t } = o, TAU = Math.PI * 2, cut = cy - ry * (o.cut ?? 0.14);
    const ell = (ax, ay) => { g.beginPath(); g.ellipse(cx, cy, ax, ay, 0, 0, TAU); };
    const gold = (y0, y1) => { const q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, '#fff6c0'); q.addColorStop(0.28, '#f4cf5c'); q.addColorStop(0.62, '#c98e26'); q.addColorStop(1, '#7a4a12'); return q; };
    const DK = '#2a1606';
    const ring = () => {
      g.beginPath(); g.ellipse(cx, cy, rx + t + 4, ry + t + 4, 0, 0, TAU); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fillStyle = DK; g.fill('evenodd');
      g.beginPath(); g.ellipse(cx, cy, rx + t, ry + t, 0, 0, TAU); g.ellipse(cx, cy, rx, ry, 0, 0, TAU); g.fillStyle = gold(cy - ry - t, cy + ry + t); g.fill('evenodd');
      ell(rx + t * 0.5, ry + t * 0.5); g.lineWidth = t * 0.46; g.strokeStyle = 'rgba(96,56,10,0.55)'; g.stroke();
      ell(rx + t - 3, ry + t - 3); g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,248,210,0.9)'; g.stroke();
      ell(rx + 2, ry + 2); g.lineWidth = 4; g.strokeStyle = DK; g.stroke();
      ell(rx + 5, ry + 5); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,240,180,0.7)'; g.stroke();
      const n = 46, br = t * 0.2;
      for (let i = 0; i < n; i++) { const a = i / n * TAU, x = cx + Math.cos(a) * (rx + t * 0.5), y = cy + Math.sin(a) * (ry + t * 0.5); bead(x, y, br); }
    };
    const bead = (x, y, r) => { g.beginPath(); g.arc(x, y, r + 1.4, 0, TAU); g.fillStyle = DK; g.fill(); const q = g.createRadialGradient(x - r * 0.35, y - r * 0.4, 0.5, x, y, r); q.addColorStop(0, '#fffbe0'); q.addColorStop(0.45, '#f1c552'); q.addColorStop(1, '#8a5614'); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = q; g.fill(); };
    const gem = (x, y, r) => { g.beginPath(); g.ellipse(x, y, r + 5, r * 1.25 + 5, 0, 0, TAU); g.fillStyle = DK; g.fill(); g.beginPath(); g.ellipse(x, y, r + 3, r * 1.25 + 3, 0, 0, TAU); g.fillStyle = gold(y - r * 1.4, y + r * 1.4); g.fill();
      const q = g.createRadialGradient(x - r * 0.3, y - r * 0.5, 1, x, y, r * 1.3); q.addColorStop(0, '#ffb3bd'); q.addColorStop(0.35, '#d23a52'); q.addColorStop(1, '#4a0814'); g.beginPath(); g.ellipse(x, y, r, r * 1.25, 0, 0, TAU); g.fillStyle = q; g.fill(); g.lineWidth = 1.5; g.strokeStyle = DK; g.stroke();
      g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.5, r * 0.25, r * 0.4, -0.4, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.75)'; g.fill(); };
    const stroke3 = (w) => { g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = w + 5; g.strokeStyle = DK; g.stroke(); g.lineWidth = w; g.strokeStyle = '#e2ad3e'; g.stroke(); g.lineWidth = Math.max(1.5, w * 0.3); g.strokeStyle = 'rgba(255,246,196,0.95)'; g.stroke(); };
    const scroll = (x, y, r, rot, flip) => { // C 소용돌이 + 꼬리
      g.save(); g.translate(x, y); g.rotate(rot); g.scale(flip ? -1 : 1, 1); g.beginPath();
      g.moveTo(-r * 0.2, r * 1.9); g.quadraticCurveTo(r * 1.25, r * 1.2, r, 0);
      for (let th = 0; th <= 4.9; th += 0.12) { const rr = r * (1 - th / 6.4); g.lineTo(Math.cos(-th) * rr, Math.sin(-th) * rr); }
      stroke3(r * 0.36); const e = r * (1 - 4.9 / 6.4); bead(Math.cos(-4.9) * e, Math.sin(-4.9) * e, r * 0.2); g.restore(); };
    const leaf = (x, y, len, rot) => { g.save(); g.translate(x, y); g.rotate(rot); const w = len * 0.34;
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.3, -w * 1.3, len * 0.8, -w * 0.6, len, 0); g.bezierCurveTo(len * 0.8, w * 0.6, len * 0.3, w * 1.3, 0, 0);
      g.lineWidth = 5; g.strokeStyle = DK; g.stroke(); g.fillStyle = gold(-w, w); g.fill(); g.beginPath(); g.moveTo(len * 0.1, 0); g.quadraticCurveTo(len * 0.5, -w * 0.25, len * 0.88, 0); g.lineWidth = 2; g.strokeStyle = 'rgba(110,64,12,0.8)'; g.stroke();
      g.beginPath(); g.moveTo(len * 0.18, -w * 0.45); g.quadraticCurveTo(len * 0.5, -w * 0.75, len * 0.78, -w * 0.25); g.lineWidth = 1.6; g.strokeStyle = 'rgba(255,248,210,0.9)'; g.stroke(); g.restore(); };
    const side = (s) => { // 옆 장식 (s=-1 왼쪽, 1 오른쪽): 큰 소용돌이 둘 + 잎 셋 + 진홍 보석 — 앞뒤가 바뀌는 자리를 가림
      const x = cx + s * (rx + t * 0.5), y = cut + 6;
      leaf(x + s * 4, y, 50, s > 0 ? -0.55 : Math.PI + 0.55); leaf(x + s * 6, y + 2, 56, s > 0 ? 0.05 : Math.PI - 0.05); leaf(x + s * 4, y + 4, 48, s > 0 ? 0.62 : Math.PI - 0.62);
      scroll(x + s * 14, y - 26, 17, s > 0 ? 0.3 : -0.3, s < 0); scroll(x + s * 14, y + 34, 15, s > 0 ? Math.PI - 0.3 : -Math.PI + 0.3, s > 0);
      gem(x, y + 2, 11); };
    const shell = (x, y, r) => { // 아래 조개 부채
      g.beginPath(); g.moveTo(x - r, y); g.arc(x, y, r, Math.PI, 0, true); g.closePath(); g.lineWidth = 5; g.strokeStyle = DK; g.stroke(); g.fillStyle = gold(y, y + r); g.fill();
      for (let i = 1; i < 8; i++) { const a = Math.PI * i / 8; g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x - Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92); g.lineWidth = 2; g.strokeStyle = 'rgba(110,64,12,0.85)'; g.stroke(); }
      g.beginPath(); g.arc(x, y, r - 4, Math.PI * 0.15, Math.PI * 0.55); g.lineWidth = 2; g.strokeStyle = 'rgba(255,248,210,0.85)'; g.stroke(); };
    // 1) 뒤 고리 (위쪽 반은 인물 뒤에 남음) + 안쪽 진홍 바탕
    ring();
    if (o.top !== false) for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * 0.95, x = cx + Math.cos(a) * (rx + t * 0.5), y = cy + Math.sin(a) * (ry + t * 0.5); leaf(x, y, 34, a - s * 0.9); leaf(x, y, 30, a - s * 2.1); bead(x, y, 7); }
    ell(rx, ry); const bg = g.createRadialGradient(cx, cy - ry * 0.25, 12, cx, cy, Math.max(rx, ry) * 1.05); bg.addColorStop(0, '#a43a4e'); bg.addColorStop(0.5, '#5a1828'); bg.addColorStop(1, '#22060e'); g.fillStyle = bg; g.fill();
    g.save(); ell(rx, ry); g.clip(); g.globalAlpha = 0.13; g.fillStyle = '#ffd98a';
    for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + (i - 4) * 0.3; g.beginPath(); g.moveTo(cx, cy - ry * 0.2); g.lineTo(cx + Math.cos(a - 0.06) * 600, cy - ry * 0.2 + Math.sin(a - 0.06) * 600); g.lineTo(cx + Math.cos(a + 0.06) * 600, cy - ry * 0.2 + Math.sin(a + 0.06) * 600); g.fill(); }
    g.globalAlpha = 1; g.restore();
    // 2) 인물: 액자 안 + 자른 선(cut) 위쪽은 밖으로
    if (ill) { g.save(); g.beginPath(); g.ellipse(cx, cy, rx + 2, ry + 2, 0, 0, TAU); g.rect(0, 0, o.W, cut); g.clip('nonzero');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.shadowColor = 'rgba(255,214,150,0.55)'; g.shadowBlur = 12; g.drawImage(ill, o.ix, o.iy, o.iw, o.ih); g.shadowColor = 'rgba(10,0,4,0.55)'; g.shadowBlur = 18; g.shadowOffsetX = 4; g.shadowOffsetY = 8;
      g.drawImage(ill, o.ix, o.iy, o.iw, o.ih); g.restore();
      g.save(); g.beginPath(); g.rect(0, cut, o.W, o.H); g.clip(); ell(rx, ry); g.clip(); // 아래쪽 몸은 액자 속으로 스며듦
      const sh = g.createLinearGradient(0, cut, 0, cy + ry); sh.addColorStop(0, 'rgba(30,6,12,0)'); sh.addColorStop(0.35, 'rgba(30,6,12,0.12)'); sh.addColorStop(1, 'rgba(30,6,12,0.72)'); g.fillStyle = sh; g.fillRect(0, cut, o.W, o.H);
      const rim = g.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.7, cx, cy, Math.max(rx, ry) * 1.02); rim.addColorStop(0, 'rgba(30,6,12,0)'); rim.addColorStop(1, 'rgba(30,6,12,0.45)'); g.fillStyle = rim; g.fillRect(0, cut + 24, o.W, o.H); g.restore(); }
    // 3) 앞 고리 (자른 선 아래) + 장식
    g.save(); g.beginPath(); g.rect(0, cut, o.W, o.H); g.clip(); ring(); g.restore();
    const by = cy + ry + t;
    scroll(cx - 30, by + 2, 16, Math.PI * 0.5 + 0.2, false); scroll(cx + 30, by + 2, 16, -Math.PI * 0.5 - 0.2, true);
    shell(cx, by - 4, 30); gem(cx, by + 4, 10);
    for (const s of [-1, 1]) { const a = Math.PI / 2 + s * 0.78, x = cx + Math.cos(a) * (rx + t * 0.5), y = cy + Math.sin(a) * (ry + t * 0.5); leaf(x, y, 40, a + s * 0.9); leaf(x, y, 36, a + s * 2.0); bead(x, y, 8); }
    side(-1); side(1);
  }
  function talkIllust(cv, ill) { // 직접 그린 NPC 그림 (실크): 동그란 금 액자 안에 크게, 모자·손은 액자 밖으로 튀어나옴 (2배 해상도로 부드럽게)
    cv.width = 500; cv.height = 680; const g = cv.getContext('2d'); g.clearRect(0, 0, 500, 680);
    const w = ill.width, h = ill.height; ovalFrame(g, ill, { W: 500, H: 680, cx: 250, cy: 438, rx: 168, ry: 172, t: 28, ix: 250 - w / 2 + 12, iy: 6, iw: w, ih: h });
  }
  function openTalk(id) {
    const npc = NPCS[id]; TALK.npc = id; TALK.i = 0; npcMet(id); // 한 번 말 걸면 ❗ 사라짐
    $('talkName').textContent = npc.name; $('talkName').style.background = npc.color;
    talkPortrait($('talkFace'), npc); showTalkLine(); $('talk').hidden = false; SND.play('ok');
  }
  function showTalkLine() { // 스페이스(또는 E·클릭)로 다음 줄, 마지막 줄에서 누르면 대화 끝 (다시 말 걸면 처음부터)
    const npc = NPCS[TALK.npc], lines = npc.from && DAY < npc.from ? npc.closed : npc.lines;
    TALK.lines = lines; const text = lines[Math.min(TALK.i, lines.length - 1)], last = TALK.i >= lines.length - 1;
    $('talkText').textContent = text;
    $('talkMore').textContent = last ? '■ Space 닫기' : `▼ Space (${TALK.i + 1}/${lines.length})`;
    const btn = [];
    if (npc.shop && !(npc.from && DAY < npc.from && MPRules.NUM.pvp.on)) btn.push([npc.shop === 'weapon' && !MPRules.NUM.pvp.on ? '🔨 만들기' : '물건 보기', () => { const id = TALK.npc; closeTalk(); openShop(npc.shop, id); }]);
    if (npc.rules) btn.push(['📖 게임 방법', () => { closeTalk(); openGuide(); }]);
    if (npc.desk) btn.push(['등록 창구', () => { closeTalk(); $('wanderMsg').textContent = '나라가 없다면 여기서 등록하세요.'; renderWander(); $('wanderBox').hidden = false; }]);
    btn.push(['잘 있어요', closeTalk]);
    const box = $('talkBtns'); box.innerHTML = ''; btn.forEach(([label, fn], k) => { const b = document.createElement('button'), sp = document.createElement('span'); b.type = 'button'; sp.textContent = label; b.appendChild(sp); if (k === 0 && btn.length > 1) b.className = 'main'; b.onclick = (e) => { e.stopPropagation(); fn(); }; box.appendChild(b); }); // 오른쪽 위 깃발 선택지
  }
  function talkNext() { if (!TALK.npc) return; if (TALK.i >= TALK.lines.length - 1) closeTalk(); else { TALK.i++; showTalkLine(); SND.play('ok'); } }
  function closeTalk() { $('talk').hidden = true; TALK.npc = null; }
  $('talk').addEventListener('click', talkNext);
  // 상점 물건 그림 (16×16 도트)
  const ICON = {
    floor: pxRows(['................', '.CCCCCCCCCCCCCC.', '.CccCccCccCccCC.', '.CcCCcCCcCCcCcC.', '.CCCCCCCCCCCCCC.', '.CccCccCccCccCC.', '.CcCCcCCcCCcCcC.', '.CCCCCCCCCCCCCC.', '.CccCccCccCccCC.', '.CcCCcCCcCCcCcC.', '.CCCCCCCCCCCCCC.', '.CccCccCccCccCC.', '.CcCCcCCcCCcCcC.', '.CCCCCCCCCCCCCC.', '.dddddddddddddd.', '................'], { C: '#e8c260', c: '#fff0b0', d: '#b8862b' }),
    wall: pxRows(['................', '.KKKKKKKKKKKKKK.', '.RRRrKRRRrKRRRK.', '.RrrrKRrrrKRrrK.', '.KKKKKKKKKKKKKK.', '.RrKRRRrKRRRrKR.', '.rrKRrrrKRrrrKr.', '.KKKKKKKKKKKKKK.', '.RRRrKRRRrKRRRK.', '.RrrrKRrrrKRrrK.', '.KKKKKKKKKKKKKK.', '.RrKRRRrKRRRrKR.', '.rrKRrrrKRrrrKr.', '.KKKKKKKKKKKKKK.', '.dddddddddddddd.', '................'], { K: '#5a4a6e', R: '#d9826a', r: '#b9604c', d: '#3b2f4a' }),
    trap: pxRows(['................', '................', '..S..S..S..S....', '..SS.SS.SS.SS...', '..S.S.S.S.S.S...', '.MMMMMMMMMMMMM..', '.MmmmmmmmmmmmM..', '.MmmmmBBBmmmmM..', '.MmmmmBbBmmmmM..', '.MmmmmBBBmmmmM..', '.MmmmmmmmmmmmM..', '.MMMMMMMMMMMMM..', '..S.S.S.S.S.S...', '..SS.SS.SS.SS...', '..S..S..S..S....', '................'], { S: '#c8ced8', M: '#5a5a6e', m: '#8a8aa0', B: '#e8423c', b: '#ffb0a8' }),
    vaccine: pxRows(['......WWWW......', '......WggW......', '.......gg.......', '......GGGG......', '.....GwwwwG.....', '....GwwPPwwG....', '....GwPPPPwG....', '....GwwPPwwG....', '....GPPPPPPG....', '....GPPPPPPG....', '....GPPPPPPG....', '....GPPPPPPG....', '....GPPPPPPG....', '.....GPPPPG.....', '......GGGG......', '................'], { W: '#e8c260', g: '#b8862b', G: '#5a4a6e', w: '#ffffff', P: '#ff8fb1' }),
    seed: pxRows(['................', '.....TTTTTT.....', '......TttT......', '.....BBBBBB.....', '....BbbbbbbB....', '...BbbbbbbbbB...', '...BbbSbbSbbB...', '..BbbbbSSbbbbB..', '..BbbbSSSSbbbB..', '..BbbbbSSbbbbB..', '..BbbbbbbbbbbB..', '..BbbbbbbbbbbB..', '...BbbbbbbbbB...', '....BBBBBBBB....', '................', '................'], { T: '#5a3416', t: '#8a5a2b', B: '#8a5a2b', b: '#d9a066', S: '#5fbf6a' }),
  };
  function hatStandIco(c, id) { // 진열장 받침대 (나무 머리 모양 + 목 + 둥근 받침, 픽셀) 위에 모자
    const g = c.getContext('2d'), W = c.width, H2 = c.height, cx = W / 2; g.clearRect(0, 0, W, H2); g.imageSmoothingEnabled = false;
    const P = (col, x, y, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x, y, w, h); }, inE = (x, y, ex, ey, rx, ry) => ((x + 0.5 - ex) / rx) ** 2 + ((y + 0.5 - ey) / ry) ** 2 <= 1;
    const blob = (ex, ey, rx, ry, col, shade, hi) => { for (let y = 0; y < H2; y++) for (let x = 0; x < W; x++) { if (inE(x, y, ex, ey, rx, ry)) P(x > ex + rx * 0.35 ? shade : col, x, y); else if (inE(x - 1, y, ex, ey, rx, ry) || inE(x + 1, y, ex, ey, rx, ry) || inE(x, y - 1, ex, ey, rx, ry) || inE(x, y + 1, ex, ey, rx, ry)) P('#1a0d07', x, y); } if (hi) P(hi, Math.floor(ex - rx * 0.45), Math.floor(ey - ry * 0.4), 1, 2); };
    blob(cx, H2 - 2.6, 6, 1.9, '#6a3c22', '#4a2814'); P('#f0c860', cx - 4, H2 - 4, 8, 1); // 둥근 받침 + 금 테
    P('#1a0d07', cx - 2, 13, 4, 6); P('#a87a48', cx - 1, 13, 2, 6); P('#7a5230', cx, 13, 1, 6); // 목
    blob(cx, 10, 4.2, 4.6, '#e8d2a8', '#c4a476', '#fffaf0'); // 머리
    drawHat(g, cx, 6, id, 1);
  }
  let SHOP_KIND = 'build', SHOP_TAB = 'all', SHOP_NPC = 'build'; // 상점마다 자기 물건만 (건축 상점 안의 탭은 종류: 전체·바닥·방벽·덫, 나중에 테마)
  function openShop(tab = 'build', npcId) {
    if (tab === 'build') { toast('건축 자재 = 우리 제작소 안 제작대 ➔ 저장소로'); return; }
    if (tab === 'craft' || (tab === 'weapon' && !MPRules.NUM.pvp.on)) { openCraft(); return; } // 작업대는 나라 없어도 됨
    const me = myView && myView.me;
    if (!me && tab !== 'hat' && tab !== 'weapon') { toast('나라 있어야 ✅ (나라 저장소에서 내요)'); return; } // 모자·무기는 내 코인이라 나라 없어도 됨
    if (tab === 'weapon' && !MPRules.NUM.pvp.on) { openCraft(); return; } // 싸우기 꺼 두면 이 자리는 작업대
    SHOP_KIND = tab; SHOP_TAB = 'all'; SHOP_NPC = npcId || ({ weapon: 'smith', hat: 'stylist' }[tab]) || tab;
    const npc = NPCS[SHOP_NPC], ill = npc.art && ART['n_' + npc.art], wd = tab === 'hat' && !!ill; $('shopWho').textContent = npc.name;
    $('shopBox').classList.toggle('wardrobe', wd); if (wd) talkIllust($('shopFace'), ill); else facePortrait($('shopFace'), npc); // 모자 가게 = 옷장 진열장 창 + 실크 금 액자 크게
    $('shopSay').textContent = npc.lines[0];
    renderShop(); $('shopBox').hidden = false;
  }
  function renderShop() {
    const me = (myView && myView.me) || (SHOP_KIND === 'hat' || SHOP_KIND === 'weapon' ? { coin: 0, items: {} } : null); if (!me) return;
    const P = MPRules.NUM.price;
    const tabs = SHOP_KIND === 'build' ? [['heaven', '☁ 천상'], ['forest', '🌲 숲'], ['winter', '❄ 겨울'], ['stone', '🪨 돌'], ['trap', '🪤 덫']] : SHOP_KIND === 'seed' ? [['buy', '🌱 씨앗·밭'], ['sell', '🧺 작물·물고기 팔기']] : [];
    if (SHOP_KIND === 'seed' && SHOP_TAB !== 'sell') SHOP_TAB = 'buy';
    if (SHOP_KIND === 'build' && !tabs.some(([k]) => k === SHOP_TAB)) SHOP_TAB = 'heaven';
    $('shopTabs').hidden = !tabs.length;
    $('shopTabs').innerHTML = tabs.map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${k === SHOP_TAB}">${l}</button>`).join('');
    for (const b of $('shopTabs').querySelectorAll('[data-tab]')) b.onclick = () => { SHOP_TAB = b.dataset.tab; renderShop(); };
    $('shopCoin').innerHTML = SHOP_KIND === 'hat' || SHOP_KIND === 'weapon' || (SHOP_KIND === 'seed' && SHOP_TAB === 'sell') ? `내 코인 ${money(MY_PCOIN)} <small>[물고기·작물 팔기] ➔ 코인${SHOP_KIND === 'hat' ? ' · 모자 = 모두에게 보여요' : ''}</small>` : (SHOP_KIND === 'build' ? `📦 우리 저장소 · 목재 <b>${me.wood || 0}</b> · 돌 <b>${me.stone || 0}</b> · 철 <b>${me.ore || 0}</b> <small>[재료] ➔ 나라 저장소</small>` : `내 코인 ${money(MY_PCOIN)} <small>산 물건 ➔ 나라 저장소</small>`);
    const card = (k, name, desc, price, counts, have) => `<div class="hvCard"><canvas data-ico="${k}" width="64" height="64"></canvas><div class="hvInfo"><b>${name}</b><small>${desc}</small>${have != null ? `<i>가진 것 ${have}개</i>` : ''}</div><div class="hvBuy"><span class="price">${typeof price === 'object' ? `🔨 ${MPRules.costText(price)}` : money(price)}${counts ? '<small>/개</small>' : ''}</span><div>${(counts || [1]).map((c) => `<button type="button" data-buy="${k}" data-n="${c}" ${(typeof price === 'object' ? Object.entries(price).some(([m2, v]) => (me[m2] || 0) < v * c) : MY_PCOIN < price * c) ? 'disabled' : ''}>${counts ? c + '개' : typeof price === 'object' ? '만들기' : '사기'}</button>`).join('')}</div></div></div>`; // 건축물 = 저장소 재료로 만들기, 씨앗·백신 = 내 코인
    let html = '';
    const want = (k) => SHOP_TAB === 'all' || SHOP_TAB === k;
    const CAT_DESC = { floor: '우리 국민이 1.5배 빨라져요', wall: `다른 나라 사람을 막아요 · 내구도 ${MPRules.NUM.buildHp}`, deco: '꾸미기 · 밟고 지나갈 수 있어요', bridge: '물 위에 놓으면 누구나 건널 수 있어요 · 이어 놓을수록 다리가 길고 멋있어져요', trap: '밟은 적이 3초 동안 못 움직여요 · 적에겐 안 보임' };
    const CNT = { floor: [1, 5, 20], wall: [1, 5, 10], deco: [1, 5], trap: [1, 3], bridge: [1, 5, 10] };
    if (SHOP_KIND === 'build') html = MPRules.BUILD.filter((b) => !FARM_CATS.has(b.cat) && b.cat !== 'crop' && (SHOP_TAB === 'trap' ? b.cat === 'trap' : b.theme === SHOP_TAB && b.cat !== 'trap')).map((b) => card(b.id, b.name, CAT_DESC[b.cat], MPRules.costOf(b), CNT[b.cat], me.items[b.id] || 0)).join('');
    else if (false) html = (want('floor') ? card('floor', '황금 바닥', '우리 국민이 1.5배 빨라져요', P.floor, [1, 5, 20], me.items.floor) : '') + (want('wall') ? card('wall', '방벽', '다른 나라 사람을 막아요 (5초 맞으면 부서짐)', P.wall, [1, 5, 10], me.items.wall) : '') + (want('trap') ? card('trap', '덫', '밟은 적이 3초 동안 못 움직여요 · 적에겐 안 보임', P.trap, [1, 3], me.items.trap) : '');
    else if (SHOP_KIND === 'weapon') { const bare = myWeapon() === 'fist', wd = (W5) => W5.proj ? `멀리 ${W5.range}px` : `앞 ${W5.reach}px`;
      html = `<div class="hvCard"><canvas data-wpn="fist" width="64" height="64"></canvas><div class="hvInfo"><b>맨주먹</b><small>무기를 안 들면 맨주먹 · 피해 ${MPRules.WEAPONS.fist.dmg.join('~')}</small>${bare ? '<i>✔ 지금 맨주먹</i>' : ''}</div><div class="hvBuy"><span class="price">무료</span><div><button type="button" data-equip="" ${bare ? 'disabled' : ''}>내려놓기</button></div></div></div>`
        + Object.entries(MPRules.WEAPONS).filter(([, W5]) => W5.price).map(([k, W5]) => { const own = MY_WEAPONS[k], on = MY_WEAPON === k && own; return `<div class="hvCard"><canvas data-wpn="${k}" width="64" height="64"></canvas><div class="hvInfo"><b>${W5.name}</b><small>피해 ${W5.dmg.join('~')} · ${wd(W5)} · ${(W5.cd / 1000).toFixed(1)}초마다${W5.boom ? ' · 폭발' : ''}</small>${on ? '<i>✔ 들고 있어요</i>' : own ? '<i>가지고 있어요</i>' : ''}</div><div class="hvBuy"><span class="price">${money(W5.price)}</span><div>${own ? `<button type="button" data-equip="${k}" ${on ? 'disabled' : ''}>${on ? '듦' : '들기'}</button>` : `<button type="button" data-buywpn="${k}" ${MY_PCOIN < W5.price ? 'disabled' : ''}>사기</button>`}</div></div></div>`; }).join(''); }
    else if (SHOP_KIND === 'hat') html = Object.entries(HATS).map(([k, H]) => { const owned = MY_HATS[k], wearing = player.look.hat === k, price = MPRules.HAT_PRICE[k]; // 진열장 한 칸: 조명 · 받침대 위 모자 · 나무 선반 · 금 이름표 · 매단 가격표
      return `<div class="wdNiche${wearing ? ' on' : owned ? ' own' : ''}"><span class="wdTag">${wearing ? '✔ 쓰는 중' : owned ? '✔ 내 것' : money(price)}</span><canvas data-hat-ico="${k}" width="20" height="22"></canvas><i class="wdShelf"></i><b class="wdName">${H.name}</b>${owned ? `<button type="button" class="wdBtn" data-wear="${wearing ? '' : k}">${wearing ? '벗기' : '쓰기'}</button>` : `<button type="button" class="wdBtn" data-buyhat="${k}" ${MY_PCOIN < price ? 'disabled' : ''}>사기</button>`}</div>`; }).join('');
    else if (SHOP_TAB === 'buy') html = '<p class="stEmpty">밭·수로는 우리 제작소 안 제작대에서 재료로 만들어요</p>' + [['fert', '심은 작물에 주면 남은 시간이 절반!', [1, 5]]].map(([id, d, c]) => card(id, BUILD_BY[id].name, d, BUILD_BY[id].price, c, me.items[id] || 0)).join('')
      + Object.entries(CROPS).map(([k, c]) => card('s_' + k, c.name + ' 씨앗', `${fmtLeft(c.min * 60e3)} ➔ ${c.yield}개 수확 · 1개 ${money(c.sell)}`, c.seed, [1, 5, 9], me.items['s_' + k] || 0)).join('');
    else { const owned = MPRules.BUILD.filter((b) => b.cat === 'crop' && (b.fish ? MY_BAG[b.id] > 0 : me.items[b.id] > 0)); html = owned.length ? owned.map((b) => { const n2 = b.fish ? MY_BAG[b.id] : me.items[b.id]; return `<div class="hvCard"><canvas data-ico="${b.id}" width="64" height="64"></canvas><div class="hvInfo"><b>${b.name}</b><small>1개 ${money(b.sell)} · ${b.fish ? '내 가방 ➔ 100% 나' : '나라 저장소 ➔ 100% 나'}</small><i>가진 것 ${n2}개</i></div><div class="hvBuy"><span class="price">${money(b.sell * n2)}<small> 전부</small></span><div><button type="button" data-sell="${b.id}" data-n="1">1개</button><button type="button" data-sell="${b.id}" data-n="${n2}">전부</button></div></div></div>`; }).join('') : '<div class="hvSoon"><p><b>팔 것이 없어요</b><br>🌾 밭에서 키우기 · 🎣 물가에서 낚시<br><small>팔면 ➔ 100% 내 코인</small></p></div>'; }
    $('shopBody').innerHTML = html;
    for (const c of $('shopBody').querySelectorAll('[data-hat-ico]')) hatStandIco(c, c.dataset.hatIco);
    for (const c of $('shopBody').querySelectorAll('[data-wpn]')) { const S2 = TOOL[WPN_SPR[c.dataset.wpn]], g = c.getContext('2d'); g.imageSmoothingEnabled = false; if (!S2) { g.font = '34px sans-serif'; g.textAlign = 'center'; g.fillText('👊', 32, 44); continue; } const k = Math.max(1, Math.min(56 / S2.cv.width, 56 / S2.cv.height) | 0); g.save(); g.translate(32, 32); g.rotate(S2.noRot ? 0 : 0.6); g.drawImage(S2.cv, -S2.cv.width * k / 2, -S2.cv.height * k / 2, S2.cv.width * k, S2.cv.height * k); g.restore(); }
    for (const b of $('shopBody').querySelectorAll('[data-buywpn]')) b.onclick = () => ws.send(JSON.stringify({ t: 'buyWeapon', w: b.dataset.buywpn }));
    for (const b of $('shopBody').querySelectorAll('[data-equip]')) b.onclick = () => ws.send(JSON.stringify({ t: 'equipWeapon', w: b.dataset.equip }));
    for (const b of $('shopBody').querySelectorAll('[data-buyhat]')) b.onclick = () => ws.send(JSON.stringify({ t: 'buyHat', id: b.dataset.buyhat }));
    for (const b of $('shopBody').querySelectorAll('[data-wear]')) b.onclick = () => { player.look.hat = b.dataset.wear; saveLook(); renderShop(); };
    for (const c of $('shopBody').querySelectorAll('[data-tool]')) { const g = c.getContext('2d'), T2 = TOOL[{ pick: 'pick', rod: 'rod', shovel: 'shovel', axe: 'axe' }[c.dataset.tool]]; g.imageSmoothingEnabled = false; const k = Math.min(56 / T2.cv.width, 56 / T2.cv.height) | 0; g.save(); g.translate(32, 32); g.rotate(T2.diag ? 0 : 0.5); g.drawImage(T2.cv, -T2.cv.width * k / 2, -T2.cv.height * k / 2, T2.cv.width * k, T2.cv.height * k); g.restore(); }
    for (const c of $('shopBody').querySelectorAll('[data-ico]')) { if (BUILD_BY[c.dataset.ico]) { itemIcon(c, c.dataset.ico); continue; } const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(ICON[c.dataset.ico], 0, 0, 64, 64); }
    for (const b of $('shopBody').querySelectorAll('[data-sell]')) b.onclick = () => { ws.send(JSON.stringify({ t: 'sell', item: b.dataset.sell, n: +b.dataset.n })); $('shopSay').textContent = '싱싱하네요! 판 돈은 내 코인으로 들어갔어요.'; SND.play('coin'); setTimeout(() => { if (!$('shopBox').hidden) renderShop(); }, 500); };
    for (const b of $('shopBody').querySelectorAll('[data-buy]')) b.onclick = () => { ws.send(JSON.stringify({ t: 'buy', item: b.dataset.buy, n: +b.dataset.n })); $('shopSay').textContent = ['다 만들었어요! 저장소로 보냈어요.', '좋은 선택이에요!', '또 와요~'][(Math.random() * 3) | 0]; SND.play('coin'); setTimeout(() => { if (!$('shopBox').hidden) renderShop(); }, 500); };
  }
  // 게임 방법 (H): 설명 규칙 = [조건] ➔ [결과] · 기호(⚔ 🛡 🔄 ✋ ✅) · 갈래는 표 · 순서는 1.➔2.➔3.
  const G_TBL = (head, rows) => `<table class="gTbl"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
  const G_FLOW = (steps) => `<ol class="gFlow">${steps.map((s2) => `<li>${s2}</li>`).join('')}</ol>`;
  const G_IF = (pairs) => `<ul class="gIf">${pairs.map(([a, b]) => `<li><span>${a}</span><i>➔</i><b>${b}</b></li>`).join('')}</ul>`;
  function guideBook() {
    const N = MPRules.NUM, C = N.crystal, T2 = MPRules.INV;
    return [
      ['🎮 조작', G_TBL(['키', '하는 일'], [['WASD · 방향키', '걷기'], ['<kbd>R</kbd>', '줍기 · 손에 든 것 쓰기 · 몬스터 공격 (꾹 = 차징)'], ['<kbd>F</kbd> · <kbd>0</kbd>~<kbd>6</kbd> · 휠', '도구칸 바꾸기'], ['<kbd>M</kbd>', '말 걸기 · 열기'], ['<kbd>E</kbd>', '제단 · 비석 던전'], ['<kbd>I</kbd> · <kbd>Tab</kbd>', '가방'], ['<kbd>Q</kbd>', '든 물건 1개 버리기'], ['<kbd>N</kbd> · <kbd>T</kbd>', '지도 · 집(수도)으로'], ['<kbd>B</kbd> · <kbd>K</kbd> · <kbd>G</kbd>', '나라 · 마법 · 설치'], ['<kbd>C</kbd>', '옆 사람과 거래'], ['<kbd>L</kbd>', '레벨 · 직업'], ['<kbd>H</kbd>', '이 책']])],
      ['🔁 하루 흐름', G_FLOW(['바닥 재료 줍기 (빈손 <kbd>R</kbd>)', '가방 ➔ 🔨 만들기 = 도구', '도구 손에 들기 (<kbd>F</kbd>)', '나무 · 산 · 물 앞에서 <kbd>R</kbd>', '저장소에 넣기 ➔ ⭐ 기여도 · 팔기 ➔ 코인'])],
      ['⭐ 레벨 · 직업', G_IF([['채집 · 낚시 · 농사 · 만들기', `경험치 ➔ 레벨 (최대 Lv${MPRules.LEVEL.max})`], ['└ 이런 생활 일', `하루 ${N.xpLifeCap}까지`], ['퍼즐 · 점령 · 수정 · 털기', '경험치 많이 · 제한 없음']]) + G_TBL(['레벨', '직업 (<kbd>L</kbd> · 폰: ⭐ 경험치 줄)'], [[`Lv${MPRules.JOB_LV[0]}`, '견습 · 8직업 중 고르기 · 바꾸기 ✅'], [`Lv${MPRules.JOB_LV[1]}`, '각성2 · 평생 이 직업 · 조건 더'], [`Lv${MPRules.JOB_LV[2]}`, '각성3 · 칭호 고르기 · 서버 처음 = 「최초의 ○○」']]) + `<p class="gNote">직업 도구 = 내구도 무한 · 버리기 · 거래 · 상자 ✋</p>`],
      ['🏘 중립 마을 (광장마다 5채)', G_TBL(['건물', '안에서'], [['🎩 꾸미기 가게', '모자'], ['⚒ 대장간', '무기 사기 · 모루 = 강화 +1~+10 (공격 +8%씩) · 던전 터렛 만들기 (우리 비석 던전에 R)'], ['⚗ 물약제작소', '가마솥 = 물약 · 씨앗 사기 · 작물·물고기 팔기'], ['🎯 훈련소', '허수아비 때리기 = 경험치 (하루 한도)'], ['🧱 건축 상점', '건축물 사기 · 빛·가구 만들기']]) + `<p class="gNote">문 앞 <kbd>M</kbd> = 들어가기 · 아래 문 = 나가기</p>`],
      ['👾 몬스터 · 싸움', G_IF([['몬스터 영역에서 <kbd>R</kbd>', '몬스터 때리기 (꾹 = 차징 · 맨주먹은 약해요)'], ['막타', '경험치 · 코인 · 전리품 · 재료'], ['10% 넘게 도움', '경험치 절반'], ['보스 (빨간 원 = 곧 터짐)', '여럿이 · 3% 넘게 때리면 모두 보상 · 3시간 뒤 다시'], ['중립 · 나라 땅', '몬스터가 안 때림 · 나도 못 때림'], ['몬스터 영역에서 쓰러짐', '가방 그대로']]) + G_TBL(['직업', '몬스터에게'], [['⚔ 검사', '근접 넓게 · 차징 세게 · 보스 레이드'], ['🏹 궁수', '활 빠르게 · 가만히 = 사거리 +'], ['🔮 마법사', '마법이 몬스터에게 피해'], ['🗡 도적', '뒤치기 · 각성2 = <kbd>R</kbd> 꾹 은신'], ['⚗ 연금술사', '회복·독 물약 던지기 · 부활 물약']]) + `<p class="gNote">강화 · 힘 물약 = 공격 세짐 · 체력 = 회복 물약 (도구칸에 놓고 <kbd>R</kbd>)</p>`],
      ['🗺 세 영역', G_TBL(['영역', '🪓 채집', '🏗 설치', '🔄 거래', '특징'], [['중립 (광장·길)', '✅', '✋', '✅', '싸움 ✋ · 모자 가게'], ['나라', '✅', '우리 땅만', '✋', '제단 · 저장소'], ['몬스터', '✅', '🌱 구덩이·묘목', '✋', `산에서 철 ${MPRules.pctText(MPRules.MINE_ORE_MON)} (보통 ${MPRules.pctText(MPRules.MINE_ORE)})`]])],
      ['🛠 도구', G_TBL(['손에 들고', '어디서 <kbd>R</kbd>', '얻는 것'], [['🪓 도끼', '나무', '목재'], ['⛏ 곡괭이', '산 · 바위', '돌 2 (+철 가끔)'], ['🪏 삽', '풀밭', '구덩이 ➔ 묘목 심기'], ['괭이', '우리 땅 풀밭', '밭'], ['🎣 낚싯대', '물', '물고기'], ['🚿 물뿌리개', '밭 · 묘목', '빨리 자람'], ['🪄 지팡이', '어디서나', '마법']]) + `<p class="gNote">내구도 · 돌 20 · 철 40 · 지팡이 10 ➔ 0 되면 사라져요</p>`],
      ['🎒 가방', G_IF([[`가방 ${T2.bag}칸 + 도구칸 ${T2.hot}칸`, `1칸 = ${T2.stack}개 (도구는 1개)`], ['바닥에 떨어진 물건', `${N.dropMin}분 ➔ 사라짐`], ['⚔ 적 나라 땅에서 쓰러짐', '가방 18칸 ➔ 보자기로 떨어짐'], ['도구칸 · 코인', '🛡 그대로'], ['꾹 누르기 (칸)', '개수 고르기']])],
      ['🏳 나라', G_IF([['1~2일차', `건국 ✅ · 최대 ${N.maxMembersEarly}명`], ['3일차~', '인원 제한 없음'], ['초대 코드', '우리 나라에 들어옴'], ['나라 나감', `${N.joinBanH}시간 가입 ✋`], ['늦게 옴', '유랑민 ➔ 하늘 쉼터에서 귀화']])],
      ['🧩 제단 퍼즐', G_TBL(['어느 제단', '퍼즐 맞히면'], [['붙어 있는 빈 땅', '➔ 우리 땅 (행동력 1)'], [`⚔ 다른 나라 (${C.day}일차~)`, `➔ 수정 −${C.dmg.sudoku} 스도쿠 · −${C.dmg.slide} 슬라이딩`], ['🛡 우리 땅', `➔ 우리 수정 +${C.repair} (꽉 차면 ✋)`], ['🤝 동맹 나라', '✋ 공격 못 함']]) + `<p class="gNote">행동력 = 나라 공용 · 하루 ${N.actionsPerDay} · 빈 땅은 2일차~ 하루 5곳, 5일차~ 무제한</p>`],
      ['💎 수정', G_IF([[`일반 ${C.hp} · 수도 ${C.capHp}`, `시간당 +${C.regenPerH} 저절로 참`], ['일반 수정 0', '붙어 있으면 공격 나라 땅 · 아니면 빈 땅'], ['수도 수정 0', '나라 멸망 ➔ 국민 모두 유랑민']])],
      ['💰 코인', G_TBL(['하는 일', '코인'], [['🐟 물고기 · 🌾 작물 팔기 (물약제작소)', '➔ 100% 판 사람'], ['👾 몬스터 잡기', '➔ 막타 코인'], ['🎟 쿠폰 코드', '➔ 선물'], ['🔄 거래', '➔ 서로 주고받기']]) + `<p class="gNote">코인으로 사는 것 · 모자 · 무기 · 보석금</p>`],
      ['🔄 거래', G_FLOW(['중립 · 하늘에서 상대 누르기 (또는 <kbd>C</kbd>)', '물건 · 코인 올리기', '둘 다 확인 ✅', '바꿔짐'])],
      ['🕵 훔치기 · 체포', G_IF([[`적 저장소 앞 <kbd>R</kbd> ${N.stealSec}초`, '훔침 ➔ 들고 걸어서 우리 저장소로'], ['훔친 걸 든 동안', '🐢 느려짐 · 포털 · 순간이동 ✋'], ['우리 땅 안의 적 <kbd>R</kbd>', '체포 ➔ 내 악명 −20'], [`${N.arrestJail}번 잡힘`, `하늘 감옥 ${N.jailMin}분 · 보석금 = 코인`]])],
      ['🤝 동맹 · 🏛 천도', G_IF([['두 왕이 3칸 안에서 <kbd>M</kbd>', `계약서 ➔ 서명 = 동맹 (최대 ${N.maxAlly}나라)`], ['동맹 나가기', '언제든 ✅ ➔ 다시 공격 가능'], ['왕 · 천도', `${MPRules.costText(N.capitalMoveCost)} ➔ 수도 옮김 (하루 1번)`]])],
      ['⭐ 기여도', G_TBL(['한 일', '점수'], MPRules.CONTRIB_TEXT.map(([a, b]) => [a, b])) + `<p class="gNote">행사 끝 ➔ 이긴 나라 안에서 기여도 순서로 상품</p>`],
    ];
  }
  function renderRulebook() {
    $('ruleBody').innerHTML = guideBook().map(([h, body]) => `<section><h3>${h}</h3>${body}</section>`).join('');
  }
  function openGuide() { renderRulebook(); $('rulebook').hidden = false; }
  // ------------------------------------------------------------ 건축물 그림 (테마별 바닥·벽·기둥·장식, 직접 그림)
  const BUILD_BY = MPRules.BUILD_BY, tileItem = MPRules.tileItem, BHP = MPRules.NUM.buildHp;
  const floorIdCache = {};
  function floorArtId(id) {
    if (floorIdCache[id]) return floorIdCache[id];
    const legacy = { f_stone: 0, f_brick: 2, f_sand: 3, f_amethyst: 5 };
    if (id in legacy) return (floorIdCache[id] = floorArt(legacy[id]));
    const c = artCanvas(32, 32, (g) => {
      const gen = { f_gold: 'marble_w', f_cloud: 'cloud', f_sky: 'aisle', f_wood: 'planks' }[id];
      if (gen) { const big = artCanvas(64, 64, (q) => GEN_FLOOR[gen](q)); g.drawImage(big, 0, 0, 32, 32, 0, 0, 32, 32); if (id === 'f_gold') { g.fillStyle = '#e8c260'; g.fillRect(0, 0, 32, 2); g.fillRect(0, 0, 2, 32); } return; }
      if (id === 'f_moss') { const big = artCanvas(64, 64, (q) => GEN_FLOOR.cobble(q)); g.drawImage(big, 0, 0, 32, 32, 0, 0, 32, 32); g.fillStyle = 'rgba(80,160,70,0.45)'; for (const [x, y, w, h] of [[0, 12, 6, 4], [14, 0, 4, 6], [20, 26, 8, 4], [28, 8, 4, 8], [8, 24, 4, 2]]) g.fillRect(x, y, w, h); g.fillStyle = '#6fbf5f'; for (const [x, y] of [[2, 14], [16, 2], [24, 28], [30, 10]]) g.fillRect(x, y, 2, 2); }
      if (id === 'f_ice') { g.fillStyle = '#bfe6ff'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#d9f1ff'; g.fillRect(2, 2, 13, 13); g.fillRect(17, 17, 13, 13); g.fillStyle = '#a6d8f5'; g.fillRect(0, 15, 32, 2); g.fillRect(15, 0, 2, 32); g.fillStyle = '#ffffff'; g.fillRect(4, 4, 6, 2); g.fillRect(4, 6, 2, 2); g.fillRect(19, 19, 6, 2); g.fillStyle = '#8fc8ec'; g.fillRect(22, 6, 6, 2); g.fillRect(26, 8, 2, 4); g.fillRect(6, 22, 2, 6); }
      if (id === 'f_snow') { g.fillStyle = '#c9d6ea'; g.fillRect(0, 0, 32, 32); for (let y = 0; y < 32; y += 8) for (let x = (y / 8 % 2) * 8 - 8; x < 32; x += 16) { g.fillStyle = '#f6f9ff'; g.fillRect(x + 1, y + 1, 14, 6); g.fillStyle = '#ffffff'; g.fillRect(x + 1, y + 1, 14, 2); } }
    });
    return (floorIdCache[id] = c);
  }
  function natRibbon(g, x, y, nid) { g.fillStyle = natColor(nid); g.fillRect(x - 6, y, 12, 6); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x - 6, y, 12, 2); g.fillStyle = '#2b2340'; g.fillRect(x - 7, y - 1, 1, 8); g.fillRect(x + 6, y - 1, 1, 8); }
  function wallBlock(g, x, y, top, body, line, hi) { // 32×40 덩어리 벽
    g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x - 17, y - 4, 34, 6);
    g.fillStyle = '#2b2340'; g.fillRect(x - 17, y - 48, 34, 46);
    g.fillStyle = body; g.fillRect(x - 15, y - 40, 30, 36); g.fillStyle = top; g.fillRect(x - 15, y - 46, 30, 8);
    g.fillStyle = line; g.fillRect(x - 15, y - 26, 30, 2); g.fillRect(x - 1, y - 38, 2, 12); g.fillRect(x - 9, y - 24, 2, 18); g.fillRect(x + 7, y - 24, 2, 18);
    g.fillStyle = hi; g.fillRect(x - 15, y - 46, 30, 2); g.fillRect(x - 15, y - 40, 2, 34);
  }
  function drawBuild(g, x, y, e) { // e = 칸 정보 {k, n, id, hp}
    const id = tileItem(e), t = performance.now() / 1000;
    switch (id) {
      case 'w_brick': drawWall(g, x, y, e.n); return;
      case 'w_marble': wallBlock(g, x, y, '#e8c260', '#fbf8f1', '#e3d9c6', '#ffffff'); natRibbon(g, x, y - 34, e.n); return;
      case 'w_ice': g.globalAlpha = 0.92; wallBlock(g, x, y, '#e6f6ff', '#a9dcf7', '#8cc6ea', '#ffffff'); g.globalAlpha = 1; g.fillStyle = '#ffffff'; g.fillRect(x - 10, y - 34, 4, 10); natRibbon(g, x, y - 34, e.n); return;
      case 'w_fence': {
        g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x - 17, y - 4, 34, 5);
        for (const px of [x - 14, x + 8]) { g.fillStyle = '#2b2340'; g.fillRect(px - 1, y - 40, 8, 38); g.fillStyle = '#b07a44'; g.fillRect(px, y - 38, 6, 36); g.fillStyle = '#d39a5c'; g.fillRect(px, y - 38, 2, 36); g.fillStyle = '#2b2340'; g.fillRect(px, y - 42, 6, 2); g.fillRect(px + 2, y - 44, 2, 2); }
        for (const ry of [y - 32, y - 18]) { g.fillStyle = '#2b2340'; g.fillRect(x - 17, ry - 1, 34, 8); g.fillStyle = '#c58a50'; g.fillRect(x - 16, ry, 32, 6); g.fillStyle = '#e0aa6a'; g.fillRect(x - 16, ry, 32, 2); }
        natRibbon(g, x, y - 30, e.n); return;
      }
      case 'p_marble': { g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, x, y, 14, 4); blit(g, ART_COL, x, y + 2, 1.5); natRibbon(g, x, y - 40, e.n); return; }
      case 'p_stone': case 'p_ice': case 'p_wood': {
        const P = { p_stone: ['#8c8a96', '#b3b0bc', '#6e6c78', '#cfccd6'], p_ice: ['#9fd3f2', '#d9f1ff', '#7fbfe6', '#ffffff'], p_wood: ['#9a6a3a', '#c98f55', '#7a4f28', '#e0aa6a'] }[id];
        g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, x, y, 14, 4);
        g.fillStyle = '#2b2340'; g.fillRect(x - 11, y - 66, 22, 66);
        g.fillStyle = P[0]; g.fillRect(x - 9, y - 58, 18, 52); g.fillStyle = P[1]; g.fillRect(x - 9, y - 58, 5, 52); g.fillStyle = P[2]; g.fillRect(x + 5, y - 58, 4, 52);
        g.fillStyle = P[3]; g.fillRect(x - 11, y - 66, 22, 8); g.fillRect(x - 11, y - 8, 22, 8); g.fillStyle = P[2]; g.fillRect(x - 11, y - 60, 22, 2); g.fillRect(x - 11, y - 8, 22, 2);
        if (id === 'p_wood') { g.fillStyle = '#7a4f28'; g.fillRect(x - 4, y - 64, 8, 4); g.fillStyle = '#e0aa6a'; g.fillRect(x - 2, y - 63, 4, 2); for (const yy of [y - 46, y - 30, y - 18]) { g.fillStyle = P[2]; g.fillRect(x - 7, yy, 6, 2); } }
        if (id === 'p_ice') { g.fillStyle = '#ffffff'; g.fillRect(x - 6, y - 52, 2, 18); g.fillRect(x - 6, y - 30, 2, 6); }
        natRibbon(g, x, y - 40, e.n); return;
      }
      case 'd_urn': urn(g, x, y); return;
      case 'd_flower': pix(g, 'fl_lavender', x - 10, y - 2, 2, 30); pix(g, 'fl_whitelily', x + 9, y, 2, 30); pix(g, 'fl_marigold', x, y + 6, 2, 22); return;
      case 'd_mush': pix(g, 'mushroom', x - 6, y, 2); pix(g, 'mushroom', x + 8, y + 2, 1.5); return;
      case 'd_torch': drawTorch(g, x, y, x * 7 + y); return;
      case 'd_campfire': drawCampfire(g, x, y + 4, !e.off, x * 7 + y); return;
      case 'd_lantern': lantern(g, x, y); addLight(g, x, y - 34, 'd_lantern'); return;
      case 'd_snowman': { g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y, 14, 4); g.fillStyle = '#c9d6ea'; pxDisc(g, x, y - 12, 12); pxDisc(g, x, y - 32, 9); g.fillStyle = '#ffffff'; pxDisc(g, x - 1, y - 13, 10); pxDisc(g, x - 1, y - 33, 7);
        g.fillStyle = '#2b2340'; g.fillRect(x - 4, y - 36, 2, 2); g.fillRect(x + 2, y - 36, 2, 2); g.fillRect(x - 1, y - 16, 2, 2); g.fillRect(x - 1, y - 10, 2, 2); g.fillStyle = '#ff8a2a'; g.fillRect(x, y - 33, 5, 2); g.fillStyle = '#d6455b'; g.fillRect(x - 8, y - 26, 16, 4); g.fillRect(x + 4, y - 24, 4, 8);
        g.fillStyle = '#2b2340'; g.fillRect(x - 7, y - 46, 14, 4); g.fillRect(x - 5, y - 54, 10, 8); return; }
      case 'd_crystal': { addLight(g, x, y - 20, 'd_crystal'); const b = Math.round(Math.sin(t * 2 + x) * 1) * 2; g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y, 12, 4);
        const grd = g.createRadialGradient(x, y - 22, 2, x, y - 22, 26); grd.addColorStop(0, 'rgba(190,235,255,0.5)'); grd.addColorStop(1, 'rgba(190,235,255,0)'); g.fillStyle = grd; g.fillRect(x - 26, y - 48, 52, 52);
        for (const [dx, h, w] of [[-8, 22, 6], [0, 34, 8], [8, 18, 6]]) { g.fillStyle = '#2b2340'; g.fillRect(x + dx - w / 2 - 1, y - h - 1 + b, w + 2, h + 1); g.fillStyle = '#9fd8ff'; g.fillRect(x + dx - w / 2, y - h + b, w, h); g.fillStyle = '#e6f6ff'; g.fillRect(x + dx - w / 2, y - h + b, 2, h); g.fillStyle = '#6fb6e6'; g.fillRect(x + dx + w / 2 - 2, y - h + b, 2, h); }
        return; }
    }
  }
  const HPSEEN = new Map(); // 칸 → 마지막으로 맞은 시각 (내구도 바는 맞은 뒤 3초만 보임)
  function drawHpBar(g, x, y, e, i) {
    const MX = e.max || BHP, at = HPSEEN.get(i); if (!at || performance.now() - at > 3000 || e.hp == null || e.hp >= MX) return;
    const r = Math.max(0, e.hp / MX), w = 34, L = Math.round(x - w / 2), T = Math.round(y - 76);
    g.fillStyle = '#2b2340'; g.fillRect(L - 2, T - 2, w + 4, 9); g.fillStyle = '#4a3f5e'; g.fillRect(L, T, w, 5);
    g.fillStyle = r > 0.5 ? '#5ad16a' : r > 0.25 ? '#ffd34d' : '#ff5a4a'; g.fillRect(L, T, Math.round(w * r), 5); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(L, T, Math.round(w * r), 2);
  }
  // ------------------------------------------------------------ 농사 그림 (밭·수로·작물 4단계, 직접 그림)
  const CROPS = MPRules.CROPS;
  const farmCache = {};
  function farmArt(wet) { // 갈아 놓은 밭: 이랑 3줄 (수로 근처면 촉촉하게 진한 색)
    const key = wet ? 'w' : 'd'; if (farmCache[key]) return farmCache[key];
    return (farmCache[key] = artCanvas(32, 32, (g) => {
      const C = wet ? ['#6b4a2e', '#5a3c24', '#7d5836', '#4a301c'] : ['#9a6a3e', '#86592f', '#b07a48', '#6e4a28'];
      g.fillStyle = C[0]; g.fillRect(0, 0, 32, 32);
      for (let r = 0; r < 3; r++) { const y = 3 + r * 10; g.fillStyle = C[1]; g.fillRect(2, y + 5, 28, 3); g.fillStyle = C[2]; g.fillRect(2, y, 28, 4); g.fillStyle = C[3]; g.fillRect(2, y + 8, 28, 1); }
      g.fillStyle = C[2]; for (const [x, y] of [[6, 1], [20, 11], [12, 21], [26, 29]]) g.fillRect(x, y, 2, 2);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, 0, 32, 1); g.fillRect(0, 0, 1, 32);
    }));
  }
  const canalCache = {};
  function canalArt(mask) { // 수로: 물 + 이웃이 수로가 아닌 쪽에만 돌 테두리 (mask: 1=위 2=오른 4=아래 8=왼 이 수로)
    if (canalCache[mask]) return canalCache[mask];
    return (canalCache[mask] = artCanvas(32, 32, (g) => {
      g.fillStyle = '#5fb6e6'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#7fcaf2'; g.fillRect(4, 8, 10, 2); g.fillRect(18, 20, 8, 2); g.fillStyle = '#d6f1ff'; g.fillRect(8, 8, 3, 2); g.fillRect(20, 20, 3, 2);
      const edge = (x, y, w, h) => { g.fillStyle = '#8c8a96'; g.fillRect(x, y, w, h); g.fillStyle = '#b3b0bc'; g.fillRect(x, y, w, Math.min(h, 2)); };
      if (!(mask & 1)) edge(0, 0, 32, 5); if (!(mask & 4)) edge(0, 27, 32, 5); if (!(mask & 8)) edge(0, 0, 5, 32); if (!(mask & 2)) edge(27, 0, 5, 32);
    }));
  }
  function canalMask(x, y) { const w = (dx, dy) => { const e = TILES[(y + dy) * W + x + dx]; return e && (e.k === 'water' || e.canal); }; return (w(0, -1) ? 1 : 0) | (w(1, 0) ? 2 : 0) | (w(0, 1) ? 4 : 0) | (w(-1, 0) ? 8 : 0); }
  function nearCanal(x, y) { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const e = TILES[(y + dy) * W + x + dx]; if (e && (e.k === 'water' || e.canal)) return true; } return false; }
  const cropStage = (cr) => { const k = (Date.now() - cr.at) / cr.d; return k >= 1 ? 3 : k >= 0.6 ? 2 : k >= 0.25 ? 1 : 0; };
  function px2(g, x, y, c, w = 2, h = 2) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); }
  function cropMark(g, x, y, cr, t) { // 황금 작물 = 금빛 반짝 · 정원사 각성3이 심은 작물 = 빨간 다이아 (JOBS.md 2-3)
    if (cr.g) { for (let q = 0; q < 3; q++) { const ph = (t * 0.8 + q / 3) % 1, k = Math.floor(t * 0.8 + q / 3), sx = Math.round(x + Math.sin(q * 2.1 + k * 1.9) * 8), sy = Math.round(y - 8 - ph * 12 - q * 2); g.globalAlpha = Math.sin(ph * Math.PI); g.fillStyle = '#ffe27a'; g.fillRect(sx - 2, sy, 5, 1); g.fillRect(sx, sy - 2, 1, 5); } g.globalAlpha = 1; }
    if (cr.k) { const cy = Math.round(y - 30 + Math.sin(t * 3) * 1.5); g.fillStyle = '#e8364f'; g.fillRect(x - 1, cy - 3, 2, 1); g.fillRect(x - 2, cy - 2, 4, 3); g.fillRect(x - 1, cy + 1, 2, 1); g.fillStyle = '#ffd0da'; g.fillRect(x - 1, cy - 2, 1, 1); }
  }
  function drawCrop(g, x, y, c, st, t = 0) { // x = 칸 가운데, y = 칸 아래쪽
    const sway = st > 0 ? Math.round(Math.sin(t * 2 + x * 0.1)) : 0, G = '#5fbf6a', GD = '#3f9a52';
    if (st === 0) { px2(g, x - 4, y - 10, '#5a3c24', 8, 3); px2(g, x - 1, y - 12, '#e8d9a8'); return; } // 씨앗 자리
    if (st === 1) { px2(g, x - 1, y - 14, GD, 2, 6); px2(g, x - 4 + sway, y - 16, G, 4, 2); px2(g, x + 1 + sway, y - 17, G, 4, 2); return; } // 새싹
    const leaves = (h) => { px2(g, x - 1, y - 6 - h, GD, 2, h); for (let k = 0; k < h; k += 4) { px2(g, x - 6 + sway, y - 8 - k, G, 5, 2); px2(g, x + 2 + sway, y - 10 - k, G, 5, 2); } };
    if (st === 2) { leaves(c === 'wheat' ? 14 : 10); if (c === 'pumpkin') px2(g, x - 3, y - 7, '#e8a23c', 6, 4); if (c === 'berry') px2(g, x + 3, y - 12, '#f2f2f2'); return; } // 자라는 중
    // 다 자람 (작물마다 모양)
    if (c === 'wheat') { for (const dx of [-6, -2, 2, 6]) { px2(g, x + dx, y - 20 + sway, GD, 2, 14); px2(g, x + dx - 1 + sway, y - 26, '#f0c23a', 4, 8); px2(g, x + dx + sway, y - 28, '#fff0b0', 2, 2); } }
    else if (c === 'carrot') { leaves(10); for (const dx of [-5, 3]) { px2(g, x + dx, y - 8, '#ff8a2a', 5, 5); px2(g, x + dx + 1, y - 9, '#ffb05a', 3, 2); } }
    else if (c === 'potato') { leaves(12); for (const [dx, dy] of [[-7, -5], [1, -4], [5, -7]]) { px2(g, x + dx, y + dy, '#b98a50', 5, 4); px2(g, x + dx + 1, y + dy, '#d9aa6a', 2, 2); } }
    else if (c === 'berry') { px2(g, x - 8, y - 14, GD, 16, 10); px2(g, x - 7, y - 16, G, 14, 6); for (const [dx, dy] of [[-6, -10], [-1, -14], [4, -9], [1, -7], [-4, -6]]) { px2(g, x + dx, y + dy, '#e8423c', 3, 3); px2(g, x + dx, y + dy, '#ff9aa0', 1, 1); } }
    else if (c === 'pumpkin') { px2(g, x - 9, y - 8, GD, 4, 2); px2(g, x + 6, y - 9, G, 4, 2); px2(g, x - 7, y - 14, '#2b2340', 14, 12); px2(g, x - 6, y - 13, '#e8823c', 12, 10); px2(g, x - 2, y - 13, '#f0a050', 2, 10); px2(g, x + 2, y - 13, '#c86424', 2, 10); px2(g, x - 1, y - 17, '#5a7a2a', 2, 4); }
    if (Math.sin(t * 4 + x) > 0.75) { px2(g, x + 7, y - 24, '#fff6c8'); px2(g, x + 6, y - 23, '#fff6c8', 4, 1); } // 수확하라고 반짝
  }
  function farmIcon(g, id, W2, H2) { // 상점·보관함 그림
    const B = BUILD_BY[id]; g.imageSmoothingEnabled = false;
    if (B.cat === 'farm') { g.fillStyle = '#2b2340'; g.fillRect(W2 / 2 - 26, H2 / 2 - 26, 52, 52); g.drawImage(farmArt(false), W2 / 2 - 24, H2 / 2 - 24, 48, 48); return; }
    if (B.cat === 'water') { g.fillStyle = '#2b2340'; g.fillRect(W2 / 2 - 26, H2 / 2 - 26, 52, 52); g.drawImage(canalArt(10), W2 / 2 - 24, H2 / 2 - 24, 48, 48); return; }
    if (B.cat === 'fert') { g.save(); g.translate(W2 / 2, H2 / 2 + 4); g.scale(2, 2); px2(g, -9, -10, '#2b2340', 18, 18); px2(g, -8, -9, '#8fbf5a', 16, 16); px2(g, -8, -9, '#b7e07a', 16, 3); px2(g, -4, -4, '#ffffff', 8, 6); px2(g, -3, -3, '#5a7a2a', 2, 4); px2(g, 0, -3, '#5a7a2a', 2, 2); px2(g, -6, -13, '#5a3416', 12, 4); g.restore(); return; }
    if (B.cat === 'seed') { g.drawImage(ICON.seed, 0, 0, 16, 16, W2 / 2 - 24, H2 / 2 - 22, 48, 48); g.save(); g.translate(W2 / 2 + 14, H2 - 6); drawCrop(g, 0, 0, B.crop, 3, 0); g.restore(); return; }
    if (B.cat === 'crop') { g.save(); g.translate(W2 / 2, H2 / 2 + 18); g.scale(1.6, 1.6); drawCrop(g, 0, 0, B.crop, 3, 0); g.restore(); }
  }
  // ------------------------------------------------------------ 다리: 이웃을 보고 저절로 이어짐 (양 끝은 큰 기둥, 가운데는 2칸마다 기둥, 길면 한가운데 등불)
  const isBridge = (x, y) => { const e = TILES[y * W + x]; return !!e && e.k === 'bridge'; };
  function bridgeRun(x, y, dx, dy) { let a = 0, b = 0; while (a < 30 && isBridge(x - dx * (a + 1), y - dy * (a + 1))) a++; while (b < 30 && isBridge(x + dx * (b + 1), y + dy * (b + 1))) b++; return [a, b]; } // 내 앞뒤로 몇 칸 이어졌는지
  function drawBridgeTileIcon(g, first, last, id) { const P = id === 'b_stone' ? ['#a9a6b4', '#bdbac8', '#8c8a96', '#6e6c78', '#cfccd6'] : ['#b07a44', '#c58a50', '#9a6a3a', '#7a4f28', '#e0aa6a']; g.fillStyle = '#2b2340'; g.fillRect(0, 7, 32, 18); for (let k = 0; k < 8; k++) { g.fillStyle = P[k % 3]; g.fillRect(k * 4, 8, 3, 16); } g.fillStyle = P[3]; g.fillRect(0, 4, 32, 3); g.fillRect(0, 25, 32, 3); for (const X of [first ? 0 : -99, last ? 26 : -99]) { if (X < 0) continue; g.fillStyle = '#2b2340'; g.fillRect(X, 0, 6, 8); g.fillRect(X, 23, 6, 8); g.fillStyle = P[2]; g.fillRect(X + 1, 1, 4, 6); g.fillRect(X + 1, 24, 4, 6); g.fillStyle = P[4]; g.fillRect(X + 1, 1, 4, 1); } }
  function drawBridgeTile(g, x, y, px, py, id) {
    const P = id === 'b_stone' ? { deck: ['#a9a6b4', '#bdbac8', '#8c8a96'], rail: '#6e6c78', post: '#8c8a96', cap: '#cfccd6', gap: '#5e5c68' } : { deck: ['#b07a44', '#c58a50', '#9a6a3a'], rail: '#7a4f28', post: '#8a5a2b', cap: '#e0aa6a', gap: '#5a3416' };
    const horiz = isBridge(x - 1, y) || isBridge(x + 1, y) || !(isBridge(x, y - 1) || isBridge(x, y + 1)) && (tileAt(x - 1, y) !== T.WATER || tileAt(x + 1, y) !== T.WATER);
    const [a, b] = horiz ? bridgeRun(x, y, 1, 0) : bridgeRun(x, y, 0, 1), len = a + b + 1, startEnd = a === 0, endEnd = b === 0, mid = len >= 5 && a === Math.floor((len - 1) / 2);
    const R = (X, Y, w, h, c) => { g.fillStyle = c; if (horiz) g.fillRect(px + X, py + Y, w, h); else g.fillRect(px + Y, py + X, h, w); }; // 가로 기준으로 그리고 세로 다리는 돌려서
    R(0, 7, 32, 18, P.gap); for (let k = 0; k < 8; k++) R(k * 4, 8, 3, 16, P.deck[k % 3]); R(0, 8, 32, 2, 'rgba(255,255,255,0.18)');
    R(0, 4, 32, 3, P.rail); R(0, 25, 32, 3, P.rail); R(0, 4, 32, 1, P.cap); R(0, 25, 32, 1, P.cap);
    const post = (X, big) => { const w = big ? 6 : 4, h = big ? 8 : 6; R(X, 3 - (big ? 3 : 1), w, h, '#2b2340'); R(X + 1, 4 - (big ? 3 : 1), w - 2, h - 2, P.post); R(X + 1, 4 - (big ? 3 : 1), w - 2, 1, P.cap); R(X, 23, w, h, '#2b2340'); R(X + 1, 24, w - 2, h - 2, P.post); R(X + 1, 24, w - 2, 1, P.cap); };
    if (startEnd) post(0, true); if (endEnd) post(26, true);
    if (!startEnd && !endEnd && (a % 2 === 0)) post(14, false);
    if (mid) { for (const Y of [0, 26]) { R(13, Y - 2, 6, 6, '#2b2340'); R(14, Y - 1, 4, 4, '#ffd35a'); R(15, Y, 2, 2, '#fff6c8'); } } // 긴 다리 한가운데 등불
    if (startEnd || endEnd) { R(startEnd ? 0 : 28, 7, 4, 18, 'rgba(0,0,0,0.12)'); }
  }
  // ------------------------------------------------------------ 작업 도구 (농사·낚시·건축·광질): 손에 든 도구 도트 + 낚시 + 비
  const TPAL = { W: '#f4f8ff', L: '#9fb4d8', D: '#5d6f96', G: '#f0c23a', g: '#a8761c', B: '#8a5a2b', b: '#5a3416', S: '#c8ced8', K: '#3b3b48', s: '#efe6cc', R: '#e8423c', O: '#ff8a2a', o: '#ffd35a', Y: '#fff2a8' };
  const TOOL = {
    axe: { pv: [4, 12], px: ['....W....', '.SSDWDSS.', 'SWLSbSLWS', 'SWLSbSLWS', 'SWLSbSLWS', 'SLLSbSLLS', '.SS.b.SS.', '....B....', '....b....', '....B....', '....b....', '....B....', '....b....', '....g....'] },
    pick: { pv: [5, 12], px: ['..SSSSSSS..', '.SWLLLLLDS.', 'SD..SbS..DS', 'S...SbS...S', '.....b.....', '.....B.....', '.....b.....', '.....B.....', '.....b.....', '.....B.....', '.....b.....', '.....B.....', '.....b.....', '.....g.....'] },
    rod: { pv: [1, 15], px: ['.W.', '.b.', '.B.', '.b.', '.B.', '.b.', '.B.', '.b.', '.B.', '.b.', '.B.', 'Kb.', 'KKb', '.B.', '.b.', '.b.', '.g.'] },
    shovel: { pv: [2, 12], px: ['.SSS.', 'SWSSS', 'SWSSS', 'SSSSS', '.SSS.', '..K..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..B..', '.bbb.'] },
    sword: { pv: [2, 11], px: ['..W..', '.WLD.', '.WLD.', '.WLD.', '.WLD.', '.WLD.', '.WLD.', '.WLD.', '.WLD.', 'gGGGg', '..b..', '..b..', '..G..'] },
    spear: { pv: [2, 14], px: ['..W..', '.WLD.', '.WLD.', '.WLD.', '..L..', '.RRR.', '..R..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..g..'] },
    dagger: { pv: [2, 6], px: ['..W..', '.WL..', '.WLD.', '.WLD.', 'gGGGg', '..b..', '..b..', '..G..'] },
    bow: { pv: [3, 6], noRot: true, px: ['sB...', 's.B..', 's..B.', 's...B', 's...B', 's..bB', 's..bB', 's...B', 's...B', 's..B.', 's.B..', 'sB...'] },
    staff: { pv: [2, 12], px: ['.ooo.', 'oYOOo', 'oOOOo', '.oOo.', '..G..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..B..', '..b..', '..B..', '..g..'] },
    fist: { pv: [3, 3], noRot: true, px: ['.KKKK.', 'KssssK', 'KsWssK', 'KssssK', 'KssssK', '.KKKK.'] },
  };
  for (const k in TOOL) TOOL[k].cv = pxRows(TOOL[k].px, k === 'fist' ? Object.assign({}, TPAL, { s: '#ffd2ae', W: '#fff4e8' }) : TPAL);
  // 도구 그림: 닌자 어드벤처 도구(assets/tools/iron_*, CC0) — 대각선 그림이라 손에 들 때 45° 돌려 세움 · 칼·단검은 위의 도트 그림 그대로
  TOOL.can = { pv: [1, 6], noRot: true, px: ['...SSS.....', '..S...S....', '.SSSSSSS..S', 'SLWLLLLDS.S', 'SLWLLLLDSS.', 'SLLLLLLDS..', 'SLLLLLLDS..', 'SDDDDDDDS..', '.SSSSSSS...'] }; TOOL.can.cv = pxRows(TOOL.can.px, Object.assign({}, TPAL, { L: '#6fb6e8', W: '#d8f1ff', D: '#3f7fb8', S: '#2b2340' }));
  TOOL.hoe = { pv: [2, 12], px: ['SSS.', '..S.', '..b.', '..b.', '..b.', '..b.', '..b.', '..b.'] }; TOOL.hoe.cv = pxRows(TOOL.hoe.px, TPAL);
  for (const [k, f] of [['axe', 'iron_axe'], ['pick', 'iron_pick'], ['shovel', 'iron_shovel'], ['hoe', 'iron_hoe']]) { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); Object.assign(TOOL[k], { cv: c, pv: [2, im.height - 2], diag: true }); }; im.src = `assets/tools/${f}.png`; }
  const ACT_TOOL = { chop: 'axe', hit: 'axe', mine: 'pick', dig: 'pick', fish: 'rod', farm: 'shovel', till: 'hoe', water: 'can' };
  function drawToolOn(g, o, act, t) { // o = 캐릭터 (x, y는 발), 캐릭터 48px(3배) 기준 손 위치
    const need = ACT_TOOL[act], hid = o === player ? (heldQ() || {}).id : o.held, ht = hid && MPRules.TOOL_ITEMS[hid];
    if (!ht || ht.tool !== need) return; // 손에 든 도구가 맞을 때만 그림 (맨손이면 도구 안 나옴)
    const k = TOOL[need]; if (!k) return;
    const face = o.face | 0, side = face === 2 ? -1 : 1, up = face === 1, down = face === 0;
    const hx = o.x + (up ? -15 : down ? 17 : 17 * side), hy = o.y - (down || up ? 8 : 10);
    let ang = 0.4;
    if (act === 'fish') ang = (down || up) ? 0.2 : 1.0 + Math.sin(t * 2) * 0.05; // 낚싯대는 물 쪽으로
    else { const ph = (t * (act === 'mine' ? 2.2 : 2.6)) % 1, sw = ph < 0.7 ? ph / 0.7 : 1 - (ph - 0.7) / 0.3; ang = -1.5 + sw * 3.0; } // 휘두르기
    const r0 = k.diag ? -Math.PI / 4 : 0, p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    if (act !== 'fish') { const ph = (t * (act === 'mine' ? 2.2 : 2.6)) % 1; if (ph < 0.7) for (let q = 1; q <= 3; q++) { const sw2 = Math.max(0, ph / 0.7 - q * 0.09), a2 = -1.5 + sw2 * 3.0; // 휘두를 때 잔상
        g.save(); g.globalAlpha = 0.22 / q; g.translate(Math.round(hx), Math.round(hy)); if (side < 0) g.scale(-1, 1); g.rotate(a2 + r0); g.scale(3, 3); g.drawImage(k.cv, -k.pv[0], -k.pv[1]); g.restore(); }
      if (ph >= 0.66 && ph < 0.8) { const D = FACE_D[face] || [0, 1]; for (let q = 0; q < 5; q++) { g.fillStyle = q % 2 ? '#fff6c8' : '#c9a46a'; const u = (ph - 0.66) / 0.14; g.fillRect(Math.round(hx + D[0] * 22 + (hash(q, 1, 3) - 0.5) * 18 * (1 + u)), Math.round(hy + D[1] * 14 - 10 - u * 12 * hash(q, 2, 3)), 3, 3); } } } // 맞는 순간 부스러기
    g.save(); g.translate(Math.round(hx), Math.round(hy)); if (side < 0) g.scale(-1, 1); g.rotate(ang + r0); g.scale(3, 3);
    g.drawImage(k.cv, -k.pv[0], -k.pv[1]); g.imageSmoothingEnabled = p; g.restore();
    return [hx, hy, ang, side];
  }
  function rodTip(o) { const face = o.face | 0, side = face === 2 ? -1 : 1, up = face === 1, down = face === 0; const hx = o.x + (up ? -15 : down ? 17 : 17 * side), hy = o.y - (down || up ? 8 : 10), ang = (down || up) ? 0.2 : 1.0, L = 15 * 3; return [hx + Math.sin(ang) * L * side, hy - Math.cos(ang) * L]; }
  // 물고기 그림 (가게·저장소)
  const FISH_COL = { crucian: ['#8a9a6a', '#b7c48a'], carp: ['#c97a3c', '#f0a860'], trout: ['#6f8fa8', '#a9c6dc'], salmon: ['#e0705a', '#ffa48a'], goldcarp: ['#e8b020', '#fff0a0'], legend: ['#5a7fd6', '#bfe0ff'] };
  // 물고기 그림 (assets/fish) · 귀한 물고기(gold)는 금빛으로 칠하고 반짝임
  const FISH_IMG = {}, FISH_GOLD = {};
  for (const k of Object.keys(MPRules.FISH)) { const im = new Image(); im.src = 'assets/fish/' + k + '.png'; FISH_IMG[k] = im; }
  function goldFish(k) { if (FISH_GOLD[k]) return FISH_GOLD[k]; const im = FISH_IMG[k]; if (!im || !im.complete || !im.naturalWidth) return null;
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    const PAL = [[74, 40, 16], [150, 88, 18], [214, 150, 30], [246, 200, 64], [255, 236, 140], [255, 252, 220]];
    for (let i = 0; i < px.length; i += 4) { if (!px[i + 3]) continue; const L = (px[i] * 0.3 + px[i + 1] * 0.55 + px[i + 2] * 0.15) / 255, j = Math.min(PAL.length - 1, Math.floor(L * 1.15 * PAL.length)); [px[i], px[i + 1], px[i + 2]] = PAL[j]; }
    g.putImageData(d, 0, 0); return (FISH_GOLD[k] = c); }
  function drawFish(g, x, y, kind, k = 3) {
    const F = MPRules.FISH[kind], im = FISH_IMG[kind];
    if (im && im.complete && im.naturalWidth) {
      const gold = F && F.gold, src = (gold && goldFish(kind)) || im, s = Math.max(1, Math.round(k * (gold ? 22 : 16) / Math.max(im.width, im.height * 1.2) * 2) / 2), w = im.width * s, h = im.height * s, t = performance.now() / 1000;
      const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
      if (gold) { g.save(); g.shadowColor = `rgba(255,214,90,${0.65 + Math.sin(t * 4) * 0.25})`; g.shadowBlur = 6 + k * 2 + Math.sin(t * 4) * 3; g.drawImage(src, Math.round(x - w / 2), Math.round(y - h / 2), w, h); g.restore();
        for (let q = 0; q < 3; q++) { const ph = (t * 0.9 + q / 3) % 1, a = Math.sin(ph * Math.PI); g.globalAlpha = a; g.fillStyle = '#fffbe0'; const sx = Math.round(x + Math.sin(q * 2.4 + Math.floor(t * 0.9 + q / 3) * 1.7) * w * 0.45), sy = Math.round(y + Math.cos(q * 3.1 + Math.floor(t * 0.9 + q / 3)) * h * 0.4), z = Math.max(1, Math.round(k * 0.7));
          g.fillRect(sx - z, sy, z * 3, z); g.fillRect(sx, sy - z, z, z * 3); } g.globalAlpha = 1; }
      else g.drawImage(src, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
      g.imageSmoothingEnabled = pv; return; }
    const [c1, c2] = FISH_COL[kind] || FISH_COL.carp, P = (a, b, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x + a * k), Math.round(y + b * k), w * k, h * k); };
    P(-7, -3, 12, 6, '#2b2340'); P(-6, -2, 10, 4, c1); P(-6, -2, 10, 1, c2); P(4, -2, 2, 4, c1); P(5, -4, 3, 8, '#2b2340'); P(6, -3, 1, 6, c1); P(-5, -1, 1, 1, '#ffffff'); P(-1, 1, 3, 1, c2);
  }
  // 낚시 상태: cast(찌 던짐) → wait(입질 기다림) → bite(타이밍 바) → 끝
  const FISHING = { on: false };
  function startFishing(x, y) {
    if (FISHING.on) return; Object.assign(FISHING, { on: true, phase: 'wait', x, y, t0: performance.now(), biteAt: Infinity });
    ws.send(JSON.stringify({ t: 'fishCast', x, y })); SND.play('place');
  }
  function stopFishing(msg) { if (!FISHING.on) return; FISHING.on = false; $('fishBar').hidden = true; if (msg) toast(msg); }
  function fishPress() { // 타이밍 바에서 E
    if (!FISHING.on) return false;
    if (FISHING.phase === 'wait') { stopFishing('너무 일찍 당겼어요! 물고기가 도망갔어요'); ws.send(JSON.stringify({ t: 'fishCatch', grade: 'miss' })); return true; }
    if (FISHING.phase === 'bite') return true; // 문제는 1~4키·클릭으로
    return false;
  }
  function fishMarker() { const u = ((performance.now() - FISHING.bt) / 1000) * FISHING.speed; return Math.abs(((u % 2) + 2) % 2 - 1); } // 0~1 왕복
  function tickFishing() {
    if (!FISHING.on) return;
    if (player.moving) { cancelQuiz(); stopFishing('움직여서 낚시를 그만뒀어요'); ws.send(JSON.stringify({ t: 'fishCatch', grade: 'miss' })); return; }
    const now = performance.now();
    if (FISHING.phase === 'wait' && now >= FISHING.biteAt) { // 입질! 타이밍 바
      const rain = WEATHER === 'rain', g = rain ? 0.17 : 0.13;
      FISHING.phase = 'bite'; FISHING.bt = now; void g;
      if (FISHING.skip) { FISHING.on = false; ws.send(JSON.stringify({ t: 'fishCatch', grade: 'skip' })); toast('🎣 낚시꾼 솜씨! 문제 없이 낚아 올렸어요'); return; }
      showQuiz(rain ? '🎣 입질! (비 오는 날 · 시간 넉넉) 정답을 골라 낚아 올려요' : '🎣 입질! 정답을 골라 낚아 올려요', rain ? 8000 : 6000, (grade) => {
        FISHING.on = false; ws.send(JSON.stringify({ t: 'fishCatch', grade })); if (grade === 'perfect') toast('✨ 완벽! 귀한 물고기가 잘 잡혀요');
      });
    }
  }
  function drawFishLine(g, o, bx, by, bite, t) { // 낚싯줄 + 찌
    const [tx, ty] = rodTip(o), dip = bite ? 4 + Math.sin(t * 30) * 3 : Math.sin(t * 3) * 1.5;
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((tx + bx) / 2, Math.max(ty, by) + 10, bx, by + dip); g.stroke();
    g.fillStyle = '#2b2340'; g.fillRect(bx - 4, by - 6 + dip, 8, 10); g.fillStyle = '#e8423c'; g.fillRect(bx - 3, by - 5 + dip, 6, 4); g.fillStyle = '#ffffff'; g.fillRect(bx - 3, by - 1 + dip, 6, 4);
    g.strokeStyle = `rgba(255,255,255,${bite ? 0.8 : 0.4})`; g.lineWidth = 1; g.beginPath(); g.ellipse(bx, by + 4, 8 + (t * 10 % 6), 3, 0, 0, Math.PI * 2); g.stroke();
    if (bite) { g.font = `700 22px ${PFONT}`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#2b2340'; g.strokeText('!', o.x, o.y - 70); g.fillStyle = '#ffd84d'; g.fillText('!', o.x, o.y - 70); }
  }
  // 비 (땅에서만): 빗줄기 + 살짝 어둡게 + 물 위 동그라미
  // 구름 그림자: 사용자 구름 그림(assets/extra/cloudsh_0~3)을 크게 키워 땅 위로 천천히 흘려 보냄 → 구름 위를 걷는 느낌. 비 올 땐 없음, 밤엔 아주 옅게
  const CLOUDSH = [0, 1, 2, 3].map((k) => { const im = new Image(); im.src = `assets/extra/cloudsh_${k}.png`; return im; }); const cloudShC = [];
  function cloudShSprite(k) { if (cloudShC[k]) return cloudShC[k]; const im = CLOUDSH[k]; if (!im.complete || !im.naturalWidth) return null;
    const pad = 24, c = document.createElement('canvas'); c.width = im.naturalWidth + pad * 2; c.height = im.naturalHeight + pad * 2; const g = c.getContext('2d');
    g.filter = 'blur(7px)'; g.drawImage(im, pad, pad); g.filter = 'none'; g.globalCompositeOperation = 'source-in'; g.fillStyle = '#0b1a26'; g.fillRect(0, 0, c.width, c.height); return (cloudShC[k] = c); }
  function drawCloudShadows(camX, camY) { if (WEATHER === 'rain' || player.scene !== 'ground') return;
    const tt = performance.now() / 1000, A = SLOT === 'night' ? 0.06 : SLOT === 'morning' ? 0.18 : 0.22, CELL = 1150, ox = tt * 16, oy = tt * 5;
    const x0 = camX - 900, x1 = camX + vw / zoom + 300, y0 = camY - 500, y1 = camY + vh / zoom + 300; ctx.save();
    for (let cy = Math.floor((y0 - oy) / (CELL * 0.8)) - 1; cy <= Math.ceil((y1 - oy) / (CELL * 0.8)); cy++) for (let cx = Math.floor((x0 - ox) / CELL) - 1; cx <= Math.ceil((x1 - ox) / CELL); cx++) {
      if (hash(cx, cy, 71) < 0.3) continue; const sp = cloudShSprite(Math.floor(hash(cx, cy, 72) * 4)); if (!sp) continue;
      const sc = 2.2 + hash(cx, cy, 73) * 1.8, w = sp.width * sc, h = sp.height * sc * 0.85, px = cx * CELL + hash(cx, cy, 74) * CELL * 0.5 + ox, py = cy * CELL * 0.8 + hash(cx, cy, 75) * CELL * 0.45 + oy;
      if (px + w < x0 || px > x1 || py + h < y0 || py > y1) continue; ctx.globalAlpha = A; ctx.drawImage(sp, px, py, w, h); }
    ctx.restore(); }
  function drawRain(t) { // 빗줄기·물방울을 세상 좌표에 고정 → 내가 움직여도 비가 따라오지 않고 땅에 떨어짐
    const cx = groundCam.x * zoom, cy = groundCam.y * zoom, md = (a, m) => ((a % m) + m) % m;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = 'rgba(40,60,100,0.16)'; ctx.fillRect(0, 0, vw, vh);
    ctx.strokeStyle = 'rgba(200,225,255,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let i = 0; i < 140; i++) { const sp = 700 + (i % 7) * 60, X = md(hash(i, 3, 5) * (vw + 200) - t * 120 - cx, vw + 200) - 100, y = md(hash(i, 4, 5) * (vh + 100) + t * sp - cy, vh + 100) - 50; ctx.moveTo(X, y); ctx.lineTo(X - 4, y + 14); }
    ctx.stroke(); ctx.restore(); ctx.save(); ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -groundCam.x * dpr * zoom, -groundCam.y * dpr * zoom);
    const tx0 = Math.floor(groundCam.x / TILE) - 1, ty0 = Math.floor(groundCam.y / TILE) - 1, tx1 = tx0 + Math.ceil(vw / zoom / TILE) + 2, ty1 = ty0 + Math.ceil(vh / zoom / TILE) + 2;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { if (hash(tx, ty, 21) > 0.07) continue; // 물방울 튀기 (땅 위 정해진 자리에서)
      const sp = 0.8 + hash(tx, ty, 22), u = t * sp + hash(tx, ty, 23) * 5, cyc = Math.floor(u), k = u - cyc; if (hash(tx, ty, cyc) > 0.6) continue;
      const x = tx * TILE + hash(tx, cyc, 11) * TILE, y = ty * TILE + hash(ty, cyc, 13) * TILE;
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = 'rgba(225,240,255,0.9)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, 3 + k * 9, 1 + k * 3, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(235,245,255,0.95)'; const hgt = Math.sin(k * Math.PI) * 9; ctx.fillRect(x - 5 - k * 5, y - hgt, 2, 2); ctx.fillRect(x + 4 + k * 5, y - hgt, 2, 2); ctx.fillRect(x - 1, y - hgt * 1.4, 2, 2); }
    ctx.globalAlpha = 1; ctx.restore();
  }


  // ------------------------------------------------------------ 실시간 전투 (땅 어디서나): R 누르면 공격 (줍기·베기 같은 할 일이 없을 때), 꾹 눌렀다 떼면 차징
  const WPN_SPR = { sword: 'sword', dagger: 'dagger', axe: 'axe', spear: 'spear', bow: 'bow', magic: 'staff', fist: 'fist' };
  const WPN_FX = { sword: ['sword-slash', 'spin-slash'], axe: ['heavy-cleave', 'hammer-smash'], spear: ['thrust', 'thrust'], dagger: ['dagger-flurry', 'double-slash'], fist: ['blunt-hit', 'cartoon-pow'] };
  let MY_WEAPONS = {}, MY_WEAPON = null;
  const myWeapon = () => { const hq = heldQ(), JT = hq && MPRules.TOOL_ITEMS[hq.id]; if (JT && JT.w) return JT.w; return MY_WEAPON && MY_WEAPONS[MY_WEAPON] ? MY_WEAPON : 'fist'; }; // 직업 도구 = 무기 // 무기는 상점에서 직접 사야 함
  const remWeapon = (r) => r.weapon || 'fist';
  const PV = { hp: 100, deadUntil: 0, invUntil: 0, lastAtk: 0, flash: 0 }; // 내 전투 상태
  const ATK = { down: false, t0: 0 };
  const HPMAX = MPRules.NUM.pvp.hp, FXK = 1.5; // 이펙트 1칸 = 월드 1.5px (캐릭터 도트 3px의 절반)
  const WFX = []; // { f, x, y, vx, vy, life }
  let PFXW = null, pfxwLoading = null;
  function loadPfxW() {
    if (PFXW || pfxwLoading) return pfxwLoading;
    const names = ['melee/sword-slash', 'melee/spin-slash', 'melee/heavy-cleave', 'melee/hammer-smash', 'melee/thrust', 'melee/dagger-flurry', 'melee/double-slash', 'projectiles/arrow', 'fire/fireball', 'impacts/hit-spark', 'impacts/crit-hit', 'impacts/blunt-hit', 'ui/damage-number', 'ui/crit-number', 'spawn/shatter-death', 'spawn/respawn-beam', 'explosions/small-explosion', 'explosions/cartoon-pow', 'arcane/spell-charge', 'spawn/poof'];
    pfxwLoading = Promise.all([import('./assets/pixelfx/core/index.js'), ...names.map((n) => import('./assets/pixelfx/fx/' + n + '.js'))])
      .then(([core, ...mods]) => { const fx = {}; names.forEach((n, i) => { fx[n.split('/')[1]] = mods[i]; }); PFXW = { core, fx, frame: null, img: null, off: null }; }).catch(() => { PFXW = null; });
    return pfxwLoading;
  }
  function wfx(name, x, y, o = {}, mv = null) { // 월드 좌표에 이펙트
    if (!PFXW || !PFXW.fx[name]) return null; const f = PFXW.core.createFx(PFXW.fx[name], Object.assign({ x: 0, y: 0 }, o));
    const e = Object.assign({ f, x, y, vx: 0, vy: 0, life: Infinity }, mv || {}); WFX.push(e); return e;
  }
  function drawWfx(dt, camX, camY) { // 화면 크기 프레임 하나에 모아서 그림
    if (!PFXW || !WFX.length) return;
    const fw = Math.ceil(vw / zoom / FXK) + 2, fh = Math.ceil(vh / zoom / FXK) + 2, P = PFXW;
    if (!P.frame || P.frame.w !== fw || P.frame.h !== fh) { P.frame = P.core.createFrame(fw, fh); P.img = new ImageData(fw, fh); P.off = document.createElement('canvas'); P.off.width = fw; P.off.height = fh; }
    const ox = Math.floor(camX / FXK) * FXK, oy = Math.floor(camY / FXK) * FXK;
    P.core.clearFrame(P.frame);
    for (let i = WFX.length - 1; i >= 0; i--) {
      const e = WFX[i]; e.x += e.vx * dt; e.y += e.vy * dt; e.life -= dt; if (e.follow) { e.x = e.follow.x + (e.fdx || 0); e.y = e.follow.y + (e.fdy || 0); }
      if (e.life <= 0 && !e.stopped) { e.f.stop(); e.stopped = true; if (e.onEnd) e.onEnd(e); }
      e.f.update(dt); if (e.f.done()) { WFX.splice(i, 1); continue; }
      e.f.options.x = Math.round((e.x - ox) / FXK); e.f.options.y = Math.round((e.y - oy) / FXK); e.f.draw(P.frame);
    }
    P.img.data.fill(0); P.core.composite(P.frame, P.img.data, null); P.off.getContext('2d').putImageData(P.img, 0, 0);
    const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(P.off, ox, oy, fw * FXK, fh * FXK); ctx.imageSmoothingEnabled = pv;
  }
  const amDead = () => performance.now() < PV.deadUntil;
  const inTrnRoom = () => player.scene === 'inside' && !!player.room && player.room.kind === 'trn'; // 훈련소 안 = 허수아비 때리기 (싸우기 꺼져 있어도)
  function canAttack() { return ((MPRules.NUM.pvp.on && player.scene === 'ground') || inMobZone() || (player.scene === 'dungeon' && !dgInY()) || inTrnRoom()) && ONLINE && netOn && !amDead() && !(jailUntil > Date.now()) && !build.on && $('talk').hidden && !FISHING.on && !document.querySelector('.modalbox:not([hidden]), #closet:not([hidden])'); }
  let LAST_WEAPON = null;
  function swapWeapon() { // 주먹 ↔ 무기 (여러 개면 차례로)
    if (!ONLINE || !netOn) return; const owned = Object.keys(MY_WEAPONS || {}); if (!owned.length) { toast(`무기 없음 ➔ ${MPRules.NUM.weaponDay}일차~ 광장 대장간 무기 상점`); return; }
    const cur = myWeapon(); let next;
    if (cur === 'fist') next = LAST_WEAPON && MY_WEAPONS[LAST_WEAPON] ? LAST_WEAPON : owned[0];
    else { LAST_WEAPON = cur; const i = owned.indexOf(cur); next = i >= 0 && i < owned.length - 1 && owned.length > 1 ? owned[i + 1] : ''; }
    ws.send(JSON.stringify({ t: 'equipWeapon', w: next })); SND.play('place');
  }
  function swapIcon() { const cv = $('swapCv'); if (!cv) return; const g = cv.getContext('2d'), w = myWeapon(), S2 = TOOL[WPN_SPR[w]]; g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false; if (!S2) return; const k = w === 'fist' ? 5 : Math.max(1, Math.min(30 / S2.cv.width, 30 / S2.cv.height) | 0); g.save(); g.translate(cv.width / 2, cv.height / 2); g.rotate(S2.noRot ? 0 : 0.6); g.drawImage(S2.cv, -S2.cv.width * k / 2, -S2.cv.height * k / 2, S2.cv.width * k, S2.cv.height * k); g.restore(); }
  let SNEAK = false; function sneakSet(on) { on = !!on && MPRules.canSneak(MY_JOB, MY_JS) && inMobZone(); if (on === SNEAK) return; SNEAK = on; netSend({ t: 'sneak', on: on ? 1 : 0 }); } // 도적 각성2~: R 꾹 = 은신 (몬스터가 바로 옆이 아니면 못 알아챔)
  function atkDown() { if (ATK.down || !canAttack()) return; loadPfxW(); ATK.down = true; ATK.t0 = performance.now(); sneakSet(true); }
  function atkUp() {
    if (!ATK.down) return; ATK.down = false; if (ATK.chFx) { ATK.chFx.f.stop(); ATK.chFx.stopped = true; ATK.chFx = null; } SNEAK = false; // 은신은 서버가 공격 때 풀어 줌
    if (!canAttack()) { netSend({ t: 'sneak', on: 0 }); return; } const W2 = MPRules.WEAPONS[myWeapon()], lv = performance.now() - ATK.t0 >= 550 ? 1 : 0, now = performance.now(), cdM = W2.cd * (lv ? 1.5 : 1) * MPRules.jobAtkCd(MY_JOB, MY_JS, W2, inMobZone()); // 궁수: 몬스터 영역에서 활 빨라짐
    if (now - PV.lastAtk < cdM) { netSend({ t: 'sneak', on: 0 }); return; } PV.lastAtk = now; PV.atkCd = cdM;
    ws.send(JSON.stringify({ t: 'atk', dir: player.face | 0, lv }));
  }
  const atkCharge = () => ATK.down ? Math.min(1, (performance.now() - ATK.t0) / 550) : -1;
  // 무기 그리기 (공격 순간 휘두름 · 차징 중엔 뒤로 젖힘)
  function drawWeaponOn(g, o, w, t) { if (!MPRules.NUM.pvp.on && player.scene !== 'dungeon' && !inTrnRoom() && !inMobZone()) return; // 싸우기 꺼 두면 손에 무기 안 보임 (훈련소 안은 보임)
    const S = TOOL[WPN_SPR[w]]; if (!S || (player.scene !== 'ground' && player.scene !== 'dungeon' && !inTrnRoom())) return;
    const face = o.face | 0, side = face === 2 ? -1 : 1, up = face === 1, down = face === 0;
    const swing = o.swing ? (performance.now() - o.swing) / 1000 : 9, chg = o === player ? atkCharge() : -1;
    if (w === 'fist') { // 맨주먹: 평소엔 안 보이고, 칠 때 주먹이 앞으로 쭉 (차징이면 더 크게)
      if (swing >= 0.25 && chg < 0) return; const D = FACE_D[face] || [0, 1], k = chg >= 0 ? -0.3 * chg : Math.sin(Math.min(1, swing / 0.25) * Math.PI), big = o.swingLv && swing < 0.25 ? 4 : 3;
      const fx = o.x + D[0] * (14 + k * 18) + (D[1] ? 10 : 0), fy = o.y - 22 + D[1] * (6 + k * 14);
      const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(S.cv, Math.round(fx - 3 * big), Math.round(fy - 3 * big), 6 * big, 6 * big); g.imageSmoothingEnabled = pv;
      if (k > 0.5) { g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 2; for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(fx - D[0] * 10 + D[1] * i * 5, fy - D[1] * 10 + D[0] * i * 5); g.lineTo(fx - D[0] * 22 + D[1] * i * 5, fy - D[1] * 22 + D[0] * i * 5); g.stroke(); } } // 속도선
      return;
    }
    let hx = o.x + (up ? -15 : down ? 17 : 17 * side), hy = o.y - (down || up ? 8 : 10), ang = 0.35, push = 0;
    if (w === 'bow') { ang = 0; hx = o.x + (up ? -14 : down ? 16 : 13 * side); }
    if (chg >= 0) { ang = w === 'spear' ? 1.57 : w === 'bow' ? 0 : -0.9; push = w === 'bow' ? -chg * 5 : 0; }
    if (swing < 0.4) {
      if (w === 'spear') { ang = 1.57; push = Math.sin(Math.min(1, swing / 0.25) * Math.PI) * 14; }
      else if (w === 'bow' || w === 'magic') { push = Math.sin(Math.min(1, swing / 0.2) * Math.PI) * (w === 'bow' ? -3 : 4); ang = w === 'magic' ? 0.35 + Math.sin(Math.min(1, swing / 0.25) * Math.PI) * 0.9 : 0; }
      else if (o.swingLv && w === 'sword') ang = swing * 26;
      else { const k = Math.min(1, swing / 0.18), [s0, s1] = w === 'axe' ? [-2, 2.4] : w === 'dagger' ? [-1, 1.8] : [-1.4, 2.2]; ang = s0 + (s1 - s0) * (1 - Math.pow(1 - k, 3)); }
    } // 평소엔 안 그림 (drawHand: 칠 때·모을 때만)
    g.save(); g.translate(Math.round(hx), Math.round(hy)); if (side < 0) g.scale(-1, 1); g.rotate(S.noRot ? 0 : ang); g.translate(w === 'spear' || S.noRot ? push : 0, 0);
    if (chg >= 0.99) { g.shadowColor = '#fff2a8'; g.shadowBlur = 8; }
    g.scale(3, 3); const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(S.cv, -S.pv[0], -S.pv[1]); g.imageSmoothingEnabled = p; g.restore();
  }
  function drawHpBar2(g, x, y, hp) { const k = Math.max(0, hp) / HPMAX; g.fillStyle = '#2b2340'; g.fillRect(x - 22, y, 44, 7); g.fillStyle = '#5a1a2a'; g.fillRect(x - 21, y + 1, 42, 5); g.fillStyle = k > 0.5 ? '#5fd36a' : k > 0.25 ? '#f0c23a' : '#e8423c'; g.fillRect(x - 21, y + 1, Math.round(42 * k), 5); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x - 21, y + 1, Math.round(42 * k), 1); }
  // 서버가 알려 준 공격 → 휘두름 + 이펙트 + 맞은 사람 숫자
  function onFx(m) {
    loadPfxW();
    const isMe = m.a === myId, a = isMe ? player : remotes.get(m.a); const D = FACE_D[m.dir] || [0, 1];
    const ax = a && a.x != null ? a.x : m.x, ay = a && a.y != null ? a.y : m.y;
    if (a) { a.swing = performance.now(); a.swingLv = m.lv; a.face = m.dir; if (!isMe) a.dir = m.dir; }
    const W2 = MPRules.WEAPONS[m.w] || MPRules.WEAPONS.fist, flip = D[0] < 0, ang = D[1] ? (D[1] > 0 ? Math.PI / 2 : -Math.PI / 2) : 0, cy = ay - 20;
    const tgt = (h) => (h.id === myId ? player : remotes.get(h.id));
    const vol = isMe ? 1 : Math.max(0.12, Math.min(0.85, 1 - Math.hypot(ax - player.x, ay - player.y) / 700)); // 멀수록 작게
    SND.play({ sword: m.lv ? 'swingSpin' : 'swingSword', axe: m.lv ? 'slam' : 'swingHeavy', spear: 'stab', dagger: 'swingDagger', bow: 'bow', magic: 'fire', fist: m.lv ? 'pow' : 'punch' }[m.w] || 'punch', vol);
    const showHit = (h, delay) => setTimeout(() => {
      const o = tgt(h); if (!o) return; o.hpShow = performance.now(); o.hp = h.hp;
      { const dx = o.x - ax, dy = o.y - ay, L = Math.hypot(dx, dy) || 1; o.hitAt = performance.now(); o.hitDx = dx / L; o.hitDy = dy / L; if (m.a === myId) shakeT = Math.max(shakeT || 0, m.lv ? 0.16 : 0.08); }
      if (h.id === myId) { PV.hp = h.hp; PV.flash = performance.now(); shakeT = Math.max(shakeT || 0, h.crit ? 0.3 : 0.18); }
      wfx(h.crit ? 'crit-hit' : m.w === 'axe' || m.w === 'fist' ? 'blunt-hit' : 'hit-spark', o.x, o.y - 24, { flip: o.x < ax });
      wfx(h.crit ? 'crit-number' : 'damage-number', o.x, o.y - 66, { text: h.crit ? h.dmg + '!' : '-' + h.dmg, seed: (Math.random() * 99) | 0 });
      if (h.dead) { o.downUntil = performance.now() + MPRules.NUM.pvp.respawnSec * 1000; wfx('shatter-death', o.x, o.y); }
      SND.play(h.dead ? 'ko' : h.crit || m.lv ? 'smackHeavy' : 'smack', h.id === myId || isMe ? 1 : vol);
    }, delay);
    if (!W2.proj) {
      const fxn = (WPN_FX[m.w] || WPN_FX.fist)[m.lv ? 1 : 0];
      if (m.w === 'fist') { if (m.lv) wfx('cartoon-pow', ax + D[0] * 34, cy + D[1] * 26, {}); else wfx('hit-spark', ax + D[0] * 30, cy + D[1] * 22, { flip, angle: ang }); } // 주먹: 퍽 / 차징이면 POW!
      else wfx(fxn, ax + D[0] * 3, ay - (D[1] ? 20 : 0), { flip, angle: ang });
      (m.hits || []).forEach((h) => showHit(h, 110)); (m.mh || []).forEach((h) => setTimeout(() => mobHitFx(h, ax, ay, isMe, vol, m.w), 110));
    } else {
      const rays = m.w === 'bow' && m.lv ? [-0.22, 0, 0.22] : [0], sp = m.w === 'bow' ? 520 : 300, range = m.rg || W2.range * (m.lv ? 1.3 : 1); // rg = 궁수 늘어난 사거리
      const hits = (m.hits || []).slice().concat((m.mh || []).map((h) => Object.assign({ mob: 1 }, h))); // 몬스터 맞은 것도 같이 (화살이 거기서 멈춤)
      const tgt0 = tgt, tgt2 = (h) => (h.mob ? MOBV.get(h.id) : tgt0(h)), show2 = (h, dl) => (h.mob ? setTimeout(() => mobHitFx(h, ax, ay, isMe, vol, m.w), dl) : showHit(h, dl));
      rays.forEach((ra) => {
        const base = Math.atan2(D[1], D[0]) + ra; let dist = range, hit = null;
        if (m.w === 'bow') { // 이 줄에 맞은 사람 찾기
          for (const h of hits) { const o = tgt2(h); if (!o) continue; const dx = o.x - ax, dy = o.y - 20 - cy, along = dx * Math.cos(base) + dy * Math.sin(base); if (along > 0 && Math.abs(dx * Math.sin(base) - dy * Math.cos(base)) < 24 && along < dist + 1) { dist = along; hit = h; } }
          if (hit) hits.splice(hits.indexOf(hit), 1);
        } else if (hits.length) { const o = tgt2(hits[0]); if (o) dist = Math.max(10, Math.hypot(o.x - ax, o.y - 20 - cy)); }
        const T = dist / sp, vx = Math.cos(base) * sp, vy = Math.sin(base) * sp;
        wfx(m.w === 'bow' ? 'arrow' : 'fireball', ax + Math.cos(base) * 14, cy + Math.sin(base) * 14, { angle: base, light: m.lv ? 1.6 : 1 }, { vx, vy, life: T, onEnd: (e) => {
          if (m.w === 'magic') { SND.play('boom', vol); wfx('small-explosion', e.x, e.y + 14); if (m.lv) wfx('crit-hit', e.x, e.y + 8); (m.hits || []).forEach((h) => showHit(h, 0)); (m.mh || []).forEach((h) => show2(Object.assign({ mob: 1 }, h), 0)); }
          else if (hit) show2(hit, 0); else wfx('poof', e.x, e.y + 8);
        } });
      });
    }
  }
  function onDead(m) {
    PV.deadUntil = performance.now() + m.sec * 1000; PV.hp = 0; player.downUntil = PV.deadUntil; step.on = false; hold.on = false; stopFishing(); ATK.down = false; SNEAK = false;
    $('deadBy').textContent = m.by; $('deadWho').textContent = [m.byNation, m.byJob].filter(Boolean).join(' · '); $('deadHow').textContent = `${m.how} · 마지막 한 방 ${m.dmg}`;
    { // 12/10 "죽으면 죽는 창 다 얘기해주고": 쓰러진 곳 · 가방 · 도구칸·돈 · 훔친 것 · 던전 · 일어날 곳
      const L = [], row = (ic, k, v, cls = '', sub = '') => L.push(`<li class="${cls}"><span>${ic}</span><b>${k}</b><span>${v}${sub ? `<small>${sub}</small>` : ''}</span></li>`);
      if (m.where) row('📍', '쓰러진 곳', esc(m.where));
      if (m.dg) { row('🧩', '수식 조각', m.dg.pieces ? `${m.dg.pieces}개 → 그 자리에 떨어짐` : '들고 있던 조각 없음', m.dg.pieces ? 'lost' : 'kept'); row('⛔', '이 던전', `${m.dg.banMin}분 동안 못 들어가요`, 'lost'); }
      else if (m.lostBag) row('🎒', '가방 18칸', '보자기로 그 자리에 떨어짐', 'lost', `${m.drops && m.drops.length ? esc(m.drops.map((d) => `${itemName(d.k)} ${d.n}`).join(', ')) + ' · ' : ''}누구나 주울 수 있어요 · ${m.dropMin || 5}분 뒤 사라짐`);
      else if (m.where != null) row('🎒', '가방 18칸', '그대로', 'kept', '적 나라 땅에서만 떨어져요');
      row('🛠', '도구칸', '그대로', 'kept');
      row('💰', '코인', m.coinLost ? `-${m.coinLost} (도적이 가져감)` : '그대로', m.coinLost ? 'lost' : 'kept');
      if (m.carryBack) row('📦', '훔친 물건', '원래 나라로 돌아감', 'lost');
      if (m.invSec) row('✨', '일어나면', `${m.invSec}초 동안 무적`, 'kept');
      $('deadList').innerHTML = L.join(''); $('deadAt').textContent = m.respawn || '우리 수도';
    }
    $('dead').hidden = false; SND.play('war');
    const tot = m.sec * 1000, tick = () => { const ms = PV.deadUntil - performance.now(), left = Math.ceil(ms / 1000); if (left <= 0 || $('dead').hidden) return; $('deadSec').textContent = left; $('deadFill').style.width = `${Math.round((1 - ms / tot) * 100)}%`; requestAnimationFrame(tick); }; tick();
  }
  function onKo(m) { // 누가 누구를 기절시켰는지 (주변 사람에게)
    const v = m.v === myId ? player : remotes.get(m.v); if (v) v.downUntil = performance.now() + m.sec * 1000;
    if (m.a === myId) toast(`💫 ${m.who}을(를) 기절시켰어요! (${m.how})`); else if (m.v !== myId) toast(`💫 ${m.by} → ${m.who} 기절 (${m.how})`);
  }
  function onHp(m) {
    if (m.id === myId) { PV.hp = m.hp; player.hp = m.hp; if (m.respawn) { PV.deadUntil = 0; player.downUntil = 0; PV.invUntil = performance.now() + MPRules.NUM.pvp.invMs; player.invUntil = PV.invUntil; $('dead').hidden = true; loadPfxW().then(() => wfx('respawn-beam', player.x, player.y)); toast(m.revive ? `✨ ${m.revive}님의 부활 물약으로 일어났어요` : '수도에서 다시 일어났어요 · 3초 동안 무적'); } return; }
    const r = remotes.get(m.id); if (!r) return; r.hp = m.hp; if (m.hp >= HPMAX || m.revive) { if (r.downUntil) wfx('respawn-beam', r.x, r.y); r.downUntil = 0; }
  }
  // ---------------------------------------------------------- 몬스터 (12/10 밤 11 · 서버가 움직임 · 그림 = mobart.js)
  const MOBV = new Map(), MOB_NOVA = []; // id → { id, k, x, y, tx, ty, hp(%), dir, moving, face, back, atkT, hitAt, hpShow, born } · 보스 둘레 공격 예고 { m, r, el, t0, ms }
  function onMobs(v) {
    const now = performance.now();
    for (let q = 3; q + 9 <= v.byteLength; q += 9) {
      const id = v.getUint16(q, true), k = MPRules.MOB_KEYS[v.getUint8(q + 2)], x = v.getUint16(q + 3, true), y = v.getUint16(q + 5, true), hp = v.getUint8(q + 7), f = v.getUint8(q + 8); if (!k) continue;
      let M = MOBV.get(id); if (!M || M.k !== k) { M = { id, k, x, y, tx: x, ty: y, hp, seed: (id * 7.31) % 10, born: now, atkT: 0, hitAt: 0, hpShow: 0 }; MOBV.set(id, M); if (f & 8) wfx('poof', x, y - 10); }
      if (Math.hypot(x - M.x, y - M.y) > 300) { M.x = x; M.y = y; } M.tx = x; M.ty = y; if (hp < M.hp) M.hpShow = now; M.hp = hp;
      M.dir = f & 1 ? -1 : 1; M.moving = !!(f & 2); M.face = (f >> 4) & 3; M.back = !!(f & 64); if ((f & 4) && now - M.atkT > 420) M.atkT = now;
    }
  }
  function mobTick(dt) { const k = Math.min(1, dt * 8); for (const M of MOBV.values()) { M.x += (M.tx - M.x) * k; M.y += (M.ty - M.y) * k; } }
  function drawMobs(list, x0, x1, y0, y1) {
    if (player.scene !== 'ground' || !MOBV.size) return; const now = performance.now(), t = now / 1000;
    for (const M of MOBV.values()) { if (M.x < x0 - 80 || M.x > x1 + 80 || M.y < y0 - 40 || M.y > y1 + 160) continue;
      list.push({ x: M.x, y: M.y, draw: (g, X, Y) => { const SP = MPRules.MOBS[M.k]; if (!SP) return; const atk = Math.max(0, 1 - (now - M.atkT) / 360), hit = Math.max(0, 1 - (now - M.hitAt) / 160);
        const born = Math.min(1, (now - M.born) / 300), hk = M.hitAt ? Math.max(0, 1 - (now - M.hitAt) / 200) : 0, ox = (M.hitDx || 0) * 7 * hk, oy = (M.hitDy || 0) * 5 * hk;
        if (born < 1) g.globalAlpha = born; if (M.back) g.globalAlpha *= 0.75;
        window.MPMobArt && MPMobArt.draw(g, M.k, X + ox, Y + oy, { t: t + M.seed, dir: M.dir, moving: M.moving, atk: atk > 0 ? Math.sin(atk * Math.PI) : 0, hit, seed: M.seed });
        g.globalAlpha = 1;
        const r = 13 * ((SP.look && SP.look.sz) || 1), top = Y - r * (SP.fly ? 3.4 : SP.look.body === 'plant' ? 3.0 : SP.look.body === 'wisp' ? 3.0 : SP.look.body === 'golem' ? 2.9 : 2.2) - 8, near = Math.hypot(M.x - player.x, M.y - player.y) < 200;
        if (SP.tier >= 3 || M.hp < 100 || now - M.hpShow < 3000 || near) { // 이름 · 체력 줄 (보스·희귀 = 늘 · 나머지 = 맞았거나 가까울 때)
          const w = SP.tier >= 4 ? 90 : SP.tier === 3 ? 60 : 44, kk = Math.max(0, M.hp) / 100; g.fillStyle = '#2b2340'; g.fillRect(X - w / 2 - 1, top - 1, w + 2, 7); g.fillStyle = '#5a1a2a'; g.fillRect(X - w / 2, top, w, 5); g.fillStyle = SP.tier >= 4 ? '#ff7a2a' : SP.tier === 3 ? '#c89aff' : '#e8423c'; g.fillRect(X - w / 2, top, Math.round(w * kk), 5);
          g.font = `700 ${SP.tier >= 4 ? 13 : 11}px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineWidth = 3; g.strokeStyle = 'rgba(26,16,20,0.85)'; const nm = (SP.tier >= 4 ? '👑 ' : SP.tier === 3 ? '✦ ' : '') + SP.name; g.strokeText(nm, X, top - 4); g.fillStyle = SP.tier >= 4 ? '#ffd34d' : SP.tier === 3 ? '#e6d0ff' : SP.tier === 2 ? '#ffd0a0' : '#fff8e0'; g.fillText(nm, X, top - 4); }
      } }); }
    for (let i = MOB_NOVA.length - 1; i >= 0; i--) { const N = MOB_NOVA[i], M = MOBV.get(N.m), e = (now - N.t0) / N.ms; if (e >= 1.3 || !M) { MOB_NOVA.splice(i, 1); continue; } // 보스 둘레 공격 예고 (빨간 원이 차오름 → 터짐)
      const col = { fire: '255,110,40', ice: '120,210,255', earth: '200,150,80', wind: '140,240,170' }[N.el] || '255,80,80';
      ctx.save(); ctx.beginPath(); ctx.ellipse(M.x, M.y - 6, N.r, N.r * 0.62, 0, 0, Math.PI * 2); ctx.fillStyle = `rgba(${col},${e < 1 ? 0.12 + e * 0.18 : 0.5 * (1.3 - e) / 0.3})`; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = `rgba(${col},0.85)`; ctx.stroke();
      if (e < 1) { ctx.beginPath(); ctx.ellipse(M.x, M.y - 6, N.r * e, N.r * 0.62 * e, 0, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.stroke(); } ctx.restore(); }
  }
  function mobHitFx(h, ax, ay, isMe, vol, w) { // 내 공격이 몬스터에 맞음 (서버가 알려 줌)
    const M = MOBV.get(h.id); if (!M) return; const now = performance.now(); M.hitAt = now; M.hpShow = now; M.hp = h.hp; { const dx = M.x - ax, dy = M.y - ay, L = Math.hypot(dx, dy) || 1; M.hitDx = dx / L; M.hitDy = dy / L; }
    if (isMe) shakeT = Math.max(shakeT || 0, 0.07); const r = 13 * ((MPRules.MOBS[M.k].look || {}).sz || 1);
    wfx(h.crit ? 'crit-hit' : w === 'axe' || w === 'fist' ? 'blunt-hit' : 'hit-spark', M.x, M.y - r, { flip: M.x < ax });
    wfx(h.crit ? 'crit-number' : 'damage-number', M.x, M.y - r * 2 - 30, { text: (h.back ? '뒤치기 ' : '') + (h.crit ? h.dmg + '!' : '-' + h.dmg), seed: (Math.random() * 99) | 0 });
    SND.play(h.dead ? 'smackHeavy' : h.crit ? 'smackHeavy' : 'smack', isMe ? 1 : vol);
  }
  function onMobNet(m) {
    switch (m.t) {
      case 'mobGone': for (const id of m.ids || []) MOBV.delete(id); break;
      case 'mobDie': { const M = MOBV.get(m.id); const x = M ? M.x : m.x, y = M ? M.y : m.y; MOBV.delete(m.id); const SP = MPRules.MOBS[m.k] || {}; wfx(SP.tier >= 4 ? 'shatter-death' : 'poof', x, y - 12); if (SP.tier >= 3) wfx('crit-hit', x, y - 20); if (Math.hypot(x - player.x, y - player.y) < 500) SND.play(SP.tier >= 4 ? 'ko' : 'pop', 0.7); break; }
      case 'mobAtk': { const M = MOBV.get(m.m); if (M) M.atkT = performance.now(); const o = m.v === myId ? player : remotes.get(m.v); if (!o) break;
        o.hp = m.hp; o.hpShow = performance.now(); if (M) { const dx = o.x - M.x, dy = o.y - M.y, L = Math.hypot(dx, dy) || 1; o.hitAt = performance.now(); o.hitDx = dx / L; o.hitDy = dy / L; }
        if (m.v === myId) { PV.hp = m.hp; PV.flash = performance.now(); shakeT = Math.max(shakeT || 0, m.nova ? 0.3 : 0.16); }
        wfx('blunt-hit', o.x, o.y - 24, {}); wfx('damage-number', o.x, o.y - 66, { text: '-' + m.dmg, seed: (Math.random() * 99) | 0 }); SND.play(m.v === myId ? 'smackHeavy' : 'smack', m.v === myId ? 1 : 0.4);
        if (m.dead) { o.downUntil = performance.now() + MPRules.NUM.pvp.respawnSec * 1000; wfx('shatter-death', o.x, o.y); } break; }
      case 'mobNova': MOB_NOVA.push({ m: m.m, r: m.r, el: m.el, t0: performance.now(), ms: m.ms || 700 }); setTimeout(() => { const M = MOBV.get(m.m); if (M) { wfx(m.el === 'ice' ? 'crit-hit' : 'small-explosion', M.x, M.y - 10); SND.play('boom', Math.hypot(M.x - player.x, M.y - player.y) < 400 ? 0.8 : 0.3); } }, m.ms || 700); break;
      case 'mobLoot': { const SP = MPRules.MOBS[m.k] || {}, parts = []; if (m.xp > 0) parts.push(`+${m.xp} 경험치`); if (m.coin > 0) parts.push(`🪙 ${m.coin}`);
        for (const [id, n] of m.items || []) parts.push(`${(MPRules.MATS[id] || {}).name || id}${n > 1 ? ' ×' + n : ''}`);
        if (parts.length) wfx('damage-number', player.x, player.y - 96, { text: parts.join(' · '), seed: 7 }); if (m.kill && SP.tier >= 3) toast(`${SP.tier >= 4 ? '👑' : '✦'} ${SP.name}을(를) 잡았어요! ${parts.join(' · ')}`); if (m.coin > 0) SND.play('coin', 0.6); break; }
    }
  }
  const inMobZone = () => player.scene === 'ground' && zoneAt(Math.floor(player.x / TILE), Math.floor(player.y / TILE)) >= 3; // 몬스터 영역 = 싸우기 꺼 둬도 몬스터는 때림
  // 땅에 떨어진 물건 (1시간 뒤 사라짐) · 보자기
  const LOOTS = new Map(); const lootAsked = new Map();
  function drawLoots(g, t) {
    for (const L of LOOTS.values()) {
      const bob = Math.sin(t * 3 + L.id) * 3; g.fillStyle = 'rgba(0,0,0,0.25)'; ell(g, L.x, L.y + 4, 12, 4);
      if (L.k === 'bundle') g.drawImage(BUNDLE_CV, L.x - 14, L.y - 22 + bob, 28, 24); else { const B = BUILD_BY[L.k]; if (B && B.fish) drawFish(g, L.x, L.y - 8 + bob, B.fish, 2); else g.drawImage(lootArt(L.k), L.x - 14, L.y - 26 + bob, 28, 28); }
      if (L.n > 1) { g.font = `700 11px ${PFONT}`; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#2b2340'; g.strokeText('×' + L.n, L.x + 14, L.y - 14 + bob); g.fillStyle = '#fff'; g.fillText('×' + L.n, L.x + 14, L.y - 14 + bob); }
      if (Math.sin(t * 5 + L.id) > 0.7) { g.fillStyle = '#fff6c8'; g.fillRect(L.x - 12, L.y - 20 + bob, 2, 2); }
      // (예전) 밟으면 자동으로 줍기 → 이제 빈손 R로 줍는다
    }
  }
  let shakeT = 0;

  // ------------------------------------------------------------ 스토리: 멸망 조각 · 여신의 고백 · 13일차 편 고르기
  let FRAGS = [], MY_FRAGS = new Set(), MY_SIDE = null, sideAsked = false;
  const FRAG_N = MPRules.STORY.frags.length, SIDE_DAY = MPRules.STORY.sideDay;
  const SIDE_ICON = { angel: '😇', devil: '😈' };
  function setFrags(list) {
    const before = new Set(FRAGS.map((f) => f.i)); FRAGS = list || [];
    const fresh = FRAGS.filter((f) => !before.has(f.i) && !MY_FRAGS.has(f.i) && f.day === DAY);
    if (before.size && fresh.length && !TITLE.on) toast(`✨ 오늘의 조각 ➔ ${((terrs[f0(fresh).tid] || {}).name || "어딘가")} 근처 · 지도(N) 보라 ◆`);
  }
  const f0 = (a) => a[0];
  function drawFrag(g, X, Y, t, i) { // 빛기둥 + 떠다니는 보랏빛 조각
    const bob = Math.sin(t * 2 + i) * 4, a = 0.5 + 0.25 * Math.sin(t * 3 + i);
    const gr = g.createLinearGradient(0, Y - 240, 0, Y); gr.addColorStop(0, 'rgba(190,140,255,0)'); gr.addColorStop(1, `rgba(200,160,255,${a * 0.55})`);
    g.fillStyle = gr; g.fillRect(X - 10, Y - 240, 20, 240); g.fillStyle = `rgba(255,255,255,${a * 0.35})`; g.fillRect(X - 3, Y - 240, 6, 240);
    g.fillStyle = 'rgba(120,60,200,0.3)'; ell(g, X, Y, 16, 5);
    const P = (dx, dy, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(X + dx * 3), Math.round(Y - 34 + bob + dy * 3), w * 3, h * 3); };
    P(-1, -6, 2, 1, '#2b2340'); P(-2, -5, 4, 1, '#2b2340'); P(-3, -4, 6, 7, '#2b2340'); P(-2, 3, 4, 1, '#2b2340'); P(-1, 4, 2, 1, '#2b2340');
    P(-1, -5, 2, 1, '#e9d8ff'); P(-2, -4, 4, 1, '#c9a8ff'); P(-2, -3, 4, 5, '#9a6aff'); P(-2, -3, 2, 5, '#c9a8ff'); P(-1, 2, 2, 1, '#6a3ad0'); P(-1, -2, 1, 2, '#ffffff');
    for (let k = 0; k < 4; k++) { const u = (t * 0.6 + k / 4 + i * 0.13) % 1; g.fillStyle = `rgba(233,216,255,${1 - u})`; g.fillRect(Math.round(X + Math.sin(k * 2.1 + t) * 14), Math.round(Y - 20 - u * 60), 3, 3); }
  }
  function fragNearby() { if (!ONLINE || player.scene !== 'ground') return null; for (const f of FRAGS) if (!MY_FRAGS.has(f.i) && Math.hypot(f.x - player.x, f.y - player.y) < 64) return { kind: 'frag', i: f.i, text: '✨ 멸망 조각 줍기' }; return null; }
  function onFrag(m) {
    MY_FRAGS = new Set(m.have); SND.play('war');
    STORY_LINES.frag = [{ who: `멸망 조각 ${m.have.length}/${FRAG_N}`, text: MPRules.STORY.frags[m.i], memory: true },
      { who: '', text: m.all ? '……마지막 조각이다. 조각들이 하나로 이어지며 빛나기 시작한다.' : `조각 ${m.have.length}/${FRAG_N} · 남은 조각을 모으면 진실을 알 수 있을 것 같다.`, memory: true }];
    fragAll = !!m.all; startOpening('frag');
  }
  let fragAll = false;
  const STORY_LINES = {
    confess: [
      { who: '여신', text: '……플레이어님, 잠깐 시간 괜찮으세요?', dim: 0.5 },
      { who: '여신', text: '처음 만났을 때 "나중에 하겠다"던 이야기…… 기억하세요?' },
      { who: '여신', text: '이제는 말해야 할 것 같아요.' },
      { who: '여신', text: '이 세계는…… 곧 멸망해요.', shake: true, dark: true },
      { who: '여신', text: () => `${LAST_DAY}일차, 12월 ${13 + LAST_DAY}일. 하늘이 갈라지고, 땅이 모두 무너질 거예요.`, dark: true },
      { who: '여신', text: '그날 세계 곳곳에 균열이 열리고, 몬스터가 쏟아져 나올 거예요. 나라마다 힘을 모아 막아야 해요.' },
      { who: '여신', text: '왜 이런 일이 생기는지는…… 저도 몰라요. 정말이에요.' },
      { who: '여신', text: '다만 세계 곳곳에 보랏빛 조각이 떨어지기 시작했어요. 무언가를 기억하고 있는 조각이에요.' },
      { who: '여신', text: '하루에 하나씩 떨어질 거예요. 조각을 모으면 진실을 알 수 있을지도 몰라요.' },
      { who: '여신', text: '……미안해요. 초대해 놓고, 이런 이야기를 해서.' },
    ],
    reveal: [
      { who: '여신', text: '……기억났어요. 전부 다.', dim: 0.6 },
      { who: '여신', text: '제 곁에 늘 있던 그 친구…… 그 아이가 하늘을 긁고 있었어요.' },
      { who: '???', text: '크크크…… 이제야 알아챘어?', devil: true, dark: true, shake: true },
      { who: '악마', text: '맞아. 이 세계를 무너뜨리는 건 나야. 너무 밝은 세계는 재미없거든.', devil: true, dark: true },
      { who: '여신', text: '이 세계가 무너지고 있었던 건…… 악마 때문이었어요.' },
      { who: '여신', text: () => `${SIDE_DAY}일차가 되면, 모두에게 물어볼 거예요. 끝까지 이 세계를 지켜 줄 건지…… 아니면.` },
    ],
    side: [
      { who: '여신', text: '오늘은 꼭 물어봐야 할 게 있어요.' },
      { who: '???', text: '크크…… 여신 혼자 떠들게 둘 순 없지.', devil: true, dark: true, shake: true },
      { who: '악마', text: '내 편에 서. 무너지는 세계에서도, 내 편은 살아남게 해 주지.', devil: true, dark: true },
      { who: '여신', text: '저와 함께 이 세계를 끝까지 지켜 주세요. 세계를 무너뜨린 건 악마예요.' },
      { who: '여신', text: '선택은…… 당신의 몫이에요.', choice: true },
    ],
  };
  // 악마 그림 (직접 찍은 도트)
  const DEVIL = pxRows([
    '..H..........H..', '..HH........HH..', '...HH.KKKK.HH...', '....HKKKKKKH....', '...KKKKKKKKKK...', '...KKRKKKKRKK...', '...KKKKKKKKKK...', '...KKKWKKWKKK...', '....KKKKKKKK....', '.....KKKKKK.....',
    '...KKKKKKKKKK...', '..KKKPKKKKPKKK..', '..KK.KPPPPK.KK..', '..KK.KKKKKK.KK..', '.....KKKKKK.....', '.....KK..KK.....', '.....KK..KK.....', '....KKK..KKK....'], { H: '#e8dccb', K: '#2a1430', R: '#ff3048', W: '#ffffff', P: '#5a2a6a' });
  function drawDevil(g, cx, cy, sc, t) {
    const glow = g.createRadialGradient(cx, cy, 10, cx, cy, sc * 36); glow.addColorStop(0, 'rgba(255,40,70,0.45)'); glow.addColorStop(1, 'rgba(255,40,70,0)'); g.fillStyle = glow; g.fillRect(cx - sc * 40, cy - sc * 40, sc * 80, sc * 80);
    for (const sgn of [-1, 1]) { g.fillStyle = '#3a1438'; g.beginPath(); const f = Math.sin(t * 4) * sc; g.moveTo(cx + sgn * sc * 4, cy - sc * 6); g.lineTo(cx + sgn * sc * 26, cy - sc * 16 + f); g.lineTo(cx + sgn * sc * 22, cy - sc * 2 + f); g.lineTo(cx + sgn * sc * 18, cy + sc * 2 + f); g.lineTo(cx + sgn * sc * 12, cy - sc * 1); g.lineTo(cx + sgn * sc * 4, cy + sc * 4); g.fill(); g.strokeStyle = '#7a2a5a'; g.lineWidth = sc * 0.8; g.stroke(); }
    g.drawImage(DEVIL, Math.round(cx - 8 * sc * 1.6), Math.round(cy - 12 * sc * 1.6), 16 * sc * 1.6, 18 * sc * 1.6);
  }
  function openFragBook() {
    const rows = []; for (let i = 0; i < FRAG_N; i++) { const f = FRAGS.find((q) => q.i === i), have = MY_FRAGS.has(i), day = DOOM_DAY + i;
      rows.push(`<div class="fbRow ${have ? 'have' : ''}"><b>${i + 1}</b><div><small>${day}일차 조각</small><p>${have ? esc(MPRules.STORY.frags[i]) : f ? `아직 못 주웠어요 · <u>${esc((terrs[f.tid] || {}).name || "어딘가")}</u> 근처에 떨어져 있어요 (지도에 ◆)` : '아직 떨어지지 않았어요'}</p></div></div>`); }
    $('fbCount').textContent = `${MY_FRAGS.size} / ${FRAG_N}`; $('fbBody').innerHTML = rows.join('');
    $('fbSide').hidden = !(ONLINE && DAY >= SIDE_DAY && !MY_SIDE); $('fbMine').textContent = MY_SIDE ? `내 편: ${SIDE_ICON[MY_SIDE]} ${MY_SIDE === 'angel' ? '천사 편' : '악마 편'}` : '';
    $('fragBook').hidden = false;
  }
  function pickSide(side) {
    if (netOn) ws.send(JSON.stringify({ t: 'side', side })); $('opChoice').hidden = true;
    OPL.push(side === 'angel' ? { who: '여신', text: '고마워요…… 끝까지, 함께해요.' } : { who: '악마', text: '크크, 현명한 선택이야. 무너지는 걸 같이 구경하자고.', devil: true, dark: true });
    OP.i++; showLine();
  }
  // ------------------------------------------------------------ 자유 게시판 (가까이 가면 위에 작게 뜸 · 움직일 수 있음)
  const BP = { view: 'list', sel: null, closed: false, open: false };
  const fmtMD = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
  function nearBigBoard() { if (player.scene !== 'sky' || !player.room) return false; for (const sp of player.room.sprites) if (sp.prop && sp.prop.bigBoard && Math.abs(sp.x - player.x) < 220 && player.y - sp.y > -10 && player.y - sp.y < 230) return true; /* 게시판이 뒤로 가서 보는 범위도 뒤로 */ return false; }
  function tickWelcome() { // 처음 세상에 들어오면 환영 인사 (한 번만)
    if (!ONLINE || !netOn || !titleDone || TITLE.on || OP.on || store('mp2026.welcomed')) return;
    if (document.querySelector('.modalbox:not([hidden]), #found:not([hidden]), #doomPop:not([hidden]), #closet:not([hidden]), #loading:not([hidden])')) return;
    store('mp2026.welcomed', 1); const el = $('welcome'), lines = ['환영합니다!'];
    el.hidden = false; SND.play('war'); let i = 0;
    const next = () => { if (i >= lines.length) { el.classList.add('out'); setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 600); return; } $('wcText').textContent = lines[i]; $('wcText').classList.remove('pop'); void $('wcText').offsetWidth; $('wcText').classList.add('pop'); i++; setTimeout(next, i === 1 ? 1600 : 2400); };
    next();
  }
  function tickWar3() { // 3일차 처음 들어오면: "영역전 개막!" 쾅 + 무기 상점 열림 (한 번만)
    if (!ONLINE || !netOn || !titleDone || TITLE.on || OP.on || DAY < MPRules.NUM.weaponDay || store('mp2026.war3')) return;
    if (!$('welcome').hidden || document.querySelector('.modalbox:not([hidden]), #found:not([hidden]), #doomPop:not([hidden]), #closet:not([hidden]), #loading:not([hidden])')) return;
    store('mp2026.war3', 1); const el = $('war3'); { const ws2 = el.querySelector('.w3shop'); if (ws2) ws2.hidden = !MPRules.NUM.pvp.on; } // 싸우기 꺼 두면 무기 상점 안내 숨김 el.hidden = false; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); SND.play('war'); shakeT = 0.6;
    setTimeout(() => SND.play('war'), 450); setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.hidden = true; el.classList.remove('out', 'go'); }, 700); }, 4200);
  }
  function tickBoard() {
    const nb = nearBigBoard(); if (!nb) BP.closed = false;
    const show = nb && !BP.closed && ONLINE; if (show !== BP.open) { BP.open = show; $('boardPanel').hidden = !show; if (show) { BP.view = 'list'; renderBoard(); } }
  }
  function renderBoard() {
    if (!BP.open) return; const list = BOARD.slice().reverse(), me = player.name;
    $('bpList').hidden = BP.view !== 'list'; $('bpView').hidden = BP.view !== 'view'; $('bpForm').hidden = BP.view !== 'new';
    if (BP.view === 'list') $('bpList').innerHTML = list.length ? list.map((q) => `<button type="button" class="bpRow ${BP.sel === q.id ? 'on' : ''}" data-id="${q.id}"><span class="n">${q.name === me ? '★' : q.id}</span><span class="a" style="${q.color ? `color:${esc(q.color)}` : ''}">${esc(q.nation || q.name)}</span><span class="d">${fmtMD(q.ts)}</span><span class="t">${esc(q.title)}</span></button>`).join('') : '<p class="bpEmpty">아직 글이 없어요 · 새 글로 인재 모집, 동맹 구함 같은 걸 올려 보세요</p>';
    if (BP.view === 'view') { const q = BOARD.find((x) => x.id === BP.sel); if (!q) { BP.view = 'list'; return renderBoard(); } $('bpView').innerHTML = `<h3>${esc(q.title)}</h3><small>${q.nation ? `<b style="color:${esc(q.color)}">■ ${esc(q.nation)}</b> · ` : ''}${esc(q.name)} · ${fmtMD(q.ts)}</small><p>${esc(q.body || '(내용 없음)')}</p>`; }
    if (BP.view === 'new') { $('bpAsNat').parentElement.hidden = !MY_NID; if (MY_NID) $('bpNatName').textContent = natName(MY_NID); }
    const sel = BOARD.find((x) => x.id === BP.sel); $('bpDel').disabled = !(sel && sel.name === me) || BP.view === 'new'; $('bpViewBtn').textContent = BP.view === 'list' ? '보기' : '목록';
    for (const b of $('bpList').querySelectorAll('[data-id]')) { b.onclick = () => { BP.sel = +b.dataset.id; renderBoard(); }; b.ondblclick = () => { BP.sel = +b.dataset.id; BP.view = 'view'; renderBoard(); }; }
  }
  // ------------------------------------------------------------ MP 수학 문제 (낚시 입질 · 금광 곡괭이질): 4지선다, 1~4키나 클릭, 빨리 맞히면 '완벽'
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  function mathQ() {
    const R = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const K = [
      () => { const a = R(12, 29), b = R(3, 9); return [`${a} × ${b}`, a * b]; },
      () => { const a = R(11, 25); return [`${a}²`, a * a]; },
      () => { const k = R(5, 12); return [`2의 ${k}제곱`, 2 ** k]; },
      () => { const x = R(2, 15), a = R(2, 9), b = R(1, 20); return [`${a}x + ${b} = ${a * x + b}  →  x = ?`, x]; },
      () => { const g = R(2, 12), a = g * R(2, 9), b = g * R(2, 9); return [`gcd(${a}, ${b})`, gcd(a, b)]; },
      () => { const n = R(6, 20); return [`1 + 2 + … + ${n}`, n * (n + 1) / 2]; },
      () => { const a = R(30, 99), b = R(4, 9); return [`${a}을 ${b}로 나눈 나머지`, a % b]; },
      () => { const n = R(5, 12); return [`${n}C2 (${n}개 중 2개 고르기)`, n * (n - 1) / 2]; },
      () => { const a = R(3, 9), b = R(3, 9); return [`${a * b} ÷ ${a} + ${b}²`, b + b * b]; },
      () => { const a = R(2, 9); return [`${a}³`, a * a * a]; },
    ];
    const [q, ans] = K[Math.floor(Math.random() * K.length)](); const opts = new Set([ans]);
    const near = [1, -1, 2, -2, 10, -10, 3, ans > 20 ? 5 : 4];
    while (opts.size < 4) { const d = near[Math.floor(Math.random() * near.length)] * (Math.random() < 0.2 ? 2 : 1), v = ans + d; if (v >= 0) opts.add(v); }
    return { q, ans, opts: [...opts].sort(() => Math.random() - 0.5) };
  }
  const MQ = { on: false };
  function showQuiz(title, limit, done) {
    const Q = mathQ(); Object.assign(MQ, { on: true, Q, t0: performance.now(), limit, done });
    $('mqTitle').textContent = title; $('mqQ').textContent = Q.q;
    $('mqOpts').innerHTML = Q.opts.map((v, i) => `<button type="button" data-mq="${i}"><kbd>${i + 1}</kbd>${v}</button>`).join('');
    for (const b of $('mqOpts').querySelectorAll('[data-mq]')) b.onclick = () => answerQuiz(+b.dataset.mq);
    $('mathQuiz').hidden = false; SND.play('hit');
  }
  function answerQuiz(i) {
    if (!MQ.on) return; const t = performance.now() - MQ.t0, ok = i >= 0 && MQ.Q.opts[i] === MQ.Q.ans;
    const grade = ok ? (t <= MQ.limit * 0.45 ? 'perfect' : 'good') : 'miss'; MQ.on = false;
    for (const b of $('mqOpts').querySelectorAll('[data-mq]')) { const v = MQ.Q.opts[+b.dataset.mq]; b.classList.toggle('right', v === MQ.Q.ans); b.classList.toggle('wrong', +b.dataset.mq === i && !ok); b.disabled = true; }
    $('mqTitle').textContent = ok ? (grade === 'perfect' ? '✨ 완벽! 빠르고 정확해요' : '⭕ 정답!') : i < 0 ? `⏰ 시간 끝! 정답은 ${MQ.Q.ans}` : `❌ 아쉬워요! 정답은 ${MQ.Q.ans}`;
    setTimeout(() => { if (!MQ.on) $('mathQuiz').hidden = true; }, ok ? 700 : 1500);
    const d = MQ.done; MQ.done = null; if (d) d(grade);
  }
  function cancelQuiz() { if (!MQ.on) return; MQ.on = false; MQ.done = null; $('mathQuiz').hidden = true; }
  function tickQuiz() { if (!MQ.on) return; const k = 1 - (performance.now() - MQ.t0) / MQ.limit; $('mqTime').style.width = `${Math.max(0, k) * 100}%`; if (k <= 0) answerQuiz(-1); }
  function startMine(n) { // 금광: 곡괭이질 하는 동안 문제 하나 → 맞히면 캐짐 (최소 곡괭이질 시간은 서버가 확인)
    if (MQ.on) return; Object.assign(hold, { on: true, t0: performance.now(), ms: 1e9, kind: 'mine', terr: n.terr, nx: n.nx, ny: n.ny, x: n.x, y: n.y });
    ws.send(JSON.stringify({ t: 'mineStart', terr: n.terr })); const t0 = performance.now();
    showQuiz('⛏ 곡괭이질! 정답을 맞히면 금이 나와요', 8000, (grade) => {
      if (grade === 'miss') { hold.on = false; toast('곡괭이가 빗나갔어요… 다시 E'); return; }
      const wait = Math.max(0, MPRules.NUM.mineHoldMs - (performance.now() - t0) + 80);
      setTimeout(() => { hold.on = false; if (netOn) ws.send(JSON.stringify({ t: 'mine', terr: n.terr, grade })); }, wait);
    });
  }
  // ------------------------------------------------------------ 동물: 집 자리 둘레를 일정한 속도로 왔다 갔다 (모두 같은 시간 공식이라 다른 사람 화면과 비슷)
  const ANIMAL_SPD = { chick: 26, hen: 22, pig: 18, rabbit: 40, cow: 14, slime: 16, slime2: 16, mushroom: 12, cactus: 0, rat: 34, dog: 36 };
  function animalPos(name, hx, hy, seed, okAt) {
    const sp = ANIMAL_SPD[name] ?? 20; if (!sp) return [hx, hy, 1];
    const L = 44, walk = L / sp, pause = 1.6 + hash(seed, 3, 9) * 2.4, P = walk + pause, t = performance.now() / 1000 + hash(seed, 5, 9) * 50;
    const leg = Math.floor(t / P), u = (t - leg * P) / walk, k = Math.min(1, u), pair = Math.floor(leg / 2);
    let a = hash(seed, pair, 11) * Math.PI * 2, ex = hx + Math.cos(a) * L, ey = hy + Math.sin(a) * L * 0.7;
    if (okAt && !okAt(ex, ey)) { a += Math.PI; ex = hx + Math.cos(a) * L; ey = hy + Math.sin(a) * L * 0.7; if (!okAt(ex, ey)) return [hx, hy, 1]; }
    const out = leg % 2 === 0, fx = out ? hx : ex, fy = out ? hy : ey, tx2 = out ? ex : hx, ty2 = out ? ey : hy;
    return [fx + (tx2 - fx) * k, fy + (ty2 - fy) * k, tx2 < fx ? -1 : 1, u < 1];
  }
  function drawAnimal(g, name, hx, hy, seed, okAt) {
    const [x, y, dir, moving] = animalPos(name, hx, hy, seed, okAt), im = ART['u_' + name]; if (!im) return;
    const bob = moving ? (Math.floor(performance.now() / 140 + seed) % 2) : 0, w = im.width * 2, h = im.height * 2;
    g.fillStyle = 'rgba(0,0,0,0.18)'; ell(g, x, y, w * 0.32, 3);
    const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.save(); g.translate(Math.round(x), Math.round(y - bob)); if (dir > 0) g.scale(-1, 1); g.drawImage(im, -Math.round(w / 2), -h, w, h); g.restore(); g.imageSmoothingEnabled = pv; // 동물 그림은 왼쪽을 보고 있어서 오른쪽으로 갈 때 뒤집음
  }
  let NATB = {}; // 우리 나라 각성3 효과: mp3 · spd3 · pot3
  let BOSSES = []; // 지도 보스 표시 { k, x, y(칸), until (performance.now ms · 0 = 살아 있음) }
  const setBosses = (b) => { const t = performance.now(); BOSSES = (b || []).map((q) => ({ k: q.k, x: q.x, y: q.y, until: q.left ? t + q.left : 0 })); };
  const BOSS_IC = {};
  const bossIcon = (k) => BOSS_IC[k] || (BOSS_IC[k] = (() => { const c = document.createElement('canvas'); c.width = c.height = 48; if (window.MPMobArt) MPMobArt.icon(c.getContext('2d'), k, 48, 48); return c; })());
  const bossLeft = (B) => { const ms = B.until - performance.now(); if (ms <= 0) return ''; const m = Math.ceil(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`; };
  function bossMark(g, X, Y, r, B, name) { // 동그란 보스 얼굴 · 쓰러짐 = 회색 + 남은 시간
    const dead = B.until && B.until > performance.now();
    g.save(); g.beginPath(); g.arc(X, Y, r + 2, 0, Math.PI * 2); g.fillStyle = '#2b2340'; g.fill();
    g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2); g.fillStyle = dead ? '#5b5670' : '#c22f53'; g.fill(); g.lineWidth = 2; g.strokeStyle = dead ? '#9a94ad' : '#ffd25a'; g.stroke();
    g.clip(); if (dead) g.globalAlpha = 0.45; g.imageSmoothingEnabled = true; g.drawImage(bossIcon(B.k), X - r * 1.1, Y - r * 1.1, r * 2.2, r * 2.2); g.restore();
    const txt = dead ? bossLeft(B) : name ? (MPRules.MOBS[B.k] || {}).name : '';
    if (txt) { g.save(); g.font = `bold ${Math.max(10, Math.round(r * 1.05))}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 3; g.strokeStyle = '#1a1030'; g.strokeText(txt, X, Y + r + 3); g.fillStyle = dead ? '#d8d2e8' : '#ffe08a'; g.fillText(txt, X, Y + r + 3); g.restore(); }
  }
  let WEATHER = 'clear', lastAct = null, FISHPOP = null, MY_TOOLS = {}, MY_CAN = 10, MY_PCOIN = 0, MY_HATS = {}, MY_JOB = null, MY_JS = 0, MY_TITLE = null, MY_TITLES = [], JOBINFO = null, MY_XP = 0, MY_XPLIFE = 0;
  const myLv = () => MPRules.levelOf(MY_XP);
  function paintXp() { const I = MPRules.lvInfo(MY_XP); $('lvTxt').textContent = 'Lv ' + I.lv; $('xpFill').style.width = (I.max ? 100 : (I.cur / Math.max(1, I.need)) * 100).toFixed(1) + '%'; $('xpTxt').textContent = I.max ? 'MAX' : `${I.cur} / ${I.need}`;
    $('xpRow').classList.toggle('canJob', (!MY_JOB && I.lv >= MPRules.JOB_LV[0]) || (!!MY_JOB && MY_JS < 3 && I.lv >= MPRules.JOB_LV[MY_JS])); $('xpRow').title = `레벨 · 직업 (L) · 경험치 ${I.xp} · 오늘 생활 경험치 ${MY_XPLIFE}/${MPRules.NUM.xpLifeCap}`; }
  function levelUpFx(lv) { const el = $('lvUp'); $('lvUpN').textContent = 'Lv ' + lv; el.hidden = true; void el.offsetWidth; el.hidden = false; placeFloat(); clearTimeout(levelUpFx.tm); levelUpFx.tm = setTimeout(() => { el.hidden = true; }, 2400); SND.play('chargeFull'); }
  const jobIcon = (j) => { const k = MPRules.jobKey(j); return k ? MPRules.JOBS[k].icon + ' ' : ''; };
  const tagTitle = (js, title, job) => (title && (js >= 2 || (MPRules.jobKey(job) && title !== MPRules.JOBS[MPRules.jobKey(job)].stage[0])) ? `[${title}] ` : ''); // 이름표 칭호: 각성2부터 (또는 직접 고른 칭호)
  const TOOL_HINT = (k) => `${MPRules.TOOLS[k].name} 필요 ➔ 가방 🔨 만들기 ➔ 손에 들기(F)`;
  function toolSlot(k) { // 그 도구가 도구칸 몇 번에 있나 (1~6) · 가방에만 있으면 0 · 없으면 -1
    const isK = (q) => q && MPRules.TOOL_ITEMS[q.id] && MPRules.TOOL_ITEMS[q.id].tool === k, hi = (MY_INV.h || []).findIndex(isK);
    return hi >= 0 ? hi + 1 : (MY_INV.s || []).some(isK) ? 0 : -1; }
  function toolNeed(k) { // 12/10: 도구가 아예 없으면 안내 안 띄움 · 도구칸에 있으면 'F 들기' · 가방에만 있으면 옮기라고
    const sl = toolSlot(k); if (sl < 0) return null; const isK = (q) => q && MPRules.TOOL_ITEMS[q.id] && MPRules.TOOL_ITEMS[q.id].tool === k, it = sl > 0 ? MY_INV.h[sl - 1] : (MY_INV.s || []).find(isK), nm = (it && MPRules.TOOL_ITEMS[it.id].name) || MPRules.TOOLS[k].name; // 실제 든 도구 이름 (돌 도끼·철 도끼)
    return sl > 0 ? { kind: 'equip', slot: sl, text: `${nm} 들기` } : { kind: 'info', text: `${nm} = 가방에 있어요 · 가방(I)에서 도구칸(1~6)으로 옮겨요` }; }
  // ------------------------------------------------------------ 동맹 계약서 (두 왕이 만나서 서명)
  const CONTRACT = { cid: null, me: null, signed: {}, drawing: false, dirty: false };
  const CONTRACT_ARTICLES = [
    ['제1조 (동맹)', '두 나라는 이 계약서에 두 왕이 서명한 때부터 동맹이 된다. 동맹은 최대 3나라까지다.'],
    ['제2조 (불가침)', '동맹국끼리는 서로 선전포고할 수 없다.'],
    ['제3조 (참전)', '동맹국이 싸우면 왕은 병력을 정해 전선에 직접 보낼 수 있다. 한 전투에 한 번만, 보낸 병력은 뺄 수 없다.'],
    ['제4조 (보상)', '함께 이기면 빼앗은 재료를 낸 병력 비율로 나눈다. 살아남은 참전 병력은 참전한 나라로 돌아간다.'],
    ['제5조 (탈퇴)', '어느 나라든 언제든지 동맹에서 나갈 수 있다. 나가면 다시 서로 공격할 수 있다.'],
  ];
  function openContract(m) {
    Object.assign(CONTRACT, { cid: m.cid, me: m.me, signed: {}, dirty: false });
    $('ctParties').innerHTML = ['a', 'b'].map((k) => `<div class="ctParty"><span>${k === 'a' ? '갑' : '을'}</span><b style="color:${m[k].color}">■ ${esc(m[k].nation)}</b><small>왕 ${esc(m[k].king)}</small></div>`).join('<i>🤝</i>');
    $('ctBody').innerHTML = CONTRACT_ARTICLES.map(([h, t]) => `<p><b>${h}</b> ${t}</p>`).join('');
    for (const k of ['a', 'b']) { const cv = $('ctSig_' + k), g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); cv.classList.toggle('mine', k === m.me); $('ctName_' + k).textContent = `${k === 'a' ? '갑' : '을'} · ${m[k].nation} 왕 ${m[k].king}`; $('ctState_' + k).textContent = k === m.me ? '여기에 서명하세요' : '상대 왕의 서명을 기다리는 중…'; }
    $('ctSeal').hidden = true; $('ctSign').disabled = false; $('contract').hidden = false; SND.play('ok');
  }
  function contractPad() { // 내 서명 칸에 마우스·손가락으로 그리기
    const pos = (cv, e) => { const r = cv.getBoundingClientRect(), p = e.touches ? e.touches[0] : e; return [(p.clientX - r.left) * cv.width / r.width, (p.clientY - r.top) * cv.height / r.height]; };
    for (const k of ['a', 'b']) {
      const cv = $('ctSig_' + k), g = cv.getContext('2d');
      const down = (e) => { if (CONTRACT.me !== k || CONTRACT.signed[k]) return; e.preventDefault(); CONTRACT.drawing = true; const [x, y] = pos(cv, e); g.strokeStyle = '#2b2340'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(x, y); };
      const move = (e) => { if (!CONTRACT.drawing || CONTRACT.me !== k) return; e.preventDefault(); const [x, y] = pos(cv, e); g.lineTo(x, y); g.stroke(); CONTRACT.dirty = true; };
      const up = () => { CONTRACT.drawing = false; };
      cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); addEventListener('pointerup', up);
    }
    $('ctClear').onclick = () => { const k = CONTRACT.me; if (!k || CONTRACT.signed[k]) return; $('ctSig_' + k).getContext('2d').clearRect(0, 0, 260, 90); CONTRACT.dirty = false; };
    $('ctSign').onclick = () => { const k = CONTRACT.me; if (!k || CONTRACT.signed[k]) return; if (!CONTRACT.dirty) { toast('서명 칸에 이름을 써 주세요'); return; } ws.send(JSON.stringify({ t: 'contractSign', cid: CONTRACT.cid, sig: $('ctSig_' + k).toDataURL('image/png') })); $('ctSign').disabled = true; };
    $('ctTear').onclick = () => { if (CONTRACT.cid) ws.send(JSON.stringify({ t: 'contractCancel', cid: CONTRACT.cid })); $('contract').hidden = true; CONTRACT.cid = null; };
  }
  function contractSig(m) {
    if (m.cid !== CONTRACT.cid) return; CONTRACT.signed[m.side] = true;
    const cv = $('ctSig_' + m.side), g = cv.getContext('2d'), im = new Image(); im.onload = () => { g.clearRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height); }; im.src = m.sig;
    $('ctState_' + m.side).textContent = '✒ 서명 완료'; SND.play('place');
  }
  function contractDone(m) { if (m.cid !== CONTRACT.cid) return; $('ctSeal').hidden = false; SND.play('war'); setTimeout(() => { $('contract').hidden = true; CONTRACT.cid = null; }, 2600); }
  function contractEnd(m) { if (m.cid !== CONTRACT.cid) return; $('contract').hidden = true; CONTRACT.cid = null; toast(m.text); }
  // 내가 왕이고, 바로 옆에 다른 나라 왕이 있으면 → 동맹 계약 제안
  function kingNearby() {
    if (!ONLINE || !myView || !myView.me.isKing) return null;
    const allies = new Set((myView.allies || []).map((a) => a.id));
    for (const [id, r] of remotes) if (r.x != null && r.king && r.nid && r.nid !== MY_NID && !allies.has(r.nid) && Math.hypot(r.x - player.x, r.y - player.y) < MPRules.NUM.allyMeetTiles * TILE) return { kind: 'allyMeet', id, text: `🤝 ${natName(r.nid)}의 왕 ${r.name}에게 동맹 계약서 내밀기` };
    return null;
  }
  // ------------------------------------------------------------ 병영: 종족별 병력 (인간·엘프·드워프)
  const RACE_DESC = { human: ['균형 잡힌 기사단', '반짝이는 검으로 적을 베어요.', '검 베기'], elf: ['숲의 궁수대', '멀리서 화살을 쏘아요.', '화살 쏘기'], dwarf: ['산의 도끼 전사', '무거운 도끼로 내려찍어요.', '도끼 내려찍기'] };
  let BARRACK_SEL = null, barrackRaf = 0;
  function openBarracks() {
    if (!myView) return; BARRACK_SEL = (nationsPub[MY_NID] && nationsPub[MY_NID].race) || 'human';
    renderBarracks(); $('barracks').hidden = false; cancelAnimationFrame(barrackRaf); barrackLoop();
  }
  function renderBarracks() {
    const cur = (nationsPub[MY_NID] && nationsPub[MY_NID].race) || 'human', king = myView.me.isKing;
    $('bkArmy').innerHTML = `우리 병력 <b>${myView.me.army.toLocaleString()}</b>명`;
    $('bkCards').innerHTML = Object.entries(RACE_INFO).map(([k, v]) => `<button type="button" class="bkCard${k === BARRACK_SEL ? ' sel' : ''}" data-bk="${k}"><canvas width="96" height="96"></canvas><b>${v.icon} ${v.name}</b><small>${RACE_DESC[k][0]}</small><span class="bkW">무기 · ${v.weapon}</span>${k === cur ? '<i>지금 우리 병력</i>' : ''}</button>`).join('');
    for (const c of $('bkCards').querySelectorAll('[data-bk]')) { const g = c.querySelector('canvas').getContext('2d'); g.imageSmoothingEnabled = false; const ch = RACE_INFO[c.dataset.bk].ch; if (ART.aether) g.drawImage(ART.aether, (ch % 8) * 32, Math.floor(ch / 8) * 32, 32, 32, 8, 8, 80, 80); c.onclick = () => { BARRACK_SEL = c.dataset.bk; renderBarracks(); }; }
    const sel = RACE_INFO[BARRACK_SEL];
    $('bkName').textContent = `${sel.icon} ${sel.name} · ${RACE_DESC[BARRACK_SEL][0]}`;
    $('bkDesc').textContent = `${RACE_DESC[BARRACK_SEL][1]} 영역전 화면에서 우리 병사가 이 모습으로 ${RACE_DESC[BARRACK_SEL][2]}를 해요. (지금은 모습만 달라요 · 능력치는 같아요)`;
    $('bkPick').disabled = !king || BARRACK_SEL === cur; $('bkPick').textContent = BARRACK_SEL === cur ? '✔ 지금 우리 병력' : king ? `${sel.name}(으)로 바꾸기` : '종족은 왕만 바꿀 수 있어요';
  }
  function barrackLoop() { // 미리보기: 고른 종족 병사 5명이 줄 맞춰 제자리 걸음
    if ($('barracks').hidden) return; const cv = $('bkPrev'), g = cv.getContext('2d'), t = performance.now() / 1000; g.imageSmoothingEnabled = false;
    const grd = g.createLinearGradient(0, 0, 0, cv.height); grd.addColorStop(0, '#bfe6ff'); grd.addColorStop(0.62, '#e9f7d8'); grd.addColorStop(0.62, '#8fcf6a'); grd.addColorStop(1, '#6fb052'); g.fillStyle = grd; g.fillRect(0, 0, cv.width, cv.height);
    const ch = RACE_INFO[BARRACK_SEL].ch;
    for (let i = 0; i < 5; i++) { const x = 30 + i * 56 + (i % 2) * 14, y = 150 + (i % 2) * 22, bob = Math.round(Math.sin(t * 6 + i) * 2); g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(x + 32, y + 62, 20, 5, 0, 0, 7); g.fill(); if (ART.aether) g.drawImage(ART.aether, (ch % 8) * 32, Math.floor(ch / 8) * 32, 32, 32, x, y - bob, 64, 64); }
    barrackRaf = requestAnimationFrame(barrackLoop);
  }
  // ------------------------------------------------------------ 내 가방 · 거래 (메이플식)
  let MY_BAG = {};
  let MY_INV = MPRules.newInv(); // 칸 가방 (서버가 보내 줌): s 가방 18칸 · h 도구칸 6칸 · hand 든 칸
  function matIcon(g, k, W2, H2) { // 재료 그림 (2px 도트)
    const s2 = Math.max(2, Math.floor(W2 / 24)), cx0 = Math.floor(W2 / 2), cy0 = Math.floor(H2 / 2), R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(cx0 + x * s2, cy0 + y * s2, w * s2, h * s2); };
    const ui = k === 'm_stone' ? UIIMG.mat_stone : k === 'm_ore' ? UIIMG.mat_ore : k === 'm_wood' ? UIIMG.mat_log : k === 'm_flower' ? UIIMG.mat_flower : null; // 사용자 그림 (돌·철)
    if (ui && ui.complete && ui.naturalWidth) { const kk = Math.max(1, Math.floor(Math.min(W2 * 0.9 / ui.naturalWidth, H2 * 0.9 / ui.naturalHeight))); g.imageSmoothingEnabled = false; g.drawImage(ui, Math.floor((W2 - ui.naturalWidth * kk) / 2), Math.floor((H2 - ui.naturalHeight * kk) / 2), ui.naturalWidth * kk, ui.naturalHeight * kk); return; } // 정수배로만 키움
    if (k === 'm_wood') { R('#2b2340', -8, -4, 16, 9); R('#9a6a35', -7, -3, 14, 7); R('#c98c4a', -7, -3, 14, 2); R('#e8c38a', 5, -3, 2, 7); R('#7a4e24', -4, 1, 6, 1); }
    else if (k === 'm_stone') { R('#2b2340', -7, -5, 14, 11); R('#8f8aa0', -6, -4, 12, 9); R('#b9b4c8', -6, -4, 8, 3); R('#6d6880', 1, 2, 5, 2); }
    else if (k === 'm_ore') { R('#2b2340', -7, -5, 14, 11); R('#6d6880', -6, -4, 12, 9); R('#ffd84d', -4, -2, 3, 3); R('#7fd0ff', 2, 0, 3, 3); R('#ffd84d', 0, -4, 2, 2); }
    else if (k === 'm_fiber') { for (const [x, h] of [[-5, 9], [-2, 12], [1, 10], [4, 8]]) { R('#2b4a2e', x, 6 - h, 2, h); R('#5fbf5a', x, 6 - h, 1, h - 1); } }
    else if (k === 'm_flower') { R('#3f8f3a', -1, 0, 2, 7); R('#2b2340', -5, -7, 10, 9); R('#ff7aa8', -4, -6, 8, 7); R('#ffe066', -1, -3, 2, 2); }
    else if (k === 'm_stick' || k === 'm_thread' || k === 'm_sapling') { const c = BIT_CV[k === 'm_stick' ? 'twig' : k.slice(2)], kk = Math.max(1, Math.floor(Math.min(W2 * 0.8 / c.width, H2 * 0.8 / c.height))); g.drawImage(c, Math.floor((W2 - c.width * kk) / 2), Math.floor((H2 - c.height * kk) / 2), c.width * kk, c.height * kk); }
    else if (k === 'm_hide') { R('#2b2340', -7, -6, 14, 12); R('#b07a48', -6, -5, 12, 10); R('#d9a46c', -6, -5, 12, 2); R('#8a5a30', -3, 0, 6, 3); }
    else if (MPRules.TURRET[k]) tuIcon(g, k, W2, H2); // 던전 터렛
    else if (MPRules.MATS[k] && MPRules.MATS[k].mob && window.MPMobArt) MPMobArt.icon(g, MPRules.MATS[k].mob, W2, H2); // 몬스터 전리품 = 그 몬스터를 작게
    else if (MPRules.POTIONS[k]) { const c = { p_heal: ['#ff5a6e', '#ffb0b8'], p_mana: ['#4a8cff', '#a8ccff'], p_swift: ['#5fe0a0', '#c0ffe0'], p_power: ['#ffa53a', '#ffe0a0'], p_heal2: ['#e8304e', '#ff9aa8'], p_poison: ['#9a4ad8', '#d8b0ff'], p_revive: ['#ffd23f', '#fff4b0'] }[k] || ['#c8a0ff', '#eee']; // 물약 병 (둥근 병 + 코르크)
      R('#2b2340', -2, -9, 4, 2); R('#a87848', -2, -9, 4, 1); R('#2b2340', -3, -7, 6, 3); R('#dfe8f0', -2, -7, 4, 3); R('#2b2340', -6, -4, 12, 11); R('#2b2340', -7, -2, 14, 7); R('#dfe8f0', -5, -3, 10, 9); R('#dfe8f0', -6, -1, 12, 5); R(c[0], -5, 0, 10, 5); R(c[0], -6, 0, 12, 3); R(c[1], -4, 0, 3, 1); R('#ffffff', -4, -2, 2, 2); }
  }
  function persIcon(cv, k) { // 개인 물건 그림: 물고기 · 모자 · 도구
    const g = cv.getContext('2d'), W2 = cv.width, H2 = cv.height; g.clearRect(0, 0, W2, H2); g.imageSmoothingEnabled = false;
    if (k.startsWith('hat:')) { const H = HATS[k.slice(4)]; if (H) { const s2 = Math.min(4, Math.floor((W2 - 6) / H.cv.width), Math.floor((H2 - 6) / H.cv.height)); g.drawImage(H.cv, (W2 - H.cv.width * s2) / 2, (H2 - H.cv.height * s2) / 2, H.cv.width * s2, H.cv.height * s2); } return; }
    if (k.startsWith('tool:')) { const T2 = TOOL[k.slice(5)]; if (T2) { const s2 = Math.max(1, Math.floor((H2 - 6) / T2.cv.height)); g.save(); g.translate(W2 / 2, H2 / 2); g.rotate(T2.diag ? 0 : 0.5); g.drawImage(T2.cv, -T2.cv.width * s2 / 2, -T2.cv.height * s2 / 2, T2.cv.width * s2, T2.cv.height * s2); g.restore(); } return; }
    if (MPRules.MATS[k]) { matIcon(g, k, W2, H2); return; }
    if (MPRules.RECIPE_BY[k]) { g.save(); g.scale(W2 / 64, H2 / 64); craftIcon(g, k); g.restore(); return; }
    const B = BUILD_BY[k]; if (B && B.fish) drawFish(g, W2 / 2, H2 / 2, B.fish, Math.max(2, Math.floor(W2 / 22)));
  }
  const persName = (k) => MPRules.RECIPE_BY[k] ? MPRules.RECIPE_BY[k].name : MPRules.MATS[k] ? MPRules.MATS[k].name : k.startsWith('hat:') ? (HATS[k.slice(4)] || {}).name || k : k.startsWith('tool:') ? (MPRules.TOOLS[k.slice(5)] || {}).name || k : (BUILD_BY[k] || {}).name || k;
  function myTradables() { const out = []; for (const [k, v] of Object.entries(MY_BAG)) if (v > 0) out.push({ k, n: v }); for (const k of Object.keys(MY_HATS)) out.push({ k: 'hat:' + k, n: 1 }); for (const k of Object.keys(MY_TOOLS)) out.push({ k: 'tool:' + k, n: 1 }); return out; }
  // ---------------------------------------------------------- 마법 (마법석 스킬 트리 · 2칸)
  const MANA = { v: 100, at: Date.now(), max: 100, rate: 1.5 }; const manaNow = () => Math.min(MANA.max, MANA.v + (Date.now() - MANA.at) / 1000 * MANA.rate); // 마나: 서버와 같은 계산
  let MY_SKILLS = {}, MY_SLOTS = [null, null]; const SKCD = [0, 0], SKCDLEN = [1, 1], BUFF = { speed: 0, light: 0, swift: 0, power: 0 }, FROZEN = new Map(); // FROZEN: 칸 → 녹는 시각
  window.MP_SKILL = { get: () => ({ skills: MY_SKILLS, slots: MY_SLOTS, bag: MY_BAG }), learn: (k) => netOn && ws.send(JSON.stringify({ t: 'learnSkill', key: k })), equip: (slot, k) => netOn && ws.send(JSON.stringify({ t: 'equipSkill', slot, key: k })) };
  function openSkills() { const f = $('skillFrame'); if (!f.src) f.src = '/skilltree?game=1'; else try { f.contentWindow.MP_REFRESH && f.contentWindow.MP_REFRESH(); } catch (e) { /* 아직 로딩 */ } $('skillBox').hidden = false; }
  function closeSkills() { $('skillBox').hidden = true; try { $('skillFrame').blur(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); window.focus(); } catch (e) { /* 무시 */ } } // 창을 닫으면 키보드가 다시 게임으로
  window.MP_SKILL_CLOSE = () => closeSkills();
  function castSkill(slot) { if (document.body.classList.contains('padEdit')) return; if (!netOn || player.scene !== 'ground' || amDead() || TITLE.on) return; const key = MY_SLOTS[slot]; if (!key) { toast('마법 칸이 비었어요 · 마법(K)에서 배운 마법을 넣어요'); return; } if (performance.now() < SKCD[slot]) return; { const need = MPRules.magicCost(key).mp; if (!MY_ADMIN && manaNow() < need) { toast(`마나가 모자라요 (${need} 필요)`); return; } } ws.send(JSON.stringify({ t: 'cast', slot, face: player.face | 0 })); }
  const skIcoCache = {};
  async function skillIcon(cv, key) { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!key) return; const M = MPRules.MAGIC[key]; await loadPfxW(); if (!PFXW) return; const mod = await fxMod(M.fx); if (!mod) return;
    if (!skIcoCache[key]) { const m = mod.meta || {}, sz = m.size || [64, 64], o = m.origin || [sz[0] / 2, sz[1] / 2], fr = PFXW.core.createFrame(sz[0], sz[1]), f = PFXW.core.createFx(mod, Object.assign({ x: o[0], y: o[1] }, M.pal ? { palette: M.pal } : {})); f.update(Math.min(0.7, (m.duration || 1) * 0.5)); f.draw(fr); const im = new ImageData(sz[0], sz[1]); PFXW.core.composite(fr, im.data, null); const t = document.createElement('canvas'); t.width = sz[0]; t.height = sz[1]; t.getContext('2d').putImageData(im, 0, 0); skIcoCache[key] = t; }
    const t = skIcoCache[key], k = Math.min(cv.width / t.width, cv.height / t.height) * 1.5; g.imageSmoothingEnabled = false; g.drawImage(t, cv.width / 2 - t.width * k / 2, cv.height / 2 - t.height * k / 2, t.width * k, t.height * k); }
  function drawTreeBtn() { const cv = $('skTreeCv'); if (!cv) return; const sp = stoneSprite('fire', 3); if (!sp) { setTimeout(drawTreeBtn, 300); return; } const g = cv.getContext('2d'), k = Math.min(cv.width / sp.width, cv.height / sp.height) * 0.9; g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false; g.drawImage(sp, (cv.width - sp.width * k) / 2, (cv.height - sp.height * k) / 2, sp.width * k, sp.height * k); }
  setTimeout(drawTreeBtn, 0);
  $('skTree').addEventListener('click', (e) => { e.stopPropagation(); if (document.body.classList.contains('padEdit')) return; openSkills(); }); // 패드 위 마법석 → 스킬 트리
  function renderSkillPad() { for (const i of [0, 1]) { const b = $('sk' + i), key = MY_SLOTS[i]; b.classList.toggle('empty', !key); b.title = key ? `${MPRules.MAGIC[key].name} (${i ? 'F' : 'R'})` : `빈 칸 (${i ? 'F' : 'R'}) · 마법(K)에서 넣어요`; skillIcon(b.querySelector('canvas'), key); } }
  const fxMods = {}; async function fxMod(k) { if (!fxMods[k]) fxMods[k] = import('./assets/pixelfx/fx/' + k + '.js').catch(() => null); return fxMods[k]; }
  // 마법 자국: 마법이 닿은 바닥에 5초쯤 남았다가 스르르 사라짐 (불=탄 자국 · 얼음=서리 · 번개=그을린 금 · 자연=꽃·풀 · 물=웅덩이 …)
  const MARKS = [];
  function addMark(M, x, y) { if (M.el === 'root') return; const big = M.tier === 'ult' ? 2.2 : M.tier === 'a' || M.tier === 'b' ? 1.4 : 1; MARKS.push({ el: M.el, x, y, r: 30 * big, t0: performance.now(), seed: Math.floor(Math.random() * 1e4) }); if (MARKS.length > 40) MARKS.shift(); }
  function drawMarks() { const now = performance.now(); for (let q = MARKS.length - 1; q >= 0; q--) { const mk = MARKS[q], age = (now - mk.t0) / 1000; if (age > 5.5) { MARKS.splice(q, 1); continue; }
      const a = age < 0.3 ? age / 0.3 : age > 4 ? Math.max(0, 1 - (age - 4) / 1.5) : 1, R = mk.r, P = 4; ctx.save(); ctx.globalAlpha = a;
      const blob = (col, rr, al = 1, sq = 0.55) => { ctx.fillStyle = col; ctx.globalAlpha = a * al; for (let yy = -rr; yy <= rr; yy += P) for (let xx = -rr; xx <= rr; xx += P) { const d = Math.hypot(xx, yy / sq) / rr + (hash(xx, yy, mk.seed) - 0.5) * 0.35; if (d < 1) ctx.fillRect(Math.round(mk.x + xx), Math.round(mk.y + yy * sq), P, P); } };
      const dots = (col, n, rr, sz = 3, rise = 0) => { ctx.fillStyle = col; for (let k = 0; k < n; k++) { const an = hash(k, 1, mk.seed) * 6.28, d = Math.sqrt(hash(k, 2, mk.seed)) * rr; ctx.globalAlpha = a * (0.5 + 0.5 * Math.sin(now / 200 + k)); ctx.fillRect(Math.round(mk.x + Math.cos(an) * d), Math.round(mk.y + Math.sin(an) * d * 0.55 - rise * age), sz, sz); } };
      const e = mk.el;
      if (e === 'fire') { blob('#2a1a12', R, 0.75); blob('#4a2a18', R * 0.6, 0.6); dots(age < 3 ? '#ff8a2a' : '#7a3a1a', 10, R * 0.8, 3, 2); } // 탄 자국 + 불씨
      else if (e === 'ice') { blob('#cfefff', R, 0.55); blob('#ffffff', R * 0.55, 0.5); dots('#ffffff', 12, R, 2); } // 서리판
      else if (e === 'bolt') { blob('#1e1a24', R * 0.7, 0.6); ctx.strokeStyle = '#ffe36a'; ctx.globalAlpha = a * (age < 1 ? 1 : 0.4); ctx.lineWidth = 2; for (let k = 0; k < 5; k++) { const an = hash(k, 3, mk.seed) * 6.28; ctx.beginPath(); ctx.moveTo(mk.x, mk.y); ctx.lineTo(mk.x + Math.cos(an) * R * 0.5, mk.y + Math.sin(an) * R * 0.25 + 3); ctx.lineTo(mk.x + Math.cos(an + 0.4) * R, mk.y + Math.sin(an + 0.4) * R * 0.5); ctx.stroke(); } } // 그을린 금
      else if (e === 'nature') { blob('#3f8f3a', R, 0.45); dots('#ff9ac8', 6, R * 0.8, 3); dots('#fff1a0', 5, R * 0.8, 3); dots('#8ccf52', 10, R, 2); } // 꽃·풀
      else if (e === 'water') { blob('#3d8bff', R, 0.4); blob('#9ad0ff', R * 0.45, 0.4); ctx.strokeStyle = '#d8ecff'; ctx.globalAlpha = a * 0.6; ctx.beginPath(); ctx.ellipse(mk.x, mk.y, R * (0.3 + (age % 1) * 0.7), R * 0.3 * (0.3 + (age % 1) * 0.7), 0, 0, 7); ctx.stroke(); } // 웅덩이
      else if (e === 'wind') { ctx.strokeStyle = '#e8f6f0'; ctx.lineWidth = 2; for (let k = 0; k < 3; k++) { ctx.globalAlpha = a * 0.5; ctx.beginPath(); ctx.ellipse(mk.x, mk.y, R * (0.4 + k * 0.3), R * 0.18 * (1 + k * 0.6), 0, age * 2 + k, age * 2 + k + 3.6); ctx.stroke(); } dots('#c9b88a', 8, R, 2); } // 바람 소용돌이 + 흙먼지
      else if (e === 'holy') { ctx.strokeStyle = '#fff3b0'; ctx.lineWidth = 2; ctx.globalAlpha = a * 0.7; ctx.beginPath(); ctx.ellipse(mk.x, mk.y, R, R * 0.5, 0, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.ellipse(mk.x, mk.y, R * 0.6, R * 0.3, 0, 0, 7); ctx.stroke(); dots('#fffbe0', 10, R, 2, 4); } // 빛의 고리
      else if (e === 'poison') { blob('#5a2a8a', R, 0.5); dots('#d49aff', 8, R * 0.7, 3, 3); } // 보라 독 웅덩이 + 거품
      else if (e === 'dark') { blob('#0a0612', R, 0.65); dots('#8c78b0', 8, R, 2, 2); } // 검은 자국
      else { ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = a * 0.6; ctx.beginPath(); ctx.ellipse(mk.x, mk.y, R, R * 0.5, 0, 0, 7); ctx.stroke(); dots('#ffffff', 12, R, 2, 3); } // 시공: 별 고리
      ctx.restore(); } }
  // 마법 연출: 위에서 내려다보는 화면용 (magicfx.js) · 쓴 자리에서 나가고 캐릭터를 따라다니지 않음
  function pfxHandle(name, x, y, o) { // magicfx → pixelfx 그림 (모듈은 처음 쓸 때 불러옴)
    const h = { x, y, e: null, dead: false, move(nx, ny) { this.x = nx; this.y = ny; if (this.e) { this.e.x = nx; this.e.y = ny; } }, stop() { this.dead = true; if (this.e && !this.e.stopped) { this.e.f.stop(); this.e.stopped = true; } } };
    const life = o.life; const oo = Object.assign({}, o); delete oo.life;
    (async () => { await loadPfxW(); if (!PFXW) return; const mod = await fxMod(name); if (!mod || h.dead) return; PFXW.fx[name] = mod; h.e = wfx(name, h.x, h.y, oo, { life: life || Infinity }); })();
    return h; }
  const GFX = window.MPMagicFX.create({ scale: 1.5, pfx: pfxHandle, onMark: (key, x, y) => { const M = MPRules.MAGIC[key]; if (M) addMark(M, x, y + 6); } });
  function playCast(m) { // 나·다른 사람 모두
    const M = MPRules.MAGIC[m.key]; if (!M) return;
    const D = FACE_D[m.face | 0] || [0, 1];
    if (M.el === 'root') lightFlash(m.x, m.y - 20, 'rootFlash', '#e6d2ff', 4); // 깨달음: 크게 환해짐
    GFX.cast(m.key, { x: m.x, y: m.y, dir: D });
    { const C = MPRules.MAGIC_COMBAT[m.key] || {}; if (C.shape === 'self' || C.shape === 'zone') addMark(M, m.x + D[0] * (C.at || 0) * 1.5, m.y + 6 + D[1] * (C.at || 0) * 1.2); }
    SND.play(MPRules.MAGIC_COMBAT[m.key] && MPRules.MAGIC_COMBAT[m.key].shake >= 5 ? 'boom' : 'chargeFull');
    if (m.frozen) { const until = Date.now() + (m.sec || 10) * 1000; for (const i of m.frozen) FROZEN.set(i, until); }
    if (m.id === myId) { if (m.speed) BUFF.speed = performance.now() + m.speed * 1000; if (m.light) BUFF.light = performance.now() + m.light * 1000; if (m.heal) { DROWN.t = 0; player._sk = 0; } }
  }
  const frozenAt = (i) => { const t = FROZEN.get(i); if (t == null) return false; if (t < Date.now()) { FROZEN.delete(i); return false; } return true; };
  // ---------------------------------------------------------- 프로필 (책): 주머니 · 마법 · 꾸미기 · 통계
  const PF = { tab: 'bag', raf: 0, stats: {} };
  const STAT_NAME = [['fish', '낚시'], ['plant', '씨앗 심기'], ['harvest', '수확'], ['chop', '나무 베기'], ['gather', '풀·꽃 채집'], ['craft', '마법석 만들기'], ['magic', '마법 쓰기'], ['chat', '채팅'], ['deaths', '쓰러짐'], ['puzzles', '퍼즐'], ['steals', '훔치기']];
  function pfRadar() { // 오각형 스탯: 속도·체력·방어·마력·행운 (0~10)
    const st = MPRules.statsOf(MY_SKILLS), R = 78, N = MPRules.STATS.length, pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / N; return [Math.cos(a) * r, Math.sin(a) * r]; };
    const poly = (r) => MPRules.STATS.map((_, i) => pt(i, typeof r === 'function' ? r(i) : r).map((v) => v.toFixed(1)).join(',')).join(' ');
    let h = '<defs><radialGradient id="pfRg"><stop offset="0" stop-color="#e0a040" stop-opacity=".25"/><stop offset="1" stop-color="#c9772a" stop-opacity=".55"/></radialGradient></defs>';
    for (const f of [1, .75, .5, .25]) h += `<polygon points="${poly(R * f)}" fill="${f === 1 ? 'rgba(255,248,230,.45)' : 'none'}" stroke="rgba(122,74,28,${f === 1 ? .6 : .22})" stroke-width="1"/>`;
    MPRules.STATS.forEach((_, i) => { const [x, y] = pt(i, R); h += `<line x1="0" y1="0" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(122,74,28,.18)"/>`; });
    h += `<polygon points="${poly((i) => R * st[MPRules.STATS[i][0]] / 10)}" fill="url(#pfRg)" stroke="#a0561e" stroke-width="1.6" stroke-linejoin="round"/>`;
    MPRules.STATS.forEach(([k, nm], i) => { const [x, y] = pt(i, R * st[k] / 10); h += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.6" fill="#7a3e14"/>`; const [lx, ly] = pt(i, R + 18), anc = Math.abs(lx) < 8 ? 'middle' : lx > 0 ? 'start' : 'end';
      h += `<text x="${lx.toFixed(1)}" y="${(ly + (ly < -40 ? -4 : 4)).toFixed(1)}" text-anchor="${anc}">${nm} <tspan class="v">${st[k] % 1 ? st[k].toFixed(1) : st[k]}</tspan></text>`; });
    $('pfRadar').innerHTML = h; }
  const pickChars = () => CHARS.names.map((n, j) => [j, n]); // 캐릭터 전부 (88명)
  function openProfile(tab) { // 양피지 프로필: 주머니 · 꾸미기 · 통계 (마법은 패드 위 마법석 버튼 · K)
    PF.tab = tab === 'magic' ? 'bag' : (tab || PF.tab); $('profile').hidden = false; if (PF.tab === 'stats' && netOn) ws.send(JSON.stringify({ t: 'stats' })); renderProfile(); if (!PF.raf) PF.raf = requestAnimationFrame(pfLoop); }
  function closeProfile() { $('profile').hidden = true; cancelAnimationFrame(PF.raf); PF.raf = 0; }
  function pfLoop(now) { if ($('profile').hidden) { PF.raf = 0; return; } const cv = $('pfChar'), g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false;
    const look = player.look, c = (look.char | 0) - USER.chars.length, t = now / 1000;
    g.fillStyle = 'rgba(74,44,22,.22)'; g.beginPath(); g.ellipse(72, 132, 36, 8, 0, 0, 7); g.fill(); // 발밑 그림자
    if (c >= 0 && CHARS.names[c]) { const sheet = charSheet(c, look.hue | 0, look.sk | 0), ph = Math.floor(t / 2.4) % 4, dir = [0, 0, 3, 2][ph] /* 앞 → 앞 → 옆 → 옆 */, row = Math.floor(t * 6) % 4;
      g.drawImage(sheet, dir * 16, row * 16, 16, 16, 8, 4, 128, 128); if (look.hat) drawHat(g, 72, 4 + 8 * 3, look.hat, 8, dir === 2); }
    else { g.save(); g.translate(72, 128); g.scale(3, 3); drawSprite(g, 0, 0, Object.assign({}, look, { me: false }), t, true, 0, false); g.restore(); }
    PF.raf = requestAnimationFrame(pfLoop); }
  // ---- 레벨 · 직업 창 (L · 경험치 줄 누르기) ----
  const netSend = (o) => { if (netOn && ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
  function openJob() { if (!ONLINE) { toast('직업은 온라인에서만'); return; } $('jobBox').hidden = false; JOBINFO = null; renderJob(); netSend({ t: 'jobInfo' }); SND.play('open'); }
  function closeJob() { $('jobBox').hidden = true; }
  function jobCondHtml(C, lvOk, need) {
    let h = `<ul class="jbCond"><li class="${lvOk ? 'ok' : 'no'}">Lv${need}</li>`;
    if (!C) return h + '<li class="wait">조건 불러오는 중…</li></ul>';
    C.alts.forEach((a, i) => { if (i) h += '<li class="jbOr">또는</li>'; for (const x of a.items) h += x.ready ? `<li class="${x.ok ? 'ok' : 'no'}">${esc(x.t)} <small>${x.have}${x.pct ? '%' : ''} / ${x.n}${x.pct ? '%' : ''}</small></li>` : `<li class="wait">${esc(x.t)} <small>준비 중</small></li>`; });
    if (C.pending) h += '<li class="jbNote">🔜 = 아직 없는 시스템 → 지금은 Lv만 보고 통과</li>'; else if (C.alts.some((a) => a.items.some((x) => !x.ready))) h += '<li class="jbNote">🔜 = 준비 중이라 빼고 봐요</li>';
    return h + '</ul>';
  }
  function renderJob() {
    const I = MPRules.lvInfo(MY_XP), lv = I.lv, J = MY_JOB && MPRules.JOBS[MY_JOB], st = MY_JS, L0 = MPRules.JOB_LV[0];
    let h = `<div class="jbBig"><canvas id="jobBigCv" width="72" height="72"></canvas><div><b>${J ? esc(MPRules.jobLabel(MY_JOB, st)) : '직업 없음'}</b><small>${J ? `${esc(J.stage[st - 1])}${MY_TITLE && MY_TITLE !== J.stage[st - 1] ? ` · 칭호 「${esc(MY_TITLE)}」` : ''}` : lv < L0 ? `Lv${L0}이 되면 직업을 골라요` : '직업 목록에서 골라요'}</small></div></div>`;
    h += `<div class="jbLv"><span>Lv ${lv}</span><div class="jbBar"><i style="width:${I.max ? 100 : ((I.cur / Math.max(1, I.need)) * 100).toFixed(1)}%"></i></div><span>${I.max ? 'MAX' : `${I.cur} / ${I.need}`}</span></div>`;
    h += `<div class="jbSteps">${[0, 1, 2].map((i) => `<div class="jbStep${st > i ? ' done' : ''}${st === i + 1 ? ' on' : ''}">각성${i + 1}<small>Lv${MPRules.JOB_LV[i]} · ${['견습 · 바꾸기 OK', '평생 직업', '칭호 고르기'][i]}</small></div>`).join('')}</div>`;
    if (J) {
      h += `<h3>지금 효과</h3><p class="setNote">✅ ${esc(J.now[st - 1])}<br>🛠 ${esc(MPRules.TOOL_ITEMS[J.tool].name)} = 무기 (들고 R) · 내구도 무한${J.later ? `<br>🔜 나중에: ${esc(J.later)}` : ''}</p>`;
      if (st < 3) { const nx = st + 1, need = MPRules.JOB_LV[nx - 1], C = JOBINFO && JOBINFO.job === MY_JOB ? JOBINFO['c' + nx] : null, ok = lv >= need && C && C.ok;
        h += `<h3>각성${nx} → ${esc(J.stage[nx - 1])}</h3>${jobCondHtml(C, lv >= need, need)}<div class="setBtns"><button type="button" id="jobUpBtn" ${ok ? '' : 'disabled'}>✨ 각성${nx} 하기</button></div>`; }
      if (MY_TITLES.length > 1) h += `<h3>칭호 <small>이름표에 보여요</small></h3><div class="jbTitles">${MY_TITLES.map((t) => `<button type="button" data-jtitle="${esc(t)}" aria-pressed="${t === MY_TITLE}">${esc(t)}</button>`).join('')}</div>`;
    }
    const FL = Object.entries((JOBINFO && JOBINFO.first) || {}); if (FL.length) h += `<h3>🏆 서버 최초 각성3</h3><p class="setNote">${FL.map(([k, n]) => `${MPRules.JOBS[k].icon} 「${esc(MPRules.jobFirstTitle(k))}」 ${esc(n)}`).join('<br>')}</p>`;
    $('jobMe').innerHTML = h;
    $('jobGrid').innerHTML = Object.entries(MPRules.JOBS).map(([k, Jb]) => { const mine = k === MY_JOB, T = MPRules.TOOL_ITEMS[Jb.tool];
      const btn = mine ? '<button type="button" disabled>✔ 지금 직업</button>' : lv < L0 ? `<button type="button" disabled>Lv${L0}부터</button>` : st >= 2 ? '<button type="button" disabled>각성2부터는 못 바꿈</button>' : `<button type="button" data-jpick="${k}">${MY_JOB ? '이걸로 바꾸기' : '고르기'}</button>`;
      return `<div class="jbCard${mine ? ' mine' : ''}"><canvas data-jcv="${Jb.tool}" width="48" height="48"></canvas><b>${Jb.icon} ${esc(Jb.name)}</b><span class="jbPath">${Jb.stage.map(esc).join(' → ')}</span><p>🛠 ${esc(T.name)} · R ${esc(T.wName || MPRules.WEAPONS[T.w].name)}</p><p>✅ ${esc(Jb.now[0])}</p>${Jb.later ? `<p class="later">🔜 ${esc(Jb.later)}</p>` : ''}${btn}</div>`; }).join('');
    for (const c of document.querySelectorAll('#jobGrid [data-jcv]')) slotIcon(c, c.dataset.jcv);
    { const c = $('jobBigCv'); if (J) slotIcon(c, J.tool); else { const g = c.getContext('2d'); g.clearRect(0, 0, 72, 72); g.font = '40px sans-serif'; g.textAlign = 'center'; g.fillText('❔', 36, 50); } }
  }
  $('jobClose').onclick = closeJob; $('xpRow').onclick = () => { if ($('jobBox').hidden) { if (!modalOpen()) openJob(); } else closeJob(); };
  $('jobBox').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.jpick) { const J = MPRules.JOBS[b.dataset.jpick]; if (MY_JOB && !confirm(`${J.stage[0]}(으)로 바꿀까요?\n지금 직업 도구는 없어지고 ${MPRules.TOOL_ITEMS[J.tool].name}을(를) 받아요.`)) return; netSend({ t: 'jobPick', job: b.dataset.jpick }); }
    else if (b.id === 'jobUpBtn') { const nx = MY_JS + 1, J = MPRules.JOBS[MY_JOB]; if (!confirm(nx === 2 ? `각성2 → ${J.stage[1]}\n이제 평생 ${J.name}이에요. 할까요?` : `각성3 → ${J.stage[2]}! 할까요?`)) return; netSend({ t: 'jobUp' }); }
    else if (b.dataset.jtitle) netSend({ t: 'jobTitle', title: b.dataset.jtitle });
  });
  function renderProfile() {
    for (const b of document.querySelectorAll('#pfTabs [data-pf]')) b.setAttribute('aria-pressed', String(b.dataset.pf === PF.tab));
    const me = myView && myView.me; $('pfName').textContent = player.name; $('pfSub').textContent = `${me ? me.name + (me.isKing ? ' · 👑 왕' : ' · 국민') : '유랑민'}${MY_JOB && MPRules.JOBS[MY_JOB] ? ' · ' + jobIcon(MY_JOB) + MPRules.jobLabel(MY_JOB, MY_JS) : ''}`;
    $('pfLine').innerHTML = `<span>내 코인 ${money(MY_PCOIN)}</span><span>배운 마법<b>${Object.keys(MY_SKILLS).filter((k) => MY_SKILLS[k] > 0).length}</b></span>`; pfRadar();
    const body = $('pfBody'); let h = '';
    if (PF.tab === 'bag') { const list = myTradables().filter((q) => !q.k.startsWith('hat:')); const tools = Object.keys(MY_TOOLS).filter((k) => MY_TOOLS[k]);
      h += `<div class="pfSec">주머니 <small>${list.length}칸</small></div><div class="pfGrid">${list.map((q) => `<div class="pfSlot" title="${esc(persName(q.k))}"><canvas data-pk="${q.k}" width="56" height="56"></canvas>${q.n > 1 ? `<i>${q.n}</i>` : ''}</div>`).join('')}${Array.from({ length: Math.max(0, 15 - list.length) }, () => '<div class="pfSlot empty"></div>').join('')}</div>`;
      h += `<div class="pfSec">도구</div>` + (tools.length ? `<div class="pfGrid">${tools.map((k) => `<div class="pfSlot" title="${esc(MPRules.TOOLS[k].name)}"><canvas data-pk="tool:${k}" width="56" height="56"></canvas></div>`).join('')}</div>` : '<p class="pfMsg">아직 도구가 없어요 · 작업대에서 만들어요</p>'); }
    else if (PF.tab === 'look') { const cur = player.look.char | 0;
      h += `<div class="pfSec">캐릭터 <small>${CHARS.names.length}명</small></div><div class="pfGrid faces">${pickChars().map(([j, nm]) => `<button class="pfSlot face" type="button" data-ch="${j + USER.chars.length}" aria-pressed="${cur === j + USER.chars.length}" title="${nm}" aria-label="${nm}"><canvas data-face="${j}" width="38" height="38"></canvas></button>`).join('')}</div>`;
      h += `<div class="pfSec">옷 색</div><div class="pfSw">${HUES.map((deg, i) => `<button type="button" data-hue="${i}" aria-label="옷 색 ${i + 1}" aria-pressed="${(player.look.hue | 0) === i}" style="background:hsl(${(200 + deg) % 360},55%,55%)"></button>`).join('')}</div>`;
      h += `<div class="pfSec">피부색</div><div class="pfSw">${SKINS_PAL.map((c, i) => `<button type="button" data-skn="${i}" title="${SKIN_NAME[i]}" aria-label="${SKIN_NAME[i]}" aria-pressed="${(player.look.sk | 0) === i}" style="background:${c || 'conic-gradient(#ffe2c8, #e9a879, #7a4a2c, #ffe2c8)'}"></button>`).join('')}</div>`;
      const hats = Object.keys(MY_HATS); h += `<div class="pfSec">모자</div>` + (hats.length ? `<div class="pfGrid">${hats.map((k) => `<button class="pfSlot" type="button" data-hat="${k}" title="${esc(HATS[k].name)}" aria-pressed="${player.look.hat === k}"><canvas data-pk="hat:${k}" width="56" height="56"></canvas></button>`).join('')} <button class="pfSlot x" type="button" data-hat="" title="모자 벗기" aria-pressed="${!player.look.hat}">✕</button></div>` : '<p class="pfMsg">하늘 꾸미기 상점에서 모자를 살 수 있어요</p>');
      h += `<div class="pfSec">이름</div><div class="pfName2">` + (window.MP_ONLINE ? `<b style="font-size:18px">${esc(player.name)}</b><button class="pfBtn" id="pfRename" type="button" ${renamesLeft <= 0 ? 'disabled' : ''}>이름 바꾸기 (남은 ${renamesLeft}번)</button>` : `<input id="pfNick" maxlength="10" value="${esc(player.name)}" aria-label="이름">`) + `</div>`; }
    else { h += `<div class="pfSec">지금까지 한 일</div>` + STAT_NAME.map(([k, l]) => `<div class="pfRow"><span>${l}</span><b>${(PF.stats[k] | 0).toLocaleString()}번</b></div>`).join(''); }
    body.innerHTML = h;
    const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
    for (const c of body.querySelectorAll('[data-pk]')) persIcon(c, c.dataset.pk);
    for (const c of body.querySelectorAll('[data-sk]')) skillIcon(c, c.dataset.sk || null);
    for (const c of body.querySelectorAll('[data-face]')) { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(cleanFace(+c.dataset.face), 0, 0, 40, 40, -1, -1, 40, 40); }
    const relook = () => { saveLook(); const sc = body.scrollTop; renderProfile(); $('pfBody').scrollTop = sc; };
    for (const b of body.querySelectorAll('[data-ch]')) b.onclick = () => { player.look.char = +b.dataset.ch; relook(); };
    for (const b of body.querySelectorAll('[data-hue]')) b.onclick = () => { player.look.hue = +b.dataset.hue; relook(); };
    for (const b of body.querySelectorAll('[data-skn]')) b.onclick = () => { player.look.sk = +b.dataset.skn; relook(); };
    on('pfRename', () => { if (renamesLeft <= 0) { toast('이름은 더 바꿀 수 없어요'); return; } closeProfile(); startOpening('rename'); });
    const nk = $('pfNick'); if (nk) nk.oninput = () => { player.name = nk.value.trim() || '나'; tagW.delete(player.name); saveLook(); $('pfName').textContent = player.name; };
 on('pfCloset', () => { closeProfile(); $('btnCloset').click(); }); 
    for (const b of body.querySelectorAll('[data-hat]')) b.onclick = () => { player.look.hat = b.dataset.hat; relook(); };
  }
  const CRAFT = { tab: 'build', cells: null, brush: null, ghost: null, after: null };
  function craftMagicList() { // 마법석 탭: 문제를 풀어 만드는 목록 (조합 칸 없음)
    const have = (k) => (k === 'fish' ? Object.entries(MY_BAG).filter(([q]) => q.startsWith('fi_')).reduce((a, [, v]) => a + v, 0) : MY_BAG[k] | 0), mname = (k) => (k === 'fish' ? '물고기' : (MPRules.MATS[k] || MPRules.RECIPE_BY[k] || { name: k }).name);
    $('craftBody').innerHTML = MPRules.RECIPES.filter((r) => r.cat === CRAFT.tab && !r.nocraft && (!r.hidden || MPRules.hiddenOpen(MY_SKILLS, r.el))).map((r) => { const owned = r.tool && MY_TOOLS[r.tool], ok = !owned && Object.entries(r.mats).every(([k, v]) => have(k) >= v);
      const need = Object.entries(r.mats).map(([k, v]) => `<span class="${have(k) >= v ? 'okm' : 'nom'}">${mname(k)} ${have(k)}/${v}</span>`).join(' ') + (r.quiz ? ` <span class="okm">+ ${r.quiz === 'hard' ? '어려운 ' : ''}수학 문제</span>` : '');
      return `<div class="hvCard"><canvas data-cr="${r.id}" width="64" height="64"></canvas><div class="hvInfo"><b>${r.name}${r.give > 1 ? ` ×${r.give}` : ''}</b><small>${r.desc || '내 가방에 들어가요 (놓기는 나중에)'}</small><i>${need}</i>${!r.tool && have(r.id) ? `<i>가진 것 ${have(r.id)}개</i>` : ''}</div><div class="hvBuy"><div><button type="button" data-craft="${r.id}" ${ok ? '' : 'disabled'}>${owned ? '✔ 있음' : '만들기'}</button></div></div></div>`; }).join('');
    for (const c of $('craftBody').querySelectorAll('[data-cr]')) { const r = MPRules.RECIPE_BY[c.dataset.cr], g = c.getContext('2d'); g.imageSmoothingEnabled = false; const T2 = r.tool && TOOL[r.tool];
      if (T2) { const k = Math.max(1, Math.min(56 / T2.cv.width, 56 / T2.cv.height) | 0); g.save(); g.translate(32, 32); g.rotate(T2.diag ? 0 : 0.5); g.drawImage(T2.cv, -T2.cv.width * k / 2, -T2.cv.height * k / 2, T2.cv.width * k, T2.cv.height * k); g.restore(); } else craftIcon(g, r.id); }
    for (const b of $('craftBody').querySelectorAll('[data-craft]')) b.onclick = () => { const r = MPRules.RECIPE_BY[b.dataset.craft]; if (!netOn) return; if (r.quiz) { $('craftBox').hidden = true; showQuiz(`✨ ${r.name} 만들기 · 맞히면 만들어져요`, r.quiz === 'hard' ? 5000 : 8000, (gr) => { if (gr !== 'miss') ws.send(JSON.stringify({ t: 'craft', id: r.id, n: 1, quiz: 'ok' })); else toast('문제를 틀려서 못 만들었어요 · 재료는 그대로예요'); setTimeout(openCraft, 900); }); return; } ws.send(JSON.stringify({ t: 'craft', id: b.dataset.craft, n: 1 })); };
  }
  // 제작대: 마크처럼 3×3 칸에 재료를 놓으면 조합법에 맞는 물건이 나옴
  const CRAFT_TABS = [['build', '건축 자재'], ['tool', '도구'], ['deco', '빛·가구'], ['magic', '마법석']];
  const recOfTab = (t) => MPRules.RECIPES.filter((r) => (t === 'deco' ? r.cat === 'light' || r.cat === 'furniture' : r.cat === t) && r.grid);
  const cfPlaced = (k) => CRAFT.cells.filter((c) => c === k).length, cfFree = (k) => (MY_BAG[k] | 0) - cfPlaced(k);
  const cfOwned = () => false; // 도구도 이제 가방 물건 (여러 개 가질 수 있음)
  const cfTimes = (r) => Math.min(r.tool ? 1 : 20, ...Object.entries(r.mats).map(([k, v]) => Math.floor((MY_BAG[k] | 0) / v)));
  function recIcon(cv, r) { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false; if (!r) return;
    if (r.cat === 'build') { itemIcon(cv, r.item); return; }
    if (MPRules.TOOL_ITEMS[r.id]) { slotIcon(cv, r.id); return; } if (r.out) { persIcon(cv, r.out); return; }
    const T2 = r.tool && TOOL[r.tool]; if (T2) { const k = Math.max(1, Math.min((cv.width - 8) / T2.cv.width, (cv.height - 8) / T2.cv.height) | 0); g.save(); g.translate(cv.width / 2, cv.height / 2); g.rotate(T2.diag ? 0 : 0.5); g.drawImage(T2.cv, -T2.cv.width * k / 2, -T2.cv.height * k / 2, T2.cv.width * k, T2.cv.height * k); g.restore(); return; }
    g.save(); g.scale(cv.width / 64, cv.height / 64); craftIcon(g, r.id); g.restore(); }
  function cfFill(r, force) { CRAFT.cells = Array(9).fill(null); CRAFT.ghost = r; if (!r) return; // 조합법을 누르면: 재료가 있으면 칸에 놓고, 없으면 흐린 모양만
    const need = {}; r.grid.forEach((row, y) => [...row].forEach((c, x) => { const k = MPRules.GRID_KEY[c]; if (k) need[k] = (need[k] || 0) + 1; }));
    if (!force && Object.entries(need).some(([k, v]) => (MY_BAG[k] | 0) < v)) return;
    r.grid.forEach((row, y) => [...row].forEach((c, x) => { const k = MPRules.GRID_KEY[c]; if (k) CRAFT.cells[y * 3 + x] = k; })); }
  function openCraft() {
    if (!CRAFT.cells) CRAFT.cells = Array(9).fill(null);
    $('craftTabs').innerHTML = CRAFT_TABS.map(([k, l]) => `<button type="button" data-ctab="${k}" aria-pressed="${k === CRAFT.tab}">${l}</button>`).join('');
    for (const b of $('craftTabs').querySelectorAll('[data-ctab]')) b.onclick = () => { if (CRAFT.tab !== b.dataset.ctab) { CRAFT.tab = b.dataset.ctab; cfFill(null); } openCraft(); };
    const magic = CRAFT.tab === 'magic'; $('cfGridView').hidden = magic; $('craftBody').hidden = !magic;
    if (magic) { craftMagicList(); $('craftBox').hidden = false; return; }
    for (const k of Object.keys(MPRules.MATS)) if (cfFree(k) < 0) { CRAFT.cells = Array(9).fill(null); break; } // 재료가 줄었으면 칸 비우기
    // 조합법 목록
    const recs = recOfTab(CRAFT.tab), mname = (k) => MPRules.MATS[k].name;
    $('cfList').innerHTML = recs.map((r) => { const ok = cfTimes(r) > 0 && !cfOwned(r); return `<button type="button" class="cfRec${ok ? '' : ' no'}" data-rec="${r.id}" aria-pressed="${CRAFT.ghost === r}"><canvas width="40" height="40"></canvas><span>${r.name}${r.give > 1 ? ` ×${r.give}` : ''}<br><small>${cfOwned(r) ? '이미 있어요' : Object.entries(r.mats).map(([k, v]) => `${mname(k)} ${v}`).join(' · ')}</small></span><small>${ok ? '✓' : ''}</small></button>`; }).join('');
    for (const b of $('cfList').querySelectorAll('[data-rec]')) { recIcon(b.querySelector('canvas'), MPRules.RECIPE_BY[b.dataset.rec]); b.onclick = () => { cfFill(MPRules.RECIPE_BY[b.dataset.rec]); openCraft(); }; }
    // 3×3 칸
    const ghostAt = (i) => { const r = CRAFT.ghost; if (!r) return null; const x = i % 3, y = (i / 3) | 0, row = r.grid[y]; return row && MPRules.GRID_KEY[row[x]] || null; };
    $('cfGrid').innerHTML = CRAFT.cells.map((c, i) => `<button type="button" class="cfCell${!c && ghostAt(i) ? ' ghost' : ''}" data-cell="${i}" aria-label="칸 ${i + 1}${c ? ' · ' + mname(c) : ''}"><canvas width="48" height="48"></canvas></button>`).join('');
    for (const b of $('cfGrid').querySelectorAll('[data-cell]')) { const i = +b.dataset.cell, k = CRAFT.cells[i] || ghostAt(i); if (k) persIcon(b.querySelector('canvas'), k);
      b.onclick = () => { if (CRAFT.cells[i]) CRAFT.cells[i] = null; else { const k2 = CRAFT.brush && cfFree(CRAFT.brush) > 0 ? CRAFT.brush : (ghostAt(i) && cfFree(ghostAt(i)) > 0 ? ghostAt(i) : null); if (!k2) { toast(CRAFT.brush ? `${mname(CRAFT.brush)}이(가) 더 없어요` : '아래 내 재료를 먼저 골라요'); return; } CRAFT.cells[i] = k2; } openCraft(); };
      b.oncontextmenu = (e) => { e.preventDefault(); CRAFT.cells[i] = null; openCraft(); }; }
    // 결과
    const r = MPRules.matchGrid(CRAFT.cells), can = r && !cfOwned(r) && !(r.cat === 'build' && !MY_NID), out = $('cfOut');
    out.classList.toggle('ok', !!can); recIcon(out.querySelector('canvas'), r); out.querySelector('i').textContent = r && r.give > 1 ? r.give : '';
    $('cfName').textContent = r ? `${r.name}${r.give > 1 ? ` ×${r.give}` : ''} → ${r.cat === 'build' ? '우리 저장소' : '내 가방'}${cfOwned(r) ? ' (이미 있어요)' : ''}` : (CRAFT.cells.some(Boolean) ? '맞는 조합법이 없어요' : '재료를 칸에 놓아 보세요');
    $('cfMake').disabled = !can; $('cfMax').disabled = !can || cfTimes(r) < 2; $('cfMax').textContent = can && cfTimes(r) > 1 ? `최대로 (${cfTimes(r)}번)` : '최대로';
    // 내 재료
    $('craftMats').innerHTML = Object.keys(MPRules.MATS).filter((k) => !MPRules.MATS[k].turret).map((k) => `<button type="button" class="cfMat${cfFree(k) <= 0 ? ' zero' : ''}" data-mat="${k}" aria-pressed="${CRAFT.brush === k}" title="${mname(k)}"><canvas width="48" height="48"></canvas><i>${Math.max(0, cfFree(k))}</i></button>`).join('');
    for (const b of $('craftMats').querySelectorAll('[data-mat]')) { persIcon(b.querySelector('canvas'), b.dataset.mat); b.onclick = () => { CRAFT.brush = CRAFT.brush === b.dataset.mat ? null : b.dataset.mat; openCraft(); }; }
    $('cfNote').textContent = CRAFT.tab === 'build' ? (MY_NID ? '제작소 안 제작대 ➔ 건축 자재 ➔ 나라 상자 ➔ G로 놓기' : '건축 자재는 나라가 있어야 만들 수 있어요') : CRAFT.tab === 'tool' ? '도구 · 나뭇가지 · 풀실 = 어디서나 (가방 ➔ 🔨) · 내구도 돌 20 · 철 40' : '빛·가구는 작업대에서 만들어요 · 내 가방으로 들어가요';
    $('craftBox').hidden = false;
  }
  function cfMake(times) { const r = MPRules.matchGrid(CRAFT.cells); if (!r || !netOn) return; CRAFT.after = r; ws.send(JSON.stringify({ t: 'craft', id: r.id, n: times })); SND.play('coin'); }
  $('cfMake').addEventListener('click', () => cfMake(1)); $('cfMax').addEventListener('click', () => { const r = MPRules.matchGrid(CRAFT.cells); if (r) cfMake(cfTimes(r)); });
  $('cfOut').addEventListener('click', () => { if (!$('cfMake').disabled) cfMake(1); });
  $('cfClear').addEventListener('click', () => { cfFill(null); openCraft(); });
  // 마법석 그림: 사용자 보석 그림(assets/ui/stone_1~3: Ⅰ 원석 · Ⅱ 결정 · Ⅲ 보석)을 속성 색으로 칠함
  const UIIMG = {}; for (const n of ['stone_1', 'stone_2', 'stone_3', 'mat_stone', 'mat_ore']) { const im = new Image(); im.src = 'assets/ui/' + n + '.png'; UIIMG[n] = im; }
  for (const [n, f] of [['mat_log', 'flora/log'], ['mat_flower', 'flora/marigold']]) { const im = new Image(); im.src = 'assets/' + f + '.png'; UIIMG[n] = im; }
  const stoneCache = {};
  function stoneSprite(el, n) { const key = el + n; if (stoneCache[key]) return stoneCache[key]; const im = UIIMG['stone_' + Math.max(1, n)]; if (!im || !im.complete || !im.naturalWidth) return null;
    const E = MPRules.magicEl(el), hex = el === 'dark' ? '#5a3f86' : E.hex, c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data; let R0 = parseInt(hex.slice(1, 3), 16), G0 = parseInt(hex.slice(3, 5), 16), B0 = parseInt(hex.slice(5, 7), 16); { const Lm = R0 * 0.3 + G0 * 0.59 + B0 * 0.11, ds = 0.32; R0 = R0 + (Lm - R0) * ds; G0 = G0 + (Lm - G0) * ds; B0 = B0 + (Lm - B0) * ds; } /* 채도 조금 낮춤 */
    for (let i = 0; i < px.length; i += 4) { if (!px[i + 3]) continue; const L = px[i] / 255; // 어두운 곳 → 속성 색의 그림자, 밝은 곳 → 흰빛
      const t = L < 0.78 ? L / 0.78 : 1, w = L < 0.78 ? 0 : (L - 0.78) / 0.22 * 0.6, dk = 0.22 + 0.9 * t;
      px[i] = Math.round((R0 * dk) * (1 - w) + 255 * w * 0.92 + R0 * w * 0.08); px[i + 1] = Math.round((G0 * dk) * (1 - w) + 255 * w * 0.92 + G0 * w * 0.08); px[i + 2] = Math.round((B0 * dk) * (1 - w) + 255 * w * 0.92 + B0 * w * 0.08);
      if (L < 0.12) { px[i] = px[i] * 0.4 + 6; px[i + 1] = px[i + 1] * 0.4 + 6; px[i + 2] = px[i + 2] * 0.4 + 10; } }
    g.putImageData(d, 0, 0); return (stoneCache[key] = c); }
  function craftIcon(g, id) { // 만든 물건 임시 그림 (도트, 그림 받으면 교체)
    const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(32 + x * 3, 32 + y * 3, w * 3, h * 3); }, O = '#2b2340';
    if (id === 'f_torch') { R(O, -1, -2, 3, 10); R('#8a5a2b', 0, -1, 1, 8); R('#ff8a2a', -2, -7, 5, 5); R('#ffd35a', -1, -6, 3, 3); }
    else if (id === 'f_campfire') { R('#7a4e24', -6, 3, 12, 3); R('#ff8a2a', -3, -4, 6, 7); R('#ffd35a', -1, -2, 2, 4); R('#8f8aa0', -7, 5, 3, 2); R('#8f8aa0', 4, 5, 3, 2); }
    else if (id === 'f_lamp') { R(O, -1, -6, 2, 14); R('#ffe9a0', -3, -9, 6, 4); R('#6d6880', -4, -10, 8, 1); }
    else if (id === 'f_chair') { R(O, -4, -8, 9, 16); R('#c98c4a', -3, -7, 7, 6); R('#9a6a35', -3, 0, 7, 2); R('#9a6a35', -3, 2, 1, 5); R('#9a6a35', 3, 2, 1, 5); }
    else if (id === 'f_table') { R(O, -8, -4, 16, 4); R('#c98c4a', -7, -3, 14, 2); R('#9a6a35', -6, 0, 2, 6); R('#9a6a35', 4, 0, 2, 6); }
    else if (id === 'f_chest') { R(O, -7, -5, 14, 11); R('#9a6a35', -6, -4, 12, 9); R('#c98c4a', -6, -4, 12, 3); R('#ffd84d', -1, -1, 2, 2); }
    else if (id === 'f_fence') { for (const x of [-6, -1, 4]) R('#c98c4a', x, -6, 2, 12); R('#9a6a35', -7, -3, 14, 2); R('#9a6a35', -7, 2, 14, 2); }
    else if (id === 'f_sign') { R(O, -7, -7, 14, 9); R('#c98c4a', -6, -6, 12, 7); R('#7a4e24', -1, 2, 2, 6); R('#7a4e24', -4, -4, 8, 1); }
    else if (id === 'f_pot') { R('#3f8f3a', -1, -6, 2, 5); R('#ff7aa8', -3, -9, 6, 4); R(O, -5, -1, 10, 8); R('#c0654a', -4, 0, 8, 6); }
    else if (id.startsWith('ms_') && stoneSprite(MPRules.RECIPE_BY[id].el, MPRules.RECIPE_BY[id].sn)) { const r = MPRules.RECIPE_BY[id], sp = stoneSprite(r.el, r.sn), k = 52 / Math.max(sp.width, sp.height); g.imageSmoothingEnabled = false; if (g.canvas && g.canvas.classList) { g.canvas.classList.add('msShine'); g.canvas.style.setProperty('--g', r.el === 'dark' ? '#8c78b0' : MPRules.magicEl(r.el).hex); if (g.canvas.parentElement) g.canvas.parentElement.classList.add('msSpark'); } /* 빛이 일렁이는 마법석 */ g.drawImage(sp, 32 - sp.width * k / 2, 32 - sp.height * k / 2, sp.width * k, sp.height * k); }
    else if (id.startsWith('ms_')) { const r = MPRules.RECIPE_BY[id], col = MPRules.magicEl(r.el).hex, n = r.sn; R('#2b2340', -6, -8, 12, 16); R(col, -5, -7, 10, 14); R('rgba(255,255,255,.65)', -4, -6, 3, 6); R('#2b2340', -6 + n * 0, 9, 12, 0); for (let i = 0; i < n; i++) R('#fff', -5 + i * 4, 8, 2, 2); }
    else if (id === 'f_rug') { R(O, -9, -5, 18, 10); R('#b04a6a', -8, -4, 16, 8); R('#ffd35a', -6, -2, 12, 4); R('#b04a6a', -4, -1, 8, 2); }
  }
  function openBag() {
    const list = myTradables();
    $('bagCoin').innerHTML = `${MY_JOB && MPRules.JOBS[MY_JOB] ? `<span class="bagJob">${jobIcon(MY_JOB)}${MPRules.jobLabel(MY_JOB, MY_JS)} </span>` : `<span class="bagJob">직업 없음 · Lv${MPRules.JOB_LV[0]}부터 고르기 (L)</span>`} 내 코인 ${money(MY_PCOIN)}`;
    $('bagBody').innerHTML = list.length ? list.map((q) => `<div class="stItem"><canvas data-pk="${q.k}" width="56" height="56"></canvas><span>${esc(persName(q.k))}</span>${q.n > 1 || !q.k.includes(':') ? `<i>${q.n}</i>` : ''}</div>`).join('') : '<p class="stEmpty">가방이 비었어요 · 🎣 낚시 · 🔨 만들기</p>';
    for (const c of $('bagBody').querySelectorAll('[data-pk]')) persIcon(c, c.dataset.pk);
    $('bagDonate').hidden = true; /* 나라 코인 없음 */ $('bagFrag').textContent = `📜 멸망 조각 ${MY_FRAGS.size}/${FRAG_N}${ONLINE && DAY >= SIDE_DAY && !MY_SIDE ? ' · ⚖ 편 고르기' : ''}`; $('bagFrag').hidden = !DOOM; $('bagBox').hidden = false;
  }
  // 거래
  const TRADE = { tid: null, me: null, offer: null, ready: {}, go: {}, other: null };
  function openTrade(m) {
    Object.assign(TRADE, { tid: m.tid, me: m.me, other: m.other, offer: { a: { coin: 0, items: [] }, b: { coin: 0, items: [] } }, ready: {}, go: {} });
    $('trOtherName').textContent = m.other.name; $('trMeName').textContent = player.name;
    const av = (cv, look) => { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false; drawSprite(g, cv.width / 2, cv.height - 6, Object.assign({}, look, { me: false }), 0, false, 0); };
    av($('trMeAv'), player.look); av($('trOtherAv'), m.other.look || {});
    $('trCoinIn').value = 0; $('trade').hidden = false; renderTrade(); SND.play('ok');
  }
  function sendOffer() { const o = TRADE.offer[TRADE.me]; ws.send(JSON.stringify({ t: 'tradeSet', tid: TRADE.tid, coin: Math.max(0, Math.min(MY_PCOIN, parseInt($('trCoinIn').value, 10) || 0)), items: o.items })); }
  function renderTrade() {
    if (!TRADE.tid) return; const me = TRADE.me, ot = me === 'a' ? 'b' : 'a';
    const slots = (box, items, mine) => { box.innerHTML = Array.from({ length: MPRules.NUM.tradeSlots }, (_, i) => { const q = items[i]; return `<button type="button" class="trSlot" ${mine && q ? `data-rm="${i}"` : ''}>${q ? `<canvas data-pk="${q.k}" width="44" height="44"></canvas>${q.n > 1 ? `<i>${q.n}</i>` : ''}` : ''}</button>`; }).join(''); for (const c of box.querySelectorAll('[data-pk]')) persIcon(c, c.dataset.pk); };
    slots($('trMeSlots'), TRADE.offer[me].items, true); slots($('trOtherSlots'), TRADE.offer[ot].items, false);
    $('trOtherCoin').textContent = TRADE.offer[ot].coin.toLocaleString();
    $('trMeState').textContent = TRADE.go[me] ? '교환 누름 ✔' : TRADE.ready[me] ? '준비 완료 ✔' : ''; $('trOtherState').textContent = TRADE.go[ot] ? '교환 누름 ✔' : TRADE.ready[ot] ? '준비 완료 ✔' : '고르는 중…';
    $('trReady').textContent = TRADE.ready[me] ? '준비 풀기' : '준비'; $('trGo').disabled = !(TRADE.ready.a && TRADE.ready.b) || TRADE.go[me];
    const locked = !!TRADE.ready[me]; $('trCoinIn').disabled = locked;
    // 내 물건 고르기 (누르면 칸에 하나씩 올라감)
    const used = {}; for (const q of TRADE.offer[me].items) used[q.k] = (used[q.k] || 0) + q.n;
    $('trInv').innerHTML = myTradables().filter((q) => !MPRules.isBound(q.k)).map((q) => { const left = q.n - (used[q.k] || 0); return `<button type="button" class="trPick" data-add="${q.k}" ${left <= 0 || locked ? 'disabled' : ''} title="${esc(persName(q.k))}"><canvas data-pk="${q.k}" width="36" height="36"></canvas><small>${esc(persName(q.k))}${q.n > 1 || !q.k.includes(':') ? ` ${left}` : ''}</small></button>`; }).join('') || '<p class="msg">올릴 물건이 없어요 (물고기·모자·도구)</p>';
    for (const c of $('trInv').querySelectorAll('[data-pk]')) persIcon(c, c.dataset.pk);
    for (const b of $('trInv').querySelectorAll('[data-add]')) b.onclick = () => { const items = TRADE.offer[me].items, k = b.dataset.add, ex = items.find((q) => q.k === k && !k.includes(':')); if (ex) ex.n++; else if (items.length < MPRules.NUM.tradeSlots) items.push({ k, n: 1 }); sendOffer(); };
    for (const b of $('trMeSlots').querySelectorAll('[data-rm]')) b.onclick = () => { if (locked) return; const items = TRADE.offer[me].items, q = items[+b.dataset.rm]; if (q.n > 1) q.n--; else items.splice(+b.dataset.rm, 1); sendOffer(); };
  }
  function tradeNearby() { // 바로 옆 사람에게 거래 신청 (중립 지역에서만)
    if (!ONLINE || !netOn || zoneMe() !== 1) return null;
    for (const [id, r] of remotes) if (r.x != null && Math.hypot(r.x - player.x, r.y - player.y) < MPRules.NUM.tradeTiles * TILE) return { kind: 'tradeAsk', id, text: `🤝 ${r.name}에게 거래 신청` };
    return null;
  }
  const FARM_CATS = new Set(['farm', 'water', 'seed', 'fert']);
  const fmtLeft = (ms) => { const m = Math.ceil(ms / 60e3); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60 ? (m % 60) + '분' : ''}` : `${m}분`; };
  function itemIcon(cv, id) { // 상점·설치 카드 그림
    const g = cv.getContext('2d'), W2 = cv.width, H2 = cv.height; g.clearRect(0, 0, W2, H2); g.imageSmoothingEnabled = false;
    const B = BUILD_BY[id]; if (!B) return;
    if (B.fish) { drawFish(g, W2 / 2, H2 / 2, B.fish, 3); return; }
    if (FARM_CATS.has(B.cat) || B.cat === 'crop') { farmIcon(g, id, W2, H2); return; }
    if (B.cat === 'bridge') { g.fillStyle = '#5fb6e6'; g.fillRect(4, H2 / 2 - 16, W2 - 8, 32); for (let k = 0; k < 2; k++) { g.save(); g.translate(W2 / 2 - 28 + k * 28, H2 / 2 - 14); g.scale(28 / 32, 28 / 32); drawBridgeTileIcon(g, k === 0, k === 1, id); g.restore(); } return; }
    if (B.cat === 'trap') { g.drawImage(ICON.trap, 0, 0, 16, 16, (W2 - 48) / 2, (H2 - 48) / 2, 48, 48); return; }
    if (B.cat === 'floor') { const c = floorArtId(id); g.fillStyle = '#2b2340'; g.fillRect(W2 / 2 - 26, H2 / 2 - 26, 52, 52); g.drawImage(c, 0, 0, 32, 32, W2 / 2 - 24, H2 / 2 - 24, 24, 24); g.drawImage(c, 0, 0, 32, 32, W2 / 2, H2 / 2 - 24, 24, 24); g.drawImage(c, 0, 0, 32, 32, W2 / 2 - 24, H2 / 2, 24, 24); g.drawImage(c, 0, 0, 32, 32, W2 / 2, H2 / 2, 24, 24); return; }
    const k = B.id.startsWith('p_') ? 0.8 : B.cat === 'wall' ? 0.78 : 1; g.save(); g.translate(W2 / 2, H2 - 6); g.scale(k, k); drawBuild(g, 0, 0, { k: B.cat, n: MY_NID, id }); g.restore();
  }
  function heavenWall(g, w, R) { // 하늘 방 윗벽: 흰 벽 + 금 띠 + 하늘이 보이는 아치 창 + 기둥
    const top = 18, bot = 2 * TILE;
    g.fillStyle = '#fbf8f1'; g.fillRect(18, top, w - 36, bot - top);
    g.fillStyle = '#efe8dc'; g.fillRect(18, bot - 10, w - 36, 10); g.fillStyle = '#e8c260'; g.fillRect(18, bot - 12, w - 36, 2);
    for (let tx = 2; tx < R.w - 2; tx += 3) {
      const cx = tx * TILE + 16;
      g.fillStyle = '#f3ede2'; g.fillRect(cx + 44, top + 6, 8, bot - top - 16); g.fillStyle = '#e8c260'; g.fillRect(cx + 42, top + 6, 12, 3);
      if (R.doors.some((d) => d.side === 'N' && Math.abs(d.at - tx) <= 2)) continue;
      g.fillStyle = '#e8c260'; pxDisc(g, cx, 38, 14); g.fillRect(cx - 14, 38, 30, 18);
      const grd = g.createLinearGradient(0, 26, 0, 56); grd.addColorStop(0, '#8fd0ff'); grd.addColorStop(1, '#e6f6ff'); g.fillStyle = grd; pxDisc(g, cx, 38, 10); g.fillRect(cx - 10, 38, 22, 16);
      g.fillStyle = '#ffffff'; pxDisc(g, cx - 3, 50, 4); pxDisc(g, cx + 5, 51, 3); g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(cx, 28, 2, 26); g.fillRect(cx - 10, 42, 22, 2);
    }
    g.fillStyle = '#b8862b'; g.fillRect(18, top + 6, w - 36, 2); g.fillStyle = '#e8c260'; g.fillRect(18, top, w - 36, 6); g.fillStyle = '#fff0b0'; g.fillRect(18, top, w - 36, 2);
    g.fillStyle = 'rgba(60,35,20,0.12)'; g.fillRect(18, bot - 2, w - 36, 6);
  }
  const P1 = (x, y, fn, extra) => Object.assign({ x, y, w: 1, h: 1, draw: fn }, extra || {});
  const banner = (x, kind) => ({ x, y: 0, w: 1, h: 2, walk: true, draw: (g, X, Y) => blit(g, BANNERS[kind], X, Y + 6, 2) });
  const ROOMS = {
    temple: {
      name: '하늘 신전', desc: '신들의 공지 · 신탁 제단 · 멸망의 탑', w: 30, h: 18, pos: [1, 1], crowd: 10,
      floor: 'marble_w', wall: true, carpets: [[14, 2, 3, 16], [1, 7, 28, 3]], trim: '#e2b93b',
      emotes: ['신탁 봤어?', '오늘 공지 뭐임', '!', '?', '내일 어디 무너짐?', '탑이 빛난다'],
      doors: [{ side: 'W', at: 8, to: 'market' }, { side: 'E', at: 8, to: 'council' }, { side: 'N', at: 24, to: 'plaza' }, { side: 'S', at: 15, to: 'ground' }],
      props: [
        banner(4, 'blue'), banner(10, 'white'), banner(19, 'white'), banner(25, 'blue'),
        P1(4, 4, column), P1(4, 12, column), P1(25, 4, column), P1(25, 12, column), P1(10, 4, column), P1(20, 4, column),
        P1(2, 3, urn), P1(27, 3, urn), P1(2, 15, urn), P1(27, 15, urn),
        P1(12, 12, lantern), P1(18, 12, lantern),
        { x: 11, y: 1, w: 8, h: 1, bigBoard: true, draw: bigBoard },
        { x: 5, y: 11, w: 3, h: 1, board: true, draw: (g, x, y) => { holyAltar(g, x, y, 40, 'book'); plaque(g, x, y - 136, '신탁 제단'); } }, // 팻말은 사제 이름 위
        npcProp('priest', 6, 10, 1, 12), // 신탁 제단 뒤
        P1(11, 15, (g, x, y) => { g.fillStyle = '#d9d0c0'; g.fillRect(x - 18, y - 14, 36, 14); g.fillStyle = '#fffdf8'; g.fillRect(x - 16, y - 18, 32, 6); drawAngel(g, 'Princess', x, y - 16, true); }),
        P1(19, 15, (g, x, y) => { g.fillStyle = '#d9d0c0'; g.fillRect(x - 18, y - 14, 36, 14); g.fillStyle = '#fffdf8'; g.fillRect(x - 16, y - 18, 32, 6); drawAngel(g, 'Knight', x, y - 16, true); }),
      ],
    },
    market: {
      name: '구름 분수 정원', desc: '쉼터 · 분수 (상점은 땅의 중립 광장 마을)', w: 30, h: 18, pos: [0, 1], crowd: 9,
      floor: 'marble_w', wall: true, carpets: [[1, 8, 28, 3]], trim: '#e7a33e',
      emotes: ['분수 반짝반짝', '상점은 광장 마을에 있대', '대장간 가 봤어?', '여기 쉬기 좋다'],
      doors: [{ side: 'E', at: 9, to: 'temple' }],
      props: [
        banner(3, 'blue'), banner(11, 'white'), banner(18, 'white'), banner(26, 'blue'),
        { x: 13, y: 13, w: 4, h: 2, draw: lightFountain },
        P1(4, 6, cloudBench, { w: 2 }), P1(24, 6, cloudBench, { w: 2 }), P1(14, 5, urn), P1(16, 5, urn), // 12/10 상점은 땅의 중립 마을로 옮김 (선생님: "하늘 상점 모인 거 없애자")
        P1(8, 13, cloudBench, { w: 2 }), P1(21, 13, cloudBench, { w: 2 }),
        P1(27, 12, urn), P1(2, 16, urn), P1(27, 16, urn),
        P1(9, 8, lantern), P1(20, 8, lantern), P1(9, 15, lantern), P1(20, 15, lantern),
      ],
    },
    council: {
      name: '회담장', desc: '나라끼리 조약을 맺는 곳 · 전쟁의 천사 · 유랑민 등록 창구', w: 26, h: 16, pos: [2, 1], crowd: 7,
      floor: 'marble_w', wall: true, carpets: [[8, 4, 10, 8], [0, 7, 8, 3]], trim: '#5b7fd6',
      emotes: ['불가침 조약 ㄱ?', '동맹 맺자', '조건이 뭔데', '배신하면 알지?', '왕끼리 얘기하자', '규칙서 읽어 봤어?'],
      doors: [{ side: 'W', at: 8, to: 'temple' }, { side: 'E', at: 4, to: 'secret1' }, { side: 'E', at: 12, to: 'secret2' }, { side: 'S', at: 13, to: 'jail' }],
      props: [
        banner(5, 'red'), banner(13, 'white'), banner(20, 'red'),
        { x: 11, y: 6, w: 4, h: 2, draw: (g, x, y) => { holyAltar(g, x - 22, y, 34, 'book'); holyAltar(g, x + 40, y, 22, 'cup'); plaque(g, x, y - 136, '조약 제단'); } },
        npcProp('war', 12, 6, 2, 12), // 조약 제단 뒤
        { x: 5, y: 3, w: 4, h: 1, board: true, desk: 'wander', draw: (g, x, y) => { holyAltar(g, x, y, 36, 'book'); plaque(g, x, y - 136, '유랑민 등록 창구'); } },
        npcProp('clerk', 6, 2, 2, 12), // 등록 창구 뒤
        P1(9, 5, lantern), P1(16, 5, lantern), P1(9, 11, lantern), P1(16, 11, lantern),
        P1(3, 12, column), P1(22, 12, column), P1(22, 3, urn),
      ],
    },
    secret1: {
      name: '구름 쉼터 1', desc: '조용히 쉬어 가는 작은 방', w: 14, h: 10, pos: [3, 0.55], crowd: 2,
      floor: 'cloud', wall: true, trim: '#6b4fb3',
      emotes: ['쉿', '여기 조용하다', '...'],
      doors: [{ side: 'W', at: 7, to: 'council' }],
      props: [P1(6, 5, cloudBench, { w: 2 }), P1(3, 3, urn), P1(10, 3, urn), P1(10, 7, lantern), npcProp('rest', 6, 3)],
    },
    secret2: {
      name: '구름 쉼터 2', desc: '조용히 쉬어 가는 작은 방', w: 14, h: 10, pos: [3, 1.45], crowd: 1,
      floor: 'cloud', wall: true, trim: '#6b4fb3',
      emotes: ['쉿', '...'],
      doors: [{ side: 'W', at: 2, to: 'council' }],
      props: [P1(6, 5, cloudBench, { w: 2 }), P1(3, 3, urn), P1(10, 3, urn), P1(3, 7, lantern)],
    },
    plaza: { // 넓은 구름 광장: 가운데 빛의 분수, 네 귀퉁이 꽃밭, 위쪽 이벤트 무대
      name: '구름 광장', desc: '모여서 노는 곳 · 이벤트가 열리는 곳', w: 56, h: 34, pos: [1, 0], crowd: 24,
      floor: 'lawn', trim: '#4bb3c4',
      patches: [[26, 2, 4, 31, 'cobble', 0], [3, 16, 50, 3, 'cobble', 0], [17, 11, 22, 12, 'marble_w', 30], [4, 4, 13, 7, 'meadow', 22], [39, 4, 13, 7, 'meadow', 22], [4, 23, 13, 7, 'meadow', 22], [39, 23, 13, 7, 'meadow', 22]],
      emotes: ['3팀 모여~', 'ㅋㅋㅋ', '안녕!', '이벤트 언제?', '같이 다닐 사람', '우리 나라 짱', '분수 예쁘다', '무대 올라가 봐'],
      doors: [{ side: 'S', at: 28, to: 'temple' }, { side: 'N', at: 28, to: 'wander' }],
      props: [
        { x: 26, y: 15, w: 4, h: 3, draw: lightFountain },
        P1(20, 13, column), P1(35, 13, column), P1(20, 20, column), P1(35, 20, column),
        ...[[24, 9], [31, 9], [24, 25], [31, 25], [24, 29], [31, 29]].map(([x, y]) => P1(x, y, lantern)),
        { x: 9, y: 16, w: 2, h: 1, draw: bonfire },
        ...[[7, 15], [12, 15], [7, 18], [12, 18]].map(([x, y]) => ({ x, y, w: 1, h: 1, draw: (g, X, Y) => pix(g, 'log', X, Y + 2, 2) })),
        P1(45, 16, cloudBench, { w: 2 }), P1(45, 19, cloudBench, { w: 2 }),
        ...gardenProps(4, 4), ...gardenProps(39, 4), ...gardenProps(4, 23), ...gardenProps(39, 23),
        { x: 2, y: 2, w: 1, h: 1, walk: true, draw: (g, x, y) => cloudAt(g, 0, x + 20, y + 20, 110) }, { x: 53, y: 2, w: 1, h: 1, walk: true, draw: (g, x, y) => cloudAt(g, 1, x - 10, y + 20, 110) },
        { x: 2, y: 31, w: 1, h: 1, walk: true, draw: (g, x, y) => cloudAt(g, 2, x + 20, y + 10, 100) }, { x: 53, y: 31, w: 1, h: 1, walk: true, draw: (g, x, y) => cloudAt(g, 0, x - 10, y + 10, 100) },
      ],
    },
    jail: { // 감옥: 위쪽은 면회실(회담장과 이어짐), 아래는 나라별 감옥 방 6칸 (창살). 3스택이면 갇힘, 보석금으로 바로 나감
      name: '감옥', desc: '체포 3스택이면 갇히는 곳 · 면회실에서 보석금', w: 31, h: 16, pos: [2, 2], crowd: 0,
      floor: 'silver', dark: true, wall: true, wallStyle: 'iron', trim: '#5a5a6e',
      emotes: ['억울해', '꺼내 줘', '...', '다음엔 안 잡혀', '보석금 좀'],
      doors: [{ side: 'N', at: 15, to: 'council' }],
      props: [
        { x: 15, y: 4, w: 2, h: 1, bail: true, draw: (g, x, y) => { pix(g, 'altar', x, y + 6, 2); pix(g, 'book', x - 10, y - 46); plaque(g, x, y - 90, '면회실 · 보석금 내기'); } },
        { x: 4, y: 3, w: 1, h: 1, draw: (g, x, y) => pix(g, 'candles', x, y + 2) }, { x: 26, y: 3, w: 1, h: 1, draw: (g, x, y) => pix(g, 'candles', x, y + 2) },
        ...JAIL_BARS,
      ],
    },
    wander: { // 유랑민 캠프: 등록 창구, 모집 게시판, 천막과 모닥불
      name: '유랑민 등록소', desc: '나라 없는 사람이 귀화·용병·건국을 등록하는 곳', w: 32, h: 18, pos: [1, -1], crowd: 8,
      floor: 'lawn', trim: '#3fa37a',
      patches: [[14, 4, 5, 14, 'cobble', 0], [2, 8, 10, 8, 'meadow', 18], [21, 8, 9, 8, 'meadow', 18]],
      emotes: ['용병 구합니다', '귀화시켜 주세요', '우리 4명 모이면 건국함', '몸값 얼마?', '어느 나라가 좋음?', '여기 따뜻하다'],
      doors: [{ side: 'S', at: 16, to: 'plaza' }],
      props: [
        { x: 13, y: 4, w: 6, h: 2, board: true, desk: 'wander', draw: (g, x, y) => { holyAltar(g, x, y, 40, 'book'); plaque(g, x, y - 136, '등록 창구'); } },
        npcProp('clerk', 15, 4, 2, 12), // 등록 창구 뒤 (섬 위쪽 끝에서 2칸 내림: 이름·팻말이 안 잘리게)
        { x: 21, y: 3, w: 4, h: 1, draw: posterBoard },
        { x: 25, y: 11, w: 2, h: 1, draw: bonfire },
        ...[[23, 10], [28, 10], [23, 13], [28, 13]].map(([x, y]) => ({ x, y, w: 1, h: 1, draw: (g, X, Y) => pix(g, 'log', X, Y + 2, 2) })),
        { x: 2, y: 4, w: 1, h: 1, draw: (g, x, y) => pix(g, 'woodpile', x, y + 2, 3) }, { x: 29, y: 4, w: 1, h: 1, draw: (g, x, y) => pix(g, 'woodpile', x, y + 2, 3) },
        { x: 24, y: 6, w: 1, h: 1, draw: (g, x, y) => { g.fillStyle = '#5a4630'; g.fillRect(x - 2, y - 40, 4, 40); sign(g, x, y - 44, '유랑민 캠프'); } },
      ],
    },
  };
  // ---------------------------------------------------------- 하늘섬: 방을 벽·문 없이 구름다리로 이어 한 장의 지도로 (가로·세로로 길게)
  // 방 번호·방 안 좌표는 그대로 (서버·감옥·맵 고치기와 호환). 다리 위에 서 있으면 왼쪽/위쪽 방 좌표로 셈 (좌표가 음수가 안 되게)
  // 구름 분수 정원 넓히기 (30×18 → 42×24)
  { const M = ROOMS.market; M.w = 42; M.h = 24; for (const q of M.props) { q.x += 6; q.y += 3; } M.carpets = [[1, 11, 40, 3]]; M.doors = [{ side: 'E', at: 12, to: 'temple' }, { side: 'W', at: 12, to: 'garden' }]; }
  ROOMS.plaza.doors.push({ side: 'W', at: 17, to: 'grove' }, { side: 'E', at: 17, to: 'ruins' });
  ROOMS.wander.doors.push({ side: 'N', at: 26, to: 'peak' });
  // 새 하늘섬: 꽃정원 · 크리스털 숲 · 고대 폐허(잠든 용) · 전망대 — 구름다리로 이어져 돌아다닐 수 있음
  Object.assign(ROOMS, {
    garden: { name: '꽃정원 섬', desc: '꽃과 나무가 가득한 쉼터', w: 30, h: 22, pos: [-1, 1], crowd: 4, floor: 'meadow', trim: '#5fbf6a', emotes: ['꽃 예쁘다', '여기 사진 각', '나무 그늘 좋다'],
      doors: [{ side: 'E', at: 11, to: 'market' }], patches: [[2, 10, 26, 3, 'cobble', 0]],
      props: [isleProp('bloomtree_a', 4, 5, 2, 1), isleProp('bloomtree_b', 12, 4, 2, 1), isleProp('bloomtree_c', 20, 5, 2, 1), isleProp('bloomtree_a', 25, 17, 2, 1), isleProp('bloomtree_b', 6, 18, 2, 1),
        isleProp('agave_c', 15, 17), isleProp('agave_b', 9, 15), isleProp('crystal_flower', 22, 15), isleProp('bush_a', 3, 14), isleProp('bush_b', 27, 7), isleProp('cairn_a', 17, 7),
        ...[[5, 8], [8, 6], [16, 5], [23, 8], [11, 16], [19, 18], [26, 14], [4, 16]].map(([x, y]) => ({ x, y, w: 1, h: 1, walk: true, draw: (g, X, Y) => drawArt(g, ART.i_lily2, X, Y + 4, 2) }))] },
    grove: { name: '크리스털 숲', desc: '빛나는 크리스털이 자라는 섬', w: 28, h: 22, pos: [0, 0], crowd: 3, floor: 'lawn', trim: '#6cc4ee', emotes: ['반짝반짝', '크리스털 만져 봐', '여기 밤에 예쁠 듯'],
      doors: [{ side: 'E', at: 11, to: 'plaza' }], patches: [[2, 10, 25, 3, 'cobble', 0]],
      props: [isleProp('crystaltree', 13, 5, 3, 1), isleProp('crystal_big', 4, 5), isleProp('crystal_big', 22, 4), isleProp('crystal_big', 6, 17), isleProp('crystal_big', 21, 18), isleProp('crystal_flower', 9, 15), isleProp('crystal_flower', 17, 16),
        isleProp('crystal_plant', 3, 9), isleProp('crystal_plant2', 25, 8), isleProp('crystal_plant', 12, 18), isleProp('crystal', 18, 7), isleProp('crystal', 8, 7), isleProp('rock_a', 24, 15), isleProp('bonsai_c', 3, 18)] },
    ruins: { name: '고대 폐허', desc: '옛 신전의 잔해 · 잠든 하늘용', w: 32, h: 24, pos: [2, 0], crowd: 3, floor: 'cobble', trim: '#9aa0b0', emotes: ['용이다!', '깨우지 마…', '옛날 신전인가'],
      doors: [{ side: 'W', at: 12, to: 'plaza' }], patches: [[3, 3, 10, 7, 'lawn', 22], [19, 15, 10, 6, 'lawn', 22], [4, 16, 8, 5, 'meadow', 18]],
      props: [isleProp('dragon', 18, 9, 6, 2), isleProp('ruins_a', 5, 6, 3, 1), isleProp('ruins_b', 25, 6, 3, 1), isleProp('ruins_c', 8, 19, 2, 1), isleProp('ghost_statue', 14, 4), isleProp('ghost_statue', 28, 18),
        isleProp('rock_b', 12, 15), isleProp('rock_a', 23, 20), isleProp('cairn_b', 4, 12), isleProp('twisttree_c', 27, 13, 2, 1), isleProp('bush_c', 16, 20)] },
    peak: { name: '하늘 전망대', desc: '가장 높은 섬 · 멀리까지 보여요', w: 26, h: 16, pos: [1.4, -2], crowd: 2, floor: 'lawn', trim: '#e8c260', emotes: ['와 다 보인다', '여기 제일 높다', '바람 시원해'],
      doors: [{ side: 'S', at: 15, to: 'wander' }], patches: [[13, 6, 5, 10, 'cobble', 0]],
      props: [isleProp('angel_statue', 15, 4, 2, 1), isleProp('bonsai_a', 4, 5, 2, 1), isleProp('bonsai_b', 21, 6, 2, 1), isleProp('cairn_a', 8, 10), isleProp('cairn_b', 20, 11), isleProp('crystal_plant', 10, 4), isleProp('crystal_plant', 19, 3), isleProp('agave_a', 3, 11), isleProp('bush_b', 23, 12)] },
  });
  // 하늘섬 꾸미기 (Flying Islands 타일셋): 석상·꽃나무·꼬인 나무·크리스털 나무
  ROOMS.temple.props.push(isleProp('angel_statue', 6, 16, 2, 1), isleProp('angel_statue', 23, 16, 2, 1), isleProp('crystal_flower', 1, 4), isleProp('crystal_flower', 28, 4));
  ROOMS.market.props.push(isleProp('bloomtree_c', 3, 20, 2, 1), isleProp('bloomtree_c', 37, 20, 2, 1), isleProp('crystal_big', 3, 5), isleProp('crystal_big', 38, 5), isleProp('bloomtree_a', 20, 2, 2, 1));
  ROOMS.council.props.push(isleProp('ghost_statue', 22, 14), isleProp('bonsai_a', 1, 14), isleProp('crystal_flower', 13, 14));
  ROOMS.plaza.props.push(isleProp('bloomtree_a', 2, 13, 2, 1), isleProp('twisttree_a', 52, 13, 2, 1), isleProp('twisttree_b', 2, 22, 2, 1), isleProp('bloomtree_b', 52, 22, 2, 1), isleProp('crystaltree', 47, 11, 3, 1), isleProp('ruins_b', 14, 30, 2, 1), isleProp('ruins_c', 41, 30, 2, 1));
  ROOMS.wander.props.push(isleProp('twisttree_c', 30, 16, 2, 1), isleProp('bloomtree_c', 12, 16, 2, 1), isleProp('agave_c', 19, 6), isleProp('bush_b', 2, 6));
  for (const id of ['secret1', 'secret2']) ROOMS[id].props.push(isleProp('bonsai_b', 2, 7), isleProp('crystal_plant2', 11, 7));
  const SKY = { off: {}, bridge: new Map(), bcv: null, bx0: 0, by0: 0, gap: 6 };
  for (const R of Object.values(ROOMS)) R.wall = false; // 벽 없이 모두 섬 (감옥은 창살만)
  const skyLinked = (R, d) => d.to !== 'ground' && ROOMS[d.to] && ROOMS[d.to].doors.some((q) => q.to === R.id);
  (function layoutSky() {
    for (const [id, R] of Object.entries(ROOMS)) R.id = id;
    const G = SKY.gap, off = SKY.off; off.temple = [0, 0]; const qu = ['temple'];
    while (qu.length) { const id = qu.shift(), A = ROOMS[id], [ax, ay] = off[id];
      for (const d of A.doors) { if (!skyLinked(A, d) || off[d.to]) continue; const B = ROOMS[d.to], d2 = B.doors.find((q) => q.to === id);
        off[d.to] = d.side === 'E' ? [ax + A.w + G, ay + d.at - d2.at] : d.side === 'W' ? [ax - G - B.w, ay + d.at - d2.at] : d.side === 'N' ? [ax + d.at - d2.at, ay - G - B.h] : [ax + d.at - d2.at, ay + A.h + G]; qu.push(d.to); } }
    for (const id of Object.keys(ROOMS)) if (!off[id]) off[id] = [0, 200]; // 이어지지 않은 방 (없어야 함)
    for (const [id, A] of Object.entries(ROOMS)) { const [ax, ay] = off[id];
      for (const d of A.doors) { if (!skyLinked(A, d) || (d.side !== 'E' && d.side !== 'S')) continue; // 오른쪽·아래로 가는 다리만 (한 번씩)
        for (let k = 1; k <= G; k++) for (let w = -1; w <= 1; w++) { const gx = d.side === 'E' ? ax + A.w - 1 + k : ax + d.at + w, gy = d.side === 'E' ? ay + d.at + w : ay + A.h - 1 + k; SKY.bridge.set(gx + ',' + gy, { id, dir: d.side, mid: w === 0, k }); } } } // 다리 3칸 너비 (그림도 3칸)
  })();
  // 섬 주변 작은 떠 있는 섬 (장식, 못 걸음)
  SKY.islets = []; for (const [id, R] of Object.entries(ROOMS)) { const [ox, oy] = SKY.off[id];
    for (let k = 0; k < 4; k++) { const a = hash(k, id.length, 73) * Math.PI * 2, d = 4 + hash(k, id.charCodeAt(0), 74) * 5, gx = ox + R.w / 2 + Math.cos(a) * (R.w / 2 + d), gy = oy + R.h / 2 + Math.sin(a) * (R.h / 2 + d);
      const hitRoom = Object.entries(ROOMS).some(([j, Q]) => { const [qx, qy] = SKY.off[j]; return gx > qx - 3 && gx < qx + Q.w + 3 && gy > qy - 3 && gy < qy + Q.h + 4; }), hitBridge = [...SKY.bridge.keys()].some((kk) => { const [bx, by] = kk.split(',').map(Number); return Math.abs(bx - gx) < 4 && Math.abs(by - gy) < 4; });
      if (!hitRoom && !hitBridge) SKY.islets.push({ x: gx * TILE, y: gy * TILE, kind: hash(k, id.length, 75) < 0.6 ? 'isle_teal' : 'isle_cream', ph: hash(k, 2, 76) * 6 }); } }
  const skyRoomAt = (gx, gy) => { for (const [id, R] of Object.entries(ROOMS)) { const [ox, oy] = SKY.off[id]; if (gx >= ox && gy >= oy && gx < ox + R.w && gy < oy + R.h) return R; } return null; };
  function skyBlocked(R, tx, ty) { // 방 안 칸 좌표 → 하늘섬 전체에서 막혔는지
    const [ox, oy] = SKY.off[R.id], gx = tx + ox, gy = ty + oy, Q = skyRoomAt(gx, gy);
    if (Q) { const lx = gx - SKY.off[Q.id][0], ly = gy - SKY.off[Q.id][1], v = Q.grid[ly * Q.w + lx]; if (v >= 10) { const d = Q.doors[v - 10]; return !(d && (d.to === 'ground' || skyLinked(Q, d))); } return v === 1; }
    return !SKY.bridge.has(gx + ',' + gy);
  }
  function skyRebase() { // 걸어서 다른 섬(방)에 들어가면 그 방 좌표로 바꿈
    const R = player.room; if (!R || !SKY.off[R.id]) return; const [ox, oy] = SKY.off[R.id], gx = Math.floor(player.x / TILE) + ox, gy = Math.floor(player.y / TILE) + oy;
    let Q = skyRoomAt(gx, gy); if (!Q) { const own = SKY.bridge.get(gx + ',' + gy); Q = own ? ROOMS[own.id] : R; }
    if (Q === R) return; const [qx, qy] = SKY.off[Q.id]; player.x += (ox - qx) * TILE; player.y += (oy - qy) * TILE; player.room = Q; lastTerr = null; netTp = true;
  }
  function skyBridgeSeg(g, px, py, horiz, start, end, lamp, night) { // 땅 다리 그림(drawBridgeTile)과 같은 모양 · 32칸 기준을 2배로 (64×64)
    const P = { deck: ['#b07a44', '#c58a50', '#9a6a3a'], rail: '#7a4f28', post: '#8a5a2b', cap: '#e0aa6a', gap: '#5a3416' };
    g.save(); g.translate(px, py); g.scale(3, 3); void night;
    const R = (X, Y, w, h, c) => { g.fillStyle = c; if (horiz) g.fillRect(X, Y, w, h); else g.fillRect(Y, X, h, w); };
    R(0, 7, 32, 18, P.gap); for (let k = 0; k < 8; k++) R(k * 4, 8, 3, 16, P.deck[k % 3]); R(0, 8, 32, 2, 'rgba(255,255,255,0.18)');
    R(0, 4, 32, 3, P.rail); R(0, 25, 32, 3, P.rail); R(0, 4, 32, 1, P.cap); R(0, 25, 32, 1, P.cap);
    const post = (X, big) => { const w = big ? 6 : 4, h = big ? 8 : 6; R(X, 3 - (big ? 3 : 1), w, h, '#2b2340'); R(X + 1, 4 - (big ? 3 : 1), w - 2, h - 2, P.post); R(X + 1, 4 - (big ? 3 : 1), w - 2, 1, P.cap); R(X, 23, w, h, '#2b2340'); R(X + 1, 24, w - 2, h - 2, P.post); R(X + 1, 24, w - 2, 1, P.cap); };
    if (start) post(0, true); if (end) post(26, true); if (!start && !end) post(14, false);
    if (lamp) for (const Y of [0, 26]) { R(13, Y - 2, 6, 6, '#2b2340'); R(14, Y - 1, 4, 4, '#ffd35a'); R(15, Y, 2, 2, '#fff6c8'); }
    if (horiz) { g.fillStyle = 'rgba(40,40,90,0.18)'; g.fillRect(0, 28, 32, 3); } // 다리 아래 그림자
    g.restore();
  }
  function buildBridges() { // 구름다리 그림 (한 장)
    const keys = [...SKY.bridge.keys()].map((k) => k.split(',').map(Number)); if (!keys.length) return;
    const x0 = Math.min(...keys.map((k) => k[0])) - 2, y0 = Math.min(...keys.map((k) => k[1])) - 2, x1 = Math.max(...keys.map((k) => k[0])) + 3, y1 = Math.max(...keys.map((k) => k[1])) + 3;
    const c = document.createElement('canvas'); c.width = (x1 - x0) * TILE; c.height = (y1 - y0) * TILE; const g = c.getContext('2d'), NC = ROOM_NIGHT;
    const pts = keys.map(([x, y]) => [(x - x0) * TILE + 16, (y - y0) * TILE + 16]);
    const nk = (c) => c, BH = nk(ART.i_bridge_h), BV = nk(ART.i_bridge_v); g.imageSmoothingEnabled = false; // 밧줄 다리 (Flying Islands)
    for (const [bx, by] of keys) { const B = SKY.bridge.get(bx + ',' + by), x = (bx - x0) * TILE, y = (by - y0) * TILE; if (!B.mid || B.k % 3 !== 1) continue; // 우리 나무 다리(땅 건축 다리)를 3배로 = 3칸 너비
      const seg = (B.k - 1) / 3, last = Math.ceil(SKY.gap / 3) - 1; skyBridgeSeg(g, B.dir === 'E' ? x : x - 32, B.dir === 'E' ? y - 32 : y, B.dir === 'E', seg === 0, seg === last, false, NC); }
    SKY.bcv = c; SKY.bx0 = x0 * TILE; SKY.by0 = y0 * TILE;
  }
  const SKY_M = 170; // 섬 그림 둘레 여백 (아래 절벽이 들어갈 자리)
  function buildRooms() { for (const id of Object.keys(ROOMS)) buildRoom(id); buildBridges(); }
  // 관리자 '맵 고치기'로 바꾼 방 (타일·장벽·소품 숨기기). 서버가 보내 준다
  let ROOM_EDITS = {};
  const GFLOOR = new Map(), GWALL = new Set(), GPROPS = new Map(); // GPROPS: 칸 → { r: 'x:그림'|'u:동물', b: 막힘 } // 땅 지도에 관리자가 깐 타일·장벽 (칸 번호)
  const SHEETS = { town: { key: 'k_town', cols: 12, name: '타이니 타운' }, dungeon: { key: 'k_dungeon', cols: 12, name: '타이니 던전' }, onebit: { key: 'k_onebit', cols: 49, name: '1비트 팩' }, ninja: { key: 'floor', cols: 22, name: '닌자 바닥' }, winter: { key: 'k_winter', cols: 10, name: '겨울' }, water: { key: 'water', cols: 0, name: '물가' }, base: { key: 'base_gen', cols: 8, name: '기본 지형' } };
  // '기본 지형' 탭: 원래 지도·방에 그려지던 바닥(신전 바닥·보라 벽·허공·방 바닥 무늬)을 타일처럼 깔 수 있게 함. 무늬는 칸 위치에 맞춰 이어짐
  const BASE_PATS = ['holy', 'holy_edge', 'wall', 'void', 'lawn', 'meadow', 'cobble', 'planks', 'stonefloor', 'carpet', 'grass', 'dirt', 'marble', 'floor_palace', 'brick', 'marble_w', 'aisle', 'cloud', 'silver', 'plaza', 'plaza_edge'];
  const patCache = {};
  function patCanvas(key) {
    if (patCache[key]) return patCache[key];
    const c = document.createElement('canvas'), g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    if (key === 'holy' || key === 'holy_edge') { c.width = c.height = 64; for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const px = x * 32, py = y * 32; g.fillStyle = key === 'holy' ? '#f3ecdc' : '#efdcae'; g.fillRect(px, py, 32, 32); g.fillStyle = '#e2d8c4'; g.fillRect(px, py + 30, 32, 2); g.fillRect(px + (y ? 0 : 16), py, 2, 32); } }
    else if (key === 'wall') { c.width = c.height = 64; for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const px = x * 32, py = y * 32; g.fillStyle = '#6b4fb3'; g.fillRect(px, py, 32, 32); g.fillStyle = '#8467c9'; g.fillRect(px, py, 32, 12); if ((x + y) % 2 === 0) { g.fillStyle = '#5a3f9e'; g.fillRect(px + 4, py + 18, 24, 3); } } }
    else if (key === 'void') { c.width = c.height = 64; g.fillStyle = '#1b1430'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#8d7ab8'; g.fillRect(12, 40, 2, 2); g.fillStyle = '#f3dcff'; g.fillRect(46, 14, 2, 2); }
    else if (GEN_FLOOR[key]) { c.width = c.height = 64; GEN_FLOOR[key](g); }
    else { const im = ART['x_' + key]; if (!im) { c.width = c.height = 32; } else { c.width = im.width * 2; c.height = im.height * 2; g.drawImage(im, 0, 0, c.width, c.height); } }
    return (patCache[key] = c);
  }
  function drawPat(g, key, x, y, wx, wy, size) { // (wx, wy) 기준으로 무늬를 이어서 size×size 칸 그리기
    const c = patCanvas(key), k = size / TILE, cw = c.width, ch = c.height;
    let sy = ((wy % ch) + ch) % ch, dy = 0;
    while (dy < TILE) { const hgt = Math.min(TILE - dy, ch - sy); let sx = ((wx % cw) + cw) % cw, dx = 0;
      while (dx < TILE) { const wid = Math.min(TILE - dx, cw - sx); g.drawImage(c, sx, sy, wid, hgt, x + dx * k, y + dy * k, wid * k, hgt * k); dx += wid; sx = 0; }
      dy += hgt; sy = 0; }
  }
  // 물·독물 타일: 시트 그림에서 물빛(파랑)·독물(보라) 픽셀이 30% 넘는 칸 → 깔면 못 지나감 (선착장·배·얼음 무늬 없는 칸은 통과)
  const WATERY = new Set();
  const isWater = (ref) => !!ref && WATERY.has(ref);
  function findWaterTiles() {
    for (const [id, S] of Object.entries(SHEETS)) {
      if (id === 'base') continue; const im = ART[S.key]; if (!im || !S.cols) continue;
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      let d; try { d = g.getImageData(0, 0, im.width, im.height).data; } catch (e) { continue; }
      const rows = Math.floor(im.height / 16);
      for (let ty = 0; ty < rows; ty++) for (let tx = 0; tx < S.cols; tx++) {
        let op = 0, wet = 0;
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          const o = ((ty * 16 + y) * im.width + tx * 16 + x) * 4, r = d[o] / 255, gg = d[o + 1] / 255, b = d[o + 2] / 255; if (d[o + 3] < 128) continue; op++;
          const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), sat = mx ? (mx - mn) / mx : 0; if (mx === mn) continue;
          let h = mx === r ? ((gg - b) / (mx - mn)) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; h = ((h * 60) + 360) % 360 / 360;
          if ((h >= 0.47 && h <= 0.6 && sat >= 0.25 && mx >= 0.45) || (h >= 0.75 && h <= 0.95 && sat >= 0.15 && mx >= 0.35)) wet++; // 물(파랑) 또는 독물(보라)
        }
        if (op >= 200 && wet / 256 >= 0.3) WATERY.add(id + ':' + (ty * S.cols + tx));
      }
    }
    for (const [cx, cy] of Object.values(TL.shore)) WATERY.add('water:' + (cy * SHEETS.water.cols + cx)); // 게임 원래 물가 조각은 항상 물
  }
  function buildBaseSheet() {
    SHEETS.water.cols = Math.floor(ART.water.width / 16);
    const c = document.createElement('canvas'), cols = 8; c.width = cols * 16; c.height = Math.ceil(BASE_PATS.length / cols) * 16; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    BASE_PATS.forEach((k, i) => drawPat(g, k, (i % cols) * 16, Math.floor(i / cols) * 16, 0, 0, 16));
    ART.base_gen = c;
    findWaterTiles();
  }
  // 맵 고치기 소품: 게임에 있는 그림(x:)·동물(u:)을 칸 아래쪽에 맞춰 그림 (너무 크면 높이 140px로 줄임)
  function drawProp(g, ref, x, y) { const [t, n] = ref.split(':'), key = t === 'u' ? 'u:' + n : n, im = t === 'u' ? ART['u_' + n] : ART['x_' + n]; if (!im) return; if (im.height * 2 > 140) pix(g, key, x, y, 0, 140); else pix(g, key, x, y, 2); }
  const NOT_PROPS = new Set(['stonefloor', 'carpet', 'grass', 'dirt', 'marble', 'floor_palace', 'brick', 'door_gold', 'door_cloud', 'burst', 'pin', 'cloud']);
  const propList = () => [...EXTRA, ...TEMPLE].filter((k) => !NOT_PROPS.has(k) && ART['x_' + k]).map((k) => 'x:' + k).concat([...USER.animals, ...USER.monsters].filter((k) => ART['u_' + k]).map((k) => 'u:' + k));
  function drawSheetTile(g, ref, x, y, size, wx = x, wy = y) { const [sh, n] = ref.split(':'), S = SHEETS[sh], im = S && ART[S.key]; if (!im) return; const k = +n; if (sh === 'base') { if (BASE_PATS[k]) drawPat(g, BASE_PATS[k], x, y, wx, wy, size); return; } g.drawImage(im, (k % S.cols) * 16, Math.floor(k / S.cols) * 16, 16, 16, x, y, size, size); }
  function applyGroundEdit(m) {
    if (m.reset) { GFLOOR.clear(); GWALL.clear(); GCLEAR.clear(); GPROPS.clear(); invalidateChunks(); mapSig = ''; return; }
    const touched = [];
    for (const [k, v] of Object.entries(m.set || {})) { const [x, y] = k.split(',').map(Number), i = y * W + x; if (v) GFLOOR.set(i, v); else GFLOOR.delete(i); touched.push(i); }
    for (const [k, v] of Object.entries(m.walls || {})) { const [x, y] = k.split(',').map(Number), i = y * W + x; if (v) GWALL.add(i); else GWALL.delete(i); }
    for (const [k, v] of Object.entries(m.props || {})) { const [x, y] = k.split(',').map(Number), i = y * W + x; if (v) GPROPS.set(i, v); else GPROPS.delete(i); }
    let cl = 0; for (const [k, v] of Object.entries(m.clear || {})) { const [x, y] = k.split(',').map(Number), i = y * W + x; if (v) GCLEAR.add(i); else GCLEAR.delete(i); touched.push(i); cl++; }
    if (cl) mapSig = '';
    if (touched.length < 400) for (const i of touched) dirtyTile(i); else invalidateChunks();
  }
  function applyRoomDiff(id, d) { // 다른 관리자가 바꾼 칸만 합치기
    if (d.reset) ROOM_EDITS[id] = { floor: {}, walls: {}, props: {}, hideProps: false };
    const E = ROOM_EDITS[id] = ROOM_EDITS[id] || { floor: {}, walls: {}, hideProps: false }; E.floor = E.floor || {}; E.walls = E.walls || {};
    for (const [k, v] of Object.entries(d.set || {})) { if (v) E.floor[k] = v; else delete E.floor[k]; }
    for (const [k, v] of Object.entries(d.walls || {})) { if (v) E.walls[k] = 1; else delete E.walls[k]; }
    E.props = E.props || {}; for (const [k, v] of Object.entries(d.props || {})) { if (v) E.props[k] = v; else delete E.props[k]; }
    E.hideProps = !!d.hideProps;
    if (ROOMS[id]) { buildRoom(id); if (player.room && player.room.id === id) player.room = ROOMS[id]; }
  }
  function applyRoomEdit(id, e) { ROOM_EDITS[id] = e; if (ROOMS[id]) { buildRoom(id); if (player.room === ROOMS[id]) player.room = ROOMS[id]; } }
  // 하늘섬 모양: 방마다 다른 둥글고 울퉁불퉁한 섬 (네모 아님). 섬 밖 칸은 못 걷게 막음 (문으로 가는 길은 남김)
  function isleShape(R) { const doorsL = R.doors.filter((d) => d.to === 'ground' || skyLinked(R, d));
    const sd = hash(R.w * 7 + R.id.length, R.h * 3 + R.id.charCodeAt(0), 61), p = R.id === 'jail' ? 4.5 : 2.2 + sd * 0.7; // 감옥은 감방이 안 잘리게 덜 둥글게
    const amp = R.id === 'jail' ? 0.5 : 1, bump = (a) => amp * (0.14 * Math.sin(3 * a + sd * 6) + 0.09 * Math.sin(5 * a + sd * 11) + 0.06 * Math.sin(8 * a + sd * 3));
    const toDoor = (x, y) => { let best = null; for (const d of doorsL) { const along = d.side === 'E' || d.side === 'W' ? y - (d.at + 0.5) : x - (d.at + 0.5); if (Math.abs(along) > 3.2) continue; const f = 1 - (Math.abs(along) / 3.2) ** 2; if (!best || f > best.f) best = { d, f }; } return best; }; // 다리 쪽으로 섬이 자연스럽게 뻗음
    const inside0 = (fx, fy) => { const nx = (fx - R.w / 2) / (R.w / 2 - 0.5), ny = (fy - R.h / 2) / (R.h / 2 - 0.5), a = Math.atan2(ny, nx); return Math.abs(nx) ** p + Math.abs(ny) ** p <= 1 + bump(a); };
    const inside = (fx, fy) => { if (inside0(fx, fy)) return true; const b = toDoor(fx, fy); if (!b) return false; const d = b.d, reach = b.f * 6; return (d.side === 'E' && fx > R.w - reach) || (d.side === 'W' && fx < reach) || (d.side === 'S' && fy > R.h - reach) || (d.side === 'N' && fy < reach); };
    const outline = []; for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), k = Math.max(0.5, 1 + bump(a)) ** (1 / p);
      let ox = R.w / 2 + (R.w / 2 - 0.5) * Math.sign(c) * Math.abs(c) ** (2 / p) * k, oy = R.h / 2 + (R.h / 2 - 0.5) * Math.sign(sn) * Math.abs(sn) ** (2 / p) * k;
      const b = toDoor(ox, oy); if (b) { const d = b.d, e = b.f; if (d.side === 'E' && c > 0) ox = ox + (R.w - ox) * e; if (d.side === 'W' && c < 0) ox = ox * (1 - e); if (d.side === 'S' && sn > 0) oy = oy + (R.h - oy) * e; if (d.side === 'N' && sn < 0) oy = oy * (1 - e); }
      outline.push([ox * TILE, oy * TILE]); }
    return { inside, outline };
  }
  function buildRoom(id) {
    {
      const R = ROOMS[id], E = ROOM_EDITS[id] || {};
      R.id = id;
      R.grid = new Uint8Array(R.w * R.h);
      for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) if (x === 0 || y === 0 || x === R.w - 1 || y === R.h - 1) R.grid[y * R.w + x] = 1;
      R.doors.forEach((d, i) => {
        for (let k = -1; k <= 1; k++) {
          const [x, y] = d.side === 'N' ? [d.at + k, 0] : d.side === 'S' ? [d.at + k, R.h - 1] : d.side === 'W' ? [0, d.at + k] : [R.w - 1, d.at + k];
          R.grid[y * R.w + x] = 10 + i;
        }
      });
      R.shape = isleShape(R);
      if (R.shape) for (let y = 1; y < R.h - 1; y++) for (let x = 1; x < R.w - 1; x++) { if (R.grid[y * R.w + x] !== 0 || R.shape.inside(x + 0.5, y + 0.5)) continue;
        const nearDoor = R.doors.some((d) => (d.side === 'N' && Math.abs(x - d.at) <= 1 && y <= 4) || (d.side === 'S' && Math.abs(x - d.at) <= 1 && y >= R.h - 5) || (d.side === 'W' && Math.abs(y - d.at) <= 1 && x <= 4) || (d.side === 'E' && Math.abs(y - d.at) <= 1 && x >= R.w - 5));
        if (!nearDoor) R.grid[y * R.w + x] = 1; }
      if (R.wall) for (let x = 1; x < R.w - 1; x++) if (R.grid[R.w + x] === 0 && !R.doors.some((d) => d.side === 'N' && Math.abs(d.at - x) <= 1)) R.grid[R.w + x] = 1;
      for (const p of (E.hideProps ? [] : R.props)) if (!p.walk) for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) if (R.grid[y * R.w + x] < 10) R.grid[y * R.w + x] = 1; // walk: 밟고 지나가는 장식(꽃·동물)
      for (const k of Object.keys(E.walls || {})) { const [x, y] = k.split(',').map(Number); if (x < R.w && y < R.h && R.grid[y * R.w + x] < 10) R.grid[y * R.w + x] = 1; } // 관리자가 칠한 빨간 장벽
      for (const [k, ref] of Object.entries(E.floor || {})) { if (!isWater(ref)) continue; const [x, y] = k.split(',').map(Number); if (x < R.w && y < R.h && R.grid[y * R.w + x] < 10) R.grid[y * R.w + x] = 1; } // 물 타일은 못 지나감
      for (const [k, v] of Object.entries(E.props || {})) { const [x, y] = k.split(',').map(Number); if (v.b && x < R.w && y < R.h && R.grid[y * R.w + x] < 10) R.grid[y * R.w + x] = 1; } // 막힘 소품
      R.sprites = (E.hideProps ? [] : R.props).map((p) => ({ x: (p.x + p.w / 2) * TILE, y: (p.y + p.h) * TILE, draw: p.draw, board: p.board, prop: p }));
      for (const [k, v] of Object.entries(E.props || {})) { const [x, y] = k.split(',').map(Number); R.sprites.push({ x: (x + 0.5) * TILE, y: (y + 1) * TILE - 2, draw: (g, X, Y) => drawProp(g, v.r, X, Y) }); } // 관리자가 놓은 소품
      R.doors.forEach((d) => { if (skyLinked(R, d)) return; // 이어진 곳은 문 없이 구름다리
        const label = d.to === 'ground' ? '땅으로 내려가기' : ROOMS[d.to].name;
        const [x, y] = d.side === 'N' ? [(d.at + 0.5) * TILE, TILE] : d.side === 'S' ? [(d.at + 0.5) * TILE, R.h * TILE] : d.side === 'W' ? [TILE, (d.at + 1) * TILE] : [(R.w - 1) * TILE, (d.at + 1) * TILE];
        if (d.to === 'ground') R.sprites.push({ x, y: y - TILE * 1.3, draw: (g, X, Y) => groundPortal(g, X, Y, label) }); // 바닥에 깔린 포털 (위에서 내려다보는 화면이라 세운 문 대신)
        else R.sprites.push({ x, y, draw: (g, X, Y) => arch(g, X, Y, d.side, label, false) });
      });
      R.canvas = renderRoom(R);
    }
  }

  // 하늘섬 바닥 꾸미기 (방 그림을 만들 때 한 번만): 옅은 얼룩 · 돌바닥 금 · 섬 안쪽 그늘 · 가장자리 풀
  const isGrassFloor = (R) => R.floor === 'lawn' || R.floor === 'meadow';
  function floorBlots(g, R, w, h) {
    const grass = isGrassFloor(R), cols = grass ? ['22,92,78', '230,255,200', '30,110,90', '255,250,190'] : ['150,165,195', '255,236,205', '170,160,150', '235,240,255'];
    const n = Math.round(R.w * R.h / (grass ? 55 : 70));
    for (let b = 0; b < n; b++) { const cx = hash(b, 5, 61) * w, cy = hash(b, 6, 62) * h, r = (1.5 + hash(b, 7, 63) * 3) * TILE, sy = 0.55 + hash(b, 8, 64) * 0.35, c = cols[b % cols.length], al = (grass ? 0.1 : 0.09) + hash(b, 9, 65) * 0.06;
      g.save(); g.translate(cx, cy); g.scale(1, sy); const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, `rgba(${c},${al})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(-r, -r, r * 2, r * 2); g.restore(); }
    if (!grass && !R.dark) { g.save(); g.strokeStyle = 'rgba(120,112,105,0.28)'; g.lineWidth = 2; g.lineCap = 'square'; // 돌바닥 가는 금 (몇 개만)
      for (let k = 0; k < Math.round(R.w * R.h / 140); k++) { let x = Math.round(hash(k, 1, 71) * w / 4) * 4, y = Math.round(hash(k, 2, 72) * h / 4) * 4; g.beginPath(); g.moveTo(x, y);
        for (let q = 0; q < 3 + Math.floor(hash(k, 3, 73) * 3); q++) { x += (hash(k, q, 74) < 0.5 ? -1 : 1) * 4 * (1 + Math.floor(hash(k, q, 75) * 2)); y += 4 * (1 + Math.floor(hash(k, q, 76) * 2)); g.lineTo(x, y); } g.stroke(); } g.restore(); }
  }
  function rimShade(g, R, w, h) { // 섬 안쪽 가장자리 그늘 + 풀밭 섬은 가장자리에 풀 포기
    const ol = R.shape.outline, path = () => { g.beginPath(); ol.forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }, grass = isGrassFloor(R);
    g.save(); g.lineJoin = 'round'; for (const [lw, a] of [[44, 0.07], [26, 0.08], [12, 0.1]]) { path(); g.strokeStyle = grass ? `rgba(18,70,60,${a})` : `rgba(110,100,92,${a * 0.8})`; g.lineWidth = lw; g.stroke(); } g.restore();
    const T1 = ART.i_tuft_a, T2 = ART.i_tuft_b; if (!grass || !T1 || !T2) return;
    const pv = g.imageSmoothingEnabled, cx = w / 2, cy = h / 2; g.imageSmoothingEnabled = false;
    for (let i = 0; i < ol.length; i += 3) { if (hash(i, R.w, 81) < 0.35) continue; const [x, y] = ol[i], d = Math.hypot(cx - x, cy - y) || 1, t = hash(i, R.h, 82) < 0.5 ? T1 : T2, k = 12 + hash(i, 3, 83) * 10;
      g.drawImage(t, Math.round(x + (cx - x) / d * k - t.width), Math.round(y + (cy - y) / d * k - t.height * 1.6), t.width * 2, t.height * 2); }
    g.imageSmoothingEnabled = pv;
  }
  function renderRoom(R) {
    const c = document.createElement('canvas');
    const w = R.w * TILE, h = R.h * TILE;
    c.width = w + SKY_M * 2; c.height = h + SKY_M * 2;
    const g = c.getContext('2d');
    g.translate(SKY_M, SKY_M);
    const rim = [];
    const step = 26;
    for (let x = 0; x <= w; x += step) { rim.push([x, 0]); rim.push([x, h]); }
    for (let y = 0; y <= h; y += step) { rim.push([0, y]); rim.push([w, y]); }
    const NC = ROOM_NIGHT; // 섬 아래 바위 절벽 (Flying Islands) · 밤엔 어둡고 보랏빛으로 색만 바꿈
    const nightK = (c) => c; // 밤 어둡기는 화면 전체 밤 효과가 맡음 (그림 색은 그대로)
    if (R.shape && ART.i_cliff_tex) { // 섬 아래 바위: 섬 아랫선을 따라 한 덩어리로 (가운데가 깊고 끝은 뾰족뾰족)
      const ol = R.shape.outline, bot = ol.filter(([, y]) => y > h * 0.5).sort((a, b) => a[0] - b[0]);
      if (bot.length > 3) { const x0 = bot[0][0], x1 = bot[bot.length - 1][0], dep = (x, i) => { const u = (x - x0) / Math.max(1, x1 - x0); return 26 + 120 * Math.pow(Math.sin(Math.PI * u), 0.9) + (hash(Math.round(x), 7, 3) - 0.5) * 22 + (i % 2 ? 16 : 0); };
        const tc = document.createElement('canvas'), T = ART.i_cliff_tex; tc.width = T.width * 2; tc.height = T.height * 2; const tg = tc.getContext('2d'); tg.imageSmoothingEnabled = false; tg.drawImage(T, 0, 0, tc.width, tc.height);
        g.save(); g.beginPath(); g.moveTo(bot[0][0], bot[0][1] - 14); for (const [x, y] of bot) g.lineTo(x, y - 14);
        let k = 0; for (let x = x1; x >= x0; x -= 14, k++) { let yb = 0; for (const [px, py] of bot) if (Math.abs(px - x) < 10 && py > yb) yb = py; if (!yb) continue; g.lineTo(Math.round(x), Math.round(yb + dep(x, k))); }
        g.closePath(); g.fillStyle = g.createPattern(tc, 'repeat'); g.fill(); g.clip();
        const gr = g.createLinearGradient(0, h * 0.7, 0, h + 150); gr.addColorStop(0, 'rgba(40,30,50,0)'); gr.addColorStop(1, 'rgba(40,30,60,0.45)'); g.fillStyle = gr; g.fillRect(-SKY_M, 0, w + SKY_M * 2, h + SKY_M);
        g.restore(); g.strokeStyle = 'rgba(70,58,52,0.55)'; g.lineWidth = 2; g.stroke(); } }
    void rim;
    const pat = (key) => {
      const tc = document.createElement('canvas'); const tg = tc.getContext('2d');
      if ((key === 'lawn' || key === 'meadow' || key === 'aisle') && ART.w_grass) { const G = ART.w_grass; tc.width = G.width * 2; tc.height = G.height * 2; tg.imageSmoothingEnabled = false; // 잔디: 땅 잔디 그림 그대로 + 색만 하늘섬 청록으로
        tg.drawImage(recolor(G, key === 'lawn' ? 'hue-rotate(30deg) saturate(0.9) brightness(1.2)' : key === 'meadow' ? 'hue-rotate(26deg) saturate(1) brightness(1.3)' : 'hue-rotate(32deg) saturate(0.75) brightness(1.4)'), 0, 0, tc.width, tc.height); return g.createPattern(tc, 'repeat'); }
      if ((key === 'marble_w' || key === 'cloud') && ART.x_sky_floor) key = 'sky_floor'; // 하늘 바닥: 받은 돌 타일을 하얗게
      if (GEN_FLOOR[key]) { tc.width = tc.height = 64; tg.imageSmoothingEnabled = false; GEN_FLOOR[key](tg); return g.createPattern(tc, 'repeat'); }
      if (key.startsWith('na:')) { const [cx, cy] = key.slice(3).split(',').map(Number); tc.width = tc.height = TILE; tg.imageSmoothingEnabled = false; tg.drawImage(ART.floor, cx * 16, cy * 16, 16, 16, 0, 0, TILE, TILE); }
      else { const im = ART['x_' + key]; tc.width = im.width * 2; tc.height = im.height * 2; tg.imageSmoothingEnabled = false; tg.drawImage(im, 0, 0, tc.width, tc.height); }
      return g.createPattern(tc, 'repeat');
    };
    const floorPat = pat(R.floor);
    if (R.shape) { g.save(); g.beginPath(); R.shape.outline.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fillStyle = floorPat; g.fill(); g.clip(); }
    else { g.fillStyle = floorPat; rr(g, 18, 18, w - 36, h - 36, 18); }
    if (R.dark) { g.fillStyle = 'rgba(30,20,60,0.35)'; rr(g, 18, 18, w - 36, h - 36, 18); }
    else if (R.floor === 'stonefloor') { g.fillStyle = 'rgba(255,248,235,0.22)'; rr(g, 18, 18, w - 36, h - 36, 18); }
    if ((R.floor === 'lawn' || R.floor === 'meadow') && ART.w_grass) { // 잔디 여러 색: 청록 위에 연두·민트·노란빛 잔디 덩어리
      const tints = ['hue-rotate(5deg) saturate(1.1) brightness(1.18)', 'hue-rotate(45deg) saturate(0.8) brightness(1.3)', 'hue-rotate(-15deg) saturate(1.2) brightness(1.25)', 'hue-rotate(20deg) saturate(1) brightness(1.08)'];
      for (let b = 0; b < Math.round(R.w * R.h / 70); b++) { const cx = (1 + hash(b, R.w, 31) * (R.w - 2)) * TILE, cy = (1 + hash(b, R.h, 32) * (R.h - 2)) * TILE, rx = (2 + hash(b, 3, 33) * 3.5) * TILE, ry = rx * (0.55 + hash(b, 4, 34) * 0.3);
        const G = ART.w_grass, tc = document.createElement('canvas'); tc.width = G.width * 2; tc.height = G.height * 2; const tg = tc.getContext('2d'); tg.imageSmoothingEnabled = false; tg.drawImage(recolor(G, tints[b % tints.length]), 0, 0, tc.width, tc.height);
        g.fillStyle = g.createPattern(tc, 'repeat'); for (const [sc, al] of [[1.16, 0.3], [1.07, 0.55], [1, 1]]) { g.globalAlpha = al; g.beginPath(); for (let q = 0; q < 24; q++) { const a = q / 24 * Math.PI * 2, rr2 = (1 + (hash(b, q, 35) - 0.5) * 0.35) * sc, px = cx + Math.cos(a) * rx * rr2, py = cy + Math.sin(a) * ry * rr2; q ? g.lineTo(Math.round(px / 4) * 4, Math.round(py / 4) * 4) : g.moveTo(Math.round(px / 4) * 4, Math.round(py / 4) * 4); } g.closePath(); g.fill(); } g.globalAlpha = 1; } } // 경계 두 겹 옅게 → 덩어리 가장자리가 부드러움
    floorBlots(g, R, w, h);
    const edgeStones = (x0, y0, ww, hh) => { const rimI = nightK(ART.i_rim); if (!rimI) return; const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; // 잔디 가장자리 흰 자갈 (하늘섬 타일셋처럼)
      for (let x = x0 + 4; x < x0 + ww - 24; x += 30) { g.drawImage(rimI, x, y0 - 10, 40, 22); g.drawImage(rimI, x, y0 + hh - 12, 40, 22); }
      for (let y = y0 + 8; y < y0 + hh - 20; y += 18) { g.drawImage(rimI, x0 - 18, y, 40, 22); g.drawImage(rimI, x0 + ww - 22, y, 40, 22); } g.imageSmoothingEnabled = pv; };
    const CARP = (R.carpets || []).map(([cx, cy, cw, ch]) => [cx * TILE, cy * TILE, cw * TILE, ch * TILE]);
    for (const [x, y, ww, hh] of CARP) { g.fillStyle = pat(R.carpet || 'aisle'); rr(g, x, y, ww, hh, 14); }
    for (const [x, y, ww, hh] of CARP) edgeStones(x, y, ww, hh);
    for (const [px, py, pw, ph, key, rad] of R.patches || []) { g.fillStyle = pat(key);
      if (key === 'meadow' || key === 'lawn') { const cx = (px + pw / 2) * TILE, cy = (py + ph / 2) * TILE, rx = pw / 2 * TILE, ry = ph / 2 * TILE; g.beginPath(); // 풀밭 조각: 네모 대신 들쭉날쭉한 덩어리 (경계는 직선 금지)
        for (let q = 0; q < 36; q++) { const a = q / 36 * Math.PI * 2, k = 0.9 + (hash(px * 7 + q, py, 43) - 0.5) * 0.22 + Math.sin(a * 3 + px) * 0.05, X = cx + Math.cos(a) * rx * k, Y = cy + Math.sin(a) * ry * k; q ? g.lineTo(Math.round(X / 4) * 4, Math.round(Y / 4) * 4) : g.moveTo(Math.round(X / 4) * 4, Math.round(Y / 4) * 4); } g.closePath(); g.fill(); }
      else rr(g, px * TILE, py * TILE, pw * TILE, ph * TILE, Math.max(rad || 0, 12)); }
    if (R.floor === 'lawn' || R.floor === 'meadow') { const T1 = ART.i_tuft_a, T2 = ART.i_tuft_b, pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; // 길 가장자리: 풀이 살짝 덮어 경계를 부드럽게
      for (const [px, py, pw, ph, key] of R.patches || []) { if (key !== 'cobble' || !T1 || !T2) continue; const X0 = px * TILE, Y0 = py * TILE, X1 = X0 + pw * TILE, Y1 = Y0 + ph * TILE;
        for (let x = X0 + 6; x < X1 - 10; x += 22) { const t = hash(x, py, 41) < 0.5 ? T1 : T2; g.drawImage(t, x, Y0 - 6, t.width * 2, t.height * 2); const t2 = hash(x, py, 42) < 0.5 ? T2 : T1; g.drawImage(t2, x + 8, Y1 - t2.height * 2 + 4, t2.width * 2, t2.height * 2); }
        for (let y = Y0 + 10; y < Y1 - 12; y += 18) { g.drawImage(T2, X0 - 6, y, T2.width * 2, T2.height * 2); g.drawImage(T2, X1 - T2.width * 2 + 6, y + 6, T2.width * 2, T2.height * 2); } }
      g.imageSmoothingEnabled = pv; }
    if (R.shape) rimShade(g, R, w, h);
    if (R.shape) { g.fillStyle = R.floor === 'lawn' || R.floor === 'meadow' ? pat('cobble') : floorPat; for (const d of R.doors) { const L = 5 * TILE; if (d.side === 'N') g.fillRect((d.at - 1) * TILE, 0, 3 * TILE, L); if (d.side === 'S') g.fillRect((d.at - 1) * TILE, h - L, 3 * TILE, L); if (d.side === 'W') g.fillRect(0, (d.at - 1) * TILE, L, 3 * TILE); if (d.side === 'E') g.fillRect(w - L, (d.at - 1) * TILE, L, 3 * TILE); } g.restore(); } // 문(다리) 쪽 길 (섬 안에서만)
    { const rimI = nightK(ART.i_rim); if (rimI) { const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; // 섬 가장자리 흰 자갈 (Flying Islands)
      if (R.shape) { const path = () => { g.beginPath(); R.shape.outline.forEach(([x, y], q) => (q ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }; // 섬 가장자리: 깔끔한 흰 돌 테두리 두 겹
        g.save(); g.lineJoin = 'round'; path(); g.strokeStyle = 'rgba(90,80,70,0.55)'; g.lineWidth = 12; g.stroke(); path(); g.strokeStyle = '#f4efe2'; g.lineWidth = 8; g.stroke(); path(); g.strokeStyle = '#dcd4c2'; g.lineWidth = 2; g.stroke(); g.restore(); }
      else { for (let x = 10; x < w - 30; x += 36) { g.drawImage(rimI, x, 8, 40, 22); g.drawImage(rimI, x, h - 34, 40, 22); } }
      g.imageSmoothingEnabled = pv; } }
    if (R.wall && R.wallStyle !== 'iron') heavenWall(g, w, R);
    else if (R.wall) {
      const bt = document.createElement('canvas'); bt.width = bt.height = TILE; const bg2 = bt.getContext('2d'); bg2.imageSmoothingEnabled = false; bg2.drawImage(ART.x_brick, 0, 0, TILE, TILE);
      g.fillStyle = g.createPattern(bt, 'repeat'); g.fillRect(18, 18, w - 36, 2 * TILE - 18);
      g.fillStyle = '#c9a77a'; g.fillRect(18, 18, w - 36, 8);
      g.fillStyle = 'rgba(60,35,20,0.45)'; g.fillRect(18, 2 * TILE - 6, w - 36, 6);
    }
    for (const d of R.doors) {
      g.fillStyle = 'rgba(255,255,255,0.0)';
      if (d.side === 'N') g.fillRect((d.at - 1) * TILE, 0, TILE * 3, TILE + 20);
      if (d.side === 'S') g.fillRect((d.at - 1) * TILE, h - TILE - 20, TILE * 3, TILE + 20);
      if (d.side === 'W') g.fillRect(0, (d.at - 1) * TILE, TILE + 20, TILE * 3);
      if (d.side === 'E') g.fillRect(w - TILE - 20, (d.at - 1) * TILE, TILE + 20, TILE * 3);
    }
    const E = ROOM_EDITS[R.id]; // 관리자가 깐 타일 (16px → 32px)
    if (E && E.floor) { g.imageSmoothingEnabled = false; for (const [k, ref] of Object.entries(E.floor)) { const [x, y] = k.split(',').map(Number); if (x < R.w && y < R.h) drawSheetTile(g, ref, x * TILE, y * TILE, TILE); } }
    return c;
  }

  function roomBlocked(R, tx, ty) {
    if (tx < 0 || ty < 0 || tx >= R.w || ty >= R.h) return true;
    return R.grid[ty * R.w + tx] === 1;
  }
  function roomSpot(R, r) {
    for (let i = 0; i < 200; i++) {
      const x = 2 + ((r() * (R.w - 4)) | 0), y = 2 + ((r() * (R.h - 4)) | 0);
      if (R.grid[y * R.w + x] === 0) return [x, y];
    }
    return [R.w >> 1, R.h >> 1];
  }
  function doorInside(R, d) {
    const [x, y] = d.side === 'N' ? [d.at, 2] : d.side === 'S' ? [d.at, R.h - 3] : d.side === 'W' ? [2, d.at] : [R.w - 3, d.at];
    return [x * TILE + 16, y * TILE + 16];
  }

  let fadeT = 0;
  function enterRoom(id, fromId) {
    const R = ROOMS[id];
    const d = R.doors.find((q) => q.to === fromId) || R.doors[0];
    if (d) [player.x, player.y] = doorInside(R, d); else [player.x, player.y] = [(R.w >> 1) * TILE + 16, (R.h >> 1) * TILE + 16];
    player.scene = 'sky'; player.room = R; fadeT = 0.35; lastTerr = null; netTp = true; step.on = false;
    if (build.on) setBuild(false); // 하늘에 가면 설치 모드 자동으로 끄기
  }
  function ascend(portalTerr) {
    if (player.carry) { toast('훔친 걸 든 동안 ➔ 포털 ✋ · 걸어서 우리 저장소로'); return; }
    player.entry = portalTerr;
    player.skyLeft = SKY_LIMIT;
    enterRoom('temple', 'ground');
    toast('하늘 신전에 올라왔어요 · 여기선 싸울 수 없어요');
  }
  function descend() {
    const t = player.entry || home;
    player.scene = 'ground'; player.room = null; fadeT = 0.35; lastTerr = null; netTp = true; step.on = false; setTimeout(maybeDoomPopup, 600); // 하늘에 있는 동안 못 본 오늘의 멸망 알림
    const tp = portalOf(t) || MPRules.portalSpot(t, tileAt);
    player.x = tp[0] * TILE + 16; player.y = (tp[1] + 1) * TILE + 16;
    if (!free(player.x, player.y, null)) teleportTo(tp[0], tp[1] + 1);
    toast(`${t.name} 포털로 내려왔어요`);
  }
  function checkDoor() {
    const R = player.room;
    const v = R.grid[(player.y / TILE | 0) * R.w + (player.x / TILE | 0)];
    if (v >= 10) { const d = R.doors[v - 10]; if (d.to === 'ground') descend(); else if (!skyLinked(R, d)) enterRoom(d.to, R.id); }
  }

  // ------------------------------------------------------------ 왕궁 (나라마다 1개 · 20×20칸). 성 안뜰은 걸어 다님 · 본관 문 → 실내 'pal<나라>' (우리 나라·동맹)
  // 그림 = assets/na/bld/palace1~3.png (Lv1·2·3 = 20·24·28칸 · 부분: 바닥 · 뒤 · 본관 · 옆벽 · (Lv3 옆 망루) · 앞). 부분마다 '기준 줄'로 사람과 앞뒤를 정함 (16px 그림 → 2배)
  const PAL_ARTS = {"1":{"w":20,"h":20,"oy":12,"parts":[{"k":"floor","w":256,"h":237,"dx":32,"dy":76,"base":null},{"k":"back","w":320,"h":272,"dx":0,"dy":-31,"base":5},{"k":"keep","w":146,"h":197,"dx":87,"dy":-81,"base":7},{"k":"tree0","w":42,"h":44,"dx":35,"dy":68,"base":7},{"k":"tree1","w":39,"h":44,"dx":245,"dy":68,"base":7},{"k":"fount","w":41,"h":42,"dx":140,"dy":159,"base":13},{"k":"south","w":320,"h":139,"dx":0,"dy":170,"base":19}],"flags":[[32,-30,"back"],[288,-30,"back"],[160,-80,"keep"],[110,-30,"keep"],[209,-30,"keep"],[134,90,"keep"],[186,90,"keep"],[114,171,"south"],[206,171,"south"]],"glow":[[160,178,40,"fount"],[32,50,52,"back"],[288,50,52,"back"],[160,12,60,"keep"],[124,72,44,"keep"],[195,72,44,"keep"],[110,54,52,"keep"],[209,54,52,"keep"],[114,257,52,"south"],[206,257,52,"south"]],"torch":[[135,282],[184,282]],"brazier":[[5,7],[14,7]]},"2":{"w":24,"h":24,"oy":14,"parts":[{"k":"floor","w":320,"h":301,"dx":32,"dy":76,"base":null},{"k":"back","w":384,"h":366,"dx":0,"dy":-61,"base":5},{"k":"keep","w":178,"h":241,"dx":103,"dy":-109,"base":8},{"k":"tree0","w":45,"h":46,"dx":33,"dy":82,"base":8},{"k":"tree1","w":45,"h":48,"dx":305,"dy":80,"base":8},{"k":"fount","w":47,"h":57,"dx":169,"dy":186,"base":15},{"k":"south","w":384,"h":149,"dx":0,"dy":224,"base":23}],"flags":[[32,-42,"back"],[352,-42,"back"],[192,-108,"keep"],[128,-34,"keep"],[255,-34,"keep"],[166,106,"keep"],[218,106,"keep"],[146,225,"south"],[238,225,"south"]],"glow":[[192,218,40,"fount"],[32,44,52,"back"],[352,44,52,"back"],[192,2,60,"keep"],[159,76,44,"keep"],[139,76,44,"keep"],[224,76,44,"keep"],[244,76,44,"keep"],[128,58,52,"keep"],[255,58,52,"keep"],[146,317,52,"south"],[238,317,52,"south"]],"torch":[[167,346],[216,346]],"brazier":[[6,8],[17,8],[9,17],[14,17]]},"3":{"w":28,"h":28,"oy":16,"parts":[{"k":"floor","w":384,"h":365,"dx":32,"dy":76,"base":null},{"k":"back","w":448,"h":441,"dx":0,"dy":-72,"base":5},{"k":"keep","w":210,"h":286,"dx":119,"dy":-138,"base":9},{"k":"midW","w":41,"h":103,"dx":0,"dy":139,"base":15},{"k":"midE","w":40,"h":103,"dx":408,"dy":139,"base":15},{"k":"tree0","w":50,"h":50,"dx":31,"dy":94,"base":9},{"k":"tree1","w":49,"h":52,"dx":367,"dy":92,"base":9},{"k":"tree2","w":47,"h":51,"dx":33,"dy":301,"base":22},{"k":"tree3","w":48,"h":50,"dx":369,"dy":302,"base":22},{"k":"fount","w":53,"h":60,"dx":198,"dy":224,"base":18},{"k":"south","w":448,"h":159,"dx":0,"dy":278,"base":27}],"flags":[[32,-54,"back"],[416,-54,"back"],[224,-137,"keep"],[146,-40,"keep"],[301,-40,"keep"],[198,122,"keep"],[250,122,"keep"],[16,140,"midW"],[432,140,"midE"],[178,279,"south"],[270,279,"south"]],"glow":[[224,258,40,"fount"],[32,38,52,"back"],[416,38,52,"back"],[224,-10,60,"keep"],[187,78,44,"keep"],[161,78,44,"keep"],[260,78,44,"keep"],[286,78,44,"keep"],[146,60,52,"keep"],[301,60,52,"keep"],[178,377,52,"south"],[270,377,52,"south"]],"torch":[[199,410],[248,410]],"brazier":[[7,9],[20,9],[11,21],[16,21]]}}; // Lv1·2·3 그림 부분 (palace1~3.png)
  const PALIN_ART = {"w":17,"h":34,"sc":1,"parts":[{"k":"floor","sy":0,"w":544,"h":1088,"dx":0,"dy":0,"base":null},{"k":"throne","sy":1089,"w":60,"h":90,"dx":242,"dy":136,"base":222,"prop":"throne"},{"k":"statL","sy":1180,"w":37,"h":65,"dx":213,"dy":192,"base":254},{"k":"statR","sy":1246,"w":37,"h":65,"dx":297,"dy":192,"base":254},{"k":"chairL","sy":1312,"w":32,"h":70,"dx":194,"dy":280,"base":346},{"k":"chairR","sy":1383,"w":32,"h":70,"dx":322,"dy":280,"base":346},{"k":"grifL","sy":1454,"w":22,"h":31,"dx":230,"dy":273,"base":302},{"k":"grifR","sy":1486,"w":20,"h":31,"dx":296,"dy":273,"base":302},{"k":"tableL","sy":1518,"w":64,"h":83,"dx":84,"dy":289,"base":368,"prop":"table"},{"k":"tableR","sy":1602,"w":57,"h":83,"dx":403,"dy":289,"base":368},{"k":"palm0","sy":1686,"w":48,"h":34,"dx":24,"dy":191,"base":222},{"k":"palm1","sy":1721,"w":51,"h":31,"dx":470,"dy":194,"base":222},{"k":"palm2","sy":1753,"w":47,"h":32,"dx":27,"dy":351,"base":380},{"k":"palm3","sy":1786,"w":50,"h":32,"dx":471,"dy":351,"base":380},{"k":"palm4","sy":1819,"w":47,"h":32,"dx":25,"dy":769,"base":798},{"k":"palm5","sy":1852,"w":46,"h":32,"dx":475,"dy":769,"base":798},{"k":"palm6","sy":1885,"w":47,"h":31,"dx":25,"dy":1024,"base":1052},{"k":"palm7","sy":1917,"w":47,"h":32,"dx":472,"dy":1023,"base":1052},{"k":"urnL","sy":1950,"w":26,"h":37,"dx":37,"dy":220,"base":254},{"k":"urnR","sy":1988,"w":26,"h":37,"dx":485,"dy":220,"base":254},{"k":"pilL","sy":2026,"w":75,"h":134,"dx":177,"dy":370,"base":500},{"k":"pilR","sy":2161,"w":90,"h":134,"dx":292,"dy":370,"base":500},{"k":"stubL","sy":2296,"w":32,"h":34,"dx":178,"dy":542,"base":574},{"k":"stubR","sy":2331,"w":32,"h":34,"dx":342,"dy":542,"base":574},{"k":"cban","sy":2366,"w":102,"h":55,"dx":221,"dy":578,"base":640},{"k":"hpil0","sy":2422,"w":41,"h":134,"dx":177,"dy":796,"base":926},{"k":"hpil1","sy":2557,"w":41,"h":134,"dx":341,"dy":796,"base":926},{"k":"arch","sy":2692,"w":113,"h":46,"dx":216,"dy":662,"base":772},{"k":"knL","sy":2739,"w":32,"h":65,"dx":193,"dy":988,"base":1050},{"k":"knR","sy":2805,"w":32,"h":65,"dx":321,"dy":988,"base":1050},{"k":"lgL","sy":2871,"w":75,"h":38,"dx":67,"dy":896,"base":930},{"k":"lgR","sy":2910,"w":75,"h":38,"dx":403,"dy":896,"base":930},{"k":"bin","sy":2949,"w":25,"h":31,"dx":462,"dy":990,"base":1018,"prop":"bin"}],"enter":[8,32],"split":[21.25,21.9],"flames":[[252,78,1.0],[256,76,1.0],[264,75,1.0],[272,74,1.0],[280,75,1.0],[288,76,1.0],[292,78,1.0],[48,218,1.3],[496,218,1.3],[106,895,1.0],[442,895,1.0],[184,119,1.1],[192,119,1.1],[200,119,1.1],[344,119,1.1],[352,119,1.1],[360,119,1.1],[192,705,1.1],[200,705,1.1],[208,705,1.1],[336,705,1.1],[344,705,1.1],[352,705,1.1],[40,285,1.2],[503,285,1.2],[40,889,1.2],[503,889,1.2]],"lights":[[272,100,"chand"],[192,116,"torch"],[352,116,"torch"],[48,226,"torch"],[496,226,"torch"],[40,284,"torch"],[503,284,"torch"],[200,702,"torch"],[344,702,"torch"],[40,888,"torch"],[503,888,"torch"],[106,895,"candle"],[442,895,"candle"]],"crests":[[192,69],[352,69],[236,412],[308,412],[237,601],[307,601]],"flags":[[176,690],[368,690]],"archCrest":[272,674]}; // 12/11 왕궁 실내 (32px 그대로 · compose_palace_in2.py)
  { let y = 0; for (const A of [...Object.values(PAL_ARTS), PALIN_ART]) { y = 0; for (const q of A.parts) { q.sy = y; y += q.h + 1; } } } // 그림 안 세로 위치
  const palA = (p) => PAL_ARTS[p && p.lv] || PAL_ARTS[1], palGeo = (p) => MPRules.PALACE.of(p && p.lv), palIm = (p) => ART['x_b_palace' + (PAL_ARTS[p && p.lv] ? p.lv : 1)]; // 레벨마다 그림·칸
  const PALACES = new Map(); let PAL_PENDING = null; // nid → { nid, x, y, lv, save }
  function applyPalaces(list) {
    if (!Array.isArray(list)) return;
    if (!W || !solid || solid.length !== W * H) { PAL_PENDING = list; return; }
    const want = new Map(list.map(([nid, x, y, lv]) => [nid, { nid, x, y, lv }])); let ch = false;
    for (const [nid, p] of PALACES) { const q = want.get(nid); if (q && q.x === p.x && q.y === p.y && q.lv === p.lv) { want.delete(nid); continue; } palUnset(p); PALACES.delete(nid); ch = true; }
    for (const p of want.values()) { palSet(p); PALACES.set(p.nid, p); ch = true; }
    if (ch) invalidateChunks();
  }
  function palSet(p) { const G = palGeo(p); p.save = [];
    for (let y = 0; y < G.h; y++) for (let x = 0; x < G.w; x++) { const tx = p.x + x, ty = p.y + y; if (tx < 0 || ty < 0 || tx >= W || ty >= H) continue; const i = ty * W + tx; p.save.push([i, solid[i], noTree[i]]); if (G.grid[y * G.w + x] !== '0') solid[i] = 1; noTree[i] = 1; } } // 안뜰 칸은 원래대로 (비석·저장소가 안뜰에 있을 수 있음)
  function palUnset(p) { for (const [i, s0, n0] of p.save || []) { solid[i] = s0; noTree[i] = n0; } }
  const palAtTile = (tx, ty) => { for (const p of PALACES.values()) { const G = palGeo(p); if (tx >= p.x && ty >= p.y && tx < p.x + G.w && ty < p.y + G.h) return p; } return null; };
  const palRes = (p) => { const G = palGeo(p), H = MPRules.PALACE.of(3); return { x: p.x - (H.w - G.w) / 2, y: p.y - (H.h - G.h), w: H.w, h: H.h }; }; // 12/10 왕궁 예약 땅 = Lv3 크기 (가운데 아래 기준)
  const palResAt = (tx, ty) => { for (const p of PALACES.values()) { const r = palRes(p); if (tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h) return p; } return null; };
  const PAL_RES_T = '🏰 왕궁 예약 땅 = 설치 ✋ (왕궁이 커질 자리)';
  function drawPalaceRes(x0, x1, y0, y1) { // 예약 땅 테두리: 흐린 금색 점선 + 네 귀퉁이 '예약'
    for (const p of PALACES.values()) { const r = palRes(p), X = r.x * TILE, Y = r.y * TILE, Wp = r.w * TILE, Hp = r.h * TILE; if (X > x1 || Y > y1 || X + Wp < x0 || Y + Hp < y0) continue;
      const near = build.on || ((p.lv || 1) < 3 && Math.abs(player.x - (X + Wp / 2)) < Wp && Math.abs(player.y - (Y + Hp / 2)) < Hp); if (!near && (p.lv || 1) >= 3) continue;
      ctx.save(); ctx.globalAlpha = build.on ? 0.9 : 0.5; ctx.setLineDash([10, 8]); ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(20,12,4,0.55)'; ctx.strokeRect(X + 2, Y + 3, Wp - 4, Hp - 4); ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 2; ctx.strokeRect(X + 2, Y + 2, Wp - 4, Hp - 4); ctx.setLineDash([]);
      if (build.on) { ctx.fillStyle = 'rgba(255,200,90,0.08)'; ctx.fillRect(X, Y, Wp, Hp); }
      ctx.font = '700 12px Galmuri11, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const [cx, cy] of [[X + 34, Y + 14], [X + Wp - 34, Y + 14], [X + 34, Y + Hp - 14], [X + Wp - 34, Y + Hp - 14]]) { ctx.fillStyle = 'rgba(30,18,8,0.7)'; ctx.beginPath(); ctx.roundRect(cx - 24, cy - 9, 48, 18, 9); ctx.fill(); ctx.fillStyle = '#ffe6a8'; ctx.fillText('🏰 예약', cx, cy + 1); }
      ctx.restore(); }
  }
  const palDoorAt = (tx, ty) => { const p = palAtTile(tx, ty), G = p && palGeo(p); return p && G.grid[(ty - p.y) * G.w + (tx - p.x)] === '2' ? p : null; };
  const palMay = (nid) => MY_ADMIN || nid === MY_NID || !!(myView && (myView.allies || []).some((a) => a.id === nid));
  function palDark(c, k = 0.62) { const n = parseInt(c.slice(1), 16); return `rgb(${((n >> 16) & 255) * k | 0},${((n >> 8) & 255) * k | 0},${(n & 255) * k | 0})`; }
  function palBlit(g, im, q, ox, oy) { if (!im) return; const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im, 0, q.sy, q.w, q.h, ox + q.dx * 2, oy + q.dy * 2, q.w * 2, q.h * 2); g.imageSmoothingEnabled = pv; }
  function palFlag(g, x, y, col, t, seed) { // 성 깃발: 깃대 + 나라 색 천 (펄럭)
    g.fillStyle = '#141b1b'; g.fillRect(x - 2, y - 34, 4, 36); g.fillStyle = '#a3754e'; g.fillRect(x - 1, y - 33, 2, 34); g.fillStyle = '#ffc85c'; g.fillRect(x - 2, y - 38, 4, 4);
    const dk = palDark(col);
    for (let c = 0; c < 5; c++) { const oy = Math.round(Math.sin(t * 5 + seed + c * 0.9) * c * 0.6) * 2, h = 16 - c * 2;
      g.fillStyle = '#141b1b'; g.fillRect(x + 2 + c * 4, y - 34 + oy - 2, 4, h + 4); g.fillStyle = c % 2 ? dk : col; g.fillRect(x + 2 + c * 4, y - 34 + oy, 4, h); }
  }
  function palBrazier(g, X, Y, t, seed) { // 둥근 돌 화로 + 불 (밤에 빛) · 12/10 왕궁 그림처럼 둥글게
    g.fillStyle = 'rgba(20,16,30,0.3)'; ell(g, X + 4, Y + 2, 14, 5);
    g.fillStyle = '#2a2b3e'; ell(g, X, Y - 1, 10, 5); g.fillRect(X - 6, Y - 17, 12, 16); ell(g, X, Y - 20, 15, 7);
    g.fillStyle = '#7f8397'; ell(g, X, Y - 2, 8, 3.5); g.fillStyle = '#999daf'; g.fillRect(X - 4, Y - 16, 8, 14); g.fillStyle = '#b3b6c4'; g.fillRect(X - 4, Y - 16, 3, 14);
    g.fillStyle = '#7f8397'; ell(g, X, Y - 18, 13, 5.5); g.fillStyle = '#b3b6c4'; ell(g, X, Y - 20, 13, 5); g.fillStyle = '#cbcdd7'; ell(g, X - 4, Y - 21, 7, 2.5);
    g.fillStyle = '#383a4c'; ell(g, X, Y - 21, 9, 3); g.fillStyle = '#6b3a2a'; ell(g, X, Y - 21, 6, 2);
    pxFire(g, X, Y - 21, 2.4, 7, 2, t, seed); addLight(g, X, Y - 30, 'd_torch');
  }
  function palPart(p, q, t) { // 땅 위 왕궁 부분 하나 (깊이 정렬용 물체) · 깃발·불빛·횃불은 그 부분에 딸림
    const ox = p.x * TILE, oy = p.y * TILE, col = natColor(p.nid), A = palA(p), G = palGeo(p);
    return { x: ox + G.w / 2 * TILE, y: oy + q.base * TILE, draw: (g) => { palBlit(g, palIm(p), q, ox, oy);
      A.flags.forEach(([fx, fy, k], i) => { if (k === q.k) palFlag(g, ox + fx * 2, oy + fy * 2 + 2, col, t, i + 1); });
      for (const [gx, gy, r, k] of A.glow) if (k === q.k) addLight(g, ox + gx * 2, oy + gy * 2, 'candles', { r, a: 0.75, c: '#9fe8dc' }); // 청록 창 불빛
      if (q.k === 'south') for (const [i, [tx, ty]] of A.torch.entries()) { pxFire(g, ox + tx * 2, oy + ty * 2 + 4, 1.4, 5, 2, t, 40 + i); addLight(g, ox + tx * 2, oy + ty * 2 - 4, 'd_torch'); } } };
  }
  function palSeen(p, x0, x1, y0, y1) { const G = palGeo(p); return (p.x + G.w) * TILE > x0 && p.x * TILE < x1 && (p.y + G.h + 1) * TILE > y0 && (p.y - palA(p).oy) * TILE < y1; }
  function drawPalaceFloors(x0, x1, y0, y1) { for (const p of PALACES.values()) if (palSeen(p, x0, x1, y0, y1)) palBlit(ctx, palIm(p), palA(p).parts[0], p.x * TILE, p.y * TILE); }
  function pushPalaceParts(list, x0, x1, y0, y1, t) {
    for (const p of PALACES.values()) { if (!palSeen(p, x0, x1, y0, y1)) continue; const A = palA(p), G = palGeo(p);
      for (const q of A.parts) if (q.base != null) list.push(palPart(p, q, t));
      for (const [i, [bx, by]] of A.brazier.entries()) list.push({ x: (p.x + bx) * TILE + 16, y: (p.y + by) * TILE + 28, draw: (g, X, Y) => palBrazier(g, X, Y, t, i * 7) });
      const nm = natName(p.nid); if (palSeen(p, x0 + 200, x1 - 200, y0, y1 - 100)) list.push({ x: (p.x + G.w / 2) * TILE, y: (p.y + G.h - 1) * TILE + 30, draw: (g) => sign(g, (p.x + G.w / 2) * TILE, (p.y + G.h) * TILE + 30, p.nid === MY_NID ? '우리 왕궁' : `${nm} 왕궁`) }); }
  }
  let PALIN_GRID = null;
  function palBlit1(g, im, q) { if (!im) return; const pv = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(im, 0, q.sy, q.w, q.h, q.dx, q.dy, q.w, q.h); g.imageSmoothingEnabled = pv; } // 12/11 실내는 32px 그대로 (1배)
  function palCrests(g, q, col) { // 깃발 방패 가운데 = 나라 색 (그 부분 안에 있는 것만)
    for (const [cx, cy] of PALIN_ART.crests) { if (cx < q.dx || cx > q.dx + q.w || cy < q.dy || cy > q.dy + q.h) continue;
      g.fillStyle = col; g.fillRect(cx - 4, cy, 8, 7); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(cx - 4, cy, 8, 1); g.fillStyle = '#fbe7a6'; g.fillRect(cx - 1, cy, 2, 9); }
  }
  function palaceRoom(nid) {
    const G = MPRules.PALACE;
    if (!PALIN_GRID) { PALIN_GRID = new Uint8Array(G.inW * G.inH); for (let i = 0; i < PALIN_GRID.length; i++) { const c = G.inGrid[i]; PALIN_GRID[i] = c === 'D' ? 10 : +c; } }
    const sprites = [], col = natColor(nid);
    for (const q of PALIN_ART.parts) if (q.base != null) sprites.push({ x: q.dx + q.w / 2, y: q.base, prop: q.prop ? { pal: q.prop } : null, draw: (g) => { palBlit1(g, ART.x_b_palace_in, q); palCrests(g, q, col); } });
    return { id: 'pal' + nid, nid, kind: 'pal', inside: true, name: '왕궁', w: G.inW, h: G.inH, grid: PALIN_GRID, doors: [], sprites, sec: null };
  }
  function enterPalace(p) {
    if (player.carry) { toast('훔친 걸 든 동안 ➔ 왕궁 ✋'); return; }
    if (!palMay(p.nid)) { toast(`🏰 ${natName(p.nid)} 왕궁 ➔ 그 나라·동맹만 들어가요`); return; }
    if (build.on) setBuild(false);
    const G = MPRules.PALACE; player.scene = 'inside'; player.room = palaceRoom(p.nid); player.x = G.enter[0] * TILE + 16; player.y = G.enter[1] * TILE + 16; player.face = 1;
    fadeT = 0.35; lastTerr = null; netTp = true; step.on = false; hold.on = false; SND.play('open');
  }
  function roomDoorFront(R) { if (!R) return null; if (R.nb) return nbDoorFront(R); if (R.kind === 'pal') { const p = PALACES.get(R.nid), G = p && palGeo(p); return p ? { x: (p.x + G.door[0]) * TILE + 16, y: (p.y + G.door[1] + 1) * TILE + 16 } : null; } return shopDoorFront(R.k); }
  function drawPalaceIn(t) { // 12/11 위 = 왕좌의 방 · 아래 = 현관 홀 (한 장 · 아치 통로로 이어짐). 방마다 카메라 따로 + 넘어갈 때 살짝 어두워짐
    const R = player.room, RW = R.w * TILE, RH = R.h * TILE, A = PALIN_ART, col = natColor(R.nid), dk = palDark(col);
    if (R.sec == null) R.sec = player.y < A.split[0] * TILE ? 0 : 1;
    else if (R.sec === 1 && player.y < A.split[0] * TILE) { R.sec = 0; fadeT = Math.max(fadeT, 0.25); lastTerr = null; }
    else if (R.sec === 0 && player.y > A.split[1] * TILE) { R.sec = 1; fadeT = Math.max(fadeT, 0.25); lastTerr = null; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#0a0709'; ctx.fillRect(0, 0, vw, vh);
    const z = zoom * INZ, sw = vw / z, sh = vh / z, top = R.sec ? 20 * TILE : -TILE, bot = R.sec ? RH + 40 : 22.5 * TILE;
    const camX = Math.round(RW + 64 <= sw ? RW / 2 - sw / 2 : Math.max(-32, Math.min(RW + 32 - sw, player.x - sw / 2)));
    const camY = Math.round(bot - top <= sh ? (top + bot) / 2 - sh / 2 : Math.max(top, Math.min(bot - sh, player.y - 40 - sh / 2)));
    ctx.setTransform(dpr * z, 0, 0, dpr * z, -camX * dpr * z, -camY * dpr * z); skyCam.x = camX; skyCam.y = camY;
    { const gr = ctx.createLinearGradient(0, RH, 0, RH + 70); gr.addColorStop(0, 'rgba(255,226,160,0.45)'); gr.addColorStop(1, 'rgba(255,226,160,0)'); ctx.fillStyle = gr; ctx.fillRect(7 * TILE, RH, 3 * TILE, 70); } // 문 밖 빛
    palBlit1(ctx, ART.x_b_palace_in, A.parts[0]); palCrests(ctx, A.parts[0], col);
    for (const [x, y] of A.flags) { // 현관 홀 큰 깃발 (나라 색)
      ctx.fillStyle = '#1c0e06'; ctx.fillRect(x - 14, y - 2, 28, 6); ctx.fillRect(x - 12, y + 2, 24, 50);
      ctx.fillStyle = col; ctx.fillRect(x - 10, y + 2, 20, 42); ctx.fillStyle = dk; ctx.fillRect(x + 4, y + 2, 6, 42); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - 10, y + 2, 4, 42);
      ctx.fillStyle = '#1c0e06'; ctx.beginPath(); ctx.moveTo(x - 12, y + 44); ctx.lineTo(x, y + 54); ctx.lineTo(x + 12, y + 44); ctx.fill(); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x - 10, y + 44); ctx.lineTo(x, y + 51); ctx.lineTo(x + 10, y + 44); ctx.fill();
      ctx.fillStyle = '#ecca72'; ctx.fillRect(x - 4, y + 16, 8, 8); ctx.fillRect(x - 1, y + 12, 2, 16); ctx.fillRect(x - 8, y + 19, 16, 2); ctx.fillStyle = '#b08832'; ctx.fillRect(x - 14, y - 2, 28, 2); }
    { const [x, y] = A.archCrest; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); } // 아치 머리 문장
    A.flames.forEach(([x, y, s], i) => pxFire(ctx, x, y + 1, s, s > 1.2 ? 6 : 4, 1, t, 70 + i * 3));
    for (const [x, y, k] of A.lights) addLight(ctx, x, y, k === 'chand' ? 'candles' : k === 'candle' ? 'candles' : 'd_torch', k === 'chand' ? { r: 210, a: 0.9 } : k === 'candle' ? { r: 70, a: 0.6 } : { r: 120, a: 0.85 });
    if (Math.sin(t * 1.9) > 0.75) { ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(98, 100, 2, 2); ctx.fillRect(446, 112, 2, 2); ctx.fillRect(106, 708, 1, 1); } // 창밖 별 반짝
    const list = R.sprites.slice(); for (const b of others('inside', R)) list.push(b); list.push(player); drawActors(list, t);
    { const a = R.sec ? 17 * TILE : 21 * TILE, b = R.sec ? 18.5 * TILE : 22 * TILE, gr = ctx.createLinearGradient(0, a, 0, b); // 다른 방은 까맣게 (통로 끝은 흐리게)
      gr.addColorStop(0, R.sec ? 'rgba(10,7,9,1)' : 'rgba(10,7,9,0)'); gr.addColorStop(1, R.sec ? 'rgba(10,7,9,0)' : 'rgba(10,7,9,1)');
      ctx.fillStyle = '#0a0709'; if (R.sec) ctx.fillRect(camX - 10, camY - 10, sw + 20, a - camY + 10); else ctx.fillRect(camX - 10, b, sw + 20, camY + sh - b + 10);
      ctx.fillStyle = gr; ctx.fillRect(camX - 10, a, sw + 20, b - a); }
    moodGrade();
    if (player.y > (R.h - 4) * TILE) { ctx.font = `700 12px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(43,35,64,0.75)'; ctx.fillRect(RW / 2 - 40, RH + 10, 80, 18); ctx.fillStyle = '#fff8e0'; ctx.fillText('▼ 나가기', RW / 2, RH + 19); }
  }
  // ------------------------------------------------------------ 나라 건물 (12/10 밤 10) · 방 '<k><나라 id>' · 실내 = 26~36칸 (12/11 크게 · 선생님: "여러 명이 쓰니까 큼직하게" · "실내 더 크게")
  // sto 제작소(= 나라 저장소 · 저장소 입구로 · 우리 나라만, 방 'sto<나라>') · 중립 마을 frg 대장간 · pot 물약제작소 · trn 훈련소 · bld 건축 상점 (누구나, 방 '<k><광장 번호>')
  // 실내 = assets/na/bld/<k>_in.png (코드로 그림: tools/sprites/nbld/compose_nbld.py) · 바깥 = 선생님 그림 <k>_out.png (cut_user_bld.py) · 정보 = nbld_art.js
  const NBA = window.NBLD_ART || { in: {}, out: {} };
  const NB_GRID = {}; let STO_FROM = null, MY_ENH = 0; // STO_FROM = 들어온 저장소 입구 칸 (입구가 여러 개일 수 있음)
  const NB_LBL = { bench: '🔨 제작대', chest: '📦 나라 상자', anvil: '⚒ 모루', cauldron: '⚗ 가마솥' };
  const NB_SUB = { sto: '🔨 제작대 = 건축 자재 · 📦 나라 상자 = 저장소 · 아래 문 ➔ 밖', frg: '⚒ 모루 = 강화 · 🔨 작업대 · 볼트 = 무기 · 아래 문 ➔ 밖', pot: '⚗ 가마솥 = 물약 · 플로라 = 씨앗·작물 · 아래 문 ➔ 밖', trn: '🎯 허수아비 R = 경험치 (하루 한도) · 아래 문 ➔ 밖', bld: '🧱 아라엘 = 바닥·방벽·덫 · 🔨 작업대 · 아래 문 ➔ 밖' };
  const nbInfo = (k) => (k === 'sto' ? { name: '제작소', icon: '🔨' } : MPRules.NBLD[k]);
  const nbMay = (k, nid) => k !== 'sto' || MY_ADMIN || nid === MY_NID; // 제작소 = 우리 나라만 · 마을 건물 = 누구나
  const DMY = new Map(), NB_NUMS = []; // 허수아비 번호 → 맞은 때 (흔들림) · 실내에 뜨는 숫자 { x, y, t0, text, col }
  const dmyShake = (i) => { const t0 = DMY.get(i); if (!t0) return 0; const e = (performance.now() - t0) / 1000; return e > 0.45 ? 0 : Math.round(Math.sin(e * 42) * (1 - e / 0.45)) * 2; };
  function onDrank(m) { toast(m.text); SND.play('coin'); if (m.mana != null) { MANA.v = m.mana; MANA.at = Date.now(); } if (m.buff) { BUFF[m.buff] = performance.now() + (m.ms || 0); if (m.mul) BUFF[m.buff + 'Mul'] = m.mul; } }
  const POTFX = []; // 던진 물약 자리: { k: heal·poison·revive, x, y, r, t0, ms }
  function drawPotFx() { const now = performance.now(); for (let i = POTFX.length - 1; i >= 0; i--) { const f = POTFX[i], k = (now - f.t0) / f.ms; if (k >= 1) { POTFX.splice(i, 1); continue; }
    const col = { heal: '120,240,150', poison: '170,90,230', revive: '255,220,110' }[f.k] || '255,255,255', grow = Math.min(1, k * 4), a = f.k === 'poison' ? 0.32 * (1 - k * 0.6) : 0.45 * (1 - k);
    ctx.fillStyle = `rgba(${col},${a})`; ctx.beginPath(); ctx.ellipse(f.x, f.y, f.r * grow, f.r * grow * 0.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = `rgba(${col},${Math.min(1, a * 2)})`; ctx.lineWidth = 2; ctx.stroke();
    if (f.k === 'poison') for (let b = 0; b < 6; b++) { const ph = ((now / 900) + b / 6) % 1, ang = b * 1.7 + f.t0; ctx.fillStyle = `rgba(${col},${0.6 * (1 - ph)})`; ctx.beginPath(); ctx.arc(f.x + Math.cos(ang) * f.r * 0.55, f.y + Math.sin(ang) * f.r * 0.3 - ph * 18, 3 + ph * 3, 0, Math.PI * 2); ctx.fill(); }
    else for (let b = 0; b < 8; b++) { const ang = b / 8 * Math.PI * 2, rr = f.r * grow * 0.8; ctx.fillStyle = `rgba(255,255,255,${0.8 * (1 - k)})`; ctx.fillRect(f.x + Math.cos(ang) * rr - 1, f.y + Math.sin(ang) * rr * 0.6 - k * 24 - 1, 3, 3); } } }
  function onDmy(m) { // 허수아비 맞음: 흔들림 + 피해 숫자
    if (!inTrnRoom()) return; const now = performance.now();
    for (const h of m.hits || []) { const p = MPRules.TRN_DUMMY[h.i]; if (!p) continue; DMY.set(h.i, now); NB_NUMS.push({ x: (p[0] + 0.5) * TILE + (Math.random() * 10 - 5), y: (p[1] + 1) * TILE - 60, t0: now, text: h.crit ? `${h.dmg}!` : `-${h.dmg}`, col: h.crit ? '#ffd34d' : '#ffffff', big: !!h.crit }); }
    if ((m.hits || []).length && m.a === myId) SND.play('smack');
  }
  function nbRoom(k, nid) {
    const A = NBA.in[k]; if (!A) return null;
    if (!NB_GRID[k]) { const g = new Uint8Array(A.w * A.h); for (let i = 0; i < g.length; i++) { const c = A.grid[i]; g[i] = c === 'D' ? 10 : +c; } NB_GRID[k] = g; }
    const sprites = [];
    for (const q of A.parts) { if (q.base == null) continue; const m = /^(chest|dummy)(\d+)$/.exec(q.k), fi = m && m[1] === 'chest' ? +m[2] : -1, di = m && m[1] === 'dummy' ? +m[2] : -1;
      sprites.push({ x: (q.dx + q.w / 2) * 2, y: q.base * TILE - 2, draw: (g) => { palBlit(g, ART['x_b_' + k + '_in'], q, di >= 0 ? dmyShake(di) : 0, 0); if (fi >= 0 && A.flags[fi]) stoCloth(g, nid, A.flags[fi]); } }); }
    for (const [tx, ty, who] of A.npc || []) { const N = NPCS[who]; if (!N) continue; const x = tx * TILE, y = (ty + 1) * TILE - 4; sprites.push({ x, y, prop: { npc: who }, draw: (g, X, Y) => { drawAngel(g, N.ch, X, Y - 2); npcName(g, X, Y - 46, who, false); } }); } // 상점 NPC (하늘 상점가에서 옮김)
    return { id: k + nid, nid, kind: k, nb: true, inside: true, name: nbInfo(k).name, w: A.w, h: A.h, grid: NB_GRID[k], doors: [], sprites, A };
  }
  function stoCloth(g, nid, f) { // 나라 상자 위 나라 색 천 (둥근 끝 깃발)
    const x = f[0] * TILE, y = f[1] * TILE + 6, col = natColor(nid), dk = palDark(col);
    g.fillStyle = '#141b1b'; g.fillRect(x - 13, y - 1, 26, 4); g.beginPath(); g.roundRect(x - 11, y + 1, 22, 20, [0, 0, 11, 11]); g.fill();
    g.fillStyle = col; g.beginPath(); g.roundRect(x - 9, y + 1, 18, 17, [0, 0, 9, 9]); g.fill(); g.fillStyle = dk; g.fillRect(x + 3, y + 1, 6, 12);
    g.fillStyle = '#ffc85c'; g.beginPath(); g.arc(x, y + 9, 3, 0, Math.PI * 2); g.fill(); g.fillStyle = '#d68a3a'; g.fillRect(x - 13, y - 1, 26, 2);
  }
  function storeDoorFront(nid) { const list = []; for (const [i, n] of STORE_AT) if (n === nid) list.push(i); const i = list.includes(STO_FROM) ? STO_FROM : list[0]; return i == null ? null : { x: (i % W) * TILE + 16, y: (Math.floor(i / W) + 1) * TILE + 24 }; }
  function nbDoorFront(R) { return R.kind === 'sto' ? storeDoorFront(R.nid) : townDoorFront(R.kind, R.nid); }
  function enterNb(k, nid, i) {
    const I = nbInfo(k);
    if (player.carry) { toast(k === 'sto' ? '훔친 걸 든 동안 ➔ 들어가기 ✋ · 입구에서 E = 넣기' : '훔친 걸 든 동안 ➔ 들어가기 ✋'); return; }
    if (k === 'sto' && !nbMay(k, nid)) { toast(`🔨 ${natName(nid)} 제작소 ➔ 그 나라만 들어가요`); return; } // 마을 건물 = 누구나
    const R = nbRoom(k, nid); if (!R) return;
    if (build.on) setBuild(false);
    if (k === 'sto') STO_FROM = i;
    player.scene = 'inside'; player.room = R; player.x = R.A.enter[0] * TILE + 16; player.y = R.A.enter[1] * TILE + 16; player.face = 1;
    fadeT = 0.35; lastTerr = null; netTp = true; step.on = false; hold.on = false; SND.play('open');
  }
  function nbStation() { // 실내에서 가장 가까운 쓰는 곳 (제작대·상자·모루·가마솥 · 허수아비는 안내만)
    const R = player.room; let best = null, bd = 1e9;
    for (const s of R.A.st) { const sx = s.x * TILE, sy = s.y * TILE, dx = Math.abs(player.x - sx), dy = player.y - sy, rx = s.k === 'bench' ? 84 : s.k === 'dummy' ? 40 : 52;
      if (dx > rx || dy < -16 || dy > 44) continue; const d = dx + Math.abs(dy - 14); if (d < bd) { bd = d; best = s; } }
    if (!best) return null;
    if (best.k === 'bench') return { kind: 'bench', text: '🔨 제작대 · 조합해서 만들기 (건축 자재)' };
    if (best.k === 'chest') return { kind: 'store', text: '📦 나라 상자 · 저장소 보기' };
    if (best.k === 'anvil') return { kind: 'anvil', text: `⚒ 모루 · 강화 +${MY_ENH} ➔ +${Math.min(MPRules.ENH.max, MY_ENH + 1)}` };
    if (best.k === 'cauldron') return { kind: 'cauldron', text: '⚗ 가마솥 · 물약 만들기' };
    return { kind: 'info', text: '🎯 허수아비 · 도구 들고 R = 때리기 (경험치)' };
  }
  function drawNbIn(t) {
    const R = player.room, A = R.A, RW = R.w * TILE, RH = R.h * TILE, DX = A.door[0] * TILE, DW = (A.door[1] - A.door[0] + 1) * TILE;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#100c14'; ctx.fillRect(0, 0, vw, vh);
    const z = zoom * INZ, sw = vw / z, sh = vh / z; // 12/11 실내 = 꾸미기 가게·왕궁처럼 1.5배 · 카메라가 사람을 따라감 (방 끝에서 멈춤 · 아래는 문 빛까지)
    const camX = Math.round(RW + 32 <= sw ? RW / 2 - sw / 2 : Math.max(-24, Math.min(RW + 24 - sw, player.x - sw / 2)));
    const camY = Math.round(RH + 80 <= sh ? RH / 2 - sh / 2 + 16 : Math.max(-32, Math.min(RH + 56 - sh, player.y - 40 - sh / 2)));
    ctx.setTransform(dpr * z, 0, 0, dpr * z, -camX * dpr * z, -camY * dpr * z); skyCam.x = camX; skyCam.y = camY;
    { const gr = ctx.createLinearGradient(0, RH, 0, RH + 70); gr.addColorStop(0, 'rgba(255,236,170,0.5)'); gr.addColorStop(1, 'rgba(255,236,170,0)'); ctx.fillStyle = gr; ctx.fillRect(DX, RH - 4, DW, 74); } // 문 밖 빛
    const im = ART['x_b_' + R.kind + '_in']; if (im) palBlit(ctx, im, A.parts[0], 0, 0); else { ctx.fillStyle = '#6a4e36'; ctx.fillRect(0, 0, RW, RH); }
    for (const [i, [lx, ly]] of A.lamps.entries()) { pxFire(ctx, lx * 2, ly * 2 + 4, 1, 2, 2, t, 80 + i); addLight(ctx, lx * 2, ly * 2, 'd_lantern', { r: 170 }); } // 벽 등불
    for (const [i, [gx, gy, r, c]] of A.glow.entries()) { // 가마 불 · 가마솥 빛
      if (R.kind === 'frg') { pxFire(ctx, gx * 2, gy * 2 + 6, 3, 8, 2, t, 90 + i); addLight(ctx, gx * 2, gy * 2 - 10, 'd_torch', { r: r * 1.6, c }); }
      else { addLight(ctx, gx * 2, gy * 2, 'candles', { r: r * 1.4, a: 0.7, c }); for (let k = 0; k < 3; k++) { const p = (t * 0.8 + k / 3 + i * 0.37) % 1; ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - p)})`; ctx.beginPath(); ctx.arc(gx * 2 - 8 + k * 8 + Math.sin(p * 6 + k) * 2, gy * 2 - 4 - p * 22, 2 + p * 1.5, 0, Math.PI * 2); ctx.fill(); } }
    }
    const list = R.sprites.slice(); for (const b of others('inside', R)) list.push(b); list.push(player); drawActors(list, t);
    ctx.font = `700 11px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; // 이름표 (가까이 가면 M 안내가 대신)
    { const seen = new Set(); for (const s of A.st) { const L = NB_LBL[s.k]; if (!L) continue; if (near && Math.abs(player.x - s.x * TILE) < 90 && Math.abs(player.y - s.y * TILE) < 50) continue; const key = s.k + Math.round(s.y); if (s.k === 'chest' && seen.has(key)) continue; seen.add(key);
      const lx = s.x * TILE, ly = (s.y - 2.85) * TILE, w2 = ctx.measureText(L).width + 14; ctx.fillStyle = 'rgba(30,20,12,0.72)'; ctx.beginPath(); ctx.roundRect(lx - w2 / 2, ly - 9, w2, 18, 9); ctx.fill(); ctx.fillStyle = '#ffe6a8'; ctx.fillText(L, lx, ly + 1); } }
    { const now = performance.now(); for (let i = NB_NUMS.length - 1; i >= 0; i--) { const n = NB_NUMS[i], e = (now - n.t0) / 900; if (e >= 1) { NB_NUMS.splice(i, 1); continue; } // 허수아비 피해 · 경험치 숫자
      ctx.globalAlpha = Math.min(1, 2.4 * (1 - e)); ctx.font = `700 ${n.big ? 16 : 13}px ${PFONT}`; ctx.lineWidth = 3; ctx.strokeStyle = '#1a1014'; ctx.strokeText(n.text, n.x, n.y - e * 34); ctx.fillStyle = n.col; ctx.fillText(n.text, n.x, n.y - e * 34); ctx.globalAlpha = 1; } }
    moodGrade(); nightTint(1, 0.3 + 0.3 * darkAmt(), 0.58);
    if (player.y > (R.h - 3) * TILE) { ctx.font = `700 12px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(43,35,64,0.75)'; ctx.fillRect(DX + DW / 2 - 40, RH + 14, 80, 18); ctx.fillStyle = '#fff8e0'; ctx.fillText('▼ 나가기', DX + DW / 2, RH + 23); }
  }
  // ---- 땅 위 마을 건물 (TOWNB · placeBuildings) · 바닥 칸은 못 지나감 · 문 앞에서 M = 들어가기 (또는 문으로 걸어 들어감)
  const townTop = (b) => (b.k === 'shop' ? MPRules.TOWN_SHOP : MPRules.NBLD[b.k]).top;
  function chimSmoke(g, x, y, t) { for (let i = 0; i < 5; i++) { const p = (t * 0.3 + i / 5) % 1, r = 4 + p * 10; g.fillStyle = `rgba(206,204,214,${(0.42 * (1 - p)).toFixed(3)})`; g.beginPath(); g.arc(x + Math.sin(p * 4 + i) * 5 + p * 12, y - p * 70, r, 0, Math.PI * 2); g.fill(); } }
  function pushTownParts(list, x0, x1, y0, y1, t) {
    for (const b of TOWNB) { if ((b.x + b.w + 1) * TILE < x0 || (b.x - 1) * TILE > x1 || (b.yb + 2) * TILE < y0 || (b.y - townTop(b) - 1) * TILE > y1) continue; const M = NBA.out[b.k]; if (!M) continue;
      list.push({ x: (b.x + b.w / 2) * TILE, y: (b.yb + 1) * TILE, draw: (g) => { drawUserBld(g, b.k, b.x, b.yb);
        const ix = b.x * TILE + M.dx, iy = (b.yb - M.h + 1) * TILE + M.dy; if (M.smoke) chimSmoke(g, ix + M.smoke[0] * M.sc, iy + M.smoke[1] * M.sc, t);
        if (b.k === 'shop') { addLight(g, b.dx * TILE, (b.yb - 1) * TILE + 20, 'd_lantern', { r: 80, a: 0.55 }); sign(g, b.dx * TILE, iy - 6, '👒 꾸미기 가게'); }
        else { const D = MPRules.NBLD[b.k]; addLight(g, b.dx * TILE, b.yb * TILE + 8, 'd_lantern', { r: 70, a: 0.5 }); sign(g, b.dx * TILE, iy - 6, `${D.icon} ${D.name}`); } } }); }
  }
  // ---- 모루 (강화) · 가마솥 (물약) 창
  const NBW = { mode: null, n: 1 };
  const invN = (id) => MPRules.invCount(MY_INV, id);
  function needRow(mats, mul = 1) { return Object.entries(mats).map(([id, v]) => { const n = v * mul, h = invN(id); return `<span class="${h >= n ? 'okC' : 'noC'}">${esc(MPRules.MATS[id] ? MPRules.MATS[id].name : id)} ${h}/${n}</span>`; }).join(' · '); }
  function openNb(mode) { NBW.mode = mode; renderNb(); $('nbBox').hidden = false; }
  function renderNb() {
    const E = MPRules.ENH; let h = '';
    if (NBW.mode === 'enh') {
      const lv = MY_ENH, max = lv >= E.max, cost = max ? null : E.cost(lv), okAll = cost && Object.entries(cost).every(([id, v]) => invN(id) >= v);
      $('nbTitle').textContent = '⚒ 모루 · 도구 강화';
      h += `<div class="enhLv"><b>+${lv}</b>${max ? '' : ` ➔ <b>+${lv + 1}</b>`}</div><p class="msg">공격 ×${MPRules.enhMul(lv).toFixed(2)}${max ? ' (가장 셈)' : ` ➔ ×${MPRules.enhMul(lv + 1).toFixed(2)}`} · 직업을 바꿔도 그대로</p>`;
      if (!max) h += `<div class="row"><span>성공 ${Math.round(E.rate[lv] * 100)}% · 실패해도 안 내려감 (재료만 사라짐)<br>${needRow(cost)}</span><button id="nbGo" ${okAll ? '' : 'disabled'}>⚒ 강화</button></div>`;
      h += `<div class="enhBar">${Array.from({ length: E.max }, (_, i) => `<span class="${i < lv ? 'on' : ''}">${i + 1}</span>`).join('')}</div>`;
      const MJ = MPRules.JOBS.mechanic, mst = MY_JOB === 'mechanic' ? MY_JS : 0; // 던전 터렛 (누구나 · 정비공 = 더 셈)
      h += `<div class="tuSec">🏹 던전 터렛 만들기</div><p class="msg">우리 비석 던전에 들고 R = 놓기 · 노란 구역·파란 모서리 밖 · 던전마다 ${MPRules.TUR.max}개${mst ? ` · 🔧 ${esc(MJ.stage[mst - 1])}: ${esc(MJ.now[mst - 1].replace(/^.*?터렛: /, ''))}` : ' · 🔧 정비공이 놓으면 더 세고, 부서지면 고쳐요'}</p>`;
      for (const [id, T] of Object.entries(MPRules.TURRET)) { const can = !T.job || (MY_JOB === T.job && MY_JS >= (T.st || 1)), ok = can && Object.entries(T.mats).every(([m, v]) => invN(m) >= v);
        h += `<div class="row tuRow${can ? '' : ' lock'}"><canvas class="tuIc" data-tuic="${id}" width="88" height="88"></canvas><span><b>${esc(T.name)}</b> <small>${esc(T.desc)}</small><br>${can ? needRow(T.mats) : `🔒 ${esc(MPRules.JOBS[T.job].stage[(T.st || 1) - 1])}부터`}</span><button data-tu="${id}" ${ok ? '' : 'disabled'}>🔨 만들기</button></div>`; }
    } else {
      $('nbTitle').textContent = '⚗ 가마솥 · 물약 만들기';
      h += `<div class="seg nbN">${[1, 5, 10].map((n) => `<button data-nbn="${n}" class="${NBW.n === n ? 'on' : ''}">×${n}</button>`).join('')}</div>`;
      const AJ = MPRules.JOBS.alchemist, al = MY_JOB === 'alchemist' ? MY_JS : 0, cut = al ? AJ.potCut[al - 1] : 0, per = al ? AJ.potN[al - 1] : 1; // 연금술사: 재료 줄이기 · 한 번에 여러 개
      const need = (mats) => Object.fromEntries(Object.entries(mats).map(([m, v]) => [m, Math.max(1, Math.ceil(v * NBW.n * (1 - cut) - 1e-9))]));
      if (al) h += `<p class="msg">⚗ ${esc(AJ.stage[al - 1])}: 재료 −${Math.round(cut * 100)}% · 한 번에 ${per}개 · 효과 ×${AJ.potFx[al - 1]}</p>`;
      for (const [id, P] of Object.entries(MPRules.POTIONS)) { const can = !P.job || (MY_JOB === P.job && MY_JS >= (P.st || 1)), nd = need(P.mats), okAll = can && Object.entries(nd).every(([m, v]) => invN(m) >= v);
        h += `<div class="row${can ? '' : ' lock'}"><span><b>${esc(P.name)}</b> <small>${esc(P.desc)}</small><br>${can ? needRow(nd) : `🔒 ${esc(MPRules.JOBS[P.job].stage[(P.st || 1) - 1])}부터`}</span><button data-brew="${id}" ${okAll ? '' : 'disabled'}>만들기 ×${NBW.n * per}</button></div>`; }
      h += `<p class="note">물약 ➔ 도구칸에 놓고 R = 마시기${al ? ' · 회복 물약은 앞에 던져 우리 편 모두 회복' : ''}</p>`;
    }
    $('nbBody').innerHTML = h;
    if ($('nbGo')) $('nbGo').onclick = () => { if (netOn) ws.send(JSON.stringify({ t: 'enh' })); SND.play('place'); };
    for (const b of $('nbBody').querySelectorAll('[data-nbn]')) b.onclick = () => { NBW.n = +b.dataset.nbn; renderNb(); };
    for (const c of $('nbBody').querySelectorAll('[data-tuic]')) tuIcon(c.getContext('2d'), c.dataset.tuic, c.width, c.height);
    for (const b of $('nbBody').querySelectorAll('[data-tu]')) b.onclick = () => { if (netOn) ws.send(JSON.stringify({ t: 'tuCraft', id: b.dataset.tu })); SND.play('place'); };
    for (const b of $('nbBody').querySelectorAll('[data-brew]')) b.onclick = () => { if (netOn) ws.send(JSON.stringify({ t: 'brew', id: b.dataset.brew, n: NBW.n })); SND.play('place'); };
  }
  // ------------------------------------------------------------ 수식 던전 (장면 'dungeon', 방 'dg<땅 번호>') · 서버가 넣고(dgEnter) 빼 줌(dgLeave)
  // 미로 49×49 (길 2칸) = rules.js dungeonMaze (비석마다 고정): 0 바닥 · 1 벽 · 2 노란 구역 · 3 파란 모서리 · 4 노란 구역 문
  // 지하는 어두움 (좀비고 느낌): 내 둘레 횃불 · 벽 횃불 · 노란 구역 · 파란 모서리 · 수정 · 조각만 빛남. 그림은 모두 코드 (닌자 어드벤처 돌 색)
  const DGS = { tid: -1, name: '', nation: '', color: '#9b7cff', cap: false, hp: 0, max: 1, target: 0, tEnd: 0, pieces: new Map(), bag: [], bagMax: 6, side: null, ySec: 30, inY: false, yEnd: 0, board: null, fx: [], hitAt: 0, fireAt: 0, hudSig: '', tur: new Map(), tuPop: new Map() }; // tur = 던전 터렛 (id → 서버 정보 + 움직임)
  const DGC = new Map(); // 땅 번호 → { M, cv, torches } (미로 그림은 한 번만)
  function dgArt(tid) {
    let A = DGC.get(tid); if (A) return A;
    const M = MPRules.dungeonMaze(MPRules.dgSeed(tid)), N = M.N, cv = document.createElement('canvas'); cv.width = cv.height = N * TILE;
    const g = cv.getContext('2d'), at = (x, y) => MPRules.dgCell(M, x, y), wall = (x, y) => at(x, y) === 1, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, torches = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = at(x, y), X = x * TILE, Y = y * TILE, h = hash(x, y, tid);
      if (v === 1) continue;
      if (v === 2 || v === 4) { // 노란 구역: 금빛 돌판 (체크무늬)
        R((x + y) % 2 ? '#7e6128' : '#937130', X, Y, TILE, TILE); R('#b08a3c', X, Y, TILE, 2); R('#b08a3c', X, Y, 2, TILE); R('#4f3a14', X, Y + TILE - 2, TILE, 2); R('#4f3a14', X + TILE - 2, Y, 2, TILE);
        if (h < 0.25) R('#5e4618', X + 6 + (((h * 97) | 0) % 16), Y + 12, 6, 2);
        if (v === 4) { R('#3b2a10', X, Y + 13, TILE, 6); R('#c9a24a', X, Y + 14, TILE, 2); for (let k = 2; k < TILE; k += 8) R('#ffd76a', X + k, Y + 14, 3, 2); } // 문턱
      } else if (v === 3) { // 파란 모서리 (공격하는 나라가 들어오는 곳)
        R((x + y) % 2 ? '#283d68' : '#2f4878', X, Y, TILE, TILE); R('#4766a0', X, Y, TILE, 2); R('#4766a0', X, Y, 2, TILE); R('#17233f', X, Y + TILE - 2, TILE, 2); R('#17233f', X + TILE - 2, Y, 2, TILE);
      } else { // 12/10 "던전 이상": 바닥이 벽돌 무늬라 벽 앞면과 구분이 안 됨 → 둥근 자갈 바닥 (칸마다 자갈 2×2 · 위치·크기 흔들림 · 가끔 큰 돌 하나) + 이끼 · 뼛조각
        R('#1d1815', X, Y, TILE, TILE); // 자갈 사이 틈
        const big = h > 0.78 && h < 0.86, stones = big ? [[16, 16, 13, 12]] : [[8, 8], [24, 8], [8, 24], [24, 24]].map(([cx, cy], k) => { const j1 = hash(x * 4 + k, y, tid + 5), j2 = hash(x, y * 4 + k, tid + 6); return [cx + Math.round((j1 - 0.5) * 4) * 1, cy + Math.round((j2 - 0.5) * 4), 6 + (j1 > 0.5 ? 1 : 0), 5 + (j2 > 0.6 ? 1 : 0)]; });
        for (const [k, [cx, cy, rx, ry]] of stones.entries()) { const tone = hash(x * 7 + k, y * 3, tid + 9), C0 = tone < 0.33 ? '#4b4139' : tone < 0.66 ? '#544840' : '#463d35';
          for (let yy = -ry; yy < ry; yy += 2) { const f = 1 - ((yy + 1) / ry) ** 2, hw = Math.max(1, Math.round(rx * Math.sqrt(Math.max(0, f)) / 2) * 2); R(yy < -ry + 3 ? '#625549' : yy >= ry - 3 ? '#3a312b' : C0, X + cx - hw, Y + cy + yy, hw * 2, 2); } }
        if (h > 0.92) { R('#2f4a35', X + 4, Y + 14, 6, 2); R('#456c4c', X + 5, Y + 14, 2, 2); }
        else if (h < 0.05) { R('#d8ccb6', X + 14, Y + 15, 4, 2); R('#d8ccb6', X + 17, Y + 13, 2, 2); }
      }
      if (wall(x, y - 1)) { const gr = g.createLinearGradient(0, Y, 0, Y + 14); gr.addColorStop(0, 'rgba(6,4,12,0.6)'); gr.addColorStop(1, 'rgba(6,4,12,0)'); g.fillStyle = gr; g.fillRect(X, Y, TILE, 14); } // 벽 아래 그림자
      if (wall(x - 1, y)) R('rgba(6,4,12,0.32)', X, Y, 5, TILE);
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { if (!wall(x, y)) continue;
      const X = x * TILE, Y = y * TILE, face = y < N - 1 && !wall(x, y + 1), top = face ? 14 : TILE;
      R('#121019', X, Y, TILE, top); // 벽 윗면 (아주 어둡게 → 길과 또렷이 갈림)
      if (hash(x, y, tid + 3) < 0.3) R('#1a1722', X + 6 + ((hash(x, y, 9) * 14) | 0), Y + 4, 6, 4);
      if (y > 0 && !wall(x, y - 1)) { R('#0a0810', X, Y, TILE, 1); R('#8e86a8', X, Y + 1, TILE, 2); } // 바닥과 닿는 테두리 (밝은 돌 테)
      if (x > 0 && !wall(x - 1, y)) { R('#0a0810', X, Y, 1, top); R('#625b78', X + 1, Y, 2, top); }
      if (x < N - 1 && !wall(x + 1, y)) { R('#0a0810', X + TILE - 1, Y, 1, top); R('#4c4660', X + TILE - 3, Y, 2, top); }
      if (face) { // 앞면 벽돌
        R('#0e0c14', X, Y + 14, TILE, 2); R('#545064', X, Y + 16, TILE, 16); R('#6c6880', X, Y + 16, TILE, 1);
        R('#36333f', X, Y + 23, TILE, 1); R('#33353f', X + (x % 2 ? 9 : 22), Y + 16, 1, 7); R('#33353f', X + (x % 2 ? 25 : 4), Y + 24, 1, 7); R('#26272f', X, Y + 30, TILE, 2);
        if (hash(x, y, tid + 7) < 0.09) torches.push([X + 16, Y + 22]);
      }
    }
    for (const [lx, ly] of [...M.corners, M.ladder]) { const X = lx * TILE + 8, Y = ly * TILE - 10; // 사다리 (밖으로 나가는 곳)
      R('rgba(6,4,12,0.35)', X - 2, ly * TILE + 26, 20, 5);
      R('#141b1b', X - 1, Y - 2, 4, 40); R('#141b1b', X + 13, Y - 2, 4, 40); R('#8a5a32', X, Y, 2, 36); R('#8a5a32', X + 14, Y, 2, 36); R('#c08a52', X, Y, 1, 36); R('#c08a52', X + 14, Y, 1, 36);
      for (let k = 0; k < 5; k++) { R('#141b1b', X, Y + 3 + k * 7, 16, 4); R('#b07a46', X + 1, Y + 4 + k * 7, 14, 2); } }
    A = { M, cv, torches }; DGC.set(tid, A); return A;
  }
  function dungeonRoom(tid) {
    const A = dgArt(tid), M = A.M, grid = new Uint8Array(M.g); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) grid[(M.center[1] + dy) * M.N + M.center[0] + dx] = 1; // 수정 제단 3×3은 못 지나감
    return { id: 'dg' + tid, tid, kind: 'dg', inside: true, name: '비석 던전', w: M.N, h: M.N, grid, M, cv: A.cv, torches: A.torches, doors: [], sprites: [] };
  }
  const dgInY = () => !!(player.scene === 'dungeon' && player.room && player.room.M && MPRules.dgYellow(player.room.M, player.x, player.y));
  const dgHex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : '#9b7cff');
  function dgMix(c, k) { const n = parseInt(c.slice(1), 16), r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255; return `rgb(${(r + (255 - r) * k) | 0},${(gg + (255 - gg) * k) | 0},${(b + (255 - b) * k) | 0})`; }
  function dgTorch(g, X, Y, t, i) { // 벽 횃불
    g.fillStyle = '#141b1b'; g.fillRect(X - 3, Y - 2, 6, 9); g.fillStyle = '#6b4a2a'; g.fillRect(X - 2, Y - 1, 4, 7); g.fillStyle = '#9a6a3a'; g.fillRect(X - 2, Y - 1, 1, 7);
    pxFire(g, X, Y - 1, 1.2, 4, 2, t, 80 + i); addLight(g, X, Y - 8, 'd_torch', { r: 130 });
  }
  function dgCrystal(g, X, Y, t) { // 노란 구역 가운데: 3×3 돌 제단 + 떠 있는 큰 수정 (나라 색) · X,Y = 제단 앞 아래
    const col = dgHex(DGS.color), k = DGS.max ? Math.max(0, DGS.hp / DGS.max) : 1, hit = performance.now() - DGS.hitAt < 160, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const x0 = X - 48, y0 = Y - 96; // 제단 3×3칸
    g.fillStyle = 'rgba(6,4,12,0.5)'; g.fillRect(x0 - 4, Y - 6, 104, 10);
    R('#141b1b', x0, y0 + 8, 96, 88); R('#5b586b', x0 + 2, y0 + 10, 92, 70); R('#77748a', x0 + 2, y0 + 10, 92, 2); // 윗면
    for (let r = 0; r < 4; r++) for (let c2 = 0; c2 < 4; c2++) R((r + c2) % 2 ? '#625f74' : '#57546a', x0 + 6 + c2 * 21, y0 + 14 + r * 15, 20, 14); // 판석
    R('#c9a24a', x0 + 4, y0 + 12, 88, 2); R('#c9a24a', x0 + 4, y0 + 76, 88, 2); R('#c9a24a', x0 + 4, y0 + 12, 2, 66); R('#c9a24a', x0 + 90, y0 + 12, 2, 66); // 금 테
    R('#3f3d4c', x0 + 2, y0 + 80, 92, 14); R('#2f2d3a', x0 + 2, y0 + 92, 92, 2); for (let i = 0; i < 6; i++) R(i % 2 ? '#ffd76a' : '#a8823a', x0 + 10 + i * 14, y0 + 85, 6, 4); // 앞면 룬
    const glow = 0.35 + Math.sin(t * 3) * 0.15; R(`rgba(255,215,106,${glow})`, X - 22, y0 + 38, 44, 2); R(`rgba(255,215,106,${glow})`, X - 1, y0 + 26, 2, 30); // 바닥 빛줄
    const bob = Math.sin(t * 2), u = 3, H = 34, W = 12, by = Math.round(y0 - 72 + bob * 5), L = dgMix(col, 0.5), D = palDark(col, 0.55); // u = 수정 픽셀 크기 (12/10: 큰 방에 맞게 크게)
    g.fillStyle = `rgba(6,4,12,${0.3 - bob * 0.05})`; ell(g, X, y0 + 46, 30 - bob * 3, 8); // 떠 있는 그림자
    R('#141b1b', X - u, by - u, 2 * u, u);
    for (let r = 0; r < H; r++) { const hw = r < 21 ? Math.round(1 + r * (W - 1) / 20) : Math.round(W - (r - 20) * W / 13); if (hw <= 0) continue; const yy = by + r * u;
      R('#141b1b', X - hw * u - u, yy, hw * 2 * u + 2 * u, u); R(L, X - hw * u, yy, hw * u, u); R(D, X, yy, hw * u, u); if (hw > 3) { R(col, X - 2 * u, yy, 4 * u, u); R(dgMix(col, 0.25), X - hw * u + 2 * u, yy, u, u); }
      if (hit) R('rgba(255,255,255,0.75)', X - hw * u, yy, hw * 2 * u, u); }
    R('#141b1b', X - u, by + H * u - u, 2 * u, u);
    R('rgba(255,255,255,0.9)', X - 18, by + 27, 3, 15); R('rgba(255,255,255,0.9)', X - 15, by + 21, 3, 6); R('rgba(255,255,255,0.6)', X + 12, by + 45, 3, 9); // 반짝
    if (k < 0.67) { for (const [a, b2] of [[-9, 30], [-6, 36], [-9, 42], [-12, 48], [-9, 54]]) R('#141b1b', X + a, by + b2, 3, 6); } // 금 (체력 ⅔ 아래)
    if (k < 0.34) { for (const [a, b2] of [[12, 45], [9, 51], [15, 57], [9, 63], [3, 69], [-18, 60], [-21, 66]]) R('#141b1b', X + a, by + b2, 3, 6); }
    for (let i = 0; i < 6; i++) { const a = t * 1.4 + i * Math.PI / 3, rx = Math.cos(a) * 50, ry = Math.sin(a) * 14; R(i % 2 ? '#ffffff' : L, Math.round(X + rx), Math.round(by + 54 + ry), 3, 3); }
    addLight(g, X, by + 51, 'candles', { c: col, r: 280, a: 1, flick: 0.03 });
    if (DGS.max) { const w = 96, x = X - w / 2, y = by - 20; R('#141b1b', x - 2, y - 2, w + 4, 10); R('#3a1a24', x, y, w, 6); R(k > 0.5 ? '#7be08a' : k > 0.25 ? '#ffd34d' : '#ff5a5a', x, y, Math.round(w * k), 6); R('rgba(255,255,255,0.35)', x, y, Math.round(w * k), 1); }
  }
  function dgPiece(g, p, t) { // 바닥 수식 조각 (숫자 = 종이색 · 기호 = 하늘색 · 귀한 기호 = 금색)
    const off = ((p.id * 7919) % 13) - 6, X = p.x * TILE + 16 + off, base = p.y * TILE + 26, Y = Math.round(base - 14 + Math.sin(t * 3 + p.id) * 2), s = p.s, rare = MPRules.DG_RARE.includes(s), op = !/^[0-9]$/.test(s);
    g.fillStyle = 'rgba(6,4,12,0.4)'; ell(g, X, base, 9, 3);
    g.fillStyle = '#141b1b'; g.fillRect(X - 11, Y - 11, 22, 22);
    g.fillStyle = rare ? '#ffcf4a' : op ? '#a9b8e0' : '#e6dcc4'; g.fillRect(X - 9, Y - 9, 18, 18);
    g.fillStyle = rare ? '#fff0a8' : op ? '#d4def6' : '#fff6e2'; g.fillRect(X - 9, Y - 9, 18, 2); g.fillStyle = rare ? '#c98a1e' : op ? '#7584ad' : '#b8a888'; g.fillRect(X - 9, Y + 7, 18, 2);
    g.font = `800 15px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = rare ? '#5a2a00' : '#2b2340'; g.fillText(s, X, Y + 1);
    if (rare) { if (Math.sin(t * 4 + p.id) > 0.6) { g.fillStyle = '#ffffff'; g.fillRect(X + 7, Y - 13, 2, 2); g.fillRect(X - 12, Y + 6, 2, 2); } addLight(g, X, Y, 'candles', { r: 64, a: 0.85, c: '#ffd76a' }); }
    else addLight(g, X, Y, 'candles', { r: 40, a: 0.6, c: op ? '#b8c8ff' : '#fff0d0' });
  }
  function drawDungeon(t) {
    const R = player.room, M = R.M, RW = M.N * TILE;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#06050b'; ctx.fillRect(0, 0, vw, vh);
    const z = camZ(), sw = vw / z, sh = vh / z;
    const camX = Math.round(RW + 96 <= sw ? RW / 2 - sw / 2 : Math.max(-48, Math.min(RW + 48 - sw, player.x - sw / 2)));
    const camY = Math.round(RW + 96 <= sh ? RW / 2 - sh / 2 : Math.max(-48, Math.min(RW + 48 - sh, player.y - 24 - sh / 2)));
    ctx.setTransform(dpr * z, 0, 0, dpr * z, -camX * dpr * z, -camY * dpr * z); skyCam.x = camX; skyCam.y = camY;
    const x0 = camX - 64, x1 = camX + sw + 64, y0 = camY - 64, y1 = camY + sh + 96, inV = (x, y) => x > x0 && x < x1 && y > y0 && y < y1;
    const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.drawImage(R.cv, 0, 0); ctx.imageSmoothingEnabled = pv;
    const [r0, r1] = MPRules.DG.ring, c = (r0 + r1 + 1) / 2 * TILE;
    addLight(ctx, c, c, 'candles', { r: 300, a: 0.85, c: '#ffcf6a', flick: 0.02 }); // 노란 구역
    for (const [cx, cy] of M.corners) addLight(ctx, cx * TILE + 16, cy * TILE + 16, 'candles', { r: 130, a: 0.85, c: '#7fa8ff' }); // 파란 모서리
    addLight(ctx, M.ladder[0] * TILE + 16, M.ladder[1] * TILE + 10, 'candles', { r: 70, a: 0.7, c: '#ffe0a0' });
    for (const [i, [tx, ty]] of R.torches.entries()) if (inV(tx, ty)) dgTorch(ctx, tx, ty, t, i);
    for (const p of DGS.pieces.values()) if (inV(p.x * TILE + 16, p.y * TILE + 16)) dgPiece(ctx, p, t);
    const tms = performance.now(); tuFloor(ctx, tms, inV); // 터렛: 덫 · 깃발 둘레 · 놓기 미리 보기
    const list = [{ x: M.center[0] * TILE + 16, y: (M.center[1] + 2) * TILE - 2, draw: (g, X, Y) => dgCrystal(g, X, Y, t) }];
    for (const b of others('dungeon', R)) { list.push(b); if (b.x != null && inV(b.x, b.y)) addLight(ctx, b.x, b.y - 24, 'self', { r: 110, a: 0.6, c: '#ffd29a' }); }
    tuActors(list, tms, inV); list.push(player); drawActors(list, t);
    drawWfx(Math.min(0.05, lastDt || 0.016), camX, camY); // 칼·화살·숫자 (던전에서도)
    addLight(ctx, player.x, player.y - 24, 'self', { r: 220, a: 0.98, c: '#ffd29a', flick: 0.04 }); // 손에 든 횃불
    nightTint(1, 1, 0.84); // 12/10: 조금 덜 어둡게 (길이 보이게)
    moodGrade();
    dgFx();
  }
  function dgFx() { // 수정 맞을 때 숫자 · 고리 (어둠 위에 또렷하게)
    const now = performance.now();
    for (let i = DGS.fx.length - 1; i >= 0; i--) { const f = DGS.fx[i], k = (now - f.t0) / f.life; if (k >= 1) { DGS.fx.splice(i, 1); continue; }
      if (f.ring) { ctx.strokeStyle = `rgba(255,230,150,${1 - k})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(f.x, f.y, 10 + k * 80, (10 + k * 80) * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); continue; }
      ctx.globalAlpha = Math.min(1, (1 - k) * 2); ctx.font = `800 ${f.big ? 24 : 17}px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 4; ctx.strokeStyle = '#141b1b';
      const y = f.y - k * 44; ctx.strokeText(f.text, f.x, y); ctx.fillStyle = f.c; ctx.fillText(f.text, f.x, y); ctx.globalAlpha = 1; }
  }
  // ---- 던전 터렛 (12/10 밤) · 서버 = world.s.tur · 그림은 모두 코드 (둥글게): 🏹 화살 탑 · 🗡 가시 덫 · 🚩 응원 깃발
  function tuArt(g, k, X, Y, o) { // X, Y = 바닥 가운데 (덫은 칸 가운데)
    const T = MPRules.TURRET[k]; if (!T) return; const now = o.t, col = o.color || '#c44a4a', dark = '#2b2340';
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
    if (T.kind === 'spike') { // 둥근 쇠판 + 가시 (밟으면 솟음)
      const k2 = Math.max(0, 1 - (now - (o.pop || -1e9)) / 900), up = k2 > 0 ? Math.min(1, (1 - k2) * 10) * Math.min(1, k2 * 2.5) : o.icon ? 1 : 0;
      const gr = g.createRadialGradient(X - 3, Y - 3, 2, X, Y, 14); gr.addColorStop(0, o.broken ? '#3a3542' : '#5d566c'); gr.addColorStop(1, o.broken ? '#211d28' : '#2e2a38');
      g.beginPath(); g.ellipse(X, Y, 13, 9, 0, 0, 7); g.fillStyle = gr; g.fill(); g.lineWidth = 2; g.strokeStyle = '#17131f'; g.stroke();
      g.beginPath(); g.ellipse(X, Y, 9, 6, 0, 0, 7); g.lineWidth = 1.5; g.strokeStyle = o.broken ? '#3a3542' : '#7a7390'; g.stroke();
      if (o.broken) { g.strokeStyle = '#0e0b14'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(X - 10, Y - 3); g.lineTo(X - 3, Y + 1); g.lineTo(X + 1, Y - 4); g.lineTo(X + 9, Y + 3); g.moveTo(X - 2, Y + 1); g.lineTo(X - 4, Y + 7); g.stroke(); g.restore(); return; }
      for (const [dx, dy] of [[-6, -1], [0, -4], [6, -1], [-3, 3], [3, 3], [0, 0]]) {
        if (up > 0.02) { const h = 12 * up; g.beginPath(); g.moveTo(X + dx - 2.6, Y + dy); g.lineTo(X + dx, Y + dy - h); g.lineTo(X + dx + 2.6, Y + dy); g.closePath(); g.fillStyle = '#e4ecf4'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); }
        else { g.beginPath(); g.ellipse(X + dx, Y + dy, 1.8, 1.2, 0, 0, 7); g.fillStyle = '#100d16'; g.fill(); g.fillStyle = '#a8b0c0'; g.fillRect(X + dx - 0.5, Y + dy - 0.5, 1, 1); }
      }
      g.restore(); return;
    }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(X, Y, T.kind === 'tower' ? 16 : 10, T.kind === 'tower' ? 5.5 : 3.5, 0, 0, 7); g.fill();
    if (T.kind === 'flag') { // 나무 깃대 + 나라 색 깃발 (펄럭) + 금 구슬
      if (o.broken) { // 꺾인 깃대 · 바닥에 떨어진 깃발
        g.beginPath(); g.ellipse(X + 9, Y - 1, 10, 4, 0.2, 0, 7); g.fillStyle = shade(col, -0.45); g.fill(); g.lineWidth = 1.6; g.strokeStyle = dark; g.stroke();
        g.lineWidth = 5; g.strokeStyle = dark; g.beginPath(); g.moveTo(X, Y); g.lineTo(X - 1, Y - 17); g.moveTo(X - 17, Y + 3); g.lineTo(X - 5, Y - 1); g.stroke();
        g.lineWidth = 3; g.strokeStyle = '#7a4e24'; g.beginPath(); g.moveTo(X, Y); g.lineTo(X - 1, Y - 17); g.moveTo(X - 17, Y + 3); g.lineTo(X - 5, Y - 1); g.stroke();
        g.beginPath(); g.arc(X - 18, Y + 3, 2.6, 0, 7); g.fillStyle = '#b8902a'; g.fill(); g.restore(); return;
      }
      g.beginPath(); g.ellipse(X, Y - 1, 6, 3, 0, 0, 7); g.fillStyle = '#7d7890'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = dark; g.stroke();
      g.lineWidth = 5; g.strokeStyle = dark; g.beginPath(); g.moveTo(X, Y - 1); g.lineTo(X, Y - 48); g.stroke(); g.lineWidth = 3; g.strokeStyle = '#8a5e30'; g.stroke(); g.lineWidth = 1; g.strokeStyle = '#c98c4a'; g.beginPath(); g.moveTo(X - 0.8, Y - 3); g.lineTo(X - 0.8, Y - 46); g.stroke();
      const wv = (i) => Math.sin(now / 260 + i * 0.45) * 2.2 * (i / 22), xs = []; for (let i = 0; i <= 22; i += 2) xs.push(i);
      g.beginPath(); g.moveTo(X + 1, Y - 46); for (const i of xs) g.lineTo(X + 1 + i, Y - 46 + wv(i)); g.lineTo(X + 17, Y - 38 + wv(17)); g.lineTo(X + 23, Y - 30 + wv(22)); for (const i of xs.slice().reverse()) g.lineTo(X + 1 + i, Y - 30 + wv(i)); g.closePath();
      g.fillStyle = col; g.fill(); g.lineWidth = 1.8; g.strokeStyle = dark; g.stroke();
      g.beginPath(); g.moveTo(X + 2, Y - 44 + wv(1)); for (const i of xs) g.lineTo(X + 1 + i, Y - 44 + wv(i)); g.lineWidth = 1.4; g.strokeStyle = 'rgba(255,255,255,.35)'; g.stroke();
      g.beginPath(); g.arc(X + 10, Y - 38 + wv(9), 3.6, 0, 7); g.fillStyle = 'rgba(255,248,225,.9)'; g.fill();
      g.beginPath(); g.arc(X, Y - 50, 3.6, 0, 7); g.fillStyle = '#ffd34d'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = dark; g.stroke(); g.fillStyle = '#fff6c8'; g.fillRect(X - 2, Y - 52, 1.5, 1.5);
      g.restore(); return;
    }
    // 화살 탑: 둥근 돌기둥 + 나라 색 띠 + 나무 망루 + 쇠뇌 (적을 향해 돎)
    const bw = 11, yb = Y - 3, yt = Y - 32;
    if (o.boost && !o.broken) { const pz = 0.5 + 0.5 * Math.sin(now / 70), gl = g.createRadialGradient(X, Y - 26, 2, X, Y - 26, 32); gl.addColorStop(0, `rgba(255,232,90,${0.4 + 0.3 * pz})`); gl.addColorStop(1, 'rgba(255,232,90,0)'); g.fillStyle = gl; g.fillRect(X - 34, Y - 60, 68, 68); } // 명장 차징: 노란 빛
    if (o.broken) { // 낮고 들쭉날쭉 · 돌 부스러기 · 연기
      const top = Y - 16; g.beginPath(); g.moveTo(X - bw, yb); g.lineTo(X - bw, top + 2); g.lineTo(X - 6, top - 4); g.lineTo(X - 2, top + 1); g.lineTo(X + 3, top - 6); g.lineTo(X + 7, top); g.lineTo(X + bw, top - 3); g.lineTo(X + bw, yb); g.ellipse(X, yb, bw, 4, 0, 0, Math.PI); g.closePath();
      g.fillStyle = '#4e4a5a'; g.fill(); g.lineWidth = 2; g.strokeStyle = dark; g.stroke();
      for (const [dx, dy, r] of [[-15, -1, 3.2], [15, 0, 2.6], [9, 3, 2], [-8, 3, 1.8]]) { g.beginPath(); g.arc(X + dx, Y + dy, r, 0, 7); g.fillStyle = '#6d6880'; g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); }
      for (let i = 0; i < 2; i++) { const q = (now / 1600 + i / 2) % 1; g.globalAlpha = (1 - q) * 0.35; g.beginPath(); g.arc(X + Math.sin(q * 6 + i) * 4, top - 6 - q * 24, 3 + q * 6, 0, 7); g.fillStyle = '#a8a4b4'; g.fill(); } g.globalAlpha = 1;
      g.restore(); return;
    }
    const body = new Path2D(); body.moveTo(X - bw, yt); body.lineTo(X - bw, yb); body.ellipse(X, yb, bw, 4, 0, Math.PI, 0, true); body.lineTo(X + bw, yt); body.closePath();
    const gr = g.createLinearGradient(X - bw, 0, X + bw, 0); gr.addColorStop(0, '#5f5a70'); gr.addColorStop(0.35, '#b3aec4'); gr.addColorStop(1, '#55506a');
    g.fillStyle = gr; g.fill(body); g.lineWidth = 2; g.strokeStyle = dark; g.stroke(body);
    g.lineWidth = 1.4; g.strokeStyle = 'rgba(43,35,64,.45)'; for (const yy of [yb - 8, yb - 17]) { g.beginPath(); g.ellipse(X, yy, bw, 3.5, 0, 0.2, Math.PI - 0.2); g.stroke(); }
    g.beginPath(); g.ellipse(X, yt + 3, bw, 3.5, 0, 0, Math.PI); g.lineTo(X - bw, yt + 10); g.ellipse(X, yt + 10, bw, 3.5, 0, Math.PI, 0, true); g.closePath(); g.fillStyle = shade(col, 0.15); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke();
    g.beginPath(); g.ellipse(X, yt + 4.5, bw - 1, 3, 0, 0.3, Math.PI - 0.3); g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,255,255,.35)'; g.stroke();
    g.beginPath(); g.roundRect ? g.roundRect(X - 2, yt + 14, 4, 9, 2) : g.rect(X - 2, yt + 14, 4, 9); g.fillStyle = '#1b1624'; g.fill();
    const merl = (a) => { const px = X + Math.cos(a) * 12.5, py = yt + Math.sin(a) * 4.4 - 2.5; g.beginPath(); g.arc(px, py, 3.4, 0, 7); g.fillStyle = '#a19cb4'; g.fill(); g.lineWidth = 1.4; g.strokeStyle = dark; g.stroke(); };
    for (const a of [-2.6, -1.57, -0.55]) merl(a); // 뒤쪽 톱니
    g.beginPath(); g.ellipse(X, yt, 14, 5, 0, 0, 7); g.fillStyle = '#7a5028'; g.fill(); g.lineWidth = 2; g.strokeStyle = dark; g.stroke();
    g.beginPath(); g.ellipse(X, yt - 0.5, 10, 3.2, 0, 0, 7); g.fillStyle = '#a87440'; g.fill();
    { const fx = X - 9, fy = yt - 3, w = Math.sin(now / 240) * 1.5; g.lineWidth = 3; g.strokeStyle = dark; g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy - 19); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#c98c4a'; g.stroke(); // 나라 색 작은 깃발
      g.beginPath(); g.moveTo(fx + 1, fy - 19); g.quadraticCurveTo(fx + 6, fy - 17 + w, fx + 12, fy - 15 + w); g.quadraticCurveTo(fx + 6, fy - 13 + w, fx + 1, fy - 11); g.closePath(); g.fillStyle = shade(col, 0.15); g.fill(); g.lineWidth = 1.2; g.strokeStyle = dark; g.stroke(); }
    const a = o.aim != null ? o.aim : Math.PI / 2 + Math.sin(now / 1500) * 0.9, ca = Math.cos(a), sa = Math.sin(a) * 0.72, rc = Math.max(0, 1 - (now - (o.shotAt || -1e9)) / 200) * 3, loaded = now - (o.shotAt || -1e9) > 450;
    const cx = X - ca * rc, cy = yt - 6 - sa * rc, bx = cx + ca * 7, by = cy + sa * 7, px = -sa, py = ca * 0.72;
    if (sa < 0) { /* 위를 보면 활이 몸 뒤 */ }
    g.lineWidth = 5; g.strokeStyle = dark; g.beginPath(); g.moveTo(cx - ca * 7, cy - sa * 7); g.lineTo(cx + ca * 9, cy + sa * 9); g.stroke(); g.lineWidth = 3; g.strokeStyle = '#a8703a'; g.stroke();
    g.lineWidth = 1; g.strokeStyle = '#efe6d2'; g.beginPath(); g.moveTo(bx + px * 8, by + py * 8); g.lineTo(cx - ca * (loaded ? 3 : 0), cy - sa * (loaded ? 3 : 0)); g.lineTo(bx - px * 8, by - py * 8); g.stroke();
    g.beginPath(); g.moveTo(bx + px * 8, by + py * 8); g.quadraticCurveTo(bx + ca * 4, by + sa * 4, bx - px * 8, by - py * 8); g.lineWidth = 4; g.strokeStyle = dark; g.stroke(); g.lineWidth = 2; g.strokeStyle = '#d9a050'; g.stroke();
    if (loaded) { g.lineWidth = 1.6; g.strokeStyle = '#dfe8f0'; g.beginPath(); g.moveTo(cx - ca * 3, cy - sa * 3); g.lineTo(cx + ca * 12, cy + sa * 12); g.stroke(); }
    for (const a2 of [0.4, 1.2, 1.94, 2.74]) merl(a2); // 앞쪽 톱니
    if (now - (o.hitAt || -1e9) < 150) { g.fillStyle = 'rgba(255,255,255,.6)'; g.fill(body); }
    if (o.boost) { g.lineWidth = 1.6; g.strokeStyle = '#fff27a'; for (let i = 0; i < 3; i++) { const a2 = now / 130 + i * 2.1, sx = X + Math.cos(a2) * 17, sy = yt - 4 + Math.sin(a2) * 9; g.beginPath(); g.moveTo(sx, sy - 5); g.lineTo(sx + 3, sy - 1); g.lineTo(sx - 2, sy + 1); g.lineTo(sx + 1, sy + 5); g.stroke(); } } // 번개
    g.restore();
  }
  const TU_S = 1.35; // 던전 안 탑·깃발 크기 (사람보다 크게)
  function tuDraw(g, k, X, Y, o) { const T = MPRules.TURRET[k]; if (!T) return; if (T.kind === 'spike') return tuArt(g, k, X, Y, o); g.save(); g.translate(X, Y); g.scale(TU_S, TU_S); tuArt(g, k, 0, 0, o); g.restore(); }
  function tuIcon(g, k, W2, H2) { // 가방·도구칸·모루 창 그림
    const T = MPRules.TURRET[k]; if (!T) return; g.save();
    if (T.kind === 'spike') { const s = Math.min(W2 / 30, H2 / 24); g.translate(W2 / 2, H2 * 0.62); g.scale(s, s); tuArt(g, k, 0, 0, { t: 0, icon: 1 }); }
    else { const s = Math.min(W2 / 34, H2 / 58) * 0.96; g.translate(W2 / 2 - (T.kind === 'flag' ? 5 * s : 0), H2 * 0.92); g.scale(s, s); tuArt(g, k, 0, 0, { t: 0, aim: Math.PI * 0.2, color: '#c44a4a' }); }
    g.restore();
  }
  const tuName = (t) => (MPRules.TURRET[t.k] || {}).name || '터렛';
  function tuCanPut(x, y) { // 놓을 수 있나 (서버 tuPut과 같은 규칙) · '' = 됨
    const M = player.room && player.room.M; if (!M || DGS.tid < 0) return '던전 밖'; const v = MPRules.dgCell(M, x, y);
    if (v === 1) return '벽'; if (v !== 0) return '노란 구역·모서리';
    if (M.corners.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= MPRules.TUR.corner)) return `파란 모서리 둘레 ${MPRules.TUR.corner}칸`;
    for (const t of DGS.tur.values()) if (t.x === x && t.y === y) return '이미 있음';
    if (DGS.tur.size >= MPRules.TUR.max) return `던전마다 ${MPRules.TUR.max}개 꽉 참`;
    return '';
  }
  function tuFloor(g, t, inV) { // 바닥: 깃발 둘레 · 덫 · 놓기 미리 보기 (캐릭터 아래)
    const hq = heldQ(), HT = hq && DGS.side === 'def' ? MPRules.TURRET[hq.id] : null;
    for (const q of DGS.tur.values()) { const T = MPRules.TURRET[q.k]; if (!T) continue; const X = q.x * TILE + 16, Y = q.y * TILE + 16; if (!inV(X, Y)) continue;
      if (T.kind === 'flag' && !q.broken) { const r = T.r * TILE + 16; g.save(); g.beginPath(); g.arc(X, Y, r, 0, 7); g.fillStyle = shade(DGS.color, 0).replace('rgb', 'rgba').replace(')', ',0.07)'); g.fill(); g.setLineDash([7, 7]); g.lineDashOffset = -t / 60; g.lineWidth = 2; g.strokeStyle = shade(DGS.color, 0.3).replace('rgb', 'rgba').replace(')', `,${0.3 + 0.12 * Math.sin(t / 400)})`); g.stroke(); g.restore(); }
      if (T.kind === 'tower' && HT && !q.broken) { g.save(); g.beginPath(); g.arc(X, Y + 20, T.range * TILE + 8, 0, 7); g.setLineDash([4, 8]); g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,220,150,.28)'; g.stroke(); g.restore(); }
      if (T.kind === 'spike') { g.globalAlpha = DGS.side === 'def' && !q.broken && t - (q.pop || -1e9) > 900 ? 0.8 : 1; tuArt(g, q.k, X, Y, { t, broken: q.broken, pop: q.pop }); g.globalAlpha = 1; }
      if (q.broken && DGS.side === 'def') { const by = Y - (T.kind === 'spike' ? 22 : 40) + Math.sin(t / 300) * 2; g.font = `14px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🔧', X, by); }
    }
    if (HT && player.scene === 'dungeon') { const [fx, fy] = facingTile(), why = tuCanPut(fx, fy), X = fx * TILE + 16, Y = fy * TILE + 16;
      g.save(); g.fillStyle = why ? 'rgba(255,60,80,.28)' : 'rgba(120,255,150,.28)'; g.strokeStyle = why ? '#ff5a6e' : '#7dff9a'; g.lineWidth = 2; g.beginPath(); g.roundRect ? g.roundRect(fx * TILE + 2, fy * TILE + 2, TILE - 4, TILE - 4, 8) : g.rect(fx * TILE + 2, fy * TILE + 2, TILE - 4, TILE - 4); g.fill(); g.stroke();
      if (!why) { const r = HT.kind === 'tower' ? HT.range * TILE + 8 : HT.kind === 'flag' ? HT.r * TILE + 16 : 0, cy = HT.kind === 'tower' ? Y + 20 : Y; if (r) { g.beginPath(); g.arc(X, cy, r, 0, 7); g.fillStyle = 'rgba(120,255,150,.06)'; g.fill(); g.setLineDash([6, 6]); g.lineDashOffset = -t / 50; g.strokeStyle = 'rgba(125,255,154,.55)'; g.stroke(); } g.globalAlpha = 0.55; g.setLineDash([]); if (HT.kind === 'spike') tuArt(g, hq.id, X, Y, { t, icon: 1 }); else tuDraw(g, hq.id, X, Y + 12, { t, color: DGS.color }); }
      g.restore(); }
  }
  function tuActors(list, t, inV) { // 탑 · 깃발 = 캐릭터와 앞뒤 맞춰 그림
    for (const q of DGS.tur.values()) { const T = MPRules.TURRET[q.k]; if (!T || T.kind === 'spike') continue; const X = q.x * TILE + 16, Y = q.y * TILE + 28; if (!inV(X, Y)) continue;
      const bo = (q.boostUntil || 0) > t; if (!q.broken) addLight(ctx, X, Y - 30, 'candles', bo ? { r: 120, a: 0.9, c: '#ffe85a' } : { r: T.kind === 'flag' ? 90 : 70, a: 0.55, c: T.kind === 'flag' ? DGS.color : '#ffd29a' });
      list.push({ x: X, y: Y, draw: (g, X2, Y2) => { tuDraw(g, q.k, X2, Y2, { t, broken: q.broken, aim: q.aim, shotAt: q.shotAt, hitAt: q.hitAt, color: DGS.color, boost: bo }); tuBar(g, q, X2, Y2 - (T.kind === 'tower' ? 50 : 58) * TU_S); } }); }
  }
  function tuBar(g, q, X, Y) { // 체력 줄 (닳았거나 방금 맞았을 때)
    if (q.broken || (q.hp >= q.max && performance.now() - (q.hitAt || -1e9) > 2000)) return; const w = 28, k = Math.max(0, Math.min(1, q.hp / Math.max(1, q.max)));
    g.fillStyle = 'rgba(20,16,30,.85)'; g.fillRect(X - w / 2 - 1, Y - 1, w + 2, 6); g.fillStyle = k > 0.5 ? '#6fdc6f' : k > 0.25 ? '#ffd34d' : '#ff5a6e'; g.fillRect(X - w / 2, Y, w * k, 4);
  }
  function tuOnList(list) { const old = DGS.tur; DGS.tur = new Map((list || []).map((q) => [q.id, Object.assign(old.get(q.id) || {}, q, { pop: Math.max((old.get(q.id) || {}).pop || 0, DGS.tuPop.get(q.id) || 0) })])); }
  function tuHitShow(h, ax, ay, spike) { // 터렛 → 사람 맞음 (onFx showHit과 같은 모양)
    if (!h) return; const o = h.id === myId ? player : remotes.get(h.id); if (!o) return; const nw = performance.now(), vol = h.id === myId ? 1 : Math.max(0.12, Math.min(0.85, 1 - Math.hypot(o.x - player.x, o.y - player.y) / 700));
    o.hpShow = nw; o.hp = h.hp; const dx = o.x - ax, dy = o.y - ay, L = Math.hypot(dx, dy) || 1; o.hitAt = nw; o.hitDx = dx / L; o.hitDy = dy / L;
    if (h.id === myId) { PV.hp = h.hp; PV.flash = nw; shakeT = Math.max(shakeT || 0, 0.18); }
    wfx(spike ? 'blunt-hit' : 'hit-spark', o.x, o.y - (spike ? 8 : 24), { flip: o.x < ax }); wfx('damage-number', o.x, o.y - 66, { text: '-' + h.dmg, seed: (Math.random() * 99) | 0 });
    if (h.dead) { o.downUntil = nw + MPRules.NUM.pvp.respawnSec * 1000; wfx('shatter-death', o.x, o.y); }
    SND.play(h.dead ? 'ko' : 'smack', vol);
  }
  function tuOnShot(m) { // 탑이 쏨 / 덫이 솟음
    loadPfxW(); if (player.scene !== 'dungeon') return; const q = DGS.tur.get(m.id), o = m.v === myId ? player : remotes.get(m.v), nw = performance.now();
    if (m.spike) { DGS.tuPop.set(m.id, nw); if (q) q.pop = nw; SND.play('stab', m.v === myId ? 1 : 0.6); tuHitShow(m.hit, o ? o.x : 0, o ? o.y + 10 : 0, true); return; }
    if (!q || !o) { tuHitShow(m.hit, o ? o.x : 0, o ? o.y : 0); return; }
    const sx = q.x * TILE + 16, sy = q.y * TILE + 28 - 38 * TU_S, ex = o.x, ey = o.y - 22, a = Math.atan2(ey - sy, ex - sx), d = Math.hypot(ex - sx, ey - sy), sp = 560;
    q.aim = Math.atan2((ey - sy) / 0.72, ex - sx); q.shotAt = nw; SND.play('bow', Math.max(0.15, Math.min(0.8, 1 - Math.hypot(sx - player.x, sy - player.y) / 600)));
    if (!wfx('arrow', sx + Math.cos(a) * 10, sy + Math.sin(a) * 10, { angle: a }, { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: Math.max(0.05, (d - 10) / sp), onEnd: () => tuHitShow(m.hit, sx, sy) })) tuHitShow(m.hit, sx, sy);
  }
  function tuOnHit(m) { // 공격팀이 터렛을 때림
    loadPfxW(); const vol = m.a === myId ? 1 : 0.6;
    for (const h of m.hits || []) setTimeout(() => { const q = DGS.tur.get(h.id); if (!q) return; q.hp = h.hp; q.broken = h.broken; q.hitAt = performance.now(); const T = MPRules.TURRET[q.k] || {}, X = q.x * TILE + 16, Y = q.y * TILE + (T.kind === 'spike' ? 16 : 28);
      wfx(h.crit ? 'crit-hit' : 'blunt-hit', X, Y - (T.kind === 'spike' ? 4 : 28)); wfx(h.crit ? 'crit-number' : 'damage-number', X, Y - (T.kind === 'spike' ? 30 : 76), { text: h.crit ? h.dmg + '!' : '-' + h.dmg, seed: (Math.random() * 99) | 0 });
      if (h.broken) { wfx('small-explosion', X, Y - 8); SND.play('boom', vol); if (DGS.side === 'def') toast(`🔧 ${tuName(q)}이(가) 부서졌어요 · 정비공이 M = 고치기`); else toast(`💥 ${tuName(q)} 부숨!`); } else SND.play(h.crit ? 'smackHeavy' : 'smack', vol);
    }, 110);
  }
  function tuPrompt(tx, ty) { // 수비(우리 나라): 터렛 앞 M = 고치기 · 치우기 · 다시 줍기
    if (DGS.side !== 'def') return null; let Q = null, qd = 1.6; for (const q of DGS.tur.values()) { const d = Math.hypot(q.x - tx, q.y - ty); if (d < qd) { qd = d; Q = q; } } if (!Q) return null;
    const nm = tuName(Q); if (Q.broken) { if (MY_JOB !== 'mechanic') return { kind: 'tur', id: Q.id, text: `🧹 부서진 ${nm} 치우기 (정비공은 고쳐요)` };
      const need = MPRules.turFixMats(MPRules.TURRET[Q.k], MY_JS), nt = Object.entries(need).map(([id, v]) => `${MPRules.MATS[id].name} ${v}`).join(' · '); return { kind: 'tur', id: Q.id, text: `🔧 ${nm} 고치기 · ${nt || '공짜'}` }; }
    if (Q.by === player.name) return { kind: 'tur', id: Q.id, text: `↩ ${nm} 다시 줍기 · ❤ ${Q.hp}/${Q.max}` };
    return { kind: 'info', text: `${Q.by}님의 ${nm} · ❤ ${Q.hp}/${Q.max}` };
  }
  function dgCrystalXY() { const M = player.room && player.room.M; return M ? [M.center[0] * TILE + 16, M.center[1] * TILE - 140] : [0, 0]; }
  function dgPrompt() { // 던전 안 안내: 조각 줍기 · 수식판 · 사다리
    const M = player.room && player.room.M; if (!M || DGS.tid < 0) return null; const tx = player.x / TILE - 0.5, ty = player.y / TILE - 0.5;
    let P = null, pd = 1.5; for (const p of DGS.pieces.values()) { const d = Math.hypot(p.x - tx, p.y - ty); if (d < pd) { pd = d; P = p; } }
    if (P) return DGS.bag.length + dgOnBoard() >= DGS.bagMax ? { kind: 'info', text: `수식 주머니 꽉 참 (${DGS.bagMax}칸) · 수식판에 올리거나 버리기` } : { kind: 'dgPick', id: P.id, text: `조각 「${P.s}」 줍기` };
    if (Math.hypot(M.center[0] - tx, M.center[1] - ty) < 2.7 && dgInY()) return DGS.side === 'att' ? { kind: 'dgBoard', text: '🧮 수식판 열기' } : { kind: 'info', text: `💎 우리 수정 ${DGS.hp}/${DGS.max} · 적을 막아요` };
    const hq = heldQ(), HT = hq && MPRules.TURRET[hq.id], [fx, fy] = facingTile(), why = HT && DGS.side === 'def' ? tuCanPut(fx, fy) : 'x';
    if (!why) return { kind: 'info', text: `🔧 R = 앞 칸에 ${HT.name} 놓기 (${DGS.tur.size}/${MPRules.TUR.max})` }; // 터렛 들고 있으면 놓기 먼저
    { const tp = tuPrompt(tx, (player.y - 8) / TILE - 0.5); if (tp) return tp; }
    if ([...M.corners, M.ladder].some(([x, y]) => Math.hypot(x - tx, y - ty) < 1.6)) return { kind: 'dgLeave', text: '🪜 밖으로 나가기' };
    if (HT) return { kind: 'info', text: DGS.side !== 'def' ? '🔧 터렛 = 우리 나라 비석 던전에만 놓아요' : `🔧 ${HT.name}: 앞 칸 ✋ ${why}` };
    return null;
  }
  const dgOnBoard = () => (DGS.board && DGS.board.slots ? DGS.board.slots.filter((q) => q[2]).length : 0);
  function dgReset() { DGS.tid = -1; DGS.pieces.clear(); DGS.tur = new Map(); DGS.tuPop.clear(); DGS.board = null; DGS.bag = []; DGS.fx = []; DGS.inY = false; DGS.hudSig = ''; $('dgBox').hidden = true; $('dgHud').hidden = true; }
  function dgOnState(m) { // 던전에 들어옴 (서버가 warp 다음에 보냄)
    Object.assign(DGS, { tid: m.terr, name: m.name, nation: m.nation, color: dgHex(m.color), cap: !!m.cap, hp: m.hp, max: m.max, target: m.target, tEnd: Date.now() + (m.targetLeft || 0) * 1000, side: m.side, bag: m.bag || [], bagMax: m.bagMax || 6, ySec: m.yellowSec || 30, inY: false, board: null, fx: [], hudSig: '' });
    DGS.pieces = new Map((m.pieces || []).map((p) => [p[0], { id: p[0], x: p[1], y: p[2], s: p[3] }]));
    DGS.tur = new Map(); DGS.tuPop = new Map(); tuOnList(m.tur);
    if (!(player.scene === 'dungeon' && player.room && player.room.tid === m.terr)) { player.scene = 'dungeon'; player.room = dungeonRoom(m.terr); }
    if (build.on) setBuild(false);
    toast(DGS.side === 'att' ? `⚔ ${m.nation} ${m.name} 비석 던전 · 조각 줍기(M) ➔ 가운데 노란 구역 수정 앞 = 수식판` : `🛡 우리 ${m.name} 비석 던전 · 조각 먼저 줍기 · 적 막기`);
    lastPKey = null; SND.play('open');
  }
  function dgOnShot(m) {
    DGS.hp = m.hp; DGS.max = m.max; DGS.hitAt = performance.now(); if (m.target) { DGS.target = m.target; DGS.tEnd = Date.now() + (m.targetLeft || 0) * 1000; }
    const [x, y] = dgCrystalXY(), now = performance.now();
    DGS.fx.push({ t0: now, life: 1400, x, y: y - 10, text: `−${m.dmg}${m.exact ? ' 🎯' : ''}`, c: m.exact ? '#ffd34d' : '#ffffff', big: m.exact || m.broke }); DGS.fx.push({ t0: now, life: 700, x, y: y + 60, ring: true });
    toast(m.broke ? `💥 ${m.nation} ${m.by}: 수정을 깼어요!` : `${m.by}: ${m.toks.join(' ')} = ${m.v}${m.exact ? ' 🎯' : ''} ➔ 💎 −${m.dmg}${m.people > 1 ? ` (${m.people}명)` : ' (혼자 ×0.2)'}`);
    SND.play(m.broke ? 'boom' : 'hit'); dgRender();
  }
  function dgHud() { // 위 가운데: 비석 이름 · 수정 체력 · 목표 수 · 노란 구역 시간 · 내 주머니
    const on = player.scene === 'dungeon' && DGS.tid >= 0 && !TITLE.on; if ($('dgHud').hidden === on) { $('dgHud').hidden = !on; document.body.classList.toggle('indg', on); } if (!on) return; // indg = 작은 지도 숨김 (12/10 사용자: 던전은 지도 없이)
    const now = Date.now(), tl = Math.max(0, Math.ceil((DGS.tEnd - now) / 1000)), yl = DGS.inY && DGS.side === 'att' ? Math.max(0, Math.ceil((DGS.yEnd - now) / 1000)) : -1, ob = DGS.board && DGS.board.slots ? DGS.board.slots.filter((q) => q[2]).map((q) => q[0]) : [];
    const sig = [DGS.name, DGS.hp, DGS.max, DGS.target, tl, yl, DGS.bag.join(','), ob.join(','), DGS.side, DGS.bagMax].join('|'); if (sig === DGS.hudSig) return; DGS.hudSig = sig;
    $('dgName').textContent = `${DGS.nation ? DGS.nation + ' · ' : ''}${DGS.name} 비석${DGS.cap ? ' (수도)' : ''}`;
    $('dgSide').textContent = DGS.side === 'att' ? '⚔ 공격' : '🛡 수비'; $('dgSide').className = DGS.side === 'att' ? 'att' : 'def';
    $('dgHpBar').style.width = Math.round(100 * DGS.hp / Math.max(1, DGS.max)) + '%'; $('dgHpT').textContent = `💎 ${DGS.hp} / ${DGS.max}`;
    $('dgTarget').textContent = `🎯 목표 ${DGS.target} · ${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, '0')}`;
    $('dgY').hidden = yl < 0; if (yl >= 0) { $('dgY').textContent = `⏱ ${yl}초`; $('dgY').classList.toggle('warn', yl <= 10); }
    const b = $('dgBag'), cells = DGS.bag.map((s) => [s, '']).concat(ob.map((s) => [s, ' on'])); let h = '';
    for (let i = 0; i < DGS.bagMax; i++) { const q = cells[i]; h += q ? `<i class="${dgCls(q[0])}${q[1]}">${dgEsc(q[0])}</i>` : '<i class="empty"></i>'; }
    b.innerHTML = h;
  }
  const dgCls = (s) => (MPRules.DG_RARE.includes(s) ? 'rare' : /^[0-9]$/.test(s) ? 'num' : 'op');
  const dgEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function openDgBoard() { if (DGS.side !== 'att') { toast('수식판은 공격하는 나라만'); return; } if (!dgInY()) { toast('노란 구역 안에서만'); return; } $('dgBox').hidden = false; dgRender(); }
  function dgRender() { // 수식판 창
    DGS.hudSig = ''; if ($('dgBox').hidden) return; const B = DGS.board || { slots: [], ok: false, err: '조각을 올려요', people: 0, dmg: 0 }, nm = MPRules.DG_SYM_NAME;
    $('dgbTarget').textContent = `🎯 목표 ${DGS.target}`;
    let h = ''; for (let i = 0; i < MPRules.DG.board; i++) { const q = B.slots[i]; h += q ? `<button type="button" class="${dgCls(q[0])}${q[2] ? ' mine' : ''}" data-k="${i}" title="${dgEsc(q[1])}${q[2] ? ' · 누르면 빼기' : ''}">${dgEsc(q[0])}</button>` : '<i></i>'; }
    $('dgbSlots').innerHTML = h;
    const cr = MPRules.DG.crowd[Math.min(3, B.people | 0)];
    $('dgbRes').innerHTML = !B.slots.length ? '<span class="mut">아래 내 조각을 눌러 판에 올려요</span>' : B.ok ? `<b>= ${B.v}</b> ${B.exact ? '<em class="hit">🎯 목표!</em>' : `<span class="mut">(목표 ${DGS.target} 아님 ➔ ${Math.min(B.v, MPRules.DG.maxDmg)})</span>`}${B.rare ? ' <em class="rare">귀한 기호 ×1.5</em>' : ''} ➔ 💎 <b>−${B.dmg}</b>` : `<span class="bad">✋ ${dgEsc(B.err || '식이 이상해요')}</span>`;
    $('dgbWho').textContent = B.people ? `올린 사람 ${B.people}명 ×${cr}${B.people < 3 ? ' · 3명이면 ×1' : ''}` : '혼자 ×0.2 · 2명 ×0.6 · 3명 ×1';
    let bh = ''; for (const [i, s] of DGS.bag.entries()) bh += `<button type="button" class="${dgCls(s)}" data-i="${i}" title="${dgEsc(nm[s] || s)}">${dgEsc(s)}</button>`;
    $('dgbBag').innerHTML = bh || '<span class="mut">주머니가 비었어요 · 미로에서 조각 줍기 (M)</span>';
    dgFireBtn(); $('dgbClear').disabled = !B.slots.some((q) => q[2]);
  }
  function dgFireBtn() { const B = DGS.board, cd = Math.max(0, Math.ceil((DGS.fireAt + MPRules.DG.fireCd * 1000 - Date.now()) / 1000)), dis = !(B && B.ok) || cd > 0, tx = cd > 0 ? `🔥 발사 (${cd}초)` : '🔥 발사';
    if ($('dgbFire').disabled !== dis) $('dgbFire').disabled = dis; if ($('dgbFire').textContent !== tx) $('dgbFire').textContent = tx; }
  const dgSend = (o) => { if (netOn) ws.send(JSON.stringify(o)); };
  $('dgbSlots').addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b && b.classList.contains('mine')) dgSend({ t: 'dgTake', k: +b.dataset.k }); });
  $('dgbBag').addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) { dgSend({ t: 'dgPut', i: +b.dataset.i }); SND.play('place'); } });
  $('dgbFire').addEventListener('click', () => { dgSend({ t: 'dgFire' }); DGS.fireAt = Date.now(); setTimeout(dgRender, 50); });
  $('dgbClear').addEventListener('click', () => dgSend({ t: 'dgClear' }));
  $('dgbClose').addEventListener('click', () => { $('dgBox').hidden = true; });
  $('dgBox').addEventListener('pointerdown', (e) => { if (e.target === $('dgBox')) $('dgBox').hidden = true; });
  setInterval(() => { if (!$('dgBox').hidden) dgFireBtn(); }, 500); // 발사 쿨 숫자만 (창 전체를 다시 그리면 누르는 중인 칸이 사라짐)
  if (/[?&]test=1/.test(location.search)) window.MP_DEBUG_DG = { tp: (tx, ty) => { if (player.scene !== 'dungeon') return false; player.x = tx * TILE + 16; player.y = ty * TILE + 16; netTp = true; step.on = false; return true; }, state: () => ({ tid: DGS.tid, side: DGS.side, hp: DGS.hp, bag: DGS.bag.slice(), pieces: DGS.pieces.size, board: DGS.board, inY: dgInY(), scene: player.scene, room: player.room && player.room.id, near: near && near.kind }), pieces: () => [...DGS.pieces.values()], tur: () => [...DGS.tur.values()].map((q) => ({ id: q.id, k: q.k, x: q.x, y: q.y, hp: q.hp, broken: q.broken, aim: q.aim })), face: (f) => { player.face = f; }, boost: (id, ms = 3000) => { const q = DGS.tur.get(id); if (q) q.boostUntil = performance.now() + ms; }, near: () => near && { kind: near.kind, text: near.text } };

  // ------------------------------------------------------------ 꾸미기 가게 실내 (장면 'inside', 방 'shop<광장 번호>')
  // 그림: assets/na/bld/shop_in.png = 12/11 크게 (선생님 그림 구조: 왼쪽 세로 3방 + 오른쪽 계산대 방 · 문은 오른쪽 아래 · 옷 마네킹 12개) 32×36칸, 16px → 2배 · 좀비고처럼 1.5배 확대 + 카메라 따라감, 전부 코드로 직접 그림 (tools/sprites/shop/compose_shop_in2.py)
  //  참고 그림(좀비고 실내 화면)의 느낌만: 어두운 방 + 벽 촛대 빛 웅덩이 · 진홍 벨벳 · 무늬 융단 · 나무 바닥. 메이커 공부 원칙: 벽 3칸 · 벽 밑 그늘 · 가운데 축 끝 주인공(계산대+실크) · 대칭 · 가운데 길 비움
  //  부분: floor(벽·바닥·융단) + 가구마다 기준 줄(base)로 사람과 앞뒤 정렬 · 벽 선반·탁자·걸이 모자, 마네킹, 촛불은 게임에서 그림 · 0줄~2줄 = 벽 · 문 = 아래 가운데 2칸
  const SHOPIN_ART = {"w":32,"h":36,"door":[22,24],"doorRow":24,"enter":[23,22],"parts":[{"k":"floor","sy":0,"w":512,"h":576,"dx":0,"dy":0,"base":null},{"k":"sewL","sy":577,"w":45,"h":21,"dx":19,"dy":46,"base":4.2},{"k":"sewR","sy":599,"w":45,"h":21,"dx":225,"dy":46,"base":4.2},{"k":"vanity","sy":621,"w":29,"h":28,"dx":67,"dy":38,"base":4.15},{"k":"hatboxA","sy":650,"w":22,"h":28,"dx":189,"dy":38,"base":3.9},{"k":"tableL","sy":679,"w":28,"h":21,"dx":26,"dy":113,"base":8.0},{"k":"tableR","sy":701,"w":28,"h":21,"dx":234,"dy":113,"base":8.0},{"k":"poufL","sy":723,"w":12,"h":14,"dx":34,"dy":138,"base":9.2},{"k":"poufR","sy":738,"w":12,"h":14,"dx":242,"dy":138,"base":9.2},{"k":"wardL","sy":753,"w":47,"h":40,"dx":17,"dy":151,"base":11.9},{"k":"wardR","sy":794,"w":47,"h":40,"dx":225,"dy":151,"base":11.9},{"k":"cand0","sy":835,"w":16,"h":34,"dx":97,"dy":156,"base":11.65},{"k":"cand1","sy":870,"w":16,"h":34,"dx":177,"dy":156,"base":11.65},{"k":"cand2","sy":905,"w":16,"h":34,"dx":97,"dy":204,"base":14.65},{"k":"cand3","sy":940,"w":16,"h":34,"dx":177,"dy":204,"base":14.65},{"k":"cand4","sy":975,"w":16,"h":34,"dx":97,"dy":348,"base":23.65},{"k":"cand5","sy":1010,"w":16,"h":34,"dx":177,"dy":348,"base":23.65},{"k":"cand6","sy":1045,"w":16,"h":34,"dx":337,"dy":348,"base":23.65},{"k":"cand7","sy":1080,"w":16,"h":34,"dx":401,"dy":348,"base":23.65},{"k":"plantB1","sy":1115,"w":22,"h":32,"dx":13,"dy":209,"base":14.9},{"k":"plantB2","sy":1148,"w":16,"h":23,"dx":256,"dy":217,"base":14.9},{"k":"rackL1","sy":1172,"w":49,"h":31,"dx":48,"dy":240,"base":16.95},{"k":"rackR1","sy":1204,"w":49,"h":31,"dx":192,"dy":240,"base":16.95},{"k":"rackL2","sy":1236,"w":49,"h":31,"dx":48,"dy":304,"base":20.95},{"k":"rackR2","sy":1268,"w":49,"h":31,"dx":192,"dy":304,"base":20.95},{"k":"hatboxB","sy":1300,"w":22,"h":28,"dx":13,"dy":358,"base":23.9},{"k":"plantB3","sy":1329,"w":22,"h":32,"dx":253,"dy":353,"base":23.9},{"k":"counter","sy":1362,"w":159,"h":28,"dx":305,"dy":248,"base":17.25},{"k":"hattree0","sy":1391,"w":14,"h":40,"dx":274,"dy":216,"base":15.9},{"k":"hattree1","sy":1432,"w":14,"h":40,"dx":482,"dy":216,"base":15.9},{"k":"mirrorL","sy":1473,"w":17,"h":35,"dx":272,"dy":269,"base":18.9},{"k":"mirrorR","sy":1509,"w":17,"h":35,"dx":480,"dy":269,"base":18.9},{"k":"plantD","sy":1545,"w":22,"h":32,"dx":477,"dy":353,"base":23.9},{"k":"poufD1","sy":1578,"w":12,"h":14,"dx":290,"dy":342,"base":21.1},{"k":"poufD2","sy":1593,"w":12,"h":14,"dx":466,"dy":342,"base":21.1},{"k":"booth0","sy":1608,"w":31,"h":45,"dx":17,"dy":402,"base":27.9},{"k":"booth1","sy":1654,"w":31,"h":45,"dx":65,"dy":402,"base":27.9},{"k":"booth2","sy":1700,"w":31,"h":45,"dx":193,"dy":402,"base":27.9},{"k":"booth3","sy":1746,"w":31,"h":45,"dx":241,"dy":402,"base":27.9},{"k":"benchL","sy":1792,"w":45,"h":11,"dx":18,"dy":484,"base":30.9},{"k":"benchR","sy":1804,"w":45,"h":11,"dx":226,"dy":484,"base":30.9},{"k":"tableC","sy":1816,"w":30,"h":24,"dx":129,"dy":495,"base":32.0},{"k":"poufC1","sy":1841,"w":12,"h":14,"dx":98,"dy":506,"base":32.2},{"k":"poufC2","sy":1856,"w":12,"h":14,"dx":178,"dy":506,"base":32.2},{"k":"mirrorC1","sy":1871,"w":17,"h":35,"dx":16,"dy":525,"base":34.9},{"k":"mirrorC2","sy":1907,"w":17,"h":35,"dx":256,"dy":525,"base":34.9}],"shelves":[[90.0,25],[90.0,37],[198.0,25],[198.0,37],[344.0,202],[344.0,213],[424.0,202],[424.0,213]],"tableHats":[[352,252],[416,252]],"treeHats":[[[274.0,224.0],[287.0,229.0],[274.0,234.0]],[[482.0,224.0],[495.0,229.0],[482.0,234.0]]],"mannequins":[[5.5,8.6],[7.5,7.2],[10.5,7.2],[12.5,8.6],[4.5,18.7],[13.5,18.7],[1.5,18.7],[16.5,18.7],[20.5,20.6],[27.5,20.6],[5.5,34.6],[12.5,34.6]],"silk":[27.5,17.9],"mirror":[384,204],"candles":[[115.5,18],[120.5,14],[125.5,18],[163.5,18],[168.5,14],[173.5,18],[83.5,194],[88.5,190],[93.5,194],[195.5,194],[200.5,190],[205.5,194],[51.5,386],[56.5,382],[61.5,386],[227.5,386],[232.5,382],[237.5,386]],"floorCandles":[[[104.5,156],[99.5,159],[110.5,159]],[[184.5,156],[179.5,159],[190.5,159]],[[104.5,204],[99.5,207],[110.5,207]],[[184.5,204],[179.5,207],[190.5,207]],[[104.5,348],[99.5,351],[110.5,351]],[[184.5,348],[179.5,351],[190.5,351]],[[344.5,348],[339.5,351],[350.5,351]],[[408.5,348],[403.5,351],[414.5,351]]],"grid":"1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111110000001011111111111111111110000000000000000111111111111111100000000000000001111111111111111000000000000000011111111111111111110001001000111111111111111111100001000000100001111111111111111010000000000001011111111111111110000000000000000111111111111111111100100001001111111111111111111111111000011111111111111111111111111110000111111111111111111111110000100001000010000000000000011000000000000000010111111111101110011100000011100001111111111001100000000000000000000000000100011100100000000100110000000000001110000000000000000000000000000001100111000000111000001000000100011000000000000000001000000000010110000000000000000000000000000001110000100001000010000100010000111111111000011111111111DDD11111111111111000011111111111111111111111101100000011011111111111111111111011000000110111111111111111111000000000000000011111111111111110000000000000000111111111111111111100000000001111111111111111111000000011000000011111111111111110000010110100000111111111111111100000000000000001111111111111111100010000001000111111111111111111111111111111111111111111111111"}; // 12/11 크게 32×36 (왼쪽 세로 3방 재봉실·홀·탈의실 + 오른쪽 계산대 방 · 문 = 계산대 방 아래 · compose_shop_in2.py)
  const SHOP_IN = { w: SHOPIN_ART.w, h: SHOPIN_ART.h, enter: SHOPIN_ART.enter }, INZ = 1.5; // 실내는 1.5배 크게
  const crispZ = (z0) => { const f = z0 * dpr, q = Math.floor(f * 2) / 2; return (q >= f * 0.85 ? q : f) / dpr; }; // 배율을 화면 픽셀 0.5 단위로 (어중간한 배율 = 걸을 때 픽셀 들쭉날쭉)
  const camZ = () => (player.scene === 'inside' ? zoom * INZ : player.scene === 'dungeon' ? crispZ(zoom * 1.1) : zoom);
  let SHOP_GRID = null;
  function shopGrid() {
    if (SHOP_GRID) return SHOP_GRID; const { w, h } = SHOP_IN, g = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { const c = SHOPIN_ART.grid[i]; g[i] = c === 'D' ? 10 : +c; } // 0 길 · 1 막힘 · 10 문 → 밖으로
    return (SHOP_GRID = g);
  }
  const SHOP_HATS = ['tophat', 'party', 'wizard', 'beanie', 'cap', 'crown', 'chef', 'viking', 'halo', 'horns', 'cat', 'flower', 'bow', 'sprout', 'crown', 'tophat']; // 벽 선반 8판 × 2개 (재봉실 4 · 계산대 방 4)
  const SHOP_DOLLS = [['beanie', ['#548789', '#2d697b', '#ffcba9'], 0], ['flower', ['#e0394c', '#a02238', '#ffe166'], 1], ['tophat', ['#3a3a4a', '#25252f', '#e8e0d0'], 2], ['bow', ['#6a4a8a', '#4a2f6a', '#f2d06a'], 1], ['cat', ['#e8b04a', '#b07a2a', '#fff3d0'], 0], ['crown', ['#2f5aa0', '#1f3c70', '#f2d06a'], 2], ['party', ['#f08aa8', '#c05a7a', '#ffffff'], 1], ['cap', ['#5a8a4a', '#3a6a2e', '#f2e6c0'], 0], ['wizard', ['#3a3f8a', '#262a66', '#f2d06a'], 2], ['halo', ['#f4f0e6', '#cfc6b4', '#e0b04a'], 1], ['viking', ['#8a4a2a', '#5e2f1a', '#e6d2a8'], 0], ['horns', ['#7a1e2e', '#561424', '#1a1014'], 2]]; // 마네킹 모자 · 옷 3색 · 모양 (0 윗옷 · 1 드레스 · 2 긴 코트)
  function shopFlames(g, list, t, seed, r) { let sx = 0, sy = 0; for (const [i, [cx, cy]] of list.entries()) { pxFire(g, cx * 2 + 1, cy * 2 + 5, 1, 3, 2, t, seed + i); sx += cx; sy += cy; } addLight(g, sx / list.length * 2, sy / list.length * 2, 'candles', { r }); } // 촛대 하나 = 불 여러 개 + 빛 하나
  function shopPartExtra(g, k) { // 가구 위에 게임이 올리는 것: 탁자 모자 · 걸이 모자 · 큰 촛대 불
    const A = SHOPIN_ART, t = performance.now() / 1000;
    if (k === 'counter') A.tableHats.forEach(([hx, hy], i) => drawHat(g, hx * 2 + 1, hy * 2 + 2, ['flower', 'bow'][i % 2], 1.5)); // 계산대 위 모자 받침
    else if (k.startsWith('hattree')) { const n = +k.slice(7); (A.treeHats[n] || []).forEach(([hx, hy], i) => drawHat(g, hx * 2, hy * 2 + 4, [['cap', 'tophat', 'beanie'], ['sprout', 'viking', 'bow']][n % 2][i % 3], 1.2)); }
    else if (k.startsWith('cand')) { const n = +k.slice(4); if (A.floorCandles[n]) shopFlames(g, A.floorCandles[n], t, 70 + n * 10, 120); }
  }
  // 마네킹: 나무 받침 + 옷(윗옷 · 드레스 · 긴 코트) + 머리 + 모자 (픽셀)
  function drawMannequin(g, x, y, hat, cloth, style) {
    const O = '#141b1b';
    g.fillStyle = 'rgba(20,27,27,0.18)'; ell(g, x, y, style === 1 ? 15 : 11, 3);
    if (style !== 1) { g.fillStyle = O; g.fillRect(x - 9, y - 5, 18, 6); g.fillRect(x - 2, y - 15, 4, 11); g.fillStyle = '#965340'; g.fillRect(x - 8, y - 4, 16, 4); g.fillStyle = '#e46d3a'; g.fillRect(x - 8, y - 4, 16, 1); g.fillRect(x - 1, y - 14, 2, 10); } // 받침 (드레스는 치마가 가림)
    if (style === 1) { // 드레스: 몸통 + 아래로 퍼지는 치마
      g.fillStyle = O; g.fillRect(x - 9, y - 32, 18, 12); g.fillRect(x - 7, y - 34, 14, 2);
      for (let i = 0; i < 21; i++) { const hw = 8 + Math.round(i * 6 / 20); g.fillRect(x - hw - 1, y - 21 + i, hw * 2 + 2, 1); }
      g.fillStyle = cloth[0]; g.fillRect(x - 8, y - 31, 16, 10); g.fillRect(x - 6, y - 33, 12, 2);
      for (let i = 0; i < 19; i++) { const hw = 8 + Math.round(i * 6 / 20); g.fillStyle = cloth[0]; g.fillRect(x - hw, y - 20 + i, hw * 2, 1); g.fillStyle = cloth[1]; g.fillRect(x + Math.round(hw * 0.35), y - 20 + i, hw - Math.round(hw * 0.35), 1); if (i % 6 === 3) { g.fillStyle = cloth[1]; g.fillRect(x - Math.round(hw * 0.3), y - 20 + i, 1, 3); } }
      g.fillStyle = cloth[2]; g.fillRect(x - 8, y - 22, 16, 2); g.fillRect(x - 13, y - 3, 26, 1); g.fillRect(x - 6, y - 33, 12, 1); g.fillRect(x - 1, y - 23, 2, 3); // 허리 띠 · 밑단 · 목선
    } else if (style === 2) { // 긴 코트: 무릎까지 · 단추 · V 깃
      g.fillStyle = O; g.fillRect(x - 10, y - 32, 20, 25); g.fillRect(x - 8, y - 34, 16, 2);
      g.fillStyle = cloth[0]; g.fillRect(x - 9, y - 31, 18, 23); g.fillRect(x - 7, y - 33, 14, 2);
      g.fillStyle = cloth[1]; g.fillRect(x + 4, y - 31, 5, 23); g.fillRect(x - 9, y - 9, 18, 1);
      g.fillStyle = cloth[2]; g.fillRect(x - 2, y - 33, 4, 2); g.fillRect(x - 1, y - 31, 2, 2); // 셔츠 V
      g.fillStyle = O; g.fillRect(x - 4, y - 33, 1, 5); g.fillRect(x + 3, y - 33, 1, 5); g.fillStyle = '#f2d06a'; g.fillRect(x - 1, y - 26, 2, 2); g.fillRect(x - 1, y - 20, 2, 2); g.fillRect(x - 1, y - 14, 2, 2); // 깃 · 금 단추
    } else { // 윗옷
      g.fillStyle = O; g.fillRect(x - 9, y - 30, 18, 16); g.fillRect(x - 7, y - 32, 14, 2);
      g.fillStyle = cloth[0]; g.fillRect(x - 8, y - 29, 16, 14); g.fillRect(x - 6, y - 31, 12, 2);
      g.fillStyle = cloth[1]; g.fillRect(x + 3, y - 29, 5, 14); g.fillStyle = cloth[2]; g.fillRect(x - 6, y - 31, 12, 1); g.fillRect(x - 1, y - 28, 2, 2); g.fillRect(x - 1, y - 23, 2, 2);
    }
    g.fillStyle = O; g.fillRect(x - 2, y - 37, 4, 4); g.fillRect(x - 6, y - 48, 12, 12); g.fillStyle = '#ffcba9'; g.fillRect(x - 1, y - 36, 2, 3); g.fillRect(x - 5, y - 47, 10, 10); g.fillStyle = '#f1dbd3'; g.fillRect(x - 4, y - 46, 4, 3);
    drawHat(g, x, y - 48, hat, 1.6);
  }
  function shopRoom(k) {
    const A = SHOPIN_ART, sprites = [];
    sprites.push({ x: A.silk[0] * TILE, y: A.silk[1] * TILE, prop: { npc: 'stylist' }, draw: (g, x, y) => { drawAngel(g, NPCS.stylist.ch, x, y - 2); npcName(g, x, y - 46, 'stylist', false); } }); // 실크 = 계산대 오른쪽 앞 (금 계산기 옆 · 12/11 뒤에선 가려져서 옮김)
    for (const q of A.parts) if (q.base != null) sprites.push({ x: (q.dx + q.w / 2) * 2, y: q.base * TILE - 2, draw: (g) => { palBlit(g, ART.x_b_shop_in, q, 0, 0); shopPartExtra(g, q.k); } });
    for (const [i, [mx, my]] of A.mannequins.entries()) { const [hat, cloth, st] = SHOP_DOLLS[i % SHOP_DOLLS.length]; sprites.push({ x: mx * TILE, y: my * TILE, draw: (g, x, y) => drawMannequin(g, x, y, hat, cloth, st) }); }
    return { id: 'shop' + k, k, inside: true, name: '꾸미기 가게', w: SHOP_IN.w, h: SHOP_IN.h, grid: shopGrid(), doors: [], sprites };
  }
  const townDoorFront = (kind, k) => { const v = VILLAGE.find((q) => q.kind === kind && q.k === k); return v ? { x: Math.round(v.fx * TILE), y: v.fy * TILE + 16 } : null; }; // 문 앞 칸 (서버 townDoor와 같음)
  const shopDoorFront = (k) => townDoorFront('shop', k);
  function enterShop(v) {
    if (player.carry) { toast('훔친 걸 든 동안 ➔ 가게 ✋ · 걸어서 우리 저장소로'); return; }
    if (build.on) setBuild(false);
    player.scene = 'inside'; player.room = shopRoom(v.k); player.x = SHOP_IN.enter[0] * TILE + 16; player.y = SHOP_IN.enter[1] * TILE + 16; player.face = 3;
    fadeT = 0.35; lastTerr = null; netTp = true; step.on = false; hold.on = false;
    SND.play('open');
  }
  function leaveShop() {
    const f = roomDoorFront(player.room) || (ZINFO && ZINFO.spawns && ZINFO.spawns[0] ? { x: ZINFO.spawns[0][0] * TILE + 16, y: ZINFO.spawns[0][1] * TILE + 16 } : { x: player.x, y: player.y });
    player.scene = 'ground'; player.room = null; player.x = f.x; player.y = f.y; player.face = 0;
    fadeT = 0.35; lastTerr = null; netTp = true; step.on = false; hold.on = false;
  }
  const shopNearDoor = () => { const A = SHOPIN_ART; return player.y >= (A.doorRow - 1) * TILE && player.x >= (A.door[0] - 0.5) * TILE && player.x <= (A.door[1] + 1.5) * TILE; }; // 문(계산대 방 아래 3칸) 앞
  function drawInside(t) {
    if (player.room && player.room.kind === 'pal') { drawPalaceIn(t); return; }
    if (player.room && player.room.nb) { drawNbIn(t); return; }
    const R = player.room, RW = R.w * TILE, RH = R.h * TILE, A = SHOPIN_ART, DX = A.door[0] * TILE, DW = (A.door[1] - A.door[0] + 1) * TILE, DY = (A.doorRow + 1) * TILE; // 문 = 오른쪽 계산대 방 아래 벽 3칸
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = '#100c14'; ctx.fillRect(0, 0, vw, vh);
    const z = zoom * INZ, sw = vw / z, sh = vh / z; // 12/11 좀비고처럼 1.5배 · 카메라가 사람을 따라감 (방 끝에서 멈춤)
    const camX = Math.round(RW + 64 <= sw ? RW / 2 - sw / 2 : Math.max(-32, Math.min(RW + 32 - sw, player.x - sw / 2)));
    const camY = Math.round(RH + 64 <= sh ? RH / 2 - sh / 2 : Math.max(-32, Math.min(RH + 32 - sh, player.y - 40 - sh / 2)));
    ctx.setTransform(dpr * z, 0, 0, dpr * z, -camX * dpr * z, -camY * dpr * z); skyCam.x = camX; skyCam.y = camY;
    { const gr = ctx.createLinearGradient(0, DY, 0, DY + 70); gr.addColorStop(0, 'rgba(255,236,170,0.5)'); gr.addColorStop(1, 'rgba(255,236,170,0)'); ctx.fillStyle = gr; ctx.fillRect(DX, DY - 4, DW, 74); } // 문 밖 빛
    if (ART.x_b_shop_in) palBlit(ctx, ART.x_b_shop_in, A.parts[0], 0, 0); else { ctx.fillStyle = '#8c5832'; ctx.fillRect(0, 0, RW, RH); }
    for (let i = 0; i < A.shelves.length * 2; i++) { const [sx, sy] = A.shelves[i >> 1]; drawHat(ctx, sx * 2 + (i % 2 ? 22 : -22), sy * 2 + 1, SHOP_HATS[i % SHOP_HATS.length], 1.5); } // 벽 선반 위 진짜 모자
    for (let i = 0; i < A.candles.length; i += 3) shopFlames(ctx, A.candles.slice(i, i + 3), t, 10 + i, 165); // 벽 촛대
    if (Math.sin(t * 2.2) > 0.7) { const [mx, my] = A.mirror; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(mx * 2 - 10, my * 2 - 8, 2, 2); ctx.fillRect(mx * 2 + 6, my * 2 + 8, 2, 2); } // 거울 반짝
    const list = R.sprites.slice(); for (const b of others('inside', R)) list.push(b); list.push(player); drawActors(list, t);
    moodGrade(); nightTint(1, 0.3 + 0.3 * darkAmt(), 0.58); // 실내 = 늘 은은하게 어둡고 촛불 둘레만 밝게 (밤엔 조금 더)
    if (shopNearDoor()) { ctx.font = `700 12px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(43,35,64,0.75)'; ctx.fillRect(DX + DW / 2 - 40, DY + 14, 80, 18); ctx.fillStyle = '#fff8e0'; ctx.fillText('▼ 나가기', DX + DW / 2, DY + 23); } // 문 앞 안내
  }

  // 하늘 소품
  function stall(g, x, y, hue, item, label) {
    g.fillStyle = 'rgba(0,0,0,0.14)'; ell(g, x, y, 60, 9);
    const im = tintedTent(hue);
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.drawImage(im, Math.round(x - im.width * 1.75), Math.round(y - im.height * 3.5), im.width * 3.5, im.height * 3.5);
    g.imageSmoothingEnabled = prev;
    if (item === 'coin') pix(g, 'coin', x + 46, y + 2, 0, 22); else pix(g, item, x + 46, y + 2);
    sign(g, x, y - im.height * 3.5 - 20, label);
  }
  function smallTable(g, x, y) {
    pix(g, 'tomb', x, y + 2);
    pix(g, 'candles', x, y - 22); addLight(g, x, y - 30, 'candles');
    g.fillStyle = 'rgba(255,210,90,0.35)'; circ(g, x, y - 34, 14 + Math.sin(performance.now() / 120) * 2);
  }
  function bonfire(g, x, y) {
    const t = performance.now() / 1000;
    g.fillStyle = `rgba(255,170,60,${0.18 + Math.sin(t * 6) * 0.05})`; ell(g, x, y - 6, 70, 30);
    g.save(); g.translate(x, y); g.scale(1.4, 1.4); drawCampfire(g, 0, 4, true, 77); g.restore(); addLight(g, x, y - 20, 'bonfire');
  }
  // 아이작식 문: 벽에 박힌 돌 아치 + 어두운 문 구멍 (땅으로 가는 문은 안쪽이 금빛) — 위쪽 벽 기준으로 그린 뒤 벽 방향대로 돌림
  const DOORC = {};
  function isaacDoor(down) { const key = down ? 'd' : 'n'; if (DOORC[key]) return DOORC[key];
    return (DOORC[key] = artCanvas(96, 76, (g) => { const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
      R('rgba(40,50,80,0.25)', 6, 70, 84, 6); // 바닥에 드리운 그림자
      g.fillStyle = '#5d6684'; pxDisc(g, 48, 34, 34); R('#5d6684', 14, 34, 68, 40); // 바깥 테두리
      g.fillStyle = '#c9d1e4'; pxDisc(g, 48, 34, 32); R('#c9d1e4', 16, 34, 64, 40); // 돌 아치
      g.fillStyle = '#eef1f8'; pxDisc(g, 48, 32, 30); R('#eef1f8', 18, 32, 60, 38);
      for (const [bx, by, bw, bh] of [[18, 40, 12, 10], [18, 54, 12, 14], [66, 40, 12, 10], [66, 54, 12, 14], [26, 14, 12, 10], [58, 14, 12, 10], [40, 6, 16, 10]]) { R('#c9d1e4', bx, by + bh - 2, bw, 2); R('#c9d1e4', bx + bw - 2, by, 2, bh); } // 돌 이음매
      R('#ffd34d', 44, 4, 8, 6); R('#fff2b0', 46, 4, 4, 2); // 꼭대기 쐐기돌 (금)
      g.fillStyle = '#3b3550'; pxDisc(g, 48, 40, 18); R('#3b3550', 30, 40, 36, 36); // 문 구멍 테두리
      if (down) { g.fillStyle = '#ffe9a0'; pxDisc(g, 48, 40, 16); R('#ffe9a0', 32, 40, 32, 36); g.fillStyle = '#fff8dc'; pxDisc(g, 48, 44, 10); R('#fff8dc', 38, 44, 20, 32); }
      else { g.fillStyle = '#120c1c'; pxDisc(g, 48, 40, 16); R('#120c1c', 32, 40, 32, 36); R('#2a2140', 32, 66, 32, 10); }
      R('#9aa3bd', 24, 70, 10, 6); R('#9aa3bd', 62, 70, 10, 6); // 문턱 받침돌
    })); }
  function groundPortal(g, x, y, label) { // 땅으로 내려가는 포털: 바닥에 빛나는 소용돌이
    const t = performance.now() / 1000, cy = y - 18;
    const gr = g.createRadialGradient(x, cy, 4, x, cy, 54); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(110,190,255,0.95)'); gr.addColorStop(0.7, 'rgba(90,90,230,0.75)'); gr.addColorStop(1, 'rgba(90,70,220,0)');
    g.save(); g.translate(x, cy); g.scale(1, 0.5); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 54, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 3; k++) { g.strokeStyle = `rgba(255,255,255,${0.7 - k * 0.2})`; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 18 + k * 12, t * (1.5 + k * 0.5) + k, t * (1.5 + k * 0.5) + k + Math.PI * 1.2); g.stroke(); }
    g.restore();
    for (let k = 0; k < 6; k++) { const a = t * 2 + k * 1.05, r = 30 + Math.sin(t * 3 + k) * 6; g.fillStyle = k % 2 ? '#fff6c8' : '#bfefff'; g.fillRect(Math.round(x + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.5 - (t * 20 + k * 9) % 26), 2, 2); }
    plaque(g, x, y - 64, label);
  }
  function arch(g, x, y, side, label, down) {
    const im = ART[down ? 'x_door_isaac_down' : 'x_door_isaac'] || isaacDoor(down), pv = g.imageSmoothingEnabled, dw = im.width === 48 ? 96 : im.width, dh = im.width === 48 ? 80 : im.height; g.imageSmoothingEnabled = false; g.save();
    if (side === 'N') { g.translate(x, y + TILE); }
    else if (side === 'S') { g.translate(x, y - TILE); g.rotate(Math.PI); }
    else if (side === 'W') { g.translate(x + TILE, y - 16); g.rotate(-Math.PI / 2); }
    else { g.translate(x - TILE, y - 16); g.rotate(Math.PI / 2); }
    g.drawImage(im, -dw / 2, -dh + 6, dw, dh); g.restore(); g.imageSmoothingEnabled = pv;
    if (side === 'W' || side === 'E') sign(g, x + (side === 'W' ? 90 : -90), y - 2 * TILE - 20, (side === 'W' ? '← ' : '') + label + (side === 'E' ? ' →' : ''));
    else sign(g, x, side === 'N' ? y - TILE - 26 : y - 2 * TILE - 30, (side === 'N' ? '↑ ' : '↓ ') + label);
  }


  const CLOUD_N = 6, CLOUDS = [...Array(CLOUD_N)].map((_, v) => artCanvas(48, 24, (g) => { // 도트 구름: 꽉 찬 모양(가운데 빈 곳 없음) · 위 밝게, 아래 그늘
    let sd = v * 9301 + 49297; const rnd = () => ((sd = (sd * 233280 + 49297) % 2147483647) / 2147483647);
    const W = 48, B = 20, n = 3 + (v % 3), m = []; for (let y = 0; y < 24; y++) m.push(new Array(W).fill(0));
    const x0 = 5 + Math.floor(rnd() * 3), x1 = W - 6 - Math.floor(rnd() * 3), bumps = [];
    for (let i = 0; i < n; i++) { const r = 4 + Math.floor(rnd() * 5) + (i > 0 && i < n - 1 ? 2 : 0); bumps.push([x0 + 3 + (x1 - x0 - 6) * (i / (n - 1)) + (rnd() - 0.5) * 3, B - 2 - r * 0.55, r]); }
    const split = v % 3 === 1, holey = v % 3 === 2; // 갈라진 구름 · 가운데 빈 구름도 섞음
    if (split) for (let i = 0; i < bumps.length; i++) bumps[i][0] += (i - (bumps.length - 1) / 2) * 3.2;
    for (let y = 0; y <= B; y++) for (let x = 0; x < W; x++) { let on = !split && y >= B - 4 && x >= x0 && x <= x1; for (const [cx, cy, r] of bumps) if ((x - cx) ** 2 + (y - cy) ** 2 * 1.15 <= r * r) on = true; if (on) m[y][x] = 1; }
    if (!split) { for (let x = 0; x < W; x++) { let top = -1; for (let y = 0; y <= B; y++) if (m[y][x]) { top = y; break; } if (top >= 0) for (let y = top; y <= B; y++) m[y][x] = 1; } m[B][x0] = 0; m[B][x1] = 0; }
    if (holey) for (let q = 0; q < 1; q++) { const [cx, cy, r] = bumps[1 + q % Math.max(1, bumps.length - 2)], hx = Math.round(cx + (rnd() - 0.5) * r * 0.6), hy = Math.round(cy + r * 0.2), hr = 2.6 + rnd() * 1.2; // 구멍 (하늘이 비침)
      for (let y = Math.floor(hy - hr); y <= hy + hr; y++) for (let x = Math.floor(hx - hr * 1.3); x <= hx + hr * 1.3; x++) if (y > 0 && y < B - 2 && x > 0 && x < W && ((x - hx) / 1.3) ** 2 + (y - hy) ** 2 <= hr * hr - 0.5) m[y][x] = 0; }
    for (let y = 0; y <= B; y++) for (let x = 0; x < W; x++) { if (!m[y][x]) continue; const up = y > 0 && m[y - 1][x], up2 = y > 1 && m[y - 2][x], dn = y < B && m[y + 1][x];
      g.fillStyle = !up ? '#ffffff' : (y >= B || !dn) ? '#b9cfee' : y >= B - 2 ? '#d2e2f7' : !up2 ? '#fbfdff' : '#eef5ff'; g.fillRect(x, y, 1, 1); }
    for (const [cx, cy, r] of bumps) { g.fillStyle = '#ffffff'; g.fillRect(Math.round(cx - r * 0.45), Math.round(cy - r * 0.55), 2, 1); } // 반짝 하이라이트
  }));
  function cloudAt(g, i, x, bottom, w, alpha = 1) { const c = CLOUDS[i % CLOUD_N], k = w / 48; g.globalAlpha = alpha; const p = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(c, Math.round(x - w / 2), Math.round(bottom - 24 * k), Math.round(w), Math.round(24 * k)); g.imageSmoothingEnabled = p; g.globalAlpha = 1; }
  // 하늘 배경: 사용자 하늘 색 시안 6가지를 시간(한국 시간)에 따라 부드럽게 섞음. 밤(21시~)엔 별하늘 사진 + 어둡고 몽환적인 구름
  const SKY_KEYS = [ // [시각, 위→아래 5색]
    [0, ['#0b0626', '#1a0f45', '#341a5a', '#5a2a70', '#83437f']], [5, ['#120a2e', '#22144f', '#3d1d62', '#6b3a78', '#9a5a8a']],
    [6.5, ['#0f2563', '#1d3c84', '#6c78b4', '#e8ddbf', '#fffbe6']], [9.5, ['#1b7fdb', '#3aa0ec', '#6ad0ff', '#b3ecff', '#e3fbff']],
    [15.5, ['#0b3a96', '#0b62b8', '#0a86c8', '#14a8c4', '#7fe0e6']], [18.5, ['#0b0a26', '#2a1650', '#5a2a6a', '#d9566a', '#f7c86a']],
    [20.5, ['#0a0a1e', '#16163f', '#1f2a66', '#2e559e', '#4a80c4']], [24, ['#0b0626', '#1a0f45', '#341a5a', '#5a2a70', '#83437f']]];
  const NIGHT_IMG = new Image(); NIGHT_IMG.src = 'assets/extra/nightsky.jpg';
  const SKYC = [0, 1, 2, 3].map((k) => { const im = new Image(); im.src = `assets/extra/skycloud_${k}.png`; return im; }); // 하늘 뒤 구름: 사용자가 준 픽셀 구름 (Shape Design)
  let SKY_OVR = null; /* 관리자 하늘 시간 {h, speed, at(내 시계)} */
  function skyHour() { if (SKY_OVR) return ((SKY_OVR.h + (Date.now() - SKY_OVR.at) / 3600e3 * SKY_OVR.speed) % 24 + 24) % 24; if (!ONLINE || CLOCK_MANUAL) return SLOT === 'night' ? 22.5 : SLOT === 'morning' ? 8 : 14; const k = new Date(Date.now() + 9 * 3600e3); return k.getUTCHours() + k.getUTCMinutes() / 60; }
  const mixHex = (a, b, u) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * u)).join(',')})`; };
  function skyColors(h) { let i = 0; while (i < SKY_KEYS.length - 2 && h >= SKY_KEYS[i + 1][0]) i++; const [h0, c0] = SKY_KEYS[i], [h1, c1] = SKY_KEYS[i + 1], u = Math.min(1, Math.max(0, (h - h0) / (h1 - h0))), e = u * u * (3 - 2 * u); return c0.map((c, k) => mixHex(c, c1[k], e)); }
  function drawSkyBackground(t) {
    const h = skyHour(), cols = skyColors(h), night = h >= 21 || h < 5.5, dusk = !night && (h >= 18 || h < 7);
    if (night !== ROOM_NIGHT) { ROOM_NIGHT = night; buildRooms(); } // 밤이 되면 방 구름 둘레 다시 그림
    const grd = ctx.createLinearGradient(0, 0, 0, vh); cols.forEach((c, k) => grd.addColorStop(k / 4, c)); ctx.fillStyle = grd; ctx.fillRect(0, 0, vw, vh);
    if (night && NIGHT_IMG.complete && NIGHT_IMG.naturalWidth) { // 별하늘 사진: 화면을 덮고 아주 천천히 흐름
      const sc = Math.max(vw / NIGHT_IMG.naturalWidth, vh / NIGHT_IMG.naturalHeight) * 1.15, w = NIGHT_IMG.naturalWidth * sc, hh = NIGHT_IMG.naturalHeight * sc, ox = -((t * 4) % Math.max(1, w - vw)) * 0 - (w - vw) / 2 + Math.sin(t / 40) * (w - vw) / 2, oy = -(hh - vh) / 2;
      ctx.globalAlpha = 0.85; ctx.drawImage(NIGHT_IMG, ox, oy, w, hh); ctx.globalAlpha = 0.35; ctx.fillStyle = grd; ctx.fillRect(0, 0, vw, vh); ctx.globalAlpha = 1; }
    const n = night ? 6 : 9; // 구름: 밤엔 어둡고 보랏빛으로 빛나게 (몽환적)
    if (night) { ctx.save(); ctx.filter = 'brightness(0.32) saturate(1.4) hue-rotate(205deg) drop-shadow(0 0 10px rgba(190,160,255,0.55))'; }
    else if (dusk) { ctx.save(); ctx.filter = 'sepia(0.35) saturate(1.3) hue-rotate(-12deg) brightness(0.95)'; }
    for (let i = 0; i < n; i++) { const im = SKYC[(i * 3 + 1) % SKYC.length], sp = 7 + ((i * 7919) % 13) * 0.55, k = 1.5 + ((i * 131) % 5) * 0.25, w = im.naturalWidth * k, x = ((i * 337 + t * sp) % (vw + w + 300)) - w - 150, y = (i * 173) % Math.max(1, vh) + 20; if (!im.naturalWidth) continue; const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; ctx.globalAlpha = night ? 0.8 : 0.95; ctx.drawImage(im, Math.round(x), Math.round(y), Math.round(w), Math.round(im.naturalHeight * k)); ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = pv; } // 받은 픽셀 구름 · 구름마다 속도·크기 조금씩 다름
    if (night || dusk) ctx.restore();
  }

  // 별·별똥별·달 (배경 위에 덧그림)
  function drawStarSky(t, amt = 1) {
    for (let i = 0; i < 160; i++) {
      const sp = 3 + (i % 5) * 2, x = ((hash(i, 1, 31) * (vw + 200) + t * sp) % (vw + 200)) - 100, y = hash(i, 2, 31) * vh * 0.8;
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * (0.8 + hash(i, 3, 31) * 2.2) + i)), big = hash(i, 4, 31) > 0.82;
      ctx.globalAlpha = tw * amt; ctx.fillStyle = hash(i, 5, 31) > 0.8 ? '#ffe9a8' : hash(i, 6, 31) > 0.7 ? '#d4c4ff' : '#ffffff';
      const sz = big ? 4 : 2; ctx.fillRect(Math.round(x), Math.round(y), sz, sz);
      if (big && tw > 0.85) { ctx.fillRect(Math.round(x) - 2, Math.round(y) + 1, 7, 1); ctx.fillRect(Math.round(x) + 1, Math.round(y) - 2, 1, 7); }
    }
    ctx.globalAlpha = 1; if (amt < 1) return;
    const cyc = t % 7; // 별똥별 (7초에 한 번)
    if (cyc < 0.9) { const k = cyc / 0.9, sx = vw * (0.2 + hash(Math.floor(t / 7), 1, 9) * 0.6), sy = vh * 0.1; const x = sx + k * 260, y = sy + k * 130; for (let j = 0; j < 14; j++) { ctx.globalAlpha = (1 - j / 14) * (1 - k); ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x - j * 6), Math.round(y - j * 3), 3, 3); } ctx.globalAlpha = 1; }
    const mx = vw - 210, my = Math.min(vh * 0.3, 260), R2 = 6; // 큰 픽셀 달
    for (let yy = -8; yy <= 8; yy++) for (let xx = -8; xx <= 8; xx++) { const a = Math.hypot(xx, yy), b = Math.hypot(xx - 3, yy + 2); if (a <= 7.5 && b > 6) { ctx.fillStyle = a > 6.5 ? '#c9b860' : '#fff1a8'; ctx.fillRect(mx + xx * R2, my + yy * R2, R2, R2); } }
  }

  // ------------------------------------------------------------ 플레이어와 가짜 참가자
  const saved = store('mp2026.look') || {};
  // 프로토타입 인벤토리 (이 브라우저에만 저장. 실제 게임은 서버가 관리)
  const inv = Object.assign({ coin: 1200, army: 40, vaccine: 0, bought: 0 }, store('mp2026.inv') || {});
  const usedCodes = new Set(store('mp2026.codes') || []);
  const mined = new Set(store('mp2026.mined.d' + DAY) || []);
  const VACCINE_BASE = 3000, VACCINE_STEP = 500, SKY_LIMIT = 5 * 60;
  const vaccinePrice = () => VACCINE_BASE + VACCINE_STEP * inv.bought;
  function saveInv() { store('mp2026.inv', inv); renderInv(); }
  { const ch = document.getElementById('chat'); const fit = () => document.documentElement.style.setProperty('--chatH', (ch.hidden ? 0 : ch.offsetHeight) + 'px'); if (window.ResizeObserver) new ResizeObserver(fit).observe(ch); fit(); } // 행동 안내를 채팅 위로
  function renderInv() { if ($('invP')) $('invP').textContent = MY_PCOIN.toLocaleString(); if ($('bagBox') && !$('bagBox').hidden) openBag(); $('invCoin').textContent = (ONLINE ? MY_PCOIN : inv.coin).toLocaleString(); /* 화면 위 코인 = 내 코인 */ if (build.on) setBuild(true); }
  const player = {
    x: 0, y: 0, dir: 1, moving: false, scene: 'ground', room: null, entry: null,
    name: saved.name || '나', tag: '#277a58', team: store('mp2026.team') || 3,
    face: 0,
    look: { char: saved.char | 0, hue: saved.hue | 0, hair: saved.hair || '#8a5a3c', outfit: saved.outfit || '#3fa37a', skin: '#ffe1cc', accent: '#ff5d7a', long: saved.long !== false, me: true, seed: 0, sk: saved.sk | 0, hat: saved.hat || '' },
  };
  const bots = [];
  const BOT_NAMES = ['하늘', '노을', '바람', '별', '모래', '파도', '숲', '달', '해', '구름', '불꽃', '이슬', '여름', '초코', '봄비', '단비', '솔', '우주', '감자', '고래'];
  const EMOTES = ['3팀 모여~', '거래 구함!', '문제 같이 풀 사람?', '동맹 할래?', '여기 땅 좋다', '!', '?', 'ㅋㅋㅋ', '수도 어디 잡지'];

  function randomPassable(r, cx, cy, rad) {
    for (let i = 0; i < 400; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad;
      const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
      if (!blocked(x, y)) return [x, y];
    }
    return [cx, cy];
  }

  function spawnBots() {
    const r = rng(2026);
    const make = (cx, cy, rad, room) => {
      const [tx, ty] = room ? roomSpot(room, r) : randomPassable(r, cx, cy, rad);
      const team = 1 + ((r() * 12) | 0);
      const ty_ = TYPES[(r() * 6) | 0];
      bots.push({
        x: tx * TILE + 16, y: ty * TILE + 16, dir: r() < 0.5 ? -1 : 1, moving: false,
        name: `${team}팀 · ${BOT_NAMES[(r() * BOT_NAMES.length) | 0]}`, tag: TYPE_TAG[ty_],
        face: 0, look: { char: (r() * 104) | 0, hue: (r() * 6) | 0, hair: HAIRS[(r() * 6) | 0], outfit: OUTFITS[(r() * 6) | 0], skin: SKINS[(r() * 3) | 0], accent: TYPE_FILL[TYPES[(r() * 6) | 0]], long: r() < 0.45, seed: r() * 3 },
        home: [cx, cy, rad], goal: null, wait: r() * 3, speed: (0.55 + r() * 0.35) * WALK,
        emote: null, emoteT: 0, rand: rng((r() * 1e9) | 0),
        scene: room ? 'sky' : 'ground', room: room || null,
      });
    };
    if (window.MP_ONLINE) return;
    for (const room of Object.values(ROOMS)) for (let i = 0; i < room.crowd; i++) make(0, 0, 0, room);
    for (let i = 0; i < 25; i++) { const t = terrs[1 + ((r() * (terrs.length - 1)) | 0)]; if (t && !gone[t.id]) make(t.altar[0], t.altar[1], 14, null); }
    for (const t of terrs) if (t && t.capitalCandidate && !gone[t.id] && r() < 0.6) for (let k = 0, n = 1 + ((r() * 3) | 0); k < n; k++) make(t.altar[0], t.altar[1], 8, false);
  }

  function updateBot(b, dt) {
    if (b.emote) { b.emoteT -= dt; if (b.emoteT <= 0) b.emote = null; }
    else if (b.rand() < dt * 0.04) { const list = b.room ? b.room.emotes : EMOTES; b.emote = list[(b.rand() * list.length) | 0]; b.emoteT = 3 + b.rand() * 2; }
    if (b.wait > 0) { b.wait -= dt; b.moving = false; return; }
    if (!b.goal) { const [cx, cy, rad] = b.home; const [gx, gy] = b.room ? roomSpot(b.room, b.rand) : randomPassable(b.rand, cx, cy, rad); b.goal = [gx * TILE + 16, gy * TILE + 16]; }
    const dx = b.goal[0] - b.x, dy = b.goal[1] - b.y, d = Math.hypot(dx, dy);
    if (d < 6) { b.goal = null; b.wait = 1 + b.rand() * 4; b.moving = false; return; }
    const s = b.speed * (b.room ? 1 : speedAt(b.x / TILE | 0, b.y / TILE | 0)) * dt;
    const moved = tryMove(b, dx / d * s, dy / d * s);
    b.moving = moved;
    if (Math.abs(dx) > 2) b.dir = dx < 0 ? -1 : 1;
    b.face = faceOf(dx, dy, b.face);
    if (!moved) { b.goal = null; b.wait = 0.5; }
  }

  // 충돌: 발 밑 14x8 상자
  function free(px, py, room) {
    const pts = [[px - 7, py - 4], [px + 7, py - 4], [px - 7, py + 4], [px + 7, py + 4]];
    for (const [x, y] of pts) {
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (room ? roomBlocked(room, tx, ty) : blocked(tx, ty)) return false;
    }
    return true;
  }
  function tryMove(o, dx, dy) {
    let moved = false;
    const room = o.scene === 'sky' ? o.room : null;
    if (dx && free(o.x + dx, o.y, room)) { o.x += dx; moved = true; }
    if (dy && free(o.x, o.y + dy, room)) { o.y += dy; moved = true; }
    return moved;
  }

  // ------------------------------------------------------------ 입력
  const keys = new Set();
  const stick = { on: false, id: null, ox: 0, oy: 0, vx: 0, vy: 0 };
  let zoom = window.innerWidth < 720 ? 0.8 : 1;

  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (k === 'n') toggleMap();
    if (k === 'm' && !e.repeat) pressM();
    if (k === 'r' && !e.repeat) pressR();
    if (k === 'f' && !e.repeat && !TITLE.on && !OP.on && !modalOpen()) setHand(near && near.kind === 'equip' ? near.slot : hand() + 1); // 앞에 나무 + 도끼가 3번 칸 → F 한 번에 3번
    if (k === 'c' && !e.repeat) pressC();
    if (k === 'l' && !e.repeat && !TITLE.on && !OP.on) { if ($('jobBox').hidden) { if (!modalOpen()) openJob(); } else closeJob(); }
    if (k === 'k' && !TITLE.on) { if ($('skillBox').hidden) openSkills(); else closeSkills(); }
    if ((k === 'i' || k === 'tab') && !TITLE.on && !OP.on) { e.preventDefault(); if ($('invBox').hidden) { if (!modalOpen()) openInv(); } else closeInv(); }
    if (k === 'h' && !TITLE.on) { if ($('rulebook').hidden) openGuide(); else $('rulebook').hidden = true; }
    if (k === 'b') toggleWar();
    if (k === 't') { if (player.carry) toast('훔친 걸 든 동안 ➔ 순간이동 ✋'); else goHome(); }
    if ((k === 'e' || k === ' ') && !$('talk').hidden) { e.preventDefault(); if (!e.repeat) talkNext(); return; }
    if ((k === 'e' || k === ' ') && FISHING.on) { e.preventDefault(); if (!e.repeat) fishPress(); return; } // 낚시 중: E(스페이스)로 당기기
    if (k === 'e' && !e.repeat && !modalOpen()) { if (near && (near.kind === 'altar' || near.kind === 'dgEnter')) pressE(); else if (near && !R_KINDS.has(near.kind) && near.kind !== 'info') toast('말 걸기는 M'); } // E = 비석 (던전은 나중에)
    if (MQ.on && k >= '1' && k <= '4') { if (!e.repeat) answerQuiz(+k - 1); return; }
    if (k === 'q' && !e.repeat) { if (!$('invBox').hidden) $('ivDrop').click(); else if (!modalOpen() && !TITLE.on && !OP.on && hand() > 0 && heldQ() && netOn) { const q = heldQ(); ws.send(JSON.stringify({ t: 'drop', c: 'h', i: hand() - 1, n: e.shiftKey || MPRules.TOOL_ITEMS[q.id] ? q.n : 1 })); SND.play('place'); } } // Q = 버리기 (Shift+Q = 한 칸 통째로)
    if (k === 'g' && ONLINE) setBuild(!build.on);
    if (/^Digit[0-6]$/.test(e.code) && !e.shiftKey && !TITLE.on && !OP.on && !modalOpen()) setHand(+e.code.slice(5));
    if (e.shiftKey && /^Digit[1-8]$/.test(e.code)) emote(+e.code.slice(5) - 1);
    if (k === 'enter' && ONLINE) { e.preventDefault(); $('chatIn').focus(); }
    if ((k === '[' || k === ']') && !ONLINE) { location.hash = 'day' + Math.max(1, Math.min(15, DAY + (k === ']' ? 1 : -1))); }
    if (k === 'escape') { if (BP.open) { BP.closed = true; BP.open = false; $('boardPanel').hidden = true; } $('fragBook').hidden = true; $('pmenu').hidden = true; $('barracks').hidden = true; $('bagBox').hidden = true; if (!$('invBox').hidden) closeInv(); closeTalk(); $('rulebook').hidden = true; $('bigmap').hidden = true; $('closet').hidden = true; $('coupon').hidden = true; $('wanderBox').hidden = true; $('war').hidden = true; $('puzzle').hidden = true; $('reinBox').hidden = true; $('bailBox').hidden = true; $('warCast').hidden = true; $('storeBox').hidden = true; $('shopBox').hidden = true; $('jobBox').hidden = true; $('nbBox').hidden = true; $('craftBox').hidden = true; if (!$('setBox').hidden) $('setClose').click(); if (!$('profile').hidden) closeProfile(); if (build.on) setBuild(false); } // 제작대·설정·내 정보도 Esc로 닫힘
  });
  addEventListener('keyup', (e) => { const k = e.key.toLowerCase(); keys.delete(k); if (k === 'e') releaseE(); if (k === 'r') releaseR(); });
  $('sk0').addEventListener('pointerdown', (e) => { e.preventDefault(); castSkill(0); }); $('sk1').addEventListener('pointerdown', (e) => { e.preventDefault(); castSkill(1); });
  $('btnSkill').addEventListener('click', openSkills); $('skillClose').addEventListener('click', closeSkills);
  $('craftClose').addEventListener('click', () => { $('craftBox').hidden = true; }); $('storeCraft').addEventListener('click', () => { $('storeBox').hidden = true; openCraft(); });
  $('storeDeposit').addEventListener('click', () => { if (netOn) ws.send(JSON.stringify({ t: 'donateMat' })); });
  $('atkBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); atkDown(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('atkBtn').addEventListener(ev, atkUp);
  $('swapBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); swapWeapon(); });
  // 패드·폰: 화면 아래 안내를 누르면 E (꾹 누르기도 됨)
  $('prompt').addEventListener('pointerdown', (e) => { e.preventDefault(); if (keyOf(near) === 'R') pressR(); else pressM(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('prompt').addEventListener(ev, releaseR);
  addEventListener('blur', () => keys.clear());
  // 확대·축소는 지도만 (브라우저 화면 확대 대신): 휠, Ctrl+휠(터치패드 핀치), Ctrl +/−/0, 두 손가락 핀치, ＋/－ 버튼
  const setZoom = (z) => { if (!EDIT_MODE) return; zoom = Math.max(0.5, Math.min(1.8, z)); }; // 화면 확대·축소 막음 (배율 고정) — 관리자 맵 고치기만 허용
  let wheelT = 0;
  addEventListener('wheel', (e) => {
    const onMap = e.target === canvas;
    if (!onMap && !e.ctrlKey) return; // 창 안 스크롤은 그대로
    if (!EDIT_MODE && !e.ctrlKey) { e.preventDefault(); const t = performance.now(); if (t - (wheelT || 0) > 110 && Math.abs(e.deltaY) > 2) { wheelT = t; setHand(hand() + (e.deltaY > 0 ? 1 : -1)); } return; } // 휠 = 도구 바꾸기
    e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (['=', '+', '-', '_', '0'].includes(e.key)) { e.preventDefault(); setZoom(e.key === '0' ? (innerWidth < 720 ? 0.8 : 1) : zoom * (e.key === '-' || e.key === '_' ? 0.9 : 1.1)); }
  });
  $('zoomIn').addEventListener('click', () => setZoom(zoom * 1.15));
  $('zoomOut').addEventListener('click', () => setZoom(zoom / 1.15));
  const touches = new Map(); let pinch0 = 0, zoom0 = 1;
  const pinchDist = () => { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { pinch0 = pinchDist(); zoom0 = zoom; } });
  canvas.addEventListener('pointermove', (e) => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2 && pinch0) setZoom(zoom0 * pinchDist() / pinch0); });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, (e) => { touches.delete(e.pointerId); if (touches.size < 2) pinch0 = 0; });

  // 조이스틱: 왼쪽 아래 고정 칸 (좀비고처럼). 그 칸을 누른 손가락만 이동에 씀 → 다른 손가락으로 공격·마법·E 동시에 가능
  const stickEl = $('stick'), knob = stickEl.firstElementChild;
  const stickMove = (e) => { const r = stickEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, m = r.width * 0.36;
    let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy); if (d > m) { dx = dx / d * m; dy = dy / d * m; }
    stick.vx = dx / m; stick.vy = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`; };
  stickEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (stick.on) return; stick.on = true; stick.id = e.pointerId; stickEl.setPointerCapture(e.pointerId); stickEl.classList.add('on'); stickMove(e); });
  stickEl.addEventListener('pointermove', (e) => { if (stick.on && e.pointerId === stick.id) { e.preventDefault(); stickMove(e); } });
  const endStick = (e) => { if (e.pointerId !== stick.id) return; stick.on = false; stick.id = null; stick.vx = stick.vy = 0; knob.style.transform = 'translate(0,0)'; stickEl.classList.remove('on'); };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) stickEl.addEventListener(ev, endStick);
  const IS_TOUCH = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  document.body.classList.toggle('padPC', !IS_TOUCH);
  // ---- 폰 버튼 위치·크기 (설정 → 버튼 → 위치·크기 바꾸기): 기기마다 저장 · 자리는 화면 비율이라 돌려도 맞음
  const BTN_BASE = { padR: 96, padF: 64, padM: 60, padC: 52, padE: 56, stick: 150 }, BTN_NAME = { padR: 'R', padF: 'F', padM: 'M', padC: 'C 거래', padE: 'E', stick: '조이스틱' };
  const BTNS = Object.assign({}, store('mp2026.btns') || {}), BE = { on: false, sel: null, drag: null };
  function applyBtns() {
    for (const id of Object.keys(BTN_BASE)) { const el = $(id); if (!el) continue; const L = BTNS[id];
      if (!L) { for (const p of ['position', 'left', 'top', 'right', 'bottom', 'width', 'height', 'fontSize', 'margin']) el.style[p] = ''; if (id === 'stick') { const k = el.firstElementChild; k.style.width = k.style.height = k.style.margin = ''; } continue; }
      const s = (L.s || 100) / 100, sz = Math.round(BTN_BASE[id] * s), x = Math.max(sz / 2, Math.min(innerWidth - sz / 2, L.x * innerWidth)), y = Math.max(sz / 2, Math.min(innerHeight - sz / 2, L.y * innerHeight));
      Object.assign(el.style, { position: 'fixed', left: Math.round(x - sz / 2) + 'px', top: Math.round(y - sz / 2) + 'px', right: 'auto', bottom: 'auto', width: sz + 'px', height: sz + 'px', margin: '0' });
      if (id === 'stick') { const k = el.firstElementChild, ks = Math.round(62 * s); k.style.width = k.style.height = ks + 'px'; k.style.margin = `${-ks / 2}px 0 0 ${-ks / 2}px`; } else el.style.fontSize = Math.round(sz * (id === 'padR' ? 0.38 : id === 'padC' ? 0.38 : 0.42)) + 'px';
    }
  }
  function beInit(id) { if (BTNS[id]) return BTNS[id]; const r = $(id).getBoundingClientRect(); return (BTNS[id] = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: 100 }); }
  function beSelect(id) { BE.sel = id; for (const k of Object.keys(BTN_BASE)) if ($(k)) $(k).classList.toggle('beSel', k === id); const v = BTNS[id] ? BTNS[id].s || 100 : 100; $('beSize').value = v; $('beSizeV').textContent = v + '%'; $('beName').textContent = BTN_NAME[id]; }
  function setBtnEdit(on) {
    BE.on = on; document.body.classList.toggle('btnEdit', on); $('btnEdit').hidden = !on;
    if (on) { $('setBox').hidden = true; $('actPad').hidden = false; $('stick').hidden = false; $('padC').hidden = false; beSelect('padR'); }
    else { BE.drag = null; for (const k of Object.keys(BTN_BASE)) if ($(k)) $(k).classList.remove('beSel'); store('mp2026.btns', BTNS); }
  }
  addEventListener('pointerdown', (e) => { if (!BE.on) return; const el = e.target.closest && e.target.closest('#padR,#padF,#padM,#padC,#padE,#stick'); if (!el) return;
    e.preventDefault(); e.stopPropagation(); beSelect(el.id); const L = beInit(el.id); BE.drag = { id: el.id, pid: e.pointerId, dx: e.clientX - L.x * innerWidth, dy: e.clientY - L.y * innerHeight }; }, true);
  addEventListener('pointermove', (e) => { if (!BE.drag || e.pointerId !== BE.drag.pid) return; e.preventDefault(); e.stopPropagation(); const L = BTNS[BE.drag.id];
    L.x = Math.max(0, Math.min(1, (e.clientX - BE.drag.dx) / innerWidth)); L.y = Math.max(0, Math.min(1, (e.clientY - BE.drag.dy) / innerHeight)); applyBtns(); }, true);
  addEventListener('pointerup', (e) => { if (BE.drag && e.pointerId === BE.drag.pid) { e.stopPropagation(); BE.drag = null; store('mp2026.btns', BTNS); } }, true);
  $('beSize').addEventListener('input', () => { if (!BE.sel) return; const L = beInit(BE.sel); L.s = +$('beSize').value; $('beSizeV').textContent = L.s + '%'; applyBtns(); });
  $('beReset').addEventListener('click', () => { if (BE.sel) { delete BTNS[BE.sel]; applyBtns(); beSelect(BE.sel); store('mp2026.btns', BTNS); } });
  $('beDone').addEventListener('click', () => setBtnEdit(false));
  $('sBtnEdit').addEventListener('click', () => setBtnEdit(true));
  $('sBtnReset').addEventListener('click', () => { for (const k of Object.keys(BTNS)) delete BTNS[k]; applyBtns(); store('mp2026.btns', BTNS); toast('버튼을 처음 자리로'); });
  addEventListener('resize', applyBtns); applyBtns();

  // ------------------------------------------------------------ HUD
  let lastTerr = null, whereDirty = false;
  const chip = (text, color, line) => { const s = document.createElement('span'); s.className = 'chip' + (line ? ' line' : ''); s.textContent = text; if (color) s.style.background = color; $('whereChips').appendChild(s); };
  function updateWhere() {
    if (player.scene === 'dungeon') { if (lastTerr === 'dg') return; lastTerr = 'dg'; $('whereChips').textContent = ''; $('whereName').textContent = '⛏ 비석 던전'; $('whereSub').textContent = DGS.name || ''; return; }
    if (player.scene === 'inside' && player.room && player.room.kind === 'pal') { if (lastTerr === 'pal') return; lastTerr = 'pal'; $('whereChips').textContent = ''; const nid = player.room.nid; const up = player.room.sec === 0; $('whereName').textContent = (nid === MY_NID ? '🏰 우리 왕궁' : `🏰 ${natName(nid)} 왕궁`) + (up ? ' · 왕좌의 방' : ' · 현관 홀'); $('whereSub').textContent = up ? '👑 왕좌 · 🗺 전략 테이블 · 아래 통로 ➔ 현관 홀' : '▲ 위 아치 ➔ 왕좌의 방 · 🗑 쓰레기통 · 아래 문 ➔ 밖으로'; chip('전투 불가', '#2b2340'); return; }
    if (player.scene === 'inside' && player.room && player.room.nb) { const R = player.room, key = 'nb:' + R.id; if (lastTerr === key) return; lastTerr = key; $('whereChips').textContent = ''; const I = nbInfo(R.kind); $('whereName').textContent = R.kind === 'sto' ? `${I.icon} ${R.nid === MY_NID ? '우리' : natName(R.nid)} ${I.name}` : `${I.icon} ${I.name} · 중립 마을`; $('whereSub').textContent = NB_SUB[R.kind] || ''; chip(R.kind === 'trn' ? '허수아비만 맞아요' : '전투 불가', '#2b2340'); return; }
    if (player.scene === 'inside') { if (lastTerr === 'in') return; lastTerr = 'in'; $('whereChips').textContent = ''; $('whereName').textContent = '🎩 꾸미기 가게'; $('whereSub').textContent = '실크에게 M ➔ 모자 사기 · 아래 문 ➔ 밖으로'; chip('중립 · 전투 불가', '#2b2340'); return; }
    if (player.scene === 'sky') {
      const R = player.room;
      if (lastTerr === 'sky:' + R.id) return;
      lastTerr = 'sky:' + R.id;
      $('whereChips').textContent = '';
      $('whereName').textContent = `하늘 · ${R.name.replace('하늘 ', '')}`;
      $('whereSub').textContent = R.desc;
      chip('중립 · 전투 불가', '#2b2340');
      if (R.id === 'council' || R.id.startsWith('secret')) chip('작전 회의는 나라 채팅에서', null, true);
      return;
    }
    const tx = player.x / TILE | 0, ty = player.y / TILE | 0;
    const o = terrAt(tx, ty), zk = zoneAt(tx, ty), wkey = o + ':' + (zk >= 3 ? 3 : zk); // 12/10: 같은 영토 안에서 중립 ↔ 몬스터로 넘어가도 이름 띠가 뜨게 (영토 번호만 보던 것 고침)
    if (wkey === lastTerr && !whereDirty) return;
    whereDirty = false;
    lastTerr = wkey;
    $('whereChips').textContent = '';
    if (WEATHER === 'rain') chip('🌧 비 · 낚시 보너스', '#3d6fb8');
    if (o > 0) {
      const t = terrs[o];
      $('whereName').textContent = t.name;
      $('whereSub').textContent = `영토 #${t.id} · ${t.type} 지방 · ${RING[t.ring]} · 넓이 ${t.area.toLocaleString()}칸`;
      chip(`${t.type} 문제`, TYPE_TAG[t.type]);
      const own = ownerOf(t.id);
      if (own && myView && (myView.allies || []).some((a) => a.id === own)) chip('🤝 동맹', '#277a58');
      if (own) chip(myView && own === myView.me.id ? (home === t ? '우리 수도' : '우리 땅') : natName(own) + (nationsPub[own] && nationsPub[own].capital === t.id ? ' 수도' : ''), natColor(own));
      else chip('주인 없음 (중립)', null, true);
      if (myView && (myView.incoming.some((b) => b.target === t.id) || myView.outgoing.some((b) => b.target === t.id))) chip(`⚔ ${nextFight()} 전투`, '#c22f53');
      if (t.capitalCandidate) chip('수도 후보 · 하늘 포털', '#c22f53');
    } else {
      const z = zoneAt(tx, ty);
      $('whereName').textContent = MPRules.ZONE_NAME[z] || '바다';
      $('whereSub').textContent = '';
      if (z === 1) chip('전투 없음 · 거래', '#2b2340');
      else if (z >= 3) chip(z === 5 ? '보스' : z === 4 ? '위험' : '몬스터', '#c22f53');
    }
    const zNow = zoneAt(tx, ty); // 3 몬스터 · 4 깊은 곳 · 5 보스 = 띠를 따로 (12/10 밤 11)
    if (zNow && zNow !== lastZone) { if (lastZone) zoneBanner(zNow); lastZone = zNow; }
  }
  let lastZone = 0;
  const ZONE_RULE = { 1: '🪓 채집 ✅ · 🏗 설치 ✋ · 🔄 거래 ✅ · ⚔ 싸움 ✋', 2: '🪓 채집 ✅ · 🏗 설치 = 우리 땅 · 🔄 거래 ✋', get 3() { return `👹 몬스터 ⚔ J · ⛏ 철 ${MPRules.pctText(MPRules.MINE_ORE_MON)} · 💀 죽어도 가방 그대로`; }, 4: '👹 고급 몬스터 ⚔ J · ✦ 가끔 희귀 · 💀 죽어도 가방 그대로', 5: '👑 보스 ⚔ 여럿이 같이 · 3시간마다 다시' };
  function zoneBanner(z) { const b = $('zoneBanner'); if (!b) return; b.innerHTML = `${MPRules.ZONE_NAME[z]}${ZONE_RULE[z] ? `<small>${ZONE_RULE[z]}</small>` : ''}`; b.className = 'hud zb z' + Math.min(3, z); b.hidden = false; clearTimeout(b._t); b._t = setTimeout(() => { b.hidden = true; }, 2400); }

  // ------------------------------------------------------------ 칸 가방 · 도구칸 · R/F/M (12/8 대개편)
  // R = 손에 든 것 쓰기 (빈손 = 줍기) · F = 도구칸 0→1→…→6→0 · M = 말 걸기·열기 (없으면 가방) · E = 비석 던전 (나중)
  const TOOL_IMG = { t_axe: 'stone_axe', t_axe2: 'iron_axe', t_pick: 'stone_pick', t_pick2: 'iron_pick', t_shovel: 'stone_shovel', t_shovel2: 'iron_shovel', t_hoe: 'stone_hoe', t_hoe2: 'iron_hoe', t_rod: 'stone_rod', t_rod2: 'iron_rod', t_can: 'can', t_staff: 'staff' };
  const TOOL_IM = {};
  for (const [id, f] of Object.entries(TOOL_IMG)) { const im = new Image(); im.onload = () => { TOOL_IM[id] = im; for (const b of document.querySelectorAll('#hotbar [data-hb]')) b.dataset.sig = ''; renderHotbar(); }; im.src = `assets/tools/${f}.png`; }
  const TOOL_USE = { axe: '나무 앞에서', pick: '산·바위 앞에서', shovel: '풀밭에서 땅 파기', hoe: '우리 땅 풀밭에서', rod: '물 앞에서', staff: '', can: '밭·묘목 앞에서' };
  const itemName = (id) => (MPRules.TOOL_ITEMS[id] || {}).name || persName(id);
  // 직업 도구 그림: 바탕 도구 그림 + 금색 테두리 (내구도 무한 · 못 버림 표시)
  const FLASK_CV = pxRows(['...KK...', '..KbbK..', '...KK...', '..KppK..', '.KpPPpK.', 'KpPWPPpK', 'KpPPPPpK', 'KppPPppK', '.KppppK.', '..KKKK..'], { K: '#2b2340', b: '#a8743a', p: '#6a3fa0', P: '#a070e0', W: '#f4e8ff' });
  const JOB_BASE = { j_mage: () => TOOL_IM.t_staff, j_gardener: () => TOOL_IM.t_hoe2, j_fisher: () => TOOL_IM.t_rod2, j_sword: () => TOOL.sword && TOOL.sword.cv, j_thief: () => TOOL.dagger && TOOL.dagger.cv, j_mechanic: () => TOOL.axe && TOOL.axe.cv, j_archer: () => TOOL.bow && TOOL.bow.cv, j_alchemist: () => FLASK_CV };
  const JOB_CV = new Map();
  function jobToolCv(id) {
    if (JOB_CV.has(id)) return JOB_CV.get(id); const base = JOB_BASE[id] && JOB_BASE[id](); if (!base || !base.width) return null;
    const W3 = base.width, H3 = base.height, sil = document.createElement('canvas'); sil.width = W3; sil.height = H3; const sg = sil.getContext('2d'); sg.drawImage(base, 0, 0); sg.globalCompositeOperation = 'source-in'; sg.fillStyle = '#ffd34d'; sg.fillRect(0, 0, W3, H3);
    const c = document.createElement('canvas'); c.width = W3 + 2; c.height = H3 + 2; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    for (const [dx, dy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(sil, dx, dy); g.drawImage(base, 1, 1);
    JOB_CV.set(id, c); return c;
  }
  function slotIcon(cv, id) {
    const T = MPRules.TOOL_ITEMS[id]; if (!T) { persIcon(cv, id); return; }
    const g = cv.getContext('2d'), W2 = cv.width, H2 = cv.height; g.clearRect(0, 0, W2, H2); g.imageSmoothingEnabled = false;
    const im = TOOL_IM[id] || jobToolCv(id) || (TOOL[T.tool] && TOOL[T.tool].cv); if (!im) return;
    const k = Math.max(1, Math.floor((Math.min(W2, H2) + 4) / Math.max(im.width, im.height))); // 정수배로 칸을 꽉 채움 (도트 안 깨짐)
    g.drawImage(im, Math.round((W2 - im.width * k) / 2), Math.round((H2 - im.height * k) / 2), im.width * k, im.height * k);
  }
  function drawHandIcon(cv) { const g = cv.getContext('2d'), c = TOOL.fist.cv; g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false; const k = Math.max(1, Math.floor((cv.width - 8) / c.width)); g.drawImage(c, (cv.width - c.width * k) / 2, (cv.height - c.height * k) / 2, c.width * k, c.height * k); }
  const hand = () => MY_INV.hand | 0;
  const heldQ = () => (hand() > 0 ? MY_INV.h[hand() - 1] : null);
  function heldKinds() { const q = heldQ(); return q && MPRules.TOOL_ITEMS[q.id] ? { [MPRules.TOOL_ITEMS[q.id].tool]: 1 } : {}; } // 손에 든 도구만 '가진 도구'로 셈
  function handTip(t) { const el = $('handTip'); if (!el || !t) return; el.textContent = t; el.hidden = true; void el.offsetWidth; el.hidden = false; placeFloat(); clearTimeout(handTip.tm); handTip.tm = setTimeout(() => { el.hidden = true; }, 1100); }
  function setHand(i, quiet) {
    i = ((i % 7) + 7) % 7; if (i === hand()) return; MY_INV.hand = i; MY_TOOLS = heldKinds(); renderHotbar(); lastPKey = null;
    if (netOn) ws.send(JSON.stringify({ t: 'hand', i })); SND.play('ok');
    if (!quiet) { const q = heldQ(); handTip(q ? itemName(q.id) : i ? '' : '빈손'); }
  }
  function sizeCv(cv) { // 캔버스를 화면 점 그대로의 크기로 (늘려 그리면 도트가 깨짐)
    const w = cv.clientWidth; if (!w) return cv.width; const n = Math.round(w * (window.devicePixelRatio || 1));
    if (cv.width !== n || cv.height !== n) { cv.width = n; cv.height = n; } return n;
  }
  function slotFill(b, q, sig) { // 칸 그리기 (도구칸·가방 공통): 그림 · 개수 · 내구도
    const cv = b.querySelector('canvas'); sig += '@' + sizeCv(cv);
    if (b.dataset.sig === sig) return; b.dataset.sig = sig; if (q) slotIcon(cv, q.id); else cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    b.querySelector('i').textContent = q && q.n > 1 ? q.n : '';
    const T = q && MPRules.TOOL_ITEMS[q.id], bar = b.querySelector('b'); bar.hidden = !T || !!T.inf;
    if (T) { const p = Math.max(0, q.dur / T.dur); bar.style.setProperty('--d', (p * 100).toFixed(0) + '%'); bar.style.setProperty('--c', p > 0.5 ? '#5bd16a' : p > 0.2 ? '#ffd35a' : '#ff5d5d'); }
    b.title = q ? `${itemName(q.id)}${q.n > 1 ? ` ×${q.n}` : ''}${T ? (T.inf ? ' · 직업 도구 (내구도 무한 · 못 버림)' : ` · 내구도 ${q.dur}/${T.dur}`) : ''}` : '빈칸';
  }
  const qSig = (q) => (q ? q.id + ':' + q.n + ':' + (q.dur ?? '') : '-');
  function renderHotbar() {
    const hb = $('hotbar'); if (!hb) return;
    if (!hb.querySelector('[data-hb]')) {
      hb.innerHTML = '<span id="hbTip" hidden></span>' + Array.from({ length: 7 }, (_, i) => `<button type="button" class="hb" data-hb="${i}"><canvas width="32" height="32"></canvas><i></i><b hidden></b><kbd>${i}</kbd></button>`).join('');
      for (const b of hb.querySelectorAll('[data-hb]')) b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setHand(+b.dataset.hb); });
    }
    hb.querySelectorAll('[data-hb]').forEach((b, i) => {
      b.classList.toggle('on', i === hand());
      if (i === 0) { if (b.dataset.sig !== 'hand') { b.dataset.sig = 'hand'; drawHandIcon(b.querySelector('canvas')); b.title = '빈손 (R = 줍기)'; } return; }
      const q = MY_INV.h[i - 1]; slotFill(b, q, qSig(q));
    });
  }
  // ---- 처음 안내 + 첫걸음 카드 (새 학생: ① 바닥 재료 줍기 ➔ ② 돌 도끼 만들기 ➔ ③ 도끼 들고 나무 베기)
  const TIPS = { pend: false }, STEPS = { last: '' }, tok12 = () => String(store('mp2026.token') || '').slice(-12);
  const stepsOn = () => ONLINE && !!store('mp2026.steps') && store('mp2026.steps') === tok12();
  function maybeTips() {
    if (!TIPS.pend || !titleDone || OP.on || !$('found').hidden || modalOpen()) return; TIPS.pend = false;
    if (!store('mp2026.guideHint')) setTimeout(() => { store('mp2026.guideHint', 1); toast('📖 모르면 H ➔ 게임 방법'); }, 1500);
    if (!stepsOn()) magicTip(4000); // 첫걸음 하는 중이면 마법석 안내는 첫걸음 끝난 뒤에
  }
  function magicTip(ms) { setTimeout(() => { if ((MY_BAG.ms_root_0 | 0) > 0 && !(MY_SKILLS.root > 0)) toast('✨ 마법석 있음 ➔ K ➔ 가운데 칸에 끼우기'); }, ms); } // 첫 마법 안내
  function updateSteps() {
    const el = $('steps'); if (!el) return;
    if (!stepsOn() || !titleDone || OP.on || !$('found').hidden || player.scene === 'dungeon') { if (!el.hidden) el.hidden = true; return; }
    const c = (id) => MPRules.invCount(MY_INV, id), axe = toolSlot('axe');
    if (axe >= 0 && c('m_wood') > 0) { store('mp2026.steps', null); el.hidden = true; toast('🎉 첫걸음 끝! 더 알고 싶으면 H ➔ 게임 방법'); SND.play('coin'); magicTip(4500); return; }
    let n, t;
    if (axe < 0 && !(c('m_stone') >= 3 && c('m_stick') >= 2)) { n = 1; t = `바닥 돌멩이·나뭇가지 ➔ R 줍기<br><small>돌멩이 ${Math.min(3, c('m_stone'))}/3 · 나뭇가지 ${Math.min(2, c('m_stick'))}/2</small>`; }
    else if (axe < 0) { n = 2; t = '가방(I) ➔ 🔨 만들기 ➔ 돌 도끼'; }
    else { n = 3; t = axe > 0 ? `${axe} 눌러 도끼 들기 ➔ 나무 앞에서 R 꾹` : '가방(I)에서 도끼를 도구칸(1~6)으로 ➔ 들고 나무 앞 R 꾹'; }
    const html = `<b>🌱 첫걸음 ${n}/3<span class="dots">${[1, 2, 3].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span></b><span>${t}</span>`;
    if (html !== STEPS.last) { STEPS.last = html; el.innerHTML = html; }
    el.hidden = false;
  }
  setInterval(() => { maybeTips(); updateSteps(); }, 700);
  function onInv() { MY_TOOLS = heldKinds(); renderHotbar(); if (!$('invBox').hidden) renderInvBox(); if (!$('nbBox').hidden) renderNb(); lastPKey = null; }
  // ---- R · M
  const R_KINDS = new Set(['place', 'pickup', 'mine', 'chop', 'harvest', 'water', 'till', 'steal', 'sapling', 'repairB', 'plant', 'node', 'hitB', 'gather', 'fish', 'fillCan', 'fert', 'dig', 'arrest', 'loot', 'bit', 'hole']);
  const keyOf = (n) => (!n || n.kind === 'info' ? '' : n.kind === 'dgEnter' ? 'E' : n.kind === 'equip' ? 'F' : R_KINDS.has(n.kind) ? 'R' : 'M'); // 그냥 알림(info)은 키 없음 · 도구 들기 = F
  const modalOpen = () => !!document.querySelector('.modalbox:not([hidden]), #closet:not([hidden]), #found:not([hidden]), #warCast:not([hidden]), #puzzle:not([hidden])');
  let rDown = false;
  function pressR() {
    if (TITLE.on || OP.on || amDead() || document.body.classList.contains('padEdit')) return;
    if (!$('talk').hidden) { talkNext(); return; }
    if (FISHING.on) { fishPress(); return; }
    if (modalOpen()) return;
    const q = heldQ();
    if (near && (near.kind === 'loot' || near.kind === 'bundle')) { if (netOn) ws.send(JSON.stringify({ t: 'pickLoot', id: near.id })); rUse(350); return; }
    if (near && near.kind === 'bit') { if (netOn) ws.send(JSON.stringify({ t: 'bit', x: near.x, y: near.y })); SND.play('place'); rUse(350); return; }
    if (near && near.kind === 'equip') { setHand(near.slot); return; } // 도구 들기 안내 → R로도 바로 듦
    if (keyOf(near) !== 'R') { const bn = bitNear(); if (bn) { if (netOn) ws.send(JSON.stringify({ t: 'bit', x: bn.x, y: bn.y })); SND.play('place'); rUse(350); return; } } // 문·제단(M) 안내가 떠 있어도 발밑 바닥 재료는 R로 주움
    if (q && MPRules.POTIONS[q.id]) { if (performance.now() < RUSE.until) return; if (netOn) ws.send(JSON.stringify({ t: 'drink', face: player.face | 0 })); rUse(800); return; } // 물약 들고 R = 마시기 (연금술사: 회복 물약 던지기 · 독·부활 물약)
    if (q && MPRules.TURRET[q.id]) { if (player.scene !== 'dungeon') { handTip('🔧 우리 나라 비석 던전에서 들고 R = 앞 칸에 놓기'); return; } if (performance.now() < RUSE.until) return; const [x, y] = facingTile(); if (netOn) ws.send(JSON.stringify({ t: 'tuPut', x, y })); SND.play('place'); rUse(500); return; } // 터렛 들고 R = 놓기
    const QT = q && MPRules.TOOL_ITEMS[q.id];
    if (QT && QT.tool === 'staff' && !QT.job && player.scene !== 'inside') { castSkill(0); return; }
    if (near && R_KINDS.has(near.kind)) { rDown = true; pressE(); if (!hold.on) rUse(420); return; }
    if (QT && QT.w && canAttack()) { rAtk = true; atkDown(); return; } // 직업 도구 = 무기: R로도 공격 (꾹 = 차징)
    if (!(QT && QT.job) && canAttack()) { rAtk = true; atkDown(); return; } // 공격도 R 하나로 (J 없앰): 몬스터 영역·던전·훈련소에서 할 일이 없으면 맨주먹 (직업 도구는 위에서 그 무기로)
    if (QT && QT.job && !MPRules.NUM.pvp.on) { handTip(`${QT.wName || MPRules.WEAPONS[QT.w].name} · 싸우기는 아직 꺼져 있어요`); return; }
    if (q && MPRules.TOOL_ITEMS[q.id]) handTip(TOOL_USE[MPRules.TOOL_ITEMS[q.id].tool] || '');
  }
  let rAtk = false;
  // R 버튼 노란 고리: 0 = 막 씀 → 1 = 다시 쓸 수 있음 (꾹 누르는 일은 차오르는 진행)
  const RUSE = { until: 0, len: 1 }, PADR = { sig: '', p: -1 };
  const rUse = (ms) => { RUSE.until = performance.now() + ms; RUSE.len = ms; };
  function rRing() {
    const t = performance.now();
    if (hold.on && hold.ms) return Math.min(1, (t - hold.t0) / hold.ms);
    if (ATK.down && rAtk) return Math.min(1, (t - ATK.t0) / 550);
    let p = 1; const q = heldQ(), QT = q && MPRules.TOOL_ITEMS[q.id];
    if (QT && QT.w && PV.atkCd) { const el = t - PV.lastAtk; if (el < PV.atkCd) p = Math.min(p, el / PV.atkCd); }
    if (QT && QT.tool === 'staff' && !QT.job && SKCD[0] > t) p = Math.min(p, 1 - (SKCD[0] - t) / SKCDLEN[0]);
    if (RUSE.until > t) p = Math.min(p, 1 - (RUSE.until - t) / RUSE.len);
    return Math.max(0, p);
  }
  function padRUpdate() {
    const q = heldQ(), id = q ? q.id : '', sig = id + ':' + (TOOL_IM[id] ? 1 : 0) + (JOB_CV.has(id) ? 1 : 0), b = $('padR');
    if (sig !== PADR.sig) { PADR.sig = sig; const cv = $('padRIco'); if (id) slotIcon(cv, id); else { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.font = `${Math.round(cv.width * 0.62)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('✋', cv.width / 2, cv.height / 2 + 2); } b.classList.toggle('bare', !id); b.setAttribute('aria-label', `R ${id ? itemName(id) : '빈손'} 쓰기`); b.title = `R · ${id ? itemName(id) : '빈손'}`; }
    const pr = Math.round(rRing() * 100); if (pr === PADR.p) return;
    b.style.setProperty('--p', pr); if (pr >= 100 && PADR.p >= 0 && PADR.p < 100) { b.classList.remove('ready'); void b.offsetWidth; b.classList.add('ready'); } PADR.p = pr;
  }
  function releaseR() { if (rDown) { rDown = false; releaseE(); } if (rAtk) { rAtk = false; atkUp(); } }
  function pressM() {
    if (TITLE.on || OP.on || amDead()) return;
    if (!$('talk').hidden) { talkNext(); return; }
    if (modalOpen()) return;
    if (near && near.kind === 'bundle') { openBox('L' + near.id); return; }
    if (near && near.kind === 'dgEnter' && near.repair) { openPuzzle(near.t); return; } // 우리 비석: M = 수정 고치기 문제
    if (near && !R_KINDS.has(near.kind) && near.kind !== 'info') { pressE(); return; }
  }
  function pressC() { // 거래: 바로 옆 사람
    if (TITLE.on || OP.on || amDead() || modalOpen()) return; const t = tradeNearby();
    if (!t) { toast(zoneMe() !== 1 ? '거래는 중립 영역에서' : '옆 사람과 거래해요'); return; } ws.send(JSON.stringify({ t: 'tradeAsk', id: t.id }));
  }
  // ---- 가방 창 (혼자) · 상자 창 (왼쪽 상자 + 오른쪽 내 가방)
  const IV = { sel: null, box: null, amt: null };
  function openInv() { IV.sel = null; IV.box = null; $('ivSide').hidden = true; $('invBox').hidden = false; renderInvBox(); }
  function closeInv() { $('invBox').hidden = true; $('ivAmt').hidden = true; IV.sel = null; if (IV.box && netOn) ws.send(JSON.stringify({ t: 'boxShut' })); IV.box = null; }
  function openBox(id) { if (netOn) ws.send(JSON.stringify({ t: 'boxOpen', id })); }
  function onBox(m) { IV.box = { id: m.id, kind: m.kind, name: m.name, slots: m.slots }; IV.sel = null; $('ivSide').hidden = false; $('ivBoxName').textContent = m.name || (m.kind === 'bundle' ? '보자기' : '상자'); $('invBox').hidden = false; renderInvBox(); }
  function onBoxClose(id) { if (!IV.box || IV.box.id !== id) return; IV.box = null; $('ivSide').hidden = true; renderInvBox(); }
  function ivCells(el, arr, c, labels) {
    if (el.childElementCount !== arr.length) {
      el.innerHTML = arr.map((_, i) => `<button type="button" class="iv" data-c="${c}" data-i="${i}"><canvas width="32" height="32"></canvas><i></i><b hidden></b>${labels ? `<kbd>${i + 1}</kbd>` : ''}</button>`).join('');
      for (const b of el.querySelectorAll('.iv')) ivPress(b);
    }
    el.querySelectorAll('.iv').forEach((b, i) => { const q = arr[i]; slotFill(b, q, qSig(q)); b.classList.toggle('sel', !!IV.sel && IV.sel.c === c && IV.sel.i === i); b.classList.toggle('held', c === 'h' && hand() === i + 1); });
  }
  function renderInvBox() {
    ivCells($('ivBag'), MY_INV.s, 's'); ivCells($('ivHot'), MY_INV.h, 'h', true);
    if (IV.box) ivCells($('ivBoxGrid'), IV.box.slots, 'box');
    const sq = IV.sel && slotArr(IV.sel.c)[IV.sel.i];
    $('ivDrop').disabled = !(sq && IV.sel.c !== 'box');
  }
  const slotArr = (c) => (c === 'box' ? (IV.box ? IV.box.slots : []) : c === 'h' ? MY_INV.h : MY_INV.s);
  function ivPress(b) { // 짧게 = 고르기·옮기기, 꾹(0.45초) = 개수 고르기
    let tm = 0, long = false;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); long = false; clearTimeout(tm); tm = setTimeout(() => { long = true; ivLong(b.dataset.c, +b.dataset.i); }, 450); });
    for (const ev of ['pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(tm));
    b.addEventListener('pointerup', (e) => { e.preventDefault(); clearTimeout(tm); if (!long) ivTap(b.dataset.c, +b.dataset.i); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function ivSend(o) { if (netOn) ws.send(JSON.stringify(o)); }
  function ivTap(c, i, n) {
    const q = slotArr(c)[i];
    if (IV.box) { // 상자 창: 반대쪽으로 바로
      if (!q) return; if (c === 'box') ivSend({ t: 'boxMove', id: IV.box.id, from: 'box', i, n }); else ivSend({ t: 'boxMove', id: IV.box.id, from: c, i, n }); return;
    }
    if (!IV.sel) { if (q) { IV.sel = { c, i, n }; renderInvBox(); } return; }
    const S = IV.sel; IV.sel = null;
    if (S.c !== c || S.i !== i) ivSend({ t: 'invMove', a: { c: S.c, i: S.i }, b: { c, i }, n: S.n });
    renderInvBox();
  }
  function ivLong(c, i) {
    const q = slotArr(c)[i]; if (!q || q.n < 2) { ivTap(c, i); return; }
    IV.amt = { c, i }; $('ivAmtName').textContent = `${itemName(q.id)} 몇 개?`; const r = $('ivAmtN'); r.max = q.n; r.value = Math.ceil(q.n / 2); $('ivAmtV').textContent = r.value; $('ivAmt').hidden = false; SND.play('ok');
  }
  $('ivAmtN').addEventListener('input', () => { $('ivAmtV').textContent = $('ivAmtN').value; });
  $('ivAmtNo').addEventListener('click', () => { $('ivAmt').hidden = true; IV.amt = null; });
  $('ivAmtOk').addEventListener('click', () => { const A = IV.amt; $('ivAmt').hidden = true; IV.amt = null; if (!A) return; const n = +$('ivAmtN').value;
    if (IV.box) ivTap(A.c, A.i, n); else { IV.sel = { c: A.c, i: A.i, n }; renderInvBox(); } });
  $('ivClose').addEventListener('click', closeInv);
  $('ivSort').addEventListener('click', () => { IV.sel = null; ivSend({ t: 'invSort' }); });
  $('ivDrop').addEventListener('click', () => { const S = IV.sel; if (!S || S.c === 'box') return; IV.sel = null; ivSend({ t: 'drop', c: S.c, i: S.i, n: S.n }); });
  $('ivCraft').addEventListener('click', () => { closeInv(); if (CRAFT.tab === 'build' || CRAFT.tab === 'magic') { CRAFT.tab = 'tool'; cfFill(null); } openCraft(); }); // 가방에서: 도구 탭 (어디서나 만듦)
  $('ivProfile').addEventListener('click', () => { closeInv(); openProfile('look'); });
  $('ivAllIn').addEventListener('click', () => IV.box && ivSend({ t: 'boxAll', id: IV.box.id, dir: 'in' }));
  $('ivAllOut').addEventListener('click', () => IV.box && ivSend({ t: 'boxAll', id: IV.box.id, dir: 'out' }));
  $('ivBoxSort').addEventListener('click', () => IV.box && ivSend({ t: 'boxSort', id: IV.box.id }));
  $('invBox').addEventListener('pointerdown', (e) => { if (e.target === $('invBox')) closeInv(); });
  // ---- 패드 버튼: R(꾹 = 계속) · F(짧게 = 다음, 꾹 = 동그라미 메뉴) · M · C · E
  $('padR').addEventListener('pointerdown', (e) => { e.preventDefault(); pressR(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) $('padR').addEventListener(ev, releaseR);
  $('padM').addEventListener('pointerdown', (e) => { e.preventDefault(); pressM(); });
  $('padC').addEventListener('pointerdown', (e) => { e.preventDefault(); pressC(); });
  $('padE').addEventListener('pointerdown', (e) => { e.preventDefault(); if (modalOpen()) return; if (near && (near.kind === 'dgEnter' || near.kind === 'altar')) pressE(); else toast('E = 비석 가까이에서 던전 들어가기'); });
  { const RAD = { on: false, tm: 0, sel: 0, x0: 0, y0: 0 };
    const showRadial = () => { RAD.on = true; RAD.sel = hand(); const el = $('radial'); el.innerHTML = Array.from({ length: 7 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI * 2 / 7; return `<div class="rs" data-r="${i}" style="left:${Math.cos(a) * 96}px;top:${Math.sin(a) * 96}px"><canvas width="32" height="32"></canvas></div>`; }).join('');
      el.querySelectorAll('.rs').forEach((d, i) => { const cv = d.querySelector('canvas'); if (!i) drawHandIcon(cv); else if (MY_INV.h[i - 1]) slotIcon(cv, MY_INV.h[i - 1].id); d.classList.toggle('on', i === RAD.sel); }); el.hidden = false; SND.play('ok'); };
    $('padF').addEventListener('pointerdown', (e) => { e.preventDefault(); $('padF').setPointerCapture(e.pointerId); RAD.x0 = e.clientX; RAD.y0 = e.clientY; clearTimeout(RAD.tm); RAD.tm = setTimeout(showRadial, 350); });
    $('padF').addEventListener('pointermove', (e) => { if (!RAD.on) return; const dx = e.clientX - RAD.x0, dy = e.clientY - RAD.y0; if (Math.hypot(dx, dy) < 24) return; let a = Math.atan2(dy, dx) + Math.PI / 2; if (a < 0) a += Math.PI * 2; RAD.sel = Math.round(a / (Math.PI * 2 / 7)) % 7; $('radial').querySelectorAll('.rs').forEach((d, i) => d.classList.toggle('on', i === RAD.sel)); });
    const up = () => { clearTimeout(RAD.tm); if (RAD.on) { RAD.on = false; $('radial').hidden = true; setHand(RAD.sel); } else setHand(near && near.kind === 'equip' ? near.slot : hand() + 1); };
    $('padF').addEventListener('pointerup', (e) => { e.preventDefault(); up(); });
    $('padF').addEventListener('pointercancel', () => { clearTimeout(RAD.tm); RAD.on = false; $('radial').hidden = true; });
  }
  // 땅에 떨어진 물건 그림 (캐시)
  const LOOT_ART = new Map();
  function lootArt(id) { if (LOOT_ART.has(id)) return LOOT_ART.get(id); const c = document.createElement('canvas'); c.width = c.height = 32; slotIcon(c, id); if (!MPRules.TOOL_ITEMS[id] || TOOL_IM[id] || JOB_CV.has(id)) LOOT_ART.set(id, c); return c; }
  const BUNDLE_CV = pxRows(['......KK......', '.....KppK.....', '....KpPPpK....', '...KKKppKKK...', '..KpppKKpppK..', '.KpPPppppPPpK.', 'KpPPPpppppPPpK', 'KppPppPPppPppK', 'KpppppPPpppppK', 'KppppppppppppK', '.KppppppppppK.', '..KKKKKKKKKK..'], { K: '#2b2340', p: '#c2486a', P: '#ff8fb0' });
  let near = null, lastPKey = null;   // lastPKey = null: 다음 번에 꼭 새로 그림 ('' 로 하면 '안내 없음'과 같아서 주운 뒤에도 안내가 남던 버그) · { kind: 'portal'|'altar'|'board', t, text }
  function updatePrompt() {
    let best = null;
    if (player.scene === 'inside' && (player.room.kind === 'pal' || player.room.nb ? player.y >= (player.room.kind === 'pal' ? MPRules.PALACE.inH - 2 : player.room.h - 2) * TILE : shopNearDoor())) best = { kind: 'shopOut', text: '🚪 밖으로 나가기' }; // 꾸미기 가게 = 계산대 방 아래 문 앞 (32×36)
    if (player.scene === 'dungeon') best = dgPrompt();
    else if (player.scene !== 'ground') {
      if (player.room.nb) { const st = nbStation(); if (st) best = st; }
      for (const sp of player.room.sprites) {
        if (sp.board && Math.hypot(sp.x - player.x, sp.y + 16 - player.y) < 90) best = sp.prop && sp.prop.desk === 'wander' ? { kind: 'desk', text: '등록 창구 이용하기' } : { kind: 'board', text: '게시판 읽기' };
        if (sp.prop && sp.prop.bail && ONLINE && MY_NID && Math.hypot(sp.x - player.x, sp.y + 20 - player.y) < 100) best = { kind: 'bail', text: '면회실 · 우리 팀원 보석금 내기' };
        if (sp.prop && sp.prop.pal && Math.hypot(sp.x - player.x, sp.y - 20 - player.y) < 80) best = { kind: 'palProp', p: sp.prop.pal, text: sp.prop.pal === 'table' ? '🗺 전략 테이블' : sp.prop.pal === 'bin' ? '🗑 쓰레기통' : '👑 왕좌' };
        if (sp.prop && sp.prop.npc && !(best && best.kind === 'shopOut') && Math.hypot(sp.x - player.x, sp.y + 24 - player.y) < 96) best = { kind: 'npc', npc: sp.prop.npc, text: `${NPCS[sp.prop.npc].name}에게 말 걸기` };
        if (sp.prop && sp.prop.shop && Math.hypot(sp.x - player.x, sp.y + 20 - player.y) < 100) best = ONLINE ? { kind: 'shop', text: sp.prop.shop === 'build' ? '바닥·방벽·덫 사기' : '물건 보기' } : sp.prop.shop === 'vaccine' ? { kind: 'vaccine', text: `백신 사기 · 코인 ${vaccinePrice().toLocaleString()}` } : null;
      }
    } else {
      const tx = player.x / TILE, ty = player.y / TILE;
      const o = terrAt(tx | 0, ty | 0);
      if (o > 0) {
        const t = terrs[o];
        let n = null, nd = 52; for (const q of nodes) { const d = Math.hypot(q.x - player.x, q.y - player.y); if (d < nd) { nd = d; n = q; } }
        for (const [i] of STORE_AT) if (n && Math.hypot((i % W) * TILE + 16 - player.x, Math.floor(i / W) * TILE + 16 - player.y) < nd) n = null; // 저장소가 더 가까우면 저장소
        const tp = portalOf(t);
        if (tp && Math.hypot(tp[0] + 0.5 - tx, tp[1] + 0.5 - ty) < 1.8) best = { kind: 'portal', t, text: '하늘로 올라가기' };
        else if (n && !build.on) best = mined.has(n.id) ? { kind: 'info', text: '오늘은 다 캤어요 (내일 다시)' } : ONLINE && !MY_TOOLS.pick ? toolNeed('pick') : ONLINE ? { kind: 'mine', n, terr: n.id, nx: n.x, ny: n.y, text: '⛏ 금광 캐기 · E (수학 문제를 맞히면 캐져요)' } : { kind: 'node', n, text: '금광 캐기 · 코인' };
        else if (Math.hypot(t.altar[0] + 0.5 - tx, t.altar[1] + 0.5 - ty) < 2.4) {
          const own = ownerOf(t.id), mine = myView && own === myView.me.id;
          const canClaim = myView && !own && Object.keys(owners).some((k) => owners[k] === myView.me.id && terrs[k] && terrs[k].neighbors.includes(t.id));
          const N = own && nationsPub[own], st = N && N.steles ? N.steles.find((a) => a[0] === t.id) : null, cap = !!(N && N.capital === t.id), DG = MPRules.DG;
          const friend = own && (mine || !!(myView && (myView.allies || []).some((a) => a.id === own))), hpT = st ? ` · 💎 ${st[1]}/${st[2]}` : '';
          if (ONLINE && own && st) { // 비석 → 던전 (E) · 우리 비석이 깎였으면 M = 고치기 문제
            if (friend) best = { kind: 'dgEnter', t, repair: mine && st[1] < st[2], text: `⛏ ${mine ? '우리' : natName(own)} ${t.name} 비석 던전 · 지키러 들어가기${hpT}${mine && st[1] < st[2] ? ' · M = 고치기 문제' : ''}` };
            else if (DAY < DG.day && !testMode) best = { kind: 'info', text: `⛏ ${natName(own)}의 ${t.name} 비석 · ${DG.day}일차부터 던전 공격` };
            else if (cap && N.steles.length > 1) best = { kind: 'info', text: `⛏ ${natName(own)} 수도 비석 · 다른 비석 ${N.steles.length - 1}개를 먼저 깨요` };
            else best = { kind: 'dgEnter', t, text: `⚔ ${natName(own)} ${t.name} 비석 던전 · 들어가서 수식으로 공격${hpT}` }; }
          else if (ONLINE && own) best = { kind: 'info', text: mine ? `${t.name} 제단 · 비석 아님 (비석 = 수도 + 땅 10·15·20곳마다)` : `${natName(own)}의 ${t.name} 땅 · 비석을 깨면 뺏어요` };
          else best = { kind: 'altar', t, claim: canClaim, solvable: canClaim, text: canClaim ? `${t.name} · 문제 풀고 점령하기` : `${t.name} 제단 · 우리 땅과 붙어야 점령 가능` };
        }
      }
    }
    if (player.scene === 'ground' && ONLINE && best && best.t && (best.kind === 'altar' || best.kind === 'hit')) { // 저장소가 제단보다 가까우면 저장소
      const ptx = player.x / TILE, pty = player.y / TILE, dA = Math.hypot(best.t.altar[0] + 0.5 - ptx, best.t.altar[1] + 0.5 - pty);
      for (const [i] of STORE_AT) if (Math.hypot((i % W) + 0.5 - ptx, Math.floor(i / W) + 0.5 - pty) <= Math.min(1.9, dA)) { best = null; break; }
    }
    if (player.scene === 'ground' && ONLINE && build.on && !(best && best.kind === 'portal')) { const b = groundAction(); if (b) best = b; } // 설치 모드에선 설치가 먼저 (포털만 예외)
    if (!best && player.scene === 'ground' && ONLINE) best = groundAction();
    { const fr = fragNearby(); if (fr) best = fr; } // 멸망 조각이 제일 먼저
    if (!best || best.kind === 'info') { const kn = kingNearby(); if (kn) best = kn; } // 다른 나라 왕 옆: 동맹 계약 (거래는 사람을 클릭해서)
    if (player.scene === 'ground' && ONLINE) { let L0 = null, d0 = 50; for (const L of LOOTS.values()) { const d = Math.hypot(L.x - player.x, L.y - player.y); if (d < d0) { d0 = d; L0 = L; } } // 떨어진 물건이 제일 먼저 (빈손 R = 줍기)
      if (L0) best = L0.k === 'bundle' ? { kind: 'bundle', id: L0.id, text: `${L0.who ? L0.who + '의 ' : ''}보자기 열기 · R = 모두 줍기` } : { kind: 'loot', id: L0.id, text: `${itemName(L0.k)}${L0.n > 1 ? ` ×${L0.n}` : ''} 줍기` }; }
    const key = best ? best.kind + best.text : '';
    if (key !== lastPKey) { lastPKey = key; // (설치 모드를 꺼도 안내가 남던 버그: 마지막으로 보여 준 글자와 비교)
      $('prompt').hidden = !best;
      if (best) { const kk = keyOf(best); $('promptText').textContent = shortPrompt(best); $('promptKey').textContent = kk; $('promptKey').hidden = !kk; $('prompt').className = 'hud' + (best.kind === 'info' ? ' info' : kk === 'M' ? ' m' : ''); placeFloat(); }
    }
    near = best;
  }
  function shortPrompt(b) { // 안내는 아주 짧게: 첫 마디만 (그림 글자·괄호 빼고)
    let s = String(b.text || '').replace(/\([^)]*\)/g, '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F]/gu, '').trim();
    const parts = s.split(' · ').map((q) => q.trim()).filter(Boolean);
    s = b.kind === 'info' ? parts.slice(0, 2).join(' · ') : parts[0] || '';
    return s.replace(/\s*E 꾹.*$/, '').replace(/\s+/g, ' ').trim();
  }
  function placeFloat() { // 머리 위 안내(빛나는 키)·든 물건 이름 자리
    const pr = $('prompt'), ht = $('handTip'); if (pr.hidden && ht.hidden && $('lvUp').hidden) return;
    const cam = player.scene !== 'ground' ? skyCam : groundCam, cz = camZ(), sx = Math.round((player.x - cam.x) * cz), sy = Math.round((player.y - cam.y) * cz);
    if (!pr.hidden) { pr.style.setProperty('--px', sx + 'px'); pr.style.setProperty('--py', (sy - 74 * cz) + 'px'); }
    { const lu = $('lvUp'); if (!lu.hidden) { lu.style.setProperty('--px', sx + 'px'); lu.style.setProperty('--py', (sy - 96 * cz) + 'px'); } }
    if (!ht.hidden) { ht.style.setProperty('--px', sx + 'px'); ht.style.setProperty('--py', (sy - (pr.hidden ? 74 : 118) * cz) + 'px'); }
  }
  let toastTimer = 0;
  function toast(msg) { const el = $('toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800); }
  function facingTile() { const d = FACE_D[player.face | 0] || [0, 1]; return [Math.floor(player.x / TILE) + d[0], Math.floor(player.y / TILE) + d[1]]; }
  const ITEM_NAME = { floor: '바닥', wall: '방벽', trap: '덫' };
  // 땅에서 할 수 있는 일: 저장소, 설치 모드, 나무 베기, 방벽 부수기
  function groundAction() {
    const ptx = player.x / TILE, pty = player.y / TILE;
    for (const v of VILLAGE) if (Math.abs(v.fx - ptx) < (v.d1 - v.d0 + 1) / 2 + 0.6 && Math.abs(v.fy + 0.5 - pty) < 1.1) { if (v.kind === 'shop') return { kind: 'shopIn', v, text: '🚪 꾸미기 가게 들어가기' }; const D = MPRules.NBLD[v.kind]; return { kind: 'nbIn', k: v.kind, nid: v.k, text: `🚪 ${D.icon} ${D.name} 들어가기` }; } // 마을 건물 문 앞
    for (const p of PALACES.values()) { const G = palGeo(p); if (Math.hypot(p.x + G.door[0] + 1 - ptx, p.y + G.door[1] + 1.5 - pty) < 1.4) return { kind: 'palIn', p, text: palMay(p.nid) ? (p.nid === MY_NID ? '🏰 우리 왕궁 들어가기' : `🏰 ${natName(p.nid)} 왕궁 들어가기`) : `🏰 ${natName(p.nid)} 왕궁 · 그 나라·동맹만` }; }
    const [fx, fy] = facingTile(), i = fy * W + fx, e = TILES[i];
    if (palAtTile(fx, fy) && !build.on) return null; // 왕궁 안: 땅 일 ✋
    if (build.on && myView && build.moving) { // 옮기는 중: 앞 칸에 놓기
      return { kind: 'dropB', x: fx, y: fy, text: `여기에 ${build.moving.kind === 'store' ? '저장소' : build.moving.kind === 'portal' ? '하늘 포털' : '금광'} 놓기 (E) · 취소는 G` };
    }
    if (build.on && myView) { // 우리 저장소·우리 땅 금광 옆이면 옮기기
      for (const [i, nid] of STORE_AT) if (nid === MY_NID && Math.hypot((i % W) + 0.5 - ptx, Math.floor(i / W) + 0.5 - pty) < 1.9) return { kind: 'pickB', what: { kind: 'store' }, text: '저장소 옮기기 (E) → 옮길 자리에서 E' };
      for (const q of nodes) if (ownerOf(q.id) === MY_NID && Math.hypot(q.tx + 0.5 - ptx, q.ty + 0.5 - pty) < 1.6) return { kind: 'pickB', what: { kind: 'mine', terr: q.id }, text: '금광 옮기기 (E) → 옮길 자리에서 E' };
      { const hp = homePortal(); if (hp && Math.hypot(hp[0] + 0.5 - ptx, hp[1] + 0.5 - pty) < 1.6) return myView.me.isKing ? { kind: 'pickB', what: { kind: 'portal' }, text: '하늘 포털 옮기기 (왕) (E) → 수도 안 옮길 자리에서 E' } : { kind: 'info', text: '하늘 포털은 왕만 옮길 수 있어요' }; }
    }
    if (build.on && myView) {
      const B = BUILD_BY[build.id] || BUILD_BY.f_stone, tiles = shapeTiles(), shape = B.cat === 'trap' || B.cat === 'deco' || B.cat === 'fert' ? '1' : build.shape;
      if (B.cat === 'seed' || B.cat === 'fert' || B.cat === 'farm') { // 농사: 내 발밑 기준
        const [mx, my] = shape === '1' ? [Math.floor(player.x / TILE), Math.floor(player.y / TILE)] : [fx, fy], f = TILES[my * W + mx], have = myView.me.items[B.id] || 0, where = shape === '1' ? '발밑에' : '앞에';
        if (ownerOf(terrAt(mx, my)) !== MY_NID) return { kind: 'info', text: '농사는 우리 땅에서만 해요' };
        if (B.cat !== 'farm' && !MY_TOOLS.shovel) return { kind: 'info', text: TOOL_HINT('shovel') };
        if (B.cat !== 'farm') { const wh = wideFarm('harvest'); if (wh.length > 1) return { kind: 'harvest', tiles: wh, text: wideText(wh.length) }; }
        if (B.cat === 'seed' && have) { const wp = wideFarm('plant', have); if (wp.length > 1) return { kind: 'plant', tiles: wp, text: `🌱 ${B.name} 넓게 심기 ${wp.length}칸 (정원사 ${gardenN('plant')}×${gardenN('plant')}) · 남은 ${have}개` }; }
        if (f && f.k === 'farm' && f.n === MY_NID && f.crop && cropStage(f.crop) === 3) return { kind: 'harvest', tiles, text: `${CROPS[f.crop.c].name} 수확하기 (E)` };
        if (B.cat === 'farm') {
          if (f && f.k === 'farm' && f.n === MY_NID && !f.crop) return { kind: 'pickup', tiles, text: `${shape === '1' ? '발밑' : '앞'} 밭 거두기 (E)` };
          if (tiles.some(([tx2, ty2]) => palResAt(tx2, ty2))) return { kind: 'info', text: PAL_RES_T };
          if (!have) return { kind: 'info', text: '밭이 없어요 · 하늘 정원 천사에게서 사요' };
          return { kind: 'place', tiles, text: `${where} 밭 ${SHAPE_NAME[shape]} 갈기 · 남은 ${have}개` };
        }
        if (!f || f.k !== 'farm' || f.n !== MY_NID) return { kind: 'info', text: shape === '1' ? `밭 위에 서서 ${B.cat === 'seed' ? '심어요' : '비료를 줘요'} (밭은 농사 탭에서 깔아요)` : '앞에 우리 밭이 있어야 해요' };
        if (!have) return { kind: 'info', text: `${B.name}이(가) 없어요 · 하늘 정원 천사에게서 사요` };
        if (B.cat === 'seed') return f.crop ? { kind: 'info', text: `${CROPS[f.crop.c].name} 자라는 중 · ${fmtLeft(f.crop.d - (Date.now() - f.crop.at))} 남음` } : { kind: 'plant', tiles, text: `${B.name} ${SHAPE_NAME[shape]} 심기 · 남은 ${have}개` };
        return !f.crop ? { kind: 'info', text: '심은 작물이 없어요' } : f.crop.f ? { kind: 'info', text: '이미 비료를 줬어요' } : { kind: 'fert', tiles, text: `비료 주기 · 남은 시간 절반 (${fmtLeft(f.crop.d - (Date.now() - f.crop.at))} → ${fmtLeft((f.crop.d - (Date.now() - f.crop.at)) / 2)})` };
      }
      if (B.cat === 'floor') { // 바닥은 내 발밑 기준
        const [mx, my] = shape === '1' ? [Math.floor(player.x / TILE), Math.floor(player.y / TILE)] : [fx, fy], me2 = TILES[my * W + mx];
        if (ownerOf(terrAt(mx, my)) !== MY_NID) return { kind: 'info', text: '설치 모드 · 우리 땅에서만 깔 수 있어요' };
        if (me2 && me2.n === MY_NID && me2.k === 'floor' && tileItem(me2) === B.id) return { kind: 'pickup', tiles, text: `${shape === '1' ? '발밑' : '앞'} ${SHAPE_NAME[shape]} 거두기 (E)` };
        if (tiles.some(([tx2, ty2]) => palResAt(tx2, ty2))) return { kind: 'info', text: PAL_RES_T };
        const have = myView.me.items[B.id] || 0;
        if (!have) return { kind: 'info', text: `${B.name}이(가) 없어요 · 하늘 건축 상점에서 사요` };
        return { kind: 'place', tiles, text: `${shape === '1' ? '발밑에' : '앞에'} ${B.name} ${SHAPE_NAME[shape]} 깔기 · 남은 ${have}개` };
      }
      if ((e && e.n === MY_NID && e.k !== 'floor') || MY_TRAPS.has(i)) return { kind: 'pickup', tiles, text: `${SHAPE_NAME[shape]} 거두기 (E) · 바로 앞: ${e ? (BUILD_BY[tileItem(e)] || {}).name : '덫'}` };
      if (B.cat === 'bridge') { const have = myView.me.items[B.id] || 0, f2 = TILES[fy * W + fx]; if (!(tileAt(fx, fy) === T.WATER && !f2) && !(f2 && f2.k === 'water' && f2.n === MY_NID)) return { kind: 'info', text: '다리는 물(강·호수·우리 수로) 위에 놓아요 · 물을 바라보고 E' }; if (!have) return { kind: 'info', text: `${B.name}가 없어요 · 하늘 건축 상점에서 사요` }; return { kind: 'place', tiles, text: `${B.name} ${SHAPE_NAME[shape]} 놓기 · 남은 ${have}개 (우리 땅·다리에 이어서)` }; }
      if (ownerOf(terrAt(fx, fy)) !== MY_NID) return { kind: 'info', text: '설치 모드 · 우리 땅에만 놓을 수 있어요' };
      if (tiles.some(([tx2, ty2]) => palResAt(tx2, ty2))) return { kind: 'info', text: PAL_RES_T };
      const have = myView.me.items[B.id] || 0;
      if (!have) return { kind: 'info', text: `${B.name}이(가) 없어요 · 하늘 건축 상점에서 사요` };
      return { kind: 'place', tiles, text: `${B.name} ${SHAPE_NAME[shape]} 놓기 · 남은 ${have}개` };
    }
    if (MY_NID) for (const [id, r] of remotes) { // 우리 땅에 들어온 적 → 체포
      if (r.x == null || !r.nid || r.nid === MY_NID || Math.hypot(r.x - player.x, r.y - player.y) > 52) continue;
      if (ownerOf(terrAt(r.x / TILE | 0, r.y / TILE | 0)) === MY_NID) return { kind: 'arrest', id, text: `${r.name}${r.carry ? ' (도둑!)' : ''} 체포하기` };
    }
    if (MY_NID && myView) for (const b of BATTLES) { // 우리 전투의 전선 진지 근처
      if (!b.f || (b.att !== MY_NID && b.def !== MY_NID)) continue;
      if (!b.f.some((p) => Math.hypot(p[0] + 0.5 - ptx, p[1] + 0.5 - pty) <= MPRules.NUM.frontRange)) continue;
      if (b.att === MY_NID) return { kind: 'reinforce', battle: b.id, text: '전선 진지 · 병력 충원·빼기 (E)' };
      return { kind: 'info', text: '우리가 막는 전선 진지 · 방어 배치는 왕이 전쟁 창(B)에서 정해요' };
    }
    for (const [i, nid] of STORE_AT) if (Math.hypot((i % W) + 0.5 - ptx, Math.floor(i / W) + 0.5 - pty) < 1.9) {
      if (nid === MY_NID) return player.carry ? { kind: 'deposit', text: '훔쳐 온 것 저장소에 넣기' } : { kind: 'stoIn', i, nid, text: '🔨 우리 제작소 들어가기 (제작대 · 나라 상자)' };
      if (!MY_NID) return { kind: 'info', text: `${natName(nid)} 저장소` };
      if (player.carry) return { kind: 'info', text: '이미 훔친 걸 들고 있어요 · 우리 저장소로!' };
      return { kind: 'steal', nid, hold: MPRules.NUM.stealSec * 1000, text: `${natName(nid)} 저장소 털기 · E 꾹 ${MPRules.NUM.stealSec}초` };
    }
    if (ONLINE && !build.on) { const f = TILES[fy * W + fx], G = MPRules.GARDEN; // 앞의 묘목·나무 / 우리 밭 물 주기
      const waterOpt = (f, grow) => { const wetNow = (f.wet || 0) > Date.now(), thirsty = !wetNow || (grow && !grow.wt); if (!MY_TOOLS.can || !thirsty) return null; return MY_CAN > 0 || MY_ADMIN ? { kind: 'water', x: fx, y: fy, text: `💧 물 주기 (E) · 남은 물 ${MY_ADMIN ? '∞' : MY_CAN}${grow && !grow.wt ? ' · 자라는 시간 30% 줄어요' : ''}` } : { kind: 'info', text: '💧 물뿌리개가 비었어요 · 물가에서 E로 채워요' }; };
      if (f && f.k === 'sapling' && f.tree) {
        if (treeU(f.tree) >= 1) return MY_TOOLS.axe ? { kind: 'chop', x: fx, y: fy, hold: MPRules.NUM.chopSec * 1000, text: `🪓 다 자란 나무 베기 · E 꾹 (목재 +${G.treeWood} · 묘목 잘 나옴)` } : toolNeed('axe');
        return waterOpt(f, f.tree) || { kind: 'info', text: `🌳 나무 자라는 중 · ${fmtLeft(f.tree.d - (Date.now() - f.tree.at))} 남음${f.tree.wt ? ' · 💧' : ' · 물을 주면 빨라져요'}` };
      }
      if (MY_NID && f && f.k === 'farm' && f.n === MY_NID && !(f.crop && cropStage(f.crop) === 3) && (f.crop || !((f.wet || 0) > Date.now()))) { const w2 = waterOpt(f, f.crop); if (w2) return w2; }
    }
    if (MY_NID) for (const [hx, hy] of [[Math.floor(ptx), Math.floor(pty)], [fx, fy]]) { // 발밑·앞의 우리 밭: 수확 / 남은 시간
      const f = TILES[hy * W + hx]; if (!f || f.k !== 'farm' || f.n !== MY_NID || !f.crop) continue;
      if (cropStage(f.crop) === 3) return MY_TOOLS.shovel ? (() => { const wh = wideFarm('harvest'); return wh.length > 1 ? { kind: 'harvest', tiles: wh, text: wideText(wh.length) } : { kind: 'harvest', tiles: [[hx, hy]], text: `${CROPS[f.crop.c].name} 수확하기 (E)` }; })() : (toolNeed('shovel') || { kind: 'info', text: `${CROPS[f.crop.c].name} 다 자람` });
      if (hx === Math.floor(ptx) && hy === Math.floor(pty)) return { kind: 'info', text: `${CROPS[f.crop.c].name} 자라는 중 · ${fmtLeft(f.crop.d - (Date.now() - f.crop.at))} 남음${f.crop.w ? ' · 💧수로' : ''}${f.crop.f ? ' · 🌿비료' : ''}` };
    }
    { const fe = TILES[fy * W + fx], wet = (tileAt(fx, fy) === T.WATER && !(fe && fe.k === 'bridge')) || (fe && fe.k === 'water'); if (wet && ONLINE && !build.on && MY_TOOLS.can && MY_CAN < MPRules.GARDEN.canMax && !MY_ADMIN) return { kind: 'fillCan', x: fx, y: fy, text: `💧 물뿌리개 채우기 (E) · 지금 ${MY_CAN}/${MPRules.GARDEN.canMax}` }; }
    { const fe = TILES[fy * W + fx], wet = (tileAt(fx, fy) === T.WATER && !(fe && fe.k === 'bridge')) || (fe && fe.k === 'water') || (GFLOOR.size && isWater(GFLOOR.get(fy * W + fx))); if (wet && MY_NID && !build.on) { const r = !MY_TOOLS.rod ? toolNeed('rod') : { kind: 'fish', x: fx, y: fy, text: `낚시하기 (E)${WEATHER === 'rain' ? ' · 🌧 비 보너스' : ''}` }; if (r) return r; } } // 물을 바라보면 낚시
    if (ONLINE && !build.on && !(MY_TOOLS.axe && treeAt(fx, fy))) for (const [bx, by] of bitSpots(ptx, pty, fx, fy)) { const bi = by * W + bx, b = !TILES[bi] && MPRules.groundBit(tileAt, bx, by); if (b && !bitGoneC(bi)) return { kind: 'bit', x: bx, y: by, text: `${MPRules.BITS[b].name} 줍기` }; } // 바닥 재료: R로 줍기 (도끼 들고 나무를 보고 있으면 나무 베기가 먼저)
    { const fe = TILES[fy * W + fx]; if (ONLINE && !build.on && fe && fe.k === 'hole') { // 판 구덩이: 묘목 심기 · (삽) 다시 메우기
        if (MY_BAG.m_sapling > 0 || MY_ADMIN) return { kind: 'sapling', x: fx, y: fy, text: '묘목 심기' };
        return MY_TOOLS.shovel ? { kind: 'hole', x: fx, y: fy, text: '메우기' } : null; } }
    if (MY_TOOLS.shovel && ONLINE && !build.on && !TILES[fy * W + fx] && !treeAt(fx, fy) && tileAt(fx, fy) === T.GRASS && zoneAt(fx, fy) !== 1) { const ow = ownerOf(terrAt(fx, fy)); if (!ow || ow === MY_NID) return { kind: 'hole', x: fx, y: fy, text: '땅 파기' }; } // 삽을 들면 땅 파기가 먼저
    if (treeAt(fx, fy) && ONLINE && !build.on) { const r = MY_TOOLS.axe ? { kind: 'chop', x: fx, y: fy, hold: MPRules.NUM.chopSec * 1000, text: '🪓 나무 베기 · E 꾹 (목재 ➔ 가방)' } : toolNeed('axe'); if (r) return r; } // 맨손으론 못 벰
    { const P = ONLINE && !build.on && !treeAt(fx, fy) && MPRules.plantKind(tileAt(fx, fy), fx, fy); if (P && !pickedNow(fy * W + fx)) return { kind: 'gather', x: fx, y: fy, hold: MPRules.NUM.gatherSec * 1000, text: `${P.mat === 'm_flower' ? '🌸 꽃 따기' : '🌿 ' + P.name + ' 뜯기'} · E 꾹` }; } // 풀·꽃 채집
    if (ONLINE && !build.on && !TILES[fy * W + fx] && !treeAt(fx, fy) && tileAt(fx, fy) === T.GRASS) { const ow = ownerOf(terrAt(fx, fy)); // 빈 풀밭: 괭이질(꾹)
      if (MY_TOOLS.hoe && MY_NID && ow === MY_NID) return { kind: 'till', x: fx, y: fy, hold: MPRules.GARDEN.tillSec * 1000, text: '괭이로 일구기' }; }
    if (tileAt(fx, fy) === T.MOUNTAIN && ONLINE && !build.on) return !MY_TOOLS.pick ? toolNeed('pick') : (MPRules.MINE_REST - (Date.now() - (ROCK_AT.get(fy * W + fx) || 0)) > 0 ? { kind: 'info', text: `⛰ 쉬는 바위 · ${Math.ceil((MPRules.MINE_REST - (Date.now() - ROCK_AT.get(fy * W + fx))) / 1000)}초 뒤 · 옆 칸을 캐 봐요` } : { kind: 'dig', x: fx, y: fy, hold: MPRules.NUM.chopSec * 1000, text: '⛏ 산 캐기 · R 꾹 (돌 2 · 가끔 철)' });
    if (e && e.k === 'wall' && e.n === MY_NID && MY_JOB === 'mechanic' && (e.hp ?? (e.max || MPRules.NUM.buildHp)) < (e.max || MPRules.NUM.buildHp)) return { kind: 'repairB', x: fx, y: fy, text: `🔧 ${(BUILD_BY[tileItem(e)] || {}).name || '벽'} 고치기 · E (꾹 = 계속) · 내구도 ${e.hp}/${e.max || MPRules.NUM.buildHp}` };
    if (e && e.k === 'wall' && e.n !== MY_NID) return { kind: 'hitB', x: fx, y: fy, text: `${natName(e.n)} ${(BUILD_BY[tileItem(e)] || {}).name || '벽'} 때리기 · E (꾹 = 계속) · 내구도 ${e.hp ?? MPRules.NUM.buildHp}/${MPRules.NUM.buildHp}` };
    return null;
  }
  function bitNear() { if (player.scene !== 'ground' || !ONLINE || build.on) return null; const [fx, fy] = facingTile(); for (const [bx, by] of bitSpots(player.x / TILE, player.y / TILE, fx, fy)) { const bi = by * W + bx, b = !TILES[bi] && MPRules.groundBit(tileAt, bx, by); if (b && !bitGoneC(bi)) return { x: bx, y: by }; } return null; }
  function bitSpots(ptx, pty, fx, fy) { const cx = Math.floor(ptx), cy = Math.floor(pty), out = [[cx, cy], [fx, fy]]; // 바닥 재료 찾는 칸: 발밑 · 앞 · 둘레 8칸(가까운 순) — 12/10 중립 지역에서 그림만 보이고 안 주워지던 것 고침
    const ring = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) ring.push([cx + dx, cy + dy, Math.hypot(cx + dx + 0.5 - ptx, cy + dy + 0.5 - pty)]);
    return out.concat(ring.filter((q) => q[2] < 1.45).sort((a, b) => a[2] - b[2]).map(([x, y]) => [x, y])); }
  // 꾹 누르기 (나무 베기 2초, 방벽 부수기 5초)
  const hold = { on: false, t0: 0, ms: 0, kind: '', x: 0, y: 0 };
  let stunUntil = 0, jailUntil = 0;
  let hitTimer = 0, hitOn = false;
  let farmFlash = 0;
  let waterFlash = 0;
  function curAct() { return performance.now() < waterFlash ? 'water' : performance.now() < farmFlash ? 'farm' : FISHING.on ? 'fish' : hitOn ? 'hit' : hold.on ? ({ chop: 'chop', mine: 'mine', dig: 'dig', gather: 'farm', till: 'till' }[hold.kind] || null) : null; }
  function pressE() { if (near && near.kind === 'mine') { startMine(near); return; } if (near && (near.kind === 'hitB' || near.kind === 'repairB')) { const n = near, go = () => { if (netOn) ws.send(JSON.stringify({ t: n.kind, x: n.x, y: n.y })); player.atkT = 0.2; }; go(); clearInterval(hitTimer); hitTimer = setInterval(go, 420); hitOn = true; return; } if (near && near.hold) startHold(near); else interact(); }
  function releaseE() { clearInterval(hitTimer); hitOn = false; if (hold.on && hold.kind === 'till' && hold.alt && performance.now() - hold.t0 < 300) { hold.on = false; farmFlash = performance.now() + 500; if (netOn) ws.send(JSON.stringify({ t: 'sapling', x: hold.x, y: hold.y })); return; } if (hold.on && hold.kind !== 'mine') cancelHold(); }
  function startHold(n) {
    Object.assign(hold, { on: true, t0: performance.now(), ms: n.hold, kind: n.kind, x: n.x, y: n.y });
    hold.nid = n.nid; hold.alt = n.alt || null; hold.terr = n.terr; hold.nx = n.nx; hold.ny = n.ny;
    if (n.kind === 'mine') ws.send(JSON.stringify({ t: 'mineStart', terr: n.terr }));
    if (n.kind === 'break') ws.send(JSON.stringify({ t: 'breakStart', x: n.x, y: n.y }));
    if (n.kind === 'steal') ws.send(JSON.stringify({ t: 'stealStart', nid: n.nid }));
  }
  function cancelHold() { hold.on = false; }
  function tickHold() {
    if (!hold.on || performance.now() - hold.t0 < hold.ms) return;
    hold.on = false;
    if (netOn) ws.send(JSON.stringify(hold.kind === 'mine' ? { t: 'mine', terr: hold.terr } : hold.kind === 'steal' ? { t: 'steal', nid: hold.nid } : { t: hold.kind === 'chop' ? 'chop' : hold.kind === 'dig' ? 'dig' : hold.kind === 'gather' ? 'gather' : hold.kind === 'till' ? 'till' : 'breakWall', x: hold.x, y: hold.y }));
  }
  // 설치 모드 (G): 저장소의 바닥·방벽·덫을 바로 앞 칸에 놓기
  const build = { on: false, id: 'f_stone', tab: 'all', shape: '1' };
  const SHAPE_NAME = { 1: '1칸', h3: '가로 3칸', v3: '세로 3칸', s3: '3×3' };
  // 설치 모양: 바라보는 방향으로는 앞으로 뻗고, 옆 방향은 가운데 맞춤
  function gardenN(kind) { const J = MPRules.JOBS.gardener; return MY_JOB === 'gardener' && MY_JS >= 2 ? (kind === 'harvest' ? J.harvestN : J.plantN)[MY_JS - 1] : 0; } // 정원사 각성2·3: 넓게 수확·심기
  const gardenAll = () => MY_JOB === 'gardener' && !!(MPRules.JOBS.gardener.harvestAll || [])[MY_JS - 1]; // 각성3: 우리 나라 다 자란 작물 전부
  const wideText = (n) => gardenAll() ? `🌱 우리 나라 다 자란 작물 전부 수확 ${n}칸 (E)` : `🌱 넓게 수확 ${n}칸 (정원사 ${gardenN('harvest')}×${gardenN('harvest')}) (E)`;
  function wideFarm(kind, max = 999) { const N = gardenN(kind), out = []; if (!N || !MY_NID) return out; const cx = Math.floor(player.x / TILE), cy = Math.floor(player.y / TILE), h0 = Math.floor((N - 1) / 2);
    if (kind === 'harvest' && gardenAll()) { for (const k in TILES) { const f = TILES[k], i = +k; if (f && f.k === 'farm' && f.n === MY_NID && f.crop && cropStage(f.crop) === 3) out.push([i % W, Math.floor(i / W)]); } // 맨 앞 = 내 옆 칸 (서버가 여기서 하는지 봄)
      return out.sort((p, q) => Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy)); }
    for (let y = cy - h0; y < cy - h0 + N; y++) for (let x = cx - h0; x < cx - h0 + N; x++) { if (x < 0 || y < 0 || x >= W) continue; const f = TILES[y * W + x]; if (!f || f.k !== 'farm' || f.n !== MY_NID) continue;
      if (kind === 'harvest' ? f.crop && cropStage(f.crop) === 3 : !f.crop) { out.push([x, y]); if (out.length >= max) return out; } }
    return out; }
  function shapeTiles() {
    const cat = (BUILD_BY[build.id] || {}).cat, shape = cat === 'trap' || cat === 'deco' || cat === 'fert' ? '1' : build.shape;
    if ((cat === 'floor' || cat === 'farm' || cat === 'seed' || cat === 'fert') && shape === '1') return [[Math.floor(player.x / TILE), Math.floor(player.y / TILE)]]; // 바닥·밭·씨앗 1칸은 발밑, 여러 칸은 앞으로
    const d = FACE_D[player.face | 0] || [0, 1], [fx, fy] = facingTile();
    const wx = shape === 'h3' || shape === 's3' ? 3 : 1, wy = shape === 'v3' || shape === 's3' ? 3 : 1;
    const xs = wx === 1 ? [fx] : d[0] ? [0, 1, 2].map((k) => fx + k * d[0]) : [fx - 1, fx, fx + 1];
    const ys = wy === 1 ? [fy] : d[1] ? [0, 1, 2].map((k) => fy + k * d[1]) : [fy - 1, fy, fy + 1];
    const out = []; for (const y of ys) for (const x of xs) out.push([x, y]); return out;
  }
  function placeBuildBar() { // 채팅창 오른쪽 ~ 미니맵 왼쪽 사이에 딱 맞게
    const bb = $('buildBar'); if (bb.hidden) return;
    const ch = $('chat'), mi = $('mini'), vwid = innerWidth;
    const L = !ch.hidden && !document.body.classList.contains('chatTuck') ? ch.getBoundingClientRect().right + 10 : 44;
    const R = !mi.hidden ? vwid - mi.getBoundingClientRect().left + 10 : 8;
    if (vwid - L - R < 360) { bb.style.left = '8px'; bb.style.right = '8px'; } else { bb.style.left = L + 'px'; bb.style.right = R + 'px'; }
  }
  addEventListener('resize', placeBuildBar);
  const BB_TABS = [['all', '전체'], ['floor', '바닥'], ['wall', '벽·기둥'], ['deco', '장식'], ['trap', '덫'], ['bridge', '🌉 다리'], ['farm', '🌱 농사']];
  function setBuild(on, id) {
    if (on && !myView) { toast('나라가 있어야 설치할 수 있어요'); return; }
    if (on && player.scene !== 'ground') { toast('설치 모드는 땅에서만 쓸 수 있어요'); return; }
    build.on = on; if (id) build.id = id; if (!on) build.moving = null;
    if (on && !id && myView && !(myView.me.items[build.id] > 0)) { const f = MPRules.BUILD.find((x) => x.cat !== 'crop' && myView.me.items[x.id] > 0); if (f) build.id = f.id; } // 켤 때 가진 물건으로
    document.body.classList.toggle('building', on);
    $('buildBar').hidden = !on; if (on) renderBuildTray();
    near = null;
  }
  function renderBuildTray() { // 쿠킹덤식 보관함: 위에 종류 탭, 아래 카드 줄 (그림 + 남은 개수)
    const items = (myView && myView.me.items) || {}, cat = (BUILD_BY[build.id] || {}).cat;
    $('buildBar').dataset.theme = (BUILD_BY[build.id] || {}).theme || 'heaven'; // 보관함 색 = 고른 물건의 테마
    placeBuildBar();
    $('bbTabs').innerHTML = BB_TABS.map(([k, l]) => `<button type="button" data-bt="${k}" aria-pressed="${k === build.tab}">${l}</button>`).join('');
    for (const b of $('bbTabs').querySelectorAll('[data-bt]')) b.onclick = () => { build.tab = b.dataset.bt; const inTab = (x) => x.cat !== 'crop' && (build.tab === 'all' || (build.tab === 'farm' ? FARM_CATS.has(x.cat) : x.cat === build.tab)); const cur = BUILD_BY[build.id]; if (!cur || !inTab(cur)) { const f = MPRules.BUILD.find((x) => inTab(x) && items[x.id] > 0) || MPRules.BUILD.find(inTab); if (f) build.id = f.id; } near = null; renderBuildTray(); }; // 탭을 바꾸면 그 탭의 가진 물건을 자동으로 고름
    const list = MPRules.BUILD.filter((b) => b.cat !== 'crop' && (build.tab === 'all' ? true : build.tab === 'farm' ? FARM_CATS.has(b.cat) : b.cat === build.tab)).sort((a, b) => (items[b.id] > 0) - (items[a.id] > 0));
    $('bbList').innerHTML = list.map((b) => `<button type="button" class="bbCard${items[b.id] ? '' : ' none'}" data-bid="${b.id}" aria-pressed="${b.id === build.id}"><canvas width="64" height="64"></canvas><span>${b.name}</span><i>${items[b.id] || 0}</i><em>${MPRules.THEMES[b.theme]}</em></button>`).join('') || '<p class="bbEmpty">아직 없어요 · 하늘 건축 상점에서 사요</p>';
    for (const c of $('bbList').querySelectorAll('[data-bid]')) { itemIcon(c.querySelector('canvas'), c.dataset.bid); c.onclick = () => { build.id = c.dataset.bid; renderBuildTray(); near = null; }; }
    for (const b of document.querySelectorAll('#buildBar [data-shape]')) { b.setAttribute('aria-pressed', String(b.dataset.shape === build.shape)); b.disabled = cat === 'trap' || cat === 'deco'; }
  }
  for (const b of document.querySelectorAll('#buildBar [data-shape]')) b.addEventListener('click', () => { build.shape = b.dataset.shape; renderBuildTray(); near = null; });
  $('buildOff').addEventListener('click', () => setBuild(false));
  // 우리 저장소 창
  let STORE_TAB = 'all';
  function resIcon(cv, kind) { // 저장소 재료 그림 (직접 그림)
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height); g.save(); g.translate(cv.width / 2, cv.height / 2); g.scale(2, 2);
    if (kind === 'stone' || kind === 'ore') { g.restore(); matIcon(g, 'm_' + kind, cv.width, cv.height); return; } // 저장소: 돌·철
    if (kind === 'wood') { g.restore(); matIcon(g, 'm_wood', cv.width, cv.height); return; } // 통나무 그림
    if (kind === 'army' && TOOL.sword && TOOL.sword.diag) { g.restore(); const c = TOOL.sword.cv, k = Math.floor(Math.min(cv.width * 0.8 / c.width, cv.height * 0.8 / c.height)) || 1; g.imageSmoothingEnabled = false; g.drawImage(c, Math.round((cv.width - c.width * k) / 2), Math.round((cv.height - c.height * k) / 2), c.width * k, c.height * k); return; } // 철검 그림
    if (kind === 'coin' && ART.x_coin) { g.drawImage(ART.x_coin, -10, -10, 20, 20); } /* 저장소: 받은 코인 그림 (멈춤) */ else if (kind === 'coin') { g.fillStyle = '#2b2340'; pxDisc(g, 0, 0, 10); g.fillStyle = '#b8862b'; pxDisc(g, 0, 0, 8); g.fillStyle = '#ffd84d'; pxDisc(g, -1, -1, 7); g.fillStyle = '#fff6c8'; g.fillRect(-4, -5, 4, 2); g.fillStyle = '#b8862b'; g.fillRect(-1, -4, 2, 8); }
    if (kind === 'army') { g.fillStyle = '#2b2340'; g.fillRect(-2, -12, 4, 18); g.fillStyle = '#e8ecf4'; g.fillRect(-1, -11, 2, 15); g.fillStyle = '#e8c260'; g.fillRect(-6, 4, 12, 3); g.fillStyle = '#8a5a2b'; g.fillRect(-1, 7, 2, 5); g.fillStyle = '#ffd84d'; g.fillRect(-2, 11, 4, 2); }
    if (kind === 'wood') { for (const [x, y] of [[-6, 2], [4, 2], [-1, -6]]) { g.fillStyle = '#2b2340'; g.fillRect(x - 6, y - 4, 12, 9); g.fillStyle = '#9a6a3a'; g.fillRect(x - 5, y - 3, 10, 7); g.fillStyle = '#e0aa6a'; pxDisc(g, x + 3, y, 3); g.fillStyle = '#b07a44'; g.fillRect(x + 2, y - 1, 2, 2); } }
    if (kind === 'vaccine') { g.restore(); g.save(); g.drawImage(ICON.vaccine, 0, 0, 16, 16, cv.width / 2 - 24, cv.height / 2 - 24, 48, 48); }
    g.restore();
  }
  function openStore() { // 우리 저장소: 재료 4개는 크게, 물건은 그림 카드로 (종류 탭)
    const me = myView && myView.me; if (!me) return;
    const sa = $('storeArt'), sg = sa.getContext('2d'); sg.imageSmoothingEnabled = false; const grd = sg.createLinearGradient(0, 0, 0, 120); grd.addColorStop(0, '#bfe6ff'); grd.addColorStop(1, '#e9f7d8'); sg.fillStyle = grd; sg.fillRect(0, 0, 120, 120);
    const im = ART.x_b_barn; if (im) { const k = Math.max(1, Math.floor(Math.min(100 / im.width, 110 / im.height))); sg.drawImage(im, 60 - im.width * k / 2, 110 - im.height * k, im.width * k, im.height * k); }
    $('storeName').textContent = `${natName(MY_NID)} 저장소`;
    $('storeRes').innerHTML = [['army', '병력', me.army], ['wood', '목재', me.wood], ['stone', '돌', me.stone], ['ore', '철', me.ore]].map(([k, l, v]) => `<div class="stR"><canvas data-res="${k}" width="56" height="56"></canvas><span>${l}</span><b>${(v || 0).toLocaleString()}</b></div>`).join('');
    for (const c of $('storeRes').querySelectorAll('[data-res]')) resIcon(c, c.dataset.res);
    const TABS = [['all', '전체'], ['build', '건축 자재'], ['farm', '농사'], ['crop', '작물·물고기']];
    const inTab = (b) => STORE_TAB === 'all' || (STORE_TAB === 'build' ? ['floor', 'wall', 'deco', 'trap', 'bridge'].includes(b.cat) : STORE_TAB === 'farm' ? FARM_CATS.has(b.cat) : b.cat === 'crop');
    $('storeTabs').innerHTML = TABS.map(([k, l]) => `<button type="button" data-st="${k}" aria-pressed="${k === STORE_TAB}">${l}</button>`).join('');
    for (const b of $('storeTabs').querySelectorAll('[data-st]')) b.onclick = () => { STORE_TAB = b.dataset.st; openStore(); };
    const own = MPRules.BUILD.filter((b) => (me.items[b.id] || 0) > 0 && inTab(b));
    $('storeBody').innerHTML = own.length ? own.map((b) => `<div class="stItem"><canvas data-ico="${b.id}" width="64" height="64"></canvas><span>${b.name}</span><i>${me.items[b.id]}</i></div>`).join('') : `<p class="stEmpty">${STORE_TAB === 'crop' ? '아직 수확한 작물이 없어요 · 밭에서 키워 보세요' : '아직 없어요 · 옆 제작대에서 재료로 만들어요'}</p>`;
    for (const c of $('storeBody').querySelectorAll('[data-ico]')) itemIcon(c, c.dataset.ico);
    $('storeBox').hidden = false;
  }
  $('storeBuild').addEventListener('click', () => { $('storeBox').hidden = true; setBuild(true); });
  $('storeClose').addEventListener('click', () => { $('storeBox').hidden = true; });
  $('shopClose').addEventListener('click', () => { $('shopBox').hidden = true; });
  const setChatTuck = (on) => { document.body.classList.toggle('chatTuck', on); $('chatTab').hidden = true; if (on) setTimeout(() => { if (document.body.classList.contains('chatTuck')) $('chatTab').hidden = false; }, 270); store('mp2026.chatTuck', on ? 1 : 0); setTimeout(placeBuildBar, 280); }; // 다 들어간 뒤에 꺼내는 버튼
  $('chatHide').addEventListener('click', () => setChatTuck(true)); $('chatTab').addEventListener('click', () => setChatTuck(false));
  if (store('mp2026.chatTuck')) setTimeout(() => setChatTuck(true), 0);
  $('ruleClose').addEventListener('click', () => { $('rulebook').hidden = true; });
  $('sGuide').addEventListener('click', () => { $('setBox').hidden = true; openGuide(); });
  $('help').addEventListener('click', openGuide);
  contractPad();
  $('btnBag').addEventListener('click', () => openInv()); $('pfClose').addEventListener('click', () => closeProfile()); for (const b of document.querySelectorAll('#pfTabs [data-pf]')) b.addEventListener('click', () => openProfile(b.dataset.pf)); $('bagClose').addEventListener('click', () => { $('bagBox').hidden = true; });
  $('bagGive').addEventListener('click', () => { const n = parseInt($('bagGiveN').value, 10) || 0; if (n > 0 && confirm(`내 코인 ${n}을(를) 나라에 기부할까요? (돌려받을 수 없어요)`)) ws.send(JSON.stringify({ t: 'donate', n })); });
  $('trqYes').addEventListener('click', () => { ws.send(JSON.stringify({ t: 'tradeAnswer', from: +$('tradeReq').dataset.from, yes: true })); $('tradeReq').hidden = true; });
  $('trqNo').addEventListener('click', () => { ws.send(JSON.stringify({ t: 'tradeAnswer', from: +$('tradeReq').dataset.from, yes: false })); $('tradeReq').hidden = true; });
  $('trReady').addEventListener('click', () => { if (TRADE.tid) { sendOffer(); setTimeout(() => ws.send(JSON.stringify({ t: 'tradeReady', tid: TRADE.tid })), 80); } });
  $('trGo').addEventListener('click', () => { if (TRADE.tid) ws.send(JSON.stringify({ t: 'tradeGo', tid: TRADE.tid })); });
  $('trExit').addEventListener('click', () => { if (TRADE.tid) ws.send(JSON.stringify({ t: 'tradeCancel', tid: TRADE.tid })); $('trade').hidden = true; TRADE.tid = null; });
  $('trCoinIn').addEventListener('change', () => { if (TRADE.tid) sendOffer(); });
  $('bkClose').addEventListener('click', () => { $('barracks').hidden = true; });
  $('bkPick').addEventListener('click', () => { warAction('setRace', { race: BARRACK_SEL }); setTimeout(() => { if (!$('barracks').hidden) renderBarracks(); }, 600); });
  renderRulebook();
  function interact() {
    if (!near) return;
    if (near.kind === 'water' || near.kind === 'sapling' || near.kind === 'fillCan' || near.kind === 'hole') { if (near.kind === 'water') waterFlash = performance.now() + 900; else farmFlash = performance.now() + 500; if (netOn) ws.send(JSON.stringify({ t: near.kind, x: near.x, y: near.y })); return; }
    if (near.kind === 'store') { openStore(); return; }
    if (near.kind === 'stoIn') { enterNb('sto', near.nid, near.i); return; }
    if (near.kind === 'nbIn') { enterNb(near.k, near.nid); return; }
    if (near.kind === 'anvil') { openNb('enh'); return; }
    if (near.kind === 'cauldron') { openNb('brew'); return; }
    if (near.kind === 'hatShop') { openShop('hat', 'stylist'); return; }
    if (near.kind === 'shopIn') { enterShop(near.v); return; }
    if (near.kind === 'palIn') { enterPalace(near.p); return; }
    if (near.kind === 'palProp') { const nk = nationsPub[player.room.nid]; toast(near.p === 'table' ? '🗺 전략 테이블 ➔ 다른 건물 설계도 (곧 열려요)' : near.p === 'bin' ? '🗑 쓰레기통 ➔ 가방 정리 (곧 열려요)' : `👑 왕좌 · ${nk && nk.kingName ? '왕 ' + nk.kingName : '왕'}`); return; }
    if (near.kind === 'shopOut') { leaveShop(); return; }
    if (near.kind === 'dgPick') { if (netOn) ws.send(JSON.stringify({ t: 'dgPick', id: near.id })); SND.play('place'); return; }
    if (near.kind === 'dgBoard') { openDgBoard(); return; }
    if (near.kind === 'tur') { if (netOn) ws.send(JSON.stringify({ t: 'tuFix', id: near.id })); SND.play('place'); return; }
    if (near.kind === 'dgLeave') { if (netOn) ws.send(JSON.stringify({ t: 'dgLeave' })); return; }
    if (near.kind === 'dgEnter') { if (netOn) ws.send(JSON.stringify({ t: 'dgEnter', terr: near.t.id })); return; }
    if (near.kind === 'bench') { CRAFT.tab = 'build'; openCraft(); return; }
    if (near.kind === 'shop') { openShop(); return; }
    if (near.kind === 'npc') { openTalk(near.npc); return; }
    if (near.kind === 'fish') { startFishing(near.x, near.y); return; }
    if (near.kind === 'frag') { ws.send(JSON.stringify({ t: 'frag', i: near.i })); return; }
    if (near.kind === 'tradeAsk') { ws.send(JSON.stringify({ t: 'tradeAsk', id: near.id })); return; }
    if (near.kind === 'allyMeet') { ws.send(JSON.stringify({ t: 'allyMeet', id: near.id })); toast('동맹 계약서를 펼쳤어요 · 두 왕 모두 서명해 주세요'); return; }
    if (near.kind === 'bail') { if (netOn) ws.send(JSON.stringify({ t: 'bailList' })); return; }
    if (near.kind === 'hit') { HITFX.set(near.t.id, performance.now() + 120); if (netOn) ws.send(JSON.stringify({ t: 'hit', terr: near.t.id })); return; }
    if (near.kind === 'pickB') { build.moving = near.what; near = null; toast('옮길 자리 앞에서 E · [우리 땅 + 건물과 2칸↑] ➔ ✅'); return; }
    if (near.kind === 'dropB') { if (netOn) ws.send(JSON.stringify(Object.assign({ t: 'moveB', x: near.x, y: near.y }, build.moving))); build.moving = null; near = null; return; }
    if (near.kind === 'place' || near.kind === 'pickup') { if (netOn) ws.send(JSON.stringify({ t: near.kind, tiles: near.tiles, id: build.id })); return; }
    if (near.kind === 'plant' || near.kind === 'fert' || near.kind === 'harvest') { farmFlash = performance.now() + 700; if (netOn) ws.send(JSON.stringify({ t: near.kind, tiles: near.tiles, id: build.id })); SND.play(near.kind === 'harvest' ? 'coin' : 'place'); return; }
    if (near.kind === 'info') { toast(near.text); return; }
    if (near.kind === 'reinforce') { openReinforce(near.battle); return; }
    if (near.kind === 'deposit') { if (netOn) ws.send(JSON.stringify({ t: 'deposit' })); return; }
    if (near.kind === 'arrest') { if (netOn) ws.send(JSON.stringify({ t: 'arrest', id: near.id })); return; }
    if (near.kind === 'node' && ONLINE) { if (mined.has(near.n.id)) { toast('이 금광은 오늘 이미 캤어요'); return; } if (netOn) ws.send(JSON.stringify({ t: 'mine', terr: near.n.id })); return; }
    if (near.kind === 'portal') ascend(near.t);
    else if (near.kind === 'node') {
      if (mined.has(near.n.id)) { toast('이 금광은 오늘 이미 캤어요'); return; }
      const got = 300 + Math.round(hash(near.n.id, DAY, 5) * 30) * 10;
      inv.coin += got; mined.add(near.n.id); store('mp2026.mined.d' + DAY, [...mined]); saveInv(); near = null;
      toast(`금광에서 코인 ${got}을 캤어요`);
    } else if (near.kind === 'vaccine') {
      const price = vaccinePrice();
      if (inv.coin < price) { toast(`코인이 ${(price - inv.coin).toLocaleString()} 모자라요`); return; }
      inv.coin -= price; inv.vaccine += 1; inv.bought += 1; saveInv(); near = null;
      toast(`백신을 샀어요 · 보유 ${inv.vaccine}개 (다음 가격 ${vaccinePrice().toLocaleString()})`);
    }
    else if (near.kind === 'altar') { if (near.solvable) openPuzzle(near.t); else toast(near.text); }
    else if (near.kind === 'desk') { $('wanderMsg').textContent = '나라가 없다면 여기서 등록하세요.'; renderWander(); $('wanderBox').hidden = false; }
    else if (near.kind === 'board') {
      if (!DOOM) toast('[공지] 신들은 아직 침묵하고 있다.');
      else toast(`[신탁] ${LAST_DAY}일차(12/${13 + LAST_DAY}), 균열이 열리고 몬스터가 쏟아진다. 나라를 키우고 지킬 준비를 하라.`);
    }
  }

  function portalOf(t) { // 하늘 포털 자리: 나라 수도면 왕이 옮긴 자리(없으면 기본), 주인 없는 수도 후보면 기본 자리
    if (!t) return null; const nid = ownerOf(t.id), n = nid && nationsPub[nid];
    if (n && n.capital === t.id) return n.portal || MPRules.portalSpot(t, tileAt);
    return !nid && t.capitalCandidate ? t.portal : null;
  }
  const homePortal = () => portalOf(home) || MPRules.portalSpot(home, tileAt);
  function goHome() {
    if (player.scene === 'sky') { descend(); return; }
    const mine = myView && terrs[myView.me.capital];
    if (!mine && ZINFO && ZINFO.spawns && ZINFO.spawns.length) { // 나라 없음: 가까운 중립 광장으로
      const sp = ZINFO.spawns.slice().sort((a, b) => Math.hypot(a[0] * TILE - player.x, a[1] * TILE - player.y) - Math.hypot(b[0] * TILE - player.x, b[1] * TILE - player.y))[0];
      player.x = sp[0] * TILE + 16; player.y = sp[1] * TILE + 16;
      if (!free(player.x, player.y, null)) teleportTo(sp[0], sp[1]);
      lastTerr = null; netTp = true; step.on = false; toast('중립 광장'); return;
    }
    const hp = homePortal();
    player.x = hp[0] * TILE + 16; player.y = (hp[1] + 1) * TILE + 16;
    if (!free(player.x, player.y, null)) teleportTo(hp[0], hp[1] + 1);
    lastTerr = null; netTp = true; step.on = false;
    toast(`${home.name}`);
  }

  // ------------------------------------------------------------ 지도 이미지 (미니맵·세계 지도)
  // 지도 안개 (큰 지도·미니맵만 · 게임 화면은 그대로): 8×8칸 묶음. 안 가 본 곳은 검게, 우리 나라 땅은 늘 보임. 관리자는 다 보임
  const FOG_C = 8, FOG_R = 12; let FOG = null, FOG_W = 0, FOG_H = 0, fogCv = null, fogG = null, fogT = -1;
  function setFog(b64) {
    FOG_W = Math.ceil(W / FOG_C); FOG_H = Math.ceil(H / FOG_C); FOG = new Uint8Array(FOG_W * FOG_H);
    try { const bin = atob(b64 || ''); for (let k = 0; k < FOG.length; k++) FOG[k] = (bin.charCodeAt(k >> 3) >> (k & 7)) & 1; } catch (e) { /* 깨진 값 = 다 가림 */ }
    fogT = -1; buildFog();
  }
  // 바다·큰 호수 묶음(8×8칸이 다 물)은 가장 가까운 땅 묶음을 따라감 ➔ 해안을 밝히면 그 앞바다가 지도 끝까지 열림
  let SEA_OWN = null, SEA_BY = null;
  function seaOwners() {
    const N = FOG_W * FOG_H, own = new Int32Array(N).fill(-2), q = new Int32Array(N); let qh = 0, qt = 0; SEA_BY = new Map();
    for (let cy = 0; cy < FOG_H; cy++) for (let cx = 0; cx < FOG_W; cx++) { let wet = true;
      for (let y = cy * FOG_C; wet && y < Math.min(H, cy * FOG_C + FOG_C); y++) for (let x = cx * FOG_C; x < Math.min(W, cx * FOG_C + FOG_C); x++) { const t = terrain[y * W + x]; if (t !== T.VOID && t !== T.WATER) { wet = false; break; } }
      const k = cy * FOG_W + cx; if (!wet) { own[k] = k; q[qt++] = k; } }
    while (qh < qt) { const k = q[qh++], cx = k % FOG_W, cy = Math.floor(k / FOG_W);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= FOG_W || ny >= FOG_H) continue; const j = ny * FOG_W + nx; if (own[j] !== -2) continue;
        own[j] = own[k]; q[qt++] = j; if (!SEA_BY.has(own[k])) SEA_BY.set(own[k], []); SEA_BY.get(own[k]).push(j); } }
    SEA_OWN = own;
  }
  const fogVis = (k) => !!(FOG[k] || (SEA_OWN && SEA_OWN[k] >= 0 && SEA_OWN[k] !== k && FOG[SEA_OWN[k]]));
  function revealChunk(k) {
    if (!FOG || k < 0 || k >= FOG.length || FOG[k]) return; FOG[k] = 1; if (!fogG) return;
    let x0 = k % FOG_W, y0 = Math.floor(k / FOG_W), x1 = x0, y1 = y0;
    for (const j of (SEA_BY && SEA_BY.get(k)) || []) { const cx = j % FOG_W, cy = Math.floor(j / FOG_W); x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy); }
    paintFog((x0 - 1) * FOG_C, (y0 - 1) * FOG_C, (x1 + 2) * FOG_C, (y1 + 2) * FOG_C);
  }
  function revealAround(tx, ty) { // 서버와 같은 규칙으로 바로 밝힘 (서버가 저장·공유)
    if (!FOG || fogT === ty * 65536 + tx) return; fogT = ty * 65536 + tx;
    for (let cy = Math.max(0, Math.floor((ty - FOG_R) / FOG_C)); cy <= Math.min(FOG_H - 1, Math.floor((ty + FOG_R) / FOG_C)); cy++) for (let cx = Math.max(0, Math.floor((tx - FOG_R) / FOG_C)); cx <= Math.min(FOG_W - 1, Math.floor((tx + FOG_R) / FOG_C)); cx++) {
      const nx = Math.max(cx * FOG_C, Math.min(tx, cx * FOG_C + FOG_C - 1)), ny = Math.max(cy * FOG_C, Math.min(ty, cy * FOG_C + FOG_C - 1));
      if (Math.hypot(nx - tx, ny - ty) <= FOG_R) revealChunk(cy * FOG_W + cx);
    }
  }
  // 희뿌연 구름 안개: 묶음 경계는 부드럽게 번지고(이웃 묶음 사이를 섞음 + 구름 무늬로 들쭉날쭉), 속은 하얀 구름이 지도를 거의 가림
  let CLOUD = null;
  function cloudNoise() { // 3겹 값 노이즈 (0~1), 한 번만 만듦
    const N = new Float32Array(W * H), sm = (t) => t * t * (3 - 2 * t);
    for (const [sc, wt, sd] of [[40, 0.55, 91], [16, 0.3, 92], [6, 0.15, 93]]) for (let y = 0; y < H; y++) { const gy = Math.floor(y / sc), ty = sm(y / sc - gy);
      for (let x = 0; x < W; x++) { const gx = Math.floor(x / sc), tx = sm(x / sc - gx), a = hash(gx, gy, sd), b = hash(gx + 1, gy, sd), c = hash(gx, gy + 1, sd), e = hash(gx + 1, gy + 1, sd);
        N[y * W + x] += wt * ((a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty); } }
    return N;
  }
  function paintFog(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1); if (x1 <= x0 || y1 <= y0) return;
    if (!CLOUD) CLOUD = cloudNoise();
    const img = fogG.createImageData(x1 - x0, y1 - y0), d = img.data, wd = x1 - x0;
    if (!SEA_OWN) seaOwners();
    const fv = (cx, cy) => (fogVis(Math.min(FOG_H - 1, Math.max(0, cy)) * FOG_W + Math.min(FOG_W - 1, Math.max(0, cx))) ? 0 : 1); // 지도 밖은 끝 칸을 따라감
    for (let y = y0; y < y1; y++) { const fy = (y + 0.5) / FOG_C - 0.5, cy = Math.floor(fy), ay = fy - cy;
      for (let x = x0; x < x1; x++) {
        const o = terr[y * W + x]; if (o > 0 && o !== 65535 && MY_NID && ownerOf(o) === MY_NID) continue; // 우리 땅은 늘 맑음
        const fx = (x + 0.5) / FOG_C - 0.5, cx = Math.floor(fx), ax = fx - cx, n = CLOUD[y * W + x];
        let v = (fv(cx, cy) * (1 - ax) + fv(cx + 1, cy) * ax) * (1 - ay) + (fv(cx, cy + 1) * (1 - ax) + fv(cx + 1, cy + 1) * ax) * ay;
        v = Math.min(1, Math.max(0, (v + (n - 0.5) * 0.5 - 0.3) / 0.45)); if (v <= 0) continue; v = v * v * (3 - 2 * v);
        const i = ((y - y0) * wd + (x - x0)) * 4, l = n * 34; // 밝은 구름 ~ 살짝 푸른 그늘
        d[i] = 196 + l; d[i + 1] = 203 + l; d[i + 2] = 216 + l * 0.8; d[i + 3] = Math.round(255 * v * (0.94 + n * 0.06));
      } }
    fogG.putImageData(img, x0, y0);
  }
  function buildFog() {
    if (!FOG || !terrain) return;
    if (!fogCv) { fogCv = document.createElement('canvas'); fogG = fogCv.getContext('2d'); } fogCv.width = W; fogCv.height = H;
    paintFog(0, 0, W, H);
  }
  const fogOn = () => fogCv && FOG && !MY_ADMIN;
  const fogHid = (x, y) => { if (!fogOn() || fogVis(Math.floor(y / FOG_C) * FOG_W + Math.floor(x / FOG_C))) return false; const o = terr[Math.floor(y) * W + Math.floor(x)]; return !(o > 0 && o !== 65535 && MY_NID && ownerOf(o) === MY_NID); }; // 안개 속 = 포털 점도 안 보임
  let mapImg = null;
  function buildMapImage() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const base = { [T.VOID]: [31, 98, 192], [T.WATER]: [3, 196, 180], [T.SAND]: [252, 206, 102], [T.MOUNTAIN]: [138, 129, 151], [T.HOLY]: [250, 238, 200] };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, t = GCLEAR.has(i) && terrain[i] === T.MOUNTAIN ? T.GRASS : terrain[i], o = terr[i];
      let c3 = base[t];
      const zz = zone ? zone[i] : 2;
      if (o !== 65535 && o > 0 && gone[o]) c3 = [52, 30, 88];
      else if (!c3 && zz === 1) c3 = t === T.FOREST ? [206, 214, 190] : [234, 232, 216]; // 중립: 옅은 흰빛
      else if (!c3 && zz >= 3) { const k = t === T.FOREST ? 0.82 : 1; c3 = (zz === 5 ? [150, 52, 70] : zz === 4 ? [176, 86, 92] : [206, 132, 124]).map((v) => v * k); } // 몬스터: 붉은빛 (깊을수록 진하게)
      else if (!c3) {
        const tt = terrs[o];
        const own = tt ? ownerOf(o) : null;
        const mine = !!own && own === MY_NID;
        const rgb = own ? hexRgb(natColor(own)).map((v) => v * 1.25 - 40) : tt ? TYPE_RGB[tt.type] : [159, 216, 138];
        const k = t === T.FOREST ? 0.78 : t === T.SAND ? 1.05 : 0.95;
        // 우리 나라 > 다른 나라 > 중립 순으로 진하게 (중립은 유형 색을 옅게)
        const mix = mine ? 0.9 : own ? 0.75 : 0.32, add = mine ? 30 : own ? 55 : 150;
        c3 = [rgb[0] * k * mix + add, rgb[1] * k * mix + add, rgb[2] * k * mix + add];
        const r = x + 1 < W ? terr[i + 1] : o, dn = y + 1 < H ? terr[i + W] : o;
        if ((r !== o && r !== 65535 && r !== 0) || (dn !== o && dn !== 65535 && dn !== 0)) c3 = [255, 255, 255];
        if (mine) { // 우리 나라 바깥 경계 2칸: 바깥은 밝은 테두리, 안쪽은 우리 색
          const notMine = (xx, yy) => { if (xx < 0 || yy < 0 || xx >= W || yy >= H) return false; const q = terr[yy * W + xx]; return q !== 65535 && q > 0 && q !== o && ownerOf(q) !== MY_NID; };
          if (notMine(x + 1, y) || notMine(x - 1, y) || notMine(x, y + 1) || notMine(x, y - 1) || notMine(x + 1, y + 1) || notMine(x - 1, y - 1) || notMine(x + 1, y - 1) || notMine(x - 1, y + 1)) c3 = [255, 211, 77];
          else if (notMine(x + 2, y) || notMine(x - 2, y) || notMine(x, y + 2) || notMine(x, y - 2)) c3 = hexRgb(natColor(own)).map((v) => v * 0.8);
        }
      }
      d[i * 4] = c3[0]; d[i * 4 + 1] = c3[1]; d[i * 4 + 2] = c3[2]; d[i * 4 + 3] = 255;
    }
    for (let y = PILOT.y0; y < PILOT.y1 + 5; y++) for (let x = PILOT.x0; x < PILOT.x1; x++) { const i = (y * W + x) * 4, r = wallRow(x, y), h = hgt(x, y), m = r ? (isStair(x, y) ? 0.9 : 0.5) : 1; if (r || h) for (let c = 0; c < 3; c++) d[i + c] = h >= 2 && !r ? d[i + c] * 0.45 + [178, 180, 166][c] * 0.55 : Math.min(255, d[i + c] * m + (r ? 0 : 12)); } // 돌 고원: 절벽 진하게 · 2단 돌빛
    g.putImageData(img, 0, 0);
    g.fillStyle = '#b48a58'; for (const r of (ZINFO && ZINFO.roads) || []) for (let k = 0; k + 1 < r.length; k += 2) g.fillRect(r[k] - 1, r[k + 1] - 1, 3, 3); // 흙길
    for (const [sx, sy] of (ZINFO && ZINFO.spawns) || []) { g.fillStyle = '#8f7f6f'; g.fillRect(sx - 9, sy - 3, 19, 9); g.fillStyle = '#d8c7ad'; g.fillRect(sx - 8, sy - 2, 17, 7); } // 중립 광장
    for (const t of terrs) if (t && t.capitalCandidate && !gone[t.id]) { g.fillStyle = '#e5486a'; g.fillRect(t.altar[0] - 3, t.altar[1] - 3, 7, 7); g.fillStyle = '#ffffff'; g.fillRect(t.altar[0] - 1, t.altar[1] - 1, 3, 3); }
    mapImg = c; buildFog(); // 우리 땅이 바뀌면 안개도 다시
  }

  const mini = $('miniCanvas'), mg = mini.getContext('2d');
  function drawSkyMini() {
    const s = mini.width;
    mg.fillStyle = '#bfe3ff'; mg.fillRect(0, 0, s, s);
    const P = (R) => [s * (0.16 + R.pos[0] * 0.23), s * (0.38 + R.pos[1] * 0.22)];
    mg.strokeStyle = '#ffffff'; mg.lineWidth = 6;
    for (const R of Object.values(ROOMS)) if (!R.hidden) for (const d of R.doors) if (d.to !== 'ground') { const [a, b] = P(R), [c, e] = P(ROOMS[d.to]); mg.beginPath(); mg.moveTo(a, b); mg.lineTo(c, e); mg.stroke(); }
    mg.font = `700 22px ${PFONT}`; mg.textAlign = 'center'; mg.textBaseline = 'middle';
    for (const R of Object.values(ROOMS)) {
      if (R.hidden) continue;
      const [x, y] = P(R), w = R.id.startsWith('secret') ? 60 : 84, h = R.id.startsWith('secret') ? 34 : 44;
      mg.fillStyle = R === player.room ? '#2b2340' : '#fffdf8'; mg.fillRect(x - w / 2, y - h / 2, w, h); mg.beginPath(); mg.rect(x - w / 2, y - h / 2, w, h);
      mg.strokeStyle = '#2b2340'; mg.lineWidth = 3; mg.stroke();
      mg.fillStyle = R === player.room ? '#ffffff' : '#2b2340';
      mg.fillText(R.name.replace('하늘 ', '').replace('유랑민 ', ''), x, y + 1);
      R._mini = [x, y, w, h];
    }
  }
  function drawMini() {
    if (player.scene === 'sky') { drawSkyMini(); return; }
    if (player.scene === 'dungeon') return; // 던전은 지도 없음 (작은 지도 칸도 숨김: body.indg)
    const s = mini.width;
    const span = 180; // 미니맵이 보여주는 타일 범위
    const inF = player.scene === 'inside' ? roomDoorFront(player.room) : null, tx = (inF ? inF.x : player.x) / TILE, ty = (inF ? inF.y : player.y) / TILE;
    mg.fillStyle = '#1f62c0'; mg.fillRect(0, 0, s, s); // 지도 밖도 바다
    mg.imageSmoothingEnabled = false;
    mg.drawImage(mapImg, tx - span / 2, ty - span / 2, span, span, 0, 0, s, s);
    if (netOn && lastSent) revealAround(Math.floor(tx), Math.floor(ty));
    if (fogOn()) { mg.imageSmoothingEnabled = true; mg.drawImage(fogCv, tx - span / 2, ty - span / 2, span, span, 0, 0, s, s); mg.imageSmoothingEnabled = false; }
    const k = s / span;
    mg.fillStyle = 'rgba(255,255,255,0.85)';
    for (const b of others('ground', null)) { const bx = (b.x / TILE - tx + span / 2) * k, by = (b.y / TILE - ty + span / 2) * k; if (bx > 0 && by > 0 && bx < s && by < s) mg.fillRect(bx - 2, by - 2, 4, 4); }
    const vw = canvas.clientWidth / zoom / TILE * k, vh = canvas.clientHeight / zoom / TILE * k;
    mg.strokeStyle = '#ffffff'; mg.lineWidth = 2; mg.strokeRect(s / 2 - vw / 2, s / 2 - vh / 2, vw, vh);
    for (const b of BATTLES) if (b.f) for (const [fx, fy] of b.f) { const bx = (fx + 0.5 - tx + span / 2) * k, by = (fy + 0.5 - ty + span / 2) * k; if (bx > 0 && by > 0 && bx < s && by < s) { mg.fillStyle = '#2b2340'; mg.fillRect(bx - 5, by - 5, 10, 10); mg.fillStyle = '#ff3355'; mg.fillRect(bx - 3, by - 3, 6, 6); } } // 전선
    for (const B of BOSSES) { const bx = (B.x + 0.5 - tx + span / 2) * k, by = (B.y + 0.5 - ty + span / 2) * k; if (bx > -8 && by > -8 && bx < s + 8 && by < s + 8) bossMark(mg, bx, by, 7, B, false); }
    pix(mg, 'pin', s / 2, s / 2 + 2, 0, 34);
  }
  if (/[?&]test=1/.test(location.search)) window.__mpDead = (m) => onDead(m); // 화면 시험용: 죽는 창
  if (/[?&]test=1/.test(location.search)) window.__mpArt = { slotIcon, itemIcon, persName }; // 시험용: 디자인 표 (아이템 그림 모아 보기)
  if (/[?&]test=1/.test(location.search)) window.__mpTp = (tx, ty, face) => { teleportTo(tx, ty); if (face != null) player.face = face; }; // 화면 시험용
  if (/[?&]test=1/.test(location.search)) window.__mpRoomTp = (tx, ty, face) => { if (player.scene !== 'inside') return false; player.x = tx * TILE + 16; player.y = ty * TILE + 16; netTp = true; step.on = false; if (face != null) player.face = face; return true; }; // 실내 시험용
  if (/[?&]test=1/.test(location.search)) window.__mpNear = () => near && { kind: near.kind, x: near.x, y: near.y, text: near.text, gone: near.kind === 'bit' ? bitGoneC(near.y * W + near.x) : undefined, me: [Math.floor(player.x / TILE), Math.floor(player.y / TILE)] }; // 시험용: 지금 안내가 가리키는 것
  if (/[?&]test=1/.test(location.search)) window.__mpProbe = (what, zoneWant, r = 60) => { // 시험용: 가까운 나무(아래에 서서 위 보기) · 바닥 재료 칸 찾기
    const cx = Math.floor(player.x / TILE), cy = Math.floor(player.y / TILE); let best = null, bd = 1e9;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) { if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || (zoneWant && zoneAt(x, y) !== zoneWant)) continue;
      const ok = what === 'monedge' ? zoneAt(x, y) >= 3 && zoneAt(x, y + 1) > 0 && zoneAt(x, y + 1) < 3 && !blocked(x, y) && !blocked(x, y + 1) && !blocked(x, y + 2) : what === 'tree' ? treeAt(x, y) && tileAt(x, y + 1) === T.GRASS && !treeAt(x, y + 1) && !TILES[(y + 1) * W + x] : !TILES[y * W + x] && !blocked(x, y) && MPRules.groundBit(tileAt, x, y) && !bitGoneC(y * W + x) && tileAt(x, y) === T.GRASS;
      const d = Math.hypot(x - cx, y - cy); if (ok && d < bd) { bd = d; best = [x, y]; } }
    return best; };
  function teleportTo(tx, ty) {
    for (let r = 0; r < 30; r++) for (let a = 0; a < 16; a++) {
      const x = Math.round(tx + Math.cos(a / 16 * Math.PI * 2) * r), y = Math.round(ty + Math.sin(a / 16 * Math.PI * 2) * r);
      if (!blocked(x, y)) { netTp = true; step.on = false; player.scene = 'ground'; player.room = null; lastTerr = null; player.x = x * TILE + 16; player.y = y * TILE + 16; return true; }
    }
    return false;
  }
  const canTp = () => !ONLINE || testMode || EDIT.on; // 지도 눌러 순간이동: 미리보기·테스트 모드·맵 고치기에서만
  mini.addEventListener('click', (e) => {
    if (!(canTp() && e.shiftKey)) { if (player.scene === 'ground') toggleMap(true); return; } // 누르면 큰 지도 · 테스트 순간이동은 Shift+클릭
    const r = mini.getBoundingClientRect();
    if (player.scene === 'sky') {
      const mx = (e.clientX - r.left) / r.width * mini.width, my = (e.clientY - r.top) / r.height * mini.height;
      for (const R of Object.values(ROOMS)) { const [x, y, w, h] = R._mini || [0, 0, 0, 0]; if (Math.abs(mx - x) < w / 2 && Math.abs(my - y) < h / 2) { enterRoom(R.id, null); [player.x, player.y] = [(R.w >> 1) * TILE + 16, (R.h - 4) * TILE + 16]; } }
      return;
    }
    const span = 180;
    const tx = player.x / TILE + ((e.clientX - r.left) / r.width - 0.5) * span;
    const ty = player.y / TILE + ((e.clientY - r.top) / r.height - 0.5) * span;
    teleportTo(tx, ty);
  });

  const big = $('bigCanvas'), bg = big.getContext('2d');
  function drawBig() {
    bg.imageSmoothingEnabled = false;
    bg.drawImage(mapImg, 0, 0, big.width, big.height);
    if (fogOn()) { bg.imageSmoothingEnabled = true; bg.drawImage(fogCv, 0, 0, big.width, big.height); bg.imageSmoothingEnabled = false; }
    const k = big.width / W;
    bg.fillStyle = '#ffffff';
    if (player.scene === 'ground') for (const b of others('ground', null)) bg.fillRect(b.x / TILE * k - 1.5, b.y / TILE * k - 1.5, 3, 3);
    for (const t of terrs) { const q = t && !gone[t.id] && portalOf(t); if (q && !fogHid(q[0], q[1])) { bg.fillStyle = '#ffec8c'; bg.beginPath(); bg.arc(q[0] * k, q[1] * k, 3, 0, Math.PI * 2); bg.fill(); } }
    for (const f of FRAGS) if (!MY_FRAGS.has(f.i)) { const X = f.x / TILE * k, Y = f.y / TILE * k, pu = 5 + Math.sin(performance.now() / 200) * 1.5; bg.fillStyle = '#2b2340'; bg.beginPath(); bg.moveTo(X, Y - pu - 2); bg.lineTo(X + pu + 2, Y); bg.lineTo(X, Y + pu + 2); bg.lineTo(X - pu - 2, Y); bg.fill(); bg.fillStyle = '#b48aff'; bg.beginPath(); bg.moveTo(X, Y - pu); bg.lineTo(X + pu, Y); bg.lineTo(X, Y + pu); bg.lineTo(X - pu, Y); bg.fill(); } // 멸망 조각
    const px = player.scene === 'sky' ? MPRules.portalSpot(player.entry || home, tileAt)[0] * TILE : player.x, py = player.scene === "sky" ? MPRules.portalSpot(player.entry || home, tileAt)[1] * TILE : player.y;
    for (const B of BOSSES) bossMark(bg, (B.x + 0.5) * k, (B.y + 0.5) * k, 14, B, true);
    pix(bg, 'pin', px / TILE * k, py / TILE * k + 2, 0, 40);
  }
  function toggleMap(force) {
    const el = $('bigmap');
    if (player.scene === 'dungeon' && force !== false) { el.hidden = true; toast('🕯️ 지하 던전에서는 지도가 안 보여요 · 길을 기억해요'); return; }
    el.hidden = force !== undefined ? !force : !el.hidden;
    if (!el.hidden) drawBig();
  }
  big.addEventListener('click', (e) => {
    const r = big.getBoundingClientRect();
    if (canTp() && teleportTo((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H)) toggleMap(false);
  });
  $('btnMapClose').addEventListener('click', () => toggleMap(false));
  $('btnHome').addEventListener('click', goHome);
  (function legend() {
    const L = $('legend');
    for (const ty of TYPES) { const s = document.createElement('span'); s.className = 'chip'; s.style.background = TYPE_TAG[ty]; s.textContent = `${ty} 지방`; L.appendChild(s); }
    const c = document.createElement('span'); c.className = 'chip'; c.style.background = '#c22f53'; c.textContent = '■ 수도 후보'; L.appendChild(c);
    const q = document.createElement('span'); q.className = 'chip'; q.style.background = '#7a5c00'; q.textContent = '● 하늘 포털'; L.appendChild(q);
    const bo = document.createElement('span'); bo.className = 'chip'; bo.style.background = '#8a1f3a'; bo.textContent = '◉ 보스 (회색 = 다시 생기는 중)'; L.appendChild(bo);
    const n = document.createElement('span'); n.className = 'chip line'; n.textContent = '지도를 누르면 그곳으로 이동 (테스트)'; L.appendChild(n);
  })();

  // 꾸미기
  function closetUI() {
    const cw = $('hairSw'); cw.textContent = ''; cw.classList.add('facegrid');
    const all = pickChars().map(([j, n]) => ['na', n, j]); // 고른 16명만
    all.forEach(([kind, name, j]) => { const i = j + USER.chars.length;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'facebtn';
      b.setAttribute('aria-label', name);
      const cv = document.createElement('canvas'); cv.width = 38; cv.height = 38; const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
      if (kind === 'u') { const im = userSprite(name, player.look.hue | 0); const sc = Math.min(36 / im.width, 36 / im.height); g.drawImage(im, (38 - im.width * sc) / 2, 38 - im.height * sc, im.width * sc, im.height * sc); }
      else g.drawImage(cleanFace(j), 0, 0, 40, 40, -1, -1, 40, 40);
      b.appendChild(cv);
      b.setAttribute('aria-pressed', String((player.look.char | 0) === i));
      b.addEventListener('click', () => { player.look.char = i; closetUI(); saveLook(); });
      cw.appendChild(b);
    });
    const own = (k) => !k || !ONLINE || MY_HATS[k];
    $('hatSw').innerHTML = [['', '없음'], ...Object.entries(HATS).map(([k, h]) => [k, h.name])].map(([k, nm]) => `<button type="button" class="hatbtn${own(k) ? '' : ' lock'}" data-hat="${k}" aria-pressed="${(player.look.hat || '') === k}" title="${nm}"><canvas width="40" height="34"></canvas><small>${own(k) ? nm : '🔒 ' + MPRules.HAT_PRICE[k]}</small></button>`).join('');
    for (const b of $('hatSw').querySelectorAll('[data-hat]')) { const H = HATS[b.dataset.hat], g = b.querySelector('canvas').getContext('2d'); g.imageSmoothingEnabled = false; if (H) { const k = Math.min(3, Math.floor(38 / H.cv.width), Math.floor(30 / H.cv.height)); g.drawImage(H.cv, (40 - H.cv.width * k) / 2, (34 - H.cv.height * k) / 2, H.cv.width * k, H.cv.height * k); } else { g.strokeStyle = '#c9b79a'; g.lineWidth = 3; g.beginPath(); g.arc(20, 17, 10, 0, 7); g.moveTo(13, 10); g.lineTo(27, 24); g.stroke(); } b.onclick = () => { if (!own(b.dataset.hat)) { toast(`${HATS[b.dataset.hat].name} ➔ 꾸미기 가게에서 코인으로`); return; } player.look.hat = b.dataset.hat; closetUI(); saveLook(); }; }
    $('skinSw').innerHTML = SKINS_PAL.map((c, i) => `<button type="button" class="sw" data-sk="${i}" title="${SKIN_NAME[i]}" aria-pressed="${(player.look.sk | 0) === i}" style="background:${c || 'conic-gradient(#ffe2c8, #e9a879, #7a4a2c, #ffe2c8)'}"></button>`).join('');
    for (const b of $('skinSw').querySelectorAll('[data-sk]')) b.onclick = () => { player.look.sk = +b.dataset.sk; closetUI(); saveLook(); };
    const hw = $('outfitSw'); hw.textContent = '';
    HUES.forEach((deg, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sw';
      b.style.background = `hsl(${(200 + deg) % 360}, 55%, 55%)`;
      b.setAttribute('aria-label', `색 ${i + 1}`);
      b.setAttribute('aria-pressed', String((player.look.hue | 0) === i));
      b.addEventListener('click', () => { player.look.hue = i; closetUI(); saveLook(); });
      hw.appendChild(b);
    });
  }
  function closetPreview() { // 고른 캐릭터를 크게: 4방향 걷기 + 공격 동작이 돌아가며
    const cv = $('closetPrev'); if (!cv || $('closet').hidden) return;
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, cv.width, cv.height);
    const c = (player.look.char | 0) - USER.chars.length, t = performance.now() / 1000;
    if (c < 0) drawSprite(g, 64, 104, Object.assign({}, player.look, { me: false }), t, true, 0);
    else { const sheet = charSheet(c, player.look.hue | 0, player.look.sk | 0), ph = Math.floor(t / 1.2) % 5, dir = [0, 3, 1, 2, 3][ph], row = ph === 4 ? 4 : Math.floor(t * 8) % 4; g.drawImage(sheet, dir * 16, row * 16, 16, 16, 16, 8, 96, 96); }
    if (c >= 0 && player.look.hat) { const ph = Math.floor(t / 1.2) % 5, dir = [0, 3, 1, 2, 3][ph]; drawHat(g, 64, 8 + 6 * 3, player.look.hat, 6, dir === 2); }
    requestAnimationFrame(closetPreview);
  }
  function saveLook() {
    store('mp2026.look', { name: player.name, char: player.look.char | 0, hue: player.look.hue | 0, hair: player.look.hair, outfit: player.look.outfit, long: player.look.long, sk: player.look.sk | 0, hat: player.look.hat || '' });
    if (window.MP_ONLINE && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'look', name: player.name, look: lookPayload() }));
  }
  $('lenSeg').parentElement.hidden = true;
  // 이름: 미리보기에선 바로 바뀌고, 온라인에선 [이름 바꾸기] 버튼 (중복 금지, 3번까지)
  let nameSet = false, renamesLeft = 3;
  $('nick').addEventListener('input', (e) => { if (window.MP_ONLINE) { $('nickMsg').textContent = ''; return; } player.name = e.target.value.trim() || '나'; tagW.delete(player.name); saveLook(); });
  function renderNameBox() { if (!window.MP_ONLINE) return; $('nickBtn').hidden = false; $('nickBtn').textContent = `이름 바꾸기 (남은 ${renamesLeft}번)`; $('nickBtn').disabled = renamesLeft <= 0; $('nick').value = player.name; }
  $('nickBtn').addEventListener('click', () => { // 이름 바꾸기: 여신이 나와서 새 이름을 물어봄
    if (renamesLeft <= 0) { toast('이름은 더 바꿀 수 없어요'); return; }
    $('closet').hidden = true; startOpening('rename');
  });
  $('bagCloset').addEventListener('click', () => { $('bagBox').hidden = true; $('btnCloset').click(); });
  $('btnCloset').addEventListener('click', () => { $('nick').value = player.name; $('nickMsg').textContent = ''; renderNameBox(); closetUI(); $('closet').hidden = false; closetPreview(); });
  $('btnClosetDone').addEventListener('click', () => { $('closet').hidden = true; if (OP.closetWait) { OP.closetWait = false; OP.closetDone = true; $('closet').style.zIndex = ''; $('btnClosetDone').textContent = '✕'; $('btnClosetDone').classList.remove('wide'); saveLook(); opAdvance(); } });

  // 쿠폰 (오프라인에서 받은 1회용 코드). 실제 게임에서는 서버가 확인하고, 한 번 쓰면 모두에게 사라진다.
  const DEMO_CODES = { 'MP-TEST-0001': { coin: 1000 }, 'MP-TEST-0002': { army: 30 }, 'MP-TEST-0003': { vaccine: 1 } };
  const REWARD_NAME = { coin: '코인', army: '병력', vaccine: '백신' };
  function redeem() {
    const raw = $('couponIn').value.toUpperCase().replace(/\s+/g, '');
    const code = /^MP[A-Z0-9]{8}$/.test(raw) ? `MP-${raw.slice(2, 6)}-${raw.slice(6)}` : raw;
    const msg = $('couponMsg');
    if (!/^MP-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) { msg.textContent = '코드 모양이 달라요. 예: MP-AB12-CD34'; return; }
    if (window.MP_ONLINE) { // 온라인: 서버가 확인하고 우리 나라에 넣어 준다
      if (!ws || ws.readyState !== 1) { msg.textContent = '서버에 연결되지 않았어요. 잠시 후 다시 해 주세요.'; return; }
      ws.send(JSON.stringify({ t: 'redeem', code })); msg.textContent = '확인하는 중…'; return;
    }
    if (usedCodes.has(code)) { msg.textContent = '이미 사용한 코드예요.'; return; }
    const r = DEMO_CODES[code];
    if (!r) { msg.textContent = '없는 코드예요. (지금은 미리보기라 MP-TEST-0001~0003만 받아요)'; return; }
    for (const [k, v] of Object.entries(r)) inv[k] += v;
    usedCodes.add(code); store('mp2026.codes', [...usedCodes]); saveInv();
    msg.textContent = `받았어요: ${Object.entries(r).map(([k, v]) => `${REWARD_NAME[k]} +${v}`).join(', ')}`;
    $('couponIn').value = '';
  }
  $('btnCoupon').addEventListener('click', () => { $('couponMsg').textContent = '점심시간에 받은 코드를 입력하세요. 코드는 한 번만 쓸 수 있어요.'; $('coupon').hidden = false; $('couponIn').focus(); });
  $('btnCouponUse').addEventListener('click', redeem);
  $('sCoupon').addEventListener('click', () => { $('setClose').click(); $('btnCoupon').click(); }); // 쿠폰은 설정 안에서
  $('couponIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') redeem(); });
  $('btnCouponClose').addEventListener('click', () => { $('coupon').hidden = true; });

  // ------------------------------------------------------------ 온라인 (게임 서버에서 열었을 때만 켜짐)
  const ONLINE = !!window.MP_ONLINE;
  const TEAM_COLORS = ['#3d5fb8', '#c94a3c', '#277a58', '#8a4fc0', '#9a5f10', '#1f7f8f', '#b03a78', '#4f6b1f', '#5a4fc0', '#a0522d', '#2b6f9e', '#7a3fa0'];
  const teamColor = (n) => TEAM_COLORS[((n | 0) - 1 + TEAM_COLORS.length * 10) % TEAM_COLORS.length];
  const remotes = new Map();
  let ws = null, myId = null, netOn = false, onlineCount = 0, lastSent = 0, lastKey = '', netTp = false;
  let chatLog = [], wanderList = [];
  const EMOTE_LIST = ['안녕!', '거래 구함!', '동맹 할래?', 'ㅋㅋㅋ', '!', '?', '도와줘!', '고마워'];

  function lookPayload() { const l = player.look; return { char: l.char | 0, hue: l.hue | 0, hair: l.hair, outfit: l.outfit, skin: l.skin, accent: l.accent, long: l.long, sk: l.sk | 0, hat: l.hat || '' }; }
  function setNet(text) { $('netText').textContent = text; }
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: store('mp2026.token'), lv: store('mp2026.lv') | 0, name: player.name, team: 0, look: lookPayload() }));
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (ev) => { try { if (typeof ev.data === 'string') onNet(JSON.parse(ev.data)); else onPositions(new DataView(ev.data)); } catch (e) { console.error('net', e && e.stack); } }; // 오류는 콘솔에 (조용히 삼키면 원인을 못 찾음)
    ws.onclose = (ev) => { netOn = false; remotes.clear(); if (ev && ev.code === 4002) { setNet('학교 계정으로 로그인해 주세요'); return; } setNet('연결이 끊겼어요 · 다시 연결하는 중…'); setTimeout(connect, 2000); };
  }
  // 주변 사람 위치 (서버가 이진으로 보냄): [1][접속자 u16] + [id u32][x u16][y u16][방향·걷기·얼굴] × n
  function onPositions(v) {
    if (v.getUint8(0) === 2) { onMobs(v); return; } // 몬스터 묶음
    if (v.getUint8(0) !== 1) return;
    onlineCount = v.getUint16(1, true);
    for (let q = 3; q + 9 <= v.byteLength; q += 9) {
      const id = v.getUint32(q, true), x = v.getUint16(q + 4, true), y = v.getUint16(q + 6, true), f = v.getUint8(q + 8);
      const r = remotes.get(id); if (!r) continue;
      if (r.x == null || Math.hypot(x - r.x, y - r.y) > 400) { r.x = x; r.y = y; }
      if (r.snap) { r.x = x; r.y = y; r.snap = false; } r.tx = x; r.ty = y; r.dir = f & 1 ? -1 : 1; r.moving = !!(f & 2); r.face = (f >> 2) & 3;
    }
    setNet(`접속 중 ${onlineCount}명`);
  }
  function onNet(m) {
    switch (m.t) {
      case 'welcome': {
        MY_XP = m.xp | 0; MY_XPLIFE = m.xpLife | 0; $('xpRow').hidden = false; document.body.classList.add('hasXp'); setTimeout(paintXp, 0);
        myId = m.id; netOn = true; MOBV.clear(); store('mp2026.token', m.token); MY_ADMIN = !!m.admin; if (m.fog != null) setFog(m.fog); if (m.recipes) MPRules.applyRecipes(m.recipes); MPRules.applyTune(m.tune); window.MP_TUNE = m.tune; if (m.texts && window.MP_TX) MP_TX.set(m.texts); if (MY_ADMIN) setTimeout(() => toast('🛠 관리자 · 마법 · 도구 전부 · 제한 없음'), 1500);
        MY_SKILLS = m.skills || {}; MY_SLOTS = m.slots || [null, null]; setTimeout(renderSkillPad, 500); if (m.mana != null) { MANA.v = m.mana; MANA.at = Date.now(); }
        BIT_AT.clear(); ROCK_AT.clear(); { const t0 = Date.now(); for (const [i, age] of m.bits || []) bitPicked(i, t0 - age, true); for (const [i, age] of m.rest || []) ROCK_AT.set(i, t0 - age); if ((m.bits || []).length) invalidateChunks(); }
        if (m.picked) { PICKED.clear(); const t0 = Date.now(); for (const i of m.picked) PICKED.set(i, t0); } // 뜯긴 풀·꽃
        if (m.bgm) { SND.setFiles(m.bgm.files); BGM_CUR = m.bgm.cur && m.bgm.cur.startsWith('f:') ? 'f:/bgm/' + m.bgm.cur.slice(2) : (m.bgm.cur || 'peace'); }
        if (m.name) { player.name = m.name; nameSet = !!m.nameSet; renamesLeft = m.renamesLeft; tagW.clear(); renderNameBox(); }
        player.carry = m.carry || null; player.look.red = m.red | 0; jailUntil = m.jailUntil || 0; MY_TOOLS = m.tools || {}; if (m.inv) MY_INV = m.inv; setTimeout(onInv, 0); MY_CAN = m.can ?? MPRules.GARDEN.canMax; CHP.clear(); for (const [k, v] of Object.entries(m.chp || {})) CHP.set(+k, v); MY_JOB = m.job || null; MY_JS = m.jobStage | 0; NATB = m.natB || {}; setBosses(m.bosses); MY_TITLE = m.title || null; MY_TITLES = m.titles || []; PV.hp = m.hp ?? HPMAX; player.hp = PV.hp; loadPfxW(); /* 전투 이펙트 미리 불러 둠 (첫 공격부터 보이게) */ MY_FRAGS = new Set(m.myFrags || []); MY_SIDE = m.side || null; FRAGS = m.frags || []; LOOTS.clear(); for (const L of m.loot || []) LOOTS.set(L.id, L); MY_PCOIN = m.pcoin | 0; MY_HATS = m.hats || {}; MY_BAG = m.bag || {}; if (player.look.hat && !MY_HATS[player.look.hat]) player.look.hat = ''; renderInv();
        TIPS.pend = true; // 처음 안내 (H 도움말 · 마법석): 오프닝·나라 고르기·타이틀이 다 끝난 뒤에 띄움 (전엔 오프닝 뒤에 숨어서 못 봄)
        if (m.roomEdits) for (const [id, e] of Object.entries(m.roomEdits)) applyRoomEdit(id, e);
        if (m.groundEdits) { GFLOOR.clear(); GWALL.clear(); GCLEAR.clear(); GPROPS.clear(); applyGroundEdit({ set: m.groundEdits.floor, walls: m.groundEdits.walls, clear: m.groundEdits.clear, props: m.groundEdits.props }); invalidateChunks(); mapSig = ''; }
        if (m.clock) setClock(m.clock); MY_ENH = m.enh | 0; BATTLES = m.battles || []; applyMines(m.mines || {}); if (m.pal) applyPalaces(m.pal); TILES = m.tiles || {}; MY_TRAPS = new Set(m.traps || []); for (const i of m.chopped || []) noTree[i] = 1; for (const i of m.dug || []) GCLEAR.add(i); MY_WEAPONS = m.weapons || {}; MY_WEAPON = m.weapon || null; if ((m.dug || []).length) invalidateChunks(); if (m.stun) stunUntil = performance.now() + m.stun;
        testMode = !!m.testMode; foundingOpen = m.foundingOpen !== false; applyWorld(m.owners, m.nations, m.view || null); showNotice(m.notice); unseenBattles();
        needFound = !m.view; if (!m.view) { if (titleDone) askFound(); } else $('found').hidden = true;
        chatLog = m.chat || []; renderChat();
        wanderList = m.wander || []; BOARD = m.board || [];
        const p = m.pos;
        if (p && p.scene === 'sky' && ROOMS[p.room]) { player.scene = 'sky'; player.room = ROOMS[p.room]; player.x = p.x; player.y = p.y; player.skyLeft = SKY_LIMIT; }
        else if (p && p.x != null && free(p.x, p.y, null)) { player.scene = 'ground'; player.room = null; player.x = p.x; player.y = p.y; }
        else goHome();
        lastTerr = null; netTp = true;
        requestAnimationFrame(() => requestAnimationFrame(hideLoading)); // 새 자리 화면을 한 번 그린 뒤 로딩 끄기
        break;
      }
      case 'meta': {
        const q = m.p;
        if (q.id === myId) { player.teacher = !!q.teacher; player.carry = q.carry ? (player.carry || {}) : null; player.look.red = q.red | 0; player.badge = q.badge || ''; break; }
        let r = remotes.get(q.id);
        if (!r) { r = { x: null, y: null, tx: null, ty: null, dir: 1, moving: false, emote: null, emoteT: 0 }; remotes.set(q.id, r); }
        r.name = q.name; r.team = q.team; r.tag = teamColor(q.team);
        r.look = Object.assign({ seed: (q.id * 0.37) % 3 }, q.look, { red: q.red | 0 });
        if (r.room !== q.room && r.x != null) r.snap = true; r.room = q.room || null; r.nid = q.nid; r.carry = q.carry; r.jailed = q.jailed; r.badge = q.badge || ''; r.king = !!q.king; r.job = q.job || null; r.weapon = q.weapon || null; r.side = q.side || null; r.teacher = !!q.teacher; r.held = q.held || null; r.lv = q.lv | 0; r.js = q.js | 0; r.title = q.title || null;
        break;
      }
      case 'leave': remotes.delete(m.id); break;
      case 'mobGone': case 'mobDie': case 'mobAtk': case 'mobNova': case 'mobLoot': onMobNet(m); break;
      case 'mh': { const isMe = m.a === myId, a = isMe ? player : remotes.get(m.a), ax = a && a.x != null ? a.x : m.x, ay = a && a.y != null ? a.y : m.y, vol = isMe ? 1 : Math.max(0.12, Math.min(0.85, 1 - Math.hypot(ax - player.x, ay - player.y) / 700)); (m.mh || []).forEach((h) => mobHitFx(h, ax, ay, isMe, vol, 'magic')); break; } // 마법이 몬스터에 맞음
      case 'potFx': POTFX.push({ k: m.k, x: m.x, y: m.y, r: m.r || 40, t0: performance.now(), ms: m.ms || 900 }); SND.play(m.k === 'poison' ? 'boom' : 'chargeFull'); break; // 던진 물약
      case 'sneak': { const o = remotes.get(m.id); if (o) o.sneak = !!m.on; if (m.id === myId && !m.on) SNEAK = false; break; }
      case 'bosses': setBosses(m.b); break; // 보스 쓰러짐 · 다시 생김
      case 'natB': NATB = m.b || {}; break; // 우리 나라 각성3 효과 (대마법사 마나 · 명궁 이동 · 대연금술사 물약)
      case 'state':
        onlineCount = m.n;
        for (const [id, x, y, dir, mv, f] of m.p) {
          const r = remotes.get(id); if (!r) continue;
          if (r.x == null || Math.hypot(x - r.x, y - r.y) > 400) { r.x = x; r.y = y; }
          r.tx = x; r.ty = y; r.dir = dir; r.moving = !!mv; r.face = f | 0;
        }
        setNet(`접속 중 ${onlineCount}명`);
        break;
      case 'chat': {
        chatLog.push(m); if (chatLog.length > 80) chatLog.shift(); renderChat(); if (m.ch === 'team' && !$('war').hidden && warTab === 'chat') { const keep = document.activeElement && document.activeElement.id === 'ncIn' ? $('ncIn').value : null; renderWar(); if (keep != null) { $('ncIn').value = keep; $('ncIn').focus(); } }
        { const r = m.from === myId ? player : remotes.get(m.from); if (r) { r.emote = (m.ch === 'team' ? '[팀] ' : '') + (m.text.length > 26 ? m.text.slice(0, 25) + '…' : m.text); r.emoteT = 4.5; } } // 말풍선 (팀 채팅은 서버가 팀원에게만 보내므로 팀원에게만 보임)
        break;
      }
      case 'chatErr': toast(m.text); break;
      case 'warStart': warBanner(`⚔ 영역전 시작 ⚔`); break;
      case 'warCast': WAR = m.war; if (m.live && WAR && !WAR.reports.some((r) => MY_NID && (r.att === MY_NID || r.def === MY_NID))) setTimeout(() => toast(`⚔ 영역전 ${WAR.reports.length}건이 끝났어요 · 위의 [⚔ 영역전]에서 중계를 볼 수 있어요`), 3600); if (!$('warCast').hidden) openWarCast(); break;
      case 'bgm': SND.setFiles(m.files); BGM_CUR = m.cur && m.cur.startsWith('f:') ? 'f:/bgm/' + m.cur.slice(2) : (m.cur || 'peace'); if (titleDone && !TITLE.on && !OP.on) SND.bgm(BGM_CUR); break;
      case 'emote': { const r = m.id === myId ? player : remotes.get(m.id); if (r) { r.emote = m.text; r.emoteT = 3; } break; }
      case 'wander': wanderList = m.list || []; renderWander(); break;
      case 'pal': applyPalaces(m.list); break;
      case 'enh': MY_ENH = m.lv | 0; toast(m.text); SND.play(m.ok ? 'coin' : 'fail'); if (!$('nbBox').hidden) renderNb(); lastPKey = null; break;
      case 'drank': onDrank(m); break;
      case 'dmy': onDmy(m); break;
      case 'dmyXp': { if (m.xp > 0) NB_NUMS.push({ x: player.x, y: player.y - 70, t0: performance.now(), text: `+${m.xp} 경험치`, col: '#9fe8ff' }); if (!m.left && !onDmy.full) { onDmy.full = true; toast('🎯 오늘 허수아비 경험치는 다 받았어요 (내일 또)'); } break; }
      case 'owners': if (m.pal) applyPalaces(m.pal); if (m.gone) setGone(m.gone); if (m.battles) BATTLES = m.battles; if (m.mines) applyMines(m.mines); applyWorld(m.owners, m.nations); if (!$('found').hidden && foundSel !== undefined && !document.querySelector('#found [data-step=found]').hidden) drawFoundMap(); break;
      case 'joined': chatLog = m.chat || []; renderChat(); afterFounded(m.founded); break;
      case 'view': applyWorld(null, null, m.view); break;
      case 'night': applyWorld(null, null, m.view); showNight(m.reports || []); break;
      case 'puzzle': showPuzzle(m); break;
      case 'answer': if (curPuzzle && m.id === curPuzzle.id) puzzleResult(m.correct, m.text, m.done); break; // 예전 퍼즐의 늦은 답은 무시
      case 'left': myView = null; MY_NID = null; mapSig = ''; toast(m.text); if (!$('war').hidden) renderWar(); break;
      case 'err': if (FISHING.on && FISHING.biteAt === Infinity) stopFishing(); if (!$('puzzle').hidden) puzzleResult(false, m.text); toast(m.text); if (!$('war').hidden) renderWar(); break;
      case 'ok': toast(m.text); break;
      case 'name': {
        if (m.ok) { player.name = m.name; nameSet = true; renamesLeft = m.left; tagW.clear(); store('mp2026.look', Object.assign(store('mp2026.look') || {}, { name: m.name })); $('fMsg').textContent = ''; renderNameBox(); if (nameNext) { const f = nameNext; nameNext = null; f(); } else toast(m.why || `이름을 '${m.name}'(으)로 바꿨어요 · 남은 변경 ${m.left}번`); }
        else { nameNext = null; if (!$('found').hidden) $('fMsg').textContent = m.text; else { $('nickMsg').textContent = m.text; toast(m.text); } }
        break;
      }
      case 'redeem': $('couponMsg').textContent = m.text; if (m.ok) $('couponIn').value = ''; break;
      case 'tile': { const prev = TILES[m.i]; if (m.e && prev && m.e.hp != null && m.e.hp !== (prev.hp ?? (prev.max || MPRules.NUM.buildHp))) { HPSEEN.set(m.i, performance.now()); SND.play(m.e.hp < (prev.hp ?? 1e9) ? 'hit' : 'place'); } else if (m.e && m.e.n === MY_NID && !prev) SND.play('place'); const wasW = prev && (prev.k === 'water' || prev.k === 'bridge'), isW = m.e && (m.e.k === 'water' || m.e.k === 'bridge'); if (m.e) TILES[m.i] = m.e; else delete TILES[m.i]; dirtyTile(m.i); if (m.e && m.e.wet > Date.now()) { const ii = m.i; setTimeout(() => dirtyTile(ii), m.e.wet - Date.now() + 500); } if (wasW || isW) { for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx || dy) dirtyTile(m.i + dy * W + dx); if ((m.e || prev).k === 'bridge') for (let k = 3; k <= 16; k++) { dirtyTile(m.i + k); dirtyTile(m.i - k); dirtyTile(m.i + k * W); dirtyTile(m.i - k * W); } } break; } // 수로가 바뀌면 이웃 밭·수로 다시 그림
      case 'trap': if (m.on) MY_TRAPS.add(m.i); else MY_TRAPS.delete(m.i); break;
      case 'fog': for (const k of m.add || []) revealChunk(k); break; // 나·우리 나라 사람이 새로 밝힌 곳
      case 'fogAll': setFog(m.fog); break;
      case 'chopped': treeFall(m.i, m.how); noTree[m.i] = 1; dirtyTile(m.i); SND.play(m.how === 'burn' ? 'boom' : m.how === 'bolt' ? 'hit' : 'chop'); break;
      case 'frost': for (const i of m.list || []) FROST.set(i, performance.now() + Math.max(0, (m.until || 0) - Date.now())); break; // 얼음 마법: 나무에 서리
      case 'treeBack': for (const i of m.list || []) { noTree[i] = 0; dirtyTile(i); GROW.set(i, performance.now()); } break; // 자연 마법: 다시 자람 // 쓰러지는 그림은 나무가 사라지기 전에 기억
      case 'picked': PICKED.set(m.i, Date.now()); dirtyTile(m.i); SND.play('place'); break;
      case 'contribList': CONTRIB_LIST = { at: Date.now(), nid: m.nid, rows: m.rows || [] }; if (!$('war').hidden && warTab === 'contrib') renderWar(); break;
      case 'bit': bitPicked(m.i, Date.now()); lastPKey = null; break;
      case 'rock': ROCK_AT.set(m.i, Date.now()); lastPKey = null; SND.play('chop'); break;
      case 'dug': GCLEAR.add(m.i); invalidateChunks(); mapSig = ''; SND.play('chop'); break;
      case 'weapons': MY_WEAPONS = m.weapons || {}; MY_WEAPON = m.weapon || null; swapIcon.w = null; if (m.pcoin != null) { MY_PCOIN = m.pcoin; renderInv(); } if (m.text) toast(m.text); SND.play('coin'); if (!$('shopBox').hidden) renderShop(); break;
      case 'hitfx': HITFX.set(m.terr, performance.now() + 120); break;
      case 'clock': setClock(m); if (m.frags) setFrags(m.frags); break;
      case 'roomEdit': if (m.diff) applyRoomDiff(m.id, m.diff); else applyRoomEdit(m.id, m.edit); break;
      case 'groundEdit': applyGroundEdit(m); break;
      case 'rift': toast(m.text); break;
      case 'dg': dgOnState(m); break;
      case 'tur': tuOnList(m.list); break;
      case 'tuShot': tuOnShot(m); break;
      case 'tuHit': tuOnHit(m); break;
      case 'tuBoost': { const nw = performance.now(); for (const id of m.ids || []) { const q = DGS.tur.get(id); if (q) q.boostUntil = nw + m.ms; } SND.play('chargeFull'); break; } // 명장 차징: 터렛 빠르게
      case 'dgPieces': if (m.add) for (const q of m.add) DGS.pieces.set(q[0], { id: q[0], x: q[1], y: q[2], s: q[3] }); if (m.del) for (const id of m.del) DGS.pieces.delete(id); lastPKey = null; break;
      case 'dgBag': DGS.bag = m.bag || []; if (m.got) SND.play('coin'); lastPKey = null; dgRender(); break;
      case 'dgBoard': DGS.board = m; if (m.target) DGS.target = m.target; dgRender(); break;
      case 'dgShot': dgOnShot(m); break;
      case 'dgTarget': DGS.target = m.target; DGS.tEnd = Date.now() + (m.left || 0) * 1000; toast(`🎯 새 목표 수 ${m.target}`); dgRender(); break;
      case 'dgHp': DGS.hp = m.hp; DGS.max = m.max; break;
      case 'dgZone': DGS.inY = !!m.in; DGS.yEnd = Date.now() + (m.left || 0) * 1000; if (!m.in) $('dgBox').hidden = true; if (m.text) toast(m.text); else if (m.in && DGS.side === 'att') toast(`노란 구역 · ${m.left}초 · 수정 앞에서 M = 수식판`); lastPKey = null; break;
      case 'dgOut': dgReset(); break;
      case 'dgh': { const N = nationsPub[m.nid], q = N && N.steles && N.steles.find((a) => a[0] === m.terr); if (q) { q[1] = m.hp; q[2] = m.max; } lastPKey = null; break; }
      case 'chp': if (m.hp >= m.max) CHP.delete(m.terr); else CHP.set(m.terr, m.hp); HITFX.set(m.terr, performance.now() + 150); break; // 수정 체력
      case 'crystalBreak': { CHP.delete(m.terr); const t = terrs[m.terr]; if (t) { const X = (t.altar[0] + 0.5) * TILE, Y = (t.altar[1] + 1) * TILE; GFX.cast('fire.ult', { x: X - 150, y: Y, dir: [1, 0] }); } SND.play('boom'); shakeT = 0.6; break; }
      case 'nationLost': toast('💥 ' + m.text + ' · 이제 유랑민이에요'); break;
      case 'hitn': HITN.set(m.terr, { n: m.n, at: performance.now() }); near = null; SND.play('hit'); break;
      case 'scout': HITN.delete(m.terr); toast(m.text); SND.play('ok'); break;
      case 'stun': stunUntil = performance.now() + m.ms; step.on = false; toast(m.text); break;
      case 'pos': player.x = m.x; player.y = m.y; step.on = false; netTp = true; if (m.text) toast(m.text); break;
      case 'bailList': {
        $('bailBody').innerHTML = m.list.length ? `<p class="msg">내 코인 ${money(m.coin)} · 보석금 = 내 코인</p>` + m.list.map((p) => `<div class="row"><span>${esc(p.name)} · 남은 ${p.left}분 · 악명 ${p.bad}</span><button data-bail="${p.idx}">보석금 ${money(p.bail)}</button></div>`).join('') : '<p class="msg">감옥에 있는 우리 팀원이 없어요.</p>';
        for (const b of $('bailBody').querySelectorAll('[data-bail]')) b.onclick = () => { ws.send(JSON.stringify({ t: 'bail', idx: +b.dataset.bail })); $('bailBox').hidden = true; };
        $('bailBox').hidden = false; break;
      }
      case 'mined': mined.add(m.terr); toast(m.text); SND.play('coin'); break;
      case 'pcoin': MY_PCOIN = m.v | 0; renderInv(); toast(`코인 ${m.add >= 0 ? '+' : ''}${m.add} · ${m.why}`); break;
      case 'hats': MY_HATS = m.hats || {}; MY_PCOIN = m.pcoin | 0; renderInv(); player.look.hat = m.id; saveLook(); toast(`🎩 ${HATS[m.id].name} 샀어요 ➔ 바로 씀 (꾸미기에서 바꾸기)`); SND.play('coin'); if (!$('shopBox').hidden) renderShop(); break;
      case 'skills': MY_SKILLS = m.skills || {}; MY_SLOTS = m.slots || [null, null]; renderSkillPad(); if (m.text) { toast(m.text); SND.play('chargeFull'); } try { const f = $('skillFrame').contentWindow; if (f && f.MP_REFRESH) f.MP_REFRESH(); } catch (e) { /* 창이 아직 없음 */ } break;
      case 'cast': playCast(m); break;
      case 'stats': PF.stats = m.stats || {}; if (!$('profile').hidden) renderProfile(); break;
      case 'admin': MY_ADMIN = !!m.on; break;
      case 'texts': if (window.MP_TX) MP_TX.set(m.texts || {}); break; // 관리자가 말투를 고침
      case 'can': MY_CAN = m.n; if (m.text) toast(m.text); SND.play('place'); break;
      case 'watered': { const tx = m.i % W, ty = Math.floor(m.i / W); for (let q = 0; q < 14; q++) DROPS.push({ x: tx * TILE + 6 + Math.random() * 20, y: ty * TILE - 6 - Math.random() * 14, vy: 40 + Math.random() * 60, t0: performance.now(), life: 450 + Math.random() * 300 }); break; }
      case 'tune': MPRules.applyTune(m.tune); window.MP_TUNE = m.tune; break; // 관리자가 낚시 확률·마법 쿨타임을 고침
      case 'recipes': MPRules.applyRecipes(m.recipes || {}); if (!$('craftBox').hidden) openCraft(); break; // 관리자가 조합법을 고침
      case 'mapReset': toast('🌍 맵이 처음 상태로 돌아갔어요 · 다시 불러오는 중…'); setTimeout(() => location.reload(), 1600); break;
      case 'castOk': { if (m.mana != null) { MANA.v = m.mana; MANA.at = Date.now(); } if (m.cd) { SKCD[m.slot] = performance.now() + m.cd * 1000; SKCDLEN[m.slot] = m.cd * 1000; } if (m.text) toast(m.text); break; }
      case 'bag': MY_BAG = m.bag || {}; if (m.inv) MY_INV = m.inv; if (m.tools) MY_TOOLS = m.tools; onInv(); if (!$('profile').hidden) renderProfile(); if (!$('bagBox').hidden) openBag(); if (!$('shopBox').hidden) renderShop(); if (CRAFT.after) { cfFill(CRAFT.after); CRAFT.after = null; } if (!$('craftBox').hidden) openCraft(); break;
      case 'tradeReq': $('trqText').textContent = `${m.name}님이 거래를 신청했어요`; $('tradeReq').hidden = false; $('tradeReq').dataset.from = m.from; SND.play('ok'); clearTimeout(window.__trq); window.__trq = setTimeout(() => { $('tradeReq').hidden = true; }, 25000); break;
      case 'tradeOpen': $('tradeReq').hidden = true; openTrade(m); break;
      case 'tradeState': if (m.tid === TRADE.tid) { TRADE.offer = m.offer; TRADE.ready = m.ready; TRADE.go = m.go; renderTrade(); } break;
      case 'tradeDone': if (m.tid === TRADE.tid) { MY_PCOIN = m.pcoin | 0; MY_BAG = m.bag || {}; if (m.inv) MY_INV = m.inv; MY_HATS = m.hats || {}; MY_TOOLS = m.tools || {}; onInv(); if (player.look.hat && !MY_HATS[player.look.hat]) { player.look.hat = ''; saveLook(); } renderInv(); $('trade').hidden = true; TRADE.tid = null; toast('🤝 거래 완료!'); SND.play('coin'); } break;
      case 'tradeEnd': if (m.tid === TRADE.tid) { $('trade').hidden = true; TRADE.tid = null; toast(m.text); } break;
      case 'xp': { MY_XP = m.xp | 0; MY_XPLIFE = m.life | 0; paintXp(); const r0 = $('xpRow'); r0.classList.add('gain'); clearTimeout(paintXp.tm); paintXp.tm = setTimeout(() => r0.classList.remove('gain'), 260);
        if (m.up) { levelUpFx(m.up); const tx = m.text || `⭐ 레벨 업! Lv${m.up}`; toast(IS_TOUCH ? tx.replace('(L)', '(⭐ 경험치 줄 누르기)') : tx); } break; } // 폰엔 L 키가 없음
      case 'job': MY_JOB = m.job || null; MY_JS = m.stage | 0; MY_TITLE = m.title || null; MY_TITLES = m.titles || []; paintXp();
        if (m.text) { toast(m.text); SND.play(/각성|🎓/.test(m.text) ? 'chargeFull' : 'ok'); } if (!$('jobBox').hidden) { renderJob(); netSend({ t: 'jobInfo' }); } break;
      case 'jobInfo': JOBINFO = m; if (!$('jobBox').hidden) renderJob(); break;
      case 'contract': openContract(m); break;
      case 'contractSig': contractSig(m); break;
      case 'contractDone': contractDone(m); break;
      case 'contractEnd': contractEnd(m); break;
      case 'tools': if (m.pcoin != null) { MY_PCOIN = m.pcoin; renderInv(); } MY_TOOLS = m.tools || {}; toast(m.text); SND.play('coin'); if (!$('shopBox').hidden) renderShop(); if (!$('craftBox').hidden) openCraft(); break;
      case 'fishBite': if (FISHING.on) { FISHING.biteAt = performance.now() + m.wait; FISHING.skip = !!m.skip; if (m.hot) toast('🫧 잘 낚이는 곳! 빨리 물고 귀한 물고기가 잘 나와요'); } break;
      case 'fished': stopFishing(); toast(m.text); if (m.fish) { FISHPOP = { kind: m.fish, t0: performance.now() }; SND.play('coin'); } break;
      case 'needLogin': try { localStorage.removeItem('mp2026.token'); localStorage.removeItem('mp2026.lv'); } catch (e) { /* 막힘 */ } if (m.mode === 'roster') showRoster(m.banned ? '이 계정은 쓸 수 없어요. 선생님께 말해 주세요' : m.text || ''); else showLogin(); break;
      case 'board': BOARD = m.posts || []; renderBoard(); break;
      case 'frag': onFrag(m); break;
      case 'ko': onKo(m); break;
      case 'wiped': { // 관리자 초기화: 본 장면·전투 기록 지우고 새로고침 (계정까지 지웠으면 처음부터)
        const keep = m.full ? ['mp2026.bgm', 'mp2026.sfx', 'mp2026.chatTuck'] : ['mp2026.bgm', 'mp2026.sfx', 'mp2026.chatTuck', 'mp2026.token', 'mp2026.look', 'mp2026.team', 'mp2026.opened'];
        try { for (const k of Object.keys(localStorage)) if (k.startsWith('mp2026.') && !keep.includes(k)) localStorage.removeItem(k); } catch (e) { /* 저장소 막힘 */ }
        toast('관리자가 게임을 초기화했어요 · 새로 시작해요'); setTimeout(() => location.reload(), 900); break;
      }
      case 'side': MY_SIDE = m.side; if (!$('fragBook').hidden) openFragBook(); break;
      case 'fx': onFx(m); break;
      case 'dead': onDead(m); break;
      case 'hp': onHp(m); break;
      case 'loot': LOOTS.set(m.l.id, m.l); break;
      case 'box': onBox(m); break;
      case 'boxClose': onBoxClose(m.id); break;
      case 'lootGone': LOOTS.delete(m.id); break;
      case 'act': { const r = remotes.get(m.id); if (r) { r.act = m.a; r.fx = m.fx; r.fy = m.fy; } break; }
      case 'warp': { const p = m.pos; if (p.scene !== 'dungeon' && DGS.tid >= 0) dgReset(); const wasDg = player.scene === 'dungeon' && p.scene === 'dungeon'; if (p.scene === 'sky' && ROOMS[p.room]) { player.scene = 'sky'; player.room = ROOMS[p.room]; if (build.on) setBuild(false); } else if (p.scene === 'inside' && /^shop\d+$/.test(p.room || '')) { player.scene = 'inside'; player.room = shopRoom(+p.room.slice(4)); if (build.on) setBuild(false); } else if (p.scene === 'inside' && /^(sto|frg|pot|trn|bld)\w+$/.test(p.room || '') && nbRoom(p.room.slice(0, 3), p.room.startsWith('sto') ? p.room.slice(3) : +p.room.slice(3))) { player.scene = 'inside'; player.room = nbRoom(p.room.slice(0, 3), p.room.startsWith('sto') ? p.room.slice(3) : +p.room.slice(3)); if (build.on) setBuild(false); } else if (p.scene === 'inside' && /^pal\w+$/.test(p.room || '')) { player.scene = 'inside'; player.room = palaceRoom(p.room.slice(3)); if (build.on) setBuild(false); } else if (p.scene === 'dungeon' && /^dg\d+$/.test(p.room || '')) { const tid = +p.room.slice(2); if (!(player.scene === 'dungeon' && player.room && player.room.tid === tid)) player.room = dungeonRoom(tid); player.scene = 'dungeon'; if (build.on) setBuild(false); } else { player.scene = 'ground'; player.room = null; } player.x = p.x; player.y = p.y; step.on = false; hold.on = false; if (!wasDg) fadeT = 0.35; lastTerr = null; break; }
      case 'carry': player.carry = m.carry; toast(m.text); SND.play(m.carry ? 'steal' : 'coin'); break;
      case 'arrested': player.carry = null; jailUntil = m.jailUntil || 0; toast(m.text); SND.play('arrest'); break;
      case 'released': jailUntil = 0; if (player.scene === 'sky' && player.room.id === 'jail') goHome(); toast(m.text); break;
      case 'notice': showNotice(m.notice, true); break;
      case 'settings': testMode = !!m.testMode; foundingOpen = m.foundingOpen !== false; if (!$('war').hidden) renderWar(); break;
    }
  }
  // 신(운영진)의 공지: 화면 위에 띄워 두고, 닫으면 같은 공지는 다시 안 띄운다
  function showNotice(n, fresh) {
    const el = $('notice');
    if (!n || !n.text) { el.hidden = true; return; }
    if (!fresh && store('mp2026.noticeSeen') === n.ts) return;
    $('noticeText').textContent = n.text; el.hidden = false; el.dataset.ts = n.ts;
  }
  $('noticeClose').addEventListener('click', () => { $('notice').hidden = true; store('mp2026.noticeSeen', +$('notice').dataset.ts); });
  function netTick(dt) {
    mobTick(dt);
    for (const r of remotes.values()) {
      if (r.tx == null) continue;
      const k = Math.min(1, dt * 7); // 위치는 초당 5번 오므로 그 사이를 부드럽게 이어 그림
      r.x += (r.tx - r.x) * k; r.y += (r.ty - r.y) * k;
      if (r.emote) { r.emoteT -= dt; if (r.emoteT <= 0) r.emote = null; }
    }
    if (player.emote) { player.emoteT -= dt; if (player.emoteT <= 0) player.emote = null; }
    if (!netOn) return;
    const nowMs = performance.now();
    if (nowMs - lastSent < 100) return;
    const key = `${Math.round(player.x)},${Math.round(player.y)},${player.moving},${player.face},${player.scene},${player.room ? player.room.id : ''}`;
    if (key === lastKey && nowMs - lastSent < 2000) return;
    lastKey = key; lastSent = nowMs;
    ws.send(JSON.stringify({ t: 'move', x: Math.round(player.x), y: Math.round(player.y), dir: player.dir, f: player.face, moving: player.moving ? 1 : 0, scene: player.scene, room: player.room ? player.room.id : null, tp: netTp ? 1 : 0 }));
    netTp = false;
  }
  // 지금 장면에 그릴 다른 사람들 (온라인: 진짜 접속자 / 오프라인: 가짜 참가자)
  function others(scene, room) {
    if (ONLINE) { const a = []; for (const r of remotes.values()) if (r.x != null) a.push(r); return a; }
    return bots.filter((b) => b.scene === scene && (scene !== 'sky' || b.room === room));
  }
  function emote(i) {
    if (ONLINE) { if (netOn) ws.send(JSON.stringify({ t: 'emote', i })); }
    else { player.emote = EMOTE_LIST[i]; player.emoteT = 3; }
  }

  // 나라 채팅
  const CH_NAME = { all: '전체', team: '나라', near: '주변', sky: '하늘', jail: '감옥' };
  let chatCh = 'all'; // all = 전체, team = 나라
  const curCh = () => (chatCh === 'team' ? 'team' : jailUntil > Date.now() ? 'jail' : 'all');
  function renderChatTabs() {
    for (const b of document.querySelectorAll('#chatTabs [data-ch]')) b.setAttribute('aria-pressed', String((b.dataset.ch === 'team') === (chatCh === 'team')));
    const c = curCh(); $('chatChBtn').textContent = CH_NAME[c] + ' ▾'; $('chatChBtn').classList.toggle('team', c === 'team');
    $('chatIn').placeholder = `${CH_NAME[c]} 채팅 (Enter · Tab으로 바꾸기)`;
  }
  function renderChat() {
    const box = $('chatLog');
    box.textContent = '';
    for (const m of chatLog.slice(-30)) {
      const line = document.createElement('div'); line.className = 'ch-' + (m.ch && m.ch.startsWith('nation:') ? 'team' : m.ch || 'team');
      const tag = document.createElement('i'); tag.textContent = `[${CH_NAME[m.ch && m.ch.startsWith('nation:') ? 'team' : m.ch] || '팀'}] `; line.appendChild(tag);
      const who = document.createElement('b'); who.textContent = m.name + ' '; line.appendChild(who);
      line.appendChild(document.createTextNode(m.text));
      box.appendChild(line);
    }
    box.scrollTop = box.scrollHeight;
  }
  function sendChat() {
    const el = $('chatIn'); const text = el.value.trim();
    if (!text || !netOn) return;
    ws.send(JSON.stringify({ t: 'chat', text, ch: curCh() === 'jail' ? 'near' : curCh() })); el.value = '';
  }
  for (const b of document.querySelectorAll('#chatTabs [data-ch]')) b.addEventListener('click', () => { chatCh = b.dataset.ch; renderChatTabs(); $('chatIn').focus(); });

  // 유랑민 등록소
  const WANDER_KIND = { naturalize: '귀화 신청', mercenary: '용병 등록', found: '건국 대기', recruit: '인재 모집' };
  function renderWander() {
    const box = $('wanderList'); box.textContent = '';
    const hasNat = ONLINE && !!MY_NID; $('wanderSolo').hidden = hasNat; $('wanderNat').hidden = !hasNat;
    if (hasNat) $('wanderNatName').textContent = natName(MY_NID);
    const sel = $('wanderTarget'), cur = sel.value; sel.innerHTML = '<option value="">나라 고르기</option>' + Object.values(nationsPub || {}).filter((n) => n && !n.dead).map((n) => `<option>${esc(n.name)}</option>`).join(''); sel.value = cur;
    if (!wanderList.length) { box.textContent = '아직 등록한 사람이 없어요.'; return; }
    for (const w of wanderList.slice().sort((a, b) => (a.kind === 'recruit' ? 0 : 1) - (b.kind === 'recruit' ? 0 : 1))) {
      const d = document.createElement('div'); d.className = 'wrow ' + w.kind;
      d.innerHTML = w.kind === 'recruit' ? `<b style="color:${esc(w.color || '#2b2340')}">■ ${esc(w.nation)}</b> 인재 모집 · ${esc(w.target || '누구나 환영')} <small>(${esc(w.name)})</small>` : `${WANDER_KIND[w.kind]} · ${esc(w.name)}${w.target ? ` → ${esc(w.target)}` : ''}`;
      box.appendChild(d);
    }
  }
  function wanderRegister(kind, cancel) {
    const target = kind === 'recruit' ? $('wanderRecruit').value.trim() : $('wanderTarget').value.trim();
    if (kind === 'naturalize' && !cancel && !target) { $('wanderMsg').textContent = '귀화할 나라를 골라 주세요.'; return; }
    if (ONLINE) { if (netOn) ws.send(JSON.stringify({ t: 'wander', kind, target, cancel: !!cancel })); }
    else {
      wanderList = wanderList.filter((w) => w.name !== player.name);
      if (!cancel) wanderList.push({ name: player.name, kind, target });
      renderWander();
    }
    $('wanderMsg').textContent = cancel ? '등록을 취소했어요.' : kind === 'recruit' ? '인재 모집을 올렸어요! 유랑민들이 이 목록을 보고 찾아와요.' : `${WANDER_KIND[kind]} 완료! 왕들이 이 목록을 보고 연락해요.`;
  }
  $('btnNat').addEventListener('click', () => wanderRegister('naturalize'));
  $('btnMerc').addEventListener('click', () => wanderRegister('mercenary'));
  $('btnFound').addEventListener('click', () => wanderRegister('found'));
  $('btnWanderCancel').addEventListener('click', () => wanderRegister(MY_NID ? 'recruit' : 'mercenary', true));
  $('btnRecruit').addEventListener('click', () => wanderRegister('recruit'));
  $('bpViewBtn').addEventListener('click', () => { if (BP.view !== 'list') BP.view = 'list'; else if (BP.sel) BP.view = 'view'; else return toast('읽을 글을 먼저 골라 주세요'); renderBoard(); });
  $('bpNew').addEventListener('click', () => { BP.view = BP.view === 'new' ? 'list' : 'new'; renderBoard(); if (BP.view === 'new') setTimeout(() => $('bpTitle').focus(), 30); });
  $('bpDel').addEventListener('click', () => { if (BP.sel && confirm('이 글을 지울까요?')) { ws.send(JSON.stringify({ t: 'boardDel', id: BP.sel })); BP.sel = null; } });
  $('bpQuit').addEventListener('click', () => { BP.closed = true; BP.open = false; $('boardPanel').hidden = true; });
  $('bpSend').addEventListener('click', () => { const title = $('bpTitle').value.trim(); if (!title) return toast('제목을 적어 주세요'); ws.send(JSON.stringify({ t: 'boardPost', title, body: $('bpBody').value.trim(), asNation: $('bpAsNat').checked })); $('bpTitle').value = ''; $('bpBody').value = ''; BP.view = 'list'; renderBoard(); });
  for (const id of ['bpTitle', 'bpBody']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (id === 'bpTitle') $('bpBody').focus(); else $('bpSend').click(); } if (e.key === 'Escape') e.target.blur(); });
  $('btnWanderClose').addEventListener('click', () => { $('wanderBox').hidden = true; });

  // 접속 화면
  function hideLoading() { const L = $('loading'); if (L.hidden) return; L.classList.add('out'); setTimeout(() => { L.hidden = true; L.classList.remove('out'); }, 250); if (!EDIT_MODE) startTitle(); else { titleDone = true; if (needFound) openFound('who'); } }
  function startOnline() {
    $('help').hidden = true; $('chat').hidden = false;
    setNet('서버에 연결하는 중…');
    if (window.MP_ROSTER && !store('mp2026.token')) { showRoster(); return; } // 학번·이름 → 메일 입장 코드
    if (window.MP_GOOGLE && !store('mp2026.token')) { showLogin(); return; } // 학교 계정 로그인 먼저
    connect();
  }
  // 학교 구글 계정 로그인 (서버에 GOOGLE_CLIENT_ID 가 있을 때만)
  let loginShown = false;
  function showLogin(msg) {
    const G = window.MP_GOOGLE; if (!G) return; $('gLogin').hidden = false; $('gDomain').textContent = '@' + G.domain; $('gErr').textContent = msg || '';
    if (loginShown) return; loginShown = true;
    const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
    sc.onload = () => { google.accounts.id.initialize({ client_id: G.client, hd: G.domain, callback: onGoogle, ux_mode: 'popup' }); google.accounts.id.renderButton($('gBtn'), { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'rectangular', width: 280 }); };
    sc.onerror = () => { $('gErr').textContent = '구글 로그인 창을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'; };
    document.head.appendChild(sc);
  }
  // 학생 명단 로그인: 학번 + 이름 → 학교 메일로 온 6자리 코드
  const RL = { sid: '', name: '', role: 'student', email: '' };
  function setRole(role) { RL.role = role; for (const b of document.querySelectorAll('[data-role]')) b.setAttribute('aria-pressed', String(b.dataset.role === role)); $('rStu').hidden = role !== 'student'; $('rTea').hidden = role !== 'teacher'; $('rWhat').innerHTML = role === 'student' ? '학번과 이름을 넣으면<br>학교 메일로 <b class="hl">입장 코드</b>를 보내 드려요.' : '학교 메일을 넣으면<br>그 메일로 <b class="hl">입장 코드</b>를 보내 드려요.'; $('rErr').textContent = ''; setTimeout(() => (role === 'student' ? $('rSid') : $('rMail')).focus(), 30); }
  for (const b of document.querySelectorAll('[data-role]')) b.addEventListener('click', () => setRole(b.dataset.role));
  function showRoster(msg) {
    $('rLogin').hidden = false; $('rStep1').hidden = false; $('rStep2').hidden = true; setRole(RL.role); $('rErr').textContent = msg || '';
  }
  async function rPost(path, body) { const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.json(); }
  function rStep2(note) { $('rStep1').hidden = true; $('rStep2').hidden = false; $('rNote').innerHTML = note; $('rCode').value = ''; setTimeout(() => $('rCode').focus(), 50); }
  async function rStart(skipMail) {
    RL.sid = $('rSid').value.trim(); RL.name = $('rName').value.trim(); RL.email = $('rMail').value.trim();
    if (RL.role === 'student' && (!RL.sid || !RL.name)) { $('rErr').textContent = '학번과 이름을 적어 주세요'; return; }
    if (RL.role === 'teacher' && !/@/.test(RL.email)) { $('rErr').textContent = '학교 메일을 적어 주세요'; return; }
    if (skipMail) { $('rErr').textContent = ''; rStep2('선생님께 받은 <b>6자리 입장 코드</b>를 넣어 주세요.'); return; }
    $('rErr').textContent = '확인하는 중…'; $('rSend').disabled = true;
    try { const j = await rPost('/auth/start', { role: RL.role, sid: RL.sid, name: RL.name, email: RL.email }); $('rSend').disabled = false;
      if (!j.ok) { $('rErr').textContent = j.err || '확인하지 못했어요'; return; } $('rErr').textContent = '';
      rStep2(j.noMail ? '지금은 메일을 보낼 수 없어요. <b>선생님께 입장 코드</b>를 받아 넣어 주세요.' : `<b>${esc(j.masked)}</b> 로 6자리 입장 코드를 보냈어요.<br><small>10분 동안 쓸 수 있어요 · 안 보이면 스팸함도 확인해 주세요</small>`);
    } catch (e) { $('rSend').disabled = false; $('rErr').textContent = '서버에 연결하지 못했어요. 다시 해 주세요'; }
  }
  async function rVerify() {
    const code = $('rCode').value.replace(/\D/g, ''); if (code.length !== 6) { $('rErr2').textContent = '6자리 숫자를 넣어 주세요'; return; }
    $('rErr2').textContent = '확인하는 중…';
    try { const j = await rPost('/auth/verify', { role: RL.role, sid: RL.sid, name: RL.name, email: RL.email, code });
      if (!j.ok) { $('rErr2').textContent = j.err || '코드가 맞지 않아요'; return; }
      store('mp2026.token', j.token); store('mp2026.lv', j.lv); $('rLogin').hidden = true; $('rErr2').textContent = ''; if (!netOn) { try { ws && ws.close(); } catch (e) { /* 없음 */ } connect(); }
    } catch (e) { $('rErr2').textContent = '서버에 연결하지 못했어요. 다시 해 주세요'; }
  }
  $('rSend').addEventListener('click', () => rStart(false));
  $('rHave').addEventListener('click', () => rStart(true));
  $('rOk').addEventListener('click', rVerify);
  $('rBack').addEventListener('click', () => showRoster());
  $('rResend').addEventListener('click', () => { showRoster(); rStart(false); });
  for (const id of ['rSid', 'rName']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (id === 'rSid') $('rName').focus(); else rStart(false); } });
  $('rMail').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rStart(false); } });
  $('rCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); rVerify(); } });
  async function onGoogle(resp) {
    $('gErr').textContent = '확인하는 중…';
    try {
      const r = await fetch('/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: resp.credential }) }), j = await r.json();
      if (!j.ok) { $('gErr').textContent = j.err || '로그인하지 못했어요'; return; }
      store('mp2026.token', j.token); $('gLogin').hidden = true; $('gErr').textContent = ''; if (!netOn) { try { ws && ws.close(); } catch (e) { /* 없음 */ } connect(); }
    } catch (e) { $('gErr').textContent = '서버에 연결하지 못했어요. 다시 해 주세요.'; }
  }
  $('chatIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { sendChat(); } if (e.key === 'Escape') e.target.blur(); if (e.key === 'Tab') { e.preventDefault(); chatCh = chatCh === 'team' ? 'all' : 'team'; renderChatTabs(); } });
  renderChatTabs();
  $('chatChBtn').addEventListener('click', () => { chatCh = chatCh === 'team' ? 'all' : 'team'; renderChatTabs(); $('chatIn').focus(); });
  $('chatIn').addEventListener('focus', renderChatTabs);
  $('chatIn').addEventListener('focus', () => keys.clear());
  $('btnChatSend').addEventListener('click', sendChat);

  // ------------------------------------------------------------ 나라 · 영토 · 블로토 전투 (화면)
  // 온라인: 서버가 결과를 정한다 / 오프라인 미리보기: 같은 규칙(rules.js)을 브라우저에서 봇 나라들과 돌린다
  let OFF = null;                  // 오프라인 World
  let owners = {}, nationsPub = {}, myView = null, testMode = true, MY_NID = null, mapSig = ''; // MY_NID: 우리 나라 (지도에서 진하게 표시)
  const ownerOf = (tid) => owners[tid] || null;
  const natColor = (nid) => (nationsPub[nid] && nationsPub[nid].color) || '#888888';
  const natName = (nid) => (nationsPub[nid] && nationsPub[nid].name) || '중립';
  const terrLabel = (tid) => (terrs[tid] ? `${terrs[tid].name}` : `#${tid}`);

  function applyWorld(o, n, v) {
    if (o) owners = o;
    if (n) nationsPub = n;
    if (v !== undefined) myView = v;
    if (v !== undefined && build.on) renderBuildTray(); // 설치 모드: 남은 개수 갱신
    MY_NID = myView ? myView.me.id : null;
    STORE_AT = new Map();
    for (const n of Object.values(nationsPub)) if (!n.dead && terrs[n.capital]) for (const [sx, sy] of (n.stores && n.stores.length ? n.stores : [n.store || MPRules.storageSpot(terrs[n.capital], tileAt)])) { STORE_AT.set(sy * W + sx, n.id); for (let dy = -4; dy <= 1; dy++) for (let dx = -5; dx <= 4; dx++) clearTrees(sx + dx, sy + dy, 0); } // 창고(4칸 폭·5칸 높이)와 왼쪽 제작대 자리는 나무 없음 // 저장소 입구 (여러 개일 수 있음)
    if (myView && terrs[myView.me.capital]) { home = terrs[myView.me.capital]; player.tag = myView.me.color; }
    // 땅 주인·나라 색·우리 나라가 바뀐 경우에만 지도를 다시 그린다 (자원만 바뀌면 그대로)
    const sig = MY_NID + '|' + JSON.stringify(owners) + '|' + Object.values(nationsPub).map((q) => q.id + q.color + (q.dead ? 'x' : '')).join();
    if (sig !== mapSig) { mapSig = sig; invalidateChunks(); buildMapImage(); }
    lastTerr = null; renderInv();
    if (!$('war').hidden) renderWar();
    checkWarAlert();
  }
  // 선전포고 알림: 처음 보는 '우리 땅 공격'이 있으면 창을 띄운다 (접속했을 때도, 접속 중에도)
  function checkWarAlert() {
    if (!myView || !myView.incoming || !myView.incoming.length) return;
    const seen = new Set(store('mp2026.warSeen') || []);
    const fresh = myView.incoming.filter((b) => !seen.has(myView.night + ':' + b.id));
    if (!fresh.length) return;
    $('warAlertList').innerHTML = fresh.map((b) => `<li><b style="color:${natColor(b.att)}">${esc(natName(b.att))}</b> → ${esc(terrLabel(b.target))}${myView.me.capital === b.target ? ' <b class="cap">수도!</b>' : ''} ${b.d ? '<small>(방어 배치 완료)</small>' : '<small>(미배치)</small>'}</li>`).join('');
    $('warAlertNote').textContent = myView.me.isKing ? `${nextFight()} 전투 전에 전선마다 방어 병력을 나눠 두세요 (전선마다 최소 20%).` + ' 안 하면 자동으로 나눠져요.' : '왕에게 알려서 방어 배치를 하게 하세요. 그 땅에 서 있으면 지휘관 보너스도 생겨요.';
    $('warAlert').hidden = false;
    $('warAlert').dataset.keys = JSON.stringify(fresh.map((b) => myView.night + ':' + b.id));
  }
  function closeWarAlert(goDefend) {
    const keys = JSON.parse($('warAlert').dataset.keys || '[]');
    store('mp2026.warSeen', [...new Set([...(store('mp2026.warSeen') || []), ...keys])].slice(-50));
    $('warAlert').hidden = true;
    if (goDefend) { warTab = 'defend'; toggleWar(true); }
  }
  $('warAlertGo').addEventListener('click', () => closeWarAlert(true));
  $('warAlertClose').addEventListener('click', () => closeWarAlert(false));
  function offSync() { applyWorld(OFF.s.owner, OFF.publicNations(), OFF_ME ? OFF.view(OFF_ME, 'me') : null); }
  let OFF_ME = null;

  function setupOffline(capId, nationName) {
    OFF = new MPRules.World({ territories: terrs.filter(Boolean) }, null);
    const center = capId ? terrs[capId] : home;
    if (capId) {
      const r = OFF.foundNation('me', player.name, nationName, capId);
      OFF_ME = r.nation.id;
      const me = r.nation; me.army = 120; me.actions = 99;
      for (const nb of terrs[capId].neighbors.slice(0, 2)) OFF.claim(me.id, nb);
      me.actions = 10;
    } else OFF_ME = null;
    home = center;
    // 가까운 수도 후보 5곳에 봇 나라를 세우고 우리 쪽으로 땅을 넓혀 둔다
    const caps = terrs.filter((t) => t && t.capitalCandidate && t.id !== home.id && !gone[t.id] && !OFF.ownerOf(t.id) && !t.neighbors.some((nb) => OFF.ownerOf(nb)))
      .sort((a, b) => OFF.distance(home.id, a.id) - OFF.distance(home.id, b.id)).slice(0, 5);
    const BOT_NAMES = ['라온 왕국', '미르 제국', '솔빛 연합', '가람 공국', '누리 왕조'];
    caps.forEach((c, i) => {
      const b = OFF.ensureNation(30 + i, 'bot' + i, '봇' + (i + 1), c.id);
      if (b) b.color = ['#c94a3c', '#8a4fc0', '#9a5f10', '#1f7f8f', '#b03a78'][i];
      if (!b) return;
      b.name = BOT_NAMES[i]; b.army = 60 + ((hash(i, 3) * 80) | 0); b.actions = 99;
      for (let k = 0; k < 9; k++) {
        const cand = [];
        for (const tid of OFF.territoriesOf(b.id)) for (const nb of terrs[tid].neighbors) if (!OFF.ownerOf(nb) && !gone[nb]) cand.push(nb);
        if (!cand.length) break;
        cand.sort((x, y) => OFF.distance(x, home.id) - OFF.distance(y, home.id));
        OFF.claim(b.id, cand[0]);
      }
    });
    botsDeclare();
    offSync();
  }
  // 봇들이 우리 땅을 노린다 (미리보기에서 방어 화면을 볼 수 있게)
  function botsDeclare() {
    if (!OFF_ME) return;
    const mine = OFF.territoriesOf(OFF_ME);
    for (const b of OFF.alive().filter((n) => n.id !== OFF_ME)) {
      if (hash(b.team, OFF.s.night, 9) > 0.55 && !(OFF.s.night === 1 && !OFF.s.battles.length)) continue;
      const tgt = mine.find((tid) => OFF.touches(b.id, tid) && !OFF.s.battles.some((x) => x.target === tid));
      if (!tgt) continue;
      const total = Math.min(b.army, 30 + ((hash(b.team, OFF.s.night) * 50) | 0)), F = OFF.frontCount(OFF_ME);
      const r = Array.from({ length: F }, (_, i) => 0.5 + hash(b.team, i + 1, OFF.s.night));
      const tr = r.map((v) => Math.floor(total * v / r.reduce((x, y) => x + y, 0)));
      OFF.declare(b.id, tgt, tr, null);
    }
  }

  // 행동 보내기 (온라인: 서버로 / 오프라인: 바로 적용)
  function warAction(t, payload) {
    if (ONLINE) { if (netOn) ws.send(JSON.stringify(Object.assign({ t }, payload))); return; }
    if (t === 'kingTo') { toast('미리보기에선 왕을 넘길 국민이 없어요'); return; }
    if (!OFF_ME && t !== 'resolveNow') { toast('나라가 없어요 · 유랑민 등록소에서 귀화나 건국을 하세요'); return; }
    let r;
    if (t === 'claim') r = OFF.claim(OFF_ME, payload.terr);
    else if (t === 'declare') r = OFF.declare(OFF_ME, payload.terr, payload.troops, null);
    else if (t === 'defend') r = OFF.defend(OFF_ME, payload.battle, payload.troops);
    else if (t === 'reinforce') r = OFF.reinforce(OFF_ME, payload.battle, payload.front, payload.amount);
    else if (t === 'moveCapital') r = OFF.moveCapital(OFF_ME, payload.terr, Date.now());
    else if (t === 'setRace') r = OFF.setRace(OFF_ME, payload.race);
    else if (t === 'defaultDef') r = OFF.setDefault(OFF_ME, payload.ratio);
    else if (t === 'intel') r = OFF.useIntel(OFF_ME, payload.battle);
    else if (t === 'resolveNow') return offNight();
    if (!r.ok) { toast(r.err); return; }
    toast(t === 'claim' ? `${terrLabel(payload.terr)}을(를) 점령했어요` : t === 'declare' ? `선전포고 완료 · ${nextFight()}에 결과가 나와요` : t === 'cancel' ? '선전포고를 취소했어요' : '방어 배치 저장');
    offSync();
  }
  function offNight() {
    const reps = OFF.resolveAll();
    for (const n of OFF.alive()) { n.army += n.id === OFF_ME ? 0 : 30; n.actions = n.id === OFF_ME ? 10 : 99; }
    botsDeclare();
    offSync();
    showNight(reps.filter((r) => r.att === OFF_ME || r.def === OFF_ME));
  }
  function showNight(reps) {
    if (!reps.length) return;
    setTimeout(() => playBattles(reps, () => {
      warTab = 'report'; $('war').hidden = false; renderWar();
      const w = reps.filter((r) => (r.winner === 'att') === (r.att === myView.me.id)).length; toast(`전투 결과: ${reps.length}전 ${w}승`);
    }), ONLINE ? 3200 : 0);
  }
  // 다음 전투 시각 (13시·22시, 한국 시간)
  function nextFight() { if (ONLINE) return SLOT === 'morning' ? '오늘 점심 1시' : SLOT === 'lunch' ? '오늘 밤 10시' : '내일 점심 1시'; const h = new Date(Date.now() + 9 * 3600e3).getUTCHours(); return h < 13 ? '오늘 13시' : h < 22 ? '오늘 22시' : '내일 13시'; }
  // ---- 전투 장면 (한눈에 보이게): 위 = 점수판(두 나라 · 이긴 전선 수 · 몇 곳 이기면 승리),
  // 가운데 = 전선마다 한 줄(병사 · 병력 숫자 · 결과), 한 줄씩 차례로 싸움. 이펙트는 pixelfx. 화면을 누르면 결과로 건너뜀
  const BT = { list: [], i: 0, t0: 0, done: null, raf: 0, fx: [], fired: {}, frame: null, img: null, off: null };
  const RACE_INFO = { human: { name: '인간', weapon: '검', icon: '⚔', ch: 35 }, elf: { name: '엘프', weapon: '활', icon: '🏹', ch: 37 }, dwarf: { name: '드워프', weapon: '도끼', icon: '🪓', ch: 21 } }; // ch = aether.png 캐릭터 번호
  const raceOf = (nid) => (nationsPub[nid] && nationsPub[nid].race) || 'human';
  // pixelfx: 처음 전투를 볼 때 한 번만 불러옴 (assets/pixelfx, MIT)
  let PFX = null, pfxLoading = null;
  function loadPfx() {
    if (PFX || pfxLoading) return pfxLoading;
    const B = 'assets/pixelfx/';
    pfxLoading = Promise.all([import('./' + B + 'core/index.js'), ...['melee/sword-slash', 'melee/heavy-cleave', 'projectiles/arrow', 'impacts/crit-hit', 'impacts/hit-spark', 'ui/confetti', 'spawn/poof'].map((n) => import('./' + B + 'fx/' + n + '.js'))])
      .then(([core, slash, cleave, arrow, crit, spark, confetti, poof]) => { PFX = { core, slash, cleave, arrow, crit, spark, confetti, poof }; }).catch(() => { PFX = null; });
    return pfxLoading;
  }
  let FXS = 2; // 이펙트 도트 크기 (화면 2px = 이펙트 1칸, 전선이 많아 줄이 얇으면 1)
  function addFx(name, x, y, o = {}) { if (!PFX || !PFX[name]) return; BT.fx.push(PFX.core.createFx(PFX[name], Object.assign({ x: x / FXS, y: y / FXS }, o))); }
  function playBattles(reps, done) {
    const seen = new Set(store('mp2026.battleSeen') || []);
    BT.list = reps.slice(); BT.i = 0; BT.done = done; SND.play('war');
    store('mp2026.battleSeen', [...seen, ...reps.map((r) => r.id)].slice(-80));
    $('battle').hidden = false; loadPfx(); startBattle();
  }
  // 접속했을 때 아직 못 본 지난 전투가 있으면 보여 준다
  function unseenBattles() {
    if (!myView || !myView.reports || !myView.reports.length) return;
    const seen = new Set(store('mp2026.battleSeen') || []);
    const last = Math.max(...myView.reports.map((r) => r.night));
    const reps = myView.reports.filter((r) => r.night === last && !seen.has(r.id));
    if (reps.length) setTimeout(() => playBattles(reps, () => {}), 600);
  }
  // 줄마다 싸우는 시각: 0.8초부터 차례로 (전선이 많으면 빨리)
  const btStep = (F) => Math.min(0.55, 3.2 / F), btAt = (F, i) => 0.8 + i * btStep(F), btEnd = (r) => btAt(r.fronts.length, r.fronts.length - 1) + 1.0;
  function startBattle() {
    const r = BT.list[BT.i]; BT.t0 = performance.now(); BT.fx = []; BT.fired = {}; FXS = r.fronts.length > 8 ? 1 : 2; BT.frame = null;
    const F = r.fronts.length, need = Math.floor(F / 2) + 1;
    const me = myView && myView.me ? myView.me.id : null, side = r.att === me ? 'att' : r.def === me ? 'def' : null;
    const ra = RACE_INFO[raceOf(r.att)], rd = RACE_INFO[raceOf(r.def)];
    $('btHead').innerHTML = `
      <div class="team a" style="--c:${natColor(r.att)}"><small>공격</small><b>${esc(r.attName)}</b><i>${ra.icon} ${ra.name}</i></div>
      <div class="score"><div class="sc"><span id="scA">0</span><em>:</em><span id="scD">0</span></div>
        <div class="pips">${r.fronts.map((_, k) => `<i data-pip="${k}"></i>`).join('')}</div>
        <small>${esc(terrLabel(r.target))}${r.capital ? ' (수도)' : ''} · 전선 ${F}곳 중 <b>${need}곳</b>을 먼저 이기면 승리</small></div>
      <div class="team d" style="--c:${natColor(r.def)}"><small>방어 · 병력 ×1.1</small><b>${esc(r.defName)}</b><i>${rd.icon} ${rd.name}</i></div>`;
    const cols = F <= 8 ? 1 : 2;
    $('btRows').style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    $('btRows').style.gridTemplateRows = `repeat(${Math.ceil(F / cols)}, 1fr)`;
    $('btRows').innerHTML = r.fronts.map((w, k) => `<div class="frow" data-row="${k}" style="grid-column:${Math.floor(k / Math.ceil(F / cols)) + 1};grid-row:${k % Math.ceil(F / cols) + 1}">
      <b class="fl">${MPRules.frontName(k)}</b><span class="na">${r.a[k]}</span><span class="vs">VS</span><span class="nd">${r.effD[k]}</span></div>`).join('');
    const lost = (r.lost || []).length, won = side ? r.winner === side : null;
    $('btSum').hidden = true;
    $('btSum').innerHTML = `<div class="big ${r.winner}">${r.winner === 'att' ? '⚔ 공격 승리' : '🛡 방어 승리'}</div>
      <div class="line">${r.winner === 'att' ? `<b>${esc(r.attName)}</b>이(가) 영역 <b>${lost || 1}곳</b>을 차지했어요` : `<b>${esc(r.defName)}</b>이(가) 영역을 지켜 냈어요${r.prisoners ? ` · 포로 ${r.prisoners}명` : ''}`}${r.newCapital ? ' · 수도 함락, 강제 천도' : ''}${r.destroyed ? ' · <b>나라 멸망</b>' : ''}</div>
      <div class="loss">잃은 병력 · ${esc(r.attName)} −${r.lossA} · ${esc(r.defName)} −${r.lossD}</div>${won === null ? '' : `<div class="me ${won ? 'w' : 'l'}">${won ? '우리 나라 승리!' : '우리 나라 패배…'}</div>`}`;
    $('btNext').textContent = BT.i < BT.list.length - 1 ? `다음 전투 (${BT.i + 2}/${BT.list.length})` : '닫기';
    $('btNext').onclick = (e) => { e.stopPropagation(); nextBattle(); };
    cancelAnimationFrame(BT.raf); let prev = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - prev) / 1000); prev = now; drawBattle(r, (now - BT.t0) / 1000, dt); BT.raf = requestAnimationFrame(loop); };
    BT.raf = requestAnimationFrame(loop);
  }
  function nextBattle() {
    if (++BT.i < BT.list.length) return startBattle();
    cancelAnimationFrame(BT.raf); $('battle').hidden = true; if (BT.done) BT.done();
  }
  $('battle').addEventListener('click', (e) => { if (e.target.closest('button')) return; const r = BT.list[BT.i]; if (r && performance.now() - BT.t0 < btEnd(r) * 1000) BT.t0 = performance.now() - btEnd(r) * 1000; });
  // 병사: 게임 캐릭터 시트(16px)에서 종족마다 한 캐릭터. dir 3 = 오른쪽, 2 = 왼쪽. row 0~3 걷기, 4 공격
  function drawUnit(g, k, dir, row, x, y, sc, a) { // AetherAI 캐릭터 (32px). dir 2 = 왼쪽 보기(뒤집기), row 4 = 공격(앞으로 찌르기), 0~3 = 걷기
    if (!ART.aether) return;
    const s2 = sc / 2, w = 32 * s2, bob = row === 4 ? 0 : (row % 2) * s2, lunge = row === 4 ? (Math.floor(performance.now() / 90) % 2) * 2 * s2 : 0;
    g.globalAlpha = a; g.save(); g.translate(Math.round(x + (dir === 2 ? -lunge : lunge)), Math.round(y - bob));
    if (dir === 2) g.scale(-1, 1);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(0, 0, w * 0.3, w * 0.08, 0, 0, 6.3); g.fill();
    g.drawImage(ART.aether, (k % 8) * 32, Math.floor(k / 8) * 32, 32, 32, Math.round(-w / 2), Math.round(-w + 2 * s2), w, w);
    g.restore(); g.globalAlpha = 1;
  }
  function drawBattle(r, t, dt) {
    const F = r.fronts.length, END = btEnd(r), wrap = $('btRows'), cv = $('btFx');
    const W2 = wrap.clientWidth, H2 = wrap.clientHeight;
    if (cv.width !== W2 || cv.height !== H2) { cv.width = W2; cv.height = H2; BT.frame = null; }
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, W2, H2);
    const box = wrap.getBoundingClientRect();
    let sa = 0, sd = 0;
    for (let k = 0; k < F; k++) {
      const row = wrap.children[k]; if (!row) continue;
      const rb = row.getBoundingClientRect(), x0 = rb.left - box.left, y0 = rb.top - box.top, rw = rb.width, rh = rb.height;
      const at = btAt(F, k), res = at + 0.42, win = r.fronts[k], cx = x0 + rw / 2, gy = y0 + rh * 0.86;
      const sc = Math.max(2, Math.min(4, Math.floor(rh / 22))), sp = Math.min(7 * sc, rw * 0.025); // 병사 간격 (줄이 좁으면 촘촘히)
      // 병사 수: 병력이 클수록 많이 (1~4명)
      const maxT = Math.max(1, r.a[k], r.d[k]);
      const mx = F > 8 ? 3 : 4, nA = Math.max(1, Math.min(mx, Math.round(r.a[k] / maxT * mx))), nD = Math.max(1, Math.min(mx, Math.round(r.d[k] / maxT * mx)));
      const charge = t < at ? 0 : Math.min(1, (t - at) / 0.3), back = t >= res ? Math.min(1, (t - res) / 0.3) : 0;
      const lab = Math.min(rw * 0.09, 44) + 12, baseA = x0 + lab + 9 * sc, baseD = x0 + rw - 9 * sc, reach = rw * 0.05; // 병사는 바깥쪽(안쪽으로 줄 섬), 숫자는 가운데(VS) 옆
      const ax = baseA + charge * reach - (t >= res && win !== 'att' ? back * reach * 0.6 : 0), dx = baseD - charge * reach + (t >= res && win === 'att' ? back * reach * 0.6 : 0);
      const fighting = t >= at + 0.2 && t < res, walk = Math.floor(t * 8) % 4;
      for (let u = 0; u < nA; u++) drawUnit(g, RACE_INFO[raceOf(r.att)].ch, 3, fighting ? 4 : charge > 0 && charge < 1 ? walk : 0, ax + u * sp, gy - (u % 2) * 3 * sc, sc, t >= res && win !== 'att' ? 0.3 : 1);
      for (let u = 0; u < nD; u++) drawUnit(g, RACE_INFO[raceOf(r.def)].ch, 2, fighting ? 4 : charge > 0 && charge < 1 ? walk : 0, dx - u * sp, gy - (u % 2) * 3 * sc, sc, t >= res && win === 'att' ? 0.3 : 1);
      // 이펙트: 싸움 시작 (종족별) → 결과 (이긴 쪽에 크리티컬)
      if (t >= at + 0.15 && !BT.fired['a' + k]) {
        BT.fired['a' + k] = 1;
        const race = raceOf(r.att);
        const fa = ax + (nA - 1) * sp, fd = dx - (nD - 1) * sp; // 맨 앞 병사
        if (race === 'elf') addFx('arrow', fa + 4 * sc, gy - 9 * sc); else addFx(race === 'dwarf' ? 'cleave' : 'slash', fa + 6 * sc, gy);
        const rd2 = raceOf(r.def); if (rd2 === 'elf') addFx('arrow', fd - 4 * sc, gy - 9 * sc, { flip: true }); else addFx(rd2 === 'dwarf' ? 'cleave' : 'slash', fd - 6 * sc, gy, { flip: true });
        SND.play('hit');
      }
      if (t >= res && !BT.fired['r' + k]) {
        BT.fired['r' + k] = 1;
        addFx('spark', cx, gy - 8 * sc); addFx('poof', win === 'att' ? dx - (nD - 1) * sp / 2 : ax + (nA - 1) * sp / 2, gy);
        row.classList.add(win === 'att' ? 'win-a' : 'win-d'); row.querySelector('.vs').textContent = win === 'att' ? '공격 승' : '방어 승';
        const pip = document.querySelector(`[data-pip="${k}"]`); if (pip) pip.className = win;
        SND.play(win === 'att' ? 'coin' : 'place');
      }
      if (t >= at - 0.05 && t < res) row.classList.add('live'); else row.classList.remove('live');
      if (t >= res) { if (win === 'att') sa++; else sd++; }
    }
    if ($('scA')) { $('scA').textContent = sa; $('scD').textContent = sd; }
    // pixelfx 그리기: 낮은 해상도 프레임에 그려서 2배로 키움
    if (PFX && BT.fx.length) {
      const fw = Math.ceil(W2 / FXS), fh = Math.ceil(H2 / FXS);
      if (!BT.frame || BT.frame.w !== fw || BT.frame.h !== fh) { BT.frame = PFX.core.createFrame(fw, fh); BT.img = new ImageData(fw, fh); BT.off = document.createElement('canvas'); BT.off.width = fw; BT.off.height = fh; }
      PFX.core.clearFrame(BT.frame);
      for (const fx of BT.fx) { fx.update(dt); fx.draw(BT.frame); }
      BT.fx = BT.fx.filter((fx) => !fx.done());
      PFX.core.composite(BT.frame, BT.img.data, null);
      BT.off.getContext('2d').putImageData(BT.img, 0, 0);
      g.drawImage(BT.off, 0, 0, fw * FXS, fh * FXS);
    }
    // 끝: 결과 카드
    if (t >= END && $('btSum').hidden) {
      $('btSum').hidden = false; SND.play(r.winner === 'att' ? 'war' : 'ok');
      // 남은 줄을 모두 결과로 (건너뛰기)
      for (let k = 0; k < F; k++) if (!BT.fired['r' + k]) { BT.fired['r' + k] = 1; const row = wrap.children[k], w = r.fronts[k]; if (row) { row.classList.add(w === 'att' ? 'win-a' : 'win-d'); row.querySelector('.vs').textContent = w === 'att' ? '공격 승' : '방어 승'; } const pip = document.querySelector(`[data-pip="${k}"]`); if (pip) pip.className = w; }
      addFx('confetti', W2 / 2, H2 * 0.55);
    }
  }
  // ---- 영역전 시작 배너 (모두에게) + 중계 목록
  let WAR = null;
  function warBanner(text) {
    const el = $('warBanner'); $('warBannerText').textContent = text || '⚔ 영역전 시작 ⚔';
    el.hidden = false; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); SND.play('war');
    clearTimeout(warBanner.t); warBanner.t = setTimeout(() => { el.hidden = true; }, 3400);
  }
  function openWarCast() {
    const w = WAR; const box = $('castBody');
    if (!w || !w.reports || !w.reports.length) { box.innerHTML = '<p class="msg">아직 영역전이 없었어요. 매일 점심 1시·밤 10시에 열려요.</p>'; }
    else box.innerHTML = `<p class="msg">${esc(w.label)} · 전투 ${w.reports.length}건 — 누구나 볼 수 있어요</p>` + w.reports.map((r, k) => `<div class="row cast"><span><b style="color:${natColor(r.att)}">${esc(r.attName)}</b> ⚔ <b style="color:${natColor(r.def)}">${esc(r.defName)}</b><small> ${esc(terrLabel(r.target))} · ${r.winner === 'att' ? `공격 승 (영역 ${(r.lost || []).length}곳)` : '방어 승'}</small></span><button data-cast="${k}">보기</button></div>`).join('') + (w.reports.length > 1 ? '<div class="row"><span></span><button id="castAll">전부 보기</button></div>' : '');
    for (const b of box.querySelectorAll('[data-cast]')) b.onclick = () => { $('warCast').hidden = true; playBattles([w.reports[+b.dataset.cast]], () => {}); };
    if ($('castAll')) $('castAll').onclick = () => { $('warCast').hidden = true; playBattles(w.reports, () => {}); };
    $('warCast').hidden = false;
  }
  function reachAudit(o) { // 테스트용: 광장에서 걸어서 못 가는 땅 덩어리 (화면 걷기 규칙 그대로, o.swim = 바다 헤엄 포함, o.trees = false 면 나무 무시)
    const seen = new Uint8Array(W * H), q = [], walk = (x, y) => !(blocked(x, y) && !(o.swim && swimmable(x, y)));
    for (const [sx, sy] of (ZINFO && ZINFO.spawns) || []) { const i = (sy + 6) * W + sx; seen[i] = 1; q.push(i); }
    while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (seen[j] || !walk(nx, ny) || heightBlocked(x, y, nx, ny)) continue; seen[j] = 1; q.push(j); } }
    const comp = new Uint8Array(W * H), out = []; let land = 0, reach = 0;
    const wallX = (x, y) => wallRow(x, y) && !isStair(x, y); // 절벽 칸은 땅이 아님
    for (let i = 0; i < W * H; i++) { const x = i % W, y = (i / W) | 0; if (blocked(x, y) || wallX(x, y)) continue; land++; if (seen[i]) { reach++; continue; } if (comp[i]) continue;
      const st = [i]; comp[i] = 1; let n = 0, x0 = x, x1 = x, y0 = y, y1 = y; while (st.length) { const k = st.pop(), a = k % W, b = (k / W) | 0; n++; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = a + dx, ny = b + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = ny * W + nx; if (comp[j] || seen[j] || blocked(nx, ny) || wallX(nx, ny)) continue; comp[j] = 1; st.push(j); } }
      out.push({ n, x0, y0, x1, y1, z: zoneAt(x, y), t: tileAt(x, y) }); }
    out.sort((a, b) => b.n - a.n); return { land, reach, pockets: out.length, tiles: out.reduce((m, o) => m + o.n, 0), top: out.slice(0, 40) };
  }
  function skyAudit() { // 테스트용: 하늘섬 전체에서 신전에서 걸어서 못 가는 칸 (방마다)
    const T0 = ROOMS.temple, out = {}, seen = new Set(), q = [], [tx0, ty0] = SKY.off.temple; let sx = 0, sy = 0;
    for (let y = 0; y < T0.h && !sx; y++) for (let x = 0; x < T0.w; x++) if (T0.grid[y * T0.w + x] === 0) { sx = x; sy = y; break; }
    seen.add((tx0 + sx) + ',' + (ty0 + sy)); q.push([tx0 + sx, ty0 + sy]);
    while (q.length) { const [gx, gy] = q.pop(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = gx + dx, ny = gy + dy, k = nx + ',' + ny; if (seen.has(k)) continue; if (skyBlocked(T0, nx - tx0, ny - ty0)) continue; seen.add(k); q.push([nx, ny]); } }
    for (const [id, R] of Object.entries(ROOMS)) { const [ox, oy] = SKY.off[id]; let open = 0, un = 0; const ex = [];
      for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) { if (R.grid[y * R.w + x] !== 0) continue; open++; if (!seen.has((ox + x) + ',' + (oy + y))) { un++; if (ex.length < 6) ex.push([x, y]); } }
      out[id] = { name: R.name, w: R.w, h: R.h, open, un, ex, doors: R.doors.map((d) => d.side + d.at + '>' + d.to) }; }
    return out;
  }
  window.MP_DEBUG = { mood: (v) => { if (testMode) MOOD = v; }, sky: () => (testMode ? skyAudit() : null), lairs: () => (testMode ? LAIRS : null), reach: (o) => testMode ? reachAudit(o || {}) : null, around: (cx, cy, r) => { if (!testMode) return null; const out = []; for (let y = cy - r; y <= cy + r; y++) { let row = ''; for (let x = cx - r; x <= cx + r; x++) { const t = tileAt(x, y), tr = treeAt(x, y); row += x === cx && y === cy ? '@' : tr ? 'T' : solid[y * W + x] ? 'B' : t === T.WATER ? '~' : t === T.VOID ? '≈' : t === T.MOUNTAIN ? '^' : t === T.HOLY ? 'H' : wallRow(x, y) ? '#' : blocked(x, y) ? 'X' : '.'; } out.push(row); } return out.join('\n'); }, shop: (t) => { if (testMode) openShop(t); }, ruins: () => (testMode ? RUINS.slice() : null), send: (o) => { if (testMode) ws.send(JSON.stringify(o)); }, near: () => (testMode && near ? { kind: near.kind, text: near.text, x: near.x, y: near.y } : null), tile: (dx, dy) => testMode ? TILES[(Math.floor(player.y / TILE) + dy) * W + Math.floor(player.x / TILE) + dx] || null : null, me: () => testMode ? { room: player.room ? player.room.id : null, x: Math.floor(player.x / TILE), y: Math.floor(player.y / TILE), face: player.face, can: MY_CAN, sap: MY_BAG.m_sapling | 0 } : null, putTile: (dx, dy, e) => { if (!testMode) return; const i = (Math.floor(player.y / TILE) + dy) * W + Math.floor(player.x / TILE) + dx; TILES[i] = e; dirtyTile(i); }, fallNear: () => { if (!testMode) return null; const px = Math.floor(player.x / TILE), py = Math.floor(player.y / TILE); for (let r = 1; r < 12; r++) for (let y = py - r; y <= py + r; y++) for (let x = px - r; x <= px + r; x++) if (treeAt(x, y)) { treeFall(y * W + x); noTree[y * W + x] = 1; dirtyTile(y * W + x); return [x, y]; } return null; }, benchPos: () => { for (const [i, nid] of STORE_AT) if (nid === MY_NID) return [(i % W) + 0.5, Math.floor(i / W) + 1.75]; return null; }, stoIn: () => { if (!testMode) return; for (const [i, nid] of STORE_AT) if (nid === MY_NID) { enterNb('sto', nid, i); return true; } return false; }, playBattles: (reps) => { if (testMode || !ONLINE) playBattles(reps, () => {}); }, openStore: () => { if (testMode) openStore(); }, openShop: (k) => { if (testMode) openShop(k); }, nb: (k) => { if (testMode) openNb(k); }, pos: () => (testMode ? [player.x, player.y, player.scene] : null), story: () => (testMode ? { FRAGS, have: [...MY_FRAGS], side: MY_SIDE } : null), tp: (x, y) => testMode && teleportTo(x, y), scene: (k) => testMode && startOpening(k), sfx: (n, v) => testMode && SND.play(n, v), room: (id) => testMode && enterRoom(id, 'ground'), face: (f) => { if (testMode) player.face = f; }, near: () => (testMode ? JSON.stringify(near && { kind: near.kind, text: near.text }) + ' ft=' + facingTile() + ' ga=' + JSON.stringify(groundAction()) + ' tA=' + treeAt(...facingTile()) + ' on=' + ONLINE : null), shadeAt: (x, y) => { if (!testMode || !SHADE.cv.width) return -1; const d = SHADE.cv.getContext('2d').getImageData(Math.round(x - SHADE.x0), Math.round(y - SHADE.y0), 1, 1).data; return d[3]; }, noShade: (v) => { if (testMode) SHADE.disabled = !!v; }, cliffSpots: () => { if (!testMode) return null; const out = { l1: 0, l2: 0, walls: 0, stairs: 0, sample: null }; for (let y = PILOT.y0; y < PILOT.y1; y++) for (let x = PILOT.x0; x < PILOT.x1; x++) { const h0 = hgt(x, y); if (h0 === 1) out.l1++; if (h0 === 2) out.l2++; if (wallRow(x, y)) { out.walls++; if (isStair(x, y)) out.stairs++; else if (!out.sample && wallRow(x, y) === 1 && wallRow(x - 1, y) && wallRow(x + 1, y) && !isStair(x - 1, y) && !isStair(x + 1, y)) out.sample = [x, y]; } if (isStair(x, y) && wallRow(x, y) === 1 && !out.stair) out.stair = [x, y]; } out.list = out.list || []; return out; }, quiz: () => testMode && showQuiz('🎣 입질! 정답을 골라 낚아 올려요', 6000, (g) => console.log('grade', g)) }; // 테스트 모드에서만 (전선 많은 장면 확인용)
  $('castClose').addEventListener('click', () => { $('warCast').hidden = true; });

  // ---- 전쟁 창
  let warTab = 'chat', warTarget = null;
  const FN = (i) => MPRules.frontName(i);
  const minPer = (total, F) => MPRules.minPerFront(total, F);
  const frontsOfNation = (nid) => 2 * Object.keys(owners).filter((k) => owners[k] === nid && !gone[k]).length + 1;
  const troopsOf = (id, F) => Array.from({ length: F }, (_, i) => Math.max(0, parseInt(($(id + i) || {}).value, 10) || 0));
  function troopInputs(prefix, vals, disabled) {
    return `<div class="fronts many">${vals.map((v, i) => `<label class="front"><span>${FN(i)}</span><input id="${prefix}${i}" type="number" min="0" max="99999" step="1" inputmode="numeric" value="${v | 0}" ${disabled ? 'disabled' : ''}></label>`).join('')}</div>`;
  }
  // 합계·최소치 확인 (공격·방어 같은 규칙: 모든 전선에 (보낸 병력 ÷ 전선 수)의 20% 이상)
  function troopCheck(prefix, F, max, el, btn) {
    const t = troopsOf(prefix, F), sm = t.reduce((a, b) => a + b, 0), m = minPer(sm, F), lowI = t.findIndex((v) => v < m);
    let msg = `합계 ${sm} / ${max} · 전선마다 최소 ${m}명`, bad = false;
    if (sm > max) { msg = `합계 ${sm} / ${max} · 병력이 모자라요!`; bad = true; }
    else if (sm <= 0) { msg = '병력을 정해 주세요'; bad = true; }
    else if (lowI >= 0) { msg = `${FN(lowI)} 전선이 최소 ${m}명보다 적어요`; bad = true; }
    if (el) { el.textContent = msg; el.style.color = bad ? '#c22f53' : ''; }
    for (let i = 0; i < F; i++) { const inp = $(prefix + i); if (inp) inp.classList.toggle('low', t[i] < m && sm > 0); }
    if (btn) btn.disabled = bad;
    return !bad;
  }
  function spreadEven(prefix, F, total) { const base = Math.floor(total / F); for (let i = 0; i < F; i++) { const inp = $(prefix + i); if (inp) inp.value = base + (i < total - base * F ? 1 : 0); } }
  let CONTRIB_LIST = null;
  function renderWar() {
    const v = myView, box = $('warBody');
    if (!v) { $('warHead').textContent = ''; box.innerHTML = '<p class="msg">나라 없음 ➔ 하늘 등록소에서 귀화 · 1~2일차 ➔ 건국</p>'; return; }
    const me = v.me, king = me.isKing;
    $('warHead').innerHTML = `<b style="color:${me.color}">■</b> ${esc(me.name)} · 왕 ${esc(me.kingName || '')}<br><span>영토 ${me.territories}곳 · 수도 수정 ${crystalHpC(me.capital)}/${crystalMaxC(me.capital)} · 행동력 ${me.actions}</span>`;
    for (const b of document.querySelectorAll('#warTabs button')) b.setAttribute('aria-pressed', String(b.dataset.tab === warTab));
    let h = '';
    if (warTab === 'chat') { // 💬 나라 채팅 (우리 나라 사람만)
      const list = chatLog.filter((m) => m.ch === 'team' || (m.ch && m.ch.startsWith('nation:'))).slice(-60);
      h += `<div class="nchat" id="nchatLog">${list.length ? list.map((m) => `<div class="msgb ${m.from === myId ? 'me' : ''}"><b>${esc(m.name)}<small>${m.ts ? new Date(m.ts).toTimeString().slice(0, 5) : ''}</small></b><span>${esc(m.text)}</span></div>`).join('') : '<p class="msg">아직 나라 채팅이 없어요. 첫 마디를 남겨 보세요!</p>'}</div><div class="ncin"><input id="ncIn" type="text" maxlength="120" placeholder="우리 나라 사람에게만 보여요" autocomplete="off"><button id="ncSend" type="button">보내기</button></div>`;
    }
    if (warTab === 'contrib') { // ⭐ 기여도: 우리 나라를 위해 한 점수 (나라 안 공개 순위)
      if (!CONTRIB_LIST || Date.now() - CONTRIB_LIST.at > 8000) { if (netOn) ws.send(JSON.stringify({ t: 'contribList' })); if (CONTRIB_LIST) CONTRIB_LIST.at = Date.now(); }
      const rows = (CONTRIB_LIST && CONTRIB_LIST.nid === me.id && CONTRIB_LIST.rows) || null;
      h += `<div class="plan"><h3>⭐ ${esc(me.name)} 기여도</h3><p class="msg">나라를 위해 한 일 ➔ ⭐ 점수 · 행사 끝 ➔ 이긴 나라 안에서 순서대로 상품 · 나라를 옮겨도 예전 점수는 그 나라에 남아요</p>` +
        (rows ? (rows.length ? rows.map((r, i) => `<div class="row${r.me ? ' meRow' : ''}"><span>${i < 3 && r.v > 0 ? ['🥇', '🥈', '🥉'][i] : (i + 1) + '.'} ${esc(r.name)}${r.me ? ' (나)' : ''}${r.mem ? '' : ' <small>(전 국민)</small>'}</span><b>${r.v.toLocaleString()}</b></div>`).join('') : '<p class="msg">아직 아무도 점수가 없어요.</p>') : '<p class="msg">불러오는 중…</p>') + '</div>';
      h += `<h3>점수 얻는 법</h3>${MPRules.CONTRIB_TEXT.map(([a, b]) => `<div class="row"><span>${a}</span><span>${b}</span></div>`).join('')}`;
    }
    if (warTab === 'nation') {
      h += `<div class="plan"><div class="row"><span>초대 코드</span><b class="code">${esc(me.code || '')}</b></div><p class="msg">이 코드 ➔ 팀원 [초대 코드로 들어가기] ➔ 우리 나라</p></div>`;
      h += `<h3>국민 (${me.members}${DAY < 3 ? ` / ${MPRules.NUM.maxMembersEarly}` : ''})</h3>` + (me.memberList || []).map((m) => `<div class="row"><span>${m.king ? '👑 ' : ''}${esc(m.name)}${m.me ? ' (나)' : ''}</span><span>${king && !m.king ? `<button data-king="${m.idx}">왕 넘기기</button> <button data-kick="${m.idx}">내보내기</button>` : ''}</span></div>`).join('');
      h += `<div class="row"><span class="msg">나가면 ➔ 유랑민 · ${MPRules.NUM.joinBanH}시간 가입 ✋${king && me.members > 1 ? ' · 왕은 먼저 왕을 넘겨야 해요' : ''}</span><button id="btnLeave">나라 나가기</button></div>`;
      /* 병영(종족)은 영역전과 함께 없앰 */
      h += `<h3>나라 정보</h3><div class="msg">수도 ${esc(terrLabel(me.capital))} · 영토 ${me.territories}곳 · 병력 ${me.army} · 목재 ${me.wood || 0} · 돌 ${me.stone || 0} · 철 ${me.ore || 0} · 행동력 ${me.actions}</div>`;
    }
    if (warTab === 'capital') {
      { // 🏰 왕궁: 왕이 나라 저장소 재료로 짓고(Lv1) 키움(Lv2·3) · 둘레 28×28 = 예약 땅(설치 ✋) · 커지려면 그 크기가 다 우리 땅 (옆 땅을 먹어야)
        const pq = PALACES.get(me.id), lv = pq ? pq.lv || 1 : 0, nx = lv + 1, G = nx <= 3 ? MPRules.PALACE.of(nx) : null, cost = G ? MPRules.NUM.pal.cost[nx] : null;
        const have = { wood: me.wood || 0, stone: me.stone || 0, ore: me.ore || 0 }, nm = { wood: '목재', stone: '돌', ore: '철' };
        const need = cost ? Object.entries(cost).map(([k, v2]) => `<span class="${have[k] >= v2 ? 'okC' : 'noC'}">${nm[k]} ${have[k]}/${v2}</span>`).join(' · ') : '';
        const okAll = cost && Object.entries(cost).every(([k, v2]) => have[k] >= v2);
        h += `<div class="plan"><h3>🏰 왕궁 ${lv ? 'Lv' + lv + ' (' + MPRules.PALACE.of(lv).w + '×' + MPRules.PALACE.of(lv).h + ')' : '없음'}</h3>` +
          `<div class="palSteps"><span${lv >= 1 ? ' class="on"' : ''}>Lv1 20×20</span>➔<span${lv >= 2 ? ' class="on"' : ''}>Lv2 24×24</span>➔<span${lv >= 3 ? ' class="on"' : ''}>Lv3 28×28</span></div>` +
          `<p class="msg">${lv ? '둘레 28×28 = 예약 땅 → 설치 ✋ (점선)' : '[왕] 수도 근처 → 20×20 왕궁 · 둘레 28×28 = 예약 땅 (설치 ✋)'}<br>왕궁 = 우리 땅 + 주인 없는 옆 땅을 먹고 커져요 · <b>남의 나라 땅</b>이 걸리면 ✋ → 그 땅을 먼저 가져와요</p>` +
          (G ? `<div class="row"><span>${lv ? `Lv${nx}로 키우기` : '왕궁 짓기'} · 나라 저장소 ${need}</span><button id="btnPal" ${king && okAll ? '' : 'disabled'}>${lv ? `Lv${nx} 키우기` : '짓기'}</button></div>` : '<p class="msg">✨ 가장 큰 왕궁이에요</p>') +
          (king ? '' : '<p class="note">왕궁은 왕만 짓고 키울 수 있어요.</p>') + '</div>';
      }
      // 천도: 왕이 코인을 내고 우리 영역 중 아무 곳으로 (전투 대기 중 불가, 하루에 한 번)
      const mineT = Object.keys(owners).filter((k) => owners[k] === me.id && +k !== me.capital).map(Number);
      h += `<div class="plan"><h3>🏰 천도</h3><p class="msg">[왕 · ${MPRules.costText(MPRules.NUM.capitalMoveCost)}] ➔ 수도를 우리 땅 다른 곳으로 · 하루 1번 · 수도 수정 0 ➔ 나라 멸망이니 안전한 곳에</p>` +
        (mineT.length ? `<div class="targets">${mineT.map((tid) => `<button class="tgt" data-cap="${tid}" ${king ? '' : 'disabled'}>${esc(terrLabel(tid))}</button>`).join('')}</div>` : '<p class="msg">옮길 수 있는 다른 영역이 없어요.</p>') + (king ? '' : '<p class="note">천도는 왕만 할 수 있어요.</p>') + '</div>';
    } else if (warTab === 'ally') { // 🤝 동맹: 왕끼리 합의, 최대 3나라, 동맹끼리 공격 불가, 동맹 전투에 한 번 참전
      const allies = v.allies || [], inReq = v.allyIn || [], out = new Set(v.allyOut || []);
      h += `<div class="plan"><h3>🤝 우리 동맹 (${allies.length + 1}/${MPRules.NUM.maxAlly}나라)</h3>${allies.length ? allies.map((a) => `<div class="row"><span><b style="color:${a.color}">■</b> ${esc(a.name)}</span></div>`).join('') + (king ? '<div class="row"><span class="msg">동맹에서 나가면 다시 서로 공격할 수 있어요</span><button id="btnAllyLeave">동맹 나가기</button></div>' : '') : '<p class="msg">아직 동맹이 없어요. 아래에서 다른 나라에 동맹을 제안해 보세요.</p>'}
        <p class="msg">동맹끼리는 선전포고할 수 없어요. 동맹이 싸우면 참전해서 병력을 보낼 수 있어요 (한 번만, 뺄 수 없음). 살아남은 참전 병력은 도와준 나라의 병력이 되고, 이기면 재료를 낸 병력 비율로 나눠요.</p></div>`;
      h += `<div class="plan"><h3>📜 동맹 맺는 법</h3><p class="msg">1. 두 왕이 만남 (3칸 안) ➔ 2. M ➔ 3. 계약서 <b>둘 다 서명</b> ➔ 🤝 동맹 · 추천 = 하늘 회담장</p>${king ? '' : '<p class="note">동맹 계약은 왕만 할 수 있어요.</p>'}</div>`;
      const ab = v.allyBattles || [];
      h += `<h3>⚔ 동맹의 전투 (${ab.length})</h3>` + (ab.length ? '' : '<p class="msg">지금 동맹국이 싸우는 전투가 없어요.</p>');
      h += ab.map((b) => `<div class="plan"><div class="row"><span>${esc(terrLabel(b.target))} · <b style="color:${natColor(b.att)}">${esc(natName(b.att))}</b> → <b style="color:${natColor(b.def)}">${esc(natName(b.def))}</b></span><span>${slotText(b.slot)} · 전선 ${b.F}곳</span></div>
        <p class="msg">우리는 <b>${b.side === 'att' ? '공격' : '방어'}</b> 편 (${esc(natName(b.side === 'att' ? b.att : b.def))} 돕기)${b.helpers.length ? ` · 참전한 동맹 ${b.helpers.length}나라` : ''}</p>
        ${b.joined ? `<div class="fgrid">${b.joined.map((x, i) => `<span class="${b.side}"><b>${FN(i)}</b>${x}</span>`).join('')}</div><p class="msg">참전 완료 · 병력은 뺄 수 없어요</p>` : king ? `<div class="row"><span>보낼 병력 <input id="ajTotal${b.id}" type="number" min="0" value="${Math.min(me.army, 5 * b.F)}" style="width:80px"> <button data-aj-even="${b.id}">고르게</button></span></div>${troopInputs('aj' + b.id + '_', Array(b.F).fill(0), false)}<div class="row"><span id="ajSum${b.id}"></span><button data-ally-join="${b.id}" data-f="${b.F}">참전하기</button></div>` : '<p class="note">참전은 왕만 정할 수 있어요.</p>'}</div>`).join('');
      void inReq; void out;
    } else if (warTab === 'attack') {
      const mineSet = new Set(Object.keys(owners).filter((k) => owners[k] === me.id).map(Number));
      const targets = [];
      for (const tid of mineSet) for (const nb of terrs[tid].neighbors) if (owners[nb] && owners[nb] !== me.id && !gone[nb] && !targets.includes(nb)) targets.push(nb);
      if (v.outgoing.length) h += `<h3>우리 공격</h3><p class="msg">지도의 전선 진지(빨간 깃발) 근처에서 E를 누르면 팀원 누구나 충원하거나, 충원했던 병력을 뺄 수 있어요. 충원은 선전포고 병력의 10%까지예요.</p>` + v.outgoing.map((b) => `<div class="plan"><div class="row"><span>⚔ ${esc(terrLabel(b.target))} → <i style="color:${natColor(b.def)}">${esc(natName(b.def))}</i></span><span>${b.slot != null ? slotText(b.slot) : nextFight()}</span></div><div class="msg">전선 ${b.F}곳: ${b.a.map((x, i) => `${FN(i)} ${x}${b.ar[i] ? '+' + b.ar[i] : ''}`).join(' · ')} · 충원 ${b.ar.reduce((x, y) => x + y, 0)}/${b.cap}</div></div>`).join('');
      if (!king) h += '<p class="note">선전포고는 왕만 할 수 있어요. 팀원은 선전포고 뒤에 전선 진지에서 충원할 수 있어요.</p>';
      h += `<h3>공격할 수 있는 적 영토 (${targets.length})</h3>`;
      if (!targets.length) h += '<p class="msg">우리 땅과 붙어 있는 적 영토가 없어요. 주인 없는 땅을 점령해서 적과 국경을 맞대세요 (제단에서 E).</p>';
      h += '<div class="targets">' + targets.map((tid) => `<button class="tgt" data-tgt="${tid}" aria-pressed="${tid === warTarget}"><b style="color:${natColor(owners[tid])}">■</b> ${esc(terrLabel(tid))}<small>${esc(natName(owners[tid]))} · 전선 ${frontsOfNation(owners[tid])}${nationsPub[owners[tid]] && nationsPub[owners[tid]].capital === tid ? ' · 수도' : ''}</small></button>`).join('') + '</div>';
      if (warTarget && targets.includes(warTarget)) {
        const F = frontsOfNation(owners[warTarget]);
        h += `<div class="plan"><h3>${esc(terrLabel(warTarget))} 공격 계획 · 전선 ${F}곳</h3>
          <p class="msg">보낼 병력을 정하고 전선 ${F}곳에 나눠요. 절반 넘게(${Math.floor(F / 2) + 1}곳 이상) 이기면 승리. 방어는 1.1배로 계산되고 같으면 방어 승. 모든 전선에 (보낸 병력 ÷ ${F})의 20% 이상을 꼭 보내야 해요. <b>선전포고 뒤에는 배치를 바꿀 수 없어요.</b></p>
          <div class="row"><span>보낼 병력</span><span><input id="atkTotal" type="number" min="0" max="${me.army}" value="${Math.min(me.army, 10 * F)}" style="width:90px"> <button id="atkEven" type="button">고르게 나누기</button></span></div>
          ${troopInputs('atk', Array(F).fill(0), !king)}
          <div class="row"><span id="atkSum"></span>${king ? '<button id="btnDeclare">선전포고</button>' : ''}</div></div>`;
      }
    } else if (warTab === 'defend') {
      const dd = me.defaultDef || [1];
      h += `<div class="plan"><h3>기본 방어 비율</h3><p class="msg">방어 배치를 못 하고 전투 시각이 되면, 그때 남은 병력을 이 비율로 전선에 나눠요 (전선이 더 많으면 비율을 되풀이). 최소치(20%)는 자동으로 맞춰져요.</p>
        <div class="row"><span>비율 (예: 1 1 1 = 고르게, 3 1 = 앞 전선 많이)</span><input id="ddIn" type="text" value="${esc(dd.join(' '))}" ${king ? '' : 'disabled'} style="width:120px"></div>
        ${king ? '<div class="row"><span>' + (me.defaultDef ? '저장된 비율이 있어요' : '아직 없음 (고르게 나눠요)') + '</span><button id="btnDefault">기본 비율 저장</button></div>' : ''}</div>`;
      h += `<p class="msg">🔍 첩보: 아무 나라용 ${me.intelAny}장${Object.keys(me.intel || {}).filter((k) => me.intel[k] > 0).map((k) => ` · ${esc(natName(k))} 전용 ${me.intel[k]}장`).join('')} — 적 수정을 10번 때리거나 쿠폰으로 얻어요 (방어할 때만 써요)</p>`;
      if (!king) h += '<p class="note">방어 배치는 왕만 할 수 있어요. 여기선 상황만 볼 수 있어요.</p>';
      h += `<h3>우리 땅을 노리는 공격 (${v.incoming.length})</h3>`;
      if (!v.incoming.length) h += '<p class="msg">지금은 공격받는 곳이 없어요.</p>';
      h += v.incoming.map((b) => { const used = b.d ? b.d.reduce((x, y) => x + y, 0) : 0; return `<div class="plan"><div class="row"><span>🛡 ${esc(terrLabel(b.target))} ← <i style="color:${natColor(b.att)}">${esc(natName(b.att))}</i>${me.capital === b.target ? ' · <b>수도!</b>' : ''}</span><span>${b.slot != null ? slotText(b.slot) : nextFight()} · ${b.d ? '배치함' : '<b>배치 안 함 (자동)</b>'}</span></div>
        <p class="msg">전선 ${b.F}곳 · 절반 넘게 지면 영역을 잃어요 · 방어 1.1배, 같으면 방어 승</p>
        ${b.rev && b.rev.length ? `<p class="msg">🔍 알아낸 적 병력: ${b.rev.map((r) => `<b>${FN(r.f)} 전선 ${r.n}명</b>`).join(' · ')}</p>` : ''}
        <div class="row"><span>막을 병력 <input id="defTotal${b.id}" type="number" min="0" value="${used || Math.min(me.army, 10 * b.F)}" style="width:80px" ${king ? '' : 'disabled'}> ${king ? `<button data-even="${b.id}" type="button">고르게</button>` : ''}</span>${b.intel > 0 && (!b.rev || b.rev.length < b.F) ? `<button data-intel="${b.id}">첩보 쓰기 (${b.intel}장)</button>` : ''}</div>
        ${troopInputs('def' + b.id + '_', b.d || Array(b.F).fill(0), !king)}${king ? `<div class="row"><span id="defSum${b.id}" data-max="${me.army + used}"></span><button data-defend="${b.id}" data-f="${b.F}">방어 배치 저장</button></div>` : ''}</div>`; }).join('');
    }
    box.innerHTML = h;
    if (warTab === 'chat') { const lg = $('nchatLog'); if (lg) lg.scrollTop = lg.scrollHeight; const send2 = () => { const el = $('ncIn'), text = el.value.trim(); if (!text || !netOn) return; ws.send(JSON.stringify({ t: 'chat', text, ch: 'team' })); el.value = ''; }; $('ncSend').onclick = send2; $('ncIn').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') send2(); }; }
    // 이벤트
    for (const b of box.querySelectorAll('[data-king]')) b.onclick = () => warAction('kingTo', { idx: +b.dataset.king });
    for (const b of box.querySelectorAll('[data-kick]')) b.onclick = () => { if (confirm(`이 팀원을 내보낼까요? (그 사람 ➔ ${MPRules.NUM.joinBanH}시간 가입 ✋)`)) warAction('kick', { idx: +b.dataset.kick }); };
    if ($('btnPal')) $('btnPal').onclick = () => { const pq = PALACES.get(me.id), nx = pq ? (pq.lv || 1) + 1 : 1; if (confirm(nx === 1 ? '나라 저장소 재료로 왕궁을 지을까요? (수도 근처 · 20×20)' : `왕궁을 Lv${nx}로 키울까요?`)) warAction('palBuild', {}); };
    if ($('btnLeave')) $('btnLeave').onclick = () => { if (confirm(me.members <= 1 ? '혼자 남은 나라예요. 나가면 ➔ 나라 해체 · 땅 = 빈 땅. 나갈까요?' : `나라를 나갈까요? ${MPRules.NUM.joinBanH}시간 동안 다른 나라에 가입할 수 없어요.`)) warAction('leave', {}); };
    for (const b of box.querySelectorAll('[data-tgt]')) b.onclick = () => { warTarget = +b.dataset.tgt; renderWar(); };
    for (const b of box.querySelectorAll('[data-intel]')) b.onclick = () => warAction('intel', { battle: +b.dataset.intel });
    for (const b of box.querySelectorAll('[data-race]')) b.onclick = () => warAction('setRace', { race: b.dataset.race });
    for (const b of box.querySelectorAll('[data-cap]')) b.onclick = () => { if (confirm(`${terrLabel(+b.dataset.cap)}(으)로 천도할까요? ${MPRules.costText(MPRules.NUM.capitalMoveCost)}이 들고 하루 동안 다시 못 옮겨요.`)) warAction('moveCapital', { terr: +b.dataset.cap }); };
    if ($('btnDefault')) $('btnDefault').onclick = () => warAction('defaultDef', { ratio: $('ddIn').value.split(/[\s,:]+/).filter(Boolean).map((x) => Math.max(0, parseInt(x, 10) || 0)).slice(0, 30) });
    for (const b of box.querySelectorAll('[data-defend]')) {
      const bid = b.dataset.defend, F = +b.dataset.f, sumEl = $('defSum' + bid), max = +sumEl.dataset.max;
      const check = () => troopCheck('def' + bid + '_', F, max, sumEl, b);
      for (let i = 0; i < F; i++) $('def' + bid + '_' + i).oninput = check;
      const ev = box.querySelector(`[data-even="${bid}"]`); if (ev) ev.onclick = () => { spreadEven('def' + bid + '_', F, Math.min(max, parseInt($('defTotal' + bid).value, 10) || 0)); check(); };
      check();
      b.onclick = () => { if (check()) warAction('defend', { battle: +bid, troops: troopsOf('def' + bid + '_', F) }); };
    }
    if ($('btnDeclare') || $('atk0')) {
      const F = frontsOfNation(owners[warTarget]);
      const upd = () => troopCheck('atk', F, me.army, $('atkSum'), $('btnDeclare'));
      for (let i = 0; i < F; i++) { const el = $('atk' + i); if (el) el.oninput = upd; }
      const even = () => { spreadEven('atk', F, Math.min(me.army, parseInt($('atkTotal').value, 10) || 0)); upd(); };
      $('atkEven').onclick = even; even();
      if ($('btnDeclare')) $('btnDeclare').onclick = () => { if (upd() && confirm('선전포고 뒤에는 배치를 바꿀 수 없고 병력도 뺄 수 없어요. 선전포고할까요?')) warAction('declare', { terr: warTarget, troops: troopsOf('atk', F) }); };
    }
    if ($('btnBarracks')) $('btnBarracks').onclick = () => openBarracks();
    for (const b of box.querySelectorAll('[data-ally-ask]')) b.onclick = () => warAction('allyPropose', { nid: b.dataset.allyAsk });
    for (const b of box.querySelectorAll('[data-ally-yes]')) b.onclick = () => warAction('allyAnswer', { nid: b.dataset.allyYes, yes: true });
    for (const b of box.querySelectorAll('[data-ally-no]')) b.onclick = () => warAction('allyAnswer', { nid: b.dataset.allyNo, yes: false });
    if ($('btnAllyLeave')) $('btnAllyLeave').onclick = () => { if (confirm('동맹에서 나갈까요? 나가면 서로 공격할 수 있어요.')) warAction('allyLeave', {}); };
    for (const b of box.querySelectorAll('[data-ally-join]')) {
      const bid = b.dataset.allyJoin, F = +b.dataset.f, sumEl = $('ajSum' + bid), pre = 'aj' + bid + '_';
      const check = () => { const t = troopsOf(pre, F), sm = t.reduce((a, c) => a + c, 0), bad = sm <= 0 || sm > me.army; sumEl.textContent = sm > me.army ? `합계 ${sm} / ${me.army} · 병력이 모자라요!` : `합계 ${sm} / ${me.army}`; sumEl.style.color = bad ? '#c22f53' : ''; b.disabled = bad; return !bad; };
      for (let i = 0; i < F; i++) $(pre + i).oninput = check;
      box.querySelector(`[data-aj-even="${bid}"]`).onclick = () => { spreadEven(pre, F, Math.min(me.army, parseInt($('ajTotal' + bid).value, 10) || 0)); check(); };
      check();
      b.onclick = () => { if (check() && confirm('참전하면 병력을 뺄 수 없어요. 보낼까요?')) warAction('allyJoin', { battle: +bid, troops: troopsOf(pre, F) }); };
    }
  }
  // 전투 시간 번호 → 글자 (일차×3 + 점심1/밤2)
  function slotText(idx) { const d = Math.floor(idx / 3), when = d === DAY ? '오늘' : d === DAY + 1 ? '내일' : `${d}일차`; return `${when} ${idx % 3 === 1 ? '점심 1시' : '밤 10시'}`; }
  // 전선 진지 충원 창 (공격팀 팀원 누구나): 전선을 고르고 숫자를 적어 충원/빼기
  function openReinforce(bid) {
    const b = myView && myView.outgoing.find((x) => x.id === bid); if (!b) return;
    const used = b.ar.reduce((x, y) => x + y, 0);
    $('reinBody').innerHTML = `<p class="msg">⚔ ${esc(terrLabel(b.target))} → ${esc(natName(b.def))} · 충원 ${used}/${b.cap} (선전포고 병력의 10%) · 나라 병력 ${myView.me.army}</p>
      <div class="fgrid pick">${b.a.map((x, i) => `<button type="button" data-rf="${i}" aria-pressed="${i === 0}"><b>${FN(i)}</b>${x}${b.ar[i] ? `<i>+${b.ar[i]}</i>` : ''}</button>`).join('')}</div>
      <div class="row"><span>숫자</span><input id="reinN" type="number" min="1" value="${Math.max(1, Math.min(10, b.cap - used))}" style="width:90px"></div>
      <p class="msg">선전포고 때 넣은 병력은 뺄 수 없고, 충원했던 병력만 뺄 수 있어요.</p>`;
    let f = 0;
    for (const el of $('reinBody').querySelectorAll('[data-rf]')) el.onclick = () => { f = +el.dataset.rf; for (const x of $('reinBody').querySelectorAll('[data-rf]')) x.setAttribute('aria-pressed', String(x === el)); };
    const go = (sign) => { const n = Math.max(0, parseInt($('reinN').value, 10) || 0); if (!n) return; warAction('reinforce', { battle: bid, front: f, amount: sign * n }); $('reinBox').hidden = true; };
    $('reinAdd').onclick = () => go(1); $('reinSub').onclick = () => go(-1);
    $('reinBox').hidden = false;
  }
  $('reinClose').addEventListener('click', () => { $('reinBox').hidden = true; });
  $('bailClose').addEventListener('click', () => { $('bailBox').hidden = true; });
  $('nbClose').addEventListener('click', () => { $('nbBox').hidden = true; }); $('nbBox').addEventListener('pointerdown', (e) => { if (e.target === $('nbBox')) $('nbBox').hidden = true; });
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function toggleWar(force) {
    const el = $('war'); el.hidden = force !== undefined ? !force : !el.hidden;
    if (!el.hidden) { if (ONLINE && netOn) ws.send(JSON.stringify({ t: 'war' })); renderWar(); }
  }
  $('btnWar').addEventListener('click', () => toggleWar());
  $('btnWarClose').addEventListener('click', () => toggleWar(false));
  for (const b of document.querySelectorAll('#warTabs button')) b.addEventListener('click', () => { warTab = b.dataset.tab; renderWar(); });

  // ------------------------------------------------------------ 건국 화면
  let foundingOpen = true, foundSel = null, foundColor = null;
  function renderFoundColors() { // 건국할 때 나라 색 고르기 (다른 나라가 쓰는 색은 못 고름)
    const used = new Set(Object.values(nationsPub).filter((n) => !n.dead).map((n) => n.color));
    if (!foundColor || used.has(foundColor)) foundColor = MPRules.COLORS.find((c) => !used.has(c)) || MPRules.COLORS[0];
    $('fColors').innerHTML = MPRules.COLORS.map((c) => `<button type="button" class="sw" data-fc="${c}" style="background:${c}" aria-pressed="${c === foundColor}" ${used.has(c) ? 'disabled title="다른 나라가 쓰는 색"' : ''}></button>`).join('');
    for (const b of $('fColors').querySelectorAll('[data-fc]')) b.onclick = () => { foundColor = b.dataset.fc; renderFoundColors(); };
  }
  function capOptions() {
    const capOf = {};
    for (const n of Object.values(nationsPub)) if (!n.dead) capOf[n.capital] = n.id;
    return terrs.filter((t) => t && t.capitalCandidate).map((c) => {
      let status = 'free';
      if (gone[c.id]) status = 'gone';
      else if (capOf[c.id]) status = 'taken';
      else if (owners[c.id]) status = 'owned';
      else if (c.neighbors.some((nb) => capOf[nb])) status = 'near';
      return { t: c, status, nation: capOf[c.id] || owners[c.id] || null };
    });
  }
  function openFound(step) {
    $('found').hidden = false;
    for (const el of document.querySelectorAll('#found [data-step]')) el.hidden = el.dataset.step !== step;
    if (step === 'who') { $('fNick').value = player.name; $('fJoinCard').disabled = !ONLINE; $('fJoinNote').hidden = ONLINE; $('fFoundCard').disabled = !foundingOpen; $('fFoundNote').hidden = foundingOpen; }
    if (step === 'found') { foundSel = null; drawFoundMap(); showFoundInfo(); renderFoundColors(); $('fName').focus(); }
    if (step === 'done') { $('fCode').textContent = myView ? myView.me.code : '-----'; $('fDoneName').textContent = myView ? myView.me.name : ''; }
    $('fMsg').textContent = '';
  }
  function saveNick() {
    player.name = $('fNick').value.trim().slice(0, 10) || '나';
    tagW.clear(); saveLook();
  }
  const fCanvas = $('fMap'), fg = fCanvas.getContext('2d');
  function drawFoundMap() {
    const S = fCanvas.width, k = S / W;
    fg.imageSmoothingEnabled = false;
    fg.fillStyle = '#3a82cb'; fg.fillRect(0, 0, S, S);
    fg.drawImage(mapImg, 0, 0, S, S);
    for (const o of capOptions()) {
      const [x, y] = [o.t.altar[0] * k, o.t.altar[1] * k];
      if (o.status === 'free') { fg.drawImage(ART.flags, 0, 0, 16, 16, x - 9, y - 16, 22, 22); }
      else if (o.status === 'taken') { fg.fillStyle = '#1b1430'; fg.fillRect(x - 7, y - 7, 14, 14); fg.fillStyle = natColor(o.nation); fg.fillRect(x - 5, y - 5, 10, 10); }
      else { fg.fillStyle = 'rgba(27,20,48,0.6)'; fg.fillRect(x - 4, y - 4, 8, 8); }
      if (foundSel === o.t.id) { fg.strokeStyle = '#ffd23f'; fg.lineWidth = 3; fg.strokeRect(x - 13, y - 19, 26, 28); }
    }
  }
  function showFoundInfo() {
    const box = $('fInfo');
    if (!foundSel) { box.innerHTML = '<b>지도에서 깃발(수도 후보)을 눌러 고르세요.</b><br><span>깃발 = 비어 있음 · 색 네모 = 다른 나라 수도 · 어두운 점 = 고를 수 없음</span>'; $('btnFound').disabled = true; return; }
    const t = terrs[foundSel];
    const near = Object.values(nationsPub).filter((n) => !n.dead && terrs[n.capital] && Math.hypot(terrs[n.capital].center[0] - t.center[0], terrs[n.capital].center[1] - t.center[1]) < 90).length;
    const nbFree = t.neighbors.filter((nb) => !owners[nb] && !gone[nb]).length;
    box.innerHTML = `<b>${esc(t.name)}</b> · ${t.type} 지방 · ${RING[t.ring]}<br><span>넓이 ${t.area.toLocaleString()}칸 · 이웃 영토 ${t.neighbors.length}곳 (빈 땅 ${nbFree}) · 가까운 다른 나라 ${near}곳</span>`;
    $('btnFound').disabled = false;
  }
  fCanvas.addEventListener('click', (e) => {
    const r = fCanvas.getBoundingClientRect(), k = fCanvas.width / W;
    const mx = (e.clientX - r.left) / r.width * fCanvas.width, my = (e.clientY - r.top) / r.height * fCanvas.height;
    let best = null, bd = 18;
    for (const o of capOptions()) { const d = Math.hypot(o.t.altar[0] * k - mx, o.t.altar[1] * k - my); if (d < bd) { bd = d; best = o; } }
    if (!best) return;
    if (best.status !== 'free') { $('fMsg').textContent = best.status === 'taken' ? `${natName(best.nation)}의 수도예요` : best.status === 'near' ? '다른 나라 수도 바로 옆이라 고를 수 없어요' : '고를 수 없는 곳이에요'; return; }
    foundSel = best.t.id; $('fMsg').textContent = ''; drawFoundMap(); showFoundInfo();
  });
  // 온라인: 이름은 서버가 확인 (동명이인 금지). 통과하면 다음 단계로
  let nameNext = null;
  function withName(next) {
    if (!ONLINE) { saveNick(); next(); return; }
    const want = $('fNick').value.trim();
    if (nameSet && want === player.name) { next(); return; }
    if (!netOn) { $('fMsg').textContent = '서버에 연결하는 중이에요. 잠시 후 다시 눌러 주세요'; return; }
    nameNext = next; $('fMsg').textContent = '이름 확인 중…';
    ws.send(JSON.stringify({ t: 'setName', name: want }));
  }
  $('fFoundCard').addEventListener('click', () => withName(() => openFound('found')));
  $('fJoinCard').addEventListener('click', () => withName(() => openFound('join')));
  $('fWanderCard').addEventListener('click', () => withName(() => startWanderer()));
  for (const b of document.querySelectorAll('#found [data-back]')) b.addEventListener('click', () => openFound('who'));
  $('btnFound').addEventListener('click', () => {
    const name = $('fName').value.trim();
    if (name.length < 2) { $('fMsg').textContent = '나라 이름을 2글자 이상 지어 주세요'; return; }
    if (!foundSel) return;
    if (ONLINE) { netAfterLook(); ws.send(JSON.stringify({ t: 'found', name, capital: foundSel, color: foundColor })); }
    else { setupOffline(foundSel, name); afterFounded(true); }
  });
  $('btnJoinCode').addEventListener('click', () => {
    const code = $('fCodeIn').value.trim().toUpperCase();
    if (code.length !== 5) { $('fMsg').textContent = '초대 코드는 5글자예요'; return; }
    if (ONLINE) { netAfterLook(); ws.send(JSON.stringify({ t: 'join', code })); }
  });
  $('fCodeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoinCode').click(); });
  $('btnCopyCode').addEventListener('click', () => {
    const code = $('fCode').textContent;
    const done = () => { $('btnCopyCode').textContent = '복사됨'; setTimeout(() => { $('btnCopyCode').textContent = '코드 복사'; }, 1500); };
    try { navigator.clipboard.writeText(code).then(done, () => { selectText($('fCode')); }); } catch (e) { selectText($('fCode')); }
  });
  function selectText(el) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  $('btnStart').addEventListener('click', () => { $('found').hidden = true; goHome(); });
  function netAfterLook() { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'look', name: player.name, look: lookPayload() })); }
  function afterFounded(founded) {
    if (founded) openFound('done');
    else { $('found').hidden = true; goHome(); toast(`${myView.me.name}에 들어왔어요!`); }
  }
  function askFound() { const w = store('mp2026.wander'); if (ONLINE && w && w === String(store('mp2026.token') || '').slice(-12)) { $('found').hidden = true; return; } openFound('who'); } // 유랑민을 골랐던 사람은 로그인할 때마다 묻지 않음
  function startWanderer() {
    $('found').hidden = true;
    if (!ONLINE && !OFF) setupOffline(null, null);
    store('mp2026.wander', String(store('mp2026.token') || '').slice(-12)); // 이 계정은 다음에 들어올 때 나라 고르기 창을 다시 안 띄움 (등록소에서 언제든) · 같은 기기 다른 학생은 그대로 물어봄
    if (!ONLINE) { const r = rng((Date.now() / 1000) | 0); for (let i = 0; i < 500; i++) { const x = (r() * W) | 0, y = (r() * H) | 0; if (!blocked(x, y)) { teleportTo(x, y); break; } } } // 혼자 하기: 아무 곳
    toast('🎒 유랑민 ➔ 중립 광장에서 시작 · 나라는 등록소(노엘)에서 귀화·건국'); // 온라인: 서버가 정해 준 중립 광장 자리 그대로
  }

  // ------------------------------------------------------------ 제단 퍼즐 (스도쿠 5분 · 슬라이딩 3분)
  // 온라인: 서버가 판을 주고 답을 확인 / 미리보기: 같은 규칙(rules.js)으로 브라우저에서
  let curPuzzle = null, pzTimer = 0;
  function openPuzzle(t) {
    if (ONLINE) { if (netOn) ws.send(JSON.stringify({ t: 'puzzle', terr: t.id })); return; }
    if (!OFF_ME) { toast('나라가 있어야 퍼즐 보상을 받을 수 있어요'); return; }
    if (!OFF.useAction(OFF_ME)) { toast('오늘 행동력을 다 썼어요'); return; }
    const kind = Math.random() < 0.5 ? 'sudoku' : 'slide';
    showPuzzle({ id: 'local', terr: t.id, kind, board: kind === 'sudoku' ? MPRules.genSudoku() : MPRules.genSlide(), sec: kind === 'sudoku' ? MPRules.NUM.sudokuSec : MPRules.NUM.slideSec, mode: ownerOf(t.id) ? 'army' : 'claim' }, true);
    offSync();
  }
  function showPuzzle(p, local) {
    curPuzzle = Object.assign({}, p, { local, t0: performance.now(), moves: [], cur: p.board.slice(), sel: -1 });
    $('pzTitle').textContent = p.kind === 'sudoku' ? '🔢 스도쿠' : '🧩 슬라이딩 퍼즐';
    $('pzMode').textContent = (p.mode === 'claim' ? `풀면 ${terrLabel(p.terr)}을(를) 점령해요` : p.mode === 'crystal' ? `맞히면 ${terrLabel(p.terr)} 수정에 −${p.dmg || ''} 피해`  : p.mode === 'repair' ? `맞히면 우리 수정 +${p.heal || MPRules.NUM.crystal.repair}` : `풀면 병력 +${MPRules.NUM.puzzleArmy}`) + ` · 제한 ${Math.round(p.sec / 60)}분 · 행동력 1을 썼어요`;
    $('pzMsg').textContent = p.kind === 'sudoku' ? '칸 누르기 ➔ 숫자 1~8 · 지우기 0 / ⌫ · [가로 · 세로 · 굵은 2×4 칸] = 1~8 한 번씩' : '빈칸 옆 숫자를 누르거나 방향키로 움직여서 1~8 순서로 맞춰요.'; $('pzMsg').className = 'msg';
    $('pzSend').hidden = p.kind !== 'sudoku';
    renderPuzzle();
    $('puzzle').hidden = false;
    clearInterval(pzTimer); pzTimer = setInterval(tickPuzzle, 250); tickPuzzle();
  }
  function tickPuzzle() {
    if (!curPuzzle) { clearInterval(pzTimer); return; }
    const left = Math.max(0, curPuzzle.sec - (performance.now() - curPuzzle.t0) / 1000);
    $('pzTime').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`; $('pzTime').classList.toggle('warn', left < 30);
    if (left <= 0) { const P = curPuzzle; curPuzzle = null; clearInterval(pzTimer); if (ONLINE && netOn) ws.send(JSON.stringify({ t: 'answer', id: P.id, giveUp: true })); puzzleResult(false, '시간이 다 됐어요. 다시 도전하려면 행동력 1이 들어요', true); }
  }
  function renderPuzzle() {
    const P = curPuzzle, box = $('pzBoard');
    if (P.kind === 'sudoku') {
      box.className = 'sudoku'; $('pzGoal').hidden = true;
      box.innerHTML = P.cur.map((v, i) => `<button type="button" data-i="${i}" class="${P.board[i] ? 'fix' : ''}${i === P.sel ? ' sel' : ''}${Math.floor(i / 8) % 2 === 1 && Math.floor(i / 8) < 7 ? ' bb' : ''}${i % 8 % 4 === 3 && i % 8 < 7 ? ' br' : ''}">${v || ''}</button>`).join('');
      for (const b of box.querySelectorAll('button')) b.onclick = () => { const i = +b.dataset.i; if (!P.board[i]) { P.sel = i; renderPuzzle(); } };
    } else {
      box.className = 'slide'; $('pzGoal').hidden = false; // 옆에 정답 모양
      box.innerHTML = P.cur.map((v) => `<button type="button" data-v="${v}" class="${v ? '' : 'empty'}">${v || ''}</button>`).join('');
      for (const b of box.querySelectorAll('button')) b.onclick = () => slideMove(+b.dataset.v);
    }
  }
  function slideMove(v) {
    const P = curPuzzle; if (!P || P.kind !== 'slide') return;
    const nb = MPRules.slideNext(P.cur, v); if (!nb) return;
    P.cur = nb; P.moves.push(v); renderPuzzle();
    if (nb.join() === '1,2,3,4,5,6,7,8,0') submitPuzzle();
  }
  addEventListener('keydown', (e) => {
    const P = curPuzzle; if (!P || $('puzzle').hidden) return;
    if (P.kind === 'sudoku' && P.sel >= 0) {
      if (/^[1-8]$/.test(e.key)) { P.cur[P.sel] = +e.key; renderPuzzle(); e.preventDefault(); }
      else if (e.key === '0' || e.key === 'Backspace' || e.key === 'Delete') { P.cur[P.sel] = 0; renderPuzzle(); e.preventDefault(); }
      else if (e.key.startsWith('Arrow')) { const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key]; let i = P.sel; do { i += d; } while (i >= 0 && i < 64 && P.board[i]); if (i >= 0 && i < 64) { P.sel = i; renderPuzzle(); } e.preventDefault(); }
      else if (e.key === 'Enter') submitPuzzle();
    } else if (P.kind === 'slide' && e.key.startsWith('Arrow')) { // 방향키: 빈칸 쪽으로 옆 칸을 밀기
      const z = P.cur.indexOf(0), zr = Math.floor(z / 3), zc = z % 3;
      const from = { ArrowUp: [zr + 1, zc], ArrowDown: [zr - 1, zc], ArrowLeft: [zr, zc + 1], ArrowRight: [zr, zc - 1] }[e.key];
      if (from[0] >= 0 && from[0] < 3 && from[1] >= 0 && from[1] < 3) slideMove(P.cur[from[0] * 3 + from[1]]);
      e.preventDefault();
    }
  });
  function submitPuzzle() {
    const P = curPuzzle; if (!P) return;
    if (P.kind === 'sudoku' && P.cur.some((v) => !v)) { $('pzMsg').textContent = '빈칸을 모두 채워 주세요'; $('pzMsg').className = 'msg warn'; return; }
    if (ONLINE) { ws.send(JSON.stringify(P.kind === 'sudoku' ? { t: 'answer', id: P.id, grid: P.cur } : { t: 'answer', id: P.id, moves: P.moves })); return; }
    const right = P.kind === 'sudoku' ? MPRules.checkSudoku(P.board, P.cur) : MPRules.checkSlide(P.board, P.moves);
    if (!right) return puzzleResult(false, '아직 틀린 칸이 있어요');
    const r = OFF.puzzleReward(OFF_ME, P.terr, null, DAY);
    offSync();
    puzzleResult(true, r.kind === 'claim' ? '정답! 영토를 점령했어요' : r.kind === 'army' ? `정답! 병력 +${r.army}` : '정답!', true);
  }
  function puzzleResult(ok, text, done) {
    SND.play(ok ? 'ok' : 'fail');
    $('pzMsg').textContent = text; $('pzMsg').className = 'msg ' + (ok ? 'good' : 'warn');
    if (ok || done) { curPuzzle = null; clearInterval(pzTimer); setTimeout(() => { $('puzzle').hidden = true; }, ok ? 1300 : 2200); toast(text); }
  }

  $('pzSend').addEventListener('click', submitPuzzle);
  $('pzClose').addEventListener('click', () => { // 그만두기: 행동력은 이미 씀
    if (curPuzzle && !confirm('퍼즐을 그만둘까요? 쓴 행동력 1은 돌아오지 않아요.')) return;
    if (curPuzzle && ONLINE && netOn) ws.send(JSON.stringify({ t: 'answer', id: curPuzzle.id, giveUp: true }));
    $('puzzle').hidden = true; curPuzzle = null; clearInterval(pzTimer);
  });

  // ------------------------------------------------------------ 루프
  let dpr = 1, vw = 0, vh = 0;
  function resize() {
    // 도트가 깨지지 않게: 그림 1칸 = 화면 점 정수 개 (화면 배율 1.25·1.5·3 에서도)
    // 캐릭터(3배)·땅(2배) 그림이 모두 정수배가 되도록 '화면 점 : 세상 1' 비율을 정수로 맞춘다
    const DPR = window.devicePixelRatio || 1, mul = Math.max(1, Math.ceil(DPR / 2 - 1e-6));
    dpr = DPR / mul; // 3배 화면 → 1.5배로 그리고 브라우저가 딱 2배로 키움
    canvas.style.imageRendering = mul > 1 ? 'pixelated' : '';
    if (!EDIT_MODE) { const base = window.innerWidth < 720 ? 0.8 : 1; zoom = Math.max(1, Math.round(base * dpr)) / dpr; }
    vw = canvas.clientWidth; vh = canvas.clientHeight;
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
  }
  addEventListener('resize', resize);

  let last = performance.now(), hudT = 0;
  function frame(now) {
    lastDt = Math.min(0.1, Math.max(0.001, (now - (frame.prev || now)) / 1000)); frame.prev = now;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = now / 1000;

    // 플레이어 이동
    stepPlayer(dt); tickHold(); tickFishing();
    DROWN.msg = ''; if (player.scene === 'ground' && !TITLE.on && ART.w_wsh && !amDead()) { const dp = depthAtPx(player.x, player.y), deep = dp >= 4.2 && (player._sk || 0) > 0.8; DROWN.t = deep ? DROWN.t + dt : 0; // 얕은 바다는 괜찮음, 아주 깊은 곳에서만 3초 경고 뒤 기절
      if (deep) DROWN.msg = `⚠ ${Math.max(1, Math.ceil(3 - DROWN.t))}!`; else if (dp >= 3.4 && !isLand(Math.floor(player.x / TILE), Math.floor(player.y / TILE))) DROWN.msg = '🌊 깊어요';
      if (DROWN.t > 3 && performance.now() - DROWN.sent > 4000) { DROWN.sent = performance.now(); if (netOn) ws.send(JSON.stringify({ t: 'drown' })); } }
    tickBoard(); tickQuiz(); tickWelcome(); tickWar3();
    { const hbOn = ONLINE && netOn && !TITLE.on && !OP.on && $('loading').hidden; $('hotbar').hidden = true; const apOn = BE.on || (hbOn && !modalOpen() && $('talk').hidden && !FISHING.on); if ($('actPad').hidden === apOn) $('actPad').hidden = !apOn; if (apOn) { padRUpdate(); const tn = BE.on || !!tradeNearby(); if ($('padC').hidden === tn) $('padC').hidden = !tn; const kk = BE.on ? '' : keyOf(near); $('padR').classList.toggle('lit', kk === 'R'); $('padM').classList.toggle('lit', kk === 'M'); $('padM').classList.toggle('dim', !BE.on && kk !== 'M'); $('padE').classList.toggle('lit', kk === 'E'); $('padF').classList.toggle('lit', kk === 'F'); } } // 도구칸 · 패드 R/F/M/C 버튼
    { const sp = false && (document.body.classList.contains('padEdit') || (ONLINE && netOn && player.scene === 'ground' && !TITLE.on && !OP.on && !document.querySelector('.modalbox:not([hidden])'))); if ($('skillPad').hidden === sp) $('skillPad').hidden = !sp; if (sp) for (const i of [0, 1]) { const left = SKCD[i] - performance.now(); $('sk' + i).querySelector('.cd').style.setProperty('--p', left > 0 ? (left / SKCDLEN[i] * 100).toFixed(1) + '%' : '0%'); } } // 마법 2칸 버튼 + 쿨타임
    { const showStick = BE.on || IS_TOUCH && !TITLE.on && !OP.on && !document.querySelector('.modalbox:not([hidden])') && $('talk').hidden; if (stickEl.hidden === showStick) { stickEl.hidden = !showStick; if (!showStick && stick.on) { stick.on = false; stick.vx = stick.vy = 0; } } } // 고정 조이스틱
    { const show = MPRules.NUM.pvp.on && ONLINE && player.scene === 'ground' && (matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0) && !TITLE.on; if ($('atkBtn').hidden === show) { $('atkBtn').hidden = !show; $('swapBtn').hidden = !show; } if (show && swapIcon.w !== myWeapon()) { swapIcon.w = myWeapon(); swapIcon(); } } // 패드·폰: 동그라미 공격·무기 교체 버튼
    { const a = curAct(); if (a !== lastAct) { lastAct = a; if (netOn) ws.send(JSON.stringify({ t: 'act', a, fx: FISHING.x | 0, fy: FISHING.y | 0 })); } } // 도구를 주변에 알림
    if (player.scene === 'sky' && !(player.room.id === 'jail' && jailUntil > Date.now()) && !EDIT.on) {
      // 하늘 체류 시간 제한 없음 (나갔다 들어오면 어차피 초기화돼서 없앰)
    }
    for (const b of bots) updateBot(b, dt);
    netTick(dt);
    if (TITLE.on) { TITLE.x += TITLE.vx * dt0(); TITLE.y += TITLE.vy * dt0(); drawGround(t); } else if (player.scene === 'sky') drawSky(t); else if (player.scene === 'inside') drawInside(t); else if (player.scene === 'dungeon' && player.room && player.room.M) drawDungeon(t); else drawGround(t);
    if (fadeT > 0) { fadeT -= dt; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = `rgba(255,255,255,${Math.max(0, fadeT / 0.35)})`; ctx.fillRect(0, 0, vw, vh); }

    hudT -= dt;
    if (hudT <= 0) {
      hudT = 0.15;
      const sky = player.scene === 'sky';
      $('doom').hidden = true; // 일차·멸망 배너: 안 보이게 (요청)
      $('skyTimer').hidden = !(sky && player.room.id === 'jail' && jailUntil > Date.now()) || EDIT.on; // 감옥 남은 시간만
      if (sky && player.room.id === 'jail' && jailUntil > Date.now()) { const l = Math.max(0, Math.ceil((jailUntil - Date.now()) / 1000)); $('skyTimer').firstChild.textContent = '감옥 '; $('skyLeft').textContent = `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}`; $('skyTimer').classList.remove('warn'); }
      else if (sky) { $('skyTimer').firstChild.textContent = '하늘 체류 '; const l = Math.max(0, Math.ceil(player.skyLeft)); $('skyLeft').textContent = `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}`; $('skyTimer').classList.toggle('warn', l <= 60); }
      $('miniCapT').textContent = player.scene === 'sky' ? (canTp() ? 'Shift+클릭 순간이동' : '하늘 지도') : '누르면 큰 지도 (N)';
      updateWhere(); updatePrompt(); dgHud(); drawMini(); if (!$('bigmap').hidden) drawBig();
      { const hp = Math.max(0, PV.hp | 0), mp = manaNow(); $('hpFill').style.width = (hp / HPMAX * 100) + '%'; $('hpTxt').textContent = `${hp} / ${HPMAX}`; $('mpFill').style.width = (mp / MANA.max * 100) + '%'; $('mpTxt').textContent = `${Math.floor(mp)} / ${MANA.max}`; $('vitals').hidden = TITLE.on; } // 왼쪽 위 하트·마나
    }
    placeFloat();
    requestAnimationFrame(frame);
  }

  // 칸 단위 이동: 방향키를 한 번 누르면 한 칸, 누르고 있으면 계속. (좀 더 빠르게: 한 칸 0.11초)
  const STEP = 0.11;
  const step = { on: false, fx: 0, fy: 0, tx: 0, ty: 0, t: 0, dur: STEP };
  let lastDirKey = null, queuedDir = null;
  addEventListener('keydown', (e) => { if (e.target && e.target.tagName === 'INPUT') return; const k = e.key.toLowerCase(); if (DIRS[k]) { lastDirKey = k; if (!e.repeat) queuedDir = DIRS[k]; } });
  const DIRS = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };
  // 시작 화면·로딩·건국 창·퍼즐·옷장 같은 창이 열려 있으면 캐릭터가 움직이지 않음
  const BLOCK_MOVE = ['warCast', 'title', 'opening', 'loading', 'found', 'puzzle', 'closet', 'coupon', 'doomPop', 'battle', 'reinBox', 'bailBox', 'invBox', 'nbBox'];
  const moveLocked = () => BLOCK_MOVE.some((id) => { const el = $(id); return el && !el.hidden; });
  function wantDir() {
    if (moveLocked() || amDead()) { queuedDir = null; return null; }
    if (stick.on && Math.hypot(stick.vx, stick.vy) > 0.35) return Math.abs(stick.vx) > Math.abs(stick.vy) ? [Math.sign(stick.vx), 0] : [0, Math.sign(stick.vy)];
    if (queuedDir) { const d = queuedDir; queuedDir = null; return d; } // 아주 짧게 눌러도 한 칸
    if (lastDirKey && keys.has(lastDirKey)) return DIRS[lastDirKey];
    for (const k in DIRS) if (keys.has(k)) return DIRS[k];
    return null;
  }
  function stepPlayer(dt) {
    let spare = 0; // 12/10: 한 칸을 다 가고 남은 시간 → 다음 칸으로 이어서 (칸마다 멈칫하던 것 없앰 · 속도감 고르게)
    if (step.on) {
      step.t += dt;
      const k = Math.min(1, step.t / step.dur);
      player.x = step.fx + (step.tx - step.fx) * k; player.y = step.fy + (step.ty - step.fy) * k;
      if (k < 1) return;
      spare = Math.min(step.t - step.dur, step.dur * 0.9);
      step.on = false;
      if (player.scene === 'sky') { skyRebase(); checkDoor(); if (step.on) return; }
      else if (player.scene === 'inside' && player.room.grid[(player.y / TILE | 0) * player.room.w + (player.x / TILE | 0)] >= 10) { leaveShop(); return; }
    }
    const d = $('talk').hidden ? wantDir() : null; // 대화 중엔 못 움직임
    if (!d) { player.moving = false; return; }
    if (performance.now() < stunUntil) { player.moving = false; return; }
    if (hold.on) cancelHold();
    player.face = faceOf(d[0], d[1], player.face);
    if (d[0]) player.dir = d[0];
    // 지금 칸의 가운데로 맞춘 뒤 한 칸 옆으로
    const cx = Math.floor(player.x / TILE), cy = Math.floor(player.y / TILE);
    const nx = cx + d[0], ny = cy + d[1];
    const room = player.scene !== 'ground' ? player.room : null;
    if (!room && d[1] === -1 && ONLINE) { const v = VILLAGE.find((q) => q.yb === ny && nx >= q.d0 && nx <= q.d1); if (v) { if (v.kind === 'shop') enterShop(v); else enterNb(v.kind, v.k); return; } const pd = palDoorAt(nx, ny); if (pd) { enterPalace(pd); return; } } // 가게·왕궁 문으로 걸어 들어가기
    if (room ? (EDIT.on || room.inside ? roomBlocked(room, nx, ny) : skyBlocked(room, nx, ny)) : ((blocked(nx, ny) && !swimmable(nx, ny)) || heightBlocked(cx, cy, nx, ny))) { player.x = cx * TILE + 16; player.y = cy * TILE + 16; player.moving = false; return; }
    step.on = true; step.t = 0;
    step.fx = player.x; step.fy = player.y; step.tx = nx * TILE + 16; step.ty = ny * TILE + 16;
    step.dur = (keys.has('shift') && canTp() ? 0.04 : STEP) / (room ? 1 : speedAt(nx, ny)) / ((MY_JOB && MPRules.JOBS[MY_JOB].speed) || 1) / (SNEAK && ATK.down ? MPRules.JOBS.thief.sneak[MY_JS - 1] || 1 : 1) / (NATB.spd3 ? MPRules.JOBS.archer.natSpeed : 1) * (player.carry ? 1.25 : 1); // 훔친 걸 들면 느려짐 · 은신 ×0.8 · 우리 나라 명궁 +5%
    if (spare > 0) { step.t = Math.min(spare, step.dur * 0.9); const k = step.t / step.dur; player.x = step.fx + (step.tx - step.fx) * k; player.y = step.fy + (step.ty - step.fy) * k; }
    player.moving = true;
  }

  const WAKES = [];
  function drawWakes() { const nw = performance.now(); ctx.lineWidth = 2; // 퍼지면서 사라지는 물결 (도트 굵기 2px)
    for (let i = WAKES.length - 1; i >= 0; i--) { const w = WAKES[i], k = (nw - w.t0) / (w.mv ? 900 : 1600); if (k >= 1) { WAKES.splice(i, 1); continue; }
      const r = 6 + k * (w.mv ? 22 : 16), a = Math.atan2(-w.dy, -w.dx); ctx.strokeStyle = `rgba(235,250,255,${(1 - k) * 0.7})`; ctx.beginPath();
      if (w.mv) ctx.ellipse(w.x, w.y, r, r * 0.4, 0, a - 1.1, a + 1.1); else ctx.ellipse(w.x, w.y, r, r * 0.4, 0, 0, Math.PI * 2); ctx.stroke(); } }
  function drawActors(list, t) {
    list.sort((a, b) => a.y - b.y); if (player.scene === 'ground') { for (const [i] of FROZEN) if (frozenAt(i)) { const x = (i % W) * TILE, y = Math.floor(i / W) * TILE, left = (FROZEN.get(i) - Date.now()) / 1000; ctx.globalAlpha = Math.min(1, left / 1.5) * 0.85; ctx.fillStyle = '#cfefff'; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2); ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 4, y + 4, 10, 2); ctx.fillRect(x + 18, y + 20, 8, 2); ctx.strokeStyle = '#8fd0f0'; ctx.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3); ctx.globalAlpha = 1; } drawWakes(); } // 얼린 물 칸
    ctx.imageSmoothingEnabled = true;
    for (const o of list) {
      if (o.draw) o.draw(ctx, o.x, o.y);
      else {
        const down = (o.downUntil || 0) > performance.now(), inv = (o.invUntil || 0) > performance.now();
        if (down) ctx.globalAlpha = 0.35; else if (inv && Math.floor(performance.now() / 90) % 2) ctx.globalAlpha = 0.5; else if (o === player ? SNEAK : o.sneak) ctx.globalAlpha = o === player ? 0.45 : 0.18; // 은신: 나는 반투명 · 남에겐 거의 안 보임
        const hid0 = o === player ? (heldQ() || {}).id : o.held, JT0 = hid0 && MPRules.TOOL_ITEMS[hid0] && MPRules.TOOL_ITEMS[hid0].w ? MPRules.TOOL_ITEMS[hid0] : null;
        const wpn = JT0 ? JT0.w : o === player ? myWeapon() : remWeapon(o), act = o === player ? curAct() : o.act, nowT = performance.now();
        const drawHand = (G) => { const sw = o.swing ? (nowT - o.swing) / 1000 : 9; if (sw < 0.4 || (o === player && atkCharge() >= 0)) drawWeaponOn(G, o, wpn, t); }; // 12/10 사용자: 손에 늘 들고 다니기 ✋ → 칠 때만 잠깐 보임 (든 것은 R 버튼 그림)
        const hk = o.hitAt ? Math.max(0, 1 - (nowT - o.hitAt) / 200) : 0, ox = o.x, oy = o.y; if (hk > 0) { o.x += o.hitDx * 9 * hk; o.y += o.hitDy * 6 * hk; } // 맞으면 뒤로 밀림
        const atkPose = o.swing && nowT - o.swing < 260;
        const sk = sinkSmooth(o), wl = o.y - 2 - sk * 34, body = () => { // 물에 잠긴 부분은 반투명 → 깊을수록 흐려져 안 보임
        const S2 = shadeBegin(o), G = S2 ? S2.g : ctx; // 나무 그림자 속이면 임시 판에 그린 뒤 겹친 부분만 어둡게
        if ((o.face | 0) === 1 && !down && !act) drawHand(G); // 뒤돌면 도구는 몸 뒤
        if (hk > 0.55) G.filter = 'brightness(3.2)'; /* 맞은 순간 하얗게 번쩍 */
        drawSprite(G, o.x, o.y, o.look, t, o.moving && !atkPose, o.face, atkPose); G.filter = 'none'; if (act && !down) drawToolOn(G, o, act, t); /* 작업 중이면 손에 도구 */
        if ((o.face | 0) !== 1 && !down && !act) drawHand(G);
        if (S2) shadeEnd(S2); };
        if (sk > 0.02) { const a0 = ctx.globalAlpha; ctx.save(); ctx.beginPath(); ctx.rect(o.x - 80, o.y - 200, 160, 200 - (o.y - wl)); ctx.clip(); body(); ctx.restore();
          ctx.save(); ctx.beginPath(); ctx.rect(o.x - 80, wl, 160, 120); ctx.clip(); ctx.globalAlpha = a0 * Math.max(0, 0.55 * (1 - sk)); if (ctx.globalAlpha > 0.01) body(); ctx.restore(); ctx.globalAlpha = a0; } else body();
        if (sk > 0.02) { const nw = performance.now(), mv = Math.hypot(o.x - (o._wx ?? o.x), o.y - (o._wy ?? o.y)) > 0.3; // 물결파: 움직이면 뒤로 퍼지는 물결, 서 있으면 가끔 잔잔한 물결
          if (nw - (o._wk || 0) > (mv ? 130 : 1300)) { o._wk = nw; WAKES.push({ x: o.x, y: wl, t0: nw, dx: o.x - (o._wx ?? o.x), dy: o.y - (o._wy ?? o.y), mv }); if (WAKES.length > 120) WAKES.shift(); } }
        o._wx = o.x; o._wy = o.y;
        o.x = ox; o.y = oy; ctx.globalAlpha = 1;
      }
    }
    for (const o of list) {
      if (o.draw || (o !== player && o.sneak)) continue; // 은신한 도적: 이름·체력 줄도 안 보임
      { const hp = o === player ? PV.hp : o.hp, dl = (o.downUntil || 0) - performance.now(); if ((player.scene === 'ground' || player.scene === 'dungeon') && hp != null && hp < HPMAX && dl <= 0) drawHpBar2(ctx, o.x, o.y - 76, hp);
        if (dl > 0) { const txt = `💫 기절 · 부활 중 ${Math.ceil(dl / 1000)}`; ctx.font = `700 13px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const w = ctx.measureText(txt).width + 14; ctx.fillStyle = 'rgba(43,35,64,0.85)'; ctx.fillRect(o.x - w / 2, o.y - 92, w, 20); ctx.fillStyle = '#ffd84d'; ctx.fillText(txt, o.x, o.y - 82);
          const k = 1 - dl / (MPRules.NUM.pvp.respawnSec * 1000); ctx.fillStyle = '#5a1a2a'; ctx.fillRect(o.x - w / 2, o.y - 72, w, 4); ctx.fillStyle = '#9fd3ff'; ctx.fillRect(o.x - w / 2, o.y - 72, w * Math.max(0, Math.min(1, k)), 4); } }
      if (o === player && DROWN.msg) { const deep = DROWN.msg[0] === '⚠'; ctx.font = `800 14px ${PFONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const w = ctx.measureText(DROWN.msg).width + 18, yy = o.y - 84 + (deep ? Math.sin(performance.now() / 80) * 1.5 : 0); ctx.fillStyle = deep ? 'rgba(170,20,40,0.92)' : 'rgba(20,60,110,0.85)'; ctx.fillRect(o.x - w / 2, yy - 12, w, 24); ctx.fillStyle = '#fff'; ctx.fillText(DROWN.msg, o.x, yy + 1); } // 익사 경고
      nameTag(ctx, o.x, o.y - 56, (ONLINE && (o === player || o.lv) ? `Lv${o === player ? myLv() : o.lv} ` : '') + (SIDE_ICON[o === player ? MY_SIDE : o.side] || '') + jobIcon(o === player ? MY_JOB : o.job) + (o === player ? tagTitle(MY_JS, MY_TITLE, MY_JOB) : tagTitle(o.js, o.title, o.job)) + (o === player ? player.name : o.name) + ((o === player ? player.teacher : o.teacher) ? ' 선생님' : '') + (o.badge ? ' ' + o.badge : ''), o === player ? player.tag : o.tag); // 이름 옆 악명 (💀 / 체포왕 👮)
      if (o.carry) { // 훔친 가방: 머리 옆에 큰 자루
        const b = Math.sin(performance.now() / 150) * 2, bx = o.x + 24, by = o.y - 40 + b;
        ctx.fillStyle = '#2b2340'; ctx.fillRect(bx - 12, by - 14, 24, 22); ctx.fillStyle = '#9a6a35'; ctx.fillRect(bx - 10, by - 12, 20, 18); ctx.fillStyle = '#c98c4a'; ctx.fillRect(bx - 10, by - 12, 20, 5);
        ctx.fillStyle = '#2b2340'; ctx.fillRect(bx - 6, by - 18, 12, 6); pix(ctx, 'coinA', bx, by + 4, 0, 14);
      }
      if (o.emote) bubble(ctx, o.x, o.y - 80, o.emote);
    }
  }

  // 구름 그림자: 섬 위로만 천천히 흘러감 (낮에만, 밤엔 사라짐) · 그림 하나 만들어 두고 늘려 그림
  const CSH = { cv: null, list: [[0, 0, 1.2], [620, 380, 0.9], [1050, 140, 1.4], [300, 820, 1.05], [900, 700, 0.8]] }, CSH_P = [1400, 1100];
  function cloudShadows(vis, t, camX, camY, sw, sh) {
    const a = 0.13 * (1 - darkAmt()); if (a < 0.02 || !vis.length) return;
    if (!CSH.cv) { const c = CSH.cv = document.createElement('canvas'); c.width = 256; c.height = 160; const q = c.getContext('2d'); // 뭉게구름 모양 (동그라미 몇 개 겹침)
      for (const [x, y, r] of [[128, 84, 66], [70, 92, 46], [186, 90, 50], [104, 58, 42], [158, 62, 40]]) { const gr = q.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(20,40,70,0.55)'); gr.addColorStop(0.6, 'rgba(20,40,70,0.35)'); gr.addColorStop(1, 'rgba(20,40,70,0)'); q.fillStyle = gr; q.fillRect(0, 0, 256, 160); } }
    ctx.save(); ctx.beginPath();
    for (const Q of vis) { const [ox, oy] = SKY.off[Q.id], X = ox * TILE, Y = oy * TILE; if (Q.shape) Q.shape.outline.forEach(([x, y], i) => (i ? ctx.lineTo(X + x, Y + y) : ctx.moveTo(X + x, Y + y))); else ctx.rect(X + 18, Y + 18, Q.w * TILE - 36, Q.h * TILE - 36); ctx.closePath(); }
    ctx.clip(); ctx.globalAlpha = a;
    const [PX, PY] = CSH_P;
    for (const [x0, y0, sc] of CSH.list) { const W = 256 * 2.2 * sc, H = 160 * 2.2 * sc, bx = x0 + t * 9, by = y0 + t * 3;
      for (let kx = Math.floor((camX - W - bx) / PX) + 1; bx + kx * PX < camX + sw; kx++) for (let ky = Math.floor((camY - H - by) / PY) + 1; by + ky * PY < camY + sh; ky++) ctx.drawImage(CSH.cv, bx + kx * PX, by + ky * PY, W, H); }
    ctx.restore();
  }
  function drawSky(t) {
    const R = player.room;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSkyBackground(t);
    const sw = vw / zoom, sh = vh / zoom;
    if (EDIT.on) { // 맵 고치기: 방 하나만 (방 좌표 그대로)
      const RW = R.w * TILE, RH = R.h * TILE;
      const camX = RW + 160 <= sw ? RW / 2 - sw / 2 : Math.max(-80, Math.min(RW + 80 - sw, player.x - sw / 2));
      const camY = RH + 260 <= sh ? RH / 2 - sh / 2 - 40 : Math.max(-200, Math.min(RH + 80 - sh, player.y - 40 - sh / 2));
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -camX * dpr * zoom, -camY * dpr * zoom); skyCam.x = camX; skyCam.y = camY;
      ctx.drawImage(R.canvas, -SKY_M, -SKY_M); editOverlay(R); propGhost(); if (EDIT.lastScene !== R.id) { EDIT.lastScene = R.id; editUI(); }
      const list = R.sprites.slice(); for (const b of others('sky', R)) list.push(b); list.push(player); drawActors(list, t); moodGrade(); nightTint(0.5); return;
    }
    const [pox, poy] = SKY.off[R.id], camX = player.x + pox * TILE - sw / 2, camY = player.y + poy * TILE - 40 - sh / 2; // 하늘섬 전체 좌표 카메라
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -camX * dpr * zoom, -camY * dpr * zoom);
    skyCam.x = camX - pox * TILE; skyCam.y = camY - poy * TILE;
    const vis = Object.values(ROOMS).filter((Q) => { const [ox, oy] = SKY.off[Q.id]; return ox * TILE - SKY_M < camX + sw && (ox + Q.w) * TILE + SKY_M > camX && oy * TILE - SKY_M < camY + sh && (oy + Q.h) * TILE + SKY_M > camY; });
    { const pv = ctx.imageSmoothingEnabled; ctx.imageSmoothingEnabled = false; for (const I of SKY.islets) { const im = ART['i_' + I.kind]; if (!im) continue; const bob = Math.round(Math.sin(t * 0.8 + I.ph) * 3); ctx.drawImage(im, Math.round(I.x - im.width), Math.round(I.y - im.height + bob), im.width * 2, im.height * 2); } ctx.imageSmoothingEnabled = pv; } // 작은 떠 있는 섬
    for (const Q of vis) { const [ox, oy] = SKY.off[Q.id]; ctx.drawImage(Q.canvas, ox * TILE - SKY_M, oy * TILE - SKY_M); }
    if (SKY.bcv) ctx.drawImage(SKY.bcv, SKY.bx0, SKY.by0); // 구름다리
    cloudShadows(vis, t, camX, camY, sw, sh);
    const rem = others('sky', R);
    for (const Q of vis) { const [ox, oy] = SKY.off[Q.id]; ctx.save(); ctx.translate(ox * TILE, oy * TILE);
      const list = Q.sprites.slice(); for (const b of rem) if ((ONLINE ? (b.room || R.id) : b.room && b.room.id) === Q.id || (!ONLINE && b.room === Q)) list.push(b); if (Q === R) list.push(player);
      drawActors(list, t); ctx.restore(); }
    moodGrade(); nightTint(0.5);
  }
  // ---------------------------------------------------------- 빛 시스템: 밤엔 많이 어둡고, 불·등불·마법 둘레만 밝음
  const LIGHTS = [], MLIGHT = []; // 이번 프레임 빛(화면 좌표) · 움직이는/잠깐 빛(월드 좌표)
  const LCV = document.createElement('canvas'), LG = LCV.getContext('2d');
  function addLight(g, x, y, kind, o) { // 월드 좌표 빛 → 지금 변환으로 화면 좌표에 저장
    if (g !== ctx) return; const L = Object.assign({}, MPRules.LIGHT_OF[kind] || {}, o || {}); if (!L.r) return;
    const m = ctx.getTransform(), sc = Math.hypot(m.a, m.b) / dpr, fl = L.flick ? 1 + (Math.sin(performance.now() / 90 + x * 0.7) * 0.6 + Math.sin(performance.now() / 47 + y) * 0.4) * L.flick : 1;
    LIGHTS.push({ x: (m.a * x + m.c * y + m.e) / dpr, y: (m.b * x + m.d * y + m.f) / dpr, r: L.r * sc * fl, a: L.a == null ? 1 : L.a, c: L.c, bloom: !!L.bloom });
  }
  const elHex = (el) => { const E = MPRules.MAGIC_EL.find((e) => e.id === el); return E ? E.hex : '#c8a2ff'; };
  function lightFlash(x, y, kind, c, life) { MLIGHT.push({ x, y, vx: 0, vy: 0, t0: performance.now(), life, kind, c }); }
  function darkAmt() { // 0 낮 ~ 1 한밤 (하늘 시간 기준)
    const h = skyHour(); const ss = (v) => v * v * (3 - 2 * v);
    if (h >= 21 || h < 4.5) return 1; if (h >= 17) return ss((h - 17) / 4); if (h < 7) return ss(1 - (h - 4.5) / 2.5); return 0; }
  // 분위기 (좀비고처럼 차분하게): 화면 전체 채도 ↓ · 살짝 어둡고 보랏빛 · 가장자리 어둡게. MOOD 0 끔 ~ 3 진하게 (관리자가 정함)
  let MOOD = 2; const MOOD_SET = [null, { sat: 0.2, mul: '#e6e2ec', vig: 0.28 }, { sat: 0.34, mul: '#d2cddd', vig: 0.42 }, { sat: 0.48, mul: '#bdb6cc', vig: 0.56 }];
  function moodGrade() {
    const M = MOOD_SET[MOOD]; if (!M) return;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'saturation'; ctx.globalAlpha = M.sat; ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, vw, vh); // 채도 낮추기
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = M.mul; ctx.fillRect(0, 0, vw, vh); // 어둡게 + 보랏빛
    ctx.globalCompositeOperation = 'source-over';
    const gr = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.32, vw / 2, vh / 2, Math.hypot(vw, vh) * 0.62);
    gr.addColorStop(0, 'rgba(14,10,26,0)'); gr.addColorStop(1, `rgba(14,10,26,${M.vig})`); ctx.fillStyle = gr; ctx.fillRect(0, 0, vw, vh); // 가장자리 어둡게
    ctx.restore();
  }
  function nightTint(k = 1, force = null, deep = 0.6) {
    const now = performance.now();
    for (let i = MLIGHT.length - 1; i >= 0; i--) { const L = MLIGHT[i], age = (now - L.t0) / 1000; if (age > L.life) { MLIGHT.splice(i, 1); continue; }
      const f = L.move ? (age < L.life - 0.25 ? 1 : (L.life - age) / 0.25) : Math.min(1, age * 8) * (1 - age / L.life) ** 0.7;
      addLight(ctx, L.x + L.vx * Math.min(age, L.stop || 9), L.y + L.vy * Math.min(age, L.stop || 9), L.kind, { c: L.c, a: (MPRules.LIGHT_OF[L.kind].a || 1) * f, bloom: L.kind === 'rootFlash' }); }
    for (const L of GFX.lights()) addLight(ctx, L.x, L.y, 'spell', { r: L.r, c: L.c, a: L.a });
    if (player && !TITLE.on) { const px = player.x, py = player.y - 24;
      addLight(ctx, px, py, 'self');
      if (BUFF.light > now) addLight(ctx, px, py, 'lightBuff');
      else if (MY_BAG && MY_BAG.f_torch > 0) addLight(ctx, px, py, 'torchBag'); }
    const h = skyHour(), d = force != null ? force : darkAmt() * k;
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (h >= 6 && h < 9.5) { ctx.fillStyle = `rgba(255,190,110,${0.08 * Math.sin((h - 6) / 3.5 * Math.PI)})`; ctx.fillRect(0, 0, vw, vh); } // 아침: 살짝 따뜻하게
    if (d > 0.01) {
      ctx.globalAlpha = Math.min(1, d); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = '#9aa2d8'; ctx.fillRect(0, 0, vw, vh); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; // 푸른 밤빛
      const S = 0.5, W = Math.ceil(vw * S), H = Math.ceil(vh * S); if (LCV.width !== W || LCV.height !== H) { LCV.width = W; LCV.height = H; }
      LG.globalCompositeOperation = 'source-over'; LG.clearRect(0, 0, W, H); LG.fillStyle = `rgba(8,10,34,${deep * d})`; LG.fillRect(0, 0, W, H);
      LG.globalCompositeOperation = 'destination-out';
      for (const L of LIGHTS) { const x = L.x * S, y = L.y * S, r = L.r * S; if (x < -r || y < -r || x > W + r || y > H + r) continue;
        const gr = LG.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(0,0,0,${L.a})`); gr.addColorStop(0.5, `rgba(0,0,0,${L.a * 0.88})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); LG.fillStyle = gr; LG.fillRect(x - r, y - r, r * 2, r * 2); }
      ctx.imageSmoothingEnabled = true; ctx.drawImage(LCV, 0, 0, vw, vh);
      ctx.globalCompositeOperation = 'lighter'; // 불빛 색이 바닥에 번짐
      for (const L of LIGHTS) { if (!L.c) continue; const r = L.r * 0.8; if (L.x < -r || L.y < -r || L.x > vw + r || L.y > vh + r) continue;
        const gr = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, r), c = L.c, rr = parseInt(c.slice(1, 3), 16), gg = parseInt(c.slice(3, 5), 16), bb = parseInt(c.slice(5, 7), 16);
        gr.addColorStop(0, `rgba(${rr},${gg},${bb},${0.3 * d * L.a})`); gr.addColorStop(1, `rgba(${rr},${gg},${bb},0)`); ctx.fillStyle = gr; ctx.fillRect(L.x - r, L.y - r, r * 2, r * 2); }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalCompositeOperation = 'lighter'; // 깨달음 마법: 낮에도 환하게 번쩍
    for (const L of LIGHTS) { if (!L.bloom) continue; const gr = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r);
      gr.addColorStop(0, `rgba(235,215,255,${0.55 * L.a})`); gr.addColorStop(0.4, `rgba(200,170,255,${0.3 * L.a})`); gr.addColorStop(1, 'rgba(180,140,255,0)'); ctx.fillStyle = gr; ctx.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2); }
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore(); if (testMode) window._lights = LIGHTS.map((L) => [Math.round(L.x), Math.round(L.y), Math.round(L.r), L.a]); LIGHTS.length = 0;
  }
  // ---------------------------------------------------------- 코드로 그리는 도트 불꽃 (pixelfx 느낌)
  const fh = (a, b, c) => { let n = (a * 374761393 + b * 668265263 + c * 1013904223) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const FIRE_COL = ['#a8323a', '#d8402a', '#ff8a24', '#ffd23f', '#fff4c4'];
  function pxFire(g, x, y, W, H, p, t, seed) { // (x,y) = 불 밑동 가운데, W = 반폭(칸), H = 높이(칸), p = 한 칸 크기
    const fr = Math.floor(t * 12), sd = (seed | 0) & 1023;
    const rows = [[], [], [], [], []];
    for (let r = 0; r < H; r++) { const u = r / H, sway = Math.sin(t * 5 + sd + r * 0.45) * u * 1.5 + Math.sin(t * 8.7 + sd * 2) * u * 0.7, w = W * Math.pow(1 - u, 0.75) + 0.4;
      for (let c = -Math.ceil(w) - 1; c <= Math.ceil(w) + 1; c++) { const dx = (c - sway) / w;
        const heat = 1.05 - u * 1.08 - dx * dx * 0.8 + (fh(c, r + fr, sd) - 0.5) * 0.38 - (r > H * 0.55 && fh(c * 3, r, fr) < 0.25 ? 0.3 : 0);
        if (heat < 0.1) continue; rows[heat > 0.8 ? 4 : heat > 0.6 ? 3 : heat > 0.4 ? 2 : heat > 0.22 ? 1 : 0].push(c, r); } }
    for (let k = 0; k < 5; k++) { const L = rows[k]; if (!L.length) continue; g.fillStyle = FIRE_COL[k]; for (let i = 0; i < L.length; i += 2) g.fillRect(Math.round(x + L[i] * p - p / 2), Math.round(y - (L[i + 1] + 1) * p), p, p); }
    for (let k = 0; k < 4; k++) { const ph = (t * 0.8 + k * 0.27 + sd * 0.013) % 1; // 불티
      g.globalAlpha = 1 - ph; g.fillStyle = ph < 0.45 ? '#ffd23f' : '#ff7a2a'; g.fillRect(Math.round(x + Math.sin(k * 7.1 + t * 2.6 + sd) * W * p * (0.6 + ph)), Math.round(y - H * p * (0.55 + ph * 1.1)), Math.max(1, p * 0.67), Math.max(1, p * 0.67)); }
    g.globalAlpha = 1;
  }
  function pxSmoke(g, x, y, p, t, seed) { for (let k = 0; k < 5; k++) { const ph = (t * 0.35 + k * 0.2 + seed * 0.01) % 1; g.globalAlpha = 0.45 * (1 - ph); g.fillStyle = k % 2 ? '#8a8796' : '#a9a6b4'; const s = p * (1 + ph * 1.5); g.fillRect(Math.round(x + Math.sin(ph * 5 + k + seed) * p * 3 - s / 2), Math.round(y - ph * p * 22), s, s); } g.globalAlpha = 1; }
  function drawCampfire(g, x, y, lit, seed) {
    const t = performance.now() / 1000, p = 3;
    g.fillStyle = 'rgba(0,0,0,0.22)'; ell(g, x, y + 2, 22, 6);
    for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2, sx = Math.round(x + Math.cos(a) * 17), sy = Math.round(y - 2 + Math.sin(a) * 6); g.fillStyle = '#4a4658'; g.fillRect(sx - 4, sy - 3, 8, 6); g.fillStyle = sy < y - 2 ? '#8f8aa0' : '#a9a4b8'; g.fillRect(sx - 3, sy - 3, 6, 4); }
    const logs = lit ? ['#5a3416', '#8a5a2b', '#b07a44'] : ['#2a211f', '#3d302a', '#54443a'];
    for (const s of [-1, 1]) for (let i = -5; i <= 5; i++) { const lx = x + i * p, ly = y - 4 - Math.round(i * s * 0.55) * p; g.fillStyle = logs[0]; g.fillRect(lx - 1, ly - 1, p + 2, p + 3); g.fillStyle = logs[1]; g.fillRect(lx, ly, p, p + 1); if (i % 3 === 0) { g.fillStyle = logs[2]; g.fillRect(lx, ly, p, 1); } }
    if (lit) { g.fillStyle = '#ff7a2a'; for (let i = -3; i <= 3; i++) if (fh(i, Math.floor(t * 6), seed) > 0.4) g.fillRect(x + i * p, y - 5, p, 2); // 숯불
      pxFire(g, x, y - 6, 4.2, 13, p, t, seed); addLight(g, x, y - 18, 'd_campfire'); }
    else { g.fillStyle = '#ff5a2a'; if (Math.sin(t * 2 + seed) > 0.6) g.fillRect(x - 1, y - 6, 2, 2); pxSmoke(g, x, y - 8, p, t, seed); }
  }
  function drawTorch(g, x, y, seed) { // 나무 막대가 위로 이어져 끝이 타는 횃불 (끝은 굵어지고 그을림)
    const t = performance.now() / 1000;
    g.fillStyle = 'rgba(0,0,0,0.2)'; ell(g, x, y, 8, 3);
    g.fillStyle = '#2b2340'; g.fillRect(x - 3, y - 36, 6, 36); g.fillRect(x - 4, y - 42, 8, 10);
    g.fillStyle = '#8a5a2b'; g.fillRect(x - 2, y - 34, 4, 34); g.fillStyle = '#b07a44'; g.fillRect(x - 2, y - 34, 1, 34);
    g.fillStyle = '#6b4220'; g.fillRect(x - 3, y - 41, 6, 8); g.fillStyle = '#8a5a2b'; g.fillRect(x - 3, y - 41, 2, 8); // 굵어진 머리
    g.fillStyle = '#3a2418'; g.fillRect(x - 3, y - 41, 6, 2); g.fillStyle = '#ff7a2a'; g.fillRect(x - 2, y - 41, 4, 1); // 그을린 끝 + 불씨
    pxFire(g, x, y - 40, 2.2, 8, 3, t, seed); addLight(g, x, y - 48, 'd_torch');
  }


  function drawGround(t) {

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#1f62c0'; ctx.fillRect(0, 0, vw, vh); // 맵 밖도 바다
    if (shakeT > 0) shakeT = Math.max(0, shakeT - lastDt); const shk = shakeT > 0 ? 4 * shakeT / 0.3 : 0; // 맞으면 화면 흔들림
    GFX.update(Math.min(0.05, lastDt || 0.016)); const gsk = GFX.shake();
    const camX = (TITLE.on ? TITLE.x : player.x) - vw / 2 / zoom + (Math.random() - 0.5) * shk + gsk.x, camY = (TITLE.on ? TITLE.y : player.y) - 40 - vh / 2 / zoom + (Math.random() - 0.5) * shk + gsk.y;
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -camX * dpr * zoom, -camY * dpr * zoom);
    ctx.imageSmoothingEnabled = false;
    groundCam.x = camX; groundCam.y = camY;

    chunkBudget = 3;
    const ci0 = Math.floor(camX / CPX), cj0 = Math.floor(camY / CPX);
    const ci1 = Math.floor((camX + vw / zoom) / CPX), cj1 = Math.floor((camY + vh / zoom) / CPX);
    const order = [];
    for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) order.push([i, j, Math.hypot(i * CPX + CPX / 2 - player.x, j * CPX + CPX / 2 - player.y)]);
    order.sort((a, b) => a[2] - b[2]);
    const drawn = [];
    for (const [i, j] of order) {
      const c = getChunk(i, j); drawn.push([i, j, c]);
      if (c) ctx.drawImage(c, i * CPX, j * CPX);
      else { ctx.fillStyle = '#9fd88a'; ctx.fillRect(i * CPX, j * CPX, CPX, CPX); }
    }
    drawWaves(t, drawn);

    if (ART.w_wsh) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; const sx0 = Math.floor(camX / TILE), sx1 = Math.ceil((camX + vw / zoom) / TILE), sy0 = Math.floor(camY / TILE), sy1 = Math.ceil((camY + vh / zoom) / TILE), tt = t; // 물 위 반짝임 (흰 점이 잠깐씩 깜빡)
      for (let y = sy0; y <= sy1; y++) for (let x = sx0; x <= sx1; x++) { const h = hash(x, y, 91); if (h > 0.18 || isLand(x, y) || waterDepth(x, y) < 1) continue; const ph = (tt * 0.35 + hash(x, y, 92) * 7) % 1; if (ph > 0.22) continue;
        const ox = (hash(x, y, 93) * 15 | 0) * 2, oy = (hash(x, y, 94) * 15 | 0) * 2; ctx.fillRect(x * TILE + ox, y * TILE + oy, 2, 2); if (ph > 0.06 && ph < 0.16) { ctx.fillRect(x * TILE + ox - 2, y * TILE + oy, 6, 2); } } }
    if (MY_JOB === 'fisher' && DAY) { const sx0 = Math.floor(camX / TILE), sx1 = Math.ceil((camX + vw / zoom) / TILE), sy0 = Math.floor(camY / TILE), sy1 = Math.ceil((camY + vh / zoom) / TILE); ctx.lineWidth = 2; // 낚시꾼: 오늘 잘 낚이는 곳 (물고기 떼 물결·거품) · 다른 사람 눈엔 안 보임
      for (let by = sy0 >> 1; by <= sy1 >> 1; by++) for (let bx = sx0 >> 1; bx <= sx1 >> 1; bx++) { if (!MPRules.fishHotBlock(bx, by, DAY)) continue;
        for (let q = 0; q < 4; q++) { const x = bx * 2 + (q & 1), y = by * 2 + (q >> 1); if (isLand(x, y)) continue; const cx = x * TILE + 16, cy = y * TILE + 16, ph = (t * 0.6 + hash(x, y, 95)) % 1;
          ctx.strokeStyle = `rgba(255,236,150,${(0.6 * (1 - ph)).toFixed(2)})`; ctx.beginPath(); ctx.ellipse(cx, cy, 4 + ph * 12, 2 + ph * 6, 0, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,0.9)'; for (let b = 0; b < 2; b++) { const p2 = (t * 0.9 + b * 0.5 + hash(x, y, 96)) % 1; ctx.fillRect(Math.round(cx - 6 + b * 9 + Math.sin(t * 3 + b) * 2), Math.round(cy + 6 - p2 * 14), 2, 2); } } } }
    // 깊이 정렬: 큰 물체 + 캐릭터
    const x0 = camX - 300, x1 = camX + vw / zoom + 300, y0 = camY - 100, y1 = camY + vh / zoom + 350;
    if (PALACES.size) drawPalaceFloors(camX, camX + vw / zoom, camY, camY + vh / zoom); // 왕궁 안뜰 바닥 (사람 밑)
    const list = [];
    for (const s of sprites) if (s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1) list.push(s);
    if (PALACES.size) pushPalaceParts(list, camX, camX + vw / zoom, camY, camY + vh / zoom + 200, t);
    if (TOWNB.length) pushTownParts(list, camX, camX + vw / zoom, camY, camY + vh / zoom + 120, t); // 중립 마을 건물 (선생님 그림)
    const tx0 = Math.floor(x0 / TILE), tx1 = Math.ceil(x1 / TILE), ty0 = Math.floor(y0 / TILE), ty1 = Math.ceil(y1 / TILE);
    { const nowF = performance.now(); for (let q = FALLING.length - 1; q >= 0; q--) { const f = FALLING[q]; if (nowF - f.t0 > 1700) { FALLING.splice(q, 1); continue; } if (player.scene === 'ground' && f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1) list.push({ x: f.x, y: f.y, draw: (g, X, Y) => drawFallingTree(g, f, X, Y, performance.now()) }); } } // 쓰러지는 나무
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const k = treeAt(tx, ty);
      if (k) list.push({ x: tx * TILE + 16, y: ty * TILE + 30, draw: (g, X, Y) => drawWorldTree(g, k, tx, ty, X, Y, t) });
      else if (false && USER.animals.length && tileAt(tx, ty) === T.GRASS && !noTree[ty * W + tx]) { // 들판 동물: 뺌 (12/8 요청)
        const ha = hash(tx, ty, 21);
        if (ha < 0.0025) { const a = USER.animals[(ha * 1e6 | 0) % 6], hx = tx * TILE + 16, hy = ty * TILE + 28, sd = tx * 7 + ty * 13, okAt = (x, y) => !blocked(Math.floor(x / TILE), Math.floor(y / TILE)), pos = animalPos(a, hx, hy, sd, okAt); list.push({ x: pos[0], y: pos[1], draw: (g) => drawAnimal(g, a, hx, hy, sd, okAt) }); }
      }
    }
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const i = ty * W + tx, e = TILES[i];
      if (e && e.k === 'sapling' && e.tree) list.push({ x: tx * TILE + 16, y: ty * TILE + 30, draw: (g, X, Y) => drawSapling(g, e.tree, tx, ty, X, Y, t) });
      if (e && e.k === 'farm' && e.crop) list.push({ x: tx * TILE + 16, y: ty * TILE + 30, draw: (g, X, Y) => { const tt = performance.now() / 1000; if (e.crop.g) { g.fillStyle = `rgba(255,214,80,${0.3 + Math.sin(tt * 2.5) * 0.1})`; g.fillRect(X - 12, Y - 7, 24, 5); g.fillRect(X - 8, Y - 9, 16, 9); } drawCrop(g, X, Y, e.crop.c, cropStage(e.crop), tt); if (e.crop.g || e.crop.k) cropMark(g, X, Y, e.crop, tt); } });
      if (e && (e.k === 'wall' || e.k === 'deco')) list.push({ x: tx * TILE + 16, y: ty * TILE + 30, draw: (g, X, Y) => { drawBuild(g, X, Y, e); drawHpBar(g, X, Y, e, i); } });
      if (MY_TRAPS.has(i)) list.push({ x: tx * TILE + 16, y: ty * TILE + 4, draw: (g, X, Y) => drawTrap(g, X, Y + 24) });
      const pr = GPROPS.get(i); if (pr) list.push({ x: tx * TILE + 16, y: ty * TILE + 30, draw: (g, X, Y) => drawProp(g, pr.r, X, Y) });
    }
    for (const n of nodes) if (!gone[n.id] && n.x > x0 && n.x < x1 && n.y > y0 && n.y < y1 && !(build.moving && build.moving.kind === 'mine' && build.moving.terr === n.id)) list.push({ x: n.x, y: n.y, draw: (g, X, Y) => drawOre(g, X, Y, mined.has(n.id)) });
    for (const [i, nid] of STORE_AT) { if (build.moving && build.moving.kind === 'store' && nid === MY_NID) continue; const X = (i % W) * TILE + 16, Y = Math.floor(i / W) * TILE + 30; if (X > x0 && X < x1 && Y > y0 && Y < y1) list.push({ x: X, y: Y, draw: (g, a, b) => drawStore(g, a, b, nid) }); }
    { // 무너진 땅 위로 피어오르는 보라 기운
      const now2 = performance.now() / 1000;
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { const q = terrAt(tx, ty); if (!(q > 0 && gone[q])) continue; const hh = hash(tx, ty, 77); if (hh > 0.14) continue; const k = (now2 * (0.3 + hh * 2) + hh * 9) % 1; ctx.globalAlpha = 0.8 * (1 - k); ctx.fillStyle = hh < 0.05 ? '#ff9cff' : '#b45cf0'; ctx.fillRect(tx * TILE + 8 + Math.sin(now2 * 2 + hh * 20) * 6, ty * TILE + 28 - k * 46, 4, 4); }
      ctx.globalAlpha = 1;
    }
    // 전선: 공격받는 영토 국경 중 A·B·C 세 곳을 빨갛게 + 깃발
    for (const b of BATTLES) if (b.f) b.f.forEach(([fx, fy], k) => {
      if (fx * TILE < x0 - 200 || fx * TILE > x1 + 200 || fy * TILE < y0 - 200 || fy * TILE > y1 + 200) return;
      const pulse = 0.6 + Math.sin(performance.now() / 250) * 0.25;
      for (let y = fy - 4; y <= fy + 4; y++) for (let x = fx - 4; x <= fx + 4; x++) {
        if (terrAt(x, y) !== b.target) continue;
        const sides = [[0, -1], [0, 1], [-1, 0], [1, 0]].filter(([dx, dy]) => { const q = terrAt(x + dx, y + dy); return q > 0 && q !== b.target && ownerOf(q) === b.att; });
        if (!sides.length) continue;
        ctx.fillStyle = `rgba(255,30,60,${pulse * 0.35})`; ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        ctx.fillStyle = `rgba(230,20,50,${pulse})`;
        for (const [dx, dy] of sides) ctx.fillRect(x * TILE + (dx > 0 ? TILE - 8 : 0), y * TILE + (dy > 0 ? TILE - 8 : 0), dx ? 8 : TILE, dy ? 8 : TILE);
      }
      list.push({ x: fx * TILE + 16, y: fy * TILE + 30, draw: (g, X, Y) => {
        g.fillStyle = '#5a4630'; g.fillRect(X - 2, Y - 64, 4, 64);
        g.fillStyle = '#e8203e'; g.beginPath(); g.moveTo(X + 2, Y - 64); g.lineTo(X + 34, Y - 54); g.lineTo(X + 2, Y - 44); g.fill();
        g.font = `700 14px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('⚔', X + 13, Y - 54);
        if (b.att === MY_NID) sign(g, X, Y - 84, `전선 진지 · 충원 E (${b.F || 3}전선)`); else if (b.def === MY_NID) sign(g, X, Y - 84, `적 전선 진지 (${b.F || 3}전선)`);
      } });
    });
    for (const t of terrs) { if (!t || gone[t.id] || !(t.capitalCandidate || ownerOf(t.id))) continue; const q = portalOf(t); if (!q || q[0] < tx0 || q[0] > tx1 || q[1] < ty0 || q[1] > ty1) continue; if (build.moving && build.moving.kind === 'portal' && t === home) continue; list.push({ x: q[0] * TILE + 16, y: q[1] * TILE + 20, draw: (g, X, Y) => drawPortal(g, X, Y, t === home && !!MY_NID) }); } // 하늘 포털 (나라 수도 · 주인 없는 수도 후보)
    if (build.on && player.scene === 'ground') { // 설치 모드: 앞 칸 표시
      for (const [fx, fy] of build.moving ? [facingTile()] : shapeTiles()) { const ok = ownerOf(terrAt(fx, fy)) === MY_NID && !blocked(fx, fy) && !palResAt(fx, fy); ctx.fillStyle = ok ? 'rgba(255,211,77,0.35)' : 'rgba(255,60,80,0.3)'; ctx.fillRect(fx * TILE, fy * TILE, TILE, TILE); ctx.strokeStyle = ok ? '#ffd34d' : '#ff3c50'; ctx.lineWidth = 2; ctx.strokeRect(fx * TILE + 1, fy * TILE + 1, TILE - 2, TILE - 2); }
    }
    for (const b of others('ground', null)) if (b.x > x0 && b.x < x1 && b.y > y0 && b.y < y1) list.push(b);
    drawMobs(list, x0, x1, y0, y1); // 몬스터
    for (const f of FRAGS) if (!MY_FRAGS.has(f.i) && f.x > x0 && f.x < x1 && f.y > y0 && f.y < y1) list.push({ x: f.x, y: f.y, draw: (g, X, Y) => drawFrag(g, X, Y, t, f.i) });
    list.push(player);
    drawLoots(ctx, t); if (player.scene === 'ground' && ROCK_AT.size) drawRocks(ctx);
    buildShadeMask(tx0, tx1, ty0, ty1);
    drawMarks(); // 마법 자국 (캐릭터 아래)
    if (POTFX.length) drawPotFx(); // 던진 물약 (캐릭터 아래)
    GFX.drawGround(ctx); // 마법: 땅에 붙는 것 (그림자·마법진·장판)
    drawActors(list, t);
    SHADE.on = false;
    { const c = atkCharge(); if (c >= 0.25 && !ATK.chFx && PFXW) { ATK.chFx = wfx('spell-charge', player.x, player.y, {}, { follow: player }); SND.play('charge'); ATK.full = false; } if (c >= 1 && !ATK.full) { ATK.full = true; SND.play('chargeFull'); } if (c >= 0) { ctx.strokeStyle = c >= 1 ? '#fff2a8' : 'rgba(159,211,255,0.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(player.x, player.y - 24, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c); ctx.stroke(); if (c >= 1) { ctx.font = `700 12px ${PFONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#fff2a8'; ctx.fillText('차징!', player.x, player.y - 100); } } }
    drawWfx(Math.min(0.05, lastDt || 0.016), groundCam.x, groundCam.y);
    GFX.drawTop(ctx); // 마법: 공중 (구슬·번개·파편)
    { const nw = performance.now(); for (let q = DROPS.length - 1; q >= 0; q--) { const d = DROPS[q], a = (nw - d.t0) / d.life; if (a >= 1) { DROPS.splice(q, 1); continue; } const yy = d.y + d.vy * a * d.life / 1000 * 0.9; // 물뿌리개 물방울
      ctx.globalAlpha = 1 - a * 0.5; ctx.fillStyle = a > 0.8 ? '#cfefff' : '#6cc4ff'; ctx.fillRect(Math.round(d.x), Math.round(yy), 2, a > 0.8 ? 1 : 3); } ctx.globalAlpha = 1; }
    if (hold.on) { // 꾹 누르기 게이지
      const k = Math.min(1, (performance.now() - hold.t0) / hold.ms);
      ctx.fillStyle = '#2b2340'; ctx.fillRect(player.x - 26, player.y - 96, 52, 10); ctx.fillStyle = '#ffd34d'; ctx.fillRect(player.x - 24, player.y - 94, 48 * k, 6);
    }
    if (FISHING.on) { const d = FACE_D[player.face | 0] || [0, 1], far = (tileAt(FISHING.x + d[0], FISHING.y + d[1]) === T.WATER) ? 1 : 0.4; drawFishLine(ctx, player, (FISHING.x + d[0] * far) * TILE + 16, (FISHING.y + d[1] * far) * TILE + 18, FISHING.phase === 'bite', t); } // 찌는 물 쪽으로 조금 더 멀리
    for (const r of remotes.values()) if (r.act === 'fish' && r.x != null && r.fx) drawFishLine(ctx, r, r.fx * TILE + 16, r.fy * TILE + 18, false, t);
    if (FISHPOP && performance.now() - FISHPOP.t0 < 1600) { const k = (performance.now() - FISHPOP.t0) / 1600; ctx.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3; drawFish(ctx, player.x, player.y - 80 - k * 30, FISHPOP.kind, 3); ctx.globalAlpha = 1; }
    if (hold.on && hold.kind === 'mine' && hold.nx != null) for (let i = 0; i < 5; i++) { const u = ((performance.now() / 400) + i / 5) % 1; ctx.fillStyle = i % 2 ? '#8c8a96' : '#ffd84d'; ctx.fillRect(Math.round(hold.nx + Math.cos(i * 1.7) * u * 26), Math.round(hold.ny - 20 - Math.sin(u * Math.PI) * 22), 4, 4); } // 곡괭이 돌 부스러기
    if (EDIT.on) { groundEditOverlay(tx0, tx1, ty0, ty1); propGhost(); if (EDIT.lastScene !== 'ground') { EDIT.lastScene = 'ground'; editUI(); } }
    drawCloudShadows(camX, camY); // 흘러가는 구름 그림자
    moodGrade(); nightTint(); // 분위기 · 낮·밤
    if (PALACES.size && ONLINE) drawPalaceRes(camX, camX + vw / zoom, camY, camY + vh / zoom); // 왕궁 예약 땅 테두리 (어둠 위에 · 밤에도 보이게)
    if (performance.now() < BUFF.light) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const k = Math.min(1, (BUFF.light - performance.now()) / 2000), gr = ctx.createRadialGradient(player.x, player.y - 16, 10, player.x, player.y - 16, 150); gr.addColorStop(0, `rgba(255,190,90,${0.35 * k})`); gr.addColorStop(1, 'rgba(255,190,90,0)'); ctx.fillStyle = gr; ctx.fillRect(player.x - 150, player.y - 166, 300, 300); ctx.restore(); } // 불씨: 내 둘레 밝게
    if (WEATHER === 'rain' && ONLINE) drawRain(t); // 비
    { const k = 1 - (performance.now() - PV.flash) / 300; if (k > 0) { ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); const gr = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.3, vw / 2, vh / 2, Math.max(vw, vh) * 0.7); gr.addColorStop(0, 'rgba(232,40,60,0)'); gr.addColorStop(1, `rgba(232,40,60,${0.45 * k})`); ctx.fillStyle = gr; ctx.fillRect(0, 0, vw, vh); ctx.restore(); } } // 맞으면 화면 가장자리 빨갛게
    if (performance.now() < stunUntil) { ctx.font = `700 13px ${PFONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd34d'; ctx.fillText('✦ 꼼짝 못 함 ✦', player.x, player.y - 100); }
  }

  // ------------------------------------------------------------ 게임 시계 (서버) · 낮밤 · 멸망 D-day
  const SLOT_NAME = { morning: '아침 9시', lunch: '점심 1시', night: '밤 10시' };
  function setClock(c) {
    if (!c) return; CLOCK_MANUAL = !!c.manual; if (c.mood != null) MOOD = c.mood | 0; if ('sky' in c) SKY_OVR = c.sky ? { h: c.sky.h, speed: c.sky.speed, at: Date.now() } : null;
    const dayChanged = c.day !== DAY;
    if (c.weather && c.weather !== WEATHER) { WEATHER = c.weather; whereDirty = true; if (WEATHER === 'rain' && !TITLE.on) toast('🌧 비 (30분) ➔ 🎣 입질 ↑ · 귀한 물고기 ↑'); }
    DAY = c.day; SLOT = EDIT.on && EDIT.slot ? EDIT.slot : c.slot; DOOM_DAY = c.doomDay || 5; LAST_DAY = c.lastDay || 15; PHASE = phaseOf(DAY);
    DOOM = DAY > DOOM_DAY || (DAY === DOOM_DAY && SLOT !== 'morning'); // 선포일 점심부터
    if (c.gone) setGone(c.gone);
    if (dayChanged) { mined.clear(); }
    setupDoomCard(); drawSunMoon();
    if (DOOM) maybeDoomPopup();
  }
  function setGone(list) {
    const g2 = new Uint8Array(gone.length); for (const t of list) g2[t] = 1;
    let diff = false; for (let i = 0; i < g2.length; i++) if (g2[i] !== gone[i]) { diff = true; break; }
    if (!diff) return;
    gone = g2; mapSig = ''; applyWorld(); // 무너진 땅 다시 그리기
  }
  // 해·달 픽셀 아이콘 (시간대 표시)
  function drawSunMoon() {
    const c = $('sunMoon'); if (!c) return; const g = c.getContext('2d'); g.clearRect(0, 0, 16, 16);
    const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
    if (SLOT === 'night') { // 초승달
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const a = Math.hypot(x - 7.5, y - 7.5), b = Math.hypot(x - 10.5, y - 5.5); if (a < 6.5 && b > 5) px(x, y, a > 5.5 ? '#c9b860' : '#ffe98a'); }
      px(2, 3, '#ffffff'); px(13, 12, '#ffffff');
    } else { // 해 (아침은 주황, 점심은 노랑)
      const core = SLOT === 'morning' ? '#ffb347' : '#ffd84d', rim = SLOT === 'morning' ? '#e07a2a' : '#e8a020';
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const a = Math.hypot(x - 7.5, y - 7.5); if (a < 4.6) px(x, y, a > 3.6 ? rim : core); }
      for (const [x, y] of [[7, 0], [8, 0], [7, 15], [8, 15], [0, 7], [0, 8], [15, 7], [15, 8], [2, 2], [13, 2], [2, 13], [13, 13]]) px(x, y, rim);
    }
  }
  // 세계 멸망 배너: 도트 글씨 + 보라·하늘색 번개 오오라 (작게 그린 뒤 크게 키워서 픽셀 느낌)
  const doomArt = new Map();
  function doomFrames(big) {
    if (doomArt.has(big)) return doomArt.get(big);
    const W2 = 200, H2 = 84, frames = [];
    const mask = (txt, size, oy) => { const c = document.createElement('canvas'); c.width = W2; c.height = H2; const g = c.getContext('2d'); g.font = `700 ${size}px Galmuri11`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = '#fff'; g.fillText(txt, W2 / 2, oy); const d = g.getImageData(0, 0, W2, H2).data; const m = new Uint8Array(W2 * H2); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0; return m; };
    let T = mask('세계 멸망', 24, 4), B = mask(big, 36, 28);
    { // 두 줄 글자를 가로·세로 모두 가운데로 (빨간 눈 자리 오프셋 없이)
      let x0 = W2, x1 = 0, y0 = H2, y1 = 0; for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (T[y * W2 + x] || B[y * W2 + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const dx = Math.round((W2 - 1 - x1 - x0) / 2), dy = Math.round((H2 - 1 - y1 - y0) / 2);
      const sh = (m) => { const o = new Uint8Array(m.length); for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (m[y * W2 + x]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W2 && Y < H2) o[Y * W2 + X] = 1; } return o; };
      T = sh(T); B = sh(B);
    }
    const M = new Uint8Array(W2 * H2); for (let i = 0; i < M.length; i++) M[i] = T[i] | B[i];
    const dil = (m, r) => { const o = new Uint8Array(m.length); for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { if (!m[y * W2 + x]) continue; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (dx * dx + dy * dy > r * r + 1) continue; const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W2 && Y < H2) o[Y * W2 + X] = 1; } } return o; };
    const g5 = dil(M, 5), g4 = dil(M, 4), cy = dil(M, 3), bk = dil(M, 2);
    let bx0 = W2, bx1 = 0, by0 = H2, by1 = 0; for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (B[y * W2 + x]) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    for (let f = 0; f < 4; f++) {
      let seed = f * 7919 + 13; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      const c = document.createElement('canvas'); c.width = W2; c.height = H2; const g = c.getContext('2d'); const img = g.createImageData(W2, H2), d = img.data;
      const set = (x, y, r, gg, b) => { if (x < 0 || y < 0 || x >= W2 || y >= H2) return; const i = (y * W2 + x) * 4; d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255; };
      for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { // 소용돌이 배경
        const rr = Math.hypot((x - W2 / 2) / 1.6, y - H2 / 2), an = Math.atan2(y - H2 / 2, x - W2 / 2), sw = Math.sin(an * 3 + rr * 0.25 + f) * 0.5 + 0.5, base = Math.max(0, 1 - rr / 90);
        const q = (v) => Math.floor(v / 24) * 24; set(x, y, q(14 + base * 70 * sw + base * 20), q(8 + base * 30 * sw), q(40 + base * 150 * sw + base * 40));
      }
      for (let i = 0; i < M.length; i++) { const x = i % W2, y = (i / W2) | 0, n = rnd(); if (g5[i] && n < 0.45) set(x, y, 90, 30, 200); if (g4[i] && n < 0.8) set(x, y, 140, 60, 255); if (cy[i]) set(x, y, 80, 210, 255); if (bk[i]) set(x, y, 12, 6, 24); if (M[i]) set(x, y, 255, 255, 255); }
      for (let k = 0; k < 10; k++) { let x = bx0 + ((rnd() * (bx1 - bx0)) | 0), y = by0 + ((rnd() * (by1 - by0)) | 0); for (let s = 0; s < 4; s++) { if (B[y * W2 + x]) set(x, y, 120, 110, 170); x += ((rnd() * 3) | 0) - 1; y++; } }
      const bolt = (x, y, an, n) => { for (let s = 0; s < n; s++) { const xi = Math.round(x), yi = Math.round(y); set(xi + 1, yi, 70, 200, 255); set(xi - 1, yi, 70, 200, 255); set(xi, yi + 1, 70, 200, 255); set(xi, yi, 235, 250, 255); an += (rnd() - 0.5) * 1.8; x += Math.cos(an) * 1.6; y += Math.sin(an) * 1.6; if (rnd() < 0.1) bolt(x, y, an + (rnd() - 0.5) * 2.4, n / 3); } };
      for (let k = 0; k < 4; k++) { const left = rnd() < 0.5; bolt(left ? bx0 - 6 : bx1 + 6, by0 + rnd() * (by1 - by0), left ? Math.PI : 0, 14 + rnd() * 10); }
      const ex = Math.max(12, bx0 - 20), ey = ((by0 + by1) / 2) | 0; // 빨간 눈
      for (let dy = -6; dy <= 6; dy++) for (let dx = -10; dx <= 10; dx++) { const e = (dx / 9) ** 2 + (dy / 5) ** 2; if (e <= 1) set(ex + dx, ey + dy, e > 0.55 ? 250 : 215, e > 0.55 ? 240 : 15, e > 0.55 ? 240 : 35); if (e > 0.85 && e <= 1.15) set(ex + dx, ey + dy, 12, 6, 24); }
      for (let dy = -4; dy <= 4; dy++) set(ex, ey + dy, 20, 0, 0); set(ex - 1, ey, 20, 0, 0); set(ex + 1, ey, 20, 0, 0); set(ex + 3, ey - 3, 255, 200, 200);
      for (let x = 0; x < W2; x++) { set(x, 0, 12, 6, 24); set(x, H2 - 1, 12, 6, 24); set(x, 1, 140, 60, 255); set(x, H2 - 2, 140, 60, 255); }
      for (let y = 0; y < H2; y++) { set(0, y, 12, 6, 24); set(W2 - 1, y, 12, 6, 24); set(1, y, 140, 60, 255); set(W2 - 2, y, 140, 60, 255); }
      g.putImageData(img, 0, 0); frames.push(c);
    }
    doomArt.set(big, frames); return frames;
  }
  const doomBig = () => DAY >= LAST_DAY ? 'D-Day' : `D-${LAST_DAY - DAY}`;
  // 남은 시간: 마지막 날(12/28) 0시까지, 실시간으로 줄어듦
  function doomLeft() {
    if (DAY >= LAST_DAY) return '';
    const k = new Date(Date.now() + 9 * 3600e3), secToday = k.getUTCHours() * 3600 + k.getUTCMinutes() * 60 + k.getUTCSeconds();
    const left = (LAST_DAY - DAY - 1) * 86400 + (86400 - secToday);
    const d = Math.floor(left / 86400), h = Math.floor(left % 86400 / 3600), m = Math.floor(left % 3600 / 60), s = left % 60;
    return `${d}일 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function drawDoomBanner(g, cx, top, scale) {
    const fr = doomFrames(doomBig()), c = fr[Math.floor(performance.now() / 120) % fr.length];
    const prev = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false;
    g.drawImage(c, Math.round(cx - c.width * scale / 2), Math.round(top), c.width * scale, c.height * scale);
    g.imageSmoothingEnabled = prev;
    const t = doomLeft(); if (!t) return;
    g.font = `700 ${Math.round(9 * scale)}px ${PFONT}`; g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 4; g.strokeStyle = '#12061f'; g.fillStyle = '#8fe3ff';
    g.strokeText(`멸망까지 ${t}`, cx, top + c.height * scale + 4); g.fillText(`멸망까지 ${t}`, cx, top + c.height * scale + 4);
  }
  // 하루에 한 번 크게 띄우기 (선포일 점심부터). 그 뒤엔 하늘 신전 게시판에 걸려 있음
  function maybeDoomPopup() {
    if (!DOOM || TITLE.on || OP.on || !titleDone || player.scene === 'sky') return; // 타이틀·오프닝이 끝난 뒤에 · 하늘에선 안 띄움
    if (!store('mp2026.confess')) { store('mp2026.confess', 1); startOpening('confess'); return; } // 선포일: 여신의 고백 먼저
    if (ONLINE && netOn && DAY >= SIDE_DAY && !MY_SIDE && !sideAsked) { sideAsked = true; startOpening('side'); return; } // 13일차: 편 고르기
    if (store('mp2026.doomSeen') === DAY) return;
    store('mp2026.doomSeen', DAY);
    $('doomPop').hidden = false;
    const cv = $('doomPopCanvas'), g = cv.getContext('2d');
    const loop = () => { if ($('doomPop').hidden) return; g.clearRect(0, 0, cv.width, cv.height); drawDoomBanner(g, cv.width / 2, 0, 3); requestAnimationFrame(loop); };
    loop();
  }
  $('doomPop').addEventListener('click', () => { $('doomPop').hidden = true; });

  // ------------------------------------------------------------ 관리자 '맵 고치기' (주소 끝 ?edit=1, 관리자 비밀번호 필요)
  // ZEP 처럼: 타일 깔기 / 지우개 / 빨간 장벽 칠하기·지우기, 장벽 보이기 on/off, 기본 소품 숨기기, 시간대 미리보기
  const EDIT = { prop: null, propBlock: true, on: false, key: '', tool: 'paint', brush: 1, sheet: 'town', tile: 0, showWalls: true, slot: null, room: 'temple', dirty: false, timer: 0, painting: false };
  const skyCam = { x: 0, y: 0 }, groundCam = { x: 0, y: 0 };
  const gPending = { set: {}, walls: {}, clear: {}, props: {} };
  function groundEditOverlay(tx0, tx1, ty0, ty1) {
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const i = ty * W + tx;
      if (GCLEAR.has(i)) { ctx.strokeStyle = 'rgba(80,220,120,0.8)'; ctx.setLineDash([4, 3]); ctx.strokeRect(tx * TILE + 2.5, ty * TILE + 2.5, TILE - 5, TILE - 5); ctx.setLineDash([]); }
      if (EDIT.showWalls) { if (GWALL.has(i)) { ctx.fillStyle = 'rgba(255,30,50,0.5)'; ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE); ctx.strokeStyle = 'rgba(200,0,30,0.8)'; ctx.strokeRect(tx * TILE + 0.5, ty * TILE + 0.5, TILE - 1, TILE - 1); } else if (blocked(tx, ty)) { ctx.fillStyle = 'rgba(255,90,90,0.2)'; ctx.fillRect(tx * TILE, ty * TILE, TILE, TILE); } }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.1)'; ctx.lineWidth = 1;
    for (let x = tx0; x <= tx1; x++) { ctx.beginPath(); ctx.moveTo(x * TILE, ty0 * TILE); ctx.lineTo(x * TILE, (ty1 + 1) * TILE); ctx.stroke(); }
    for (let y = ty0; y <= ty1; y++) { ctx.beginPath(); ctx.moveTo(tx0 * TILE, y * TILE); ctx.lineTo((tx1 + 1) * TILE, y * TILE); ctx.stroke(); }
    if (EDIT.hover) { const [hx, hy] = EDIT.hover, b = EDIT.tool === 'fill' ? 1 : EDIT.brush, o = (b - 1) / 2; ctx.strokeStyle = EDIT.tool.startsWith('wall') || EDIT.tool === 'unwall' ? '#ff3344' : EDIT.tool.endsWith('clear') ? '#50dc78' : '#ffd34d'; ctx.lineWidth = 2; ctx.strokeRect((hx - o) * TILE, (hy - o) * TILE, b * TILE, b * TILE); if (EDIT.tool === 'paint' || EDIT.tool === 'fill') { ctx.globalAlpha = 0.6; for (let dy = -o; dy <= o; dy++) for (let dx = -o; dx <= o; dx++) drawSheetTile(ctx, EDIT.sheet + ':' + EDIT.tile, (hx + dx) * TILE, (hy + dy) * TILE, TILE); ctx.globalAlpha = 1; } }
  }
  // ---- 칸 하나 읽기/바꾸기 (땅 지도 'ground' 또는 하늘 방 id). 모든 변경은 획(stroke)에 기록 → Ctrl+Z
  const undoStack = [], redoStack = []; let stroke = null;
  const rPending = {}; // 하늘 방별로 아직 서버에 안 보낸 칸
  const touched = { ground: false, groundClear: false, rooms: new Set() };
  function cellGet(sc, kind, x, y) {
    if (sc === 'ground') { const i = y * W + x; return kind === 'floor' ? (GFLOOR.get(i) || null) : kind === 'prop' ? (GPROPS.get(i) || null) : kind === 'wall' ? (GWALL.has(i) ? 1 : 0) : (GCLEAR.has(i) ? 1 : 0); }
    const E = ROOM_EDITS[sc] || {}, k = x + ',' + y; return kind === 'floor' ? ((E.floor || {})[k] || null) : kind === 'prop' ? ((E.props || {})[k] || null) : ((E.walls || {})[k] ? 1 : 0);
  }
  function cellSet(sc, kind, x, y, v) {
    const k = x + ',' + y;
    if (sc === 'ground') {
      const i = y * W + x;
      if (kind === 'floor') { if (v) GFLOOR.set(i, v); else GFLOOR.delete(i); gPending.set[k] = v || null; dirtyTile(i); }
      else if (kind === 'prop') { if (v) GPROPS.set(i, v); else GPROPS.delete(i); gPending.props[k] = v || null; }
      else if (kind === 'wall') { if (v) GWALL.add(i); else GWALL.delete(i); gPending.walls[k] = v ? 1 : 0; }
      else { if (v) GCLEAR.add(i); else GCLEAR.delete(i); gPending.clear[k] = v ? 1 : 0; touched.groundClear = true; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) dirtyTile((y + dy) * W + x + dx); }
      touched.ground = true; return;
    }
    const E = ROOM_EDITS[sc] = ROOM_EDITS[sc] || { floor: {}, walls: {}, hideProps: false }; E.floor = E.floor || {}; E.walls = E.walls || {};
    const P = rPending[sc] = rPending[sc] || { set: {}, walls: {}, props: {} }; P.props = P.props || {}; E.props = E.props || {};
    if (kind === 'floor') { if (v) E.floor[k] = v; else delete E.floor[k]; P.set[k] = v || null; } else if (kind === 'prop') { if (v) E.props[k] = v; else delete E.props[k]; P.props[k] = v || null; } else { if (v) E.walls[k] = 1; else delete E.walls[k]; P.walls[k] = v ? 1 : 0; }
    touched.rooms.add(sc);
  }
  function change(sc, kind, x, y, v) { const b = cellGet(sc, kind, x, y); if (b === v || (b && v && typeof v === 'object' && JSON.stringify(b) === JSON.stringify(v))) return false; cellSet(sc, kind, x, y, v); if (stroke) stroke.push([sc, kind, x, y, b, v]); return true; }
  // 바뀐 것 화면에 반영하고 잠시 뒤 저장
  function flushEdits() {
    if (touched.groundClear) { mapSig = ''; applyWorld(); }
    if (touched.ground) { $('edSave').textContent = '저장 대기…'; clearTimeout(EDIT.timer); EDIT.timer = setTimeout(groundSave, 900); }
    for (const id of touched.rooms) { buildRoom(id); if (player.room && player.room.id === id) player.room = ROOMS[id]; $('edSave').textContent = '저장 대기…'; clearTimeout(EDIT.rtimer); EDIT.rtimer = setTimeout(() => editSave(id), 900); }
    touched.ground = touched.groundClear = false; touched.rooms = new Set();
  }
  const scope = () => (player.scene === 'sky' && player.room ? player.room.id : 'ground');
  const scopeSize = (sc) => (sc === 'ground' ? [W, H] : [ROOMS[sc].w, ROOMS[sc].h]);
  function brushApply(tx, ty) {
    const sc = scope(), [SW, SH] = scopeSize(sc), o = (EDIT.brush - 1) / 2, ref = EDIT.sheet + ':' + EDIT.tile;
    for (let dy = -o; dy <= o; dy++) for (let dx = -o; dx <= o; dx++) {
      const x = tx + dx, y = ty + dy; if (x < 0 || y < 0 || x >= SW || y >= SH) continue;
      if (EDIT.tool === 'paint') change(sc, 'floor', x, y, ref);
      else if (EDIT.tool === 'erase') change(sc, 'floor', x, y, null);
      else if (EDIT.tool === 'wall') change(sc, 'wall', x, y, 1);
      else if (EDIT.tool === 'unwall') change(sc, 'wall', x, y, 0);
      else if (EDIT.tool === 'clear' && sc === 'ground' && (treeAt(x, y) || terrain[y * W + x] === T.MOUNTAIN)) change(sc, 'clear', x, y, 1);
      else if (EDIT.tool === 'unclear' && sc === 'ground') change(sc, 'clear', x, y, 0);
      else if (EDIT.tool === 'prop' && EDIT.prop) change(sc, 'prop', x, y, { r: EDIT.prop, b: EDIT.propBlock ? 1 : 0 });
      else if (EDIT.tool === 'unprop') change(sc, 'prop', x, y, null);
    }
    flushEdits();
  }
  // 채우기: 붙어 있는 같은 타일(빈 칸이면 같은 지형)을 고른 타일로 한 번에 바꾸기
  function floodFill(tx, ty) {
    const sc = scope(), [SW, SH] = scopeSize(sc), ref = EDIT.sheet + ':' + EDIT.tile, LIMIT = sc === 'ground' ? 3000 : SW * SH;
    if (tx < 0 || ty < 0 || tx >= SW || ty >= SH) return;
    const want = cellGet(sc, 'floor', tx, ty), base = sc === 'ground' ? tileAt(tx, ty) : 0;
    if (want === ref) return;
    const same = (x, y) => cellGet(sc, 'floor', x, y) === want && (want || sc !== 'ground' || tileAt(x, y) === base);
    const seen = new Set([ty * SW + tx]), q = [[tx, ty]], cells = [];
    while (q.length) {
      const [x, y] = q.pop(); cells.push([x, y]);
      if (cells.length > LIMIT) { $('edSave').textContent = `채우기 취소: ${LIMIT}칸이 넘어요. 테두리를 먼저 칠해서 막아 주세요`; return; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy, k = Y * SW + X; if (X < 0 || Y < 0 || X >= SW || Y >= SH || seen.has(k)) continue; seen.add(k); if (same(X, Y)) q.push([X, Y]); }
    }
    for (const [x, y] of cells) change(sc, 'floor', x, y, ref);
    if (cells.length > 400 && sc === 'ground') invalidateChunks();
    flushEdits(); $('edSave').textContent = `${cells.length}칸 채움 · 저장 대기…`;
  }
  function endStroke() { if (stroke && stroke.length) { undoStack.push(stroke); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; } stroke = null; }
  function undoRedo(redo) {
    const st = (redo ? redoStack : undoStack).pop(); if (!st) { $('edSave').textContent = redo ? '다시 할 게 없어요' : '되돌릴 게 없어요'; return; }
    const list = redo ? st : st.slice().reverse();
    for (const [sc, kind, x, y, b, a] of list) cellSet(sc, kind, x, y, redo ? a : b);
    if (st.length > 400) invalidateChunks();
    (redo ? undoStack : redoStack).push(st); flushEdits();
    $('edSave').textContent = `${redo ? '다시 함' : '되돌림'} (${st.length}칸) · 저장 대기…`;
  }
  async function groundSave(reset) {
    const body = reset ? { reset: true } : { set: gPending.set, walls: gPending.walls, clear: gPending.clear, props: gPending.props };
    gPending.set = {}; gPending.walls = {}; gPending.clear = {}; gPending.props = {};
    try { const r = await fetch('/admin/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ key: EDIT.key, op: 'groundSave' }, body)) }).then((x) => x.json()); $('edSave').textContent = r.ok ? `저장됨 · 땅 타일 ${r.floor} · 장벽 ${r.walls} · 비운 칸 ${r.clear} · 소품 ${r.props}` : '저장 실패: ' + r.err; }
    catch (e) { $('edSave').textContent = '저장 실패 (연결 확인)'; }
  }
  function editOverlay(R) {
    const E = ROOM_EDITS[R.id] || {};
    if (EDIT.showWalls) for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) { const v = R.grid[y * R.w + x]; if (v === 1) { const custom = E.walls && E.walls[x + ',' + y]; ctx.fillStyle = custom ? 'rgba(255,30,50,0.5)' : 'rgba(255,90,90,0.22)'; ctx.fillRect(x * TILE, y * TILE, TILE, TILE); if (custom) { ctx.strokeStyle = 'rgba(200,0,30,0.8)'; ctx.lineWidth = 1; ctx.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1); } } }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; // 칸 선
    for (let x = 0; x <= R.w; x++) { ctx.beginPath(); ctx.moveTo(x * TILE, 0); ctx.lineTo(x * TILE, R.h * TILE); ctx.stroke(); }
    for (let y = 0; y <= R.h; y++) { ctx.beginPath(); ctx.moveTo(0, y * TILE); ctx.lineTo(R.w * TILE, y * TILE); ctx.stroke(); }
    if (EDIT.hover) { const [hx, hy] = EDIT.hover, b = EDIT.tool === 'fill' ? 1 : EDIT.brush, o = (b - 1) / 2; ctx.strokeStyle = EDIT.tool.startsWith('wall') || EDIT.tool === 'unwall' ? '#ff3344' : '#ffd34d'; ctx.lineWidth = 2; ctx.strokeRect((hx - o) * TILE, (hy - o) * TILE, b * TILE, b * TILE); if (EDIT.tool === 'paint' || EDIT.tool === 'fill') { ctx.globalAlpha = 0.6; for (let dy = -o; dy <= o; dy++) for (let dx = -o; dx <= o; dx++) drawSheetTile(ctx, EDIT.sheet + ':' + EDIT.tile, (hx + dx) * TILE, (hy + dy) * TILE, TILE); ctx.globalAlpha = 1; } }
  }
  function propGhost() { if (EDIT.hover && EDIT.tool === 'prop' && EDIT.prop) { const [hx, hy] = EDIT.hover; ctx.globalAlpha = 0.65; drawProp(ctx, EDIT.prop, hx * TILE + 16, (hy + 1) * TILE - 2); ctx.globalAlpha = 1; } }
  function editTileAt(e) { const r = canvas.getBoundingClientRect(), cam = player.scene !== 'ground' ? skyCam : groundCam; const wx = (e.clientX - r.left) / zoom + cam.x, wy = (e.clientY - r.top) / zoom + cam.y; return [Math.floor(wx / TILE), Math.floor(wy / TILE)]; }
  async function editSave(id, extra) {
    id = id || player.room.id;
    const P = rPending[id] || { set: {}, walls: {}, props: {} }; delete rPending[id];
    try {
      const r = await fetch('/admin/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ key: EDIT.key, op: 'roomSave', id, set: P.set, walls: P.walls, props: P.props || {} }, extra || {})) }).then((x) => x.json());
      $('edSave').textContent = r.ok ? `저장됨 · 타일 ${r.floor} · 장벽 ${r.walls} · 소품 ${r.props}` : '저장 실패: ' + r.err; EDIT.dirty = !r.ok;
    } catch (e) { $('edSave').textContent = '저장 실패 (연결 확인)'; }
  }
  function editPalette() {
    const S = SHEETS[EDIT.sheet], im = ART[S.key], cv = $('edPal'), k = 2;
    cv.width = im.width * k; cv.height = im.height * k; const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    g.fillStyle = '#2b2340'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
    for (const ref of WATERY) { const [sh, n] = ref.split(':'); if (sh !== EDIT.sheet) continue; const x = (+n % S.cols) * 16 * k, y = Math.floor(+n / S.cols) * 16 * k; g.fillStyle = '#1d4fd8'; g.beginPath(); g.moveTo(x + 32, y); g.lineTo(x + 22, y); g.lineTo(x + 32, y + 10); g.fill(); } // 파란 모서리 = 물(못 지나감)
    const sx = (EDIT.tile % S.cols) * 16 * k, sy = Math.floor(EDIT.tile / S.cols) * 16 * k; g.strokeStyle = '#ffd34d'; g.lineWidth = 3; g.strokeRect(sx + 1.5, sy + 1.5, 16 * k - 3, 16 * k - 3);
    for (const b of document.querySelectorAll('#editor [data-sheet]')) b.setAttribute('aria-pressed', String(b.dataset.sheet === EDIT.sheet));
  }
  function propPalette() {
    const box = $('edPropPal'); if (box.dataset.built) return; box.dataset.built = 1;
    for (const ref of propList()) {
      const b = document.createElement('button'); b.type = 'button'; b.title = ref; b.dataset.prop = ref;
      const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
      const [t, n] = ref.split(':'), im = t === 'u' ? ART['u_' + n] : ART['x_' + n]; const k = Math.min(36 / im.width, 36 / im.height, 2); g.drawImage(im, (40 - im.width * k) / 2, 40 - im.height * k - 2, im.width * k, im.height * k);
      b.appendChild(c); b.onclick = () => { EDIT.prop = ref; EDIT.tool = 'prop'; editUI(); }; box.appendChild(b);
    }
  }
  function editUI() {
    propPalette();
    $('edPropBox').hidden = !(EDIT.tool === 'prop' || EDIT.tool === 'unprop');
    for (const b of document.querySelectorAll('#edPropPal [data-prop]')) b.setAttribute('aria-pressed', String(b.dataset.prop === EDIT.prop));
    $('edPropBlock').textContent = EDIT.propBlock ? '놓을 소품: 막힘 (못 지나감)' : '놓을 소품: 통과 (지나갈 수 있음)';
    for (const b of document.querySelectorAll('#editor [data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === EDIT.tool));
    for (const b of document.querySelectorAll('#editor [data-brush]')) b.setAttribute('aria-pressed', String(+b.dataset.brush === EDIT.brush));
    for (const b of document.querySelectorAll('#editor [data-slot]')) b.setAttribute('aria-pressed', String(b.dataset.slot === SLOT));
    $('edWalls').textContent = EDIT.showWalls ? '장벽 보기: 켜짐' : '장벽 보기: 꺼짐';
    const E = player.room && ROOM_EDITS[player.room.id]; $('edProps').textContent = E && E.hideProps ? '기본 소품: 숨김' : '기본 소품: 보임';
    $('edRoom').value = player.scene === 'sky' && player.room ? player.room.id : 'ground';
    $('edProps').disabled = player.scene !== 'sky';
    for (const b of document.querySelectorAll('#editor [data-tool="clear"], #editor [data-tool="unclear"]')) b.disabled = player.scene === 'sky';
    $('edClear').textContent = player.scene === 'sky' ? '이 방 되돌리기' : '땅 지도 전부 되돌리기';
  }
  async function startEditor() {
    let key = ''; try { key = sessionStorage.getItem('mpAdminKey') || ''; } catch (e) {}
    if (!key) key = prompt('맵 고치기는 관리자만 할 수 있어요. 관리자 비밀번호:') || '';
    const r = await fetch('/admin/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, op: 'status' }) }).then((x) => x.json()).catch(() => ({ ok: false }));
    if (!r.ok) { alert('관리자 비밀번호가 맞지 않아요'); return; }
    try { sessionStorage.setItem('mpAdminKey', key); } catch (e) {}
    EDIT.on = true; EDIT.key = key; $('editor').hidden = false; $('found').hidden = true; if (build.on) setBuild(false);
    $('edRoom').innerHTML = '<option value="ground">🌍 땅 지도 (720×720)</option>' + Object.entries(ROOMS).filter(([, R]) => !R.hidden || true).map(([id, R]) => `<option value="${id}">☁ ${R.name} (${R.w}×${R.h})</option>`).join('');
    $('edSheets').innerHTML = Object.entries(SHEETS).map(([id, S]) => `<button type="button" data-sheet="${id}">${S.name}</button>`).join('');
    for (const b of document.querySelectorAll('#editor [data-sheet]')) b.onclick = () => { EDIT.sheet = b.dataset.sheet; EDIT.tile = 0; editPalette(); };
    editPalette(); editUI();
  }
  $('edRoom').addEventListener('change', () => { const v = $('edRoom').value; if (v === 'ground') { if (player.scene === 'sky') descend(); } else { enterRoom(v, null); player.skyLeft = 9999; } editUI(); });
  for (const b of document.querySelectorAll('#editor [data-tool]')) b.addEventListener('click', () => { EDIT.tool = b.dataset.tool; editUI(); });
  for (const b of document.querySelectorAll('#editor [data-brush]')) b.addEventListener('click', () => { EDIT.brush = +b.dataset.brush; editUI(); });
  for (const b of document.querySelectorAll('#editor [data-slot]')) b.addEventListener('click', () => { EDIT.slot = b.dataset.slot; SLOT = EDIT.slot; drawSunMoon(); editUI(); });
  $('edWalls').addEventListener('click', () => { EDIT.showWalls = !EDIT.showWalls; editUI(); });
  $('edPropBlock').addEventListener('click', () => { EDIT.propBlock = !EDIT.propBlock; editUI(); });
  $('edProps').addEventListener('click', () => { const R = player.room; const E = ROOM_EDITS[R.id] = ROOM_EDITS[R.id] || { floor: {}, walls: {} }; E.hideProps = !E.hideProps; buildRoom(R.id); player.room = ROOMS[R.id]; editUI(); editSave(R.id, { hideProps: E.hideProps }); });
  $('edClear').addEventListener('click', () => { if (player.scene !== 'sky') { if (confirm('땅 지도에 깐 타일과 장벽을 전부 지울까요? 되돌릴 수 없어요.')) { applyGroundEdit({ reset: true }); groundSave(true); } return; } const R = player.room; if (!confirm(`${R.name}에 깐 타일과 장벽을 모두 지울까요?`)) return; ROOM_EDITS[R.id] = { floor: {}, walls: {}, hideProps: false }; delete rPending[R.id]; buildRoom(R.id); player.room = ROOMS[R.id]; editUI(); editSave(R.id, { reset: true }); });
  $('edExit').addEventListener('click', () => { location.href = '/'; });
  $('edPal').addEventListener('click', (e) => { const S = SHEETS[EDIT.sheet], r = $('edPal').getBoundingClientRect(), k = $('edPal').width / r.width; const tx = Math.floor((e.clientX - r.left) * k / 32), ty = Math.floor((e.clientY - r.top) * k / 32); const n = ty * S.cols + tx; if (tx < S.cols) { EDIT.tile = n; if (EDIT.tool !== 'fill') EDIT.tool = 'paint'; editPalette(); editUI(); } });
  // 스포이드: 지도에서 칸을 누르면 그 칸의 타일(또는 소품)이 있는 탭으로 바꾸고 골라 줌
  function pickAt(x, y) {
    const sc = scope(), f = cellGet(sc, 'floor', x, y), pr = cellGet(sc, 'prop', x, y);
    if (f && SHEETS[f.split(':')[0]]) pickRef(f, false);
    else if (pr) {
      EDIT.prop = pr.r; EDIT.propBlock = !!pr.b; EDIT.tool = 'prop'; editUI();
      const b = document.querySelector(`#edPropPal [data-prop="${pr.r}"]`); if (b) b.scrollIntoView({ block: 'nearest' });
      toast('🎯 소품을 골랐어요');
    } else { const ref = baseRefAt(sc, x, y); if (ref) return pickRef(ref, true); toast('여기는 고를 바닥이 없어요'); }
  }
  function pickRef(f, base) {
    {
      const [sh, n] = f.split(':'); EDIT.sheet = sh; EDIT.tile = +n; EDIT.tool = 'paint'; editPalette(); editUI();
      const S = SHEETS[sh], box = $('edPal').parentElement, cv = $('edPal'), k = cv.getBoundingClientRect().width / cv.width;
      box.scrollTop = Math.max(0, (Math.floor(+n / S.cols) * 32 + 16) * k - box.clientHeight / 2);
      box.scrollLeft = Math.max(0, ((+n % S.cols) * 32 + 16) * k - box.clientWidth / 2);
      box.scrollIntoView({ block: 'nearest' }); // 패널이 길어도 팔레트가 보이게
      toast(`🎯 ${base ? '원래 바닥을 ' : ''}${SHEETS[sh].name} 탭에서 골랐어요`);
    }
  }
  // 기본 지형 칸 → 실제로 그려진 타일 번호 (땅: 닌자 바닥/물가 시트, 그 밖은 '기본 지형' 탭)
  function baseRefAt(sc, x, y) {
    const B = (k) => 'base:' + BASE_PATS.indexOf(k);
    if (sc === 'ground') {
      if (x < 0 || y < 0 || x >= W || y >= H) return null;
      const t = tileAt(x, y), h = hash(x, y), nj = (L) => { const [cx, cy] = L[(h * L.length) | 0]; return 'ninja:' + (cy * 22 + cx); };
      if (t === T.GRASS) return nj(TL.grass); if (t === T.FOREST) return nj(TL.forest); if (t === T.SAND) return nj(TL.sand); if (t === T.MOUNTAIN) return nj(TL.rock);
      if (t === T.WATER) { const land = (a, b) => { const q = tileAt(a, b); return q !== T.WATER && q !== T.VOID; }; const N = land(x, y - 1), S = land(x, y + 1), Wd = land(x - 1, y), E = land(x + 1, y);
        const key = N && Wd ? 'nw' : N && E ? 'ne' : S && Wd ? 'sw' : S && E ? 'se' : N ? 'n' : S ? 's' : Wd ? 'w' : E ? 'e' : 'c'; const [cx, cy] = TL.shore[key]; return 'water:' + (cy * SHEETS.water.cols + cx); }
      if (t === T.HOLY) return B(tileAt(x, y - 1) === T.VOID || tileAt(x - 1, y) === T.VOID || tileAt(x + 1, y) === T.VOID || tileAt(x, y + 1) === T.VOID ? 'holy_edge' : 'holy');
      if (t === T.WALL) return B('wall'); return B('void');
    }
    const R = ROOMS[sc]; if (!R || x < 0 || y < 0 || x >= R.w || y >= R.h) return null;
    if (R.wall && y < 2) return B('brick');
    let key = R.floor;
    for (const [cx, cy, cw, ch] of R.carpets || []) if (x >= cx && x < cx + cw && y >= cy && y < cy + ch) key = 'carpet';
    for (const [px, py, pw, ph, k] of R.patches || []) if (x >= px && x < px + pw && y >= py && y < py + ph) key = k;
    if (BASE_PATS.includes(key)) return B(key);
    if (key && key.startsWith('na:')) { const [cx, cy] = key.slice(3).split(',').map(Number); return 'ninja:' + (cy * 22 + cx); }
    return null;
  }
  // 사람을 클릭하면 작은 메뉴: 거래 신청 (바로 옆 2칸 안이어야 함)
  canvas.addEventListener('click', (e) => {
    if (EDIT.on || !ONLINE || !netOn || TITLE.on) return;
    const r = canvas.getBoundingClientRect(), cam = player.scene !== 'ground' ? skyCam : groundCam, wx = (e.clientX - r.left) / camZ() + cam.x, wy = (e.clientY - r.top) / camZ() + cam.y;
    let hit = null, hd = 30; for (const [id, o] of remotes) { if (o.x == null) continue; const d = Math.hypot(o.x - wx, o.y - 24 - wy); if (d < hd) { hd = d; hit = [id, o]; } }
    const pm = $('pmenu'); if (!hit) { pm.hidden = true; return; }
    const [id, o] = hit, far = Math.hypot(o.x - player.x, o.y - player.y) > MPRules.NUM.tradeTiles * TILE;
    $('pmName').innerHTML = `${esc(o.name || '?')}${o.nid ? ` <small style="color:${natColor(o.nid)}">■ ${esc(natName(o.nid))}</small>` : ''}`;
    $('pmTrade').disabled = far; $('pmTrade').textContent = far ? '🤝 거래 (더 가까이 가요)' : '🤝 거래 신청';
    $('pmTrade').onclick = () => { ws.send(JSON.stringify({ t: 'tradeAsk', id })); pm.hidden = true; };
    pm.style.left = Math.min(innerWidth - 190, e.clientX + 8) + 'px'; pm.style.top = Math.min(innerHeight - 90, e.clientY + 8) + 'px'; pm.hidden = false;
  });
  canvas.addEventListener('mousedown', (e) => { if (!EDIT.on) return; const [x, y] = editTileAt(e); if (EDIT.tool === 'pick' || e.altKey) { e.preventDefault(); pickAt(x, y); return; } stroke = []; if (EDIT.tool === 'fill') { floodFill(x, y); endStroke(); return; } EDIT.painting = true; brushApply(x, y); });
  canvas.addEventListener('mousemove', (e) => { if (!EDIT.on) return; EDIT.hover = editTileAt(e); if (EDIT.painting) brushApply(...EDIT.hover); });
  addEventListener('mouseup', () => { if (EDIT.painting) endStroke(); EDIT.painting = false; });
  addEventListener('keydown', (e) => { // Ctrl+Z 되돌리기, Ctrl+Y / Ctrl+Shift+Z 다시 하기
    if (!EDIT.on || !(e.ctrlKey || e.metaKey) || (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
    const k = e.key.toLowerCase(); if (k === 'z' || k === 'y') { e.preventDefault(); undoRedo(k === 'y' || e.shiftKey); }
  });
  canvas.addEventListener('mouseleave', () => { EDIT.hover = null; });

  // ------------------------------------------------------------ 소리: 효과음 + 배경음악 (파일 없이 WebAudio로 만든 도트 게임 소리)
  // 배경음악은 나중에 받은 음악 파일로 바꿀 수 있게 SND.music(url) 자리를 남겨 둠
  const SND = (() => {
    let ac = null, master = null, sfxBus = null, bgmBus = null, bgmOn = false, bgmTimer = 0, step = 0, OUT = null; // OUT: 이번 소리만 작게 (멀리서 난 소리)
    const vol = (k, d) => { const v = store(k); return (v == null ? d : v) / 100; };
    function init() {
      if (ac) return true;
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return false; }
      master = ac.createGain(); master.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.gain.value = vol('mp2026.sfx', 70) * 0.5; sfxBus.connect(master);
      bgmBus = ac.createGain(); bgmBus.gain.value = vol('mp2026.bgm', 60) * 0.55; bgmBus.connect(master); // 배경음악 크게
      return true;
    }
    function tone(freq, t0, dur, type = 'square', gain = 0.3, bus = OUT || sfxBus, slide = 0) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(bus); o.start(t0); o.stop(t0 + dur + 0.02);
    }
    function sweep(t0, dur, f0, f1, gain = 0.3, q = 1.4) { // 휙: 띠 거르개를 훑는 바람 소리
      const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); src.buffer = buf; f.type = 'bandpass'; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + dur); g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(OUT || sfxBus); src.start(t0);
    }
    function noise(t0, dur, gain = 0.3, hp = 800, bus = OUT || sfxBus) {
      const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); src.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = gain;
      src.connect(f); f.connect(g); g.connect(bus); src.start(t0);
    }
    const FX = {
      click: (t) => tone(880, t, 0.05, 'square', 0.12),
      chop: (t) => { noise(t, 0.08, 0.35, 400); tone(140, t, 0.12, 'triangle', 0.35, sfxBus, 0.6); },
      coin: (t) => { tone(988, t, 0.08, 'square', 0.18); tone(1319, t + 0.07, 0.18, 'square', 0.18); },
      hit: (t) => { tone(1500, t, 0.07, 'triangle', 0.25, sfxBus, 0.7); noise(t, 0.05, 0.2, 2500); },
      ok: (t) => [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.07, 0.16, 'square', 0.16)),
      fail: (t) => { tone(330, t, 0.15, 'square', 0.16); tone(247, t + 0.13, 0.25, 'square', 0.16); },
      steal: (t) => tone(300, t, 0.25, 'square', 0.14, sfxBus, 3),
      arrest: (t) => { for (let i = 0; i < 4; i++) tone(i % 2 ? 660 : 880, t + i * 0.13, 0.12, 'square', 0.14); },
      place: (t) => { tone(220, t, 0.06, 'square', 0.18); noise(t, 0.04, 0.15, 1200); },
      war: (t) => { // 전쟁 나팔 + 북
        [[196, 0], [196, 0.18], [262, 0.36], [330, 0.62]].forEach(([f, d]) => { tone(f, t + d, d === 0.62 ? 0.9 : 0.22, 'sawtooth', 0.16); tone(f / 2, t + d, d === 0.62 ? 0.9 : 0.22, 'square', 0.08); });
        for (let i = 0; i < 6; i++) { tone(90, t + i * 0.2, 0.14, 'triangle', 0.4, sfxBus, 0.5); noise(t + i * 0.2, 0.06, 0.15, 200); }
      },
      open: (t) => [784, 988, 1175].forEach((f, i) => tone(f, t + i * 0.05, 0.1, 'triangle', 0.14)),
      bell: (t) => { tone(1568, t, 1.2, 'sine', 0.2); tone(2093, t, 0.8, 'sine', 0.08); },
      // ---- 전투 (무기마다 휘두르는 소리 · 맞는 소리 · 차징)
      swingSword: (t) => { sweep(t, 0.16, 700, 3200, 0.55); tone(2600, t + 0.05, 0.08, 'triangle', 0.05); },
      swingSpin: (t) => { sweep(t, 0.35, 500, 2600, 0.5, 1); sweep(t + 0.12, 0.3, 900, 3600, 0.4, 1); tone(2900, t + 0.1, 0.2, 'triangle', 0.05, OUT || sfxBus, 0.8); },
      swingHeavy: (t) => { sweep(t, 0.28, 220, 1100, 0.65, 0.9); tone(95, t + 0.18, 0.16, 'triangle', 0.35, OUT || sfxBus, 0.6); },
      slam: (t) => { sweep(t, 0.22, 200, 900, 0.6, 0.9); tone(70, t + 0.2, 0.35, 'triangle', 0.55, OUT || sfxBus, 0.4); noise(t + 0.2, 0.25, 0.35, 90); },
      stab: (t) => { sweep(t, 0.1, 1400, 4200, 0.5, 2); tone(520, t, 0.08, 'triangle', 0.12, OUT || sfxBus, 1.8); },
      swingDagger: (t) => { sweep(t, 0.08, 1500, 4500, 0.45, 1.6); sweep(t + 0.09, 0.08, 1500, 4800, 0.4, 1.6); },
      bow: (t) => { tone(330, t, 0.2, 'sawtooth', 0.12, OUT || sfxBus, 0.7); tone(660, t, 0.12, 'sine', 0.1); sweep(t + 0.02, 0.18, 2500, 6000, 0.3, 2); },
      fire: (t) => { sweep(t, 0.4, 260, 1100, 0.5, 0.8); tone(160, t, 0.35, 'sawtooth', 0.06, OUT || sfxBus, 2.2); },
      boom: (t) => { tone(70, t, 0.4, 'triangle', 0.55, OUT || sfxBus, 0.35); noise(t, 0.4, 0.45, 60); sweep(t, 0.3, 1800, 300, 0.25, 0.7); },
      punch: (t) => { sweep(t, 0.07, 600, 1800, 0.35, 1.2); tone(120, t + 0.04, 0.09, 'triangle', 0.3, OUT || sfxBus, 0.5); },
      pow: (t) => { sweep(t, 0.1, 400, 1600, 0.45, 1); tone(90, t + 0.06, 0.16, 'triangle', 0.5, OUT || sfxBus, 0.45); noise(t + 0.06, 0.12, 0.3, 150); tone(480, t + 0.12, 0.18, 'square', 0.08, OUT || sfxBus, 1.6); },
      smack: (t) => { noise(t, 0.06, 0.4, 900); tone(180, t, 0.08, 'triangle', 0.3, OUT || sfxBus, 0.6); },
      smackHeavy: (t) => { noise(t, 0.1, 0.5, 400); tone(110, t, 0.18, 'triangle', 0.5, OUT || sfxBus, 0.5); tone(1800, t, 0.12, 'triangle', 0.1, OUT || sfxBus, 0.6); },
      charge: (t) => { tone(260, t, 0.55, 'sine', 0.14, OUT || sfxBus, 3); tone(390, t + 0.05, 0.5, 'triangle', 0.05, OUT || sfxBus, 3); },
      chargeFull: (t) => { tone(1320, t, 0.18, 'square', 0.1); tone(1760, t + 0.06, 0.25, 'sine', 0.12); },
      ko: (t) => { tone(440, t, 0.18, 'square', 0.14, OUT || sfxBus, 0.5); tone(220, t + 0.16, 0.4, 'square', 0.12, OUT || sfxBus, 0.5); noise(t, 0.3, 0.25, 300); },
    };
    function play(name, v = 1) { if (!init() || ac.state === 'suspended') { if (ac) ac.resume(); } if (!ac || !FX[name]) return; try { if (v < 0.99) { OUT = ac.createGain(); OUT.gain.value = Math.max(0.05, v); OUT.connect(sfxBus); } FX[name](ac.currentTime + 0.01); } catch (e) { console.warn('효과음 오류', name, e.message); } OUT = null; }
    // 배경음악 3곡 (8분음표 64칸 = 4마디 × 16): 0 = 쉼표
    const TRACKS = {
      peace: { name: '평화로운 들판', bpm: 96, ch: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], lead: 'square',
        mel: [76, 0, 74, 72, 74, 0, 76, 79, 77, 0, 76, 74, 72, 0, 0, 0, 72, 0, 74, 76, 79, 0, 76, 74, 74, 0, 72, 71, 72, 0, 0, 0,
          69, 0, 72, 76, 77, 0, 76, 72, 72, 0, 74, 76, 74, 0, 72, 71, 72, 74, 76, 79, 81, 0, 79, 76, 74, 0, 72, 74, 76, 0, 0, 0] },
      village: { name: '마을 축제', bpm: 120, ch: [[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]], lead: 'square',
        mel: [72, 0, 76, 0, 79, 0, 76, 0, 74, 0, 79, 0, 83, 0, 79, 0, 81, 0, 79, 76, 72, 0, 76, 0, 77, 0, 76, 74, 72, 0, 0, 0,
          72, 74, 76, 0, 79, 0, 81, 79, 74, 76, 79, 0, 83, 0, 81, 79, 81, 0, 84, 0, 81, 79, 76, 0, 77, 76, 74, 0, 72, 0, 0, 0] },
      mystic: { name: '신전의 밤', bpm: 80, ch: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52]], lead: 'triangle',
        mel: [74, 0, 0, 77, 76, 0, 74, 0, 72, 0, 0, 0, 74, 0, 0, 0, 70, 0, 0, 74, 72, 0, 70, 0, 69, 0, 0, 0, 0, 0, 0, 0,
          72, 0, 0, 76, 74, 0, 72, 0, 74, 0, 77, 0, 81, 0, 0, 0, 79, 0, 77, 0, 76, 0, 74, 0, 73, 0, 0, 0, 0, 0, 0, 0] },
    };
    const mf = (m) => 440 * Math.pow(2, (m - 69) / 12);
    let cur = null, audio = null;
    function bgmTick() {
      if (!bgmOn || !cur) return;
      const T = TRACKS[cur], spb = 60 / T.bpm / 2, t = ac.currentTime + 0.05;
      for (let k = 0; k < 4; k++) {
        const i = (step + k) % 64, c = T.ch[Math.floor(i / 16)], tt = t + k * spb;
        if (i % 4 === 0) tone(mf(c[0] - 12), tt, spb * 3.6, 'triangle', 0.5, bgmBus); // 베이스
        tone(mf(c[i % 3] + 12), tt, spb * 0.9, 'square', 0.07, bgmBus); // 아르페지오
        if (T.mel[i]) tone(mf(T.mel[i]), tt, spb * 1.7, T.lead, T.lead === 'triangle' ? 0.3 : 0.14, bgmBus); // 멜로디
        if (i % 8 === 4) noise(tt, 0.05, 0.12, 5000, bgmBus); // 작은 박자
      }
      step = (step + 4) % 64;
      bgmTimer = setTimeout(bgmTick, spb * 4 * 1000 - 20);
    }
    const bgmVol = () => vol('mp2026.bgm', 60);
    function stopAll() { bgmOn = false; clearTimeout(bgmTimer); if (audio) { audio.pause(); audio = null; } }
    // which: 'peace' | 'village' | 'mystic' | 'off' | 'f:<파일 주소>' | 'random'
    function bgm(which) {
      if (!init()) return; ac.resume();
      if (which === true) which = 'peace'; if (which === false) which = 'off';
      if (which === 'random') { const keys = Object.keys(TRACKS).concat((FILES || []).map((f) => 'f:/bgm/' + f.id)); which = keys[Math.floor(Math.random() * keys.length)]; }
      if (which === playing) return; playing = which; stopAll();
      if (which === 'off' || bgmVol() <= 0) return;
      if (which.startsWith('f:')) { audio = new Audio(which.slice(2)); audio.loop = true; audio.volume = Math.min(1, bgmVol()); audio.play().catch(() => {}); return; }
      if (!TRACKS[which]) return;
      cur = which; bgmOn = true; step = 0; bgmTick();
    }
    let playing = null, FILES = [];
    function setVol(kind, v) { store(kind === 'bgm' ? 'mp2026.bgm' : 'mp2026.sfx', v); if (!ac) return; if (kind === 'bgm') { bgmBus.gain.value = v / 100 * 0.55; if (audio) audio.volume = Math.min(1, v / 100); if (v > 0 && !bgmOn && !audio && playing && playing !== 'off') { const p = playing; playing = null; bgm(p); } } else sfxBus.gain.value = v / 100 * 0.5; }
    function setFiles(f) { FILES = f || []; }
    return { play, bgm, setVol, setFiles, tracks: TRACKS };
  })();
  // 버튼 누를 때 딸깍
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('button')) SND.play('click'); }, true);

  // ------------------------------------------------------------ 타이틀 화면 + 여신 오프닝
  // 들어올 때마다: 로고 + 뒤에 지도 아무 곳이 천천히 흘러감 → Enter 로 시작
  // 처음 온 사람(이름 없음): 여신이 부르고 → 이름 → 세계 설명 → 로고 → 건국 창
  const EDIT_MODE = /[?&]edit=1/.test(location.search);
  let needFound = false, titleDone = false, BGM_CUR = 'peace'; // 관리자가 고른 게임 안 배경음악
  const TITLE = { on: false, x: 0, y: 0, vx: 0, vy: 0 };
  let lastDt = 0.016; const dt0 = () => lastDt;
  // 로고: MP 모노그램 (M의 오른쪽 기둥 = P의 기둥, 가운데 가로줄). 매끈한 글자 + 파스텔 그라데이션 + 두꺼운 남색 테두리 + 흰 안쪽 테두리 + 광택 + 반짝이
  // 로고: 작게 그린 글자에 도트 테두리·그림자를 붙인 뒤 크게 키움 (MP)
  function makeLogo(cv) {
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() || 'monospace';
    const W2 = 112, H2 = 50; cv.width = W2; cv.height = H2; const g = cv.getContext('2d');
    const layer = (text, px, y, fill, edge, drop) => {
      const m = document.createElement('canvas'); m.width = W2; m.height = H2; const mg = m.getContext('2d');
      mg.font = `${px}px ${font}`; mg.textAlign = 'center'; mg.textBaseline = 'top'; mg.fillStyle = '#fff'; mg.fillText(text, W2 / 2, y);
      const a = mg.getImageData(0, 0, W2, H2).data, on = (x, yy) => x >= 0 && yy >= 0 && x < W2 && yy < H2 && a[(yy * W2 + x) * 4 + 3] > 110;
      const out = g.getImageData(0, 0, W2, H2), d = out.data, put = (x, yy, c) => { if (x < 0 || yy < 0 || x >= W2 || yy >= H2) return; const i = (yy * W2 + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; };
      const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
      const E = hex(edge), D = hex(drop), F = hex(fill), F2 = hex('#ffffff');
      for (let yy = 0; yy < H2; yy++) for (let x = 0; x < W2; x++) if (on(x, yy)) { for (let k = 1; k <= 3; k++) put(x, yy + k + 1, D); } // 아래 그림자
      for (let yy = 0; yy < H2; yy++) for (let x = 0; x < W2; x++) if (on(x, yy)) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(x + dx, yy + dy, E); // 테두리
      for (let yy = 0; yy < H2; yy++) for (let x = 0; x < W2; x++) if (on(x, yy)) put(x, yy, on(x, yy - 1) ? F : F2); // 글자 (윗줄은 밝게)
      g.putImageData(out, 0, 0);
    };
    layer('MP', 38, 2, '#f1ecff', '#2b2340', '#6b4fb3');
  }
  function makeTitleLogo(cv) { // 얇은 세리프 픽셀 글자 'MP' (굵은 세로획 2칸 · 가는 획 1칸)
    const G = { M: ['XXX.....XXX', '.XX.....XX.', '.XXX...XXX.', '.XX.X.X.XX.', '.XX.X.X.XX.', '.XX..X..XX.', '.XX..X..XX.', '.XX.....XX.', '.XX.....XX.', '.XX.....XX.', '.XX.....XX.', '.XX.....XX.', 'XXXX...XXXX'],
      P: ['XXXXXXXX...', '.XX....XX..', '.XX.....XX.', '.XX.....XX.', '.XX.....XX.', '.XX....XX..', '.XXXXXXX...', '.XX........', '.XX........', '.XX........', '.XX........', '.XX........', 'XXXX.......'] };
    const S = 7, gap = 3, cols = 11 * 2 + gap, W2 = (cols + 2) * S, H2 = (13 + 2) * S; cv.width = W2; cv.height = H2; const g = cv.getContext('2d');
    const draw = (dx, dy, col) => { g.fillStyle = col; ['M', 'P'].forEach((ch, k) => G[ch].forEach((row, y) => [...row].forEach((c, x) => { if (c === 'X') g.fillRect((x + k * (11 + gap)) * S + dx, y * S + dy, S, S); }))); };
    draw(S * 0.5 + S, S * 0.5 + S, 'rgba(60,36,14,.55)'); // 그림자
    draw(S, S, '#f4ead2'); // 글자
    g.globalCompositeOperation = 'source-atop'; const gr = g.createLinearGradient(0, 0, 0, H2); gr.addColorStop(0, 'rgba(255,255,255,.25)'); gr.addColorStop(.55, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(214,170,98,.45)'); g.fillStyle = gr; g.fillRect(0, 0, W2, H2); g.globalCompositeOperation = 'source-over'; }
  // 글자 로고: 갈무리 글꼴로 작게 그린 뒤 픽셀 그대로 키움 (반투명 없이 또렷하게) + 테두리·그림자·금빛
  function makeTextLogo(cv, lines) { const font = 'Galmuri11, Galmuri11Full, monospace', pad = 4, tmp = document.createElement('canvas').getContext('2d');
    const L = lines.map((l) => { tmp.font = `${l.bold ? '700 ' : ''}${l.px}px ${font}`; const sp = l.sp || 0, w = [...l.t].reduce((a, ch) => a + tmp.measureText(ch).width + sp, -sp); return Object.assign({ w: Math.ceil(w), h: Math.ceil(l.px * 1.15) }, l); });
    const W2 = Math.max(...L.map((l) => l.w)) + pad * 2 + 2, H2 = L.reduce((a, l) => a + l.h + (l.gap || 0), 0) + pad * 2 + 2; cv.width = W2; cv.height = H2; const g = cv.getContext('2d');
    const m = document.createElement('canvas'); m.width = W2; m.height = H2; const mg = m.getContext('2d'); let y = pad;
    for (const l of L) { mg.font = `${l.bold ? '700 ' : ''}${l.px}px ${font}`; mg.textBaseline = 'top'; mg.fillStyle = '#fff'; let x = l.align === 'left' ? pad : l.align === 'right' ? W2 - pad - l.w : (W2 - l.w) / 2; for (const ch of l.t) { mg.fillText(ch, Math.round(x), y); x += mg.measureText(ch).width + (l.sp || 0); } l.y0 = y; y += l.h + (l.gap || 0); }
    const a = mg.getImageData(0, 0, W2, H2), d = a.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0; mg.putImageData(a, 0, 0);
    const onAt = (x, yy) => x >= 0 && yy >= 0 && x < W2 && yy < H2 && d[(yy * W2 + x) * 4 + 3]; const out = g.createImageData(W2, H2), o = out.data;
    const lineOf = (yy) => L.find((l) => yy >= l.y0 && yy < l.y0 + l.h + (l.gap || 0)) || L[L.length - 1];
    const put = (x, yy, c) => { const i = (yy * W2 + x) * 4; o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = 255; };
    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    for (let yy = 0; yy < H2; yy++) for (let x = 0; x < W2; x++) { const l = lineOf(yy);
      if (onAt(x, yy)) { const t = (yy - l.y0) / l.h, c1 = hex(l.c || '#f4ead2'), c2 = hex(l.c2 || l.c || '#f4ead2'); put(x, yy, c1.map((v, k) => Math.round(v + (c2[k] - v) * Math.min(1, Math.max(0, t))))); }
      else if (l.shadow && onAt(x - 1, yy - 1)) put(x, yy, hex(l.shadow));
      else if (l.ol && (onAt(x + 1, yy) || onAt(x - 1, yy) || onAt(x, yy + 1) || onAt(x, yy - 1))) put(x, yy, hex(l.ol)); }
    g.putImageData(out, 0, 0); }
  // 타이틀 여러 종 (사용자 참고 그림 각각의 느낌) — 들어올 때 고르고, 시간이 지나면 연기처럼 흩어져 다음 타이틀로
  const TLn = (t, px, o) => Object.assign({ t, px }, o);
  const LOGO_IMG = new Image(); LOGO_IMG.src = 'assets/logo/logo_gold.png'; // 메인 로고 (the adventures of MATH WORLD)
  const TITLES = [
    { id: 'logo', lay: 'center', img: 1, logo: (cv) => { cv.width = 760; cv.height = 280; const g = cv.getContext('2d'); g.clearRect(0, 0, 760, 280); const draw = () => { g.clearRect(0, 0, 760, 280); g.drawImage(LOGO_IMG, 0, 0, 760, 280); }; if (LOGO_IMG.complete && LOGO_IMG.naturalWidth) draw(); else LOGO_IMG.addEventListener('load', draw, { once: true }); } },
    { id: 'serif', lay: 'left', orn: '✦', logo: (cv) => makeTitleLogo(cv) },
    { id: 'arco', lay: 'lefttop', menu: 'caps', logo: (cv) => makeTextLogo(cv, [TLn('MATH', 22, { bold: true, sp: 1, c: '#f6ecd6', c2: '#d8c29a', shadow: '#2a1a10', ol: '#2a1a10', align: 'left' }), TLn('PUZZLE', 22, { bold: true, sp: 1, c: '#f6ecd6', c2: '#d8c29a', shadow: '#2a1a10', ol: '#2a1a10', align: 'left' })]) },
    { id: 'witch', lay: 'right', logo: (cv) => makeTextLogo(cv, [TLn('the adventures of', 11, { c: '#efe3c4', align: 'center', gap: 2 }), TLn('MATH', 22, { bold: true, sp: 2, c: '#fff1c8', c2: '#d8a347', ol: '#3a2410', align: 'center' }), TLn('WORLD', 22, { bold: true, sp: 2, c: '#fff1c8', c2: '#d8a347', ol: '#3a2410', align: 'center' })]) },
    { id: 'witchC', lay: 'center', big: 1, logo: (cv) => makeTextLogo(cv, [TLn('the adventures of', 11, { c: '#efe3c4', align: 'center', gap: 2 }), TLn('MATH', 22, { bold: true, sp: 2, c: '#fff1c8', c2: '#d8a347', ol: '#3a2410', align: 'center' }), TLn('WORLD', 22, { bold: true, sp: 2, c: '#fff1c8', c2: '#d8a347', ol: '#3a2410', align: 'center' })]) }, // 가운데 크게
    { id: 'camp', lay: 'center', orn: '✦', logo: (cv) => makeTextLogo(cv, [TLn('the', 11, { c: '#f4ead2', align: 'left', gap: -2 }), TLn('Puzzle', 22, { sp: 1, c: '#ffffff', c2: '#e8e0cc', shadow: '#1a2a24', align: 'center' })]) },
    { id: 'play', lay: 'rightmid', orn: 'M  P', menu: 'bigfirst', logo: null },
    { id: 'quest', lay: 'lefttop', menu: 'caps', logo: (cv) => makeTextLogo(cv, [TLn('NUMBER', 22, { bold: true, sp: 1, c: '#d6fff4', c2: '#5fd3b8', ol: '#0e2f2a', shadow: '#0e2f2a', align: 'left' }), TLn('QUEST', 22, { bold: true, sp: 3, c: '#d6fff4', c2: '#5fd3b8', ol: '#0e2f2a', shadow: '#0e2f2a', align: 'left' })]) },
    { id: 'rpg', lay: 'center', logo: (cv) => makeTextLogo(cv, [TLn('a math', 11, { bold: true, c: '#ffd6ec', align: 'center', gap: 1, sp: 2, ol: '#2a1838' }), TLn('Puzzle RPG', 22, { bold: true, sp: 1, c: '#ffe0f2', c2: '#b48cff', ol: '#2a1838', shadow: '#2a1838', align: 'center' })]) },
    { id: 'word', lay: 'left', logo: (cv) => makeTextLogo(cv, [TLn('Math', 22, { sp: 1, c: '#e8f2ff', c2: '#8fb6ff', shadow: '#121c34', align: 'left' }), TLn('Puzzle World', 11, { sp: 1, c: '#c9dcff', align: 'left' })]) },
  ];
  function pickTitle(force) { let i = force;
    { const q = new URLSearchParams(location.search).get('title'); if (i == null && q) { const j = TITLES.findIndex((T) => T.id === q); if (j >= 0) i = j; } } // 미리보기: ?title=logo
    if (i == null) { let last = -1; try { last = +localStorage.getItem('mp2026.titleV'); } catch (e) { /* 없음 */ } i = Math.floor(Math.random() * TITLES.length); if (i === last) i = (i + 1) % TITLES.length; }
    try { localStorage.setItem('mp2026.titleV', i); } catch (e) { /* 없음 */ } TITLE.v = i;
    const T = TITLES[i], tt = $('title'); tt.dataset.lay = T.lay; tt.dataset.menu = T.menu || ''; tt.dataset.tv = T.id;
    const lc = $('tLogo2'); lc.hidden = !T.logo; if (T.logo && T.img) { T.logo(lc); lc.style.imageRendering = 'auto'; lc.style.width = Math.round(Math.min(680, innerWidth * 0.62)) + 'px'; } else if (T.logo) { lc.style.imageRendering = ''; T.logo(lc); const k = Math.max(2, Math.floor((T.big ? Math.min(620, innerWidth * 0.52) : Math.min(470, innerWidth * 0.46)) / lc.width)); lc.style.width = lc.width * k + 'px'; } /* 정수배로 키워 픽셀이 또렷하게 */
    $('tOrnT').textContent = T.orn || ''; $('tOrnW').hidden = !T.orn;
    $('tStart').textContent = T.menu === 'caps' ? '새로 시작' : T.menu === 'bigfirst' ? 'PLAY' : '시작하기'; }
  // 연기: 지금 글자의 점들이 흩어져 → 다음 타이틀 글자 자리로 날아가 모임
  function titlePoints(n) { const lc = $('tLogo2'), pts = [];
    if (!lc.hidden && lc.width) { const r = lc.getBoundingClientRect(), d = lc.getContext('2d').getImageData(0, 0, lc.width, lc.height).data, on = [];
      for (let y = 0; y < lc.height; y++) for (let x = 0; x < lc.width; x++) if (d[(y * lc.width + x) * 4 + 3] > 0) on.push([r.left + (x + 0.5) * r.width / lc.width, r.top + (y + 0.5) * r.height / lc.height]);
      for (let k = 0; k < n && on.length; k++) pts.push(on[Math.floor(Math.random() * on.length)]); }
    if (!pts.length) { const r = $('tMenu').getBoundingClientRect(); for (let k = 0; k < n; k++) pts.push([r.left + Math.random() * r.width, r.top + Math.random() * r.height]); }
    return pts; }
  function titleMorph() { if (!TITLE.on || TITLE.leaving || TITLE.morph || document.hidden) return;
    const cv = $('tSmoke'), g = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight; TITLE.morph = true;
    const N = 420, from = titlePoints(N), block = document.querySelector('#title .tBlock'); block.classList.add('fadeOut');
    const P = from.map(([x, y]) => ({ x, y, sx: x, sy: y, tx: x, ty: y, cx: x + (Math.random() - 0.5) * 220, cy: y - 80 - Math.random() * 160, r: 1.5 + Math.random() * 3.5, d: Math.random() * 400 }));
    let next = (TITLE.v + 1 + Math.floor(Math.random() * (TITLES.length - 1))) % TITLES.length;
    setTimeout(() => { pickTitle(next); block.classList.remove('fadeOut'); block.classList.add('hideNow'); requestAnimationFrame(() => { const to = titlePoints(N); P.forEach((p, k) => { p.tx = to[k][0]; p.ty = to[k][1]; }); }); }, 650);
    const t0 = performance.now(), DUR = 2600;
    const step = (now) => { const t = now - t0; g.clearRect(0, 0, cv.width, cv.height);
      for (const p of P) { const u = Math.min(1, Math.max(0, (t - p.d) / (DUR - 700))), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; // 부드럽게
        const x = (1 - e) * (1 - e) * p.sx + 2 * (1 - e) * e * p.cx + e * e * p.tx, y = (1 - e) * (1 - e) * p.sy + 2 * (1 - e) * e * p.cy + e * e * p.ty;
        const a = Math.sin(Math.PI * Math.min(1, u * 1.05)) * 0.3, rr = p.r * (1 + 1.6 * Math.sin(Math.PI * u));
        const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(255,246,226,${a})`); gr.addColorStop(1, 'rgba(255,246,226,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); }
      if (t > DUR - 650 && block.classList.contains('hideNow')) { block.classList.remove('hideNow'); block.classList.add('fadeIn'); }
      if (t < DUR && TITLE.on) requestAnimationFrame(step); else { g.clearRect(0, 0, cv.width, cv.height); block.classList.remove('fadeIn', 'hideNow', 'fadeOut'); TITLE.morph = false; } };
    requestAnimationFrame(step); }
  setInterval(() => { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) titleMorph(); }, 15000); // 15초마다 다음 타이틀로
  const tMenuBtns = () => [...document.querySelectorAll('#tMenu button:not([hidden])')];
  function tSelect(i) { const b = tMenuBtns(); TITLE.sel = (i + b.length) % b.length; b.forEach((x, k) => x.classList.toggle('sel', k === TITLE.sel)); }
  function startTitle() {
    pickTitle(new URLSearchParams(location.search).get('title') ? undefined : 0); tSelect(0); // 처음은 메인 로고 · 15초마다 랜덤으로 바뀜
    for (const cv of document.querySelectorAll('canvas.logoCv')) if (!cv.dataset.done) { makeLogo(cv); cv.dataset.done = 1; }
    const cand = terrs.filter((t) => t && !gone[t.id]);
    const t = cand[Math.floor(Math.random() * cand.length)] || home;
    TITLE.x = t.center[0] * TILE; TITLE.y = t.center[1] * TILE; const a = Math.random() * Math.PI * 2; TITLE.vx = Math.cos(a) * 22; TITLE.vy = Math.sin(a) * 14;
    TITLE.on = true; document.body.classList.add('titling'); $('title').hidden = false; $('tSet').hidden = true;
    // 타이틀 음악: 아무 곡이나 (브라우저는 처음 클릭·키를 누른 뒤에만 소리를 냄)
    const startTitleMusic = () => { if (TITLE.on) SND.bgm('random'); removeEventListener('pointerdown', startTitleMusic, true); removeEventListener('keydown', startTitleMusic, true); };
    addEventListener('pointerdown', startTitleMusic, true); addEventListener('keydown', startTitleMusic, true);
    try { $('tBgm').value = store('mp2026.bgm') ?? 60; $('tSfx').value = store('mp2026.sfx') ?? 70; $('tBgmV').textContent = $('tBgm').value + '%'; $('tSfxV').textContent = $('tSfx').value + '%'; } catch (e) { /* 없음 */ }
  }
  function endTitle() { // 시작: 로고·메뉴가 커지며 사라지고 → 동그랗게 닫혔다가 → 내 캐릭터 쪽으로 열림
    if (!TITLE.on || TITLE.leaving) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { endTitleNow(); return; }
    TITLE.leaving = true; $('title').classList.add('leaving'); SND.play('open'); const fx = $('irisFx'); fx.hidden = false; fx.className = 'close';
    setTimeout(() => { endTitleNow(true); fx.className = 'open'; setTimeout(() => { fx.hidden = true; fx.className = ''; }, 900); }, 1050); }
  function endTitleNow(quiet) {
    if (!TITLE.on) return; TITLE.leaving = false; $('title').classList.remove('leaving');
    TITLE.on = false; document.body.classList.remove('titling'); $('title').hidden = true; titleDone = true;
    SND.bgm(BGM_CUR); if (!quiet) SND.play('open');
    invalidateChunks(); mapSig = '';
    const firstTime = ONLINE ? !nameSet : !store('mp2026.opened');
    if (firstTime) startOpening(); else { if (needFound) askFound(); maybeDoomPopup(); }
  }
  $('tStart').addEventListener('click', endTitle);
  tMenuBtns().forEach((b, k) => b.addEventListener('pointerenter', () => tSelect(k)));
  $('title').addEventListener('click', (e) => { if (e.target === $('title') || e.target.classList.contains('tstart')) endTitle(); });
  $('tSettings').addEventListener('click', () => { $('tSet').hidden = !$('tSet').hidden; });
  $('tReplay').addEventListener('click', () => { // 오프닝 다시 보기 (이름은 묻지 않음)
    TITLE.on = false; document.body.classList.remove('titling'); $('title').hidden = true; SND.bgm('mystic'); startOpening('replay');
  });
  $('tBgm').addEventListener('input', () => { SND.setVol('bgm', +$('tBgm').value); $('tBgmV').textContent = $('tBgm').value + '%'; });
  $('tSfx').addEventListener('input', () => { SND.setVol('sfx', +$('tSfx').value); $('tSfxV').textContent = $('tSfx').value + '%'; SND.play('coin'); });
  // ⚙ 설정 창: 음악·효과음 · 패드 마법 버튼 크기/위치
  const PAD = Object.assign({ r: null, b: null, s: 100 }, store('mp2026.pad') || {});
  function applyPad() { const el = $('skillPad'); el.style.right = PAD.r != null ? PAD.r + 'px' : ''; el.style.bottom = PAD.b != null ? PAD.b + 'px' : ''; el.style.setProperty('right', PAD.r != null ? PAD.r + 'px' : '', PAD.r != null ? 'important' : ''); el.style.setProperty('bottom', PAD.b != null ? PAD.b + 'px' : '', PAD.b != null ? 'important' : ''); el.style.transform = `scale(${PAD.s / 100})`; el.style.transformOrigin = 'bottom right'; }
  applyPad();
  function openSettings() { const vb = store('mp2026.bgm') ?? 60, vs = store('mp2026.sfx') ?? 70; $('sBgm').value = vb; $('sBgmV').textContent = vb + '%'; $('sSfx').value = vs; $('sSfxV').textContent = vs + '%'; $('sBtnCard').hidden = !IS_TOUCH; $('setBox').hidden = false; }
  $('btnSet').addEventListener('click', openSettings);
  { let lastInput = Date.now(); const IDLE_MS = 30 * 60e3; // 30분 동안 아무것도 안 하면 시작 화면으로
    for (const ev of ['keydown', 'pointerdown', 'touchstart', 'wheel', 'mousemove']) addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
    setInterval(() => { if (TITLE.on || EDIT_MODE || Date.now() - lastInput < IDLE_MS) return; lastInput = Date.now(); if (typeof stopFishing === 'function') stopFishing(); $('setHome').click(); }, 30e3); }
  $('setHome').addEventListener('click', () => { $('setClose').click(); for (const m of document.querySelectorAll('.modalbox:not([hidden])')) m.hidden = true; startTitle(); }); // 집 버튼: 타이틀 화면으로
  $('setClose').addEventListener('click', () => { document.body.classList.remove('padEdit'); $('setBox').hidden = true; }); // (주석 속에 묻혀 있던 닫기 버튼 고침)
  const rangeFill = () => { for (const r of document.querySelectorAll('#setBox input[type=range]')) r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%'); }; // 슬라이더 채움 색
  for (const r of document.querySelectorAll('#setBox input[type=range]')) r.addEventListener('input', rangeFill);
  $('btnSet').addEventListener('click', () => setTimeout(rangeFill, 0));
  $('sBgm').addEventListener('input', () => { SND.setVol('bgm', +$('sBgm').value); $('sBgmV').textContent = $('sBgm').value + '%'; $('tBgm').value = $('sBgm').value; });
  $('sSfx').addEventListener('input', () => { SND.setVol('sfx', +$('sSfx').value); $('sSfxV').textContent = $('sSfx').value + '%'; $('tSfx').value = $('sSfx').value; SND.play('coin'); });
  $('sReplay').addEventListener('click', () => { $('setBox').hidden = true; $('tReplay').click(); });
  { let drag = null; const pad = $('skillPad'); // 위치 옮기기: 끌어다 놓기
    pad.addEventListener('pointerdown', (e) => { if (!document.body.classList.contains('padEdit')) return; e.preventDefault(); e.stopPropagation(); const r = pad.getBoundingClientRect(); drag = { dx: innerWidth - e.clientX - (innerWidth - r.right), dy: innerHeight - e.clientY - (innerHeight - r.bottom) }; pad.setPointerCapture(e.pointerId); }, true);
    pad.addEventListener('pointermove', (e) => { if (!drag) return; PAD.r = Math.max(0, Math.min(innerWidth - 60, Math.round(innerWidth - e.clientX - drag.dx))); PAD.b = Math.max(0, Math.min(innerHeight - 60, Math.round(innerHeight - e.clientY - drag.dy))); applyPad(); });
    pad.addEventListener('pointerup', () => { if (drag) { drag = null; store('mp2026.pad', PAD); } }); }
  $('tCoupon').addEventListener('click', () => { $('coupon').hidden = false; $('coupon').style.zIndex = 60; setTimeout(() => $('couponIn').focus(), 50); });

  // 여신 대사: dim = 화면 밝기(처음엔 어둡다가 밝아짐), input = 이름 적기
  const OP = { on: false, i: 0, shown: 0, t0: 0, typing: false, raf: 0, flash: 0 };
  const OP_LINES = [
    { who: '???', text: '……어님', dim: 0.12 },
    { who: '???', text: '……레이어님', dim: 0.35 },
    { who: '???', text: '플레이어님……!', dim: 1, shake: true },
    { who: '여신', text: '아, 드디어 눈을 뜨셨군요. 다행이에요.' },
    { who: '여신', text: '저는 이 세계를 지켜보는 여신이에요.' },
    { who: '여신', text: '당신은 이 세계에 초대되었습니다. 부디 이곳을 함께 꾸려 나가 주세요.' },
    { who: '여신', text: '먼저…… 당신의 이름은 무엇인가요?', input: true },
    { who: '여신', text: () => `${player.name}님…… 좋은 이름이에요.` },
    { who: '여신', text: '그럼 이 세계에서 지낼 모습도 골라 볼까요? 마음에 드는 모습을 골라 주세요.', closet: true },
    { who: '여신', text: '이 땅은 중립 · 나라 · 몬스터, 세 영역으로 나뉘어 있어요. 동료들과 나라를 세우고, 제단의 퍼즐을 풀어 땅을 넓혀 주세요.' },
    { who: '여신', text: '3일차부터는 다른 나라 제단의 수정을 문제로 공격할 수 있어요. 수도 수정이 깨지면 나라가 무너져요!' },
    { who: '여신', text: '그리고…… 아니에요. 그 이야기는 조금 나중에 할게요.' },
    { who: '여신', text: '자, 이제 당신의 나라를 세우러 가 볼까요?' },
  ];
  // 다시 보기: 이름은 이미 아니까 묻지 않음 / 이름 바꾸기: 여신이 나와서 새 이름을 물어봄
  const OP_REPLAY = OP_LINES.map((L) => (L.input ? { who: '여신', text: () => `당신의 이름은…… '${player.name}'(이)군요.` } : L)).filter((L, i) => i !== 7 && !L.closet);
  const OP_RENAME = [
    { who: '여신', text: () => `${player.name}님, 부르셨나요?` },
    { who: '여신', text: () => `이름을 바꾸고 싶으신가요? 새 이름을 다시 알려주세요. (남은 변경 ${renamesLeft}번)`, input: true },
    { who: '여신', text: () => `${player.name}님…… 새 이름이 잘 어울려요.` },
  ];
  let OPL = OP_LINES, opMode = 'first';
  const opText = (L) => (typeof L.text === 'function' ? L.text() : L.text);
  function startOpening(mode = 'first') { opMode = mode; OPL = STORY_LINES[mode] ? STORY_LINES[mode].slice() : mode === 'replay' ? OP_REPLAY : mode === 'rename' ? OP_RENAME : OP_LINES; $('opChoice').hidden = true; OP.on = true; OP.i = 0; $('opening').hidden = false; showLine(); cancelAnimationFrame(OP.raf); const loop = (n) => { drawOpening(n / 1000); if (OP.on) OP.raf = requestAnimationFrame(loop); }; OP.raf = requestAnimationFrame(loop); }
  function showLine() {
    const L = OPL[OP.i]; OP.t0 = performance.now(); OP.shown = 0; OP.typing = true;
    $('opWho').textContent = L.who; $('opWho').hidden = !L.who; $('opInput').hidden = true; $('opChoice').hidden = true; $('opNext').hidden = true; $('opening').classList.toggle('devil', !!L.devil);
    if (L.shake) { $('opening').classList.remove('shake'); void $('opening').offsetWidth; $('opening').classList.add('shake'); }
  }
  function tickType() {
    if (!OP.on) return;
    const L = OPL[OP.i]; if (!L) return; const full = opText(L);
    if (OP.typing) { OP.shown = Math.min(full.length, Math.floor((performance.now() - OP.t0) / 45)); if (OP.shown >= full.length) { OP.typing = false; if (L.choice) $('opChoice').hidden = false; else if (L.input) { $('opInput').hidden = false; $('opNick').value = player.name && player.name !== '나' ? player.name : ''; setTimeout(() => $('opNick').focus(), 30); } else $('opNext').hidden = false; } }
    $('opText').textContent = full.slice(0, OP.shown);
  }
  function opAdvance() {
    if (!OP.on || OP.flash) return;
    const L = OPL[OP.i];
    if (OP.typing) { OP.typing = false; OP.shown = opText(L).length; tickType(); if (L.choice) { $('opChoice').hidden = false; return; } if (L.input) { $('opInput').hidden = false; setTimeout(() => $('opNick').focus(), 30); } else $('opNext').hidden = false; return; }
    if (L.input || L.choice) return; // 이름을 정해야 / 편을 골라야 넘어감
    if (L.closet && !OP.closetDone) { OP.closetWait = true; $('nick').value = player.name; $('nickMsg').textContent = ''; renderNameBox(); closetUI(); $('closet').style.zIndex = 70; $('closet').hidden = false; $('btnClosetDone').textContent = '이걸로 할게요 ✓'; $('btnClosetDone').classList.add('wide'); closetPreview(); return; } // 오프닝에서 생김새 고르기
    OP.closetDone = false;
    if (++OP.i < OPL.length) showLine(); else finishOpening();
  }
  function opName() {
    const v = $('opNick').value.trim();
    if (v.length < 1) { toast('이름을 적어 주세요'); return; }
    const go = () => { $('opInput').hidden = true; OP.i++; showLine(); };
    if (opMode === 'rename') { // 이름 바꾸기: 서버가 확인 (겹치면 안내, 남은 횟수 차감)
      if (v === player.name) { toast('지금 이름과 같아요'); return; }
      if (renamesLeft <= 0) { toast('이름은 더 바꿀 수 없어요'); return; }
      if (!netOn) { toast('서버에 연결하는 중이에요'); return; }
      nameNext = go; ws.send(JSON.stringify({ t: 'setName', name: v })); return;
    }
    $('fNick').value = v;
    withName(go);
  }
  function finishOpening() { // 로고가 딱 나오고 → 건국 창 (다시 보기면 타이틀로, 이름 바꾸기면 바로 닫힘)
    if (STORY_LINES[opMode]) { // 스토리 장면: 그냥 닫고 다음 일
      OP.on = false; $('opening').hidden = true; $('opening').classList.remove('devil'); SND.bgm(BGM_CUR);
      if (opMode === 'frag' && fragAll) { fragAll = false; setTimeout(() => startOpening('reveal'), 500); return; }
      if (opMode === 'reveal') toast(DAY >= SIDE_DAY ? '📜 진실을 알았어요' : `📜 진실을 알았어요 · ${SIDE_DAY}일차에 천사 편과 악마 편 중 하나를 고르게 돼요`);
      setTimeout(maybeDoomPopup, 300); // 밀린 장면(13일차 편 고르기 등)이 있으면 이어서
      return;
    }
    if (opMode === 'rename') { OP.on = false; $('opening').hidden = true; toast(`이름을 '${player.name}'(으)로 바꿨어요 · 남은 변경 ${renamesLeft}번`); return; }
    if (opMode === 'replay') { OP.flash = performance.now(); $('opBox').hidden = true; $('opLogo').hidden = false; setTimeout(() => { OP.on = false; OP.flash = 0; $('opening').hidden = true; $('opLogo').hidden = true; $('opBox').hidden = false; startTitle(); }, 2600); return; }
    OP.flash = performance.now(); $('opBox').hidden = true; $('opLogo').hidden = false;
    setTimeout(() => { OP.on = false; OP.flash = 0; $('opening').hidden = true; $('opLogo').hidden = true; $('opBox').hidden = false; store('mp2026.opened', 1); if (opMode === 'first' && ONLINE) store('mp2026.steps', tok12()); SND.bgm(BGM_CUR); if (needFound || !ONLINE) openFound('who'); else maybeDoomPopup(); }, 2600); // 처음 온 사람: 첫걸음 카드 시작
  }
  $('opening').addEventListener('click', (e) => { if (!e.target.closest('#opInput, #opChoice')) opAdvance(); });
  $('opOk').addEventListener('click', opName);
  $('opAngel').addEventListener('click', (e) => { e.stopPropagation(); pickSide('angel'); });
  $('opDevil').addEventListener('click', (e) => { e.stopPropagation(); pickSide('devil'); });
  $('opLater').addEventListener('click', (e) => { e.stopPropagation(); $('opChoice').hidden = true; finishOpening(); toast('편은 가방(I) → 멸망 조각에서 나중에 고를 수 있어요'); });
  $('bagFrag').addEventListener('click', () => { $('bagBox').hidden = true; openFragBook(); });
  $('fbClose').addEventListener('click', () => { $('fragBook').hidden = true; });
  $('fbSide').addEventListener('click', () => { $('fragBook').hidden = true; startOpening('side'); });
  $('fbConfess').addEventListener('click', () => { $('fragBook').hidden = true; startOpening('confess'); });
  $('opNick').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); opName(); } });
  addEventListener('keydown', (e) => {
    if (!$('gLogin').hidden || !$('rLogin').hidden) { if (!(e.target && e.target.tagName === 'INPUT')) e.stopImmediatePropagation(); return; } // 로그인 창이 떠 있으면 게임 키는 안 먹게
    if (!(TITLE.on || OP.on) || (e.target && e.target.tagName === 'INPUT')) return;
    e.stopImmediatePropagation(); // 타이틀·오프닝 중에는 게임 키(E, 채팅 등)가 안 먹게
    if (TITLE.on && $('coupon').hidden && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'w' || e.key === 's')) { e.preventDefault(); tSelect((TITLE.sel | 0) + (e.key === 'ArrowUp' || e.key === 'w' ? -1 : 1)); SND.play('click'); return; }
    if (TITLE.on && (e.key === 'Enter' || e.key === ' ') && $('coupon').hidden) { e.preventDefault(); const b = tMenuBtns()[TITLE.sel | 0]; if (b) b.click(); else endTitle(); return; }
    if (OP.on && OP.closetWait) return; // 생김새 고르는 중
    if (OP.on && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); opAdvance(); }
  }, true);
  // 오프닝 화면: 별이 흐르는 밤하늘 + 빛나는 여신 (후광·날개)
  const opCv = $('opCanvas');
  function drawOpening(t) {
    tickType();
    const W2 = opCv.clientWidth, H2 = opCv.clientHeight; if (opCv.width !== W2 || opCv.height !== H2) { opCv.width = W2; opCv.height = H2; }
    const g = opCv.getContext('2d'); g.imageSmoothingEnabled = false;
    const L = OPL[Math.min(OP.i, OPL.length - 1)], dim = OP.flash ? Math.max(0, 1 - (performance.now() - OP.flash) / 300) : L.dim == null ? 1 : L.dim; // 로고가 나오면 여신은 사라짐
    const grd = g.createLinearGradient(0, 0, 0, H2); grd.addColorStop(0, L.dark ? '#1a0410' : L.memory ? '#100a24' : '#0b0820'); grd.addColorStop(1, L.dark ? '#4a0a1e' : L.memory ? '#3a2266' : '#2a1a4a'); g.fillStyle = grd; g.fillRect(0, 0, W2, H2);
    for (let i = 0; i < 140; i++) { const x = (hash(i, 1, 5) * W2 + t * (6 + hash(i, 2, 5) * 14)) % W2, y = hash(i, 3, 5) * H2 * 0.85, tw = 0.5 + 0.5 * Math.sin(t * 2 + i); g.fillStyle = `rgba(255,${230 + (i % 25)},255,${(0.25 + 0.6 * tw) * Math.max(0.3, dim)})`; g.fillRect(x | 0, y | 0, i % 7 ? 2 : 3, i % 7 ? 2 : 3); }
    const sc = Math.max(4, Math.min(9, Math.floor(H2 / 110))), cx = W2 / 2, cy = H2 * 0.42 + Math.sin(t * 1.6) * 6;
    if (L.devil) { g.save(); g.globalAlpha = dim; drawDevil(g, cx, cy, sc, t); g.restore(); if (OP.flash) { const k = Math.min(1, (performance.now() - OP.flash) / 400); g.fillStyle = `rgba(255,255,255,${1 - k})`; g.fillRect(0, 0, W2, H2); } return; }
    if (L.memory) { const sh = sc * 2.2; g.save(); g.globalAlpha = dim; g.translate(cx, cy); g.rotate(Math.sin(t) * 0.08); const glow2 = g.createRadialGradient(0, 0, 4, 0, 0, sc * 30); glow2.addColorStop(0, 'rgba(200,160,255,0.6)'); glow2.addColorStop(1, 'rgba(200,160,255,0)'); g.fillStyle = glow2; g.fillRect(-sc * 32, -sc * 32, sc * 64, sc * 64); g.fillStyle = '#2b2340'; g.beginPath(); g.moveTo(0, -sh * 7); g.lineTo(sh * 3.5, -sh * 1); g.lineTo(0, sh * 6); g.lineTo(-sh * 3.5, -sh * 1); g.fill(); g.fillStyle = '#9a6aff'; g.beginPath(); g.moveTo(0, -sh * 6); g.lineTo(sh * 2.7, -sh * 1); g.lineTo(0, sh * 5); g.lineTo(-sh * 2.7, -sh * 1); g.fill(); g.fillStyle = '#c9a8ff'; g.beginPath(); g.moveTo(0, -sh * 6); g.lineTo(-sh * 2.7, -sh * 1); g.lineTo(0, sh * 5); g.fill(); g.fillStyle = '#fff'; g.fillRect(-sh * 1.2, -sh * 3, sh * 0.6, sh * 2); g.restore(); return; }
    g.save(); g.globalAlpha = dim;
    // 빛무리
    const glow = g.createRadialGradient(cx, cy, 10, cx, cy, sc * 34); glow.addColorStop(0, 'rgba(255,240,200,0.55)'); glow.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = glow; g.fillRect(cx - sc * 40, cy - sc * 40, sc * 80, sc * 80);
    // 날개 (도트 타원 여러 겹)
    for (const sgn of [-1, 1]) for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#e9ecff' : '#ffffff'; const wx = cx + sgn * sc * (8 + k * 3), wy = cy - sc * (4 - k * 1.5); g.fillRect(Math.round(wx - sc * 3), Math.round(wy - sc * 6 + Math.sin(t * 3 + k) * sc * 0.6), sc * 6, sc * (10 - k)); }
    // 후광
    g.strokeStyle = '#ffd34d'; g.lineWidth = sc; g.beginPath(); g.ellipse(cx, cy - sc * 17, sc * 7, sc * 2, 0, 0, Math.PI * 2); g.stroke();
    // 여신 (AetherAI 캐릭터 #20)
    if (ART.aether) { const k = 20, sx = (k % 8) * 32, sy = Math.floor(k / 8) * 32; g.drawImage(ART.aether, sx, sy, 32, 32, Math.round(cx - 16 * sc), Math.round(cy - 18 * sc), 32 * sc, 32 * sc); }
    // 반짝이
    for (let i = 0; i < 10; i++) { const a = t * 0.8 + i * 0.63, r = sc * (22 + 4 * Math.sin(t + i)); g.fillStyle = '#fff6c8'; g.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * 0.7), sc, sc); }
    g.restore();
    if (OP.flash) { const k = Math.min(1, (performance.now() - OP.flash) / 400); g.fillStyle = `rgba(255,255,255,${1 - k})`; g.fillRect(0, 0, W2, H2); }
  }

  // ------------------------------------------------------------ 시작
  function setupDoomCard() {
    const date = 13 + DAY;
    if (!DOOM) {
      $('doomL').textContent = '';
      $('doomD').textContent = `${DAY}일차`;
      $('doomR').textContent = `12/${date} · ${ONLINE ? SLOT_NAME[SLOT] : PHASE}`;
      $('doomBar').hidden = true;
    } else {
      $('doomL').textContent = '';
      $('doomD').innerHTML = `${DAY}일차 <small class="doomTag">☄ 멸망 ${DAY >= LAST_DAY ? 'D-Day' : `D-${LAST_DAY - DAY}`}</small>`; // 선포 뒤엔 일차 옆에 작게만
      $('doomR').textContent = `12/${date} · ${SLOT_NAME[SLOT]}`;
      $('doomFill').style.width = `${Math.round((DAY - DOOM_DAY + 1) / (LAST_DAY - DOOM_DAY + 1) * 100)}%`;
      $('doomBar').hidden = true;
    }
  }

  Promise.all([loadWorld(), loadArt()]).then(([data]) => {
    setupWorld(data);
    buildBaseSheet();
    buildRooms();
    buildMapImage();
    spawnBots();
    resize();
    goHome();
    $('toast').hidden = true;
    setupDoomCard();
    renderInv();
    // 온라인: 서버가 내 자리를 알려줄 때까지 로딩 화면을 유지 → 자리로 옮긴 뒤 끔 (수도에 잠깐 보였다가 순간이동하는 것 방지)
    if (ONLINE) { $('loadingText').textContent = '내 자리로 가는 중…'; $('loadingSub').textContent = '서버에 접속하고 있어요'; setTimeout(hideLoading, 12000); startOnline(); }
    else { needFound = true; hideLoading(); }
    if (ONLINE && /[?&]edit=1/.test(location.search)) setTimeout(startEditor, 1200);
    if (DAY === 5) setTimeout(() => toast('신들이 선포했다: 12월 28일, 균열이 열리고 몬스터가 쏟아진다.'), 600);
    requestAnimationFrame((n) => { last = n; frame(n); });
  }).catch((err) => {
    $('loadingText').textContent = '지도를 불러오지 못했어요'; console.error('init', err && err.stack);
    $('loadingSub').textContent = err.message;
  });
})();
