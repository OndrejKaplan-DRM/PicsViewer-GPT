/* Bound decoded previews and give the current selection priority over speculative work. */
const concurrency = 3;
const backgroundConcurrency = 2;
const storedBytesLimit = 64 * 1024 * 1024;
const storedCountLimit = 96;
const waitingLimit = 42;

export function createPreviewCache(api) {
  const available = new Map();
  const pending = new Map();
  const waiting = [];
  let active = 0;
  let activeBackground = 0;
  let storedBytes = 0;

  function retain(key, result) {
    const bytes = result.bytes.byteLength;
    if (bytes > storedBytesLimit) return;
    available.set(key, result);
    storedBytes += bytes;
    while (storedBytes > storedBytesLimit || available.size > storedCountLimit) {
      const oldest = available.keys().next().value;
      storedBytes -= available.get(oldest).bytes.byteLength;
      available.delete(oldest);
    }
  }

  function run() {
    while (active < concurrency && waiting.length) {
      waiting.sort((left, right) => left.priority - right.priority);
      const job = waiting[0];
      const background = job.priority > 0;
      if (background && activeBackground >= backgroundConcurrency) return;
      waiting.shift();
      active++;
      if (background) activeBackground++;
      Promise.resolve().then(() => api.preview(job.entry, job.options)).then((result) => {
        if (!result?.bytes?.byteLength) throw new Error('Náhled je prázdný.');
        retain(job.key, result);
        job.resolve(result);
      }).catch(job.reject).finally(() => {
        pending.delete(job.key);
        active--;
        if (background) activeBackground--;
        run();
      });
    }
  }

  function get(entry, options, priority = 0) {
    const key = JSON.stringify([entry.id, entry.modified, entry.size, options.maxSize, Boolean(options.full)]);
    if (available.has(key)) {
      const result = available.get(key);
      available.delete(key);
      available.set(key, result);
      return Promise.resolve(result);
    }
    const inProgress = pending.get(key);
    if (inProgress) {
      inProgress.priority = Math.min(inProgress.priority, priority);
      run();
      return inProgress.promise;
    }
    let resolve;
    let reject;
    const promise = new Promise((ok, error) => {
      resolve = ok;
      reject = error;
    });
    const job = { key, entry, options, priority, promise, resolve, reject };
    if (waiting.length >= waitingLimit) {
      const farthest = waiting.reduce((worst, item) => item.priority >= worst.priority ? item : worst);
      if (farthest.priority < priority) return Promise.reject(new Error('Náhled byl přeskočen.'));
      waiting.splice(waiting.indexOf(farthest), 1);
      pending.delete(farthest.key);
      farthest.reject(new Error('Náhled byl přeskočen.'));
    }
    pending.set(key, job);
    waiting.push(job);
    run();
    return promise;
  }

  return { get };
}
