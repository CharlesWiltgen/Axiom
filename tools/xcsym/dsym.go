package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// ErrNotFound signals exhaustive discovery without a match. Callers that want
// to distinguish "dSYM absent" from "tool failure / timeout" use errors.Is.
var ErrNotFound = errors.New("dSYM not found")

// DiscovererOptions configures dSYM discovery sources.
//
// SkipDefaults suppresses every implicit search root: the home-directory
// defaults filled here (ArchivesPaths, DerivedDataPaths, DownloadsPaths) plus
// the lazily-resolved roots gated downstream — the xcode-select Toolchains dir
// (findInToolchain) and the current working directory's framework scan
// (findInFrameworks). Tests use this to prevent real directories from bleeding
// into fixture-driven test runs.
type DiscovererOptions struct {
	// Explicit overrides every source for every UUID. Convenient for `verify`,
	// but wrong for `crash` (which wants the override to apply to the main
	// binary only). Phase 5 uses ExplicitByUUID for that case.
	Explicit string
	// ExplicitByUUID maps a specific UUID to a dSYM/binary path. Takes
	// precedence over Explicit and the rest of the chain, but only when the
	// requested UUID matches. UUIDs are normalized (uppercase with dashes).
	ExplicitByUUID   map[string]string
	UserPaths        []string // XCSYM_DSYM_PATHS entries
	ArchivesPaths    []string // defaults to ~/Library/Developer/Xcode/Archives
	DerivedDataPaths []string // defaults to ~/Library/Developer/Xcode/DerivedData
	DownloadsPaths   []string // defaults to ~/Downloads
	ToolchainPaths   []string // defaults to $(xcode-select -p)/Toolchains
	FrameworkRoots   []string // cwd + any user-specified roots (xcframework/Carthage/Pods scan)
	CacheDir         string
	Cache            *Cache
	NegCacheTTL      int64 // seconds; 0 means skip negative cache
	SkipCache        bool
	SkipSpotlight    bool
	SkipDefaults     bool
}

// Discoverer resolves dSYMs by UUID across a fixed fallback chain.
// Sources (in order):
//
//	ExplicitByUUID → Explicit → cache → Spotlight → archives → DerivedData → frameworks → downloads → toolchain → env
type Discoverer struct {
	opts DiscovererOptions
	mu   sync.Mutex
	mem  map[string]DsymEntry // in-process memoization (uppercase UUID key)
	// reads memoizes dwarfdump results per dSYM binary for this run: a crash
	// with dozens of images otherwise re-reads every dSYM under every root once
	// per missing image (71 images x 401 dSYMs took 8.5 min, measured).
	reads uuidReadMemo
}

type uuidReadMemo struct {
	mu    sync.Mutex
	m     map[string][]UUIDEntry
	roots map[string]rootIndex
}

type uuidReadMemoKey struct{}

// readBundleUUIDs reads bin's UUIDs through the run's memo when ctx carries
// one. A read dwarfdump rejected (a file that isn't Mach-O) is kept as no
// UUIDs; any other failure (a timeout, a kill or crash by signal, a fork that failed) is retried.
func readBundleUUIDs(ctx context.Context, bin string) ([]UUIDEntry, error) {
	memo, _ := ctx.Value(uuidReadMemoKey{}).(*uuidReadMemo)
	if memo == nil {
		return readUUIDsFn(ctx, bin)
	}
	memo.mu.Lock()
	cached, ok := memo.m[bin]
	memo.mu.Unlock()
	if ok {
		return cached, nil
	}
	uuids, err := readUUIDsFn(ctx, bin)
	var rejected *exec.ExitError
	if err != nil && !(errors.As(err, &rejected) && rejected.Exited()) {
		return nil, err
	}
	memo.mu.Lock()
	if memo.m == nil {
		memo.m = map[string][]UUIDEntry{}
	}
	memo.m[bin] = uuids
	memo.mu.Unlock()
	return uuids, err
}

// DsymEntry describes a dSYM on disk that matches a given UUID.
type DsymEntry struct {
	UUID      string
	Path      string // path to the .dSYM bundle (or a plain Mach-O for explicit overrides)
	Arch      string // arch slice that matched
	ImageName string // dSYM binary filename inside Contents/Resources/DWARF
	Source    string // explicit | cache | spotlight | archives | deriveddata | downloads | toolchain | env | frameworks
}

