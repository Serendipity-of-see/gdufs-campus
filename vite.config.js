import { defineConfig } from 'vite';
import { createFeedback } from './server/feedback.js';

function mountFeedback(server) {
  server.middlewares.use(createFeedback());
}

export default defineConfig({
  // 相对路径：构建产物可以丢到任意目录/子路径下，队友部署到云服务器不用改配置
  base: './',
  plugins: [{
    name: 'campus-feedback',
    configureServer: mountFeedback,
    configurePreviewServer: mountFeedback,
  }],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    chunkSizeWarningLimit: 2500,
    target: 'es2019',
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
