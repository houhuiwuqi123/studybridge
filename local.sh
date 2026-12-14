#!/usr/bin/env bash
# =============================================================================
# Study Bridges · 本地开发脚本（Windows Git Bash / Linux / macOS）
#
#   ./local.sh start      启动后端（:8005）、管理后台网页（:5174）和孩子端网页（:5190）；后端代码改过会先重新编译
#   ./local.sh stop       停止
#   ./local.sh restart    重启（改了 Go 代码后用它：自动重新编译）
#   ./local.sh status     状态 + 端口 + 接口自检
#   ./local.sh voice-setup  安装 / 重新编译本地语音服务（Go 程序 + 约 600MB 模型；改了 voice/ 的代码也用它）
#   ./local.sh cosy-setup   安装故事课声音合成服务（CosyVoice 3，约 1.7GB 模型；纯 Go 不用 C 编译器）：
#                           装了以后 start 会一起启动（:8007），后台确认一课就在后台一句句合成这一课的声音
#
# 编译和运行都放在低优先级，Go 编译最多 2 个并发：不占满本机 CPU。
# 后端配置：backend/manifest/config/config.yaml（不提交；第一次用从 config.example.yaml 复制）。日志：.run/*.log，框架日志 backend/logs
# =============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_TITLE="Study Bridges"
BACKEND="$ROOT/backend"
WEB="$ROOT/frontadmin"
# 认自己的网页开发服务器：命令行里有本项目的 vite 路径（别的项目的 vite 也可能占着同一个端口，不能当成自己的，更不能停掉）
WEB_KEY="$(basename "$ROOT").frontadmin.node_modules.vite"
RUN="$ROOT/.run"
WEB_PORT="${WEB_PORT:-5174}"
# 孩子端（我的小书房，web/）
KID="$ROOT/web"
KID_KEY="$(basename "$ROOT").web.node_modules.vite"
KID_PORT="${KID_PORT:-5190}"
VOICE="$ROOT/voice"
VOICE_PORT="${VOICE_PORT:-8006}"
# 故事课声音合成（voice/cosyvoice，CosyVoice 3，可选）
COSY_PORT="${COSY_PORT:-8007}"
LINE="----------------------------------------------------------------------------------------"
mkdir -p "$RUN"

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) OS=win; EXE="studybridge.exe" ;;
  *) OS=unix; EXE="studybridge-dev" ;;        # 和生产的 Linux 二进制 backend/studybridge 分开
esac

if [ -t 1 ]; then C_OK=$'\e[32m'; C_WARN=$'\e[33m'; C_ERR=$'\e[31m'; C_DIM=$'\e[2m'; C_B=$'\e[1m'; C_0=$'\e[0m'; else C_OK=; C_WARN=; C_ERR=; C_DIM=; C_B=; C_0=; fi
ok()   { echo "  ${C_OK}✔${C_0} $*"; }
warn() { echo "  ${C_WARN}!${C_0} $*"; }
bad()  { echo "  ${C_ERR}✘${C_0} $*"; }

conf_file() { if [ -f "$BACKEND/manifest/config/config.yaml" ]; then echo "$BACKEND/manifest/config/config.yaml"; else echo "$BACKEND/manifest/config/config.example.yaml"; fi; }
api_port() {
  local p
  p=$(sed -n '/^server:/,/^[^[:space:]#]/p' "$(conf_file)" | grep -m1 -E '^[[:space:]]+address:' | sed -E 's/.*:([0-9]+)["'\'']?[[:space:]]*$/\1/')
  echo "${p:-8005}"
}
API_PORT=$(api_port)

# ---------------------------------------------------------------- 进程工具（Windows 用 PowerShell，其余用 ps / kill）
ps1() { powershell.exe -NoProfile -NonInteractive -Command "$1" 2>/dev/null | tr -d '\r'; }

