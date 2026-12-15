import { once } from 'node:events';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Prepare compressed responses before the benchmark so compression time is not
// counted as page startup, and Lighthouse sees the transferred payload size.
export async function serveExport(directory) {
  const files = new Map();
  for (const path of readdirSync(directory, { recursive: true })) {
    const file = join(directory, path);
    if (!statSync(file).isFile()) continue;
    const extension = extname(file);
    const headers = { 'Content-Type': types[extension] ?? 'application/octet-stream' };
    let body = readFileSync(file);
    if (['.html', '.css', '.js', '.json', '.txt'].includes(extension)) {
      headers['Content-Encoding'] = 'gzip';
      body = gzipSync(body, { level: 9 });
    }
    headers['Content-Length'] = body.length;
    files.set('/' + path.replaceAll('\\', '/'), { headers, body });
  }

  const server = createServer((request, response) => {
    let path = new URL(request.url, 'http://localhost').pathname;
    if (path.endsWith('/')) path += 'index.html';
    const file = files.get(path);
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, file.headers).end(file.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: 'http://127.0.0.1:' + server.address().port, close: () => server.close() };
}
