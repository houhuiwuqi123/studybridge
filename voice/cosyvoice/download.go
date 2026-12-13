package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// llama.cpp 发布包（只拿里面的 GGML 库）
const (
	llamaTag     = "b11495"
	llamaRelease = "https://github.com/ggml-org/llama.cpp/releases/download/" + llamaTag + "/"
)

func llamaExt() string {
	if runtime.GOOS == "windows" {
		return ".zip"
	}
	return ".tar.gz"
}

func llamaAsset() string {
	if runtime.GOOS == "windows" {
		return "llama-" + llamaTag + "-bin-win-cpu-x64.zip"
	}
	return "llama-" + llamaTag + "-bin-ubuntu-x64.tar.gz"
}

// ggmlCheck 有这个文件就算 GGML 放好了
func ggmlCheck() string {
	if runtime.GOOS == "windows" {
		return "ggml.dll"
	}
	return "libggml-base.so"
}

var dlClient = &http.Client{Transport: &http.Transport{
	Proxy:                 http.ProxyFromEnvironment,
	DialContext:           (&net.Dialer{Timeout: 30 * time.Second}).DialContext,
	TLSHandshakeTimeout:   30 * time.Second,
	ResponseHeaderTimeout: 60 * time.Second,
}}

// download 装 CosyVoice（只补缺的）：发布包（程序 + 前端）、F16 模型；参考声音转成 prompt，转完删掉前端模型
func download(mirror string) error {
	plat := map[string]string{"windows": "windows-x64", "linux": "linux-x86_64"}[runtime.GOOS]
	if plat == "" || runtime.GOARCH != "amd64" {
		return fmt.Errorf("cosyvoice.cpp 没有 %s/%s 的发布包", runtime.GOOS, runtime.GOARCH)
	}
	if !exists(cli()) {
		ext := ".zip"
		if runtime.GOOS != "windows" {
			ext = ".tgz"
		}
		// 带前端（ONNX Runtime）、不带 ICU 的版本：和试听时用的一样
		pkg := binDir + ext
		log.Printf("下载 cosyvoice.cpp 发布包")
		if err := fetch(mirror+cosyRelease+plat+"-miniaudio-no_icu"+ext, pkg); err != nil {
			return err
		}
		if err := unpackFlat(pkg, binDir, nil); err != nil {
			return fmt.Errorf("解压 cosyvoice.cpp：%w", err)
		}
		_ = os.Remove(pkg)
	}
	// cosyvoice.cpp 的发布包不带 GGML（它的 README：从 llama.cpp 的发布包里拿 ggml*、连同各种 CPU 的 ggml-cpu-<isa> 模块，放在程序旁边）。
	// 用 v0.2.0 编译那天（2026-10-08）的 llama.cpp b11495
	if !exists(filepath.Join(binDir, ggmlCheck())) {
		pkg := filepath.Join(filepath.Dir(binDir), "llama-ggml"+llamaExt())
		log.Printf("下载 llama.cpp %s 里的 GGML 库", llamaTag)
		if err := fetch(mirror+llamaRelease+llamaAsset(), pkg); err != nil {
			return err
		}
		keep := func(name string) bool {
			n := strings.ToLower(name)
			return strings.HasPrefix(n, "ggml") && (strings.HasSuffix(n, ".dll")) || strings.HasPrefix(n, "libggml") || n == "libomp.dll" || strings.HasPrefix(n, "libomp.so")
		}
		if err := unpackFlat(pkg, binDir, keep); err != nil {
			return fmt.Errorf("解压 GGML：%w", err)
		}
		_ = os.Remove(pkg)
	}
	cd := cosyDir()
	if err := os.MkdirAll(cd, 0o755); err != nil {
		return err
	}
	if p := filepath.Join(cd, cosyModel); !exists(p) {
		log.Printf("下载 CosyVoice 3 模型（F16，约 1.7GB）")
		if err := fetch(mirror+cosyHF+cosyModel, p); err != nil {
			return err
		}
	}
	fe := filepath.Join(cd, "frontend")
	for voice, v := range voices {
		if exists(prompt(voice)) {
			continue
		}
		for _, f := range []string{"speech_tokenizer_v3.onnx", "campplus.onnx"} {
			if exists(filepath.Join(fe, f)) {
				continue
			}
			if err := os.MkdirAll(fe, 0o755); err != nil {
				return err
			}
			log.Printf("下载前端模型 %s（转参考声音用，转完删掉）", f)
			if err := fetch(mirror+cosyHF+"frontend-onnx/"+f, filepath.Join(fe, f)); err != nil {
				return err
			}
		}
		wav := filepath.Join(cd, voice+".wav")
		if !exists(wav) {
			if err := fetch(mirror+v.wav, wav); err != nil {
				return err
			}
		}
		log.Printf("把参考声音 %s 转成 prompt", voice)
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
		err := run(ctx, "--frontend-only", "--speech-tokenizer", filepath.Join(fe, "speech_tokenizer_v3.onnx"), "--campplus", filepath.Join(fe, "campplus.onnx"),
			"--prompt-audio", wav, "--prompt-text", v.text, "--prompt-speech-output", prompt(voice))
		cancel()
		if err != nil {
			return fmt.Errorf("转参考声音 %s：%w", voice, err)
		}
	}
	_ = os.RemoveAll(fe)
	log.Printf("CosyVoice 装好了：程序 %s，模型 %s", binDir, cd)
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
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	tmp := dest + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	n, err := io.Copy(f, res.Body)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && res.ContentLength > 0 && n != res.ContentLength {
		err = fmt.Errorf("只下载了 %d / %d 字节", n, res.ContentLength)
	}
	if err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("下载 %s：%w", filepath.Base(dest), err)
	}
	log.Printf("  %s：%d MB", filepath.Base(dest), n>>20)
	return os.Rename(tmp, dest)
}