// NewDiscoverer returns a Discoverer with defaults filled in (unless SkipDefaults).
func NewDiscoverer(opts DiscovererOptions) *Discoverer {
	if !opts.SkipDefaults {
		if home, err := os.UserHomeDir(); err == nil {
			if len(opts.ArchivesPaths) == 0 {
				opts.ArchivesPaths = []string{filepath.Join(home, "Library", "Developer", "Xcode", "Archives")}
			}
			if len(opts.DerivedDataPaths) == 0 {
				opts.DerivedDataPaths = []string{filepath.Join(home, "Library", "Developer", "Xcode", "DerivedData")}
			}
			if len(opts.DownloadsPaths) == 0 {
				opts.DownloadsPaths = []string{filepath.Join(home, "Downloads")}
			}
		}
	}
	// Normalize any caller-provided ExplicitByUUID keys so lookups match
	// what NormalizeUUID produces downstream.
	if len(opts.ExplicitByUUID) > 0 {
		normalized := make(map[string]string, len(opts.ExplicitByUUID))
		for k, v := range opts.ExplicitByUUID {
			normalized[NormalizeUUID(k)] = v
		}
		opts.ExplicitByUUID = normalized
	}
	return &Discoverer{opts: opts, mem: make(map[string]DsymEntry)}
}

// NewDiscovererFromEnv is like NewDiscoverer but also reads
// XCSYM_DSYM_PATHS (colon-separated) into UserPaths when opts.UserPaths is empty.
func NewDiscovererFromEnv(opts DiscovererOptions) *Discoverer {
	if len(opts.UserPaths) == 0 {
		if raw := os.Getenv("XCSYM_DSYM_PATHS"); raw != "" {
			for _, p := range strings.Split(raw, ":") {
				p = strings.TrimSpace(p)
				if p != "" {
					opts.UserPaths = append(opts.UserPaths, p)
				}
			}
		}
	}
	return NewDiscoverer(opts)
}

// Find returns a dSYM matching uuid (and arch, when non-empty) or an error.
//
// Error semantics:
//   - ErrNotFound (wrapped): exhaustive search found nothing. Caller should
//     classify the image as Missing.
//   - Any other error: a source's tool (mdfind, dwarfdump) failed or timed
//     out. Caller should surface this rather than treat it as a miss.
//
// On a mismatch between requested arch and available slice, Find returns the
// entry with the dSYM's real arch. Callers (VerifyImages) classify that as
// a mismatch rather than a miss.
func (d *Discoverer) Find(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	uuid = NormalizeUUID(uuid)
	d.mu.Lock()
	if e, ok := d.mem[uuid]; ok {
		d.mu.Unlock()
		return &e, nil
	}
	d.mu.Unlock()
	ctx = context.WithValue(ctx, uuidReadMemoKey{}, &d.reads)

	// 0. Per-UUID explicit — highest precedence, narrowest scope.
	if path, ok := d.opts.ExplicitByUUID[uuid]; ok {
		if _, err := os.Stat(path); err == nil {
			return d.memo(uuid, DsymEntry{UUID: uuid, Path: path, Arch: arch, Source: "explicit"}), nil
		}
	}

	// 1. Global explicit override.
	if d.opts.Explicit != "" {
		if _, err := os.Stat(d.opts.Explicit); err == nil {
			return d.memo(uuid, DsymEntry{UUID: uuid, Path: d.opts.Explicit, Arch: arch, Source: "explicit"}), nil
		}
	}

	// 2. Persistent cache (fast path across invocations).
	if !d.opts.SkipCache && d.opts.Cache != nil {
		if d.opts.Cache.IsNegative(uuid) {
			// The miss may predate a rebuild that kept the UUID, so paths the
			// caller named (--dsym-paths, XCSYM_DSYM_PATHS) are still searched.
			entry, err := d.findInEnvPaths(ctx, uuid, arch)
			if err != nil {
				return nil, err
			}
			if entry != nil {
				return d.memo(uuid, *entry), nil
			}
			return nil, fmt.Errorf("%w for UUID %s (negative cache)", ErrNotFound, uuid)
		}
		if ce, ok := d.opts.Cache.Get(uuid); ok {
			return d.memo(uuid, DsymEntry{
				UUID: ce.UUID, Path: ce.Path, Arch: ce.Arch, ImageName: ce.ImageName, Source: "cache",
			}), nil
		}
	}

	// 3-9. Source fallback chain. A non-nil error from any source (timeout,
	// ctx cancel) aborts the chain; a nil error with nil entry just means
	// "not found here, try next source".
	sources := []func(context.Context, string, string) (*DsymEntry, error){
		d.findViaSpotlight,
		d.findInArchives,
		d.findInDerivedData,
		d.findInFrameworks,
		d.findInDownloads,
		d.findInToolchain,
		d.findInEnvPaths,
	}
	for _, src := range sources {
		entry, err := src(ctx, uuid, arch)
		if err != nil {
			return nil, err
		}
		if entry != nil {
			d.cachePositive(*entry)
			return d.memo(uuid, *entry), nil
		}
	}

	d.cacheNegative(uuid)
	return nil, fmt.Errorf("%w: UUID %s", ErrNotFound, uuid)
}

