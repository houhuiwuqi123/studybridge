# 技术架构规范（架构师维护）

作者：技术架构师（`.claude/agents/architect.md`）。2026-12-23 建骨架（候选 2 改动范围检查时）；同日基线评审（`art-work/review/arch-baseline-1223.md`）填了能量到的数，还没量到的写明“没量到”和交给谁量。

## 1. 技术栈和选型理由

| 部分 | 用的 | 为什么 / 不用别的原因 |
|---|---|---|
| 后端 | Go 1.25 + GoFrame v2 + MySQL + gorilla/websocket + golang-jwt | 单个二进制、内存小；服务器上自己编译，编译峰值要压在约 1 GB 内 |
| 大模型 | net/http 直接调用（Claude、DeepSeek、OpenAI 兼容） | 12-02 去掉 anthropic-sdk-go：它让编译峰值到 2.4 GB，2 核 4G 编不动 |
| 语音 | voice/（Go + cgo + sherpa-onnx，常驻约 1.2 GB）；故事课声音 CosyVoice 3 在本机提前合成、随导出 JSON 上线 | 线上不做即时高质量合成，省 CPU |
| 孩子端 | Vue 3 + Vite 8（rolldown）+ Pinia + three.js | 书屋 three 0.170；立体书 `three-stage`（three 0.187 别名）两份并存，见风险 R1 |
| 家长端 | Vue 3 + Vite + naive-ui | — |
| 部署 | 服务器 `git pull` → `sudo ./deploy.sh install`：按源码指纹判断要不要编，编译放进 cgroup 硬上限 | 见第 3 节 |
| 英文回听检查（只在本机） | faster-whisper + Whisper small（多语言，int8，CPU），独立 venv 在 `.run/asr/` | 见第 9 节；不进生产、服务器不装 |

## 2. 依赖准入（加依赖 / 新服务 / 新表之前，先交架构师）

要写清：
1. **体积**：前端看构建后 gzip 增量、进不进首屏 chunk；后端看 `go list -deps ./... | wc -l` 增量。
2. **编译内存**：后端单包峰值、链接峰值；前端 vite 构建峰值。超过 `deploy.sh` 里 `mem_need` 的数（backend 900 / backend-cold 1000 / web 1100 / voice 1000 MB）就要先改 `mem_need` 并说明实测。
3. **维护状态**：最近一年有没有发版、许可证（只用免费可商用）。
4. **有没有更轻的替代**：标准库、已有依赖、几十行自己写。

默认答案是“不加”。已有的不重复引（例如不再引第三份 three）。

## 3. 后端稳定规则（2 核 4G：MySQL + 后端 + 语音约 1.2 GB）

- **外部调用必须有超时**：大模型默认 170 秒（`llm.go`），图片 170 秒；新加的外部调用照这个写，重试有上限（≤ 2 次）。
- **后台任务**：一本书同一种一键任务只开一个（`story_batch`）；新 goroutine 要有退出条件和并发上限，写清最多几个。
- **内存**：单个请求读进内存的东西要有上限（导入声音一句 ≤ 2 MB 已有）。JSON 请求体：普通接口 ≤ 4 MB，只有故事课 / 课本导入放大（基线第 5 条，40bfcbb 已做：`middleware/bodylimit.go` 挂在 /admin 组最外层，白名单按路径精确匹配——**改这两个导入接口的路径时白名单跟着改**，否则大导入回 413）；multipart 上传超过 1 MB 由 GoFrame 写临时文件，不进内存。故事课导入按代码约占“文件大小 × 2～2.5”（原文 + 解析后的结构），靠 `SetParam("book_id")` 避开了 GoFrame 再把整个 body 解析成 map——**改导入接口时别用 `r.Get` 取 body 里的参数**。
- **服务内存上限**：语音 `MemoryMax=2500M`；后端 `GOMEMLIMIT=900MiB` + `MemoryMax=1500M`（基线第 4 条，40bfcbb 已做，`deploy.sh` write_unit）：后端超了只重启自己，不让内核去杀 MySQL。部署后用 `systemctl show <服务名> -p MemoryMax -p Environment` 看一次生效没有（老 systemd / cgroup v1 上 MemoryMax 可能不生效，GOMEMLIMIT 照样管用）。
- **数据库**：新查询走索引；列表接口有 limit；不在循环里一条条查（N+1）——基线没逐个过，下一轮看书屋 / 故事课 / 助手相关接口。连接池：`maxOpen 20`、`maxIdle 5`、`maxLifetime 10m`（示例现在是 100 / 10 / 30s，基线第 6 条）。
- **日志**：不在每个请求里打大对象；文件日志要有过期清理（现在没有，基线第 7 条）；systemd 下 stdout 已进 journald，文件和 stdout 不必两份都开。
- **systemd**：后端 `GOMAXPROCS=2`，语音 `MemoryMax=2500M`、`Nice=10`。不要加回 MemoryHigh / ionice -c3 / CPUWeight=1（会让编译“卡住不动”）。
- **Nginx**：JS / CSS / JSON 要 gzip（示例里没写，线上待查，基线第 2 条）；带 hash 的 `/assets/` 和 `/kid/assets/` 长缓存 immutable（`/kid/assets/` 示例里漏了，基线第 3 条）；`index.html`、`version.json` no-cache。

## 4. 前端性能预算（12-23 基线校准）

| 项 | 预算 | 现在 |
|---|---|---|
| 首屏（书屋）JS gzip 合计 | ≤ 350 KB（含 three） | 约 285（推算：index 68 + Room 205 + 小块约 11；用 632c371 构建数 + 12-07 产物拆分，chunk 组成待构建确认） |
| 其中：入口 index | ≤ 80 KB | 68 |
| 其中：书屋的 three 0.170 | ≤ 150 KB | 约 136（打在 Room 块里，基线第 1 条要拆出来） |
| 其中：书屋自己的代码 | ≤ 110 KB | 约 70 |
| 每次部署后孩子要重下的 JS（不含 three） | ≤ 150 KB | 约 205（three 没拆；拆后约 70） |
| 首次进书屋总下载（JS + CSS + 插画） | ≤ 1.3 MB | 约 1.06 MB（图占七成多） |
| 进 3D 故事课多下的（three-stage + 舞台） | ≤ 220 KB gzip | 195（632c371 的 types 块） |
| 书屋插画图（进屋时一起下） | 合计 ≤ 1 MB webp；单张 ≤ 120 KB；边长 ≤ 1024 | 17 张家具 + 墙地板约 754 KB（12-23 量） |
| 书屋纹理显存（解码后含 mipmap） | 合计 ≤ 64 MB | 家具 + 墙地板约 34 MB（12-23 按尺寸算）；插画助手 7 姿势再加约 27 MB（开关后面） |
| 单段声音 | ≤ 60 KB mp3；按需加载，不预载 | 助手台词 428 段共约 5 MB，按需 |
| 3D 每帧 | iPad 上 ≥ 50 fps；每帧不 new 大对象、不 traverse 全场景做重活；JS 每帧 ≤ 4 ms；draw call（含阴影那遍）初定 ≤ 300 | 没量到：本机不跑浏览器，交测试员在 Actions 记 `renderer.info` 和 120 帧帧时间（脚本见基线报告“没量到的”第 2 条）。读代码看到：书屋每帧全量渲染、阴影图 2048 每帧重画、没有按设备分档（舞台有）——基线第 9 条，先量再定；怎么量、多少算卡见 5.1（12-25）。**12-25 第 1 轮量到**（5.2）：一帧 JS p50 ≤ 0.3、p95 ≤ 3.4 ms，合格；render CPU R1-3d 2.9、R3-3d 5.6 ms；draw call 含阴影 R1-3d 460、R3-3d 926（高）→ 院子合批 + 阴影按需；不按设备降档（R3 / 舞台 = 0.41） |
| 阴影 | 阴影图不每帧重画（有东西动时才画，平时隔几帧）；iPad 上 ≤ 2048 | 书屋 2048 每帧画（12-25 定：改按需，5.2 (2) 第 2 件）；舞台第 0 档 4096（下一轮看） |
| 像素比 | ≤ 2（已是） | — |
| DOM 动画 | 只动 transform / opacity；有“减少动态”分支 | 12-23 第 9 条新加的都合规 |
| 每帧 DOM 读写 | 先读后写；`getBoundingClientRect` / `getComputedStyle` / `measureText` 不在每帧里反复调，能缓存就缓存（resize、换字时算一次） | 见待办 D1 |
| 测试钩子 | `window.__room / __lesson / __helper` 只在 `import.meta.env.DEV` 下挂 | 12-23 查过三处都有 |
| 分块（12-24 候选 3 40bfcbb 实测，gzip） | 入口不静态引 three；three 两份各成一块 | 入口 index 16 KB（three-room 只在书屋懒加载的预载表里）；Room 79 KB；three-room 133 KB；three-stage 185 KB（只在打开 3D 课时取） |
| 分块（12-25 候选 4 b9d245d，同一台机器同一次把 40bfcbb 也编了一遍对比，gzip -9） | 同上 | index 16.3 KB（不变）；Room 79.3 → 81.7 KB（+2.4，院子合批 / 阴影按需 / 萤火虫淡掉 / 预编）；three-room 132.7 → 133.6 KB（+0.9，BufferGeometryUtils）；StageView 16.5 → 20.6 KB（+4.2，收进镜头 / 名字牌 / 回正）；three-stage 184.3 KB（不变）。web 全部 JS gz 1729.9 → 1737.5 KB（+7.6）；frontadmin 只改一个颜色值，原始字节一样 |

## 5. 怎么量

- 后端能不能编：本机 `go build -o NUL ./...`（低优先级，Windows 用 `cmd //c "start /low /wait /b x.cmd"`，命令写进 .cmd 文件，输出写进文件）。依赖数：`go list -deps ./... | wc -l`。go.mod / go.sum 没变 = 依赖没变。
- 前端包大小：请主 Claude 低优先级跑一次 `vite build`（web、frontadmin 各一次），看 `dist/assets` 各 chunk 和 gzip。本机不留后台进程、不开浏览器。
- 首屏有哪些块：构建后 `head -c 4000 dist/assets/Room-*.js | grep -o 'from"./[^"]*"' | sort -u`（书屋静态引了谁）；哪个块里是哪版 three：含 `__THREE__` 的块里 grep `"170"` / `"187"`；大小用 `gzip -9 -c 文件 | wc -c`。完整命令见 `art-work/review/arch-baseline-1223.md`“没量到的”第 1 条。
- 3D 每帧：开发服务器上 `window.__room.renderer.info`（draw call、三角形、纹理数）+ 120 帧 rAF 帧时间，测试员在 Actions 记（脚本同上第 2 条）。
- 图片尺寸 / 显存：读 webp 头（脚本），显存 ≈ 宽 × 高 × 4 × 4/3。
- 帧率、加载时间：测试员在 GitHub Actions 截图时记日志（软件渲染，只比相对值）；绝对值以用户 iPad 为准。
- 注意：Actions 截图走的是**开发服务器**，不做生产构建，**“截图过了”不代表 `vite build` 过了**。

### 5.1 书屋每帧计量（基线第 9 条，2026-12-25 定；代码 1285308 读的）

目的：定三件事——书屋要不要按设备降档（降什么）、sortPlush 闲时跳过（基线 5 / 可以等 c）做不做、哪些省算进下一批；顺带做可以等 d（数一数候选 2 / 候选 3 对比）。

**云端的数怎么用（先看这条）**
- Actions 是 SwiftShader 软件渲染，书屋一帧约 2.2 s，真实 rAF 帧率和帧时间**全是画图在拖，不能用**。所以一律**在页面里自己按 dt = 1/60 连跑 N 帧**（和 `__fs` 同一个思路），分两种跑法：
  - **JS 跑**（`draw: false`）：每帧照常做完所有 JS，只是不调 `renderer.render` / `post.render`，GPU 进程闲着，量到的是纯 JS 毫秒。云端一个 vCPU 和 iPad 单核算同一量级（猜测，没对过），**JS 的毫秒按 iPad 预算直接比**。
  - **画图跑**（`draw: true, sync: true`）：每帧画完再 `gl.readPixels(0, 0, 1, 1)` 读一个像素，逼 GPU 进程画完再回来，记 `gpuSync`（画 + 等）。SwiftShader 在 CPU 上画，耗时大致跟“像素数 × 叠画层数 × 着色器 + 阴影那遍”成正比，**只当相对数用**：同一次 Actions、同一页面、同一尺寸下 A 比 B。绝对帧率以 iPad 为准。
- `performance.now()` 在没开跨源隔离的 Chrome 里精度约 0.1 ms，带抖动。**小于 0.1 ms 的分项只看“N 帧总和 / N”**，不看单帧；p50 / p95 只对均值 ≥ 0.2 ms 的项有意义。
- 同一次 Actions 里前后跑的机器也会漂：**对比两个东西要交替跑（A B A B），各取两次平均；同一个东西两次差 > 10% 就记“噪声大，没结论”，重跑**，不硬下结论。
- 舞台降档次数在云端**永远是 0**：`engine.measure` 丢掉 dt > 0.25 s 的样本，云端每帧 2 s，一个样本都进不去。所以云端只记“结束时 tier 还是 0”，舞台会不会在 iPad 上更早降档，用 `gpuSync` 的比值推（见下面判据）。

**场景和每个场景跑什么**（时间、`sb-helper-art` 照现有 room-day / room-night / firefly-3d / firefly-art 的写法）

| 编号 | 场景 | 3D / 插画 | 状态 | JS 跑 | 画图跑 |
|---|---|---|---|---|---|
| R1 | 屋里白天（12-21 12:00，进屋 open = 1） | 各一 | 站定（不说话、镜头不动）；走路（route 设到 3 单位外）；说话（`__helper.say` 出气泡） | 站定 600 帧、走路 180 帧、说话 120 帧 | 站定 20 帧 |
| R2 | 屋里夜里（12-21 21:30） | 各一 | 同 R1 | 同 R1 | 站定 20 帧 |
| R3 | 夏夜院子（07-10 21:30，有萤火虫） | 各一 | 同 R1（站定 / 走路两种都在院子里） | 同 R1 | 站定 20 帧 |
| R3v | R3 的 3D 站定，降档候选摆一遍 | 3D | 原样 / 阴影冻住 / 阴影 1024 / 像素比 1.5 / 像素比 1 | — | 每样 10 帧，交替跑两遍 |
| S | 数一数 `#/sample?count=1&stage=1&n=20`，数到第 10 朵、提醒光圈和小手都在 | 舞台 | 等点（光圈在，busy）；点第 11 朵后跳的那一下 | 等点 300 帧、跳 60 帧 | 等点 20 帧 |
| S 对照 | 同 S，**候选 2（632c371）/ 候选 3（40bfcbb）/ main 三份同一次 Actions 里交替跑** | 舞台 | 同 S | 同 S | 同 S |

- 每个场景：先等加载完、再按真实 rAF 让它画 2 帧（第一次出现的着色器 / 纹理在这里编译上传，不算进去），然后**停掉真实循环**、`prof.reset()`、连跑、恢复循环。
- 说话那段：`modelTop` / `modelSides` 有 150 ms 的缓存（按真实时间），连跑时几乎全命中，量不到真实开销。所以另外单量“不命中”：把 `pet.topMemo`、`pet.sidesMemo` 设成 null 后调 `petFace()`，重复 50 次取平均 = 一次不命中的价钱；iPad 上大约每 9 帧不命中一次，**摊到每帧 = 不命中价钱 / 9**。
- 每帧另外记（画图跑）：`renderer.info.render.calls`、`triangles`（先 `info.autoReset = false`、每帧开头 `info.reset()`，阴影那遍和后期都算进去）、`info.programs.length`、`info.memory.textures / geometries`。
- 进出场景的一次性卡顿：在跑之外，用 `PerformanceObserver('longtask')` 记“开门进屋”“出院子”“进数一数那页”三个切换，记 longtask 的个数和最长的一个，并记切换前后 `info.programs.length` 差几个（新编了几个着色器）。云端每帧都是长任务，**只比候选之间的相对值和 programs 差**。

**要的数（每个场景、每种状态一行）**：一帧 JS（所有分项加起来，不含 render）的 p50 / p95 / 最大；分项每帧均值（N 帧总和 / N）和最大；`render`（只是调 `renderer.render` 的 CPU 时间）p50；`gpuSync` p50；draw call / 三角形 / programs / 纹理数；JS 跑里 > 16 ms 的帧数和它们落在哪一项；结束时舞台 tier。

**多少算卡（阈值）**

| 量 | 合格 | 要省（进下一批） | 高（挡候选） |
|---|---|---|---|
| 一帧 JS（JS 跑，云端毫秒按 iPad 算） | p50 ≤ 2 ms 且 p95 ≤ 4 ms | p95 > 4 ms | p95 > 8 ms，或有帧 > 16 ms（除 petSettle 那帧） |
| 单个分项 | 均值 < 0.3 ms，或 < 一帧 JS 的 25% | 均值 ≥ 0.3 ms **且** ≥ 一帧 JS 的 25% | 均值 ≥ 2 ms |
| petSettle（每秒最多一次） | 一次 ≤ 8 ms | 8～16 ms：拆到几帧做 / 缓存家具框 | > 16 ms（iPad 上掉一帧） |
| modelTop + modelSides 不命中 | 一次 ≤ 2 ms（摊到每帧 ≤ 0.25） | 2～5 ms | > 5 ms |
| placeMarks（S 等点） | 均值 ≤ 1 ms | > 1 ms：做可以等 (1)（没动就跳过） | > 3 ms |
| draw call（含阴影那遍和后期） | ≤ 300 | 300～500 | > 500 |
| programs | 跑的过程中不变 | — | 连跑时变了 = 运行中编译着色器（iPad 上卡 0.1 s 以上，见学到的 12-23） |
| 候选 3 比候选 2（S 对照，两次平均） | gpuSync 比值 ≤ 1.05；一帧 JS 多 < 20% 或 < 0.3 ms；draw call 不多 | gpuSync 1.05～1.15，记一笔不挡 | gpuSync > 1.15（且大于两倍噪声），或 draw call 多 > 10%，或连跑中出现新 program |

**三件事的判据**（数回来后架构师按这个定，写进评审报告）
1. **阴影按需画**（基线 9a，不改画面，不算降档）：R3v 里“阴影冻住”比“原样”的 `gpuSync` 省 ≥ 20% → 做，进下一批：`shadowMap.autoUpdate = false`，助手在走 / 被拖、开门、wobble / roll、摆家具、换天色时每帧 `needsUpdate = true`，助手站着只有待机动作时每 3 帧一次，其余不画。省 < 20% → 不做，记数。
2. **按设备降档**（基线 9b）：拿同一次 Actions 里 S（main，舞台第 0 档）的 `gpuSync` 作尺子——舞台是孩子端最重的画面，自己有三档。书屋 R3 3D 站定（做了第 1 件就用“阴影冻住”那个数）：
   - ≤ 舞台的 0.8 倍 → **不做降档**，记数结案；
   - 舞台的 0.8～1.2 倍 → 只备好“像素比 1.5”这一档，不自动降；请用户在 iPad 上夏夜院子看一眼走路顺不顺（不花钱，看一眼），卡了再打开；
   - > 舞台的 1.2 倍 → **做降档**：照抄舞台的写法（连续画的帧里每 60 帧算一次平均，平均慢于每秒 34 帧降一档，3 秒内不连降，丢掉 > 0.25 s 的样本，一次进屋内不回升）；档位按 R3v 的省法从大到小排，候选是 第 1 档像素比 1.5、第 2 档像素比 1 + 阴影 1024（抗锯齿是建 renderer 时定的，运行中改不了，不进档位）。降档后的样子请设计总监看截图（用 DEV 开关强制到第 1 / 2 档截）。
   - 空闲 30 帧（基线 9c）这次不做：书屋一直有钟、名字牌、粒子在动，降帧会被看出来，要做先过设计总监。
3. **sortPlush 闲时跳过**（基线 5 / 可以等 c）：R1～R3 的 3D 站定里 sortPlush 均值 ≥ 0.2 ms，或 ≥ 一帧 JS 的 10% → 做（按基线 5 的签名：助手位置 / 朝向 + 相机 position / quaternion / zoom + 家具版本，没变就沿用上一帧）；都低于这个 → 不做，结案。站定是书屋里最常见的状态，所以这条门槛比“要省”那一栏低。
- 其他分项落进“要省”一栏的，按“均值 × 出现的场景多不多”排进下一批；落进“高”的挡候选 4。

**开发要加的钩子（全部只在 DEV 下，生产包不带）**
1. 新文件 `web/src/utils/frameProf.ts`：`export const prof`，字段 `on`；`lap(name, since): number`（把 now − since 加进 name 这一项、返回 now）；`count(name)`；`val(name, v)`（draw call 这类每帧一个数）；`endFrame()`（这一帧各项落进预先分配的 Float64Array，最多 2048 帧 × 24 项，量的时候不 new 东西）；`reset()`；`dump()` 返回每项 `{n, sum, mean, p50, p95, max}`、每帧 JS 合计的 p50 / p95 / max、count 和 val。DEV 下挂 `window.__prof`。调用处一律写成 `const D = import.meta.env.DEV && prof.on;` 开头、`if (D) m = prof.lap('x', m);`，生产构建里整段折掉；构建后 `grep -c frameProf dist/assets/*.js` 应为 0。
2. `RoomScene.ts`：把 `loop` 拆成“取时间 + 排下一帧”和 `private frame(t, dt, draw = true)`（行为不变，生产也是这样调）；frame 里按顺序打点：`camNodes`（placeCamera + nodes 那一圈）、`pet`（pet.update）、`move`（wobble / roll / setPet）、`petShield`（含 setShield，只有萤火虫时）、`amb`（amb.update）、`sortPlush` 或 `sortPet`（按 `pet.artParts` 分名字）、`checkSettle`、`render`、`onFrame`（Room.vue 的 follow / placeBubble，含 petFace）；`petSettle` 里另记一项 `petSettle` 和 `count('settle')`；`petFace` 里给 modelTop、modelSides 各打一个点；`PetActor.modelTop / modelSides` 命中缓存 `count('top.hit')`、不命中 `count('top.miss')`。render 后 `val('calls')`、`val('tris')`、`val('programs')`。
3. 新文件 `web/src/room/devRun.ts`，Room.vue 的 DEV 块里 `import('../room/devRun').then((m) => m.attach(scene))`，挂 `window.__roomRun(n, o)`：`o = { dt = 1/60, draw, sync, walkTo?, pr?, shadow?: 'live' | 'frozen' | 1024 }`；停掉真实 rAF → 设好开关 → `prof.reset(); prof.on = true` → t 从当前时钟起每帧加 dt 调 `frame(t, dt, draw)`，`sync` 时画完 `gl.readPixels` 一个像素并 `lap('gpuSync')` → 关 prof、**开关全部还原**、重启 rAF → 返回 `prof.dump()` 加上 `renderer.info.memory`。`pr` 用 `setPixelRatio + setSize`，`shadow: 'frozen'` 用 `shadowMap.autoUpdate = false`（先 `needsUpdate` 一次），`1024` 时 mapSize 改了要 dispose 旧阴影图；**不用关 `shadowMap.enabled`**（会让所有材质重编）。另挂 `__roomTier(n)` 给降档截图用（做降档以后才加）。
4. `book/stage/engine.ts`（只 main 有，旧候选靠第 5 条）：`render()` 里 `post` 和 `frameHooks` 各打一个点（`post`、`hooks`，hooks 基本就是 placeMarks）；`setTier` 里 DEV 下往 `tierLog` 推 `{time, from, to, avg}`。
5. 候选 2 / 3 的舞台没有上面的钩子，**测试员在步骤里从外面包**（三份代码里 `engine.step` / `post.render` / `frameHooks` / `loop` / `tier` 名字都一样，12-25 查过）：`e = __eng()`；`e.renderer.setAnimationLoop(null)`；每帧 `e.step(1/60)`、`draw` 时 `e.post.render(e.time)`、`e.frameHooks.forEach(f => f())`、`sync` 时读一个像素，各段 performance.now 相减；完了 `e.last = performance.now(); e.renderer.setAnimationLoop(e.loop)`。
6. 截图工具：`shots.mjs` 每张图认自己的 `base`（`new URL(s.path, s.base || base)`）；`shots.yml` 加对照用的两份旧代码：`git worktree add` 632c371 和 40bfcbb（checkout 要 `fetch-depth: 0` 或单独 fetch 这两个提交），`web/package-lock.json` 三份一样（12-25 查过 632c371..HEAD 没变），`node_modules` 直接软链过去不再装，各起一个开发服务器（5191 / 5192）。计量这些图估 15～20 分钟，整套截图仍在 60 分钟上限内；超了就把画图跑的帧数减半。

