package cmd

import (
	"io/fs"
	"strings"
	"testing"

	"studybridge/internal/service/academy"
	"studybridge/manifest"
)

// 建表 SQL 能被正确切成一条条 CREATE TABLE
func TestSplitSQL(t *testing.T) {
	files, _ := fs.Glob(manifest.SQL, "sql/*.sql")
	total := 0
	for _, f := range files {
		raw, _ := manifest.SQL.ReadFile(f)
		for _, s := range splitSQL(string(raw)) {
			if !strings.HasPrefix(s, "CREATE TABLE IF NOT EXISTS") || !strings.HasSuffix(s, ";") {
				t.Errorf("%s: bad statement: %.60s", f, s)
			}
			total++
		}
	}
	if total != 62 {
		t.Errorf("want 62 tables, got %d", total)
	}
}

// academy.json 能读出来，规则和前端一致
func TestAcademy(t *testing.T) {
	d := academy.Get()
	if len(d.Courses) != 4 || len(d.Lessons) != 30 || d.TrainPass != 8 {
		t.Fatalf("courses=%d lessons=%d trainPass=%d", len(d.Courses), len(d.Lessons), d.TrainPass)
	}
	n := academy.NodeOf("ai", "algorithm")
	lit := map[string]bool{"data": true, "feature": true}
	if academy.State(n, lit) != "locked" || academy.State(academy.NodeOf("ai", "train"), lit) != "open" || academy.State(academy.NodeOf("ai", "data"), lit) != "lit" {
		t.Fatal("node state rules differ from the frontend")
	}
	if got := academy.NeedNames("ai", n, lit); strings.Join(got, "、") != "测试与偏差、调试" {
		t.Fatalf("need names: %v", got)
	}
	if len(academy.LabNodes("纸做的桥：能撑住几本书？")) == 0 {
		t.Fatal("lab challenge not mapped to a star")
	}
}
