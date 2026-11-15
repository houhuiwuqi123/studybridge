# Study Bridges 前端（frontadmin）

家庭教育核心平台的 Web 端：Vue 3 + Vite + Naive UI + Pinia，基于 RBAC 权限体系。
同一套页面服务三类账号：**管理员**（全部功能）、**家长**（管理自己的孩子）、**孩子**（儿童模式：学习空间、勋章墙、AI 导师）。
接口由 Go + GoFrame 后端（`:8005`）的 `/admin/*` 提供。

## 快速开始

```bash
npm install
npm run dev          # http://localhost:5174
npm run build        # 类型检查 + 打包到 dist/
```

| 文件 | 作用 |
| --- | --- |
| `.env` | 默认配置：`VITE_API_BASE=http://127.0.0.1:8005`（不含 `/admin`）、`VITE_MOCK=false` |
| `.env.local` | 本地覆盖后端地址（不提交） |
| `.env.development.local` | 仅 `npm run dev` 生效，目前为 `VITE_MOCK=true` |

### 演示模式（无需后端）

`VITE_MOCK=true` 时，所有接口由 `src/mock/` 的内存数据响应，刷新页面数据重置。生产构建（`npm run build`）不读取 `.env.development.local`，mock 代码不会被打包。
后端就绪后删除 `.env.development.local`（或改为 `VITE_MOCK=false`）即可联调。

| 账号 | 密码 | 角色 | 看到的内容 |
| --- | --- | --- | --- |
| admin | admin123 | 超级管理员 | 全部菜单 |
| mama | 123456 | 家长 | 自己两个孩子的任务、成长、反馈；孩子档案；AI 导师设置（只读） |
| xiaomi | 123456 | 孩子 | 成长看板、学习空间、勋章墙、AI 导师 |

## 功能

| 模块 | 页面 | 说明 |
| --- | --- | --- |
| 成长看板 | `/dashboard` | 今日进度环、连续打卡、积分、勋章、近 7 天主线 / 支线完成柱状图、本周学科进度、即将解锁的勋章 |
| 学习空间 | `study/space` | 儿童模式：今日任务大卡片；有练习题的任务直接答题，做完自动打卡并计分，没有题的任务专注计时后选心情打卡（星星 / 彩带动效、新勋章弹窗）；兴趣盲盒抽取；愿望清单；今日故事入口；内嵌 AI 导师 |
| 故事馆 | `story/hall` | 时间长河：历史地图（山川河流、今日省界虚线、古代地名，大事和故事标在地图上，底部中西朝代时间轴可拖动 / 播放，右侧是当时的时期介绍和重大事件）；“中西对照年表”抽屉（按年份左中国右世界，点条目回到地图）；山海经、神话传说、历史故事、成语故事、寓言故事：分页卡片阅读 + 自动朗读，穿插“猜一猜 / 想一想 / 动动脑 / 说一说”思考题；读完加积分、解锁异兽图鉴；今日推荐按年级挑选未读的故事 |
| 视频库 | `video/hall` | 家长挑选的学习视频（B 站嵌入或自己上传的文件），按合集分组、按学科筛选，“接着看”推荐看了一半或合集里的下一集；看视频时下方显示重点单词（点读）和重点句子（点读、跳到出现的时间）；看够时长的 80% 才能答题，答错的题进错题本；每日观看时长限制、连续观看休息提醒 |
| 英语精读 | `english/read` | 参考“词间”：课文逐句排开，每个词下面标中文（可关），重点词高亮，整句翻译可关；点词弹出单词小卡片（音标、释义、原句、发音），可标记“不懂意思 / 不会读 / 都不会”进入复习计划并写记忆小提示；三种模式：逐词精读、句子跟读（语音识别逐词比对打分）、读懂意思（藏起翻译，读不懂再点开）；从头 / 从任意一句朗读；读完加积分 |
| 我的单词 | `english/words` | 生词本：已积累、今天待复习、已完成五轮巩固；按标记筛选、搜索、写记忆小提示；复习时“不懂意思”的先想再看答案，“不会读”的先听再跟读打分，答对进入下一轮（隔 1 / 2 / 4 / 7 / 15 天） |
| 我的课本 | `course/book` | 孩子端：本年级每科课本的学习进度，每个单元一个进度环，学完的知识点亮起 ✅ 并显示练习星级，已排课的显示日期，过期没完成的标出 ⏰ |
| 双轨任务 | `task/main` | 主线（语数英）：按周 / 学科 / 状态筛选；**AI 拆解周大纲** → 10~15 分钟微知识点 → 调整日期 / 时长 / 权重 → 批量下发给多个孩子 |
| | `task/side` | 支线：任务列表、兴趣盲盒库（按类别、难度、年级）、愿望清单审核（同意后自动生成支线任务） |
| | `task/course` | 课程库：**教材内容**（教材 → 单元 → 课 → 知识点，管理员维护；古诗文可放原文）、**自动排课**（选孩子、开始周、周数、学习日，每科选教材和每天几个知识点，可指定从某单元开始 → 预览按天列出、可去掉个别 → 确认后生成主线任务并自动出题）、**学习进度**（同“我的课本”） |
| | `task/entext` | 英语课文：家长对照孩子课本录入课文（只在自己家里可见），粘贴整段自动拆句、识别说话人、补中文翻译草稿，逐句核对；可补充词义 |
| | `task/video` | 视频管理：添加 B 站视频（粘贴链接自动识别 BV 号和分 P，可预览）或上传视频文件（自动读取时长）、合集与集数、重点单词和句子、练习题（复用任务题目编辑器，AI 按单词和句子出题）；观看记录（每天每个视频的观看时长、是否看完、答题成绩）；观看设置（每个孩子每天最多看几分钟、连续看多久休息、休息几秒、允许的来源） |
| | `task/story` | 故事管理（另有“历史大事”页签维护时间线上的大事）：故事分段与思考题编辑、异兽图鉴卡片、上下架、预览、AI 写故事草稿；阅读记录（孩子的答题情况和“说一说”里的想法） |
| 成长记录 | `growth/checkin` | 打卡月历（按完成率着色）+ 打卡明细（用时、心情、孩子的话） |
| | `growth/wrong` | 错题本：答错的题自动收录（我的答案 / 正确答案 / 讲解 / 错误次数），一次复习最多 10 题，答对即掌握 |
| | `growth/badge` | 勋章墙（已获得 / 未获得及进度）；勋章规则管理（连续打卡、累计任务、学科、支线、积分、家长颁发）；手动颁发 |
| 亲子反馈 | `feedback/daily` | 按天查看任务与打卡、当天读过的故事和孩子的想法，家长点赞 + 写反馈 |
| | `feedback/weekly` | AI 生成周报（统计、学科完成、亮点、建议、总结），家长写指导并标记已阅 |
| 家庭成员 | `family/child`、`family/parent` | 孩子档案（头像、年级、兴趣标签、家长、登录账号）、家长账户（关联孩子、提醒时间） |
| AI 中心 | `ai/tutor` | 导师形象（4 个内置卡通形象或自定义图片）、名字、欢迎语、常驻开关、TTS 声音 / 语速 / 音调、提示词（含鼓励式默认模板与变量）、禁止话题、试聊预览 |
| | `ai/assistant`、`ai/model`、`ai/log` | 保留：后台 AI 助手、模型管理、调用日志 |
| 系统管理 | `system/user`、`role`、`menu`、`dept` | 保留：RBAC 用户、角色、菜单、部门 |

