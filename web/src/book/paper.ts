/**
 * 纸艺画风（2026-12-09，参考 xikhar/papercraft 的做法和数值，MIT）：
 * 纸片素材第一次用到时在画布上“印”一遍，换成印好的位图，书里不再用任何滤镜（iPad 上 3D 里的滤镜会闪、会慢）：
 *   - 剪口：轮廓上一圈深棕细线（背光那边略粗，像纸的厚度），只在迎光的左上边里面有一道浅色高光；不再是一圈白边
 *   - 贴地：纸片底部一小段压暗一点（像贴着书页的地方）
 *   - 投影：纸片的剪影涂成暖棕、糊开，书里斜着铺在纸片身后的书页上（光从左前上方来）
 *   - 表情符号做的纸片：按符号的轮廓剪一张带奶油色纸边的卡片（以前是一张圆角方卡）
 * 印不了（图片跨域、老浏览器）就照旧用原图。
 */

/** 颜色：都是暖色，阴影不用灰黑（papercraft 的禁忌之一） */
export const PAPER = {
  edge: 'rgba(74, 44, 34, 0.82)',
  lit: 'rgba(251, 246, 234, 0.6)',
  shade: '#7a4a20',
  contact: 'rgba(90, 50, 20, 0.16)',
  margin: '#fffaf0',
};

export interface BakedCard {
  url: string;
  /** 投影图（暖棕剪影，糊开的） */
  shadow: string;
  /** 投影图四周糊开留的空（占剪影宽、高的比例），铺的时候要放大这么多 */
  pad: [number, number];
}

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
/** 印的尺寸：长边 512 像素，iPad 高清屏上一张 250 宽的纸片也够清楚 */
const L = 512;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  return { c, ctx };
}

function loadImg(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    // 别的域名的图要对方允许才能读像素；不允许就读不了，照旧用原图
    if (/^https?:/i.test(url) && !url.startsWith(location.origin)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('img'));
    img.src = url;
  });
}

