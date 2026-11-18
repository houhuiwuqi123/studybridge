-- 课本（课程库）：教材（册）→ 单元 → 课 → 知识点；与前端 src/api/course.ts 一一对应，时间为 Unix 秒
-- 孩子的知识点进度不单独存表，由关联任务（task.point_id）推出
-- 版权：现代课文只存篇名；course_lesson.content 只存公版作品（古诗、文言）原文

CREATE TABLE IF NOT EXISTS `course_book` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `edition`     VARCHAR(32)      NOT NULL DEFAULT '' COMMENT '教材版本：人教版 / 统编版 / 人教 PEP',
  `version`     VARCHAR(64)      NOT NULL DEFAULT '' COMMENT '版次说明',
  `subject`     VARCHAR(16)      NOT NULL COMMENT 'chinese / math / english',
  `grade`       TINYINT UNSIGNED NOT NULL,
  `term`        TINYINT UNSIGNED NOT NULL COMMENT '1 上册 2 下册',
  `title`       VARCHAR(64)      NOT NULL,
  `cover`       VARCHAR(16)      NOT NULL DEFAULT '' COMMENT '封面 emoji',
  `ebook_url`   VARCHAR(500)     NOT NULL DEFAULT '',
  `status`      TINYINT          NOT NULL DEFAULT 1,
  `owner_id`    BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '0 平台教材；否则为导入的家长 sys_user.id（家庭可见）',
  `sort`        INT              NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_grade_term` (`grade`, `term`, `subject`),
  KEY `idx_owner` (`owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：教材（册）';

CREATE TABLE IF NOT EXISTS `course_unit` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `book_id`     BIGINT UNSIGNED  NOT NULL,
  `no`          VARCHAR(32)      NOT NULL DEFAULT '',
  `title`       VARCHAR(64)      NOT NULL,
  `goal`        VARCHAR(500)     NOT NULL DEFAULT '',
  `weeks`       TINYINT UNSIGNED NOT NULL DEFAULT 2,
  `sort`        INT              NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_book` (`book_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：单元';

CREATE TABLE IF NOT EXISTS `course_lesson` (
  `id`          BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  `unit_id`     BIGINT UNSIGNED   NOT NULL,
  `kind`        VARCHAR(16)       NOT NULL DEFAULT 'text',
  `no`          VARCHAR(16)       NOT NULL DEFAULT '',
  `title`       VARCHAR(64)       NOT NULL,
  `optional`    TINYINT           NOT NULL DEFAULT 0,
  `author`      VARCHAR(64)       NOT NULL DEFAULT '',
  `content`     TEXT              NULL COMMENT '公版原文（古诗、文言）',
  `page`        SMALLINT UNSIGNED NULL COMMENT '在课本里的起始页码',
  `sort`        INT               NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED      NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：课';

CREATE TABLE IF NOT EXISTS `course_point` (
  `id`          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `unit_id`     BIGINT UNSIGNED  NOT NULL,
  `lesson_id`   BIGINT UNSIGNED  NOT NULL DEFAULT 0 COMMENT '0 表示整个单元的知识点',
  `kind`        VARCHAR(16)      NOT NULL,
  `title`       VARCHAR(64)      NOT NULL,
  `detail`      VARCHAR(500)     NOT NULL DEFAULT '',
  `items`       JSON             NULL COMMENT '条目：单词“单词|释义|emoji”、句型、背诵原文、算式“题目=答案”',
  `minutes`     TINYINT UNSIGNED NOT NULL DEFAULT 10,
  `level`       TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1 基础 2 重点 3 拓展',
  `sort`        INT              NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED     NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_unit` (`unit_id`, `lesson_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：知识点';

-- 家庭上传的电子课本（PDF）：同一家庭同一册一份，文件存在服务器的 storage 目录，下载时校验家庭
CREATE TABLE IF NOT EXISTS `course_book_file` (
  `id`          BIGINT UNSIGNED   NOT NULL AUTO_INCREMENT,
  `family_id`   BIGINT UNSIGNED   NOT NULL COMMENT '家庭（孩子的家长里最小的 sys_user.id）',
  `book_id`     BIGINT UNSIGNED   NOT NULL,
  `name`        VARCHAR(200)      NOT NULL DEFAULT '',
  `size`        BIGINT UNSIGNED   NOT NULL DEFAULT 0,
  `page_count`  SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  `offset`      SMALLINT          NOT NULL DEFAULT 0 COMMENT '课本印的第 1 页是 PDF 的第 offset + 1 页',
  `marks`       JSON              NULL COMMENT '{"l<课 id>": PDF 页, "u<单元 id>": PDF 页}',
  `path`        VARCHAR(500)      NOT NULL COMMENT '服务器上的相对路径',
  `sha256`      CHAR(64)          NOT NULL DEFAULT '' COMMENT '文件内容的 SHA-256：同一份电子课本只整理一次',
  `created_by`  BIGINT UNSIGNED   NOT NULL,
  `created_on`  INT UNSIGNED      NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_family_book` (`family_id`, `book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：家庭上传的电子课本';

-- 家长从自己家移除的平台教材（平台教材共用，不能删本体）
CREATE TABLE IF NOT EXISTS `course_book_hidden` (
  `family_id`  BIGINT UNSIGNED NOT NULL,
  `book_id`    BIGINT UNSIGNED NOT NULL,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`family_id`, `book_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：家庭移除的平台教材';

-- 练习页：每一课当前用的那套题（题目本身在 question 表，换题后旧题保留给错题本）
CREATE TABLE IF NOT EXISTS `course_lesson_qset` (
  `lesson_key`   BIGINT       NOT NULL COMMENT '课 id；单元页为单元 id 取负数',
  `sig`          INT          NOT NULL DEFAULT 0 COMMENT '出题时电子课本文字的长度，变了就重新出',
  `question_ids` JSON         NOT NULL,
  `created_on`   INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`lesson_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：练习页的当前题目';

CREATE TABLE IF NOT EXISTS `course_lesson_practice` (
  `id`         BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED  NOT NULL,
  `lesson_key` BIGINT           NOT NULL,
  `score`      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `stars`      TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `correct`    SMALLINT         NOT NULL DEFAULT 0,
  `total`      SMALLINT         NOT NULL DEFAULT 0,
  `minutes`    SMALLINT         NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED     NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child_lesson` (`child_id`, `lesson_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本：练习页成绩';
