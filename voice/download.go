package main

import (
	"archive/tar"
	"compress/bzip2"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"studybridge/voice/internal/lexicon"
)

// 来源：k2-fsa/sherpa-onnx 的 GitHub Releases（tts-models、vocoder-models）
const releaseBase = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"

var modelItems = []struct {
	check string // 有这个文件就算已经下好了
	url   string
	tar   bool // .tar.bz2 压缩包，下完解压
}{
	// 普通朗读：中英文，晓晓、晓伊、云希、云夏、云健、云扬、晓北、晓妮 + 英文声音
	{"kokoro-multi-lang-v1_0/model.onnx", releaseBase + "tts-models/kokoro-multi-lang-v1_0.tar.bz2", true},
	// 真人声音克隆：录一段话 + 原文，就能用这个声音读任何内容
	{"sherpa-onnx-zipvoice-distill-int8-zh-en-emilia/encoder.int8.onnx", releaseBase + "tts-models/sherpa-onnx-zipvoice-distill-int8-zh-en-emilia.tar.bz2", true},
	// ZipVoice 用的声码器
	{"vocos_24khz.onnx", releaseBase + "vocoder-models/vocos_24khz.onnx", false},
	// ZipVoice 读英文用的词典
	{"lexicon-en-us.txt", releaseBase + "tts-models/lexicon-en-us.txt", false},
}

var dlClient = &http.Client{Transport: &http.Transport{
	Proxy:                 http.ProxyFromEnvironment,
	DialContext:           (&net.Dialer{Timeout: 30 * time.Second}).DialContext,
	TLSHandshakeTimeout:   30 * time.Second,
	ResponseHeaderTimeout: 60 * time.Second,
}}

// download 把模型下载到 dir（已经有的跳过）
func download(dir, mirror string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, it := range modelItems {
		if exists(filepath.Join(dir, filepath.FromSlash(it.check))) {
			log.Printf("已有：%s", it.check)
			continue
		}
		url := mirror + it.url
		dest := filepath.Join(dir, path.Base(it.url))
		log.Printf("下载：%s", url)
		if err := fetch(url, dest); err != nil {
			return err
		}
		if it.tar {
			log.Printf("  解压 %s…", filepath.Base(dest))
			if err := extract(dest, dir); err != nil {
				return fmt.Errorf("解压 %s：%w", filepath.Base(dest), err)
			}
			_ = os.Remove(dest)
		}
	}
	// 英文词典转成 Go 绑定能读的老格式（见 internal/lexicon）
	src, dst := filepath.Join(dir, "lexicon-en-us.txt"), filepath.Join(dir, convertedLexicon)
	if !fresh(dst, src) {
		kept, skipped, err := lexicon.ConvertFile(src, filepath.Join(dir, "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia", "tokens.txt"), dst)
		if err != nil {
			return fmt.Errorf("转换英文词典：%w", err)
		}
		log.Printf("英文词典转成老格式：留下 %d 条，跳过 %d 条", kept, skipped)
	}
	log.Printf("模型都准备好了：%s", dir)
	return nil
}

// fetch 下载到 dest.part，完整了再改名（中途断了下次重来，不会留下半个文件被当成好的）
func fetch(url, dest string) error {
	res, err := dlClient.Get(url)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s：HTTP %d", url, res.StatusCode)
	}
	tmp := dest + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	pw := &progress{name: filepath.Base(dest), total: res.ContentLength, last: -1}
	_, err = io.Copy(f, io.TeeReader(res.Body, pw))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && res.ContentLength > 0 && pw.got != res.ContentLength {
		err = fmt.Errorf("只下载了 %d / %d 字节", pw.got, res.ContentLength)
	}
	if err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("下载 %s：%w", filepath.Base(dest), err)
	}
	return os.Rename(tmp, dest)
}

type progress struct {
	name       string
	total, got int64
	last       int64
}

func (p *progress) Write(b []byte) (int, error) {
	p.got += int64(len(b))
	step := p.got >> 20 / 50 // 没有总长度时每 50MB 报一次
	if p.total > 0 {
		step = p.got * 10 / p.total // 有总长度时每 10% 报一次
	}
	if step != p.last {
		p.last = step
		if p.total > 0 {
			log.Printf("  %s %d MB / %d MB", p.name, p.got>>20, p.total>>20)
		} else {
			log.Printf("  %s %d MB", p.name, p.got>>20)
		}
	}
	return len(b), nil
}

// extract 先解压到临时目录，全部成功了再把里面的目录挪进 dir：解压到一半断了，下次不会把半个模型当成好的
func extract(src, dir string) error {
	tmp := src + ".x"
	_ = os.RemoveAll(tmp)
	defer os.RemoveAll(tmp)
	if err := untarBz2(src, tmp); err != nil {
		return err
	}
	ents, err := os.ReadDir(tmp)
	if err != nil {
		return err
	}
	for _, e := range ents {
		target := filepath.Join(dir, e.Name())
		_ = os.RemoveAll(target)
		if err := os.Rename(filepath.Join(tmp, e.Name()), target); err != nil {
			return err
		}
	}
	return nil
}

// untarBz2 解压到 dir：只放普通文件和目录，跳过链接；路径必须在 dir 里面
func untarBz2(src, dir string) error {
	f, err := os.Open(src)
	if err != nil {
		return err
	}
	defer f.Close()
	root, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	tr := tar.NewReader(bzip2.NewReader(f))
	for {
		h, err := tr.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		name := filepath.Clean(filepath.FromSlash(h.Name))
		if strings.HasPrefix(h.Name, "/") || name == "." || !filepath.IsLocal(name) {
			continue
		}
		out := filepath.Join(root, name)
		switch h.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(out, 0o755); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
				return err
			}
			w, err := os.OpenFile(out, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
			if err != nil {
				return err
			}
			_, err = io.Copy(w, tr)
			if cerr := w.Close(); err == nil {
				err = cerr
			}
			if err != nil {
				return err
			}
		}
	}
}
