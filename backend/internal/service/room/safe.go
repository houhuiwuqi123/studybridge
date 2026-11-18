package room

import (
	"regexp"
	"strings"
)

// 组队聊天过滤：和前端 src/utils/chatSafe.ts 同样的规则，以服务端为准
//
//	打码手机号 / 长串数字、微信 / QQ 号、住址；脏话换成 **。不拦截消息，只打码并标记（家长能看到被标记的消息）
var (
	reContact = regexp.MustCompile(`(?i)(微信|威信|vx|v信|wx|qq|扣扣)(\s*[号:：]?\s*)([A-Za-z0-9_-]{5,})`)
	reDigits  = regexp.MustCompile(`\d[\d\s-]{6,}\d`)
	reAddress = regexp.MustCompile(`(我住在|住在|我家在|家在|地址是?|家庭住址)([^，。！？,.!?\s]{2,})`)
	reRude    = func() *regexp.Regexp {
		words := []string{"傻逼", "傻b", "sb", "笨蛋去死", "去死", "滚蛋", "他妈", "妈的", "贱人", "白痴", "废物", "脑残"}
		for i, w := range words {
			words[i] = regexp.QuoteMeta(w)
		}
		return regexp.MustCompile(`(?i)` + strings.Join(words, "|"))
	}()
	reSpace = regexp.MustCompile(`\s+`)
)

// SafeChat 返回打码后的文字和打码原因（contact / address / rude）
func SafeChat(input string) (string, []string) {
	flags := map[string]bool{}
	text := strings.TrimSpace(reSpace.ReplaceAllString(input, " "))
	if r := []rune(text); len(r) > 200 {
		text = string(r[:200])
	}
	text = reContact.ReplaceAllStringFunc(text, func(m string) string {
		flags["contact"] = true
		s := reContact.FindStringSubmatch(m)
		return s[1] + s[2] + "***"
	})
	text = reDigits.ReplaceAllStringFunc(text, func(string) string {
		flags["contact"] = true
		return "***"
	})
	text = reAddress.ReplaceAllStringFunc(text, func(m string) string {
		flags["address"] = true
		return reAddress.FindStringSubmatch(m)[1] + "***"
	})
	text = reRude.ReplaceAllStringFunc(text, func(m string) string {
		flags["rude"] = true
		n := len([]rune(m))
		if n > 4 {
			n = 4
		}
		return strings.Repeat("*", n)
	})
	out := make([]string, 0, len(flags))
	for _, f := range []string{"contact", "address", "rude"} {
		if flags[f] {
			out = append(out, f)
		}
	}
	return text, out
}