### 5.2 第 1 轮结论（2026-12-25，计量 8bad820，截图 `art-work/review/shots/1225-0304-8bad820/`；读代码 cb3c8a4 + 工作区）

依据：测试员报告 `art-work/review/test-metering-1225.md` 和 `report.json` 里 R3v 的原始数（render 分项是我从 report.json 里读的，报告正文没列）。

**总的看法**
- 书屋**一帧 JS 合格**：p50 ≤ 0.3、p95 ≤ 3.4 ms，没有一帧 > 16 ms；petSettle 最多 3.5 ms、不命中 0.35～0.62 ms、placeMarks 0.39～0.57 ms，全在合格栏。JS 这一侧这轮不用动。
- 每帧 CPU 的大头是 **render**（`renderer.render` 自己的 CPU 时间，就是 three 发画图命令）：R1-3d 2.9 ms、R3-3d 5.6 ms，是一帧 JS 的 10～20 倍，而且跟着 draw call 走（R1 含阴影 460 次 / R3 926 次 ≈ 每次 6 µs，云端 Chrome）。iPad Safari 每次 draw 的 CPU 开销只会更多（猜测：要过 WebKit → ANGLE → Metal）。**这轮要省的是 draw call**，不是 JS 分项。
- 判据 2：不降档，结案。判据 3：候选 3 / 候选 2 = 1.035，合格，可以等 d 结案。

**(1) sortPlush 闲时跳过、petShield**
- **sortPlush：不做，结案。** 按判据 3 的字面（占一帧 JS ≥ 10%）是“做”，但这条判据是我写错了：一帧 JS 只有 0.1～0.35 ms 时，占比没意义。绝对值 0.05～0.08 ms，不到 iPad 一帧（16.7 ms）的 0.5%。而“闲时跳过”要把家具版本、换装扮都算进签名（sortPlush 每帧顺带把新加的装扮网格放进透明那一轮），漏一个就是“助手被家具盖住”的错。省得太少，风险是真的。以后哪次量到 sortPlush 均值 ≥ 0.2 ms 再开。
- **petShield：可以等，排最后，不进这批。** 只有夏夜院子加 3D 助手时才跑；站着 0.17、走或说 0.30 ms（R3v 十样 0.21～0.26）。0.303 刚压在“要省”的线上，在 0.1 ms 精度的误差里；出现的场景少。真要做时这样改（不改画面）：
  - a. `RoomScene.toCanvas`：画布宽高在 `resize()` 里记成字段，不每次读 `clientWidth / clientHeight`（modelRect 一帧要投几百次）。
  - b. `RoomScene.petShield`：助手 `!pet.busy` 而且镜头没动时，3 帧调 1 次 `modelRect`，另外 2 帧用上次的框（萤火虫淡出是慢慢变的，晚 2 帧看不出来）；`busy`（走、被拖、跟着、飞）时每帧算，保住 12-25 修的“瞬移后包围盒偏 54 px”。
- 上传立牌挡萤火虫（工作区 `PetActor.uploadRect` + petShield 外接椭圆）：投 8 个角，开销可以不计，架构这边过；椭圆多大归设计总监。

**(2) draw call：要动，先动院子**

现在（含阴影那遍）：R3-3d 926（主画 509 + 阴影 417），高；R1-3d 460（218 + 242）；R3-art 主画 432；舞台 395 / 450。
原因（读代码）：R3 主画比 R1 多约 290 次，基本就是院子。`yard.ts buildYard` 里每根篱笆桩、每朵花、每个蘑菇、每块草地斑都是单独的网格，材质也各 new 一个（`kit.mat` 每次 new），约 300 个静态网格（按代码数：篱笆约 110、花 78、树约 40、蘑菇 30、草地斑最多 26、石板 7、灯笼 4）。除了地面全都投影，阴影那遍再画一次；阴影相机 ±15 把院子也罩在里面，所以在屋里（R1）阴影那 242 次里多半也有院子（猜测，第 2 轮量）。
四件 vals 和真实数的差：three 0.170 的 `render()` 是**先画阴影图、再 `info.reset()`**（`WebGLRenderer.js` 1218 / 1224 行），所以 autoReset 下 `info.render.calls` 不含阴影那遍。测试员猜的对，已核实。

按这个顺序做：
1. **[中] 院子静态合批（先做，不改画面）**。`web/src/room/yard.ts`：`buildYard` 末尾（设 `part = 'yard'` 那个 traverse 之前）调新函数 `mergeStatic(g)`：
   - 只并 `isMesh`、材质不是数组、不是 `userData.ground` 的（地面、草坪单独留着，它们只收影）；
   - 按“材质长什么样”分组：key = 材质类型 + color hex + roughness + metalness + emissive hex + emissiveIntensity + `map?.uuid` + flatShading + transparent + opacity + side + `!!geometry.index` + castShadow + receiveShadow；
   - 先 `g.updateMatrixWorld(true)`，每个网格 `geometry.clone().applyMatrix4(g.matrixWorld 的逆 × m.matrixWorld)`（蘑菇帽、雪堆有不等比缩放，applyMatrix4 会按法线矩阵改法线，不用另管）；只留 position / normal / uv；
   - 每组 `mergeGeometries(geos)`（`three/examples/jsm/utils/BufferGeometryUtils.js`，three 自带，**不算新依赖**，进 Room 块几 KB）→ 一个 Mesh，用组里第一个材质，`userData.part = 'yard'`；其余材质和原几何体 dispose，原网格从父级摘掉；
   - **按“有没有 index”分组，不要统一 toNonIndexed**（全转会让院子顶点约 ×3，显存多几 MB）；
   - `RoomScene.setLayout` 里给院子设 cast / receive 的那句 traverse 不动，合并后结果一样；
   - 点击：`hit()` 里院子只认 `part === 'yard'` 和 `ground`，合并后照样能“点院子出门”；`yardWalk` 用 YARD 边界不用网格。合批后点一下院子要对几万个三角形做射线测试，一次多 1～3 ms（猜测），只在点下去 / 鼠标悬停（50 ms 一次、只有鼠标）时，可以接受；**以后不要在每帧里对院子做射线**。
   - 预计（猜测）：院子约 300 个网格 → 20～25 个；R3-3d 主画约 509 → 230、阴影约 417 → 150，合计约 380；R3 render 5.6 → 约 2.5～3 ms；R1 阴影那遍也少一截。
2. **[中] 阴影按需画**（判据 1 改判，理由见 (5)）。`web/src/room/RoomScene.ts`：
   - 构造里 `this.renderer.shadowMap.autoUpdate = false`；加字段 `private shadowDirty = true`、`private shadowTick = 0` 和方法 `markShadow() { this.shadowDirty = true; }`；
   - `frame()` 里 `if (draw)` 里面、`renderer.render` 之前：
     `const live = this.shadowDirty || this.open !== this.openTarget || this.wobbles.length > 0 || !!this.roll || !!this.moving || !!this.pet?.busy;`
     `this.renderer.shadowMap.needsUpdate = live || ++this.shadowTick % 3 === 0; this.shadowDirty = false;`
     DEV 下 `if (D && this.renderer.shadowMap.needsUpdate) prof.count('shadow')`；
   - `markShadow()` 放在：`setLayout` 末尾、`rebuildHouse`、换院子、`applyLight`、`applyOpen` 里 `facadeShadow` 变的那一下、换助手形象 / 装扮 / 插画开关处。漏掉哪处最多晚 2 帧（33 ms），不会一直错；
   - 太阳的位置跟着固定的 `TARGET`（`applyLight`），不跟镜头走：转镜头、缩放不用重画阴影；
   - 不关 `shadowMap.enabled`，不改 mapSize（仍 2048）；
   - `devRun` 不用改：`'frozen'` 是自己设 autoUpdate 再还原成原值（现在原值是 false，正确）；`'live'` 那样就是新逻辑。
   - 预计：助手站着时阴影那遍画 1/3；合批之后每帧再少约 100 次 draw（猜测）。
3. **这轮不做**：屋里家具合批（每件是一组积木，要能点、能晃、能挪；R1 主画 218 先不动）；房子 / 门面（有开门动画）；舞台 395 / 450（有自己的三档；它比书屋重是填像素多，不是 draw call，放到看板第 6 条统一 three 时一起看）。
- **第 2 轮的目标**：R3-3d 单帧含阴影 ≤ 400；站 60 帧平均（含阴影，按节拍）≤ 300；R1-3d 平均 ≤ 300；R3-3d render p50 ≤ 3 ms。到不了再开家具合批。

**(3) 数一数“等点”时现编着色器：要预热**
- 原因（读代码确认）：`engine.focus()` 第一次出提醒光圈时 new 了一个 `MeshBasicMaterial({ transparent: true })`，舞台上别的东西都不用这种材质，所以那一帧当场编 1 个程序。iPad 上估一次 0.1～0.3 s 的顿（猜测），正好在“提醒孩子看这朵”那一刻，小手和跳着的花一起顿住。
- **做，[中]**。`web/src/book/stage/engine.ts`：在 `this.post = new PaperPost(...)` 之后加一个“暖身光圈”：
  `new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.8, colorWrite: false, depthWrite: false }))`，`frustumCulled = false`，`renderOrder = -1`，加进 scene；`render()` 里画完第 1 帧就从 scene 摘掉、dispose 它的材质（ringGeo 共用，不 dispose）。
  - 不用 `renderer.compile`：舞台经 PaperPost 画进自己的 RenderTarget，程序 key 里的色调映射、输出色彩空间跟着当前 RenderTarget 走，compile() 在默认画布下编出来的是另一份（12-23 记的“摆页预编在云端没编中”多半就是这个，猜测）。跟着真实的第一帧一起画最稳。
  - colorWrite、depthWrite、opacity 不进程序 key：和真光圈是同一个程序，又一个像素都不画。**transparent、side、fog、有没有 map 必须和 `focus()` 里的一样**，改一处另一处跟着改（两处各写一句注释）。
  - 顺带（DEV）：`engine.render()` 记 `renderer.info.programs.length`，画过 3 帧以后变多就 `console.warn('T:program+', 旧, 新)`；测试员全程查这句，换页那一刻以外出现就是运行中现编。
- 第 2 轮核：数一数等点画图跑 programs 不变（进页时就是 12），等点第 1 帧 post 和后面几帧同一量级。

**(4) 长任务**
- **进屋（开门）programs +12、最长 6.6 s：做，[中]**。原因（推断）：屋里家具、墙纸、地板的材质关着门时不画（插画家具 artShut 时 visible = false、屋里被门面挡住），开门动画中间第一次画，当场编 12 个。iPad 估 0.2～0.6 s 卡在开门动画里（猜测），孩子看得见。
  改法：`RoomScene` 加 `private warm()`，里面 `this.renderer.compileAsync(this.scene, this.camera)`（three 0.170 有）。书屋直接画到画布，key 对得上；compile 会遍历全场景、**连看不见的也编**，透明双面材质两面都编（`WebGLRenderer.js` prepareMaterial）。灯数不变（台灯 PointLight 白天 intensity 0 也算一盏），按当时的灯编的程序开门后能用（读代码）。
  调用时机：第一帧画完后 `setTimeout(() => this.warm(), 0)`，不拖首屏；之后 setLayout 新建了家具、换房子、换院子、换助手形象 / 装扮 / 插画开关后，防抖 300 ms 再调一次（编过的命中缓存，只是遍历一遍，约 1～2 ms，猜测）。用 compileAsync：有 KHR_parallel_shader_compile 的浏览器在后台编；没有的退回同步编，也只是挪到进页时，不会更差。
  第 2 轮核：开门 programs 差 0（≤ 1 可以接受）；开门最长长任务明显下降（云端相对值）；进页长任务会变长，记下数。
- **书屋 → 数一数页最长 14.8 s、舞台首次载入 1.3～4.2 s：不处理。** 是换页时一次性的（拆书屋、搭舞台、第一帧编 11～12 个程序），这时屏幕上没有动画在跑。第 2 轮只记不判。如果觉得换页太久，先看换页时有没有加载的样子（归设计总监），不在这里省。
- 出门：没有长任务，好。

**(5) 阴影冻住、像素比**
- **冻住是生效的**（间接证据）：两遍的 render p50，冻住 3.7 / 3.7 ms，其他四样 4.0～5.4；均值冻住 4.44 / 4.33，原样 6.15 / 5.91，少约 1.6 ms、约 27%，和“少发了阴影那遍约 417 次 draw”对得上。gpuSync 省 0%、阴影 1024 也只 0.99：SwiftShader 上阴影那遍画图几乎不占时间（它主要在填主画面的像素），**云端看不出阴影那遍在 GPU 上的价钱**。
- **判据 1 改判：做**（就是 (2) 第 2 件）。原判据只看 gpuSync，漏了 CPU 那一侧；render 省 ≥ 20% 也算数。
- 阴影 1024：不做（gpuSync 0.99，render 没少，影子还会变糊）。
- 像素比：pr 1.5 → 0.62、pr 1 → 0.33（云端 GPU 时间约等于“0.43 × 像素数 + 0.2 固定”，基本按像素数走）。判据 2：R3 3D / S main = 0.41 ≤ 0.8 → **不做降档，结案**。pr 1.5 留作备用：只有用户在 iPad 上看到夏夜院子走路卡，才照 5.1 判据 2 第 3 档的写法加。
- 舞台：tier 全 0，main / 候选 3 = 0.96，候选 3 / 候选 2 = 1.035，都合格。

**阈值改动（从这轮起）**
- 加一行：**render**（`renderer.render` 的 CPU 时间，云端 Chrome，站定 p50）≤ 3 ms 合格、3～6 ms 要省、> 6 ms 高。R3-3d 现在 5.6，要省。
- 单个分项的“占一帧 JS 多少”只在一帧 JS 均值 ≥ 1 ms 时用；不到 1 ms 只看绝对值（≥ 0.3 要省，≥ 0.2 算“闲时跳过”的门槛）。
- 判据 1（阴影按需）：gpuSync 或 render 任一省 ≥ 20% 就做。

**第 2 轮要补量的（交测试员，在已改好的 27 张计划上加）**
1. R1-3d、R2-3d、R3-3d、R3-art 站定 60 帧画图跑：每帧全量 calls（`info.autoReset = false`，每帧开头 `info.reset()`）的 sum / N 和 max、render p50。改之前（cb3c8a4）和改之后同一次 Actions 交替跑（worktree 办法同候选 2 / 3）。
2. 院子网格数：`scene.getObjectByName('yard')` 里 isMesh 的个数，改前改后。
3. 阴影节拍：R3-3d 站 600 帧 `count('shadow')` 约 200（加上 markShadow 的几次）；走路 180 帧应为 180。走路那张截一帧，看影子跟着脚、不落后。
4. 画面不变：room-out-day、room-day、room-night、firefly-3d 和上一轮比，只有会动的东西（钟、萤火虫、名字牌）有差；院子篱笆、花、蘑菇的颜色和影子一样。
5. 开门的 programs 差和最长长任务；进页最长长任务（加 warm 以后）。
6. 数一数等点 programs 不变、第 1 帧 post 正常；`T:program+` 全程不出现（换页那一刻除外）。
7. 原来计划里的：院子走路、R2-3d 说话、冻住时的全量 calls。

**请项目经理排**
- 这批（主线 ②，都是 [中]，不会崩、不拖垮服务器，不挡上线候选）：(3) 舞台暖身光圈（只动 engine.ts，最小）→ (4) 书屋 warm → (2) 第 1 件院子合批 → (2) 第 2 件阴影按需。可以一个提交，第 2 轮一起量。
- 可以等：petShield 的 a / b；`frame()` 里 camNodes 每帧对每件家具 `traverse` 找 spin（搭家具时把 spin / bob / clockHand 的子物体存进一个数组，每帧只走数组，也少些垃圾回收；R3 站定那一帧 12.1 ms 猜测是垃圾回收）。
- three 多份警告：同意并进看板第 6 条。点 3D 助手头：测试连续 5 轮通过，关不关看板第 3 条由项目经理定。

## 8. 新主线方案：助手活起来 + 星辰学院（第 0 块，2026-12-25；代码 adda42b + 工作区，读代码出的方案，没跑构建、没量）

（编号接在第 7 节后面。放在第 6 节之前，是为了第 7 节能一直往文件末尾追加。）

### 8.1 现状（读代码）
- 3D 助手是 `frontadmin/src/components/tutor/pet3d/plush.ts` 程序拼出来的：7 种（owl / fox / cat / rabbit / panda / dino / robot）都用同一个 `PlushPet`，只是 `PET_SPECS` 参数不同；毛是壳层毛（每个零件 8～14 层）。没有骨骼，也不加载任何模型文件。动作都是程序算的（wave / jump / knock / doze / play 等 15 个）。
- **走路为什么像滑**：
  - (1) `PetActor.stepTo` 匀速 `SPEED = 1.5`，起步、停步没有快慢。
  - (2) 脚只是按时间 `sin(t × 11)` 抬起放下，没有前后迈步，步子也和实际走了多远无关，所以身子在滑、脚在原地踩。
  - (3) 身子上下颠用的是 `t × 9`（PetActor），脚用的是 `t × 11`（plush），两个节奏对不上。
  - (4) 转身是边走边转（`turn(..., dt × 10)`），没有原地转身。
- 屋里只走“直线走得通”的地方：`roomPath` 沿直线取 16 个点查 `blockers`，走不通的目标直接放弃，不会绕路。
- 星辰学院 `/lab/hall` 走的是 AdminShell（naive-ui 外壳），页面 `frontadmin/src/views/lab/hall/index.vue` 把 OrbitScene、StarExplore、StarLibrary、TeamPlaza、ReviewCards、ProjectPlayer **全部静态引入**。b9d245d 构建实测（gzip）：hall 相关 JS 合计 134 KB、CSS 20 KB；AdminShell 32 KB、context 32 KB；`academyLibrary` / `academyMissions` / `academyLessons` 三个数据文件源码约 140 KB，都打进了 JS。OrbitScene 是 canvas 2D + rAF：像素比封顶 1.5，卸载时会停，切到后台也会停，写得对。StarLibrary / StarExplore / TeamPlaza 用了 `backdrop-filter: blur(6～14px)`。

### 8.2 iPad 性能预算（新东西都按这个，沿用第 4 节和 5.1 / 5.2 的量法）
| 项 | 上限 | 怎么量 |
|---|---|---|
| 助手动画（走路、玩球、睡觉、敲屏幕）每帧 JS | 均值 ≤ 0.5 ms，p95 ≤ 1 ms；书屋一帧 JS 合计仍然 p95 ≤ 4 ms | devRun `__roomRun` 的 JS 跑（云端毫秒直接按 iPad 比），新加 `walkPath`、`kick`、`sleep` 三种状态 |
| 寻路 | 一次 ≤ 2 ms，只在选目标、家具变了的时候算，不进每帧 | `prof.lap('path')` 加 `count` |
| draw call（含阴影那遍） | 助手自己 ≤ 60；书屋站定合计仍按 5.2 第 2 轮目标 ≤ 300 | `info.autoReset = false` 的全量 calls |
| 着色器程序 | 互动过程中一个都不新编（`T:program+` / `T:prog-diff` 不出现） | 新材质（皮球变化、睡觉的 Z、碎玻璃如果进 3D）要预编，**并且预编时它们得在场景里**，见第 7 节 12-25 学到的 (2) |
| 新贴图显存 | 每只助手 ≤ 8 MB（一张 1024² 带 mipmap 约 5.6 MB） | 按尺寸算 |
| 新下载 | 当前这只助手的资源 ≤ 300 KB gz，只取当前这只，换助手时再取；首屏书屋 JS 预算（第 4 节 350 KB）不变 | 构建产物 |
| 碎屏特效 | 每帧 JS ≈ 0（纯 CSS 动画）；图 ≤ 60 KB；声音 ≤ 60 KB；整段 ≤ 3 s；不加长任务 | 截图日志 longtask，iPad 真机 |

### 8.3 碎屏：画在页面最上面一层（DOM / CSS），不进 three
- **定：2D 覆盖层。** 用一张透明底的裂纹图（SVG path，或 webp ≤ 60 KB）贴在敲的位置；“碎片掉下来”用 ≤ 12 个绝对定位的块，`clip-path: polygon(...)` 只在创建时设一次，动画只改 `transform` / `opacity`（CSS keyframes，一帧 JS 都不用）。`pointer-events: none`，挡不挡点交给产品；有“减少动态”时只淡入淡出裂纹。
- **不进 three 的理由**：(1) 屏幕玻璃本来就盖在所有 UI 上面，three 只画得到画布里面。(2) 第一次出现的新材质会当场编着色器，正好卡在敲下去那一刻（第 7 节 12-23 的教训）。(3) 碎片和插画卡片都走透明那一轮，排先后很麻烦，draw call 也会多。
- **不要做的**：不用 `backdrop-filter` / `filter: blur` 去模糊后面的画面（iPad 上叠在一直在画的 WebGL 画布上，每帧都要重新合成）；不读 WebGL 画布（`toDataURL` / `readPixels` 会卡住流水线，画布也没开 preserveDrawingBuffer）；不对裂纹做逐帧 canvas 重画。
- 助手“敲”的动作还是在 3D 里（已有 `knock`），走到靠近镜头的地方敲；裂纹出现的位置用 `petFace` 投到屏幕上的点。

### 8.4 动作素材三条路
| | ① 继续程序算动作（推荐） | ② 免费开源、带骨骼的 glTF 模型和动作 | ③ 买或请人定做（要花钱，最后问用户） |
|---|---|---|---|
| 新依赖 | 无 | npm 无：GLTFLoader、AnimationMixer、SkeletonUtils 都在 three 0.170 的 examples 里。Room 块约多 15～25 KB gz（猜测）。**不用** Draco（wasm 约 300 KB）和 KTX2（basis 转码器约 500 KB）；模型要么不压缩，要么用 meshopt（解码器约 20 KB） | 同 ② |
| 下载 / 显存 | 0 | 每只 100～300 KB gz（低模 + 一张 512～1024 贴图 + 动作），显存 ≤ 6 MB | 同 ②，交付规格里写死 |
| iPad 卡不卡 | 不卡：现在一帧 JS p95 3.4 ms 里助手只占一小部分，改进走路估计每帧多 < 0.2 ms（猜测） | Mixer 一只、骨头 30～40 根，每帧估计 < 0.3 ms（猜测），骨骼蒙皮在 GPU 上做。要保住毛绒效果，壳层毛每层都得做一次蒙皮：10 层就是 10 遍顶点计算，几千个顶点的话 iPad 还扛得住（猜测，要量） | 同 ② |
| 7 只都能用 | 能，共用一套代码；鸟扇翅膀、兔子跳着走、机器人走得硬一点，都是参数和分支 | **难**：免费动物包（如 Quaternius，CC0）多是四脚着地的低模，我们的助手是站着的 Q 版毛绒公仔，画风对不上；一套包里凑不齐这 7 种；不同包的骨架不同，动作不能通用。Mixamo 的动作能商用，但只有人形骨架，原文件也不让再分发。Sketchfab 要逐个看许可证（CC-BY 要署名，CC-BY-NC 不能商用）。**每个模型都要查许可证并留记录**（我这次没联网查，上面这些是凭已有知识，猜测） | 能，而且最好：**7 只共用一副骨架**（Q 版两足），动作只做一套，7 个外形套同一套动作 |
| 能做到多“逼真” | 按距离推步子 + 两段 IK 让脚贴地，可以做到“不打滑、有重心、有起停、能原地转身”；更细的二次动作（耳朵、尾巴的延迟摆动）也能程序做。上限是“很像样的玩偶动画” | 取决于素材，多半是游戏低模的味道 | 动画师手 K，上限最高 |
| 成本 | 开发 2～3 天（看板第 1 块） | 找素材、核许可证、改画风，风险大 | 大概价位（猜测，没询过价）：国内一只 Q 版角色建模 + 绑定约 2000～6000 元，一个动作约 300～1500 元；共用骨架时，10 个动作约 5000～15000 元，7 个外形约 1.4～4 万元。流程：给转面图和动作清单 → 建模 → 按我们给的骨架规格绑定 → 做动作 → 导出 glTF（≤ 10k 三角形、≤ 40 根骨头、1 张 ≤ 1024 的贴图、不用 Draco）→ 放进我们的查看页验收 |
- **定：走 ①。** 不加依赖、不加下载，7 只一起受益。先按“改法”做 10 秒样片（看板第 1 块），给设计总监判“够不够逼真”；不够再拿 ③ 去问用户预算。② 不做主路线，只在设计总监要某个现成的道具动画时个案看（还是要查许可证）。
- **① 的改法要点**（给开发）：
  - 走路相位按走过的距离算（`phase += 走的距离 / 步长`）；身子颠、手摆、脚抬共用这一个相位（去掉 9 和 11 两个频率）。
  - 脚加前后迈步：支撑脚在世界坐标里钉住不动，抬起的脚往前摆到下一个落点（两段 IK，大腿 / 小腿两节，或者干脆把脚的 x 偏移按相位算）。
  - 速度按 0 → 1.5 → 0 缓动（起步约 0.3 s、停步约 0.4 s），步频跟着速度走。
  - 转身：方向差 > 60° 时先原地转（小碎步），再走。
  - 量：测试员按 1/60 一帧一帧画，算支撑脚在世界坐标里每步滑了多少（目标 ≤ 0.02 单位），出小片给设计总监看。
