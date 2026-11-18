-- =====================================================================
-- Study Bridges · 核心表（MySQL 8，utf8mb4）：账号、角色、菜单、家庭、AI 模型与调用日志
-- 后端启动时自动执行（app.autoMigrate），只建不存在的表；时间为 Unix 秒
-- =====================================================================

CREATE TABLE IF NOT EXISTS `sys_dept` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `parent_id`  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `name`       VARCHAR(50)     NOT NULL,
  `sort`       INT             NOT NULL DEFAULT 0,
  `leader`     VARCHAR(30)     NOT NULL DEFAULT '',
  `phone`      VARCHAR(20)     NOT NULL DEFAULT '',
  `email`      VARCHAR(100)    NOT NULL DEFAULT '',
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='部门';

CREATE TABLE IF NOT EXISTS `sys_menu` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `parent_id`  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `type`       CHAR(1)         NOT NULL DEFAULT 'C' COMMENT 'M 目录 / C 菜单 / F 按钮',
  `name`       VARCHAR(50)     NOT NULL,
  `path`       VARCHAR(200)    NOT NULL DEFAULT '',
  `component`  VARCHAR(200)    NOT NULL DEFAULT '',
  `perms`      VARCHAR(100)    NOT NULL DEFAULT '',
  `icon`       VARCHAR(50)     NOT NULL DEFAULT '',
  `sort`       INT             NOT NULL DEFAULT 0,
  `visible`    TINYINT         NOT NULL DEFAULT 1,
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_parent` (`parent_id`, `sort`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='菜单与权限（与前端 src/mock/data.ts 的 menus 一致）';

CREATE TABLE IF NOT EXISTS `sys_role` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`       VARCHAR(30)     NOT NULL,
  `role_key`   VARCHAR(30)     NOT NULL COMMENT 'admin 超级管理员 / parent 家长 / child 孩子',
  `sort`       INT             NOT NULL DEFAULT 0,
  `data_scope` TINYINT         NOT NULL DEFAULT 1,
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `remark`     VARCHAR(500)    NOT NULL DEFAULT '',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_key` (`role_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='角色';

CREATE TABLE IF NOT EXISTS `sys_role_menu` (
  `role_id` BIGINT UNSIGNED NOT NULL,
  `menu_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`role_id`, `menu_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='角色可见的菜单';

CREATE TABLE IF NOT EXISTS `sys_user` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `dept_id`    BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `username`   VARCHAR(50)     NOT NULL,
  `password`   VARCHAR(100)    NOT NULL COMMENT 'bcrypt',
  `nickname`   VARCHAR(50)     NOT NULL DEFAULT '',
  `email`      VARCHAR(100)    NOT NULL DEFAULT '',
  `phone`      VARCHAR(20)     NOT NULL DEFAULT '',
  `avatar`     VARCHAR(255)    NOT NULL DEFAULT '',
  `status`     TINYINT         NOT NULL DEFAULT 1,
  `remark`     VARCHAR(500)    NOT NULL DEFAULT '',
  `login_ip`   VARCHAR(64)     NOT NULL DEFAULT '',
  `login_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='登录账号';

CREATE TABLE IF NOT EXISTS `sys_user_role` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `role_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`user_id`, `role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='账号的角色';

CREATE TABLE IF NOT EXISTS `family_child` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`        VARCHAR(30)     NOT NULL,
  `nickname`    VARCHAR(30)     NOT NULL DEFAULT '',
  `avatar`      VARCHAR(16)     NOT NULL DEFAULT '' COMMENT 'emoji',
  `gender`      TINYINT         NOT NULL DEFAULT 0,
  `grade`       TINYINT         NOT NULL DEFAULT 1 COMMENT '年级 1~9',
  `school`      VARCHAR(60)     NOT NULL DEFAULT '',
  `birthday`    VARCHAR(10)     NOT NULL DEFAULT '',
  `interests`   JSON            NULL,
  `sys_user_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '孩子的登录账号，0 未开通',
  `status`      TINYINT         NOT NULL DEFAULT 1,
  `points`      INT             NOT NULL DEFAULT 0,
  `streak`      INT             NOT NULL DEFAULT 0,
  `max_streak`  INT             NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_user` (`sys_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='孩子';

CREATE TABLE IF NOT EXISTS `family_parent` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`        VARCHAR(30)     NOT NULL,
  `relation`    VARCHAR(10)     NOT NULL DEFAULT '',
  `phone`       VARCHAR(20)     NOT NULL DEFAULT '',
  `sys_user_id` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `remind_at`   VARCHAR(5)      NOT NULL DEFAULT '',
  `status`      TINYINT         NOT NULL DEFAULT 1,
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_user` (`sys_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='家长';

CREATE TABLE IF NOT EXISTS `family_parent_child` (
  `parent_id` BIGINT UNSIGNED NOT NULL,
  `child_id`  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`parent_id`, `child_id`),
  KEY `idx_child` (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='家长和孩子的关系（数据范围：家长只能看自己的孩子）';

CREATE TABLE IF NOT EXISTS `ai_provider` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`         VARCHAR(50)     NOT NULL,
  `vendor`       VARCHAR(20)     NOT NULL COMMENT 'anthropic / openai / deepseek / qwen / custom',
  `base_url`     VARCHAR(255)    NOT NULL DEFAULT '',
  `api_key`      VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '只在服务端使用，接口只返回掩码',
  `model`        VARCHAR(100)    NOT NULL,
  `max_tokens`   INT             NOT NULL DEFAULT 4096,
  `is_default`   TINYINT         NOT NULL DEFAULT 0,
  `status`       TINYINT         NOT NULL DEFAULT 1,
  `remark`       VARCHAR(500)    NOT NULL DEFAULT '',
  `call_count`   INT             NOT NULL DEFAULT 0,
  `fail_count`   INT             NOT NULL DEFAULT 0,
  `last_used_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `last_error`   VARCHAR(500)    NOT NULL DEFAULT '',
  `created_on`   INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='大模型（DeepSeek / Claude / ChatGPT / 通义千问 / OpenAI 兼容接口）';

CREATE TABLE IF NOT EXISTS `ai_log` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `provider_id`   BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `model`         VARCHAR(100)    NOT NULL DEFAULT '',
  `scene`         VARCHAR(30)     NOT NULL DEFAULT '' COMMENT 'tutor_chat / lab_lesson / lab_scenario …',
  `child_id`      BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `input_tokens`  INT             NOT NULL DEFAULT 0,
  `output_tokens` INT             NOT NULL DEFAULT 0,
  `ms`            INT             NOT NULL DEFAULT 0,
  `ok`            TINYINT         NOT NULL DEFAULT 1,
  `error`         VARCHAR(500)    NOT NULL DEFAULT '',
  `request`       MEDIUMTEXT      NULL,
  `response`      MEDIUMTEXT      NULL,
  `created_on`    INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_time` (`created_on`),
  KEY `idx_scene` (`scene`, `created_on`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='大模型调用日志';
