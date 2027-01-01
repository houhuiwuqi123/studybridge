// 探索舱第一次打开要取的 JS 的 gz 总和（架构师 ARCH 7 硬关 2）：计划里记的 T:cab-s0 / T:cab-s1 两份 JS 集合，S1 − S0 每个文件从 dist 读出来按 gzip level 9 算
// 用法：node web/test/cabin-gz.mjs shots-out/report.json web/dist > shots-out/cabin-gz.json
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [rep, dist] = process.argv.slice(2);
const out = [];
for (const s of JSON.parse(fs.readFileSync(rep, 'utf8'))) {
  const get = (t) => {
    const l = (s.logs || []).find((x) => x.includes(`T:${t} `));
    return l ? JSON.parse(l.slice(l.indexOf('{'))) : null;
  };
  const s0 = get('cab-s0');
  const s1 = get('cab-s1');
  if (!s0 || !s1) continue;
  const rel = (u) => new URL(u).pathname.replace(/^\//, '');
  const files = s1.js
    .filter((u) => !s0.js.includes(u))
    .map((u) => {
      const b = fs.readFileSync(path.join(dist, rel(u)));
      return { file: rel(u), raw: b.length, gz9: zlib.gzipSync(b, { level: 9 }).length };
    });
  const sum = files.reduce((a, f) => a + f.gz9, 0);
  out.push({ shot: s.name, files, sumBytes: sum, sumKiB: +(sum / 1024).toFixed(1), sumKB: +(sum / 1000).toFixed(1) });
}
console.log(JSON.stringify(out, null, 2));
