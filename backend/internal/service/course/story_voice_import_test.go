package course

import (
	"bytes"
	"context"
	"encoding/base64"
	"os"
	"testing"

	"github.com/gogf/gf/v2/frame/g"
	"github.com/gogf/gf/v2/os/gcfg"

	"studybridge/internal/service/tts"
)

// 导入声音：新的存下、一模一样的跳过、内容不同的覆盖（本地重新合成过，生产要换成新的）
func TestImportVoicesReplacesChanged(t *testing.T) {
	ad, ok := g.Cfg().GetAdapter().(*gcfg.AdapterFile)
	if !ok {
		t.Skip("config adapter is not file adapter")
	}
	if err := ad.Set("app.storagePath", t.TempDir()); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	key := tts.LessonVoiceKey("小兔子来了。", "")
	oldMP3 := append([]byte("ID3"), bytes.Repeat([]byte{1}, 20)...)
	newMP3 := append([]byte("ID3"), bytes.Repeat([]byte{2}, 30)...)
	enc := base64.StdEncoding.EncodeToString

	steps := []struct {
		name string
		data []byte
		want int
	}{
		{"新的存下", oldMP3, 1},
		{"一模一样跳过", oldMP3, 0},
		{"内容不同覆盖", newMP3, 1},
	}
	for _, s := range steps {
		n, err := importVoices(ctx, map[string]string{key: enc(s.data), "bad-key": enc(newMP3)})
		if err != nil {
			t.Fatalf("%s：%v", s.name, err)
		}
		if n != s.want {
			t.Fatalf("%s：存了 %d 句，应该 %d 句", s.name, n, s.want)
		}
		got, err := os.ReadFile(tts.LessonVoicePath(ctx, key))
		if err != nil || !bytes.Equal(got, s.data) {
			t.Fatalf("%s：文件内容不对（%v）", s.name, err)
		}
	}
}
