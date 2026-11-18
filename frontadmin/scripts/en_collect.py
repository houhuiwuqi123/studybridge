# -*- coding: utf-8 -*-
"""
英语读物库采集：从公版 / 开源素材生成 src/mock/enlib.json（读物）和 src/mock/endict.json（词典）

  python -X utf8 scripts/en_collect.py [缓存目录]

来源（都可以自由使用）：
  McGuffey's First / Second Eclectic Reader（1879 年修订版分级读本，公版）  Project Gutenberg #14640 / #14668
  The Aesop for Children（1919，公版）                                   Project Gutenberg #19994
  The Real Mother Goose（1916，公版）                                     Project Gutenberg #10607
  ECDICT 英汉词典（MIT 许可）                                             github.com/skywind3000/ECDICT
  Dolch 常用词表（1936 年发布的 220 个高频词 + 95 个名词）

整句的中文翻译在 scripts/en_zh.json（按“读物 key → 每句译文”），没有译文的读物只有逐词释义。
脚本可以重复运行；下载的原始文件放在缓存目录（默认 scripts/.cache）。
"""
import csv, json, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '.cache')
OUT = os.path.join(HERE, '..', 'src', 'mock')
os.makedirs(CACHE, exist_ok=True)

SOURCES = {
    'mcguffey1.txt': 'https://www.gutenberg.org/cache/epub/14640/pg14640.txt',
    'mcguffey2.txt': 'https://www.gutenberg.org/cache/epub/14668/pg14668.txt',
    'aesop.txt': 'https://www.gutenberg.org/cache/epub/19994/pg19994.txt',
    'goose.txt': 'https://www.gutenberg.org/cache/epub/10607/pg10607.txt',
    'ecdict.csv': 'https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv',
}


def fetch(name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path) or os.path.getsize(path) < 1000:
        print('下载', SOURCES[name])
        req = urllib.request.Request(SOURCES[name], headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=600) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def read(name):
    s = open(fetch(name), encoding='utf-8-sig').read().replace('\r\n', '\n')
    a = s.find('*** START OF')
    b = s.find('*** END OF')
    return s[s.find('\n', a) + 1:b] if a >= 0 else s


ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100}


def roman(s):
    n = 0
    for i, c in enumerate(s):
        v = ROMAN[c]
        n += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return n


def tidy(s):
    s = re.sub(r'\[Illustration[^\]]*\]', ' ', s, flags=re.S)
    s = s.replace('_', '').replace('to-day', 'today').replace('to-morrow', 'tomorrow').replace('to-night', 'tonight')
    return re.sub(r'\s+', ' ', s).strip()


ABBR = re.compile(r'\b(Mr|Mrs|Dr|St)\.$')


def sentences(text):
    """分句：句号 / 问号 / 感叹号后面（可以跟引号）断开；Mr. 这类缩写不断"""
    out, cur = [], ''
    for part in re.split(r'(?<=[.!?]["\'”’])\s+|(?<=[.!?])\s+', text):
        if not part:
            continue
        cur = (cur + ' ' + part).strip()
        if ABBR.search(cur) or not re.search(r'[.!?]["\'”’]?$', cur):
            continue
        out.append(cur)
        cur = ''
    if cur:
        out.append(cur)
    # 太短的引语并到前一句
    merged = []
    for s in out:
        # 小写开头的是上一句引语后面的“said ...”，并回去
        if merged and (s[0].islower() or (len(s.split()) <= 2 and len(merged[-1].split()) <= 6)):
            merged[-1] += ' ' + s
        else:
            merged.append(s)
    return merged


texts = []


def add(key, series, level, title, sents, origin, intro=''):
    sents = [s for s in sents if re.search(r'[A-Za-z]', s)]
    if len(sents) < 2:
        return
    texts.append({'key': key, 'series': series, 'level': level, 'title': title, 'intro': intro, 'origin': origin, 'sentences': sents})


