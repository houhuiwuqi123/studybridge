// Package manifest 把建表 SQL 和前端导出的数据打进可执行文件，部署时只需要一个二进制 + config.yaml
package manifest

import "embed"

// SQL 启动时按文件名顺序执行（CREATE TABLE IF NOT EXISTS）
//
//go:embed sql/*.sql
var SQL embed.FS

// Data seed.json（菜单、角色、演示账号）、academy.json（星辰学院知识星图与微课），由 frontadmin/scripts/export_seed.mjs 生成
//
//go:embed data/*.json
var Data embed.FS

// Strokes 常用汉字的笔顺数据（gzip 的 JSON Lines，来源和许可见 hanzi/README.md），讲一讲的生字卡演示笔顺用
//
//go:embed hanzi/strokes.jsonl.gz
var Strokes []byte

// Assets 内置素材（素材库）：index.json 列出名字 / 分类 / 标签，每个素材一个 <key>.svg；启动时同步进 asset 表
//
//go:embed assets/*.json assets/*.svg
var Assets embed.FS
