/**
 * 图画书的整幅插图（2026-12-07 图画书样课）：一张 1200 × 800 的图铺满整个跨页，左页显示左半、右页显示右半。
 * 现在先用代码画几幅场景（暖木小屋那套颜色：奶油、蜂蜜木、赤陶、苔绿），脚本里写 art: 'art:校园早晨' 这样的 key；
 * 以后换成素材库里画好的插图（按房屋提示词出图后上传），脚本里写素材库的 key，别的不用改。
 * 不用 SVG 滤镜（iPad 上 3D 变换里的滤镜很慢），光晕用径向渐变。
 * 纸艺画风（2026-12-09，参考 xikhar/papercraft）：转成位图那一次给每层（山坡、房子、树、云、课桌……）加剪纸效果——
 * 深棕的剪口细线、左上边一道浅色高光、往右下落的一小片暖棕影子，最后整张铺一层很淡的纸纤维；
 * 滤镜只在转位图时画一次，书里显示的是位图。转不成位图时照旧不用滤镜。
 */

/** 标在每一层上：转位图时这一层剪成纸 */
const C = ' filter="url(#cut)"';
const PAPER_DEFS = `<filter id="cut" x="-8%" y="-20%" width="116%" height="150%" color-interpolation-filters="sRGB">
<feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="b"/><feOffset in="b" dx="3" dy="4" result="o"/>
<feFlood flood-color="#7a4a20" flood-opacity="0.34"/><feComposite in2="o" operator="in" result="sh"/>
<feMorphology in="SourceAlpha" operator="erode" radius="1.1" result="er"/><feComposite in="SourceAlpha" in2="er" operator="out" result="ring"/>
<feFlood flood-color="#4a2c22" flood-opacity="0.7"/><feComposite in2="ring" operator="in" result="edge"/>
<feOffset in="er" dx="1.8" dy="1.8" result="eo"/><feComposite in="er" in2="eo" operator="out" result="litm"/>
<feFlood flood-color="#fbf6ea" flood-opacity="0.55"/><feComposite in2="litm" operator="in" result="lit"/>
<feMerge><feMergeNode in="sh"/><feMergeNode in="SourceGraphic"/><feMergeNode in="lit"/><feMergeNode in="edge"/></feMerge>
</filter>
<filter id="fibre" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="3"/>
<feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.3  0 0 0 0.1 0"/></filter>`;

const svg = (body: string, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800" preserveAspectRatio="none"><defs>${defs}</defs>${body}</svg>`;

const cloud = (x: number, y: number, s = 1, o = 0.92) =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="#fffaf0" opacity="${o}"${C}><ellipse cx="0" cy="0" rx="58" ry="24"/><ellipse cx="-34" cy="6" rx="34" ry="18"/><ellipse cx="38" cy="4" rx="40" ry="20"/><ellipse cx="6" cy="-16" rx="32" ry="22"/></g>`;

/** 草地上的小花：一圈点点 */
function flowers(seed: number, n: number, x0: number, x1: number, y0: number, y1: number) {
  let s = seed;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const colors = ['#f29bb2', '#f5c542', '#ffffff', '#e0775a'];
  let out = '';
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const y = y0 + r() * (y1 - y0);
    const c = colors[i % colors.length];
    out += `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)})"><circle r="5" fill="${c}"/><circle r="2" fill="#f5a742"/></g>`;
    if (i % 3 === 0) out += `<path d="M${(x - 9).toFixed(0)} ${(y + 10).toFixed(0)} q4 -10 8 0 q4 -10 8 0" stroke="#7fae5c" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  }
  return out;
}

/** 校园的早晨：左页是学校（灰泥墙、瓦顶、圆钟、旗杆），一条小路弯到右页的大转盘广场 */
function schoolyard() {
  const defs = `
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe0f2"/><stop offset="1" stop-color="#fdf0d8"/></linearGradient>
<radialGradient id="sun"><stop offset="0" stop-color="#fff8d8"/><stop offset="0.35" stop-color="#ffe08a"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></radialGradient>
<linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3d48a"/><stop offset="1" stop-color="#c4dd98"/></linearGradient>
<radialGradient id="plaza"><stop offset="0.8" stop-color="#ead7b0"/><stop offset="1" stop-color="#dcc493"/></radialGradient>`;
  const windows = [150, 225, 330, 405]
    .map((x) => `<rect x="${x - 26}" y="262" width="52" height="58" rx="8" fill="#bfe0f2" stroke="#9a6438" stroke-width="7"${C}/><path d="M${x} 262 v58 M${x - 26} 291 h52" stroke="#9a6438" stroke-width="4"/>`)
    .join('');
  const fence = Array.from({ length: 13 }, (_, i) => `<rect x="${648 + i * 42}" y="318" width="12" height="52" rx="5" fill="#c98a55"${C}/>`).join('');
  return svg(
    `
