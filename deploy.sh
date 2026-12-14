#!/usr/bin/env bash
# =============================================================================
# Study Bridges · 生产环境部署脚本（Go + GoFrame 后端 / Vue 网页 / systemd / Nginx）
#
#   ./deploy.sh build [all|backend|web|frontadmin|course|story]
#                                                    编译（默认 all；web 和 frontadmin 是同一个：网页 = 后台 frontadmin + 孩子端 web）
#                                                    孩子端构建进后台产物的 kid/ 子目录（后台网址加 /kid/），同时换上 web/dist（孩子端单独的站点读这里）
#                                                    course：把本机的课程库（教材 + 电子课本 PDF + 整理好的学习页）导出到 backend/seed/course
#                                                    story：把本机确认过的故事课连同素材图、声音导出到 backend/seed/story（进 git，提交推送后服务器 git pull 拿到）
#   ./deploy.sh install [--build] [--course]         安装：二进制、网页、systemd 服务；服务在运行就重启
#                                                    默认不处理课程库；加 --course 用 backend/seed/course 替换服务器上的平台课程库
#                                                    backend/seed/story 有变化（git pull 拿到新的故事课）就自动导入：素材图、声音存进 storage，故事课存进数据库
#   ./deploy.sh start | stop | restart               控制 systemd 服务
#   ./deploy.sh status                               服务状态 + 监听端口
#   ./deploy.sh logs [行数]                          跟踪日志（默认最近 100 行）
#   ./deploy.sh check                                自检：本机 API、bootstrap 列表、端口、GeoIP 文件
#   ./deploy.sh voice-setup                          安装本地语音服务（编译 Go 程序 + 约 600MB 模型）并注册 systemd 服务
#
# 更新流程（在服务器上编译）：git pull 后 sudo ./deploy.sh install。服务器上要有 Go 1.25+ 和 Node 18+。
#          install 会核对源码指纹（backend/studybridge.src、frontadmin/dist/.build-src，编译时写下）：
#          后端或网页的源码有变化就在服务器上重新编译，没变化就跳过；编译成功才替换产物并重启服务。
#          加 --build 表示不管有没有变化都重新编译。
#          编译在有硬上限的 cgroup 里跑（CPU、内存都封顶，见“编译时的资源上限”），不会把数据库和正在跑的服务挤垮；
#          2 核 4G 也能编完：内存紧时会暂停语音服务、必要时临时加 swap，每 30 秒报一次进度，单步超时自动中止。
#
# 可以用环境变量覆盖：RUN_USER（运行用户，默认 studybridge）、GOARCH（默认 amd64）、TYPECHECK=1（网页构建前做类型检查）
#   编译资源：BUILD_JOBS（并发，默认 CPU 一半、最多 2）、BUILD_CPU（CPU 上限百分比，100 = 一个核；默认 并发×100，且不超过全部核的一半）、
#            BUILD_MEM_MAX（内存上限 MB，默认按每步实测需要量算）、BUILD_RESERVE（至少留给系统的内存 MB，默认 400）、
#            BUILD_TIMEOUT（每步最长秒数，默认 3600）、BUILD_KEEP_VOICE=1（内存紧也不暂停语音服务）、BUILD_TEMP_SWAP=0（不临时加 swap）、
#            BUILD_MIN_FREE（看门狗底线 MB，没有 cgroup 时用）、BUILD_MEM（Go 软上限，如 800MiB）、WEB_MEM（Node 堆上限 MB）
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_TITLE="Study Bridges"
SERVICE="studybridge-api"
RUN_USER="${RUN_USER:-studybridge}"
BACKEND="$ROOT/backend"
WEB="$ROOT/frontadmin"
DIST="$WEB/dist"
KID="$ROOT/web"                                  # 孩子端（复用 frontadmin 的源码和依赖，所以先装好 frontadmin 的依赖）
KID_DIR="kid"                                    # 孩子端放在 dist 里的子目录：网址 /kid/
NEW_DIST="node_modules/.dist-new"                # 网页构建的临时目录（相对 frontadmin）
OLD_DIST="node_modules/.dist-old"
BIN="$BACKEND/studybridge"                       # Linux 二进制（install 时在服务器上编译）
CONF_DIR="$BACKEND/manifest/config"
CONF="$CONF_DIR/config.yaml"                     # 生产配置（不进 git）；没有时从 config.example.yaml 复制一份
UNIT="/etc/systemd/system/$SERVICE.service"
LOG_DIR="$BACKEND/logs"
STORAGE="$BACKEND/storage"
SEED_DIR="$BACKEND/seed/course"                 # 课程库快照（./deploy.sh build course 生成，不进 git）
STORY_DIR="$BACKEND/seed/story"                 # 故事课 + 素材图 + 声音（./deploy.sh build story 生成，进 git）
VOICE="$ROOT/voice"                              # 本地语音服务（sherpa-onnx：朗读 + 克隆家人的声音），可选
VOICE_SERVICE="studybridge-voice"
VOICE_UNIT="/etc/systemd/system/$VOICE_SERVICE.service"
LINE="----------------------------------------------------------------------------------------"

# ---------------------------------------------------------------- 输出
if [ -t 1 ]; then C_OK=$'\e[32m'; C_WARN=$'\e[33m'; C_ERR=$'\e[31m'; C_DIM=$'\e[2m'; C_B=$'\e[1m'; C_0=$'\e[0m'; else C_OK=; C_WARN=; C_ERR=; C_DIM=; C_B=; C_0=; fi
info() { echo "${C_B}==>${C_0} $*"; }
ok()   { echo "  ${C_OK}✔${C_0} $*"; }
warn() { echo "  ${C_WARN}!${C_0} $*"; }
bad()  { echo "  ${C_ERR}✘${C_0} $*"; }
die()  { echo "${C_ERR}错误：${C_0}$*" >&2; exit 1; }

is_linux() { [ "$(uname -s)" = "Linux" ]; }
need_root() { [ "$(id -u)" -eq 0 ] || die "这一步要 root 权限：sudo ./deploy.sh $*"; }
need_systemd() { is_linux && command -v systemctl >/dev/null 2>&1 || die "这台机器没有 systemd（本地开发请用 ./local.sh）"; }

# 低优先级执行：CPU 最低（nice 19），Linux 上磁盘 IO 也放到空闲时（ionice -c3）
low() {
  if command -v ionice >/dev/null 2>&1; then nice -n 19 ionice -c3 "$@"; else nice -n 19 "$@"; fi
}
cpu_count() {
  local n=1
  if command -v nproc >/dev/null 2>&1; then n=$(nproc); elif [ -n "${NUMBER_OF_PROCESSORS:-}" ]; then n=$NUMBER_OF_PROCESSORS; fi
  echo "$n"
}
build_jobs() {
  local n; n=$(( $(cpu_count) / 2 )); [ "$n" -lt 1 ] && n=1; [ "$n" -gt 2 ] && n=2
  echo "${BUILD_JOBS:-$n}"
}

# ---------------------------------------------------------------- 编译时的资源上限
# 目标：编译一定能做完，又不把服务器挤垮（2 核 4G 也行）。
#   CPU：编译放进 cgroup（systemd-run --scope），最多 BUILD_CPU%（默认 = 并发数 × 100%，且不超过全部核数的一半：
#        2 核机器最多用 1 核），另一半始终留给数据库和后端。
#        不用“最低权重 / 空闲级 IO”：那样只要数据库、后端一忙，编译就分不到 CPU 和磁盘，看起来就是卡住不动。
#   内存：按每一步实测要用的量给上限（mem_need）：上限 = min(整机可用 - 留给系统的 BUILD_RESERVE MB, 需要量 + 768)；
#        超过上限只中止编译本身，数据库和服务不受影响。不设 MemoryHigh：它会把编译反复压慢，内存一紧就“卡住不动”。
#        可用内存不够时依次：暂停本地语音服务（约 1.2GB，装完会重新启动）→ 临时加 swap 文件（编完删掉）→ 还不够就不开工。
#   Go 编译器：不生成调试信息（反正 -s -w 会去掉），GOGC=50 + GOMEMLIMIT 让它勤回收：
#        实测单个包编译峰值不到 200MB；链接会用到给它的软上限为止，给 675MiB 时实测约 400MB（不限时 1.3GB 以上）。
#   不会无限挂着：每步最多 BUILD_TIMEOUT 秒（默认 3600）；每 30 秒打印一次进度（用时、编译占用内存、整机可用内存）。
#   网络：连不上 proxy.golang.org / registry.npmjs.org 时这次自动换国内镜像（goproxy.cn / npmmirror）；自己设过的不动。
# 建不了 cgroup（没有 systemd、容器里没权限）时退回：低优先级 + 内存看门狗（整机可用内存低于 BUILD_MIN_FREE MB 就中止编译）。
# 编译失败或被中止时，产物不替换、服务不重启，正在跑的版本照常服务。
LIMIT_READY=0; LIMIT_MODE=low; LIMIT_WATCH=0; SR_BASE=(); SR_MEM=(); SR_USER=0; CPU_QUOTA=0
MEM_CAP=0; MEM_BUDGET=0; GO_SOFT=""; NODE_HEAP=1024; VOICE_PAUSED=0; TMP_SWAP=""; BUILD_SEQ=0; LAST_PEAK=0; NET_READY=0
GO_BUILD_FLAGS=(-trimpath "-gcflags=all=-dwarf=false")
meminfo_mb() { awk -v k="$1:" '$1 == k { print int($2 / 1024); f = 1 } END { if (!f) print 0 }' /proc/meminfo 2>/dev/null || echo 0; }
fmt_secs() { if [ "$1" -ge 60 ]; then echo "$(( $1 / 60 ))分$(( $1 % 60 ))秒"; else echo "$1秒"; fi; }