### 任务内练习

孩子在学习空间点「开始练习」进入答题（`components/practice/`），做完提交即打卡，得分写入打卡记录，答错的题进入错题本。

| 题型 | 交互 | 判分 |
| --- | --- | --- |
| 选择 / 判断 | 大按钮点选，可点 🔊 读题 | 第一次答对 100 分；答错可请导师提示后再试一次（答对 60 分）；再错展示正确答案与讲解 |
| 填空 / 计算 | 输入后回车或提交 | 忽略全角半角、空格、末尾标点；数值等价也算对（如 1/2 与 0.5）；可配置多个可接受答案 |
| 单词卡 | 自动朗读单词，点卡片翻面看释义与例句，可读例句 | 孩子自评“认识 / 还不认识”，不认识的进错题本 |
| 跟读 | 听示范 → 点麦克风读 → 逐字（英文逐词）比对，读错标红 | 按最长公共子序列计算吻合度，多读的内容扣一半；英文忽略单复数，中文数字与阿拉伯数字互通；≥70 分通过，最多读 3 次取最好成绩，读不了可以跳过 |
| 听写 | 自动朗读字词（中文后面接一遍只读不显示的组词，如“荷叶的荷”，区分同音字），可再听、慢速听；显示释义提示和字数 | 输入作答：忽略大小写、空格、全角半角，可配置多个可接受写法，答错可请导师提示（字母数 / 首字母、拼音）后再试，再错逐字标出写错的地方；也可以写在本子上，点「对答案」后自评，自评结果采信前端 |
| 背诵检查 | 原文盖住（只显示字数圆点），点麦克风连续识别，背完逐字比对并标红遗忘处 | 同跟读的吻合度算法；「首字提示」扣 10 分、「看一眼原文」（几秒后自动盖住）扣 20 分；≥60 分算背过，最多背 3 次取最好成绩 |
| 听音选图 | 自动朗读单词或句子（看不到文字），点选对应的图片 | 同选择题 |
| 连连看 | 左右两列配对（右侧打乱），点英文时会读出来 | 一次没错 100 分，每连错一次扣 15 分，最低 40 分；60 分以上算通过 |
| 拼句子 | 点词块按顺序拼成句子，可点掉重来，英文可以读一读 | 拼好的句子与正确句子比较（忽略空格、大小写、末尾标点），同选择题的两次机会；中文用词块拼句也适用 |
| 情景对话 | 角色（emoji）用英语说一句并朗读，孩子用语音或打字回答，可看“可以这样说”的参考回答 | 每轮回答包含任一关键词即通过（词组逐词匹配，单复数通用）：第一次就说对 100 分，看了提示或第二次说对 70 分，跳过 0 分；取平均，60 分以上算通过 |

