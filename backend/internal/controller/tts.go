package controller

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/net/ghttp"

	"studybridge/internal/library/resp"
	"studybridge/internal/service/account"
	"studybridge/internal/service/tts"
)

// 语音合成：前端的朗读（讲一讲、学习助手、故事、英语……）优先用服务器合成的声音，失败或没开就用浏览器自带的

// TtsConfig GET tts/config：现在用哪个引擎（local / azure / openai / browser）和可选的声音；
// configured 是配置上选的引擎，down 是它暂停的原因（Key 不对、没余额……，这时 engine 是 browser）；
// clone 表示能不能用家人的声音（本地语音服务开着、克隆模型也下载好了）
func TtsConfig(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	conf := tts.Configured(ctx)
	engine := tts.Engine(ctx)
	clone := engine == "local" && tts.Local(ctx).Zipvoice
	return g.Map{"engine": engine, "configured": conf, "down": tts.Down(conf), "clone": clone, "voices": tts.Voices}, nil
}

// voiceRow 家人的声音
type voiceRow struct {
	Id         int64  `json:"id"`
	FamilyId   int64  `json:"-"`
	Name       string `json:"name"`
	RefText    string `json:"ref_text"`
	Path       string `json:"-"`
	DurationMs int    `json:"duration_ms"`
	CreatedOn  int64  `json:"created_on"`
}

// myFamily 当前账号的家庭
func myFamily(r *ghttp.Request) (int64, error) {
	s := account.Current(r)
	if s == nil {
		return 0, resp.Fail("请先登录")
	}
	return account.FamilyKey(r.Context(), s)
}

// TtsSpeak POST tts：items 是一段段要读的话（前端按句切好，每段最多 400 字，一次最多 24 段），
// 返回每段的声音地址（合成失败的那段是空字符串，前端那段用浏览器语音读）。
// 家人的声音（voice = clone:<id>）只能用自己家录的。
// warm=true：只排进后台提前合成，马上返回（讲一讲打开时把整节课交过来）
func TtsSpeak(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	engine := tts.Engine(ctx)
	var items []tts.Req
	if err := r.Get("items").Scan(&items); err != nil {
		return nil, resp.Fail("参数不对")
	}
	limit := 24
	if r.Get("warm").Bool() {
		limit = 120
	}
	if len(items) > limit {
		items = items[:limit]
	}
	urls := make([]string, len(items))
	if engine == "browser" {
		return g.Map{"engine": engine, "urls": urls}, nil
	}
	// 家人的声音：查出录音和原文（不是自己家的就当作没有，这一段用浏览器语音）
	clones := map[string]*voiceRow{}
	for _, it := range items {
		if !tts.IsClone(it.Voice) {
			continue
		}
		if _, ok := clones[it.Voice]; ok {
			continue
		}
		clones[it.Voice] = nil
		fam, err := myFamily(r)
		if err != nil {
			continue
		}
		id, _ := strconv.ParseInt(strings.TrimPrefix(it.Voice, "clone:"), 10, 64)
		var v *voiceRow
		if err := g.Model("tts_voice").Ctx(ctx).Where("id", id).Where("family_id", fam).Scan(&v); err == nil && v != nil {
			clones[it.Voice] = v
		}
	}
	ok := make([]bool, len(items))
	for i := range items {
		ok[i] = true
		if tts.IsClone(items[i].Voice) {
			v := clones[items[i].Voice]
			if v == nil {
				ok[i] = false
				continue
			}
			abs, _ := filepath.Abs(filepath.Join(storageDir(), filepath.FromSlash(v.Path)))
			items[i].RefWav, items[i].RefText = abs, v.RefText
		}
	}
	if r.Get("warm").Bool() {
		var list []tts.Req
		for i, it := range items {
			if ok[i] {
				list = append(list, it)
			}
		}
		return g.Map{"engine": engine, "queued": tts.Warm(list)}, nil
	}
	var wg sync.WaitGroup
	for i := range items {
		if !ok[i] {
			continue
		}
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			urls[i], _ = tts.URL(ctx, items[i])
		}(i)
	}
	wg.Wait()
	return g.Map{"engine": engine, "urls": urls}, nil
}

