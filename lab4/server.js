import { createApp } from '../lab2/server.js';
import { createFunctionsHandler } from './functions/router.js';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
export function createCloudApp(options = {}) {
  return createApp({ ...options, routeHandler: createFunctionsHandler(options) });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createCloudApp({ dataFile: process.env.DATA_FILE || join(root,'..','lab2','data','db.json') });
  const port = Number(process.env.PORT || 3000);
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`ЛР2: http://localhost:${port}/\nЛР4: http://localhost:${port}/lab4\nHealth: /healthz`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