成绩页：平均分、星级（做完至少 1 颗星）、错题与正确答案、心情。题目来源：任务列表「练习题」编辑器（手动录入 / AI 出题），或「AI 拆解周大纲」时勾选同时生成练习题。判分规则在 `src/utils/practice.ts`，后端提交时应按同样规则复核选择 / 判断 / 填空 / 输入作答的听写（`isObjective()` 标明哪些答案需要复核，包括听音选图、拼句子；单词卡、本子自评、跟读、背诵、连连看、情景对话只能采信前端结果）。情景对话目前按关键词判断，后端可以换成大模型判断回答是否切题。

### 故事馆

故事（`src/api/story.ts`）由若干段组成，每段一张插图（emoji，可换成图片）和 50~100 字正文，段后可带一个思考题：

| 思考题 | 说明 |
| --- | --- |
| 🔮 猜一猜 `predict` | 读到一半猜后面的发展，下一页开头揭晓猜得对不对（不能放在最后一段） |
| 🤔 想一想 `why` / 🧠 动动脑 `logic` | 有标准答案的因果、推理题，答错有一次重试机会，之后展示讲解；计入“动脑题”正确率 |
| 💬 说一说 `open` | 没有标准答案，孩子写下或说出想法后由 AI 导师回应；`ai_hint` 是给 AI 的回应要点（如安全提醒），孩子看不到。想法会出现在家长的阅读记录和每日反馈里 |

#### 时间长河

每篇故事带 `region`（`cn` 中国 / `world` 世界）、`era`（时期）、`year`（公元前为负数，神话为 `null`）和 `year_label`（展示用，如“东汉 · 公元 132 年”）。时期定义在 `src/utils/story.ts` 的 `STORY_ERAS`，每个时期同时给出中国和世界的名称和一句话介绍：

| 时期 | 中国 | 世界 |
| --- | --- | --- |
| 神话时代 | 远古神话（山海经等） | 各民族的神话（希腊、北欧等） |
| 约前 3000 – 前 771 | 夏 · 商 · 西周 | 古埃及 · 两河流域 |
| 前 770 – 前 221 | 春秋战国 | 古希腊 |
| 前 221 – 220 | 秦 · 汉 | 古罗马 |
| 220 – 589 | 三国 · 两晋 · 南北朝 | 罗马帝国分裂 |
| 581 – 960 | 隋 · 唐 · 五代 | 中世纪早期 |
| 960 – 1368 | 宋 · 元 | 中世纪盛期 |
| 1368 – 1840 | 明 · 清 | 文艺复兴 · 大航海 |
| 1840 – 今天 | 近现代 | 工业革命与现代 |

故事馆的时间长河以历史地图为主视图；完整的“📜 中西对照年表”收在右侧抽屉里，点任意条目（大事或故事的 📍）会关掉抽屉、在地图上跳到那一年并选中它。年表不再单独画对照图和时期导航——这两件事由地图底部的时间轴完成，避免两处内容重复。

**历史地图**（`components/story/HistoryAtlas.vue` + `AtlasScrubber.vue`），参考历史地图集的布局：

- 底图是 Natural Earth 公有领域数据，用 `d3-geo` 画成 SVG，打开地图时才按需加载：
  - 陆地轮廓（`world-atlas` 包 `land-50m`，约 180 KB gzip），不画今天的国界；
  - 河流、湖泊（`src/assets/geo/rivers.json` `lakes.json`，按等级分三档，放大后逐步显示支流和小湖，约 90 KB gzip）；
  - 中国今日省级界线（`provinces.json`，只含省与省之间的界线、不含国界，放大后以虚线显示，约 16 KB gzip），帮助孩子对照古今地名；
  - 地形晕渲（`src/assets/geo/relief.webp`，约 300 KB）：由 Natural Earth「Gray Earth」1:5000 万晕渲图重投影成与地图相同的投影，按海拔映射成羊皮纸色系——平原浅、高原和山地偏棕（青藏高原最深）、雪峰偏白，并叠加山脊明暗；水面透明。用 `python scripts/relief_build.py <GRAY_50M_SR_W.tif> src/assets/geo/relief.webp` 生成（改了 HistoryAtlas 的投影参数要同步改脚本）。
  - 山脉、名山、高原盆地平原沙漠、河流、海洋的中文名称在 `src/utils/mapLabels.ts` 手工标注（主要的全图显示，次要的放大后显示）。
  - 这几个 JSON 由 `scripts/ne_build.py` 从 Natural Earth 原始 GeoJSON 抽稀生成：下载 `ne_50m_rivers_lake_centerlines`、`ne_50m_lakes`、`ne_10m_admin_1_states_provinces_lines` 到一个目录后运行 `python scripts/ne_build.py <下载目录> src/assets/geo`。
