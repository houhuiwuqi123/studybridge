-- 我的课本「讲一讲」：大模型把一课的课本内容 + 知识点备成一节课（本课要点 + 板书讲稿），存下来反复用
--   同一份电子课本的同一段页码（哪怕不同家庭）、同一课（平台课本）只备一次；家长可以让老师重新备课
--   讲稿里的情境图由画图模型画好后存在 storage/media/talk，地址写回讲稿

CREATE TABLE IF NOT EXISTS `course_talk` (
  `talk_key`    VARCHAR(120)      NOT NULL COMMENT 'v{版本}|d:{电子课本sha256}:{起页}-{止页} / v{版本}|l:{课id} / v{版本}|u:{单元id}',
  `status`      VARCHAR(10)       NOT NULL DEFAULT 'working' COMMENT 'working 备课中 / done 备好了 / failed 失败',
  `talk`        MEDIUMTEXT        NULL COMMENT '讲稿 JSON {title, goal, points, mistakes, sections:[{title, steps:[{say, show, ask, page}]}]}',
  `model`       VARCHAR(64)       NOT NULL DEFAULT '' COMMENT '备课用的模型',
  `error`       VARCHAR(255)      NOT NULL DEFAULT '',
  `created_by`  BIGINT UNSIGNED   NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED      NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`talk_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='我的课本：讲一讲的讲稿';