# ---------------------------------------------------------------- McGuffey 第一册：63 课，从三四个词的句子开始
def is_wordlist(par):
    lines = [l for l in par.split('\n') if l.strip()]
    return all(re.search(r'\S {2,}\S', l) or len(l.split()) <= 2 for l in lines) and not re.search(r'[.?!]"?\s*$', par.strip())


def mcguffey(name, series, origin, numbered):
    body = read(name)
    parts = re.split(r'\nLESSON ([IVXLC]+)\.\n', body)
    for i in range(1, len(parts) - 1, 2):
        no = roman(parts[i])
        chunk = parts[i + 1]
        chunk = re.sub(r'\[Illustration[^\]]*\]', '', chunk, flags=re.S)
        if re.search(r'\bREVIEW\b|SLATE WORK|SCRIPT EXERCISE', chunk[:200]):
            chunk = re.sub(r'^.*?(REVIEW|SLATE WORK)\.?\n', '', chunk, count=1, flags=re.S)
        pars = [p for p in re.split(r'\n\s*\n', chunk) if p.strip()]
        title = ''
        keep = []
        poem = False
        for p in pars:
            t = p.strip()
            if re.fullmatch(r"[A-Z][A-Z ,.'\-!?;]+", t) and len(t) < 60:
                if not title and not keep:
                    title = t.strip('. ').title()
                continue
            if re.match(r'(SLATE WORK|SCRIPT EXERCISE|\[Script|Script Exercise)', t, re.I):
                break
            if is_wordlist(p):
                continue
            if re.search(r'\(.*\)$', t) and len(t.split()) <= 4:
                continue  # 读音标注，如 said (sed)
            lines = [l for l in p.split('\n') if l.strip()]
            if len(lines) >= 3 and sum(1 for l in lines if l.startswith(' ')) >= len(lines) / 2:
                poem = True
            keep.append(re.sub(r'^\d+\.\s*', '', t) if numbered else t)
        if not keep or poem:
            continue
        sents = sentences(tidy(' '.join(keep)))
        if not (2 <= len(sents) <= 16):
            continue
        words = sum(len(s.split()) for s in sents)
        if numbered:
            level = 3
        else:
            level = 1 if no <= 32 else 2
        if not title:
            first = re.sub(r'[^A-Za-z\' ]', '', sents[0]).split()[:4]
            title = f'Lesson {no}: ' + ' '.join(first)
        add(f'{series}-{no}', series, level, title, sents, f'{origin} · Lesson {no}', f'约 {words} 词')


mcguffey('mcguffey1.txt', 'mcguffey1', "McGuffey's First Eclectic Reader", False)
mcguffey('mcguffey2.txt', 'mcguffey2', "McGuffey's Second Eclectic Reader", True)

# ---------------------------------------------------------------- 伊索寓言：只收短的
aesop = read('aesop.txt')
aesop = aesop[aesop.find('THE WOLF AND THE KID', aesop.find('PAGE') + 4000 if aesop.find('PAGE') > 0 else 0):]
fables = re.split(r'\n\n\n+([A-Z][A-Z ,\'\-]{5,60})\n\n', '\n\n\n' + aesop)
n = 0
for i in range(1, len(fables) - 1, 2):
    title = fables[i].strip().title().replace("'S", "'s")
    body = fables[i + 1]
    pars = [tidy(p) for p in re.split(r'\n\s*\n', body) if p.strip()]
    pars = [p for p in pars if p and not p.startswith('[')]
    if not pars:
        continue
    moral = ''
    if len(pars) > 1 and len(pars[-1].split()) <= 22:
        moral = pars.pop()
    sents = sentences(' '.join(pars))
    if not (4 <= len(sents) <= 12) or sum(len(s.split()) for s in sents) > 190:
        continue
    if moral:
        sents.append(moral)
    n += 1
    add(f'aesop-{n}', 'aesop', 4, title, sents, 'The Aesop for Children (1919)', '伊索寓言' + (' · 最后一句是寓意' if moral else ''))

