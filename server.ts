import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getLanAddresses, loadConfig } from './server/config.ts';
import { createEmsApp } from './server/app.ts';

async function startServer() {
  const config = loadConfig();
  const { app, shutdown } = createEmsApp(config);

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(config.port, config.host, () => {
    const lans = getLanAddresses();
    console.log(`Meridian EMS running at http://localhost:${config.port}`);
    if (lans.length > 0 && config.host === '0.0.0.0') {
      console.log(`LAN access available at: ${lans.map((ip) => `http://${ip}:${config.port}`).join(', ')}`);
    }
  });

  const handleShutdown = async (signal: string) => {
    console.log(`Received ${signal}; draining pending storage writes...`);
    server.close(async () => {
      await shutdown();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8_000).unref();
  };

  process.on('SIGINT', () => void handleShutdown('SIGINT'));
  process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start Meridian EMS server:', err);
  process.exit(1);
});
