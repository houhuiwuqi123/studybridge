// Package audio 语音服务用到的纯 Go 小工具：读 WAV、编 MP3、清理文字（不依赖 sherpa-onnx，单独能测）
package audio

import (
	"encoding/binary"
	"errors"
	"math"
	"os"
)

// ReadWav 读一个 WAV 文件，返回第一个声道的采样（-1~1）和采样率；支持 8/16/24/32 位整数和 32 位浮点
func ReadWav(path string) ([]float32, int, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, 0, err
	}
	return ParseWav(b)
}

// ParseWav 解析 WAV 内容（按块找 fmt 和 data，不假设文件头固定 44 字节）
func ParseWav(b []byte) ([]float32, int, error) {
	if len(b) < 12 || string(b[0:4]) != "RIFF" || string(b[8:12]) != "WAVE" {
		return nil, 0, errors.New("不是 WAV 文件")
	}
	var format, channels, bits int
	var rate int
	var data []byte
	for p := 12; p+8 <= len(b); {
		id := string(b[p : p+4])
		size := int(binary.LittleEndian.Uint32(b[p+4 : p+8]))
		body := b[p+8:]
		if size > len(body) {
			size = len(body) // 有的录音软件写的长度不对：有多少读多少
		}
		body = body[:size]
		switch id {
		case "fmt ":
			if size < 16 {
				return nil, 0, errors.New("WAV 格式信息不完整")
			}
			format = int(binary.LittleEndian.Uint16(body[0:2]))
			channels = int(binary.LittleEndian.Uint16(body[2:4]))
			rate = int(binary.LittleEndian.Uint32(body[4:8]))
			bits = int(binary.LittleEndian.Uint16(body[14:16]))
			if format == 0xFFFE && size >= 26 { // WAVE_FORMAT_EXTENSIBLE：真正的格式在子格式里
				format = int(binary.LittleEndian.Uint16(body[24:26]))
			}
		case "data":
			data = body
		}
		p += 8 + size + size%2
	}
	if channels < 1 || rate < 8000 || data == nil {
		return nil, 0, errors.New("WAV 里没有声音数据")
	}
	width := bits / 8
	if width < 1 || (format != 1 && format != 3) || (format == 3 && bits != 32) {
		return nil, 0, errors.New("不支持的 WAV 编码（要 PCM 或 32 位浮点）")
	}
	frame := width * channels
	n := len(data) / frame
	out := make([]float32, n)
	for i := range n {
		s := data[i*frame : i*frame+width] // 只取第一个声道
		switch {
		case format == 3:
			out[i] = math.Float32frombits(binary.LittleEndian.Uint32(s))
		case width == 1:
			out[i] = (float32(s[0]) - 128) / 128
		case width == 2:
			out[i] = float32(int16(binary.LittleEndian.Uint16(s))) / 32768
		case width == 3:
			v := int32(s[0]) | int32(s[1])<<8 | int32(int8(s[2]))<<16
			out[i] = float32(v) / 8388608
		case width == 4:
			out[i] = float32(int32(binary.LittleEndian.Uint32(s))) / 2147483648
		}
	}
	return out, rate, nil
}