# 每一步大约要多少内存（MB）：实测峰值再留点余量
mem_need() {
  case "$1" in
    backend-cold) echo 1000 ;;   # 依赖要重新编译（第一次 / 升级依赖 / 升级 Go）：内存和热缓存差不多，只是要编 5 分钟左右
    backend)      echo 900 ;;    # 依赖都在编译缓存里：只编项目代码 + 链接（约 400MB）
    web)          echo 1100 ;;   # vite 8（rolldown）构建峰值约 850MB；npm ci 比这少
    voice)        echo 1000 ;;
    *)            echo 1024 ;;
  esac
}

# CPU 上限，以及这台机器能不能用 cgroup 硬上限（只判断一次）
plan_limits() {
  [ "$LIMIT_READY" = 1 ] && return 0
  LIMIT_READY=1
  local cpus jobs; cpus=$(cpu_count); jobs=$(build_jobs)
  if [ -n "${BUILD_CPU:-}" ]; then CPU_QUOTA=$BUILD_CPU
  else
    local half=$(( cpus * 50 )); [ "$half" -lt 50 ] && half=50
    CPU_QUOTA=$(( jobs * 100 )); [ "$CPU_QUOTA" -gt "$half" ] && CPU_QUOTA=$half
  fi
  if is_linux && command -v systemd-run >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    local scope=(--scope --quiet); [ "$(id -u)" -eq 0 ] || { scope+=(--user); SR_USER=1; }
    if [ -f /sys/fs/cgroup/cgroup.controllers ]; then
      # cgroup v2：真建一个 scope，在里面读回 memory.max，确认上限真的生效（内存控制器没开时 systemd 不报错，但等于没限）
      local got base
      base=("${scope[@]}" --collect -p "CPUQuota=${CPU_QUOTA}%" -p CPUWeight=50 -p IOWeight=50)
      got=$(systemd-run "${base[@]}" -p MemoryMax=256M sh -c 'cat "/sys/fs/cgroup$(sed -n "s/^0:://p" /proc/self/cgroup)/memory.max"' 2>/dev/null || true)
      if [ "$got" = 268435456 ]; then SR_BASE=("${base[@]}"); LIMIT_MODE=cgroup2; fi
    else
      local base=("${scope[@]}" -p "CPUQuota=${CPU_QUOTA}%" -p CPUShares=512)
      if systemd-run "${base[@]}" -p MemoryLimit=256M true >/dev/null 2>&1; then SR_BASE=("${base[@]}"); LIMIT_MODE=cgroup1; LIMIT_WATCH=1; fi
    fi
  fi
  if [ "$LIMIT_MODE" = low ] && is_linux && [ "$(meminfo_mb MemTotal)" -gt 0 ]; then LIMIT_WATCH=1; fi
  local how
  case "$LIMIT_MODE/$LIMIT_WATCH" in
    cgroup2/0) how="cgroup 硬上限" ;;
    cgroup1/1) how="cgroup 上限（老版本 systemd）+ 内存看门狗" ;;
    low/1)     how="${C_WARN}建不了 cgroup${C_0}：低优先级 + 内存看门狗（整机可用内存低于 $(min_free_mb)MB 就中止编译）" ;;
    *)         how="${C_WARN}没有硬上限${C_0}，只降低优先级" ;;
  esac
  info "编译资源：CPU 最多 ${CPU_QUOTA}%（共 ${cpus} 核，并发 ${jobs}），每步最长 $(fmt_secs "${BUILD_TIMEOUT:-3600}")；$how"
  return 0
}

min_free_mb() {   # 看门狗的底线：默认整机内存的 5%，至少 200MB
  local t; t=$(meminfo_mb MemTotal); t=$(( t * 5 / 100 )); [ "$t" -lt 200 ] && t=200
  echo "${BUILD_MIN_FREE:-$t}"
}

# ensure_memory 步骤：按这一步要用的内存定上限；不够就先腾内存，实在不够就不开工
ensure_memory() {
  plan_limits
  local step="$1" need; need=$(mem_need "$step")
  if ! is_linux; then
    MEM_CAP=${BUILD_MEM_MAX:-$(( need + 768 ))}; MEM_BUDGET=$MEM_CAP; SR_MEM=(); set_soft_limits "$need"; return 0
  fi
  local reserve=${BUILD_RESERVE:-400} avail cap swap_free
  avail=$(meminfo_mb MemAvailable); cap=$(( avail - reserve ))
  if [ -z "${BUILD_MEM_MAX:-}" ] && [ "$cap" -lt "$need" ] && pause_voice; then
    avail=$(meminfo_mb MemAvailable); cap=$(( avail - reserve ))
  fi
  swap_free=$(meminfo_mb SwapFree)
  if [ -z "${BUILD_MEM_MAX:-}" ] && [ $(( cap + swap_free )) -lt "$need" ] && add_temp_swap $(( need - cap - swap_free )); then
    swap_free=$(meminfo_mb SwapFree)
  fi
  if [ -n "${BUILD_MEM_MAX:-}" ]; then
    MEM_CAP=$BUILD_MEM_MAX
  else
    if [ $(( cap + swap_free )) -lt "$need" ]; then
      die "内存不够编译：这一步约需 ${need}MB，整机可用 ${avail}MB（留给系统 ${reserve}MB）、swap 可用 ${swap_free}MB。
      正在跑的服务没有动。可以：停掉暂时不用的程序；或加 swap（fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile）；
      确实要硬编就自己给上限：BUILD_MEM_MAX=${need} sudo ./deploy.sh install"
    fi
    MEM_CAP=$(( need + 768 )); [ "$MEM_CAP" -gt "$cap" ] && MEM_CAP=$cap
    [ "$MEM_CAP" -lt 256 ] && MEM_CAP=256
  fi
  # 内存不够的部分用 swap 补（只有缺的那部分，至少 256MB）；编译能用的总量 = 内存上限 + swap 额度
  local swap_allow=$(( need - MEM_CAP )); [ "$swap_allow" -lt 256 ] && swap_allow=256
  [ "$swap_allow" -gt "$swap_free" ] && swap_allow=$swap_free
  MEM_BUDGET=$(( MEM_CAP + swap_allow ))
  case "$LIMIT_MODE" in
    cgroup2) SR_MEM=(-p "MemoryMax=${MEM_CAP}M" -p "MemorySwapMax=${swap_allow}M") ;;
    cgroup1) SR_MEM=(-p "MemoryLimit=${MEM_CAP}M") ;;
    *)       SR_MEM=() ;;
  esac
  set_soft_limits "$need"
  local extra=""; [ "$swap_allow" -gt 0 ] && extra=" + swap ${swap_allow}MB"
  info "内存：这一步约需 ${need}MB，上限 ${MEM_CAP}MB${extra}（整机可用 ${avail}MB，swap 剩 ${swap_free}MB）"
}

# 进程自己的软上限：按“需要量”和“能给的总量”里小的那个算，比硬上限低，尽量自己回收而不是被强行中止
set_soft_limits() {
  local need="$1" base; base=$need; [ "$MEM_BUDGET" -gt 0 ] && [ "$MEM_BUDGET" -lt "$base" ] && base=$MEM_BUDGET
  GO_SOFT="${BUILD_MEM:-$(( base * 75 / 100 ))MiB}"
  NODE_HEAP=${WEB_MEM:-$(( base - 300 ))}
  [ "$NODE_HEAP" -lt 512 ] && NODE_HEAP=512
  [ "$NODE_HEAP" -gt 2048 ] && NODE_HEAP=2048
  return 0
}

# 内存紧时先把本地语音服务停一下（两个模型约 1.2GB），装完由 start_voice_service / 退出清理重新启动
pause_voice() {
  [ "${BUILD_KEEP_VOICE:-0}" = 1 ] && return 1
  [ "$VOICE_PAUSED" = 1 ] && return 1
  [ "$(id -u)" -eq 0 ] && command -v systemctl >/dev/null 2>&1 || return 1
  systemctl is-active --quiet "$VOICE_SERVICE" 2>/dev/null || return 1
  warn "内存紧：先暂停本地语音服务（约 1.2GB）腾给编译，装完会重新启动；这期间朗读用浏览器语音（不想暂停：BUILD_KEEP_VOICE=1）"
  systemctl stop "$VOICE_SERVICE" || return 1
  VOICE_PAUSED=1; sleep 2
}
resume_voice() {
  [ "$VOICE_PAUSED" = 1 ] || return 0
  VOICE_PAUSED=0
  if systemctl start "$VOICE_SERVICE" >/dev/null 2>&1; then ok "已恢复 $VOICE_SERVICE"; else warn "$VOICE_SERVICE 没能重新启动：sudo systemctl start $VOICE_SERVICE"; fi
}