port_pid() {   # 监听这个端口的进程
  if [ "$OS" = win ]; then
    netstat -ano 2>/dev/null | tr -d '\r' | awk -v p=":$1" '$1=="TCP" && $4=="LISTENING" && substr($2, length($2)-length(p)+1)==p {print $5; exit}'
  elif command -v lsof >/dev/null 2>&1; then
    lsof -t -nP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1
  else
    ss -ltnpH "sport = :$1" 2>/dev/null | sed -nE 's/.*pid=([0-9]+).*/\1/p' | head -1
  fi
}

alive() {
  [ -n "${1:-}" ] || return 1
  if [ "$OS" = win ]; then tasklist //FI "PID eq $1" //NH 2>/dev/null | grep -q " $1 "; else kill -0 "$1" 2>/dev/null; fi
}

proc_cmd() {   # 进程的命令行（判断端口是不是被我们自己的程序占着）
  if [ "$OS" = win ]; then ps1 "(Get-CimInstance Win32_Process -Filter 'ProcessId=$1').CommandLine"; else ps -o args= -p "$1" 2>/dev/null; fi
}

proc_info() {   # “内存 MB|启动时间”
  if [ "$OS" = win ]; then
    ps1 "\$p = Get-Process -Id $1 -ErrorAction SilentlyContinue; if (\$p) { '{0}|{1}' -f [int](\$p.WorkingSet64/1MB), \$p.StartTime.ToString('yyyy-MM-dd HH:mm:ss') }"
  else
    local rss start
    rss=$(ps -o rss= -p "$1" 2>/dev/null | tr -d ' ')
    start=$(ps -o lstart= -p "$1" 2>/dev/null)
    start=$(date -d "$start" '+%F %T' 2>/dev/null || echo "$start")
    echo "$(( ${rss:-0} / 1024 ))|$start"
  fi
}

kill_tree() {
  if [ "$OS" = win ]; then taskkill //PID "$1" //T //F >/dev/null 2>&1; else
    kill -TERM "$1" 2>/dev/null; for _ in 1 2 3 4 5; do kill -0 "$1" 2>/dev/null || return 0; sleep 1; done; kill -KILL "$1" 2>/dev/null
  fi
}

# 后台启动并放到低优先级，进程号写进 .run/<名字>.pid
#   Windows：用 PowerShell 的 Start-Process 脱离当前终端（关掉 Git Bash 也不会停）。
#   注意不能用 $(…) 去接它的输出：新进程会继承这根管道，$(…) 会一直等到它退出
spawn() {   # spawn <名字> <工作目录> <程序> [参数…]
  local name="$1" dir="$2" prog="$3"; shift 3
  local log="$RUN/$name.log" pidf="$RUN/$name.pid"
  rm -f "$pidf"
  echo "===== $(date '+%F %T') 启动 =====" >> "$log"
  if [ "$OS" = win ]; then
    local args="" a
    for a in "$@"; do args="$args'$a',"; done
    args="${args%,}"
    local wdir wlog werr wpid
    wdir=$(cygpath -w "$dir"); wlog=$(cygpath -w "$RUN/$name.out.log"); werr=$(cygpath -w "$RUN/$name.err.log"); wpid=$(cygpath -w "$pidf")
    powershell.exe -NoProfile -NonInteractive -Command "\$p = Start-Process -FilePath '$prog' $( [ -n "$args" ] && echo "-ArgumentList $args" ) -WorkingDirectory '$wdir' -WindowStyle Hidden -RedirectStandardOutput '$wlog' -RedirectStandardError '$werr' -PassThru; \$p.PriorityClass = 'BelowNormal'; Set-Content -Path '$wpid' -Value \$p.Id -Encoding ascii" >> "$log" 2>&1 < /dev/null
  else
    ( cd "$dir" && nohup nice -n 10 "$prog" "$@" >> "$log" 2>&1 < /dev/null & echo $! > "$pidf" )
  fi
  tr -d '\r\n ' < "$pidf" 2>/dev/null
}

# ---------------------------------------------------------------- 后端
needs_build() {
  [ -f "$BACKEND/$EXE" ] || return 0
  [ -n "$(find "$BACKEND" \( -name '*.go' -o -name 'go.mod' -o -name 'go.sum' -o -path '*/manifest/sql/*' -o -path '*/manifest/data/*' \) -newer "$BACKEND/$EXE" -print -quit 2>/dev/null)" ]
}

