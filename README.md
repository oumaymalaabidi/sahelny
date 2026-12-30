# Sahelny — Tunisian Bancassurance & Underwriting RAG System

Sahelny is a local, human-in-the-loop bancassurance portal for Tunisian banking and insurance operations.

Workflow:

```text
Window Agent -> RAG Underwriting Evaluator -> Supervisor Decision Queue
```

Bank and insurance agents submit files. A background RAG worker evaluates each file against the 30 Tunisian golden-truth rules. Every evaluated request then waits for a **Supervisor** decision: approve, reject, or override with mandatory notes.

---

## Quick Start

Prerequisites: Ubuntu/WSL, Node.js 20+, PostgreSQL 18, and optionally Ollama for local LLM inference.

```bash
cd /home/ahmed/hackoween

# One-time system setup
sudo bash scripts/install-postgres.sh
sudo bash scripts/install-ollama.sh

# App setup
npm install
npm run setup
npm start
```

Open **http://localhost:3000**.

If PostgreSQL is stopped:

```bash
sudo systemctl start postgresql
```

If Ollama is stopped, the system continues with the deterministic rules fallback:

```bash
sudo systemctl start ollama
```

---

## Fresh Machine / Friend Setup

If you received this project on a fresh Ubuntu, Debian, or WSL machine, run the single setup script from the project folder:

```bash
bash setup.sh
```

It installs Node.js, PostgreSQL + pgvector, Ollama and both local models (`nomic-embed-text` and `qwen2.5:1.5b`), creates the database role and tables, seeds the demo data and RAG queue, generates the demo PDFs, starts the server, and opens the app. It asks for `sudo` only when system packages need to be installed and requires internet access for downloads.

- Open **http://localhost:3000** once it finishes.
- Opening `public/index.html` directly also redirects to the local server.
- Run `bash setup.sh` again later to restart everything without wiping data.
- Run `bash setup.sh --reset` to rebuild the demo database from scratch.

---

## Automatic Terminal Startup

A hook in `~/.bashrc` runs `scripts/sahelny-boot.sh --auto` when a new interactive terminal opens.

- If the app is already running, it prints the URL and exits.
- If the app is down, it checks PostgreSQL, initializes an empty database, ensures the 30 RAG rules are ingested, starts the server in the background, opens the browser, and runs reports/tests/smoke checks.
- It does **not** reset an existing database.
- Logs are written under `logs/`.

Commands:

```bash
sahelny         # start/status
sahelny-full    # force db:report + tests + smoke
sahelny-reset   # WARNING: reset/reseed the demo database and PDFs
sahelny-stop    # stop the background server
```

Disable the startup hook for one shell:

```bash
SAHELNY_AUTO_START=0 bash
```

Disable automatic browser opening:

```bash
export SAHELNY_OPEN_BROWSER=0
```

---

## Demo Accounts

| Role | Usernames | Password |
|---|---|---|
| Bank agent | `bank1` ... `bank5` | `Bank@123` |
| Insurance agent | `insurance1` ... `insurance5` | `Insure@123` |
| Supervisor | `supervisor1`, `supervisor2` | `Supervisor@123` |
| Client portal | `client1` ... `client5` | `Client@123` |

Client logins are linked to client records 1–5. The login page has a compact demo-access panel.

### Useful demo clients

| CIN | Name | Balance (TND) | Existing cover |
|---|---|---:|---|
| `12345678` | Ahmed Ben Ali | 12,450.750 | Active motor |
| `23456789` | Fatma Trabelsi | 8,320.500 | Expired health |
| `34567890` | Mohamed Gharbi | 1,250.000 | No policy |
| `45678901` | Ines Bouazizi | 6,780.000 | Active health |
| `56789012` | Youssef Jlassi | 15,200.000 | Active motor |

The full 20-client seed list is available with `npm run db:report`.

---

## RAG Underwriting Evaluator

### Golden truths

`data/golden_truths.json` contains the complete 30-rule payload:

- 15 insurance rules (`INS-01` ... `INS-15`)
- 15 banking rules (`BNK-01` ... `BNK-15`)
- Categories: `ALL`, `MOTOR`, `HEALTH`, `WORK`, `LOAN`
- Severities: internal codes `BLOCKER`, `MAJOR`, `MINOR` (displayed as **Critical**, **High**, **Low**)
- Severity weights are defined in the file and used for scoring

Rules are ingested into PostgreSQL with the **pgvector** extension:

```text
golden_truths
  id, domain, category, severity, weight, title, legal_ref, rule,
  pass_condition, fail_condition, content_hash,
  embedding vector(768), embedding_model
```

The retriever filters by `domain` and `category IN ('ALL', selected_category)`:

- Loan file → `BANKING` + `ALL`/`LOAN`
- Motor → `INSURANCE` + `ALL`/`MOTOR`
- Health → `INSURANCE` + `ALL`/`HEALTH`
- Work → `INSURANCE` + `ALL`/`WORK`

All category-applicable rules are retained for compliance; vector similarity is used for retrieval ranking. Critical rules are not dropped by top-k truncation.

### Local model setup

- Embeddings: `nomic-embed-text` (768 dimensions)
- Generation: `qwen2.5:1.5b`
- Runtime: Ollama at `http://127.0.0.1:11434`

`.env`:

```env
RAG_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_CHAT_MODEL=qwen2.5:1.5b
OLLAMA_EMBED_MODEL=nomic-embed-text
RAG_EMBEDDING_DIM=768
RAG_LLM_TIMEOUT_MS=180000
RAG_LLM_BATCH_SIZE=5
RAG_WORKER_INTERVAL_MS=1500
```

If Ollama is unavailable:

- Embedding retrieval falls back to lexical ranking.
- Rule evaluation falls back to the deterministic evidence evaluator.
- The request still reaches the supervisor queue.

### Evaluation behavior

For each applicable rule, the evaluator returns:

- `PASS`
- `FAIL`
- `NOT_APPLICABLE`
- `INSUFFICIENT_EVIDENCE`

The LLM is constrained by the available context and a deterministic evidence guard. It cannot turn a missing-evidence rule into a pass. Evidence and reasoning are stored with each rule.

Server-side scoring:

- `BLOCKER` failure → **Reject recommended**
- `MAJOR` failure or high-severity missing evidence → **Supervisor review**
- Otherwise an approval recommendation may be produced
- The final regulatory score is computed by the server, not trusted from the model

The RAG result is stored in `rag_evaluations`, along with:

- category, recommendation, score
- critical/high/low failure and missing-evidence counts
- retrieved rule IDs and similarity scores
- rule-by-rule results and legal citations
- engine/model metadata
- timestamps

### Queue lifecycle

1. Agent submits a file.
2. Request status becomes `pending_evaluation`.
3. Worker claims it and sets `evaluating`.
4. Evaluation completes → status `pending_supervisor`.
5. Supervisor approves or rejects with notes.
6. Loan → `approved`/`rejected`; insurance → `policy_issued`/`rejected`.
7. Insurance approval creates an active policy.
8. All actions appear in the workflow timeline.

On server restart, interrupted `evaluating` jobs are recovered.

---


## RAG Benchmark

The benchmark suite checks the full evaluation contract, not just the final score:

- retrieval coverage and category filtering
- critical-rule recall
- verdict accuracy against labelled expectations
- critical false passes
- recommendation accuracy
- retrieval / LLM / total latency
- fallback rate

Run it with:

```bash
npm run rag:benchmark        # deterministic rules engine
npm run rag:benchmark:live   # local Ollama
npm run rag:benchmark:all    # both
```

Reports are written to:

- `benchmarks/results/latest-fallback.md`
- `benchmarks/results/latest-ollama.md`
- timestamped JSON and Markdown files for every run

### Latest benchmark result

**Corpus:** 30 rules · **Cases:** 12 · **Labelled rule checks:** 60

| Metric | Fallback engine | Local Ollama |
|---|---:|---:|
| Retrieval recall | 100% | 100% |
| Retrieval precision | 100% | 100% |
| Critical-rule recall | 100% | 100% |
| Verdict accuracy | 100% (60/60) | 100% (60/60) |
| Critical false passes | 0 | 0 |
| Recommendation accuracy | 100% (12/12) | 100% (12/12) |
| Total latency p50 / p95 | 18 / 81 ms | 7,105 / 14,683 ms |
| Fallback rate | 100% | 0% |

The live run used:

- `qwen2.5:1.5b` for rule assessment
- `nomic-embed-text` for retrieval
- pgvector retrieval mode: `vector`
- 27 Critical rule checks, all correct
- 0 fallbacks

### Important benchmark caveat

The benchmark cases are synthetic, evidence-based labelled examples. The deterministic evidence guard constrains final verdicts by preventing missing evidence from being scored as a pass. This is a **pipeline contract and regression benchmark**, not a legal validation set or proof of real-world LLM accuracy.

To extend it, add labelled cases to `data/rag_benchmark_cases.json` and rerun the commands. For production, the labels should be reviewed by compliance and the benchmark should include real, de-identified documents.

## Supervisor Queue

Supervisor login routes to `#/supervisor`.

Features:

- Queue stats: waiting decision, evaluation running, reject recommended, decided today
- Filter by recommendation and search by reference/CIN
- Full request view with:
  - client and request data
  - RAG score, recommendation, and missing evidence
  - rule-by-rule verdict table with legal references
  - document verification and uploaded documents
  - workflow timeline