- **要是主形象走插画猫头鹰**（设计总监决定）：走路逼真要么用逐帧序列图，要么用“切件”（头、身子、翅膀、脚分成单独的图层，程序摆）。逐帧图一只、4 个方向、8 帧，按 1024 webp 约 2 MB 下载、显存几十 MB，7 只就更多，**不行**；ChatGPT 出图也很难画出连贯的逐帧。**只能走切件**，换成按图层出图。

### 8.5 屋里绕着家具走：网格 A*，加拉直和转向
- 屋子 10 × 10，可走区 8.8 × 8.8。按 0.25 一格建占用网格，36 × 36 = 1296 格，障碍就是现有的 `blockers(R)` 矩形。每次 setLayout、拖完家具时建一次：1296 × 约 20 个矩形，约 2.6 万次比较，< 0.3 ms。
- A*（8 方向，octile 估价，二叉堆）在这么大的网格上一次 < 1 ms（猜测，iPad 也在 2 ms 内）。只在选目标时算，不进每帧。
- 拉直：用现成的 `roomPath` 直线检查做 string-pulling，得到 2～5 个拐点；走的时候在拐点前减速、圆滑转弯（转向速度有上限），不走锯齿。
- 走着走着家具被拖动了：setLayout 时重新寻路。找不到路：照现在的样子放弃，选别的目标。
- 院子没有家具矩形，可以继续用边界；以后院子要绕东西，用同一套网格。
- **不用导航网格**（recast-navigation 是 wasm，约 500 KB 以上的新依赖，对 10 × 10 的屋子是杀鸡用牛刀）；**不只用简单避障**（家具摆成 U 形时会卡在里面出不来）。代码约 120 行，不加依赖。

### 8.6 三种互动的技术要点
- **睡懒觉**：在小屋里躺着用程序姿势（已有 `doze` / `yawn`），头上的 Z 用 DOM 或者已有的 sprite 材质；要是用新的 sprite 材质，预编时它得在场景里（可以 visible 为假）。
- **自己玩皮球**：皮球已经会滚会弹（`RoomScene.roll`，滚的时候阴影逐帧画）。助手先寻路走到球后面一点，“踢”的那一帧给球一个速度。每帧开销不变。
- **敲屏幕**：见 8.3。三种互动都只在书屋里、没有任务的时候触发（产品定频率），不能和开门、换布置同时开始（免得两件一次性的事叠成一次长卡）。

### 8.7 星辰学院做成孩子端的样子：分块和加载
- 孩子端单独写一个 `web/src/views/Academy.vue`，**不走 AdminShell / naive-ui**（省掉外壳 32 KB 和 naive-ui 的组件）。frontadmin 的组件能复用就复用（靠 vite 的 `@/` 覆盖机制），frontadmin 那边的页面不动。
- 首屏只放首页 + 星图（OrbitScene）。探索舱、知识库、复习卡、组队、项目、游戏都用 `defineAsyncComponent`，点进去才取。预算：**进学院首屏 JS ≤ 120 KB gz（不算共用的 index），每个子页 ≤ 60 KB gz**。
- 三个 academy 数据文件（源码约 140 KB）按课程拆开、点到哪门才取哪门（动态 import 或带哈希的 JSON），不要一进来全下。
- 插画风的星球、场景图：每张 webp ≤ 120 KB，进哪一屏取哪一屏，只预取下一屏。
- 去掉 `backdrop-filter: blur`，换成半透明纯色底（理由同 8.3）。
- 要是想把星图做成 3D：用书屋那份 three（three-room，孩子从书屋来时多半已经缓存了），**不引第三份 three**，也不顺手拉进 three-stage。先说清楚：canvas 2D 现在就够用，做 3D 先过设计总监和我。
- 书屋 ↔ 学院来回切：现在每次换路由都会把书屋的 WebGL 拆了、回来再搭（换页长任务 1～4 s，见 5.2 (4)）。孩子要是常来回切，候选做之前请测试员量一次“回书屋”的长任务。要优化可以给书屋做 keep-alive，离开时停掉渲染循环（代价是两个 WebGL 上下文的显存，要量），现在先不做。
- 后端：学院的接口不变，不加表。

### 8.8 结论（给项目经理）
- 不加 npm 依赖，不加服务，不加表。走路改进、寻路、碎屏都可以直接进看板第 1、2 块。
- 要问用户的只有 ③ 定做（花钱）。等第 1 块的样片出来、设计总监判程序动画不够，再问。
- 第 1、2 块做完的技术关，按 8.2 的表量：测试员在 devRun 加三种状态；碎屏量 longtask；iPad 上用户看一眼。

## 9. 本机工具：英文回听检查（2026-12-30 选型，代码 30b13f0；读文档定的，没装、没量）

给三年级英语故事课 `art-work/product/english-story-g3.md` 第 6.3 条用：把 CosyVoice 3 合成的英文句转回文字，和原句比。**只在本机跑，不进生产、线上服务器不装，后端不引任何东西。**

### 9.1 选型

**推荐：faster-whisper（MIT）+ 模型 `Systran/faster-whisper-small`（Whisper small 多语言，MIT，model.bin 约 484 MB），CPU int8。**
- 不要 torch：CTranslate2 推理，VAD 用 onnxruntime；读 mp3 用 PyAV（wheel 自带 ffmpeg 库），本机不用另装 ffmpeg。
- 选 small 不选 base：句子 1～10 个词，base 在一两个词的短句上误判多，假“对不上”会直接吃掉 10% 的线；small 多下约 340 MB，换来少返工。
- 选多语言 small 不选 small.en：同样大小，英文句强制 `language="en"`，“ear 在哪里？”这种中英混读的找一找问句用 `language="zh"` 也能认出里面的英文词，一个模型两用，不用再下第二个。
- CPU 上每句耗时（猜测，没量到）：Whisper 每次都按 30 秒窗口算编码器，所以和句子长短关系不大；small int8、2 线程约 1～2 秒 / 句，加载 2～4 秒；一课 40 句约 1～1.5 分钟，14 课 500 句约 10～15 分钟；内存约 0.6～0.9 GB。**第一次跑脚本自己记每句毫秒和总时间，数补进这里。**

**备选：whisper.cpp（MIT）Windows 版 `whisper-bin-x64.zip`（几 MB）+ `ggml-small.bin`（约 466 MB，来自 Hugging Face `ggerganov/whisper.cpp`）。**
- 什么时候换：faster-whisper 在这台 Windows Server 上装不上或加载报 DLL 错（ctranslate2 / av 的 wheel、VC++ 运行库）。
- 不用 Python 包，exe 子进程调用：`whisper-cli.exe -m ggml-small.bin -f x.mp3 -l en -t 2 -nt -ojf`。新版本 whisper-cli 能直接读 mp3（读文档记的，装时先试一句；不认 mp3 就得多下一个 ffmpeg 转 16 kHz wav）。比对规则和输出完全一样，脚本留 `--engine whispercpp` 开关。

**不选的**：openai-whisper（要 torch，CPU 版装好约 1 GB，比 CTranslate2 慢 3～4 倍）；Vosk（Apache-2.0，小模型 40 MB，但一两个词的短句准确率太低，假“对不上”会超过 10%；用限定词表模式又等于把答案告诉它）；Moonshine（MIT，为短句做的、更快，但 Windows 包较新、我们没验证过，留作第三选择）；wav2vec2 / NeMo（要 torch、更大）；云识别（花钱、数据出本机）。

### 9.2 装在哪、怎么装（Git Bash，装一次）

本机默认 `python` 是 3.8.6，faster-whisper 要 ≥ 3.9，用已装的 3.11（`py -3.11`）。全部放 `.run/asr/`（.run 已被 .gitignore 忽略），CosyVoice 的 `sb-cosyvoice.exe` 不动。

```bash
R=/c/phpwork/studybridge/.run/asr
py -3.11 -m venv $R/venv
$R/venv/Scripts/python.exe -m pip install --no-cache-dir "faster-whisper==1.1.1"
# 模型下到固定目录，以后只读本地（huggingface.co 慢就在前面加 HF_ENDPOINT=https://hf-mirror.com）
HF_HUB_DISABLE_SYMLINKS_WARNING=1 $R/venv/Scripts/python.exe -I -c "from huggingface_hub import snapshot_download as d; d('Systran/faster-whisper-small', local_dir=r'C:/phpwork/studybridge/.run/asr/models/small')"
```
- 下载量（猜测，没量到）：pip 包约 80～120 MB（ctranslate2、av、onnxruntime、numpy、tokenizers、huggingface_hub），装好约 300～400 MB；模型约 490 MB。合计磁盘 < 1 GB（C 盘 12-30 剩约 11 GB，够）。
- 不留缓存：`--no-cache-dir`；不需要了整个删 `.run/asr/`。

### 9.3 怎么跑（低优先级、跑完就退出）

- 脚本：`voice/cosyvoice/asrcheck/asr_check.py`（进 git；`voice/cosyvoice/` 不在 deploy.sh 的指纹里，.py 也不触发任何编译）。
- 输入：一个 UTF-8 JSON，`{"lesson": "<课名>", "names": ["小明","小红",...], "key_words": ["ear","nose",...], "lines": [{"text": "...", "mood": "慢读"}, ...]}`。由主 Claude 用 `course.StoryLines(script)` 取这课要查的句子（英文单独句、找一找问句、字母句），一次性 go test 或 `.run/tools` 里 go run 生成，不进生产。
- 找文件：key = `sha1("cosyvoice3|story|" + mood + "|" + strings.TrimSpace(text))`，mood 不在 `LessonMoods` 里的当空串（和 `tts.LessonVoiceKey` 一致）；文件 `backend/storage/media/lesson-voice/<key[:2]>/<key>.mp3`。同一个 key 只认一次；没有文件的列“没合成”，不算进比例。
- 命令：`cmd //c "start /low /wait /b C:\phpwork\studybridge\.run\asr\venv\Scripts\python.exe -I C:\phpwork\studybridge\voice\cosyvoice\asrcheck\asr_check.py <输入.json> <输出前缀>"`。`start /low` 拿不到退出码，脚本最后在输出里写“全部做完”一行。
- 资源：`WhisperModel(<本地目录>, device="cpu", compute_type="int8", cpu_threads=2, num_workers=1)`，只占 2 个核；不和 CosyVoice 合成同时跑（合成后再查本来就是这个顺序）。
- 识别参数：`beam_size=5`、`temperature=0`、`condition_on_previous_text=False`、`vad_filter=False`（短句别被切掉）、`word_timestamps=True`（拿每个词的把握）、**不给 `initial_prompt` / hotwords**（给了等于把答案告诉它）。
- 输出：`art-work/review/asr-<课>-<日期>.md`（表：序号、类别、原句、识别结果、差在哪、最低词把握、结论）+ 同名 .json；开头写汇总：参与判几句、对不上几句（%）、重点词错几句、人听清单几句、每句平均毫秒、总时间。

### 9.4 比对规则

两边（原句、识别结果）都按同一套规则化，再按词比。

1. **分类**（按原句）：
   - 字母句：除名字外只有字母卡（`Dd`、`Bb`）或单个字母序列（`A, B, C, D!`）→ **人听**，机器结果只作参考，不算进比例。
   - 中英混读：除 `names` 外还有汉字（“ear 在哪里？”）→ `language="zh"` 识别，只查原句里的英文词**按顺序都出现**在识别结果里，中文部分不比。
   - 英文句：其余 → `language="en"`，整句比。
2. **规整**：NFKC；弯引号 `’‘` → `'`；全部小写；连字符、斜杠换成空格；去掉其他标点（`. , ! ? ; : " … ( )` 和中文标点），词里的撇号保留。
3. **缩写**两边一起展开：`i'm→i am`，`it's / that's / what's / where's / who's / here's / there's / he's / she's → … is`，`let's→let us`，`you're / we're / they're → … are`，`i'll` 等 → `… will`，`i've→i have`，`i'd→i would`，`can't / cannot → can not`，`don't / doesn't / didn't / isn't / aren't / wasn't → … not`，`won't→will not`。不在表里的 `'s`（Tom's、mum's）原样留着，两边一样就对得上。
4. **数字**：阿拉伯数字转英文词（0～99 自己写表，不加 num2words），`1st` → `first`。
5. **写法差异，不是读音差异**，算一样：`mr / mr. / mister`、`mrs.`、`ms.`；`ok / okay / o.k.`；英美拼写 `colour/color`、`favourite/favorite`、`neighbour/neighbor`、`grey/gray`、`mum/mom`；`goodbye / good bye`、`bye-bye / bye bye`；**同音词**（TTS 读不出区别）：`to/too/two`、`for/four`、`there/their/they're`、`no/know`、`right/write`、`see/sea`、`hear/here`、`i/eye`、`be/bee`、`by/buy/bye`、`sun/son`、`one/won`、`eight/ate`、`hi/high`、`dear/deer`、`new/knew`、`meet/meat`、`pair/pear`、`tail/tale`。**最小对比词（hat/hate、kit/kite、cat/cake）不进这张表**，必须一字不差。
6. **中文名**：原句里 `names` 列表中的汉字换成一个“名字位”。按词对齐（编辑距离）时，名字位可以吃掉识别结果里任意 0～3 个词，不扣分（识别出 `Xiao Ming`、`Shaoming`、`show me` 都行）。
7. **语气词**：`oh / ooh / o`、`wow`、`yay`、`hmm`、`ah` 互相算一样；原句有、识别漏掉的不扣分，但在“差在哪”里写出来。
8. **怎样算“对不上”**：规整后按词对齐，除了第 6、7 条放过的，**还剩 ≥ 1 处替换 / 漏词 / 多词，这句就算对不上**（句子都很短，不按词错率打折）。
9. **重点词**：对不上的地方落在 `key_words` 上 → 标“重点词错”，不管总比例多少都要处理。
10. **存疑（进人听清单，不算对不上）**：文字对上了，但某个重点词或最小对比词的词把握 < 0.5，或整句 `no_speech_prob` > 0.6，或识别出的词数比原句多 5 个以上（Whisper 短句“编话”）。
11. **算比例**：分母 = 英文句 + 中英混读句（不含字母句、没合成的，同一个 key 算一次）；`对不上 / 分母 ≤ 10%` 而且重点词错 = 0，机器这一半算过。人听清单 = 字母句 + 含最小对比词的句 + 存疑句，交项目经理安排用户在 iPad 上听（产品说约 20 句）。
12. **改规则的规矩**：看到识别的错是写法问题（不是读音问题），可以往第 3～5 条的表里加，然后重跑；**只能加通用的词对，不能为某一句开例外**，加了什么写在输出文件开头。

**要知道的局限**：Whisper 自带很强的“猜词”能力，读得有点含糊的常见词也会被它“听”成对的，所以机器过 ≠ 发音好。它擅长抓的是读错词、漏词、多词、中文腔读成别的词；字母名和最小对比词靠人听（第 6.3 条第 2 点），存疑句也进人听清单。

## 10. 探索舱拆分（候选 7，默认打开前；2026-12-31，代码 7dde782，读代码出的方案）
**这次没构建。** 本机 CPU 被别的进程占满（100%），低优先级构建会饿死，所以没跑；scratchpad 里的 deps.cjs 也已经被清掉了。下面的 KB：总数和各块用的是 695bafe / 90d533c 实测的 gz；新拆出来的部分是按源码 gzip 估的（标“估”），做完以后构建一次再核对。

### 10.1 现在第一次点开探索舱，下载的是什么（+178.6 KB gz，线 150）
- 不含 three-stage、立体书舞台、PopLessonPlayer：它们在 AcademyPanels 里已经是异步的，点“翻开书”才取。
- `StarExplore.vue`（源码 64 KB）**静态**引了下面这些，所以全打进了第一次打开：

| 部分 | 孩子什么时候用到 | 实测 / 估（gz） |
|---|---|---|
| naive-ui 公共部分（adminGlobals 块）+ Button | 一直（n-button、useMessage） | 25.1 + 18.6（实测） |
| StarExplore 本身 | 一直 | 31.5（实测，含只被它引的小组件） |
| academyLessons（4 门课的课文全在一起） | 进一个知识点时取**当前这门**的 | 26.4（实测） |
| TalkPlayer 白板课（TalkItem、TalkFigure、MathText、talk.ts） | **孩子端用不到**：`sub === 'lesson' && popLesson` 在前，孩子端注入了 sb-pop-lesson，永远走立体书；“看图文版 / 听老师讲”切换钮也只在没有 popLesson 时才出 | 23.1（实测） |
| LabPlayer + SimPlayer / MakePlayer / AskPlayer + TutorAvatar + utils/lab | 只在挑战里打开实验时（`labCur`） | 约 15（估） |
| TrainBot / RoverGame + utils/rover | 只在挑战选了游戏时（`active.ch.game`） | 约 10（估） |
| StarCheck + CheckQuestion、MentorChat、TryitRecord、collab、celebrate | 小检查、问导师、记录 | 约 12（估），留着 |

### 10.2 怎么拆（按顺序做；只改 StarExplore 的引法，后台用的还是同一个组件，行为不变）
1. **TalkPlayer 改成 `defineAsyncComponent`**：孩子端永远不取。后台走到白板课时才取（后台网好，加一个 loading 就行）。**省约 23 KB，没有风险。**
2. **LabPlayer 改成异步**：`labCur` 有值、打开实验时才取。用 AcademyPanels 已有的 `lazy()`（150 ms 后才出“正在打开……”）。省约 15 KB（估）。
3. **TrainBot、RoverGame 改成异步**：进到挑战那一步、`active.ch.game` 定了才取。省约 10 KB（估）。
4. **academyLessons 按课拆（只在 1～3 做完还超时才做）**：拆成 `academyLessons/<course>.ts`，加一个 `lessonOfAsync(course, node)`；原来的 `academyLessons.ts` 改成把 4 份重新导出，保证后台的同步 `lessonOf` 一点不变（后台照旧全量）。孩子端 StarExplore 改用异步版。省约 20 KB，但碰到 frontadmin 的共用文件，要回归后台。
- **预计**：做完 1～3，178.6 − 23 − 15 − 10 ≈ **130 KB**（离线 150 留约 20）；再做 4，约 110 KB。**我建议只做 1～3**，第 4 条留给第二版重写探索舱。
- **不做**：在这次把探索舱里的 naive-ui 换掉（约 44 KB）。这是第二版重写的事，现在动就要全面回归。

### 10.3 风险和预取
- **iPad 第一次走到实验 / 游戏那一步会多一次下载**：几十 KB，网一般时几百毫秒，期间显示“正在打开……”。补救：进入挑战那一步时（或者探索舱打开 2 s 后、空闲时），**只预取这个知识点挑战用得上的那一块**：看 `active.ch.game` 和 `labOf(...)` 的类型，不要全取；`navigator.connection?.saveData` 为真时不预取。
- **学院首页对探索舱的预取照旧**：现在预取的这一块变小了，更省。
- **共用的小模块**（celebrate、collab、SayInput）可能被拆成几个小块，多几次请求。线上走 HTTP/2，可以接受；要是数到超过 3 个小于 2 KB 的块，就在 vite 里把它们合进 StarExplore 那一块（`manualChunks` 只针对这几个文件）。
- **异步组件第一次挂上时没有 ref**：父组件要是在 onMounted 里直接调子组件（例如 `labRef.value.open()`），会拿到 null。改的时候搜一遍 `ref=` 和 `.value.` 的调用。

### 10.4 怎么量（做完一次）
- 低优先级 vite build 一次，按 import 闭包、扣掉学院首屏，报：第一次打开探索舱的新下载（线 **≤ 150**，目标约 130）、TalkPlayer / LabPlayer / 游戏三块各自的 gz、学院首屏（照旧 ≤ 120）、AdminShell 闭包（不应该变大）。
- 测试员在孩子端走一遍“打开探索舱 → 翻开书 → 小检查”，网络日志里**不应该有** TalkPlayer 那一块的请求；再走一遍“挑战 → 游戏 / 实验”，看“正在打开……”出现多久，以及有没有因为 ref 拿到 null 报错。
- 后台照旧能上白板课（回归一张）。

### 10.5 结果（2026-12-31，第 1～3 条已做，本地提交未推；主 Claude 低优先级构建一次，按 manifest 算闭包）
- StarExplore 第一次打开、在 index + Academy + AcademyPanels 之外的新下载：**125.7 → 65.4 KB gz，省 60.3**（同一次构建，把四块并回去算出的“改前”）。换算到原来 178.6 的口径约 **118**，线 150，过。比我估的（约 48）省得多，估计是那几块各自带的 naive-ui 组件也一起挪出去了（猜测）。
- 各块自己的大小：TalkPlayer 23.1、LabPlayer 8.2、TrainBot 3.3、RoverGame 6.0。这几个组件上没有模板 ref，ref 为 null 的风险不存在。
- 第 4 条（课文按课拆）不做，留给第二版。
- **定向预取：现在就加，不等测试员看。** 云端截图测试没有网络延迟，看不到“正在打开……”；iPad 网一般时，主要是一次往返的延迟。改法：几行，用的就是 defineAsyncComponent 里同一个 import，模块缓存会去重。`active` 变了、进到挑战那一步时：`labOf(active)` 有值就 `void import('./LabPlayer.vue')`；`active.ch.game === 'trainbot'` 就取 TrainBot，其他游戏取 RoverGame。只取这个知识点会用到的那一块，几 KB，孩子马上就要点，不看 saveData。TalkPlayer 不预取。
- 剩下要量的：学院首屏、AdminShell 闭包这次没报，跟预取一起再构建时补报；测试员孩子端那两遍（没有 TalkPlayer 请求；挑战 → 游戏 / 实验能正常打开）。

## 11. 候选 9 两份范围的技术评审（2027-01-02，代码 c18c424 之后；读范围和代码定的，没量）

### 11.1 敲屏幕 v2“哈气画画”：小改后通过
- **照裂纹的做法**（8.3）：画在页面最上面一层，用 DOM / SVG，不进 three；放在 knock.ts 里，和裂纹共用一个状态机和一套门槛计数。
- **雾用单独一个小 `<svg>`**（≤ 屏宽 1/4），不要画进裂纹那张整屏的 SVG：
  - 跟着助手：每帧只改这个 svg 的 `transform: translate3d(...)`。位置用 placeBubble 已经算好的助手脸 / 头顶，不另外投影，也不每帧 `getBoundingClientRect`（画布位置只在 resize 时量）。
  - 淡入、淡出、4 s 散掉：改这个 svg 根元素的 CSS `opacity`（给它 `will-change: opacity`，走合成）。不要每帧对 SVG 子元素 `setAttribute('opacity')`，那样每帧都要重画。
  - 雾的样子：`radialGradient` 几层渐变，只画一次。**不用** SVG 滤镜（feGaussianBlur / feTurbulence），**不用** CSS `filter: blur`、`backdrop-filter`：这些在 iPad 上每帧都要重新栅格化 / 合成，理由同 8.3。
  - 手指画图：星星、笑脸、爱心各一条 path，用 `stroke-dashoffset` 描出来，≤ 1.2 s。这一段会重画这个小 svg，面积小、时间短，可以接受。有“减少动态”时直接显示画好的图，只淡入淡出。
  - 擦掉后散开的星：≤ 6 个绝对定位的小元素，CSS keyframes 只改 transform / opacity；或者复用 fx 的 glint（3D，已经预热过）。二选一，不要两套都上。
  - 点雾：雾的 svg 自己收 pointer 事件（`pointer-events: auto` 只开在雾上），点助手照旧走 hit()。雾散掉后把元素藏起来留着下次用（`display: none`），不反复建、不漏。
- **第一次出雾那一帧**：和 v1 敲屏幕同一条线（一次性事件 ≤ 8 ms，按 12-29 的判法）。全是内联 SVG，没有图要下载、要解码，也不会新编着色器；要是用了 fx 的 glint，它在 warm 里已经预热过了。
- **量**：测试员用 `?antic=knock&v=fog`，每页第一次出雾那帧的 knock 分项和一帧 JS；雾在的 4 s 里每帧 JS p95 ≤ 4 ms；programs 不变；雾散掉后 DOM 里的雾元素还是 1 个（没有越积越多）。