# 内存 + 现有 swap 还不够时，临时加一个 swap 文件（编译完删掉）；BUILD_TEMP_SWAP=0 关掉
add_temp_swap() {
  [ "${BUILD_TEMP_SWAP:-1}" = 1 ] && [ -z "$TMP_SWAP" ] || return 1
  [ "$(id -u)" -eq 0 ] && command -v mkswap >/dev/null 2>&1 && command -v swapon >/dev/null 2>&1 || return 1
  local mb=$(( ($1 + 256 + 511) / 512 * 512 )); [ "$mb" -lt 1024 ] && mb=1024
  local f=/var/tmp/studybridge-build.swap free
  free=$(df -Pm /var/tmp 2>/dev/null | awk 'NR == 2 { print $4 }')
  if [ "${free:-0}" -lt $(( mb + 1024 )) ]; then warn "磁盘只剩 ${free:-?}MB，不够临时加 ${mb}MB swap"; return 1; fi
  info "内存不够，临时加 ${mb}MB swap 文件 $f（编译完自动删掉）"
  local how
  for how in fallocate dd; do      # 有的文件系统不能用 fallocate 出来的文件做 swap，失败了用 dd 再来一次
    rm -f "$f"
    if [ "$how" = fallocate ]; then fallocate -l "${mb}M" "$f" 2>/dev/null || continue
    else dd if=/dev/zero of="$f" bs=1M count="$mb" status=none 2>/dev/null || continue; fi
    chmod 600 "$f"
    if mkswap "$f" >/dev/null 2>&1 && swapon "$f" 2>/dev/null; then TMP_SWAP=$f; return 0; fi
  done
  rm -f "$f"; warn "临时 swap 加不上（文件系统不支持？）"; return 1
}
remove_temp_swap() {
  [ -n "$TMP_SWAP" ] || return 0
  swapoff "$TMP_SWAP" 2>/dev/null || true
  rm -f "$TMP_SWAP"; ok "已删除临时 swap 文件"; TMP_SWAP=""
}

# 退出时（正常结束、出错、Ctrl-C）收尾：删临时 swap、恢复被暂停的语音服务
build_cleanup() { remove_temp_swap; resume_voice; }

# 连不上官方源时，这次改用国内镜像（只在没自己设置过时）
pick_mirrors() {
  [ "$NET_READY" = 1 ] && return 0
  NET_READY=1
  command -v curl >/dev/null 2>&1 || return 0
  if [ -z "${GOPROXY:-}" ] && command -v go >/dev/null 2>&1 && [ "$(go env GOPROXY 2>/dev/null)" = "https://proxy.golang.org,direct" ] && \
     ! curl -fsS -m 8 -o /dev/null https://proxy.golang.org/golang.org/x/text/@v/list 2>/dev/null; then
    export GOPROXY=https://goproxy.cn,direct
    warn "连不上 proxy.golang.org，这次用国内镜像 GOPROXY=$GOPROXY"
  fi
  if [ -z "${npm_config_registry:-}${NPM_CONFIG_REGISTRY:-}" ] && command -v npm >/dev/null 2>&1 && \
     npm config get registry 2>/dev/null | grep -qx 'https://registry.npmjs.org/\?' && \
     ! curl -fsS -m 8 -o /dev/null https://registry.npmjs.org/vue/latest 2>/dev/null; then
    export npm_config_registry=https://registry.npmmirror.com/
    warn "连不上 registry.npmjs.org，这次用国内镜像 $npm_config_registry"
  fi
  return 0
}

# limited 命令...：在资源上限里跑编译命令（命令必须是程序，不能是 shell 函数；先调 ensure_memory 定内存上限）
limited() {
  plan_limits
  local jobs; jobs=$(build_jobs)
  BUILD_SEQ=$(( BUILD_SEQ + 1 ))
  local unit="studybridge-build-$$-$BUILD_SEQ"
  local cmd=(env GOMAXPROCS="$jobs" UV_THREADPOOL_SIZE="$jobs" RAYON_NUM_THREADS="$jobs" nice -n 10)
  command -v ionice >/dev/null 2>&1 && cmd+=(ionice -c2 -n7)
  command -v timeout >/dev/null 2>&1 && cmd+=(timeout -k 30 "${BUILD_TIMEOUT:-3600}")
  case "$LIMIT_MODE" in cgroup*) cmd=(systemd-run --unit="$unit" "${SR_BASE[@]}" ${SR_MEM[@]+"${SR_MEM[@]}"} "${cmd[@]}") ;; esac
  local rc=0
  supervise "$unit" "${cmd[@]}" "$@" || rc=$?
  [ "$rc" = 0 ] && return 0
  if [ "$rc" = 99 ]; then
    bad "整机可用内存低于 $(min_free_mb)MB，看门狗中止了编译（服务器上其它程序不受影响）。加 swap 或在业务低峰时再来"
  elif [ "$rc" = 124 ]; then
    bad "超过 $(fmt_secs "${BUILD_TIMEOUT:-3600}") 还没编完，已中止。看上面最后的输出停在哪一步：下载依赖慢可以设 GOPROXY / npm registry 镜像，机器太忙就换个时间，或 BUILD_TIMEOUT 调大"
  elif [ "$MEM_BUDGET" -gt 0 ] && [ $(( LAST_PEAK * 100 )) -ge $(( MEM_CAP * 90 )) ]; then
    bad "编译用的内存到了上限（${LAST_PEAK}MB / ${MEM_CAP}MB），被中止（服务器上其它程序不受影响）。加 swap、或用 BUILD_MEM_MAX 调大上限后再来"
  fi
  return "$rc"
}

unit_mem_mb() {   # cgroup 里编译当前占用的内存（MB）；拿不到就 0
  case "$LIMIT_MODE" in cgroup*) ;; *) echo 0; return ;; esac
  local v; v=$(systemctl $([ "$SR_USER" = 1 ] && echo --user) show -p MemoryCurrent --value "$1.scope" 2>/dev/null || true)
  case "$v" in ''|*[!0-9]*) echo 0 ;; *) echo $(( v / 1048576 )) ;; esac
}

# 中止整组编译进程：timeout 自己是进程组组长，向整组发信号；cgroup 里再用 systemctl kill 兜底
stop_tree() {
  local pid="$1" unit="$2" i
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$pid" 2>/dev/null || return 0; sleep 1; done
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  case "$LIMIT_MODE" in cgroup*) systemctl $([ "$SR_USER" = 1 ] && echo --user) kill --signal=KILL "$unit.scope" 2>/dev/null || true ;; esac
}

# 跑编译命令：后台执行，每秒看一次（看门狗），每 30 秒报一次进度；Ctrl-C 时把整组编译进程一起停掉
supervise() {
  local unit="$1"; shift
  local floor=0; [ "$LIMIT_WATCH" = 1 ] && floor=$(min_free_mb)
  "$@" &
  local pid=$! rc=0 killed=0 t=0 peak=0 cur=0
  trap 'stop_tree '"$pid"' '"$unit"'' INT TERM
  while kill -0 "$pid" 2>/dev/null; do
    sleep 1; t=$(( t + 1 ))
    if [ "$floor" -gt 0 ] && [ "$(meminfo_mb MemAvailable)" -lt "$floor" ]; then killed=1; stop_tree "$pid" "$unit"; break; fi
    if [ $(( t % 5 )) -eq 0 ]; then cur=$(unit_mem_mb "$unit"); [ "$cur" -gt "$peak" ] && peak=$cur; fi
    if [ $(( t % 30 )) -eq 0 ]; then
      local used=""; [ "$cur" -gt 0 ] && used="，编译占用内存 ${cur}MB / 上限 ${MEM_CAP}MB"
      local free=""; is_linux && free="，整机可用内存 $(meminfo_mb MemAvailable)MB"
      echo "  ${C_DIM}… 还在编译，已用 $(fmt_secs "$t")${used}${free}${C_0}"
    fi
  done
  wait "$pid" || rc=$?
  trap - INT TERM
  LAST_PEAK=$peak
  [ "$killed" = 1 ] && return 99
  return "$rc"
}

# 同一时间只允许一个编译 / 安装（两个一起跑，资源上限就翻倍了）；顺便登记退出时的收尾
take_lock() {
  trap build_cleanup EXIT
  command -v flock >/dev/null 2>&1 || return 0
  local f="${TMPDIR:-/tmp}/studybridge-deploy.lock"
  exec 9>"$f"
  flock -n 9 || die "另一个 deploy.sh 正在编译 / 安装（锁文件 $f），等它结束再运行"
}

