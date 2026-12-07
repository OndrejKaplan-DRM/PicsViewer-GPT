// Keep XML processing, PDF drawing and PNG encoding off the Electron UI path.
import { parentPort } from 'node:worker_threads';
import { renderDocument } from './render.js';

parentPort.on('message', async ({ source, format, options }) => {
  try {
    const input = typeof source === 'string' ? source : Buffer.from(source.buffer, source.byteOffset, source.byteLength);
    const result = await renderDocument(input, format, options);
    const bytes = Uint8Array.from(result.bytes);
    parentPort.postMessage({ result: { ...result, bytes } }, [bytes.buffer]);
  } catch (error) {
    parentPort.postMessage({ error: error.message || 'Náhled dokumentu se nepodařilo načíst.' });
  }
});