build_backend() {
  command -v go >/dev/null 2>&1 || { bad "没有找到 go，编译不了后端"; return 1; }
  echo "  编译后端（低优先级，最多 2 个并发）…"
  if ( cd "$BACKEND" && GOMAXPROCS=2 nice -n 19 go build -p 2 -o "$EXE.new" . ) > "$RUN/build.log" 2>&1; then
    mv -f "$BACKEND/$EXE.new" "$BACKEND/$EXE" && ok "编译完成：backend/$EXE"
  else
    bad "编译失败："; sed 's/^/      /' "$RUN/build.log" | tail -20; rm -f "$BACKEND/$EXE.new"; return 1
  fi
}

start_backend() {
  local pid; pid=$(port_pid "$API_PORT")
  if [ -n "$pid" ]; then
    if proc_cmd "$pid" | grep -q "studybridge"; then ok "后端已经在运行（PID $pid）"; echo "$pid" > "$RUN/backend.pid"; return 0; fi
    bad "端口 $API_PORT 被别的程序占着（PID $pid：$(proc_cmd "$pid" | cut -c1-80)），后端没有启动"; return 1
  fi
  if needs_build; then build_backend || return 1; fi
  if [ "$OS" = win ]; then spawn backend "$BACKEND" "$(cygpath -w "$BACKEND/$EXE")" >/dev/null; else spawn backend "$BACKEND" "./$EXE" >/dev/null; fi
  pid=$(tr -d '\r\n ' < "$RUN/backend.pid" 2>/dev/null)
  for _ in $(seq 1 40); do
    if curl -fsS -m 2 "http://127.0.0.1:$API_PORT/admin/health" >/dev/null 2>&1; then ok "后端已启动：http://127.0.0.1:$API_PORT（PID $pid）"; return 0; fi
    alive "$pid" || break
    sleep 1
  done
  bad "后端没有起来，最后几行日志："
  tail -15 "$RUN/backend.out.log" "$RUN/backend.err.log" "$RUN/backend.log" 2>/dev/null | sed 's/^/      /'
  return 1
}

start_vite() {   # start_vite <名字> <目录> <端口> <命令行关键字> <叫什么> <换端口的变量名>
  local name="$1" dir="$2" port="$3" key="$4" label="$5" var="$6" pid
  pid=$(port_pid "$port")
  if [ -n "$pid" ]; then
    if proc_cmd "$pid" | grep -qi "$key"; then ok "$label已经在运行（PID $pid）"; echo "$pid" > "$RUN/$name.pid"; return 0; fi
    bad "端口 $port 被别的程序占着（PID $pid：$(proc_cmd "$pid" | cut -c1-120)），$label没有启动；换个端口：$var=$((port + 1)) ./local.sh start"; return 1
  fi
  [ -d "$dir/node_modules" ] || { echo "  安装$label的依赖（第一次）…"; ( cd "$dir" && nice -n 19 npm install --no-audit --no-fund ) || return 1; }
  # vite 用绝对路径启动：命令行里带着本项目的路径，status / stop 才认得出是自己的
  local vite="$dir/node_modules/vite/bin/vite.js"
  [ "$OS" = win ] && vite=$(cygpath -w "$vite")
  spawn "$name" "$dir" node "$vite" --port "$port" --strictPort >/dev/null
  pid=$(tr -d '\r\n ' < "$RUN/$name.pid" 2>/dev/null)
  for _ in $(seq 1 30); do
    if curl -fsS -m 2 -o /dev/null "http://localhost:$port/" 2>/dev/null; then ok "$label已启动：http://localhost:$port/（PID $pid）"; return 0; fi
    alive "$pid" || break
    sleep 1
  done
  bad "$label没有起来，最后几行日志："
  tail -15 "$RUN/$name.out.log" "$RUN/$name.err.log" "$RUN/$name.log" 2>/dev/null | sed 's/^/      /'
  return 1
}
start_web() { start_vite web "$WEB" "$WEB_PORT" "$WEB_KEY" "管理后台网页" WEB_PORT; }
start_kid() { start_vite kid "$KID" "$KID_PORT" "$KID_KEY" "孩子端网页" KID_PORT; }