### 11.2 星辰学院 v2 探索舱：孩子端单独写，不再用后台的 StarExplore
- **定：新写 `web/src/academy/cabin/`**（Cabin.vue + 每一步一个组件），不用 naive-ui；后台的 StarExplore 不动，后台照旧用它。理由：
  - v2 要改的是整个交互（5 步直线、没有标签、一屏一个大按钮），在共用组件里加分支，两边都难维护。
  - 现在第一次打开的 126.6 KB 里，naive-ui 占了大约 70 KB（adminGlobals 12.9、context 27.5 + 3.0、Modal 11.5、use-message 13.7、replaceable 1.6，按 c7j 的清单）。孩子端单独写就全省掉了。
  - 规则不会两边走样：点亮、学完都是调同一组接口（`learnStar` / `lightStar`，规则在后端），`TRAIN_PASS` 这些常量从 `@/utils/academy` 引。新写的只有界面。
- **怎么分块**（每块都是 `defineAsyncComponent` 或 `import()`）：

| 块 | 里面有什么 | 什么时候取 | 线（gz） |
|---|---|---|---|
| 探索舱壳 | Cabin.vue、5 个圆点、角落助手那句话、退出再进接着走、第 1 步“翻开书”的入口 | 点“出发！” | 和当前这门课的课文合计 ≤ 60 |
| 课文（按课拆） | `academyLessons/<course>.ts`，一门一个文件；32 颗星 × 3 条“我觉得……”也放进对应那门里 | 点“出发！”时取当前这门 | 每门 ≤ 10 |
| 立体书 | PopLessonPlayer（→ StageView、three-stage） | 照旧，翻开时取；探索舱壳打开 2 s 后空闲时预取 PopLessonPlayer（不预取 three-stage） | 照旧 |
| 小检查 | StarCheck / CheckQuestion（这两个不用 naive，可以直接复用） | 第 1 步期间空闲时预取 | ≤ 20 |
| 想一想 | 新写：3 个大选项、“我想自己写”、跳过 | 第 2 步时预取 | ≤ 10 |
| 闯一闯 | 新写的卡片列表 + 抽卡；游戏 / 实验各自一块，照 10.5 定向预取 | 第 3 步时预取 | 列表 ≤ 20，游戏 / 实验照旧 |
| naive 外壳 | 一个小组件，只包 `n-config-provider` + `n-message-provider`，用它包住复用的 RoverGame、LabPlayer、TryitRecord、MentorChat（它们里面调 `useMessage`，外面没有 provider 会直接报错） | 只在打开这几样时才取 | naive 那几块照旧在这里付 |
| 点亮 | 新写，celebrate 已经有了 | 第 4 步时预取 | ≤ 10 |
| 知识库（孩子版）、复习（孩子版） | 新写，不用 naive；`academyLibrary` 也按课拆 | 点进去才取 | 各自第一次打开 ≤ 60 |

- **线**：
  - 探索舱第一次打开 ≤ 150 仍是硬线，这样分块**目标 ≤ 80**。用 11.3 的量法，S1 在自动翻开书之前记。
  - 第一次打开的文件里**不能有 naive-ui 的块**（use-message、Modal、context-* 这几个名字）。
  - 打开那段最长一帧：和学院首屏一样按事件帧判（≤ 8 ms，同一事件 5 遍里出现 ≥ 3 遍的 > 16 ms 长帧才算）；圆点、按钮的动画只改 transform / opacity。
  - 学院首屏照旧 ≤ 120；后台 AdminShell 闭包不能变大。
- **要小心的**：
  - 复用的组件里要是还有 `inject('sb-pop-lesson')`、`useDialog` 这一类，也要放在 naive 外壳里面，或者在新写的步骤里换掉。开发前先搜一遍 `useMessage|useDialog|inject(`。
  - 课文按课拆以后，原来的 `academyLessons.ts` 改成把各门重新导出，后台同步的 `lessonOf` 一点不变（10.2 第 4 条），要回归一张后台截图。
  - “退出再进接着走”记第几步：放在 v1 已经有的“接着探险”那份记录里，不加表、不加接口。要是后端那份记录装不下第几步，先问我，再决定加不加字段。

### 11.3 量法（候选 9 技术关）
- 探索舱：照 7 节 01-01 的量法，S1 改在自动翻开书之前打点（`T:cab-s1`），另外打 `T:cab-s2` 量立体书自己的下载；主 Claude 的 manifest 闭包也要算一遍，两个数差 ≤ 5。
- 知识库、复习：同样的 S0 / S1 量法，各自 ≤ 60。
- 敲屏幕 v2：见 11.1 最后一条。

### 11.4 候选 10 探索舱第二版：技术评审（2027-01-02，代码 abbf610；读范围第 2 稿、STYLE 15.5.2 第 7 条和代码定的，新代码还没写，没量）
结论：**可以开工**，按下面 7 条做。11.2 的分块照旧，这里只补范围第 2 稿带来的新问题。

1. **“组队挑战”点了才取：能做到，用现成的 AcademyPanels，不在探索舱里引任何组队代码。**
   - 读代码：组队界面**不是单独的组件**，是旧 StarExplore 里“闯一闯”那一段（teamMode、队伍号、同步抽卡、团队方案、submitTeam → lightStar），连着 collab、useMessage、n-checkbox / n-input / n-button。要“功能一点不少”，只能打开整个旧 StarExplore。
   - 做法：新探索舱点“组队挑战”只 emit 一个事件给 Academy.vue；Academy.vue 关掉新舱，照 T21 的路打开 `AcademyPanels`（panel = 'explore'）。AcademyPanels 本来就是点了才取，里面有 naive 的 provider 和立体书宿主（StarExplore 要 `inject('sb-pop-lesson')`），什么都不用新包。
   - StarExplore 加一个可选 prop `team?: boolean`（3～5 行，仿现有的 `join` watch：`team` 为真并且已学完时，teamMode = true、step = 'play'），孩子不用在旧界面里再点一次“组队挑战”。后台不传这个 prop，行为不变；AdminShell 闭包不变（改动只在 StarExplore 自己那块里）。
   - 代价：点“组队挑战”那一下要下旧探索舱那一套（约 126 KB，候选 7 量的；只在点的时候付），AcademyPanels 照旧显示“正在打开……”。组队广场 / 提醒带队伍号进来的那条路（`join`）照旧走旧舱，这次不动。
   - 要改的一处：Academy.vue 首页 2 s 后空闲预取 `AcademyPanels` + `StarExplore`（第 711～722 行）。**开关开着时改成预取新探索舱壳**（Cabin.vue 那一块），不再预取 StarExplore；不然每次进学院还是白下约 126 KB。开关关着时照旧。

2. **“我觉得”选的那句：现有 thought 字段够用，不改后端、不加字段。**
   - 读 `backend/internal/controller/lab.go`：`lab/star/learn` 和 `lab/star/light` 都收 `thought`，各自截到 800 字，存在 `lab_star.thought` 同一列；light 另外记一条 `lab_star_event`（家长看的记录、周报读它，读时截 300）。一句 ≤ 20 字，装得下。
   - **要注意**：两个接口写的是同一列，后写的盖前面的。旧舱里 learn 的 thought 是“想一想”，light 的 thought 是做卡写的字（`【卡名】…`）。
   - 定：
     - 想一想选完（或自己写完）**当场再调一次 `learnStar`，只带 thought**（不带 mastery）。读代码确认这个接口可以重复调：已有记录时只补 learned_on（已有就不动）、不重排复习、只更新带了的字段。这样走一半退出，这句也已经存上了。
     - 点亮时 `lightStar` 的 thought：卡本身有写的字（AI 卡、动手记录）就照旧传 `【卡名】…`，前面加一行这句；卡没有字（游戏、实验）就只传这句。这样家长记录里点亮那条一定带着孩子的想法，也不会把做卡写的字盖掉。两段怎么拼（用不用“我觉得：”开头）是展示问题，交产品定；技术上只要总长 ≤ 800。
     - 跳过、没写：两处都不传 thought（后端空串不覆盖）。

3. **退出再进接着走：不加表、不加接口，“服务器推得出来的”为底，本机记录补前两步。**
   - 读代码：v1 的“接着探险”不是一条存下来的记录，是 Academy.vue 按进度**算出来的**（学完、还没点亮的第一颗星）；`saveAcad` 只是存到本机给书屋读。所以 11.2 说的“放在那份记录里”落不了地，这里改定：
     - 服务器推得出的：没学完 → 书；学完、没有 thought → 想一想；学完、有 thought → 闯一闯；点亮了 → 点亮。
     - 本机补一份 `sb-cabin-step`（localStorage，`{ '<孩子 id>:<课>:<星>': 第几步 }`，只留最近 20 条），记“书讲完了 → 小检查”、“想一想跳过了 → 闯一闯”这两件服务器不知道的事。
     - 打开时取两个里**靠后的那一步**；本机没有（换了设备、清了数据）就按服务器的走，最多重做一步，不会丢进度。
   - 首页卡片“接着闯一闯”照 v1 的算法（学完没点亮），不用读本机记录。

4. **第一次打开 ≤ 80（硬线 150），第一次打开的文件里没有 naive-ui：能做到，条件是下面几条都守住。**
   - Academy.vue 只用 `defineAsyncComponent` 引 Cabin.vue，不静态引 `cabin/` 下任何文件（开关函数单独放，见第 7 条），学院首屏照旧 ≤ 120。
   - Cabin.vue 壳只静态引：vue / pinia（index 里已有）、`@/api/lab`、`@/utils/academy`（学院首屏已有）、当前这门课的课文（`import()`，每门 ≤ 10，32 × 3 条“我觉得”也放在这里）。**不静态引**：StarCheck、想一想、闯一闯、点亮、PopLessonPlayer、naive 外壳、`celebrate`、`@/utils/academyLessons` 整份、`academyLibrary`、`academyMissions`、collab。
   - 读代码确认：StarCheck、CheckQuestion 不用 naive（只引 vue 和 `@/utils/speech`，speech 源文件 9.8 KB），可以直接复用，单独一块（11.2 表里 ≤ 20）。
   - 过关时查：manifest 里 Cabin 那一块的静态闭包减去 index + Academy，≤ 80；闭包里的文件名没有 use-message、Modal、context-、adminGlobals、naive 这些；测试员第一次打开时的网络记录里也没有。
   - 估（猜测，没量）：壳 + 圆点 + 助手那句 + 一门课文，约 20～35 KB gz，离 80 有余地。

5. **游戏、实验、AI 导师：包在 naive 外壳里，点了才取。**
   - 读代码：RoverGame、TryitRecord 调 `useMessage`；MentorChat、LabPlayer 用 n-button / n-modal / n-spin（web 里 naive 组件按 SFC 自动引入，谁用谁带 naive 的块）；TrainBot 不用 naive。
   - 外壳 `cabin/NaiveShell.vue`：只有 `n-config-provider`（学院主题）+ `n-message-provider`，用 `defineAsyncComponent` 引；里面再各自 `defineAsyncComponent` 引 RoverGame / TrainBot / LabPlayer / TryitRecord / MentorChat。点卡片时才渲染外壳。TrainBot 不用 naive，可以不进外壳。
   - 预取照 10.5“定向”：闯一闯那屏出来后，空闲时只预取**这颗星第一张卡**对应的那个组件（不是全部）；外壳本身很小，可以一起预取。
   - 开发前照 11.2 先搜一遍这几个组件里的 `useMessage|useDialog|inject(`：读到的只有 useMessage，外壳的 message-provider 盖得住；要是搜到 `useDialog`，外壳再加 `n-dialog-provider`。

6. **StarCheck 复用，外面包一层改样式：同意。**
   - 新写 `cabin/CheckStep.vue` 包住 StarCheck，只用 `:deep()` 改样式（奶油卡、选项高 ≥ 64、字 20 px、对 sage 边、错 terracotta 边），**不改 StarCheck 的逻辑和后台的样子**。
   - 错了“晃两下”只用 `transform: translateX`（CSS animation，≤ 300 ms），不动 left / margin / box-shadow；减少动态时不晃，只换边色。
   - 小检查通过调 `learnStar`（带 mastery），和旧舱一样。

7. **开关：`cabinV2On()`，放在新文件 `web/src/academy/flags.ts`，默认关。**
   - 写法照 `room/trial.ts` 的 `playOn()`：地址带 `cabin2=1` 打开（记在这台设备上，localStorage 键 `sb.cabin2` = '1'），`cabin2=0` 关掉（删键）；没有就是关。读 search 和 hash 里的参数，try/catch 里出错按关。
   - 只在 Academy.vue setup 里读一次（决定“出发！”开哪个舱、预取哪个），不在每帧、每次点击里读。
   - flags.ts 单独一个小文件，**不要放进 Cabin.vue 或 cabin/ 的任何组件**，不然学院首屏会把新舱静态引进来。
   - 过关打开时照 playOn 的做法翻过来：默认开，`cabin2=0` 关掉（记在设备上）。
   - 关着时孩子看到的就是 T21：“出发！”开 AcademyPanels，预取照旧。测试计划里开着测都带 `cabin2=1`。

**动画和帧**：圆点亮起、“下一步”0.5 → 1（200 ms）只改 opacity / transform；纸卡里放不下时在卡里滚（`overflow: auto`），页面不滚；不用 backdrop-filter、大面积 box-shadow 动画、filter: blur。点亮那屏 STYLE 说不放撒花，`celebrate` 就不要引进点亮那块。

**量法（候选 10 技术关）**：
- 照 11.3：`T:cab-s1` 在自动翻开书之前打点，`T:cab-s2` 量立体书；manifest 闭包和测试员量的差 ≤ 5。
- 另外量三个“点了才取”：点“组队挑战”（AcademyPanels + StarExplore 那一套）、第一张游戏卡、第一张实验卡，各记一次下了多少 KB、几个文件；只记录，不设线（不在第一次打开的路上）。
- 学院首屏 ≤ 120、后台 AdminShell 闭包不变大：主 Claude 低优先级构建一次时算。

## 6. 已知风险

| 编号 | 风险 | 影响 | 处理 |
|---|---|---|---|
| R1 | three 两份（0.170 + 0.187）并存 | 第一次从书屋进 3D 故事课多下约 150～190 KB gzip，内存里两份 three；编译内存略高 | 12-23 量了：书屋那份 gz 约 136（在 Room 块里），舞台那份所在块 gz 195。先用 vite 分组拆清楚（基线第 1 条）；统一到 0.187 排在书屋这阶段之后，要全套截图回归 |
| R2 | 生产构建没人在部署前跑过（Actions 只跑开发服务器） | 服务器上 vite 构建失败 = 新后端 + 旧网页（失败时不替换产物，线上不停） | 定上线候选前主 Claude 低优先级 `vite build` 一次（web + frontadmin） |
| R3 | 故事课导入是一整份 JSON（图和声音 base64 在里面），整份读进内存 | 大书导入时后端内存短时上去（读代码：文件 × 2～2.5） | 最大一本的导出文件大小没量到（请主 Claude 本机导出一次）；后端加 MemoryMax（基线第 4 条），请求体上限白名单按量到的定（第 5 条） |
| R4 | 书屋公共图（`/room/*.webp`、`/helper-voice/*.mp3`）文件名不带哈希，Nginx 示例里走 `location /` 的 `no-cache` | 每次进书屋 20 多个 304 来回；网络一般时进屋慢一点 | 待办：给这两个目录 `expires 7d` 或文件名加版本 |
| R6 | 所有接口都能收 600 MB 的 JSON 请求体并整个读进内存（含不用登录的登录 / 领体验账号） | 一个坏请求就能让后端要 600 MB+，几个同时来挤爆 4G | 40bfcbb 已改（BodyLimit），候选 3 部署后生效 |
| R7 | Nginx 示例没写 gzip、`/kid/assets/` 没长缓存 | 线上要是没压缩 JS，书屋首屏约 900 KB 而不是约 285 KB；每次进书屋一串 304 | 40bfcbb 改了示例；线上要用户照示例改宝塔 Nginx 并 curl 查一次（`curl -sI -H 'Accept-Encoding: gzip' <站点>/kid/assets/<某个 js>`，看 Content-Encoding 和 Cache-Control） |
| R8 | 3D 舞台 `StageView.placeMarks` 每帧对每个标记“写样式再读画布宽度”，并且每帧 `querySelectorAll` | 数一数把标记从最多约 10 个变成约 25 个，iPad 上点着数时可能掉帧（没量到） | 第 10 条评审第 3 条：随数一数一起改（1ba9341 已改：元素缓存、先算后写、画布尺寸在 resize 记）；12-23 打磨第 1 轮加了小手避让（每帧 ≤ 20 次 box、UI 矩形 0.5 s 读一次），读代码判不卡，帧时间仍没量到，测试员量 `count-3d-20` |
| R5 | `voice/` 下任何 .go 变了（包括 `voice/cosyvoice/`，它不在线上用）都会让 install 重编语音服务 | 部署多几分钟、多占一次编译内存（有 cgroup 上限，不会挤垮） | 已改并进候选 3（40bfcbb） |

## 7. 评审里学到的

- 2026-12-23（候选 2 改动范围）：生产版本号没有记录。以后用户部署完，项目经理在看板“上线决定”记一行“生产 = <号>（日期）”，架构师才能准确比改动范围。
- 2026-12-23：每帧跟着助手摆气泡时，重新断行 / 量字宽放进了每帧（Room.vue placeBubble → bubbleWidth）。**跟着内容变的量，在内容变的时候算一次并缓存；每帧只做投影和比较。**
- 2026-12-23（基线）：rolldown 自动分出的公共块用里面第一个模块的文件名起名，“types” 其实是立体书舞台的 three-stage + `book/stage/scenes/types.ts`（推断，待构建确认），不是书屋的；按块名算首屏会算错。**看首屏要看 Room 块开头的静态 import，不按名字猜**；大的第三方库用 `build.rolldownOptions.output.codeSplitting.groups` 起好名字（rolldown 1.3 里 manualChunks / advancedChunks 已标废弃）。
- 2026-12-23（基线）：首次进书屋约 1.06 MB 里图占七成多，JS 不是大头。要省流量先看图（webp 质量、尺寸）和缓存头，再看 JS。
- 2026-12-23（可以等第 1 条）：3D 毛绒是“壳层毛”，每个零件 8～14 层网格，**几何体和世界矩阵层层相同、往外鼓是顶点着色器做的**。CPU 上投顶点 / 算包围盒只取最外一层，并按着色器把 `normal * uLen` 等偏移加上，否则既白算 8～14 倍、又量不到毛。
- 2026-12-23（可以等第 1 条）：“一次性改材质”的开关（如 `plushLayered`）要覆盖所有会新建网格的路径（换形象、**换装扮**）；便宜的属性检查直接放进每帧本来就有的 traverse，比开关可靠。
- 2026-12-23（可以等第 1 条）：每帧回调里先判“这一帧要不要用”（有没有气泡），再做投影 / 遍历；`petFace` 曾在没有气泡时每帧投几千个顶点。
- 2026-12-23（可以等第 1 条）：把不透明网格挪进透明那轮（为了和不写深度的插画卡片排先后）时，要连带看同在透明那轮的东西：不写深度的粒子（雪、萤火虫）、renderOrder 1 的便签 / 灯罩。three 0.170 里 `transparent` 不影响阴影、不触发重编，只有 DoubleSide 会拆两遍画。
- 2026-12-23（基线）：部署示例只写了 `/assets/` 的长缓存，孩子端放在 `/kid/` 子目录下就漏了。**改部署路径（子目录、新站点）时，缓存头和 gzip 要跟着查一遍。**
- 2026-12-23（第 10 条数一数，`art-work/review/arch-count-1223.md`）：故事课新互动**默认做成新的 task 类型**，复用 BookApi 已有的 words / hop / focus / shown，不加页型、接口、表。脚本只存规则（prefix），由孩子端展开；**孩子端展开的规则和后端核对的规则必须是同一条**（“看得见”怎么算、重复 id、丢掉的纸片），并用 Go 测试钉住，否则合成的句子和孩子端拼出来的句子对不上，就没有声音。
- 2026-12-23（同上）：**只有某种课才会读的固定句，进 StoryLines 时按条件加，不进 `runnerFixed`**。进了 runnerFixed，600 多课的“声音合成到哪儿了”全变成没合成完，每次导出都多带。全站共用的短句（数字 一～二十）宁可一次加全，也不要按 n 加：文件按内容哈希共用，只合成一次。
- 2026-12-23（同上）：孩子连续点的互动（数一数）要**在 onTap 里当场记数**，不能用“循环等 `st.tapped` 一个格子”，循环里一 await 就会丢点。互动做完要先把 phase 改出 task，再读总结的话，免得后面的点击用 `stopSpeak` 掐断它。
- 2026-12-23（同上）：3D 舞台的头顶标记是 DOM，每画一帧摆一次。`engine.project()` 每次读画布 `clientWidth`，和写 `style.transform` 交替进行，标记越多越贵。**画布尺寸在 resize 时记下来；每帧先算完所有位置再统一写；元素列表缓存，不每帧 `querySelectorAll`。** 同一张图摆多份时，缓存画布可以，**共享纹理 / 材质不行**，因为 `engine.remove()` 会 dispose 纹理。
- 2026-12-23（打磨第 10 条数一数第 1 轮，1ba9341..2e2fab1，结论：通过）：读代码判断，没有会卡住或拖垮服务器的地方。3D 舞台每帧最多 20 来次 `engine.box`（每次投影 3 次），同一帧内按 id 缓存；读界面矩形限 0.5 秒一次；FitText 只在文字变了或外框尺寸变了时断行；字幕要不要上移只在任务开始、换页和窗口变化时各算 2 次；帮着数的 50 ms 轮询最多 0.6 秒；后端 countRoom 处理的 n 不超过 20，只在导入检查时跑。**可以等**：(1) placeMarks 每帧新建 Map、矩形和数组（几十到上百个小对象），以后可以改成镜头和纸片都没动就跳过；(2) runner `guard` 每次 sleep 都往 `aborts` 里推一个回调，要到 interrupt 才清，帮着数 20 个约堆 260 个，以后可以在 resolve 时摘掉；(3) FitText 每个实例各建一个 canvas，`lines` 每次都换新数组，可以改成模块共用一个 canvas、内容一样就不赋值。**学到的**：用 ResizeObserver 观察“按内容定宽”的外框（`width: fit-content`）时，断行结果不能反过来影响可用宽，否则会互相触发；这里 float-say 传固定的 `max`，所以不会循环。
- 2026-12-23（数一数讲解 4→5 停 12～16 s，代码 3ca459f）：three.js 里**运行中改 `material.transparent` 是暗坑**：不设 needsUpdate 时着色器不换（还带着 `#define OPAQUE`，alpha 被写成 1，看起来根本没变透明）；但双面材质（DoubleSide）一透明，three 每帧拆成正反两遍画，每遍都 `needsUpdate = true`，第一次会**当场编译两个新着色器**，软件渲染卡 10 秒以上，iPad 估 0.1～0.3 s（猜测，没量到）。**规则：会在运行中淡入淡出的材质，透明版的着色器要在场景搭好时预编译（`renderer.compile` / `compileAsync`，编完把标记改回来，材质自己会缓存程序）；切 transparent 时设一次 needsUpdate（不要每帧设）；夹在中间看不见背面的双面材质设 `forceSinglePass = true`。** 看测试日志时，长停顿要和“这一刻第一次出现的画法”（淡掉、新纸片、新灯光 / 影子）对一对。
- 2026-12-24（上线候选 3 技术关，632c371..40bfcbb，结论：三件都过，没有必须改的代码）：
  - **编译**：go.mod / go.sum、web 和 frontadmin 的 package.json / lock 都没变，没有新依赖；本机低优先级 `go build ./...` 过、`go test ./internal/middleware/ ./internal/service/course/` 过。Go 只多引了标准库 math / sort / unicode/utf8，编译峰值不变。vite 只加了 `build.rolldownOptions.output.codeSplitting.groups`（Vite 8.4.1 / rolldown 认这个写法），构建内存不变（猜测，按改动量判）。frontadmin 这次一行没改。生产构建还没跑（看板第 ③ 件），跑完要看：`three-room-*.js`、`three-stage-*.js` 两块都出来了、`index-*.js` 不引 three-room、Room 块 gz 约 70 KB，数记进第 4 节。
  - **2 核 4G**：BodyLimit 只看 Content-Length、不读 body，开销可以不计；所有路由都在 /admin 组下，WebSocket 是 GET 不受影响；家长端 / 孩子端没有别的 JSON 接口会超 4 MB（上传都是 multipart）。countRoom 是 O(n²)、n 二十来个，只在生成 / 保存 / 导入核对时跑。提示词多约 700 字（约 400 token），生成接口照旧 170 秒超时，可以不计。数一数课 StoryLines 多 22 句短句（数字全站共用、只合成一次）。大故事课导入超过 1500M 时后端被重启、这次导入失败，但不会挤垮 MySQL（R3 最大导出文件仍没量到）。
  - **iPad**：舞台每帧新加的工作量读代码估 < 1 ms（猜测，没量到）：数一数 20 个签，每个签 box 两次 + hopPx，约 25 次投影；小手每个对全页纸片各 box 一次，约 30 × 11 次投影；hopCap 只在跳的那一下算。布景全进透明那一轮：不重编着色器（一做出来就 transparent，alphaTest 按比例缩、一直 > 0，不换程序）；布景多是 alphaTest 抠边卡片，iPad 上本来就吃不到隐藏面剔除，多出来的主要是混合，估计小（猜测）；双面的 forceSinglePass 反而少画一遍；排序 O(n log n)、几十个，可以不计。提醒光圈 renderOrder −1 写深度对性能没有影响。2D 书 compact 只在换页 / 缩放时算；FitText 只在字变 / 外框变时断行，共用一块画布。书屋 checkSettle 每秒最多一次，找不到停点记 settleMiss 不重复算；modelTop / modelSides 150 ms 缓存。
  - **学到的**：(1) 布景全部改透明前，先看它们原来是不是 alphaTest 抠边——是的话 iPad（TBDR）上的隐藏面剔除本来就失效，改透明多的只是混合；不是抠边的大块不透明背景才要小心。(2) 运行中改 `alphaTest` 只在“> 0 ↔ = 0”之间切换时才换着色器程序，按比例缩小、保持 > 0 是安全的。(3) 请求体上限用“路径白名单”时，白名单和路由要用测试钉住（bodylimit_test 已钉故事课导入，课本导入没钉）。
  - **可以等**（进书屋打磨小批，不挡上线）：(a) `StageView.placeMarks` 同一帧里 `d.box(x, false)` 没缓存，小手对每个提醒的纸片都把全页纸片重投一遍，改成和 `boxOf` 一样按 id 缓存；(b) `RoomScene.stopOk` 每个候选点都重读 `getBoundingClientRect`、重投所有家具框，家具框和候选点无关，在 `petSettle` 开头算一次传进去（96 个候选点 × 20 件家具 → 20 件）；(c) `sortPlush` 每帧遍历两遍毛绒，助手和镜头都没动时可以跳过；(d) 测试员拿候选 2 / 候选 3 同一页数一数（`count-3d-20`）比一次帧时间和舞台降档次数，确认布景走透明没让舞台掉档；(e) bodylimit_test 补一条课本导入 `/admin/course/book/import` 5 MB 照收。
