const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const configFilePath = path.join(__dirname, '../../backend/config.json');
const config = JSON.parse(fs.readFileSync(configFilePath, 'utf-8'));

const now = new Date();
const currentYear = now.getFullYear();
const currentMonth = now.getMonth() + 1;

const gitRef = process.env.GITHUB_REF || 'refs/heads/dev';
const branch = gitRef.split('/').pop();

let bugfix = config.bugfix || 0;

if (config.year !== currentYear || config.month !== currentMonth) {
  bugfix = 0;
}

if (branch === 'main') {
  const previousCommit = process.env.OMNIPLAYR_PREVIOUS_COMMIT;
  const previousVersion = previousCommit && /^[a-f0-9]{40}$/i.test(previousCommit) && !/^0+$/.test(previousCommit)
    ? JSON.parse(execFileSync('git', ['show', `${previousCommit}:backend/config.json`], {
      cwd: path.join(__dirname, '../..'),
      encoding: 'utf-8',
    }))
    : config;
  bugfix = previousVersion.branch === 'main' && previousVersion.year === currentYear && previousVersion.month === currentMonth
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
