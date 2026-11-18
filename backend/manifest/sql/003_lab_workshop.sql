-- 由 docs/db/lab.sql 复制（加了 IF NOT EXISTS），表结构以 docs/db/lab.sql 为准
-- =====================================================================
-- Study Bridges · 探索工坊表结构（MySQL 8，utf8mb4）
-- 与前端 frontadmin/src/api/lab.ts 的类型一一对应；时间为 Unix 秒
--
-- 围绕“自己创作、独立思考、不怕失败”的开放式挑战：没有日程、没有分数、每个挑战可以反复尝试。
-- 表里没有任何分数、积分、对错字段；记录的是每一次尝试的决定、作品和原话。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `lab_challenge` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `kind`       VARCHAR(8)      NOT NULL             COMMENT 'sim 困境模拟 / make 造物挑战 / ask 大问题',
  `emoji`      VARCHAR(16)     NOT NULL DEFAULT '',
  `title`      VARCHAR(100)    NOT NULL,
  `tag`        VARCHAR(16)     NOT NULL DEFAULT ''  COMMENT '主题标签：太空 / 结构 / 伦理 …',
  `intro`      VARCHAR(1000)   NOT NULL DEFAULT ''  COMMENT '情境 / 背景',
  `def`        JSON            NOT NULL             COMMENT '按 kind：sim 的数值、行动、回合、来商量的人；make 的目标、材料、规矩、工具卡；ask 的问题、立场、反问、新情况',
  `status`     TINYINT         NOT NULL DEFAULT 1   COMMENT '1 启用 0 停用',
  `sort`       INT             NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_kind` (`kind`, `status`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='探索工坊：挑战';

CREATE TABLE IF NOT EXISTS `lab_attempt` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `child_id`     BIGINT UNSIGNED NOT NULL,
  `challenge_id` BIGINT UNSIGNED NOT NULL,
  `kind`         VARCHAR(8)      NOT NULL,
  `no`           INT             NOT NULL DEFAULT 1   COMMENT '这个挑战的第几次尝试（只数做完的 + 当前这次）',
  `status`       VARCHAR(8)      NOT NULL DEFAULT 'doing' COMMENT 'doing 做到一半 / done 这一次结束（成没成都算）',
  `log`          JSON            NULL                 COMMENT '按 kind：sim 每回合的选择和数值、结局、“重来会改什么”；make 打算、翻过的工具卡、结果、哪里坏的、下次改什么、照片；ask 立场、来回的原话、最后的立场',
  `created_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_child` (`child_id`, `challenge_id`, `no`),
  KEY `idx_recent` (`child_id`, `modified_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='探索工坊：每一次尝试';

-- 规则（后端校验）：
--   同一个孩子同一个挑战同时只有一条 doing；“重新开始”删掉 doing 的那条再建新的。
--   done 的记录不能再改，想再试就开始新的一次（no + 1）。
--   造物挑战的照片存对象存储，log 里只存地址。
--   这个模块不写 point_log，不产生成绩。