- 右上角“🗂️ 图层”可开关地形起伏、河流湖泊、山脉、今日省界、古代地名、行程路线（记住选择）。
- **上线前注意**：在中国大陆公开发布含行政区界线的地图需要通过地图审核（取得审图号）。正式上线时建议把省界、海岸线换成国家地理信息公共服务平台（天地图）等提供的标准地图数据，或关闭省界图层。
- 每个时期在地图上标出当时的国家和地区名（`ERA_PLACES`，如战国七雄、罗马帝国、阿拉伯帝国、吐蕃），只标大致位置，不画疆域。
- 大事是小圆点、故事是带封面的圆章（读过有绿点），有行程的（张骞、玄奘、鉴真、郑和、马可·波罗、哥伦布、麦哲伦、秦长城、大运河、大秦使者等）画成流动的虚线。点标记弹出卡片：时间、地点、介绍，故事可以直接读。
- 底部时间轴：中国朝代、世界时期两条色带共用一根轴，每件大事一根小刻线；可以拖动、点击、▶ 播放，或用 ‹ › 跳到上一件 / 下一件大事、直接输入年份。播放经过某件事时会自动选中它；跨入新时期时地图自动飞到这个时期的范围。
- 右侧面板：当前朝代名和起止年、同时期的世界，中国和世界各一句介绍，以及这个时期的重大事件列表（按年份，还没到的年份变淡）。
- 地图可滚轮缩放、拖动平移，有“聚焦这个时期”“看全世界”按钮；可以只看中国或世界。神话等没有确切地点的条目列在地图左下角。

每篇故事和每件大事都带 `place`（地点名）、`lon` / `lat`（经纬度，没有确切地点为 `null`）和可选的 `route`（[经度, 纬度] 路线）；演示数据的坐标在 `src/mock/geo.ts`。家长在故事编辑器和“历史大事”里都可以填写地点、经纬度和路线（路线写成 `经度,纬度; 经度,纬度`）。

**年表**由三部分组成：

1. **中西对照年表**（`components/story/HistoryChart.vue`）：上面一条是中国朝代（`CN_PERIODS`，夏商周到新中国），下面一条是世界时期（`WORLD_PERIODS`），共用一根时间轴，左端单独留出“神话”区。比例尺分段压缩（`yearPos`），越早的年代压缩得越多，否则近两千年会挤成一小条。鼠标移到任意位置会显示那一年中国和世界分别处于什么时期；每篇故事是轴上的一个圆点（实心为读过），点圆点直接读，点色带跳到下面对应的时期。
2. **时期对照**：每个时期开头并排写着中国和世界当时的名称与一句话介绍。
3. **大事和故事混排**：历史大事（`HistoryEvent`，演示数据 `src/mock/history.ts` 共 61 件）和故事按年份排进同一条时间线，左中国、中间年份、右世界。故事以带封面的卡片出现，是历史的一部分。可以只看中国 / 只看世界 / 只看故事。

家长在“故事管理 → 历史大事”里增删改大事；故事的时代、年份在故事编辑器里设置，时间说明不填会自动生成。

演示内容（`src/mock/stories.ts`）共 62 篇，根据公版原典和史料改写，每个时期中国、世界两边都有故事：

| 时期 | 中国 | 世界 |
| --- | --- | --- |
| 神话时代 | 精卫填海、夸父逐日、帝江、九尾狐、烛龙 | 普罗米修斯盗火、伊卡洛斯的翅膀 |
| 夏商西周 / 古埃及两河 | 大禹治水、药材里的甲骨文 | 金字塔是怎么建成的、特洛伊木马、第一届古代奥运会 |
| 春秋战国 / 古希腊 | 孔子因材施教、卧薪尝胆、田忌赛马、完璧归赵、李冰修都江堰、守株待兔、刻舟求剑、自相矛盾 | 狐狸和葡萄、苏格拉底的提问、阿基米德和金王冠 |
| 秦汉 / 古罗马 | 秦始皇统一文字、张骞出使西域、蔡伦改进造纸术、张衡和地动仪 | 罗马人的空中水渠、被火山灰埋住的庞贝城 |
| 三国两晋南北朝 / 罗马分裂 | 曹冲称象、闻鸡起舞、木兰从军、祖冲之算圆周率 | 女数学家希帕提娅、阿耶波多：是地球在转 |
| 隋唐五代 / 中世纪早期 | 玄奘西行、铁杵磨成针、鉴真东渡 | 数字“0”的诞生、巴格达的智慧宫 |
| 宋元 / 中世纪盛期 | 司马光砸缸、毕昇和活字印刷、郭守敬和《授时历》 | 维京人到达美洲、斐波那契的兔子、马可·波罗的东方之旅 |
| 明清 / 文艺复兴·大航海 | 郑和下西洋、李时珍写《本草纲目》 | 古登堡的印刷机、哥伦布横渡大西洋、达·芬奇的笔记本、麦哲伦船队环球航行、伽利略和两个铁球、牛顿和苹果 |
| 近现代 | 林则徐虎门销烟、詹天佑修铁路、钱学森回国、屠呦呦和青蒿素 | 爱迪生和电灯、居里夫人和镭、莱特兄弟造飞机、人类登上月球 |

