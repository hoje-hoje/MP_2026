/* MP 2026 게임 규칙 (나라 · 영토 · 블로토 전투)
 * 서버(Node)와 브라우저(오프라인 미리보기)가 같은 코드를 쓴다.
 *   Node:    const { World } = require('../client/rules.js')
 *   브라우저: window.MPRules.World
 * 상태(state)는 JSON 그대로 저장할 수 있는 순수 데이터다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MPRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 기본 수치 (docs/GAME_DESIGN.md 10장)
  // 건축물 목록: 종류(cat)마다 효과가 같고, 테마는 모양만 다름. 바닥 = 우리 국민 1.5배 빠름 · 벽/기둥 = 다른 나라 사람 막음(내구도) · 장식 = 밟고 지나감 · 덫
  const THEMES = { heaven: '천상', forest: '숲', winter: '겨울', stone: '돌' };
  const BUILD = [
    ['f_gold', 'floor', 'heaven', '황금 대리석'], ['f_cloud', 'floor', 'heaven', '구름 바닥'], ['f_sky', 'floor', 'heaven', '하늘 융단'], ['f_amethyst', 'floor', 'heaven', '자수정 타일'],
    ['f_wood', 'floor', 'forest', '나무 판자'], ['f_moss', 'floor', 'forest', '이끼 돌길'],
    ['f_ice', 'floor', 'winter', '얼음 바닥'], ['f_snow', 'floor', 'winter', '눈 벽돌'],
    ['f_stone', 'floor', 'stone', '돌 바닥'], ['f_brick', 'floor', 'stone', '붉은 벽돌'], ['f_sand', 'floor', 'stone', '모래 타일'],
    ['w_marble', 'wall', 'heaven', '대리석 벽'], ['p_marble', 'wall', 'heaven', '황금 기둥'],
    ['w_fence', 'wall', 'forest', '나무 울타리'], ['p_wood', 'wall', 'forest', '통나무 기둥'],
    ['w_ice', 'wall', 'winter', '얼음 벽'], ['p_ice', 'wall', 'winter', '얼음 기둥'],
    ['w_brick', 'wall', 'stone', '벽돌 방벽'], ['p_stone', 'wall', 'stone', '돌 기둥'],
    ['d_lantern', 'deco', 'heaven', '빛 수정 등불'], ['d_urn', 'deco', 'heaven', '꽃 화분'],
    ['d_flower', 'deco', 'forest', '꽃밭'], ['d_mush', 'deco', 'forest', '버섯'],
    ['d_snowman', 'deco', 'winter', '눈사람'], ['d_crystal', 'deco', 'winter', '얼음 수정'],
    ['d_torch', 'deco', 'stone', '횃불'], ['d_campfire', 'deco', 'forest', '모닥불'],
    ['trap', 'trap', 'stone', '덫'],
  ].map(([id, cat, theme, name]) => ({ id, cat, theme, name }));
  // 농사: 작물 (실제 시간으로 자람 · 수로 2칸 안이면 20% 빨리 · 비료 주면 남은 시간 절반)
  const CROPS = {
    wheat: { name: '밀', seed: 10, min: 20, yield: 2, sell: 15 },
    carrot: { name: '당근', seed: 20, min: 40, yield: 2, sell: 25 },
    potato: { name: '감자', seed: 30, min: 60, yield: 3, sell: 20 },
    berry: { name: '딸기', seed: 50, min: 120, yield: 3, sell: 40 },
    pumpkin: { name: '호박', seed: 80, min: 240, yield: 1, sell: 250 },
  };
  // 낚시: 물고기 (w = 잡힐 무게, 비 오면 귀한 것(rare)이 1.5배)
  const FISH = {
    crucian: { name: '붕어', w: 34, sell: 3 }, carp: { name: '잉어', w: 22, sell: 6 }, trout: { name: '송어', w: 14, sell: 10 },
    clown: { name: '흰동가리', w: 8, sell: 5 }, puffer: { name: '복어', w: 7, sell: 7 }, tang: { name: '블루탱', w: 7, sell: 8 }, loach: { name: '메기', w: 6, sell: 6 }, eel: { name: '뱀장어', w: 6, sell: 8 },
    blackfish: { name: '흑돔', w: 5, sell: 9 }, tuna: { name: '참치', w: 4, sell: 12 }, seahorse: { name: '해마', w: 4, sell: 12 }, starfish: { name: '불가사리', w: 4, sell: 10 },
    crab: { name: '대게', w: 3, sell: 16 }, piranha: { name: '피라냐', w: 3, sell: 14 }, betta: { name: '베타', w: 3, sell: 16 },
    salmon: { name: '연어', w: 8, sell: 15, rare: 1 }, goldcarp: { name: '황금 잉어', w: 2.5, sell: 60, rare: 1, gold: 1 }, turtle: { name: '황금 거북', w: 1.2, sell: 45, rare: 1, gold: 1 },
    axolotl: { name: '황금 우파루파', w: 1, sell: 55, rare: 1, gold: 1 }, legend: { name: '전설의 하늘청새치', w: 0.6, sell: 150, rare: 1, gold: 1 },
  };
  const TOOLS = { pick: { name: '곡괭이', price: 300, use: '금광·산 캐기' }, axe: { name: '나무도끼', price: 150, use: '나무 베기' }, rod: { name: '낚싯대', price: 200, use: '낚시' }, shovel: { name: '삽', price: 150, use: '씨앗 심기·수확' }, hoe: { name: '괭이', price: 150, use: '우리 땅 풀밭을 경작지로' }, can: { name: '물뿌리개', price: 120, use: '밭·묘목에 물 주기 (물가에서 채움)' } };
  // 텃밭: 괭이로 일군 경작지 · 물뿌리개 · 묘목(나무 베면 가끔 나옴 → 경작지에 심으면 나무로 자람)
  const GARDEN = { tillSec: 1.2, treeMin: 60, waterCut: 0.3, wetMin: 30, canMax: 10, saplingChance: 0.35, treeWood: 3 }; // 작업 도구: 사람마다 하나씩 (내 코인 = 개인 지갑으로 삼)
  for (const [k, f] of Object.entries(FISH)) BUILD.push({ id: 'fi_' + k, cat: 'crop', theme: 'stone', name: f.name, sell: f.sell, fish: k });
  BUILD.push({ id: 'b_wood', cat: 'bridge', theme: 'forest', name: '나무 다리', price: 25 }, { id: 'b_stone', cat: 'bridge', theme: 'stone', name: '돌 다리', price: 25 });
  BUILD.push({ id: 'farm', cat: 'farm', theme: 'forest', name: '밭', price: 10 }, { id: 'canal', cat: 'water', theme: 'stone', name: '수로', price: 15 }, { id: 'fert', cat: 'fert', theme: 'forest', name: '비료', price: 40 });
  for (const [k, c] of Object.entries(CROPS)) BUILD.push({ id: 's_' + k, cat: 'seed', theme: 'forest', name: c.name + ' 씨앗', price: c.seed, crop: k }, { id: 'p_' + k, cat: 'crop', theme: 'forest', name: c.name, sell: c.sell, crop: k });
  const BUILD_BY = Object.fromEntries(BUILD.map((b) => [b.id, b]));
  const LEGACY_FLOOR = ['f_stone', 'f_wood', 'f_brick', 'f_sand', 'f_sky', 'f_amethyst']; // 예전 바닥 색 번호 → 디자인
  function normItems(items) { const o = {}; for (const [k, v] of Object.entries(items || {})) { const id = k === 'floor' ? 'f_stone' : k === 'wall' ? 'w_brick' : k; if (BUILD_BY[id] && v > 0) o[id] = (o[id] || 0) + v; } return o; }
  function tileItem(e) { return !e ? null : e.id || (e.k === 'floor' ? LEGACY_FLOOR[e.c | 0] || 'f_stone' : e.k === 'wall' ? 'w_brick' : null); }
  const NUM = {
    startArmy: 50, startCoin: 0, /* 나라 코인 없음 */
    maxDeclare: 2,                 // 하룻밤 선전포고 최대
    maxMembers: 6,                 // 나라 인원 최대
    // 영역전 (블로토) — 규칙서 16장
    minFrontPct: 0.2,              // 모든 전선에 (보낸 병력 ÷ 전선 수)의 20% 이상
    defBonus: 1.1,                 // 방어 병력 1.1배, 같으면 방어 승
    loserSurvive: 0.2,             // 진 전선은 20%만 살아 돌아옴 (이긴 쪽은 란체스터 √(이긴² − 진²))
    lootPct: 0.1,                  // 걸린 재료 중 공격팀이 가져가는 몫 (나머지는 버려짐)
    prisonerPct: 0.1,              // 방어 승리: 공격팀이 잃은 병력의 10%를 포로로
    reinforcePct: 0.1,             // 공격팀 충원: 선전포고 병력의 10%까지 (모든 전선 합쳐)
    maxAttackers: 2,               // 한 전투 시간에 한 나라에 선전포고할 수 있는 나라 수
    capitalMoveCost: { stone: 40, wood: 40 }, capitalMoveCooldownH: 24, /* 천도: 저장소 재료 */ // 천도
    actionsPerDay: 10,             // 하루 행동력 (점령·퍼즐·수정 공격)
    // 수정 공격: 영토마다 제단 = 수정. 깨지면 그 영토를 잃음, 수도 수정이 깨지면 나라가 무너짐 (사람들은 유랑민)
    // 피해 주는 방법은 나중에 '수식 던전'으로 바뀜 (지금은 임시로 제단 퍼즐 · 맞히면 피해)
    crystal: { day: 3, hp: 100, capHp: 300, dmg: { sudoku: 50, slide: 35 }, regenPerH: 20, repair: 30 }, // repair: 우리 제단 문제를 맞히면 수정 +30
    puzzleArmy: 10,                // 우리 영토 제단 퍼즐 1문제 병력 (숫자는 나중에)
    maxMembersEarly: 6,            // 1~2일차 나라 인원 (3일차부터 제한 없음)
    claimPerDay: 5, claimFreeDay: 5, claimStartDay: 2, // 주인 없는 땅: 2일차부터, 하루 5곳, 5일차부터 제한 없음
    joinBanH: 24,                  // 나가거나 내보내진 사람은 24시간 동안 가입 불가
    sudokuSec: 240, slideSec: 180, sudokuGivens: 36, // 퍼즐 시간 제한(초), 스도쿠 쉬운 난이도(처음 보이는 칸 수)
    // 영지 (나라 공용 저장소)
    woodPerTree: 2,                // 나무 1그루 목재
    price: { floor: 20, wall: 60, deco: 30, trap: 150 }, // 건축 상점 가격 (코인, 1개 · 종류별로 같음, 테마는 모양만 다름)
    cropSellMe: 0.2, // 작물 판 값: 나라 80% · 판 사람 20% (내 코인). 물고기는 내 가방 → 100% 내 코인
    tradeSlots: 6, tradeTiles: 2,
    pal: { cost: { 1: { wood: 150, stone: 100 }, 2: { wood: 800, stone: 600, ore: 40 }, 3: { wood: 2000, stone: 1500, ore: 120 } } }, // 12/10 왕궁 짓기·키우기 (나라 저장소 재료) · 키울 땐 더 큰 크기가 전부 우리 땅이어야 함 (옆 땅을 먹어야 커짐)
    pvp: { on: false, hp: 100, /* on: false = 플레이어끼리 싸우기 꺼 둠 (나중에 싸움 방식 정하면 켬) */ respawnSec: 10, invMs: 3000, regenAfterMs: 6000, regen: 3, dropPct: 0.3, lootMin: 3, crit: 0.1 },
    dropMin: 60, // 땅에 떨어진 물건·보자기: 60분 뒤 사라짐 (12/8 대개편)
    weaponDay: 3, digCoin: 15, digPerDay: 40,
    maxAlly: 3, rainChance: 0.18, allyMeetTiles: 3,
    fishPerDay: 40, fishBite: [2.5, 6.5], fishRainK: 0.6, mineHoldMs: 2400,
    canalBoost: 0.8, canalRange: 2, maxFarms: 120, maxCanals: 60,
    buildHp: 100, hitDmg: 10, hitCdMs: 380, maxDeco: 80, // 벽·기둥 내구도: 한 번 때리면 −10 (E 꾹 = 0.4초마다)
    maxWalls: 60, maxTraps: 12,    // 나라당 설치 한도
    floorSpeed: 1.5,               // 우리 나라 바닥 위에서 빨라지는 배수
    chopHandSec: 4, regrowMin: 20, gatherSec: 0.8, // 맨손 나무 베기 4초 · 풀·꽃은 밤 12시·낮 12시에 다시 자람 (lastRegen)
    wallBreakSec: 5, chopSec: 2,   // 방벽 부수기·나무 베기 시간
    scoutHits: 10,                 // 적 수정을 이만큼 때리면 그 나라 병력이 보임
    scoutResetMin: 10,             // 10분 동안 다시 안 때리면 횟수 처음부터
    stealPct: 0.03, stealMax: { coin: 300, wood: 30 }, // 털기: 저장소 각 재료의 3%, 최대치 (숫자는 영지에서 다시)
    // 악명: 수정 1번 +10 (10번 = +100), 털기 +50, 체포하면 −20, 체포당하면 75%로
    notoriety: { hit: 10, steal: 50, arrest: -20, arrestedMul: 0.75 },
    // 악명 단계: 감옥 시간(분)·보석금·체포 보상금 (임시, 나중에 다시)
    notorietyTiers: [{ min: -1e9, jailMin: 60, bail: 500, bounty: 0 }, { min: 200, jailMin: 90, bail: 1000, bounty: 200 }, { min: 500, jailMin: 120, bail: 2000, bounty: 500 }],
    stealSec: 3, arrestJail: 3, jailMin: 60, // 훔치기 시간, 체포 스택 몇이면 감옥, 기본 감옥 시간(분)
    reinforce: 10, frontRange: 3.5, // 전선 근처(칸)에서 E 한 번에 충원하는 병력
  };
  // 저장소 모습 단계: 목재 500개 이상 → 2단계, 1000개 이상 → 3단계
  const storeLevel = (n) => ((n.wood || 0) >= 1000 ? 2 : (n.wood || 0) >= 500 ? 1 : 0);
  const T = { VOID: 0, GRASS: 1, FOREST: 2, SAND: 3, WATER: 4, MOUNTAIN: 5, HOLY: 6, WALL: 7 };
  function hash(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  // 나무가 있는 칸인지 (지형 값만 보고 정해짐 → 서버와 화면이 같은 결과)
  // 채집 재료 (내 가방 'm_…'). shared: 나라 저장소에 넣으면 쓰이는 이름 (건축 재료)
  const MATS = { m_stick: { name: '나뭇가지' }, m_stone: { name: '돌', shared: 'stone' }, m_fiber: { name: '잡초' }, m_thread: { name: '풀실' }, m_wood: { name: '목재', shared: 'wood' }, m_ore: { name: '철', shared: 'ore' }, m_flower: { name: '꽃' }, m_hide: { name: '가죽' }, m_sapling: { name: '묘목' } };
  // 땅에 난 풀·꽃 (화면에 그려지는 소품과 같은 규칙) → 채집하면 재료
  // 건축물은 나라 저장소 재료로 (나라 코인 없음). 씨앗·비료는 내 코인으로 사서 나라 저장소에
  const MAT_NAME = { wood: '목재', stone: '돌', ore: '철' };
  function costOf(b) { if (!b) return null; if (b.cat === 'seed' || b.cat === 'fert') return null;
    return { floor: b.theme === 'forest' ? { wood: 1 } : { stone: 1 }, wall: b.theme === 'forest' ? { wood: 3 } : { stone: 3 }, deco: { wood: 2 }, trap: { ore: 1, wood: 1 }, bridge: b.theme === 'stone' ? { stone: 3 } : { wood: 3 }, farm: { wood: 1 }, water: { stone: 2 } }[b.cat] || { wood: 2 }; }
  const costText = (c, n = 1) => Object.entries(c).map(([k, v]) => `${MAT_NAME[k]} ${v * n}`).join(' + ');
  // 작업대 만들기 목록 (재료는 내 가방). tool: 도구가 생김 / 나머지: 내 가방에 물건
  const RECIPES = [
    // 도구 (12/8 대개편): 어디서나 가방의 🔨 만들기로. 돌 도구 내구도 20 · 철 도구 40 (돌 자리에 철) · 지팡이 10
    { id: 'r_stick', cat: 'tool', name: '나뭇가지', out: 'm_stick', give: 4, desc: '목재 1개 → 나뭇가지 4개' },
    { id: 'r_thread', cat: 'tool', name: '풀실', out: 'm_thread', desc: '제작칸 아무 곳에 잡초 1개 → 풀실 1개' },
    { id: 't_axe', cat: 'tool', name: '돌 도끼', tool: 'axe', desc: '나무를 빨리 베고 목재를 많이 · 내구도 20' },
    { id: 't_pick', cat: 'tool', name: '돌 곡괭이', tool: 'pick', desc: '산 캐기 (돌 · 가끔 철) · 내구도 20' },
    { id: 't_shovel', cat: 'tool', name: '돌 삽', tool: 'shovel', desc: '작물 수확 · 내구도 20' },
    { id: 't_hoe', cat: 'tool', name: '돌 괭이', tool: 'hoe', desc: '우리 땅 풀밭을 경작지로 · 내구도 20' },
    { id: 't_rod', cat: 'tool', name: '낚싯대', tool: 'rod', desc: '물가에서 낚시 · 내구도 20' },
    { id: 't_axe2', cat: 'tool', name: '철 도끼', tool: 'axe', desc: '내구도 40' },
    { id: 't_pick2', cat: 'tool', name: '철 곡괭이', tool: 'pick', desc: '내구도 40' },
    { id: 't_shovel2', cat: 'tool', name: '철 삽', tool: 'shovel', desc: '내구도 40' },
    { id: 't_hoe2', cat: 'tool', name: '철 괭이', tool: 'hoe', desc: '내구도 40' },
    { id: 't_rod2', cat: 'tool', name: '철 낚싯대', tool: 'rod', desc: '내구도 40' },
    { id: 't_staff', cat: 'tool', name: '지팡이', tool: 'staff', desc: '들고 R → 마법 · 내구도 10' },
    { id: 'can', cat: 'tool', name: '물뿌리개', tool: 'can', mats: { m_stone: 4, m_ore: 1 }, desc: '밭·묘목에 물 주기 (한 번 = 남은 시간 30% 줄어요) · 물가에서 채워요' },
    { id: 'f_torch', cat: 'light', name: '횃불', mats: { m_wood: 1, m_fiber: 1 }, give: 2, desc: '밤에 들고 다니면 주변이 밝아요 (빛 시스템 때 켜짐)' },
    { id: 'f_campfire', cat: 'light', name: '모닥불', mats: { m_wood: 4, m_stone: 2 }, desc: '놓으면 둘레가 밝아요' },
    { id: 'f_lamp', cat: 'light', name: '가로등', mats: { m_ore: 1, m_wood: 2, m_fiber: 1 }, desc: '밤새 켜지는 등' },
    { id: 'f_chair', cat: 'furniture', name: '의자', mats: { m_wood: 4 } },
    { id: 'f_table', cat: 'furniture', name: '탁자', mats: { m_wood: 6 } },
    { id: 'f_chest', cat: 'furniture', name: '상자', mats: { m_wood: 8 } },
    { id: 'f_fence', cat: 'furniture', name: '울타리', mats: { m_wood: 2 }, give: 2 },
    { id: 'f_sign', cat: 'furniture', name: '표지판', mats: { m_wood: 3 } },
    { id: 'f_pot', cat: 'furniture', name: '꽃 화분', mats: { m_stone: 2, m_flower: 1 } },
    { id: 'f_rug', cat: 'furniture', name: '러그', mats: { m_fiber: 6, m_flower: 2 } },
  ];

  // ---------------------------------------------------------- 마법: 마법석 스킬 트리 (기본 6속성 + 숨은 4속성)
  const PAL = { POISON: ['#0c0614', '#24103a', '#3c1a5e', '#5a2a8a', '#7e3cb8', '#a85ee0', '#d49aff', '#f4e0ff'], SHADOW: ['#000000', '#07040c', '#120a1c', '#1e122c', '#2e1c40', '#4a3060', '#7a5a96', '#c0a8e0'], WATER: ['#0a1a3a', '#0e3a7a', '#1560b8', '#1e8ad8', '#3fb6f0', '#7fd8ff', '#c8f0ff', '#ffffff'], DARK: ['#05020c', '#14082a', '#2a1050', '#4a1c80', '#7a32b0', '#b060e0', '#e0b0ff'] };
  // [칸, 이름, pixelfx, 설명, 효과(eff), 색 바꾸기]  eff: 서버가 실제로 하는 일 (없으면 연출만)
  const MAGIC_BASE = [
    { id: 'nature', name: '자연', en: '대지·식물', hex: '#2ef07a', mat: { m_fiber: 1 }, n: [['t1', '꽃 피우기', 'nature/healing-bloom', '둘레 3×3 밭 작물이 빨리 자라요 (강화마다 더)', 'grow'], ['a', '덩굴 묶기', 'nature/root-snare', '침입자를 묶어요 (준비 중: 연출만)'], ['b', '바위 굴리기', 'nature/boulder', '바라보는 산 1칸을 곡괭이 없이 부숴요 · 돌 +2', 'boulder'], ['ult', '지진', 'nature/quake', '주변 산을 한꺼번에 부숴요 · 돌 많이', 'quake']] },
    { id: 'fire', name: '불', en: '불꽃', hex: '#ff3b4a', mat: { m_wood: 1 }, n: [['t1', '불씨', 'fire/torch', '30초 동안 내 둘레가 밝아져요', 'light'], ['a', '파이어볼', 'fire/fireball', '불덩이를 날려요 (나무 태우기는 준비 중)', null, null, 1], ['b', '화염 고리', 'fire/fire-ring', '내 둘레를 불꽃이 감싸요 (연출)'], ['ult', '메테오', 'fire/meteor', '하늘에서 운석이 떨어져요 (연출)']] },
    { id: 'bolt', name: '번개', en: '전기', hex: '#ffd23d', mat: { m_ore: 1 }, n: [['t1', '번쩍', 'lightning/zap-hit', '번쩍! 둘레를 밝게 비춰요'], ['a', '연쇄 번개', 'lightning/chain-lightning', '번개가 튀어요 (연출)', null, null, 1], ['b', '번개 공', 'lightning/ball-lightning', '머리 위에 번개 공 (연출)'], ['ult', '번개구름', 'lightning/storm-cloud', '먹구름에서 번개가 쏟아져요 (연출)']] },
    { id: 'wind', name: '바람', en: '하늘·공기', hex: '#9df5e4', mat: { m_fiber: 1, m_wood: 1 }, n: [['t1', '순풍', 'status/haste', '5초 동안 빨라져요 (강화마다 +1초)', 'speed'], ['a', '돌풍', 'explosions/smoke-bomb', '앞을 밀어내요 (연출)'], ['b', '나뭇잎 폭풍', 'nature/leaf-storm', '둘레 3칸의 풀·꽃을 한꺼번에 채집해요', 'gatherArea'], ['ult', '회오리', 'nature/tornado', '둘레 5칸의 풀·꽃을 휩쓸어 모아요', 'gatherBig']] },
    { id: 'holy', name: '빛', en: '신성', hex: '#fff3b0', mat: { m_flower: 1 }, n: [['t1', '회복', 'holy/heal', '물속 익사 카운트를 되돌리고 몸이 떠올라요', 'heal'], ['a', '보호막', 'holy/divine-shield', '보호막 (연출)'], ['b', '광역 회복', 'holy/heal-aoe', '주변 회복 (연출)'], ['ult', '부활', 'holy/resurrection', '쓰러진 팀원 일으키기 (준비 중)']] },
    { id: 'ice', name: '얼음', en: '냉기', hex: '#3fd6ff', mat: { fish: 1 }, n: [['t1', '서리', 'ice/snowflake-burst', '앞의 물 3칸을 10초 동안 얼려 건너요 (강화마다 +1칸)', 'freeze'], ['a', '얼음창', 'ice/ice-lance', '얼음 다리 6칸 30초', 'bridge', null, 1], ['b', '얼음 가시', 'ice/ice-spikes', '얼음 가시 (연출)'], ['ult', '눈보라', 'ice/blizzard-vortex', '눈보라 (연출)']] },
  ];
  const MAGIC_HIDDEN = [
    { id: 'water', name: '물', en: '흐르는 물', hex: '#3d8bff', req: ['fire', 'ice'], n: [['t1', '물방울', 'nature/acid-splash', '둘레 밭에 물을 줘요 (작물 빨리)', 'grow', PAL.WATER], ['a', '물대포', 'fire/flamethrower', '물을 뿜어요 (연출)', null, PAL.WATER, 1], ['b', '물의 고리', 'fire/fire-ring', '물의 고리 (연출)', null, PAL.WATER], ['ult', '해일', 'ice/blizzard-vortex', '큰 물결 (연출)', null, PAL.WATER]] },
    { id: 'poison', name: '독', en: '보라 독', hex: '#b45cff', req: ['nature', 'ice'], n: [['t1', '독 포자', 'nature/spore-burst', '포자 (연출)', null, PAL.POISON], ['a', '독구름', 'nature/poison-cloud', '독구름 (연출)', null, PAL.POISON], ['b', '산성 튀기기', 'nature/acid-splash', '바라보는 산 1칸을 녹여요', 'boulder', PAL.POISON], ['ult', '독 늪', 'nature/toxic-puddle', '독 늪 (연출)', null, PAL.POISON]] },
    { id: 'dark', name: '어둠', en: '검은 그림자', hex: '#1a1124', ring: '#8c78b0', req: ['holy', 'bolt', 'fire'], n: [['t1', '그림자', 'status/cursed', '그림자 (연출)', null, PAL.SHADOW], ['a', '영혼 흡수', 'spawn/soul-rise', '영혼 흡수 (연출)', null, PAL.SHADOW], ['b', '분해', 'spawn/disintegrate', '분해 (연출)', null, PAL.SHADOW], ['ult', '블랙홀', 'explosions/implosion', '블랙홀 (연출)', null, PAL.DARK]] },
    { id: 'chrono', name: '시공', en: '별·시간·공간', hex: '#ffffff', req: ['nature', 'fire', 'bolt', 'wind', 'holy', 'ice'], n: [['t1', '마법진', 'arcane/magic-circle-cast', '마법진 (연출)'], ['a', '순간이동', 'arcane/blink-in', '바라보는 쪽으로 4칸 순간이동', 'blink'], ['b', '별똥별', 'arcane/star-fall', '별똥별 (연출)'], ['ult', '시간 정지', 'arcane/time-stop', '바로 우리 수도로 돌아가요', 'recall']] },
  ];
  const MAGIC_TIER = { t1: { roman: 'Ⅰ', n: 1, max: 3, cd: 20, mp: 10 }, a: { roman: 'Ⅱ', n: 2, max: 1, cd: 30, mp: 20 }, b: { roman: 'Ⅱ', n: 2, max: 1, cd: 30, mp: 20 }, ult: { roman: 'Ⅲ', n: 3, max: 1, cd: 0, mp: 40 }, root: { roman: '', n: 0, max: 1, cd: 3, mp: 5 } }; const MANA = { max: 100, rate: 1.5 }; // 마나: 1초에 1.5씩 참 // ult: 게임 하루 1번
  const MAGIC_EL = [...MAGIC_BASE, ...MAGIC_HIDDEN], MAGIC = {};
  for (const e of MAGIC_EL) for (const [k, name, fx, desc, eff, pal, dir] of e.n) MAGIC[e.id + '.' + k] = { key: e.id + '.' + k, el: e.id, tier: k, name, fx, desc, eff: eff || null, pal: pal || null, dir: !!dir, hex: e.hex };
  // 첫 마법 '마력 깨우기': 처음 받은 깨달음의 마법석으로 배움. 아무 효과 없이 보랏빛만 퍼짐 → 마법 쓰는 법을 익히는 용도
  const ROOT_EL = { id: 'root', name: '마력', en: '깨달음', hex: '#b57bff' };
  MAGIC.root = { key: 'root', el: 'root', tier: 'root', name: '마력 깨우기', fx: 'arcane/mana-burst', desc: '아무 효과 없는 첫 마법이에요. R 키(패드는 동그라미)로 써 보며 마법이 어떻게 나가는지 익혀요. 배우면 다른 속성 마법을 배울 수 있어요.', eff: null, pal: null, dir: false, hex: '#b57bff' };
  const magicEl = (id) => (id === 'root' ? ROOT_EL : MAGIC_EL.find((e) => e.id === id));
  const stoneKey = (el, n) => `ms_${el}_${n}`; // 마법석 = 내 가방 물건
  const stoneName = (el, n) => (el === 'root' ? '깨달음의 마법석' : `${(magicEl(el) || {}).name} 마법석 ${['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][n]}`);
  const hiddenOpen = (skills, el) => { const e = magicEl(el); return !e.req || e.req.every((r) => (skills[r + '.ult'] | 0) > 0); };
  function magicPre(key) { const M = MAGIC[key]; if (!M) return []; const e = magicEl(M.el); if (M.tier === 'root') return []; if (M.tier === 't1') return e.req ? e.req.map((r) => r + '.ult') : ['root']; if (M.tier === 'ult') return [M.el + '.a', M.el + '.b']; return [M.el + '.t1']; }
  function canLearn(skills, key, jb) { const M = MAGIC[key]; if (!M) return '없는 마법이에요'; const lv = skills[key] | 0, T = MAGIC_TIER[M.tier]; if (lv >= T.max) return '다 배웠어요';
    if (M.tier === 'ult' && jb && !(jb.job === 'mage' && jb.st >= 2)) return '궁극(Ⅲ) 마법은 마법사 각성2부터 배워요'; // jb = { job, st } (서버가 넘김 · 없으면 안 봄)
    if (M.tier === 'a' || M.tier === 'b') { if ((skills[M.el + '.' + (M.tier === 'a' ? 'b' : 'a')] | 0) > 0) return '다른 쪽을 골랐어요'; }
    const pre = magicPre(key); if (M.tier === 'ult' ? !pre.some((p) => skills[p]) : !pre.every((p) => skills[p])) return magicEl(M.el).req && !hiddenOpen(skills, M.el) ? '아직 알 수 없는 힘이에요' : '앞 마법을 먼저 배워요';
    return ''; }
  // 마법석 만들기 (작업대): Ⅰ 재료 / Ⅱ Ⅰ×3 + 문제 / Ⅲ Ⅱ×2 + 어려운 문제 (하루 1번)
  for (const e of MAGIC_EL) {
    RECIPES.push({ id: stoneKey(e.id, 1), cat: 'magic', el: e.id, sn: 1, name: stoneName(e.id, 1), mats: e.req ? { m_ore: 3, m_flower: 2 } : Object.assign({ m_ore: 2, m_flower: 1 }, e.mat), desc: e.req ? `${e.name}의 힘이 열린 사람만` : `${e.name} 마법 Ⅰ을 배우거나 강화해요`, hidden: !!e.req });
    RECIPES.push({ id: stoneKey(e.id, 2), cat: 'magic', el: e.id, sn: 2, name: stoneName(e.id, 2), mats: { [stoneKey(e.id, 1)]: 3 }, quiz: 'normal', desc: '수학 문제를 맞히면 만들어져요', hidden: !!e.req });
    RECIPES.push({ id: stoneKey(e.id, 3), cat: 'magic', el: e.id, sn: 3, name: stoneName(e.id, 3), mats: { [stoneKey(e.id, 2)]: 2 }, quiz: 'hard', daily: true, desc: '어려운 문제 · 하루 1번', hidden: !!e.req });
  }

  // 오각형 스탯 (0~10): 배운 마법석이 속성에 따라 올려 줌. 지금은 프로필에 보여 주기만 (게임 효과는 나중에)
  const STATS = [['spd', '속도'], ['hp', '체력'], ['def', '방어'], ['mag', '마력'], ['luck', '행운']];
  const EL_STAT = { wind: ['spd'], bolt: ['spd', 'mag'], holy: ['hp'], water: ['hp'], ice: ['def'], poison: ['def'], fire: ['mag'], dark: ['mag'], nature: ['luck', 'hp'], chrono: ['spd', 'hp', 'def', 'mag', 'luck'] };
  function statsOf(skills) { const o = { spd: 3, hp: 3, def: 3, mag: 3, luck: 3 }; let n = 0;
    for (const k in skills || {}) { const M = MAGIC[k], lv = skills[k] | 0; if (!M || lv <= 0) continue; const add = (M.tier === 't1' ? 0.5 * lv : M.tier === 'ult' ? 2 : 1); n += lv;
      const st = EL_STAT[M.el] || []; for (const s of st) o[s] += add / Math.sqrt(st.length); }
    o.mag += n * 0.15; for (const k in o) o[k] = Math.min(10, Math.round(o[k] * 10) / 10); return o; }
  // ---------------------------------------------------------- 제작대 (마크처럼 3×3 조합법)
  // 글자 = 재료: W 목재 · S 돌 · O 철 · F 잡초 · L 꽃 · H 가죽 · K 나뭇가지 · T 풀실 · '.' 빈칸. 모양 그대로 놓아야 해요 (칸 안 어디든 위치는 상관없음)
  const GRID_KEY = { W: 'm_wood', S: 'm_stone', O: 'm_ore', F: 'm_fiber', L: 'm_flower', H: 'm_hide', K: 'm_stick', T: 'm_thread' };
  const GRIDS = { // 도구·빛·가구 (만든 건 내 가방 / 도구)
    r_stick: ['W'], r_thread: ['F'],
    t_axe: ['SS', 'SK', '.K'], t_pick: ['SSS', '.K.', '.K.'], t_shovel: ['S', 'K', 'K'], t_hoe: ['SS', '.K', '.K'], t_rod: ['..K', '.KT', 'K.T'],
    t_axe2: ['OO', 'OK', '.K'], t_pick2: ['OOO', '.K.', '.K.'], t_shovel2: ['O', 'K', 'K'], t_hoe2: ['OO', '.K', '.K'], t_rod2: ['..O', '.KT', 'K.T'], t_staff: ['OLO', '.K.', '.O.'], can: ['S.S', 'SOS'],
    f_torch: ['F', 'W'], f_campfire: ['.W.', 'WSW'], f_lamp: ['O', 'W', 'W'],
    f_chair: ['W..', 'WWW', 'W.W'], f_table: ['WWW', 'W.W'], f_chest: ['WWW', 'W.W', 'WWW'], f_fence: ['WFW'], f_sign: ['WWW', '.W.'], f_pot: ['SLS', '.S.'], f_rug: ['LFL', 'FFF'],
  };
  // 건축 자재: 만든 건 나라 저장소로 → 설치 모드(G)에서 꺼내 놓음. give = 한 번에 나오는 개수
  const BUILD_GRIDS = {
    f_wood: [['WW'], 4], f_moss: [['WF'], 4], f_stone: [['SS'], 4], f_brick: [['SO'], 4], f_sand: [['SW'], 4], f_ice: [['SF'], 4], f_snow: [['FS'], 4], f_gold: [['OO'], 4], f_cloud: [['FF'], 4], f_sky: [['FL'], 4], f_amethyst: [['OL'], 4],
    w_fence: [['WWW'], 2], w_brick: [['SOS'], 2], w_ice: [['SFS'], 2], w_marble: [['SLS'], 2],
    p_wood: [['W', 'W', 'W'], 2], p_stone: [['S', 'S', 'S'], 2], p_ice: [['F', 'S', 'F'], 2], p_marble: [['O', 'S', 'O'], 2],
    d_torch: [['O', 'W'], 1], d_campfire: [['W.W', 'WSW'], 1], d_lantern: [['L', 'O'], 1], d_urn: [['L', 'S'], 1], d_mush: [['L', 'W'], 1], d_snowman: [['F', 'F'], 1], d_crystal: [['O', 'F'], 1], d_flower: [['LL', 'FF'], 1],
    trap: [['O.O', '.W.'], 1], b_wood: [['WWW', 'F.F'], 2], b_stone: [['SSS', 'S.S'], 2], farm: [['FF', 'WW'], 2], canal: [['S.S', 'SSS'], 2],
  };
  const gridMats = (g) => { const m = {}; for (const row of g) for (const c of row) if (GRID_KEY[c]) m[GRID_KEY[c]] = (m[GRID_KEY[c]] || 0) + 1; return m; };
  for (const r of RECIPES) if (GRIDS[r.id]) { r.grid = GRIDS[r.id]; r.mats = gridMats(r.grid); }
  for (const [id, [grid, give]] of Object.entries(BUILD_GRIDS)) { const B = BUILD.find((b) => b.id === id); if (!B) continue;
    RECIPES.push({ id: 'b:' + id, cat: 'build', item: id, name: B.name, grid, give, mats: gridMats(grid), desc: '나라 저장소로 들어가요 · 설치 모드(G)에서 놓아요' }); }
  const BUILD_RECIPE = Object.fromEntries(RECIPES.filter((r) => r.cat === 'build').map((r) => [r.item, r]));
  // 3×3 칸(재료 키 9개, 빈칸 null) → 맞는 조합법. 놓인 재료를 둘러싼 네모만 잘라서 모양 비교
  function gridKey(cells) { let x0 = 3, y0 = 3, x1 = -1, y1 = -1; for (let i = 0; i < 9; i++) if (cells[i]) { const x = i % 3, y = (i / 3) | 0; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 < 0) return ''; const inv = Object.fromEntries(Object.entries(GRID_KEY).map(([k, v]) => [v, k])), rows = [];
    for (let y = y0; y <= y1; y++) { let r = ''; for (let x = x0; x <= x1; x++) { const c = cells[y * 3 + x]; r += c ? (inv[c] || '?') : '.'; } rows.push(r); } return rows.join('/'); }
  const GRID_INDEX = {}; for (const r of RECIPES) if (r.grid) { const k = r.grid.join('/'); if (GRID_INDEX[k]) throw new Error('조합법 겹침: ' + r.id + ' / ' + GRID_INDEX[k].id); GRID_INDEX[k] = r; r.grid0 = r.grid.slice(); r.give0 = r.give || 1; }
  // 관리자가 고친 조합법 (서버 저장 → 모두에게): { 조합법id: { grid: ['WW', ...], give } }. 틀리거나 겹치면 그 조합법만 원래대로
  function normGrid(g) { if (!Array.isArray(g)) return null; let rows = g.map((r) => String(r || '').toUpperCase().slice(0, 3).replace(/[^WSOFLHKT.]/g, '.')).slice(0, 3); const W = Math.max(...rows.map((r) => r.length)); rows = rows.map((r) => r.padEnd(W, '.'));
    while (rows.length && /^\.*$/.test(rows[0])) rows.shift(); while (rows.length && /^\.*$/.test(rows[rows.length - 1])) rows.pop(); if (!rows.length) return null;
    while (rows.every((r) => r[0] === '.')) rows = rows.map((r) => r.slice(1)); while (rows.every((r) => r[r.length - 1] === '.')) rows = rows.map((r) => r.slice(0, -1)); return rows; }
  function applyRecipes(over) { const bad = [], mine = []; for (const k of Object.keys(GRID_INDEX)) delete GRID_INDEX[k];
    for (const r of RECIPES) if (r.grid0) { r.grid = r.grid0.slice(); r.give = r.give0; r.mats = gridMats(r.grid); const o = over && over[r.id]; if (o) mine.push([r, o]); }
    const mineSet = new Set(mine.map(([r, o]) => (normGrid(o.grid) ? r : null)).filter(Boolean));
    for (const r of RECIPES) if (r.grid && !mineSet.has(r)) GRID_INDEX[r.grid.join('/')] = r; // 안 고친 것 먼저
    for (const [r, o] of mine) { const g = normGrid(o.grid); if (!g) continue; const k = g.join('/');
      if (GRID_INDEX[k] && GRID_INDEX[k] !== r) { bad.push([r.id, GRID_INDEX[k].id]); GRID_INDEX[r.grid.join('/')] = r; continue; } // 겹치면 그 조합법만 원래 모양
      r.grid = g; r.mats = gridMats(g); r.give = Math.max(1, Math.min(20, (o.give | 0) || r.give0)); GRID_INDEX[k] = r; }
    return bad; }
  const matchGrid = (cells) => GRID_INDEX[gridKey(cells)] || null;
  RECIPES.push({ id: stoneKey('root', 0), cat: 'magic', el: 'root', sn: 0, name: stoneName('root', 0), mats: {}, nocraft: true, desc: '처음에 받는 마법석 · 스킬 트리 가운데 칸에 끼워요' });
  // 풀·꽃 다시 자람: 매일 밤 12시·낮 12시(한국 시간)에 한꺼번에. 그 시각 뒤에 뜯은 것만 '뜯긴 상태'
  function lastRegen(t = Date.now()) { const k = new Date(t + 9 * 3600e3); return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), k.getUTCHours() >= 12 ? 12 : 0) - 9 * 3600e3; }
  const stillPicked = (pt, t = Date.now()) => pt != null && pt >= lastRegen(t);
  const RECIPE_BY = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
  // 바닥 재료 (맨손으로 시작): 숲 바닥 나뭇가지 · 산 옆 돌멩이 · 풀밭 잡초. 아무 손으로나 R로 줍고, 주운 칸은 10분 뒤 다시 생김
  // tAt(x, y) = 그쪽(서버·화면)의 지형 값. 나무·풀·꽃 자리에는 없음
  const BIT_MIN = 10;
  const BITS = { twig: { mat: 'm_stick', name: '나뭇가지' }, pebble: { mat: 'm_stone', name: '돌멩이' }, weed: { mat: 'm_fiber', name: '잡초' } };
  function groundBit(tAt, x, y) {
    const t = tAt(x, y); if (t !== T.GRASS && t !== T.FOREST && t !== T.SAND) return null;
    if (treeKind(t, x, y)) return null; const h7 = hash(x, y, 7);
    if (t === T.GRASS && h7 < 0.023) return null; if (t === T.FOREST && h7 >= 0.26 && h7 < 0.29) return null; // 풀·꽃·버섯·그루터기 자리
    const h = hash(x, y, 23);
    if (h < 0.2 && (tAt(x + 1, y) === T.MOUNTAIN || tAt(x - 1, y) === T.MOUNTAIN || tAt(x, y + 1) === T.MOUNTAIN || tAt(x, y - 1) === T.MOUNTAIN)) return 'pebble';
    if (t === T.FOREST) return h < 0.025 ? 'twig' : h < 0.029 ? 'weed' : h < 0.031 ? 'pebble' : null;
    if (t === T.GRASS) return h < 0.002 ? 'twig' : h < 0.008 ? 'weed' : h < 0.011 ? 'pebble' : null;
    return h < 0.005 ? 'pebble' : null; // 모래
  }
  const bitGone = (pt, t = Date.now()) => pt != null && t - pt < BIT_MIN * 60e3;
  // 지도 세 영역 (12/8): 칸마다 영역 값 (maps/world.json 의 zone_u8_b64). 중립 = PvP 없음 · 채집 ✅ · 설치 ✋ · 거래는 여기서 / 몬스터 = 좋은 재료
  const Z = { VOID: 0, NEUTRAL: 1, NATION: 2, MON: 3, MON2: 4, BOSS: 5 };
  const isMonZone = (z) => z >= 3;
  const ZONE_NAME = { 1: '중립 영역', 2: '나라 영역', 3: '몬스터 영역', 4: '몬스터 영역 (깊은 곳)', 5: '보스 구역' };
  const MINE_ORE_MON = 0.3; // 몬스터 영역 산은 철 30%
  // 기여도 (12/8): 사람마다 어느 나라를 위해 한 일 → acc.contrib = { 나라id: 점수 }. 우승 나라 안에서 상품 나누는 데 씀 (상금 자격은 따로 비밀)
  const CONTRIB = { claim: 30, crystalDmg: 0.5, crystalLast: 100, defendKill: 20, repair: 10, mat: { wood: 0.2, stone: 0.2, ore: 2, loot: 4 }, trap: 5, deco: 1, dayCap: { deco: 50, trap: 50 }, raidX: 2 };
  const CONTRIB_TEXT = [['주인 없는 땅 먹기', '30'], ['던전 수정 피해', '피해 1당 0.5'], ['수정 깨기 막타 (땅 뺏기)', '100'], ['우리 땅에서 적 쓰러뜨리기', '20'], ['우리 수정 고치기', '10'], ['저장소에 재료 넣기', '목재·돌 1개 0.2 · 철 2'], ['덫·터렛 놓기', '5 (하루 50점까지)'], ['꾸미기 놓기', '1 (하루 50점까지)'], ['축제 레이드', '2배']];
  // 산 캐기: 산은 안 없어지고 여러 번 캘 수 있음. 한 번 캐면 그 칸은 3분 쉼 (금 간 모습)
  const MINE_REST = 3 * 60e3, MINE_ORE = 0.15;
  Object.assign(NUM, { mineOre: MINE_ORE, mineOreMon: MINE_ORE_MON, mineRestSec: MINE_REST / 1000, xpMul: 1, xpLifeCap: 1200 }); // 12/10 관리자가 바꿀 수 있게 NUM 에도 (밖에서는 MPRules.MINE_* 로 읽음)
  function plantKind(t, x, y) {
    if (t !== T.GRASS) return null; const h = hash(x, y, 7);
    if (h >= 0.004 && h < 0.010) return { k: 'bush', mat: 'm_fiber', n: 2, name: '덤불' };
    if (h >= 0.010 && h < 0.016) return { k: 'flower', mat: 'm_flower', n: 1, name: '꽃' };
    if (h >= 0.019 && h < 0.023) return { k: 'fern', mat: 'm_fiber', n: 1, name: '풀' };
    return null;
  }
  function treeKind(t, x, y) {
    if (t !== T.FOREST && t !== T.GRASS) return null;
    const h = hash(x, y, 7);
    if (t === T.FOREST) {
      if (h < 0.07 && (x + y) % 3 === 0) return h < 0.035 ? 'treeA' : 'treeB';
      if (h < 0.26 && (x + 2 * y) % 2 === 0) return h < 0.17 ? 'midA' : 'midB';
      return null;
    }
    return h < 0.004 ? 'midA' : null;
  }
  // 광장끼리 잇는 흙길 (maps/world.json zoneInfo.roads · tools/mapgen/roads.py): 길 = 점 둘레 3×3, 나무 비움 = 5×5. 화면과 서버가 같은 칸을 씀
  function roadCells(roads, W) {
    const road = new Set(), clear = new Set();
    for (const r of roads || []) for (let k = 0; k + 1 < r.length; k += 2) {
      const x = r[k], y = r[k + 1];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const i = (y + dy) * W + x + dx; clear.add(i); if (dx >= -1 && dx <= 1 && dy >= -1 && dy <= 1) road.add(i); }
    }
    return { road, clear };
  }
  // 돌 계단식 고원 (12/10 다시 만듦): 화면(충돌·그림)과 서버(나무 자리)가 같은 걸 씀. 높이는 원래 지형(raw)으로만 계산
  // 1. 큰 덩어리 잡음 ➔ 얇은 곳 깎기(열기) ➔ 좁은 틈 메우기(닫기, 낮은 통로는 7칸 이상) ➔ 흙길·제단 둘레는 평지
  // 2. 2단은 1단 안쪽 3칸 이상 (둘레 길) · 3. 남쪽 절벽은 3칸 너비 계단(12칸마다), 북·동·서 가장자리는 2칸 돌층계
  const TERRACE_BOX = { x0: 424, y0: 520, x1: 496, y1: 592 };
  function makeTerrace(tileAt, altars, roads) {
    const { x0, y0, x1, y1 } = TERRACE_BOX, w = x1 - x0, h = y1 - y0, N = w * h, FH = 2;
    const sm = (t) => t * t * (3 - 2 * t), vn = (x, y, sc, salt) => { const gx = Math.floor(x / sc), gy = Math.floor(y / sc), u = sm(x / sc - gx), v = sm(y / sc - gy), a = hash(gx, gy, salt), b = hash(gx + 1, gy, salt), c = hash(gx, gy + 1, salt), e = hash(gx + 1, gy + 1, salt); return (a + (b - a) * u) * (1 - v) + (c + (e - c) * u) * v; };
    const flat = new Uint8Array(N); // 평지로 둘 칸 (흙길 둘레 3칸 · 제단 둘레 6칸)
    for (const r of roads || []) for (let k = 0; k + 1 < r.length; k += 2) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = r[k] + dx - x0, y = r[k + 1] + dy - y0; if (x >= 0 && y >= 0 && x < w && y < h) flat[y * w + x] = 1; }
    for (const [ax, ay] of altars || []) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const x = ax + dx - x0, y = ay + dy - y0; if (x >= 0 && y >= 0 && x < w && y < h && dx * dx + dy * dy < 36) flat[y * w + x] = 1; }
    const val = new Float32Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = tileAt(x0 + x, y0 + y), edge = Math.min(x, y, w - 1 - x, h - 1 - y), land = t === T.GRASS || t === T.FOREST || t === T.SAND;
      val[y * w + x] = land && !flat[y * w + x] ? vn(x0 + x, y0 + y, 18, 91) * 0.75 + vn(x0 + x, y0 + y, 7, 92) * 0.25 - Math.max(0, 7 - edge) * 0.07 : -1; }
    const morph = (src, grow) => { const o = new Uint8Array(N); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let any = 0, all = 1; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy, v = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx]; any |= v; all &= v; } o[y * w + x] = grow ? any : all; } return o; };
    const rep = (m, n, grow) => { for (let i = 0; i < n; i++) m = morph(m, grow); return m; };
    const mask = (m) => { for (let k = 0; k < N; k++) if (val[k] < 0) m[k] = 0; return m; };
    const level = (th) => { let m = new Uint8Array(N); for (let k = 0; k < N; k++) m[k] = val[k] > th ? 1 : 0; m = rep(rep(m, 2, 0), 2, 1); m = rep(rep(m, 3, 1), 3, 0); m = mask(m); return rep(rep(m, 1, 0), 1, 1); };
    const A = level(0.52), Ain = rep(A, 4, 0), B0 = level(0.7), L = new Uint8Array(N);
    let L2 = new Uint8Array(N); for (let k = 0; k < N; k++) L2[k] = B0[k] && Ain[k] ? 1 : 0; L2 = rep(rep(L2, 2, 0), 2, 1); // 2단 작은 조각 없애기 (5칸 미만)
    for (let k = 0; k < N; k++) L[k] = A[k] ? 1 + (L2[k] && Ain[k] ? 1 : 0) : 0;
    const hgt = (x, y) => (x < x0 || y < y0 || x >= x1 || y >= y1 ? 0 : L[(y - y0) * w + (x - x0)]);
    const wallRow = (x, y) => { if (x < x0 || x >= x1 || y < y0 || y >= y1 + FH * 2) return 0; const h0 = hgt(x, y); for (let k = 1; k <= FH * 2; k++) if (hgt(x, y - k) - h0 >= Math.ceil(k / FH)) return k; return 0; }; // 몇 번째 줄 절벽인지 (1 = 맨 윗줄)
    const walk = (x, y) => { const t = tileAt(x, y); return t === T.GRASS || t === T.FOREST || t === T.SAND; };
    const wallH = (x, y) => { let k = 0; while (wallRow(x, y + k) === k + 1) k++; return k; }; // 맨 윗줄에서 아래로 절벽 몇 줄
    // 계단: 남쪽 절벽 맨 윗줄 이어진 칸들마다 가운데(긴 건 12칸마다) 3칸 너비. 아래·위가 걸을 수 있는 자리로
    const STAIR = new Set(), RN = new Set(), RE = new Set(), RW = new Set(), K = (x, y) => y * 65536 + x;
    const pick = (len, every) => { const n = Math.max(1, Math.round(len / every)), out = []; for (let i = 0; i < n; i++) out.push(Math.floor((i + 0.5) * len / n)); return out; };
    for (let y = y0; y < y1 + FH * 2; y++) { let x = x0; while (x < x1) { if (wallRow(x, y) !== 1) { x++; continue; } const hu = hgt(x, y - 1); let xb = x; while (xb + 1 < x1 && wallRow(xb + 1, y) === 1 && hgt(xb + 1, y - 1) === hu) xb++;
      const len = xb - x + 1; if (len < 3) { x = xb + 1; continue; } /* 모서리 짧은 절벽엔 계단 없음 */ for (const c of pick(len, 12)) { let best = -1; for (let d = 0; d <= len && best < 0; d++) for (const cc of [x + c + d, x + c - d]) { if (best >= 0 || cc - 1 < x && len >= 3 || cc + 1 > xb && len >= 3 || cc < x || cc > xb) continue; const bh = wallH(cc, y); if (walk(cc, y - 1) && walk(cc, y + bh)) best = cc; }
        if (best < 0) best = x + c; for (let q = -1; q <= 1; q++) if (best + q >= x && best + q <= xb) STAIR.add(K(best + q, y)); }
      x = xb + 1; } }
    const isStair = (x, y) => { const r = wallRow(x, y); return r > 0 && STAIR.has(K(x, y - r + 1)); };
    // 돌층계(경사): 절벽 없는 가장자리. 높은 칸 기준 N = 위쪽(북)으로 내려감, E·W = 옆으로
    const upEdge = (x, y, dx, dy) => { const a = hgt(x, y); return a > 0 && hgt(x + dx, y + dy) === a - 1 && !wallRow(x, y) && !wallRow(x + dx, y + dy) && walk(x + dx, y + dy); };
    for (let y = y0; y < y1; y++) { let x = x0; while (x < x1) { if (!upEdge(x, y, 0, -1)) { x++; continue; } let xb = x; while (xb + 1 < x1 && upEdge(xb + 1, y, 0, -1)) xb++; const len = xb - x + 1; if (len >= 3) for (const c of pick(len, 14)) for (const q of [0, 1]) if (x + c + q <= xb) RN.add(K(x + c + q, y)); x = xb + 1; } }
    for (const [S, dx] of [[RE, 1], [RW, -1]]) for (let x = x0; x < x1; x++) { let y = y0; while (y < y1) { if (!upEdge(x, y, dx, 0)) { y++; continue; } let yb = y; while (yb + 1 < y1 && upEdge(x, yb + 1, dx, 0)) yb++; const len = yb - y + 1; if (len >= 3) for (const c of pick(len, 14)) for (const q of [0, 1]) if (y + c + q <= yb) S.add(K(x, y + c + q)); y = yb + 1; } }
    const ramp = (x, y) => (RN.has(K(x, y)) ? 'n' : RE.has(K(x, y)) ? 'e' : RW.has(K(x, y)) ? 'w' : null);
    function blocked(cx, cy, nx, ny) { // 한 칸 걸음이 높이 때문에 막히나
      if (wallRow(nx, ny) && !isStair(nx, ny)) return true;
      if (isStair(cx, cy) || isStair(nx, ny)) return cx !== nx; // 계단은 위아래로만
      const a = hgt(cx, cy), b = hgt(nx, ny); if (a === b) return false; if (Math.abs(a - b) !== 1) return true;
      const [ux, uy, lx, ly] = a > b ? [cx, cy, nx, ny] : [nx, ny, cx, cy];
      if (lx === ux && ly === uy - 1 && RN.has(K(ux, uy))) return false; if (ly === uy && lx === ux + 1 && RE.has(K(ux, uy))) return false; if (ly === uy && lx === ux - 1 && RW.has(K(ux, uy))) return false;
      return true;
    }
    const nearRamp = (x, y) => ramp(x, y) || ramp(x, y + 1) || ramp(x - 1, y) || ramp(x + 1, y) || ramp(x, y - 1);
    const treeOK = (x, y) => { // 나무를 둘 수 있나: 절벽·바로 위·2단 돌바닥·가장자리·계단 앞·층계 둘레는 비움, 1단 위는 절반만
      if (x < x0 - 1 || y < y0 - 1 || x > x1 || y > y1 + FH * 2) return true;
      if (wallRow(x, y) || wallRow(x, y + 1) === 1 || nearRamp(x, y) || isStair(x, y - 1)) return false;
      const a = hgt(x, y); if (!a) return true; if (a >= 2) return false;
      if (hgt(x - 1, y) < a || hgt(x + 1, y) < a || hgt(x, y - 1) < a) return false;
      return hash(x, y, 95) < 0.28;
    };
    return { box: TERRACE_BOX, FH, hgt, wallRow, isStair, ramp, blocked, treeOK };
  }
  // 수도 저장소 위치: 제단 둘레에서 걸을 수 있는 첫 칸 (깃발 자리 ±2,0 과 포털은 피함)
  const STORE_OFFS = [[-3, 1], [3, 1], [-3, -1], [3, -1], [-2, -2], [2, -2], [0, -3], [-3, 2], [3, 2], [-4, 0], [4, 0]];
  function storageSpot(t, tileAt) {
    for (const [dx, dy] of STORE_OFFS) {
      const x = t.altar[0] + dx, y = t.altar[1] + dy, k = tileAt(x, y);
      if (t.portal && Math.abs(t.portal[0] - x) <= 1 && Math.abs(t.portal[1] - y) <= 1) continue; // 포털 길 막지 않게
      if (k === T.GRASS || k === T.FOREST || k === T.SAND) return [x, y];
    }
    return [t.altar[0] - 3, t.altar[1]];
  }
  const COLORS = ['#3d5fb8', '#c94a3c', '#277a58', '#8a4fc0', '#9a5f10', '#1f7f8f', '#b03a78', '#4f6b1f', '#5a4fc0', '#a0522d', '#2b6f9e', '#7a3fa0'];
  const teamColor = (n) => COLORS[((n | 0) - 1 + COLORS.length * 10) % COLORS.length];
  const RACES = ['human', 'elf', 'dwarf']; // 병력 종족 (지금은 모습만: 인간=검, 엘프=활, 드워프=도끼)
  const FRONTS = ['A', 'B', 'C']; // 예전 3전선 (지금은 전선 수가 2k+1로 바뀜)
  const frontName = (i) => (i < 26 ? String.fromCharCode(65 + i) : 'Z' + (i - 25));

  function emptyState() { return { nations: {}, owner: {}, battles: [], reports: [], night: 1, nextBattle: 1, nextTeam: 1, tiles: {}, traps: {}, chopped: {}, dug: {}, mines: {}, gone: {} }; }
  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const randCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  const clampTroops = (arr, n = 3) => (Array.isArray(arr) && arr.length === n && n > 0 && n <= 99) ? arr.map((v) => Math.max(0, Math.min(1e7, Math.floor(+v || 0)))) : null;
  const sum = (a) => (a || []).reduce((x, y) => x + (y || 0), 0);
  // 전선마다 꼭 넣어야 하는 최소 병력 = (보낸 병력 ÷ 전선 수)의 20% (올림)
  const minPerFront = (total, F) => (total > 0 ? Math.ceil(NUM.minFrontPct * total / F) : 0);
  const okMin = (arr) => { const m = minPerFront(sum(arr), arr.length); return arr.every((v) => v >= m); };

  class World {
    constructor(map, state) {
      this.t = {};
      for (const t of map.territories) this.t[t.id] = t;
      this.caps = map.territories.filter((t) => t.capitalCandidate).sort((a, b) => a.id - b.id);
      this.s = state || emptyState();
      for (const k of ['tiles', 'traps', 'chopped', 'dug', 'mines', 'gone']) this.s[k] = this.s[k] || {}; // 예전 저장 상태 호환 (mines: 옮긴 금광 위치)
      this._dist = {};
      for (const b of this.s.battles || []) { if (!b.F) b.F = b.a.length; if (!b.ar) b.ar = b.a.map(() => 0); if (b.rd) { const D = this.s.nations[b.def]; if (D) D.army += sum(b.rd); delete b.rd; } } // 예전 3전선 전투 호환
    }

    // ---------------------------------------------------------- 조회
    nation(id) { return this.s.nations[id] || null; }
    alive() { return Object.values(this.s.nations).filter((n) => !n.dead); }
    ownerOf(tid) { return this.s.owner[tid] || null; }
    territoriesOf(nid) { return Object.keys(this.s.owner).filter((k) => this.s.owner[k] === nid).map(Number); }
    nationOfPlayer(key) { return this.alive().find((n) => n.members.includes(key)) || null; }
    touches(nid, tid) { const t = this.t[tid]; return !!t && !this.s.gone[tid] && t.neighbors.some((nb) => this.s.owner[nb] === nid); }
    isGone(tid) { return !!this.s.gone[tid]; }

    distance(from, to) {
      if (from === to) return 0;
      let d = this._dist[from];
      if (!d) {
        d = this._dist[from] = { [from]: 0 };
        const q = [from];
        while (q.length) {
          const c = q.shift();
          for (const nb of this.t[c].neighbors) if (d[nb] == null) { d[nb] = d[c] + 1; q.push(nb); }
        }
      }
      return d[to] == null ? 99 : d[to];
    }
    // 여러 출발점에서 영역을 몇 번 건너야 닿는지 (공격팀 땅 → 방어팀 영역 순서 정하기)
    distFrom(srcSet) {
      const d = {}; const q = [];
      for (const s0 of srcSet) { d[s0] = 0; q.push(s0); }
      while (q.length) { const c = q.shift(); for (const nb of (this.t[c] ? this.t[c].neighbors : [])) if (d[nb] == null) { d[nb] = d[c] + 1; q.push(nb); } }
      return d;
    }
    frontCount(nid) { return 2 * this.territoriesOf(nid).length + 1; } // 전선 수 = 영역 수 k → 2k+1

    // ---------------------------------------------------------- 나라
    capitalForTeam(team) {
      for (let k = 0; k < this.caps.length; k++) {
        const c = this.caps[(team - 1 + k) % this.caps.length];
        if (!this.s.owner[c.id] && !this.caps.some((o) => this.s.owner[o.id] && c.neighbors.includes(o.id))) return c;
      }
      return null;
    }
    ensureNation(team, key, name, capitalId) {
      const mine = this.nationOfPlayer(key);
      if (mine) return mine;
      let n = this.alive().find((x) => x.provinces.includes(team));
      if (!n) {
        const cap = capitalId && !this.s.owner[capitalId] ? this.t[capitalId] : this.capitalForTeam(team);
        if (!cap) return null;
        const id = 'n' + team;
        n = this.s.nations[id] = {
          id, team, name: `${team}팀`, king: key, kingName: name, members: [], capital: cap.id,
          army: NUM.startArmy, coin: NUM.startCoin, color: teamColor(team), actions: NUM.actionsPerDay, actionDay: '',
          provinces: [team], dead: false, lastDef: [1, 1, 1], code: this.newCode(), memberNames: {},
        };
        this.s.owner[cap.id] = id;
      }
      if (!n.members.includes(key)) n.members.push(key);
      n.memberNames = n.memberNames || {}; n.memberNames[key] = name;
      return n;
    }

    // ---------------------------------------------------------- 건국 화면
    newCode() { let c; do { c = randCode(); } while (Object.values(this.s.nations).some((n) => n.code === c)); return c; }
    // 수도 후보 상태: free(고를 수 있음) / taken(이미 수도) / near(다른 수도 바로 옆이라 불가) / gone(무너짐)
    capitalOptions(goneSet) {
      const capOwner = {};
      for (const n of this.alive()) capOwner[n.capital] = n.id;
      return this.caps.map((c) => {
        let status = 'free';
        if (goneSet && goneSet.has(c.id)) status = 'gone';
        else if (capOwner[c.id]) status = 'taken';
        else if (this.s.owner[c.id]) status = 'owned';
        else if (c.neighbors.some((nb) => capOwner[nb])) status = 'near';
        return { id: c.id, status, nation: capOwner[c.id] || this.s.owner[c.id] || null };
      });
    }
    foundNation(key, playerName, nationName, capitalId, color) {
      if (this.nationOfPlayer(key)) return { ok: false, err: '이미 나라에 속해 있어요' };
      const name = String(nationName || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 10);
      if (name.length < 2) return { ok: false, err: '나라 이름은 2글자 이상이에요' };
      if (this.alive().some((n) => n.name === name)) return { ok: false, err: '같은 이름의 나라가 있어요' };
      const opt = this.capitalOptions().find((o) => o.id === capitalId);
      if (!opt) return { ok: false, err: '수도 후보가 아니에요' };
      if (opt.status !== 'free') return { ok: false, err: opt.status === 'near' ? '다른 나라 수도 바로 옆에는 세울 수 없어요' : '이미 다른 나라 땅이에요' };
      const team = this.s.nextTeam = Math.max(this.s.nextTeam || 1, ...Object.values(this.s.nations).map((n) => n.team + 1));
      this.s.nextTeam = team + 1;
      const n = this.ensureNation(team, key, playerName, capitalId);
      if (!n) return { ok: false, err: '건국에 실패했어요' };
      n.name = name;
      if (COLORS.includes(color) && !this.alive().some((x) => x !== n && x.color === color)) n.color = color; // 건국할 때 고른 나라 색 (겹치면 기본 색)
      return { ok: true, nation: n };
    }
    joinNation(key, playerName, code, maxMembers) {
      if (this.nationOfPlayer(key)) return { ok: false, err: '이미 나라에 속해 있어요' };
      const n = this.alive().find((x) => x.code === String(code || '').toUpperCase().trim());
      if (!n) return { ok: false, err: '그런 초대 코드가 없어요' };
      const cap = maxMembers == null ? NUM.maxMembersEarly : maxMembers;
      if (n.members.length >= cap) return { ok: false, err: `그 나라는 ${cap}명이 다 찼어요 (3일차부터 인원 제한 없음)` };
      n.members.push(key); n.memberNames = n.memberNames || {}; n.memberNames[key] = playerName;
      return { ok: true, nation: n };
    }
    // 나라 나가기: 왕은 왕을 넘긴 뒤에만. 혼자 남은 왕이 나가면 나라 해체 (영토는 주인 없는 땅)
    leaveNation(key) {
      const n = this.nationOfPlayer(key); if (!n) return { ok: false, err: '나라에 속해 있지 않아요' };
      if (n.king === key && n.members.length > 1) return { ok: false, err: '왕은 다른 팀원에게 왕을 넘긴 뒤에 나갈 수 있어요' };
      n.members = n.members.filter((k) => k !== key);
      if (!n.members.length) { for (const t of this.territoriesOf(n.id)) delete this.s.owner[t]; this.destroy(n); return { ok: true, nation: n, disbanded: true }; }
      return { ok: true, nation: n };
    }
    // 왕이 팀원 내보내기 (idx: 국민 순번)
    kick(nid, kingKey, idx) {
      const n = this.nation(nid); const key = n ? n.members[idx | 0] : null;
      if (!n || n.king !== kingKey) return { ok: false, err: '왕만 내보낼 수 있어요' };
      if (!key || key === kingKey) return { ok: false, err: '그 사람은 내보낼 수 없어요' };
      n.members = n.members.filter((k) => k !== key);
      return { ok: true, nation: n, key };
    }
    transferKing(nid, fromKey, toIdx) {
      const n = this.nation(nid);
      const toKey = n ? n.members[toIdx | 0] : null;
      if (!n || n.king !== fromKey) return { ok: false, err: '왕만 넘길 수 있어요' };
      if (!n.members.includes(toKey) || toKey === fromKey) return { ok: false, err: '우리 나라 국민에게만 넘길 수 있어요' };
      n.king = toKey; n.kingName = (n.memberNames || {})[toKey] || n.kingName;
      return { ok: true };
    }
    refreshActions(n, dayKey) { if (dayKey && n.actionDay !== dayKey) { n.actionDay = dayKey; n.actions = NUM.actionsPerDay; } }

    // 중립 영토 점령 (나중에 수학 퍼즐을 맞혀야 호출)
    // 하루 점령 제한 확인 (day: 게임 일차). 2일차부터, 5일차부터 제한 없음
    claimBlock(n, day, dayKey) {
      if (day != null && day < NUM.claimStartDay) return `주인 없는 땅 점령은 ${NUM.claimStartDay}일차부터예요`;
      if (day != null && day >= NUM.claimFreeDay) return null;
      const c = n.claims && n.claims.day === dayKey ? n.claims.n : 0;
      if (c >= NUM.claimPerDay) return `오늘은 주인 없는 땅을 ${NUM.claimPerDay}곳까지 점령했어요 (${NUM.claimFreeDay}일차부터 제한 없음)`;
      return null;
    }
    claim(nid, tid, dayKey, free, day) {
      const n = this.nation(nid), t = this.t[tid];
      if (!n || n.dead || !t) return { ok: false, err: '나라나 영토가 없어요' };
      this.refreshActions(n, dayKey);
      const blk = this.claimBlock(n, day, dayKey); if (blk) return { ok: false, err: blk };
      if (this.s.gone[tid]) return { ok: false, err: '균열에 삼켜진 땅이에요' };
      if (this.s.owner[tid]) return { ok: false, err: '이미 주인이 있는 땅이에요' };
      if (!this.touches(nid, tid)) return { ok: false, err: '우리 땅과 붙어 있는 곳만 점령할 수 있어요' };
      if (!free && n.actions <= 0) return { ok: false, err: '오늘 행동력을 다 썼어요' };
      if (!free) n.actions -= 1;
      this.s.owner[tid] = nid;
      n.claims = n.claims && n.claims.day === dayKey ? n.claims : { day: dayKey, n: 0 }; n.claims.n++;
      return { ok: true };
    }

    // ---------------------------------------------------------- 제단 퍼즐
    // 시도할 때마다 행동력 1. 맞히면: 붙어 있는 중립 영토면 점령, 우리 영토면 병력 +퍼즐보상
    useAction(nid, dayKey) {
      const n = this.nation(nid); if (!n) return false;
      this.refreshActions(n, dayKey);
      if (n.actions <= 0) return false;
      n.actions -= 1; return true;
    }
    puzzleReward(nid, tid, dayKey, day) {
      const n = this.nation(nid); if (!n) return { kind: 'none' };
      const own = this.s.owner[tid];
      if (!own && this.touches(nid, tid)) { const r = this.claim(nid, tid, dayKey, true, day); return r.ok ? { kind: 'claim' } : { kind: 'none', err: r.err }; }
      if (own === nid) {
        const army = NUM.puzzleArmy;
        n.army += army; return { kind: 'army', army };
      }
      return { kind: 'none' };
    }

    // ---------------------------------------------------------- 전투 (블로토)
    tonight(nid) { return this.s.battles.filter((b) => b.att === nid || b.def === nid); }
    // slot: 전투 시간 번호 (서버가 정함: 일차·점심/밤). 같은 전투 시간 안에서만 횟수를 셈
    declaresLeft(nid, slot) { return NUM.maxDeclare - this.s.battles.filter((b) => b.att === nid && (slot == null || b.slot === slot)).length; }

    // ---- 동맹: 왕끼리 합의, 최대 3나라, 동맹끼리 선전포고 불가, 동맹 전투에 한 번 참전 (병력 정해 직접 배치, 못 뺌)
    allyGroup(nid) { const n = this.nation(nid); const a = n && n.ally && (this.s.alliances || {})[n.ally]; return a ? a.members.filter((x) => { const m = this.nation(x); return m && !m.dead; }) : [nid]; }
    allyOf(nid) { return this.allyGroup(nid).filter((x) => x !== nid); }
    fighting(groupA, groupB) { return this.s.battles.some((b) => (groupA.includes(b.att) && groupB.includes(b.def)) || (groupB.includes(b.att) && groupA.includes(b.def))); }
    allyPropose(from, to) {
      const A = this.nation(from), B = this.nation(to);
      if (!A || !B || A.dead || B.dead || from === to) return { ok: false, err: '잘못된 요청이에요' };
      if (this.allyOf(from).includes(to)) return { ok: false, err: '이미 동맹이에요' };
      const ga = this.allyGroup(from), gb = this.allyGroup(to);
      if (ga.length + gb.length > NUM.maxAlly) return { ok: false, err: `동맹은 최대 ${NUM.maxAlly}나라까지예요` };
      if (this.fighting(ga, gb)) return { ok: false, err: '서로 싸우는 중인 나라와는 동맹을 맺을 수 없어요' };
      this.s.allyReq = (this.s.allyReq || []).filter((r) => !(r.from === from && r.to === to));
      this.s.allyReq.push({ from, to, at: Date.now() });
      return { ok: true };
    }
    allyCheck(a, b) { // 동맹을 맺을 수 있는지
      const A = this.nation(a), B = this.nation(b);
      if (!A || !B || A.dead || B.dead || a === b) return '잘못된 요청이에요';
      if (this.allyOf(a).includes(b)) return '이미 동맹이에요';
      const ga = this.allyGroup(a), gb = this.allyGroup(b);
      if (ga.length + gb.length > NUM.maxAlly) return `동맹은 최대 ${NUM.maxAlly}나라까지예요`;
      if (this.fighting(ga, gb)) return '서로 싸우는 중인 나라와는 동맹을 맺을 수 없어요';
      return null;
    }
    allyForm(a, b) { // 계약서에 두 왕이 서명하면 동맹 결성
      const err = this.allyCheck(a, b); if (err) return { ok: false, err };
      this.s.allyReq = (this.s.allyReq || []).concat([{ from: a, to: b, at: Date.now() }]);
      return this.allyAnswer(b, a, true);
    }
    allyAnswer(nid, from, yes) {
      const req = (this.s.allyReq || []).find((r) => r.from === from && r.to === nid);
      if (!req) return { ok: false, err: '그 동맹 제안이 없어요' };
      this.s.allyReq = this.s.allyReq.filter((r) => r !== req);
      if (!yes) return { ok: true, declined: true };
      const ga = this.allyGroup(from), gb = this.allyGroup(nid);
      if (ga.length + gb.length > NUM.maxAlly) return { ok: false, err: `동맹은 최대 ${NUM.maxAlly}나라까지예요` };
      if (this.fighting(ga, gb)) return { ok: false, err: '서로 싸우는 중이라 동맹을 맺을 수 없어요' };
      this.s.alliances = this.s.alliances || {};
      const A = this.nation(from), B = this.nation(nid);
      const id = A.ally && this.s.alliances[A.ally] ? A.ally : B.ally && this.s.alliances[B.ally] ? B.ally : 'al' + (this.s.nextAlly = (this.s.nextAlly || 0) + 1);
      for (const old of [A.ally, B.ally]) if (old && old !== id) delete this.s.alliances[old];
      const members = [...new Set([...ga, ...gb])];
      this.s.alliances[id] = { id, members, since: Date.now() };
      for (const m of members) this.nation(m).ally = id;
      this.s.allyReq = this.s.allyReq.filter((r) => !(members.includes(r.from) && members.includes(r.to)));
      return { ok: true, members };
    }
    allyLeave(nid) {
      const n = this.nation(nid), a = n && n.ally && (this.s.alliances || {})[n.ally];
      if (!a) return { ok: false, err: '동맹이 없어요' };
      a.members = a.members.filter((x) => x !== nid); delete n.ally;
      if (a.members.length <= 1) { for (const m of a.members) { const x = this.nation(m); if (x) delete x.ally; } delete this.s.alliances[a.id]; }
      return { ok: true, left: a.members };
    }
    allyJoin(nid, battleId, troops) { // 동맹 전투 참전 (한 번만, 못 뺌) — 동맹국 편으로
      const n = this.nation(nid), b = this.s.battles.find((x) => x.id === battleId);
      if (!n || !b) return { ok: false, err: '그 전투가 없어요' };
      if (b.att === nid || b.def === nid) return { ok: false, err: '우리 나라 전투예요' };
      const allies = this.allyOf(nid), side = allies.includes(b.att) ? 'att' : allies.includes(b.def) ? 'def' : null;
      if (!side) return { ok: false, err: '동맹국의 전투에만 참전할 수 있어요' };
      if ((b.help || []).some((h) => h.nid === nid)) return { ok: false, err: '이 전투엔 이미 참전했어요 (한 번만)' };
      troops = clampTroops(troops, b.F);
      if (!troops || sum(troops) <= 0) return { ok: false, err: '보낼 병력을 정해 주세요' };
      if (sum(troops) > n.army) return { ok: false, err: `병력이 모자라요 (보유 ${n.army})` };
      n.army -= sum(troops); b.help = b.help || []; b.help.push({ nid, side, t: troops });
      return { ok: true, side, battle: b };
    }
    declare(nid, tid, troops, slot) {
      const n = this.nation(nid), t = this.t[tid];
      if (!n || n.dead || !t) return { ok: false, err: '잘못된 요청이에요' };
      const def = this.s.owner[tid];
      if (!def) return { ok: false, err: '주인 없는 땅은 전투가 아니라 점령으로 가져와요' };
      if (def === nid) return { ok: false, err: '우리 땅이에요' };
      if (this.s.gone[tid]) return { ok: false, err: '균열에 삼켜진 땅이에요' };
      if (!this.touches(nid, tid)) return { ok: false, err: '우리 땅과 경계선이 붙은 적 영토만 공격할 수 있어요' };
      if (this.allyOf(nid).includes(def)) return { ok: false, err: '동맹국은 공격할 수 없어요' };
      const F = this.frontCount(def);
      troops = clampTroops(troops, F);
      if (!troops) return { ok: false, err: `전선 ${F}곳에 모두 병력을 정해 주세요` };
      if (this.declaresLeft(nid, slot) <= 0) return { ok: false, err: `한 전투 시간에 선전포고는 ${NUM.maxDeclare}번까지예요` };
      if (this.s.battles.some((b) => b.target === tid && b.slot === slot)) return { ok: false, err: '그 땅은 이번 전투에 이미 다른 나라가 공격해요' };
      const atks = new Set(this.s.battles.filter((b) => b.def === def && b.slot === slot).map((b) => b.att));
      if (!atks.has(nid) && atks.size >= NUM.maxAttackers) return { ok: false, err: `전쟁의 신의 가호: 그 나라는 이번 전투에 이미 ${NUM.maxAttackers}나라와 싸워요` };
      const total = sum(troops);
      if (total <= 0) return { ok: false, err: '병력을 1명 이상 보내야 해요' };
      if (total > n.army) return { ok: false, err: `병력이 모자라요 (보유 ${n.army})` };
      if (!okMin(troops)) return { ok: false, err: `모든 전선에 최소 ${minPerFront(total, F)}명은 보내야 해요 (보낸 병력 ÷ 전선 수의 20%)` };
      n.army -= total;
      const b = { id: this.s.nextBattle++, night: this.s.night, slot, att: nid, def, target: tid, F, a: troops, ar: troops.map(() => 0), d: null };
      this.s.battles.push(b);
      return { ok: true, battle: b };
    }
    // 기본 방어 비율: 방어 배치를 못 했을 때 이 비율로 자동 배치 (전선 수가 다르면 비율을 되풀이해서 씀)
    setDefault(nid, ratio) {
      const n = this.nation(nid); const r = Array.isArray(ratio) && ratio.length >= 1 && ratio.length <= 99 ? ratio.map((v) => Math.max(0, Math.floor(+v || 0))) : null;
      if (!n || !r || sum(r) <= 0) return { ok: false, err: '비율 중 하나는 0보다 커야 해요' };
      n.defaultDef = r; return { ok: true };
    }
    // 공격팀 충원·빼기 (팀원 누구나, 전선 근처에서): 선전포고 병력의 10%까지, 선전포고 때 병력은 못 뺌
    reinforce(nid, battleId, front, amount) {
      const n = this.nation(nid), b = this.s.battles.find((x) => x.id === battleId);
      if (!n || !b || b.att !== nid) return { ok: false, err: '우리가 공격하는 전투에만 충원할 수 있어요' };
      if (!(front >= 0 && front < b.F)) return { ok: false, err: '그런 전선이 없어요' };
      amount = Math.trunc(+amount || 0); if (!amount) return { ok: false, err: '숫자를 적어 주세요' };
      b.ar = b.ar || b.a.map(() => 0);
      const cap = Math.floor(NUM.reinforcePct * sum(b.a)), used = sum(b.ar);
      if (amount > 0) {
        if (used + amount > cap) return { ok: false, err: `충원은 모든 전선 합쳐 ${cap}명까지예요 (남은 ${cap - used}명)` };
        if (amount > n.army) return { ok: false, err: `나라 병력이 모자라요 (남은 ${n.army})` };
      } else if (-amount > b.ar[front]) return { ok: false, err: `이 전선에서 뺄 수 있는 충원 병력은 ${b.ar[front]}명이에요 (선전포고 때 병력은 못 빼요)` };
      n.army -= amount; b.ar[front] += amount;
      return { ok: true, amount, now: b.a[front] + b.ar[front], used: sum(b.ar), cap };
    }
    // 첩보: 공격해 온 나라의 전선 하나 병력 보기 (방어할 때만). 그 나라 전용 첩보 → 없으면 아무 나라용 첩보
    useIntel(nid, battleId) {
      const n = this.nation(nid), b = this.s.battles.find((x) => x.id === battleId && x.def === nid);
      if (!n || !b) return { ok: false, err: '공격받는 전투에만 쓸 수 있어요' };
      b.rev = b.rev || [];
      const left = b.a.map((_, f) => f).filter((f) => !b.rev.includes(f));
      if (!left.length) return { ok: false, err: '모든 전선을 다 알아냈어요' };
      n.intel = n.intel || {};
      if ((n.intel[b.att] || 0) > 0) n.intel[b.att]--; else if ((n.intelAny || 0) > 0) n.intelAny--; else return { ok: false, err: '쓸 수 있는 첩보가 없어요' };
      const f = left[Math.floor(Math.random() * left.length)]; b.rev.push(f);
      return { ok: true, front: f, troops: b.a[f] + ((b.ar || [])[f] || 0) };
    }
    refund(b) { const A = this.nation(b.att), D = this.nation(b.def); if (A && !A.dead) A.army += sum(b.a) + sum(b.ar); if (D && !D.dead && b.d) D.army += sum(b.d); for (const h of b.help || []) { const H = this.nation(h.nid); if (H && !H.dead) H.army += sum(h.t); } }
    publicBattles() { return this.s.battles.map((b) => ({ id: b.id, target: b.target, att: b.att, def: b.def, f: b.f || null, F: b.F, slot: b.slot })); }
    // 방어 배치 (왕만 — 서버에서 확인): 막을 병력 수와 배치는 전투 전까지 몇 번이든 바꿀 수 있음
    defend(nid, battleId, troops) {
      const n = this.nation(nid);
      const b = this.s.battles.find((x) => x.def === nid && x.id === battleId);
      if (!n || !b) return { ok: false, err: '방어할 전투가 없어요' };
      troops = clampTroops(troops, b.F);
      if (!troops) return { ok: false, err: `전선 ${b.F}곳에 모두 병력을 정해 주세요` };
      const prev = b.d ? sum(b.d) : 0;
      if (sum(troops) > n.army + prev) return { ok: false, err: `병력이 모자라요 (쓸 수 있는 병력 ${n.army + prev})` };
      if (!okMin(troops)) return { ok: false, err: `모든 전선에 최소 ${minPerFront(sum(troops), b.F)}명은 배치해야 해요 (막을 병력 ÷ 전선 수의 20%)` };
      n.army += prev - sum(troops);
      b.d = troops; n.lastDef = troops.slice();
      return { ok: true };
    }
    // 자동 방어: 남은 병력을 아직 배치 안 한 전투 수로 나누고, 기본 비율로 전선에 나눈 뒤 최소치를 맞춤
    autoDefense(D, b, pending) {
      const left = pending.filter((x) => x.def === b.def && !x.d && !x._done).length || 1;
      const pool = Math.floor(D.army / left), F = b.F;
      const r0 = D.defaultDef && sum(D.defaultDef) > 0 ? D.defaultDef : [1];
      const w = Array.from({ length: F }, (_, i) => r0[i % r0.length]);
      let d = w.map((v) => Math.floor(pool * v / (sum(w) || 1)));
      d[0] += pool - sum(d);
      const m = minPerFront(pool, F);
      for (let i = 0; i < F; i++) if (d[i] < m) { let need = m - d[i]; d[i] = m; while (need > 0) { let j = d.indexOf(Math.max(...d)); if (d[j] <= m) break; const k = Math.min(need, d[j] - m); d[j] -= k; need -= k; } }
      D.army -= sum(d);
      return d;
    }

    // 13시·22시: 그 전투 시간의 전투를 한 번에 처리. slot 이 없으면 전부 처리 (테스트용)
    resolveAll(slot) {
      const reports = [];
      const pending = this.s.battles.filter((b) => slot == null || b.slot == null || b.slot <= slot).sort((x, y) => x.id - y.id);
      this.s.battles = this.s.battles.filter((b) => !pending.includes(b));
      for (const b of pending) {
        const A = this.nation(b.att), D = this.nation(b.def);
        if (!A || A.dead || !D || D.dead || this.s.owner[b.target] !== b.def) { this.refund(b); continue; }
        const F = b.F, ar = b.ar || b.a.map(() => 0), aMain = b.a.map((v, i) => v + ar[i]);
        let d0 = b.d, auto = false;
        if (!d0) { d0 = this.autoDefense(D, b, pending); auto = true; }
        const help = (b.help || []).filter((h) => { const H = this.nation(h.nid); return H && !H.dead; });
        const hA = help.filter((h) => h.side === 'att'), hD = help.filter((h) => h.side === 'def');
        const aT = aMain.map((v, i) => v + hA.reduce((x, h) => x + (h.t[i] || 0), 0)), d = d0.map((v, i) => v + hD.reduce((x, h) => x + (h.t[i] || 0), 0)); // 동맹 병력 합침
        b._done = true;
        const effD = d.map((v) => Math.round(v * NUM.defBonus * 10) / 10);
        const fronts = aT.map((v, i) => (v > effD[i] ? 'att' : 'def')); // 같으면 방어 승
        const attWon = fronts.filter((f) => f === 'att').length, defWon = F - attWon;
        const attWins = attWon * 2 > F;
        // 병력 손실 (전선마다, 란체스터 제곱 법칙): 이긴 쪽 남는 병력 = √(이긴² − 진²), 진 쪽은 20%만 살아 돌아옴
        let survA = 0, survD = 0;
        for (let i = 0; i < F; i++) {
          if (fronts[i] === 'att') { survA += Math.floor(Math.sqrt(Math.max(0, aT[i] ** 2 - effD[i] ** 2))); survD += Math.floor(d[i] * NUM.loserSurvive); }
          else { survD += Math.min(d[i], Math.floor(Math.sqrt(Math.max(0, effD[i] ** 2 - aT[i] ** 2)) / NUM.defBonus)); survA += Math.floor(aT[i] * NUM.loserSurvive); }
        }
        const lossA = sum(aT) - survA, lossD = sum(d) - survD;
        // 살아남은 병력: 낸 병력 비율로 나눔. 동맹 참전 병력은 살아남으면 참전한 나라로 돌아감
        const helpers = help.map((h) => { const H = this.nation(h.nid), tot = sum(h.side === 'att' ? aT : d) || 1, sent = sum(h.t), surv = Math.floor((h.side === 'att' ? survA : survD) * sent / tot); return { nid: h.nid, name: H.name, side: h.side, sent, surv, share: sent / tot }; });
        for (const h of helpers) this.nation(h.nid).army += h.surv;
        A.army += survA - helpers.filter((h) => h.side === 'att').reduce((x, h) => x + h.surv, 0); D.army += survD - helpers.filter((h) => h.side === 'def').reduce((x, h) => x + h.surv, 0);
        const rep = {
          id: b.id, night: b.night, slot: b.slot, target: b.target, att: b.att, def: b.def, attName: A.name, defName: D.name, F,
          a: aT, d, autoDef: auto, effA: aT, effD, fronts, attWon, defWon, winner: attWins ? 'att' : 'def', lossA, lossD,
          capital: b.target === D.capital, lost: [], loot: null, prisoners: 0, destroyed: false, newCapital: null, members: null, helpers,
        };
        if (attWins) {
          // 잃는 영역 수 = ⌈방어팀 영역 수 × (공격이 이긴 전선 − 방어가 이긴 전선) ÷ 전선 수⌉
          const mine = this.territoriesOf(D.id), k = mine.length;
          const L = Math.min(k, Math.max(1, Math.ceil(k * (attWon - defWon) / F)));
          // 순서: 선전포고한 영역 → 공격팀 땅(빼앗은 땅 포함)에서 가까운 영역 → 같으면 수도가 아닌 곳 먼저
          const lost = [b.target]; this.s.owner[b.target] = A.id;
          while (lost.length < L) {
            const dist = this.distFrom(this.territoriesOf(A.id));
            const cand = this.territoriesOf(D.id).sort((x, y) => (dist[x] ?? 99) - (dist[y] ?? 99) || (x === D.capital) - (y === D.capital) || x - y);
            if (!cand.length) break; lost.push(cand[0]); this.s.owner[cand[0]] = A.id;
          }
          rep.lost = lost;
          // 재료: 잃은 영역 비율만큼 걸리고, 그중 10%가 공격팀으로, 나머지는 버려짐
          const share = lost.length / k, loot = {};
          const take = (obj, key) => { const v = Math.floor((obj[key] || 0) * share); obj[key] = (obj[key] || 0) - v; return v; };
          // 동맹과 함께 이기면 낸 병력 비율로 나눔
          const winners = [{ N: A, share: 1 - helpers.filter((h) => h.side === 'att').reduce((x, h) => x + h.share, 0) }, ...helpers.filter((h) => h.side === 'att').map((h) => ({ N: this.nation(h.nid), share: h.share }))];
          const give = (key, g, items) => { let left = g; winners.forEach((w, wi) => { const part = wi === winners.length - 1 ? left : Math.floor(g * w.share); left -= part; if (items) { w.N.items = normItems(w.N.items); w.N.items[key] = (w.N.items[key] || 0) + part; } else w.N[key] = (w.N[key] || 0) + part; }); };
          for (const key of ['wood', 'stone', 'ore']) { const v = take(D, key); const g = Math.floor(v * NUM.lootPct); give(key, g, false); loot[key] = g; }
          D.items = normItems(D.items); A.items = normItems(A.items);
          for (const key of Object.keys(D.items)) { const v = take(D.items, key); const g = Math.floor(v * NUM.lootPct); give(key, g, true); loot[key] = g; }
          rep.loot = loot;
          // 빼앗은 영역의 저장소 입구·설치물은 공격팀 것
          for (const [ti, e] of Object.entries(this.s.tiles || {})) if (e.n === D.id && lost.includes(this.tileTerr ? this.tileTerr(+ti) : -1)) e.n = A.id;
          if (this.territoriesOf(D.id).length === 0) { rep.destroyed = true; rep.members = D.members.slice(); this.destroy(D); }
          else if (lost.includes(D.capital)) {
            // 강제 천도: 남은 영역 중 공격팀에게서 가장 먼 곳
            const dist = this.distFrom(this.territoriesOf(A.id));
            const far = this.territoriesOf(D.id).sort((x, y) => (dist[y] ?? 99) - (dist[x] ?? 99) || x - y)[0];
            D.capital = far; D.capitalMovedAt = 0; rep.newCapital = far;
          }
        } else {
          const pr = Math.floor(lossA * NUM.prisonerPct); D.army += pr; rep.prisoners = pr; // 방어 보상: 포로
        }
        // 병영 열기: 영역전에서 처음 이긴 나라 (공격·방어·동맹 참전 모두)
        const winSide = attWins ? 'att' : 'def', wins = [attWins ? A : D, ...helpers.filter((h) => h.side === winSide).map((h) => this.nation(h.nid))];
        rep.unlocked = wins.filter((x) => x && !x.dead && !x.raceOpen).map((x) => { x.raceOpen = true; return x.id; });
        reports.push(rep);
      }
      this.s.reports = this.s.reports.concat(reports).slice(-300);
      this.s.night += 1;
      return reports;
    }
    // 모든 영역을 잃은 나라: 멸망 → 팀원은 유랑민
    destroy(D) {
      D.dead = true; D.army = 0; D.coin = 0; D.wood = 0; D.stone = 0; D.ore = 0; D.items = {}; D.members = []; D.destroyedAt = Date.now();
      for (const b of this.s.battles.filter((x) => x.att === D.id || x.def === D.id)) this.refund(b);
      this.s.battles = this.s.battles.filter((x) => x.att !== D.id && x.def !== D.id);
    }
    setRace(nid, race) { const n = this.nation(nid); if (!n || !RACES.includes(race)) return { ok: false, err: '그런 종족이 없어요' }; if (!n.raceOpen) return { ok: false, err: '병영은 영역전에서 처음 이기면 열려요' }; n.race = race; return { ok: true }; }
    // 천도 (왕만 — 서버에서 확인): 비용, 우리 영역, 전투 대기 중 불가, 하루에 한 번
    moveCapital(nid, tid, now) {
      const n = this.nation(nid);
      if (!n || n.dead) return { ok: false, err: '나라가 없어요' };
      if (this.s.owner[tid] !== nid) return { ok: false, err: '우리 영역으로만 천도할 수 있어요' };
      if (tid === n.capital) return { ok: false, err: '이미 수도예요' };
      if (this.s.battles.some((b) => b.def === nid)) return { ok: false, err: '선전포고를 받은 동안은 천도할 수 없어요' };
      const wait = (n.capitalMovedAt || 0) + NUM.capitalMoveCooldownH * 3600e3 - now;
      if (wait > 0) return { ok: false, err: `천도는 하루에 한 번이에요 (${Math.ceil(wait / 3600e3)}시간 뒤)` };
      { const lack = Object.entries(NUM.capitalMoveCost).filter(([k, v]) => (n[k] || 0) < v); if (lack.length) return { ok: false, err: `저장소 재료가 모자라요 (천도: ${costText(NUM.capitalMoveCost)})` }; }
      for (const [k, v] of Object.entries(NUM.capitalMoveCost)) n[k] -= v; n.oldCapitals = (n.oldCapitals || []).concat(n.capital).slice(-20); n.capital = tid; n.capitalMovedAt = now;
      return { ok: true };
    }

    // ---------------------------------------------------------- 참가자에게 보낼 화면 정보
    publicNations() {
      const out = {};
      for (const n of Object.values(this.s.nations)) out[n.id] = { id: n.id, name: n.name, team: n.team, color: n.color, capital: n.capital, dead: n.dead, kingName: n.kingName, provinces: n.provinces, members: n.members.length, store: n.storePos || null, portal: n.portalPos || null, ally: n.ally || null, storeLv: storeLevel(n), race: n.raceOpen ? (n.race || RACES[(n.team | 0) % 3]) : 'human', raceOpen: !!n.raceOpen };
      return out;
    }
    view(nid, key) {
      const n = this.nation(nid);
      if (!n) return null;
      return {
        me: {
          id: n.id, name: n.name, team: n.team, color: n.color, capital: n.capital, army: n.army, coin: n.coin, actions: n.actions,
          defaultDef: n.defaultDef || null, intelAny: n.intelAny || 0, intel: n.intel || {},
          wood: n.wood || 0, stone: n.stone || 0, ore: n.ore || 0, items: normItems(n.items),
          raceOpen: !!n.raceOpen, isKing: n.king === key, kingName: n.kingName, members: n.members.length, territories: this.territoriesOf(n.id).length,
          declaresLeft: this.declaresLeft(n.id, this.s.curSlot), provinces: n.provinces, code: n.code,
          // 접속 열쇠(토큰)는 절대 내보내지 않는다: 순번만
          memberList: n.members.map((k, i) => ({ idx: i, name: (n.memberNames || {})[k] || '?', king: k === n.king, me: k === key })),
        },
        night: this.s.night,
        outgoing: this.s.battles.filter((b) => b.att === n.id).map((b) => ({ id: b.id, target: b.target, def: b.def, a: b.a, ar: b.ar || b.a.map(() => 0), F: b.F, cap: Math.floor(NUM.reinforcePct * sum(b.a)), f: b.f || null, slot: b.slot })),
        // 공격 병력은 숨김 (첩보로 알아낸 전선만 보임)
        incoming: this.s.battles.filter((b) => b.def === n.id).map((b) => ({ id: b.id, target: b.target, att: b.att, d: b.d, F: b.F, f: b.f || null, slot: b.slot, rev: (b.rev || []).map((f) => ({ f, n: b.a[f] + ((b.ar || [])[f] || 0) })), intel: ((n.intel || {})[b.att] || 0) + (n.intelAny || 0) })),
        reports: this.s.reports.filter((r) => r.att === n.id || r.def === n.id || (r.helpers || []).some((h) => h.nid === n.id)).slice(-12),
        allies: this.allyOf(n.id).map((x) => ({ id: x, name: this.nation(x).name, color: this.nation(x).color })),
        allyIn: (this.s.allyReq || []).filter((r) => r.to === n.id && this.nation(r.from) && !this.nation(r.from).dead).map((r) => ({ from: r.from, name: this.nation(r.from).name, color: this.nation(r.from).color })),
        allyOut: (this.s.allyReq || []).filter((r) => r.from === n.id).map((r) => r.to),
        allyBattles: this.s.battles.filter((b) => b.att !== n.id && b.def !== n.id && (this.allyOf(n.id).includes(b.att) || this.allyOf(n.id).includes(b.def))).map((b) => { const mine = (b.help || []).find((h) => h.nid === n.id); return { id: b.id, target: b.target, att: b.att, def: b.def, F: b.F, slot: b.slot, side: this.allyOf(n.id).includes(b.att) ? 'att' : 'def', joined: mine ? mine.t : null, helpers: (b.help || []).map((h) => ({ nid: h.nid, side: h.side })) }; }),
      };
    }
  }

  // 답 비교: 공백 무시, 숫자면 값으로 (7 = 7.0 = 07), 분수 a/b 도 값으로
  function sameAnswer(given, accepts) {
    const norm = (v) => String(v == null ? '' : v).replace(/\s+/g, '').replace(/[,]/g, '').toLowerCase();
    const num = (v) => { const m = /^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(v); if (m) return +m[1] / +m[2]; return /^-?\d+(\.\d+)?$/.test(v) ? +v : NaN; };
    const g = norm(given);
    if (!g) return false;
    return (accepts || []).some((a) => { const x = norm(a); if (x === g) return true; const nx = num(x), ng = num(g); return !isNaN(nx) && !isNaN(ng) && Math.abs(nx - ng) < 1e-9; });
  }

  // 영토 이름 (번호로 고정 — 화면과 서버 알림이 같은 이름을 씀)
  const SYL = ['라온', '솔빛', '미르', '벼리', '가람', '누리', '다온', '초롱', '하람', '윤슬', '아라', '한결', '새벽', '별하', '온새', '나린', '해솔', '그루', '여울', '도담', '마루', '보람', '시나', '이든'];
  const SUFFIX = { inner: '령', middle: '주', frontier: ' 변경' };
  function terrName(t) {
    const a = SYL[(t.id * 7) % SYL.length];
    if (t.region) return `${t.region} ${a}`;
    const b = ['', '', '동', '서', '남', '북'][(t.id * 13) % 6]; return a + b + SUFFIX[t.ring];
  }
  // 지도 전체 이름 정하기: 같은 이름이 나오면 뒤에 동·서·남·북·2… 를 붙여 모두 다르게 (번호 순서라 화면·서버 같음)
  function nameAll(territories) {
    const used = new Set(), out = {};
    for (const t of territories.slice().sort((x, y) => x.id - y.id)) {
      const base = terrName(t); let nm = base;
      for (let k = 0; used.has(nm); k++) nm = base + ([' 동', ' 서', ' 남', ' 북'][k] || ' ' + (k - 2));
      used.add(nm); out[t.id] = nm;
    }
    return out;
  }
  // 하늘 포털 자리: 수도 후보 영토는 지도에 정해진 자리, 그 밖의 영토(천도한 수도 등)는 제단 위쪽의 걸을 수 있는 칸
  const PORTAL_OFFS = [[4, 1], [-4, 1], [4, 3], [-4, 3], [5, 0], [-5, 0], [3, 4], [-3, 4], [0, 5], [0, -5]]; // 비석이 커져서 포털은 옆으로
  function portalSpot(t, tileAt) {
    if (t.portal) return t.portal;
    for (const [dx, dy] of PORTAL_OFFS) { const x = t.altar[0] + dx, y = t.altar[1] + dy, k = tileAt(x, y); if ((k === T.GRASS || k === T.FOREST || k === T.SAND) && !treeKind(k, x, y) && (tileAt(x, y + 1) === T.GRASS || tileAt(x, y + 1) === T.SAND || tileAt(x, y + 1) === T.FOREST)) return [x, y]; }
    return [t.altar[0], t.altar[1] - 2];
  }
  // ------------------------------------------------------------ 제단 퍼즐: 스도쿠 · 슬라이딩
  const shuffle = (a, rnd = Math.random) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // 스도쿠 8×8 (상자 2×4): 꽉 찬 판을 만들고 givens 칸만 남김. 답은 '규칙에 맞고 처음 칸과 같으면' 정답 (답이 여럿이어도 됨)
  const SDK = { n: 8, br: 2, bc: 4 }; // 9×9는 너무 오래 걸려서 8×8 (가로·세로·2×4 칸에 1~8 한 번씩)
  function genSudoku(givens = NUM.sudokuGivens, rnd = Math.random) {
    const N = SDK.n, NN = N * N, g = new Array(NN).fill(0), vals = Array.from({ length: N }, (_, i) => i + 1);
    const ok = (i, v) => { const r = Math.floor(i / N), c = i % N, r0 = r - r % SDK.br, c0 = c - c % SDK.bc; for (let k = 0; k < N; k++) { if (g[r * N + k] === v || g[k * N + c] === v || g[(r0 + Math.floor(k / SDK.bc)) * N + c0 + k % SDK.bc] === v) return false; } return true; };
    const fill = (i) => { if (i === NN) return true; for (const v of shuffle(vals.slice(), rnd)) if (ok(i, v)) { g[i] = v; if (fill(i + 1)) return true; g[i] = 0; } return false; };
    fill(0);
    const keep = new Set(shuffle([...Array(NN).keys()], rnd).slice(0, Math.min(NN - 8, givens)));
    return g.map((v, i) => (keep.has(i) ? v : 0));
  }
  function checkSudoku(puzzle, ans) {
    const N = SDK.n, NN = N * N; if (!Array.isArray(ans) || ans.length !== NN || !Array.isArray(puzzle) || puzzle.length !== NN) return false;
    const a = ans.map((v) => v | 0);
    if (a.some((v, i) => v < 1 || v > N || (puzzle[i] && puzzle[i] !== v))) return false;
    for (let k = 0; k < N; k++) {
      const row = new Set(), col = new Set(), box = new Set(), r0 = Math.floor(k / (N / SDK.bc)) * SDK.br, c0 = (k % (N / SDK.bc)) * SDK.bc;
      for (let j = 0; j < N; j++) { row.add(a[k * N + j]); col.add(a[j * N + k]); box.add(a[(r0 + Math.floor(j / SDK.bc)) * N + c0 + j % SDK.bc]); }
      if (row.size !== N || col.size !== N || box.size !== N) return false;
    }
    return true;
  }
  // 슬라이딩 퍼즐 3×3 (0 = 빈칸): 맞춘 상태에서 무작위로 움직여 섞음 → 항상 풀 수 있음
  const SLIDE_DONE = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  const slideNext = (b, tile) => { const z = b.indexOf(0), i = b.indexOf(tile); if (i < 0 || tile === 0) return null; const zr = Math.floor(z / 3), zc = z % 3, r = Math.floor(i / 3), c = i % 3; if (Math.abs(zr - r) + Math.abs(zc - c) !== 1) return null; const nb = b.slice(); nb[z] = tile; nb[i] = 0; return nb; };
  function genSlide(steps = 60, rnd = Math.random) {
    let b = SLIDE_DONE.slice(), last = -1;
    for (let k = 0; k < steps; k++) { const z = b.indexOf(0), zr = Math.floor(z / 3), zc = z % 3; const opts = [[zr - 1, zc], [zr + 1, zc], [zr, zc - 1], [zr, zc + 1]].filter(([r, c]) => r >= 0 && r < 3 && c >= 0 && c < 3).map(([r, c]) => b[r * 3 + c]).filter((t) => t !== last); const t = opts[Math.floor(rnd() * opts.length)]; b = slideNext(b, t); last = t; }
    if (b.join() === SLIDE_DONE.join()) return genSlide(steps + 1, rnd);
    return b;
  }
  // moves: 움직인 숫자 칸들 (빈칸 옆 칸만 움직일 수 있음)
  function checkSlide(start, moves) {
    if (!Array.isArray(moves) || moves.length > 2000) return false;
    let b = start.slice();
    for (const t of moves) { const nb = slideNext(b, t | 0); if (!nb) return false; b = nb; }
    return b.join() === SLIDE_DONE.join();
  }

  // 금광 기본 위치: 영토마다 1곳. 제단에서 4칸 이상, 저장소 자리에서 3칸 이상 떨어진 걸을 수 있는 칸
  function mineSpot(t, tileAt, terrAt) {
    const st = t.capitalCandidate ? storageSpot(t, tileAt) : null;
    for (let k = 0; k < 60; k++) {
      const x = t.altar[0] + Math.round((hash(t.id, k, 11) - 0.5) * 18), y = t.altar[1] + Math.round((hash(t.id, k, 12) - 0.5) * 18), g = tileAt(x, y);
      if (Math.abs(x - t.altar[0]) + Math.abs(y - t.altar[1]) < 4 || terrAt(x, y) !== t.id) continue;
      if (!(g === T.GRASS || g === T.FOREST || g === T.SAND) || treeKind(g, x, y)) continue;
      if (st && Math.max(Math.abs(st[0] - x), Math.abs(st[1] - y)) < 3) continue;
      if (t.portal && Math.max(Math.abs(t.portal[0] - x), Math.abs(t.portal[1] - y)) < 2) continue;
      return [x, y];
    }
    return null;
  }
  const notorietyTier = (v) => { const T2 = NUM.notorietyTiers; let k = 0; for (let i = 0; i < T2.length; i++) if ((v || 0) >= T2[i].min) k = i; return k; };
  // 이름 옆 표시: 마이너스 = 체포왕 👮, 1~199 💀, 200~499 💀💀, 500 이상 💀💀💀
  const notorietyBadge = (v) => (v < 0 ? '👮' : v <= 0 ? '' : v < 200 ? '💀' : v < 500 ? '💀💀' : '💀💀💀');
  // 날씨: 일차·시간대마다 정해짐 (약 30% 비). 비 오면 낚시 입질이 빠르고 귀한 물고기가 잘 잡힘
  function weatherOf(ms = Date.now()) { const blk = Math.floor(ms / 1800e3); return hash(blk, 991, 17) < NUM.rainChance ? 'rain' : 'clear'; } // 가끔 30분씩 비 (30분 칸마다 정함)
  // 머리 장식 가격 (개인 지갑으로 삼)
  // 직업 (오프라인 점심 전직 → 관리자가 정해 줌). w = 실시간 전투 무기
  // ---- 직업 (12/10 새로, docs/JOBS.md). Lv10 견습(각성1, 바꾸기 OK) → Lv20 각성2(평생) → Lv40 각성3
  // c2·c3 = 조건: [[또는 1], [또는 2]] · 각 칸 안은 "그리고". { k: 통계 이름, n: 몇 } = 셀 수 있음 · { t } 만 = 준비 중 (아직 그 시스템이 없음 → 지금은 Lv만 보고 통과)
  // now = 지금 실제로 되는 효과 (단계별) · later = 시스템이 생기면 넣을 효과 · titles = 각성3에서 고르는 칭호 (실제 사람·회사·남의 캐릭터 이름은 뺌)
  const JOB_LV = [10, 20, 40];
  const JOBS = {
    mage: { name: '마법사', icon: '🔮', tool: 'j_mage', stage: ['마법사 견습', '마법사', '대마법사'], mpMul: [0.9, 0.7, 0.5], natMp: 0.7, spellMob: [1, 1.15, 1.3], // 마법이 몬스터에게 피해 (마법사 ×1/1.15/1.3) · 각성3 = 우리 나라 모두 마나 −30%
      now: ['마나 −10% · 마법이 몬스터에게 피해 · 보스 마법 +10%', '마나 −30% · 몬스터에게 마법 ×1.15 · 보스 마법 +20% · 궁극(Ⅲ) 마법 배우기', '마나 −50% · 몬스터 마법 ×1.3 · 보스 마법 +40% · 우리 나라 모두 마나 −30%'], // 12/11 궁극(Ⅲ) 마법 새로 배우기 = 마법사 각성2부터 (Ⅰ·Ⅱ 생활 마법은 누구나 · 이미 배운 Ⅲ는 그대로)
      c2: [[{ k: 'magic', n: 10, t: '마법 10번 쓰기 (숙련도)' }]], c3: [[{ k: 'magic', n: 30, t: '마법 30번 쓰기 (숙련도)' }, { k: 'troBoss', n: 1, t: '보스 전리품 (속성 몬스터 아이템) 1종' }]],
      titles: ['화마', '방화범', '흑백요리사', '인페르노', '김연아', '엘사', '올라프', '지각', '지진', '세계수', '어머니', '대모', '실프', '태풍'] },
    sword: { name: '검사', icon: '⚔️', tool: 'j_sword', stage: ['검사 견습', '기사', '소드마스터'], mobWide: [96, 160, 224], mobReach: [48, 64, 96], charge: [1.8, 2, 3], raid: { r: 8, dmg: 1.1, guard: 0.8 }, // 몬스터에게만: 근접 범위 3×1 → 5×2 → 7×3 칸 · 차징 최대 · 각성3 = 보스 둘레 8칸 우리 나라 사람 보스 피해 +10%·받는 피해 −20%
      now: ['몬스터: 근접 3×1칸 · 일반 +20% (희귀 +10 · 보스 +5) · 차징 ×1.8', '몬스터: 근접 5×2칸 · 일반 +50% (희귀 +30 · 보스 +10) · 차징 ×2', '몬스터: 근접 7×3칸 · 일반 +80% (희귀 +50 · 보스 +30) · 차징 ×3 · 둘레 8칸 우리 편 보스 피해 +10%·받는 피해 −20%'], later: '',
      c2: [[{ k: 'tro1x10', n: 5, t: '일반 몬스터 5종 전리품 각 10개 (모은 수)' }], [{ k: 'troBoss', n: 3, t: '보스 3종 전리품 각 1개' }]], c3: [[{ k: 'troBoss', n: 4, t: '모든 보스(4종) 전리품 1개씩' }]],
      titles: ['제일검', '제이검', '천마', '무림맹주', '화산신룡', '변호사'] },
    gardener: { name: '정원사', icon: '🌱', tool: 'j_gardener', stage: ['정원사 견습', '정원사', '대정원사'], grow: [1.2, 1.5, 2], harvestN: [3, 10, 15], harvestAll: [0, 0, 1], plantN: [3, 10, 20], gold: [0, 0.05, 0.15], goldX: 5, mine: [1, 1, 1.25],
      now: ['내가 심은 묘목·작물 +20% 빨리', '작물 +50% 빨리 · 10×10 한 번에 수확·심기 · 심은 작물 5% 황금 (5배)', '작물 2배 빨리 · 우리 나라 다 자란 작물 한 번에 전부 수확 · 20×20 심기 · 황금 15% · 내가 심은 작물 1.25배 💎'], later: '',
      c2: [[{ k: 'plantDex', n: 30, pct: 1, t: '식물 도감 30%' }]], c3: [[{ k: 'plantDex', n: 65, pct: 1, t: '식물 도감 65%' }, { k: 'harvest', n: 10000, t: '누적 수확 10,000칸' }]],
      titles: ['식물인간', '이상해씨', '카더가든', '농부', '트랙터'] },
    fisher: { name: '낚시꾼', icon: '🎣', tool: 'j_fisher', stage: ['낚시꾼 견습', '낚시꾼', '강태공'], fishMul: 2, skipQ: [0, 0.3, 0.6], goldFish: [0, 0.3, 0.5], pearl: [0.05, 0.08, 0.12], pearlCoin: [30, 50, 80], // 12/11 특수 아이템 = 🐚 진주 (낚을 때 가끔 · 내 코인) · 미끼는 안 만듦 (🫧 잘 낚이는 곳 + 비 = 미끼 역할)
      now: ['하루 낚시 2배 · 잘 낚이는 곳 보임 🫧 · 🐚 진주 5% (+30코인)', '낚시 2배 · 🫧 · 문제 없이 30% · 황금 손맛 30% (2마리) · 🐚 진주 8% (+50)', '낚시 2배 · 🫧 · 문제 없이 60% · 황금 손맛 50% (2마리) · 🐚 진주 12% (+80)'],
      c2: [[{ k: 'fishDex', n: 30, pct: 1, t: '낚시 도감 30%' }]], c3: [[{ k: 'fishDex', n: 65, pct: 1, t: '낚시 도감 65%' }]],
      titles: ['이순신', '해상신', '포세이돈', '상어', '해녀', '해남', '수륙양용'] },
    mechanic: { name: '정비공', icon: '🔧', tool: 'j_mechanic', stage: ['정비공 견습', '대장장이', '명장'],
      tower: [1.2, 1.3, 1.4], spike: [1.2, 1.4, 1.4], tuHp: [1.1, 1.3, 1.3], tuRate: [1, 1.2, 1.2], fixCost: [1, 0.5, 0], flagFx: [1, 1, 1.5], boost: { st: 3, ms: 3000, cdMs: 300000, mul: 2 }, // boost = 명장 차징 스킬 (던전에서 망치 R 꾹) · 던전 터렛 (놓은 사람 단계): 화살 탑·가시 덫 피해 · 체력 · 연사 · 고치기 재료 · 깃발 효과
      now: ['우리 벽·기둥 고치기 · 던전 터렛: 화살 탑 +20% · 덫 +20% · 체력 +10% · 부서진 터렛 고치기 (M)', '터렛: 화살 탑 +30% · 연사 +20% · 덫 +40% · 체력 +30% · 응원 깃발 만들기 · 고치기 재료 반', '터렛: 모두 +40% · 고치기 공짜 · 응원 깃발 효과 ×1.5 · 차징 스킬 (던전에서 망치 R 꾹): 내 터렛 3초 동안 공격 속도 2배 (5분에 한 번)'], later: '',
      c2: [[{ k: 'turretKills', n: 1, t: '터렛으로 사람 1명 쓰러뜨리기' }], [{ k: 'turretsBuilt', n: 20, t: '터렛 20개 만들기' }]], c3: [[{ k: 'turretKills', n: 10, t: '터렛으로 사람 10명' }], [{ k: 'turretsBuilt', n: 50, t: '터렛 50개 만들기' }]],
      titles: ['사이보그', '헤파이스토스', '제철', '포스코'] },
    archer: { name: '궁수', icon: '🏹', tool: 'j_archer', stage: ['궁수 견습', '활잡이', '명궁'], atkSpd: [1.3, 1.5, 1.6], stillSec: [0, 10, 5], stillTiles: [0, 3, 5], baseTiles: [0, 0, 2], natSpeed: 1.05, // 몬스터 영역: 활 공격 속도 · 가만히 N초 = 사거리 +칸 · 각성3 = 우리 나라 모두 이동 +5%
      now: ['몬스터: 활 속도 +30% · 원거리 +30%', '몬스터: 활 속도 +50% · 10초 가만히 = 사거리 +3칸 · 보스 +10%', '몬스터: 활 속도 +60% · 사거리 +2칸 · 5초 가만히 = +5칸 · 보스 +15% · 우리 나라 모두 이동 +5%'], later: '',
      c2: [[{ k: 'rangedKills', n: 30, t: '원거리로 몬스터 30마리' }]], c3: [[{ k: 'farHits', n: 10, t: '최대 사거리에서 몬스터 10번 맞히기' }]],
      titles: ['궁수', '엘프', '마탄의 사수', '서부의 지배자', '주몽'] },
    alchemist: { name: '연금술사', icon: '⚗️', tool: 'j_alchemist', stage: ['연금술사 견습', '연금술사', '대연금술사'], potFx: [1.1, 1.25, 1.5], potCut: [0.2, 0.35, 0.5], potN: [1, 2, 3], throwR: [1, 2, 3], potSec: [1, 1.3, 1.3], natPot: 1.15, // 물약 효과·재료·한 번에 여러 개 · 회복 물약 던지기 3×3/5×5/7×7 · 지속 +30% · 각성3 = 우리 나라 모두 물약 +15%
      now: ['물약 효과 +10% · 재료 −20% · 회복 물약 던지기 (앞 3×3 우리 편) · 큰 회복 물약', '물약 +25% · 재료 −35% · 한 번에 2개 · 던지기 5×5 · 독 물약 · 지속 +30%', '물약 +50% · 재료 −50% · 한 번에 3개 · 던지기 7×7 · 부활 물약 · 우리 나라 모두 물약 +15%'], later: '물약 도감을 다 채우면 우리 나라 최대 마나 +10%',
      c2: [[{ k: 'brew', n: 100, t: '물약 100개 만들기' }], [{ k: 'potDex', n: 30, pct: 1, t: '물약 도감 30%' }]], c3: [[{ k: 'brew', n: 500, t: '물약 500개 만들기' }, { k: 'potDex', n: 65, pct: 1, t: '물약 도감 65%' }, { k: 'troRare', n: 1, t: '희귀 몬스터 전리품 1종' }]],
      titles: ['약쟁이', '현자', '마녀', '마남', '중성마녀', '서남일T'] },
    thief: { name: '도적', icon: '🗡️', tool: 'j_thief', stage: ['좀도둑', '도적', '괴도'], stealMul: 2, coinTake: [0.3, 0.4, 0.5], speed: 1.05, sneak: [0, 0.8, 1], sneakSee: 40, // 은신 (각성2~): R 꾹 누른 채 움직이면 몬스터가 바로 옆(40px)이 아니면 못 알아챔 · 걸음 ×0.8 (각성3 ×1)
      now: ['털기 2배 · 이동 +5% · 쓰러뜨린 사람 코인 30% · 몬스터 뒤치기 ×1.5 · 잡으면 +10코인', '털기 2배 · 이동 +5% · 코인 40% · 뒤치기 ×2 · +20코인 · 은신 (R 꾹 = 몬스터가 못 알아챔 · 걸음 −20%)', '털기 2배 · 이동 +5% · 코인 50% · 뒤치기 ×3 · +30코인 · 은신 (안 느려짐) · 보스 전리품 2개'],
      c2: [[{ k: 'steals', n: 10, t: '저장소 털기 10번' }], [{ k: 'backKills', n: 50, t: '몬스터 뒤치기로 50마리' }]], c3: [[{ k: 'steals', n: 50, t: '저장소 털기 50번' }], [{ k: 'wantedSteals', n: 5, t: '현상금 걸린 채(악명 💀💀) 털기 5번' }]],
      titles: ['루팡', '쿠팡', '의적', '홍길동', '헤르메스'] },
  };
  const OLD_JOB = { knight: 'sword', rogue: 'thief', farmer: 'gardener', mage: 'mage', mechanic: 'mechanic', fisher: 'fisher' }; // 예전 직업 → 새 직업 (건축업자는 없어짐)
  const FISH_HOT = { p: 0.035, wait: 0.5, rare: 2 }; // 잘 낚이는 곳: 날마다 물의 3.5% (2×2 덩어리) · 입질 2배 빨리 · 귀한 물고기 2배 · 낚시꾼만 보임
  const fishHotBlock = (bx, by, day) => hash(bx, by, 9100 + (day | 0)) < FISH_HOT.p;
  const fishHot = (x, y, day) => fishHotBlock(x >> 1, y >> 1, day);
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const isJob = (j) => own(JOBS, j); // 'constructor' 같은 이름은 직업 아님
  const jobKey = (j) => (isJob(j) ? j : own(OLD_JOB, j) ? OLD_JOB[j] : null);
  const jobStage = (acc) => (acc && jobKey(acc.job) ? Math.max(1, Math.min(3, acc.jobStage | 0 || 1)) : 0);
  const jobLabel = (j, st) => (JOBS[j] ? `${JOBS[j].name} : 각성${st || 1}` : '직업 없음'); // "마법사 : 각성1"
  const jobFirstTitle = (j) => '최초의 ' + JOBS[j].stage[2];
  function jobTitles(acc) { // 지금 고를 수 있는 칭호
    const j = jobKey(acc && acc.job), st = jobStage(acc); if (!j) return [];
    const J = JOBS[j], out = J.stage.slice(0, st); if (st >= 3) out.push(...J.titles); if ((acc.firsts || []).includes(j)) out.push(jobFirstTitle(j)); return out;
  }
  function fishDexPct(acc) { const d = (acc && acc.dex) || {}, all = Object.keys(FISH); return all.length ? Math.floor((all.filter((k) => d['fi_' + k]).length / all.length) * 100) : 0; }
  // 식물 도감 (12/10 밤 12, Claude): 작물 5 · 황금 작물 5 · 들풀 3 · 나무 4 = 17칸. 거두기·뜯기·베기 하면 acc.dex 에 기록
  const PLANT_DEX = [...Object.keys(CROPS).map((c) => ['pl_' + c, CROPS[c].name]), ...Object.keys(CROPS).map((c) => ['pl_g_' + c, '황금 ' + CROPS[c].name]), ['pl_bush', '덤불'], ['pl_flower', '꽃'], ['pl_fern', '풀'], ['pl_treeA', '큰 나무'], ['pl_treeB', '큰 나무 (짙은)'], ['pl_midA', '작은 나무'], ['pl_midB', '작은 나무 (짙은)']];
  const dexPct = (acc, keys) => { const d = (acc && acc.dex) || {}; return keys.length ? Math.floor((keys.filter((k) => d[k]).length / keys.length) * 100) : 0; };
  const plantDexPct = (acc) => dexPct(acc, PLANT_DEX.map((q) => q[0]));
  const potDexPct = (acc) => dexPct(acc, Object.keys(POTIONS).map((k) => 'po_' + k)); // 물약 도감 = 만들어 본 물약 종류
  const troCount = (acc, tier, n) => { const T = (acc && acc.tro) || {}; return MOB_KEYS.filter((k) => MOBS[k].tier === tier && (T[k] | 0) >= n).length; }; // 전리품 모은 수 (누적 · 팔아도 그대로)
  function jobStatOf(acc, k) { if (k === 'fishDex') return fishDexPct(acc); if (k === 'plantDex') return plantDexPct(acc); if (k === 'potDex') return potDexPct(acc);
    if (k === 'tro1x10') return troCount(acc, 1, 10); if (k === 'troBoss') return troCount(acc, 4, 1); if (k === 'troRare') return troCount(acc, 3, 1); return ((acc && acc.stats) || {})[k] | 0; }
  function jobCond(acc, j, st) { // st 단계로 가는 조건 (2 또는 3) → { ok, pending, alts:[{ ok, ready, items:[{ t, have, n, ok, ready }] }] }
    const J = JOBS[j], C = st === 3 ? J.c3 : J.c2, out = { ok: false, pending: false, alts: [] }; if (!C) return out;
    for (const alt of C) { const items = alt.map((c) => (c.k ? { t: c.t, have: jobStatOf(acc, c.k), n: c.n, pct: !!c.pct, ready: true, ok: jobStatOf(acc, c.k) >= c.n } : { t: c.t, ready: false, ok: true }));
      out.alts.push({ items, ready: items.some((x) => x.ready), ok: items.every((x) => x.ok) }); }
    const ready = out.alts.filter((a) => a.ready);
    if (ready.length) out.ok = ready.some((a) => a.ok); else { out.ok = true; out.pending = true; } // 셀 수 있는 조건이 하나도 없으면 아직은 Lv만 봄
    return out;
  }
  const jobMpMul = (acc, nat) => { const j = jobKey(acc && acc.job), me = j && JOBS[j].mpMul ? JOBS[j].mpMul[jobStage(acc) - 1] : 1; return Math.min(me, nat && nat.mp3 ? JOBS.mage.natMp : 1); }; // nat = 우리 나라 각성3 효과 (겹치지 않음 · 더 센 하나)
  // 싸움 직업 효과 (몬스터에게만 · QUESTIONS 39). 서버와 화면이 같이 씀
  const jobAtkCd = (j, st, W, mobZone) => (W && W.proj && j === 'archer' && mobZone && st ? 1 / JOBS.archer.atkSpd[st - 1] : 1); // 궁수: 활 다시 쏘기 빨라짐
  const jobRangeAdd = (j, st, stillSec) => { if (j !== 'archer' || !st) return 0; const A = JOBS.archer, i = st - 1; return 32 * ((A.baseTiles[i] || 0) + (A.stillSec[i] && stillSec >= A.stillSec[i] ? A.stillTiles[i] : 0)); }; // 궁수: 사거리 +칸
  const canSneak = (j, st) => j === 'thief' && st >= 2;
  // 실시간 전투 무기 (월드 픽셀, 캐릭터 키 48px). 꾹 눌렀다 떼면 차징(×1.8, 범위 ×1.3, 재사용 ×1.5)
  const WEAPONS = {
    fist: { name: '맨주먹', reach: 30, wide: 30, dmg: [2, 3], cd: 500 }, // 12/11: 맨주먹 약하게 (4~6 → 2~3) · 몬스터는 직업 도구·무기로 // price: 3일차부터 대장장이에게 내 코인으로 직접 사야 함 (안 사면 맨주먹)
    sword: { name: '검', price: 400, reach: 46, wide: 44, dmg: [9, 12], cd: 450 },
    dagger: { name: '단검', price: 300, reach: 34, wide: 36, dmg: [6, 8], cd: 300 },
    axe: { name: '망치', price: 450, reach: 52, wide: 58, dmg: [15, 19], cd: 1000 },
    spear: { name: '쇠스랑', price: 350, reach: 82, wide: 20, dmg: [10, 13], cd: 600 },
    bow: { name: '작살', price: 400, proj: 1, range: 300, dmg: [7, 9], cd: 700 },
    magic: { name: '불마법', price: 500, proj: 1, range: 260, dmg: [12, 15], cd: 1200, boom: 40 },
  };
  // 스토리: 멸망 조각 8개 (선포일부터 하루 하나씩 땅 어딘가에 떨어짐). 다 모으면 진실 → 13일차 천사/악마 선택
  const STORY = {
    frags: [
      '……처음 이 세계를 만들 때, 여신은 혼자가 아니었다.',
      '여신 곁에는 늘 그림자처럼 붙어 다니는 누군가가 있었다. 여신은 그를 "친구"라고 불렀다.',
      '친구는 사람들이 웃는 걸 싫어했다. 나라가 하나 세워질 때마다, 그는 말없이 땅 끝을 바라보았다.',
      '"이 세계는 너무 밝아." 그가 말했다. 여신은 그냥 웃어넘겼다.',
      '어느 밤, 하늘에 첫 번째 금이 갔다. 그 아래에서 검은 날개가 펄럭였다.',
      '균열은 저절로 생기지 않는다. 누군가 손톱으로 하늘을 긁고 있었다.',
      '여신은 그날의 기억을 잃었다. 누군가 그 기억을 산산조각 내어 땅에 흩뿌렸으니까.',
      '마지막 조각에 비친 얼굴. 뿔 달린 그림자가 웃고 있었다. "열흘이면 충분해."',
    ],
    sideDay: 13,
  };
  const HAT_PRICE = { crown: 500, halo: 400, wizard: 300, horns: 300, viking: 300, tophat: 250, chef: 200, cat: 200, party: 150, cap: 120, beanie: 120, bow: 100, flower: 80, sprout: 80 };
  // 마법 모양 (위에서 내려다보는 화면 기준) · 실험실에서 실제로 맞는 값 (거리 = 월드 px, 캐릭터 키 ≈ 32)
  // shape: orb 날아가는 구슬 · chain 연쇄 · beam 앞으로 뿜기 · nova 내 둘레 퍼짐 · zone 앞쪽 땅 · line 앞으로 솟는 줄 · wave 밀려가는 물결 · self 나에게 · blink 순간이동
  // st: burn 화상 · slow 느려짐 · freeze 얼음(못 움직임) · stun 기절 · poison 독 · root 묶임 · knock 밀침 · pull 끌어당김 · heal 회복 · shield 보호막 · haste 빨라짐 · drain 흡수
  const MAGIC_COMBAT = {
    root: { shape: 'self', aura: 'burst', r: 46 },
    'nature.t1': { shape: 'self', aura: 'bloom', r: 40, heal: 8 }, 'nature.a': { shape: 'zone', at: 70, r: 26, delay: 0.15, dmg: 6, st: { root: 2 }, look: 'roots' },
    'nature.b': { shape: 'orb', roll: 1, speed: 150, range: 160, r: 9, dmg: 18, knock: 140, pierce: 1, look: 'boulder' }, 'nature.ult': { shape: 'nova', r: 120, dur: 0.9, dmg: 22, st: { stun: 1 }, look: 'quake', shake: 6 },
    'fire.t1': { shape: 'self', aura: 'flame', r: 34, dmg: 4, st: { burn: 2 } }, 'fire.a': { shape: 'orb', speed: 260, range: 220, r: 6, boom: 34, dmg: 16, st: { burn: 3 }, shake: 3 },
    'fire.b': { shape: 'nova', r: 62, dur: 0.45, dmg: 12, st: { burn: 2 }, knock: 60 }, 'fire.ult': { shape: 'zone', at: 100, r: 52, delay: 0.9, dmg: 40, st: { burn: 3 }, look: 'meteor', shake: 8, knock: 120 },
    'bolt.t1': { shape: 'zone', at: 60, r: 20, delay: 0.05, dmg: 10, st: { stun: 0.4 }, look: 'strike', shake: 2 }, 'bolt.a': { shape: 'chain', range: 170, jumps: 3, dmg: 12, st: { stun: 0.3 } },
    'bolt.b': { shape: 'orb', speed: 85, range: 200, r: 8, pierce: 1, tick: 0.25, tickR: 42, dmg: 4, look: 'ballz' }, 'bolt.ult': { shape: 'zone', at: 90, r: 72, delay: 0.3, linger: 2.4, strikes: 9, dmg: 14, st: { stun: 0.3 }, look: 'storm', shake: 3 },
    'wind.t1': { shape: 'self', aura: 'haste', r: 30, haste: 5 }, 'wind.a': { shape: 'beam', len: 120, w: 64, dur: 0.35, dmg: 4, knock: 260, look: 'gust' },
    'wind.b': { shape: 'nova', r: 72, dur: 1.2, tick: 0.3, dmg: 3, look: 'leaves' }, 'wind.ult': { shape: 'orb', roll: 1, speed: 70, range: 210, r: 22, pierce: 1, tick: 0.3, tickR: 34, dmg: 5, pull: 90, look: 'tornado' },
    'holy.t1': { shape: 'self', aura: 'heal', r: 34, heal: 25 }, 'holy.a': { shape: 'self', aura: 'shield', r: 26, shield: 40, sec: 6 },
    'holy.b': { shape: 'nova', r: 84, dur: 0.7, heal: 15, look: 'holyring' }, 'holy.ult': { shape: 'self', aura: 'pillar', r: 40, heal: 100 },
    'ice.t1': { shape: 'zone', at: 52, r: 28, delay: 0.05, dmg: 6, st: { slow: 2 }, look: 'frost' }, 'ice.a': { shape: 'orb', speed: 340, range: 240, r: 4, pierce: 1, dmg: 14, st: { slow: 2 }, look: 'lance' },
    'ice.b': { shape: 'line', len: 140, step: 18, dmg: 15, st: { freeze: 1 }, look: 'spikes' }, 'ice.ult': { shape: 'zone', at: 80, r: 72, delay: 0.2, linger: 3, tick: 0.4, dmg: 4, st: { slow: 1 }, look: 'blizzard' },
    'water.t1': { shape: 'zone', at: 50, r: 24, delay: 0.1, dmg: 6, look: 'splash' }, 'water.a': { shape: 'beam', len: 140, w: 22, dur: 0.8, tick: 0.1, dmg: 3, knock: 50, look: 'jet' },
    'water.b': { shape: 'nova', r: 70, dur: 0.5, dmg: 10, knock: 120 }, 'water.ult': { shape: 'wave', w: 150, speed: 170, range: 220, dmg: 25, knock: 220 },
    'poison.t1': { shape: 'nova', r: 42, dur: 0.6, dmg: 2, st: { poison: 3 }, look: 'spores' }, 'poison.a': { shape: 'zone', at: 70, r: 40, delay: 0.1, linger: 3, tick: 0.5, dmg: 2, st: { poison: 2 }, look: 'cloud' },
    'poison.b': { shape: 'orb', lob: 1, speed: 160, range: 120, r: 6, boom: 28, dmg: 10, st: { poison: 3 } }, 'poison.ult': { shape: 'zone', at: 60, r: 62, delay: 0.2, linger: 4, tick: 0.5, dmg: 2, st: { poison: 1, slow: 1 }, look: 'swamp' },
    'dark.t1': { shape: 'orb', speed: 210, range: 200, r: 6, dmg: 10, look: 'shade' }, 'dark.a': { shape: 'chain', range: 150, jumps: 1, dmg: 14, st: { drain: 1 }, look: 'drain' },
    'dark.b': { shape: 'beam', len: 170, w: 12, dur: 0.5, dmg: 26, look: 'ray', shake: 4 }, 'dark.ult': { shape: 'zone', at: 90, r: 72, delay: 0.1, linger: 2.2, tick: 0.3, dmg: 4, pull: 160, end: 20, look: 'hole', shake: 7 },
    'chrono.t1': { shape: 'nova', r: 64, dur: 0.8, st: { slow: 2.5 }, look: 'circle' }, 'chrono.a': { shape: 'blink', dist: 128 },
    'chrono.b': { shape: 'zone', at: 90, r: 62, delay: 0.25, linger: 1.4, strikes: 6, dmg: 12, look: 'stars', shake: 2 }, 'chrono.ult': { shape: 'nova', r: 170, dur: 0.6, st: { freeze: 2.5 }, look: 'timestop', shake: 3 },
  };
  // 마법 그림은 pixelfx: fx = 주 그림 (기본은 MAGIC.fx) · trav = 날아가는 그림 · hit = 맞은 자리 그림 · each = 줄·물결 칸마다
  const MAGIC_PFX = {
    'nature.b': { hit: 'explosions/dirt-explosion' }, 'nature.ult': { hit: 'impacts/ground-slam' },
    'fire.a': { hit: 'explosions/small-explosion' }, 'fire.ult': { hit: 'explosions/big-explosion' },
    'bolt.t1': { fx: 'lightning/lightning-strike', hit: 'lightning/zap-hit' }, 'bolt.a': { hit: 'lightning/zap-hit' }, 'bolt.b': { hit: 'lightning/zap-hit' }, 'bolt.ult': { each: 'lightning/lightning-strike', hit: 'lightning/zap-hit' },
    'wind.ult': { hit: 'impacts/hit-spark' }, 'wind.a': { hit: 'impacts/hit-spark' },
    'ice.a': { hit: 'ice/ice-shatter' }, 'ice.b': { each: 'ice/ice-spikes' }, 'ice.t1': { hit: 'ice/freeze' },
    'water.a': { hit: 'impacts/hit-spark' }, 'water.ult': { each: 'nature/acid-splash' },
    'poison.b': { trav: 'projectiles/magic-missile', hit: 'nature/acid-splash' },
    'dark.t1': { trav: 'projectiles/magic-missile', hit: 'status/cursed' }, 'dark.a': { hit: 'spawn/soul-rise' }, 'dark.b': { hit: 'spawn/disintegrate' },
    'chrono.a': { fx: 'arcane/blink-out', hit: 'arcane/blink-in' }, 'chrono.b': { each: 'arcane/star-fall' },
  };
  const MAGIC_PAL = { // 속성 색 (밝은 → 어두운)
    fire: ['#fff4c4', '#ffd23f', '#ff8a24', '#d8402a', '#7a2440'], ice: ['#ffffff', '#d9f1ff', '#9fd3f2', '#5aa0e0', '#2a4f8a'], bolt: ['#ffffff', '#fff8a0', '#ffd23d', '#c9a020', '#5a4a10'],
    wind: ['#ffffff', '#e8fff4', '#b8f0d8', '#7ad0b0', '#3a8070'], nature: ['#f0ffd0', '#9cf06a', '#4cbf4a', '#2f7a34', '#1a3d20'], holy: ['#ffffff', '#fffbe0', '#ffe9a0', '#f0c050', '#a07020'],
    water: ['#ffffff', '#d0f0ff', '#6cc4ff', '#2a80d0', '#14406a'], poison: ['#f0ffd0', '#c8f060', '#8ad030', '#5a8a20', '#2a3a10'], dark: ['#e0c8ff', '#9a6ad8', '#5a2a9a', '#2a1450', '#0a0418'],
    chrono: ['#ffffff', '#e0f0ff', '#a0c0ff', '#6a70e0', '#2a2a70'], root: ['#ffffff', '#eadcff', '#b57bff', '#7a4ad0', '#3a1a6a'],
  };
  // 관리자 조정값: 물고기 무게(잡힐 확률), 마법별 쿨타임·마나
  const FISH_W0 = {}; for (const [k, f] of Object.entries(FISH)) FISH_W0[k] = f.w;
  // 12/10 관리자 '게임 규칙 숫자': 고르면 NUM(또는 GARDEN) 값을 바꿈. 비우면 기본값. pct = 화면에선 % 로
  // ---- 레벨 · 경험치 (12/10, docs/JOBS.md 5장). 최대 Lv50 · Lv10 견습 · Lv20 각성2 · Lv40 각성3
  // 누적 경험치 곡선: Lv10 ≈ 780 (1~2일차) · Lv20 ≈ 3,230 (5~6일차) · Lv40 ≈ 12,670 (아주 열심히 한 사람만) · Lv50 ≈ 19,450
  const LEVEL = { max: 50 };
  const xpTotal = (L) => (L <= 1 ? 0 : Math.round(12 * Math.pow(Math.min(L, LEVEL.max) - 1, 1.9) / 5) * 5); // 그 레벨이 되는 누적 경험치
  function levelOf(xp) { xp = xp | 0; let L = 1; while (L < LEVEL.max && xp >= xpTotal(L + 1)) L++; return L; }
  function lvInfo(xp) { xp = Math.max(0, xp | 0); const lv = levelOf(xp), a = xpTotal(lv), max = lv >= LEVEL.max, b = max ? a : xpTotal(lv + 1); return { lv, xp, cur: xp - a, need: b - a, max }; }
  // 활동 1번 = 경험치. 생활(XP_LIFE)은 하루 상한(NUM.xpLifeCap)까지만 · 퍼즐·수정·점령·체포는 상한 없음 (몬스터·던전은 생기면 더함)
  const XP = { chop: 4, stone: 3, ore: 6, gather: 2, fish: 8, plant: 2, harvest: 2, dig: 2, till: 1, water: 1, pickup: 1, craft: 3, craftTool: 10, explore: 3, magic: 2, builds: 2,
    puzzles: 40, repairs: 10, claims: 40, crystalHits: 5, crystalBreaks: 150, steals: 25, arrests: 25 };
  const XP_LIFE = new Set(['chop', 'stone', 'ore', 'gather', 'fish', 'plant', 'harvest', 'dig', 'till', 'water', 'pickup', 'craft', 'craftTool', 'explore', 'magic', 'builds']);
  const XP_NAME = { chop: '나무 베기', stone: '돌 캐기', ore: '철 캐기', gather: '풀꽃·작물 줍기', fish: '낚시', plant: '심기', harvest: '수확', dig: '땅 파기', till: '밭 갈기', water: '물 주기', pickup: '바닥 재료 줍기', craft: '만들기', craftTool: '도구 만들기', explore: '안개 밝히기', magic: '마법', builds: '설치',
    puzzles: '퍼즐 풀기', repairs: '수정 고치기', claims: '땅 점령', crystalHits: '적 수정 공격', crystalBreaks: '적 수정 부수기', steals: '저장소 털기', arrests: '도둑 잡기' };
  const TUNE_NUM = [
    { k: 'maxMembersEarly', name: '1~2일차 나라 인원 최대', unit: '명', min: 1, max: 60 },
    { k: 'joinBanH', name: '나라 나간 뒤 가입 금지', unit: '시간', min: 0, max: 72 },
    { k: 'woodPerTree', name: '도끼로 나무 1그루 → 목재', unit: '개', min: 1, max: 20 },
    { k: 'saplingChance', obj: 'GARDEN', name: '나무 벨 때 묘목 나올 확률', unit: '%', pct: 1, min: 0, max: 1 },
    { k: 'mineOre', name: '산 캐기 철 확률 (보통 땅)', unit: '%', pct: 1, min: 0, max: 1 },
    { k: 'mineOreMon', name: '산 캐기 철 확률 (몬스터 영역)', unit: '%', pct: 1, min: 0, max: 1 },
    { k: 'mineRestSec', name: '캔 바위가 쉬는 시간', unit: '초', min: 5, max: 3600 },
    { k: 'fishPerDay', name: '하루 낚시 최대', unit: '마리', min: 1, max: 999 },
    { k: 'dropMin', name: '땅에 떨어진 물건이 사라지는 시간', unit: '분', min: 5, max: 600 },
    { k: 'maxWalls', name: '나라당 벽·기둥 최대', unit: '개', min: 0, max: 999 },
    { k: 'maxDeco', name: '나라당 장식 최대', unit: '개', min: 0, max: 999 },
    { k: 'maxTraps', name: '나라당 덫 최대', unit: '개', min: 0, max: 99 },
    { k: 'xpMul', name: '경험치 배수 (100% = 보통)', unit: '%', pct: 1, min: 0, max: 10 },
    { k: 'xpLifeCap', name: '생활 경험치 하루 최대 (채집·낚시·만들기)', unit: '', min: 0, max: 99999 },
  ];
  for (const d of TUNE_NUM) d.def = (d.obj === 'GARDEN' ? GARDEN : NUM)[d.k];
  const pctText = (v) => Math.round(v * 1000) / 10 + '%';
  function applyTune(t) { t = t || {}; const fi = t.fish || {}, mg = t.magic || {}, nu = t.num || {};
    for (const d of TUNE_NUM) { const v = nu[d.k]; (d.obj === 'GARDEN' ? GARDEN : NUM)[d.k] = v != null && v !== '' && isFinite(v) ? Math.max(d.min, Math.min(d.max, +v)) : d.def; }
    for (const k of Object.keys(FISH)) FISH[k].w = fi[k] != null && isFinite(fi[k]) ? Math.max(0, +fi[k]) : FISH_W0[k];
    for (const key of Object.keys(MAGIC)) { const o = mg[key] || {}; MAGIC[key].cdO = o.cd != null && isFinite(o.cd) ? Math.max(0, +o.cd) : null; MAGIC[key].mpO = o.mp != null && isFinite(o.mp) ? Math.max(0, +o.mp) : null; } }
  function magicCost(key) { const M = MAGIC[key], T = MAGIC_TIER[M ? M.tier : 't1']; return Object.assign({}, T, M && M.cdO != null ? { cd: M.cdO } : {}, M && M.mpO != null ? { mp: M.mpO } : {}); }
  function fishOdds(rain, perfect) { const L = Object.entries(FISH).map(([k, f]) => [k, f.w * (f.rare ? (rain ? 1.5 : 1) * (perfect ? 1.6 : 1) : 1)]), S = L.reduce((a, [, w]) => a + w, 0) || 1; const o = {}; for (const [k, w] of L) o[k] = w / S; return o; }
  // 빛 (밤에 둘레를 밝힘): r = 반지름(월드 px), a = 세기 0~1, c = 빛 색. 새 빛나는 가구를 만들면 여기에 적기
  const LIGHT_OF = {
    d_campfire: { r: 230, a: 1, c: '#ff9a3a', flick: 0.08 }, d_torch: { r: 160, a: 0.95, c: '#ffb050', flick: 0.1 },
    d_lantern: { r: 150, a: 0.9, c: '#ffe7a0', flick: 0.02 }, d_crystal: { r: 95, a: 0.6, c: '#9fd8ff', flick: 0.03 },
    bonfire: { r: 280, a: 1, c: '#ff9a3a', flick: 0.08 }, candles: { r: 120, a: 0.8, c: '#ffd27a', flick: 0.06 },
    torchBag: { r: 150, a: 0.9, c: '#ffb050', flick: 0.1 }, self: { r: 75, a: 0.45, c: null }, lightBuff: { r: 240, a: 1, c: '#fff0b0', flick: 0.03 },
    spell: { r: 130, a: 0.9 }, flash: { r: 150, a: 0.8 }, rootFlash: { r: 520, a: 1 },
  };
  // ---------------------------------------------------------- 칸 가방 (12/8 대개편)
  // 가방 18칸(s) + 도구칸 6칸(h, 화면 번호 1~6) · 0번 = 빈손 (칸 없음). hand = 지금 든 칸 번호 0~6
  // 칸 하나 = null 또는 { id, n } (도구는 { id, n: 1, dur }). 돈(내 코인)은 칸 밖 지갑
  const INV = { bag: 18, hot: 6, stack: 30 };
  // 도구 = 가방 칸에 들어가는 물건 (한 칸에 1개). dur = 내구도 (성공한 작업 1번 = 1). 0이 되면 사라짐
  const TOOL_ITEMS = {
    t_axe: { tool: 'axe', name: '돌 도끼', dur: 20 }, t_axe2: { tool: 'axe', name: '철 도끼', dur: 40, lv: 2 },
    t_pick: { tool: 'pick', name: '돌 곡괭이', dur: 20 }, t_pick2: { tool: 'pick', name: '철 곡괭이', dur: 40, lv: 2 },
    t_shovel: { tool: 'shovel', name: '돌 삽', dur: 20 }, t_shovel2: { tool: 'shovel', name: '철 삽', dur: 40, lv: 2 },
    t_hoe: { tool: 'hoe', name: '돌 괭이', dur: 20 }, t_hoe2: { tool: 'hoe', name: '철 괭이', dur: 40, lv: 2 },
    t_rod: { tool: 'rod', name: '낚싯대', dur: 20 }, t_rod2: { tool: 'rod', name: '철 낚싯대', dur: 40, lv: 2 },
    t_staff: { tool: 'staff', name: '지팡이', dur: 10 },
    t_can: { tool: 'can', name: '물뿌리개', dur: 40 }, // (예전 밭용, 밭 건물이 생기면 없앰)
    // 직업 도구 = 무기 = 직업: 내구도 무한(inf) · 버리기·상자·거래 안 됨(job) · w = 들고 R을 누르면 나가는 공격
    j_mage: { tool: 'staff', name: '마법사의 지팡이', dur: 1, inf: 1, job: 'mage', w: 'magic', wName: '마력탄' },
    j_sword: { tool: 'sword', name: '검사의 칼', dur: 1, inf: 1, job: 'sword', w: 'sword' },
    j_gardener: { tool: 'hoe', name: '정원사의 괭이', dur: 1, inf: 1, job: 'gardener', w: 'spear', wName: '괭이 찍기' },
    j_fisher: { tool: 'rod', name: '낚시꾼의 낚싯대', dur: 1, inf: 1, job: 'fisher', w: 'bow' },
    j_mechanic: { tool: 'hammer', name: '정비공의 망치', dur: 1, inf: 1, job: 'mechanic', w: 'axe' },
    j_archer: { tool: 'bow', name: '궁수의 활', dur: 1, inf: 1, job: 'archer', w: 'bow', wName: '화살' },
    j_alchemist: { tool: 'flask', name: '연금술사의 물약 주머니', dur: 1, inf: 1, job: 'alchemist', w: 'magic', wName: '폭발 물약' },
    j_thief: { tool: 'dagger', name: '도적의 단검', dur: 1, inf: 1, job: 'thief', w: 'dagger' },
  };
  const isBound = (id) => !!(TOOL_ITEMS[id] && TOOL_ITEMS[id].job); // 직업 도구: 못 버리고 못 넘김
  const OLD_TOOL = { axe: 't_axe', pick: 't_pick', shovel: 't_shovel', hoe: 't_hoe', rod: 't_rod', can: 't_can' }; // 예전 acc.tools → 새 도구 물건
  const isTool = (id) => !!TOOL_ITEMS[id];
  const stackMax = (id) => (isTool(id) ? 1 : INV.stack);
  const newInv = () => ({ s: Array(INV.bag).fill(null), h: Array(INV.hot).fill(null), hand: 0 });
  const cleanSlot = (q) => (q && typeof q.id === 'string' && q.n > 0 ? (isTool(q.id) ? { id: q.id, n: 1, dur: Math.max(1, Math.min(TOOL_ITEMS[q.id].dur, q.dur ?? TOOL_ITEMS[q.id].dur)) } : { id: q.id, n: Math.min(stackMax(q.id), q.n | 0) }) : null);
  function normInv(v) { // 모양 맞추기 (저장된 값이 깨졌어도 안전하게)
    const o = newInv(); if (!v) return o;
    for (const k of ['s', 'h']) for (let i = 0; i < o[k].length; i++) o[k][i] = cleanSlot((v[k] || [])[i]);
    o.hand = Math.max(0, Math.min(INV.hot, v.hand | 0)); return o;
  }
  const invCount = (inv, id) => { let n = 0; for (const q of inv.s) if (q && q.id === id) n += q.n; for (const q of inv.h) if (q && q.id === id) n += q.n; return n; };
  function invCounts(inv) { const o = {}; for (const q of [...inv.h, ...inv.s]) if (q) o[q.id] = (o[q.id] || 0) + q.n; return o; } // 개수만 (예전 가방 모양)
  function invRoom(inv, id) { const mx = stackMax(id); let r = 0; for (const q of [...inv.s, ...inv.h]) r += !q ? mx : q.id === id && !isTool(id) ? mx - q.n : 0; return r; } // 더 넣을 수 있는 개수
  // 넣기: 같은 물건 칸 채우기 → 빈 가방 칸 → 빈 도구칸 (도구는 빈 도구칸 → 빈 가방 칸). 못 넣은 개수를 돌려줌
  function slotsAdd(arrs, id, n, dur) { // 여러 칸 묶음(가방·상자)에 넣기. 못 넣은 개수를 돌려줌
    n = n | 0; if (n <= 0) return 0; const mx = stackMax(id);
    if (!isTool(id)) for (const arr of arrs) for (const q of arr) { if (n <= 0) break; if (q && q.id === id && q.n < mx) { const k = Math.min(n, mx - q.n); q.n += k; n -= k; } }
    for (const arr of arrs) for (let i = 0; i < arr.length && n > 0; i++) if (!arr[i]) { const k = Math.min(n, mx); arr[i] = isTool(id) ? { id, n: 1, dur: dur ?? TOOL_ITEMS[id].dur } : { id, n: k }; n -= k; }
    return n;
  }
  const invAdd = (inv, id, n, dur) => slotsAdd(isTool(id) ? [inv.h, inv.s] : [inv.s, inv.h], id, n, dur); // 도구는 빈 도구칸(1~6)부터 → 바로 숫자/F로 들 수 있게 · 재료는 가방부터
  // 빼기: 가방 칸부터 (도구칸에 든 건 나중에). 모자라면 아무것도 안 빼고 false
  function invTake(inv, id, n) {
    n = n | 0; if (n <= 0) return true; if (invCount(inv, id) < n) return false;
    for (const arr of [inv.s, inv.h]) for (let i = arr.length - 1; i >= 0 && n > 0; i--) { const q = arr[i]; if (q && q.id === id) { const k = Math.min(n, q.n); q.n -= k; n -= k; if (!q.n) arr[i] = null; } }
    return true;
  }
  function invTakeMany(inv, need) { for (const [id, n] of Object.entries(need)) if (invCount(inv, id) < n) return false; for (const [id, n] of Object.entries(need)) invTake(inv, id, n); return true; }
  // 칸 옮기기 (가방·도구칸·상자 공통): A[ai] → B[bi], n개 (없으면 전부). 같은 물건이면 합치고, 다른 물건이면 (전부 옮길 때만) 서로 바꿈
  function slotMove(A, ai, B, bi, n) {
    const a = A[ai]; if (!a) return false; n = n == null ? a.n : Math.max(1, Math.min(a.n, n | 0)); const b = B[bi];
    if (A === B && ai === bi) return false;
    if (!b) { if (n === a.n) { B[bi] = a; A[ai] = null; } else { B[bi] = Object.assign({}, a, { n }); a.n -= n; } return true; }
    if (b.id === a.id && !isTool(a.id)) { const k = Math.min(n, stackMax(a.id) - b.n); if (k <= 0) return false; b.n += k; a.n -= k; if (!a.n) A[ai] = null; return true; }
    if (n !== a.n) return false; A[ai] = b; B[bi] = a; return true;
  }
  // 정리: 같은 물건 합치고 이름 순서로 (빈칸은 뒤로)
  function slotSort(arr) {
    const cnt = {}, tools = [];
    for (const q of arr) if (q) { if (isTool(q.id)) tools.push(q); else cnt[q.id] = (cnt[q.id] || 0) + q.n; }
    const out = [...tools.sort((x, y) => (x.id < y.id ? -1 : 1))];
    for (const id of Object.keys(cnt).sort()) { let n = cnt[id]; while (n > 0) { const k = Math.min(n, stackMax(id)); out.push({ id, n: k }); n -= k; } }
    for (let i = 0; i < arr.length; i++) arr[i] = out[i] || null;
    return out.length <= arr.length; // 넘치면 false (같은 칸 수라 넘칠 일은 없음)
  }
  const heldSlot = (inv) => (inv.hand > 0 ? inv.h[inv.hand - 1] : null); // 지금 손에 든 것 (빈손이면 null)
  const heldTool = (inv, tool) => { const q = heldSlot(inv); return q && isTool(q.id) && TOOL_ITEMS[q.id].tool === tool ? q : null; };
  // 예전 가방(개수)·도구(있음/없음) → 새 칸 가방. 넘치는 건 버림 (행사 전에 전체 초기화하니까)
  function invFromOld(bag, tools) { const inv = newInv(); for (const k of Object.keys(tools || {})) if (tools[k] && OLD_TOOL[k]) invAdd(inv, OLD_TOOL[k], 1); for (const [k, v] of Object.entries(bag || {})) if (v > 0) invAdd(inv, k, v); return inv; }

  // ---------------------------------------------------------- 수식 던전 (12/10 · REDESIGN 3-2·3-3 · QUESTIONS 12/10 답)
  // 비석마다 지하 49×49 미로(고정 · 12/10 사용자: 길 2칸 이상 · 더 크게). 가운데 노란 구역(11×11 + 벽 + 네 변 3칸 문) · 네 모서리 파란 자리(3×3) · 조각 줍기(M) → 수식판 → 수정 공격
  const DG = { N: 49, ring: [18, 30], door: 24, center: 24, day: 4, hp: 500, capHp: 1200, regenPerH: 30, quietMin: 10, quietPerMin: 6,
    yellowSec: 30, yellowHurt: 0.1, banMin: 10, bag: 6, board: 9, pieces: 60, refillMin: 3, refillN: 14, fireCd: 15, targetMin: 2,
    target: [10, 99], capTarget: [100, 300], exact: 100, maxDmg: 50, rareX: 1.5, crowd: [0, 0.2, 0.6, 1], alertSec: 60 };
  const DG_RARE = ['²', '√', '!', 'Σ'], DG_OPS = ['+', '−', '×', '÷'];
  const DG_SYM_NAME = { '²': '제곱', '√': '루트', '!': '팩토리얼', 'Σ': '1부터 더하기', '(': '괄호', ')': '괄호' };
  const steleCount = (lands) => (lands >= 20 ? 4 : lands >= 15 ? 3 : lands >= 10 ? 2 : lands >= 1 ? 1 : 0); // 땅 수 → 비석 수
  const dgSeed = (tid) => ((tid | 0) * 2654435761 + 20261217) >>> 0; // 비석마다 미로 고정
  // 칸 값: 0 바닥 · 1 벽 · 2 노란 구역 · 3 파란 모서리 · 4 노란 구역 문
  function dungeonMaze(seed) { // 길 2칸 · 벽 1칸: 큰 칸 16×16 (큰 칸 i 의 바닥 = 3i+1 ~ 3i+2) → 49×49
    const N = DG.N, C = (N - 1) / 3, g = new Uint8Array(N * N).fill(1); let a = seed >>> 0;
    const R = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const [r0, r1] = DG.ring, b0 = r0 / 3, b1 = r1 / 3 - 1, inBox = (i, j) => i >= b0 && i <= b1 && j >= b0 && j <= b1;
    const set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) g[y * N + x] = v; }, at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? 1 : g[y * N + x]);
    const open = (i, j) => { for (let dy = 1; dy <= 2; dy++) for (let dx = 1; dx <= 2; dx++) set(3 * i + dx, 3 * j + dy, 0); };
    const link = (i, j, di, dj) => { if (di) { const x = 3 * Math.max(i, i + di); set(x, 3 * j + 1, 0); set(x, 3 * j + 2, 0); } else { const y = 3 * Math.max(j, j + dj); set(3 * i + 1, y, 0); set(3 * i + 2, y, 0); } }; // 두 큰 칸 사이 벽 2칸 터기
    const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], seen = new Uint8Array(C * C), st = [[0, 0]]; seen[0] = 1; open(0, 0);
    while (st.length) { const [i, j] = st[st.length - 1], nb = D4.map(([di, dj]) => [i + di, j + dj, di, dj]).filter(([ni, nj]) => ni >= 0 && nj >= 0 && ni < C && nj < C && !inBox(ni, nj) && !seen[nj * C + ni]);
      if (!nb.length) { st.pop(); continue; } const [ni, nj, di, dj] = nb[(R() * nb.length) | 0]; link(i, j, di, dj); open(ni, nj); seen[nj * C + ni] = 1; st.push([ni, nj]); }
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { if (inBox(i, j)) continue; // 고리 길: 벽 몇 개를 더 터서 돌아가는 길 (몰래 돌아가기 · 막기)
      for (const [di, dj] of [[1, 0], [0, 1]]) { const ni = i + di, nj = j + dj; if (ni >= C || nj >= C || inBox(ni, nj)) continue; const wx = di ? 3 * ni : 3 * i + 1, wy = di ? 3 * j + 1 : 3 * nj; if (at(wx, wy) === 1 && R() < 0.1) link(i, j, di, dj); } }
    for (let y = r0; y <= r1; y++) for (let x = r0; x <= r1; x++) set(x, y, x === r0 || x === r1 || y === r0 || y === r1 ? 1 : 2);
    const d = DG.door; // 문: 네 변 가운데 3칸 · 문 밖 2줄은 앞마당 (양옆 길과 이어짐)
    for (let k = -1; k <= 1; k++) { set(d + k, r0, 4); set(d + k, r1, 4); set(r0, d + k, 4); set(r1, d + k, 4); }
    for (let k = -2; k <= 2; k++) for (let q = 1; q <= 2; q++) { set(d + k, r0 - q, 0); set(d + k, r1 + q, 0); set(r0 - q, d + k, 0); set(r1 + q, d + k, 0); }
    const corners = [[2, 2], [N - 3, 2], [2, N - 3], [N - 3, N - 3]];
    for (const [cx, cy] of corners) for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) set(x, y, 3);
    const dead = [], floor = [];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) if (at(x, y) === 0) floor.push([x, y]);
    for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) { if (inBox(i, j)) continue; // 막다른 길 = 열린 쪽이 하나뿐인 큰 칸 (귀한 기호 자리)
      const ex = D4.filter(([di, dj]) => at(di ? 3 * (di > 0 ? i + 1 : i) : 3 * i + 1, dj ? 3 * (dj > 0 ? j + 1 : j) : 3 * j + 1) !== 1).length;
      if (ex === 1 && at(3 * i + 1, 3 * j + 1) === 0) dead.push([3 * i + 1 + ((i + j) & 1), 3 * j + 1 + (i & 1)]); }
    return { N, g, corners, dead, floor, center: [DG.center, DG.center], ladder: [r0 + 1, r0 + 1] };
  }
  const dgCell = (M, x, y) => (x < 0 || y < 0 || x >= M.N || y >= M.N ? 1 : M.g[y * M.N + x]);
  const dgYellow = (M, px, py) => { const v = dgCell(M, Math.floor(px / 32), Math.floor(py / 32)); return v === 2; }; // 노란 구역 안 (문 칸은 밖으로 침)
  // 수식 계산: 한 칸 = 숫자 한 자리 또는 기호. 숫자 붙이기 ✋ · 곱하기는 × 를 꼭 · 분수는 중간까지만 되고 답은 자연수
  function formulaEval(toks) {
    toks = (toks || []).map(String); let i = 0; const peek = () => toks[i];
    const gcd = (x, y) => { x = Math.abs(x); y = Math.abs(y); while (y) [x, y] = [y, x % y]; return x || 1; };
    const F = (n, d) => { if (d < 0) { n = -n; d = -d; } const k = gcd(n, d); n /= k; d /= k; if (Math.abs(n) > 1e9 || d > 1e9) throw '수가 너무 커요'; return [n, d]; };
    const isInt = (q) => q[1] === 1;
    const expr = () => { let A = term(); while (peek() === '+' || peek() === '−') { const op = toks[i++], B = term(); A = op === '+' ? F(A[0] * B[1] + B[0] * A[1], A[1] * B[1]) : F(A[0] * B[1] - B[0] * A[1], A[1] * B[1]); } return A; };
    const term = () => { let A = factor(); while (peek() === '×' || peek() === '÷') { const op = toks[i++], B = factor(); if (op === '÷' && B[0] === 0) throw '0으로는 못 나눠요'; A = op === '×' ? F(A[0] * B[0], A[1] * B[1]) : F(A[0] * B[1], A[1] * B[0]); } return A; };
    const factor = () => {
      if (peek() === '−') { i++; const A = factor(); return [-A[0], A[1]]; }
      if (peek() === '√') { i++; const A = factor(); const r = Math.round(Math.sqrt(A[0])); if (!isInt(A) || A[0] < 0 || r * r !== A[0]) throw '√ 는 딱 떨어지는 수만 (√9 = 3)'; return [r, 1]; }
      if (peek() === 'Σ') { i++; const A = factor(); if (!isInt(A) || A[0] < 1 || A[0] > 30) throw 'Σ 는 1~30 자연수만 (Σ4 = 1+2+3+4 = 10)'; return [A[0] * (A[0] + 1) / 2, 1]; }
      let A = primary();
      while (peek() === '²' || peek() === '!') { const op = toks[i++]; if (op === '²') A = F(A[0] * A[0], A[1] * A[1]); else { if (!isInt(A) || A[0] < 0 || A[0] > 5) throw '! 는 0~5 만 (5! = 120)'; let f = 1; for (let k = 2; k <= A[0]; k++) f *= k; A = [f, 1]; } }
      return A;
    };
    const primary = () => { const t = toks[i];
      if (/^[0-9]$/.test(t || '')) { i++; if (/^[0-9]$/.test(peek() || '')) throw '숫자는 붙일 수 없어요 (9 9 → 99 ✋)'; return [+t, 1]; }
      if (t === '(') { i++; const A = expr(); if (toks[i] !== ')') throw '괄호를 닫아요'; i++; return A; }
      throw t == null ? '식이 덜 됐어요' : `'${t}' 자리가 이상해요`; };
    try {
      if (!toks.length) return { ok: false, err: '조각을 올려요' };
      const v = expr(); if (i < toks.length) throw toks[i] === '(' || /^[0-9]$/.test(toks[i]) ? '사이에 + − × ÷ 가 필요해요' : `'${toks[i]}' 자리가 이상해요`;
      const rare = toks.some((t) => DG_RARE.includes(t));
      if (!isInt(v)) return { ok: false, err: `답이 분수예요 (${v[0]}/${v[1]})`, v: v[0] / v[1], rare };
      if (v[0] <= 0) return { ok: false, err: '답이 0보다 커야 해요', v: v[0], rare };
      return { ok: true, v: v[0], rare };
    } catch (e) { return { ok: false, err: typeof e === 'string' ? e : '식이 이상해요' }; }
  }
  // 피해: 목표 수 = 100 · 아니면 만든 수 (최대 50) · 귀한 기호 ×1.5 · 판에 올린 사람 수 1명 ×0.2 / 2명 ×0.6 / 3명+ ×1
  function formulaDamage(v, target, rare, people, bonus) {
    const base = v === target ? DG.exact : Math.min(v, DG.maxDmg), crowd = DG.crowd[Math.min(3, Math.max(0, people | 0))];
    return { base, exact: v === target, crowd, dmg: Math.max(1, Math.round((base * (rare ? DG.rareX : 1) + (bonus || 0)) * crowd)) }; // 맞는 식이면 적어도 1
  }

  for (const o of [BUILD_BY, RECIPE_BY, MATS, TOOL_ITEMS, OLD_TOOL, CROPS, FISH, TOOLS, WEAPONS, JOBS, OLD_JOB, MAGIC]) Object.setPrototypeOf(o, null); // 이름표에 'constructor' 같은 걸 넣어도 아무것도 안 찾아짐 (서버 보호)
  // ---- 왕궁 (나라마다 1개 · 수도 땅 안). 겉 20×20칸: 0 길 · 1 막힘 · 2 본관 문. 실내 18×13칸: 0 바닥 · 1 막힘 · D 나가는 문
  const PALACE_LV = { 1: { w: 20, h: 20, door: [9, 6], gate: [6, 13], grid: '1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111100111111110011111101001112211100101111000100000000100011110000000000000000111101110000000011101111011100000000111011110111000110001110111100000001100000001111000000000000000011111100111001110011111111111110011111111111111111100111111111111111111001111111111111111110011111111100000000000000000000' }, 2: { w: 24, h: 24, door: [11, 7], gate: [8, 15], grid: '111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111011111111110111111110000011111111110000011110100011112211110001011110000100000000001000011110000000000000000000011110111000000000000111011110111000000000000111011110111000000000000111011110000000011110000000011110111000011110000111011110111000000000000111011110111000000000000111011110000000100001000000011111100001110011100001111111111111110011111111111111111111110011111111111111111111110011111111111111111111110011111111111000000000000000000000000' }, 3: { w: 28, h: 28, door: [13, 8], gate: [10, 17], grid: '1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111110110111111111111011011111100000011111111111100000011110000001111111111110000001111010000111112211111000010111100000100000000000010000011110000000000000000000000001111011100000000000000001110111101110000000000000000111011110111000000000000000011101111110000000000000000000011111101110000000000000000111011110111000000111100000011101111011100000011110000001110111100000000000000000000000011110000000000000000000000001111000000000000000000000000111101000000010000100000001011111100000011100111000000111111111111111110011111111111111111111111111001111111111111111111111111100111111111111111111111111110011111111111110000000000000000000000000000' } }; // 왕궁 Lv1·2·3 (20·24·28칸, tools/sprites/palace/compose_palace_lv.py): 0 길 · 1 막힘 · 2 본관 문 · gate = 정문 앞 비울 칸 x 범위
  const PALACE = { LV: PALACE_LV, of: (lv) => PALACE_LV[lv] || PALACE_LV[1], w: 20, h: 20, door: PALACE_LV[1].door, grid: PALACE_LV[1].grid, inW: 17, inH: 34, inGrid: '1111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111100000111000001111000001010000011100000000000000011011101101101110110111010001011101110110000000110111111000000000111111111000000011111111110000000111111111110000011111111111000000011111111111000001111111111111000111111111111110001111111111111100011111111111111000111111111111110001111111111111100011111111100000000000001110000000000000001100000000000000011000000000000000110111100000111101100000000000000011000000000000000110000000000000101110000100010000111111111DDD1111111', enter: [8, 32] }; // 12/11 실내 17×34 = 위 왕좌의 방 + 아래 현관 홀 (tools/sprites/palace/compose_palace_in2.py)
  // ---- 중립 마을 건물 (12/10 · 선생님: "하늘 상점 모인 거 없애고 중립 영역에 상점을 다 건물로 · 건물은 중립 영역에")
  // 광장(스폰)마다 한 줄 거리: 훈련소 · 대장간 · 꾸미기 가게 · 물약제작소 · 건축 상점 (문은 다 아래 = 거리 쪽) · 누구나 들어감 (중립 = 싸움 ✋, 훈련소 허수아비만)
  // 바깥 = 선생님이 직접 그린 그림 (tools/sprites/nbld/cut_user_bld.py) · w×h = 못 지나가는 바닥 칸 · top = 그림이 바닥 칸 위로 솟은 칸 · door = 아래 줄 문 칸 (두 칸이면 그 사이가 문 가운데 · 문 앞 = 바로 아래)
  // 실내 크기는 그림(tools/sprites/nbld/compose_nbld.py)과 같음 · 방 이름 = '<k><광장 번호>' (제작소만 '<sto><나라>')
  const NBLD = {
    frg: { name: '대장간', icon: '⚒️', w: 8, h: 4, top: 9, door: [2, 3], does: '모루 = 내 도구 강화 (+1 ~ +10 · 공격 +8%씩) · 대장장이 볼트' },
    pot: { name: '물약제작소', icon: '⚗️', w: 10, h: 5, top: 3, door: [6, 7], does: '가마솥 = 물약 만들기 (회복·마나·신속·힘) · 정원 천사 플로라' },
    trn: { name: '훈련소', icon: '🎯', w: 13, h: 6, top: 7, door: [2, 3], does: '허수아비 때리기 = 경험치 (하루 한도)' },
    bld: { name: '건축 상점', icon: '🧱', w: 8, h: 4, top: 6, door: [5, 6], does: '건축 천사 아라엘 · 바닥·방벽·덫' },
  };
  const TOWN_SHOP = { w: 10, h: 4, top: 6, door: [3, 3] }; // 꾸미기 가게 (방 'shop<광장>') · 12/11 선생님 "외양 좀 더 크게" → 그림 3배 (바닥 7×3 → 10×4)
  // 놓는 차례: 꾸미기 가게는 광장 위 가운데 · 나머지는 광장에서 걸어서 가까운 빈 땅부터 (광장 윗줄 거리면 덤) → 서버·화면 같은 함수 = 같은 자리
  const TOWN_ORDER = ['shop', 'frg', 'pot', 'trn', 'bld'];
  function townLayout(sx, sy, ok, walk) { // ok(x, y) = 지을 수 있는 땅 (걸을 수 있음 · 중립 · 흙길 아님) · walk(x, y) = 걸을 수 있는 땅 (흙길 포함)
    walk = walk || ok;
    const out = [], taken = [], RX = 46, RY = 30, BW = RX * 2 + 1, BH = RY * 2 + 1;
    const geo = (k) => (k === 'shop' ? TOWN_SHOP : NBLD[k]);
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const PLAZA = [sx - 8, sy - 2, sx + 9, sy + 5]; // 광장 17×7칸 (꾸미는 바닥)
    const solid = new Uint8Array(BW * BH); // 이미 지은 건물 바닥
    const inB = (x, y) => Math.abs(x - sx) <= RX && Math.abs(y - sy) <= RY;
    const bi = (x, y) => (y - sy + RY) * BW + (x - sx + RX);
    const dist = new Int16Array(BW * BH);
    const flood = () => { dist.fill(-1); const q = []; // 광장에서 걸어서 몇 칸
      for (let y = PLAZA[1]; y < PLAZA[3]; y++) for (let x = PLAZA[0]; x < PLAZA[2]; x++) if (walk(x, y)) { dist[bi(x, y)] = 0; q.push(x, y); }
      for (let h = 0; h < q.length; h += 2) { const x = q[h], y = q[h + 1], d = dist[bi(x, y)];
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (!inB(nx, ny)) continue; const j = bi(nx, ny); if (dist[j] >= 0 || solid[j] || !walk(nx, ny)) continue; dist[j] = d + 1; q.push(nx, ny); } } };
    const fits = (D, x0, yb) => { const y0 = yb - D.h + 1;
      if (!inB(x0 - 1, y0 - D.top) || !inB(x0 + D.w, yb + 2)) return false;
      if (hit([x0, y0 - D.top, x0 + D.w, yb + 1], PLAZA)) return false; // 광장 위엔 안 지음 (문 앞은 광장이어도 됨)
      const R = [x0 - 1, y0 - D.top, x0 + D.w + 1, yb + 3]; for (const r of taken) if (hit(R, r)) return false; // 다른 건물(지붕 그림·둘레·문 앞까지)과 안 겹침
      for (let y = y0; y <= yb; y++) for (let x = x0; x < x0 + D.w; x++) if (!ok(x, y)) return false; // 바닥 = 중립 빈 땅
      for (let x = x0 + D.door[0] - 1; x <= x0 + D.door[1] + 1; x++) for (let y = yb + 1; y <= yb + 2; y++) if (!walk(x, y) || solid[bi(x, y)]) return false; // 문 앞 2줄 = 걸을 수 있음
      return true; };
    const place = (k, x0, yb) => { const D = geo(k), y0 = yb - D.h + 1;
      out.push({ k, x: x0, y: y0, w: D.w, h: D.h, door: D.door, dx: x0 + (D.door[0] + D.door[1] + 1) / 2, dy: yb + 1 }); // dx·dy = 문 앞 (칸 · dx는 가운데 x)
      taken.push([x0 - 1, y0 - D.top, x0 + D.w + 1, yb + 3]);
      for (let y = y0; y <= yb; y++) for (let x = x0; x < x0 + D.w; x++) solid[bi(x, y)] = 1; };
    for (const k of TOWN_ORDER) { const D = geo(k);
      if (k === 'shop') { const d = [0, -1, 1, -2, 2, -3, 3, -4, 4].find((d) => fits(D, sx - D.door[0] + d, sy - 3)); if (d != null) { place(k, sx - D.door[0] + d, sy - 3); continue; } } // 광장 바로 위 · 문은 되도록 가운데 줄 (흙길에 걸리면 옆으로 조금)
      flood(); let best = null, bd = 1e9;
      for (let yb = sy - RY + D.h + D.top; yb <= sy + RY - 3; yb++) for (let x0 = sx - RX + 1; x0 <= sx + RX - D.w; x0++) {
        const fx = x0 + D.door[0], d0 = dist[bi(fx, yb + 1)], d1 = dist[bi(x0 + D.door[1], yb + 1)];
        if (d0 < 0 && d1 < 0) continue; // 광장에서 못 걸어감
        const d = Math.max(d0, d1) + (yb === sy - 3 ? -4 : 0) + Math.abs(yb - (sy - 3)) * 0.35; // 걸어서 가깝게 · 광장 윗줄 거리면 덤
        if (d < bd && fits(D, x0, yb)) { bd = d; best = [x0, yb]; } }
      if (best) place(k, best[0], best[1]); }
    return out;
  }
  // 서버·화면이 똑같이 쓰는 땅 판정 (원래 지형만 봄 → 같은 자리): walk = 평지 풀·숲·모래 (고원·절벽 아님) · ok = 그중 중립 + 흙길 아님
  function townFns(tileAt, zoneAt, ter, road, W, H) {
    const walk = (x, y) => { if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false; const t = tileAt(x, y); return (t === T.GRASS || t === T.FOREST || t === T.SAND) && !ter.hgt(x, y) && !ter.wallRow(x, y); };
    const ok = (x, y) => walk(x, y) && zoneAt(x, y) === 1 && !road.has(y * W + x);
    return { ok, walk };
  }
  function townAll(spawns, fns) { return (spawns || []).map(([sx, sy]) => townLayout(sx, sy, fns.ok, fns.walk)); } // [광장 번호] = 건물 목록
  const NBLD_IN = { sto: [36, 24], frg: [30, 26], pot: [28, 26], trn: [36, 26], bld: [26, 22] }; // 실내 칸 수 (가로·세로) · 12/11 크게 (좀비고처럼 1.5배 + 카메라 따라감)
  const TRN_DUMMY = [[5, 8], [9, 7], [13, 8], [6, 12], [12, 12], [7, 16], [11, 16], [30, 8], [26, 7], [22, 8], [29, 12], [23, 12], [28, 16], [24, 16]]; // 훈련소 허수아비 칸 14 (compose_nbld.py build_trn 과 같음)
  // 강화 (대장간 모루): 사람마다 1개 (직업을 바꿔도 그대로) · 실패해도 내려가지 않고 재료만 사라짐 · lv = 지금 강화 단계 → 다음 단계 비용
  const ENH = { max: 10, rate: [1, 1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3], dmg: 0.08, cost: (lv) => Object.assign({ m_ore: 1 + lv, m_stone: 3 + lv * 2 }, lv >= 5 ? { m_hide: lv - 4 } : {}) };
  const enhMul = (lv) => 1 + ENH.dmg * Math.max(0, Math.min(ENH.max, lv | 0));
  // 물약 (물약제작소 가마솥 · 가방 칸 아이템) · 도구칸에 들고 R = 마시기
  const POTIONS = {
    p_heal: { name: '회복 물약', mats: { m_flower: 2, m_fiber: 1 }, hp: 40, desc: '체력 +40' },
    p_mana: { name: '마나 물약', mats: { m_flower: 2, m_thread: 1 }, mp: 50, desc: '마나 +50' },
    p_swift: { name: '신속 물약', mats: { m_fiber: 3, m_flower: 1 }, buff: 'swift', sec: 60, mul: 1.2, desc: '60초 동안 걸음 ×1.2' },
    p_power: { name: '힘 물약', mats: { m_hide: 1, m_flower: 2 }, buff: 'power', sec: 90, mul: 1.15, desc: '90초 동안 공격 ×1.15' },
    // 연금술사만 (12/10 밤 12): job·st = 그 직업 그 단계부터 만듦
    p_heal2: { name: '큰 회복 물약', mats: { m_flower: 3, m_fiber: 1, mo_slime: 1 }, hp: 80, desc: '체력 +80', job: 'alchemist', st: 1 },
    p_poison: { name: '독 물약', mats: { m_flower: 1, m_thread: 1, mo_mush: 1 }, poison: { dmg: 6, sec: 5 }, toss: 1, desc: '던지면(R) 앞 둘레 몬스터 5초 동안 독 (초마다 6)', job: 'alchemist', st: 2 },
    p_revive: { name: '부활 물약', mats: { m_flower: 3, m_thread: 2, mo_ghost: 2 }, revive: 1, desc: '쓰러진 우리 편 옆에서 R = 바로 일으킴 (체력 절반)', job: 'alchemist', st: 3 },
  };
  const potFxOf = (acc, nat) => { const j = jobKey(acc && acc.job), st = jobStage(acc), me = j === 'alchemist' ? JOBS.alchemist.potFx[st - 1] : 1; return Math.max(me, nat && nat.pot3 ? JOBS.alchemist.natPot : 1); }; // 물약 효과 배율 (내 직업 · 우리 나라 대연금술사 · 더 센 하나)
  const potCanBrew = (acc, P) => !P.job || (jobKey(acc && acc.job) === P.job && jobStage(acc) >= (P.st || 1));
  for (const [id, P] of Object.entries(POTIONS)) MATS[id] = { name: P.name, potion: true };
  // ---- 던전 터렛 (12/10 밤 · QUESTIONS 14·51 · JOBS 2-5): 대장간 모루에서 누구나 만듦 (깃발만 정비공 각성2~) · 우리 비석 던전 노란 구역 밖에 들고 R (던전마다 10개) · 밟고 지나갈 수 있음
  // 공격하는 나라 사람만 노림 · 공격팀은 R로 부숨 → 부서짐 (정비공만 M으로 고침 · 다른 사람은 M = 치우기) · range·r 칸 · cd ms
  const TURRET = {
    tu_tower: { name: '화살 탑', kind: 'tower', mats: { m_stone: 6, m_wood: 4, m_ore: 2 }, hp: 90, range: 5, dmg: 7, cd: 1300, desc: '5칸 안 적에게 화살 (1.3초마다 7)' },
    tu_spike: { name: '가시 덫', kind: 'spike', mats: { m_stone: 2, m_wood: 2, m_ore: 1 }, hp: 40, dmg: 14, stun: 1500, rearm: 8000, desc: '밟은 적 14 피해 + 1.5초 못 움직임 · 적 눈엔 안 보임 · 8초 뒤 다시' },
    tu_flag: { name: '응원 깃발', kind: 'flag', mats: { m_wood: 3, m_thread: 3, m_ore: 1 }, hp: 60, r: 4, atk: 0.1, def: 0.1, desc: '둘레 4칸 우리 편 공격 +10% · 받는 피해 −10%', job: 'mechanic', st: 2 },
  };
  const TUR = { max: 10, corner: 4, fixMul: 0.5 }; // 던전마다 최대 · 파란 모서리(공격팀 들어오는 곳) 둘레 4칸 ✋ · 고치기 재료 = 만들기의 반 (× 정비공 fixCost)
  for (const [id, T] of Object.entries(TURRET)) MATS[id] = { name: T.name, turret: true };
  const turCanMake = (acc, T) => !T.job || (jobKey(acc && acc.job) === T.job && jobStage(acc) >= (T.st || 1));
  const turStat = (T, mst) => { const M = JOBS.mechanic, i = mst - 1; return { // 놓은 사람의 정비공 단계(0 = 정비공 아님) → 실제 숫자
    dmg: Math.round((T.dmg || 0) * (mst ? (T.kind === 'spike' ? M.spike[i] : M.tower[i]) : 1)), hp: Math.round(T.hp * (mst ? M.tuHp[i] : 1)), cd: Math.round((T.cd || 0) / (mst ? M.tuRate[i] : 1)),
    atk: (T.atk || 0) * (mst ? M.flagFx[i] : 1), def: (T.def || 0) * (mst ? M.flagFx[i] : 1) }; };
  const turFixMats = (T, mst) => { const c = TUR.fixMul * (mst ? JOBS.mechanic.fixCost[mst - 1] : 1); const o = {}; if (c <= 0) return o; for (const [k, v] of Object.entries(T.mats)) o[k] = Math.max(1, Math.ceil(v * c)); return o; };
  const TRN = { xpHit: 2, xpDay: 300 }; // 허수아비 한 대 = 경험치 2 · 하루 300까지
  // ---- 몬스터 (12/10 밤 11 · docs/QUESTIONS.md 35·36): 일반 6 · 고급 4 · 희귀 3 · 보스 4 (불·얼음·대지·바람)
  // 몬스터 영역(3·4·5)에서만 살고 밖으로 안 나옴 · 서버가 움직임 · 잡으면 경험치 + 전리품(종마다 1종) + 재료 + 돈 조금 · 보스는 3시간 뒤 다시
  // hp 체력 · dmg 한 대 · cd 때리는 간격(ms) · spd 걸음(px/초) · see 알아채는 거리(칸) · xp 경험치 · coin [최소, 최대] · drop [전리품 확률] · mats [[재료, 개수, 확률]]
  // look: 화면 그림 (body 모양 · c 몸 색 · c2 밝은 색 · sz 크기 배율) · fly = 나무 위로 다님 · still = 제자리 · flee = 사람을 보면 도망 · nova = 보스 둘레 공격
  const MOB_TIER = ['', '일반', '고급', '희귀', '보스'];
  const MOBS = {
    slime: { name: '초록 젤리', tier: 1, hp: 36, dmg: 5, cd: 1200, spd: 48, see: 4.5, xp: 10, coin: [1, 3], drop: 0.55, mats: [['m_fiber', 1, 0.4]], look: { body: 'blob', c: '#5fcf6a', c2: '#b8f5a8' }, tro: '젤리 방울' },
    mush: { name: '버섯돌이', tier: 1, hp: 44, dmg: 6, cd: 1300, spd: 40, see: 4, xp: 12, coin: [1, 3], drop: 0.5, mats: [['m_flower', 1, 0.35]], look: { body: 'mush', c: '#e8533f', c2: '#fff1e0' }, tro: '버섯 갓' },
    bat: { name: '박쥐', tier: 1, hp: 26, dmg: 4, cd: 900, spd: 92, see: 5, xp: 10, coin: [1, 2], drop: 0.5, mats: [], look: { body: 'bat', c: '#6a4c9c', c2: '#b9a0e8' }, fly: 1, tro: '박쥐 날개' },
    hedge: { name: '가시 고슴도치', tier: 1, hp: 50, dmg: 7, cd: 1300, spd: 44, see: 4, xp: 14, coin: [1, 4], drop: 0.5, mats: [['m_hide', 1, 0.3]], look: { body: 'hedge', c: '#8a6a4a', c2: '#e8d0a8' }, tro: '가시 뭉치' },
    boar: { name: '멧돼지', tier: 1, hp: 62, dmg: 8, cd: 1400, spd: 70, see: 5, xp: 16, coin: [2, 4], drop: 0.5, mats: [['m_hide', 1, 0.55]], look: { body: 'boar', c: '#9a6a4e', c2: '#f0e0c8' }, tro: '멧돼지 엄니' },
    ghost: { name: '꼬마 유령', tier: 1, hp: 34, dmg: 6, cd: 1100, spd: 58, see: 5, xp: 13, coin: [1, 3], drop: 0.5, mats: [['m_thread', 1, 0.3]], look: { body: 'ghost', c: '#dfe8ff', c2: '#ffffff' }, fly: 1, tro: '유령 천' },
    golem: { name: '돌 골렘', tier: 2, hp: 140, dmg: 13, cd: 1600, spd: 34, see: 4.5, xp: 40, coin: [4, 8], drop: 0.45, mats: [['m_stone', 3, 0.8], ['m_ore', 1, 0.5]], look: { body: 'golem', c: '#8f8aa0', c2: '#c8c4d8', sz: 1.25 }, tro: '골렘 심장돌' },
    eye: { name: '떠도는 눈알', tier: 2, hp: 90, dmg: 11, cd: 1200, spd: 56, see: 6, xp: 34, coin: [4, 7], drop: 0.45, mats: [['m_thread', 2, 0.4]], look: { body: 'eye', c: '#f4e8f0', c2: '#e8423c', sz: 1.1 }, fly: 1, tro: '눈알 구슬' },
    beetle: { name: '뿔 딱정벌레', tier: 2, hp: 110, dmg: 12, cd: 1300, spd: 62, see: 5, xp: 36, coin: [4, 8], drop: 0.45, mats: [['m_hide', 1, 0.5]], look: { body: 'beetle', c: '#2f6fb0', c2: '#8fd0ff', sz: 1.15 }, tro: '단단한 껍질' },
    plant: { name: '식인꽃', tier: 2, hp: 100, dmg: 15, cd: 1400, spd: 0, see: 2, xp: 32, coin: [3, 7], drop: 0.5, mats: [['m_flower', 2, 0.7], ['m_sapling', 1, 0.3]], look: { body: 'plant', c: '#3f9f4a', c2: '#ff5a8a', sz: 1.2 }, still: 1, reach: 48, tro: '식인꽃 씨앗' },
    gslime: { name: '황금 젤리', tier: 3, hp: 120, dmg: 6, cd: 1200, spd: 84, see: 5, xp: 80, coin: [30, 60], drop: 1, mats: [], look: { body: 'blob', c: '#ffcc33', c2: '#fff4b0', sz: 1.15 }, flee: 1, tro: '황금 젤리' },
    shade: { name: '그림자 유령', tier: 3, hp: 170, dmg: 18, cd: 1100, spd: 72, see: 6, xp: 90, coin: [12, 24], drop: 0.8, mats: [['m_thread', 3, 0.6]], look: { body: 'ghost', c: '#3a2a5a', c2: '#a87cff', sz: 1.3 }, fly: 1, tro: '그림자 조각' },
    crystal: { name: '수정 거북', tier: 3, hp: 260, dmg: 16, cd: 1500, spd: 30, see: 4, xp: 100, coin: [14, 28], drop: 0.8, mats: [['m_ore', 3, 0.9]], look: { body: 'turtle', c: '#5ad0c8', c2: '#d8fff8', sz: 1.35 }, tro: '수정 등껍질' },
    b_fire: { name: '불꽃 정령왕', tier: 4, el: 'fire', hp: 1500, dmg: 22, cd: 1400, spd: 46, see: 7, xp: 600, coin: [100, 160], drop: 1, mats: [['m_ore', 5, 1]], look: { body: 'wisp', c: '#ff7a2a', c2: '#ffe066', sz: 2.4 }, fly: 1, nova: { r: 96, dmg: 14, every: 6000 }, tro: '불꽃 핵' },
    b_ice: { name: '얼음 거인', tier: 4, el: 'ice', hp: 1800, dmg: 26, cd: 1600, spd: 36, see: 7, xp: 650, coin: [100, 160], drop: 1, mats: [['m_ore', 5, 1]], look: { body: 'golem', c: '#8fd8ff', c2: '#effaff', sz: 2.4 }, nova: { r: 100, dmg: 16, every: 7000 }, tro: '얼음 심장' },
    b_earth: { name: '대지 골렘왕', tier: 4, el: 'earth', hp: 2200, dmg: 30, cd: 1800, spd: 30, see: 7, xp: 700, coin: [110, 170], drop: 1, mats: [['m_stone', 12, 1], ['m_ore', 6, 1]], look: { body: 'golem', c: '#9a7a4a', c2: '#d8c08a', sz: 2.6 }, nova: { r: 110, dmg: 18, every: 7000 }, tro: '대지의 돌' },
    b_wind: { name: '바람 거대새', tier: 4, el: 'wind', hp: 1300, dmg: 20, cd: 1100, spd: 82, see: 8, xp: 600, coin: [100, 160], drop: 1, mats: [['m_thread', 6, 1]], look: { body: 'bird', c: '#7fd8a0', c2: '#e8fff0', sz: 2.3 }, fly: 1, nova: { r: 90, dmg: 12, every: 5000 }, tro: '바람 깃털' },
  };
  const MOB_KEYS = Object.keys(MOBS); // 화면으로 보낼 때 번호 (순서 바꾸지 말기 · 새 몬스터는 뒤에)
  for (const [k, M] of Object.entries(MOBS)) MATS['mo_' + k] = { name: M.tro, mob: k }; // 전리품 = 가방 칸 아이템
  // 몬스터 숫자 (관리자 '숫자' 탭에서 바꿀 수 있게 NUM 밖에 따로): 칸 수당 1마리 · 다시 생김 · 보스 부활 · 쫓다가 포기하는 거리
  const MOB = { per3: 300, per4: 220, cap: 300, respawnSec: [45, 80], bossMin: 180, leash: 11, wander: 4, rare: 0.05, tick: 150, sleepSec: 20, assistXp: 0.5, bossShare: 0.03 };
  // 영역별로 나오는 몬스터 (가중치)
  const MOB_SPAWN = { 3: [['slime', 5], ['mush', 4], ['bat', 3], ['hedge', 3], ['boar', 3], ['ghost', 3], ['golem', 0.6], ['beetle', 0.6]], 4: [['golem', 3], ['eye', 3], ['beetle', 3], ['plant', 2], ['boar', 1.5], ['ghost', 1.5], ['bat', 1]], 5: [['golem', 2], ['eye', 2], ['beetle', 2], ['plant', 1]] };
  const MOB_RARE = ['gslime', 'shade', 'crystal'];
  const MOB_BOSS = ['b_fire', 'b_ice', 'b_earth', 'b_wind']; // 보스 제단 3곳 + 보스 없는 몬스터 숲 가장 큰 곳 1곳 (서버가 정함)
  // 직업 보너스 = 몬스터에게만 (사람끼리는 공평 · QUESTIONS 39). tier 1 일반 · 2 고급(일반과 같게) · 3 희귀 · 4 보스
  function mobDmgMul(job, st, tier, o = {}) { // o.ranged 멀리 쏘는 무기 · o.back 뒤에서 · o.magic 마법(마력탄)
    if (!job || !st) return 1; const i = Math.max(0, Math.min(2, st - 1)), T = tier >= 4 ? 'b' : tier === 3 ? 'r' : 'n'; let k = 1;
    if (job === 'sword' && !o.ranged) k *= 1 + { n: [0.2, 0.5, 0.8], r: [0.1, 0.3, 0.5], b: [0.05, 0.1, 0.3] }[T][i];
    if (job === 'archer' && o.ranged) k *= 1.3 * (T === 'b' ? [1, 1.1, 1.15][i] : 1);
    if (job === 'mage' && T === 'b') k *= [1.1, 1.2, 1.4][i];
    if (job === 'thief' && o.back) k *= [1.5, 2, 3][i];
    return k;
  }
  const mobGold = (job, st) => (job === 'thief' && st ? [10, 20, 30][Math.max(0, Math.min(2, st - 1))] : 0); // 도적: 몬스터 잡으면 +골드 (개인 돈)
  return { MOBS, MOB_KEYS, MOB_TIER, MOB, MOB_SPAWN, MOB_RARE, MOB_BOSS, mobDmgMul, mobGold, NBLD, NBLD_IN, TOWN_SHOP, TOWN_ORDER, townLayout, townFns, townAll, TRN_DUMMY, ENH, enhMul, POTIONS, potFxOf, potCanBrew, TURRET, TUR, turCanMake, turStat, turFixMats, TRN, PALACE, DG, DG_RARE, DG_OPS, DG_SYM_NAME, steleCount, dgSeed, dungeonMaze, dgCell, dgYellow, formulaEval, formulaDamage, Z, isMonZone, ZONE_NAME, get MINE_ORE_MON() { return NUM.mineOreMon; }, get MINE_ORE() { return NUM.mineOre; }, get MINE_REST() { return NUM.mineRestSec * 1000; }, TUNE_NUM, pctText, LEVEL, xpTotal, levelOf, lvInfo, XP, XP_LIFE, XP_NAME, CONTRIB, CONTRIB_TEXT, BITS, BIT_MIN, groundBit, bitGone, INV, TOOL_ITEMS, OLD_TOOL, isTool, stackMax, newInv, normInv, invCount, invCounts, invRoom, invAdd, slotsAdd, invTake, invTakeMany, slotMove, slotSort, heldSlot, heldTool, invFromOld, MAGIC_COMBAT, MAGIC_PFX, MAGIC_PAL, GARDEN, LIGHT_OF, FISH_W0, applyTune, magicCost, fishOdds, applyRecipes, normGrid, lastRegen, stillPicked, SDK, GRID_KEY, BUILD_RECIPE, matchGrid, gridKey, STATS, statsOf, MANA, MAGIC, MAGIC_BASE, MAGIC_HIDDEN, MAGIC_EL, MAGIC_TIER, magicEl, stoneKey, stoneName, hiddenOpen, magicPre, canLearn, RECIPES, RECIPE_BY, MATS, MAT_NAME, costOf, costText, plantKind, STORY, WEAPONS, JOBS, JOB_LV, OLD_JOB, isJob, jobKey, FISH_HOT, fishHot, fishHotBlock, jobStage, jobLabel, jobFirstTitle, jobTitles, jobCond, jobStatOf, fishDexPct, PLANT_DEX, plantDexPct, potDexPct, troCount, jobMpMul, jobAtkCd, jobRangeAdd, canSneak, isBound, HAT_PRICE, TOOLS, weatherOf, FISH, COLORS, CROPS, BUILD, BUILD_BY, THEMES, normItems, tileItem, World, NUM, RACES, FRONTS, notorietyTier, notorietyBadge, frontName, terrName, nameAll, genSudoku, checkSudoku, genSlide, checkSlide, slideNext, minPerFront, okMin, portalSpot, teamColor, emptyState, sameAnswer, hash, treeKind, roadCells, makeTerrace, TERRACE_BOX, storageSpot, mineSpot, T };
});
