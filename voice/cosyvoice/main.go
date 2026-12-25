// Study Bridges 故事课声音提前合成服务：CosyVoice 3（2026-12-13 用户试听对比后选定，见 art-work/voice-test 试听页）
//
//	CPU 上一句要 20～60 秒，只在做故事课的电脑上用：后台确认一课后，后端把这一课的每句台词排队交过来，
//	合成好存起来，导出故事课时带上，生产直接播（线上服务器不装它）。
//	纯 Go、不用 cgo（和 voice-server 分开：那个要 C 编译器），只听 127.0.0.1。
//
//	程序：cosyvoice.cpp（MIT，github.com/Lourdle/cosyvoice.cpp v0.2.0）的发布包，放在 voice/bin/cosyvoice/
//	      （和 sherpa-onnx 的 onnxruntime 分开放，版本不一样）。它的发布包不带 GGML，按它的 README 从 llama.cpp（MIT）
//	      同期的发布包 b11495 里拿 ggml*.dll（含各种 CPU 的 ggml-cpu-<isa>.dll）和 libomp.dll 放在一起
//	模型：Fun-CosyVoice3-0.5B-2512 的 F16 GGUF（Apache-2.0，huggingface.co/Lourdle/Fun-CosyVoice3-0.5B-2512-GGUF），
//	      放在 voice/models/cosyvoice/。试听时小一号的 Q8_0 听得出差一些，所以用 F16（约 1.7GB，合成时占内存约 2GB）
//	声音：CosyVoice 学一段参考录音的声音。story = CosyVoice 仓库自带的示例录音（asset/zero_shot_prompt.wav，Apache-2.0），
//	      安装时用发布包里的前端把它转成 story.prompt.gguf（转完前端模型就删掉，约 1GB）
//	合成时用最低优先级、COSY_THREADS（默认 2）个线程，不和别的程序抢 CPU；一次只合成一句。
//	时间九成花在声音扩散那一步（2026-12-20 本机实测：每步约 13.6 秒，10 步一句约 150 秒、5 步约 80 秒），
//	COSY_STEPS 设步数（默认 5：2026-12-20 用户试听 10/5/4 步后选定，模型自带的是 10 步）；加载模型只要约 4 秒，所以常驻进程省不了多少，仍是一句开一次。
//
// 接口：
//
//	GET  /health                         {"ok", "voices"}（ok = 程序、模型、声音都在）
//	POST /cosy {"text","instruct","voice"} → audio/mpeg。instruct 是语气说明（“请用温柔、耐心的语气说这句话。”），空的就照参考录音的语气读
//
// 用法：sb-cosyvoice [serve] | sb-cosyvoice download [-mirror 前缀]
// 环境变量：COSY_PORT（默认 8007）、COSY_THREADS（默认 2）、COSY_STEPS（默认 5，1～50）、VOICE_MODELS（默认 voice/models）
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"studybridge/voice/internal/audio"
)

const (
	cosyRelease = "https://github.com/Lourdle/cosyvoice.cpp/releases/download/v0.2.0/cosyvoice-67d45fe-"
	cosyHF      = "https://huggingface.co/Lourdle/Fun-CosyVoice3-0.5B-2512-GGUF/resolve/main/"
	cosyModel   = "CosyVoice3-2512_F16.gguf"
)

// cosySeeds 固定随机种子：同一句话每次合成出来一样（重新合成不会忽好忽坏）。
// 个别句子在种子 7 下一直生成停不下来（12-24「国歌响起来了，大家跟着一起唱。」卡满 10 分钟被杀），
// 这时按顺序换下一个种子再试；种子 7 合成得出来的句子结果和以前一样
var cosySeeds = []string{"7", "11", "23"}

// tryTimeout 一次合成最多等多久：正常一句几十秒到两分多钟（字多、和别的程序抢 CPU 时慢），
// 卡住的会一直不停，按字数给时间，超了就换种子
func tryTimeout(text string) time.Duration {
	return min(150*time.Second+time.Duration(len([]rune(text)))*3*time.Second, 5*time.Minute)
}

// totalTimeout 几个种子加起来最多等多久：后端一句最多等 11 分钟（tts/cosy.go），要在那之前回话
const totalTimeout = 10*time.Minute + 30*time.Second