其中 6 篇山海经和神话故事带异兽图鉴卡片。第一次读完加积分，重读不加分；勋章规则新增“读完故事”“收集异兽”“走过的时代”（演示勋章“时光旅行家”：读过 5 个不同时代的故事）。

### 学习装扮（主题）

顶栏「🎨 学习装扮」切换界面主题，选择记在本机（`store/theme.ts`）：

| 主题 | 风格 |
| --- | --- |
| 🌞 阳光橙 `vivid` | 原来的橙色活泼风格，适合低年级 |
| 🌿 清新紫 `calm` | 参考“词间”：淡紫主色、浅绿辅助色、暖白纸面、英文用衬线体，圆角更大 |

颜色都定义在 `src/style.css` 的 `html[data-sb-theme]` 变量里（`--sb-primary` 主色、`--sb-primary-soft` 浅底、`--sb-paper` 纸面、`--sb-fill` 填充、`--sb-border` 边框、`--sb-text-*` 文字、`--sb-accent` 辅助色、`--sb-highlight` 重点词、`--sb-font-en` 英文字体等），Naive UI 组件的主色由 `theme.overrides` 同步。**新写的样式请用这些变量，不要写死品牌色**；学科色、成功绿 / 信息蓝 / 警告等状态色、历史地图的羊皮纸配色不随主题变化。主操作按钮用 `type="primary"`，AI 类按钮保留 `type="warning"` 以示区分。

孩子账号侧栏底部显示“正在学习”的课本（优先英语），点击进入英语精读或我的课本。

### 英语学习

参考“词间”，围绕“每天一点点”组织：

- **学习空间横幅**（`components/english/EnglishToday.vue`）：“今天，和导师闯过这一课！”，显示当前单元（今天排到的英语任务所在单元 → 第一篇没读过的课文）、课文名和句数，“开始精读”和“复习生词 N”两个入口。
- **课程库排课**：每个英语单元的 Part A 增加“课文精读”知识点（`kind = 'read'`）。学习空间里这类任务的按钮是「去精读」，直接打开对应单元的课文；读完自动给任务打卡。
- **英语精读**（`views/english/read`）与**我的单词**（`views/english/words`），见上面功能表；规则和表结构见仓库根目录 `docs/db/english.sql`。
- **课文来源**：教材课文有版权，平台不自带。家长在「任务中心 → 英语课文」对照课本录入（只在自己家里可见）；演示数据是按三年级上册 6 个单元主题和单词编写的**原创短文**（`src/mock/english.ts`），不是教材原文。逐词释义来自词典（演示词典只收演示课文用到的词，后端可导入开源词典），课文可以用“单词=中文”覆盖个别词义。
- **联动**：任务练习里英语单词卡选“还不认识”的词，也会放进我的单词。

### 课程库

数据分四层（`src/api/course.ts`，建表语句见仓库根目录 `docs/db/course.sql`）：教材（`course_book`，学科 + 年级 + 上下册 + 版本）→ 单元（序号、标题、单元要点、建议周数）→ 课（课文 / 古诗文 / 口语交际 / 习作 / 语文园地 / 快乐读书吧 / 英语分部分 / 综合与实践）→ 知识点（类型、标题、要求、条目、时长、等级）。

- **知识点 = 排课单位**：一个知识点生成一个 10~15 分钟的主线任务（`task.source = 'course'`，`task.point_id` 关联）。知识点进度不单独存表，由关联任务推出：没有任务 = 未学，任务未完成 = 已排课，任务完成 = 已学（成绩取打卡记录）。删掉任务或跳过，知识点就回到“未学”，下次排课会重新排上。
- **排课规则**：每科按 单元 → 课 → 知识点 的顺序取未学的知识点，按“开始周 + 学习日 + 周数”展开日期（今天以前的日子跳过），每天每科取设定的个数。权重按等级：基础 3、重点 4、拓展 2。确认时后端再查一遍，防止重复排。
- **自动出题**（`mock/course.ts` 的 `pointQuestions`，后端照此实现）：英语单词条目 `单词|释义|emoji` → 单词卡 + 听音选图 + 连连看；英语句型 → 跟读 + 拼句子；背诵条目（古诗、文言原文）→ 背诵检查；数学 `题目=答案` → 填空题。没有条目的知识点不出题，孩子开始任务时计时打卡，家长可以在任务里再用 AI 出题。
- **权限**：教材内容只有管理员能改（`course:manage:edit`），因为是所有家庭共用的；家长可以自动排课（`course:plan:apply`）和看进度。
- **版权**：现代课文只存篇名，古诗、文言等公版作品才存原文；单元要点、知识点、英语句型是教研整理的参考，不是教材原文。
- **演示内容**（`src/mock/course.ts`）：三年级**上册**三科，按 2025~2026 学年在用的新教材目录整理：语文统编版 8 个单元 26 课 61 个知识点（含 6 首古诗和文言文《司马光》原文）；数学人教版 7 个单元 + 2 个综合与实践，共 24 个知识点（计算类带练习算式）；英语 PEP 6 个单元 + Revision，共 25 个知识点（单词带 emoji）。数学单元序号按目录顺序编排，请对照课本核对；下册的新版目录还没核实，以后按同样结构补充。小米（三年级）最近一批主线任务已换成课本知识点，演示大约学到全书 40%。