<rect width="1200" height="420" fill="url(#sky)"/>
<circle cx="150" cy="96" r="130" fill="url(#sun)"/>
${cloud(470, 84, 1)}${cloud(1010, 120, 1.15)}${cloud(780, 60, 0.7, 0.8)}
<path d="M0 320 C200 270 380 292 600 316 C800 292 1000 262 1200 300 V430 H0Z" fill="#c4dea6"${C}/>
<path d="M0 362 C250 330 500 352 700 366 C900 342 1050 346 1200 356 V460 H0Z" fill="#a9cf86"${C}/>
<rect y="380" width="1200" height="420" fill="url(#grass)"/>
<!-- 学校 -->
<ellipse cx="290" cy="410" rx="230" ry="18" fill="#7a4a2a" opacity="0.15"/>
<rect x="100" y="210" width="380" height="196" rx="10" fill="#efd6b0" stroke="#d9bb8f" stroke-width="4"${C}/>
<rect x="96" y="392" width="388" height="18" rx="6" fill="#b8a58c"${C}/>
<path d="M78 222 L290 108 L502 222 Z" fill="#b0683e" stroke="#7a4a2a" stroke-width="8" stroke-linejoin="round"${C}/>
<path d="M150 190 H430 M200 162 H380 M246 136 H334" stroke="#7a4a2a" stroke-width="3" opacity="0.35"/>
<circle cx="290" cy="178" r="24" fill="#fffaf0" stroke="#7a4a2a" stroke-width="5"${C}/>
<path d="M290 178 V162 M290 178 H302" stroke="#7a4a2a" stroke-width="4" stroke-linecap="round"/>
${windows}
<path d="M262 406 V350 A28 28 0 0 1 318 350 V406 Z" fill="#b07a45" stroke="#9a6438" stroke-width="6"${C}/>
<circle cx="306" cy="378" r="4" fill="#d9a441"/>
<ellipse cx="118" cy="400" rx="44" ry="22" fill="#7fae5c"${C}/><ellipse cx="462" cy="402" rx="40" ry="20" fill="#7fae5c"${C}/>
<!-- 旗杆 -->
<rect x="532" y="120" width="7" height="290" rx="3" fill="#8b5a3c"${C}/>
<circle cx="535" cy="118" r="7" fill="#d9a441"/>
<path d="M539 128 C560 120 580 140 604 130 V172 C580 182 560 162 539 170 Z" fill="#e0553f"${C}/>
<!-- 篱笆 -->
<rect x="640" y="326" width="550" height="9" rx="4" fill="#b07a45"${C}/><rect x="640" y="350" width="550" height="9" rx="4" fill="#b07a45"${C}/>${fence}
<!-- 小路和大转盘广场 -->
<path d="M290 414 C320 540 560 560 740 470" stroke="#ead7b0" stroke-width="66" fill="none" stroke-linecap="round"${C}/>
<path d="M290 414 C320 540 560 560 740 470" stroke="#dcc493" stroke-width="66" fill="none" stroke-linecap="round" stroke-dasharray="2 34" opacity="0.6"/>
<circle cx="900" cy="450" r="200" fill="url(#plaza)"${C}/>
${flowers(7, 26, 640, 1180, 600, 780)}${flowers(3, 14, 40, 560, 470, 560)}
`,
    defs,
  );
}

/** 小明的房间：上面是墙（窗、书架），下面是一整片木地板；dusk = 天快黑了，台灯亮起来 */
function room(dusk: boolean) {
  const wall = dusk ? '#e7c59c' : '#f0d3ad';
  const skyA = dusk ? '#f0956a' : '#ffe2a8';
  const skyB = dusk ? '#6f5c9c' : '#ffbf86';
  const defs = `
