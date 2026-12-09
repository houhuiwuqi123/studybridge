-- 课本的图画书故事课（2026-12-07）：大模型把一课写成一个连着的故事（孩子端图画书演出来，格式见 web/src/book/types.ts 的 PopLesson）
--   在本地生成、预览、修改、确认，导出成文件，再到生产后台导入（两边数据库的 id 不一样，按 教材 + 单元名 + 课名 对上同一课）
--   book_key = 版本|学科|年级|学期（如 人教版|math|1|1）；lesson_title 为空 = 整个单元的故事
--   confirmed = 1 才给孩子看、才会被导出；生产导入的直接是 1

CREATE TABLE IF NOT EXISTS `course_story` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `book_key`     VARCHAR(120)    NOT NULL COMMENT '版本|学科|年级|学期',
  `unit_title`   VARCHAR(200)    NOT NULL DEFAULT '',
  `lesson_title` VARCHAR(200)    NOT NULL DEFAULT '' COMMENT '空 = 整个单元',
  `title`        VARCHAR(200)    NOT NULL DEFAULT '' COMMENT '故事名',
  `script`       MEDIUMTEXT      NULL COMMENT '故事课脚本 JSON（PopLesson）',
  `scenes`       TEXT            NULL COMMENT '还没有插图的场景 JSON [{name, desc}]（以后按提示词出图）',
  `outline`      TEXT            NULL COMMENT '拆解单 JSON：这一课教什么、教到多深、孩子容易错在哪（先拆课本再写故事）',
  `notes`        TEXT            NULL COMMENT '程序核对的结果（数学、每页有没有让孩子动手）JSON [{level: fixed 已改正 / check 要核对, text}]',
  `status`       VARCHAR(10)     NOT NULL DEFAULT 'none' COMMENT 'none / working 正在写 / done 写好了 / failed 没写成 / board 拆解后认为更适合白板课（没写故事）',
  `error`        VARCHAR(255)    NOT NULL DEFAULT '',
  `confirmed`    TINYINT         NOT NULL DEFAULT 0 COMMENT '1 确认过：孩子能看到、导出时带上',
  `model`        VARCHAR(80)     NOT NULL DEFAULT '',
  `created_by`   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_lesson` (`book_key`, `unit_title`(100), `lesson_title`(100))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='课本的图画书故事课';
