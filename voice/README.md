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

## 故事课的声音（CosyVoice 3，可选）

2026-12-13 试听对比（只比免费、开源、能商用的模型）后，故事课的台词选定 **CosyVoice 3**：最像真人，还能按语气读（温柔、好奇、悄悄话、夸奖……）。它在 CPU 上一句要 20～60 秒，所以**只用来提前合成**，线上服务器不装：

1. 做故事课的电脑上装一次：`./local.sh cosy-setup`。编译 `voice/cosyvoice`（纯 Go，不用 C 编译器）成 `voice/bin/sb-cosyvoice`，下载 [cosyvoice.cpp](https://github.com/Lourdle/cosyvoice.cpp)（MIT）的发布包到 `voice/bin/cosyvoice/`、Fun-CosyVoice3-0.5B-2512 的 F16 GGUF 模型（Apache-2.0，约 1.7GB）到 `voice/models/cosyvoice/`，把参考声音转成 `story.prompt.gguf`（转完删掉约 1GB 的前端模型）。
2. 之后 `./local.sh start` 会一起启动它（只听 `127.0.0.1:8007`）。后台确认一课故事，后端就把这一课会读出来的每句话排队交给它，一句一句合成（最低优先级、2 个线程，`COSY_THREADS` 可改），存在 `backend/storage/media/lesson-voice/`。课程库里每课显示“🔊 声音 12/45”。
3. 导出故事课时声音跟着文件走（`voice`：文件名 → MP3），生产导入后直接播。没合成到的句子，孩子端照常用服务器朗读或浏览器语音。

- **速度**（4 核、没有显卡的开发机，2 线程、最低优先级实测）：一句 40～75 秒，大部分是每句固定的开销（3 个字也要 40 多秒），4 线程只快两成。一课 40～80 句，大约 30～90 分钟。模型加载只要 2 秒多，所以每句单独跑一次程序就行。同一句每次合成出来一模一样（固定了随机种子）。
- **GGML**：cosyvoice.cpp 的 Windows / Linux 发布包不带 GGML，按它的 README 从同期的 llama.cpp 发布包（b11495，MIT）里拿 `ggml*.dll`（包括各种 CPU 的 `ggml-cpu-<isa>.dll`）和 `libomp.dll`，放在 `voice/bin/cosyvoice/`（`cosy-setup` 自动做）。Linux 的安装没试过。
- **声音**：参考录音是 CosyVoice 仓库自带的示例录音（`asset/zero_shot_prompt.wav`，Apache-2.0）。试听时也比过用 Kokoro 童声当参考录音、Q8_0 小模型，都不如这个。
- **语气**：台词（step）可以写 `mood`，只能是 温柔 / 好奇 / 悄悄话 / 夸奖 / 惊讶 / 着急 / 难过 / 神秘 之一（`backend/internal/service/tts/cosy.go` 的 `LessonMoods`）。平常的话不写，照原声读更自然。
- **文件名** = sha1(引擎 | 声音 | 语气 | 这句话)：同样的话在哪一课都只合成一次，改了台词只重新合成改了的句子。
- 要读的句子由后端 `course/story_voice.go` 的 `StoryLines` 列出来。它要和孩子端 `web/src/book/lessons/story.ts`（怎么截字）、`runner.ts`（讲课时自己说的话、拼句子的方式）保持一致，改了要两边一起改。
