const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const repoRoot = path.join(__dirname, '../..');
const configPath = 'backend/config.json';
const configFilePath = path.join(repoRoot, configPath);
const config = JSON.parse(fs.readFileSync(configFilePath, 'utf-8'));
const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf-8' });

const now = new Date();
const currentYear = now.getFullYear();
const currentMonth = now.getMonth() + 1;

const gitRef = process.env.GITHUB_REF || 'refs/heads/dev';
const branch = gitRef.split('/').pop();
const previousCommit = process.env.OMNIPLAYR_PREVIOUS_COMMIT ?? '';
const hasPreviousCommit = /^[a-f0-9]{40}$/i.test(previousCommit) && !/^0+$/.test(previousCommit);
const versionOnlyPush = hasPreviousCommit && !git(
  'diff', '--name-only', previousCommit, 'HEAD', '--',
  'backend', 'discovery',
  '.github/scripts/update-backend-version.js',
  '.github/workflows/update-backend-version.yml',
  `:(exclude)${configPath}`,
).trim();
const expectedSuffix = branch === 'main' ? '-release' : '-dev';

// A push from this workflow already contains the version for its branch.
if (versionOnlyPush && config.branch === branch && config.safeVersion?.endsWith(expectedSuffix)) {
  process.exit(0);
}

let bugfix = config.bugfix || 0;

if (config.year !== currentYear || config.month !== currentMonth) {
  bugfix = 0;
}

if (branch === 'main') {
  let previousVersion = config;
  if (hasPreviousCommit) {
    previousVersion = undefined;
    const revisions = git('log', '--first-parent', '--format=%H', previousCommit, '--', configPath).trim();
    for (const revision of revisions.split('\n').filter(Boolean)) {
      const previousContent = git('show', `${revision}:${configPath}`);
      const candidate = JSON.parse(previousContent);
      if (candidate.branch !== 'main' || !candidate.safeVersion?.endsWith('-release')) continue;
      if (versionOnlyPush) {
        fs.writeFileSync(configFilePath, previousContent);
        process.exit(0);
      }
      previousVersion = candidate;
      break;
    }
  }
  bugfix = previousVersion?.branch === 'main' && previousVersion.year === currentYear && previousVersion.month === currentMonth
    ? previousVersion.bugfix + 1
    : 0;
  config.safeVersion = `${currentYear}.${currentMonth}.${bugfix}-release`;
} else {
  bugfix++;
  config.safeVersion = `${currentYear}.${currentMonth}.${bugfix}-dev`;
}

config.version = `${currentYear}.${currentMonth}.${bugfix}`;
config.year = currentYear;
config.month = currentMonth;
config.bugfix = bugfix;
config.branch = branch;

fs.writeFileSync(configFilePath, JSON.stringify(config, null, 4));
