import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './db.js';
import { env } from './config.js';

process.on('unhandledRejection', reason => { console.error('Unhandled promise rejection:', reason); });

try {
  const mongoUrl = await connectDatabase(env.MONGODB_URI);
  const app = createApp({ mongoUrl });
  // Bind to 0.0.0.0 so Render's router can reach the service.
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(`KitchenPro listening on port ${env.PORT} (${env.NODE_ENV})`);
  });
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${env.PORT} is already in use. Close the other process or change PORT.`
      : error);
    process.exit(1);
  });
  const shutdown = async () => { server.close(); await disconnectDatabase(); process.exit(0); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error('KitchenPro API failed to start:', error);
  await disconnectDatabase();
  process.exit(1);
}