### 视频库

视频（`src/api/video.ts`）有两种来源，平台不抓取、不托管有版权的动画，由家长 / 管理员添加：

| 来源 | 保存 | 播放 | 观看时长 |
| --- | --- | --- | --- |
| B 站 `bilibili` | `bvid` + `page`（分 P） | B 站官方外链播放器 `player.bilibili.com/player.html`（关闭自动播放和弹幕，iframe 带 sandbox，不允许跳转顶层页面） | iframe 跨域读不到进度，按“播放器打开且页面可见”的秒数累计；跳到某句时带 `t` 参数重新加载播放器 |
| 上传 `upload` | `file_url`、文件名、大小（`POST video/upload`，multipart 字段 `file`，前端限制 500 MB） | `<video>`（禁止下载、画中画、倍速） | 只累计真正在播放的时间，拖动进度条不算；记住播放位置，下次接着看 |

- **看完**：累计观看达到时长的 80%（`COMPLETE_RATIO`）。没有练习题的视频看完即完成；有练习题的要看完再答题（后端 `video/finish` 也会检查是否看够），答完才算完成。第一次完成加视频积分，三星再加 2 分。
- **练习题**：和任务题目存在同一张表，`task_id = 0`、`video_id` 标明所属视频，判分规则同任务练习；答错的题进错题本（来源显示为“🎬 视频名”）。
- **观看限制**（每个孩子一份 `VideoSetting`）：`daily_minutes` 每天最多看几分钟，到时间视频暂停（B 站播放器卸载），已看够时长的视频仍可答题，当天不能再打开新视频；后端在 `video/watch` 里按剩余额度截断上报的秒数。`rest_minutes` 连续看多久提醒休息，暂停并倒计时 `rest_seconds` 秒后才能继续。`sources` 允许的来源（B 站外链播放器播完可能显示推荐，介意的家长可以只允许上传文件）。
- **上报**：观看中每累计 15 秒、暂停休息、关闭、切走页面时调用 `video/watch`（`seconds` 为新增秒数），同一孩子同一天同一视频合并为一条观看记录。每日反馈里显示当天看的视频。
- 新勋章规则“看完学习视频”（演示勋章“小小观影家”：看完 5 个）。
- 演示数据（`src/mock/videos.ts`）：自然拼读入门 4 集、英语启蒙小剧场 4 集、身边的科学、古诗动画、认识几分之一，都**没有填真实的 B 站地址或文件**，播放器显示占位，演示模式下可以“20 倍速模拟播放”体验答题流程。在视频管理里粘贴 B 站链接或上传本地视频即可真实播放（演示模式上传的文件只在当前页面有效，刷新后失效）。

### AI 导师交互

- **常驻入口**：`components/tutor/TutorWidget.vue`，每个页面右下角显示卡通导师并不时冒出提示气泡，点击展开对话面板（手机上全屏）。可在导师设置中关闭，关闭后只在学习空间出现。
- **语音输入**：大圆按钮调用浏览器 `SpeechRecognition`（Chrome / Edge / Safari，需 HTTPS 或 localhost），说话时用麦克风音量驱动声波动画；拿不到麦克风音量时播放模拟声波；不支持语音识别的浏览器自动切到打字。
- **回复**：气泡框展示，同时用 `speechSynthesis` 朗读（可静音、可点 🔊 重听）；附带“💡 探索线索”可一键追问；后端返回的 `effect`（star / confetti）触发成就动效，`points` 显示奖励积分。
- 动效与动画均遵循系统“减少动态效果”设置。

## RBAC 菜单与权限标识

后端 `sys_menu` 初始数据请与下表一致（完整定义见 `src/mock/data.ts` 的 `menus`）。组件路径对应 `src/views/<component>.vue`。

