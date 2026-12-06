-- 后台库：做过的一次性升级（比如把搬到孩子端的页面从后台菜单里藏起来）。做过就记一条，以后启动不再做，管理员改回来也不会被覆盖

CREATE TABLE IF NOT EXISTS `sys_upgrade` (
  `name`    VARCHAR(64)  NOT NULL,
  `done_on` INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='后台库：做过的一次性升级';
