//go:build !windows

package main

import "os/exec"

// lowPriority 子进程用 nice 19 跑：nice -n 19 <程序> <参数>（nice 直接换成那个程序，进程号不变，超时照样能停掉）
func lowPriority(cmd *exec.Cmd) {
	if p, err := exec.LookPath("nice"); err == nil {
		cmd.Args = append([]string{p, "-n", "19", cmd.Path}, cmd.Args[1:]...)
		cmd.Path = p
	}
}
