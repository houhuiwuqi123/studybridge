---
name: extract-alpha-prompt
description: 给 AI 生图写一对提示词（白底一张、黑底一张），画出和书屋“暖木小屋”同一风格、质感的立体书纸片素材（人物、动物、树、道具、校车各面），之后用 /extract-alpha 抠成透明底；也能写图画书整幅场景插图的提示词（不用抠图）。用户说“出一张纸片素材”“画个插图”“给 XX 写生图提示词”时用。
argument-hint: "<要画什么，比如：穿红衣服的小女孩小红>"
---

# 书屋风格的生图提示词（配合 Extract Alpha 抠图）

做法来自 Extract Alpha（MIT，见 `.claude/skills/extract-alpha/LICENSE`）：先要白底版，在**同一个对话**里再要黑底版，两张一起抠成透明底。
本项目在它的基础上，把书屋（`web/src/room/`，暖木小屋）的风格和颜色写死在提示词里，保证每张素材看起来是一套。

## 第 1 步：判断画哪种

| 种类 | 用在哪 | 要不要抠图 | 尺寸 |
|---|---|---|---|
| 纸片 | 立在书页上的人物、动物、树、道具（`kind: 'stand'`） | 要 | 1024 × 1024（高的东西 768 × 1024） |
| 盒子面 | 立体盒子的一个面，比如校车的前面、侧面、顶面（`kind: 'box'`） | 要 | 按那个面的宽高比 |
| 场景插图 | 铺满整个跨页的图（脚本里的 `art`） | 不要 | 1536 × 1024（3:2，对应跨页 1200 × 800） |

`$ARGUMENTS` 是用户想画的东西，可以很短。缺的细节（动作、朝向、衣服颜色）按故事补上，拿不准的问一句。

## 第 2 步：拼提示词

所有种类都先放这一段风格（英文对生图模型更稳，不要改动）：

```
- Cozy storybook illustration for a children's pop-up book, warm wooden fairytale cottage style
- Soft rounded shapes, generously rounded corners, no sharp edges
- Hand-painted gouache look with subtle paper grain, gentle soft shading, warm light from the upper left
- Thin warm-brown outline (#7a4a2a), not black
- Palette: cream #f0d3ad, honey wood #c98a55, dark wood #7a4a2a, terracotta #b0683e, moss green #7fae5c, warm red #e0775a, butter yellow #f5c542, sky blue #bfe0f2
- Muted, calm saturation; friendly and child-safe; NOT photorealistic, NOT 3D render, NOT neon
```

**纸片 / 盒子面**再加：

```
- A single <主体，英文描述>, full body, standing upright, front view facing the viewer
- Its feet / base touch the bottom edge area; centered with a generous empty margin all around
- No ground, no cast shadow, no text, no border or sticker outline
- Resolution: 1024 x 1024 pixels
- On a pure solid white #FFFFFF background
```

- 盒子面把第一行换成 `A flat straight-on orthographic view of the <front / left side / top> of a <主体>, no perspective, filling the frame`，尺寸按那个面的宽高比。同一个东西的几个面要在同一个对话里接着画，颜色才对得上。
- 不要白边、不要贴纸描边：书页上会自动加一圈剪纸白边。
- 主体本身是白色或黑色的（白兔、黑猫）：照样做，抠图按两张的差算，不受影响；但别让主体和背景完全同色的区域太大。

**场景插图**不要背景色那几行，改加：

```
- A full-bleed wide scene: <场景，英文描述>
- Seen from slightly above, like an open picture book lying on a table; the upper third is far background (sky / wall), the lower two thirds are ground or floor that paper pieces can stand on
- Leave the bottom 15% calm and simple (a caption strip is printed there); keep the middle seam area free of important details
- No people or animals (characters are separate paper pieces), no text
- Resolution: 1536 x 1024 pixels
```

## 第 3 步：给用户两句提示词

**提示词 1（白底）**：上面拼好的整段（项目符号列表的写法，对生图模型更可靠）。

**提示词 2（黑底，同一个对话里接着发）**：

```
Change the white background to a solid pure black #000000. Keep everything else exactly unchanged.
```

场景插图只有提示词 1。

## 第 4 步：提醒接下来怎么做

> 1. 能传参考图的生图工具，先把书屋截图（或仓库根目录的 1.png）一起发过去，说“match this style and texture”。
> 2. 发提示词 1，存成 `art-work/<素材名>/<素材名>_white.png`（素材名如 `person.kid-red`、`animal.cat`）。
> 3. **同一个对话**里发提示词 2，存成 `art-work/<素材名>/<素材名>_black.png`。
> 4. 跑 `/extract-alpha art-work/<素材名>/<素材名>_white.png` 抠成透明底。
> 5. 场景插图直接存成 `art-work/scene.<场景名>/scene.<场景名>.png`，不用抠（素材名如 `scene.schoolyard`，分类“场景插图”；课本脚本里写 `art: 'scene.schoolyard'`）。

## 注意

- 不要照着具体某个现成作品（电影、游戏、绘本）的角色、画风名字写提示词，用上面的风格描述。
- 给小朋友看的：表情友善，不吓人，不要武器、血、夸张的危险动作。
