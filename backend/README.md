# Study Bridges 后端（Go + GoFrame）

为 `frontadmin` 提供 `/admin/*` 接口，监听 `:8005`。统一响应 `{ code, msg, data }`，`code=0` 成功，`70001` + HTTP 401 登录失效（与前端 `src/utils/request.ts` 约定一致）。

## 运行

1. MySQL 8 里建两个库：
   - `studybridges`：业务库（家庭、大模型、星辰学院……）
   - `studybridges_admin`：后台 RBAC 库，放 `sys_` 开头的表（部门、菜单、角色、账号）

   ```sql
   CREATE DATABASE studybridges DEFAULT CHARSET utf8mb4;
   CREATE DATABASE studybridges_admin DEFAULT CHARSET utf8mb4;
   ```

   两个库之间不做联表查询；配置里删掉 `database.admin` 则全部放进业务库。
2. 把 `manifest/config/config.example.yaml`（模板）复制成同目录的 `config.yaml` 再改。`config.yaml` 已加入 `.gitignore`，不会提交，后端启动只读它。要改的有：
   - `database.default.link`、`database.admin.link` 里的账号密码；
   - `app.jwtSecret` 换成足够长的随机串；
   - `app.corsOrigins` 改成前端地址；
   - `redis` 为多实例部署预留，目前未使用。
3. 启动：

   ```bash
   go run .                                      # 开发
   go build -o studybridge.exe . && ./studybridge.exe   # 部署：一个二进制 + config.yaml
   ```

   首次启动会自动：
   - 建表：`manifest/sql/*.sql`，全是 `CREATE TABLE IF NOT EXISTS`；
   - 空库时写入菜单、角色、演示账号和家庭：admin / admin123、mama / 123456、xiaomi / 123456（`app.seedDemo: false` 时只建 admin）；
   - 每次启动都按前端定义同步菜单。
4. 前端：删掉 `frontadmin/.env.development.local`（或改成 `VITE_MOCK=false`），`VITE_API_BASE=http://127.0.0.1:8005`。

## 部署与本地开发脚本（仓库根目录）

- `./local.sh start | stop | restart | status`（开发）：后端代码改过会先重新编译（低优先级、最多 2 个并发），后端 :8005 和网页开发服务器 :5174 都在后台低优先级运行，日志在 `.run/`。
- `./deploy.sh`（生产，Linux + systemd）：
  - `build [all|backend|web|frontadmin|course]`：在本地编译。后端交叉编译成 Linux 二进制 `backend/studybridge`，网页构建到 `frontadmin/dist`（生产构建的接口地址是同域名，见 `frontadmin/.env.production`）。`course` 把本机数据库里的平台课程库（教材 / 单元 / 课 / 知识点、电子课本 PDF、已整理好的学习页）导出到 `backend/seed/course`（不进 git，约 500MB；要在服务器上用时把这个目录传上去，再 `install --course`。`all` 不包含这一步）。
  - `install [--build] [--course]`：在服务器上运行（root）。默认直接用上传上来的二进制和 dist，缺了才在服务器上编译，`--build` 强制编译（低优先级、限并发、限内存）。会创建运行用户 `studybridge`、写 systemd 服务 `studybridge-api`，服务在运行就重启。第一次运行时会从模板生成 `config.yaml`（服务器上已有老的 `config.local.yaml` 会自动改名）；`app.jwtSecret` 为空或还是 `CHANGE_ME` 时会自动生成 64 位随机密钥写进去（已填过的不动），填好数据库密码后再运行。课程库：默认不处理；加 `--course` 才用传上来的 `backend/seed/course` 替换服务器上的平台课程库（家庭自己导入的教材不动）。导入的电子课本是“平台电子课本”，所有家庭共用，家长改页码只影响自己家、不能删除（可以换成自己的文件）。
  - Nginx：电子课本一本 10~30MB，网站配置里的 `client_max_body_size` 至少 50m（Nginx 默认只收 1MB，超了回 413；上传视频最大 500MB，需要时再调大）。`install` 和 `check` 按 `nginx -T` 的实际配置检查（`location /admin/` > server 块 > http 块），并说明生效的设置在哪个文件第几行。
  - `start | stop | restart`、`status`（服务状态 + 监听端口）、`logs [行数]`（跟踪日志）、`check`（自检：本机 API、bootstrap 列表、端口、文件和磁盘）。
  - Nginx 站点示例：`docs/deploy/nginx.conf.example`（网页 + `/admin` 接口 + 组队 WebSocket + `/media`）。
