# 汉字笔顺数据

`strokes.jsonl.gz`：GB2312 一级字（3755 个常用字）的笔画轮廓和笔顺中线，每行 `字<TAB>{"strokes":[...],"medians":[...]}`，gzip 压缩。
讲一讲的生字卡用它在田字格里演示笔顺（前端用 hanzi-writer 画），后端接口 `GET /admin/hanzi?c=字` 按字返回。

来源：[hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) 2.0.1，原始数据来自 [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)，
字形源自 Arphic Technology 的字体，按 Arphic Public License 发布（见同目录 `ARPHICPL.TXT`）。这里只做了挑字和重新打包，没有改动数据。

重新生成：下载 hanzi-writer-data 的 npm 包解压，按 GB2312 一级字（0xB0A1–0xD7FE）挑出对应的 `字.json`，取 strokes 和 medians 两个字段写成上面的格式。
