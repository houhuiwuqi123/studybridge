-- =====================================================================
-- Study Bridges · 星辰学院（MySQL 8，utf8mb4）：知识星的学习 / 点亮、游戏进度、组队房间与聊天、AI 微课缓存
-- 知识星图本身（课程、知识点、前置关系、挑战卡）在 manifest/data/academy.json，由前端 scripts/export_seed.mjs 导出
-- =====================================================================

CREATE TABLE IF NOT EXISTS `lab_star` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `course`     VARCHAR(16)     NOT NULL COMMENT 'ai / science / robot / ethics',
  `node`       VARCHAR(32)     NOT NULL COMMENT '知识点 id',
  `learned_on` INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '学完“学一学”（小检查答对）',
  `mastery`    TINYINT         NOT NULL DEFAULT -1 COMMENT '小检查第一次就答对的比例（0~100），-1 没做过',
  `lit_on`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '点亮（学完 + 完成一张挑战卡）',
  `challenge`  VARCHAR(60)     NOT NULL DEFAULT '' COMMENT '点亮时完成的挑战',
  `thought`    TEXT            NULL     COMMENT '孩子写的想法 / 方案',
  `tryit`       TEXT            NULL     COMMENT '课后动手做：孩子说的结果',
  `tryit_photo` VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '课后动手做的照片',
  `tryit_on`    INT UNSIGNED    NOT NULL DEFAULT 0,
  `review_on`   INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '下次复习的时间（0 还没排）',
  `review_step` TINYINT         NOT NULL DEFAULT 0 COMMENT '复习到第几轮（间隔 2 / 7 / 21 / 60 天）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_star` (`child_id`, `course`, `node`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：每个孩子每颗知识星的进度';

CREATE TABLE IF NOT EXISTS `lab_star_event` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `course`     VARCHAR(16)     NOT NULL,
  `node`       VARCHAR(32)     NOT NULL,
  `challenge`  VARCHAR(60)     NOT NULL DEFAULT '',
  `thought`    TEXT            NULL,
  `team`       JSON            NULL     COMMENT '一起完成的队友（“🐼 豆豆”）',
  `room`       VARCHAR(8)      NOT NULL DEFAULT '',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child` (`child_id`, `created_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：点亮记录（家长端成长报告）';

CREATE TABLE IF NOT EXISTS `lab_game` (
  `child_id`    BIGINT UNSIGNED NOT NULL,
  `data`        JSON            NOT NULL COMMENT '{rover:{levels,designs}, trainbot:{best,examples}}',
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：游戏沙盒进度';

CREATE TABLE IF NOT EXISTS `lab_room` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code`       VARCHAR(8)      NOT NULL COMMENT '队伍号（4 位）；6 小时没人用就算新的一支队伍',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `last_on`    INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_code` (`code`, `last_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：组队房间';

CREATE TABLE IF NOT EXISTS `lab_room_member` (
  `room_id`   BIGINT UNSIGNED NOT NULL,
  `child_id`  BIGINT UNSIGNED NOT NULL,
  `name`      VARCHAR(30)     NOT NULL DEFAULT '',
  `avatar`    VARCHAR(16)     NOT NULL DEFAULT '',
  `joined_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`room_id`, `child_id`),
  KEY `idx_child` (`child_id`, `joined_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：谁进过这支队伍';

CREATE TABLE IF NOT EXISTS `lab_room_message` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id`    BIGINT UNSIGNED NOT NULL,
  `child_id`   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `name`       VARCHAR(30)     NOT NULL DEFAULT '',
  `avatar`     VARCHAR(16)     NOT NULL DEFAULT '',
  `text`       VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '服务端过滤打码后的内容',
  `flags`      JSON            NULL     COMMENT '打码原因：contact / address / rude',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_room` (`room_id`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：队伍聊天（家长可查看）';

CREATE TABLE IF NOT EXISTS `lab_lesson` (
  `course`     VARCHAR(16)  NOT NULL,
  `node`       VARCHAR(32)  NOT NULL,
  `content`    JSON         NOT NULL COMMENT '{hook, points[], tryit, quiz{q, options[], answer, why}}',
  `source`     VARCHAR(10)  NOT NULL DEFAULT 'ai' COMMENT 'ai 大模型生成 / manual 人工修改',
  `created_on` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`course`, `node`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：大模型生成的微课（覆盖 academy.json 里的示例）';