- 2026-12-25（基线第 9 条计量方案，代码 1285308）：(1) 舞台 `engine.measure` 丢掉 dt > 0.25 s 的样本，云端 SwiftShader 一帧约 2 s，**云端舞台永远不降档**，“降档次数”在云端没有意义；要比 GPU 负担用“画完读一个像素”的 `gpuSync` 相对值。(2) 有按真实时间缓存的函数（modelTop / modelSides 的 150 ms），按 dt 连跑时几乎全命中，**要单独量“不命中一次多少钱”再按 iPad 帧率摊**。(3) Chrome 没跨源隔离时 `performance.now()` 约 0.1 ms 精度，小分项只看 N 帧总和 / N。(4) 比两个版本要在同一次 Actions 里交替跑，旧版本没有新钩子就从外面包它的方法，不要给旧提交补代码。
- 2026-12-25（书屋 / 舞台计量第 1 轮结论，5.2）：(1) **云端 SwiftShader 只看得见“填像素”**：阴影冻住、阴影 1024 的 gpuSync 都不变，pr 按像素数几乎线性。draw call 和阴影那遍的价钱在云端要看 **render 的 CPU 时间**（three 发命令），它跟 draw call 数走（云端约 6 µs / 次）；判据只写 gpuSync 会漏掉这一侧。(2) **three 0.170 先画阴影图、再 `info.reset()`**，autoReset 下 `info.render.calls` 不含阴影那遍，要量全数得关 autoReset、每帧开头自己 reset。(3) **“占一帧 JS 的百分比”在总数很小时没意义**，判据要带绝对值下限。(4) 用 `kit.mat` 这类“每次 new 材质”的小积木搭的静态场景（院子），网格数就是 draw call 数，而且全投影的话阴影那遍再翻一倍；静态的按材质样子合批，交互只认 `userData.part` 的就不受影响。(5) 运行中第一次出现的材质（提醒光圈）要预热；画进自己 RenderTarget 的（舞台 PaperPost）**不要用 `renderer.compile`**（色调映射 / 色彩空间跟着当前 RenderTarget 进程序 key，编出来的不是那一份），改成第一帧带一个 `colorWrite: false, depthWrite: false` 的同款材质一起画；直接画到画布的（书屋）用 `compileAsync`，它连看不见的东西也编。
- 2026-12-25（数一数第 1 轮可以等 (2)，runner guard / until 摘 aborts，看的是 1285308 的 `web/src/book/lessons/runner.ts` 232～290 行）：**认可，结案**。guard 等完（成功或失败）就按引用从 aborts 摘掉自己；interrupt 先把整张表换成新数组再逐个调，被打断后底下那个 promise 晚到时在新表里找不到自己，不会误删别人；until 里 watch 带 immediate 当场成立时，stop 还没赋值，靠 queueMicrotask 在 push 之后再停 watch、再摘，顺序对。现在 aborts 里只剩正在等的那几个，帮着数 20 个不再堆 260 个。
- 2026-12-25（上线候选 4 技术关，40bfcbb..b9d245d，结论：通过，没有挡上线的；3 条低优先级可以等）：
  - **编译**：go.mod / go.sum、web 和 frontadmin 的 package.json / lock、vite.config、deploy.sh 都没变，没有新依赖。后端只加了本机用的命令行 `story-export`（只引标准库 encoding/json、flag、os），线上不会跑到，编译峰值不变。本机用干净的 b9d245d（git worktree）编：`go vet ./...`、`go build ./...` 过；web `vite build` 两次都过，frontadmin `vue-tsc --noEmit` + `vite build` 两次都过；两次产物大小一样（文件哈希每次都变，因为 `__BUILD_ID__` 打进了 index）；构建内存没量，按改动量判断不变（第 4 节有分块数）。生产包里没有 `frameProf` / `__prof` / `__roomRun` / `__room` / `__lesson` / `__helper`，也没有 `T:recentre` / `T:tag-stuck` / `T:program+` / `T:fit`；只剩 `RoomScene.progWatch` 这个方法体（约 1 KB，生产里没人调用）和 `fitEst` / `fitPlan` / `tierLog` 三个空字段。
  - **舞台每帧**：`planTags` 每 100 ms 跑一次：每张纸片做一次 `box`（投影 3 次），每张翻盖做一次 `openRect`（摆到立好、翻到最开，`Box3.setFromObject` 十来个网格，投 8 个角，子树 `updateWorldMatrix` 两遍）。读代码估算 iPad 上一次 < 0.5 ms，摊到每帧 < 0.1 ms（猜测）。头顶 5 个位置算 cost（面积乘加），只在签名变了、并且稳住 0.3 s 以后跑，量级是名字牌数 × 5 × 纸片数，几百次乘加。`fitFor` 每页一次（每张纸片二分 ≤ 20 次，外层再迭代三遍）；`extentIn` 每页一次。这些都可以不计。
  - **“临时摆一下再摆回”**（`openRect` 摆到立好、翻到最开；书屋 `warmSoon` 把门摆到半开 / 全开）：改、量或编、摆回都在同一个同步块里做完，中间没有 await，也不画帧。`openRect` 摆回用 `p.open(p.openK)` 加原来的 pivot 角（含风吹）。`applyOpen` 改的所有东西——墙和屋顶的位置 / 透明度 / depthWrite、门面 visible、artShut（地上插画显不显示，全文件只有它管）、facadeShadow（投不投影）、斜屋檐、look、zoomBase、pitch——都只由 `open` 算出来，所以摆回 = 原样。唯一的副作用是 `markShadow` 让阴影图多画一次。
  - **回正 `placeNow` 和走路、提醒冲不冲突**：非 instant 路径里，回正在这一页的走位、起立都等完以后才做，这时 `StageView.go()` 还占着 busy，讲课步骤没开始，打断不了走路；提醒光圈每帧跟着纸片的 x / z 走（`engine.step`）。instant 路径里，`resetItems` 本来就在同一个同步块里把所有纸片 `placeNow` 一遍；镜头是瞬间到位的，回正紧跟着同步做完，不会 await。
  - **可以等**（不挡上线，进下一批）：(a) 书屋“程序数一变就再暖”没有次数上限，每次再暖要 3 遍 `compileAsync`（每遍都要遍历全场景，给每个材质算一次程序 key，命中缓存也照样遍历）再加 2 遍 `scene.updateMatrixWorld()`（compile 用不到世界矩阵：灯光只用 `setupLights`，不用 setupView，读 three 0.170 `WebGLRenderer.compile` 确认）。要是哪个材质会周期性 dispose / 新建、让程序数来回变，就会每 0.5 s 暖一次。改法：每次 setLayout / setDyn / setPet / applyLight 之后，由程序数触发的再暖最多 2 次；两遍 `updateMatrixWorld` 删掉；DEV 下 `prof.count('warm')`，测试员在 R1 站定 600 帧里核一次 warm 是 0。(b) `enter()` 现在要 await 到镜头停好（`recentre` 最多等 10 s）才返回，换页的 busy 跟着变长。按 camSpeed 2.6 推算：目标挪 10 个单位约 2.4 s 才进 0.02，起立约 1.6 s（10 张），讲解大约晚开始 0.3～1 s（推算，没量到）。回正其实只用目标镜头（`extentIn`），可以起立完就当场回正；只有名字牌要等真镜头停好，就把“等镜头 → layoutReady = true”放到后台跑（不 await），换页节奏就和原来一样。这条要不要做交项目经理 / 产品定。(c) `progWatch` / `progNames` 挪进 devRun，或者方法体开头加 `if (!import.meta.env.DEV) return`；`planTags` 重选时读的 `hostRef.clientHeight / clientWidth` 改用 `engine.viewH / viewW`。
  - **学到的**：(1) 为了量 / 预编临时改场景时，要在同一个同步块里改完、摆回，中间不能 await；被改的状态要是某一个变量算出来的，摆回就调同一个函数（`applyOpen`），别一项项手工还原。(2) **自己触发自己的循环**（“程序数变了 → 再暖 → 程序数又变”）一定要有次数上限，不能只靠“最后会收敛”。(3) 只有某一个 UI（名字牌）要等的东西，别放进 `enter()` 的 await 链里，不然整个换页节奏都被拖住；让它自己置一个 ready 标记，由那个 UI 去等。(4) 本机 CPU 被别的会话的 normal 优先级进程占满时，`start /low`（idle）的构建会饿到几乎不动（8 分钟 npm 只拿到 0.4 CPU 秒）。这次改成 `start /belownormal`，并且直接跑 `nodejs_wheel\node.exe`，绕开 python 包的 node / npm 那层壳；依然低于 normal，只是不会饿死，web 构建 8～15 s。
- 2026-12-25（候选 4 补判两件，代码 adda42b，读代码，没跑构建）：
  - **书屋开门还现编 3 个程序（41 → 44，差在第 34 段 = 点光源 0 → 2 盏）：不挡上线**，记进部署后 iPad 检查。理由：现在线上开门要现编 12 个，候选 4 降到 3 个；iPad 上估计在开门动画（约 1.1 s）里顿一下，0.06～0.2 s（猜测，每个 MeshBasic 一类的程序编译加链接估 20～60 ms）。只在进屋那一下出现，不会越用越卡。
  - **为什么 compileAsync 预编不到（猜测，读 three 0.170 和 artCard 推的）**：(1) T:prog-diff 的名字是空的，因为 `program.name` 取的是 `material.name`，不是材质类型。程序 key 开头是 shaderID，接着是 defines（每条占 2 段），然后是参数。“第 34 段”就是 numPointLights，说明这 3 个**没有 defines**：是 MeshBasic / Lambert / Sprite 这一类，不是 MeshStandard（Standard 有 define STANDARD，灯数在第 36 段，5fb006a 以前那 12 个里就有第 36 段的）。(2) 插画家具卡片正是 MeshBasic，并且是**图读完才设 `mat.map`、`needsUpdate`**（`artCard.buildArtCard` 的 loader 回调），设完 key 就变了（多了 map 那几段）。地上那些插画家具关着门时 `visible = false`，一帧都不画，所以程序数不会变，“程序数变了就再暖”这条就不会触发。如果这几张图是在最后一次暖之后才读完的，带 map、2 盏灯的那一份就没人编，到开门第一次画时才现编。(3) 照这么说，挂墙的插画卡片要是先读完、触发过一次再暖，同 key 的那一份应该已经编过了，所以也可能是开门时才新建的东西（助手进屋换的样子、便签等）。要靠 DEV 钩子确认：开门新编的程序要记下是哪些材质（`renderer.info.programs` 只有 key；可以在 `setInside` 前后把场景里每个材质的 `properties.get(m).currentProgram` 对一遍，打印 `material.type` 和它挂在哪个节点 / slot 上）。
  - **候选 5 改法**（钩子确认是插画卡片的话）：`buildArtCard(def, onFail, onReady)`，图读完调 `onReady`，`RoomScene` 在里面 `warmSoon(300)`。几行代码，不加新依赖。
  - **da3861f（名字牌等 layoutReady 摆好，没摆好就清掉计划、收起来；摆好后新出来的纸片最多等 1.5 s）：不挡，没变卡**。每 100 ms 的开销和 b9d245d 一样（box 和 openRect 都还是在判 layoutReady 之前算）。可以等：(a) 把 `!d.layoutReady` 的判断挪到算 box / openRect 之前，没摆好那段时间就不白算了；(b) 原来 planTags 有 10 s 兜底，这次去掉了。现在只要 `enter()` 中途抛错，或者一直不 resolve，这一页的名字牌就永远不出来。建议在 planTags 里留一个“换页后超过 12 s 还没摆好就照样选”的兜底，或者在 director 里把 enter 包一层 `try … catch`，出错时也置 `layoutReady = true`。
  - **adda42b（RECENTRE_MOVE = false，回正只在 DEV 量）：不挡，生产更省事**。生产不调 `recentreNow`，不再有 `extentIn` 和 `placeNow`，“回正打断走路 / 提醒”这类风险整个没了；`fitShift` 一直是 0，`toW` 不受影响。DEV 量了也不挪，截图摆法和生产一样。生产里 enter 还是要 await 镜头停好（最多 10 s），这就是上次的可以等 (b)，进候选 5。
  - **学到的**：(1) `renderer.info.programs` 里的 `name` 是 `material.name`（多数是空的），**看不出是哪种材质**。找“谁在现编”要在材质那一侧记，不能只比程序 key；key 里灯数落在第几段可以倒推有没有 defines，从而分出 Standard 和 Basic 这一类。(2) **按“程序数变了”触发的预编，覆盖不到看不见的东西**：东西藏着就不画，它的材质 key 变了（贴图后到、换 define）也不会让程序数变。会在藏着时改 key 的地方（贴图回调、换装扮），要自己调一次预编。
- 2026-12-25（补评审：另一个会话做的“核对 / 今天我学会了”这一批，工作区未提交，读代码，没跑 go test / build）：**不挡候选 5**。改 1 行前端（下面第 1 条），另外 3 条低优先级。
  - **新接口和 2 核 4G**：3 个接口都挂在 /admin 下，要 manage 权限，请求体 4 MB 上限照旧管着。
    - `CourseStoryLearned` 只读一行。
    - `LearnedSave` 是读一行、在内存里改 JSON、`checkStory`、写回一行。
    - `LearnedDraft` 调大模型，单次 2 分钟超时，llm 层的重试也在这 2 分钟里，外面最多 2 次，合计 ≤ 4 分钟，在 Nginx 示例的 300 s 以内，符合第 3 节（超时、重试 ≤ 2）。
    - 排声音队列有两道闸：`r.Confirmed == 1`，加上 `tts.CosyReady`（2 s 超时探 /health，结果缓存 30 s）。线上没装 CosyVoice（deploy.sh 不装，config 示例写明了线上不开），探测失败就不排。`StartBatch` 一本书同一种任务只起一个进程（runningBatch），`batchVoices` 用 `tried` 记过的课不会反复重试，所以 `synthStory` 改成“有一句失败就返回错误”不会造成循环。
    - `RecheckStories` 只有命令行用，没有接口能调到。
  - **`WHERE id = ? AND script = ?` 做并发保护**：先按主键定位到一行再比较整段文本，不会扫表，MEDIUMTEXT 也能用 `=` 比。有两点要知道：
    - (a) 比较走列的排序规则。utf8mb4 默认（8.0 是 0900_ai_ci，5.7 是 general_ci）**不分大小写、不分重音**，拼音的 ā 和 a 会被当成一样。所以“只改了大小写或声调”的并发修改会漏检、被盖掉。反过来不会误报冲突。
    - (b) 一条 UPDATE 里新旧脚本各带一份，几十 KB 的脚本就是双份，可以接受。
    - 判断 0 行的写法是对的：modified_on 每次都变，没改动时也不会误报；go-sql-driver 默认按“实际改了几行”算。
    - 想要精确又省流量：`Where("MD5(script) = ?", md5Hex(r.Script))`（按字节比，只发 32 字节），或者 `script = BINARY ?`。用 modified_on 当版本号也行，但它是秒级的，而且要求所有写入的地方都更新它，现在没有保证。[低]
  - **[中] 前端超时**：`frontadmin/src/api/course.ts` 里的 `draftStoryLearned` 用的是 axios 默认的 30 s。大模型一慢，前端就先报“超时”，后端还在跑；管理员再点一次，就是两份调用、两份花费。改法：`post(..., { id }, { timeout: 270000 })`，和 organizeBook 一样单独给，要小于 Nginx 的 300 s。不影响服务器稳定，但改一行就能避免白花钱，建议在候选 5 之前改。
  - **语音服务时限**：
    - 后端每句最多等 11 分钟（`tts/cosy.go`）。服务那边从收到请求算 10 分半，其中包括排队等锁的时间；每个种子最多 min(150 s + 3 s × 字数, 5 分钟)，最多 3 个种子。服务一定在后端放弃之前回话，留了 30 s 余量。这样配合是对的。
    - 两条合成链同时跑时，锁让 cosyvoice.cpp 一次只跑一个，CPU 一直是 `COSY_THREADS`（默认 2）个线程，不会因为两条链翻倍。代价是：一句卡满 10 分半时，另一条链等着的那一句会没时间合成、直接失败。这一句现在会报“有 N 句没合成出来”，再跑一次就补上了，可以接受。
    - [低] 等锁把时限耗完、一个种子都没试时，`lastErr` 是 nil，`synth` 返回 `(nil, nil)`，服务回 200 空内容，还打一行“合成一句”。后端 `len(data) == 0` 会当成错误，不会存进空声音。但应该明确返回错误，例如“排队等了 N 分钟，没时间合成了”。
    - [低] 服务没用 `r.Context()`：后端放弃、或者点了“停止”以后，服务还会在锁里合成到时限，让另一条链多等。改法：把请求的 ctx 一路传到 `synthOnce`，用 `exec.CommandContext`。
  - **线上能不能跑合成：不能**。CosyVoice 3 0.5B F16 跑一句要占满 2 线程 30 s～5 分钟，整本书要连着跑几小时，模型常驻约 1 GB 以上（猜测，没量）。2 核 4G 上还有 MySQL、后端、语音服务（约 1.2 GB），会把 CPU 和内存都挤满。现在靠“deploy.sh 不装 + 探不到就不排”挡住，够了。**规则：CosyVoice 只在做故事课的电脑上装，线上不装；以后要在线上合成必须先过架构师**，那得换带显卡或单独的机器，要花钱，问用户。
  - **请项目经理 / 产品知悉**（不归架构）：在**生产后台**改“今天我学会了”，因为线上没有 CosyVoice，新写的句子没有声音。应该在本机改、合成，再导出导入。要不要在生产后台禁掉或提示，交产品定。
  - **学到的**：(1) 拿“整段文本相等”做乐观锁时，`=` 是按列的排序规则比的，默认 utf8mb4 不分大小写和重音，要么按字节比（`BINARY` / `MD5`），要么用版本号。(2) “从收到请求算起的总时限”要连排队时间一起算（这次做对了）；同时要防“一次都没试就走到 return”时返回 `(nil, nil)`，这种循环的出口一定要带一个非空错误。(3) 前端调大模型的接口要单独给 timeout（小于 Nginx 的 300 s）；axios 默认 30 s 会让后端白跑一趟，还会诱发重复点击。
- 2026-12-25（书屋开门还现编 3 个，测试 c5-r18 897cc6a 的 T:door-mats 是空的，读 three 0.170 源码判断）：**判断是阴影那一遍用的 three 内部深度材质**，确定程度较高，但还要实测确认。不挡候选 5。
  - **为什么是它**：
    - (1) `WebGLShadowMap` 画阴影图用的是自己内部的 `_depthMaterial`（MeshDepthMaterial），以及按需 clone 出来的变体（`getDepthMaterial`：带 map + alphaTest、按 shadowSide 等），这些都不在场景树里。所以 `compile` / `compileAsync` 编不到，T:door-mats 遍历场景也找不到。
    - (2) 阴影那一遍走的是 `renderBufferDirect → setProgram → getProgram`，用的是**当时这一帧的灯光状态**，而 `numPointLights` 对所有材质都进程序 key（WebGLPrograms 第 320 / 452 行），深度材质也一样。门一开，两盏落地灯露出来，下一次画阴影图时深度材质就按 2 盏灯拿新程序。
    - (3) MeshDepthMaterial 没有 defines，灯数正好落在第 34 段；`program.name` 取的是 `material.name`，所以名字是空的。三条都对得上。
    - 测试员猜的“点光源阴影”不对：落地灯的 `PointLight` 没开 castShadow，投影的只有太阳（DirectionalLight），用的是 `_depthMaterial`，不是 `_distanceMaterial`。所以“关掉点光源投影再开门”查不出东西。
  - **查法（只用这一种，不用改代码）**：开门前 `__room.shadowMode = 'frozen'`，然后开门，记 programs：如果开门过程中新编 0 个，再把 shadowMode 改回 `'auto'`，画一帧，记到 +3，就坐实了。开发那边“打出那一帧正在画的物件”不用做：three 在画每个物件时没有便宜的钩子可以挂，而且这次答案已经能用 shadowMode 分出来。
  - **改法（确认以后，进候选 5 或 6）**：**让落地灯的 PointLight 一直“看得见”，关门时用亮度 0 代替藏起来。**
    - 现在关门时藏的是整个插画家具的 obj（`artShut` → `n.obj.visible = false`），灯是 obj 的子节点，跟着被藏了，于是程序 key 里的灯数在 0 和 2 之间来回变。
    - 改成：artShut 只藏卡片那几个网格（obj 底下除 `n.light` 以外的子节点），obj 和灯一直 visible；`applyGlow` 的亮度再乘上 `artShut ? 0 : 1`（`applyOpen` 里 artShut 变了的时候调一次 applyGlow）。
    - 画面和现在一样：原来藏起来的灯本来就不照亮任何东西，现在是亮度 0，效果相同；白天亮度本来就是 0。
    - 这样从第一帧起灯数就固定是“布置里有几盏落地灯”，场景里的材质和阴影深度材质都按这个数编，开门不会再现编；`warmSoon` 里“把门摆到半开 / 全开各编一遍”也可以删掉，正好把上次可以等 (a) 的开销省了。
    - 代价：关着门时（院子里），Standard 材质每个像素也要多算 2 盏亮度为 0 的点光源（three 不跳过亮度 0 的灯），估计 GPU 多 ≤ 3～5%（猜测）。改完用 5.1 的 R3 画图跑对比 gpuSync（≤ 1.05 合格）。
    - 布置里加减落地灯时灯数会变，阴影深度程序会在下一次画阴影图时编，这发生在摆家具的时候，不在动画里，可以接受。
  - **不推荐的备选**：在一帧里先把门摆到半开、用 1×1 的 scissor 让 `renderer.render` 带着阴影那一遍画一次、再摆回去，最后正常画。这样确实能编到，但每次深度材质的变体一变就得重来，还要多画一整遍（CPU 3～6 ms），比固定灯数绕。
  - **学到的**：(1) `compile` / `compileAsync` 只编场景里的材质，**阴影深度材质、后期全屏材质这类 three 内部的材质编不到**；它们的 key 一样跟着灯数等全局状态变。(2) 想让运行中不现编着色器，最稳的办法是**让进程序 key 的全局状态（灯数、有没有雾、阴影开关）在整个页面里不变**：要关的灯用亮度 0，不要藏起来，也不要移出场景。
