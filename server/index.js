import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { startRagWorker, stopRagWorker } from './services/rag/worker.js';

const app = createApp();

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log('');
  console.log(`Sahelny is running at http://localhost:${config.port}`);
  console.log(`Environment: ${config.env}`);
  console.log('Bank agents:      bank1 ... bank5 / Bank@123');
  console.log('Insurance agents: insurance1 ... insurance5 / Insure@123');
  console.log('Client portal:    client1 ... client5 / Client@123');
  console.log('Supervisors:      supervisor1 ... supervisor2 / Supervisor@123');
  console.log('');
  startRagWorker().catch((error) => console.error('Could not start RAG worker:', error));
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down...`);
  stopRagWorker();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