// voices 能用的参考声音：录音地址 + 录音的原文
var voices = map[string]struct{ wav, text string }{
	"story": {"https://raw.githubusercontent.com/FunAudioLLM/CosyVoice/main/asset/zero_shot_prompt.wav", "希望你以后能够做的比我还好呦。"},
}

var (
	threads = envInt("COSY_THREADS", 2)
	steps   = min(envInt("COSY_STEPS", 5), 50)
	port    = envInt("COSY_PORT", 8007)
	models  string // voice/models
	binDir  string // voice/bin/cosyvoice
	mu      sync.Mutex
)

func main() {
	log.SetFlags(log.LstdFlags)
	models, binDir = dirs()
	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	switch cmd {
	case "serve":
		serve()
	case "download":
		fs := flag.NewFlagSet("download", flag.ExitOnError)
		mirror := fs.String("mirror", os.Getenv("VOICE_MIRROR"), "下载地址前缀，访问 GitHub、Hugging Face 慢时用")
		_ = fs.Parse(os.Args[2:])
		if err := download(*mirror); err != nil {
			log.Fatalf("安装 CosyVoice 失败：%v", err)
		}
	default:
		fmt.Fprintln(os.Stderr, "用法：sb-cosyvoice [serve] | sb-cosyvoice download [-mirror 前缀]")
		os.Exit(2)
	}
}

