//go:build !windows

package course

import (
	"os/exec"
	"syscall"
)

// detach 一键任务的进程：自己一个进程组（网页服务那边按 Ctrl+C 不会连带它）。它自己几乎不占 CPU（等大模型、等合成服务），合成服务本身是最低优先级
func detach(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
}

// processAlive 这个进程还在不在（信号 0 只检查、不打扰它）
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return err == nil || err == syscall.EPERM
}
