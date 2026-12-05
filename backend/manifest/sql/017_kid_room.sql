-- 孩子端“我的小书屋”的装扮：只换款式（JSON，前端定义家具位子和款式，见 web/src/room/layout.ts）

CREATE TABLE IF NOT EXISTS `kid_room` (
  `child_id`   BIGINT UNSIGNED NOT NULL,
  `layout`     TEXT            NOT NULL COMMENT '布局 JSON v2：{v:2, wall, floor, house, yard, light, styles:{位子:款式}}',
  `updated_on` BIGINT          NOT NULL DEFAULT 0 COMMENT '毫秒：多台设备谁新用谁',
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='孩子端：我的小书屋';
