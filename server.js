// EcoSort AI Local Development Server
// Reuses the exact same API handlers deployed to Vercel (api/*.js) while serving static files locally.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = __dirname;

/**
 * Loads key=value pairs from a local .env file without overwriting existing process.env variables.
 */
function loadEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile();

const healthHandler = require('./api/health');
const analyzeHandler = require('./api/analyze');
const chatHandler = require('./api/chat');
const { normalizeClassification } = require('./api/_lib/gemini');

const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

// Relative paths that must never be exposed via static file serving
const BLOCKED_STATIC_PATHS = new Set([
  'server.js',
  'package.json',
  'package-lock.json',
  'vercel.json',
  '.env',
  '.env.example',
  '.gitignore'
]);

function serveStaticFile(req, res, pathname) {
  const cleanPath = pathname === '/' ? '/index.html' : pathname;
  const resolvedPath = path.resolve(ROOT_DIR, `.${cleanPath}`);
  const relativePath = path.relative(ROOT_DIR, resolvedPath).replace(/\\/g, '/').toLowerCase();

  if (
    !resolvedPath.startsWith(ROOT_DIR + path.sep) ||
    BLOCKED_STATIC_PATHS.has(relativePath) ||
    relativePath.startsWith('api/') ||
    relativePath.startsWith('.')
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolvedPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolvedPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(resolvedPath).pipe(res);
  });
}

function requestHandler(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/health') {
    return healthHandler(req, res);
  }

  if (url.pathname === '/api/analyze') {
    return analyzeHandler(req, res);
  }

  if (url.pathname === '/api/chat') {
    return chatHandler(req, res);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    return serveStaticFile(req, res, decodeURIComponent(url.pathname));
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
}

const server = http.createServer(requestHandler);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`EcoSort AI server running at http://localhost:${PORT}`);
  });
}

requestHandler.server = server;
requestHandler.normalizeClassification = normalizeClassification;
module.exports = requestHandler;