| 菜单 | 类型 | 路由 | 组件 | 权限标识（按钮） |
| --- | --- | --- | --- | --- |
| 学习空间 | C | `study/space` | `study/space/index` | `study:space:view` |
| 故事馆 | C | `story/hall` | `story/hall/index` | `story:hall:view` |
| 视频库 | C | `video/hall` | `video/hall/index` | `video:hall:view` |
| 英语精读 | C | `english/read` | `english/read/index` | `english:read:view` |
| 我的单词 | C | `english/words` | `english/words/index` | `english:words:view` |
| 我的课本 | C | `course/book` | `course/book/index` | `course:book:view` |
| 任务中心 | M | `task` | | |
| ├ 主线任务 | C | `main` | `task/main/index` | `task:main:list`（`add` `edit` `remove` `split`） |
| ├ 支线任务 | C | `side` | `task/side/index` | `task:side:list`（`add` `edit` `remove`、`task:wish:audit`） |
| ├ 故事管理 | C | `story` | `task/story/index` | `story:manage:list`（`add` `edit` `remove`） |
| ├ 视频管理 | C | `video` | `task/video/index` | `video:manage:list`（`add` `edit` `remove`、`video:setting:edit`） |
| ├ 课程库 | C | `course` | `task/course/index` | `course:manage:list`（`course:manage:edit` 编辑教材内容、`course:plan:apply` 自动排课） |
| └ 英语课文 | C | `entext` | `task/entext/index` | `english:text:list`（`english:text:edit`） |
| 成长记录 | M | `growth` | | |
| ├ 打卡记录 | C | `checkin` | `growth/checkin/index` | `growth:checkin:list` |
| ├ 错题本 | C | `wrong` | `growth/wrong/index` | `growth:wrong:list`（`remove`） |
| └ 勋章墙 | C | `badge` | `growth/badge/index` | `growth:badge:list`（`edit` `award`） |
| 亲子反馈 | M | `feedback` | | |
| ├ 每日反馈 | C | `daily` | `feedback/daily/index` | `feedback:daily:list`（`comment`） |
| └ 学习周报 | C | `weekly` | `feedback/weekly/index` | `feedback:weekly:list`（`generate`） |
| 家庭成员 | M | `family` | | |
| ├ 孩子档案 | C | `child` | `family/child/index` | `family:child:list`（`add` `edit` `remove`） |
| └ 家长账户 | C | `parent` | `family/parent/index` | `family:parent:list`（`edit`） |
| AI 中心 | M | `ai` | | |
| ├ AI 导师设置 | C | `tutor` | `ai/tutor/index` | `ai:tutor:config`（`edit`、`chat`） |
| ├ AI 助手 | C | `assistant` | `ai/assistant/index` | `ai:assistant:use` |
| ├ 模型管理 | C | `model` | `ai/model/index` | `ai:model:list`（`edit`） |
| └ 调用日志 | C | `log` | `ai/log/index` | `ai:log:list` |
| 系统管理 | M | `system` | | 用户 / 角色 / 菜单 / 部门：`system:<模块>:list|add|edit|remove`，`system:user:resetPwd` |

角色建议：`admin` 超级管理员（`*:*:*`）、`parent` 家长、`child` 孩子。数据范围由后端控制：家长只能访问自己的孩子，孩子只能访问自己（`auth/info` 返回 `member` 字段标识登录账号对应的家庭成员）。

## 接口约定（供后端实现）

统一响应 `{ code: 0, msg, data }`，`code≠0` 为业务错误，`70001` / HTTP 401 为登录失效；分页为 `{ list, pager: { page, page_size, total_rows } }`。日期使用 `YYYY-MM-DD`，时间为 Unix 秒。所有类型定义见 `src/api/*.ts`，演示实现见 `src/mock/index.ts`。