# ---------------------------------------------------------------- 本地语音服务（voice/ 的 Go 程序，可选：没装就用浏览器语音）
VOICE_EXE="voice-server"; [ "$OS" = win ] && VOICE_EXE="voice-server.exe"
voice_bin() { echo "$VOICE/bin/$VOICE_EXE"; }
voice_ready() { [ -x "$(voice_bin)" ] && [ -f "$VOICE/models/kokoro-multi-lang-v1_0/model.onnx" ]; }

start_voice() {
  local pid; pid=$(port_pid "$VOICE_PORT")
  if [ -n "$pid" ]; then
    if proc_cmd "$pid" | grep -q "voice-server"; then ok "本地语音服务已经在运行（PID $pid）"; echo "$pid" > "$RUN/voice.pid"; return 0; fi
    warn "端口 $VOICE_PORT 被别的程序占着（PID $pid），本地语音服务没有启动：朗读用浏览器语音"; return 0
  fi
  if ! voice_ready; then warn "本地语音服务还没安装（./local.sh voice-setup 一次）：朗读先用浏览器语音"; return 0; fi
  if [ -n "$(find "$VOICE" -maxdepth 3 \( -name '*.go' -o -name go.mod \) -newer "$(voice_bin)" -not -path '*/models/*' -not -path '*/cosyvoice/*' 2>/dev/null | head -1)" ]; then
    warn "voice/ 的代码改过了，还在用旧的语音程序：./local.sh voice-setup 重新编译"
  fi
  if [ "$OS" = win ]; then spawn voice "$VOICE" "$(cygpath -w "$(voice_bin)")" >/dev/null
  else VOICE_PORT="$VOICE_PORT" spawn voice "$VOICE" "$(voice_bin)" >/dev/null; fi
  pid=$(tr -d '\r\n ' < "$RUN/voice.pid" 2>/dev/null)
  for _ in $(seq 1 30); do
    if curl -fsS -m 2 "http://127.0.0.1:$VOICE_PORT/health" >/dev/null 2>&1; then ok "本地语音服务已启动：http://127.0.0.1:$VOICE_PORT（PID $pid）"; return 0; fi
    alive "$pid" || break
    sleep 1
  done
  warn "本地语音服务没有起来（朗读先用浏览器语音），最后几行日志："
  tail -8 "$RUN/voice.out.log" "$RUN/voice.err.log" 2>/dev/null | sed 's/^/      /'
  return 0
}

# ---------------------------------------------------------------- 故事课声音合成服务（voice/cosyvoice：纯 Go 小程序 + cosyvoice.cpp，可选）
COSY_EXE="sb-cosyvoice"; [ "$OS" = win ] && COSY_EXE="sb-cosyvoice.exe"
cosy_bin() { echo "$VOICE/bin/$COSY_EXE"; }
# 装好了：程序、模型、参考声音都在（cosy-setup 装的）
cosy_ready() { [ -x "$(cosy_bin)" ] && [ -f "$VOICE/models/cosyvoice/CosyVoice3-2512_F16.gguf" ] && [ -f "$VOICE/models/cosyvoice/story.prompt.gguf" ]; }

build_cosy() {
  command -v go >/dev/null 2>&1 || { bad "没有找到 go，编译不了故事课声音合成服务"; return 1; }
  local low="nice -n 19"; command -v nice >/dev/null 2>&1 || low=""
  mkdir -p "$VOICE/bin"
  ( cd "$VOICE" && CGO_ENABLED=0 GOMAXPROCS=2 $low go build -p 2 -trimpath -ldflags '-s -w' -o "bin/$COSY_EXE.new" ./cosyvoice ) || { bad "故事课声音合成服务编译失败"; return 1; }
  [ -f "$(cosy_bin)" ] && mv -f "$(cosy_bin)" "$(cosy_bin).old"
  mv -f "$(cosy_bin).new" "$(cosy_bin)"; rm -f "$(cosy_bin).old" 2>/dev/null || true
}

