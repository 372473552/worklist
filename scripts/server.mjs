import { createServer } from 'node:http';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(rootDir, 'dist');
const defaultDataFile = join(rootDir, 'data', 'work-planner-data.json');
const dataFile = resolve(process.env.WORK_PLANNER_DATA_FILE || defaultDataFile);
const port = Number(process.env.WORK_PLANNER_PORT || 5173);

const emptyData = {
  projects: [],
  workItems: [],
  reports: [],
};

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function ensureDataFile() {
  await mkdir(dirname(dataFile), { recursive: true });
  try {
    await stat(dataFile);
  } catch {
    await writeJsonFile(emptyData);
  }
}

async function readJsonFile() {
  await ensureDataFile();
  const text = await readFile(dataFile, 'utf8');
  return normalizeData(JSON.parse(text || '{}'));
}

async function writeJsonFile(data) {
  const normalized = normalizeData(data);
  await mkdir(dirname(dataFile), { recursive: true });
  const tempFile = `${dataFile}.tmp`;
  await writeFile(tempFile, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  await rename(tempFile, dataFile);
}

function normalizeData(data) {
  return {
    projects: Array.isArray(data?.projects) ? data.projects : [],
    workItems: Array.isArray(data?.workItems) ? data.workItems : [],
    reports: Array.isArray(data?.reports) ? data.reports : [],
  };
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/health') {
    sendJson(res, 200, { ok: true, dataFile });
    return;
  }

  if (url.pathname === '/api/data' && req.method === 'GET') {
    sendJson(res, 200, await readJsonFile());
    return;
  }

  if (url.pathname === '/api/data' && req.method === 'PUT') {
    await writeJsonFile(await readRequestBody(req));
    sendJson(res, 200, { ok: true });
    return;
  }

  const match = url.pathname.match(/^\/api\/data\/(projects|workItems|reports)\/([^/]+)$/);
  if (match && req.method === 'PUT') {
    const [, storeName, id] = match;
    const item = await readRequestBody(req);
    const data = await readJsonFile();
    item.id = decodeURIComponent(id);
    data[storeName] = [item, ...data[storeName].filter((entry) => entry.id !== item.id)];
    await writeJsonFile(data);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (match && req.method === 'DELETE') {
    const [, storeName, id] = match;
    const data = await readJsonFile();
    const decodedId = decodeURIComponent(id);
    data[storeName] = data[storeName].filter((entry) => entry.id !== decodedId);
    await writeJsonFile(data);
    sendJson(res, 200, { ok: true });
    return;
  }

  sendText(res, 404, 'API not found');
}

async function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') {
    pathname = '/index.html';
  }

  const filePath = resolve(join(distDir, pathname));
  const relativePath = relative(resolve(distDir), filePath);
  if (relativePath.startsWith('..') || relativePath.startsWith('/') || relativePath.startsWith('\\')) {
    sendText(res, 403, 'Forbidden');
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      throw new Error('Not a file');
    }
    res.writeHead(200, {
      'Content-Type': contentTypes[extname(filePath)] || 'application/octet-stream',
    });
    createReadStream(filePath).pipe(res);
  } catch {
    const indexPath = join(distDir, 'index.html');
    try {
      await stat(indexPath);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      createReadStream(indexPath).pipe(res);
    } catch {
      sendText(res, 404, 'Run npm run build before npm run preview or npm start.');
    }
  }
}

await ensureDataFile();

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    sendText(res, 500, error instanceof Error ? error.message : 'Internal server error');
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Work planner server: http://localhost:${port}`);
  console.log(`Data file: ${dataFile}`);
});
