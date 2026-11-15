# -*- coding: utf-8 -*-
"""
生成历史地图的地形底图（海拔晕渲）：src/assets/geo/relief.webp

数据：Natural Earth「Gray Earth with Shaded Relief, Hypsography and Flat Water」1:5000 万
      GRAY_50M_SR_W.tif（公有领域，https://www.naturalearthdata.com/）。
      灰度里越高越亮，水面是固定值 106。

做法：把等距圆柱投影的原图重投影成与地图相同的 Natural Earth 投影
      （d3 geoNaturalEarth1，rotate([-50, 0])，fitExtent 到 1000×524 的结果：scale≈182.058, translate=[500, 261]），
      再按海拔把灰度映射成羊皮纸色系（平原浅、高原和山地偏棕、雪峰偏白），水面透明。

用法：python scripts/relief_build.py <GRAY_50M_SR_W.tif> src/assets/geo/relief.webp
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
SRC, OUT = sys.argv[1], sys.argv[2]

# 与 HistoryAtlas.vue 里的投影保持一致
W, H = 1000, 524
SCALE, TX, TY = 182.0584854938874, 500.0, 261.0
ROTATE = 50.0  # rotate([-50, 0])：地图中心在东经 50°
PX = 4  # 每个投影单位 4 像素 → 4000×2096
WATER = 106

src = Image.open(SRC)
# 先缩到约输出分辨率的两倍，相当于区域平均，避免重采样出锯齿
src = src.resize((8000, 4000), Image.LANCZOS)
g = np.asarray(src).astype(np.float32)
# 山脊细节：原图减去模糊后的图（高通），用来加强明暗起伏
blur = np.asarray(src.filter(ImageFilter.GaussianBlur(6))).astype(np.float32)
ridge = g - blur
water_src = np.asarray(Image.open(SRC).resize((8000, 4000), Image.NEAREST)) == WATER
# 海岸附近不加山脊效果，否则水陆交界会出现一圈亮边
near_water = np.asarray(Image.fromarray((water_src * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(8))) > 3
ridge[near_water] = 0
SH, SW = g.shape

ow, oh = W * PX, H * PX
X, Y = np.meshgrid((np.arange(ow) + 0.5) / PX, (np.arange(oh) + 0.5) / PX)
x = (X - TX) / SCALE
y = (TY - Y) / SCALE

# Natural Earth 1 反算：先用牛顿法求纬度，再求经度（与 d3-geo 的 naturalEarth1Raw.invert 相同）
phi = y.copy()
for _ in range(25):
    p2 = phi * phi
    p4 = p2 * p2
    f = phi * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4))) - y
    d = 1.007226 + p2 * (0.015085 * 3 + p4 * (-0.044475 * 7 + 0.028874 * 9 * p2 - 0.005916 * 11 * p4))
    phi -= f / d
p2 = phi * phi
p4 = p2 * p2
lam = x / (0.8707 + p2 * (-0.131979 + p2 * (-0.013791 + p4 * p2 * (0.003971 - 0.001529 * p2))))
inside = (np.abs(lam) <= np.pi) & (np.abs(phi) <= np.pi / 2)

lon = (np.degrees(lam) + ROTATE + 180) % 360 - 180
lat = np.degrees(phi)
sx = np.clip(((lon + 180) / 360 * SW).astype(np.int32), 0, SW - 1)
sy = np.clip(((90 - lat) / 180 * SH).astype(np.int32), 0, SH - 1)
v = g[sy, sx]
rd = ridge[sy, sx]
water = water_src[sy, sx] | ~inside

# 海拔灰度 → 羊皮纸色系（越高越棕，最高处转成雪白）
stops = np.array([120, 148, 168, 188, 205, 222, 236, 246, 255], np.float32)
colors = np.array([
    (190, 165, 120),  # 阴坡
    (243, 235, 214),  # 平原（与陆地底色接近）
    (232, 214, 176),
    (214, 184, 136),  # 丘陵、高地
    (196, 160, 108),  # 高原
    (178, 140, 90),   # 青藏高原、高山
    (170, 135, 90),
    (215, 200, 178),
    (248, 245, 238),  # 雪峰、冰盖
], np.float32)
rgb = np.stack([np.interp(v, stops, colors[:, i]) for i in range(3)], axis=-1)
# 叠加山脊明暗，让山脉更立体
rgb = np.clip(rgb * (1 + np.clip(rd, -40, 40)[..., None] * 0.012), 0, 255)
alpha = np.where(water, 0, 255).astype(np.uint8)
img = Image.fromarray(np.dstack([rgb.astype(np.uint8), alpha]), 'RGBA')
img.save(OUT, 'WEBP', quality=72, method=6)
print(OUT, img.size)
