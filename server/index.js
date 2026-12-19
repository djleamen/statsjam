// Production server: serves the built app from dist/ and proxies
// /api/sportradar/* to Sportradar with the key from SPORT_RADAR_API_KEY.
//
//   npm run build
//   SPORT_RADAR_API_KEY=... npm start        # http://localhost:3000
//
// No dependencies beyond Node itself (20.19+), so it runs anywhere Node does.

import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiKeyFromEnv, createSportradarHandler } from './sportradar-proxy.js';

const PROXY_PREFIX = '/api/sportradar';
const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const sendFile = async (res, filePath, method) => {
  const info = await stat(filePath);
  const headers = {
    'Content-Type': CONTENT_TYPES[extname(filePath)] || 'application/octet-stream',
    'Content-Length': info.size,
    // Vite fingerprints everything under assets/, so it can be cached forever.
    'Cache-Control': filePath.includes(`${sep}assets${sep}`)
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  };
  res.writeHead(200, headers);
  if (method === 'HEAD') res.end();
  else createReadStream(filePath).pipe(res);
};

// Every file under dist/, keyed by its URL path ("/assets/index-abc.js").
// Files are only ever served from this list, never from a path built out of
// the request, so no request can reach a file outside dist/.
const readDistFiles = async () => {
  let entries;
  try {
    entries = await readdir(DIST, { recursive: true, withFileTypes: true });
  } catch {
    return new Map(); // not built yet
  }
  return new Map(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const filePath = join(entry.parentPath, entry.name);
        return [`/${relative(DIST, filePath).split(sep).join('/')}`, filePath];
      }),
  );
};

// The listing is kept between requests and read again whenever a path isn't
// in it, so files from a rebuild are found without restarting the server.
let distFiles = new Map();
const findDistFile = async (urlPath) => {
  if (!distFiles.has(urlPath)) distFiles = await readDistFiles();
  return distFiles.get(urlPath);
};

export const createAppServer = ({ apiKey = apiKeyFromEnv(), ...proxyOptions } = {}) => {
  const proxy = createSportradarHandler({ apiKey, ...proxyOptions });

  return createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');

      if (pathname === PROXY_PREFIX || pathname.startsWith(`${PROXY_PREFIX}/`)) {
        req.url = req.url.slice(PROXY_PREFIX.length) || '/';
        await proxy(req, res);
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }

      // Static file if it exists inside dist/, otherwise index.html so client
      // routes such as /team/<id> survive a reload.
      let decoded;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Bad request');
        return;
      }
      const target = (await findDistFile(decoded)) ?? join(DIST, 'index.html');
      await sendFile(res, target, req.method);
    } catch (error) {
      if (!res.headersSent) {
        const missingBuild = error?.code === 'ENOENT';
        res.writeHead(missingBuild ? 503 : 500, { 'Content-Type': 'text/plain' });
        res.end(missingBuild ? 'dist/ not found: run `npm run build` first.' : 'Internal server error');
      } else {
        res.destroy();
      }
    }
  });
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  if (!apiKeyFromEnv()) {
    console.warn('SPORT_RADAR_API_KEY is not set: API requests will return 503.');
  }
  createAppServer().listen(port, () => {
    console.log(`StatsJam listening on http://localhost:${port}`);
  });
}
