#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
两次底色差分抠图（Extract Alpha）：同一张图白底一张、黑底一张，按两张的差算出每个像素的透明度。
  原作：Richard Fu，https://github.com/furic/extract-alpha（MIT，许可见同目录 LICENSE）
  本项目改动：numpy 加速（没有 numpy 时退回逐像素）；检查两张是不是同一张图；
            裁掉四周透明的空边（立体书纸片按底边中点立起来，空边会让纸片悬空）；超过 --max 时等比缩小。

用法：python extract_alpha.py <图片路径> [--max 1024] [--pad 6] [--no-trim] [--out 输出路径]
  图片路径可以是 名字_white.png、名字_black.png 或 名字.png（同目录里找 名字_white / 名字_black，png / jpg / webp 都行）
  输出：同目录的 名字.png（透明底），最后一行打印 JSON：out、w、h、ratio（宽 / 高，存素材库要用）、mismatch
"""
import argparse
import json
import math
import os
import sys

from PIL import Image

MAX_DIST = math.sqrt(3.0 * 255.0 * 255.0)


def resolve(path):
    d, f = os.path.split(path)
    d = d or '.'
    stem = os.path.splitext(f)[0]
    for suf in ('_white', '_black'):
        if stem.endswith(suf):
            stem = stem[: -len(suf)]

    def find(s):
        for e in ('.png', '.jpg', '.jpeg', '.webp', '.PNG', '.JPG'):
            p = os.path.join(d, stem + s + e)
            if os.path.exists(p):
                return p
        return None

    return d, stem, find('_white'), find('_black')


def extract_numpy(white, black):
    import numpy as np

    W = np.asarray(white, dtype=np.float64)
    B = np.asarray(black, dtype=np.float64)
    alpha = np.clip(1.0 - np.sqrt(((W - B) ** 2).sum(axis=2)) / MAX_DIST, 0.0, 1.0)
    solid = alpha > 0.01
    safe = np.where(solid, alpha, 1.0)
    rgb = np.clip(np.round(B / safe[..., None]), 0, 255)
    rgb[~solid] = 0
    out = np.dstack([rgb, np.round(alpha * 255)]).astype(np.uint8)
    # 同一张图：白底减黑底在三个通道上都等于 (1 - 透明度) × 255。三个通道差得多（或者白底反而更暗），
    # 说明黑底那张被 AI 重画了（形状、位置、颜色变了）
    D = W - B
    mismatch = float(((D.max(axis=2) - D.min(axis=2) > 60) | (D.min(axis=2) < -30)).mean())
    return Image.fromarray(out, 'RGBA'), mismatch


def extract_plain(white, black):
    w, h = white.size
    pw, pb = white.load(), black.load()
    out = Image.new('RGBA', (w, h))
    po = out.load()
    bad = 0
    for y in range(h):
        for x in range(w):
            rW, gW, bW = pw[x, y]
            rB, gB, bB = pb[x, y]
            dd = (rW - rB, gW - gB, bW - bB)
            if max(dd) - min(dd) > 60 or min(dd) < -30:
                bad += 1
            a = max(0.0, min(1.0, 1.0 - math.sqrt((rW - rB) ** 2 + (gW - gB) ** 2 + (bW - bB) ** 2) / MAX_DIST))
            if a > 0.01:
                po[x, y] = (min(255, round(rB / a)), min(255, round(gB / a)), min(255, round(bB / a)), round(a * 255))
            else:
                po[x, y] = (0, 0, 0, 0)
    return out, bad / float(w * h)


def main():
    ap = argparse.ArgumentParser(description='白底 / 黑底两张图 → 透明底 PNG')
    ap.add_argument('path')
    ap.add_argument('--max', type=int, default=1024, help='长边最多多少像素（0 = 不缩）')
    ap.add_argument('--pad', type=int, default=6, help='裁边后四周留几个像素')
    ap.add_argument('--no-trim', action='store_true', help='不裁透明空边')
    ap.add_argument('--out', help='输出路径（默认同目录的 名字.png）')
    a = ap.parse_args()

    d, name, wp, bp = resolve(a.path)
    missing = [n for n, p in ((name + '_white', wp), (name + '_black', bp)) if not p]
    if missing:
        print('缺少图片：' + '、'.join(missing) + '（放在 ' + os.path.abspath(d) + '）', file=sys.stderr)
        return 2

    white = Image.open(wp).convert('RGB')
    black = Image.open(bp).convert('RGB')
    # AI 两次出图有时差一两个像素：裁成一样大
    w, h = min(white.width, black.width), min(white.height, black.height)
    white, black = white.crop((0, 0, w, h)), black.crop((0, 0, w, h))

    try:
        out, mismatch = extract_numpy(white, black)
    except ImportError:
        out, mismatch = extract_plain(white, black)

    if not a.no_trim:
        box = out.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
        if box:
            p = a.pad
            out = out.crop((max(0, box[0] - p), max(0, box[1] - p), min(out.width, box[2] + p), min(out.height, box[3] + p)))
    if a.max and max(out.size) > a.max:
        k = a.max / float(max(out.size))
        # 先预乘透明度再缩，边缘不发黑
        out = out.convert('RGBa').resize((max(1, round(out.width * k)), max(1, round(out.height * k))), Image.LANCZOS).convert('RGBA')

    dst = a.out or os.path.join(d, name + '.png')
    out.save(dst, optimize=True)
    info = {
        'out': os.path.abspath(dst),
        'w': out.width,
        'h': out.height,
        'ratio': round(out.width / float(out.height), 4),
        'bytes': os.path.getsize(dst),
        'mismatch': round(mismatch, 4),
    }
    if mismatch > 0.02:
        print('注意：两张图有 %.1f%% 的像素对不上，黑底那张可能被重画了。在同一个对话里重新要黑底版再抠。' % (mismatch * 100), file=sys.stderr)
    print(json.dumps(info, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
