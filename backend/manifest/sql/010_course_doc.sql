-- 电子课本 AI 整理：按文件内容（SHA-256）记，一页一页整理、存下来；同一份文件（哪怕不同家庭上传）每一页只整理一次
-- 一课的学习页内容 = 这一课的页拼起来；没整理好的课只能看课本原页，没有学习页和练习页

CREATE TABLE IF NOT EXISTS `course_doc` (
  `sha256`      CHAR(64)          NOT NULL,
  `page_count`  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `status`      VARCHAR(12)       NOT NULL DEFAULT 'organizing' COMMENT 'organizing 整理中 / done 全部整理好 / partial 有页整理失败',
  `total`       SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '要整理的页数',
  `done`        SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `failed`      SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `created_by`  BIGINT UNSIGNED   NOT NULL DEFAULT 0 COMMENT '发起整理的账号',
  `created_on`  INT UNSIGNED      NOT NULL DEFAULT 0,
  `finished_on` INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`sha256`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='电子课本整理：一份文件一行';

CREATE TABLE IF NOT EXISTS `course_doc_page` (
  `sha256`      CHAR(64)          NOT NULL,
  `page`        SMALLINT UNSIGNED NOT NULL COMMENT 'PDF 第几页',
  `status`      VARCHAR(10)       NOT NULL DEFAULT 'queued' COMMENT 'queued / running / done / failed',
  `raw`         MEDIUMTEXT        NULL COMMENT '浏览器从 PDF 读出的文字 {paras, notes}',
  `hint`        JSON              NULL COMMENT '这一页属于哪一课 {subject, lesson_kind, unit_title, title}',
  `rules`       MEDIUMTEXT        NULL COMMENT '按规则整理的结果（模型失败时用）',
  `content`     MEDIUMTEXT        NULL COMMENT '整理好的内容 {pageType, blocks, notes, source}',
  `attempts`    TINYINT UNSIGNED  NOT NULL DEFAULT 0,
  `error`       VARCHAR(255)      NOT NULL DEFAULT '',
  `modified_on` INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`sha256`, `page`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='电子课本整理：每一页的整理结果';
