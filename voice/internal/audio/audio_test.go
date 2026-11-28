package audio

import (
	"encoding/binary"
	"math"
	"testing"
)

func wav(format, channels, rate, bits int, data []byte) []byte {
	b := []byte("RIFF\x00\x00\x00\x00WAVE")
	b = append(b, "LIST"...) // 前面先放一个无关的块：不能假设 fmt 就在第 12 字节
	b = binary.LittleEndian.AppendUint32(b, 3)
	b = append(b, 'a', 'b', 'c', 0) // 奇数长度要补一个字节
	b = append(b, "fmt "...)
	b = binary.LittleEndian.AppendUint32(b, 16)
	b = binary.LittleEndian.AppendUint16(b, uint16(format))
	b = binary.LittleEndian.AppendUint16(b, uint16(channels))
	b = binary.LittleEndian.AppendUint32(b, uint32(rate))
	b = binary.LittleEndian.AppendUint32(b, uint32(rate*channels*bits/8))
	b = binary.LittleEndian.AppendUint16(b, uint16(channels*bits/8))
	b = binary.LittleEndian.AppendUint16(b, uint16(bits))
	b = append(b, "data"...)
	b = binary.LittleEndian.AppendUint32(b, uint32(len(data)))
	return append(b, data...)
}

func TestParseWav(t *testing.T) {
	// 16 位双声道：只取左声道
	var d []byte
	for _, v := range []int16{16384, -1, -16384, -1, 32767, -1} {
		d = binary.LittleEndian.AppendUint16(d, uint16(v))
	}
	s, rate, err := ParseWav(wav(1, 2, 24000, 16, d))
	if err != nil || rate != 24000 || len(s) != 3 || s[0] != 0.5 || s[1] != -0.5 {
		t.Fatalf("16 位双声道：%v %d %v", s, rate, err)
	}
	// 32 位浮点单声道
	d = binary.LittleEndian.AppendUint32(nil, math.Float32bits(0.25))
	s, _, err = ParseWav(wav(3, 1, 16000, 32, d))
	if err != nil || len(s) != 1 || s[0] != 0.25 {
		t.Fatalf("浮点：%v %v", s, err)
	}
	if _, _, err := ParseWav([]byte("not a wav file at all")); err == nil {
		t.Fatal("不是 WAV 应该报错")
	}
	if _, _, err := ParseWav(wav(2, 1, 16000, 4, []byte{1, 2})); err == nil {
		t.Fatal("ADPCM 应该报不支持")
	}
}

func TestMP3(t *testing.T) {
	// 1 秒 440Hz 正弦波，24kHz（Kokoro / ZipVoice 的采样率）
	s := make([]float32, 24000)
	for i := range s {
		s[i] = float32(0.3 * math.Sin(2*math.Pi*440*float64(i)/24000))
	}
	b, err := MP3(s, 24000)
	if err != nil {
		t.Fatal(err)
	}
	if len(b) < 4 || b[0] != 0xFF || b[1]&0xE0 != 0xE0 {
		t.Fatalf("不是 MP3 帧头：% x", b[:min(4, len(b))])
	}
	// 帧头里的码率序号：MPEG-2 第三层 64kbps 是 8
	if idx := b[2] >> 4; idx != 8 {
		t.Fatalf("码率序号 %d，想要 8（64kbps）", idx)
	}
	// 1 秒 64kbps ≈ 8KB
	if len(b) < 7000 || len(b) > 9500 {
		t.Fatalf("1 秒编出 %d 字节，码率不对", len(b))
	}
	if _, err := MP3(s, 23456); err == nil {
		t.Fatal("不支持的采样率应该报错")
	}
}

func TestClean(t *testing.T) {
	if got := Clean("  《小蝌蚪找妈妈》“妈妈！”  "); got != "小蝌蚪找妈妈妈妈！" {
		t.Fatalf("Clean = %q", got)
	}
	long := make([]rune, 500)
	for i := range long {
		long[i] = '字'
	}
	if n := len([]rune(Clean(string(long)))); n != MaxRunes {
		t.Fatalf("截断后 %d 个字", n)
	}
	if Speed(0) != 1 || Speed(5) != 2 || Speed(0.1) != 0.5 || Speed(1.2) != 1.2 {
		t.Fatal("Speed 范围不对")
	}
}
