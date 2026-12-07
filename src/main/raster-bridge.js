// Serialize rare-codec jobs and interrupt decoders that exceed their time budget.
import { Worker } from 'node:worker_threads';

const TIME_BUDGET_MS = 20_000;
let activeWorker;
let previousJob = Promise.resolve();

function getWorker() {
  if (!activeWorker) {
    activeWorker = new Worker(new URL('./raster-worker.js', import.meta.url), { execArgv: [] });
  }
  return activeWorker;
}

function submitJob(request) {
  return new Promise((resolve, reject) => {
    const worker = getWorker();
    let timer;
    function clean() {
      clearTimeout(timer);
      worker.off('message', onMessage);
      worker.off('error', fail);
      worker.off('exit', onExit);
      worker.unref();
    }
    function onMessage(result) {
      clean();
      if (result.error) reject(new Error(result.error));
      else resolve(result);
    }
    function fail(error) {
      clean();
      if (activeWorker === worker) activeWorker = undefined;
      void worker.terminate();
      reject(error);
    }
    function onExit() {
      fail(new Error('Dekodér obrázku se neočekávaně ukončil.'));
    }
    worker.ref();
    worker.once('message', onMessage);
    worker.once('error', fail);
    worker.once('exit', onExit);
    timer = setTimeout(() => fail(new Error('Dekódování obrázku překročilo časový limit.')), TIME_BUDGET_MS);
    try {
      worker.postMessage(request);
    } catch (error) {
      fail(error);
    }
  });
}

export function rasterJob(request) {
  const job = previousJob.then(() => submitJob(request));
  previousJob = job.catch(() => {});
  return job;
}
