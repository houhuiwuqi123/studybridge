package course

import "testing"

func TestIsTip(t *testing.T) {
	tips := []string{
		"用较快的速度默读课文，记下所用的时间。试着扩大阅读视域，尽量连词成句地读，不要一个字一个字地读。",
		"阅读提示 读读课文，想想小英雄雨来有哪些令人敬佩的地方。",
		"朗读课文。背诵第 2 自然段。",
		"说说课文中哪些地方写出了小蝌蚪的变化。",
	}
	for _, s := range tips {
		if !IsTip(s) {
			t.Errorf("应该是提示：%s", s)
		}
	}
	text := []string{
		"池塘里有一群小蝌蚪，大大的脑袋，黑灰色的身子，甩着长长的尾巴，快活地游来游去。",
		"妈妈说：“你想一想，为什么天会黑呢？”",
		"春天来了，柳树发芽了，小草从地里探出头来。",
		"他们说说笑笑地走进了教室。",
	}
	for _, s := range text {
		if IsTip(s) {
			t.Errorf("应该是正文：%s", s)
		}
	}
}

func TestMergeMovesTips(t *testing.T) {
	c := &Content{Subject: "chinese", PageType: "content", Blocks: []map[string]any{
		{"t": "para", "text": "用较快的速度默读课文，记下所用的时间。"},
		{"t": "para", "text": "池塘里有一群小蝌蚪。"},
	}}
	m := Merge([]PageState{{Page: 1, Status: "done", Content: c}})
	if len(m.Blocks) != 1 || len(m.Tips) != 1 {
		t.Fatalf("提示应该挪到 tips：blocks=%v tips=%v", m.Blocks, m.Tips)
	}
}
