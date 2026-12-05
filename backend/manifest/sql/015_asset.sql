-- 素材库：纸片素材（SVG / 图片），孩子端立体书、故事、星辰学院……各处通用
--   内置素材随程序发布（manifest/assets），启动时同步；管理员改过的（edited=1）不再被覆盖
--   key 是给程序和大模型用的名字，如 room.desk、nature.tree，页面脚本里按 key 引用

CREATE TABLE IF NOT EXISTS `asset` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `akey`       VARCHAR(64)     NOT NULL COMMENT '素材名（英文，分类.名字），页面脚本按它引用',
  `name`       VARCHAR(40)     NOT NULL DEFAULT '' COMMENT '中文名',
  `category`   VARCHAR(20)     NOT NULL DEFAULT 'prop' COMMENT '分类：room / prop / nature / person / animal / math / decor',
  `tags`       VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '标签，逗号分隔（大模型挑素材时看）',
  `kind`       VARCHAR(8)      NOT NULL DEFAULT 'svg' COMMENT 'svg：矢量（存在 svg 字段）；image：图片文件（url）',
  `svg`        MEDIUMTEXT      NULL COMMENT 'SVG 源码',
  `url`        VARCHAR(255)    NOT NULL DEFAULT '' COMMENT '图片地址（/media/asset/...）',
  `ratio`      DECIMAL(6,3)    NOT NULL DEFAULT 1 COMMENT '宽 / 高',
  `builtin`    TINYINT         NOT NULL DEFAULT 0 COMMENT '1 内置素材（不能删，可以停用）',
  `edited`     TINYINT         NOT NULL DEFAULT 0 COMMENT '1 内置素材被管理员改过，启动时不再覆盖',
  `hash`       CHAR(40)        NOT NULL DEFAULT '' COMMENT '内置素材的内容指纹（变了才更新）',
  `status`     TINYINT         NOT NULL DEFAULT 1 COMMENT '1 启用 0 停用',
  `sort`       INT             NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `updated_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_key` (`akey`),
  KEY `idx_category` (`category`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='素材库';