| 分组 | 接口 |
| --- | --- |
| 认证 | `POST auth/login`、`GET auth/info`（含 `member`）、`GET auth/routers`、`POST auth/profile`、`POST auth/password` |
| 家庭 | `GET family/child/options` `family/child/list`，`POST family/child/add|edit|remove`；`GET family/parent/list`，`POST family/parent/add|edit|remove` |
| 任务 | `GET task/list`（track、child_id、week_start、subject、status）`task/today`，返回的任务含 `question_count`、`score`；`POST task/add|edit|remove|status`、`task/split`（AI，返回预览，`gen_questions` 时每个知识点附带题目）、`task/batchAdd`（同时保存题目） |
| 支线 | `GET side/box/list`，`POST side/box/add|edit|remove|draw`；`GET side/wish/list`，`POST side/wish/add|audit` |
| 练习 | `GET practice/questions`，`POST practice/submit`（复核判分、写打卡记录与得分、收录错题，返回打卡结果 + 得分 / 星级 / 新增错题数）、`POST practice/hint`（AI 提示） |
| 题目 | `GET question/list`，`POST question/save`（整体保存某任务的题目）、`POST question/generate`（AI 出题预览） |
| 错题本 | `GET wrong/list`（含 `stats`，`order=review` 按复习优先级），`POST wrong/review|remove` |
| 故事馆 | `GET story/hall`（列表含是否读过、今日推荐、统计）`story/detail` `story/creatures`；`POST story/discuss`（AI 回应“说一说”）、`story/finish`（复核思考题、写阅读记录、首次读完加积分并解锁图鉴、检查勋章） |
| 历史大事 | `GET story/event/list`（`region` `era` `keyword`）；`POST story/event/add|edit|remove`。`story/hall` 同时返回上架的 `events` |
| 故事管理 | `GET story/list`（可按 `category` `region` `era` 筛选，按时间轴排序）`story/reads`；`POST story/add|edit|remove`、`story/generate`（AI 草稿预览） |
| 课程库 | `GET course/book/list`（`subject` `grade` `term`，含单元数、知识点数）`course/book/detail`（单元树，含课和按顺序排好的知识点）；`POST course/book|unit|lesson|point/save`（有 id 为修改）、`course/book|unit|lesson/remove`（有下级时拒绝）、`course/point/remove`（已排的任务保留、解除关联）、`course/sort`（`type` + `ids`） |
| 排课与进度 | `GET course/progress`（`child_id` `book_id`，每个知识点的状态、任务、日期、成绩）`course/child/books`（孩子年级的教材及已学 / 已排数）；`POST course/plan/preview`（返回 `items` 与每本剩余未排数 `left`）、`course/plan/apply`（生成任务和练习题，返回 `added` `questions`） |
| 英语精读 | `GET english/texts`（孩子年级英语教材下可见的课文，按单元分组，含读过次数）`english/text/detail`（课文 + 本课词条 `dict` + 单元重点词 `keys` + 孩子已标记 `marks`）；`POST english/read/finish`（记读完、首次加分、同单元精读任务自动打卡，返回 `task_done`） |
| 我的单词 | `GET english/words`（`filter`：all / due / meaning / sound / both / mastered，`keyword`；含 `stats`）；`POST english/word/mark`（同标记再点为取消）、`english/word/note`、`english/word/remove`、`english/word/review`（`results: [{id, ok}]`） |
| 英语课文 | `GET english/text/list`（`unit_id`，演示 + 自己录入的）；`POST english/text/save|remove`、`english/text/annotate`（AI 拆句并补翻译预览） |
| 视频库 | `GET video/hall`（按孩子允许的来源过滤，含每个视频的完成情况、播放位置、累计秒数、最好成绩，今天已看秒数和观看设置）`video/detail` `video/questions`；`POST video/watch`（累加观看秒数并按每日限制截断、记播放位置；没有题的视频看够即完成并加积分）、`video/finish`（检查看够时长、复核判分、收录错题、首次完成加积分、检查勋章） |
| 视频管理 | `GET video/list`（`subject` `source` `series` `keyword`，按合集和集数排序）`video/series` `video/watches`；`POST video/add|edit|remove`（删除时一并删除练习题）、`video/upload`（multipart）、`video/questions/save`、`video/questions/generate`（AI 按重点单词和句子出题预览）；`GET video/setting`，`POST video/setting/save` |
| 进度 | `POST progress/checkin`（返回积分、连续天数、新勋章、是否全部完成）；`GET progress/list` `progress/calendar` `progress/board` |
| 勋章 | `GET badge/list` `badge/child`；`POST badge/add|edit|remove|award` |
| 反馈 | `GET feedback/daily`（含当天的 `stories` 阅读记录和 `videos` 观看记录），`POST feedback/comment`；`GET feedback/weekly/list`，`POST feedback/weekly/generate|guidance` |
| AI | `ai/model/*`、`ai/log/*`、`ai/assistant/*`；`GET ai/tutor/config`，`POST ai/tutor/save|chat|preview` |

`ai/tutor/chat` 返回 `{ reply, follow_up, effect: 'star'|'confetti'|'none', points }`；后端负责把导师提示词中的 `{{child_name}}` `{{grade}}` `{{interests}}` `{{today_tasks}}` `{{tutor_name}}` `{{max_chars}}` 替换为实际值。

## 目录结构

```
src/
  api/          auth / system / ai / assistant / study（业务）/ practice（练习、错题本）/ story（故事馆）/ video（视频库）/ course（课程库）/ english（精读与生词）
  components/   tutor/（导师形象、对话、声波、常驻入口）、practice/（答题流程、单词卡、跟读 / 背诵、听写、连连看、拼句子、情景对话、题目编辑）、story/（故事阅读器、历史地图）、video/（播放器、观看面板）、course/（课本进度）、english/（单词卡片、学习空间英语横幅）、TaskTable、WeekBars
  directives/   v-permission
  layout/       侧边栏 + 顶栏（孩子切换器）+ 常驻导师
  mock/         演示数据与接口（VITE_MOCK=true）
  router/       静态路由 + 按菜单动态注册路由
  store/        user（权限）、family（当前孩子）、tutor（导师配置）
  utils/        请求、权限匹配、分页表格、语音、成就动效、学科常量与日期
  views/        dashboard / study / story / task / growth / feedback / family / ai / system / login / profile
```

## 新增页面

1. 在 `src/views/` 下新建页面，如 `src/views/growth/report/index.vue`
2. 后端添加接口并配置权限标识
3. 「菜单管理」新增菜单：类型「菜单」，组件路径 `growth/report/index`，权限标识 `growth:report:list`
4. 「角色管理」中为角色勾选新菜单，相关用户重新登录后生效