- 健康检查 `GET /admin/health`（不用登录）：数据库、数据表是否建全、初始数据（bootstrap 列表）是否都在。

## 目录

| 路径 | 内容 |
| --- | --- |
| `main.go` | 入口 |
| `internal/cmd` | 启动：建表、初始数据、路由表 |
| `internal/controller` | 接口：`auth` 账号、`family` 家庭、`ai` 大模型管理与日志、`lab` 星辰学院 |
| `internal/library/store` | 两个库的分工：`store.Sys("sys_xxx")` 走后台库，其余用 `g.Model` 走业务库 |
| `internal/middleware` | 跨域（只放行配置的前端地址）、登录校验（`Authorization: Bearer`，WebSocket 用 `?token=`） |
| `internal/service/account` | 会话、角色、权限、数据范围（家长只能看自己的孩子，孩子只能看自己） |
| `internal/service/llm` | 大模型网关（见下） |
| `internal/service/academy` | 星辰学院的知识星图与规则（读 `manifest/data/academy.json`） |
| `internal/service/room` | 组队房间：WebSocket 转发、聊天过滤与存档 |
| `manifest/sql` | 建表 SQL（打进二进制） |
| `manifest/data` | `seed.json`（菜单、角色、演示数据、工坊挑战）、`academy.json`（四门课、知识星图、微课），由 `frontadmin/scripts/export_seed.mjs` 从前端源码导出：前端改了菜单或知识星图后重新导出 |

## 大模型（DeepSeek / Claude / ChatGPT）

在后台「AI 模型管理」里添加模型、填 API Key、设默认，「测试连接」会真的调一次。

- **Claude**：直接用 `net/http` 调 Messages API / Models API（`internal/service/llm/anthropic.go`），请求格式、版本头、重试规则和官方 Go SDK 一致。
  不用官方 SDK 是因为它的主包有 7MB 源码，编译峰值约 2.4GB 内存，2 核 4G 的服务器上编不动；去掉后编译最多约 1GB，二进制也小了 9MB。
  - 推荐模型 `claude-opus-5-5`；
  - 思考深度固定为 medium；
  - Claude Opus 5.5 / Sonnet 5.5 / Fable 5.x 打开了服务端拒答回退（`fallbacks: "default"`）：安全分类器拒答时，同一次调用里自动换一个模型重答；被最终拒答时返回“模型拒绝回答”。
- **DeepSeek、ChatGPT（OpenAI）、通义千问、其他 OpenAI 兼容接口**：走 `/chat/completions`，DeepSeek 和 OpenAI 打开 JSON 模式。
  - **会先思考再回答的模型**（如 deepseek-v4-pro、reasoner）：`max_tokens` 包含思考用掉的部分，调用方按回答长度给的上限常常被思考用完、回答是空的。网关看到回复里有思考内容（`reasoning_content` / `reasoning_tokens`），或者“回答为空、到上限才停”，就记下这个模型，多给 16000（最多 32000）的额度重试，以后的调用直接多给；接口嫌额度太大时退回原来的上限。回答还是空的就报错，调用方走各自的退路。
  - 每次调用默认最多等 170 秒，备课（讲一讲）8 分钟、电子课本整理 5 分钟（`Request.Timeout`）。
