# Migrating from xcsym

Axiom replaced its crash symbolication tool `xcsym` with [axsym](/reference/axsym-ref). The subcommands, flags, input formats and exit codes are the same, and the JSON keeps every xcsym field, so most scripts need only the new name.

## Name Map

| xcsym | axsym |
|---|---|
| `xcsym crash`, `verify`, `resolve`, `find-dsym`, `list-dsyms`, `anonymize`, `triage` | `axsym` with the same subcommand and flags |
| `XCSYM_DSYM_PATHS`, `XCSYM_NEG_CACHE_TTL`, `XCSYM_EXEC_TIMEOUT`, `XCSYM_FRAMEWORK_SCAN_TIMEOUT` | `AXSYM_DSYM_PATHS`, `AXSYM_NEG_CACHE_TTL`, `AXSYM_EXEC_TIMEOUT`, `AXSYM_FRAMEWORK_SCAN_TIMEOUT` |
| MCP tools `axiom_xcsym_crash`, `_triage`, `_resolve`, `_find_dsym`, `_list_dsyms`, `_verify`, `_anonymize` | `axiom_axsym_crash`, `_triage`, `_resolve`, `_find_dsym`, `_list_dsyms`, `_verify`, `_anonymize` |
| MCP server `AXIOM_XCSYM_PATH`, `AXIOM_XCSYM_TIMEOUT` | `AXIOM_AXSYM_PATH`, `AXIOM_AXSYM_TIMEOUT` |
| `"tool": "xcsym"` in JSON output | `"tool": "axsym"` |
| Cache in `~/Library/Caches/xcsym/` | Cache in `~/Library/Caches/axsym/`, started fresh |

## What Still Works for Now

- The `XCSYM_*` variables are still read, with a warning, when the matching `AXSYM_*` one isn't set. Rename them in your shell profile and CI.
- The MCP server still reads `AXIOM_XCSYM_TIMEOUT`, with a warning. It ignores `AXIOM_XCSYM_PATH`, which pointed at the old binary; set `AXIOM_AXSYM_PATH` instead.
- The old MCP tool names are gone. If your MCP client allowlists tools by name, replace each `axiom_xcsym_` name with the matching `axiom_axsym_` one.

## What Changed

- A remembered miss now skips only Archives, DerivedData and Downloads, and the Missing image's reason says what was searched.
- A broken Xcode toolchain is reported as a tool error (exit 5) instead of every image showing as missing.
- `list-dsyms --source=toolchain` and `--source=frameworks` list their real folders.
- A Spotlight (`mdfind`) timeout prints a warning and the search continues, instead of exiting 6.
- `verify` exits 5 (tool error), not 3 (UUID mismatch), when an explicit `--dsym` can't be read.
- With a matched dSYM, `crash` lists inlined calls as extra frames marked `inlined`, with source file and line, as Organizer does.
- MetricKit stacks read crashing frame first, and the main image is the one holding your app's `main`, not the first image on the stack.

Ask your assistant to update scripts that call xcsym, or see the [axsym reference](/reference/axsym-ref) for the full command set.
