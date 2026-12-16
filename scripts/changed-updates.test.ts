import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { changedUpdates, writeChangedUpdates } from "./changed-updates.js";

const OLD_MTIME_SECONDS = 1;

function withScratch(files: Record<string, string>, body: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "changed-updates-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content);
    }
    body(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("changedUpdates", () => {
  it("keeps only updates whose content differs from disk or whose file is missing", () => {
    withScratch({ "same.md": "unchanged\n", "edited.md": "old\n" }, (dir) => {
      const same = { path: path.join(dir, "same.md"), content: "unchanged\n", label: "same" };
      const edited = { path: path.join(dir, "edited.md"), content: "new\n", label: "edited" };
      const missing = { path: path.join(dir, "missing.md"), content: "created\n", label: "missing" };

      assert.deepEqual(changedUpdates([same, edited, missing]), [edited, missing]);
    });
  });

  it("counts a trailing-newline difference as a change", () => {
    withScratch({ "a.txt": "27.10.0" }, (dir) => {
      const update = { path: path.join(dir, "a.txt"), content: "27.10.0\n", label: "a" };

      assert.deepEqual(changedUpdates([update]), [update]);
    });
  });
});

describe("writeChangedUpdates", () => {
  it("writes only changed updates, leaves a matching file's mtime untouched, and returns what it wrote", () => {
    withScratch({ "same.md": "unchanged\n", "edited.md": "old\n" }, (dir) => {
      const same = { path: path.join(dir, "same.md"), content: "unchanged\n", label: "same" };
      const edited = { path: path.join(dir, "edited.md"), content: "new\n", label: "edited" };
      const missing = { path: path.join(dir, "missing.md"), content: "created\n", label: "missing" };
      fs.utimesSync(same.path, OLD_MTIME_SECONDS, OLD_MTIME_SECONDS);

      const written = writeChangedUpdates([same, edited, missing]);

      assert.deepEqual(
        {
          written,
          sameMtimeMs: fs.statSync(same.path).mtimeMs,
          contents: [edited.path, missing.path].map((p) => fs.readFileSync(p, "utf8")),
          leftovers: fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")),
        },
        {
          written: [edited, missing],
          sameMtimeMs: OLD_MTIME_SECONDS * 1000,
          contents: ["new\n", "created\n"],
          leftovers: [],
        },
      );
    });
  });

  it("leaves every target untouched and no .tmp behind when a temp write fails", () => {
    withScratch({ "a.md": "old\n" }, (dir) => {
      const a = { path: path.join(dir, "a.md"), content: "new\n", label: "a" };
      const orphan = { path: path.join(dir, "no-dir", "b.md"), content: "b\n", label: "b" };

      assert.throws(() => writeChangedUpdates([a, orphan]), { code: "ENOENT" });

      assert.deepEqual(
        { a: fs.readFileSync(a.path, "utf8"), leftovers: fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")) },
        { a: "old\n", leftovers: [] },
      );
    });
  });
});
