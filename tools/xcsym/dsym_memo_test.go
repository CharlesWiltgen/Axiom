package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"testing"
	"time"
)

// makeStubDsyms creates n empty-DWARF-file .dSYM bundles under one root and
// returns the root plus a map from each DWARF binary path to the UUID the stub reader reports for it.
func makeStubDsyms(t *testing.T, n int) (string, map[string]string) {
	t.Helper()
	root := t.TempDir()
	uuids := map[string]string{}
	for i := 0; i < n; i++ {
		dwarf := filepath.Join(root, "Build", "Products", "Debug", string(rune('A'+i))+".app.dSYM", "Contents", "Resources", "DWARF")
		if err := os.MkdirAll(dwarf, 0o755); err != nil {
			t.Fatal(err)
		}
		bin := filepath.Join(dwarf, string(rune('A'+i)))
		if err := os.WriteFile(bin, nil, 0o644); err != nil {
			t.Fatal(err)
		}
		uuids[bin] = "00000000-0000-0000-0000-00000000000" + string(rune('A'+i))
	}
	return root, uuids
}

func stubReadUUIDs(t *testing.T, uuids map[string]string) *int {
	t.Helper()
	var mu sync.Mutex
	calls := 0
	orig := readUUIDsFn
	readUUIDsFn = func(_ context.Context, path string) ([]UUIDEntry, error) {
		mu.Lock()
		calls++
		mu.Unlock()
		return []UUIDEntry{{UUID: uuids[path], Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	return &calls
}

func TestDiscovererFind_ReadsEachDsymOncePerRun(t *testing.T) {
	const dsyms = 3
	missing := []string{
		"11111111-1111-1111-1111-111111111111",
		"22222222-2222-2222-2222-222222222222",
		"33333333-3333-3333-3333-333333333333",
	}
	root, uuids := makeStubDsyms(t, dsyms)
	calls := stubReadUUIDs(t, uuids)
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	for _, u := range missing {
		if _, err := d.Find(context.Background(), u, "arm64"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("Find(%s) err = %v, want ErrNotFound", u, err)
		}
	}
	if *calls != dsyms {
		t.Fatalf("dwarfdump reads = %d for %d missing UUIDs over %d dSYMs, want %d", *calls, len(missing), dsyms, dsyms)
	}
}

func TestDiscovererFind_MemoStillFindsEachDsym(t *testing.T) {
	root, uuids := makeStubDsyms(t, 3)
	stubReadUUIDs(t, uuids)
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	var got []string
	for _, u := range []string{"00000000-0000-0000-0000-00000000000C", "00000000-0000-0000-0000-00000000000A"} {
		e, err := d.Find(context.Background(), u, "arm64")
		if err != nil {
			t.Fatalf("Find(%s): %v", u, err)
		}
		got = append(got, filepath.Base(e.Path)+"/"+e.Source)
	}
	want := []string{"C.app.dSYM/deriveddata", "A.app.dSYM/deriveddata"}
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("found %v, want %v", got, want)
	}
}

func TestDiscovererFind_NegativeCacheStillSearchesUserPaths(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	stubReadUUIDs(t, uuids)
	const uuid = "00000000-0000-0000-0000-00000000000A"
	for _, tc := range []struct {
		name      string
		userPaths []string
		want      string
	}{
		{"user path given", []string{root}, "env"},
		{"no user path", nil, "not found"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cache := NewCache(t.TempDir())
			if err := cache.PutNegativeSeconds(uuid, 3600); err != nil {
				t.Fatal(err)
			}
			d := NewDiscoverer(DiscovererOptions{UserPaths: tc.userPaths, Cache: cache, NegCacheTTL: 3600, SkipSpotlight: true, SkipDefaults: true})
			e, err := d.Find(context.Background(), uuid, "arm64")
			got := "not found"
			if err == nil {
				got = e.Source
			} else if !errors.Is(err, ErrNotFound) {
				t.Fatalf("Find err = %v", err)
			}
			if got != tc.want {
				t.Fatalf("Find with a negative-cache entry = %q, want %q", got, tc.want)
			}
		})
	}
}

func countRootWalks(t *testing.T) map[string]int {
	t.Helper()
	var mu sync.Mutex
	walks := map[string]int{}
	orig := walkDirFn
	walkDirFn = func(root string, fn fs.WalkDirFunc) error {
		mu.Lock()
		walks[root]++
		mu.Unlock()
		return orig(root, fn)
	}
	t.Cleanup(func() { walkDirFn = orig })
	return walks
}

func TestDiscovererFind_WalksEachRootOncePerRun(t *testing.T) {
	root, uuids := makeStubDsyms(t, 3)
	stubReadUUIDs(t, uuids)
	walks := countRootWalks(t)
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	for _, u := range []string{"11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "00000000-0000-0000-0000-00000000000B"} {
		_, _ = d.Find(context.Background(), u, "arm64")
	}
	if walks[root] != 1 {
		t.Fatalf("walks of the root = %d for 3 lookups, want 1", walks[root])
	}
}

func TestWalkForDsymUUID_PartialBudgetedWalkNotReusedByFullSearch(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	stubReadUUIDs(t, uuids)
	ctx := context.WithValue(context.Background(), uuidReadMemoKey{}, &uuidReadMemo{})
	expired, cancel := context.WithTimeout(withBudgetedScan(ctx), 0)
	defer cancel()
	if _, err := walkForDsymUUID(expired, root, "00000000-0000-0000-0000-00000000000A", "arm64"); err == nil {
		t.Fatal("budgeted walk with an expired deadline returned no error")
	}
	e, err := walkForDsymUUID(ctx, root, "00000000-0000-0000-0000-00000000000A", "arm64")
	if err != nil || e == nil {
		t.Fatalf("full search after a cut-short budgeted walk = %v, %v; want the dSYM", e, err)
	}
}

func TestWalkForDsymUUID_BudgetedScanFindsBundleSeenBeforeDeadline(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	stubReadUUIDs(t, uuids)
	orig := walkDirFn
	walkDirFn = func(r string, fn fs.WalkDirFunc) error {
		if err := orig(r, fn); err != nil {
			return err
		}
		time.Sleep(30 * time.Millisecond) // the rest of a large tree, past the deadline
		info, _ := os.Stat(r)
		return fn(filepath.Join(r, "later"), fs.FileInfoToDirEntry(info), nil)
	}
	t.Cleanup(func() { walkDirFn = orig })
	ctx := context.WithValue(context.Background(), uuidReadMemoKey{}, &uuidReadMemo{})
	scan, cancel := context.WithTimeout(withBudgetedScan(ctx), 10*time.Millisecond)
	defer cancel()
	e, err := walkForDsymUUID(scan, root, "00000000-0000-0000-0000-00000000000A", "arm64")
	if err != nil || e == nil {
		t.Fatalf("budgeted walk cut short after reaching the dSYM = %v, %v; want the dSYM", e, err)
	}
}

func TestWalkForDsymUUID_BudgetedScanReusesItsCutShortWalk(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	stubReadUUIDs(t, uuids)
	walks := countRootWalks(t)
	ctx := context.WithValue(context.Background(), uuidReadMemoKey{}, &uuidReadMemo{})
	for i := 0; i < 2; i++ {
		expired, cancel := context.WithTimeout(withBudgetedScan(ctx), 0)
		_, _ = walkForDsymUUID(expired, root, "11111111-1111-1111-1111-111111111111", "arm64")
		cancel()
	}
	if walks[root] != 1 {
		t.Fatalf("walks for two budgeted scans of one root = %d, want 1", walks[root])
	}
}

func TestDiscovererFind_FailedReadIsNotRepeated(t *testing.T) {
	root, _ := makeStubDsyms(t, 1)
	var calls int
	orig := readUUIDsFn
	exitErr := exec.Command("false").Run() // dwarfdump ran and rejected the file: *exec.ExitError
	readUUIDsFn = func(context.Context, string) ([]UUIDEntry, error) {
		calls++
		return nil, fmt.Errorf("xcrun: %w: not a valid object file", exitErr)
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	for _, u := range []string{"11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"} {
		if _, err := d.Find(context.Background(), u, "arm64"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("Find(%s) err = %v, want ErrNotFound", u, err)
		}
	}
	if calls != 1 {
		t.Fatalf("reads of one unreadable binary over 2 lookups = %d, want 1", calls)
	}
}

func TestDiscovererFind_ScanCutByDeadlineDuringReadIsNotReplayedAsError(t *testing.T) {
	root, _ := makeStubDsyms(t, 1)
	first := true
	orig := readUUIDsFn
	readUUIDsFn = func(ctx context.Context, path string) ([]UUIDEntry, error) {
		if first {
			first = false
			<-ctx.Done() // the scan deadline kills dwarfdump mid-read
			return nil, fmt.Errorf("xcrun cancelled: %w", ctx.Err())
		}
		return []UUIDEntry{{UUID: "99999999-9999-9999-9999-999999999999", Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	t.Setenv("XCSYM_FRAMEWORK_SCAN_TIMEOUT", "20ms")
	d := NewDiscoverer(DiscovererOptions{FrameworkRoots: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	for i, u := range []string{"11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"} {
		if _, err := d.Find(context.Background(), u, "arm64"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("Find #%d err = %v, want ErrNotFound", i+1, err)
		}
	}
}

func TestWalkForDsymUUID_ReadKilledByDeadlineIsRetried(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	reads := 0
	orig := readUUIDsFn
	readUUIDsFn = func(ctx context.Context, path string) ([]UUIDEntry, error) {
		reads++
		if _, budgeted := ctx.Deadline(); budgeted && reads == 1 {
			<-ctx.Done() // the scan deadline kills dwarfdump mid-read
			return nil, fmt.Errorf("xcrun cancelled: %w", ctx.Err())
		}
		return []UUIDEntry{{UUID: uuids[path], Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	ctx := context.WithValue(context.Background(), uuidReadMemoKey{}, &uuidReadMemo{})
	scan, cancel := context.WithTimeout(withBudgetedScan(ctx), 200*time.Millisecond)
	_, _ = walkForDsymUUID(scan, root, "00000000-0000-0000-0000-00000000000A", "arm64")
	cancel()
	e, err := walkForDsymUUID(ctx, root, "00000000-0000-0000-0000-00000000000A", "arm64")
	if err != nil || e == nil || reads != 2 {
		t.Fatalf("lookup after a deadline-killed read = %v, %v after %d reads; want the dSYM after 2", e, err, reads)
	}
}

func TestWalkForDsymUUID_WalkStoppedByTimeoutStillSeesLaterBundles(t *testing.T) {
	root, uuids := makeStubDsyms(t, 2)
	first := true
	orig := readUUIDsFn
	readUUIDsFn = func(_ context.Context, path string) ([]UUIDEntry, error) {
		if first {
			first = false
			return nil, &TimeoutError{Cmd: "xcrun", Timeout: time.Second}
		}
		return []UUIDEntry{{UUID: uuids[path], Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	ctx := context.WithValue(context.Background(), uuidReadMemoKey{}, &uuidReadMemo{})
	if _, err := walkForDsymUUID(ctx, root, "11111111-1111-1111-1111-111111111111", "arm64"); !IsTimeoutError(err) {
		t.Fatalf("first lookup err = %v, want the read timeout", err)
	}
	e, err := walkForDsymUUID(ctx, root, "00000000-0000-0000-0000-00000000000B", "arm64")
	if err != nil || e == nil {
		t.Fatalf("lookup of the bundle after the timed-out one = %v, %v; want it", e, err)
	}
}

func TestDiscovererFind_ReadKilledBySignalIsRetried(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	killed := exec.Command("sh", "-c", "kill -9 $$").Run() // an ExitError that never exited
	calls := 0
	orig := readUUIDsFn
	readUUIDsFn = func(_ context.Context, path string) ([]UUIDEntry, error) {
		calls++
		if calls == 1 {
			return nil, fmt.Errorf("xcrun: %w", killed)
		}
		return []UUIDEntry{{UUID: uuids[path], Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	_, _ = d.Find(context.Background(), "11111111-1111-1111-1111-111111111111", "arm64")
	if e, err := d.Find(context.Background(), "00000000-0000-0000-0000-00000000000A", "arm64"); err != nil || e == nil {
		t.Fatalf("Find after a read killed by a signal = %v, %v; want the dSYM", e, err)
	}
}

func TestDiscovererFind_ReadThatNeverRanIsRetried(t *testing.T) {
	root, uuids := makeStubDsyms(t, 1)
	calls := 0
	orig := readUUIDsFn
	readUUIDsFn = func(_ context.Context, path string) ([]UUIDEntry, error) {
		calls++
		if calls == 1 {
			return nil, fmt.Errorf("xcrun: %w", syscall.EAGAIN) // fork failed: dwarfdump never ran
		}
		return []UUIDEntry{{UUID: uuids[path], Arch: "arm64", Path: path}}, nil
	}
	t.Cleanup(func() { readUUIDsFn = orig })
	d := NewDiscoverer(DiscovererOptions{DerivedDataPaths: []string{root}, SkipSpotlight: true, SkipDefaults: true, SkipCache: true})
	_, _ = d.Find(context.Background(), "11111111-1111-1111-1111-111111111111", "arm64")
	if e, err := d.Find(context.Background(), "00000000-0000-0000-0000-00000000000A", "arm64"); err != nil || e == nil {
		t.Fatalf("Find after a read that never ran = %v, %v; want the dSYM", e, err)
	}
}