# ---------------------------------------------------------------- 鹅妈妈童谣：挑耳熟能详的
RHYMES = ['HUMPTY DUMPTY', 'JACK AND JILL', 'BAA, BAA, BLACK SHEEP', 'LITTLE MISS MUFFET', 'LITTLE BO-PEEP', 'HICKORY, DICKORY, DOCK', 'LITTLE JACK HORNER', 'OLD KING COLE', 'PAT-A-CAKE',
          'THE CAT AND THE FIDDLE', 'MARY\'S LAMB', 'ONE, TWO, THREE', 'LITTLE BOY BLUE', 'PUSSY-CAT AND QUEEN', 'ONE, TWO, BUCKLE MY SHOE', 'SING A SONG OF SIXPENCE', 'PEASE PORRIDGE', 'RAIN',
          'THE OLD WOMAN UNDER A HILL', 'JACK', 'TO MARKET', 'THREE BLIND MICE', 'DING, DONG, BELL', 'LADYBIRD', 'STAR LIGHT', 'THE MULBERRY BUSH', 'SIMPLE SIMON', 'GEORGY PORGY', 'BYE, BABY BUNTING', 'A STAR']
goose = read('goose.txt')
for k, name in enumerate(RHYMES):
    m = re.search(r'\n' + re.escape(name) + r'\n\n(.*?)(?=\n\n\n)', goose, re.S)
    if not m:
        continue
    lines = [tidy(l) for l in m.group(1).split('\n') if l.strip()]
    if not (3 <= len(lines) <= 16):
        continue
    # 两行并成一句，读起来更连贯
    sents = [' '.join(lines[i:i + 2]) for i in range(0, len(lines), 2)]
    add(f'goose-{k + 1}', 'goose', 2, name.title().replace("'S", "'s"), sents, 'The Real Mother Goose (1916)', '英语童谣，读起来像唱歌')

SERIES = [
    {'key': 'mcguffey1', 'title': '分级读本 · 第一册', 'en': "McGuffey's First Reader", 'desc': '从三四个词的短句开始，一课比一课长。适合刚开始读句子的孩子。', 'license': '公版（1879），Project Gutenberg #14640'},
    {'key': 'goose', 'title': '鹅妈妈童谣', 'en': 'Mother Goose Rhymes', 'desc': '押韵、短小、适合大声朗读的经典英语童谣。', 'license': '公版（1916），Project Gutenberg #10607'},
    {'key': 'mcguffey2', 'title': '分级读本 · 第二册', 'en': "McGuffey's Second Reader", 'desc': '有标题的小故事，句子更长，开始出现过去时。', 'license': '公版（1879），Project Gutenberg #14668'},
    {'key': 'aesop', 'title': '伊索寓言', 'en': "Aesop's Fables", 'desc': '短小的寓言故事，读完想一想：它想说什么？你同意吗？', 'license': '公版（1919），Project Gutenberg #19994'},
]

# ---------------------------------------------------------------- Dolch 常用词表
DOLCH = [
    ('dolch-pp', '高频词 · 入门', 'a and away big blue can come down find for funny go help here I in is it jump little look make me my not one play red run said see the three to two up we where yellow you'),
    ('dolch-p', '高频词 · 初级', 'all am are at ate be black brown but came did do eat four get good have he into like must new no now on our out please pretty ran ride saw say she so soon that there they this too under want was well went what white who will with yes'),
    ('dolch-1', '高频词 · 一级', 'after again an any as ask by could every fly from give going had has her him his how just know let live may of old once open over put round some stop take thank them then think walk were when'),
    ('dolch-2', '高频词 · 二级', 'always around because been before best both buy call cold does fast first five found gave goes green its made many off or pull read right sing sit sleep tell their these those upon us use very wash which why wish work would write your'),
    ('dolch-3', '高频词 · 三级', 'about better bring carry clean cut done draw drink eight fall far full got grow hold hot hurt if keep kind laugh light long much myself never only own pick seven shall show six small start ten today together try warm'),
    ('dolch-n', '常见名词', 'apple baby back ball bear bed bell bird birthday boat box boy bread brother cake car cat chair chicken children coat corn cow day dog doll door duck egg eye farm farmer father feet fire fish floor flower game garden girl grass ground hand head hill home horse house kitty leg letter man men milk money morning mother name nest night paper party picture pig rabbit rain ring robin school seed sheep shoe sister snow song squirrel stick street sun table thing time top toy tree watch water way wind window wood'),
]
wordlists = [{'key': k, 'title': t, 'words': w.split()} for k, t, w in DOLCH]

