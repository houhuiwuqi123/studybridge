-- 学习助手的养成状态（饱食 / 心情 / 成长 / 零食 / 装扮）：前端以浏览器本地为主，后台同步一份，换设备也能接上
CREATE TABLE IF NOT EXISTS `tutor_pet` (
  `child_id`    BIGINT UNSIGNED NOT NULL,
  `data`        JSON            NOT NULL COMMENT '前端 PetState：{satiety,joy,exp,snacks,ts,day,outfit,games}',
  `updated`     BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '这份状态最后一次改动的时间（毫秒，前端给的）：两边谁新用谁',
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`child_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='学习助手养成状态';
