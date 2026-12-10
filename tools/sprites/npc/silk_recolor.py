# 실크 그림: 빈 구멍 채우기(손 옆 틈 = 검정, 장갑 = 흰색) + 빨간 선 → 검은 선 (테두리 섞인 색까지 자연스럽게)
import sys
from PIL import Image
import numpy as np
from scipy import ndimage
src, dst = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src)).astype(float); a = im[..., 3]
L = np.array([162, 55, 68.]); K = np.array([10, 9, 13.])
WHITE = np.array([250, 248, 250.]); DARK = np.array([24, 24, 32.])
# 1) 구멍 채우기 (투명한데 바깥과 안 이어진 곳)
lab, n = ndimage.label(a < 40)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
holes = [i for i in range(1, n + 1) if i not in border]
def bbox(i): ys, xs = np.where(lab == i); return xs.min(), ys.min()
for i in holes:
    m = ndimage.binary_dilation(lab == i, iterations=2) & (a < 250)
    x0, y0 = bbox(i)
    col = DARK if (x0, y0) in ((245, 327), (312, 386)) else WHITE  # 손 옆 세모 틈 · 장갑 아래(손과 소매 사이) = 실크 뒤 → 검정
    al = im[..., 3:4] / 255
    mix = im[..., :3] * al + col * (1 - al)
    im[..., :3] = np.where(m[..., None], mix, im[..., :3]); im[..., 3] = np.where(m, 255, im[..., 3])
a = im[..., 3]; rgb = im[..., :3]
# 2) 선 찾기: 선 색에 가까운 칸
dL = np.linalg.norm(rgb - L, axis=2)
pure = (dL < 48) & (a > 0)
near = ndimage.binary_dilation(pure, iterations=3)
fill = (a > 250) & ~ndimage.binary_dilation(pure, iterations=4)
_, (iy, ix) = ndimage.distance_transform_edt(~fill, return_indices=True)
F = rgb[iy, ix]
LF = L - F; den = np.maximum((LF ** 2).sum(2), 1)
alpha = np.clip(((rgb - F) * LF).sum(2) / den, 0, 1)
alpha = np.where(pure, 1.0, alpha)
# 투명 쪽 테두리(바깥선 가장자리)는 섞을 바탕이 없으니 그냥 검정
outer = (a < 250) & near
new = alpha[..., None] * K + (1 - alpha[..., None]) * F
new = np.where(outer[..., None], K, new)
rgb2 = np.where(near[..., None], new, rgb)
out = np.dstack([rgb2, a]).clip(0, 255).astype('uint8')
Image.fromarray(out).save(dst)
print('holes', len(holes), 'line px', int(pure.sum()), 'near', int(near.sum()))
