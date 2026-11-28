# 本地语音服务

讲一讲的老师、学习助手、故事、英语……所有朗读都可以由这台服务器自己合成，**不连任何外部服务**；还能录一段家人的话，用这个声音朗读（声音克隆）。

设计参考 [VoiceStudio](https://github.com/debpalash/VoiceStudio)（本地语音工作室）：本地模型、多引擎、按角色设计声音、录音克隆。VoiceStudio 默认的引擎要显卡，这里选了它支持的引擎之一 **sherpa-onnx**（k2-fsa，Apache-2.0），纯 CPU 就能跑。服务用 **Go** 写，调用 sherpa-onnx 的官方 Go 绑定（[sherpa-onnx-go](https://github.com/k2-fsa/sherpa-onnx-go)，cgo + 它自带的动态库），不需要 Python。

| 用途 | 模型 | 说明 |
|---|---|---|
| 普通朗读 | Kokoro multi-lang v1.0 | 中英文；中文声音晓晓、晓伊、云希、云夏、云健、云扬、晓北、晓妮，和学习助手的声音风格一一对应；英文有美式、英式声音 |
| 家人的声音 | ZipVoice distill int8 zh-en + Vocos | 零样本克隆：一段 5~15 秒的录音 + 录音的原文，就能用这个声音读任何中英文 |

## 安装

```bash
./local.sh voice-setup            # 本地开发（Windows Git Bash / Linux / macOS）
sudo ./deploy.sh voice-setup      # 服务器：装好后注册 systemd 服务 studybridge-voice
```

需要 **Go 1.25+** 和 **C 编译器**（cgo 用）：Debian/Ubuntu `apt install -y gcc`，CentOS/RHEL `yum install -y gcc`，Windows 装 MinGW-w64（Git Bash 里能找到 `gcc`）。

`setup.sh` 做两件事（重复执行只补缺的；改了 `voice/` 的 Go 代码也用它重新编译）：

1. 编译 `voice/bin/voice-server`，把 sherpa-onnx 绑定自带的动态库（`libsherpa-onnx-c-api`、`libonnxruntime`，约 22MB）复制到程序旁边。Linux / macOS 编进 rpath `$ORIGIN` / `@executable_path`，运行时从程序所在目录找，不依赖编译用户的 Go 模块缓存；Windows 的 DLL 放在 exe 旁边就能找到。第一次编译要下载 Go 绑定（约 100MB，`go` 会自己下，国内可以设 `GOPROXY`）。
2. 下载模型到 `voice/models`（约 600MB，来自 sherpa-onnx 的 GitHub Releases）：`voice-server download`。服务器访问 GitHub 慢时：`VOICE_MIRROR=https://镜像前缀/ ./deploy.sh voice-setup`。

`voice/bin`、`voice/models` 不进 git。没装的话一切照常，朗读用浏览器自带的语音。`deploy.sh install` 发现 `voice/` 的代码比程序新（`git pull` 之后）会自动重新编译。

## 运行

- `voice-server` 只听 `127.0.0.1:8006`，由 Go 后端调用（`app.tts.local.url`）；`local.sh start` / `deploy.sh install` 会一起启动它。
- 接口：`GET /health`；`POST /tts {text, speaker, speed}`；`POST /clone {text, ref_wav, ref_text, speed}`，返回 MP3（64kbps 单声道）。
- 朗读模型启动时在后台加载；克隆模型第一次用到时才加载（各约 5 秒，两个都加载约 1.2GB 内存）。同一时间只合成一段。
- 环境变量：`VOICE_PORT`（8006）、`VOICE_THREADS`（2）、`VOICE_MODELS`（默认 `voice/models`）。

## 代码

| 文件 | 内容 |
|---|---|
| `main.go` | HTTP 服务、加载模型、合成 |
| `download.go` | 下载模型、解压（先解压到临时目录，成功了才挪进去；跳过链接和跳出目录的路径） |
| `internal/audio` | 读 WAV（家人的录音）、编 MP3（纯 Go 的 [shine-mp3](https://github.com/braheezy/shine-mp3)，LGPL）、清理文字 |
| `internal/lexicon` | 英文词典转格式（见下） |

测试：`internal/...` 是纯 Go，直接 `go test ./internal/...`；根包链接了 sherpa-onnx，Windows 上要 `PATH="$PWD/bin:$PATH" go test -ldflags=-linkmode=internal ./...`（先 `setup.sh` 编译一次，动态库才在 `bin/` 里）。

两个要知道的坑：

- **英文词典格式**：sherpa-onnx 现在发布的 `lexicon-en-us.txt` 是 2.x 的新格式（`词(组) || 音素…`），Go 绑定（1.13.x）还按老格式读：每行的 `||` 会报一行 “Unknown token”（16 万多行，输出写进日志文件时 ZipVoice 一次加载被拖到十几分钟），词组还会把 have、the 这些常用词读错。所以下载后转成老格式 `lexicon-en-us.v1.txt`：去掉 `||`、把拼在一起的音素（`ɑː`）拆成单个字符、跳过词组。老的安装没有这个文件时，服务第一次加载克隆模型会自己转。
- **Windows 上的链接**：老的 MinGW（如 TDM gcc 10）和新 Go 外部链接出来的 exe Windows 不认（Exec format error），所以 Windows 上用 Go 自带的链接器（`-ldflags=-linkmode=internal`）。

## 速度（4 核 CPU、2 个线程、低优先级实测）

- 普通朗读：合成时间和声音长度差不多（一句 5 秒的话约 5 秒）。
- 家人的声音：合成时间约是声音长度的 2~3 倍。

所以后端会把合成过的声音按内容存在 `storage/media/tts`，同一句话谁再读都不用等；讲一讲一打开就把整节课交给后台排队合成（`POST tts` 带 `warm: true`），倍速靠播放器加快、不重新合成。CPU 多的服务器可以把 `VOICE_THREADS` 调大。

## 家人的声音

学习助手设置 →「声音」→「家人的声音」：照着屏幕上的一段话读一遍（浏览器录音，在本机转成 24kHz 单声道 WAV），起个名字保存。之后学习助手、讲一讲的老师（工具栏「🗣」）都能选这个声音。录音存在 `storage/voices/<家庭>/`，只有自己家能用（后端按家庭校验），删除时录音一起删。录音只在服务器本地用来克隆，不会发到任何外部服务。