func (d *Discoverer) memo(uuid string, e DsymEntry) *DsymEntry {
	d.mu.Lock()
	d.mem[uuid] = e
	d.mu.Unlock()
	return &e
}

func (d *Discoverer) cachePositive(e DsymEntry) {
	if d.opts.SkipCache || d.opts.Cache == nil {
		return
	}
	info, err := os.Stat(e.Path)
	if err != nil {
		return
	}
	_ = d.opts.Cache.Put(CacheEntry{
		UUID: e.UUID, Path: e.Path, Arch: e.Arch, ImageName: e.ImageName, MTime: info.ModTime().Unix(),
	})
}

func (d *Discoverer) cacheNegative(uuid string) {
	if d.opts.SkipCache || d.opts.Cache == nil || d.opts.NegCacheTTL <= 0 {
		return
	}
	_ = d.opts.Cache.PutNegativeSeconds(uuid, d.opts.NegCacheTTL)
}

// isHardToolError decides whether a source's tool error should abort the whole
// Find chain (true: timeout or ctx cancellation) or just skip to the next
// source (false: tool missing, binary unreadable, etc.).
func isHardToolError(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	if IsTimeoutError(err) {
		return true
	}
	return ctx.Err() != nil
}

// mdfindPathsForUUIDFn is mdfindPathsForUUID behind a function-typed var so
// tests can substitute a stub that simulates Spotlight returning stale paths
// (a bundle whose DWARF no longer carries the requested UUID) without having
// to wait for spindump or rebuild the Spotlight index. The matchDsymBundle
// loop in findViaSpotlight is the code under test; this seam isolates the
// shell-out so the loop's stale-result handling can be exercised directly.
var mdfindPathsForUUIDFn = mdfindPathsForUUID

// mdfindPathsForUUID queries Spotlight for dSYM bundles indexed with the
// given UUID and returns the non-empty result lines. Tool errors propagate
// to the caller so isHardToolError can decide whether to abort the Find
// chain.
func mdfindPathsForUUID(ctx context.Context, uuid string) ([]string, error) {
	res, err := ExecRun(ctx, 0, "mdfind", fmt.Sprintf(`com_apple_xcode_dsym_uuids == %q`, uuid))
	if err != nil {
		return nil, err
	}
	var paths []string
	for _, p := range strings.Split(strings.TrimSpace(string(res.Stdout)), "\n") {
		p = strings.TrimSpace(p)
		if p != "" {
			paths = append(paths, p)
		}
	}
	return paths, nil
}

// findViaSpotlight queries mdfind for dSYMs indexed with the given UUID.
// Spotlight is the fastest source when the index is warm. Stale results
// (bundle moved or UUID changed since the last index update) are skipped:
// matchDsymBundle returns nil for a path whose DWARF no longer carries the
// requested UUID, and the loop tries the next result rather than aborting
// the source.
func (d *Discoverer) findViaSpotlight(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	if d.opts.SkipSpotlight {
		return nil, nil
	}
	paths, err := mdfindPathsForUUIDFn(ctx, uuid)
	if err != nil {
		if isHardToolError(ctx, err) {
			return nil, err
		}
		return nil, nil
	}
	for _, path := range paths {
		entry, err := matchDsymBundle(ctx, path, uuid, arch)
		if err != nil {
			return nil, err
		}
		if entry != nil {
			entry.Source = "spotlight"
			return entry, nil
		}
	}
	return nil, nil
}

// findInArchives walks ~/Library/Developer/Xcode/Archives (and user overrides).
func (d *Discoverer) findInArchives(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	return walkRoots(ctx, d.opts.ArchivesPaths, uuid, arch, "archives")
}

// findInDerivedData walks ~/Library/Developer/Xcode/DerivedData.
func (d *Discoverer) findInDerivedData(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	return walkRoots(ctx, d.opts.DerivedDataPaths, uuid, arch, "deriveddata")
}

// findInDownloads walks ~/Downloads (shallow). Users often drop App Store
// Connect "dSYMs.zip" extractions here.
func (d *Discoverer) findInDownloads(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	return walkRoots(ctx, d.opts.DownloadsPaths, uuid, arch, "downloads")
}

