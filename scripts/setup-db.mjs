import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { seed } from '../db/seed.mjs';
import { DEMO_PASSWORDS } from '../db/seed-data.mjs';
import { pool as appPool } from '../server/db.js';
import { ingestGoldenTruths } from './rag-ingest.mjs';
import { seedRagEvaluations } from './seed-rag-evals.mjs';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const databaseUrl = process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny';

const pool = new Pool({ connectionString: databaseUrl });

try {
  console.log('Resetting schema...');
  const schema = await fs.readFile(path.join(root, 'db', 'schema.sql'), 'utf8');
  await pool.query(schema);

  console.log('Seeding demo data...');
  const summary = await seed(pool);

  console.log('Ingesting golden truths into the RAG vector store...');
  const rag = await ingestGoldenTruths(pool);

  console.log('Seeding RAG evaluations for the supervisor queue...');
  const ragSeed = await seedRagEvaluations(pool);

  console.log('');
  console.log('Sahelny database is ready.');
  console.log(`  Clients:             ${summary.clients}`);
  console.log(`  Bank agents:         ${summary.bankAgents}`);
  console.log(`  Insurance agents:    ${summary.insuranceAgents}`);
  console.log(`  Client logins:       ${summary.clientLogins}`);
  console.log(`  Supervisors:         ${summary.supervisors}`);
  console.log(`  Insurance policies:  ${summary.policies}`);
  console.log(`  Loan requests:       ${summary.loans}`);
  console.log(`  Insurance requests:  ${summary.insuranceRequests}`);
  console.log(`  Bank transactions:   ${summary.transactions}`);
  console.log(`  Golden truths:       ${rag.stored} (${rag.embeddingModel})`);
  console.log(`  RAG queue seeded:    ${ragSeed.created} pending evaluations`);
  console.log('');
  console.log('Demo credentials:');
  console.log(`  Bank agents:         bank1 ... bank5 / ${DEMO_PASSWORDS.bank}`);
  console.log(`  Insurance agents:    insurance1 ... insurance5 / ${DEMO_PASSWORDS.insurance}`);
  console.log(`  Client portal:       client1 ... client5 / ${DEMO_PASSWORDS.client}`);
  console.log(`  Supervisors:         supervisor1 ... supervisor2 / ${DEMO_PASSWORDS.supervisor}`);
  console.log('');
  console.log('Run "npm run samples" to regenerate the OCR demo PDFs.');
} catch (error) {
  console.error('Database setup failed:', error.message);
  if (error.code === 'ECONNREFUSED') {
    console.error('PostgreSQL is not reachable. Start it with: sudo systemctl start postgresql');
  }
  if (error.code === '28P01') {
    console.error('The database password does not match .env. Re-run scripts/install-postgres.sh or update DATABASE_URL.');
  }
  process.exitCode = 1;
} finally {
  await pool.end();
  await appPool.end().catch(() => {});
}