- **画图**（讲一讲的情境图）：只有 OpenAI 能画，用第一个启用的 OpenAI 模型的地址和 Key 调 `/images/generations`（`llm/image.go`，配置 `app.image`）。
- **朗读**（`service/tts`，接口 `GET tts/config`、`POST tts`、`tts/voice/list|upload|remove`）：默认 `auto` 优先用**本地语音服务**（仓库根目录 `voice/`，sherpa-onnx：Kokoro 朗读 + ZipVoice 克隆家人的声音，只听 127.0.0.1:8006，不连外部服务，见 `voice/README.md`）；也能接 Azure 语音（官方 REST + express-as 说话风格）或 OpenAI 兼容的 `/audio/speech`。合成结果按内容存到 `storage/media/tts`，同一句只合成一次；`POST tts` 带 `warm: true` 只排进后台队列（讲一讲打开时把整节课交过来）。家人的声音（`clone:<id>`，表 `tts_voice`，录音在 `storage/voices/<家庭>/`）只能用自己家录的。Azure / OpenAI 碰到 Key 不对、没余额、被限流时停 10 分钟（`tts/config` 返回 `engine: browser` 和 `down` 原因）。
- **调用日志**：每次调用记到 `ai_log`（场景、孩子、用时、token、成败、请求和回复），模型管理页显示调用次数和最近错误。API Key 只在服务端使用，接口只返回掩码。
- **星辰学院用到的地方**：
  - `lab/star/talk/make`：给这颗星备一节白板课（`service/academy/talk.go`：提示词按四门课和年级段写，板书元素、提问格式和课本讲一讲共用；手写微课当备课素材；同时出小检查题库 `checks` 和课后动手做 `tryit`）。讲稿存在 `course_talk`，key 是 `a<版本>|课程:知识点|年级段`，同一年级段只备一次；`lab/star/talk/ask` 上课举手；
  - `lab/ai/mentor`：情境挑战的导师 / 伦理课的辩友（`service/academy/mentor.go`）：第一轮肯定一处 + 三个看点 + 一个追问，第二轮收尾；敷衍的回答不调模型直接请孩子重写；没配模型或调用失败按关键词兜底；
  - `lab/star/learn` 记掌握度：`lab_star.mastery`（小检查第一次就答对的比例，-1 没做过），第一次学完时排复习（`review_on` = 2 天后）；
  - 学习闭环（`service/academy/loop.go`、`controller/lab_loop.go`）：`lab/star/tryit` 课后动手做（`lab_star.tryit*`）；`lab/review` / `lab/review/answer` 复习卡（间隔 2 / 7 / 21 / 60 天，答错 1 天后重来，一天最多 5 张；老记录没排过的学完满 2 天算到期）；`lab/project*` 综合任务（表 `lab_project`，一门课点亮 4 颗星解锁，`lab/project/make` 让模型按点亮的星设计、没模型用模板，`lab/project/mentor` 复用导师）；`lab/star/summary` 家长端学习点评（表 `lab_summary`，没模型按规则写）；
  - `lab/star/lesson`：图文版微课，没有缓存和示例时让模型现场生成并缓存到 `lab_lesson`；
  - `lab/star/lesson/generate`：家长或管理员让模型重新生成；
  - `lab/ai/scenario`：情境挑战 / 团队任务，按孩子的年级和兴趣生成；没配置模型或调用失败时退回模板。

## 后台任务（调大模型等慢活不占请求）

- 写故事、补一批、生成微课 / 练习题 / 视频题、英语翻译、拆大纲、周报、测试模型连接这些接口用 `resp.Async` 包着（见 `internal/cmd/cmd.go`）：2 秒内做完照常返回；做不完先回 `{async: true, job_id}`，活在后台接着干（脱离请求的 context，用户切页面、关页面都不影响）。
- 前端请求层（`src/utils/request.ts`）看到 `job_id` 自动轮询 `GET job/status?id=`，调用的地方不用改；任务只有发起人能查，结果保留 30 分钟。
- 电子课本整理另有队列（`internal/service/course/content.go`），重启后接着整理。
- 和孩子一问一答的对话（AI 助手、提示、故事讨论、大问题）仍是直接返回，几秒内出结果。

## 组队房间（实时协同 + 自由聊天）

`GET /admin/lab/room/ws?code=ABCD&token=…`，消息格式和演示模式的 BroadcastChannel 完全一样（`hello / presence / bye / state / chat`），前端 `src/utils/collab.ts` 自动切换。

