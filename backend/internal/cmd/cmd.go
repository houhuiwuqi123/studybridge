// Package cmd 启动：建表、写初始数据、注册路由
package cmd

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	c "studybridge/internal/controller"
	"studybridge/internal/library/resp"
	"studybridge/internal/middleware"
	"studybridge/internal/service/account"
	"studybridge/internal/service/asset"
	"studybridge/internal/service/course"
	"studybridge/internal/service/llm"
	"studybridge/internal/service/story"
	"studybridge/internal/service/video"
)

// Run 启动 HTTP 服务（阻塞）
func Run(ctx context.Context) error {
	if g.Cfg().MustGet(ctx, "app.autoMigrate", true).Bool() {
		if err := migrate(ctx); err != nil {
			return err
		}
		if err := seed(ctx); err != nil {
			return err
		}
		if err := asset.Sync(ctx); err != nil {
			return err
		}
	}
	c.WarnDefaultAdmin(ctx)
	// 电子课本整理队列：接着整理上次没完成的页
	course.StartWorker()
	// 讲一讲：上次没画完的情境图接着画
	course.ResumeTalkImages()
	// 内容自动化：每天早上检查一次
	story.StartScheduler()
	video.StartScheduler(c.SaveVideoQuestionsFunc)
	// 孩子端体验账号：每天调大模型有次数上限；长期不用的每天清理一次
	llm.Guard = c.GuestAiGuard
	go func() {
		for {
			if n, err := c.CleanupGuests(context.Background()); err != nil {
				g.Log().Warning(ctx, "清理体验账号失败:", err)
			} else if n > 0 {
				g.Log().Info(ctx, "清理了长期不用的体验账号:", n)
			}
			time.Sleep(24 * time.Hour)
		}
	}()
	// 后台任务只给发起它的人看
	resp.OwnerOf = func(r *ghttp.Request) string {
		if se := account.Current(r); se != nil && se.User != nil {
			return strconv.FormatInt(se.User.Id, 10)
		}
		return ""
	}
	s := g.Server()
	// 上传的视频（随机文件名）由 <video> 直接播放
	media := filepath.Join(g.Cfg().MustGet(ctx, "app.storagePath", "storage").String(), "media")
	_ = os.MkdirAll(media, 0o755)
	s.AddStaticPath("/media", media)
	s.Group("/admin", func(group *ghttp.RouterGroup) {
		group.Middleware(middleware.BodyLimit, middleware.CORS)
		group.POST("/auth/login", resp.H(c.Login))
		// 孩子端没登录时领体验账号（按 IP 限次数）
		group.POST("/auth/guest", resp.H(c.KidGuest))
		group.GET("/health", resp.H(health))
		group.GET("/asset/pick", resp.H(c.AssetPick))

		group.Group("/", func(group *ghttp.RouterGroup) {
			group.Middleware(middleware.Auth)
			// 账号
			group.GET("/auth/info", resp.H(c.Info))
			group.GET("/auth/routers", resp.H(c.Routers))
			group.POST("/auth/profile", resp.H(c.Profile))
			group.POST("/auth/password", resp.H(c.Password))
			// 孩子端设备（记住孩子）
			group.POST("/auth/device/bind", resp.H(c.DeviceBind))
			group.GET("/auth/device/list", resp.H(c.DeviceList))
			group.POST("/auth/device/revoke", resp.H(c.DeviceRevoke))
			// 孩子端：我的小书屋
			group.GET("/kid/room", resp.H(c.KidRoom))
			group.POST("/kid/room/save", resp.H(c.KidRoomSave))
			group.POST("/kid/room/reset", resp.H(c.KidRoomReset))
			group.POST("/kid/guest/grade", resp.H(c.KidGuestGrade))
			// 家庭
			group.GET("/family/child/options", resp.H(c.ChildOptions))
			group.GET("/family/child/list", resp.H(c.ChildList))
			// 大模型
			group.GET("/ai/model/list", resp.H(c.AiModelList))
			group.POST("/ai/model/add", resp.H(c.AiModelAdd))
			group.POST("/ai/model/edit", resp.H(c.AiModelEdit))
			group.POST("/ai/model/remove", resp.H(c.AiModelRemove))
			group.POST("/ai/model/default", resp.H(c.AiModelDefault))
			group.POST("/ai/model/test", resp.H(resp.Async(c.AiModelTest)))
			group.POST("/ai/model/models", resp.H(c.AiModelModels))
			group.GET("/ai/log/list", resp.H(c.AiLogList))
			group.GET("/ai/log/detail", resp.H(c.AiLogDetail))
			group.GET("/ai/log/stats", resp.H(c.AiLogStats))
			// 星辰学院
			group.GET("/lab/hall", resp.H(c.LabHall))
			group.GET("/lab/game/progress", resp.H(c.LabGameProgress))
			group.POST("/lab/game/save", resp.H(c.LabGameSave))
			group.GET("/lab/star/lesson", resp.H(c.LabStarLesson))
			group.POST("/lab/star/lesson/generate", resp.H(resp.Async(c.LabStarLessonGenerate)))
			group.POST("/lab/star/learn", resp.H(c.LabStarLearn))
			group.POST("/lab/star/light", resp.H(c.LabStarLight))
			group.GET("/lab/star/report", resp.H(c.LabStarReport))
			group.POST("/lab/ai/scenario", resp.H(c.LabAiScenario))
			group.POST("/lab/ai/mentor", resp.H(resp.Async(c.LabAiMentor)))
			group.GET("/lab/star/talk", resp.H(c.LabStarTalk))
			group.POST("/lab/star/tryit", resp.H(c.LabStarTryit))
			group.GET("/lab/review", resp.H(c.LabReview))
			group.POST("/lab/review/answer", resp.H(c.LabReviewAnswer))
			group.GET("/lab/project", resp.H(c.LabProject))
			group.POST("/lab/project/make", resp.H(resp.Async(c.LabProjectMake)))
			group.POST("/lab/project/mentor", resp.H(resp.Async(c.LabProjectMentor)))
			group.POST("/lab/project/done", resp.H(c.LabProjectDone))
			group.POST("/lab/star/summary", resp.H(resp.Async(c.LabStarSummary)))
			group.POST("/lab/star/talk/make", resp.H(resp.Async(c.LabStarTalkMake)))
			group.POST("/lab/star/talk/ask", resp.H(resp.Async(c.LabStarTalkAsk)))
			group.POST("/lab/room/log", resp.H(c.LabRoomLog))
			group.GET("/lab/room/ws", resp.H(c.LabRoomWS))
			group.GET("/lab/plaza", resp.H(c.LabPlaza))
			// 后台任务（调大模型等慢活）的进度和结果
			group.GET("/job/status", resp.H(resp.JobStatus))
			// 探索工坊：尝试记录（作品集）
			group.GET("/lab/history", resp.H(c.LabHistory))
			group.GET("/lab/attempts", resp.H(c.LabAttempts))
			group.POST("/lab/attempt/start", resp.H(c.LabAttemptStart))
			group.POST("/lab/attempt/save", resp.H(c.LabAttemptSave))
			group.POST("/lab/ask/reply", resp.H(c.LabAskReply))
			group.POST("/lab/photo", resp.H(c.LabPhoto))
			// 课本：教材内容
			group.GET("/course/book/list", resp.H(c.CourseBookList))
			group.GET("/course/book/detail", resp.H(c.CourseBookDetail))
			group.POST("/course/book/import", resp.H(c.CourseBookImport))
			group.POST("/course/book/save", resp.H(c.CourseBookSave))
			group.POST("/course/book/hide", resp.H(c.CourseBookHide))
			group.POST("/course/book/remove", resp.H(c.CourseBookRemove))
			group.POST("/course/unit/save", resp.H(c.CourseUnitSave))
			group.POST("/course/unit/remove", resp.H(c.CourseUnitRemove))
			group.POST("/course/lesson/save", resp.H(c.CourseLessonSave))
			group.POST("/course/lesson/remove", resp.H(c.CourseLessonRemove))
			group.POST("/course/point/save", resp.H(c.CoursePointSave))
			group.POST("/course/point/remove", resp.H(c.CoursePointRemove))
			group.POST("/course/sort", resp.H(c.CourseSort))
			// 课本：家庭电子课本
			group.GET("/course/book/file", resp.H(c.CourseBookFile))
			group.GET("/course/book/file/raw", resp.H(c.CourseBookFileRaw))
			group.POST("/course/book/file/upload", resp.H(c.CourseBookFileUpload))
			group.POST("/course/book/file/setting", resp.H(c.CourseBookFileSetting))
			group.POST("/course/book/file/remove", resp.H(c.CourseBookFileRemove))
			// 课本：进度、排课、讲一讲、作业
			// 图画书故事课：看（登录就行）、生成 / 改 / 确认 / 导出 / 导入（要编辑教材内容的权限）
			group.GET("/course/story/list", resp.H(c.CourseStoryList))
			group.GET("/course/story/get", resp.H(c.CourseStoryGet))
			group.GET("/course/story/preview", resp.H(c.CourseStoryPreview))
			group.GET("/course/story/outline", resp.H(c.CourseStoryOutline))
			group.POST("/course/story/outline/save", resp.H(c.CourseStoryOutlineSave))
			group.POST("/course/story/make", resp.H(c.CourseStoryMake))
			group.POST("/course/story/save", resp.H(c.CourseStorySave))
			group.GET("/course/story/learned", resp.H(c.CourseStoryLearned))
			group.POST("/course/story/learned/save", resp.H(c.CourseStoryLearnedSave))
			group.POST("/course/story/learned/draft", resp.H(c.CourseStoryLearnedDraft))
			group.POST("/course/story/voice", resp.H(c.CourseStoryVoice))
			group.POST("/course/story/batch", resp.H(c.CourseStoryBatch))
			group.POST("/course/story/batch/stop", resp.H(c.CourseStoryBatchStop))
			group.GET("/course/story/export", resp.H(c.CourseStoryExport))
			group.POST("/course/story/import", resp.H(c.CourseStoryImport))
			group.GET("/course/lesson/talk", resp.H(c.CourseLessonTalk))
			group.POST("/course/lesson/talk/make", resp.H(resp.Async(c.CourseLessonTalkMake)))
			group.POST("/course/lesson/talk/ask", resp.H(resp.Async(c.CourseLessonTalkAsk)))
			group.GET("/hanzi", resp.H(c.Hanzi))
			// 素材库（纸片素材，孩子端立体书等通用）
			group.GET("/asset/categories", resp.H(c.AssetCategories))
			group.GET("/asset/list", resp.H(c.AssetList))
			group.POST("/asset/save", resp.H(c.AssetSave))
			group.POST("/asset/status", resp.H(c.AssetStatus))
			group.POST("/asset/restore", resp.H(c.AssetRestore))
			group.POST("/asset/remove", resp.H(c.AssetRemove))
			group.POST("/asset/upload", resp.H(c.AssetUpload))
			// 语音合成（朗读）
			group.GET("/tts/config", resp.H(c.TtsConfig))
			group.POST("/tts", resp.H(c.TtsSpeak))
			group.GET("/tts/voice/list", resp.H(c.TtsVoiceList))
			group.POST("/tts/voice/upload", resp.H(c.TtsVoiceUpload))
			group.POST("/tts/voice/remove", resp.H(c.TtsVoiceRemove))
			group.GET("/course/progress", resp.H(c.CourseProgress))
			group.GET("/course/child/books", resp.H(c.CourseChildBooks))
			group.POST("/course/plan/preview", resp.H(c.CoursePlanPreview))
			group.POST("/course/plan/apply", resp.H(c.CoursePlanApply))
			group.GET("/course/lesson/guide", resp.H(c.CourseLessonGuide))
			group.POST("/course/lesson/practice", resp.H(c.CourseLessonPractice))
			group.POST("/course/lesson/practice/submit", resp.H(c.CourseLessonPracticeSubmit))
			group.GET("/course/lesson/content", resp.H(c.CourseLessonContent))
			group.GET("/course/book/doc", resp.H(c.CourseBookDoc))
			group.POST("/course/book/organize", resp.H(c.CourseBookOrganize))
			// 学习主流程：任务
			group.GET("/task/list", resp.H(c.TaskList))
			group.GET("/task/today", resp.H(c.TaskToday))
			group.POST("/task/add", resp.H(c.TaskAdd))
			group.POST("/task/edit", resp.H(c.TaskEdit))
			group.POST("/task/remove", resp.H(c.TaskRemove))
			group.POST("/task/status", resp.H(c.TaskStatus))
			group.POST("/task/split", resp.H(resp.Async(c.TaskSplit)))
			group.POST("/task/batchAdd", resp.H(c.TaskBatchAdd))
			// 支线：兴趣盲盒 / 愿望清单
			group.GET("/side/box/list", resp.H(c.SideBoxList))
			group.POST("/side/box/add", resp.H(c.SideBoxAdd))
			group.POST("/side/box/edit", resp.H(c.SideBoxEdit))
			group.POST("/side/box/remove", resp.H(c.SideBoxRemove))
			group.POST("/side/box/draw", resp.H(c.SideBoxDraw))
			group.GET("/side/wish/list", resp.H(c.SideWishList))
			group.POST("/side/wish/add", resp.H(c.SideWishAdd))
			group.POST("/side/wish/audit", resp.H(c.SideWishAudit))
			// 打卡与进度、练习、错题本
			group.POST("/progress/checkin", resp.H(c.ProgressCheckin))
			group.GET("/progress/list", resp.H(c.ProgressList))
			group.GET("/progress/calendar", resp.H(c.ProgressCalendar))
			group.GET("/progress/board", resp.H(c.ProgressBoard))
			group.GET("/practice/questions", resp.H(c.PracticeQuestions))
			group.POST("/practice/submit", resp.H(c.PracticeSubmit))
			group.POST("/practice/hint", resp.H(c.PracticeHint))
			group.GET("/question/list", resp.H(c.QuestionList))
			group.POST("/question/save", resp.H(c.QuestionSave))
			group.POST("/question/generate", resp.H(resp.Async(c.QuestionGenerate)))
			group.GET("/wrong/list", resp.H(c.WrongList))
			group.POST("/wrong/review", resp.H(c.WrongReview))
			group.POST("/wrong/remove", resp.H(c.WrongRemove))
			// 勋章、亲子反馈
			group.GET("/badge/list", resp.H(c.BadgeList))
			group.POST("/badge/add", resp.H(c.BadgeAdd))
			group.POST("/badge/edit", resp.H(c.BadgeEdit))
			group.POST("/badge/remove", resp.H(c.BadgeRemove))
			group.POST("/badge/award", resp.H(c.BadgeAward))
			group.GET("/badge/child", resp.H(c.BadgeChild))
			group.GET("/feedback/daily", resp.H(c.FeedbackDaily))
			group.POST("/feedback/comment", resp.H(c.FeedbackComment))
			group.GET("/feedback/weekly/list", resp.H(c.FeedbackWeeklyList))
			group.POST("/feedback/weekly/generate", resp.H(resp.Async(c.FeedbackWeeklyGenerate)))
			group.POST("/feedback/weekly/guidance", resp.H(c.FeedbackWeeklyGuidance))
			// 学习助手、AI 助手
			group.GET("/ai/tutor/config", resp.H(c.AiTutorConfig))
			group.POST("/ai/tutor/save", resp.H(c.AiTutorSave))
			group.POST("/ai/tutor/chat", resp.H(c.AiTutorChat))
			group.POST("/ai/tutor/preview", resp.H(c.AiTutorPreview))
			group.GET("/ai/tutor/pet", resp.H(c.AiTutorPet))
			group.POST("/ai/tutor/pet/save", resp.H(c.AiTutorPetSave))
			group.GET("/ai/assistant/chats", resp.H(c.AiAssistantChats))
			group.GET("/ai/assistant/tools", resp.H(c.AiAssistantTools))
			group.POST("/ai/assistant/create", resp.H(c.AiAssistantCreate))
			group.POST("/ai/assistant/update", resp.H(c.AiAssistantUpdate))
			group.POST("/ai/assistant/remove", resp.H(c.AiAssistantRemove))
			group.GET("/ai/assistant/messages", resp.H(c.AiAssistantMessages))
			group.POST("/ai/assistant/send", resp.H(c.AiAssistantSend))
			group.POST("/ai/assistant/step", resp.H(c.AiAssistantStep))
			// 英语精读与我的单词
			group.GET("/english/texts", resp.H(c.EnglishTexts))
			group.GET("/english/read/logs", resp.H(c.EnglishReadLogs))
			group.GET("/english/text/detail", resp.H(c.EnglishTextDetail))
			group.POST("/english/read/finish", resp.H(c.EnglishReadFinish))
			group.GET("/english/words", resp.H(c.EnglishWords))
			group.POST("/english/word/mark", resp.H(c.EnglishWordMark))
			group.POST("/english/word/note", resp.H(c.EnglishWordNote))
			group.POST("/english/word/remove", resp.H(c.EnglishWordRemove))
			group.POST("/english/word/review", resp.H(c.EnglishWordReview))
			group.GET("/english/wordlists", resp.H(c.EnglishWordlists))
			group.POST("/english/wordlist/add", resp.H(c.EnglishWordlistAdd))
			group.GET("/english/library", resp.H(c.EnglishLibrary))
			group.GET("/english/text/preview", resp.H(c.EnglishTextPreview))
			group.GET("/english/text/list", resp.H(c.EnglishTextList))
			group.POST("/english/text/save", resp.H(c.EnglishTextSave))
			group.POST("/english/text/remove", resp.H(c.EnglishTextRemove))
			group.POST("/english/text/annotate", resp.H(resp.Async(c.EnglishTextAnnotate)))
			// 故事馆
			group.GET("/story/hall", resp.H(c.StoryHall))
			group.GET("/story/detail", resp.H(c.StoryDetail))
			group.GET("/story/creatures", resp.H(c.StoryCreatures))
			group.POST("/story/discuss", resp.H(c.StoryDiscuss))
			group.POST("/story/finish", resp.H(c.StoryFinish))
			group.GET("/story/list", resp.H(c.StoryList))
			group.POST("/story/add", resp.H(c.StoryAdd))
			group.POST("/story/edit", resp.H(c.StoryEdit))
			group.POST("/story/remove", resp.H(c.StoryRemove))
			group.POST("/story/generate", resp.H(resp.Async(c.StoryGenerate)))
			group.GET("/story/event/list", resp.H(c.StoryEventList))
			group.POST("/story/event/add", resp.H(c.StoryEventAdd))
			group.POST("/story/event/edit", resp.H(c.StoryEventEdit))
			group.POST("/story/event/remove", resp.H(c.StoryEventRemove))
			group.GET("/story/reads", resp.H(c.StoryReads))
			group.GET("/story/auto", resp.H(c.StoryAuto))
			group.POST("/story/auto/save", resp.H(c.StoryAutoSave))
			group.POST("/story/auto/run", resp.H(resp.Async(c.StoryAutoRun)))
			group.POST("/story/publish", resp.H(c.StoryPublish))
			// 视频库
			group.GET("/video/hall", resp.H(c.VideoHall))
			group.GET("/video/detail", resp.H(c.VideoDetail))
			group.GET("/video/questions", resp.H(c.VideoQuestions))
			group.POST("/video/watch", resp.H(c.VideoWatch))
			group.POST("/video/finish", resp.H(c.VideoFinish))
			group.GET("/video/list", resp.H(c.VideoList))
			group.GET("/video/series", resp.H(c.VideoSeries))
			group.POST("/video/add", resp.H(c.VideoAdd))
			group.POST("/video/edit", resp.H(c.VideoEdit))
			group.POST("/video/remove", resp.H(c.VideoRemove))
			group.POST("/video/upload", resp.H(c.VideoUpload))
			group.POST("/video/questions/save", resp.H(c.VideoQuestionsSave))
			group.POST("/video/questions/generate", resp.H(resp.Async(c.VideoQuestionsGenerate)))
			group.GET("/video/watches", resp.H(c.VideoWatches))
			group.GET("/video/setting", resp.H(c.VideoSettingGet))
			group.POST("/video/setting/save", resp.H(c.VideoSettingSave))
			group.GET("/video/auto", resp.H(c.VideoAuto))
			group.POST("/video/auto/save", resp.H(c.VideoAutoSave))
			group.POST("/video/source/save", resp.H(c.VideoSourceSave))
			group.POST("/video/source/remove", resp.H(c.VideoSourceRemove))
			group.POST("/video/auto/run", resp.H(c.VideoAutoRun))
			group.POST("/video/questions/fill", resp.H(resp.Async(c.VideoQuestionsFill)))
			group.POST("/video/publish", resp.H(c.VideoPublish))
			// 系统管理
			group.GET("/system/monitor/server", resp.H(c.SystemMonitor))
			group.GET("/system/user/list", resp.H(c.SystemUserList))
			group.GET("/system/user/detail", resp.H(c.SystemUserDetail))
			group.POST("/system/user/add", resp.H(c.SystemUserAdd))
			group.POST("/system/user/edit", resp.H(c.SystemUserEdit))
			group.POST("/system/user/remove", resp.H(c.SystemUserRemove))
			group.POST("/system/user/resetPwd", resp.H(c.SystemUserResetPwd))
			group.GET("/system/role/list", resp.H(c.SystemRoleList))
			group.GET("/system/role/options", resp.H(c.SystemRoleOptions))
			group.GET("/system/role/detail", resp.H(c.SystemRoleDetail))
			group.POST("/system/role/add", resp.H(c.SystemRoleAdd))
			group.POST("/system/role/edit", resp.H(c.SystemRoleEdit))
			group.POST("/system/role/remove", resp.H(c.SystemRoleRemove))
			group.GET("/system/menu/list", resp.H(c.SystemMenuList))
			group.GET("/system/menu/treeselect", resp.H(c.SystemMenuTreeselect))
			group.POST("/system/menu/add", resp.H(c.SystemMenuAdd))
			group.POST("/system/menu/edit", resp.H(c.SystemMenuEdit))
			group.POST("/system/menu/remove", resp.H(c.SystemMenuRemove))
			group.GET("/system/dept/list", resp.H(c.SystemDeptList))
			group.GET("/system/dept/treeselect", resp.H(c.SystemDeptTreeselect))
			group.POST("/system/dept/add", resp.H(c.SystemDeptAdd))
			group.POST("/system/dept/edit", resp.H(c.SystemDeptEdit))
			group.POST("/system/dept/remove", resp.H(c.SystemDeptRemove))
			// 家庭：增删改
			group.POST("/family/child/add", resp.H(c.FamilyChildAdd))
			group.POST("/family/child/edit", resp.H(c.FamilyChildEdit))
			group.POST("/family/child/remove", resp.H(c.FamilyChildRemove))
			group.GET("/family/parent/list", resp.H(c.FamilyParentList))
			group.POST("/family/parent/add", resp.H(c.FamilyParentAdd))
			group.POST("/family/parent/edit", resp.H(c.FamilyParentEdit))
			group.POST("/family/parent/remove", resp.H(c.FamilyParentRemove))
		})
	})
	s.Run()
	return nil
}
