// Package lexicon 把 sherpa-onnx 新格式的词典转成 Go 绑定能读的老格式
//
// sherpa-onnx 现在发布的 lexicon-en-us.txt 是 2.x 的新格式：“词(组) || 音素…”，开头还有 # 注释。
// Go 绑定（1.13.x）按老格式“词 音素…”读：
//   - 每行的 || 被当成一个音素，读不到就打一行 “Unknown token: ||”——16 万多行，
//     服务的输出写进日志文件时一次加载能拖十几分钟；
//   - 词组（“have to || …”）的第二个词被当成音素，have 这个词的读音就错了。
//
// Convert 去掉 ||，把几个字符拼成的音素拆开，跳过注释、词组和拆开后模型还不认识的条目。
package lexicon

import (
	"bufio"
	"io"
	"os"
	"strings"
)

// Tokens 读模型的 tokens.txt（每行“音素 编号”，中间是空格或 Tab；音素本身可能是空格）
func Tokens(path string) (map[string]bool, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	out := map[string]bool{}
	for _, line := range strings.Split(strings.ReplaceAll(string(b), "\r\n", "\n"), "\n") {
		i := strings.LastIndexAny(line, " \t")
		if i <= 0 {
			continue
		}
		out[line[:i]] = true
	}
	return out, nil
}

// Convert 从 r 读词典（新老格式都行），把能用的条目按老格式写到 w
func Convert(r io.Reader, tokens map[string]bool, w io.Writer) (kept, skipped int, err error) {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	bw := bufio.NewWriter(w)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		var word string
		var phones []string
		if l, rest, ok := strings.Cut(line, "||"); ok {
			word = strings.TrimSpace(l)
			if strings.ContainsAny(word, " \t") { // 词组：老格式表示不了
				skipped++
				continue
			}
			phones = strings.Fields(rest)
		} else {
			f := strings.Fields(line)
			word, phones = f[0], f[1:]
		}
		phones, ok := split(phones, tokens)
		if word == "" || !ok {
			skipped++
			continue
		}
		bw.WriteString(word)
		for _, p := range phones {
			bw.WriteByte(' ')
			bw.WriteString(p)
		}
		bw.WriteByte('\n')
		kept++
	}
	if err := sc.Err(); err != nil {
		return kept, skipped, err
	}
	return kept, skipped, bw.Flush()
}

// split 新词典里的音素常是几个字符拼的（“mˌ”“ɑː”），ZipVoice 的音素表是单个 IPA 字符：
// 模型不认识的音素拆成单个字符，拆完都认识就行，否则这一条不要
func split(phones []string, tokens map[string]bool) ([]string, bool) {
	out := make([]string, 0, len(phones)+4)
	for _, p := range phones {
		if tokens[p] {
			out = append(out, p)
			continue
		}
		for _, r := range p {
			if !tokens[string(r)] {
				return nil, false
			}
			out = append(out, string(r))
		}
	}
	return out, len(out) > 0
}

// ConvertFile src → dst（先写临时文件再改名）
func ConvertFile(src, tokensPath, dst string) (kept, skipped int, err error) {
	tokens, err := Tokens(tokensPath)
	if err != nil {
		return 0, 0, err
	}
	in, err := os.Open(src)
	if err != nil {
		return 0, 0, err
	}
	defer in.Close()
	tmp := dst + ".part"
	out, err := os.Create(tmp)
	if err != nil {
		return 0, 0, err
	}
	kept, skipped, err = Convert(in, tokens, out)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = os.Remove(tmp)
		return kept, skipped, err
	}
	return kept, skipped, os.Rename(tmp, dst)
}
