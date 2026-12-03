// Serves ./app on a random localhost port for the E2E examples.
import http from 'node:http';
import { readFile } from 'node:fs/promises';

export async function serveApp() {
  const server = http.createServer(async (req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^[a-z-]+\.(html|js)$/.test(file)) return res.writeHead(404).end();
    try {
      const body = await readFile(new URL(`./app/${file}`, import.meta.url));
      res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/html; charset=utf-8' });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
