  import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { config } from '../server/config.js';
import { embedTexts } from '../server/services/rag/provider.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dataFile = path.join(root, 'data', 'golden_truths.json');

export function validateGoldenTruths(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Invalid golden truths payload.');
  const rules = payload.golden_truths;
  if (!Array.isArray(rules)) throw new Error('golden_truths must be an array.');
  if (rules.length !== 30) throw new Error(`Expected 30 golden truths, found ${rules.length}.`);
  const ids = new Set();
  const categories = new Set(['ALL', 'MOTOR', 'HEALTH', 'WORK', 'LOAN']);
  const severities = new Set(['BLOCKER', 'MAJOR', 'MINOR']);
  const domains = new Set(['INSURANCE', 'BANKING']);
  for (const rule of rules) {
    if (!rule.id || ids.has(rule.id)) throw new Error(`Duplicate or missing rule id: ${rule.id}`);
    ids.add(rule.id);
    if (!domains.has(rule.domain)) throw new Error(`Invalid domain on ${rule.id}`);
    if (!categories.has(rule.category)) throw new Error(`Invalid category on ${rule.id}`);
    if (!severities.has(rule.severity)) throw new Error(`Invalid severity on ${rule.id}`);
    if (!Number.isInteger(rule.weight) || rule.weight < 1 || rule.weight > 100) {
      throw new Error(`Invalid weight on ${rule.id}`);
    }
    for (const field of ['title', 'legal_ref', 'rule', 'pass_condition', 'fail_condition']) {
      if (!rule[field] || typeof rule[field] !== 'string') {
        throw new Error(`Missing ${field} on ${rule.id}`);
      }
    }
  }
  const insurance = rules.filter((rule) => rule.domain === 'INSURANCE').length;
  const banking = rules.filter((rule) => rule.domain === 'BANKING').length;
  if (insurance !== 15 || banking !== 15) {
    throw new Error(`Expected 15 insurance + 15 banking rules, found ${insurance} + ${banking}.`);
  }
  return rules;
}

function contentForRule(rule) {
  return [
    rule.title,
    `Domain: ${rule.domain}`,
    `Category: ${rule.category}`,
    `Severity: ${rule.severity}`,
    `Rule: ${rule.rule}`,
    `Pass condition: ${rule.pass_condition}`,
    `Fail condition: ${rule.fail_condition}`,
    `Legal reference: ${rule.legal_ref}`,
  ].join('\n');
}

function hashContent(rule) {
  return createHash('sha256').update(contentForRule(rule)).digest('hex');
}

export async function ingestGoldenTruths(pool) {
  const payload = JSON.parse(await fs.readFile(dataFile, 'utf8'));
  const rules = validateGoldenTruths(payload);
  const contents = rules.map(contentForRule);
  const embeddingResult = await embedTexts(contents);
  const db = pool;
  let updated = 0;

  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    const embedding = embeddingResult.embeddings[index];
    if (!embedding || embedding.length !== config.rag.embeddingDim) {
      throw new Error(`Invalid embedding dimension for ${rule.id}`);
    }
    await db.query(
      `INSERT INTO golden_truths
        (id, domain, category, severity, weight, title, legal_ref, rule,
         pass_condition, fail_condition, content_hash, embedding, embedding_model)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::vector, $13)
       ON CONFLICT (id) DO UPDATE SET
         domain = EXCLUDED.domain,
         category = EXCLUDED.category,
         severity = EXCLUDED.severity,
         weight = EXCLUDED.weight,
         title = EXCLUDED.title,
         legal_ref = EXCLUDED.legal_ref,
         rule = EXCLUDED.rule,
         pass_condition = EXCLUDED.pass_condition,
         fail_condition = EXCLUDED.fail_condition,
         content_hash = EXCLUDED.content_hash,
         embedding = EXCLUDED.embedding,
         embedding_model = EXCLUDED.embedding_model,
         updated_at = now()`,
      [
        rule.id,
        rule.domain,
        rule.category,
        rule.severity,
        rule.weight,
        rule.title,
        rule.legal_ref,
        rule.rule,
        rule.pass_condition,
        rule.fail_condition,
        hashContent(rule),
        JSON.stringify(embedding),
        embeddingResult.model,
      ],
    );
    updated += 1;
  }

  const count = await db.query('SELECT count(*)::int AS count FROM golden_truths');
  return {
    version: payload.version,
    jurisdiction: payload.jurisdiction,
    rules: rules.length,
    updated,
    stored: count.rows[0].count,
    embeddingModel: embeddingResult.model,
    fallback: embeddingResult.fallback,
  };
}

async function runCli() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny',
  });
  try {
    const summary = await ingestGoldenTruths(pool);
    console.log('Golden truths ingested.');
    console.log(`  Version: ${summary.version}`);
    console.log(`  Rules: ${summary.stored}`);
    console.log(`  Embedding model: ${summary.embeddingModel}${summary.fallback ? ' (fallback)' : ''}`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runCli().catch((error) => {
    console.error('RAG ingestion failed:', error.message);
    process.exitCode = 1;
  });
}
