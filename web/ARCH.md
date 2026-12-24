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
| 3D 每帧 | iPad 上 ≥ 50 fps；每帧不 new 大对象、不 traverse 全场景做重活；JS 每帧 ≤ 4 ms；draw call（含阴影那遍）初定 ≤ 300 | 没量到：本机不跑浏览器，交测试员在 Actions 记 `renderer.info` 和 120 帧帧时间（脚本见基线报告“没量到的”第 2 条）。读代码看到：书屋每帧全量渲染、阴影图 2048 每帧重画、没有按设备分档（舞台有）——基线第 9 条，先量再定；怎么量、多少算卡见 5.1（12-25） |
| 阴影 | 阴影图不每帧重画（有东西动时才画，平时隔几帧）；iPad 上 ≤ 2048 | 书屋 2048 每帧画；舞台第 0 档 4096（下一轮看） |
| 像素比 | ≤ 2（已是） | — |
| DOM 动画 | 只动 transform / opacity；有“减少动态”分支 | 12-23 第 9 条新加的都合规 |
| 每帧 DOM 读写 | 先读后写；`getBoundingClientRect` / `getComputedStyle` / `measureText` 不在每帧里反复调，能缓存就缓存（resize、换字时算一次） | 见待办 D1 |
| 测试钩子 | `window.__room / __lesson / __helper` 只在 `import.meta.env.DEV` 下挂 | 12-23 查过三处都有 |
| 分块（12-24 候选 3 40bfcbb 实测，gzip） | 入口不静态引 three；three 两份各成一块 | 入口 index 16 KB（three-room 只在书屋懒加载的预载表里）；Room 79 KB；three-room 133 KB；three-stage 185 KB（只在打开 3D 课时取） |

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
- 2026-12-25（数一数第 1 轮可以等 (2)，runner guard / until 摘 aborts，看的是 1285308 的 `web/src/book/lessons/runner.ts` 232～290 行）：**认可，结案**。guard 等完（成功或失败）就按引用从 aborts 摘掉自己；interrupt 先把整张表换成新数组再逐个调，被打断后底下那个 promise 晚到时在新表里找不到自己，不会误删别人；until 里 watch 带 immediate 当场成立时，stop 还没赋值，靠 queueMicrotask 在 push 之后再停 watch、再摘，顺序对。现在 aborts 里只剩正在等的那几个，帮着数 20 个不再堆 260 个。
