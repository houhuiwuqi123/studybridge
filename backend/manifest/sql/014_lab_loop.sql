-- 星辰学院学习闭环：综合工程任务、家长端 AI 学习点评
-- （课后动手做、复习卡的字段加在 lab_star 上：见 002_lab_star.sql 和 cmd/bootstrap.go 的补字段）

CREATE TABLE IF NOT EXISTS `lab_project` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `course`     VARCHAR(16)     NOT NULL COMMENT 'ai / science / robot / ethics',
  `title`      VARCHAR(60)     NOT NULL DEFAULT '',
  `brief`      JSON            NOT NULL COMMENT '{title, scene, goal, uses[], steps[], deliver}',
  `plan`       TEXT            NULL     COMMENT '孩子的方案 + 和导师的问答',
  `photo`      VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '做出来的照片',
  `status`     TINYINT         NOT NULL DEFAULT 0 COMMENT '0 进行中 / 1 完成',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `done_on`    INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child` (`child_id`, `course`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：综合工程任务（一门课点亮 4 颗星后解锁，用到好几颗星的知识）';

CREATE TABLE IF NOT EXISTS `lab_summary` (
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `content`    JSON            NOT NULL COMMENT '{highlights[], care[], talk[], next}',
  `ai`         TINYINT         NOT NULL DEFAULT 0 COMMENT '1 大模型写的 / 0 按规则写的',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='星辰学院：家长端最近一次 AI 学习点评';
