// Mini App build. In development the API goes to `npm run bot:dev` and the map parts are read from
// tiles/out (npm run tiles:download); in production they come from the caricaqui-tiles Worker.
import { createReadStream, existsSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { defineConfig } from 'vite';

const tilesDir = join(import.meta.dirname, '../tiles/out');

export default defineConfig({
  root: import.meta.dirname,
  build: { outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8787' } },
  plugins: [
    {
      name: 'local-tiles',
      configureServer(server) {
        server.middlewares.use('/tiles', (req, res, next) => {
          const file = join(tilesDir, normalize(decodeURIComponent(req.url!.split('?')[0])));
          if (!file.startsWith(tilesDir) || !existsSync(file)) return next();
          createReadStream(file).pipe(res);
        });
      },
    },
  ],
});
