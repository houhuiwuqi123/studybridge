-- =====================================================================
-- Study Bridges · 英语精读与我的单词（MySQL 8，utf8mb4）
-- 与前端 frontadmin/src/api/english.ts 一一对应；时间为 Unix 秒
--
-- 版权：source='demo' 只放平台原创短文；家长对照课本录入的课文 source='family'，
--       只对录入人所在家庭（同一孩子的家长）可见，仅供家庭学习使用，不对外展示。
-- =====================================================================

CREATE TABLE `en_text` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `book_id`    BIGINT UNSIGNED NOT NULL              COMMENT 'course_book.id（英语教材）',
  `unit_id`    BIGINT UNSIGNED NOT NULL              COMMENT 'course_unit.id',
  `title`      VARCHAR(128)    NOT NULL,
  `intro`      VARCHAR(200)    NOT NULL DEFAULT ''   COMMENT '一句话导读（中文）',
  `sentences`  JSON            NOT NULL              COMMENT '[{speaker, en, zh}]',
  `glossary`   JSON            NULL                  COMMENT '本课对个别词的释义覆盖 {小写单词: 中文}',
  `source`     VARCHAR(8)      NOT NULL DEFAULT 'family' COMMENT 'demo 平台原创 / family 家庭录入',
  `created_by` BIGINT UNSIGNED NOT NULL DEFAULT 0    COMMENT 'sys_user.id，demo 为 0 或管理员',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED   NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`),
  KEY `idx_creator` (`created_by`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语精读：课文';

-- 词典：可以导入开源词典（如 ECDICT），只需 word / zh / phonetic 三列
CREATE TABLE `en_dict` (
  `word`       VARCHAR(64)     NOT NULL              COMMENT '小写原形；缩写形式（i''m、what''s）单独收录',
  `zh`         VARCHAR(255)    NOT NULL DEFAULT ''   COMMENT '中文释义，多个义项用“；”分隔，精读页逐词显示取第一个',
  `phonetic`   VARCHAR(64)     NOT NULL DEFAULT ''   COMMENT '英式音标，与教材一致',
  PRIMARY KEY (`word`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语精读：词典';

CREATE TABLE `en_word_book` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `child_id`    BIGINT UNSIGNED  NOT NULL,
  `word`        VARCHAR(64)      NOT NULL            COMMENT '小写原形',
  `zh`          VARCHAR(255)     NOT NULL DEFAULT '',
  `phonetic`    VARCHAR(64)      NOT NULL DEFAULT '',
  `sentence`    VARCHAR(500)     NOT NULL DEFAULT '' COMMENT '遇到这个词的句子',
  `text_id`     BIGINT UNSIGNED  NOT NULL DEFAULT 0  COMMENT '来源课文；0 为任务练习的单词卡',
  `mark`        VARCHAR(8)       NOT NULL            COMMENT 'meaning 不懂意思 / sound 不会读 / both 都不会',
  `note`        VARCHAR(100)     NOT NULL DEFAULT '' COMMENT '孩子自己的记忆小提示',
  `stage`       TINYINT UNSIGNED NOT NULL DEFAULT 0  COMMENT '已完成复习轮数 0~5，5 为已巩固',
  `next_review` DATE             NULL                COMMENT '下次复习日期，已巩固为 NULL',
  `last_review` INT UNSIGNED     NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_child_word` (`child_id`, `word`),
  KEY `idx_due` (`child_id`, `next_review`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='我的单词（五轮间隔复习）';

CREATE TABLE `en_read_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `text_id`    BIGINT UNSIGNED NOT NULL,
  `seconds`    INT UNSIGNED    NOT NULL DEFAULT 0,
  `points`     INT UNSIGNED    NOT NULL DEFAULT 0    COMMENT '第一次读完 5 分',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child_text` (`child_id`, `text_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='英语精读：读完记录（学习足迹）';

-- ---------------------------------------------------------------------
-- 规则（演示实现见 frontadmin/src/mock/index.ts 的 english/* 与 utils/english.ts）
--   标记生词：同一个词再点同一标记 = 取消；换标记 = 重新开始五轮；新词 next_review = 明天
--   复习：答对 stage+1，按 1 / 2 / 4 / 7 / 15 天间隔排下一次（stage 到 5 为已巩固，next_review 置空）；
--         答错 stage 归 0，明天再来；每答对 1 个 +1 分，每巩固 1 个再 +3 分
--   词形：查词典依次尝试原词、去 's、ies→y、去 es、去 s、去 ed / d、去 ing / ing→e
--   读完（english/read/finish）：记 en_read_log；同一单元、今天或之前、未完成的课程库“课文精读”任务
--         （course_point.kind = 'read'）自动打卡
--   任务练习里英语单词卡答“还不认识”的词同时写入 en_word_book（mark = meaning）
--   精读记录（GET english/read/logs，成长记录 → 学习足迹）：按 created_on 倒序分页；
--         nth = 这篇课文到这条为止读完的遍数；stats = 读过的课文数、总遍数、累计秒数
-- ---------------------------------------------------------------------
