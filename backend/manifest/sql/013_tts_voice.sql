-- 家人的声音：家长录一段话（+ 这段话的原文），本地语音服务用它克隆出这个声音来朗读（只在自己家里可见）

CREATE TABLE IF NOT EXISTS `tts_voice` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `family_id`   BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '家庭（家长账号的家庭标识）',
  `name`        VARCHAR(20)     NOT NULL COMMENT '叫什么，如“妈妈”',
  `ref_text`    VARCHAR(200)    NOT NULL COMMENT '录音里读的那段话（要和录音一字不差）',
  `path`        VARCHAR(255)    NOT NULL COMMENT '录音文件（storage 下的相对路径，24kHz 单声道 WAV）',
  `duration_ms` INT UNSIGNED    NOT NULL DEFAULT 0,
  `created_by`  BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_family` (`family_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='朗读：家人的声音（克隆用的录音）';
