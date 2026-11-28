import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isSingleFile = process.env.SINGLEFILE === '1';

export default defineConfig({
  base: './',
  plugins: isSingleFile ? [viteSingleFile()] : [],
  build: {
    outDir: isSingleFile ? 'dist-single' : 'dist',
    target: 'es2022',
    assetsInlineLimit: isSingleFile ? 100000000 : 4096,
  },
  server: {
    host: '127.0.0.1',
    port: 5175,
  },
});
