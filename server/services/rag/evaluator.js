import { config } from '../../config.js';
import { query, withTransaction } from '../../db.js';
import { scoreAssessments } from '../../../shared/rag-scoring.js';
import { loadRequestContext, contextForPrompt } from './context.js';
import { evaluateFallback } from './fallback.js';
import { retrieveRules } from './retriever.js';
import { chatJson, parseJsonResponse } from './provider.js';

const SYSTEM_PROMPT = `You are a Tunisian bancassurance underwriting compliance evaluator.
Evaluate each supplied regulatory rule only against the supplied request context and evidence.
- PASS: the evidence explicitly satisfies the pass condition.
- FAIL: the evidence explicitly violates the rule or satisfies the fail condition.
- NOT_APPLICABLE: the rule's scope does not cover this request.
- INSUFFICIENT_EVIDENCE: the file does not contain enough proof. Never invent facts.
Return JSON only in this shape:
{"assessments":[{"rule_id":"RULE-ID","verdict":"PASS|FAIL|NOT_APPLICABLE|INSUFFICIENT_EVIDENCE","evidence":"short evidence quote or fact","reasoning":"short reason"}]}
Assess every rule in the supplied rule list exactly once.`;

function chunks(items, size) {
  const result = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function compactRule(rule) {
  return {
    id: rule.id,
    domain: rule.domain,
    category: rule.category,
    severity: rule.severity,
    title: rule.title,
    legal_ref: rule.legal_ref,
    rule: rule.rule,
    pass_condition: rule.pass_condition,
    fail_condition: rule.fail_condition,
  };
}

function rulePrompt(context, rules) {
  return [
    'REQUEST_CONTEXT:',
    JSON.stringify(contextForPrompt(context)),
    '',
    'RULES_TO_ASSESS:',
    JSON.stringify(rules.map(compactRule)),
    '',
    'Assess every rule in RULES_TO_ASSESS exactly once. Return the JSON object only.',
  ].join('\n');
}

function normalizeLlmAssessments(payload, batchRules) {
  const raw = Array.isArray(payload) ? payload : payload?.assessments ?? payload?.results;
  if (!Array.isArray(raw)) throw new Error('LLM JSON did not include an assessments array.');
  const batchIds = new Set(batchRules.map((rule) => rule.id));
  return raw
    .map((item) => {
      const ruleId = item?.rule_id ?? item?.ruleId ?? item?.id;
      if (!batchIds.has(ruleId)) return null;
      return {
        rule_id: ruleId,
        verdict: item.verdict,
        evidence: String(item.evidence ?? '').slice(0, 1200),
        reasoning: String(item.reasoning ?? item.reason ?? '').slice(0, 1600),
      };
    })
    .filter(Boolean);
}

async function evaluateWithLlm(rules, context) {
  const batches = chunks(rules, config.rag.batchSize);
  const assessments = [];
  let successfulBatches = 0;
  let failedBatches = 0;
  let llmModel = null;

  for (const batch of batches) {
    try {
      const response = await chatJson({
        system: SYSTEM_PROMPT,
        user: rulePrompt(context, batch),
      });
      const payload = parseJsonResponse(response.content);
      const parsed = normalizeLlmAssessments(payload, batch);
      if (!parsed.length) throw new Error('LLM returned no usable rule assessments.');
      assessments.push(...parsed);
      successfulBatches += 1;
      llmModel = response.model;
    } catch (error) {
      failedBatches += 1;
      console.warn(`RAG LLM batch failed (${batch.map((rule) => rule.id).join(', ')}):`, error.message);
      break;
    }
  }

  return { assessments, successfulBatches, failedBatches, llmModel };
}

function mergeAssessments(rules, fallbackAssessments, llmAssessments) {
  const fallbackById = new Map(fallbackAssessments.map((item) => [item.rule_id, item]));
  const llmById = new Map(llmAssessments.map((item) => [item.rule_id, item]));
  return rules.map((rule) => {
    const fallback = fallbackById.get(rule.id);
    const llm = llmById.get(rule.id);
    if (!fallback) {
      return llm ?? {
        rule_id: rule.id,
        verdict: 'INSUFFICIENT_EVIDENCE',
        evidence: '',
        reasoning: 'No assessment was produced.',
      };
    }
    if (!llm) return fallback;

    if (fallback.verdict === 'INSUFFICIENT_EVIDENCE') {
      if (llm.verdict === 'INSUFFICIENT_EVIDENCE') {
        return {
          ...fallback,
          evidence: llm.evidence || fallback.evidence,
          reasoning: llm.reasoning || fallback.reasoning,
        };
      }
      return fallback;
    }

    if (llm.verdict === fallback.verdict) {
      return { ...llm, rule_id: rule.id };
    }

    return {
      ...fallback,
      reasoning: llm.reasoning
        ? `${fallback.reasoning} Model note disregarded because it conflicted with the available evidence: ${llm.reasoning}`
        : fallback.reasoning,
    };
  });
}

function buildSummary(scoring, retrieval, engine) {
  const failed = scoring.results.filter((result) => result.verdict === 'FAIL');
  const gaps = scoring.results.filter((result) => result.verdict === 'INSUFFICIENT_EVIDENCE');
  const topFailures = failed.slice(0, 3).map((item) => `${item.rule_id} ${item.title}`);
  const topGaps = gaps.slice(0, 2).map((item) => `${item.rule_id} ${item.title}`);
  const parts = [
    `${scoring.recommendation === 'APPROVE' ? 'Approval' : scoring.recommendation === 'REJECT' ? 'Rejection' : 'Referral'} recommended after ${scoring.results.length} rules.`,
    `${scoring.blocker_count} critical failure(s), ${scoring.major_count} high failure(s), ${scoring.minor_count} low failure(s), ${scoring.insufficient_count} missing evidence item(s).`,
  ];
  if (topFailures.length) parts.push(`Key failures: ${topFailures.join('; ')}.`);
  if (topGaps.length) parts.push(`Key missing evidence: ${topGaps.join('; ')}.`);
  if (retrieval.retrievalMode === 'lexical-fallback') parts.push('Retrieval ran in lexical fallback mode.');
  if (engine === 'fallback' || engine === 'seed-fallback') parts.push('Deterministic fallback evaluation used.');
  return parts.join(' ');
}

async function persistEvaluation(kind, requestId, payload) {
  return withTransaction(async (db) => {
    const inserted = await db.query(
      `INSERT INTO rag_evaluations
        (loan_request_id, insurance_request_id, category, recommendation, score,
         blocker_count, major_count, minor_count, insufficient_count,
         retrieved_rule_ids, retrieval_scores, rule_results, summary,
         engine, llm_model, embedding_model, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, $15, $16, $17)
       RETURNING *`,
      [
        kind === 'loan' ? requestId : null,
        kind === 'insurance' ? requestId : null,
        payload.category,
        payload.recommendation,
        payload.score,
        payload.blocker_count,
        payload.major_count,
        payload.minor_count,
        payload.insufficient_count,
        payload.retrievedRuleIds,
        JSON.stringify(payload.retrievalScores),
        JSON.stringify(payload.results),
        payload.summary,
        payload.engine,
        payload.llmModel,
        payload.embeddingModel,
        payload.engine === 'fallback' || payload.engine === 'seed-fallback' ? 'fallback' : 'completed',
      ],
    );

    const table = kind === 'loan' ? 'loan_requests' : 'insurance_requests';
    await db.query(`UPDATE ${table} SET status = 'pending_supervisor' WHERE id = $1`, [requestId]);

    const eventStatus =
      payload.recommendation === 'APPROVE'
        ? 'passed'
        : payload.recommendation === 'REJECT'
          ? 'failed'
          : 'warning';
    await db.query(
      `INSERT INTO pipeline_events
        (loan_request_id, insurance_request_id, stage, actor, status, message, details)
       VALUES ($1, $2, 'rag_evaluation', 'RAG Underwriting Evaluator', $3, $4, $5::jsonb)`,
      [
        kind === 'loan' ? requestId : null,
        kind === 'insurance' ? requestId : null,
        eventStatus,
        payload.summary,
        JSON.stringify({
          evaluationId: inserted.rows[0].id,
          recommendation: payload.recommendation,
          score: payload.score,
          blockerCount: payload.blocker_count,
          insufficientCount: payload.insufficient_count,
          engine: payload.engine,
        }),
      ],
    );

    return inserted.rows[0];
  });
}

export async function evaluateContext(context, { useLlm = true, seed = false } = {}) {
  if (!context) throw new Error('Evaluation context is required.');
  const startedAt = Date.now();
  const retrievalStartedAt = Date.now();
  const retrieval = await retrieveRules(context.category, context.queryText);
  const retrievalMs = Date.now() - retrievalStartedAt;

  const fallbackAssessments = evaluateFallback(retrieval.rules, context);
  let llmResult = { assessments: [], successfulBatches: 0, failedBatches: 0, llmModel: null };
  const llmStartedAt = Date.now();
  if (useLlm) {
    llmResult = await evaluateWithLlm(retrieval.rules, context);
  }
  const llmMs = Date.now() - llmStartedAt;

  const merged = mergeAssessments(retrieval.rules, fallbackAssessments, llmResult.assessments);
  const scoring = scoreAssessments(retrieval.rules, merged);
  const engine = seed
    ? 'seed-fallback'
    : llmResult.successfulBatches > 0
      ? llmResult.failedBatches > 0
        ? 'ollama+fallback'
        : 'ollama'
      : 'fallback';
  const summary = buildSummary(scoring, retrieval, engine);
  return {
    category: context.category,
    recommendation: scoring.recommendation,
    score: scoring.score,
    blocker_count: scoring.blocker_count,
    major_count: scoring.major_count,
    minor_count: scoring.minor_count,
    insufficient_count: scoring.insufficient_count,
    retrievedRuleIds: retrieval.rules.map((rule) => rule.id),
    retrievalScores: {
      mode: retrieval.retrievalMode,
      embeddingModel: retrieval.embeddingModel,
      categories: retrieval.categories,
      items: retrieval.rules.map((rule) => ({ id: rule.id, relevance: rule.relevance })),
    },
    results: scoring.results,
    summary,
    engine,
    llmModel: llmResult.llmModel,
    embeddingModel: retrieval.embeddingModel,
    timings: {
      retrievalMs,
      llmMs,
      totalMs: Date.now() - startedAt,
    },
  };
}

export async function evaluateRequest(kind, id, { useLlm = true, persist = true, seed = false } = {}) {
  const context = await loadRequestContext(kind, id);
  if (!context) throw new Error(`${kind} request ${id} was not found.`);

  const payload = await evaluateContext(context, { useLlm, seed });
  const stored = persist ? await persistEvaluation(kind, id, payload) : null;
  return { ...payload, id: stored?.id ?? null, createdAt: stored?.created_at ?? null, context };
}

export async function latestEvaluation(kind, requestId) {
  const column = kind === 'loan' ? 'loan_request_id' : 'insurance_request_id';
  const result = await query(
    `SELECT * FROM rag_evaluations WHERE ${column} = $1 ORDER BY id DESC LIMIT 1`,
    [requestId],
  );
  return result.rows[0] ?? null;
}