- 2026-12-25（开门现编第 2 轮，2c615ca“落地灯一直在、关门时亮度 0”，测试 c5-r20 7340194）：**定 (c)：把 2c615ca 退回，改成“预编时带阴影那一遍真画一次”**。不放宽到 1.08。
  - **数怎么读**：
    - 2c615ca 以后院子里灯数从第一帧起就是 2，Standard 材质每个像素都多算 2 盏点光源。gpuSync 是 1.078，比我估的 3～5% 高；云端是软件渲染，按像素算的东西会显得更贵，iPad 上会小一些（猜测）。
    - 程序总数 44 → 32（不再有 0 盏和 2 盏两套），说明灯数确实固定住了。
    - m-door 的 29 → 32 是那 3 个阴影深度程序**还没在院子里编到就开门了**（测试员的判断对），不是改法没生效。
    - 项目经理问的“上级藏着”：关门时只有插画落地灯的 obj 被 `artShut` 藏起来，3D 家具从来不藏，屋里的东西是被门面挡住的，不是藏起来的。原来灯就是跟着 obj 被藏、才不算数；2c615ca 让灯露在外面，于是院子里也算数了。这正是那条改法的本意，代价就是上面那 7.8%。
  - **为什么不选 (a)**：每帧都多 8% 的 GPU（iPad 上体现为耗电、发热），只换来“每次打开页面后第一次开门”少顿一下（0.06～0.2 s），不划算。夏夜院子 3D 现在只有舞台的 0.41（5.2），离掉帧还远，所以也不挡：要是 (c) 一轮没成，就退到 (b)，记进部署后 iPad 检查。
  - **(c) 的做法**（`web/src/room/RoomScene.ts`）：
    1. 2c615ca 的灯光部分整段退回：灯还是挂在 obj 下面，跟着 artShut 藏起来；院子 gpuSync 回到 1.0。
    2. `warmSoon` 在 compileAsync 之后，置 `this.shadowWarm = true`。
    3. `frame()` 里 `if (draw)`、正常 `renderer.render` **之前**（同一个 rAF 里，所以这次多画的不会被显示出来）：如果 shadowWarm 为真，就：
       - 记下 `saved = this.open`，`this.open = 0.5; this.applyOpen()`，让灯露出来；
       - `renderer.getViewport(v)` 记下原 viewport；
       - `renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1); renderer.setViewport(0, 0, 1, 1)`；
       - `renderer.shadowMap.needsUpdate = true; renderer.render(this.scene, this.camera)`，阴影那一遍按 2 盏灯拿深度程序；主画面只画 1 个像素，用的是已经编好的程序；
       - 还原：`setScissorTest(false)`、`setViewport(v)`、`this.open = saved; this.applyOpen()`、`markShadow()`、`shadowWarm = false`。
       - 接着正常画这一帧：`autoClear` 会把整块画布清掉重画（scissor 已经关了），那 1 个像素看不出来。
    4. 门开着时 warmSoon 本来就按 k = 0 编，这里对称地摆到 k = 0（灯被藏，0 盏），就能编到“出门”那一套。
  - **代价**：每次 warm 多一遍 CPU 画（约 3～6 ms，发生在进屋后、改完布置后，不在动画里），GPU 只多画 1 个像素和一张阴影图。阴影深度的变体跟“哪些东西投影”有关，换布置后会再走一次 warmSoon，正好重做。
  - **验收**：m-door 和 m-door-late 开门都新编 0 个；院子关门 gpuSync 新 / 旧 ≤ 1.02；frozen 法照旧做一遍（这次开门前应是 0 盏灯的那一套）；截一张 warm 之后第一帧，看没有闪。
  - **学到的**：(1) “让全局状态不变”能免掉现编，但要先算一算它让**每帧**多了什么：灯数固定为 2，就是每个像素都多算两盏灯，比“偶尔现编一次”贵。一次性的卡顿和每帧都有的开销，要分开比。(2) three 内部材质（阴影深度、后期）要预编，只能真画一次。放在正常那一帧前、同一个 rAF 里画，用 1×1 的 scissor / viewport，画面不会闪，GPU 也几乎不多花。
- 2026-12-25（候选 5 剩下两条长任务，测试 c5-r22 579ea5b；读代码判断，没量到）：**都不挡**。各给一个测试查法和一个可以等的改法。
  - **(1) 开门过程中还有一个 7.3～7.6 s 的长任务（r21 是 14.6 s）**
    - **判断（猜测，可信度中等）**：主要是**贴图上传**，不是阴影图。
      - 开门那几帧阴影每帧重画，在云端是每帧约 2 s，会连成好几帧，但不会变成单个 7 s 的任务。
      - 关门时被藏的地上插画家具，第一次被画的那一帧，three 才把它的贴图上传到 GPU（解码 + texImage2D + 生成 mipmap）。插画是 1024 级别的 webp，十几张，在软件渲染下按像素算，要好几秒。
      - (c) 的“预编时真画一次”会在 k = 0.5 时把当时已经读完的插画顺手传上去，所以从 14.6 降到了 7.3；剩下的是在那次预编之后才读完的图。
    - **查法**：T:tr-door 里加记开门前后的 `renderer.info.memory.textures`。开门过程中这个数变多，就是贴图上传，坐实。
    - **iPad 上**：估计还剩 0.05～0.15 s 的顿（猜测），和已经修掉的现编着色器差不多大，值得顺手改。
    - **改法（[低]，候选 6 也行）**：插画卡片的图一读完就上传。
      - `buildArtCard(def, onFail, onReady)`：loader 回调里设完 map 之后调 `onReady(tex)`。
      - RoomScene 在 onReady 里 `this.renderer.initTexture(tex)`（three 0.170 有这个方法），立刻上传，不用画出来；再顺带 `warmSoon(300)`（就是第 7 节 12-25 学到的第 (2) 条：藏着的东西 key 变了，要自己去暖）。
      - 图是陆续读完的，上传也就分散在进书屋后的几秒里，不会集中在开门那一下。
  - **(2) 换页建新纸片（`director.make` 循环）在云端 8.5～12.2 s**
    - **量到的（我量的图片尺寸）**：
      - 纸偶孩子每个零件只有 104 × 264 ～ 356 × 352（约 0.03～0.12 Mpx）；
      - figures / schoolyard 最大 1252 × 248、1096 × 628，中位数 0.11 Mpx；
      - 字卡、翻盖的画布是 420 × 300。
      - `imageCard` 每张卡大约 25 次画布操作（rim 那段 12 次叠画加 2 张 band 画布、纸纹 multiply、两张纯色面）和 **1 次 `getImageData` 整张读回**；画布最大到 1024 × printK（= 2，也就是 2048），但这些图都比这个小，不会被缩。
    - **判断（猜测）**：按这些尺寸，JS 里逐像素算的量在 iPad 上一张卡 < 1 ms。云端这 10 秒左右，多半是无头 Chrome 的 2D 画布走 GPU 加速、而那个 GPU 是 SwiftShader 软件模拟：每张卡的 `getImageData` 都要等 GPU 进程把手上的活干完再读回，而 GPU 进程同时还在画 WebGL 那一帧，那一帧的耗时随页面宽度变，所以 make 的时间也跟着页面宽度变。数一数那课 20 张卡只要 1.1 s，说明不是“卡多就慢”。
    - **查法**（测试员，不用改产品代码）：
      - 在 `__go` 之前把 `HTMLCanvasElement.prototype.getContext` 包一层，2d 的一律加上 `willReadFrequently: true`（逼画布走 CPU），再量 make。要是降到 1～2 s 级别，就是上面说的读回等待，云端特有，iPad 上会小得多。
      - 另外请开发加一个只在开发服务器上的 `T:make-card {id, kind, ms}`：每张卡建了多久，看是哪一类卡慢。
    - **iPad 上**：估计 make 一整段 0.1～0.3 s（约 30 张卡，每张 2～5 ms 的画布操作加一次读回，猜测），加上第一帧上传约 90 张小贴图 0.05～0.1 s。这时候刚倒完旧纸片、新纸片还没立起来，**但镜头还在移过去**（setShot 在 fall 之前，镜头要约 2.4 s 才停），所以 iPad 上看到的是镜头平移顿一下。
    - **值不值得改：可以等（[低]），先看上面查法的结果。** 要改的话按便宜程度：
      - ① make 循环按时间切片：每帧最多建 8 ms 的卡，然后 `await` 一个 rAF；建好的卡顺手 `engine.renderer.initTexture`，把上传也摊开。总时间不变，但镜头不顿。
      - ② 给纸偶孩子、人物卡做“同一张图、同样参数”的画布缓存：只缓存画布，**不共享 texture / material**，因为 `engine.remove` 会 dispose 它们，见第 7 节 12-23。
      - 不建议改 paperkit 的画法本身。
  - **学到的**：(1) three 的贴图是**第一次被画的时候**才上传的，藏着的东西就会把上传拖到它露出来那一刻。要提前，就用 `renderer.initTexture`，或者趁预编时真画一次。(2) 云端无头 Chrome 的 2D 画布跑在 SwiftShader 上，`getImageData` 读回要和 WebGL 抢同一个 GPU 进程，耗时会随页面大小变，**不能按比例推到 iPad**；要判断是不是这个原因，用 `willReadFrequently: true` 做对照。
- 2026-12-25（候选 5 技术关，拟定号 3659b64，范围 adda42b..3659b64 的 web/src、frontadmin/src、backend、voice；读代码判断，本机 CPU 77% 没跑构建，web/dist 是 12-24 的旧包没法 grep）：**不挡**。核对 / 今天我学会了这一批、开门 (c) 以前评过；上次的 [中]（draftStoryLearned 超时）已改成 270 s。
  - **新走法关着时，老路径不变（读代码确认）**
    - 孩子端 `PetActor`：`newWalk = playOn()` 默认 false，走 `stepTo`，`gait` 传 undefined；多出来的只有 `this.v = 0`、`wasWalking` 两次赋值。`placeDots` 只在 `testDots(true)` 之后才跑。
    - `plush.placeFeet(null)`（后台和孩子端每帧都跑）：footOff 一直是 0、footLift 0、footYaw 从 0 往 0 收，走到 `continue` 分支，只把脚的 x / z 写回原位、rotation.y 写 0。老代码没有别处改脚的 x / z / rotation.y（脚的位置只在建模时 `g.position.set(side*0.44, 0, 0.2)` 设一次，换形象重建也是同一个值），所以画面逐位不变；每帧多 2 只脚 × 几次赋值，量不出来。footHome 第一次调用时取，和建模值一样。
    - 开着（?play=1）时每帧多一次 `inner.updateWorldMatrix(true,false)` + 一次矩阵求逆 + `stopDist` 按路线点数循环（直线路线几个点），都是零分配（复用 _v1 / _v2 / _inv），估计 < 0.05 ms（猜测）。给孩子开之前请测试员用 `__roomRun` 比一次开 / 关的 JS 帧 p95。
    - `RoomScene.placeCamera`：testZoomK 为 0 时 `zoomBase * (0 || 1)`，和原来一样。
  - **开发钩子**：`__roomPause / Step / Resume` 和 devRun 的动态 import 都在 `import.meta.env.DEV` 块里，生产包不会有。`T:enter-step` 的 `mark` 是 `DEV && console.warn(...)`，生产短路，JSON 不算。`PetActor.testDots / feet`、`PlushPet.feet`、`RoomScene.testZoom` 是公开方法，生产里留着当死代码（约 1～2 KB，猜测），只有 `__room`（DEV 才挂）能调到，不调就不建材质、不分配。`trial.ts` 的 `?play=1` 是产品开关不是钩子，生产里本来就要能开。
  - **回正提前（RECENTRE_MOVE = true，prefit）**：进页时同步做一次，`extentIn(ids, shot, at)` 临时把纸片摆到目标位置、立好、合上量完马上摆回去，中间不画（同一段同步代码里）；`open(k)` 只改转轴角度。每页 ≤ 30 件 × traverseVisible + 8 次投影，boundingBox 每个几何体只算一次，iPad 估计 < 1 ms（猜测）。走路的在 prefit 之后才 `walkTo(pl.home)`，走到挪好的位置，顺序对。`layoutReady` 只在 `cur === sp` 时置真，换页打断不会把下一页的标记提前打开。
  - **光圈按底边宽（15d550d）**：`baseHalfWidth` 只在 `focus` 建光圈时算一次，存在 ringHW，删光圈时一起删；每帧只多查一次 Map。光圈没有上限（宽翻盖的圈会很大），一个透明面片的填充量，对性能无所谓；大小归设计总监看。
  - **后台只看不改（b41a3d6）**：前端按 `cosyReady` 藏按钮，后端 save / draft 也拦。`CosyReady` 有 30 s 缓存，没缓存时最多探 2 s（持锁），只有后台点才触发，不碍事。用 `r.Context()` 探测、请求被取消会把 false 缓存 30 s，是 12-25 已记的低项，可以等。
  - **核对：选项要有字（77416eb）**：`hasWords` 逐字符判断，纯 CPU，O(选项长度)，没有新依赖、新表。
  - **没量到**：生产包实际内容（候选 5 低优先级构建时请顺手 grep：`__roomPause`、`__roomStep`、`roomRun`、`T:enter-step`、`frameProf`、`__room` 应为 0；`testDots`、`testZoom` 会在，是死代码）；frontadmin 这次没跑 vue-tsc（`damp` 在 plush.ts 第 331 行，类型上看不出问题）；新走法开着的帧耗时。
  - **学到的**：(1) 每帧都跑的新函数，“关着时”要逐条确认写回的值和老代码一模一样（这次是脚的 x / z / rotation.y 老代码从不改，写回原位等于没写），而不是只看“有没有 if 包住”。(2) 量完要“摆回去”的临时改姿势（extentIn、baseHalfWidth）只要在同一段同步代码里完成，就不会被画出来；一旦中间有 await 就会闪。
- 2026-12-28（候选 6 架构关：试玩开关开 / 关帧耗时，测试员 art-work/review/test-perf-play-1228.md，代码 f1b1237；我读了 ball.ts / RoomScene 玩球那几段和 3659b64..f1b1237 的舞台光圈改动，没跑构建、没量）
  - **① 试玩开关后面的东西：过。** 一帧 JS p95 ≤ 3.3 ms（预算 4），没有 > 16 ms 的帧；开 / 关差 ≤ 0.13 ms，比两遍之间的波动还小；程序数一直 44，draw call、三角形开关一样。皮球每帧 pet 均值 0.10～0.20、p95 0.2～0.3，在 8.2 的“均值 ≤ 0.5、p95 ≤ 1”里。敲屏幕、睡觉、皮球、新走法都在 `playOn()` 后面（useHelper 的 gagCommon / napWhy 第一条就是 play-off），孩子默认碰不到。
  - **② 开始玩球那一帧的尖子（pet 单帧 10.8 / 14.7 ms）：记已知，试玩开关默认打开之前必须修，不挡候选 6。**
    - 读代码判断（猜测，没分项量）：主要是**射线**，其次是**每次重建挡板**。
      - `kickDirs(look = true)` 16 个方向每个最多 2 次 `ballSeen`，每次是一整次 `hit()`：对 nodes、shell、house、petHouse、yard、助手整组递归求交。three 的 Raycaster **不跳过藏着的东西**，在屋里时院子、外墙也一样逐网格测。`start()` 里 `pick` → 不近时 `nearPoint` → 再不行 `alongRoute`，三处各调一次 kickDirs，一帧最多约 96 次射线。
      - `ballRects` 每次调用都重建（blockers + 家具两两找窄缝），`canKickFrom` 每个候选、每个距离都调一次 `kickDirs(look = false)`：几十次 × 16 方向 × 60 步 × 几十个框。
    - **最省事的改法**（按顺序做，做完前两条量一次）：
      1. `ballSeen` 不走 `hit()`，单独一次射线只对“看得见的名字牌 + 地上非 flat、非皮球的家具 obj”求交，取第一个；不测 shell / house / yard / petHouse / 助手。判断规则不变（第一下碰到的是挡着的家具或名字牌就算看不见）。
      2. `ballRects(n, mx, mz)` 按帧缓存：键 = 帧号 + 球的位置 + mx / mz，家具变了（布置改了、球被挪）自然换键。`blockers(R, skip)` 同样按帧缓存。
      3. 开发服务器加 `prof.lap('path')`（包住 start / plan / pick / trapPlan）和 `prof.count('ray')`，测试员按 plan-perf 的玩球段量。
      4. 前两条做完还超，再把 `start()` 拆成两帧：这一帧只 `pick(WALK_MAX)`，查不到下一帧再 `nearPoint` / `alongRoute`；或者 kickDirs 的 look 检查改成按得分顺序、凑够 3 个就停。
    - **目标**：`__roomRun` 的 JS 跑里，玩球任何一帧 pet 那一项 ≤ 4 ms，单次决定（start / plan / pick）的 path ≤ 2 ms（8.2），一次决定的射线 ≤ 32 次。
  - **③ 补测**：敲屏幕、睡觉在开关后面，**候选 6 不用补**；开关默认打开之前，在 plan-perf 里用 force 各叫起来一段：每帧 JS、programs 仍是 44（睡觉的 Z、碎玻璃不新编）、敲屏幕那段的 longtask（碎屏是 DOM / CSS，应为 0）。
  - **光圈（舞台，不在开关后面，孩子默认看得到）：候选 6 定号前要补测一次，不改代码先量。** 3659b64 以后 `ringFit` 每 0.25 s 对每个光圈重算一次，里面对同一页每张能点 / 会走的纸片都跑一次 `visibleBase`（临时改姿势、两次 `updateWorldMatrix(true,true)`、遍历网格、每次 new 七八个 Vector3）再加 `visibleBox`；所有光圈同一帧到期，于是每 15 帧左右出一个尖子，正好在孩子盯着光圈要点的时候。估计 iPad 上 3 个光圈 × 20 张纸片约 1～3 ms 一次（猜测）。`texSpan` 每张图只读回一次（WeakMap 缓存、willReadFrequently），不用管。
    - **怎么量**：5.1 的舞台场景 S（`#/sample?count=1&stage=1&n=20`，光圈在）加 plan-ring 里纸片最多、光圈最多的一页，f1b1237 和 3659b64 同一次 Actions 交替跑；要一帧 JS 的 p95 / 最大，step 那一项的最大值。
    - **过线**：一帧 JS p95 ≤ 4 ms，最大 ≤ 8 ms，而且新旧 p95 差 ≤ 0.5 ms。超了改法（[中]，几行）：每张纸片的 `visibleBase` 结果按纸片自己的坐标存起来（只有立好、换位置、换 yaw 后才重算），0.25 s 那次只做 8 个角的投影和 24 点碰撞；各光圈的到期时间错开（`at` 加 id 序号 × 0.05）。
  - **学到的**：(1) three 的 Raycaster 不看 `visible`，“看得见吗”这种判断别用通用的 `hit()` 去扫整个场景，要给它一个只含可能挡住的东西的小列表。(2) 节流（每 0.25 s 一次）只降平均，不降尖子：多个对象同一时刻到期会叠在同一帧，要么错开，要么把重的部分缓存掉。
- 2026-12-28（光圈改法 C，b87f4f1，测试员第 4 轮；我没量）：**性能关签。** 底边范围改成建卡时从 imageCard 已有的那次 `getImageData` 里顺手算，挂在画布的 `__span` 上，用的时候只读这个属性。对照 635f50a：focus 后读像素 27 → 0 次，第一次 fit 62.6 → ≤ 2.8 ms，S 页 focus1 卡 19.5 s 没了；10 个光圈时最长一帧 4.6 ms；建卡还快了 0.7～4%。
  - 遗留（不挡候选 6）：进页后第一次出光圈那 240 帧有一帧 14～21 ms，旧代码同一位置也有 22 ms（在 frameHooks）。21 ms 那次的 ringFit 缓存全命中、平时 0.3 ms，纯 JS 不碰 GL，所以不是着色器现编，判为云端停顿 / 冷函数（猜测）。最终版本前在 iPad 真机点一次 S 页光圈；截图日志里如果这一帧有 `T:program+`，再查 warmRing 的材质参数和 focus 新建的材质对不对得上。
  - 建卡变慢（第 3 轮 11 s）这轮新旧都是 3.6～4.0 s，不跟着代码走（同时起多个开发服务器抢 CPU）。改成最终版本回归时，在同一次 Actions 里新旧交替跑，第 1 页 ready 比旧代码慢 ≤ 5% 就关。
  - 学到的：要读的像素如果建卡时已经读过一次，就在那里顺手把要的结果算好挂在对象上，不要事后再读回一遍；对 GPU 画布来说，“缓存”和“异步”都不如“不读”。
- 2026-12-28（候选 6 = b87f4f1，内部检查点，不部署；按树比 3659b64 → b87f4f1，读代码，没构建、没量包大小）：**三项都不挡。**
  - **服务器编译**：没有新依赖（package.json、go.mod、vite.config、deploy.sh 都没改），后端只改 cosy.go 3 行，编译峰值照旧。**线上资源**：没有新接口、新表、新服务；CosyReady 改用 `context.WithoutCancel`，正好补掉 12-25 记的低项（请求被取消时不再把“没有服务”缓存 30 s）。
  - **iPad**：开关后面的几样和光圈的帧耗时已经量过签了（见上两条）。knock / ball / nap 是 RoomScene 静态 import，开关关着也跟着 Room 块下载、解析：源码约 +4400 行，估计 Room 块 gz +25～35 KB（猜测），首屏书屋 JS 仍在 350 KB 以内。低：开关默认打开以前不用改；以后可以改成 `playOn()` 时再动态 import。
  - 遗留（低，最终部署版本前处理）：ball 的 `note()` 诊断字符串在生产包里，只在事件时写（点球、踢、进屋、头 3 帧滚动），最多 41 条，存在内存里，不打印也不外发，开销可以不算。到时和 testDots / testZoom / feet 一起挪进 DEV。
- 2026-12-28（开始玩球尖子的改法，测试员 eed29cf 分项：耗时跟着射线次数走，云端一次约 1～2 ms，全是 ballSeen → hit() 整个场景递归；找路合计 ≤ 0.4 ms）：**先做 A，再做 B，C 先不做。**
  - **A（主改法）**：ballSeen 用自己的 Raycaster，列表只放能挡住地面的东西：看得见的名字牌，加上地上非 flat、非皮球家具的插画卡片网格（3D 积木家具放它的子网格）。`intersectObjects(list, false)`，透明处照旧用 `artHit` 按 uv 排掉。列表按布置版本缓存，家具加、删、挪时重建；每件家具在屏幕上的框按镜头版本缓存（yaw / pitch / zoom 变了才重算）。射线之前先看球那一点在不在框里，不在就不射。
    - 和老判断的差别：不再测墙、地板、房子、院子、助手。“墙挡在家具前面”这种情况，老代码判看得见，新代码判看不见，更严一点，可以接受。
    - 目标：ballSeen 一次在云端 ≤ 0.1 ms。
  - **B**：ballSeen 的结果按帧缓存（键：点的坐标量化到 0.05 + 布置版本，每帧清空）；ballRects / blockers 也按帧缓存。这样 ballWhy → reach 和 start 里重复算的同一个球位置、stuck 那 10 次里重复的点都只算一次。不缓存整个 kickDirs 的结果（方向带随机偏移，各调用方要的 mode / look 不同），只缓存底下这两样。
  - **C（分帧）**：A + B 量过还超线才做，状态机会变复杂。
  - **线**（照 12-28）：开始玩球那一下（含 ballWhy）、notice → go、stuck 三种帧，pet ≤ 4 ms，单次决定的 path ≤ 2 ms，一次决定的射线 ≤ 32 次。
  - **次要的**：只出一次的事件帧放宽到 ≤ 8 ms（半帧）。敲屏幕 5.9 ms、睡醒 7.8 ms 都在线内，记数不改。助手踢球那一帧 6.5～11.7 ms，射线计数是 0，超了：下轮在 petKick / 踢的那段里加细分项再量（猜测是第一次建支点 Group、改场景图或 GC；开关关着站着本来也有 5～9 ms 的噪声底，要多跑几次才分得开）。
  - **学到的**：“看不看得见”这类问题，射线的花费跟场景里参与求交的网格数成正比，跟问的次数相乘。要先把列表缩到只剩可能挡住的东西，再谈缓存和分帧。
