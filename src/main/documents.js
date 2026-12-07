// Dispatch document previews to a reusable worker and bound stale work during navigation.
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { readSource } from './library.js';

const DEADLINE = 20_000;
let worker;
let active;
let pending;
let deadline;

function finish(error, result) {
  clearTimeout(deadline);
  if (!active) return;
  if (error) active.reject(error);
  else active.resolve(result);
  active = undefined;
  const next = pending;
  pending = undefined;
  if (next) void run(next);
  else worker?.unref();
}

function dispose(thread, error) {
  if (worker !== thread) return;
  worker = undefined;
  void thread.terminate().catch(() => {});
  if (active?.thread === thread) finish(error);
}

function getWorker() {
  if (worker) return worker;
  const thread = new Worker(new URL('./documents/worker.js', import.meta.url));
  thread.on('message', ({ error, result }) => {
    if (worker === thread && active?.thread === thread) finish(error && new Error(error), result);
  });
  thread.on('error', error => dispose(thread, error));
  thread.on('exit', () => dispose(thread, new Error('Vykreslení náhledu bylo přerušeno.')));
  worker = thread;
  return worker;
}

async function run(job) {
  active = job;
  try {
    const { entry, format, options } = job;
    const input = await readSource(entry);
    const source = typeof input === 'string' ? input : Uint8Array.from(input);
    const thread = getWorker();
    job.thread = thread;
    thread.ref();
    if (typeof source === 'string') thread.postMessage({ source, format, options });
    else thread.postMessage({ source, format, options }, [source.buffer]);
    deadline = setTimeout(() => dispose(thread, new Error('Vykreslení náhledu trvalo příliš dlouho.')), DEADLINE);
  } catch (error) {
    finish(error);
  }
}

export async function documentPreview(entry, options = {}) {
  const format = path.extname(entry.member ?? entry.path).slice(1).toUpperCase();
  return new Promise((resolve, reject) => {
    const job = { entry, format, options, resolve, reject };
    if (!active) {
      void run(job);
    } else {
      pending?.reject(new Error('Náhled vystřídal novější výběr.'));
      pending = job;
    }
  });
}
