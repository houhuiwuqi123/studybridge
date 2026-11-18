-- 故事馆：故事、阅读记录、历史大事；内容自动化（故事 / 视频共用）的设置与运行记录（与前端 src/api/story.ts、auto.ts 对应）

CREATE TABLE IF NOT EXISTS `story` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category`   VARCHAR(12)     NOT NULL COMMENT 'shanhai / myth / history / idiom / fable',
  `region`     VARCHAR(8)      NOT NULL DEFAULT 'cn' COMMENT 'cn 中国 / world 世界',
  `era`        VARCHAR(12)     NOT NULL DEFAULT 'axial' COMMENT '时期：legend → modern',
  `year`       INT             NULL COMMENT '大致年份，公元前为负；神话为空',
  `year_label` VARCHAR(60)     NOT NULL DEFAULT '',
  `place`      VARCHAR(60)     NOT NULL DEFAULT '',
  `lon`        DOUBLE          NULL,
  `lat`        DOUBLE          NULL,
  `route`      JSON            NULL COMMENT '[[经度, 纬度], …]',
  `title`      VARCHAR(60)     NOT NULL,
  `cover`      VARCHAR(16)     NOT NULL DEFAULT '',
  `summary`    VARCHAR(300)    NOT NULL DEFAULT '',
  `source`     VARCHAR(100)    NOT NULL DEFAULT '' COMMENT '出处',
  `grade_min`  TINYINT         NOT NULL DEFAULT 1,
  `grade_max`  TINYINT         NOT NULL DEFAULT 6,
  `minutes`    SMALLINT        NOT NULL DEFAULT 5,
  `points`     SMALLINT        NOT NULL DEFAULT 5 COMMENT '第一次读完的积分',
  `tags`       JSON            NULL,
  `segments`   JSON            NOT NULL COMMENT '[{emoji, text, question}]',
  `creature`   JSON            NULL COMMENT '异兽图鉴卡片',
  `has_creature` TINYINT       NOT NULL DEFAULT 0,
  `status`     TINYINT         NOT NULL DEFAULT 1 COMMENT '1 上架 0 待审核',
  `read_count` INT             NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_era` (`era`, `region`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='故事';

CREATE TABLE IF NOT EXISTS `story_read` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `story_id`   BIGINT UNSIGNED NOT NULL,
  `correct`    SMALLINT        NOT NULL DEFAULT 0 COMMENT '因果 / 推理题答对数',
  `total`      SMALLINT        NOT NULL DEFAULT 0,
  `predicted`  SMALLINT        NOT NULL DEFAULT 0 COMMENT '预测题猜中数',
  `thoughts`   JSON            NULL COMMENT '[{prompt, answer, reply}]',
  `minutes`    SMALLINT        NOT NULL DEFAULT 0,
  `points`     SMALLINT        NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child` (`child_id`, `story_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='故事阅读记录';

CREATE TABLE IF NOT EXISTS `history_event` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `region`     VARCHAR(8)      NOT NULL DEFAULT 'cn',
  `era`        VARCHAR(12)     NOT NULL,
  `year`       INT             NULL,
  `year_label` VARCHAR(60)     NOT NULL DEFAULT '',
  `emoji`      VARCHAR(16)     NOT NULL DEFAULT '',
  `title`      VARCHAR(60)     NOT NULL,
  `desc`       VARCHAR(300)    NOT NULL DEFAULT '',
  `place`      VARCHAR(60)     NOT NULL DEFAULT '',
  `lon`        DOUBLE          NULL,
  `lat`        DOUBLE          NULL,
  `route`      JSON            NULL,
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='历史大事（时间长河）';

CREATE TABLE IF NOT EXISTS `auto_setting` (
  `kind`        VARCHAR(12)  NOT NULL COMMENT 'story / video',
  `setting`     JSON         NOT NULL,
  `modified_on` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`kind`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='内容自动化：设置';

CREATE TABLE IF NOT EXISTS `auto_run` (
  `id`    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `kind`  VARCHAR(12)     NOT NULL COMMENT 'story / video',
  `at`    INT UNSIGNED    NOT NULL DEFAULT 0,
  `by`    VARCHAR(10)     NOT NULL DEFAULT 'manual' COMMENT 'schedule 定时 / manual 手动',
  `added` INT             NOT NULL DEFAULT 0,
  `note`  VARCHAR(500)    NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_kind` (`kind`, `at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='内容自动化：运行记录';