# 配置里的端口（server.address，如 ":8005"）
conf_file() { if [ -f "$CONF" ]; then echo "$CONF"; else echo "$CONF_DIR/config.example.yaml"; fi; }
api_port() {
  local p
  p=$(sed -n '/^server:/,/^[^[:space:]#]/p' "$(conf_file)" | grep -m1 -E '^[[:space:]]+address:' | sed -E 's/.*:([0-9]+)["'\'']?[[:space:]]*$/\1/')
  echo "${p:-8005}"
}

# ---------------------------------------------------------------- 源码指纹
# 编译时把“用哪份源码编的”记下来（后端：backend/studybridge.src；网页：dist/.build-src），
# install 时重新算一遍，对不上就说明 git pull 来了新代码而产物还是旧的，需要重新编译。
# 按文件内容算（不看修改时间），.gitattributes 统一了 LF，Windows 本地和 Linux 服务器算出来一致。
BIN_STAMP="$BIN.src"
WEB_STAMP_NAME=".build-src"
sha_cmd() { if command -v sha1sum >/dev/null 2>&1; then echo sha1sum; else echo "shasum -a 1"; fi; }
tree_hash() {   # tree_hash 目录 find条件...（以 -print0 结尾）：目录下符合条件的文件（相对路径 + 内容）合成一个指纹
  local dir="$1"; shift
  local sha; sha=$(sha_cmd)
  ( cd "$dir" && find . "$@" | LC_ALL=C sort -z | xargs -0 $sha | $sha | cut -c1-40 )
}
backend_src_hash() {   # Go 源码 + go.mod/go.sum + 编进二进制的 manifest（sql / data / hanzi；config 是运行时读的，不算）
  echo "linux/${GOARCH:-amd64}:$(tree_hash "$BACKEND" \
    \( -path ./storage -o -path ./logs -o -path ./seed -o -path ./manifest/config -o -name node_modules -o -name .git \) -prune \
    -o -type f \( -name '*.go' -o -name go.mod -o -name go.sum -o -path './manifest/*' \) -print0)"
}
web_dir_hash() {       # 网页源码 + 依赖清单 + 构建配置 + 生产环境变量（.env.local 是本机开发用的，生产构建里被 .env.production 盖掉，不算）
  tree_hash "$1" \
    \( -path ./node_modules -o -path ./dist -o -path ./scripts \) -prune \
    -o -type f \( -path './src/*' -o -path './public/*' -o -name index.html -o -name package.json -o -name package-lock.json \
                  -o -name 'vite.config.*' -o -name 'tsconfig*.json' -o -name .env -o -name .env.production -o -name .env.production.local \) -print0
}
web_src_hash() {       # 后台和孩子端合在一起：任何一边改了都重新构建（孩子端也用后台的源码）
  if [ -d "$KID" ]; then echo "$(web_dir_hash "$WEB")+kid:$(web_dir_hash "$KID")"; else web_dir_hash "$WEB"; fi
}
# 产物和源码对得上返回 0；对不上（或没有指纹记录）返回 1
backend_fresh() { [ -f "$BIN_STAMP" ] && [ "$(cat "$BIN_STAMP")" = "$(backend_src_hash)" ]; }
web_fresh()     {   # 孩子端目录在、产物里却没有 kid/（比如被手动删了）也算不新
  [ -f "$DIST/$WEB_STAMP_NAME" ] && [ "$(cat "$DIST/$WEB_STAMP_NAME")" = "$(web_src_hash)" ] &&     { [ ! -d "$KID" ] || { [ -f "$DIST/$KID_DIR/version.json" ] && cmp -s "$DIST/$KID_DIR/version.json" "$KID/dist/version.json"; }; }
}

