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
  - shop_out.png = 꾸미기 가게 바깥 (5×5칸): 지붕 = TilesetHouse (192,0)-(256,31) 빨간 지붕 (가운데 16px 한 번 더 넣어 80폭). 간판·줄무늬 차양·진열창·문·꽃 상자·돌계단은 같은 색으로 직접 그림
  - house.png = TilesetHouse (0,0)-(64,48) 주황 초가집 → 중립 광장 집
  - ruin_a/b/c.png = TilesetVillageAbandoned (0,0)-(64,48) · (192,96)-(256,174) · (256,80)-(320,168) 이끼 낀 폐가 → 몬스터 지역
  - barrel.png = TilesetElement (16,0) 통 · crate.png = TilesetElement (64,144) 상자 → 저장소 레벨 장식
