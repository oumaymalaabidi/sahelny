# Sahelny RAG Benchmark

- Run: 2026-11-29T09:29:26.410Z
- Engine: fallback
- Chat model: qwen2.5:1.5b
- Embedding model: nomic-embed-text
- Cases: 12
- Labelled rule checks: 60

## Summary

| Metric | Result |
|---|---:|
| Retrieval recall | 1 |
| Retrieval precision | 1 |
| Critical-rule recall | 1 |
| Verdict accuracy | 1 |
| Critical verdict accuracy | 1 |
| Critical false passes | 0 |
| Recommendation accuracy | 1 |
| Total latency p50 / p95 | 15 / 30 ms |
| Fallback rate | 1 |

## Per Case

| Case | Expected recommendation | Observed | Score | Verdict checks | Total ms |
|---|---|---|---:|---:|---:|
| loan-personal-dti-pass | REFER | REFER | 76.25 | 5/5 | 19 |
| loan-personal-dti-fail | REJECT | REJECT | 56.25 | 5/5 | 30 |
| loan-auto-collateral | REFER | REFER | 71.25 | 5/5 | 15 |
| loan-home-missing-title | REFER | REFER | 68.75 | 5/5 | 15 |
| loan-personal-not-applicable | REFER | REFER | 76.25 | 5/5 | 16 |
| insurance-motor-complete | REFER | REFER | 93.75 | 5/5 | 18 |
| insurance-motor-bonus-no-proof | REFER | REFER | 83.75 | 5/5 | 15 |
| insurance-motor-rc-missing | REJECT | REJECT | 72.50 | 5/5 | 15 |
| insurance-health-complete | REFER | REFER | 92.50 | 5/5 | 15 |
| insurance-health-identity-gap | REFER | REFER | 88.75 | 5/5 | 13 |
| insurance-work-contract | REFER | REFER | 88.75 | 5/5 | 13 |
| insurance-work-missing-contract | REFER | REFER | 85.00 | 5/5 | 14 |

## Limitations

- Synthetic labelled cases, not a legal validation set.
- The benchmark corpus is 12 cases over 30 rules.
- The deterministic evidence guard constrains final verdicts.
- Local CPU inference latency depends on model warm-up and hardware.