# ---------------------------------------------------------------- 编译
build_backend() {
  command -v go >/dev/null 2>&1 || die "没有找到 go（服务器上编译后端需要 Go 1.25+）"
  local jobs; jobs=$(build_jobs)
  local arch="${GOARCH:-amd64}"
  local stamp; stamp=$(backend_src_hash)       # 编译前记下源码指纹：编译过程中源码再变，下次 install 还能发现
  info "编译后端（Linux/$arch，并发 $jobs）"
  plan_limits; pick_mirrors
  # 依赖包要不要重新编译（第一次编译 / 升级了依赖或 Go）：要的话编译时间长得多；只改了项目代码时依赖都在编译缓存里
  local step=backend stale
  if stale=$(cd "$BACKEND" && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" nice -n 10 go list -deps "${GO_BUILD_FLAGS[@]}" \
              -f '{{if and .Stale .Module}}{{if not .Module.Main}}{{.ImportPath}}{{end}}{{end}}' .); then   # 要下载依赖时 go 会打印 go: downloading
    if [ -n "$stale" ]; then step=backend-cold; info "有 $(echo "$stale" | wc -l) 个依赖包要编译（之后会进编译缓存，下次就快了）"; fi
  else
    step=backend-cold
  fi
  ensure_memory "$step"
  ( cd "$BACKEND" && \
    CGO_ENABLED=0 GOOS=linux GOARCH="$arch" GOMEMLIMIT="$GO_SOFT" GOGC=50 \
    limited go build -p "$jobs" "${GO_BUILD_FLAGS[@]}" -ldflags "-s -w" -o "$BIN.new" . )
  mv -f "$BIN.new" "$BIN"          # 先编到临时文件再替换：正在跑的服务不受影响，重启后用新的
  chmod 755 "$BIN" 2>/dev/null || true
  echo "$stamp" > "$BIN_STAMP"
  ok "后端：$BIN（$(du -h "$BIN" | cut -f1)）"
}

build_web() {
  command -v node >/dev/null 2>&1 || die "没有找到 node（网页构建需要 Node 18+）"
  local stamp; stamp=$(web_src_hash)
  info "构建网页"
  plan_limits; pick_mirrors
  ensure_memory web
  export NODE_OPTIONS="--max-old-space-size=$NODE_HEAP"
  cd "$WEB"
  # 没装依赖，或 package.json / package-lock.json 比上次安装新（git pull 加了新依赖）：重新安装
  if [ ! -d node_modules ] || [ package.json -nt node_modules/.package-lock.json ] || \
     { [ -f package-lock.json ] && [ package-lock.json -nt node_modules/.package-lock.json ]; }; then
    info "安装网页依赖"
    # --maxsockets 4：少开并发下载，安装时内存和 CPU 都更平稳
    if [ -f package-lock.json ]; then limited npm ci --no-audit --no-fund --maxsockets=4
    else limited npm install --no-audit --no-fund --maxsockets=4; fi
  fi
  if [ "${TYPECHECK:-0}" = "1" ]; then limited node node_modules/vue-tsc/bin/vue-tsc.js --noEmit; fi
  # 先构建到临时目录，成功了再换掉 dist：构建过程中网站照常访问。
  # 临时目录放在 node_modules 下：开发服务器不监视那里（被监视的目录在 Windows 上改不了名）
  rm -rf "$NEW_DIST"
  limited node node_modules/vite/bin/vite.js build --mode production --outDir "$NEW_DIST" --emptyOutDir
  if [ -d "$KID" ]; then build_kid; fi
  echo "$stamp" > "$NEW_DIST/$WEB_STAMP_NAME"     # 指纹跟着 dist 一起换上去
  swap_dist
  cd "$ROOT"
  ok "网页：$DIST（$(du -sh "$DIST" | cut -f1)）"
}

# 孩子端：构建到 frontadmin 临时产物目录的 kid/ 下，和后台一起换上去（孩子端用相对路径，接口走同一个域名的 /admin）
build_kid() {
  info "构建孩子端（$KID_DIR/）"
  local out="$WEB/$NEW_DIST/$KID_DIR"
  ( cd "$KID"
    if [ ! -d node_modules ] || [ package.json -nt node_modules/.package-lock.json ] || \
       { [ -f package-lock.json ] && [ package-lock.json -nt node_modules/.package-lock.json ]; }; then
      info "安装孩子端依赖"
      if [ -f package-lock.json ]; then limited npm ci --no-audit --no-fund --maxsockets=4
      else limited npm install --no-audit --no-fund --maxsockets=4; fi
    fi
    limited node node_modules/vite/bin/vite.js build --mode production --outDir "$out" --emptyOutDir )
  [ -f "$out/index.html" ] || die "孩子端构建完没有 index.html"
  # 孩子端单独的站点（Nginx 指到 web/dist，和在 web 目录 npm run build 一样）：也换成这次构建的
  local kd="$KID/dist" ktmp="$KID/node_modules/.dist-new"
  rm -rf "$ktmp" "$kd.old"
  cp -r "$out" "$ktmp"
  if [ -d "$kd" ]; then mv "$kd" "$kd.old" 2>/dev/null || rm -rf "$kd"; fi
  if mv "$ktmp" "$kd" 2>/dev/null || { mkdir -p "$kd" && cp -r "$ktmp"/. "$kd"/ && rm -rf "$ktmp"; }; then
    rm -rf "$kd.old"
  else
    rm -rf "$kd"; [ -d "$kd.old" ] && mv "$kd.old" "$kd"
    die "替换 $kd 失败，已恢复原来的"
  fi
  # 版本号：孩子端打开时拿它和自己比，不一样就自动换成新版本（iPad 缓存了旧页面也能换上）
  ok "孩子端：版本 $(sed 's/[^0-9]//g' "$out/version.json" 2>/dev/null)（$kd，以及后台网址 /$KID_DIR/）"
}

# 用新构建的 .dist-new 换掉 dist：mv 失败（Windows 上刚写完的目录常被杀毒 / 索引短暂占用）就重试，再不行改成复制；
# 无论哪一步失败都把原来的 dist 放回去
swap_dist() {
  rm -rf "$OLD_DIST"
  if [ -d dist ] && ! mv dist "$OLD_DIST" 2>/dev/null; then
    rm -rf dist/* 2>/dev/null; cp -r "$NEW_DIST"/. dist/ && rm -rf "$NEW_DIST" && return 0
    die "替换 dist 失败（目录被占用）"
  fi
  local i
  for i in 1 2 3 4 5; do
    if mv "$NEW_DIST" dist 2>/dev/null; then rm -rf "$OLD_DIST"; return 0; fi
    sleep 1
  done
  if mkdir -p dist && cp -r "$NEW_DIST"/. dist/; then rm -rf "$NEW_DIST" "$OLD_DIST"; return 0; fi
  rm -rf dist; [ -d "$OLD_DIST" ] && mv "$OLD_DIST" dist
  die "替换 dist 失败，已恢复原来的 dist"
}

cmd_build() {
  take_lock
  case "${1:-all}" in
    all) build_backend; build_web ;;
    backend) build_backend ;;
    web|frontadmin) build_web ;;
    course) build_course ;;
    story) build_story ;;
    *) die "build 只认 all | backend | web | frontadmin | course | story" ;;
  esac
}

# ---------------------------------------------------------------- 课程库快照
# 本机：./deploy.sh build course 把本机数据库里的平台课程库（教材 / 单元 / 课 / 知识点、电子课本 PDF、已整理好的学习页）
#       导出到 backend/seed/course（不进 git：PDF 有版权、体积大），连同二进制、网页一起传到服务器
# 服务器：install 默认不处理课程库；sudo ./deploy.sh install --course 才导入（替换平台教材，家庭自己导入的不动）
build_course() {
  info "导出课程库（本机数据库里的平台教材、电子课本 PDF、已整理好的学习页）→ $SEED_DIR"
  [ -f "$CONF" ] || die "没有 $CONF：课程库从本机数据库导出，要先有本机配置"
  command -v go >/dev/null 2>&1 || die "没有找到 go：导出课程库要用本机的 Go 编一个小工具"
  local tool="$BACKEND/.course-tool"
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) tool="$tool.exe" ;; esac
  # 编本机能运行的版本（不要沿用交叉编译 Linux 的 GOOS / GOARCH）
  ensure_memory backend-cold
  ( cd "$BACKEND" && GOOS= GOARCH= CGO_ENABLED=0 GOMEMLIMIT="$GO_SOFT" limited go build -p "$(build_jobs)" -o "$tool" . ) || die "编译导出工具失败"
  if ! ( cd "$BACKEND" && low "$tool" course export "$SEED_DIR" ); then
    rm -f "$tool"; die "导出课程库失败，看上面的错误"
  fi
  rm -f "$tool"
  ok "课程库已导出：$SEED_DIR（$(du -sh "$SEED_DIR" 2>/dev/null | cut -f1)），上传服务器时连同这个目录一起传"
}

seed_course() {   # 只在 install --course 时调用：用传上来的 backend/seed/course 替换服务器上的平台课程库
  local ver cur
  [ -f "$SEED_DIR/course.json" ] || die "没有课程库包 $SEED_DIR：先在本地 ./deploy.sh build course，再把 backend/seed/course 传上来"
  ver=$(tr -d ' \r\n' < "$SEED_DIR/VERSION" 2>/dev/null || true)
  cur=$(tr -d ' \r\n' < "$STORAGE/.course-version" 2>/dev/null || true)
  info "导入课程库（版本 $ver${cur:+，服务器上原来是 $cur}）：替换服务器上的平台教材和平台电子课本；家庭自己导入的教材、上传的课本不动"
  chmod -R a+rX "$SEED_DIR"
  if ! ( cd "$BACKEND" && runuser -u "$RUN_USER" -- "$BIN" course import "$SEED_DIR" ); then
    die "课程库导入失败（服务器上的课程库没有改动），看上面的错误"
  fi
  ok "课程库已导入（版本 $ver）"
}

# ---------------------------------------------------------------- 故事课（随 git 上线）
# 本机：./deploy.sh build story 把确认过的故事课、用到的素材图、提前合成的声音导出到 backend/seed/story，然后提交推送
# 服务器：git pull 后 sudo ./deploy.sh install，目录有变化就导入（图和声音存进 storage/media，故事课存进数据库）
build_story() {
  info "导出故事课（确认过的故事课 + 素材图 + 声音）→ $STORY_DIR"
  [ -f "$CONF" ] || die "没有 $CONF：故事课从本机数据库导出，要先有本机配置"
  command -v go >/dev/null 2>&1 || die "没有找到 go：导出故事课要用本机的 Go 编一个小工具"
  local tool="$BACKEND/.course-tool"
  case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) tool="$tool.exe" ;; esac
  ensure_memory backend-cold
  ( cd "$BACKEND" && GOOS= GOARCH= CGO_ENABLED=0 GOMEMLIMIT="$GO_SOFT" limited go build -p "$(build_jobs)" -o "$tool" . ) || die "编译导出工具失败"
  if ! ( cd "$BACKEND" && low "$tool" story export "$STORY_DIR" ); then
    rm -f "$tool"; die "导出故事课失败，看上面的错误"
  fi
  rm -f "$tool"
  ok "故事课已导出：$STORY_DIR（$(du -sh "$STORY_DIR" 2>/dev/null | cut -f1)）"
  echo "    接着：git add backend/seed/story && git commit && git push；服务器上 git pull && sudo ./deploy.sh install"
}

story_version() {   # 故事课目录的指纹：故事课文件的内容 + 图和声音的文件名（图、声音按内容命名）
  ( cd "$STORY_DIR" && { cat books/*.json; ls art voice; } 2>/dev/null ) | sha1sum | cut -c1-16
}

seed_story() {   # install 时调用：backend/seed/story 和上次导入的不一样就导入
  local ver cur
  ls "$STORY_DIR"/books/*.json >/dev/null 2>&1 || return 0
  ver=$(story_version)
  cur=$(tr -d ' \r\n' < "$STORAGE/.story-version" 2>/dev/null || true)
  if [ "$ver" = "$cur" ]; then ok "故事课没有变化（$ver），不用导入"; return 0; fi
  info "导入故事课（git 里的 backend/seed/story）：素材图、声音存进 storage，故事课存进数据库"
  chmod -R a+rX "$STORY_DIR"
  if ! ( cd "$BACKEND" && runuser -u "$RUN_USER" -- "$BIN" story import "$STORY_DIR" ); then
    warn "故事课导入失败（看上面的错误），修好后再 sudo ./deploy.sh install"; return 0
  fi
  echo "$ver" > "$STORAGE/.story-version"
  ok "故事课已导入（$ver）"
}

# ---------------------------------------------------------------- Nginx：有没有托管网页、上传上限
# 以 nginx -T（Nginx 实际加载的全部配置，含 include 进来的文件）为准；拿不到（没装、没权限）再退回去搜常见目录
nginx_bin() {
  local b
  for b in "$(command -v nginx 2>/dev/null || true)" /www/server/nginx/sbin/nginx /usr/sbin/nginx /usr/local/nginx/sbin/nginx /usr/local/openresty/nginx/sbin/nginx; do
    [ -n "$b" ] && [ -x "$b" ] && { echo "$b"; return 0; }
  done
  return 1
}
NGINX_DUMP_DONE=0
NGINX_DUMP=""
nginx_dump() {   # 缓存一次
  if [ "$NGINX_DUMP_DONE" = 0 ]; then
    NGINX_DUMP_DONE=1
    local b; b=$(nginx_bin) && NGINX_DUMP=$("$b" -T 2>/dev/null || true)
  fi
  printf '%s' "$NGINX_DUMP"
}
# 网页目录的几种写法：原样、解析掉软链接后的真实路径
dist_paths() {
  echo "$DIST"
  # 孩子端单独的站点（Nginx 指到 web/dist）
  [ -d "$KID" ] && echo "$KID/dist"
  local real; real=$(readlink -f "$DIST" 2>/dev/null || true)
  [ -n "$real" ] && [ "$real" != "$DIST" ] && echo "$real"
  return 0
}
# 逐个 server 块看：块里出现网页目录的，输出 “SERVER <client_max_body_size 或 none>”；server 块外（http 块）的上限输出 “HTTP <值>”
nginx_scan() {
  # 按 Nginx 的规则算上传接口（/admin/...）实际用的 client_max_body_size：
  #   location /admin/ 里写的 > server 块里写的 > http 块里写的 > 默认 1m
  #   （站点没有单独的 /admin/ location 时，location / 里写的也算，因为请求会落到它）
  # 每个托管网页的 server 块输出一行：SERVER <值> <在哪设置的>
  local d; d=$(dist_paths | tr '\n' '|')
  awk -v dists="$d" '
    BEGIN { n = split(dists, ds, "|"); nb = 0 }
    function hit(s,   i) { for (i = 1; i <= n; i++) if (ds[i] != "" && index(s, ds[i])) return 1; return 0 }
    function size(s,   v) {
      if (match(s, /client_max_body_size[ \t]+"?[0-9]+[kKmMgG]?/)) { v = substr(s, RSTART, RLENGTH); sub(/client_max_body_size[ \t]+"?/, "", v); return v }
      return ""
    }
    /^# configuration file / { depth = 0; ins = 0; pend = 0; fl = 0; file = $4; sub(/:$/, "", file); next }
    {
      fl++; raw = $0; sub(/\r$/, "", raw); line = raw; sub(/#.*/, "", line)
      # “server {” 在同一行，或者宝塔那样 “server” 一行、“{” 下一行
      if (!ins && (line ~ /(^|[ \t;{}])server[ \t]*\{/ || (pend && line ~ /^[ \t]*\{/))) {
        ins = 1; sd = depth; found = 0; sv = ""; av = ""; rv = ""; svw = ""; avw = ""; rvw = ""; hasadmin = 0; loc = ""; locd = -1; lopen = 0
      }
      pend = (!ins && line ~ /(^|[ \t;{}])server[ \t]*$/)
      if (ins) {
        if (hit(line)) found = 1
        # server 块下一层的 location（“{” 可能在下一行）
        if (loc == "" && depth == sd + 1 && line ~ /(^|[ \t;{}])location[ \t]/) {
          loc = line; locd = depth; lopen = 0
          if (loc ~ /\/admin/) hasadmin = 1
        }
        v = size(line)
        if (v != "") {
          l = loc; sub(/^[ \t]+/, "", l); sub(/[ \t]*\{.*$/, "", l); gsub(/[ \t]+/, " ", l)
          where = file " 第 " fl " 行，" (loc == "" ? "server 块" : l " 里")
          if (loc != "" && loc ~ /\/admin/) { av = v; avw = where }
          else if (loc != "" && loc ~ /location[ \t]+(\^~[ \t]+|=[ \t]*)?\/[ \t]*(\{|$)/) { rv = v; rvw = where }
          else if (loc == "" && depth == sd + 1) { sv = v; svw = where }
        }
      } else if ((v = size(line)) != "") { http = v; httpw = file " 第 " fl " 行，http 块" }
      o = gsub(/\{/, "{", line); c = gsub(/\}/, "}", line); depth += o - c
      if (ins && loc != "") {
        if (depth > locd) lopen = 1
        else if (lopen || c > 0) { loc = ""; lopen = 0 }
      }
      if (ins && depth <= sd) {
        if (found) { nb++; bsv[nb] = sv; bsw[nb] = svw; bav[nb] = av; baw[nb] = avw; brv[nb] = rv; brw[nb] = rvw; bha[nb] = hasadmin }
        ins = 0
      }
    }
    END {
      for (i = 1; i <= nb; i++) {
        if (bav[i] != "") print "SERVER", bav[i], baw[i]
        else if (!bha[i] && brv[i] != "") print "SERVER", brv[i], brw[i]
        else if (bsv[i] != "") print "SERVER", bsv[i], bsw[i]
        else if (http != "") print "SERVER", http, httpw
        else print "SERVER", "1m", "-"
      }
    }'
}
# 退回方案：nginx -T 拿不到时，把常见目录里的配置文件拼起来（-R 跟着软链接走）
nginx_files_dump() {
  local f
  for f in $(grep -RlsF -e "$DIST" $(dist_paths | sed "s|^|-e |") /etc/nginx /www/server/panel/vhost/nginx /www/server/nginx/conf /usr/local/nginx/conf 2>/dev/null | sort -u); do
    echo "# configuration file $f:"; cat "$f"
  done
  for f in /www/server/nginx/conf/nginx.conf /etc/nginx/nginx.conf /usr/local/nginx/conf/nginx.conf; do
    [ -f "$f" ] && { echo "# configuration file $f:"; cat "$f"; }
  done
  return 0
}
nginx_scan_result() {
  local dump; dump=$(nginx_dump)
  if [ -n "$dump" ]; then printf '%s\n' "$dump" | nginx_scan
  else nginx_files_dump | nginx_scan; fi
}
nginx_hosted() {
  nginx_scan_result | grep -q '^SERVER '
}
to_mb() {   # 50m / 600M / 1g / 1024k / 1048576 → MB
  local v; v=$(echo "$1" | tr 'A-Z' 'a-z')
  case "$v" in
    *g) echo $(( ${v%g} * 1024 )) ;;
    *m) echo "${v%m}" ;;
    *k) echo $(( ${v%k} / 1024 )) ;;
    0) echo 999999 ;;     # 0 表示不限制
    *) echo $(( v / 1048576 )) ;;
  esac
}
nginx_body() {   # 输出 “<MB> <在哪设置的>”；有多个托管网页的 server 块（如 80 / 443 分开写）取最大的
  local kind v where mb best=0 bestw=""
  while read -r kind v where; do
    [ "$kind" = "SERVER" ] || continue
    mb=$(to_mb "$v")
    if [ "$mb" -gt "$best" ]; then
      best=$mb
      if [ "$where" = "-" ]; then bestw="没有设置 client_max_body_size，按 Nginx 默认 1m"; else bestw="client_max_body_size $v，在 $where"; fi
    fi
  done <<<"$(nginx_scan_result)"
  [ "$best" -gt 0 ] || { best=1; bestw="没有设置 client_max_body_size，按 Nginx 默认 1m"; }
  echo "$best $bestw"
}
check_nginx_body() {   # 返回 1 表示太小
  nginx_hosted || return 0
  local res mb where; res=$(nginx_body); mb=${res%% *}; where=${res#* }
  if [ "$mb" -lt 50 ]; then
    bad "Nginx 只收 ${mb}MB 以内的请求，上传电子课本（一本 10~30MB）会被拒（413）。生效的设置：$where。改大（建议 client_max_body_size 600m;）后 nginx -t && nginx -s reload"
    return 1
  fi
  # 50MB 以上电子课本就够用；视频上传网页上最大 500MB，低于这个只提一句，不算问题
  if [ "$mb" -lt 500 ]; then
    ok "Nginx 上传上限 ${mb}MB（$where）：电子课本没问题；超过 ${mb}MB 的视频会被拒（视频上传最大 500MB），需要时再调大"
    return 0
  fi
  ok "Nginx 上传上限 ${mb}MB（$where）"
}
nginx_hint() {   # 没找到站点时：说明是怎么找的
  if nginx_bin >/dev/null && [ -z "$(nginx_dump)" ]; then
    echo "（nginx -T 读不到配置：请用 sudo 运行；或者网站配置里的 root 不是 $DIST）"
  else
    echo "（按 nginx -T 的实际配置找 root 为 $DIST 的 server 块；示例见 docs/deploy/nginx.conf.example）"
  fi
}

# ---------------------------------------------------------------- 安装
is_linux_binary() { [ -f "$BIN" ] && head -c 4 "$BIN" | grep -q 'ELF'; }

write_unit() {
  cat > "$UNIT" <<EOF
[Unit]
Description=$APP_TITLE API（Go + GoFrame）
After=network-online.target mysqld.service mysql.service
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_USER
WorkingDirectory=$BACKEND
ExecStart=$BIN
Restart=on-failure
RestartSec=3
LimitNOFILE=65535
# 安全：不能提权、系统目录只读、只有存储和日志目录能写
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=$STORAGE $LOG_DIR
# 不让后端吃光服务器：限制 Go 的并发线程（大模型调用、整理课本都是 IO 等待为主）
Environment=GOMAXPROCS=2

[Install]
WantedBy=multi-user.target
EOF
}

# ---------------------------------------------------------------- 本地语音服务（可选：没装就用浏览器语音）
VOICE_BIN="$VOICE/bin/voice-server"
voice_ready() { [ -x "$VOICE_BIN" ] && [ -f "$VOICE/models/kokoro-multi-lang-v1_0/model.onnx" ]; }
# voice/ 的代码比程序新（git pull 之后）：要重新编译
voice_stale() { [ -n "$(find "$VOICE" -maxdepth 3 \( -name '*.go' -o -name go.mod -o -name go.sum \) -newer "$VOICE_BIN" -not -path '*/models/*' 2>/dev/null | head -1)" ]; }

write_voice_unit() {
  cat > "$VOICE_UNIT" <<EOF
[Unit]
Description=$APP_TITLE 本地语音服务（Go + sherpa-onnx，只听 127.0.0.1:8006）
After=network.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_USER
WorkingDirectory=$VOICE
ExecStart=$VOICE_BIN
Restart=on-failure
RestartSec=5
# 合成是 CPU 活：只用 2 个线程、优先级调低，不抢后端；两个模型都加载约 1.2GB 内存
Environment=VOICE_THREADS=2
Environment=VOICE_MODELS=$VOICE/models
Nice=10
MemoryMax=2500M
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
EOF
}

# 装好了就（重新）注册并启动语音服务
start_voice_service() {
  if ! voice_ready; then
    warn "本地语音服务没有安装：朗读先用浏览器语音。要用真人语音（含家人的声音）：sudo ./deploy.sh voice-setup（约 600MB）"
    return 0
  fi
  if voice_stale; then
    info "voice/ 的代码更新了，重新编译语音服务"
    pick_mirrors; ensure_memory voice
    if GOMEMLIMIT="$GO_SOFT" limited bash "$VOICE/setup.sh"; then chmod -R a+rX "$VOICE/bin"; else warn "语音服务编译失败，先继续用旧的程序"; fi
  fi
  write_voice_unit
  systemctl daemon-reload
  systemctl enable "$VOICE_SERVICE" >/dev/null 2>&1
  if systemctl is-active --quiet "$VOICE_SERVICE"; then systemctl restart "$VOICE_SERVICE"; ok "已重启 $VOICE_SERVICE"
  else systemctl start "$VOICE_SERVICE"; ok "已启动 $VOICE_SERVICE"; fi
  VOICE_PAUSED=0      # 编译时为腾内存暂停过的话，到这里已经重新启动了
}

cmd_voice_setup() {
  need_systemd; need_root voice-setup; take_lock
  info "安装本地语音服务"
  pick_mirrors; ensure_memory voice
  # 这一步还要下载约 600MB 模型（GitHub 慢时很久），时限放宽到 4 小时
  BUILD_TIMEOUT="${BUILD_TIMEOUT:-14400}" GOMEMLIMIT="$GO_SOFT" limited bash "$VOICE/setup.sh"
  chmod -R a+rX "$VOICE/bin" "$VOICE/models"
  start_voice_service
}

wait_healthy() {
  local port; port=$(api_port)
  for _ in $(seq 1 30); do
    if curl -fsS -m 2 "http://127.0.0.1:$port/admin/health" >/dev/null 2>&1; then ok "接口已就绪：http://127.0.0.1:$port"; return 0; fi
    sleep 1
  done
  bad "30 秒内接口没有就绪，看看日志：./deploy.sh logs"
  return 1
}

# JWT 密钥：配置里还是空的或模板里的 CHANGE_ME，就生成一个 64 位的随机串写进去（已经填过的不动）
rand_hex() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex 32
  else head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}