/** 把 mask 往四面八方挪一挪叠起来（往外长一圈）；fill 涂成一种颜色 */
function grow(src: HTMLCanvasElement, r: number, fill: string) {
  const { c, ctx } = canvas(src.width, src.height);
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ctx.drawImage(src, Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * 轮廓里面的一圈（宽 r）：mask 减去往各个方向挪过的 mask。
 * (lx, ly) 指向光：背光那边的边宽 bias 倍（像纸的厚度）
 */
function rim(src: HTMLCanvasElement, r: number, fill: string, lx = 0, ly = 0, bias = 0) {
  const { c, ctx } = canvas(src.width, src.height);
  const t = canvas(src.width, src.height);
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    // 往哪边挪，露出的是对面那条边：往光那边挪，露出背光的边
    const k = r * (1 + bias * Math.max(0, dx * lx + dy * ly));
    t.ctx.globalCompositeOperation = 'copy';
    t.ctx.drawImage(src, 0, 0);
    t.ctx.globalCompositeOperation = 'destination-out';
    t.ctx.drawImage(src, dx * k, dy * k);
    ctx.drawImage(t.c, 0, 0);
  }
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 迎光那边（左上）里面的一道：mask 减去往右下挪过的 mask */
function litBand(src: HTMLCanvasElement, d: number, fill: string) {
  const { c, ctx } = canvas(src.width, src.height);
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(src, d, d);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 不透明部分的上下边（找底边，压暗贴地的那一段） */
function rowsOf(c: HTMLCanvasElement) {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < c.height; y++) {
    let hit = false;
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 40) {
        hit = true;
        break;
      }
    if (hit) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  return top < 0 ? null : { top, bottom };
}

const blobUrl = (c: HTMLCanvasElement) =>
  new Promise<string>((resolve, reject) => c.toBlob((b) => (b ? resolve(URL.createObjectURL(b)) : reject(new Error('blob'))), 'image/png'));

/** 投影：剪影涂暖棕，缩小再放大几次糊开（不用画布滤镜，老 Safari 没有） */
async function shadowOf(mask: HTMLCanvasElement) {
  const s = 96 / Math.max(mask.width, mask.height);
  const pad = 10;
  const w = Math.round(mask.width * s);
  const h = Math.round(mask.height * s);
  const a = canvas(w + pad * 2, h + pad * 2);
  a.ctx.drawImage(mask, pad, pad, w, h);
  a.ctx.globalCompositeOperation = 'source-in';
  a.ctx.fillStyle = PAPER.shade;
  a.ctx.fillRect(0, 0, a.c.width, a.c.height);
  let cur = a.c;
  for (const k of [0.25, 1, 0.3, 1]) {
    const b = canvas(a.c.width * k, a.c.height * k);
    b.ctx.imageSmoothingQuality = 'high';
    b.ctx.drawImage(cur, 0, 0, b.c.width, b.c.height);
    cur = b.c;
  }
  return { url: await blobUrl(cur), pad: [pad / w, pad / h] as [number, number] };
}

/** 印剪口、高光、贴地 */
async function finish(art: HTMLCanvasElement): Promise<BakedCard> {
  const size = Math.max(art.width, art.height);
  const r = Math.max(2, size * 0.008);
  const { c, ctx } = canvas(art.width, art.height);
  ctx.drawImage(art, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  // 贴地：底部 11% 压暗
  const rows = rowsOf(art);
  if (rows) {
    const h = (rows.bottom - rows.top) * 0.11;
    const g = ctx.createLinearGradient(0, rows.bottom - h, 0, rows.bottom);
    g.addColorStop(0, 'rgba(90, 50, 20, 0)');
    g.addColorStop(1, PAPER.contact);
    ctx.fillStyle = g;
    ctx.fillRect(0, rows.bottom - h, c.width, h + 1);
  }
  ctx.drawImage(litBand(art, r * 2.2, PAPER.lit), 0, 0);
  // 光从左上来：背光的右下边线条宽一点
  ctx.drawImage(rim(art, r, PAPER.edge, -0.7, -0.7, 0.6), 0, 0);
  const [url, sh] = await Promise.all([blobUrl(c), shadowOf(art)]);
  return { url, shadow: sh.url, pad: sh.pad };
}

/** 素材库的图（透明底 PNG / SVG）印成纸片；同样大小，底边不动 */
export async function bakeImage(url: string): Promise<BakedCard | null> {
  try {
    const img = await loadImg(url);
    const w0 = img.naturalWidth || img.width;
    const h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) return null;
    const s = L / Math.max(w0, h0);
    const { c, ctx } = canvas(w0 * s, h0 * s);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    c.getContext('2d')!.getImageData(0, 0, 1, 1); // 跨域读不了像素会在这里报错
    return await finish(c);
  } catch {
    return null;
  }
}

/**
 * 表情符号剪成纸片：符号贴底居中，四周留一圈奶油色纸边，按轮廓剪下来。
 * 宽高比和以前的圆角卡一样（120 : 140），脚本里的大小不用改
 */
export async function bakeEmoji(e: string): Promise<BakedCard | null> {
  try {
    const W = 120 * 4;
    const H = 140 * 4;
    const margin = 22;
    const { c, ctx } = canvas(W, H);
    let fs = 340;
    ctx.font = `${fs}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    let m = ctx.measureText(e);
    const room = W - margin * 2 - 8;
    if (m.width > room) {
      fs = Math.floor((fs * room) / m.width);
      ctx.font = `${fs}px ${EMOJI_FONT}`;
      m = ctx.measureText(e);
    }
    const descent = m.actualBoundingBoxDescent || fs * 0.12;
    ctx.fillText(e, W / 2, H - margin - 4 - descent);
    const card = canvas(W, H);
    card.ctx.drawImage(grow(c, margin, PAPER.margin), 0, 0);
    card.ctx.drawImage(c, 0, 0);
    if (!rowsOf(card.c)) return null;
    return await finish(card.c);
  } catch {
    return null;
  }
}
