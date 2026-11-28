// Study Bridges 本地语音服务（只听 127.0.0.1，由 Go 后端调用；不连任何外部服务）
//
//	Kokoro 中英文模型：普通朗读（晓晓、晓伊、云希、云夏、云健、云扬、晓北、晓妮 + 英文声音）
//	ZipVoice：真人声音克隆（一段录音 + 它的原文 → 用这个声音读任何内容），第一次用到时才加载
//
// 推理用 sherpa-onnx 的官方 Go 绑定（cgo + 它自带的动态库），MP3 用纯 Go 的 shine 编码。
//
// 接口：
//
//	GET  /health                                  {"ok", "kokoro", "zipvoice", "speakers"}
//	POST /tts   {"text","speaker","speed"}          → audio/mpeg
//	POST /clone {"text","ref_wav","ref_text","speed"} → audio/mpeg（ref_wav 是服务器上的文件路径）
//
// 用法：voice-server [serve]            启动服务
//
//	voice-server download [-mirror 前缀] 下载模型到 models（只下缺的）
//
// 环境变量：VOICE_PORT（默认 8006）、VOICE_THREADS（默认 2）、VOICE_MODELS（默认 程序旁边或当前目录的 models）
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
	"time"

	sherpa "github.com/k2-fsa/sherpa-onnx-go/sherpa_onnx"

	"studybridge/voice/internal/audio"
	"studybridge/voice/internal/lexicon"
)

// convertedLexicon 转成老格式的英文词典（放在 models 里）
const convertedLexicon = "lexicon-en-us.v1.txt"

// Speakers Kokoro v1.0 的声音编号（来自 sherpa-onnx 文档），下标就是 sid
var Speakers = []string{
	"af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river", "af_sarah", "af_sky",
	"am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
	"bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george", "bm_lewis",
	"ef_dora", "em_alex", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi", "if_sara", "im_nicola",
	"jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo", "pf_dora", "pm_alex", "pm_santa",
	"zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia", "zm_yunyang", "em_santa",
}

const defaultSpeaker = "zf_xiaoxiao"

var (
	models  string
	threads = envInt("VOICE_THREADS", 2)
	port    = envInt("VOICE_PORT", 8006)

	mu       sync.Mutex // 同一时间只合成一段：CPU 就这么多，排队比抢着算快
	kokoro   *sherpa.OfflineTts
	zipvoice *sherpa.OfflineTts
)

func main() {
	log.SetFlags(log.LstdFlags)
	models = modelsDir()
	cmd := "serve"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	switch cmd {
	case "serve":
		serve()
	case "download":
		fs := flag.NewFlagSet("download", flag.ExitOnError)
		mirror := fs.String("mirror", os.Getenv("VOICE_MIRROR"), "下载地址前缀，服务器访问 GitHub 慢时用，如 https://镜像/")
		dir := fs.String("dir", models, "模型目录")
		_ = fs.Parse(os.Args[2:])
		if err := download(*dir, *mirror); err != nil {
			log.Fatalf("下载模型失败：%v", err)
		}
	default:
		fmt.Fprintln(os.Stderr, "用法：voice-server [serve] | voice-server download [-mirror 前缀]")
		os.Exit(2)
	}
}

func envInt(k string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(k)); err == nil && v > 0 {
		return v
	}
	return def
}

// modelsDir VOICE_MODELS；没设就找程序所在目录上一级（voice/bin/ → voice/models）、程序旁边、当前目录
func modelsDir() string {
	if d := os.Getenv("VOICE_MODELS"); d != "" {
		return d
	}
	var cands []string
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		cands = append(cands, filepath.Join(dir, "..", "models"), filepath.Join(dir, "models"))
	}
	cands = append(cands, "models")
	for _, d := range cands {
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			abs, _ := filepath.Abs(d)
			return abs
		}
	}
	abs, _ := filepath.Abs(cands[0])
	return abs
}

