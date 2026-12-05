-- 孩子端设备：家长在平板上登录一次、选好孩子，这台设备拿到一张以孩子账号身份登录的长期凭证（默认一年），以后打开直接进书屋。
-- 凭证里带 jti，每次请求都核对这里没被吊销；家长可以在后台吊销（设备丢了、换人用）

CREATE TABLE IF NOT EXISTS `kid_device` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `jti`        CHAR(32)        NOT NULL COMMENT '凭证编号',
  `child_id`   BIGINT UNSIGNED NOT NULL COMMENT '孩子',
  `user_id`    BIGINT UNSIGNED NOT NULL COMMENT '凭证代表的账号（孩子的登录账号 sys_user.id）',
  `name`       VARCHAR(40)     NOT NULL DEFAULT '' COMMENT '设备名，如“客厅的 iPad”',
  `created_by` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '谁绑定的（家长账号）',
  `created_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  `expire_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  `seen_on`    INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '最近一次使用',
  `revoked`    TINYINT         NOT NULL DEFAULT 0 COMMENT '1 已吊销',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_jti` (`jti`),
  KEY `idx_child` (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='孩子端设备（记住孩子）';