// findInToolchain walks $(xcode-select -p)/Toolchains for system framework dSYMs.
func (d *Discoverer) findInToolchain(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	paths := d.opts.ToolchainPaths
	if len(paths) == 0 && !d.opts.SkipDefaults {
		if res, err := ExecRun(ctx, 0, "xcode-select", "-p"); err == nil {
			base := strings.TrimSpace(string(res.Stdout))
			if base != "" {
				paths = []string{filepath.Join(base, "Toolchains")}
			}
		}
	}
	return walkRoots(ctx, paths, uuid, arch, "toolchain")
}

// findInFrameworks scans the current working directory (+ any user-provided
// framework roots) for *.xcframework, Carthage/Build, and Pods — common
// locations for third-party dSYMs inside an app project checkout.
//
// The walk is bounded by DefaultFrameworkScanTimeout so an unrelated monorepo
// cwd can't stall dSYM discovery. A child-ctx deadline is swallowed as a miss
// (continue the Find chain); parent-ctx cancellation still propagates.
func (d *Discoverer) findInFrameworks(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	roots := append([]string{}, d.opts.FrameworkRoots...)
	if !d.opts.SkipDefaults {
		if cwd, err := os.Getwd(); err == nil {
			roots = append(roots, cwd)
		}
	}
	if len(roots) == 0 {
		return nil, nil
	}
	scanCtx, cancel := context.WithTimeout(withBudgetedScan(ctx), DefaultFrameworkScanTimeout())
	defer cancel()
	entry, err := walkRoots(scanCtx, roots, uuid, arch, "frameworks")
	if err != nil {
		// Parent-ctx cancellation or other hard errors propagate. A child-ctx
		// deadline (parent still alive) means "exhausted our budget here" —
		// let the Find chain try the next source.
		if ctx.Err() == nil && (errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled)) {
			return nil, nil
		}
		return nil, err
	}
	return entry, nil
}

// findInEnvPaths walks XCSYM_DSYM_PATHS entries.
func (d *Discoverer) findInEnvPaths(ctx context.Context, uuid, arch string) (*DsymEntry, error) {
	return walkRoots(ctx, d.opts.UserPaths, uuid, arch, "env")
}

// walkForDsymUUIDFn is walkForDsymUUID behind a function-typed var so tests
// can substitute a stub that simulates cross-root match/mismatch outcomes
// without having to synthesize real dSYM bundles (the UUID/arch ordering bug
// that walkRoots guards against can't be reproduced with real fixtures —
// slice UUIDs are content-hashes, so "same UUID, different arch across two
// dSYMs" is physically impossible in real dwarfdump output).
var walkForDsymUUIDFn = walkForDsymUUID

// readUUIDsFn reads a dSYM binary's UUIDs; a var so tests can count and stub the reads.
var readUUIDsFn = ReadUUIDs

// walkDirFn walks a root; a var so tests can count the walks.
var walkDirFn = func(root string, fn fs.WalkDirFunc) error { return filepath.WalkDir(root, fn) }

type budgetedScanKey struct{}

// withBudgetedScan marks ctx as a deadline-bounded scan (findInFrameworks),
// which may reuse a walk its own deadline cut short; other callers re-walk.
func withBudgetedScan(ctx context.Context) context.Context {
	return context.WithValue(ctx, budgetedScanKey{}, true)
}

// rootIndex is one walk of a root: the .dSYM bundles in walk order, and the
// error that stopped the walk early (nil when it finished).
type rootIndex struct {
	bundles []string
	err     error
}

// forEachDsymBundle calls visit for each .dSYM bundle under root in walk
// order, until visit returns false. It walks root once per run when ctx
// carries the run's memo, recording the bundles. A walk its deadline cut
// short is redone by a caller without a budget; one its visitor stopped is
// not recorded. It returns the error that cut the walk short.
func forEachDsymBundle(ctx context.Context, root string, visit func(bundle string) bool) error {
	memo, _ := ctx.Value(uuidReadMemoKey{}).(*uuidReadMemo)
	budgeted, _ := ctx.Value(budgetedScanKey{}).(bool)
	if memo != nil {
		memo.mu.Lock()
		idx, ok := memo.roots[root]
		memo.mu.Unlock()
		if ok && (idx.err == nil || budgeted) {
			for _, b := range idx.bundles {
				if !visit(b) {
					return nil
				}
			}
			return idx.err
		}
	}
	var bundles []string
	var walkErr error
	stopped := false
	_ = walkDirFn(root, func(path string, dir fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			walkErr = ctx.Err()
			return filepath.SkipAll
		}
		if err != nil {
			// Per-dir error (permission denied on one subdir) shouldn't abort
			// the whole walk — just skip this subtree.
			return filepath.SkipDir
		}
		if dir.IsDir() && strings.HasSuffix(path, ".dSYM") {
			bundles = append(bundles, path)
			if !visit(path) {
				stopped = true
				return filepath.SkipAll
			}
			return filepath.SkipDir
		}
		return nil
	})
	if memo != nil && !stopped {
		memo.mu.Lock()
		if memo.roots == nil {
			memo.roots = map[string]rootIndex{}
		}
		if prev, ok := memo.roots[root]; !ok || prev.err != nil {
			memo.roots[root] = rootIndex{bundles: bundles, err: walkErr}
		}
		memo.mu.Unlock()
	}
	if stopped {
		return nil
	}
	return walkErr
}

