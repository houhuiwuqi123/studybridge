package main

import (
	"os/exec"
	"syscall"
)

// lowPriority 子进程用最低优先级（IDLE_PRIORITY_CLASS）跑、不开窗口：电脑在忙别的时候让着它
func lowPriority(cmd *exec.Cmd) {
	const idlePriority, noWindow = 0x00000040, 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: idlePriority | noWindow, HideWindow: true}
}
