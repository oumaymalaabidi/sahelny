import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../server/config.js';
import { pool as appPool } from '../server/db.js';
import { evaluateContext } from '../server/services/rag/evaluator.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const casesFile = path.join(root, 'data', 'rag_benchmark_cases.json');
const truthsFile = path.join(root, 'data', 'golden_truths.json');
const resultsDir = path.join(root, 'benchmarks', 'results');

const INSURANCE_TYPE = { MOTOR: 'motor', HEALTH: 'health', WORK: 'work' };
const DEFAULT_CLIENT = {
  id: 1,
  firstName: 'Benchmark',
  lastName: 'Client',
  cin: '12345678',
  phone: '+216 00 000 000',
  balance: 10000,
  profileData: {},
};

function argValue(name, fallback = null) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index];
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value, digits = 4) {
  return Number(Number(value).toFixed(digits));
}

function ratio(numerator, denominator) {
  return denominator ? numerator / denominator : null;
}

function expectedRuleIds(rules, kind, category) {
  const domain = kind === 'loan' ? 'BANKING' : 'INSURANCE';
  return rules
    .filter((rule) => rule.domain === domain && (rule.category === 'ALL' || rule.category === category))
    .map((rule) => rule.id);
}

function buildContext(testCase) {
  const client = { ...DEFAULT_CLIENT, ...(testCase.client ?? {}) };
  const documents = (testCase.documents ?? []).map((document) => ({
    type: document.type,
    fileName: document.fileName ?? `${document.type}.pdf`,
    confidence: document.confidence ?? 90,
    textExcerpt: document.textExcerpt ?? '',
    verification: {},
  }));
  const verification = {
    passed: Boolean(testCase.verification?.passed),
    summary: testCase.verification?.summary ?? {},
    extracted: testCase.verification?.extracted ?? {},
    affordability: testCase.verification?.affordability ?? null,
    documents: (testCase.verification?.documents ?? []).map((document) => ({
      label: document.label,
      checks: document.checks ?? [],
      extracted: document.extracted ?? {},
      textExcerpt: document.textExcerpt ?? '',
    })),
  };

  if (testCase.kind === 'loan') {
    const loan = testCase.loan;
    const computed = testCase.computed ?? {};
    const request = {
      amount: Number(loan.amount),
      durationMonths: Number(loan.durationMonths),
      loanType: loan.loanType,
      reference: testCase.id,
      status: 'benchmark',
    };
    return {
      kind: 'loan',
      id: 0,
      reference: testCase.id,
      category: testCase.category,
      client,
      request,
      agentName: 'Benchmark Runner',
      verification,
      documents,
      existingApprovedLoans: [],
      computed: {
        monthlyPayment: computed.monthlyPayment ?? null,
        debtRatio: computed.debtRatio ?? null,
        monthlySalary: computed.monthlySalary ?? null,
        annualRate: computed.annualRate ?? null,
      },
      queryText: [
        `Tunisian ${request.loanType} loan underwriting benchmark ${testCase.name}.`,
        `Amount ${request.amount} TND over ${request.durationMonths} months.`,
        `Client ${client.firstName} ${client.lastName}, CIN ${client.cin}.`,
        `Monthly salary ${computed.monthlySalary ?? 'unknown'}, installment ${computed.monthlyPayment ?? 'unknown'}, debt ratio ${computed.debtRatio ?? 'unknown'}.`,
        `Documents: ${documents.map((document) => document.type).join(', ') || 'none'}.`,
      ].join(' '),
    };
  }

  const insuranceType = INSURANCE_TYPE[testCase.category] ?? 'motor';
  const request = {
    insuranceType,
    data: testCase.insurance?.data ?? {},
    reference: testCase.id,
    status: 'benchmark',
  };
  const policies = (testCase.insurance?.existingPolicies ?? []).map((policy) => ({
    policyNumber: policy.policyNumber ?? 'BENCH-POLICY',
    insuranceType: policy.insuranceType ?? insuranceType,
    status: policy.status ?? 'active',
    validFrom: policy.validFrom ?? '2026-01-01',
    validUntil: policy.validUntil ?? '2099-12-31',
  }));
  return {
    kind: 'insurance',
    id: 0,
    reference: testCase.id,
    category: testCase.category,
    client,
    request,
    agentName: 'Benchmark Runner',
    verification,
    documents,
    existingPolicies: policies,
    computed: {
      existingActiveSameType: policies.some(
        (policy) => policy.insuranceType === insuranceType && policy.status === 'active',
      ),
    },
    queryText: [
      `Tunisian ${insuranceType} insurance underwriting benchmark ${testCase.name}.`,
      `Client ${client.firstName} ${client.lastName}, CIN ${client.cin}.`,
      `Declared data: ${JSON.stringify(request.data)}.`,
      `Documents: ${documents.map((document) => document.type).join(', ') || 'none'}.`,
    ].join(' '),
  };
}

