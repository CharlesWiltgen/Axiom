import fs from 'node:fs';

export function changedUpdates(updates) {
  return updates.filter((u) => !fs.existsSync(u.path) || fs.readFileSync(u.path, 'utf8') !== u.content);
}

// Rewriting an identical file only bumps its mtime; on a git-dirty bundle source that makes
// pre-deploy 12b report the MCP bundle stale. Writes go to temp files first, then rename.
export function writeChangedUpdates(updates) {
  const pending = changedUpdates(updates);
  const tempFiles = [];
  try {
    for (const update of pending) {
      const tempPath = update.path + '.tmp';
      tempFiles.push(tempPath);
      fs.writeFileSync(tempPath, update.content);
    }
    for (let i = 0; i < pending.length; i++) {
      fs.renameSync(tempFiles[i], pending[i].path);
    }
  } catch (err) {
    for (const tempFile of tempFiles) {
      try {
        fs.unlinkSync(tempFile);
      } catch (cleanupErr) {
        if (cleanupErr.code !== 'ENOENT') console.error(`could not remove ${tempFile}: ${cleanupErr.message}`);
      }
    }
    throw err;
  }
  return pending;
}
