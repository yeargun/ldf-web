import { createServer } from 'http';
import { readFile, writeFile, mkdir, cp, readdir, stat, watch } from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { minify as minifyHtml } from 'html-minifier-terser';
import { transform } from 'lightningcss';
import mime from 'mime';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = __dirname;

const SRC = root;
const DIST = path.join(root, 'dist');

const configPath = path.join(root, 'site.config.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));

const replacements = new Map([
  ['%SITE_URL%', config.siteUrl],
  ['%SITE_NAME%', config.siteName],
]);

function applyReplacements(content) {
  let out = content;
  for (const [k, v] of replacements.entries()) {
    out = out.split(k).join(v);
  }
  return out;
}

async function ensureDir(dir) {
  await mkdir(dir, { recursive: true });
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const res = path.resolve(dir, entry.name);
    if (entry.isDirectory()) return walk(res);
    return res;
  }));
  return files.flat();
}

async function build() {
  await ensureDir(DIST);

  // Copy static assets
  await ensureDir(path.join(DIST, 'assets'));
  await cp(path.join(SRC, 'assets'), path.join(DIST, 'assets'), { recursive: true });

  // Process CSS
  const cssSrc = path.join(SRC, 'styles.css');
  const css = await readFile(cssSrc, 'utf8');
  const transformed = transform({ code: Buffer.from(css), minify: true, targets: { safari: 15 << 16, chrome: 90 << 16, firefox: 90 << 16 } });
  await writeFile(path.join(DIST, 'styles.css'), transformed.code);

  // Process HTML pages
  const pages = [
    path.join(SRC, 'index.html'),
    path.join(SRC, 'contribute', 'index.html'),
    path.join(SRC, 'about-us', 'index.html')
  ];

  const htmlMinifyOptions = {
    collapseWhitespace: true,
    removeComments: true,
    removeRedundantAttributes: true,
    removeEmptyAttributes: true,
    minifyCSS: true,
    minifyJS: true,
    keepClosingSlash: true
  };

  for (const page of pages) {
    const raw = await readFile(page, 'utf8');
    const replaced = applyReplacements(raw);
    const minified = await minifyHtml(replaced, htmlMinifyOptions);
    const rel = path.relative(SRC, page);
    const outPath = path.join(DIST, rel);
    await ensureDir(path.dirname(outPath));
    await writeFile(outPath, minified);
  }

  // robots.txt
  const robots = `User-agent: *\nAllow: /\nSitemap: ${config.siteUrl}/sitemap.xml\n`;
  await writeFile(path.join(DIST, 'robots.txt'), robots, 'utf8');

  // sitemap.xml
  const urls = config.routes.map((route) => `  <url>\n    <loc>${config.siteUrl}${route}</loc>\n  </url>`).join('\n');
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  await writeFile(path.join(DIST, 'sitemap.xml'), sitemap, 'utf8');
}

async function serve(isDev = false) {
  const port = process.env.PORT ? Number(process.env.PORT) : 8095;
  const server = createServer(async (req, res) => {
    try {
      const urlPath = (req.url || '/').split('?')[0];
      
      if (isDev && urlPath === '/__reload') {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.write('data: connected\n\n');
        
        global.reloadClients = global.reloadClients || new Set();
        global.reloadClients.add(res);
        
        req.on('close', () => {
          global.reloadClients.delete(res);
        });
        return;
      }
      
      let filePath = path.join(DIST, urlPath);
      const st = await stat(filePath).catch(() => null);
      if (!st || st.isDirectory()) {
        filePath = path.join(DIST, urlPath, 'index.html');
      }
      
      let data = await readFile(filePath);
      
      if (isDev && filePath.endsWith('.html')) {
        const reloadScript = `
<script>
(function() {
  const source = new EventSource('/__reload');
  source.onmessage = function(e) {
    if (e.data === 'reload') {
      window.location.reload();
    }
  };
})();
</script>`;
        data = Buffer.from(data.toString().replace('</body>', reloadScript + '</body>'));
      }
      
      res.setHeader('Content-Type', mime.getType(filePath) || 'application/octet-stream');
      res.end(data);
    } catch (err) {
      res.statusCode = 404;
      res.end('Not found');
    }
  });
  server.listen(port, () => {
    console.log(`Serving ${isDev ? 'development' : 'production'} build on http://localhost:${port}`);
  });
}

function notifyReload() {
  if (global.reloadClients) {
    global.reloadClients.forEach(client => {
      try {
        client.write('data: reload\n\n');
      } catch (err) {
        global.reloadClients.delete(client);
      }
    });
  }
}

async function devBuild() {
  console.log('Building...');
  await build();
  console.log('Build complete, notifying reload...');
  notifyReload();
}

async function startDev() {
  await build();
  await serve(true);
  
  const watchFiles = [
    path.join(SRC, 'index.html'),
    path.join(SRC, 'styles.css'),
    path.join(SRC, 'contribute', 'index.html'),
    path.join(SRC, 'about-us', 'index.html'),
    path.join(SRC, 'site.config.json')
  ];
  
  console.log('Watching for changes...');
  
  for (const file of watchFiles) {
    try {
      const watcher = watch(file);
      (async () => {
        for await (const event of watcher) {
          if (event.eventType === 'change') {
            console.log(`File changed: ${file}`);
            await devBuild();
          }
        }
      })().catch(console.error);
    } catch (err) {
      console.warn(`Could not watch ${file}:`, err.message);
    }
  }
  
  try {
    const assetsWatcher = watch(path.join(SRC, 'assets'), { recursive: true });
    (async () => {
      for await (const event of assetsWatcher) {
        if (event.eventType === 'change') {
          console.log(`Asset changed: ${event.filename}`);
          await devBuild();
        }
      }
    })().catch(console.error);
  } catch (err) {
    console.warn('Could not watch assets directory:', err.message);
  }
}

if (process.argv.includes('--build')) {
  await build();
} else if (process.argv.includes('--serve')) {
  await build();
  await serve();
} else if (process.argv.includes('--dev')) {
  await startDev();
}

