import 'dotenv/config';
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { pool as appPool } from '../server/db.js';
import { evaluateRequest } from '../server/services/rag/evaluator.js';

export async function seedRagEvaluations(pool) {
  const pendingLoans = await pool.query(
    `SELECT id FROM loan_requests WHERE status = 'pending_supervisor' ORDER BY id`,
  );
  const pendingInsurance = await pool.query(
    `SELECT id FROM insurance_requests WHERE status = 'pending_supervisor' ORDER BY id`,
  );
  let created = 0;
  let skipped = 0;

  for (const row of pendingLoans.rows) {
    const existing = await pool.query(
      `SELECT id FROM rag_evaluations WHERE loan_request_id = $1 ORDER BY id DESC LIMIT 1`,
      [row.id],
    );
    if (existing.rows.length) {
      skipped += 1;
      continue;
    }
    await evaluateRequest('loan', row.id, { useLlm: false, persist: true, seed: true });
    created += 1;
  }

  for (const row of pendingInsurance.rows) {
    const existing = await pool.query(
      `SELECT id FROM rag_evaluations WHERE insurance_request_id = $1 ORDER BY id DESC LIMIT 1`,
      [row.id],
    );
    if (existing.rows.length) {
      skipped += 1;
      continue;
    }
    await evaluateRequest('insurance', row.id, { useLlm: false, persist: true, seed: true });
    created += 1;
  }

  return { pendingLoans: pendingLoans.rows.length, pendingInsurance: pendingInsurance.rows.length, created, skipped };
}

async function runCli() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny',
  });
  try {
    const summary = await seedRagEvaluations(pool);
    console.log('Seeded RAG evaluations:', summary);
  } finally {
    await pool.end();
    await appPool.end().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    console.error('RAG seed failed:', error);
    process.exitCode = 1;
  });
}