# ---------------------------------------------------------------- 词典：只留读物和词表里出现的词（含原形）
need = set()
for t in texts:
    for s in t['sentences']:
        for w in re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?", s):
            w = w.lower()
            need.add(w)
            need.add(w.split("'")[0])
for wl in wordlists:
    need.update(x.lower() for x in wl['words'])
# 常见词尾变化的原形（和前端 utils/english.ts 的 lemmas 对应）
for w in list(need):
    for suf, rep in (('ies', 'y'), ('ves', 'f'), ('es', ''), ('s', ''), ('ied', 'y'), ('ed', ''), ('ed', 'e'), ('ing', ''), ('ing', 'e'), ('er', ''), ('est', ''), ('ly', '')):
        if w.endswith(suf) and len(w) > len(suf) + 1:
            base = w[:-len(suf)] + rep
            need.add(base)
            if len(base) > 2 and base[-1] == base[-2]:
                need.add(base[:-1])


def short_zh(tr):
    """ECDICT 的释义很长：每个词性只留前两个意思，最多两个词性"""
    out = []
    for line in tr.replace('\\n', '\n').split('\n'):
        line = line.strip()
        if not line or line.startswith('[网络]') or line.startswith('['):
            continue
        m = re.match(r'^([a-z]+\.)\s*(.*)$', line)
        pos, rest = (m.group(1), m.group(2)) if m else ('', line)
        rest = re.sub(r'（[^）]*）|\([^)]*\)', '', rest)
        items = [x.strip() for x in re.split(r'[,，;；]', rest) if x.strip()]
        if items:
            out.append((pos + ' ' if pos else '') + '；'.join(items[:2]))
        if len(out) >= 2:
            break
    return '　'.join(out)


csv.field_size_limit(10 ** 8)
dictionary = {}
exchange = {}
with open(fetch('ecdict.csv'), encoding='utf-8', newline='') as f:
    for row in csv.DictReader(f):
        w = row['word']
        lw = w.lower()
        if lw not in need or ' ' in w:
            continue
        zh = short_zh(row['translation'])
        if not zh:
            continue
        # 同一个词有大小写两条时，留小写的（普通词）
        if lw in dictionary and w != lw:
            continue
        dictionary[lw] = [zh, f"/{row['phonetic']}/" if row['phonetic'] else '']
        # 不规则变化：0:原形
        m = re.search(r'(?:^|/)0:([a-z]+)', row['exchange'] or '')
        if m and m.group(1) != lw:
            exchange[lw] = m.group(1)

# 整句译文
zh_path = os.path.join(HERE, 'en_zh.json')
zh = json.load(open(zh_path, encoding='utf-8')) if os.path.exists(zh_path) else {}
done = 0
for t in texts:
    tr = zh.get(t['key'])
    ok = isinstance(tr, list) and len(tr) == len(t['sentences'])
    if tr and not ok:
        print('译文句数对不上，已忽略：', t['key'], len(tr), len(t['sentences']))
    t['sentences'] = [{'en': s, 'zh': tr[i] if ok else ''} for i, s in enumerate(t['sentences'])]
    done += ok

json.dump({'series': SERIES, 'texts': texts, 'wordlists': wordlists}, open(os.path.join(OUT, 'enlib.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump({'words': dictionary, 'base': exchange}, open(os.path.join(OUT, 'endict.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
by = {}
for t in texts:
    by[t['series']] = by.get(t['series'], 0) + 1
print('读物', len(texts), by, '| 有整句译文', done, '| 词典', len(dictionary), '| 不规则变化', len(exchange), '| 词表', sum(len(w['words']) for w in wordlists))
