import { ruleCategoryFilter } from '../../../shared/rag-scoring.js';
import { query } from '../../db.js';
import { embedTexts } from './provider.js';

const RULE_COLUMNS = `id, domain, category, severity, weight, title, legal_ref, rule,
  pass_condition, fail_condition, embedding_model`;

function mapRule(row, relevance = null) {
  return {
    id: row.id,
    domain: row.domain,
    category: row.category,
    severity: row.severity,
    weight: Number(row.weight),
    title: row.title,
    legal_ref: row.legal_ref,
    rule: row.rule,
    pass_condition: row.pass_condition,
    fail_condition: row.fail_condition,
    embedding_model: row.embedding_model,
    relevance,
  };
}

function tokens(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function lexicalRelevance(queryText, rule) {
  const queryTokens = new Set(tokens(queryText));
  const ruleTokens = new Set(tokens(`${rule.title} ${rule.rule} ${rule.pass_condition} ${rule.fail_condition}`));
  if (!queryTokens.size || !ruleTokens.size) return 0;
  let overlap = 0;
  for (const token of queryTokens) {
    if (ruleTokens.has(token)) overlap += 1;
  }
  return overlap / Math.sqrt(queryTokens.size * ruleTokens.size);
}

export async function retrieveRules(category, queryText) {
  const categories = ruleCategoryFilter(category);
  const domain = category === 'LOAN' ? 'BANKING' : 'INSURANCE';
  const allResult = await query(
    `SELECT ${RULE_COLUMNS} FROM golden_truths
     WHERE domain = $1 AND category = ANY($2::text[])
     ORDER BY id`,
    [domain, categories],
  );
  if (!allResult.rows.length) {
    throw new Error('No golden truths are available. Run npm run rag:ingest first.');
  }

  const embedded = await embedTexts([String(queryText ?? '').slice(0, 6000)]);
  const queryEmbedding = embedded.embeddings[0];
  if (queryEmbedding) {
    const vectorResult = await query(
      `SELECT ${RULE_COLUMNS}, embedding <=> $1::vector AS distance
       FROM golden_truths
       WHERE domain = $2 AND category = ANY($3::text[]) AND embedding_model = $4
       ORDER BY embedding <=> $1::vector`,
      [JSON.stringify(queryEmbedding), domain, categories, embedded.model],
    );
    if (vectorResult.rows.length === allResult.rows.length) {
      return {
        rules: vectorResult.rows.map((row) => mapRule(row, Math.max(0, 1 - Number(row.distance)))),
        embeddingModel: embedded.model,
        retrievalMode: 'vector',
        categories,
        domain,
      };
    }
  }

  const lexical = allResult.rows
    .map((row) => mapRule(row, lexicalRelevance(queryText, row)))
    .sort((a, b) => b.relevance - a.relevance);
  return {
    rules: lexical,
    embeddingModel: embedded.model,
    retrievalMode: 'lexical-fallback',
    categories,
    domain,
  };
}
