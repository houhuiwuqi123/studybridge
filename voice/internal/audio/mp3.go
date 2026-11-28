package audio

import (
	"bytes"
	"fmt"

	shine "github.com/braheezy/shine-mp3/pkg/mp3"
)

// Kbps 朗读编成 MP3 的码率。shine 是纯 Go 的定点编码器，没有 LAME 那样的心理声学模型，
// 码率压太低音质掉得快，所以比原来 LAME 用的 48kbps 高一些：64kbps 单声道，一秒约 8KB
const Kbps = 64

// MPEG-1（32/44.1/48kHz）、MPEG-2（16/22.05/24kHz）、MPEG-2.5（8/11.025/12kHz）第三层的码率表
var bitrates = map[int][]int{
	3: {0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320},
	2: {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160},
	0: {0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160},
}

// MP3 把单声道采样（-1~1）编成 MP3
func MP3(samples []float32, rate int) ([]byte, error) {
	if _, err := shine.CheckConfig(rate, Kbps); err != nil {
		return nil, fmt.Errorf("MP3 编码不支持 %dHz：%w", rate, err)
	}
	enc := shine.NewEncoder(rate, 1)
	setBitrate(enc, Kbps)
	pcm := make([]int16, len(samples))
	for i, v := range samples {
		pcm[i] = int16(max(-1, min(1, v)) * 32767)
	}
	var buf bytes.Buffer
	if err := enc.Write(&buf, pcm); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// setBitrate shine 的 NewEncoder 把码率写死成 128kbps；它的字段都是公开的，按 NewEncoder 里同样的算法改成别的码率
func setBitrate(enc *shine.Encoder, kbps int) {
	m := &enc.Mpeg
	for i, v := range bitrates[int(m.Version)] {
		if v == kbps {
			m.BitrateIndex = int64(i)
		}
	}
	m.Bitrate = int64(kbps)
	slots := float64(m.GranulesPerFrame) * 576 / float64(enc.Wave.SampleRate) * (float64(kbps) * 1000 / float64(m.BitsPerSlot))
	m.WholeSlotsPerFrame = int64(slots)
	m.FracSlotsPerFrame = slots - float64(m.WholeSlotsPerFrame)
	m.SlotLag = -m.FracSlotsPerFrame
	if m.FracSlotsPerFrame == 0 {
		m.Padding = 0
	}
}