- 2026-12-28（开始玩球帧耗时第 3 轮，e94c5da / 01bdc5e 不通过；读代码定下一步，没量）：射线已经降下来了（ballSeen 单次 ≤ 0.6 ms），剩下的大头读代码能对上三处，加上音效一处：
  - **音效（原因已量清，这轮就改）**：petSound 的 AudioContext 在书屋立好后空闲时（requestIdleCallback，没有就 setTimeout 1 s）建好。建出来是 suspended，不出声，手势里照旧 `resume()`。要保证 wake 里遇到 suspended 也会 resume；整个应用只建一个（Chrome 同时开的 AudioContext 有上限），不按页面建、不 close。线：第一次出声那一帧的 sfx 分项 ≤ 1 ms（第二次起本来就 0.2 ms）。
  - **离球远开始（读代码，猜测可信度高）**：`ballNearOk` 每次调用都现算 `this.stopScene()`（getBoundingClientRect、所有名字牌和家具投到屏幕），`nearPoint` 里最多调 16 个方向 × 15 个点 = 240 次。改法：stopScene 按帧缓存（键：帧号 + 镜头版本），blockers(0.6, id) 同样按帧缓存。
  - **kickDirs 本身（stuck 那帧 14 次 7.2 ms，射线只有 30 次）**：大头是 `ray()` 按 0.1 一步往前走、每一步都 `rects.some`，16 方向 × 60 步 × 40 多个框。改法：写一个 `freeAlong(from, dx, dz, rects, max)`，用射线和轴对齐框的 slab 求交直接算出第一次碰到的距离，再按 0.1 往下取整（和老结果一致）。起点就在框里返回 0；框边是 ±Infinity 的照样能算，dx 或 dz 为 0 时按区间判断。kickDirs、rollFree、kickOut 共用。开发服务器头 200 次新老两种都算一遍比对，不一样就打 `T:free-diff`。
  - **stuck**：先做上面一条；再把“卡没卡住”的判断结果按球的位置（量化到 0.01）+ 布置版本缓存，球不动就不重算。
  - **探针**（和上面几条同一轮加）：fire 的 sfx 分项；start 里 pick / nearPoint / alongRoute / roomWalk 分项；`count('stopScene')`；kickDirs 拆成 kSeen 和 kMarch；knock show 那两步分项；path 记单次最大，不只记每帧合计。
  - **判法改（云端噪声底 10～15 ms，单帧总数判不了）**：
    1. 计数是硬线，不受噪声影响：一次决定射线 ≤ 32 次、kickDirs ≤ 4 次、stopScene ≤ 2 次。
    2. 我们自己代码的分项加起来（同一个状态切换，比如开始玩球或 stuck），每种切换跑 ≥ 5 遍，取**中位数** ≤ 4 ms；只出一次的事件 ≤ 8 ms。
    3. 一帧总数只看 > 16 ms 的长帧：同一事件 5 遍里出现 ≥ 3 遍才算数。
    4. 最后以 iPad 真机看一眼为准。
  - **轮次**：音效和 stopScene 缓存的原因已经量到或读代码对上，slab 求交是等价替换、有比对，我建议这三样和探针算同一轮。算不算项目经理说的“第 3 轮”由项目经理定。
- 2026-12-29（开始玩球帧耗时第 5 轮，c474348，测试员 test-perf5-1229.md；按项目经理纪律这轮停下来定）：**开始玩球的尖子这一项结案，不再为它量一轮。** 毫秒线全过：5 遍中位数离球近 2.75 / 离球远 3.3 / notice → go < 0.6 / stuck 1.3，没有 > 16 ms 的帧。stopScene 1 次，射线 ≤ 9，free-diff 0 条。
  - **① stuck 一次决定 kickDirs 7～8 次（线 ≤ 4）→ 改成软线，不再改。** “≤ 4 次”是 freeAlong 之前定的，当时一次 kickDirs 0.5～1 ms，用次数代替毫秒。现在一次只要零点几毫秒，那一帧整帧 0.4～2.5 ms（中位数 1.3）。以后硬线只留：射线 ≤ 32、stopScene ≤ 2、分项中位数 ≤ 4 ms；kickDirs 次数只记不判。
  - **② 第一次出声 sfx 1.3～1.4、有一次 4.2（线 ≤ 1）→ 软线，过。** 1.3 落在同环境单帧噪声 p95（2.1～3.4）里分不出来；从 155 / 11 ms 降到这里，主因已经除掉。顺手可做、不用单独量：先建时 sine、triangle、square、sawtooth 四种波形各放一个音量 0 的音（猜测 thump 的 triangle 第一次用要现建）。新线：第一次出声 sfx ≤ 同页噪声 p95。
  - **③ 每页第一次敲屏幕开始 12.2 / 9.0（线 ≤ 8）→ 单列一项“敲屏幕第一次开始”，仍是硬线，试玩开关默认打开前要过；下一次动敲屏幕时先加探针，不先改。** 这轮没碰敲屏幕，第 4 轮同一位置 5.9 / 4.1；12.2 高过同页站着的最大值 6.6，不像全是噪声。探针加在 fire 里：knockWhy、show 开始、找站位、建碎屏 DOM（裂纹图第一次解码、`getBoundingClientRect` 有没有强制布局），以及第 385 帧 kAct 的分项（第 4 轮 2.1 → 5.4）。
  - **开发服务器的 freeAlong 新老比对**：已经连续 0 条，默认关掉，改成 URL 带 `?freediff=1` 才比。离球近中位数 1.0 → 2.75 多半是比对加噪声（猜测）。下次动这块代码时顺手改，不为它量。
  - **测试缺口**：孩子点球的 tHit / tOther / tKick 探针要挪到 onUp → onTapOther → kick 那条路上，下次量点球时补。
  - **学到的**：用次数代替毫秒的代理线，底下的单价一变（freeAlong 之后一次 kickDirs 便宜了一个数量级）就要跟着改，否则会为一个已经不卡的东西再改一轮。线要写清楚是硬线（直接影响孩子）还是代理线。
- 2026-12-29（点球第一下 pf-pass 两轮 11.5 / 10.1 ms，tDown 6.1 / 4.5；同一下在 pf-pass-2 只有 3.6～3.8；测试员 test-ball7-1229.md；读 three 0.170 源码判断，没量）：**判为冷启动，但在 iPad 上真会发生**（每次进书屋后的第一次点，不只是点球）。**便宜地修掉，不收窄 hit()。**
  - **原因（猜测，可信度中高）**：three 的 Raycaster 没有 BVH，但 `Mesh.raycast` 遇到 `geometry.boundingSphere` 为 null 会当场 `computeBoundingSphere()`，要把顶点全扫一遍。onDown 的 `hit()` 对整个场景递归：院子、房子、shell、助手的毛绒壳层都算，第一次点时这些几何体的包围球一起现算，再加上 raycast 代码第一次跑没有被 JIT 优化。ballSeen 现在用自己的小列表，只覆盖家具，碰不到别的。artHit 的透明遮罩在图读完时已经建好，不在这里面。
  - **改法**：
    1. 进书屋、布置好以后，在空闲时（和 warmSoon 同一处，用 requestIdleCallback）`scene.traverse` 一遍，给所有还没有 `boundingSphere` 的几何体补算；再用屏幕中心点空打一次 `hit()`，把 JIT 也热起来。加家具或换布置走 warmSoon 时也做一遍。
    2. （低，顺手）皮球第一次踢时才建 pivot、把子物体挪进去（tKick 3.6），改成建皮球节点时就建好。插画皮球照旧不用 pivot。
    - **不做**：把 onDown 的射线收窄到“可点的对象”。hit() 还要判墙、地板、出门、进门、点助手，收窄就会改行为，冷启动这点不值得冒这个险。
  - **查法**：开发服务器在 tDown 前加一个计数，数一下场景里 boundingSphere 为 null 的几何体有多少个。修之前应该是几百个；修之后应为 0。修之后 tDown 还 > 4 ms，那就是 JIT / GC。
  - **线**：点球那一下 ≤ 8 ms 仍是硬线。修完以后第一下还超、第二下正常，并且 null 计数是 0，就改记软线（每次进书屋只有一次）。不单独量一轮，下次量皮球时一起看。
- 2026-12-29（每页第一次敲屏幕开演，61c838d / 18a2a97 两页轮流有一页超：11.4 / 10.0 ms，超的分项不固定，qScene 一次、qSpot 一次；第二次都正常 1.4～5.8；测试员 test-ball10-1229.md）：**记软线，不做专门预热。** 尖子不落在固定的代码块上，第二次都正常，是第一次调用的 JIT / GC 加云端抖动（猜测）。这件事每次进书屋最多一次，而且在试玩开关后面；开演那一刻助手正走去敲的位置，不是在回应孩子的点，掉一帧几乎看不出来。空跑 knockSpot 有改动状态的风险，换来的又只是一次性的几毫秒，不值得。上一条的包围球预热落地以后，qScene 里的射线 / 投影冷启动会顺带消失，下次量的时候顺手看一眼；最终以 iPad 真机为准。
- 2026-12-29（书屋小特效 v1，web/src/room/fx.ts + RoomScene.stepFx / fxSpark，本地未提交；读代码，没量）：**小改后通过。** 按 8.2 都在预算内：同屏最多 12 个 Sprite，就是最多 12 个 draw call（助手 ≤ 60）；5 张 64 px 贴图带 mipmap 合计约 0.1 MB；没有组时 update 直接 return；camAxes / tint 只在出特效那一下分配。
  - **[中] 开关关着也每帧跑 `playOn()`**：`stepFx` 每帧调 `fxx()`，fx 还没建（开关关着就永远不建）时每帧都走一次 `playOn()`，也就是两次 `new URLSearchParams`、一次 `location.hash.split`、一次 `localStorage.getItem`。这是默认路径上每帧多出来的分配和存储读取，违反“关着照旧”。改法：RoomScene 里 `private readonly fxOn = playOn()`，和 PetActor.newWalk 一样只读一次；`fxx()` 先看 `fxOn`。
  - **[低] 释放**：池里闲着的 Sprite 已经 `removeFromParent`，RoomScene 销毁场景时遍历不到它们，12 个 SpriteMaterial 每进一次书屋漏一份。加 `RoomFx.dispose()`（清组、dispose 池里的材质），在 RoomScene.dispose 里调。模块级的 5 张贴图可以留着（很小，换渲染器时会自动重新上传）。
  - **[低] 播的时候每帧分配**：`update` 末尾每帧 `groups.filter` 一次、`Math.max(0, ...pieces.map(...))` 一次；烟尘分支每片每帧调一次 `host.light()`（返回新对象）。改法：开组时把最大 delay 算好存在组上；`inside` 在循环外取一次；末尾换成原地删。只在特效那 0.4～0.8 s 里有，可以等。
  - **[低]** `take()` 每次都 `needsUpdate = true`，只在材质原来没有 map 时才需要；Sprite 设 `raycast = () => {}`，不进 hit() 的求交。
  - **要测试员顺带看**：第一次出 spark / dust / clap / sweat 时有没有 `T:program+`。我猜不会有：参数和院子云朵的 SpriteMaterial 一样（map、transparent、toneMapped false；depthWrite / depthTest 不影响程序），会共用一个程序。如果有，warmSoon 时把一个池里的 Sprite 放进场景（藏着也行，compile 会遍历到），编完再摘掉。
- 2026-12-29（星辰学院 v1 的做法，开工前看方案，没量）：**行，有 4 处要改，第 3 条最要紧。**
  1. **路由**：`/lab/hall` 写成 `component: () => playOn() ? import(Academy) : import(AdminShell)`，两个都动态 import，谁也不进 index。关着照旧。
  2. **AcademyPanels**：
     - `popHost.ts` 里的 PopLessonPlayer 必须是动态 import，点开一课才取。它后面挂着故事课、three-stage，静态引进来就会把 195 KB 拖进 Panels 块。
     - 进 Panels 时 naive-ui 是新下载（开关开着的孩子不经过 AdminShell，缓存里没有）。build 后报三个数：Panels 自己的块、它拉进来的 naive-ui 块、三个 academy 数据文件，都用 gz。线：Panels 自己 ≤ 60 KB；第一次点进探索舱新下载合计 ≤ 150 KB，取的时候要显示加载状态。超了先把数据按课程拆开、点到哪门取哪门（8.7 原定），再把各面板分开做成异步组件。v1 先量，不先拆。
  3. **助手头像：不要用离屏 render target 拍。**
     - 原因：three 0.170 画到 WebGLRenderTarget 时，outputColorSpace 固定是线性、toneMapping 固定是 NoToneMapping，和画到屏幕时的程序 key 不一样。助手的每种材质（毛绒壳层很多）都会再编一套着色器，iPad 上是几百 ms 的卡顿，还多占程序内存。
     - **先用插画**：PetArt 有这只助手的插画（helperArt）就直接用那张图做头像，零渲染。
     - 没有插画才拍，照 warmShadow 的写法：同一个 rAF 里、正常画之前，scissor / viewport 设成 192 × 192；scene.background 临时设 null，清成透明（renderer 是 alpha: true）；只开助手所在的 layer，灯也要开这个 layer；阴影 needsUpdate 设 false；画一次，马上 `gl.readPixels`（还在同一帧、没合成，preserveDrawingBuffer 不用开），然后恢复设置正常画，整块会被盖掉，不闪。程序和屏幕上是同一套，不现编。readPixels 是一次同步读回，iPad 估计几毫秒（猜测），只在书屋空闲时做一次。
     - 存储：Safari 的 `toDataURL('image/webp')` 多半会退回 PNG（猜测），要检查前缀。192 px 带透明的 PNG 约 40～60 KB，存之前限 ≤ 100 KB；QuotaExceeded 要 catch，存不下就不显示头像。键 = 助手种类 + 装扮。
  4. **背景小星**：≤ 40 颗可以，但不要 40 个元素各自做动画（每个会变成一个合成层）。画在一张 SVG 或 canvas 里，分 ≤ 6 组，按组改 opacity / transform；有“减少动态”时停掉。星图连线、星球不做动画，或者只给当前那颗做。
  - 回书屋的提示（sessionStorage + fx glint）：行。fx 只在开关开着时建，学院本来也只在开关开着时进，glint 和书屋用的是同一个程序。
  - 做完 vite build 报：Academy 首屏块（≤ 120 KB gz，不含 index）、Panels 及它拉进来的块、开关关着时 index 和 AdminShell 块有没有变大（应该不变）。
- 2026-12-29（星辰学院 v1 包大小，主 Claude 本机低优先级 build 一次，按 import 闭包扣掉 index 70.3 KB gz 量）：首屏 +20.4 KB gz（线 120），过。面板第一次打开的新下载：探索舱 +178.2、知识库 +109.5、综合任务 +76.6、复习 +59.8、组队 +57.7。**探索舱超 150 线约 28 KB：选 ①，v1 接受，记软线。** 理由：在试玩开关后面；第二版本来要重写探索舱；现在拆 academyLessons 要动 frontadmin 共用文件、回归后台，拆完也只到约 158，还是不够。条件：
  1. 取的时候显示“正在打开……”。
  2. 加一个便宜的补救：学院首页显示 2 s 后，空闲时 `import()` 预取探索舱那一块（`navigator.connection?.saveData` 为真时不预取）。孩子多半先点探索舱，下载就挪到看首页的时候。不加依赖。
  3. 试玩开关默认打开前，或者第二版重写探索舱时，必须回到 ≤ 150：academyLessons 按课程拆，TalkPlayer（白板课）只在进白板课时取。
  - AdminShell 闭包 115.4 KB，开关关着走的就是它，模块组成没变，不用回归。
- 2026-12-29（进屋那一帧 4.4～5.8 s，开关开 / 关、白天 / 夜里都有；测试员 polish1 8738172：programs 41 → 44，3 个新程序都只差第 34 段 numPointLights 0 → 2；贴图 +23，几何 +19；读代码判断，没量）：**最终版本前必须修。原因就是 12-25 第 (1) 条判过、一直没做的那件事。**
  - **原因（可信度高）**：屋里地上的插画家具是 MeshBasicMaterial，门关着时藏着；它的图是后来才 `loader.load` 回来的，回来时设 `mat.map` 和 `needsUpdate`。warmSoon（第一帧画完后、按半开 / 全开各 compileAsync 一次）多半在图回来之前就跑了，编出来的是“没有 map、2 盏点光源”的版本。图回来以后，程序 key 变成“有 map”，可这些卡片藏着、不画，程序数不变，`progN` 不会触发重暖。等进屋第一次画到，就当场同步编“有 map、2 盏点光源”的 3 个程序，同时上传 23 张图。three 里 MeshBasicMaterial 的程序 key 也带灯数，所以第 34 段会从 0 变成 2。
  - **改法（几行，不加依赖）**：
    1. `buildArtCard(def, onFail, onReady?)`：loader 回调里设好 map 以后调 `onReady(tex)`。RoomScene 在 onReady 里先 `this.renderer.initTexture(tex)`（提前上传，不用等画），再 `this.warmSoon(300)`。warmSoon 本来就会防抖，20 张图陆续回来，只在最后一张之后 300 ms 暖一次。
    2. warmSoon 里改成等 compileAsync 的 promise 全部 resolve 之后，再设 `shadowWarm = true`。现在是马上设，下一帧那次 1 × 1 的真画会把还没编完的程序当场同步编完。支持 KHR_parallel_shader_compile 的浏览器上，这样编译就真正放到后台。不支持的，至少落在院子里空闲的时候，不落在进屋那一下。
  - **要量的**（测试员，开关开 / 关各一遍，白天、夜里各一张）：
    - 进屋那一帧：没有 `T:program+`，prog-diff `added: []`，programs 不变；贴图数进屋前后差 ≤ 2（已经提前上传）；那一帧 render 分项和 longtask 回到和开门其他帧同一量级（云端 ≤ 300 ms 先当参考线）。
    - 暖的那次长任务挪到了哪儿（院子里、图都回来以后），记下时长就行，不判；最后以 iPad 为准。
    - 网很慢、图在进屋以后才回来的情况，不用专门测：图回来时 warmSoon 是按屋里的样子再暖一次。
  - **学到的**：靠“画出来的程序数变了”来触发重暖，管不到**藏着的东西**的材质变化。材质 key 会变的地方（贴图回来、换 define）要自己主动叫暖。
- 2026-12-29（进屋第 2 轮 entry1，01e81fc，测试员 test-entry1-1229.md）：程序那条过了（4 张都没有 T:program+、programs 不变，白天进屋那帧 14～16 ms，原来 4.4～5.8 s）。还剩两条：
  - **(a) 冬夜进屋后 +3.1 s 那一帧 8.0 / 8.4 s，程序数不变：判为“程序建了、但第一次用的时候才等链接”，要修，不等 iPad。**
    - 原因（读 three 0.170，可信度中高）：没有 KHR_parallel_shader_compile 时，`WebGLProgram.isReady()` 直接返回 true，compileAsync 不等就 resolve 了。gl.compileShader / linkProgram 发出去了，真正等链接完成是在第一次用这个程序的时候（拿 uniforms、第一次画）。所以 info.programs 早就数到了，T:program+ 不会出，代价却落在第一次画到它的那一帧。iPad 上同样有这一步，只是短得多（估计每个程序几十毫秒，猜测），进屋动画里照样会顿一下。
    - 现在只有 warmShadow 那次 1 × 1 真画会“第一次用”，它用的是院子镜头、门半开：镜头外的东西被视锥剔掉不画；屋里镜头才看得到的（夜里的灯罩、光晕、屋里那一侧的插画）第一次用就推到了进屋以后。
    - **改法**：
      1. warmShadow 改成按两个样子各真画一次 1 × 1：门半开（现在这次），再加门全开 + 屋里镜头（applyOpen(1) 会改 look / zoom / pitch，画之前调一次 placeCamera）。都放在同一个 rAF、正常画之前，画完全部摆回去。
      2. 这两次画的时候临时把所有物体的 `frustumCulled` 设 false（traverse 一遍记下原值，画完还原），镜头外的也画到、用到。只画 1 个像素，GPU 几乎不多花，CPU 多一遍顶点提交，在院子里空闲时做。
      3. 仍然等 compileAsync 的 promise 全部 resolve 之后再做（上一条改法 2）。白天 / 夜里切换本来就会 warmSoon，夜里才显示的灯罩、光晕到时会按夜里的样子再暖一次。
    - **查法**：开发服务器给每个程序第一次 `getUniforms` 包一层，打 `T:prog-first {name, ms}`（warm 编完后对 info.programs 里每个程序包一次，只包一次）。修完以后，进屋到进屋后 10 s 不应该有 T:prog-first；冬夜进屋那几帧 render ≤ 300 ms（云端参考线）。院子里的长任务会变长一点，只记不判。
  - **(b) 进屋那帧贴图 +7、几何 +5：贴图照线（≤ 2）修，几何改为只记。** 7 张是名字牌：label() 建 CanvasTexture 时就在 addNode 里，加一行 `this.renderer.initTexture(n.tag.material.map)`。几何 +5 是几个小平面，第一次上传很便宜，不设线。
  - **(c) 是不是候选 6 以后才有的：不是新问题，是以前没看到。** 候选 6 的“开门新编 0”只数程序个数，看不到“第一次用才等链接”的代价，而且基本是在白天量的。12-25 我把开门那次 7.3 s 的长任务判成插画贴图首次上传（猜测），现在看多半有一部分就是这个链接等待，那次判断不完整。
  - **学到的**：“新编程序 0 个”不等于“没有编译卡顿”。没有并行编译扩展时，编译是在第一次用的时候才真正付钱，所以要用“第一次 getUniforms”来量；预热就得真画到，而且要按每种镜头、每种可见状态都画一次。
- 2026-12-29（进屋第 3 轮 entry2，b0a6aa9，测试员 test-entry2-1229.md；按项目经理“2 轮不过就换做法”，和项目经理一起定）：冬夜进屋那帧本身过了（4.4 ms，贴图 +0），但进屋后 +3.3 s / +5.0 s 各卡 7.7 s，每次正好对上一条 T:prog-first（名字是空的）。白天开关开的那张是**预编还没跑完就进屋**（16.4 s 进屋，关着的那张 27 s 进屋），当场新编 3 个。
  - **这轮先探针，不改。** 读代码我最怀疑的是**名字牌**：label() 是 SpriteMaterial（depthTest false，toneMapped 用默认的 true），和院子云朵（toneMapped false）不是同一个程序；名字牌在院子里是藏着的，两次 1 × 1 真画都画不到藏着的东西（关掉视锥剔除也没用，`visible = false` 照样跳过），门动画走完才显示，正好是进屋后 3～5 s。其次怀疑夜里的灯罩 / 光晕、跟进屋的助手（猜测）。
  - **探针（开发服务器，只量）**：
    1. T:prog-first 加上 `program.type`（three 0.170 里就是材质类型）和 `program.cacheKey` 跟最像的已有程序比，哪几段不一样（段号 + 新旧值）。
    2. warm 时给场景里没名字的材质起一个开发用的名字（slot id / userData.part / `tag` / `pet` / `fx`）。名字不进程序 key，不会多编，program.name 就能看出是谁。
    3. 进屋时记一次“看得见的网格 / Sprite”集合，卡顿那帧再记一次，打出多出来的那几个（只在开发服务器、只在进屋后 10 s 内）。
  - **探针证实后的做法（先定方向，不先写）**：两次 1 × 1 真画时，把所有网格 / Sprite 临时设成看得见（灯不动：先用 traverseVisible 记下门全开时真亮着的那几盏灯，强制可见以后，别的灯临时藏起来，免得灯数和真进屋时对不上），画完全部还原。藏着的、晚出现的东西都画到一次，以后不用一个一个补。之后才建出来的东西（fx 贴片、zzz 这类）照现在的做法自己 warm。
  - **预编没跑完就进屋**：setInside(true) 时如果 warm 还没跑完，先把剩下的同步跑完（compile 门全开那一份 + 1 × 1 真画），然后再开始门的动画。这样卡顿落在孩子点门的那一下，不在动画中间。云端这一下会是几秒，不判；iPad 上估计预编几秒内就跑完了（猜测），孩子很少赶得上。最终以 iPad 真机进屋看一次为准。
