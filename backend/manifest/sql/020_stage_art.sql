-- 故事课 3D 纸艺舞台的素材库（2026-12-13）：人物、道具、树、房子、地面纹理……一张透明底的纸艺图一条
--   图按内容存（storage/media/stage-art/xx/<sha1>.webp），故事课脚本的 art 表直接写图的地址，导出时把图带上，生产导入后不用这张表也能演
--   本地出图：ChatGPT 按方向图（art-work/direction.schoolyard/dir1.png）的画风出，抠成透明底、裁掉空白边
--   akey 给故事课脚本用（小写字母、数字、横线，如 kid-panda、tree-willow）

CREATE TABLE IF NOT EXISTS `stage_art` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `akey`        VARCHAR(40)     NOT NULL,
  `name`        VARCHAR(40)     NOT NULL DEFAULT '' COMMENT '中文名（找一找、名字牌）',
  `kind`        VARCHAR(12)     NOT NULL DEFAULT 'prop' COMMENT 'figure 人物 / animal 动物 / prop 道具 / plant 树和花草 / building 房子 / ground 地面纹理',
  `h`           DECIMAL(5,2)    NOT NULL DEFAULT 2 COMMENT '立起来多高（纸偶小明 3.8）',
  `is_cross`    TINYINT         NOT NULL DEFAULT 0 COMMENT '1 两张十字插（树、灌木）',
  `sha`         CHAR(40)        NOT NULL COMMENT '图的 sha1（文件名）',
  `ext`         VARCHAR(5)      NOT NULL DEFAULT 'webp',
  `width`       INT UNSIGNED    NOT NULL DEFAULT 0,
  `height`      INT UNSIGNED    NOT NULL DEFAULT 0,
  `prompt`      TEXT            NULL COMMENT '出图用的提示词（重画时用）',
  `tags`        VARCHAR(200)    NOT NULL DEFAULT '' COMMENT '找素材用的词，逗号隔开',
  `created_on`  INT UNSIGNED    NOT NULL DEFAULT 0,
  `modified_on` INT UNSIGNED    NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_akey` (`akey`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='故事课纸艺素材库';