- **门槛**：队伍号，知道号码、已登录的人就能进。
- **防冒充**：服务端只转发给同房间的其他人，并用登录账号的真实昵称和头像覆盖 `from`。
- **聊天过滤与存档**：服务端再过滤一遍（`room/safe.go`，规则同前端 `chatSafe.ts`），打码手机号、微信 / QQ 号、住址和不文明用语，一秒最多一条，存进 `lab_room_message`，家长在「学习足迹 → 星辰学院」里能看到。
- **多实例部署**：目前房间在单机内存里；以后多实例部署时，把广播换成 Redis Pub/Sub。

## 接口（全部已实现）

前端演示模式（`frontadmin/src/mock/index.ts`）里的 199 个接口后端都已实现，另有 3 个只在后端（电子课本下载、组队 WebSocket、AI 重新生成微课）。开发时前端走真后端（`frontadmin/.env.development.local` 里 `VITE_MOCK=false`，改成 `true` 可临时回到演示数据）。

| 模块 | 接口 | 要点 |
| --- | --- | --- |
| 账号、家庭 | `auth/*`、`family/*` | 家长只能看自己的孩子；新增孩子 / 家长时可以开通登录账号（孩子 / 家长角色），删除后账号停用 |
| 系统管理 | `system/user|role|menu|dept/*`、`system/monitor/server` | 超级管理员和超级管理员角色不能删改；菜单启动时只补新加的（管理员在「菜单管理」里改过的不覆盖） |
| 学习主流程 | `task/*`、`progress/*`、`practice/*`、`question/*`、`wrong/*`、`badge/*`、`feedback/*`、`side/*` | 打卡、练习后端复核判分（不信前端的对错）、错题本、积分、连续打卡、按规则自动颁发勋章 |
| 学习助手 / AI 助手 | `ai/tutor/*`、`ai/assistant/*` | 学习助手按孩子的设置和今天的任务回答；AI 助手用工具查数据、排任务、发勋章（改数据的工具要在对话里打开“允许修改数据”） |
| 课本 | `course/*` | 规则与前端逐条对照测试。电子课本 AI 整理（`course/book/doc | organize`、`course/lesson/content`）：按文件内容的 SHA-256 一页一页整理、存库，同一份文件每页只整理一次（换一本书、别的家庭上传都直接复用）；只有家长 / 管理员能发起，没配模型不让发起；服务重启后接着整理；有电子课本的书，某一课的页整理好之前只能看课本原页 |
| 英语 | `english/*` | 读物库（公版）+ 平台短文 + 家庭导入；词典查原形和不规则变化；五轮间隔复习；读完自动给“课文精读”任务打卡 |
| 故事馆 | `story/*` | 时间轴、异兽图鉴、开放讨论；自动化按“哪个时代、哪边故事少”挑题让大模型写，每天 6 点后检查一次 |
| 视频库 | `video/*` | B 站外链 / 上传文件（`storage/media`，随机文件名）；每天观看时长后端截断；自动化订阅 B 站合集 / 系列 / 收藏夹（UP 主主页要登录，暂不支持；字幕要登录，重点从标题和简介提取） |
| 星辰学院、探索工坊 | `lab/*` | 点亮规则后端校验；组队房间 WebSocket；工坊的尝试记录就是作品集 |

用到大模型的地方都有退路：出题、写故事、自动收录这类“没有模型就做不了”的，如实提示去「AI 模型管理」配置；提示、讨论回应、周报、拆大纲、翻译草稿、视频出题这类有规则可依的，退回规则。每次调用都记在 `ai_log`。

## 测试

```bash
go test ./...      # 聊天过滤与前端一致、建表 SQL 能正确切分、知识星图规则与前端一致、课本规则与前端一致
```

课本规则（知识点出题、一课的练习、学习页、判分）从前端移植而来。`node scripts/export_seed.mjs`（在 frontadmin 下）会用前端的规则把演示教材跑一遍，写出 `internal/service/course/testdata/rules.json`，`go test` 用同一份教材数据跑后端的规则逐条比对。改了前端规则就重新导出再跑测试。