ensure_jwt_secret() {
  local line cur secret
  line=$(grep -m1 -E '^[[:space:]]+jwtSecret:' "$CONF" || true)
  if [ -z "$line" ]; then
    warn "$CONF 里没有 app.jwtSecret 这一项，请照 config.example.yaml 补上"
    return 0
  fi
  # 取出值：去掉键名、行尾注释和引号
  cur=$(printf '%s' "$line" | sed -E 's/^[[:space:]]+jwtSecret:[[:space:]]*//; s/[[:space:]]+#.*$//' | tr -d "\"'")
  if [ -n "$cur" ] && ! printf '%s' "$cur" | grep -q 'CHANGE_ME'; then return 0; fi
  secret=$(rand_hex)
  [ "${#secret}" -ge 64 ] || die "生成 JWT 密钥失败（没有 openssl，也读不了 /dev/urandom）"
  sed -i -E "s|^([[:space:]]+jwtSecret:).*\$|\\1 \"$secret\"|" "$CONF"
  ok "已生成 JWT 密钥并写入 $CONF（app.jwtSecret）"
}

cmd_install() {
  need_systemd; need_root install; take_lock
  local force=0 course=0 a
  for a in "$@"; do
    case "$a" in
      --build) force=1 ;;
      --course) course=1 ;;
      "") ;;
      *) die "install 只认 --build（强制在服务器上编译）和 --course（用传上来的课程库覆盖服务器上的）" ;;
    esac
  done

  info "检查配置"
  # 老版本用的是 config.local.yaml：改名接着用
  if [ ! -f "$CONF" ] && [ -f "$CONF_DIR/config.local.yaml" ]; then
    mv "$CONF_DIR/config.local.yaml" "$CONF" && ok "已把 config.local.yaml 改名为 config.yaml"
  fi
  local fresh=0
  if [ ! -f "$CONF" ]; then
    cp "$CONF_DIR/config.example.yaml" "$CONF" && chmod 600 "$CONF"
    fresh=1
  fi
  ensure_jwt_secret
  if [ "$fresh" = 1 ]; then
    die "已从模板生成 $CONF（JWT 密钥已自动生成）：请填好数据库账号密码（database.default / database.admin）后再运行 install"
  fi
  if grep -q 'CHANGE_ME' "$CONF"; then die "$CONF 里还有 CHANGE_ME，请先改成真实的数据库账号密码"; fi
  ok "配置：$CONF"

  # 在服务器上编译：源码（git pull 之后）和现有产物对不上就重新编译；编译失败脚本就停下，正在跑的服务不受影响
  info "检查后端和网页是不是用当前源码编译的"
  if [ "$force" = 1 ]; then
    build_backend
  elif ! is_linux_binary; then
    info "还没有后端二进制，编译"
    build_backend
  elif ! backend_fresh; then
    info "后端源码有更新（现有二进制 $(date -r "$BIN" '+%F %T') 编译），重新编译"
    build_backend
  else
    ok "后端二进制和源码一致，不用重新编译（$(date -r "$BIN" '+%F %T') 编译）"
  fi
  if [ "$force" = 1 ]; then
    build_web
  elif [ ! -f "$DIST/index.html" ]; then
    info "还没有构建网页，构建"
    build_web
  elif ! web_fresh; then
    info "网页源码有更新（现有 dist $(date -r "$DIST/index.html" '+%F %T') 构建），重新构建"
    build_web
  else
    ok "网页和源码一致，不用重新构建（$(date -r "$DIST/index.html" '+%F %T') 构建）"
    if [ -f "$KID/dist/version.json" ]; then ok "孩子端：版本 $(sed 's/[^0-9]//g' "$KID/dist/version.json")（$KID/dist）"; fi
  fi

  remove_temp_swap   # 编译用的临时 swap 到这里就用不着了

  info "运行用户与目录权限"
  if ! id "$RUN_USER" >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir "$BACKEND" --shell /usr/sbin/nologin "$RUN_USER"
    ok "创建了系统用户 $RUN_USER"
  fi
  mkdir -p "$STORAGE" "$LOG_DIR"
  chown -R "$RUN_USER:$RUN_USER" "$STORAGE" "$LOG_DIR"
  chown root:"$RUN_USER" "$CONF" && chmod 640 "$CONF"     # 配置里有数据库密码：只有 root 和运行用户能读
  chown root:root "$BIN" && chmod 755 "$BIN"
  ok "$RUN_USER 可写：storage、logs；配置只读"

  info "systemd 服务"
  write_unit
  systemctl daemon-reload
  systemctl enable "$SERVICE" >/dev/null 2>&1
  if systemctl is-active --quiet "$SERVICE"; then
    systemctl restart "$SERVICE"; ok "已重启 $SERVICE（用上了最新的二进制）"
  else
    systemctl start "$SERVICE"; ok "已启动 $SERVICE"
  fi
  wait_healthy || true

  # 课程库默认不处理；要用本机导出的课程库替换服务器上的，加 --course
  if [ "$course" = 1 ]; then seed_course; fi

  # 故事课：git pull 拿到新的 backend/seed/story 就导入
  seed_story

  info "本地语音服务"
  start_voice_service

  if ! nginx_hosted; then
    warn "Nginx 里没找到指向 $DIST 的站点$(nginx_hint)"
  else
    check_nginx_body || true
  fi
  echo; cmd_status
}

