#!/usr/bin/env bash
# 本地语音服务安装（local.sh voice-setup / deploy.sh voice-setup 都调它；重复执行只补缺的）
#   1. 编译 voice-server（Go + cgo，sherpa-onnx 官方 Go 绑定），连同绑定自带的动态库放进 voice/bin
#      需要 Go 1.25+ 和 C 编译器（Linux：apt install -y gcc / yum install -y gcc；Windows：MinGW-w64）
#   2. 下载模型到 voice/models（约 600MB；访问 GitHub 慢可以设 VOICE_MIRROR=镜像前缀）
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$DIR/bin"
LOW="nice -n 19"
command -v nice >/dev/null 2>&1 || LOW=""
die() { echo "!! $*" >&2; exit 1; }

command -v go >/dev/null 2>&1 || die "没有找到 go：语音服务要在这台机器上用 Go 1.25+ 编译（和后端一样）"
os=$(go env GOOS); arch=$(go env GOARCH)
# sherpa-onnx-go 按系统分成三个模块，动态库在各自的 lib/<平台>/ 下
case "$os/$arch" in
  linux/amd64)   PLAT=linux   TRIPLE=x86_64-unknown-linux-gnu ;;
  linux/arm64)   PLAT=linux   TRIPLE=aarch64-unknown-linux-gnu ;;
  linux/arm)     PLAT=linux   TRIPLE=arm-unknown-linux-gnueabihf ;;
  darwin/amd64)  PLAT=macos   TRIPLE=x86_64-apple-darwin ;;
  darwin/arm64)  PLAT=macos   TRIPLE=aarch64-apple-darwin ;;
  windows/amd64) PLAT=windows TRIPLE=x86_64-pc-windows-gnu ;;
  windows/arm64) PLAT=windows TRIPLE=aarch64-pc-windows-gnu ;;
  windows/386)   PLAT=windows TRIPLE=i686-pc-windows-gnu ;;
  *) die "sherpa-onnx 没有 $os/$arch 的安装包" ;;
esac
cc=$(go env CC); cc=${cc:-gcc}
command -v "${cc%% *}" >/dev/null 2>&1 || die "没有找到 C 编译器 ${cc%% *}（cgo 要用）：Debian/Ubuntu 运行 apt install -y gcc，CentOS/RHEL 运行 yum install -y gcc；Windows 装 MinGW-w64"

EXE=voice-server
case "$os" in
  # 老的 MinGW（如 TDM gcc 10）和新 Go 外部链接出的程序 Windows 不认，用 Go 自带的链接器；DLL 放在 exe 旁边就能找到
  windows) EXE=voice-server.exe; LD='-s -w -linkmode=internal' ;;
  # 动态库放在程序旁边，运行时从程序所在目录找（不依赖编译时的 Go 模块缓存，换个用户运行也行）
  darwin)  LD='-s -w -extldflags "-Wl,-rpath,@executable_path"' ;;
  *)       LD='-s -w -extldflags "-Wl,-rpath,$ORIGIN"' ;;
esac
jobs=1
n=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo "${NUMBER_OF_PROCESSORS:-2}")
[ "$n" -ge 4 ] 2>/dev/null && jobs=2

mkdir -p "$BIN"
echo "==> 编译语音服务（Go + cgo，$os/$arch，低优先级；第一次要下载 sherpa-onnx 的 Go 绑定，约 100MB）"
( cd "$DIR" && CGO_ENABLED=1 GOMAXPROCS=$jobs $LOW go build -p "$jobs" -trimpath -ldflags "$LD" -o "$BIN/$EXE.new" . )
# 正在运行的程序不能直接覆盖（Windows 会锁住），先挪开旧的
[ -f "$BIN/$EXE" ] && mv -f "$BIN/$EXE" "$BIN/$EXE.old"
mv -f "$BIN/$EXE.new" "$BIN/$EXE"
rm -f "$BIN/$EXE.old" 2>/dev/null || true

LIB="$(cd "$DIR" && go list -m -f '{{.Dir}}' "github.com/k2-fsa/sherpa-onnx-go-$PLAT")/lib/$TRIPLE"
[ -d "$LIB" ] || die "找不到 sherpa-onnx 的动态库：$LIB"
for f in "$LIB"/*; do
  case "$(basename "$f")" in .*) continue ;; esac
  t="$BIN/$(basename "$f")"
  cmp -s "$f" "$t" 2>/dev/null && continue        # 一样就不动（正在用的 DLL 也覆盖不了）
  rm -f "$t"; cp "$f" "$t"; chmod 755 "$t"          # 模块缓存里的文件是只读的
done
echo "    $BIN/$EXE（$(du -h "$BIN/$EXE" | cut -f1)），动态库 $(ls "$BIN" | grep -v "^$EXE" | tr '\n' ' ')"

echo "==> 下载模型（只下载缺的）"
VOICE_MODELS="$DIR/models" $LOW "$BIN/$EXE" download ${VOICE_MIRROR:+-mirror "$VOICE_MIRROR"}
echo "==> 本地语音服务装好了"