cmd_cosy_setup() {
  echo "${C_B}安装故事课声音合成服务（CosyVoice 3）${C_0}"
  build_cosy || return 1
  ok "编译好了：$(cosy_bin)"
  echo "==> 下载 cosyvoice.cpp、CosyVoice 3 模型（F16 约 1.7GB），把参考声音转成 prompt（只补缺的）"
  local low="nice -n 19"; command -v nice >/dev/null 2>&1 || low=""
  $low "$(cosy_bin)" download ${VOICE_MIRROR:+-mirror "$VOICE_MIRROR"} || { bad "没装好，看上面的出错信息"; return 1; }
  ok "装好了：./local.sh restart 以后，后台确认一课就会在后台合成这一课的声音"
}

start_cosy() {
  cosy_ready || return 0   # 没装就不提（只有做故事课的电脑才装）
  local pid; pid=$(port_pid "$COSY_PORT")
  if [ -n "$pid" ]; then
    if proc_cmd "$pid" | grep -q "sb-cosyvoice"; then ok "故事课声音合成服务已经在运行（PID $pid）"; echo "$pid" > "$RUN/cosy.pid"; return 0; fi
    warn "端口 $COSY_PORT 被别的程序占着（PID $pid），故事课声音合成服务没有启动"; return 0
  fi
  # 代码改过就重新编译（纯 Go，很快）
  if [ -n "$(find "$VOICE/cosyvoice" "$VOICE/internal" -name '*.go' -newer "$(cosy_bin)" 2>/dev/null | head -1)" ]; then build_cosy || return 0; fi
  if [ "$OS" = win ]; then spawn cosy "$VOICE" "$(cygpath -w "$(cosy_bin)")" >/dev/null
  else COSY_PORT="$COSY_PORT" spawn cosy "$VOICE" "$(cosy_bin)" >/dev/null; fi
  pid=$(tr -d '
 ' < "$RUN/cosy.pid" 2>/dev/null)
  for _ in $(seq 1 10); do
    if curl -fsS -m 2 "http://127.0.0.1:$COSY_PORT/health" >/dev/null 2>&1; then ok "故事课声音合成服务已启动：http://127.0.0.1:$COSY_PORT（PID $pid）"; return 0; fi
    alive "$pid" || break
    sleep 1
  done
  warn "故事课声音合成服务没有起来，最后几行日志："
  tail -8 "$RUN/cosy.out.log" "$RUN/cosy.err.log" 2>/dev/null | sed 's/^/      /'
  return 0
}

stop_one() {   # stop_one <名字> <端口> <命令行关键字>
  local name="$1" port="$2" key="$3" pid stopped=0
  pid=$(cat "$RUN/$name.pid" 2>/dev/null || true)
  if alive "$pid"; then kill_tree "$pid"; stopped=1; fi
  rm -f "$RUN/$name.pid"
  # 不是本脚本启动的（比如手动 go run / npm run dev），只要是本项目的程序也停掉
  pid=$(port_pid "$port")
  if [ -n "$pid" ]; then
    if proc_cmd "$pid" | grep -q "$key"; then kill_tree "$pid"; stopped=1
    else warn "端口 $port 上是别的程序（PID $pid），没有动它"; fi
  fi
  if [ "$stopped" = 1 ]; then ok "已停止 $name"; else echo "  ${C_DIM}$name 本来就没在运行${C_0}"; fi
}

# ---------------------------------------------------------------- 命令
cmd_start() {
  echo "${C_B}启动 $APP_TITLE（本地开发）${C_0}"
  local rc=0
  start_voice
  start_cosy
  start_backend || rc=1
  start_web || rc=1
  start_kid || rc=1
  echo; cmd_status; return $rc
}

cmd_stop() {
  echo "${C_B}停止 $APP_TITLE（本地开发）${C_0}"
  stop_one kid "$KID_PORT" "$KID_KEY"
  stop_one web "$WEB_PORT" "$WEB_KEY"
  stop_one backend "$API_PORT" "studybridge"
  # 一键生成故事 / 一键合成声音是后端另起的进程：跟着后端一起停（Windows 上 taskkill /T 已经连带停了），再点一次会接着做
  [ "$OS" = win ] || pkill -f "story-batch -book" 2>/dev/null || true
  stop_one voice "$VOICE_PORT" "voice-server"
  if cosy_ready || [ -n "$(port_pid "$COSY_PORT")" ]; then stop_one cosy "$COSY_PORT" "sb-cosyvoice"; fi
}

row() {   # row <标签> <端口> <关键字>
  local label="$1" port="$2" key="$3" pid info mem since
  pid=$(port_pid "$port")
  if [ -n "$pid" ] && proc_cmd "$pid" | grep -q "$key"; then
    info=$(proc_info "$pid"); mem="${info%%|*}"; since="${info#*|}"
    printf "  %-26s ${C_OK}运行中${C_0}  PID %-7s 内存 %-7s 启动于 %s\n" "$label" "$pid" "${mem} MB" "$since"
  elif [ -n "$pid" ]; then
    printf "  %-26s ${C_WARN}端口被占${C_0}  PID %s 不是本项目的程序\n" "$label" "$pid"
  else
    printf "  %-26s ${C_DIM}未运行${C_0}\n" "$label"
  fi
}

cmd_status() {
  local osname="Linux / macOS"; [ "$OS" = win ] && osname="Windows · Git Bash"
  echo "${C_B}$APP_TITLE · 本地开发（$osname）${C_0}   API 端口 $API_PORT   网页端口 $WEB_PORT"
  echo "        目录 $ROOT   配置 $(conf_file | sed "s#^$ROOT/##")"
  echo "$LINE"
  row "backend  ($EXE)" "$API_PORT" "studybridge"
  row "frontend (vite)" "$WEB_PORT" "$WEB_KEY"
  row "kid web  (vite)" "$KID_PORT" "$KID_KEY"
  row "voice    (本地语音)" "$VOICE_PORT" "voice-server"
  cosy_ready && row "cosy     (故事课声音)" "$COSY_PORT" "sb-cosyvoice"
  echo "$LINE"
  local h
  if h=$(curl -fsS -m 3 "http://127.0.0.1:$API_PORT/admin/health" 2>/dev/null); then
    local st tb
    st=$(echo "$h" | sed -nE 's/.*"status":"([a-z]+)".*/\1/p')
    tb=$(echo "$h" | sed -nE 's/.*"tables":\{"actual":([0-9]+),"expected":([0-9]+)\}.*/\1\/\2/p')
    [ -z "$tb" ] && tb=$(echo "$h" | sed -nE 's/.*"tables":\{"expected":([0-9]+),"actual":([0-9]+)\}.*/\2\/\1/p')
    if [ "$st" = "ok" ]; then echo "        接口：http://127.0.0.1:$API_PORT/admin/health → ${C_OK}正常${C_0}（数据表 $tb）"
    else echo "        接口：http://127.0.0.1:$API_PORT/admin/health → ${C_WARN}$st${C_0}（数据表 $tb，数据库或初始数据有问题）"; fi
  else
    echo "        接口：http://127.0.0.1:$API_PORT/admin/health → ${C_DIM}连不上${C_0}"
  fi
  echo "        网页：http://localhost:$WEB_PORT/（管理后台）  http://localhost:$KID_PORT/（孩子端 · 我的小书房）"
  voice_ready || echo "        语音：${C_DIM}本地语音服务没安装（./local.sh voice-setup），朗读用浏览器语音${C_0}"
  echo "        日志：.run/backend*.log、.run/web*.log、.run/kid*.log、.run/voice*.log，框架日志 backend/logs"
}

case "${1:-}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; echo; cmd_start ;;
  status) cmd_status ;;
  voice-setup) bash "$VOICE/setup.sh" ;;
  cosy-setup) cmd_cosy_setup ;;
  *) sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//'; [ -n "${1:-}" ] && exit 1 ;;
esac
