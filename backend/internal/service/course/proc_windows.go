package course

import (
	"os/exec"
	"syscall"
)

// detach 一键任务的进程：低一级优先级、自己一个进程组、不开窗口（网页服务那边按 Ctrl+C 不会连带它）
func detach(cmd *exec.Cmd) {
	const belowNormal, newGroup, noWindow = 0x00004000, 0x00000200, 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: belowNormal | newGroup | noWindow, HideWindow: true}
}

// processAlive 这个进程还在不在
func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	const queryLimited, stillActive = 0x1000, 259
	h, err := syscall.OpenProcess(queryLimited, false, uint32(pid))
	if err != nil {
		return false
	}
	defer syscall.CloseHandle(h)
	var code uint32
	if err := syscall.GetExitCodeProcess(h, &code); err != nil {
		return false
	}
	return code == stillActive
}
