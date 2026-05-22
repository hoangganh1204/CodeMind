import { writeFileSync, existsSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import type { CliConfig } from '../config.js';

export function installGitHook(config: CliConfig, cwd = process.cwd()): void {
  const hookDir = join(cwd, '.git', 'hooks');
  if (!existsSync(hookDir)) {
    throw new Error('No .git directory found. Run this inside a git repo.');
  }

  const hookPath = join(hookDir, 'post-commit');
  const script = `#!/bin/bash
# CodeMind post-commit hook — auto-capture commits
COMMIT=$(git log -1 --format='%H')
MESSAGE=$(git log -1 --format='%s')
AUTHOR=$(git log -1 --format='%an')
REPO=$(git remote get-url origin 2>/dev/null || basename "$(git rev-parse --show-toplevel)")
FILES=$(git diff-tree --no-commit-id -r --name-only HEAD | tr '\\n' ',' | sed 's/,$//')
DIFF=$(git diff HEAD~1 HEAD 2>/dev/null | head -c 8000 | python3 -c "import sys,json; print(json.dumps(sys.stdin.read()))" 2>/dev/null || echo '""')

curl -s -X POST "${config.api_url}/api/v1/webhooks/local/${config.project_id}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${config.jwt_token ?? ''}" \\
  -d "{\\"commit_sha\\":\\"$COMMIT\\",\\"commit_message\\":\\"$MESSAGE\\",\\"author_name\\":\\"$AUTHOR\\",\\"repo\\":\\"$REPO\\",\\"files_changed\\":\\"$FILES\\",\\"diff\\":$DIFF}" \\
  > /dev/null 2>&1 || true

echo "[codemind] commit captured"
`;

  writeFileSync(hookPath, script, 'utf-8');
  chmodSync(hookPath, 0o755);
}
