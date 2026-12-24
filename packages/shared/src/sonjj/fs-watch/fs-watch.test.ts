/**
 * Runs in a child process: without the workaround the bug hangs the process it happens in.
 */
import { expect, it } from 'bun:test';
import { join } from 'path';

const CHILD = `
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { watch } from ${JSON.stringify(join(import.meta.dir, 'index.ts'))};

const top = mkdtempSync(join(tmpdir(), 'fs-watch-'));
function tree(name) {
  const dir = join(top, name);
  for (const sub of ['a/b', 'c/d', 'e/f']) {
    mkdirSync(join(dir, sub), { recursive: true });
    writeFileSync(join(dir, sub, 'file'), 'before');
  }
  return dir;
}

let afterClose = 0;
for (let i = 0; i < 40; i++) {
  const dir = tree('closed-' + i);
  const watcher = watch(dir, { recursive: true }, () => { afterClose++; });
  watcher.close();
  watcher.close();
  if (i % 2) rmSync(dir, { recursive: true });
  else writeFileSync(join(dir, 'a/b/file'), 'after');
}

const dir = tree('open');
let seen = false;
watch(dir, { recursive: true }, (_event, name) => { if (name?.includes('file')) seen = true; });
await Bun.sleep(300);
writeFileSync(join(dir, 'a/b/file'), 'after');
for (let i = 0; i < 80 && !seen; i++) await Bun.sleep(25);
const content = await readFile(join(dir, 'a/b/file'), 'utf8');
rmSync(top, { recursive: true, force: true });
console.log(JSON.stringify({ seen, content, afterClose }));
process.exit(0);
`;

it('closing watchers right after opening them breaks no later watcher or file read', async () => {
  const child = Bun.spawn([process.execPath, '-e', CHILD], { stdout: 'pipe', stderr: 'pipe', timeout: 12_000, killSignal: 'SIGKILL' });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  await child.exited;
  expect(err).toBe('');
  expect(out.trim()).toBe(JSON.stringify({ seen: true, content: 'after', afterClose: 0 }));
}, 15_000);

it('a closed watcher does not keep the process running', async () => {
  const script = `import { watch } from ${JSON.stringify(join(import.meta.dir, 'index.ts'))};
    watch(${JSON.stringify(import.meta.dir)}, () => {}).close();`;
  const child = Bun.spawn([process.execPath, '-e', script], { timeout: 4000, killSignal: 'SIGKILL' });
  expect(await child.exited).toBe(0);
});