function evaluateCase(testCase, evaluation, rules) {
  const applicable = expectedRuleIds(rules, testCase.kind, testCase.category);
  const returned = new Set(evaluation.retrievedRuleIds);
  const missing = applicable.filter((id) => !returned.has(id));
  const extra = evaluation.retrievedRuleIds.filter((id) => !applicable.includes(id));
  const criticalApplicable = applicable.filter((id) => rules.find((rule) => rule.id === id)?.severity === 'BLOCKER');
  const criticalReturned = criticalApplicable.filter((id) => returned.has(id));
  const resultsById = new Map(evaluation.results.map((result) => [result.rule_id, result]));
  const verdictChecks = Object.entries(testCase.expected?.verdicts ?? {}).map(([ruleId, expected]) => {
    const rule = rules.find((item) => item.id === ruleId);
    const observed = resultsById.get(ruleId)?.verdict ?? 'MISSING_RESULT';
    return {
      ruleId,
      severity: rule?.severity ?? 'UNKNOWN',
      expected,
      observed,
      correct: expected === observed,
      falsePass: expected !== 'PASS' && observed === 'PASS',
      criticalFalsePass:
        rule?.severity === 'BLOCKER' && expected !== 'PASS' && observed === 'PASS',
    };
  });
  return {
    retrieval: {
      applicable: applicable.length,
      returned: evaluation.retrievedRuleIds.length,
      missing,
      extra,
      criticalApplicable: criticalApplicable.length,
      criticalReturned: criticalReturned.length,
      mode: evaluation.retrievalScores?.mode ?? 'unknown',
    },
    verdictChecks,
    recommendation: {
      expected: testCase.expected?.recommendation ?? null,
      observed: evaluation.recommendation,
      correct: testCase.expected?.recommendation
        ? testCase.expected.recommendation === evaluation.recommendation
        : null,
    },
  };
}