func kokoroDir() string { return filepath.Join(models, "kokoro-multi-lang-v1_0") }
func zipvoiceDir() string {
	return filepath.Join(models, "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia")
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

func kokoroReady() bool   { return exists(filepath.Join(kokoroDir(), "model.onnx")) }
func zipvoiceReady() bool { return exists(filepath.Join(zipvoiceDir(), "encoder.int8.onnx")) }

// loadKokoro 调用方持有 mu
func loadKokoro() (*sherpa.OfflineTts, error) {
	if kokoro != nil {
		return kokoro, nil
	}
	if !kokoroReady() {
		return nil, errors.New("朗读模型还没下载（voice-server download）")
	}
	d := kokoroDir()
	cfg := sherpa.OfflineTtsConfig{MaxNumSentences: 1, SilenceScale: 0.2}
	cfg.Model.Kokoro = sherpa.OfflineTtsKokoroModelConfig{
		Model:       filepath.Join(d, "model.onnx"),
		Voices:      filepath.Join(d, "voices.bin"),
		Tokens:      filepath.Join(d, "tokens.txt"),
		DataDir:     filepath.Join(d, "espeak-ng-data"),
		Lexicon:     filepath.Join(d, "lexicon-us-en.txt") + "," + filepath.Join(d, "lexicon-zh.txt"),
		LengthScale: 1,
	}
	cfg.Model.NumThreads = threads
	cfg.Model.Provider = "cpu"
	cfg.RuleFsts = filepath.Join(d, "date-zh.fst") + "," + filepath.Join(d, "phone-zh.fst") + "," + filepath.Join(d, "number-zh.fst")
	t := time.Now()
	tts := sherpa.NewOfflineTts(&cfg)
	if tts == nil {
		return nil, errors.New("朗读模型加载失败（看服务日志）")
	}
	log.Printf("朗读模型（Kokoro）加载好了：%.1f 秒，%d 个声音", time.Since(t).Seconds(), tts.NumSpeakers())
	kokoro = tts
	return kokoro, nil
}

// loadZipvoice 调用方持有 mu
func loadZipvoice() (*sherpa.OfflineTts, error) {
	if zipvoice != nil {
		return zipvoice, nil
	}
	if !zipvoiceReady() {
		return nil, errors.New("克隆模型还没下载（voice-server download）")
	}
	d := zipvoiceDir()
	en, err := zipvoiceLexicon()
	if err != nil {
		return nil, fmt.Errorf("准备英文词典失败：%w", err)
	}
	cfg := sherpa.OfflineTtsConfig{MaxNumSentences: 1, SilenceScale: 0.2}
	cfg.Model.Zipvoice = sherpa.OfflineTtsZipvoiceModelConfig{
		Tokens:  filepath.Join(d, "tokens.txt"),
		Encoder: filepath.Join(d, "encoder.int8.onnx"),
		Decoder: filepath.Join(d, "decoder.int8.onnx"),
		Lexicon: filepath.Join(d, "lexicon.txt") + "," + en,
		Vocoder: filepath.Join(models, "vocos_24khz.onnx"),
		DataDir: filepath.Join(d, "espeak-ng-data"),
		// 和 sherpa-onnx Python 版的默认值一样
		FeatScale: 0.1, TShift: 0.5, TargetRms: 0.1, GuidanceScale: 1.0,
	}
	cfg.Model.NumThreads = threads
	cfg.Model.Provider = "cpu"
	t := time.Now()
	tts := sherpa.NewOfflineTts(&cfg)
	if tts == nil {
		return nil, errors.New("克隆模型加载失败（看服务日志）")
	}
	log.Printf("克隆模型（ZipVoice）加载好了：%.1f 秒", time.Since(t).Seconds())
	zipvoice = tts
	return zipvoice, nil
}

// zipvoiceLexicon ZipVoice 读英文用的词典：下载的 lexicon-en-us.txt 是新格式，转成 Go 绑定能读的老格式（见 internal/lexicon）。
// 下载时就转好放在 models 里；没有（老的安装）就现在转：models 写不进去（服务用户没权限）就放到临时目录
func zipvoiceLexicon() (string, error) {
	src := filepath.Join(models, "lexicon-en-us.txt")
	dst := filepath.Join(models, convertedLexicon)
	if fresh(dst, src) {
		return dst, nil
	}
	tmp := filepath.Join(os.TempDir(), "studybridge-voice-"+convertedLexicon)
	if fresh(tmp, src) {
		return tmp, nil
	}
	tokens := filepath.Join(zipvoiceDir(), "tokens.txt")
	for _, p := range []string{dst, tmp} {
		kept, skipped, err := lexicon.ConvertFile(src, tokens, p)
		if err == nil {
			log.Printf("英文词典转成老格式：留下 %d 条，跳过 %d 条（词组、注释、模型不认识的音素）→ %s", kept, skipped, p)
			return p, nil
		}
		log.Printf("英文词典写不进 %s：%v", p, err)
	}
	return "", errors.New("英文词典转换失败")
}

// fresh dst 存在并且不比 src 旧
func fresh(dst, src string) bool {
	d, err := os.Stat(dst)
	if err != nil || d.Size() == 0 {
		return false
	}
	s, err := os.Stat(src)
	return err == nil && !d.ModTime().Before(s.ModTime())
}

func speak(text, speaker string, speed float64) ([]byte, error) {
	sid := slices.Index(Speakers, speaker)
	if sid < 0 {
		sid = slices.Index(Speakers, defaultSpeaker)
	}
	mu.Lock()
	tts, err := loadKokoro()
	var a *sherpa.GeneratedAudio
	if err == nil {
		a = tts.GenerateWithConfig(text, &sherpa.GenerationConfig{Sid: sid, Speed: audio.Speed(speed), SilenceScale: 0.2}, nil)
	}
	mu.Unlock()
	if err != nil {
		return nil, err
	}
	return encode(a)
}

func clone(text, refWav, refText string, speed float64) ([]byte, error) {
	if refWav == "" || refText == "" {
		return nil, errors.New("缺少参考录音或它的原文")
	}
	ref, rate, err := audio.ReadWav(refWav)
	if err != nil {
		return nil, fmt.Errorf("读参考录音失败：%w", err)
	}
	mu.Lock()
	tts, err := loadZipvoice()
	var a *sherpa.GeneratedAudio
	if err == nil {
		a = tts.GenerateWithConfig(text, &sherpa.GenerationConfig{
			Speed:               audio.Speed(speed),
			NumSteps:            4,
			ReferenceAudio:      ref,
			ReferenceSampleRate: rate,
			ReferenceText:       refText,
			Extra:               json.RawMessage(`{"min_char_in_sentence":"30"}`),
		}, nil)
	}
	mu.Unlock()
	if err != nil {
		return nil, err
	}
	return encode(a)
}

func encode(a *sherpa.GeneratedAudio) ([]byte, error) {
	if a == nil || len(a.Samples) == 0 {
		return nil, errors.New("没有合成出声音")
	}
	return audio.MP3(a.Samples, a.SampleRate)
}

type ttsReq struct {
	Text    string  `json:"text"`
	Speaker string  `json:"speaker"`
	Speed   float64 `json:"speed"`
	RefWav  string  `json:"ref_wav"`
	RefText string  `json:"ref_text"`
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true, "kokoro": kokoroReady(), "zipvoice": zipvoiceReady(), "speakers": Speakers})
	})
	synth := func(w http.ResponseWriter, r *http.Request) {
		var req ttsReq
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
		var mp3 []byte
		if r.URL.Path == "/clone" {
			mp3, err = clone(text, req.RefWav, req.RefText, req.Speed)
		} else {
			mp3, err = speak(text, req.Speaker, req.Speed)
		}
		if err != nil { // 出错把原因告诉后端，后端退回浏览器语音
			log.Printf("%s 失败（%d 字）：%v", r.URL.Path, len([]rune(text)), err)
			writeJSON(w, 500, map[string]string{"error": err.Error()})
			return
		}
		if took := time.Since(t); took > 20*time.Second {
			log.Printf("%s 用了 %.0f 秒（%d 字）", r.URL.Path, took.Seconds(), len([]rune(text)))
		}
		w.Header().Set("Content-Type", "audio/mpeg")
		w.Header().Set("Content-Length", strconv.Itoa(len(mp3)))
		_, _ = w.Write(mp3)
	}
	mux.HandleFunc("POST /tts", synth)
	mux.HandleFunc("POST /clone", synth)
	return mux
}

func serve() {
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	log.Printf("本地语音服务：http://%s（模型 %s，%d 线程）", addr, models, threads)
	// 朗读模型启动时就在后台加载好，第一句不用多等（克隆模型大、用得少，第一次用到时再加载）
	if kokoroReady() {
		go func() {
			mu.Lock()
			defer mu.Unlock()
			if _, err := loadKokoro(); err != nil {
				log.Print(err)
			}
		}()
	} else {
		log.Printf("还没有模型：先运行 voice-server download（约 600MB）")
	}
	srv := &http.Server{Addr: addr, Handler: handler(), ReadHeaderTimeout: 10 * time.Second}
	log.Fatal(srv.ListenAndServe())
}
