/* Builds a Windows x64 portable ZIP from the locked Electron and npm releases. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const cache = join(root, 'node_modules', '.cache', 'picsviewer');
const python = process.env.PICSVIEWER_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const archiveScript = join(root, 'scripts', 'portable-zip.py');
const product = 'PicsViewer';

function run(command, args, options = {}) {
  const { capture = false, ...spawnOptions } = options;
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'ignore'] : 'inherit',
    ...spawnOptions,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.signal}).`);
  return result.stdout?.trim();
}

async function exists(path) {
  return access(path).then(() => true, () => false);
}

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

function download(url, output) {
  run('curl', ['--fail', '--location', '--retry', '2', '--connect-timeout', '20',
    '--max-time', '300', '--silent', '--show-error', '--output', output, url]);
}

async function electronArchive(version, stage) {
  const name = `electron-v${version}-win32-x64.zip`;
  const url = `https://github.com/electron/electron/releases/download/v${version}`;
  const checksums = join(stage, 'SHASUMS256.txt');
  download(`${url}/SHASUMS256.txt`, checksums);
  const entries = (await readFile(checksums, 'utf8')).split(/\r?\n/);
  const fields = entries.map((line) => /^(\w{64})\s+\*?(.+)$/.exec(line));
  const expected = fields.find((field) => field?.[2] === name)?.[1];
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error(`Missing official SHA-256 for ${name}.`);
  }

  const cached = join(cache, name);
  if (await exists(cached) && await sha256(cached) === expected) return cached;

  const downloaded = join(stage, name);
  console.log(`Downloading ${name}`);
  download(`${url}/${name}`, downloaded);
  if (await sha256(downloaded) !== expected) throw new Error(`Incorrect SHA-256 for ${name}.`);
  await rename(downloaded, cached);
  return cached;
}

function git(args) {
  try {
    return run('git', args, { capture: true });
  } catch {
    return undefined;
  }
}

function installWindowsPackages(appDir) {
  const npm = process.env.npm_execpath;
  const args = ['ci', '--omit=dev', '--os=win32', '--cpu=x64', '--ignore-scripts', '--no-audit', '--no-fund'];
  if (npm) {
    run(process.execPath, [npm, ...args], { cwd: appDir });
  } else {
    if (process.platform === 'win32') {
      throw new Error('Spusťte sestavení z kořene projektu příkazem npm run build.');
    }
    run('npm', args, { cwd: appDir });
  }
}

async function stageApplication(stage, electron, buildInfo) {
  const runtime = join(stage, product);
  run(python, [archiveScript, 'extract', electron, runtime]);
  await rename(join(runtime, 'electron.exe'), join(runtime, `${product}.exe`));
  await rm(join(runtime, 'resources', 'default_app.asar'), { force: true });

  const appDir = join(runtime, 'resources', 'app');
  await mkdir(appDir, { recursive: true });
  await cp(join(root, 'src'), join(appDir, 'src'), { recursive: true });
  for (const name of ['package.json', 'package-lock.json', 'project.json', 'credits.json']) {
    await copyFile(join(root, name), join(appDir, name));
  }
  await mkdir(join(appDir, 'docs'));
  await copyFile(join(root, 'docs', 'OVLADANI.md'), join(appDir, 'docs', 'OVLADANI.md'));
  await copyFile(join(root, 'docs', 'PORTABLE.md'), join(runtime, 'README.md'));
  for (const name of ['CHANGELOG.md', 'credits.json', 'THIRD-PARTY-NOTICES.md']) {
    if (await exists(join(root, name))) await copyFile(join(root, name), join(runtime, name));
  }
  await copyFile(join(root, 'LICENSE'), join(runtime, 'LICENSE.PICSVIEWER.txt'));
  await writeFile(join(appDir, 'build-info.json'), `${JSON.stringify(buildInfo, null, 2)}\n`);
  installWindowsPackages(appDir);
  await rm(join(appDir, 'node_modules', '.bin'), { recursive: true, force: true });
  return runtime;
}

async function build() {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  const electronVersion = lock.packages?.['node_modules/electron']?.version;
  const isVersion = (value) => /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(value ?? '');
  if (!isVersion(manifest.version) || !isVersion(electronVersion)) {
    throw new Error('Invalid app or Electron version in the npm manifest and lockfile.');
  }
  await access(join(root, manifest.main));
  await mkdir(cache, { recursive: true });
  await mkdir(dist, { recursive: true });
  const stage = await mkdtemp(join(cache, '.package-'));
  try {
    const electron = await electronArchive(electronVersion, stage);
    const revision = git(['rev-parse', 'HEAD']);
    const sourceModified = Boolean(git(['status', '--porcelain']));
    const sourceEpoch = Number(process.env.SOURCE_DATE_EPOCH || git(['log', '-1', '--format=%ct']));
    const date = Number.isFinite(sourceEpoch) ? new Date(sourceEpoch * 1000) : new Date();
    const buildInfo = { version: manifest.version, electron: electronVersion, revision: revision ?? null, sourceModified,
      builtAt: date.toISOString(), platform: 'win32', arch: 'x64' };
    const runtime = await stageApplication(stage, electron, buildInfo);
    const output = join(dist, `${product}-${manifest.version}-win-x64.zip`);
    const packed = join(stage, basename(output));
    run(python, [archiveScript, 'pack', runtime, packed, String(date.getTime() / 1000)]);
    await writeFile(`${packed}.sha256`, `${await sha256(packed)}  ${basename(output)}\n`);
    await rename(packed, output);
    await rename(`${packed}.sha256`, `${output}.sha256`);
    console.log(`Portable archive ready: ${output}`);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

await build();