- Decision actions:
  - Approve
  - Reject
  - Override the RAG recommendation (requires a mandatory note)
- Decision history is immutable in `supervisor_decisions`.

---

## OCR Document Pre-Verification

Existing OCR remains part of the window-agent flow:

1. PDF.js renders PDF pages in the browser.
2. Tesseract.js (`fra+eng`) OCRs them locally.
3. Loan and insurance rules check identity, document type, and key fields.
4. The server re-runs the same OCR verification rules before accepting the file.
5. Accepted files proceed to the RAG evaluation worker.

The agent sees a checklist, extracted fields, OCR confidence, and document links before submission.

### Demo PDFs

For CIN `12345678`, upload slots offer **Use demo PDF**:

| File | Purpose |
|---|---|
| `samples/fiche_paie_demo.pdf` | Loan salary slip |
| `samples/contrat_pret_demo.pdf` | Loan contract |
| `samples/carte_grise_demo.pdf` | Motor carte grise |
| `samples/attestation_assurance_demo.pdf` | Motor Bonus-Malus proof |
| `samples/cnam_attestation_demo.pdf` | Health CNAM document |
| `samples/contrat_travail_demo.pdf` | Work contract |

---

## Database

| Table | Purpose |
|---|---|
| `clients` | 20 client records and profile data |
| `users` | Bank agents, insurance agents, supervisors, client logins |
| `bank_transactions` | Withdrawals and deposits |
| `loan_requests` | Loan files and computed affordability |
| `insurance_policies` | Active/expired insurance cover |
| `insurance_requests` | Insurance demand data |
| `documents` | Uploaded file metadata, OCR, SHA-256, verification |
| `pipeline_events` | Intake, OCR, RAG, supervisor timeline |
| `golden_truths` | 30 regulatory rules + pgvector embeddings |
| `rag_evaluations` | RAG recommendations, scores, rule results |
| `supervisor_decisions` | Human approve/reject/override audit |

Print all current table contents:

```bash
npm run db:report
```

Useful direct access:

```bash
PGPASSWORD=sahelny_dev psql -h 127.0.0.1 -U sahelny -d sahelny
```

The demo seed includes 11 evaluated files waiting in the supervisor queue, plus historical approved/rejected/policy-issued examples.

---

## Commands

```bash
npm run setup        # schema + seed + RAG ingest + queue seed + sample PDFs
npm start            # start server
npm run dev          # watch server
npm run db:setup     # reset schema + seed + RAG setup
npm run db:seed      # reseed base data only
npm run rag:ingest   # re-embed and upsert golden truths
npm run rag:seed     # create missing RAG evaluations for pending files
npm run rag:benchmark      # deterministic RAG benchmark
npm run rag:benchmark:live # live Ollama RAG benchmark
npm run rag:benchmark:all  # both engines
npm run samples      # regenerate demo PDFs
npm run db:report    # print all table contents
npm test             # unit tests
npm run smoke        # API smoke tests (server must be running)
npm run check        # syntax check
```

---

## Architecture / Files

```text
data/golden_truths.json       exact 30-rule regulatory payload
data/rag_benchmark_cases.json  12 labelled RAG benchmark cases
db/schema.sql                 full schema incl. pgvector + RAG/supervisor tables
db/seed-data.mjs              20 clients, 17 users, policies, requests
db/seed.mjs                   base seed
scripts/rag-ingest.mjs        validate + embed + upsert golden truths
scripts/seed-rag-evals.mjs    seed queue evaluations using deterministic engine
scripts/install-postgres.sh   PostgreSQL + pgvector setup
scripts/install-ollama.sh     Ollama + local models
server/services/rag/          provider, retrieval, context, evaluator, fallback, worker
server/services/rag/worker.js background underwriting worker
server/routes/supervisor.js   queue, detail, decisions
shared/rag-scoring.js         verdict scoring + override rules
public/js/views/supervisor.js supervisor queue/detail UI
public/js/rag-view.js         reusable underwriting evaluation UI
```

---

## Testing

```bash
npm run check
npm test
npm start
npm run smoke
```

Tested locally:

- 31 unit tests
- 19 API smoke tests
- Browser flow: agent OCR → async RAG evaluation → supervisor queue → override approval → client status
- Supervisor RBAC, document access control, insufficient-balance and validation rules

---

## Limitations

- This is a decision-support demo, not legal advice or production KYC.
- The deterministic fallback surfaces missing evidence rather than inventing it.
- The local 1.5B model may be slow on CPU; evaluation runs asynchronously so the agent is not blocked.
- The golden truths are applied as supplied; production systems should add policy versioning, model audit, and stronger evidence validation.
- `express-session` uses an in-memory store in this demo.
