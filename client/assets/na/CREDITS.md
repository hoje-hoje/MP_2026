# Ninja Adventure Asset Pack (전체 팩 일부)

- 작가: Pixel-boy & AAA — https://pixel-boy.itch.io/ninja-adventure-asset-pack
- 라이선스: CC0 1.0 (퍼블릭 도메인). 출처 표기 의무는 없지만 감사의 뜻으로 남깁니다.
- 받은 곳: https://github.com/series-ai/jam-ready-assets (CC0 에셋 모음, ninja-adventure 폴더)
- chars.png / faces.png: 캐릭터 스프라이트 시트·얼굴 그림을 한 장으로 합친 것 (이름 목록은 chars.json)
- towers.png(제단·신전), flags.png(깃발 8색), panel.png·btn*.png(UI 틀), facebox.png
- 하늘 신전 장식 (같은 팩, TilesetHouse·TilesetWater·Interior/TilesetInteriorFloor 에서 잘라냄): statue_orb, statue_lion, pillar_na, plant, arch, banner0~6, pool, floor_palace, brick
- water.png (TilesetWater, 물가 자동 타일)
- emote0~7.png (Ui/Emote 6,29,27,18,22,25,15,8: 감정표현 1~8번 키)
- bld/ 건물 바깥 (같은 팩 Backgrounds/Tilesets 에서 잘라냄, 12/9 건물 후보에서 고른 것)
  - barn.png = TilesetHouse (400,224)-(464,300) 나무 창고 → 나라 저장소
  - shop.png = TilesetHouse (256,0)-(304,48) 파란 간판 가게 → 중립 광장 꾸미기 가게
  - shop_in.png = 꾸미기 가게 실내 (12×9칸, 16px 타일 조합): 벽 Interior/TilesetWallSimple (80,0) 주황 세트 · 바닥 Interior/TilesetInteriorFloor (192,16) · 초록 카펫 TilesetInteriorFloor (240,96)-(304,160) · 선반 TilesetElement (128,112)·(160,112) · 화분 (0,112) · 계산대 (176,16) · 바구니 (16,0) · 항아리 (48,0) · 옷걸이 (176,32)-(224,64) + 빨래 (224,36)-(256,64)
  - shop_in.png (12/10 다시): 14×11칸. 벽 위 Interior/TilesetWallSimple 주황 세트 · 옷 선반 TilesetElement (48,112)·(64,112) · 계산대 (176,16) · 옷걸이 (176,32)-(224,64) + 빨래 (224,36)-(256,64) · 액자 (128,160) · 화분 (0,112) · 바구니 (16,0) · 항아리 (48,0). 벽면(벽지·창문·커튼·모자 선반·거울)·나무 바닥·카펫·탈의실·전신 거울은 같은 색으로 직접 그림
  - shop_in.png (12/11 크게, 지금 쓰는 것): 32×36칸 · 선생님이 보내 준 나무 가게 그림의 **구조만** 참고 (왼쪽 세로 3방 + 오른쪽 계산대 방 + 오른쪽 아래 문) · **전부 코드로 직접 그림** (`tools/sprites/shop/compose_shop_in2.py`) · 외부 그림 없음
  - ~~store_in.png (12/10 밤 9) = 제작소 실내 15×12칸 (`tools/sprites/store/compose_store_in.py`)~~ → 12/10 밤 10에 지움 · 아래 sto_in.png로 바뀜
  - ~~shop_out.png = 꾸미기 가게 바깥 (5×5칸, 빨간 지붕 = TilesetHouse 조각 + 직접 그림)~~ → 12/10 밤 10부터 선생님 그림 (아래)
  - **12/10 밤 10 중립 마을 건물 바깥 = 선생님이 직접 그린 그림 (그대로 씀, 다시 그리지 않음):** 원본 `tools/sprites/nbld/user/b1_cottage.png · b2_brickhall.png · b3_timber.png · b4_shop.png`
    → `tools/sprites/nbld/cut_user_bld.py`가 3배 확대된 그림을 1배로 줄이고(3×3 가운데 점) 가장자리 바탕색만 투명하게 → `pot_out.png`(초가집) · `trn_out.png`(벽돌 회관 왼쪽) · `bld_out.png`(벽돌 회관 오른쪽 작은 집) · `frg_out.png`(목조 탑집) · `shop_out.png`(초록 나무 집)
  - **12/10 밤 10 실내 = 전부 코드로 직접 그림** (`tools/sprites/nbld/compose_nbld.py`, 다른 그림에서 가져온 픽셀 없음): `sto_in.png`(제작소 28×18) · `frg_in.png`(대장간 22×20) · `pot_in.png`(물약제작소 20×20) · `trn_in.png`(훈련소 28×20) · `bld_in.png`(건축 상점 20×16)
  - **12/11 크게:** 같은 코드로 다시 그림 · `sto_in.png` 36×24 · `frg_in.png` 30×26 · `pot_in.png` 28×26 · `trn_in.png` 36×26 · `bld_in.png` 26×22 (외부 그림 없음)
  - palace1.png · palace2.png · palace3.png = 왕궁 바깥 레벨 1·2·3 (20×20 · 24×24 · 28×28칸 + 위로 8~11칸, 16px · 12/10 밤 둥글게 다시): 성 배치(둥근 망루·안뜰·높은 본관·정문)만 선생님이 준 설계도 스케치와 참고 그림의 '깔끔하고 웅장한 느낌'을 보고 참고, 픽셀은 하나도 가져오지 않고 전부 코드로 직접 그림 (둥근 망루 · 휜 원뿔 지붕 · 반원 박공과 장미창 · 아치 문·창 · 잔디 · 둥근 자갈 광장과 분수 · 동그란 꽃밭 · 둥근 나무 · 담쟁이 · 반원 계단). 부분별(바닥·뒤·본관·가운데 망루·나무·분수·앞)로 잘라 세로로 쌓음. 만드는 코드 = tools/sprites/palace/compose_palace_lv.py (옛 palace.png·compose_palace.py는 지움)
  - palace_in.png = 왕궁 실내 왕좌의 방 (18×13칸 + 위로 2칸): 왕좌·기둥·전략 테이블·책장·갑옷 석상·쓰레기통·화분·융단 모두 직접 그림. 만드는 코드 = tools/sprites/palace/compose_palace_in.py
  - house.png = TilesetHouse (0,0)-(64,48) 주황 초가집 → 중립 광장 집 (12/10 밤 10부터 안 씀 · 광장은 중립 마을 5채)
  - ruin_a/b/c.png = TilesetVillageAbandoned (0,0)-(64,48) · (192,96)-(256,174) · (256,80)-(320,168) 이끼 낀 폐가 → 몬스터 지역
  - barrel.png = TilesetElement (16,0) 통 · crate.png = TilesetElement (64,144) 상자 → 저장소 레벨 장식

## NPC 그림 (`client/assets/npc/`)
- silk.png = 꾸미기 신사 실크. **선생님이 직접 그린 그림** (그대로 씀). 원본 `tools/sprites/npc/silk_orig.png` → `silk_recolor.py`로 빈 곳 채우기·선 색 검정만 바꿈

## 몬스터 그림 (`client/mobart.js`, 12/10 밤 11)
- 17종 모두 **코드로 직접 그림** (원·곡선 경로 + 진한 테두리). 다른 그림·팩에서 가져온 픽셀 없음. 전리품 칸 그림도 같은 코드로 작게.
