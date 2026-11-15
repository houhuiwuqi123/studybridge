# -*- coding: utf-8 -*-
"""把 Natural Earth 数据精简成前端用的小 JSON：河流、湖泊、中国省级界线（只含省与省之间的界线）"""
import json
import os
import sys

SRC = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)


def dp(pts, tol):
    """Douglas-Peucker 抽稀"""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        n = (dx * dx + dy * dy) ** 0.5 or 1e-12
        best, idx = 0, -1
        for i in range(a + 1, b):
            x0, y0 = pts[i]
            d = abs(dy * x0 - dx * y0 + x2 * y1 - y2 * x1) / n
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def lines(geom):
    if geom['type'] == 'LineString':
        return [geom['coordinates']]
    if geom['type'] == 'MultiLineString':
        return geom['coordinates']
    if geom['type'] == 'Polygon':
        return geom['coordinates'][:1]
    if geom['type'] == 'MultiPolygon':
        return [p[0] for p in geom['coordinates']]
    return []


def rnd(pts):
    return [[round(x, 2), round(y, 2)] for x, y in pts]


def load(name):
    return json.load(open(os.path.join(SRC, name + '.geojson'), encoding='utf8'))['features']


# 河流：[等级, [[lon,lat],...]]，等级越小越重要（缩放时按等级逐步显示）
rivers = []
for f in load('ne_50m_rivers_lake_centerlines'):
    rank = f['properties']['scalerank']
    for l in lines(f['geometry']):
        s = rnd(dp(l, 0.03))
        if len(s) > 1:
            rivers.append([rank, s])

# 湖泊：多边形外环
lakes = []
for f in load('ne_50m_lakes'):
    rank = f['properties']['scalerank']
    for ring in lines(f['geometry']):
        h = len(ring) // 2  # 闭合环首尾相同，分两半抽稀
        s = rnd(dp(ring[: h + 1], 0.03)[:-1] + dp(ring[h:], 0.03))
        if len(s) > 3:
            lakes.append([rank, s])

# 中国省级界线：只取省与省之间的界线（不含国界）
prov = []
for f in load('ne_10m_admin_1_states_provinces_lines'):
    if f['properties'].get('ADM0_NAME') != 'China':
        continue
    for l in lines(f['geometry']):
        s = rnd(dp(l, 0.04))
        if len(s) > 1:
            prov.append(s)

for name, data in [('rivers', rivers), ('lakes', lakes), ('provinces', prov)]:
    p = os.path.join(OUT, name + '.json')
    json.dump(data, open(p, 'w', encoding='utf8'), separators=(',', ':'))
    print(name, len(data), os.path.getsize(p))