func envInt(k string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil && v > 0 {
		return v
	}
	return def
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

// dirs 程序在 voice/bin/ 里：模型在 voice/models，cosyvoice.cpp 在 voice/bin/cosyvoice；VOICE_MODELS 可以另指模型目录
func dirs() (string, string) {
	bin := "bin"
	if exe, err := os.Executable(); err == nil {
		bin = filepath.Dir(exe)
	}
	m := os.Getenv("VOICE_MODELS")
	if m == "" {
		m = filepath.Join(bin, "..", "models")
	}
	m, _ = filepath.Abs(m)
	b, _ := filepath.Abs(filepath.Join(bin, "cosyvoice"))
	return m, b
}

func cosyDir() string { return filepath.Join(models, "cosyvoice") }

func cli() string {
	if runtime.GOOS == "windows" {
		return filepath.Join(binDir, "cosyvoice-cli.exe")
	}
	return filepath.Join(binDir, "cosyvoice-cli")
}

func prompt(voice string) string { return filepath.Join(cosyDir(), voice+".prompt.gguf") }

func ready() bool {
	return exists(cli()) && exists(filepath.Join(binDir, ggmlCheck())) && exists(filepath.Join(cosyDir(), cosyModel)) && exists(prompt("story"))
}

// run 跑一次 cosyvoice-cli（最低优先级），出错时带上它最后几行输出
func run(ctx context.Context, args ...string) error {
	cmd := exec.CommandContext(ctx, cli(), args...)
	cmd.Dir = binDir
	if runtime.GOOS != "windows" {
		cmd.Env = append(os.Environ(), "LD_LIBRARY_PATH="+binDir) // Linux 发布包的动态库和程序放在一起
	}
	lowPriority(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if len(msg) > 400 {
			msg = msg[len(msg)-400:]
		}
		return fmt.Errorf("%v：%s", err, msg)
	}
	return nil
}

// ctx 是这次请求的：后端放弃（超时、点了停止）就不再合成，把锁让给下一句
func synth(ctx context.Context, text, instruct, voice string) ([]byte, error) {
	if !ready() {
		return nil, errors.New("CosyVoice 还没装好（./local.sh cosy-setup）")
	}
	if voice == "" {
		voice = "story"
	}
	if _, ok := voices[voice]; !ok || !exists(prompt(voice)) {
		return nil, fmt.Errorf("没有这个声音：%s", voice)
	}
	f, err := os.CreateTemp("", "studybridge-cosy-*.wav")
	if err != nil {
		return nil, err
	}
	out := f.Name()
	_ = f.Close()
	defer os.Remove(out)

	instruct = strings.TrimSpace(instruct)
	// 从收到请求算起：两条合成链同时来时要排队等锁，等的时间也算进去，才能在后端 11 分钟放弃之前回话
	start := time.Now()
	deadline := start.Add(totalTimeout)
	mu.Lock()
	defer mu.Unlock()
	var lastErr error
	for i, seed := range cosySeeds {
		if ctx.Err() != nil {
			return nil, errors.New("后端已经不等这一句了")
		}
		left := time.Until(deadline)
		if left < 30*time.Second {
			break
		}
		if i > 0 {
			log.Printf("换种子 %s 再试（%d 字）：%v", seed, len([]rune(text)), lastErr)
		}
		samples, rate, err := synthOnce(ctx, text, instruct, voice, seed, out, min(tryTimeout(text), left))
		if err == nil {
			level(samples)
			return audio.MP3(samples, rate)
		}
		lastErr = err
	}
	if lastErr == nil {
		// 排队等锁就把时限用完了，一个种子都没试
		return nil, fmt.Errorf("排队等了 %v，没时间合成了", time.Since(start).Round(time.Second))
	}
	return nil, lastErr
}

// synthOnce 用一个种子合成一次，读出声音
func synthOnce(parent context.Context, text, instruct, voice, seed, out string, limit time.Duration) ([]float32, int, error) {
	_ = os.Remove(out) // 上一次失败可能留下半截
	args := []string{"--cpu", "-j", strconv.Itoa(threads), "-q", "-m", filepath.Join(cosyDir(), cosyModel),
		"--prompt-speech", prompt(voice), "--text", text, "--output", out, "--seed", seed,
		"--diffusion-steps", strconv.Itoa(steps)}
	if instruct != "" {
		// CosyVoice 3 的指令格式：系统提示 + 说明（结尾的 <|endofprompt|> 程序会自己加）
		args = append(args, "--mode", "instruct", "--instruction", "You are a helpful assistant. "+instruct)
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	if err := run(ctx, args...); err != nil {
		if parent.Err() != nil {
			return nil, 0, errors.New("后端已经不等这一句了")
		}
		if ctx.Err() != nil {
			return nil, 0, fmt.Errorf("种子 %s 超过 %v 没合成完", seed, limit.Round(time.Second))
		}
		return nil, 0, err
	}
	samples, rate, err := audio.ReadWav(out)
	if err != nil {
		return nil, 0, fmt.Errorf("读合成的声音失败：%w", err)
	}
	if len(samples) == 0 {
		return nil, 0, errors.New("没有合成出声音")
	}
	return samples, rate, nil
}

// level 响度拉到差不多一样（RMS 约 -20 dBFS，峰值不超过 -1 dBFS）：一课里每句听着一样响
func level(s []float32) {
	var sum, peak float64
	n := 0
	for _, v := range s {
		a := math.Abs(float64(v))
		peak = math.Max(peak, a)
		if a > 0.003 { // 不算静音段
			sum += a * a
			n++
		}
	}
	if n == 0 {
		return
	}
	g := 0.1 / math.Sqrt(sum/float64(n))
	if peak*g > 0.89 {
		g = 0.89 / peak
	}
	for i := range s {
		s[i] = float32(float64(s[i]) * g)
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func serve() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		var vs []string
		for v := range voices {
			if exists(prompt(v)) {
				vs = append(vs, v)
			}
		}
		sort.Strings(vs)
		writeJSON(w, 200, map[string]any{"ok": ready(), "voices": vs})
	})
	mux.HandleFunc("POST /cosy", func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Text, Instruct, Voice string }
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err == nil {
			err = json.Unmarshal(body, &req)
		}
		if err != nil {
			writeJSON(w, 400, map[string]string{"error": "请求不是 JSON"})
			return
		}
		text := audio.Clean(req.Text)
		if text == "" {
			writeJSON(w, 400, map[string]string{"error": "empty text"})
			return
		}
		t := time.Now()
		mp3, err := synth(r.Context(), text, req.Instruct, req.Voice)
		if err != nil {
			log.Printf("合成失败（%d 字）：%v", len([]rune(text)), err)
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		log.Printf("合成一句：%d 字，%.0f 秒", len([]rune(text)), time.Since(t).Seconds())
		w.Header().Set("Content-Type", "audio/mpeg")
		w.Header().Set("Content-Length", strconv.Itoa(len(mp3)))
		_, _ = w.Write(mp3)
	})
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	log.Printf("故事课声音合成（CosyVoice 3）：http://%s（模型 %s，%d 线程，扩散 %d 步）", addr, cosyDir(), threads, steps)
	if !ready() {
		log.Printf("还没装好：./local.sh cosy-setup")
	}
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
