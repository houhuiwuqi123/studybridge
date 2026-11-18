-- 学习：任务、练习题、打卡、错题本（与前端 src/api/study.ts、practice.ts 对应）

CREATE TABLE IF NOT EXISTS `task` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `child_id`    BIGINT UNSIGNED  NOT NULL,
  `track`       VARCHAR(8)       NOT NULL DEFAULT 'main' COMMENT 'main 主线 / side 支线',
  `subject`     VARCHAR(16)      NOT NULL DEFAULT '',
  `title`       VARCHAR(100)     NOT NULL,
  `content`     VARCHAR(1000)    NOT NULL DEFAULT '',
  `minutes`     SMALLINT         NOT NULL DEFAULT 15,
  `weight`      TINYINT          NOT NULL DEFAULT 3,
  `points`      SMALLINT         NOT NULL DEFAULT 5,
  `week_start`  CHAR(10)         NOT NULL DEFAULT '' COMMENT '所属周的周一',
  `plan_date`   CHAR(10)         NOT NULL DEFAULT '',
  `source`      VARCHAR(12)      NOT NULL DEFAULT 'manual' COMMENT 'manual / outline / blindbox / wish / course',
  `point_id`    BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '课本排课生成的任务对应的知识点',
  `status`      TINYINT          NOT NULL DEFAULT 0 COMMENT '0 未开始 1 进行中 2 已完成 3 跳过',
  `sort`        INT              NOT NULL DEFAULT 0,
  `done_on`     INT UNSIGNED     NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child_date` (`child_id`, `plan_date`),
  KEY `idx_child_point` (`child_id`, `point_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习任务';

CREATE TABLE IF NOT EXISTS `question` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `task_id`    BIGINT          NOT NULL DEFAULT 0 COMMENT '所属任务；任务删了但题还在错题本里时记成负数',
  `video_id`   BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '视频的练习题',
  `lesson_id`  BIGINT          NOT NULL DEFAULT 0 COMMENT '课本练习页的题：课 id，单元页为单元 id 取负数',
  `type`       VARCHAR(12)     NOT NULL,
  `stem`       VARCHAR(1000)   NOT NULL DEFAULT '',
  `options`    JSON            NULL,
  `answer`     JSON            NULL,
  `explain`    VARCHAR(1000)   NOT NULL DEFAULT '',
  `lang`       VARCHAR(8)      NOT NULL DEFAULT 'zh-CN',
  `phonetic`   VARCHAR(64)     NOT NULL DEFAULT '',
  `meaning`    VARCHAR(255)    NOT NULL DEFAULT '',
  `example`    VARCHAR(255)    NOT NULL DEFAULT '',
  `emoji`      VARCHAR(16)     NOT NULL DEFAULT '',
  `sort`       INT             NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_task` (`task_id`, `sort`),
  KEY `idx_video` (`video_id`),
  KEY `idx_lesson` (`lesson_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='练习题';

CREATE TABLE IF NOT EXISTS `checkin` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `task_id`    BIGINT UNSIGNED NOT NULL,
  `date`       CHAR(10)        NOT NULL,
  `minutes`    SMALLINT        NOT NULL DEFAULT 0,
  `mood`       TINYINT         NOT NULL DEFAULT 3,
  `note`       VARCHAR(500)    NOT NULL DEFAULT '',
  `points`     SMALLINT        NOT NULL DEFAULT 0,
  `score`      TINYINT         NULL COMMENT '练习得分 0~100，直接打卡为空',
  `correct`    SMALLINT        NOT NULL DEFAULT 0,
  `total`      SMALLINT        NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child_date` (`child_id`, `date`),
  KEY `idx_task` (`task_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='打卡记录';

CREATE TABLE IF NOT EXISTS `wrong_book` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`      BIGINT UNSIGNED NOT NULL,
  `question_id`   BIGINT UNSIGNED NOT NULL,
  `last_answer`   VARCHAR(1000)   NOT NULL DEFAULT '',
  `wrong_count`   INT             NOT NULL DEFAULT 1,
  `status`        TINYINT         NOT NULL DEFAULT 0 COMMENT '0 待复习 1 已掌握',
  `last_wrong_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `mastered_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_question` (`child_id`, `question_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='错题本';
