// Lokaler Entwicklungs-Server (auf Vercel nicht genutzt).
// Startet die statische Seite + die API-Funktion: `npm run dev`
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(process.cwd(), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    res.status = (c) => ((res.statusCode = c), res);
    res.json = (o) => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(o)));

    const api = url.pathname.match(/^\/api\/([a-z-]+)$/);
    if (api) {
      let body = '';
      for await (const chunk of req) body += chunk;
      req.body = body;
      try {
        const { default: handler } = await import(`../api/${api[1]}.js`);
        return handler(req, res);
      } catch {
        return res.status(404).json({ error: 'Nicht gefunden' });
      }
    }

    let file = path.join(PUBLIC, url.pathname);
    if (!file.startsWith(PUBLIC)) return res.status(403).end();
    try {
      if (!(await fs.stat(file)).isFile()) throw 0;
    } catch {
      file = path.join(PUBLIC, 'index.html'); // SPA-Fallback für /malte usw.
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(await fs.readFile(file));
  })
  .listen(PORT, () => console.log(`Läuft auf http://localhost:${PORT}`));
