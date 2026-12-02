import { networkInterfaces } from 'node:os';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { Store, openDb } from './db.js';

const config = loadConfig();
const store = new Store(openDb(config.dbPath));
const app = createApp({ store, config });

const server = app.listen(config.port, config.host, () => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => `http://${i.address}:${config.port}`);

  console.log('\n  Control de identidad — servidor iniciado');
  console.log(`  Panel (esta PC):     http://localhost:${config.port}`);
  for (const u of lan) console.log(`  Para la app móvil:   ${u}`);
  if (config.adminPasswordGenerated) {
    console.log(`\n  Contraseña de la comisión (generada, solo desarrollo): ${config.adminPassword}`);
    console.log('  Define ADMIN_PASSWORD para fijarla.');
  }
  console.log('');
});

const shutdown = () => {
  server.close(() => {
    store.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
