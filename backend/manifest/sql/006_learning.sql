-- 学习主流程：勋章、支线（兴趣盲盒 / 愿望清单）、亲子反馈、学习助手、AI 助手（与前端 src/api/study.ts、ai.ts、assistant.ts 对应）

CREATE TABLE IF NOT EXISTS `badge` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`        VARCHAR(30)     NOT NULL,
  `icon`        VARCHAR(16)     NOT NULL DEFAULT '' COMMENT 'emoji',
  `description` VARCHAR(200)    NOT NULL DEFAULT '',
  `rule`        VARCHAR(16)     NOT NULL DEFAULT 'manual' COMMENT 'streak / tasks / subject / side / points / perfect / mastered / story / creature / era / video / manual',
  `subject`     VARCHAR(16)     NOT NULL DEFAULT '',
  `threshold`   INT             NOT NULL DEFAULT 0,
  `points`      INT             NOT NULL DEFAULT 0 COMMENT '获得时奖励的积分',
  `level`       TINYINT         NOT NULL DEFAULT 1,
  `status`      TINYINT         NOT NULL DEFAULT 1,
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='勋章';

CREATE TABLE IF NOT EXISTS `child_badge` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `badge_id`   BIGINT UNSIGNED NOT NULL,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `reason`     VARCHAR(200)    NOT NULL DEFAULT '' COMMENT '家长颁发时写的理由',
  `awarded_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_badge` (`child_id`, `badge_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='孩子获得的勋章';

CREATE TABLE IF NOT EXISTS `side_box` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category`   VARCHAR(16)     NOT NULL COMMENT '兴趣类别：ai / history / art / science / music …',
  `title`      VARCHAR(60)     NOT NULL,
  `content`    VARCHAR(500)    NOT NULL DEFAULT '',
  `minutes`    SMALLINT        NOT NULL DEFAULT 20,
  `difficulty` TINYINT         NOT NULL DEFAULT 1,
  `points`     SMALLINT        NOT NULL DEFAULT 8,
  `grade_min`  TINYINT         NOT NULL DEFAULT 1,
  `grade_max`  TINYINT         NOT NULL DEFAULT 9,
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `draw_count` INT             NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='兴趣盲盒';

CREATE TABLE IF NOT EXISTS `side_wish` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `category`   VARCHAR(16)     NOT NULL DEFAULT '',
  `title`      VARCHAR(60)     NOT NULL,
  `reason`     VARCHAR(300)    NOT NULL DEFAULT '',
  `status`     TINYINT         NOT NULL DEFAULT 0 COMMENT '0 待审核 1 同意 2 暂不',
  `points`     SMALLINT        NOT NULL DEFAULT 0,
  `reply`      VARCHAR(300)    NOT NULL DEFAULT '',
  `task_id`    BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `audited_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child` (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='愿望清单';

CREATE TABLE IF NOT EXISTS `feedback_comment` (
  `child_id`     BIGINT UNSIGNED NOT NULL,
  `date`         CHAR(10)        NOT NULL,
  `comment`      VARCHAR(500)    NOT NULL DEFAULT '',
  `liked`        TINYINT         NOT NULL DEFAULT 0,
  `parent_name`  VARCHAR(30)     NOT NULL DEFAULT '',
  `commented_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`child_id`, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='家长每日寄语';

CREATE TABLE IF NOT EXISTS `feedback_weekly` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`    BIGINT UNSIGNED NOT NULL,
  `week_start`  CHAR(10)        NOT NULL,
  `data`        JSON            NOT NULL COMMENT 'stats / subjects / summary / highlights / suggestions',
  `source`      VARCHAR(8)      NOT NULL DEFAULT 'rules' COMMENT 'ai 大模型写的 / rules 模板',
  `guidance`    VARCHAR(1000)   NOT NULL DEFAULT '' COMMENT '家长的引导语',
  `status`      TINYINT         NOT NULL DEFAULT 1 COMMENT '1 已生成 2 家长已写引导',
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_week` (`child_id`, `week_start`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习周报';

CREATE TABLE IF NOT EXISTS `tutor_config` (
  `child_id`    BIGINT UNSIGNED NOT NULL,
  `config`      JSON            NOT NULL,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='每个孩子的学习助手设置';

CREATE TABLE IF NOT EXISTS `assistant_chat` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`       BIGINT UNSIGNED NOT NULL COMMENT 'sys_user.id',
  `title`         VARCHAR(60)     NOT NULL DEFAULT '新对话',
  `provider_id`   BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0 跟随默认模型',
  `allow_write`   TINYINT         NOT NULL DEFAULT 0 COMMENT '允许调用会改数据的工具',
  `message_count` INT             NOT NULL DEFAULT 0,
  `created_on`    INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_user` (`user_id`, `modified_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 助手对话';

CREATE TABLE IF NOT EXISTS `assistant_message` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `chat_id`    BIGINT UNSIGNED NOT NULL,
  `role`       VARCHAR(10)     NOT NULL COMMENT 'user / assistant / tool / notice',
  `text`       MEDIUMTEXT      NULL,
  `model`      VARCHAR(100)    NOT NULL DEFAULT '',
  `usage_in`   INT             NOT NULL DEFAULT 0,
  `usage_out`  INT             NOT NULL DEFAULT 0,
  `tool_calls` JSON            NULL,
  `results`    JSON            NULL,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_chat` (`chat_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 助手消息';
