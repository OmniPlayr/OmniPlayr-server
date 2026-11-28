import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const pluginsRoot = 'src/plugins';
const app = JSON.parse(readFileSync('package.json', 'utf8'));
const dependencies = new Map();

if (existsSync(pluginsRoot)) {
    for (const folder of readdirSync(pluginsRoot).sort()) {
        const path = join(pluginsRoot, folder, 'package.json');
        if (!existsSync(path)) continue;
        const plugin = JSON.parse(readFileSync(path, 'utf8'));
        for (const [name, version] of Object.entries(plugin.dependencies ?? {})) {
            if (!app.dependencies?.[name] && !app.devDependencies?.[name] && !dependencies.has(name)) {
                dependencies.set(name, version);
            }
        }
    }
}

if (dependencies.size) {
    const packages = Array.from(dependencies, ([name, version]) => `${name}@${version}`);
    execFileSync('npm', ['install', '--no-save', '--package-lock=false', '--', ...packages], { stdio: 'inherit' });
}
