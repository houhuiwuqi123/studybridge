# 技术架构规范（架构师维护）

作者：技术架构师（`.claude/agents/architect.md`）。2026-12-23 建骨架（候选 2 改动范围检查时）。**这是初稿**：完整基线评审（后端资源、孩子端首次加载、3D 帧率）是第二件事，候选 2 定号后做，做完把下面标“待基线”的数字填实。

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
- **内存**：单个请求读进内存的东西要有上限（导入声音一句 ≤ 2 MB 已有）；整份导入 JSON 的上限待基线（风险 R3）。
- **数据库**：新查询走索引；列表接口有 limit；不在循环里一条条查（N+1）——待基线逐个过。
- **日志**：不在每个请求里打大对象；日志轮转待基线确认。
- **systemd**：后端 `GOMAXPROCS=2`，语音 `MemoryMax=2500M`、`Nice=10`。不要加回 MemoryHigh / ionice -c3 / CPUWeight=1（会让编译“卡住不动”）。

## 4. 前端性能预算（初稿，待基线校准）

| 项 | 预算 | 现在 |
|---|---|---|
| 首屏（书屋）JS gzip | ≤ 350 KB（含 three） | 没量到（待基线，要一次生产构建） |
| 书屋插画图（进屋时一起下） | 合计 ≤ 1 MB webp；单张 ≤ 120 KB；边长 ≤ 1024 | 17 张家具 + 墙地板约 754 KB（12-23 量） |
| 书屋纹理显存（解码后含 mipmap） | 合计 ≤ 64 MB | 家具 + 墙地板约 34 MB（12-23 按尺寸算）；插画助手 7 姿势再加约 27 MB（开关后面） |
| 单段声音 | ≤ 60 KB mp3；按需加载，不预载 | 助手台词 428 段共约 5 MB，按需 |
| 3D 每帧 | iPad 上 ≥ 50 fps；每帧不 new 大对象、不 traverse 全场景做重活；JS 每帧 ≤ 4 ms | 没量到（待基线） |
| 像素比 | ≤ 2（已是） | — |
| DOM 动画 | 只动 transform / opacity；有“减少动态”分支 | 12-23 第 9 条新加的都合规 |
| 每帧 DOM 读写 | 先读后写；`getBoundingClientRect` / `getComputedStyle` / `measureText` 不在每帧里反复调，能缓存就缓存（resize、换字时算一次） | 见待办 D1 |
| 测试钩子 | `window.__room / __lesson / __helper` 只在 `import.meta.env.DEV` 下挂 | 12-23 查过三处都有 |

## 5. 怎么量

- 后端能不能编：本机 `go build -o NUL ./...`（低优先级，Windows 用 `cmd //c "start /low /wait /b x.cmd"`，命令写进 .cmd 文件，输出写进文件）。依赖数：`go list -deps ./... | wc -l`。go.mod / go.sum 没变 = 依赖没变。
- 前端包大小：请主 Claude 低优先级跑一次 `vite build`（web、frontadmin 各一次），看 `dist/assets` 各 chunk 和 gzip。本机不留后台进程、不开浏览器。
- 图片尺寸 / 显存：读 webp 头（脚本），显存 ≈ 宽 × 高 × 4 × 4/3。
- 帧率、加载时间：测试员在 GitHub Actions 截图时记日志（软件渲染，只比相对值）；绝对值以用户 iPad 为准。
- 注意：Actions 截图走的是**开发服务器**，不做生产构建，**“截图过了”不代表 `vite build` 过了**。

## 6. 已知风险

| 编号 | 风险 | 影响 | 处理 |
|---|---|---|---|
| R1 | three 两份（0.170 + 0.187）并存 | 立体书 chunk 多一份 three；编译内存略高 | 基线时量两个 chunk 大小，再定要不要统一 |
| R2 | 生产构建没人在部署前跑过（Actions 只跑开发服务器） | 服务器上 vite 构建失败 = 新后端 + 旧网页（失败时不替换产物，线上不停） | 定上线候选前主 Claude 低优先级 `vite build` 一次（web + frontadmin） |
| R3 | 故事课导入是一整份 JSON（图和声音 base64 在里面），整份读进内存 | 大书导入时后端内存短时上去（猜测：文件 × 3 左右） | 基线时量最大一本的导出文件大小；必要时给导入接口设上限 |
| R4 | 书屋公共图（`/room/*.webp`、`/helper-voice/*.mp3`）文件名不带哈希，Nginx 示例里走 `location /` 的 `no-cache` | 每次进书屋 20 多个 304 来回；网络一般时进屋慢一点 | 待办：给这两个目录 `expires 7d` 或文件名加版本 |
| R5 | `voice/` 下任何 .go 变了（包括 `voice/cosyvoice/`，它不在线上用）都会让 install 重编语音服务 | 部署多几分钟、多占一次编译内存（有 cgroup 上限，不会挤垮） | 待办：`voice_stale` 排除 `cosyvoice/` |

## 7. 评审里学到的

- 2026-12-23（候选 2 改动范围）：生产版本号没有记录。以后用户部署完，项目经理在看板“上线决定”记一行“生产 = <号>（日期）”，架构师才能准确比改动范围。
- 2026-12-23：每帧跟着助手摆气泡时，重新断行 / 量字宽放进了每帧（Room.vue placeBubble → bubbleWidth）。**跟着内容变的量，在内容变的时候算一次并缓存；每帧只做投影和比较。**