<linearGradient id="win" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${skyA}"/><stop offset="1" stop-color="${skyB}"/></linearGradient>
<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${dusk ? '#bd8452' : '#cf9560'}"/><stop offset="1" stop-color="${dusk ? '#c98d58' : '#d9a066'}"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#ffe0a0" stop-opacity="${dusk ? 0.55 : 0}"/><stop offset="1" stop-color="#ffe0a0" stop-opacity="0"/></radialGradient>
<radialGradient id="rug"><stop offset="0" stop-color="#e9a07c"/><stop offset="0.55" stop-color="#fbe7c6"/><stop offset="0.75" stop-color="#9fbf86"/><stop offset="1" stop-color="#e9a07c"/></radialGradient>`;
  const seams = Array.from({ length: 6 }, (_, i) => {
    const y = 300 + i * 92;
    const cut = 140 + ((i * 397) % 900);
    return `<path d="M0 ${y} H1200" stroke="#9a6438" stroke-width="3" opacity="0.35"/><path d="M${cut} ${y} v92" stroke="#9a6438" stroke-width="3" opacity="0.3"/><path d="M0 ${y + 40} C300 ${y + 32} 600 ${y + 50} 1200 ${y + 38}" stroke="#a86c3d" stroke-width="2" fill="none" opacity="0.18"/>`;
  }).join('');
  const books = [
    ['#e0553f', 36, 64],
    ['#4a90d9', 30, 54],
    ['#f5c542', 40, 70],
    ['#5bb36a', 28, 58],
    ['#8e6cc9', 34, 66],
  ]
    .reduce<{ x: number; out: string }>(
      (a, [c, w, h]) => ({ x: a.x + (w as number) + 6, out: a.out + `<rect x="${a.x}" y="${150 - (h as number)}" width="${w}" height="${h}" rx="5" fill="${c}"${C}/>` }),
      { x: 790, out: '' },
    ).out;
  return svg(
    `
<rect width="1200" height="270" fill="${wall}"/>
<rect y="248" width="1200" height="26" fill="#9a6438"/>
<!-- 窗 -->
<rect x="110" y="34" width="320" height="190" rx="18" fill="url(#win)" stroke="#9a6438" stroke-width="12"${C}/>
${dusk ? '<circle cx="330" cy="190" r="34" fill="#ffd27a" opacity="0.85"/>' : '<circle cx="330" cy="120" r="34" fill="#fff3c4"/>'}
<path d="M110 196 C180 168 260 182 320 172 C370 164 410 176 430 170 V224 H110Z" fill="${dusk ? '#55638a' : '#9fc58a'}"/>
<path d="M270 34 V224 M110 128 H430" stroke="#9a6438" stroke-width="8"/>
<rect x="96" y="224" width="348" height="16" rx="6" fill="#b07a45"${C}/>
<!-- 书架 -->
${books}
<rect x="770" y="150" width="340" height="16" rx="6" fill="#9a6438"${C}/>
<rect x="1050" y="104" width="34" height="46" rx="10" fill="#7fae5c"${C}/>
<!-- 地板 -->
<rect y="274" width="1200" height="526" fill="url(#floor)"/>
${seams}
<ellipse cx="900" cy="470" rx="250" ry="170" fill="url(#rug)" opacity="0.9"${C}/>
<ellipse cx="1000" cy="420" rx="520" ry="380" fill="url(#glow)"/>
`,
    defs,
  );
}

/** 大草地：远山、树、一条小河弯过右页，野花（野餐、小动物、果园、数一数都能用） */
function meadow() {
  const defs = `
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe0f2"/><stop offset="1" stop-color="#fdf0d8"/></linearGradient>
<radialGradient id="sun"><stop offset="0" stop-color="#fff8d8"/><stop offset="0.35" stop-color="#ffe08a"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></radialGradient>
<linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3d48a"/><stop offset="1" stop-color="#c8e09c"/></linearGradient>
<linearGradient id="river" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9fd0e8"/><stop offset="1" stop-color="#bfe0f2"/></linearGradient>`;
  const tree = (x: number, y: number, s: number) =>
    `<g transform="translate(${x} ${y}) scale(${s})"${C}><rect x="-9" y="-10" width="18" height="60" rx="8" fill="#9a6438"/><circle cx="0" cy="-40" r="46" fill="#7fae5c"/><circle cx="-30" cy="-18" r="30" fill="#8fbd68"/><circle cx="30" cy="-20" r="32" fill="#76a653"/></g>`;
  return svg(
    `
<rect width="1200" height="420" fill="url(#sky)"/>
<circle cx="1040" cy="90" r="120" fill="url(#sun)"/>
${cloud(300, 90, 1.1)}${cloud(720, 70, 0.8, 0.85)}
<path d="M0 300 C150 220 300 240 420 290 C560 220 720 230 860 286 C980 240 1100 250 1200 280 V420 H0Z" fill="#c4dea6"${C}/>
<path d="M0 340 C250 310 520 330 700 346 C900 322 1060 330 1200 336 V460 H0Z" fill="#a9cf86"${C}/>
<rect y="360" width="1200" height="440" fill="url(#grass)"/>
${tree(110, 330, 1)}${tree(250, 300, 0.7)}${tree(1130, 320, 0.85)}
<path d="M760 360 C700 430 860 480 820 560 C790 620 900 700 880 800 H1000 C1010 700 920 640 950 560 C990 470 840 430 880 360 Z" fill="url(#river)" opacity="0.9"${C}/>
<path d="M800 420 c20 6 40 6 60 0 M840 520 c20 6 40 6 60 0 M880 640 c20 6 40 6 60 0" stroke="#fffaf0" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.7"/>
${flowers(11, 22, 40, 560, 420, 600)}${flowers(5, 18, 960, 1180, 420, 640)}${flowers(9, 10, 620, 760, 600, 760)}
`,
    defs,
  );
}

