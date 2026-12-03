import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from './src/server.js';

export { handler };
export default handler;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:' + port).origin;
  createServer(handler).listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log('Listening on ' + origin);
  });
}
