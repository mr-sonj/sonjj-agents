/**
 * Syncthing, which sharing folders runs on (packages/server-core/src/sonjj/team).
 * To upgrade: the version, and the hashes from the release's sha256sum.txt.asc.
 */

import { $ } from 'bun';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { join } from 'path';
import { extractZip, getPlatformKey, verifySha256, type BuildConfig } from './common';

export const SYNCTHING_VERSION = '2.2.0';

/** By platform and arch: the name in the release, and its SHA-256 */
export const SYNCTHING_FILES: Record<string, [file: string, sha256: string]> = {
  'darwin-arm64': [`syncthing-macos-arm64-v${SYNCTHING_VERSION}.zip`, '03b1a6e64ee32d953d3f4739e6e5134eb8ad6595045a55c1961427e47f3b73c4'],
  'darwin-x64': [`syncthing-macos-amd64-v${SYNCTHING_VERSION}.zip`, 'dbeed9ad6030fa4c1fbc8dd4871dd212711846346193e3ba8ff639575f60962f'],
  'linux-arm64': [`syncthing-linux-arm64-v${SYNCTHING_VERSION}.tar.gz`, 'b318c3e4952685cc339587a5039a704e5f6c74fe39dd734b5623306f83ae4a36'],
  'linux-x64': [`syncthing-linux-amd64-v${SYNCTHING_VERSION}.tar.gz`, '7482a95771c7ac7adf1b59dd1c471ca11ab54387c35557a209d09a7b363dcda4'],
  'win32-arm64': [`syncthing-windows-arm64-v${SYNCTHING_VERSION}.zip`, 'd33583e0184a0fbbd0756985f8c521fb488c0a3edacebc0b54ae1e9d0a3e7647'],
  'win32-x64': [`syncthing-windows-amd64-v${SYNCTHING_VERSION}.zip`, 'b1d231de3656f3f0160f0cac88c6652da8e568827971a7b418b2c07de3184315'],
};

const LICENSE = 'syncthing-LICENSE.txt';

/** Into `folder`, with its licence. Nothing to do when this version is there already. */
export async function downloadSyncthing({ platform, arch, electronDir }: Pick<BuildConfig, 'platform' | 'arch' | 'electronDir'>, folder?: string): Promise<void> {
  const key = getPlatformKey(platform, arch);
  const known = SYNCTHING_FILES[key];
  if (!known) throw new Error(`Unsupported Syncthing target: ${key}`);
  const [file, sha256] = known;
  const program = platform === 'win32' ? 'syncthing.exe' : 'syncthing';
  const target = folder ?? join(electronDir, 'resources', 'bin', key);
  const source = `Syncthing ${SYNCTHING_VERSION}, unmodified. Source: https://github.com/syncthing/syncthing/tree/v${SYNCTHING_VERSION}\n\n`;
  const license = join(target, LICENSE);
  if (existsSync(join(target, program)) && existsSync(license) && readFileSync(license, 'utf8').startsWith(source)) return;

  console.log(`Downloading Syncthing ${SYNCTHING_VERSION} for ${key}...`);
  const temp = join(electronDir, '.syncthing-download-temp');
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(join(temp, 'extract'), { recursive: true });
  try {
    const archive = join(temp, file);
    await $`curl -fsSL --retry 3 --retry-delay 2 -o ${archive} ${`https://github.com/syncthing/syncthing/releases/download/v${SYNCTHING_VERSION}/${file}`}`;
    if (!await verifySha256(archive, sha256)) throw new Error('Syncthing checksum verification failed');
    if (file.endsWith('.zip')) await extractZip(archive, join(temp, 'extract'));
    else await $`tar -xzf ${archive} -C ${join(temp, 'extract')}`;
    // By its exact place: the archive has settings for other programs that are called `syncthing` too
    const unpacked = join(temp, 'extract', file.replace(/\.(zip|tar\.gz)$/, ''));
    mkdirSync(target, { recursive: true });
    copyFileSync(join(unpacked, program), join(target, program));
    if (platform !== 'win32') await $`chmod +x ${join(target, program)}`.quiet();
    writeFileSync(license, source + readFileSync(join(unpacked, 'LICENSE.txt'), 'utf8'));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
