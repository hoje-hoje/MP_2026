// 몬스터 그림 (12/10 밤 11) — 전부 코드로 직접 그림 (다른 그림에서 가져온 것 없음)
// 동글동글한 모양 + 진한 테두리(#2b2340) · 크기는 rules.js MOBS.look.sz · 발 위치(X, Y)가 기준
// MPMobArt.draw(g, k, X, Y, o) : o = { t 초, dir -1|1, moving, atk 0~1 (때리는 동작), hit 0~1 (맞은 반짝), face, seed }
// MPMobArt.icon(g, k, W, H) : 전리품 칸 그림
(function () {
  const OUT = '#2b2340';
  const mix = (a, b, k) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
  const dark = (c, k = 0.35) => mix(c, '#1a1030', k);
  function ell(g, x, y, rx, ry, fill, line = OUT, lw = 2) { g.beginPath(); g.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { g.lineWidth = lw; g.strokeStyle = line; g.stroke(); } }
  function eyes(g, x, y, gap, r, o = {}) { // 눈 두 개 (흰 반짝 점)
    for (const s of [-1, 1]) { const ex = x + s * gap; if (o.white) ell(g, ex, y, r * 1.5, r * 1.6, '#ffffff', OUT, 1.2); ell(g, ex + (o.look || 0), y + (o.white ? 0.5 : 0), r, r * (o.tall || 1.15), o.c || OUT, null); g.fillStyle = '#ffffff'; g.fillRect(Math.round(ex + (o.look || 0) - r * 0.5), Math.round(y - r * 0.7), Math.max(1, Math.round(r * 0.6)), Math.max(1, Math.round(r * 0.6))); }
  }
  function mouth(g, x, y, w, open) { g.lineWidth = 1.6; g.strokeStyle = OUT; g.beginPath(); if (open > 0.15) { g.fillStyle = '#5a1a2a'; g.ellipse(x, y + open * 2, w * 0.6, Math.max(1, open * 4), 0, 0, Math.PI * 2); g.fill(); g.stroke(); } else { g.arc(x, y - w * 0.3, w * 0.5, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke(); } }
  const B = {}; // 몸 모양마다 그리기 (r = 기본 반지름 px)
  B.blob = (g, L, r, o) => { const sq = o.moving ? Math.sin(o.t * 12) * 0.12 : Math.sin(o.t * 3) * 0.05, w = r * (1.1 + sq), h = r * (0.95 - sq), cy = -h; // 젤리: 통통 튀기
    g.beginPath(); g.moveTo(-w, 0); g.bezierCurveTo(-w, -h * 1.9, w, -h * 1.9, w, 0); g.closePath(); g.fillStyle = o.c; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
    ell(g, -w * 0.4, cy - h * 0.35, w * 0.25, h * 0.18, o.c2, null); ell(g, w * 0.45, cy * 0.4, w * 0.08, h * 0.08, '#ffffff', null);
    eyes(g, w * 0.05 * o.dir, cy + h * 0.15, w * 0.32, r * 0.13); mouth(g, w * 0.05 * o.dir, cy + h * 0.55, r * 0.35, o.atk); };
  B.mush = (g, L, r, o) => { const bob = o.moving ? Math.abs(Math.sin(o.t * 10)) * 2 : 0; // 버섯: 갓 + 기둥 얼굴
    g.fillStyle = o.c2; g.beginPath(); g.roundRect(-r * 0.55, -r * 1.2 - bob, r * 1.1, r * 1.2, r * 0.35); g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
    g.beginPath(); g.ellipse(0, -r * 1.15 - bob, r * 1.15, r * 0.85, 0, Math.PI, 0); g.closePath(); g.fillStyle = o.c; g.fill(); g.stroke();
    for (const [x, y, s] of [[-0.55, -1.45, 0.2], [0.15, -1.75, 0.16], [0.6, -1.35, 0.14]]) ell(g, x * r, y * r - bob, s * r, s * r * 0.85, '#fff4e8', null);
    eyes(g, 0.08 * r * o.dir, -r * 0.62 - bob, r * 0.24, r * 0.1); mouth(g, 0.08 * r * o.dir, -r * 0.32 - bob, r * 0.25, o.atk); };
  B.bat = (g, L, r, o) => { const fy = -r * 2.2 + Math.sin(o.t * 5 + o.seed) * 4, fl = Math.sin(o.t * 20 + o.seed); // 박쥐: 날갯짓
    ell(g, 0, -2, r * 0.6, r * 0.2, 'rgba(0,0,0,0.18)', null);
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.4, fy); g.quadraticCurveTo(s * r * 1.5, fy - r * (0.9 * fl + 0.2), s * r * 1.9, fy + r * 0.1 * fl); g.quadraticCurveTo(s * r * 1.3, fy + r * 0.25, s * r * 1.1, fy + r * 0.5); g.quadraticCurveTo(s * r * 0.8, fy + r * 0.2, s * r * 0.4, fy + r * 0.35); g.closePath(); g.fillStyle = o.c2; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke(); }
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.15, fy - r * 0.5); g.lineTo(s * r * 0.45, fy - r * 1.05); g.lineTo(s * r * 0.55, fy - r * 0.35); g.closePath(); g.fillStyle = o.c; g.fill(); g.stroke(); }
    ell(g, 0, fy, r * 0.62, r * 0.6, o.c); eyes(g, r * 0.06 * o.dir, fy - r * 0.08, r * 0.22, r * 0.1, { c: '#ff5a6e' }); g.fillStyle = '#fff'; g.fillRect(-r * 0.18, fy + r * 0.22, r * 0.1, r * 0.18); g.fillRect(r * 0.08, fy + r * 0.22, r * 0.1, r * 0.18); };
  B.hedge = (g, L, r, o) => { const bob = o.moving ? Math.abs(Math.sin(o.t * 11)) * 1.5 : 0, d = o.dir; // 고슴도치: 둥근 가시 등
    g.fillStyle = dark(o.c, 0.45); for (let i = 0; i < 9; i++) { const a = Math.PI * (1.05 + i * 0.11), x = Math.cos(a) * r * 1.05 - d * r * 0.15, y = -r * 0.7 + Math.sin(a) * r * 0.85 - bob; g.beginPath(); g.moveTo(x - Math.sin(a) * 4, y + Math.cos(a) * 4); g.lineTo(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45); g.lineTo(x + Math.sin(a) * 4, y - Math.cos(a) * 4); g.fill(); }
    g.beginPath(); g.ellipse(-d * r * 0.15, -r * 0.62 - bob, r * 1.0, r * 0.72, 0, Math.PI, 0); g.lineTo(r * 0.85 - d * r * 0.15, -bob); g.lineTo(-r * 1.15 - d * r * 0.15, -bob); g.closePath(); g.fillStyle = o.c; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
    ell(g, d * r * 0.62, -r * 0.42 - bob, r * 0.45, r * 0.38, o.c2); ell(g, d * r * 1.02, -r * 0.42 - bob, r * 0.1, r * 0.09, OUT, null); ell(g, d * r * 0.6, -r * 0.55 - bob, r * 0.08, r * 0.1, OUT, null); };
  B.boar = (g, L, r, o) => { const st = o.moving ? Math.sin(o.t * 14) * 2 : 0, d = o.dir; // 멧돼지: 통통 몸 + 엄니
    g.fillStyle = dark(o.c, 0.5); for (const [x, s] of [[-0.6, 1], [-0.2, -1], [0.3, 1], [0.65, -1]]) g.fillRect(x * r * d - 3, -r * 0.45, 6, r * 0.45 + st * s * 0.5);
    ell(g, 0, -r * 0.75, r * 1.05, r * 0.68, o.c); ell(g, -d * r * 0.2, -r * 1.05, r * 0.55, r * 0.22, mix(o.c, '#ffffff', 0.18), null);
    g.beginPath(); g.moveTo(d * r * 0.25, -r * 1.3); g.lineTo(d * r * 0.45, -r * 1.7); g.lineTo(d * r * 0.6, -r * 1.25); g.closePath(); g.fillStyle = dark(o.c, 0.2); g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
    ell(g, d * r * 0.95, -r * 0.7, r * 0.3, r * 0.26, '#f0a0a8'); ell(g, d * r * 0.88, -r * 0.7, 1.4, 2, OUT, null); ell(g, d * r * 1.04, -r * 0.7, 1.4, 2, OUT, null);
    g.beginPath(); g.moveTo(d * r * 0.72, -r * 0.5); g.quadraticCurveTo(d * r * 0.85, -r * 0.2, d * r * 1.05, -r * 0.35); g.lineWidth = 3; g.strokeStyle = '#fff8e8'; g.stroke();
    eyes(g, d * r * 0.55, -r * 1.0, r * 0.001, r * 0.11); };
  B.ghost = (g, L, r, o) => { const fy = Math.sin(o.t * 3 + o.seed) * 3 - r * 0.5, wv = o.t * 6; // 유령: 물결 꼬리 · 반투명
    ell(g, 0, -2, r * 0.7, r * 0.22, 'rgba(0,0,0,0.16)', null); const a0 = g.globalAlpha; g.globalAlpha = a0 * 0.88;
    g.beginPath(); g.moveTo(-r, fy - r * 0.6); g.arc(0, fy - r * 0.95, r, Math.PI, 0); g.lineTo(r, fy + r * 0.2);
    for (let i = 0; i <= 4; i++) { const x = r - (i * 2 * r) / 4, y = fy + r * 0.2 + Math.sin(wv + i * 1.6) * r * 0.18 + (i % 2 ? r * 0.18 : 0); g.lineTo(x, y); }
    g.closePath(); g.fillStyle = o.c; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke(); g.globalAlpha = a0;
    ell(g, -r * 0.4, fy - r * 1.35, r * 0.22, r * 0.14, o.c2, null);
    eyes(g, r * 0.1 * o.dir, fy - r * 0.95, r * 0.32, r * 0.14, { tall: 1.5 }); mouth(g, r * 0.1 * o.dir, fy - r * 0.45, r * 0.28, Math.max(0.3, o.atk)); };
  B.golem = (g, L, r, o) => { const st = o.moving ? Math.sin(o.t * 7) * 2 : 0, sw = o.atk * r * 0.5, d = o.dir, el = L.el; // 골렘: 둥근 바위 몸 · 큰 팔
    g.fillStyle = dark(o.c, 0.4); for (const s of [-1, 1]) { g.beginPath(); g.roundRect(s * r * 0.45 - r * 0.25, -r * 0.5, r * 0.5, r * 0.5 + st * s, r * 0.18); g.fill(); }
    g.beginPath(); g.roundRect(-r * 0.95, -r * 1.75, r * 1.9, r * 1.4, r * 0.55); g.fillStyle = o.c; g.fill(); g.lineWidth = 2.4; g.strokeStyle = OUT; g.stroke();
    ell(g, -r * 0.35, -r * 1.45, r * 0.42, r * 0.16, o.c2, null);
    for (const s of [-1, 1]) { const ax = s * r * 1.15 + (s === d ? d * sw : 0), ay = -r * 0.95 - (s === d ? sw * 0.8 : 0); ell(g, ax, ay, r * 0.38, r * 0.48, mix(o.c, '#000000', 0.1)); }
    ell(g, d * r * 0.08, -r * 2.05, r * 0.55, r * 0.45, o.c); const gl = el === 'ice' ? '#bff4ff' : el === 'earth' ? '#ffb347' : '#ffe066';
    for (const s of [-1, 1]) ell(g, d * r * 0.08 + s * r * 0.2, -r * 2.05, r * 0.09, r * 0.07, gl, null);
    if (el === 'ice') { g.fillStyle = '#e8fbff'; for (const [x, h] of [[-0.6, 0.6], [-0.15, 0.85], [0.35, 0.7]]) { g.beginPath(); g.moveTo(x * r - r * 0.13, -r * 1.68); g.lineTo(x * r, -r * 1.68 - h * r * 0.55); g.lineTo(x * r + r * 0.13, -r * 1.68); g.closePath(); g.fill(); g.lineWidth = 1.5; g.stroke(); } }
    if (el === 'earth') { g.fillStyle = '#5fbf5a'; for (const x of [-0.5, 0.1, 0.55]) ell(g, x * r, -r * 1.73, r * 0.16, r * 0.08, '#5fbf5a', null); } };
  B.eye = (g, L, r, o) => { const fy = -r * 1.7 + Math.sin(o.t * 2.5 + o.seed) * 4, lk = o.dir * r * 0.18; // 떠도는 눈알: 촉수
    ell(g, 0, -2, r * 0.7, r * 0.2, 'rgba(0,0,0,0.16)', null);
    for (let i = 0; i < 4; i++) { const x = (i - 1.5) * r * 0.35; g.beginPath(); g.moveTo(x, fy + r * 0.6); g.quadraticCurveTo(x + Math.sin(o.t * 5 + i) * 6, fy + r * 1.1, x + Math.sin(o.t * 5 + i + 1) * 5, fy + r * 1.45); g.lineWidth = 3; g.strokeStyle = dark(o.c2, 0.3); g.stroke(); }
    ell(g, 0, fy, r * 0.95, r * 0.9, o.c, OUT, 2.4); ell(g, lk, fy, r * 0.5, r * 0.5, o.c2, OUT, 1.5); ell(g, lk * 1.15, fy, r * 0.22, r * (0.24 + o.atk * 0.1), OUT, null); ell(g, lk - r * 0.15, fy - r * 0.18, r * 0.1, r * 0.1, '#ffffff', null);
    g.beginPath(); g.ellipse(0, fy, r * 0.95, r * 0.9, 0, Math.PI * 1.08, Math.PI * 1.92); g.lineWidth = 2; g.strokeStyle = dark(o.c, 0.25); g.stroke(); };
  B.beetle = (g, L, r, o) => { const st = o.moving ? Math.sin(o.t * 16) * 2.5 : 0, d = o.dir; // 뿔 딱정벌레
    g.strokeStyle = OUT; g.lineWidth = 2; for (const [x, s] of [[-0.5, 1], [0, -1], [0.5, 1]]) for (const k of [-1, 1]) { g.beginPath(); g.moveTo(x * r, -r * 0.45); g.lineTo(x * r + st * s * k, -r * 0.45 + k * r * 0.4); g.stroke(); }
    ell(g, d * r * 0.95, -r * 0.62, r * 0.38, r * 0.34, '#2b2340'); g.beginPath(); g.moveTo(d * r * 1.15, -r * 0.8); g.quadraticCurveTo(d * r * 1.55, -r * 1.2, d * r * 1.4, -r * 1.55); g.lineWidth = 3.5; g.strokeStyle = dark(o.c, 0.55); g.stroke();
    ell(g, -d * r * 0.1, -r * 0.7, r * 0.95, r * 0.68, o.c, OUT, 2.4); g.beginPath(); g.moveTo(d * r * 0.65, -r * 0.7); g.lineTo(-d * r * 1.0, -r * 0.7); g.lineWidth = 1.6; g.strokeStyle = dark(o.c, 0.5); g.stroke();
    ell(g, -d * r * 0.25, -r * 1.0, r * 0.4, r * 0.14, o.c2, null); ell(g, d * r * 1.05, -r * 0.7, r * 0.08, r * 0.08, '#ffd34d', null); };
  B.plant = (g, L, r, o) => { const sw = Math.sin(o.t * 2 + o.seed) * r * 0.12, op = Math.max(o.atk, 0.15 + Math.sin(o.t * 3) * 0.08), d = o.dir; // 식인꽃: 제자리 · 입 쩍
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * r * 0.55, -r * 0.25, r * 0.6, r * 0.22, s * -0.4, 0, Math.PI * 2); g.fillStyle = o.c; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke(); }
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(sw * 2, -r * 0.9, sw + d * r * 0.25, -r * 1.55); g.lineWidth = 5; g.strokeStyle = OUT; g.stroke(); g.lineWidth = 3; g.strokeStyle = dark(o.c, 0.1); g.stroke();
    const hx = sw + d * r * 0.25, hy = -r * 1.95; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + o.t * 0.4; ell(g, hx + Math.cos(a) * r * 0.62, hy + Math.sin(a) * r * 0.62, r * 0.32, r * 0.26, o.c2); }
    ell(g, hx, hy, r * 0.62, r * 0.6, mix(o.c2, '#ffffff', 0.25)); g.beginPath(); g.ellipse(hx + d * r * 0.1, hy + r * 0.05, r * 0.42, r * (0.12 + op * 0.4), 0, 0, Math.PI * 2); g.fillStyle = '#5a1a2a'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
    g.fillStyle = '#ffffff'; for (const s of [-1, 0, 1]) { g.beginPath(); g.moveTo(hx + d * r * 0.1 + s * r * 0.18 - 3, hy + r * 0.05 - r * (0.12 + op * 0.4)); g.lineTo(hx + d * r * 0.1 + s * r * 0.18, hy + r * 0.05 - r * (op * 0.4 - 0.05)); g.lineTo(hx + d * r * 0.1 + s * r * 0.18 + 3, hy + r * 0.05 - r * (0.12 + op * 0.4)); g.fill(); } };
  B.turtle = (g, L, r, o) => { const st = o.moving ? Math.sin(o.t * 6) * 1.5 : 0, d = o.dir; // 수정 거북: 반짝이는 등껍질
    ell(g, d * r * 1.05, -r * 0.45 - st * 0.3, r * 0.32, r * 0.28, mix(o.c, '#8a7a5a', 0.6)); ell(g, d * r * 1.18, -r * 0.52, r * 0.06, r * 0.07, OUT, null);
    for (const [x, s] of [[-0.6, 1], [0.55, -1]]) ell(g, x * r, -r * 0.15 + st * s, r * 0.25, r * 0.18, mix(o.c, '#8a7a5a', 0.6));
    g.beginPath(); g.ellipse(-d * r * 0.05, -r * 0.35, r * 1.0, r * 0.95, 0, Math.PI, 0); g.closePath(); g.fillStyle = o.c; g.fill(); g.lineWidth = 2.4; g.strokeStyle = OUT; g.stroke();
    const tw = 0.5 + Math.sin(o.t * 4 + o.seed) * 0.5; for (const [x, y, s] of [[-0.45, -0.75, 0.3], [0.2, -0.95, 0.34], [0.55, -0.55, 0.24], [-0.1, -0.5, 0.22]]) { g.beginPath(); g.moveTo(x * r, y * r - s * r); g.lineTo(x * r + s * r * 0.7, y * r); g.lineTo(x * r, y * r + s * r * 0.6); g.lineTo(x * r - s * r * 0.7, y * r); g.closePath(); g.fillStyle = mix(o.c2, '#ffffff', tw * 0.4); g.fill(); g.lineWidth = 1.2; g.stroke(); } };
  B.wisp = (g, L, r, o) => { const fy = Math.sin(o.t * 2 + o.seed) * 4, fl = (k) => Math.sin(o.t * 9 + k) * r * 0.08; // 불꽃 정령: 너울거리는 불
    ell(g, 0, -2, r * 0.8, r * 0.22, 'rgba(255,120,40,0.25)', null);
    const flame = (s, col, line) => { g.beginPath(); g.moveTo(0, fy - r * 2.7 * s + fl(1)); g.bezierCurveTo(r * 0.5 * s + fl(2), fy - r * 1.9 * s, r * 1.0 * s, fy - r * 1.3 * s, r * 0.85 * s, fy - r * 0.75 * s); g.bezierCurveTo(r * 0.7 * s, fy - r * 0.2 * s, -r * 0.7 * s, fy - r * 0.2 * s, -r * 0.85 * s, fy - r * 0.75 * s); g.bezierCurveTo(-r * 1.0 * s, fy - r * 1.3 * s, -r * 0.4 * s + fl(3), fy - r * 1.8 * s, 0, fy - r * 2.7 * s + fl(1)); g.closePath(); g.fillStyle = col; g.fill(); if (line) { g.lineWidth = 2.4; g.strokeStyle = line; g.stroke(); } };
    flame(1, o.c, OUT); flame(0.62, o.c2, null); eyes(g, o.dir * r * 0.06, fy - r * 0.95, r * 0.28, r * 0.12); mouth(g, o.dir * r * 0.06, fy - r * 0.55, r * 0.3, Math.max(0.35, o.atk)); };
  B.bird = (g, L, r, o) => { const fy = -r * 1.9 + Math.sin(o.t * 3 + o.seed) * 5, fl = Math.sin(o.t * 9 + o.seed), d = o.dir; // 바람 거대새: 큰 날개
    ell(g, 0, -2, r * 0.9, r * 0.24, 'rgba(0,0,0,0.16)', null);
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * r * 0.4, fy - r * 0.2); g.quadraticCurveTo(s * r * 1.4, fy - r * (1.1 * fl + 0.3), s * r * 2.0, fy - r * 0.3 * fl); g.quadraticCurveTo(s * r * 1.5, fy + r * 0.3, s * r * 0.5, fy + r * 0.35); g.closePath(); g.fillStyle = o.c; g.fill(); g.lineWidth = 2.2; g.strokeStyle = OUT; g.stroke();
      g.beginPath(); g.moveTo(s * r * 0.8, fy + r * 0.05 - r * 0.3 * fl * 0.5); g.quadraticCurveTo(s * r * 1.3, fy - r * 0.25 * fl, s * r * 1.75, fy - r * 0.25 * fl); g.lineWidth = 1.5; g.strokeStyle = o.c2; g.stroke(); }
    for (const s of [-1, 0, 1]) ell(g, -d * r * 0.85, fy + s * r * 0.2, r * 0.35, r * 0.12, dark(o.c, 0.2));
    ell(g, 0, fy, r * 0.8, r * 0.75, o.c, OUT, 2.4); ell(g, d * r * 0.1, fy + r * 0.2, r * 0.45, r * 0.38, o.c2, null);
    g.beginPath(); g.moveTo(d * r * 0.6, fy - r * 0.25); g.lineTo(d * r * 1.15, fy - r * 0.05); g.lineTo(d * r * 0.6, fy + r * 0.12); g.closePath(); g.fillStyle = '#ffb347'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = OUT; g.stroke();
    eyes(g, d * r * 0.35, fy - r * 0.32, r * 0.001, r * 0.12); };
  function draw(g, k, X, Y, o) {
    const M = (window.MPRules && MPRules.MOBS[k]) || null; if (!M) return; const L = M.look, r = 13 * (L.sz || 1), hit = o.hit || 0;
    const st = { t: o.t || 0, dir: o.dir < 0 ? -1 : 1, moving: !!o.moving, atk: o.atk || 0, seed: o.seed || 0, c: hit > 0.5 ? '#ffffff' : L.c, c2: hit > 0.5 ? '#ffffff' : L.c2 };
    g.save(); g.translate(Math.round(X), Math.round(Y)); const lean = o.atk ? o.atk * 0.12 * st.dir : 0; if (lean) g.transform(1, 0, -lean, 1, 0, 0);
    if (!M.fly) ell(g, 0, 0, r * 0.95, r * 0.28, 'rgba(0,0,0,0.22)', null);
    (B[L.body] || B.blob)(g, L, r, st); g.restore();
  }
  function icon(g, k, W, H) { // 전리품 그림: 그 몬스터를 작게 (보스는 보석처럼 빛남)
    const M = (window.MPRules && MPRules.MOBS[k]) || null; if (!M) return; const L = M.look, sz = L.sz || 1, kk = Math.min(W, H) / (34 * Math.max(1, sz * 0.85));
    if (M.tier >= 3) { const gr = g.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, Math.min(W, H) / 2); gr.addColorStop(0, M.tier >= 4 ? 'rgba(255,224,102,0.55)' : 'rgba(200,170,255,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); }
    g.save(); g.translate(W / 2, H * 0.5 + 13 * sz * kk * (M.fly ? 1.4 : 0.9)); g.scale(kk, kk); (B[L.body] || B.blob)(g, L, 13 * sz, { t: 0.4, dir: 1, moving: false, atk: 0, seed: 1, c: L.c, c2: L.c2 }); g.restore();
  }
  window.MPMobArt = { draw, icon };
})();
