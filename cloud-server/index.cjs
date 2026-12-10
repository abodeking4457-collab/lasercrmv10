'use strict';

const path = require('path');
const { startAdminServer } = require('../electron/server.cjs');

const port = Number(process.env.PORT || process.env.LASER_CRM_PORT || 3000);
const dataDir = process.env.DATA_DIR || process.env.LASER_CRM_DATA_DIR || path.join(process.cwd(), 'data');
const adminKey = String(process.env.ADMIN_KEY || '').trim();
const databaseUrl = String(process.env.DATABASE_URL || '').trim();

let pgModule = null;
if (databaseUrl) {
  try {
    pgModule = require('pg');
  } catch (err) {
    console.error(
      '[LASER CRM Cloud Server] DATABASE_URL is set, but the "pg" package is not installed. Run "npm install --prefix cloud-server" (or "npm install" inside cloud-server/).'
    );
    console.error(err);
    process.exit(1);
  }
}

let serverHandle = null;

async function main() {
  serverHandle = await startAdminServer({
    port,
    userDataDir: dataDir,
    allowRemoteAdmin: true,
    adminKey,
    databaseUrl,
    pg: pgModule,
  });

  console.log('[LASER CRM Cloud Server] Ready for remote Admin & Employee connections.');
  if (databaseUrl) {
    console.log('[LASER CRM Cloud Server] Permanent PostgreSQL storage is ENABLED (crm_state + crm_photos).');
  } else {
    console.log(`[LASER CRM Cloud Server] Local JSON/file fallback storage is active (Data directory: ${dataDir}).`);
  }
  if (adminKey) {
    console.log('[LASER CRM Cloud Server] Optional ADMIN_KEY protection is ENABLED.');
  }
}

function shutdown(signal) {
  console.log(`[LASER CRM Cloud Server] Received ${signal}, shutting down gracefully...`);
  if (serverHandle) {
    Promise.resolve(serverHandle.close()).finally(() => process.exit(0));
  } else {
    process.exit(0);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

main().catch((err) => {
  console.error('[LASER CRM Cloud Server] Startup error:', err);
  process.exit(1);
});