# ---------------------------------------------------------------- 控制与状态
cmd_ctl() {
  need_systemd; need_root "$1"
  systemctl "$1" "$SERVICE"
  ok "$1 $SERVICE"
  if [ -f "$VOICE_UNIT" ]; then systemctl "$1" "$VOICE_SERVICE"; ok "$1 $VOICE_SERVICE"; fi
  if [ "$1" != "stop" ]; then wait_healthy || true; fi
}


svc_line() {   # 服务名 → 一行状态
  local name="$1" state sub pid since mem
  state=$(systemctl show -p ActiveState --value "$name" 2>/dev/null || echo unknown)
  sub=$(systemctl show -p SubState --value "$name" 2>/dev/null || echo "")
  pid=$(systemctl show -p MainPID --value "$name" 2>/dev/null || echo 0)
  if [ "$state" = "active" ] && [ "${pid:-0}" != "0" ]; then
    local rss; rss=$(ps -o rss= -p "$pid" 2>/dev/null | tr -d ' ' || true)
    mem=$(( ${rss:-0} / 1024 ))
    since=$(date -d "$(systemctl show -p ActiveEnterTimestamp --value "$name")" '+%F %T' 2>/dev/null || echo '-')
    printf "  %-24s ${C_OK}运行中${C_0}  PID %-7s 内存 %-7s 启动于 %s\n" "$name" "$pid" "${mem} MB" "$since"
  elif [ "$state" = "failed" ]; then
    printf "  %-24s ${C_ERR}已失败${C_0}  %s（./deploy.sh logs 看原因）\n" "$name" "$sub"
  elif [ "$state" = "activating" ]; then
    printf "  %-24s ${C_WARN}启动中${C_0}  %s\n" "$name" "$sub"
  else
    printf "  %-24s ${C_DIM}未运行${C_0}  %s\n" "$name" "${sub:-未安装}"
  fi
}

