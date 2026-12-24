/**
 * fs.watch that is safe to close right after opening it in Bun on Linux.
 *
 * There Bun registers a watched folder's contents on its worker threads. Up to at least 1.3.10,
 * close() during that work makes the worker lock a mutex it already holds. The thread is lost for
 * good; once all are, watchers miss changes in subfolders and async file reads never finish. Bun
 * 1.5.0 does not have the bug: once every Bun we build and ship with is that new, import from 'fs' again.
 */
import { watch as fsWatch } from 'fs';

/** Bun does not tell when it is done registering, so a younger watcher is closed at this age */
export const MIN_AGE_MS = 5000;

type Listener = (...args: unknown[]) => void;

function watchThenCloseLate(...args: unknown[]): ReturnType<typeof fsWatch> {
  const openedAt = performance.now();
  let closed = false;
  const listener = args.at(-1);
  if (typeof listener === 'function') {
    args[args.length - 1] = (...event: unknown[]) => {
      if (!closed) (listener as Listener)(...event);
    };
  }

  const watcher = (fsWatch as (...args: unknown[]) => ReturnType<typeof fsWatch>)(...args);
  const close = watcher.close.bind(watcher);
  watcher.close = () => {
    if (closed) return;
    closed = true;
    const wait = MIN_AGE_MS - (performance.now() - openedAt);
    if (wait <= 0) {
      close();
      return;
    }
    // To the caller it is closed: no events, no errors (the folder may be deleted by now), and
    // it does not keep the process running
    watcher.on('error', () => {});
    watcher.unref();
    setTimeout(close, wait).unref();
  };
  return watcher;
}

export const watch: typeof fsWatch =
  process.platform === 'linux' && process.versions.bun ? (watchThenCloseLate as typeof fsWatch) : fsWatch;
