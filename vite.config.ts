import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg)$/i;

function listPublicBackgroundFiles(rootDir: string): string[] {
  const dir = path.resolve(rootDir, 'public', 'backgrounds');
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && IMAGE_EXT_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function backgroundsIndexPlugin(): Plugin {
  let rootDir = process.cwd();
  return {
    name: 'risu-backgrounds-index',
    configResolved(config) {
      rootDir = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = req.url?.split('?')[0];
        if (urlPath === '/backgrounds/index.json') {
          const files = listPublicBackgroundFiles(rootDir);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ files }));
          return;
        }
        next();
      });
    },
    generateBundle() {
      const files = listPublicBackgroundFiles(rootDir);
      this.emitFile({
        type: 'asset',
        fileName: 'backgrounds/index.json',
        source: JSON.stringify({ files }),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), backgroundsIndexPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