// TtsVoiceList GET tts/voice/list：自己家录的声音
func TtsVoiceList(r *ghttp.Request) (any, error) {
	fam, err := myFamily(r)
	if err != nil {
		return nil, err
	}
	list := []voiceRow{}
	err = g.Model("tts_voice").Ctx(r.Context()).Where("family_id", fam).OrderAsc("id").Scan(&list)
	return list, err
}

// wavInfo 检查是不是 PCM WAV，返回时长（毫秒）
func wavInfo(b []byte) (int, error) {
	if len(b) < 44 || string(b[0:4]) != "RIFF" || string(b[8:12]) != "WAVE" {
		return 0, fmt.Errorf("录音格式不对（要 WAV）")
	}
	rate := int(binary.LittleEndian.Uint32(b[24:28]))
	bytesPerSec := int(binary.LittleEndian.Uint32(b[28:32]))
	if rate < 8000 || bytesPerSec <= 0 {
		return 0, fmt.Errorf("录音格式不对")
	}
	return (len(b) - 44) * 1000 / bytesPerSec, nil
}

// TtsVoiceUpload POST tts/voice/upload（multipart：name、text、file）：家长录一段话，留下家人的声音
//
//	录音 3~30 秒、WAV（前端转好 24kHz 单声道），text 必须是录音里读的原文（克隆效果靠它）
func TtsVoiceUpload(r *ghttp.Request) (any, error) {
	ctx := r.Context()
	if err := parentOnly(r, "请爸爸妈妈来录声音"); err != nil {
		return nil, err
	}
	fam, err := myFamily(r)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(r.Get("name").String())
	text := strings.TrimSpace(r.Get("text").String())
	if name == "" || utf8.RuneCountInString(name) > 20 {
		return nil, resp.Fail("给这个声音起个名字（20 个字以内），比如“妈妈”")
	}
	if utf8.RuneCountInString(text) < 4 || utf8.RuneCountInString(text) > 200 {
		return nil, resp.Fail("录音读的那段话不对")
	}
	if n, _ := g.Model("tts_voice").Ctx(ctx).Where("family_id", fam).Count(); n >= 8 {
		return nil, resp.Fail("最多存 8 个家人的声音，先删掉不用的")
	}
	up := r.GetUploadFile("file")
	if up == nil {
		return nil, resp.Fail("没有收到录音")
	}
	if up.Size > 3<<20 {
		return nil, resp.Fail("录音太长了（最多 30 秒）")
	}
	f, err := up.Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data := make([]byte, up.Size)
	if _, err := f.Read(data); err != nil {
		return nil, err
	}
	ms, err := wavInfo(data)
	if err != nil {
		return nil, resp.Fail(err.Error())
	}
	if ms < 3000 || ms > 31000 {
		return nil, resp.Fail("录音要 3~30 秒")
	}
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	rel := fmt.Sprintf("voices/%d/%s.wav", fam, hex.EncodeToString(b))
	abs := filepath.Join(storageDir(), filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return nil, err
	}
	if err := os.WriteFile(abs, data, 0o644); err != nil {
		return nil, err
	}
	id, err := g.Model("tts_voice").Ctx(ctx).Data(g.Map{"family_id": fam, "name": name, "ref_text": text, "path": rel, "duration_ms": ms, "created_by": account.Current(r).User.Id, "created_on": time.Now().Unix()}).InsertAndGetId()
	if err != nil {
		_ = os.Remove(abs)
		return nil, err
	}
	return g.Map{"id": id, "name": name, "ref_text": text, "duration_ms": ms}, nil
}

// TtsVoiceRemove POST tts/voice/remove {id}：删掉自己家的一个声音（录音文件一起删）
func TtsVoiceRemove(r *ghttp.Request) (any, error) {
	if err := parentOnly(r, "请爸爸妈妈来删除"); err != nil {
		return nil, err
	}
	fam, err := myFamily(r)
	if err != nil {
		return nil, err
	}
	var v *voiceRow
	if err := g.Model("tts_voice").Ctx(r.Context()).Where("id", r.Get("id").Int64()).Where("family_id", fam).Scan(&v); err != nil {
		return nil, err
	}
	if v == nil {
		return nil, resp.Fail("这个声音不存在")
	}
	if _, err := g.Model("tts_voice").Ctx(r.Context()).Where("id", v.Id).Delete(); err != nil {
		return nil, err
	}
	_ = os.Remove(filepath.Join(storageDir(), filepath.FromSlash(v.Path)))
	return nil, nil
}