cmd_status() {
  need_systemd
  local port; port=$(api_port)
  echo
  echo "${C_B}$APP_TITLE · 服务状态（systemd）${C_0}   API 端口 $port"
  echo "        目录 $ROOT   配置 $CONF_DIR   运行用户 $RUN_USER"
  echo "$LINE"
  svc_line "$SERVICE"
  if [ -f "$VOICE_UNIT" ]; then svc_line "$VOICE_SERVICE"; fi
  echo "$LINE"
  local listen
  listen=$(ss -ltnpH "sport = :$port" 2>/dev/null | awk '{print $4}' | sort -u | paste -sd' ' -)
  if [ -n "$listen" ]; then echo "        监听：$listen"; else echo "        监听：${C_WARN}端口 $port 没有在监听${C_0}"; fi
  if [ -f "$DIST/index.html" ]; then
    local built; built=$(date -r "$DIST/index.html" '+%F %T')
    if nginx_hosted; then echo "        前端：$DIST（构建于 $built），由 Nginx 托管"
    else echo "        前端：$DIST（构建于 $built），${C_WARN}Nginx 还没配置${C_0}（docs/deploy/nginx.conf.example）"; fi
  else
    echo "        前端：${C_WARN}还没有构建${C_0}（./deploy.sh build web）"
  fi
  if [ -d "$KID" ]; then
    if [ -f "$KID/dist/index.html" ]; then echo "        孩子端：$KID/dist（版本 $(sed 's/[^0-9]//g' "$KID/dist/version.json" 2>/dev/null)；后台网址 /$KID_DIR/ 版本 $(sed 's/[^0-9]//g' "$DIST/$KID_DIR/version.json" 2>/dev/null)）"
    else echo "        孩子端：${C_WARN}还没有构建${C_0}（sudo ./deploy.sh install --build）"; fi
  fi
  if [ -f "$VOICE_UNIT" ]; then echo "        语音：本地语音服务（journalctl -u $VOICE_SERVICE 看日志）"
  else echo "        语音：${C_DIM}本地语音服务没安装（sudo ./deploy.sh voice-setup），朗读用浏览器语音${C_0}"; fi
  echo "        日志：./deploy.sh logs [行数]，框架日志 $LOG_DIR"
  echo
}

cmd_logs() {
  need_systemd
  local n="${1:-100}"
  [[ "$n" =~ ^[0-9]+$ ]] || die "行数要是数字：./deploy.sh logs 200"
  echo "${C_DIM}跟踪 $SERVICE 日志（最近 $n 行，Ctrl+C 退出）；框架日志文件在 $LOG_DIR${C_0}"
  journalctl -u "$SERVICE" -n "$n" -f -o short-iso --no-hostname
}

# ---------------------------------------------------------------- 自检
find_py() { local p; for p in python3 python; do if "$p" -c 'import json' >/dev/null 2>&1; then echo "$p"; return 0; fi; done; return 1; }
json_py() {   # 用 python 解析 health 接口的结果，按行输出
  "$(find_py)" - "$1" <<'PY'
import json, sys
d = json.loads(sys.argv[1]).get("data") or {}
print("STATUS", d.get("status", "?"))
for p in d.get("problems") or []:
    print("PROBLEM", " ".join(str(p).split()))
for k, v in (d.get("db") or {}).items():
    print("DB", k, v)
t = d.get("tables") or {}
print("TABLES", t.get("actual", 0), t.get("expected", 0))
for b in d.get("bootstrap") or []:
    print("BOOT", "1" if b.get("ok") else "0", b.get("count", 0), b.get("table", ""), b.get("name", ""))
PY
}

cmd_check() {
  local port fails=0; port=$(api_port)
  echo; echo "${C_B}$APP_TITLE · 自检${C_0}"; echo "$LINE"

  echo "配置"
  if [ -f "$CONF" ]; then
    if grep -q 'CHANGE_ME' "$CONF"; then bad "$CONF 里还有 CHANGE_ME"; fails=$((fails+1)); else ok "$CONF"; fi
  else bad "没有 $CONF（./deploy.sh install 会从模板生成）"; fails=$((fails+1)); fi

  echo "服务与端口"
  if is_linux && command -v systemctl >/dev/null 2>&1; then
    if systemctl is-active --quiet "$SERVICE"; then ok "$SERVICE 运行中"; else bad "$SERVICE 没有运行"; fails=$((fails+1)); fi
  fi
  if command -v ss >/dev/null 2>&1 && ss -ltnH "sport = :$port" 2>/dev/null | grep -q .; then ok "端口 $port 在监听"
  elif command -v ss >/dev/null 2>&1; then bad "端口 $port 没有在监听"; fails=$((fails+1)); fi

  echo "本机 API（http://127.0.0.1:$port/admin/health）"
  local body
  if body=$(curl -fsS -m 5 "http://127.0.0.1:$port/admin/health" 2>/dev/null); then
    if find_py >/dev/null; then
      local boots=() line
      while read -r line; do
        read -r kind a b c d <<<"$line"
        case "$kind" in
          STATUS) if [ "$a" = "ok" ]; then ok "接口正常"; else bad "接口返回 $a（原因见下面几行）"; fails=$((fails+1)); fi ;;
          PROBLEM) echo "      ${C_ERR}·${C_0} ${line#PROBLEM }" ;;
          DB) if [ "$b" = "ok" ]; then ok "数据库（$a）连得上"; else bad "数据库（$a）连不上"; fails=$((fails+1)); fi ;;
          TABLES) if [ "$a" -ge "$b" ]; then ok "数据表 $a 张（应有 $b）"; else bad "数据表只有 $a 张，应有 $b 张"; fails=$((fails+1)); fi ;;
          BOOT) boots+=("$a|$b|$c|$d") ;;
        esac
      done < <(json_py "$body" | tr -d '\r')
      echo "bootstrap 列表（启动时写入的初始数据）"
      for x in "${boots[@]}"; do
        IFS='|' read -r good cnt tbl name <<<"$x"
        if [ "$good" = "1" ]; then ok "$(printf '%-10s %6s 条   %s' "$name" "$cnt" "$tbl")"; else bad "$(printf '%-10s %6s 条   %s（空的）' "$name" "$cnt" "$tbl")"; fails=$((fails+1)); fi
      done
    else
      warn "没有 python，原样输出：$body"
    fi
  else
    bad "连不上本机接口"; fails=$((fails+1))
  fi

  echo "GeoIP 文件"
  ok "本项目不使用 GeoIP（不按 IP 定位），跳过"

  echo "文件与磁盘"
  if [ -d "$STORAGE" ]; then
    if is_linux && id "$RUN_USER" >/dev/null 2>&1 && command -v runuser >/dev/null 2>&1; then
      if runuser -u "$RUN_USER" -- test -w "$STORAGE"; then ok "存储目录 $RUN_USER 可写：$STORAGE"; else bad "存储目录 $RUN_USER 写不了：$STORAGE"; fails=$((fails+1)); fi
    else ok "存储目录：$STORAGE"; fi
  else warn "存储目录还没有（第一次上传文件时自动创建）：$STORAGE"; fi
  if [ -f "$DIST/index.html" ]; then ok "网页已构建：$DIST"; else bad "网页还没有构建（./deploy.sh build web）"; fails=$((fails+1)); fi
  local use; use=$(df -P "$ROOT" 2>/dev/null | awk 'NR==2 {gsub("%","",$5); print $5}')
  if [ -n "$use" ]; then
    if [ "$use" -ge 90 ]; then bad "磁盘已用 ${use}%（上传和数据库都会受影响，请清理）"; fails=$((fails+1)); else ok "磁盘已用 ${use}%"; fi
  fi

  echo "$LINE"
  if [ "$fails" -eq 0 ]; then echo "${C_OK}全部正常${C_0}"; else echo "${C_ERR}$fails 项有问题${C_0}"; fi
  echo
  [ "$fails" -eq 0 ]
}

usage() { sed -n '3,14p' "$0" | sed 's/^# \{0,1\}//'; }

case "${1:-}" in
  build)   shift; cmd_build "${1:-all}" ;;
  install) shift; cmd_install "$@" ;;
  start|stop|restart) cmd_ctl "$1" ;;
  status)  cmd_status ;;
  logs)    shift; cmd_logs "${1:-100}" ;;
  check)   cmd_check ;;
  voice-setup) cmd_voice_setup ;;
  -h|--help|help|"") usage ;;
  *) echo "不认识的命令：$1"; echo; usage; exit 1 ;;
esac
