# 我的小书房（孩子端）

孩子用的学习入口。首页是 3D 的「我的小书屋」（three.js），点家具进功能：书桌 → 课本、书架 → 故事馆、望远镜 → 星辰学院、墙上 → 荣誉墙 / 作品架。画面铺满全屏：左边是剖开的房子，右边是院子，院子里有学习助手自己的小屋。书屋可以装扮，但**只换款式**：家具位置固定，每件家具、墙纸、地板、房子外观都能换样子，有些款式要学习积分解锁；白天黑夜跟着设备时间、春夏秋冬跟着月份（`room/clock.ts`）。画面不转动、不缩放；点房子进屋（屋里学习），在屋里点院子或侧滑后退出门（院子里和助手玩），助手可以跟着进出。
学习助手（frontadmin 里的 3D 毛绒形象）只在院子和它的小屋里活动：自己溜达、晚上回小屋睡觉；点它出互动菜单（聊天、喂食、玩、摸头、跟我走、装扮、猜拳、猜谜语、小知识；菜单和聊天框在屏幕左边，不挡院子），双击戳一戳，按住拎起来放到院子别处，拎着快速一甩就飞出去（撞到篱笆弹回来、转晕，空中可以接住），来回划是摸摸头。
家长上传了自定义形象的，院子里是一张纸片立牌。房子和院子外面有天：白天蓝天白云、傍晚晚霞、夜里星星月亮和萤火虫，春天飘花瓣有蝴蝶、秋天落叶、冬天下雪（`room/ambience.ts`，跟着时间变）。完成任务的零食只由孩子端发（按今天完成数，记录跟着养成数据同步）。
验收标准见 `ACCEPTANCE.md`。
**纸艺立体书只用在教学的一步步讲解里**（课本、故事、星辰学院的“听老师讲”，参考 The Folded Atlas 的讲法）；星辰学院、视频库、单词等页面本身就是 frontadmin 原来的页面：3D 弯曲翻页，知识点编成小故事，纸片角色走动、出场、说话，关键处停下来让孩子动手或回答。
iPad 只用横屏（竖着拿会提示横过来），电脑也能用（方向键翻页，Esc 返回，空格暂停讲课）。添加到 iPad 主屏幕后全屏打开。

和 `frontadmin`（家长 / 管理员用）共用同一个 Go 后端、同一套账号。**不用登录**：打开就是书屋；家长在 `#/setup` 登录一次、选好孩子，这台设备拿到孩子账号的一年期凭证（表 `kid_device`，可吊销），以后直接进。没登录的设备自动领一个**体验账号**（`auth/guest`，服务器上没有家长的体验孩子，按 IP 限次数，半年不用自动清理），所有功能都能用；家长登录设置设备时可以把体验记录并到自己孩子名下（`backend/internal/controller/guest.go`）。

## 运行

```bash
./local.sh start        # 仓库根目录：后端 :8005、管理后台 :5174、孩子端 :5190
cd web && npm run typecheck   # 类型检查
cd web && npm run build       # 生产构建到 web/dist（接口地址同域名，由 Nginx 转 /admin、/media）
```

## 代码

| 路径 | 内容 |
| --- | --- |
| `vite.config.ts` | `@/xxx` 先找 `web/src/xxx`，没有再用 `frontadmin/src/xxx`（共用接口封装、朗读、学习助手形象）；`utils/request.ts`、`discrete.ts`、`token.ts`、`store/user.ts`、`store/family.ts` 是孩子端自己的版本；Naive UI 按需引入（`unplugin-vue-components`），只在原来的页面里用 |
| `src/views/Room.vue`、`src/room/` | 3D 书屋：`RoomScene.ts`（场景、镜头铺满全屏、灯光、点选、助手的手势）、`catalog.ts`（固定的家具位子和每个位子的款式，全用代码搭）、`yard.ts`（房子外观、院子、助手小屋）、`PetActor.ts`（助手在院子里走动、回小屋、被拎起、跟着走）、`layout.ts`（款式选择 v2、墙纸地板房子院子、本机存储；旧的 v1 自由摆放布局读进来会转换）、`DecorPanel.vue`（装扮抽屉）；布局同步到后端 `kid/room`（表 `kid_room`）；不支持 WebGL 时显示按钮入口 |
| `src/helper/` | 学习助手：`useHelper.ts`（从 frontadmin `TutorWidget.vue` 搬来的心情、养成、互动、小游戏、自己做动作）、`HelperMenu.vue`（互动菜单）、`HelperChat.vue`（聊天，从 `TutorChat.vue` 改成不依赖 Naive UI）；没绑定设备时养成数据只存本机 |
| `src/views/Setup.vue` | 设置这台设备（家长登录 → 选孩子 → 绑定） |
| `src/views/AdminShell.vue` | 原来的页面：`/lab/hall` 星辰学院、`/video/hall`、`/english/words`、`/english/read`、`/course/book`、`/story/hall`、`/study/space`（地址和后台一样），包上 Naive UI 环境和“回书屋”；提供 `sb-pop-lesson`（星辰学院“听老师讲”）、`sb-pop-course`（课本有立体书脚本的课）两个钩子 |
| `src/book/PopLessonPlayer.vue`、`src/book/academy.ts` | 盖在原页面上的一节立体书课；`academy.ts` 把星辰学院原有的课自动排成几跨页（故事、翻盖讲要点、真实任务、谁在做、动手做），纸偶素材 `academy.*` 在 `backend/manifest/assets` |
| `src/room/yard.ts` 的 `buildFacade` | 房子外面（墙、门窗、四坡屋顶）；`RoomScene.setInside()` 进屋 / 出门的动画（点房子 / 点院子） |
| `src/book/types.ts` | 立体书“页面脚本”格式：跨页、印刷内容、纸片机关、讲课步骤（以后由大模型按这个格式写） |
| `src/book/Book.vue`、`LeafStrip.vue` | 书本身（CSS 3D）：翻开封面、弯曲翻页（纸切成竖条一条挂一条）、纸片先倒下再立起、转书 / 换视角、角色动画（move / show / hop / 说话） |
| `src/book/items/` | 纸片机关：立片、卡片、平铺、立体盒子、小正方体、翻盖、转盘、拉条、牌子 |
| `src/book/chapters.ts` | 各章：书桌、课本目录、还没做好的章节、一节立体书课 |
| `src/book/lessons/` | 样课脚本（《观察物体》）、讲课播放（互动 / 讲座）、字幕和提问卡 |
| `src/book/assets.ts` | 素材按 key 从后端素材库取（`asset/list`，表 `asset`，内置素材在 `backend/manifest/assets`） |

## 部署

`deploy.sh install` 构建后台时会接着构建孩子端，同时放到两个地方：`web/dist`（孩子端单独的站点，Nginx 指到这里，和在 web 目录 `npm run build` 的结果一样）和后台产物的 `kid/` 子目录（`frontadmin/dist/kid/`，用后台同一个网址加 `/kid/` 也能打开）。孩子端打开时比对 `version.json`，部署了新版本会自动重新打开。孩子端复用 frontadmin 的源码和依赖，所以要先装好 frontadmin 的依赖（脚本里先构建后台就是这个顺序）。
