-- =====================================================================
-- Study Bridges · 课程库表结构（MySQL 8，utf8mb4）
-- 与前端 frontadmin/src/api/course.ts 的类型一一对应；时间为 Unix 秒
--
-- 层级：course_book（册）→ course_unit（单元）→ course_lesson（课）→ course_point（知识点）
-- 知识点是排课的最小单位：自动排课为每个知识点生成一个主线任务（task.point_id）。
-- 孩子的知识点进度不单独存表，由关联任务推出：
--   没有任务（或任务被跳过）= 未学；任务未完成 = 已排课；任务已完成 = 已学（成绩取打卡记录的 score）
-- 版权：现代课文只存篇名；course_lesson.content 只存公版作品（古诗、文言）原文。
-- =====================================================================

CREATE TABLE `course_book` (
  `id`         BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `edition`    VARCHAR(32)      NOT NULL DEFAULT ''  COMMENT '教材版本：人教版 / 统编版 / 人教 PEP',
  `version`    VARCHAR(64)      NOT NULL DEFAULT ''  COMMENT '版次说明，如 2024 年审定 · 2026 秋',
  `subject`    VARCHAR(16)      NOT NULL             COMMENT '学科：chinese / math / english',
  `grade`      TINYINT UNSIGNED NOT NULL             COMMENT '年级 1~9',
  `term`       TINYINT UNSIGNED NOT NULL             COMMENT '1 上册 2 下册',
  `title`      VARCHAR(64)      NOT NULL             COMMENT '名称，如 语文 三年级上册',
  `cover`      VARCHAR(16)      NOT NULL DEFAULT ''  COMMENT '封面 emoji',
  `ebook_url`  VARCHAR(500)     NOT NULL DEFAULT 'https://basic.smartedu.cn/tchMaterial' COMMENT '官方电子课本地址（国家中小学智慧教育平台）',
  `status`     TINYINT          NOT NULL DEFAULT 1   COMMENT '1 启用 0 停用',
  `sort`       INT              NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_grade_term` (`grade`, `term`, `subject`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：教材（册）';

CREATE TABLE `course_unit` (
  `id`         BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `book_id`    BIGINT UNSIGNED  NOT NULL,
  `no`         VARCHAR(32)      NOT NULL DEFAULT ''  COMMENT '序号：第一单元 / Unit 1；综合与实践为空',
  `title`      VARCHAR(64)      NOT NULL,
  `goal`       VARCHAR(500)     NOT NULL DEFAULT ''  COMMENT '单元要点（阅读要素、学习目标）',
  `weeks`      TINYINT UNSIGNED NOT NULL DEFAULT 2   COMMENT '建议周数',
  `sort`       INT              NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_book` (`book_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：单元';

CREATE TABLE `course_lesson` (
  `id`         BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `unit_id`    BIGINT UNSIGNED  NOT NULL,
  `kind`       VARCHAR(16)      NOT NULL DEFAULT 'text' COMMENT 'text 课文 / poem 古诗文 / oral 口语交际 / writing 习作 / garden 语文园地 / reading 快乐读书吧 / part 分部分 / practice 综合与实践',
  `no`         VARCHAR(16)      NOT NULL DEFAULT ''  COMMENT '课号：1 / Part A',
  `title`      VARCHAR(64)      NOT NULL,
  `optional`   TINYINT          NOT NULL DEFAULT 0   COMMENT '1 略读 / 选学',
  `author`     VARCHAR(64)      NOT NULL DEFAULT ''  COMMENT '作者 / 出处',
  `content`    TEXT             NULL                 COMMENT '公版原文（古诗、文言），现代课文为空；多首诗用空行分开，每首“题目
作者
正文”',
  `page`       SMALLINT UNSIGNED NULL                COMMENT '在课本里的起始页码',
  `sort`       INT              NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：课（课文 / 小节）';

CREATE TABLE `course_point` (
  `id`         BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `unit_id`    BIGINT UNSIGNED  NOT NULL,
  `lesson_id`  BIGINT UNSIGNED  NOT NULL DEFAULT 0   COMMENT '0 表示整个单元的知识点',
  `kind`       VARCHAR(16)      NOT NULL             COMMENT 'chars / words / recite / read / comprehend / write / oral / concept / calc / solve / measure / sentence / phonics',
  `title`      VARCHAR(64)      NOT NULL             COMMENT '生成任务时的任务标题',
  `detail`     VARCHAR(500)     NOT NULL DEFAULT ''  COMMENT '学习方法 / 要求，生成任务时的任务内容',
  `items`      JSON             NULL                 COMMENT '条目数组：英语单词“单词|释义|emoji”、句型、背诵原文、算式“题目=答案”，排课时据此生成练习题',
  `minutes`    TINYINT UNSIGNED NOT NULL DEFAULT 10,
  `level`      TINYINT UNSIGNED NOT NULL DEFAULT 1   COMMENT '1 基础 2 重点 3 拓展（排课权重 3 / 4 / 2）',
  `sort`       INT              NOT NULL DEFAULT 0   COMMENT '单元内排序：先按所属课的 sort，再按本字段',
  `created_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`, `lesson_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：知识点';

-- 家庭上传的电子课本（PDF）：只对这个孩子的家长和孩子可见，仅供家庭学习使用；同一家庭同一册一份
CREATE TABLE `course_book_file` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `book_id`     BIGINT UNSIGNED NOT NULL,
  `name`        VARCHAR(200)    NOT NULL DEFAULT ''  COMMENT '原文件名',
  `size`        BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `page_count`  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `offset`      SMALLINT        NOT NULL DEFAULT 0   COMMENT '页码对齐：课本印的第 1 页是 PDF 的第 offset + 1 页',
  `marks`       JSON            NULL                 COMMENT '家长标记的起始页：{"l<课 id>": PDF 页, "u<单元 id>": PDF 页}',
  `url`         VARCHAR(500)    NOT NULL             COMMENT '对象存储地址（私有，下载时校验家庭）',
  `created_by`  BIGINT UNSIGNED NOT NULL             COMMENT 'sys_user.id（家长）；可见范围 = 上传人所在家庭',
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_book` (`book_id`, `created_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：家庭上传的电子课本';

-- 主线任务关联知识点（task 表的其余字段见 frontadmin/src/api/study.ts 的 Task）
ALTER TABLE `task`
  ADD COLUMN `point_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '课程库排课生成的任务对应的知识点，0 为无' AFTER `source`,
  ADD KEY `idx_child_point` (`child_id`, `point_id`);
-- task.source 增加取值 'course'（课程库排课）

-- 练习题关联视频（视频库，task_id = 0 时用 video_id 标明所属视频）
ALTER TABLE `question`
  ADD COLUMN `video_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '视频的练习题' AFTER `task_id`,
  ADD KEY `idx_video` (`video_id`);

-- ---------------------------------------------------------------------
-- 进度查询示例：孩子在某本教材上每个知识点的状态
--   SELECT p.id,
--          CASE WHEN MAX(t.status = 2) THEN 2 WHEN COUNT(t.id) > 0 THEN 1 ELSE 0 END AS status
--   FROM course_point p
--   JOIN course_unit u ON u.id = p.unit_id AND u.book_id = ?
--   LEFT JOIN task t ON t.point_id = p.id AND t.child_id = ? AND t.status <> 3
--   GROUP BY p.id;
--
-- 排课（POST course/plan/preview / apply）：
--   1. 每科按 单元.sort → 课.sort → 知识点.sort 取 status = 0 的知识点（可指定从某单元开始）
--   2. 按“周起始日 + 学习日（1~7）+ 周数”展开日期，跳过今天以前的日子，每天每科取 per_day 个
--   3. apply 时再次检查知识点仍未排（防重复提交），生成 task（track=main, source=course, point_id）
--      并按 items 生成练习题：英语单词 → 单词卡 + 听音选图 + 连连看；句型 → 跟读 + 拼句子；
--      背诵 → 背诵检查；“题目=答案” → 填空题（规则见 frontadmin/src/mock/course.ts 的 pointQuestions）
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 2026-11：教材可以由家长从文件导入（PDF 电子课本目录 / Excel / CSV）
--   owner_id = 0 是平台教材（管理员导入，所有家庭可见）；否则是导入它的家长，只有这个家庭可见、可改
--   孩子能看到的课本 = 同年级的平台教材 + 自己家导入的全部教材（不限年级，可以提前学）
--   文件解析在前端完成，接口 course/book/import 收到的是整理好的 单元 → 课 → 知识点，后端在一个事务里写入
-- ---------------------------------------------------------------------
ALTER TABLE `course_book`
  ADD COLUMN `owner_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 平台教材；否则为导入的家长 sys_user.id（家庭可见）' AFTER `status`,
  ADD KEY `idx_owner` (`owner_id`);

-- 家长从自己家移除的平台教材（平台教材共用，不能删本体；移除后这个家庭不再显示，可恢复）
CREATE TABLE `course_book_hidden` (
  `family_id`  BIGINT UNSIGNED NOT NULL COMMENT '家庭（实现时用家庭表主键；演示版用家长账号 id）',
  `book_id`    BIGINT UNSIGNED NOT NULL,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`family_id`, `book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课程库：家庭移除的平台教材';
