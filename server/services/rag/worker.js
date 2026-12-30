import { config } from '../../config.js';
import { pool } from '../../db.js';
import { ollamaStatus } from './provider.js';
import { evaluateRequest } from './evaluator.js';

let timer = null;
let processing = false;
let preferInsurance = false;

async function recoverInterruptedJobs() {
  await pool.query(
    `UPDATE loan_requests SET status = 'pending_evaluation'
     WHERE status = 'evaluating'`,
  );
  await pool.query(
    `UPDATE insurance_requests SET status = 'pending_evaluation'
     WHERE status = 'evaluating'`,
  );
}

async function claim(kind) {
  const table = kind === 'loan' ? 'loan_requests' : 'insurance_requests';
  const result = await pool.query(
    `WITH next AS (
       SELECT id FROM ${table}
       WHERE status = 'pending_evaluation'
       ORDER BY created_at, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE ${table} target
     SET status = 'evaluating'
     FROM next
     WHERE target.id = next.id
     RETURNING target.id`,
  );
  return result.rows[0]?.id ?? null;
}

export async function processNextRagJob() {
  preferInsurance = !preferInsurance;
  const kinds = preferInsurance ? ['insurance', 'loan'] : ['loan', 'insurance'];
  for (const kind of kinds) {
    const id = await claim(kind);
    if (!id) continue;
    try {
      const evaluation = await evaluateRequest(kind, id, { useLlm: true });
      console.log(
        `RAG evaluated ${kind} #${id}: ${evaluation.recommendation} (${evaluation.score}) via ${evaluation.engine}`,
      );
      return { kind, id, evaluation };
    } catch (error) {
      console.error(`RAG evaluation failed for ${kind} #${id}:`, error);
      const table = kind === 'loan' ? 'loan_requests' : 'insurance_requests';
      await pool.query(`UPDATE ${table} SET status = 'pending_evaluation' WHERE id = $1`, [id]).catch(() => {});
      return { kind, id, error: error.message };
    }
  }
  return null;
}

async function tick() {
  if (processing) return;
  processing = true;
  try {
    await processNextRagJob();
  } catch (error) {
    console.error('RAG worker tick failed:', error);
  } finally {
    processing = false;
  }
}

export async function startRagWorker() {
  if (timer) return;
  try {
    await recoverInterruptedJobs();
  } catch (error) {
    console.error('Could not recover RAG jobs:', error.message);
  }
  const status = await ollamaStatus();
  if (status.available) {
    console.log(
      `RAG provider: Ollama (${config.rag.chatModel})${status.chatModelLoaded ? '' : ' — model will load on demand'}`,
    );
  } else {
    console.warn(`RAG provider: deterministic fallback (${status.reason}). Ollama is unavailable.`);
  }
  timer = setInterval(tick, config.rag.workerIntervalMs);
  tick();
}

export function stopRagWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
