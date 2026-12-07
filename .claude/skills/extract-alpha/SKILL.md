---
name: extract-alpha
description: 把 AI 生成的“白底一张 + 黑底一张”抠成透明底 PNG（两次底色差分抠图），给立体书的纸片素材（人物、动物、树、道具）用。用户给出 名字_white.png / 名字_black.png，或者说“抠图”“去背景”“做成透明底”时用。
argument-hint: "<名字_white.png 或 名字.png>"
---

# 两次底色差分抠图（Extract Alpha）

AI 生图大多不能直接出透明底。让它把**同一张图**画两次：一次白底、一次黑底。同一个像素在两张上的差，就是它的透明度：
不透明的地方两张一样，透明的地方一白一黑，半透明（软边、玻璃、毛发）按比例算，边缘不会发虚、不会留白边。

做法来自 Extract Alpha（MIT，见 `LICENSE`）；本项目的脚本在 `.claude/skills/extract-alpha/extract_alpha.py`。
怎么让 AI 出这两张图（带书屋的风格）见 `/extract-alpha-prompt`。

## 第 1 步：找到两张图

用户给的路径可以是：
- `名字_white.png`：同目录里找 `名字_black.png`
- `名字_black.png`：同目录里找 `名字_white.png`
- `名字.png`：同目录里找这两张

png / jpg / webp 都行。没有目录就在当前目录找。约定放在仓库根目录的 `art-work/<素材名>/` 里（已经 gitignore，原图不提交）。
少了哪张就告诉用户少了哪张，停下。

## 第 2 步：跑脚本

```bash
python .claude/skills/extract-alpha/extract_alpha.py art-work/person.kid-red/person.kid-red_white.png
```

- 需要 Pillow；有 numpy 会快很多（没有也能跑，慢一些）。Windows 上中文输出乱码时前面加 `PYTHONIOENCODING=utf-8`。
- 默认会：裁掉四周透明的空边（留 6 像素），长边超过 1024 等比缩小。参数：`--max 0` 不缩、`--no-trim` 不裁、`--pad N`、`--out 路径`。
  立体书的纸片按**底边中点**立在书页上，所以一定要裁边，不然纸片会悬空。整幅场景插图不用抠图，也不要用这个脚本。
- 最后一行是 JSON：`out`（输出文件）、`w`、`h`、`ratio`（宽 / 高）、`bytes`、`mismatch`。

## 第 3 步：检查

1. `mismatch` 超过 0.02（脚本会提示）：黑底那张被 AI 重画了，形状或位置变了，抠出来会有重影。
   让用户在**同一个对话**里重新要黑底版（第二句提示词见 `/extract-alpha-prompt`），再跑一次。
2. 用 Read 打开输出的 PNG 给用户看，看看：边缘干不干净、底边是不是正好贴着脚 / 底座、有没有被裁掉的部分。
3. 文件超过 5 MB 存不进素材库：用 `--max 768` 再跑一次。

## 第 4 步：放进素材库

立体书脚本按素材名引用（`asset: 'person.kid-red'`），素材名是“分类.名字”，小写英文，分类有 room / prop / nature / person / animal / math / decor / scene（场景插图，不用抠图）。
- 上传：后端 `POST asset/upload`（字段 `file`，管理员登录）→ 返回 `url`；
  再 `POST asset/save`：`key`、`name`（中文名）、`category`、`kind=image`、`url`、`ratio`（用脚本打印的 ratio）。
- frontadmin 的素材库管理页还没做；在那之前把抠好的图留在 `art-work/` 里，告诉用户素材名和 ratio，等管理页做好再传，或者让用户说要不要写个上传脚本。
- 要换掉现有的内置素材（比如 `person.kid-red` 现在是 SVG）：素材名不变，在管理页里把那个素材改成图片；改过以后启动时不会再被内置 SVG 盖回去。

## 注意

- 只处理用户自己生成、自己有权使用的图。
- 不要把原图、中间图提交进仓库（`art-work/` 已经忽略）。
