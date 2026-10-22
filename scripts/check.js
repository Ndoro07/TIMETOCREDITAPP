const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
function check(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    if (entry.isDirectory()) check(name);
    else if (name.endsWith('.js')) {
      const result = spawnSync(process.execPath, ['--check', name], { stdio: 'inherit' });
      if (result.error || result.status !== 0) process.exit(result.status || 1);
    }
  }
}
for (const directory of ['backend', 'frontend', 'test', 'scripts', 'fixtures']) check(directory);
console.log('JavaScript syntax checks passed.');
