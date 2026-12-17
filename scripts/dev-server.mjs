import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT_DIR = process.cwd();
const WWW_DIR = resolve(ROOT_DIR, 'www');
const INDEX_FILE = join(WWW_DIR, 'index.html');

function parseCliArg(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  const prefix = `${flag}=`;
  const prefixed = process.argv.find((arg) => arg.startsWith(prefix));
  if (prefixed) {
    return prefixed.slice(prefix.length);
  }
  return fallback;
}

const PORT = Number(parseCliArg('--port', process.env.PORT ?? '3000')) || 3000;
const HOST = parseCliArg('--host', '0.0.0.0');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

let buildInProgress = false;
let buildError = '';
let buildChild = null;

function isAppReady() {
  return !buildInProgress && existsSync(INDEX_FILE);
}

function triggerBuild() {
  if (buildInProgress) {
    return;
  }

  buildInProgress = true;
  buildError = '';

  const ngBin = resolve(ROOT_DIR, 'node_modules', '.bin', 'ng');
  buildChild = spawn(ngBin, ['build', '--progress=false'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NG_CLI_ANALYTICS: 'false' },
  });

  let stderr = '';
  buildChild.stderr?.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  buildChild.on('exit', (code) => {
    buildInProgress = false;
    buildChild = null;
    if (code !== 0) {
      buildError = stderr.trim() || `ng build exited with code ${code}`;
      console.error('[dev-server] Build failed:', buildError);
    } else {
      console.log('[dev-server] Build ready at www/');
    }
  });

  buildChild.on('error', (error) => {
    buildInProgress = false;
    buildChild = null;
    buildError = error.message;
    console.error('[dev-server] Build spawn error:', error);
  });
}

function renderStatusHtml(title, subtitle, autoRefresh) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DoneDay</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0f1329;
      color: #fdf7e3;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    }
    main {
      max-width: 24rem;
      padding: 1.5rem;
      border: 2px solid #6b7ab8;
      border-radius: 6px;
      background: #1b2242;
      box-shadow: 0 4px 0 #090c1c;
      text-align: center;
    }
    h1 { margin: 0 0 0.5rem; font-size: 1.15rem; color: #ffd24c; }
    p { margin: 0; font-size: 0.92rem; color: #b6c2e8; line-height: 1.5; }
  </style>
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${subtitle}</p>
  </main>
  ${
    autoRefresh
      ? `<script>
    setInterval(async () => {
      try {
        const res = await fetch('/__dev_ready', { cache: 'no-store' });
        const data = await res.json();
        if (data.ready) location.reload();
      } catch {}
    }, 1500);
  </script>`
      : ''
  }
</body>
</html>`;
}

function resolveStaticFile(pathname) {
  const decoded = decodeURIComponent(pathname.split('?')[0] || '/');
  const relativePath = decoded.replace(/^\/+/, '');
  if (!relativePath) {
    return INDEX_FILE;
  }

  const candidate = resolve(WWW_DIR, normalize(relativePath));
  if (!candidate.startsWith(WWW_DIR)) {
    return null;
  }

  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }

  // SPA fallback for client-side Angular routes (no file extension)
  if (!extname(relativePath)) {
    return INDEX_FILE;
  }

  return null;
}

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/__dev_ready') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ready: isAppReady(), building: buildInProgress, error: buildError || null }));
    return;
  }

  if (!isAppReady()) {
    if (!buildInProgress && !buildError) {
      triggerBuild();
    }

    const html = buildError
      ? renderStatusHtml('DoneDay build error', 'Check build logs and reload.', false)
      : renderStatusHtml('Starting DoneDay...', 'Preparing application bundle. This page will refresh automatically.', true);

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(html);
    return;
  }

  const filePath = resolveStaticFile(urlPath);
  if (!filePath || !existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=300';

  try {
    const content = readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'Content-Length': content.byteLength,
    });
    res.end(content);
  } catch {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[dev-server] DoneDay listening on http://${HOST}:${PORT}`);
  if (!existsSync(INDEX_FILE)) {
    triggerBuild();
  }
});

function shutdown() {
  if (buildChild) {
    buildChild.kill('SIGTERM');
  }
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