// walkRoots walks the given roots in order, returning the best entry found.
// An exact-arch match in any root wins immediately and short-circuits the
// loop. If every root only yields mismatches (UUID matches, arch differs),
// the first mismatch is returned — ordered by root list, not by whichever
// root we happened to hit first. This protects against a root with a
// wrong-arch dSYM masking a later root with the correct arch slice.
//
// A non-nil error aborts the source (never a per-root error that would make
// a later root unreachable — walkForDsymUUID returns errors only for ctx
// cancellation and tool timeouts, both of which correctly terminate the
// whole Find chain).
func walkRoots(ctx context.Context, roots []string, uuid, arch, source string) (*DsymEntry, error) {
	var firstMismatch *DsymEntry
	for _, root := range roots {
		if root == "" {
			continue
		}
		if _, err := os.Stat(root); err != nil {
			continue
		}
		entry, err := walkForDsymUUIDFn(ctx, root, uuid, arch)
		if err != nil {
			return nil, err
		}
		if entry == nil {
			continue
		}
		if arch == "" || entry.Arch == arch {
			entry.Source = source
			return entry, nil
		}
		if firstMismatch == nil {
			firstMismatch = entry
			firstMismatch.Source = source
		}
	}
	return firstMismatch, nil
}

// walkForDsymUUID walks root looking for any *.dSYM whose DWARF binary
// contains the requested UUID. When arch is provided, prefers the exact
// arch slice; if only a different slice exists, still returns the entry so
// VerifyImages can classify as mismatch rather than miss.
//
// Returns an error only for ctx cancellation or tool timeouts — per-dSYM
// read failures are swallowed so a malformed bundle can't abort the walk.
func walkForDsymUUID(ctx context.Context, root, uuid, arch string) (*DsymEntry, error) {
	var match, mismatch *DsymEntry
	var matchErr error
	// After a match the walk goes on, so the run's record of this root is
	// complete for the next image's lookup.
	walkErr := forEachDsymBundle(ctx, root, func(bundle string) bool {
		if match != nil {
			return true
		}
		entry, err := matchDsymBundle(ctx, bundle, uuid, arch)
		if err != nil {
			matchErr = err
			return false
		}
		if entry == nil {
			return true
		}
		if arch == "" || entry.Arch == arch {
			match = entry
		} else if mismatch == nil {
			mismatch = entry
		}
		return true
	})
	if matchErr != nil {
		return nil, matchErr
	}
	if match != nil {
		return match, nil
	}
	if walkErr != nil {
		return nil, walkErr
	}
	return mismatch, nil
}

// matchDsymBundle returns a DsymEntry when the dSYM at bundlePath contains
// the requested UUID. Arch preference: exact match wins; otherwise any slice
// with the right UUID is returned (caller classifies as mismatch).
//
// A malformed or unreadable bundle returns (nil, nil) — caller should move
// on. Only ctx cancellation / tool timeouts propagate.
func matchDsymBundle(ctx context.Context, bundlePath, uuid, arch string) (*DsymEntry, error) {
	dwarf := filepath.Join(bundlePath, "Contents", "Resources", "DWARF")
	entries, err := os.ReadDir(dwarf)
	if err != nil {
		return nil, nil
	}
	var fallback *DsymEntry
	for _, e := range entries {
		bin := filepath.Join(dwarf, e.Name())
		uuids, err := readBundleUUIDs(ctx, bin)
		if err != nil {
			if isHardToolError(ctx, err) {
				return nil, err
			}
			continue
		}
		for _, u := range uuids {
			if u.UUID != uuid {
				continue
			}
			entry := &DsymEntry{UUID: uuid, Path: bundlePath, Arch: u.Arch, ImageName: e.Name()}
			if arch == "" || u.Arch == arch {
				return entry, nil
			}
			if fallback == nil {
				fallback = entry
			}
		}
	}
	return fallback, nil
}