/** 教室：黑板、窗户、木地板和两排小课桌（课桌放在远处，近处空着摆纸片） */
function classroom() {
  const defs = `
<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cf9560"/><stop offset="1" stop-color="#d9a066"/></linearGradient>
<linearGradient id="win" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#fdf0d8"/><stop offset="1" stop-color="#bfe0f2"/></linearGradient>`;
  const seams = Array.from({ length: 6 }, (_, i) => `<path d="M0 ${300 + i * 92} H1200" stroke="#9a6438" stroke-width="3" opacity="0.3"/>`).join('');
  const desk = (x: number, y: number) =>
    `<g transform="translate(${x} ${y})"${C}><rect x="-56" y="-30" width="112" height="22" rx="8" fill="#c98a55"/><rect x="-48" y="-10" width="10" height="34" rx="4" fill="#9a6438"/><rect x="38" y="-10" width="10" height="34" rx="4" fill="#9a6438"/></g>`;
  return svg(
    `
<rect width="1200" height="270" fill="#f0d3ad"/>
<rect y="248" width="1200" height="26" fill="#9a6438"/>
<!-- 黑板（在右页，左页是窗户） -->
<rect x="700" y="40" width="400" height="170" rx="14" fill="#4f7a5a" stroke="#9a6438" stroke-width="12"${C}/>
<path d="M740 90 h120 M740 130 h80" stroke="#fffaf0" stroke-width="5" stroke-linecap="round" opacity="0.55"/>
<rect x="760" y="214" width="280" height="10" rx="4" fill="#b07a45"${C}/>
<rect x="120" y="44" width="150" height="170" rx="16" fill="url(#win)" stroke="#9a6438" stroke-width="10"${C}/>
<rect x="320" y="44" width="150" height="170" rx="16" fill="url(#win)" stroke="#9a6438" stroke-width="10"${C}/>
<path d="M195 44 V214 M395 44 V214" stroke="#9a6438" stroke-width="6"/>
<rect y="274" width="1200" height="526" fill="url(#floor)"/>
${seams}
${desk(140, 320)}${desk(300, 320)}${desk(460, 320)}
`,
    defs,
  );
}

const SCENES: Record<string, () => string> = {
  校园早晨: schoolyard,
  教室: classroom,
  草地: meadow,
  小明的房间: () => room(false),
  小明的房间傍晚: () => room(true),
};

const cache: Record<string, string> = {};
/** art:场景名 → data: 地址（不认识的返回 null）；paper：剪纸效果（只在转位图时用） */
export function artUrl(name: string, paper = false): string | null {
  if (!(name in SCENES)) return null;
  const key = paper ? `${name}|paper` : name;
  if (!cache[key]) {
    let s = SCENES[name]();
    s = paper ? s.replace('<defs>', `<defs>${PAPER_DEFS}`).replace(/<\/svg>$/, '<rect width="1200" height="800" filter="url(#fibre)"/></svg>') : s.split(C).join('');
    cache[key] = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  }
  return cache[key];
}