// unpackFlat 把发布包（.zip 或 .tgz / .tar.gz）里的普通文件放进 dir（keep 不是 nil 时只要它说要的；不要包里的目录层次，跳过链接；
// 文件名只取最后一段，不会跳出 dir）。先解压到临时目录，全部成功了再一个个挪过去：解压到一半断了，不会留下半套文件
func unpackFlat(src, dir string, keep func(name string) bool) error {
	tmp := dir + ".x"
	_ = os.RemoveAll(tmp)
	defer os.RemoveAll(tmp)
	if err := os.MkdirAll(tmp, 0o755); err != nil {
		return err
	}
	put := func(name string, r io.Reader) error {
		base := path.Base(strings.ReplaceAll(name, "\\", "/"))
		if base == "." || base == "/" || base == ".." || strings.HasPrefix(base, ".") || (keep != nil && !keep(base)) {
			return nil
		}
		w, err := os.OpenFile(filepath.Join(tmp, base), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
		if err != nil {
			return err
		}
		_, err = io.Copy(w, r)
		if cerr := w.Close(); err == nil {
			err = cerr
		}
		return err
	}
	if strings.HasSuffix(src, ".zip") {
		zr, err := zip.OpenReader(src)
		if err != nil {
			return err
		}
		defer zr.Close()
		for _, f := range zr.File {
			if !f.Mode().IsRegular() {
				continue
			}
			r, err := f.Open()
			if err != nil {
				return err
			}
			err = put(f.Name, r)
			r.Close()
			if err != nil {
				return err
			}
		}
	} else {
		f, err := os.Open(src)
		if err != nil {
			return err
		}
		defer f.Close()
		gz, err := gzip.NewReader(f)
		if err != nil {
			return err
		}
		tr := tar.NewReader(gz)
		for {
			h, err := tr.Next()
			if err == io.EOF {
				break
			}
			if err != nil {
				return err
			}
			if h.Typeflag == tar.TypeReg {
				if err := put(h.Name, tr); err != nil {
					return err
				}
			}
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	ents, err := os.ReadDir(tmp)
	if err != nil {
		return err
	}
	for _, e := range ents {
		if err := os.Rename(filepath.Join(tmp, e.Name()), filepath.Join(dir, e.Name())); err != nil {
			return err
		}
	}
	return nil
}
