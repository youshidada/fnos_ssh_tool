import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, copyFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageRoot = path.join(projectRoot, 'packaging', 'fnos');
const frontendDist = path.join(projectRoot, 'dist');
const serverBundle = path.join(projectRoot, 'build', 'fn-webssh-server.cjs');
const packageApp = path.join(packageRoot, 'app');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
}

function locateFnpack() {
  if (process.env.FNPACK_BIN) return process.env.FNPACK_BIN;
  const name = process.platform === 'win32' ? 'fnpack.exe' : 'fnpack';
  const local = path.join(projectRoot, 'tools', name);
  return existsSync(local) ? local : name;
}

function removeMacMetadata(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.name === '.DS_Store') rmSync(entryPath, { force: true });
    else if (entry.isDirectory()) removeMacMetadata(entryPath);
  }
}

if (!existsSync(packageRoot)) throw new Error(`fnOS package template not found: ${packageRoot}`);
const packageManager = process.env.PNPM_BIN || (process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm');
run(packageManager, ['build'], { shell: process.platform === 'win32' });

if (!existsSync(frontendDist) || !existsSync(serverBundle)) {
  throw new Error('Frontend or server bundle is missing after build.');
}

const packageDist = path.join(packageApp, 'dist');
rmSync(packageDist, { recursive: true, force: true });
mkdirSync(packageDist, { recursive: true });
cpSync(frontendDist, packageDist, { recursive: true });
copyFileSync(serverBundle, path.join(packageApp, 'server.cjs'));
mkdirSync(path.join(packageRoot, 'wizard'), { recursive: true });
removeMacMetadata(packageRoot);

run(locateFnpack(), ['build', '--directory', packageRoot], { cwd: packageRoot });
const candidates = readdirSync(packageRoot).filter((name) => name.toLowerCase().endsWith('.fpk'));
if (candidates.length !== 1) throw new Error(`Expected one FPK in ${packageRoot}, found ${candidates.length}`);
const builtPackage = path.join(packageRoot, candidates[0]);
if (!existsSync(builtPackage)) throw new Error(`fnpack returned without producing ${builtPackage}`);
console.log(`Built ${builtPackage}`);
