-- 视频库：视频、观看记录、孩子的观看设置、自动化订阅源（与前端 src/api/video.ts、auto.ts 对应）
-- 来源：bilibili（B 站外链播放器嵌入，只存 BV 号）/ upload（家长自己的文件，存在服务器 storage/media 下，随机文件名）

CREATE TABLE IF NOT EXISTS `video` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title`      VARCHAR(100)    NOT NULL,
  `cover`      VARCHAR(16)     NOT NULL DEFAULT '🎬' COMMENT '封面 emoji',
  `cover_url`  VARCHAR(500)    NOT NULL DEFAULT '',
  `summary`    VARCHAR(500)    NOT NULL DEFAULT '',
  `subject`    VARCHAR(16)     NOT NULL DEFAULT 'english',
  `source`     VARCHAR(10)     NOT NULL DEFAULT 'bilibili' COMMENT 'bilibili / upload',
  `bvid`       VARCHAR(20)     NOT NULL DEFAULT '',
  `page`       SMALLINT        NOT NULL DEFAULT 1,
  `file_url`   VARCHAR(500)    NOT NULL DEFAULT '',
  `file_name`  VARCHAR(200)    NOT NULL DEFAULT '',
  `file_size`  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `duration`   INT             NOT NULL DEFAULT 0 COMMENT '秒，用来判断看完没有',
  `series`     VARCHAR(60)     NOT NULL DEFAULT '',
  `episode`    INT             NOT NULL DEFAULT 0,
  `grade_min`  TINYINT         NOT NULL DEFAULT 1,
  `grade_max`  TINYINT         NOT NULL DEFAULT 6,
  `points`     SMALLINT        NOT NULL DEFAULT 5,
  `words`      JSON            NULL COMMENT '[{word, meaning, emoji}]',
  `sentences`  JSON            NULL COMMENT '[{text, meaning, at}]',
  `status`     TINYINT         NOT NULL DEFAULT 1 COMMENT '1 上架 0 待审核',
  `view_count` INT             NOT NULL DEFAULT 0,
  `source_id`  BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '自动化订阅收进来的',
  `created_by` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_bvid` (`bvid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频';

CREATE TABLE IF NOT EXISTS `video_watch` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`    BIGINT UNSIGNED NOT NULL,
  `video_id`    BIGINT UNSIGNED NOT NULL,
  `date`        CHAR(10)        NOT NULL,
  `seconds`     INT             NOT NULL DEFAULT 0,
  `position`    INT             NOT NULL DEFAULT 0 COMMENT '播放位置（上传的视频）',
  `completed`   TINYINT         NOT NULL DEFAULT 0,
  `score`       TINYINT         NULL,
  `correct`     SMALLINT        NOT NULL DEFAULT 0,
  `total`       SMALLINT        NOT NULL DEFAULT 0,
  `points`      SMALLINT        NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_video_date` (`child_id`, `video_id`, `date`),
  KEY `idx_child_date` (`child_id`, `date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频观看记录（同一天同一视频一条）';

CREATE TABLE IF NOT EXISTS `video_setting` (
  `child_id`      BIGINT UNSIGNED NOT NULL,
  `daily_minutes` SMALLINT        NOT NULL DEFAULT 30 COMMENT '每天最多看几分钟，0 不限',
  `rest_minutes`  SMALLINT        NOT NULL DEFAULT 15 COMMENT '连续看几分钟提醒休息，0 不提醒',
  `rest_seconds`  SMALLINT        NOT NULL DEFAULT 20,
  `sources`       JSON            NOT NULL COMMENT '允许的来源',
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='孩子的观看设置';

CREATE TABLE IF NOT EXISTS `video_source` (
  `id`        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `url`       VARCHAR(500)    NOT NULL COMMENT 'B 站合集 / 系列 / 收藏夹链接',
  `name`      VARCHAR(60)     NOT NULL DEFAULT '',
  `subject`   VARCHAR(16)     NOT NULL DEFAULT 'english',
  `grade_min` TINYINT         NOT NULL DEFAULT 1,
  `grade_max` TINYINT         NOT NULL DEFAULT 6,
  `enabled`   TINYINT         NOT NULL DEFAULT 1,
  `count`     INT             NOT NULL DEFAULT 0 COMMENT '已经收进来几集',
  `last_at`   INT UNSIGNED    NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='视频自动化：B 站订阅源';
