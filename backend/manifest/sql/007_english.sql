-- 英语精读与我的单词（与前端 src/api/english.ts 对应；规则见 docs/db/english.sql）
-- 版权：library 是公版分级读物；demo 是平台原创短文；family 是家长导入的，只对这个家庭可见

CREATE TABLE IF NOT EXISTS `en_text` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `book_id`     BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT 'course_book.id，不挂单元为 0',
  `unit_id`     BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT 'course_unit.id，不挂单元为 0',
  `title`       VARCHAR(128)     NOT NULL,
  `intro`       VARCHAR(200)     NOT NULL DEFAULT '',
  `sentences`   JSON             NOT NULL COMMENT '[{speaker, en, zh}]',
  `glossary`    JSON             NULL COMMENT '本课对个别词的释义覆盖 {小写单词: 中文}',
  `source`      VARCHAR(8)       NOT NULL DEFAULT 'family' COMMENT 'library 读物库 / demo 平台原创 / family 家庭导入',
  `series`      VARCHAR(32)      NOT NULL DEFAULT '' COMMENT '读物库的系列 key',
  `level`       TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '难度 1~4，0 没有分级',
  `origin`      VARCHAR(200)     NOT NULL DEFAULT '' COMMENT '出处',
  `created_by`  BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT 'sys_user.id',
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`),
  KEY `idx_source` (`source`, `series`),
  KEY `idx_creator` (`created_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语精读：课文 / 读物';

CREATE TABLE IF NOT EXISTS `en_series` (
  `key`     VARCHAR(32)  NOT NULL,
  `title`   VARCHAR(60)  NOT NULL,
  `en`      VARCHAR(100) NOT NULL DEFAULT '',
  `desc`    VARCHAR(300) NOT NULL DEFAULT '',
  `license` VARCHAR(200) NOT NULL DEFAULT '' COMMENT '来源与许可',
  `sort`    INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语读物库：系列';

CREATE TABLE IF NOT EXISTS `en_dict` (
  `word`     VARCHAR(64)  NOT NULL COMMENT '小写原形；缩写（i''m、what''s）单独收录',
  `zh`       VARCHAR(255) NOT NULL DEFAULT '' COMMENT '多个义项用“；”分隔',
  `phonetic` VARCHAR(64)  NOT NULL DEFAULT '',
  PRIMARY KEY (`word`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语词典';

CREATE TABLE IF NOT EXISTS `en_dict_base` (
  `form` VARCHAR(64) NOT NULL COMMENT '不规则变化：went',
  `base` VARCHAR(64) NOT NULL COMMENT '原形：go',
  PRIMARY KEY (`form`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语词典：不规则变化';

CREATE TABLE IF NOT EXISTS `en_wordlist` (
  `key`   VARCHAR(32) NOT NULL,
  `title` VARCHAR(60) NOT NULL,
  `words` JSON        NOT NULL,
  `sort`  INT         NOT NULL DEFAULT 0,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语常用词表';

CREATE TABLE IF NOT EXISTS `en_word_book` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `child_id`    BIGINT UNSIGNED  NOT NULL,
  `word`        VARCHAR(64)      NOT NULL COMMENT '小写原形',
  `zh`          VARCHAR(255)     NOT NULL DEFAULT '',
  `phonetic`    VARCHAR(64)      NOT NULL DEFAULT '',
  `sentence`    VARCHAR(500)     NOT NULL DEFAULT '' COMMENT '遇到这个词的句子',
  `text_id`     BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '来源课文；0 为任务练习的单词卡或词表',
  `mark`        VARCHAR(8)       NOT NULL COMMENT 'meaning 不懂意思 / sound 不会读 / both 都不会',
  `note`        VARCHAR(100)     NOT NULL DEFAULT '',
  `stage`       TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完成复习轮数 0~5，5 为已巩固',
  `next_review` CHAR(10)         NOT NULL DEFAULT '' COMMENT '下次复习日期，已巩固为空',
  `last_review` INT UNSIGNED     NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_word` (`child_id`, `word`),
  KEY `idx_due` (`child_id`, `next_review`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='我的单词（五轮间隔复习）';

CREATE TABLE IF NOT EXISTS `en_read_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `text_id`    BIGINT UNSIGNED NOT NULL,
  `seconds`    INT UNSIGNED    NOT NULL DEFAULT 0,
  `points`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '第一次读完 5 分',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child_text` (`child_id`, `text_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语精读：读完记录';