- 2026-12-29（进屋探针第 3 轮 74e8d99，测试员 test-r3-1229.md B 节）：**坐实**。卡的都是“早就建了、第一次才用”的程序：名字牌 `tag:*` 的 SpriteMaterial 两个变体，第 45 段 0 → 4（toneMapping，ACES = 4；名字牌用的是默认的 toneMapped true）、第 34 段 0 → 2（numPointLights）；预编没跑完就进屋时，还有 20 个刚露出来的 MeshStandardMaterial 网格。程序数没变，说明 compileAsync 早就把它们建出来了，只是没人“第一次用”。
  - **换做法：不再靠真画去碰每一种可见状态，直接“用一下”所有已经建好的程序。** three 0.170 的 `renderer.info.programs` 里每个都是 WebGLProgram，第一次 `getUniforms()` / `getAttributes()` 就是探针看到的等链接那一步。compileAsync 的 promise 全部 resolve 以后，把还没用过的程序排成队（WeakSet 记已经用过的），每次 requestIdleCallback 处理 1 个：调 `p.getUniforms(); p.getAttributes();`，直到队列空，开发服务器打 `T:prime-done {n, ms}`。这样跟可见、视锥、镜头都没关系，藏着的名字牌也照样被“用”掉。阴影深度那套内部材质 compileAsync 建不到，所以门半开那次 1 × 1 真画（warmShadow）还要留着；门全开那次和关视锥剔除那段可以去掉。上一条说的“强制所有网格可见”不做了。
  - **预编没跑完就进屋**：setInside(true) 时 warm 还没跑完、或者队列没空，就先同步跑完：compile 门全开那一份，再把队列里剩下的程序全部用一遍，然后才开始门的动画。卡在孩子点门那一下，不在动画中间。
  - **名字牌改 toneMapped: false**（和插画卡片、云朵一样“图就是最后的颜色”）：能少两个变体，但字的颜色会变，要设计总监看一眼。它不是这次修卡顿的必要条件，单独排。
  - **线**：
    - 冬夜 / 白天 × 开关开 / 关：等 T:prime-done 以后进屋，进屋到之后 12 s 内没有 T:prog-first，没有 T:program+；门动画里和之后每帧 render ≤ 300 ms（云端参考线）；贴图差 ≤ 2。
    - 预编没跑完就进屋（载入后 15 s 内）：只允许点门那一帧有一次长任务，门动画开始以后同上。
    - 院子里的长任务（暖 / 用程序）只记总时长、个数和最长一个，不判。
    - 最后在 iPad 真机冬夜进屋看一次。
  - **学到的**：要消掉“第一次用才等链接”，最直接的办法就是自己去“用”——对每个程序调一次 getUniforms。靠真画去碰，取决于可见、视锥、镜头，总有漏掉的。
- 2026-12-29（预编没跑完就进屋的 warmNow，ef8cc9c）：**用同步的 renderer.compile 是对的，不改成 await compileAsync。** 理由：没有并行编译扩展时，compileAsync 本来也不等，await 换来的只是门晚一点开，卡顿照样落在后面的某一帧；同步再加 prime，能把卡顿定在孩子点门那一下。有扩展的设备（iPad 上可能有，猜测）上，同步的代价本来就小。两点注意：(1) warmNow 里不要真画：在 rAF 外面画 1 × 1 scissor，交给浏览器的是只画了 1 个像素的缓冲区，会闪；阴影那次照现在留给下一帧的 shadowWarm，在 rAF 里、正常画之前做（那一帧门还在 k ≈ 0，看起来还是点门那一下）。(2) 点门的音效、按下的反馈放在 warmNow 之前触发：Web Audio 在音频线程播，主线程卡着照样响，孩子马上知道点到了。
- 2026-12-29（进屋 r4，测试员 test-r4-1229.md）：(a) prime 完再进屋，4 种都过。(b) 预编没跑完就进屋，门第一帧又卡 1.2～1.4 s：是阴影深度材质（MeshDepthMaterial）在 warmShadow 里现编。40aa43d 的改法同意：shadowWarm 没做完门不动，那一帧门还在 0，算作点门那一下；第二条 prime 链不再起，也同意。
  - **(c) 院子里的 prime：要，但改排法。** 排进队的都是“还没被画到”的程序，在院子里正好就是屋里、开门、名字牌、选中光圈、助手进屋这些以后要用的，**没有可以删的**（ring 是选中家具的光圈，进屋点家具就会用到）。云端一个要几秒是 SwiftShader 的事；iPad 估计每个几到几十毫秒（猜测）。真正要防的是：Safari 多半没有 requestIdleCallback（猜测），会退到 setTimeout 30，几十个程序挤在头几秒、每 30 ms 一顿，正好是孩子刚进书屋、助手在动的时候。改法：
    1. 不用 idle / setTimeout，改在 rAF 里、正常画完之后做：每次最多 1 个，两次之间至少隔 250 ms。这样一次 prime 只会多出一帧，不会插在一帧中间。
    2. 有这些事时跳过，等下一次：手指按着、或者离上次按下不到 300 ms；门在动；球在滚 / 助手在玩球；敲屏幕、睡觉在演。
    3. setInside(true) 时还没 prime 完的，照现在 warmNow 同步收尾。
    4. 开发服务器打每次 prime 的 ms，`T:prime-done` 加上总个数、最长一个、总耗时。
    - 线：云端只记不判；最终版本前在 iPad 真机看一次，刚进书屋的头 30 秒里助手走动不顿。
  - **plan-r5 同意，有一个坑**：`__roomStep(n, dt)` 只画最后一帧（devRun 里中间几帧只推动画不画），门从 0 到 1 中间那些状态用到的程序就会漏掉，量不到。要逐帧画：用 `__roomStep(1, 0.1)` 连调 12 次，每次都画；每次之后记 T:prog-first / T:program+ / render 分项。全开以后再 resume，量 12 s。
- 2026-12-29（进屋 r5 过，测试员 test-r5-1229.md）：**冬夜进屋这一项结案。** 收尾两点：(1) 晚到的贴图触发 warmSoon，门停一帧（9 ms，没有新程序）：没关系，iPad 上就是晚一帧开门，看不出来；顺手改成只在 warmNow 设的 shadowWarm 才让门等，也行，不强求。**必须确认**：门停下以后剩下那 3 个会接着 prime 掉（跳过只是这一次跳过，下一次 rAF 还要再看），也就是门停后能看到 T:prime-done、warmBusy 变回 false。否则 warmBusy 一直是 true，下次出门再进屋又会走一遍同步 warmNow，白卡一下。下次例行回归看一眼就行，不单开一轮。(2) T:prog-first 小于 1 ms 不打：同意，只在开发服务器上。
- 2026-12-29（最终号 695bafe 技术关，第 4 项；包大小是主 Claude 在干净工作区低优先级生产构建量的 gz，改动范围 b87f4f1..695bafe 我读了 diff）：**通过。**
  - 包大小：index 闭包 70.2 KB（原 70.3）；Room 110.1（线 120）；index 闭包 + Room + three-room = 311.9（线 350）；StageView 21.9，three-stage 181.5；JS 合计 1770.3（候选 4 时是 1737.5）。学院首屏 +22.3（线 120）；探索舱第一次打开 +178.6（v1 软线，默认打开前回到 ≤ 150）；其余面板 58～110。AdminShell 闭包 115.7（+0.3，是共用面板的 CSS 变量和插槽）。
  - 没有新依赖，package.json、lock、vite.config、deploy.sh 都没变，服务器编译内存照旧。后端只有 421dbb4 一处（不是“没有后端改动”）：一键合成声音前用 `cosyUp` 问合成服务在不在，最多问 4 次、每次隔 31 s，能被 ctx 取消，跑在后台批处理里，有上限，不碍事。线上本来就没有合成服务，所以这一步在线上会等约 93 s 才报“没开着”，只有后台点了才会碰到。
  - 读代码确认了 12-29 定的几条：`fxOn` 只读一次（关着不再每帧跑 playOn），`RoomFx.dispose` 在 RoomScene.dispose 里调到了；诊断、探针都挪到调用处的 DEV 里，生产包里只剩空方法。
  - 遗留（都不挡）：探索舱 +178.6 的软线；名字牌 toneMapped 等设计总监；iPad 真机三件，最终版本部署后用户看：冬夜进屋、刚进书屋头 30 s 助手走动顺不顺、S 页第一次点光圈。
- 2027-01-01（进页回正 prefit 算哪些纸片，52cf3f3，`art-work/review/arch-prefit-0101.md`）：**回正量的集合必须和 fitFor 摆的集合一样，都是“这一页某一步会看得见的”（开头就看得见的 + acts 里会 show 的 + 任务目标）。** fitFor 左右各留 6% 屏宽且只挪到贴线，prefit 居中最多挪 8%，所以集合一不一样，被排除的纸片最多被推出 2% 屏宽（约 24 px，实测 29～46 px）。改摆法 / 镜头 / 回正后的“重扫全部课”用离线模拟做（`prefit_sim.py`，建议存成 `art-work/lessons/_prefit_scan.py`；读本机库、按 story.ts 读课、按 director.ts 算 fitFor，651 课约 2 s）：看“后面会出来的纸片出画页数 = 0”“开头看得见的出画页数 = 0”，再列出回正挪动量变了的页交测试员挑样课截图；模拟的像素是估计（偏小），只判名单和方向。Actions 上没有真课，不要为截图把课程脚本放进 git。
- 2027-01-01（候选 7 技术关，第 1 部分：读 695bafe..e8175f7 的改动，没量）：**稳定和每帧开销没有挡的。** 试玩开关改成默认打开（`?play=0` 关，记在 localStorage）。
  - 躺一躺（lie.ts）：纯状态机，每帧只做计时和比较，没有分配；在 RoomScene.dispose 里收掉；拎起、球来、出门都会 stop。`lieSide` 只在挑地方时跑（petRoam 'lie' 最多试 30 个点，每个点 2 头 × 4 次投影，`stopScene` 已经按帧缓存），一次性的，没关系。
  - PetActor：talkHold / 对齐脚尖 / 收步都是每帧几次比较，有上限（alignT ≤ 0.6 s、补步 ≤ 2、endLand ≤ 0.25 s），不会卡在循环里。
  - [低] `holdForTalk`：说着话、背对着走、而且当前位置不许停（talkWait）时，每帧都调一次 `stopHereOk` → `stopOk(p.where())`，里面是一次 stopScene（按帧缓存，每帧最多一次：getBoundingClientRect + 名字牌和家具投影）。只在“说话 + 背对 + 走在名字牌底下”那几百毫秒里有；可以改成最多 0.2 s 查一次，可以等。
  - [低] Room.vue 问“想学哪一个？”时，placeBubble 每帧多算两次 `cardRect`（8 次投影和几个小数组），放不下时还每帧 filter + sort 一次。只在问句气泡开着的几秒里有，单次 < 0.1 ms（猜测）；可以按“镜头 / 布置没变就用上次的”缓存，可以等。
  - useHelper：说话前等转正脸的 rAF 循环最多 1.8 s；躺下前等站稳最多重试 20 次 × 150 ms，都有上限。`playOn()` 每次调用都要读 URL 和 localStorage，但只在事件里调（说话、排活动），不在每帧里，不用改。
  - ask-glow 是一个 fixed 的 div，动画只改 opacity（box-shadow 只画一次），0.8 s，iPad 上没问题。
  - 没有新依赖、没有后端 / 构建配置改动。
- 2027-01-01（候选 7 两道硬关怎么量，给测试员写进云端计划）：
  - **硬关 1：开关开 / 关的每帧耗时**（开发服务器，照 ARCH 5.1 的 `__roomRun`）
    - 每页地址都明写 `?play=1` 或 `?play=0`（开关记在 localStorage，不写就沿用上一页的）。页面顺序：关 / 开 / 关 / 开，各跑两遍，每页都是新的浏览器上下文。
    - 每页先等 `T:prime-done`（预编和 prime 跑完），再按下面的场景跑：
      - A 院子站着 240 帧；B 屋里站着 240 帧；C 屋里走 4 个单位 180 帧（`walkTo`）。都用 `__roomRun(n, {draw: false, dt: 1/60})`，量纯 JS。
      - D 画图跑：屋里站着 10 帧，`{draw: true, sync: true}`，只看相对数。
      - 开着再加 E：屋里玩球一段、躺一躺一段（force 叫起来，躺下到起来），只和预算比，不和关着比。
    - 要的数：每个场景一帧 JS 合计的 p50 / p95 / 最大、分项每帧均值；rays / stopScene 计数；programs（全程不变）、T:program+ / T:prog-first（一条都不要）；D 的 draw call、三角形、gpuSync。
    - **线**：开着每个场景一帧 JS p95 ≤ 4 ms；A～C 开比关每帧均值多 ≤ 0.5 ms（两遍之间波动超过 10% 时，用 4 遍的中位数判）；D 开 / 关 draw call 差 ≤ 20、gpuSync 开 / 关 ≤ 1.05；E 事件帧按 12-29 的判法（分项中位数 ≤ 4 ms，一次性事件 ≤ 8 ms，只看同一事件 5 遍里出现 ≥ 3 遍的 > 16 ms 长帧）；B 之后站 60 s，看 longtask（≥ 50 ms）开和关的个数差 ≤ 1。
  - **硬关 2：探索舱第一次打开 ≤ 150 KB gz**
    - 以构建为准：候选号干净生产构建一次，主 Claude 用 manifest 闭包脚本算“index + Academy + AcademyPanels 之外，StarExplore 第一次打开要取的 JS”的 gz。这是判关的数，线 150。
    - 测试员在云端用生产包核对“实际取了哪些文件”（开发服务器是一个个源文件，不能用）：Actions 里 `vite build` + `vite preview`，新上下文进学院首页，用 PerformanceObserver('resource') 记 JS 请求。首页显示 1.5 s 时记一份集合 S0（学院首页 2 s 后会预取探索舱，要在那之前记），然后点进探索舱、等 2 s 没有新请求，记集合 S1。S1 − S0 里每个文件从 dist 读出来，在 node 里 `zlib.gzipSync(buf, {level: 9})` 求和（vite preview 不压缩，不能看 transferSize）。
    - **线**：这个和 ≤ 150，并且和主 Claude 的数差 ≤ 5。S1 − S0 里**不能有** TalkPlayer、LabPlayer、TrainBot、RoverGame、three-stage、PopLessonPlayer 这几块（没点到的不该取）。再点“翻开书”，这时才出现 PopLessonPlayer / three-stage 的请求；进挑战时对应的游戏或实验块应该已经被定向预取了。
- 2027-01-01（硬关 2 云端量到 165.5 KB，c7j dd3af68，cabin-gz.json；我没在本机构建：本机在合成声音，云端那份就是同一提交的生产包，19 个文件的清单逐个都有 gz9，够判）：**探索舱这道关过，是我给的量法把自动翻开的立体书也算进去了。**
  - S1 − S0 的 19 个文件里有 `PopLessonPlayer`（30.7 KB）和 `progress`（8.2 KB，只被 PopLessonPlayer 和 useHelper 引，学院这条路上没有 useHelper，所以是跟着立体书来的）。原因：孩子端进到“听老师讲”、课备好了，StarExplore 会**自动翻开**立体书（`autoOpened`）。我写的“点进去、等 2 s 没有新请求再记 S1”把这一下也包进去了。
  - 探索舱本身（AcademyPanels 壳 + naive-ui 那几块 + StarExplore + academyLessons + 小检查 / 导师等）= 165.5 − 30.7 − 8.2 = **126.6 KB**（level 9），线 150，过。和候选 6 拆完后的约 118 比多了约 8（口径差：壳和 naive 的公共块算法不完全一样，加上几个小 store 块，猜测）。清单里没有 useHelper、lie、Room 的东西，书屋的新代码没有漏进学院这条路。S0 没漏：Academy 首屏的块都在 S0 里，S1 − S0 里的 AcademyPanels 和 naive 几块本来就该算（点进去才取的壳）。
  - **量法改正**：T:cab-s1 改在 StarExplore 挂好、自动翻开之前记（autoOpen 的 watch 里调 openPop 之前打点，只在开发服务器上）；再加一个 T:cab-s2，在立体书翻开、第一页出来后记。S2 − S1 就是立体书自己的下载，单独报，不算进探索舱这道关。
  - **另记（不挡，要知道）**：孩子从书屋来时，three-stage 没有缓存（书屋用的是 three-room）。学院里第一次翻开立体书，下载量 = PopLessonPlayer + progress 约 39，加上 StageView + three-stage 约 203，合计约 240 KB gz，接在探索舱后面。这就是风险 R1（两份 three）的代价，先照旧。可以做的便宜补救：探索舱打开 2 s 后、空闲时预取 PopLessonPlayer（它马上就要自动翻开）；three-stage 不预取。
- 2027-01-01（候选 7 技术关终判，test-c7j / c7k / c7-ball-0101；改动范围 e8175f7..c18c424 读了 diff）：**通过。**
  - 硬关 1：A～C 过（见 c7j）。D 复测 4 遍：draw call 179 / 三角形 91866 开关一样，programs 44 → 44，gpuSync 开 / 关 1.038（关对关的噪声就有 7.5%），线 1.05 以内。c7j on-1 那次 p95 4.6 ms：D 只有 10 帧，p95 差不多就是最大值，复测 4 遍都 ≤ 1.2，判为噪声。E 躺一躺 6 遍：每帧均值 0.14～0.28，p95 ≤ 1.2，最大 10.4，没有 > 16 ms 的帧，programs 不变；玩球中位数 0.2、开始那一下 3.3 / 5.5、最大 5.3，都在 12-29 的判法里。longtask：探针自检 60 ms 那条 4 页都记到了，说明观察器能用；之后 60 s 开关都是 0 条（云端几乎不怎么画，iPad 还要看）。
  - 硬关 2：探索舱 126.6 KB（上一条），过。
  - 改动范围：ball / PetActor / plush / lie 都是常数级的判断和参数；stopScene 多收了一组没名字牌的落地家具（decor），里面会做一次 Box3 投影，stopScene 按帧缓存，只在挑地方和说话等停下的时候调，不碍事；director 的 `shownLater` 每页进页算一次；后端 story_check 是纯 CPU 的检查循环，没有网络、也没有新表；shots.yml 只在计划里用到 4173 时才 build + preview，只影响 CI。没有新依赖。
  - 最终版本前 iPad 真机看（用户）：冬夜进屋；刚进书屋头 30 s 助手走动顺不顺；S 页第一次点光圈；学院第一次翻开立体书要等多久（约 240 KB，R1）。
- 2027-01-01（3D 舞台找一找的字牌压住后排名字牌，`art-work/review/arch-tags-0101.md`）：定了走“提前预留”，不走“字牌出来再换名字牌”，也不走“每课离 50 px”。
  - **规则：跟着纸片走的 DOM 标记（名字牌、字牌、数字签、小手）互相要避开时，在页面摆定的时候按这一页所有会出现的标记一次算好位置。标记出现、消失不触发重选。** 要判断的东西只用确定的量：没跳时的框、按规则算出来的最高跳（`hopPeakPx`）、换页时一次量好的字牌大小。不用运行中会变的状态（比如 `hopAmp`，第一次跳之前是 0），不然两次重选算出来不一样，名字牌会在不相干的时候换位置。
  - 还没出来的 DOM 要知道大小：换页时用一个藏起来的量尺一次量完（一次排版，量完就删），不等它出来再量。`offsetWidth` 不受 `scale` 动画影响，`getBoundingClientRect` 受影响。测试脚本量框要等动画播完。
  - 改所有立体书共用的摆放代码时，先写离线扫描（`_prefit_scan.py` 那套投影），并且先让扫描把样课上的问题报出来，确认准了再扫全部课。真课的数据不在 git 里，云端截图只能看样课。
- 2027-01-01（候选 8 技术关，6db9a64 → c84fc68；我本机低优先级各生产构建一次，用 closure.cjs 量，单位和候选 7 的 110.1 一样：默认 gzip、KiB）：**小改后通过：Room 块超线，knockFog 要改成懒加载。**
  - 后端、依赖、构建配置：6db9a64 以来都没动（diff 确认；工作区里 story_voice.go / cosy.go 那两处没提交的不是这次的）。
  - **Room 块**：6db9a64 是 116.1，c84fc68 是 **122.9**（gzip -9 字节数 117.2 → 124.4 KB），线 120，**超了**。多出来的约 7 KB 主要是关着的哈气画画：knockFog.ts 整个被 knock.ts 静态引进了 Room 块，再加 knock.ts 里雾那一支。index、three-room、Academy 都没变（index 44.5 KB，两次一样）。index 闭包 + Room + three-room 约 324，线 350 以内。
  - **改法**：knock.ts 里对 `FogArt` 的引用改成 `import('./knockFog')`。确定这次是 fog（`opts.kind === 'fog'`）时，在助手走过去那段（≥ 1 s）里取；还没取到就这次照裂纹演。knock.ts 里只有雾用的那些方法，能挪进 knockFog 的就一起挪过去。目标：Room 回到 ≤ 118（给后面留点余地）。开关关着（KNOCK_V2 = false）时，这一块永远不会去取。
  - **关着的雾**：进书屋不会多下载别的东西，也不建 DOM（FogArt 只在开演时建）；没有新材质、新贴图，knock 里新加的 THREE 只是 Vector3 运算，**不会多编着色器**。plush 的 armAim / fogGaze 不给的时候走的是原来的路（瞳孔用 look，手用平滑值）；headBall / pawAt 只在雾模式里调。
  - 每帧开销：lie 挑地方（随机格子、最多找 20 条路）、lieSide 把皮球也算进去（Box3 + 8 次投影），都只在挑地方时跑；knock 的 blocks 只在开演时取一次 stopScene。雾本身照 11.1 做的（radialGradient，外层只改 transform / opacity，星是 ≤ 5 个元素），看过，符合。
  - 学到的：功能开关关着，代码照样进块、照样算进预算；“先合进 main、开关关着”的东西，要么懒加载，要么在量包大小时就算进去。
- 2027-01-01（候选 8 复量，d103732，本机低优先级构建一次，closure.cjs 口径）：**通过。** Room 块 122.9 → **117.7**（gzip -9 字节 119.2 KB），线 120，目标 ≤ 118 达到。knockFog 单独一块 6.4（它引的 three 在书屋里本来就有，取它不会多下别的）。Room 里剩的 v2 代码（plush 的三个雾姿势和 pawAt / headBall、PetActor 的 setter、useHelper 的 knockKind）不用再挪。
- 2027-01-02（候选 9 技术关，d103732..cccb235，只改了孩子端，后端、依赖、vite 配置都没动；本机低优先级各构建一次，closure.cjs 口径）：**通过。**
  - **Room 块**：d103732 **117.7**（gzip 后 120,564 B），cccb235 **117.9**（120,730 B），+0.2，线 120，余 2.1。knockFog 6.4 → 7.3（只在开演时取）。index 44.5 不变。**vite 打印的数不是我们的口径**：同一个文件 vite 印 121.59 kB，实际 gzip 后是 120.73 千字节 = 117.9 KiB，vite 印的比文件 gzip 多约 0.86 KB（它压的内容和最后写出的文件不完全一样）。判线一律用 closure.cjs 或“gzip 后字节 ÷ 1024”，别拿 vite 那一列比 120。
  - **knockFog 只在屋里、要出雾时取**：manifest 里它只被 Room 块动态引（没有静态引用），它只引 three-room（书屋本来就有）。读代码：knockKind 在开关关着、不在屋里（`!actor()?.inRoom`）、第一次见时都给裂纹；knock.start 只在 kind 为 fog 时 `import()`；FogRun.place 不在屋里再拒一次。测试员 c9f 第 8 行：院子里 2 次都是裂纹，没取模块。`?antic=knock&v=fog` 在院子里会取模块然后被 place 拒掉，这个只有测试地址能触发，孩子碰不到。
  - **blocks() 改成现量**：tagRects = 一次 getBoundingClientRect + 每块名字牌一次投影（十几块），noteRect 是 4 个角的投影，只在放雾那一下调一次，可以不计。
  - **放雾那一下**（新的凸包 + 二分找正方形，外加两侧各 625 次 pawAt 采样）：本机 node 照搬 miniSquare 做了个小测试（两侧 × 4 个高度，比实际多一倍；机器在合成声音，数偏大）：热的时候采样约 1.4 ms + 找正方形 0.7～1.5 ms；第一次（JIT 还没热）找正方形 5.5～10.7 ms。实际只试到第一个放得下的那一侧，估第一次 4～7 ms，落在一次性事件 ≤ 8 ms 以内（猜测，iPad 没量）。**可以等**：T:fog-place 的 DEV 日志里加上 place() 用了多少 ms（performance.now 前后一减），候选 10 的截图顺带记 5 次以上，中位数 > 8 ms 再改（把凸包每条边的单位法向先算好、外层格子从 2 px 放到 3 px）。
  - **PetActor**：说话停住 14 s 超时放开、每帧只多一次加法；probeStall 和两条 T: 日志都包在 `import.meta.env.DEV` 里，生产包里查过没有 `T:talk-hold-timeout`、`T:route-stall`、`T:fog-place`、`__room`、`__helper`。KNOCK_V2 的正则只在 useHelper() 建立时跑一次。
  - **学到的**：(1) 包大小判线前先对口径：vite 那一列和文件真压出来的差将近 1 KB，线附近的时候会报错警。(2) Room 块现在只剩 2.1 的余地；书屋里以后新加的东西，超过 2 KB 的一律做成 `import()` 懒加载，不然下一次就过线。