function summarize(engine, runs) {
  const retrievalExpected = runs.reduce((sum, run) => sum + run.retrieval.applicable, 0);
  const retrievalReturned = runs.reduce((sum, run) => sum + run.retrieval.returned, 0);
  const retrievalMissing = runs.reduce((sum, run) => sum + run.retrieval.missing.length, 0);
  const retrievalExtra = runs.reduce((sum, run) => sum + run.retrieval.extra.length, 0);
  const criticalExpected = runs.reduce((sum, run) => sum + run.retrieval.criticalApplicable, 0);
  const criticalReturned = runs.reduce((sum, run) => sum + run.retrieval.criticalReturned, 0);
  const checks = runs.flatMap((run) => run.verdictChecks);
  const correctChecks = checks.filter((check) => check.correct).length;
  const criticalChecks = checks.filter((check) => check.severity === 'BLOCKER');
  const criticalCorrect = criticalChecks.filter((check) => check.correct).length;
  const criticalFalsePasses = checks.filter((check) => check.criticalFalsePass).length;
  const falsePasses = checks.filter((check) => check.falsePass).length;
  const recommendationChecks = runs.filter((run) => run.recommendation.expected !== null);
  const recommendationsCorrect = recommendationChecks.filter((run) => run.recommendation.correct).length;
  const latencies = runs.map((run) => run.timings.totalMs);
  const retrievalLatencies = runs.map((run) => run.timings.retrievalMs);
  const llmLatencies = runs.map((run) => run.timings.llmMs).filter((value) => value > 0);
  const fallbackRuns = runs.filter((run) => String(run.engine).includes('fallback') || run.engine === 'fallback').length;
  const verdictDistribution = {};
  for (const check of checks) verdictDistribution[check.observed] = (verdictDistribution[check.observed] ?? 0) + 1;
  const recommendationDistribution = {};
  for (const run of runs) {
    recommendationDistribution[run.recommendation.observed] =
      (recommendationDistribution[run.recommendation.observed] ?? 0) + 1;
  }

  return {
    engine,
    cases: runs.length,
    labeledRules: checks.length,
    retrieval: {
      expectedRules: retrievalExpected,
      returnedRules: retrievalReturned,
      missingRules: retrievalMissing,
      extraRules: retrievalExtra,
      precision: round(ratio(retrievalReturned - retrievalExtra, retrievalReturned), 4),
      recall: round(ratio(retrievalExpected - retrievalMissing, retrievalExpected), 4),
      criticalRecall: round(ratio(criticalReturned, criticalExpected), 4),
      modes: Object.keys(
        runs.reduce((accumulator, run) => ({ ...accumulator, [run.retrieval.mode]: true }), {}),
      ),
    },
    verdicts: {
      accuracy: round(ratio(correctChecks, checks.length), 4),
      correct: correctChecks,
      total: checks.length,
      criticalAccuracy: round(ratio(criticalCorrect, criticalChecks.length), 4),
      criticalCorrect,
      criticalTotal: criticalChecks.length,
      criticalFalsePasses,
      falsePasses,
      distribution: verdictDistribution,
      failures: checks
        .filter((check) => !check.correct)
        .map((check) => `${check.ruleId}: expected ${check.expected}, got ${check.observed}`),
    },
    recommendations: {
      accuracy: round(ratio(recommendationsCorrect, recommendationChecks.length), 4),
      correct: recommendationsCorrect,
      total: recommendationChecks.length,
      distribution: recommendationDistribution,
    },
    latencyMs: {
      total: {
        mean: Math.round(mean(latencies)),
        p50: Math.round(percentile(latencies, 50)),
        p95: Math.round(percentile(latencies, 95)),
      },
      retrieval: {
        mean: Math.round(mean(retrievalLatencies)),
        p50: Math.round(percentile(retrievalLatencies, 50)),
        p95: Math.round(percentile(retrievalLatencies, 95)),
      },
      llm: llmLatencies.length
        ? {
            mean: Math.round(mean(llmLatencies)),
            p50: Math.round(percentile(llmLatencies, 50)),
            p95: Math.round(percentile(llmLatencies, 95)),
          }
        : null,
    },
    fallbackRuns,
    fallbackRate: round(ratio(fallbackRuns, runs.length), 4),
  };
}

function markdownReport(report) {
  const lines = [
    '# Sahelny RAG Benchmark',
    '',
    `- Run: ${report.timestamp}`,
    `- Engine: ${report.engine}`,
    `- Chat model: ${report.models.chat}`,
    `- Embedding model: ${report.models.embedding}`,
    `- Cases: ${report.metrics.cases}`,
    `- Labelled rule checks: ${report.metrics.labeledRules}`,
    '',
    '## Summary',
    '',
    '| Metric | Result |',
    '|---|---:|',
    `| Retrieval recall | ${report.metrics.retrieval.recall ?? '—'} |`,
    `| Retrieval precision | ${report.metrics.retrieval.precision ?? '—'} |`,
    `| Critical-rule recall | ${report.metrics.retrieval.criticalRecall ?? '—'} |`,
    `| Verdict accuracy | ${report.metrics.verdicts.accuracy ?? '—'} |`,
    `| Critical verdict accuracy | ${report.metrics.verdicts.criticalAccuracy ?? '—'} |`,
    `| Critical false passes | ${report.metrics.verdicts.criticalFalsePasses} |`,
    `| Recommendation accuracy | ${report.metrics.recommendations.accuracy ?? '—'} |`,
    `| Total latency p50 / p95 | ${report.metrics.latencyMs.total.p50} / ${report.metrics.latencyMs.total.p95} ms |`,
    `| Fallback rate | ${report.metrics.fallbackRate ?? 0} |`,
    '',
    '## Per Case',
    '',
    '| Case | Expected recommendation | Observed | Score | Verdict checks | Total ms |',
    '|---|---|---|---:|---:|---:|',
    ...report.cases.map((item) => {
      const correct = item.verdictChecks.filter((check) => check.correct).length;
      return `| ${item.id} | ${item.recommendation.expected ?? '—'} | ${item.recommendation.observed} | ${item.score.toFixed(2)} | ${correct}/${item.verdictChecks.length} | ${item.timings.totalMs} |`;
    }),
    '',
    '## Limitations',
    '',
    '- Synthetic labelled cases, not a legal validation set.',
    '- The benchmark corpus is 12 cases over 30 rules.',
    '- The deterministic evidence guard constrains final verdicts.',
    '- Local CPU inference latency depends on model warm-up and hardware.',
    '',
  ];
  return lines.join('\n');
}

