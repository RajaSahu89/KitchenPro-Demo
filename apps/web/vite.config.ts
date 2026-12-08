import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Frontend and backend share ONE config file: the root .env (two folders up from apps/web).
const root = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  const apiPort = env.PORT || '4000';
  const proxy = { '/api': { target: `http://127.0.0.1:${apiPort}`, secure: false } };
  return {
    envDir: root,
    plugins: [react()],
    server: { host: 'localhost', port: 5173, strictPort: true, proxy },
    preview: { host: 'localhost', port: 5173, strictPort: true, proxy }
  };
});