async function runEngine(engineName, cases, rules, { repetitions, warmup, limit }) {
  const useLlm = engineName === 'ollama';
  const selectedCases = cases.slice(0, limit ?? cases.length);
  if (warmup && selectedCases.length) {
    process.stdout.write(`Warming up ${engineName}... `);
    await evaluateContext(buildContext(selectedCases[0]), { useLlm });
    console.log('done');
  }
  const runs = [];
  for (const testCase of selectedCases) {
    for (let repetition = 0; repetition < repetitions; repetition += 1) {
      const evaluation = await evaluateContext(buildContext(testCase), { useLlm });
      runs.push({
        id: testCase.id,
        name: testCase.name,
        kind: testCase.kind,
        category: testCase.category,
        engine: evaluation.engine,
        score: evaluation.score,
        summary: evaluation.summary,
        timings: evaluation.timings,
        ...evaluateCase(testCase, evaluation, rules),
      });
      const checks = runs[runs.length - 1].verdictChecks;
      const correct = checks.filter((check) => check.correct).length;
      console.log(
        `${engineName.padEnd(8)} ${testCase.id.padEnd(38)} ${evaluation.recommendation.padEnd(6)} score=${evaluation.score.toFixed(2).padStart(6)} rules=${correct}/${checks.length}`,
      );
    }
  }
  return runs;
}

async function main() {
  const engineArg = argValue('engine', 'fallback');
  const engines = engineArg === 'both' ? ['fallback', 'ollama'] : [engineArg];
  for (const engine of engines) {
    if (!['fallback', 'ollama'].includes(engine)) {
      throw new Error(`Unknown engine: ${engine}`);
    }
  }
  const repetitions = Math.max(1, Number(argValue('repetitions', '1')) || 1);
  const limit = argValue('limit', null);
  const repeatLimit = limit ? Math.max(1, Number(limit)) : null;
  const warmup = !hasFlag('no-warmup');
  const payload = JSON.parse(await fs.readFile(casesFile, 'utf8'));
  const truths = JSON.parse(await fs.readFile(truthsFile, 'utf8')).golden_truths;
  await fs.mkdir(resultsDir, { recursive: true });
  const reports = [];

  for (const engine of engines) {
    const runs = await runEngine(engine, payload.cases, truths, {
      repetitions,
      warmup,
      limit: repeatLimit,
    });
    const metrics = summarize(engine, runs);
    const report = {
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      engine,
      models: {
        chat: config.rag.chatModel,
        embedding: config.rag.embedModel,
      },
      rules: truths.length,
      cases: runs.length,
      repetitions,
      metrics,
      cases: runs,
    };
    reports.push(report);
    const stamp = report.timestamp.replaceAll(':', '-').replaceAll('.', '-');
    const jsonPath = path.join(resultsDir, `${stamp}-${engine}.json`);
    const mdPath = path.join(resultsDir, `${stamp}-${engine}.md`);
    const latestJsonPath = path.join(resultsDir, `latest-${engine}.json`);
    const latestMdPath = path.join(resultsDir, `latest-${engine}.md`);
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));
    await fs.writeFile(mdPath, markdownReport(report));
    await fs.writeFile(latestJsonPath, JSON.stringify(report, null, 2));
    await fs.writeFile(latestMdPath, markdownReport(report));
    console.log('');
    console.log(`Benchmark (${engine}) finished.`);
    console.log(`  Retrieval recall:        ${metrics.retrieval.recall}`);
    console.log(`  Critical-rule recall:    ${metrics.retrieval.criticalRecall}`);
    console.log(`  Verdict accuracy:        ${metrics.verdicts.accuracy} (${metrics.verdicts.correct}/${metrics.verdicts.total})`);
    console.log(`  Critical false passes:   ${metrics.verdicts.criticalFalsePasses}`);
    console.log(`  Recommendation accuracy: ${metrics.recommendations.accuracy}`);
    console.log(`  Latency p50/p95:         ${metrics.latencyMs.total.p50} / ${metrics.latencyMs.total.p95} ms`);
    console.log(`  Results:                 ${jsonPath}`);
    console.log(`  Report:                  ${mdPath}`);
    console.log('');
  }

  return reports;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main()
    .catch((error) => {
      console.error('RAG benchmark failed:', error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await appPool.end().catch(() => {});
    });
}
