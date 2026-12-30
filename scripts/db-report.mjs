import 'dotenv/config';
import pg from 'pg';

const { Pool, types } = pg;
types.setTypeParser(types.builtins.INT8, (value) => (value === null ? null : Number(value)));
types.setTypeParser(types.builtins.NUMERIC, (value) => (value === null ? null : Number(value)));
types.setTypeParser(types.builtins.DATE, (value) => value);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny',
});

const tables = [
  'clients',
  'users',
  'insurance_policies',
  'loan_requests',
  'insurance_requests',
  'bank_transactions',
  'documents',
  'pipeline_events',
  'golden_truths',
  'rag_evaluations',
  'supervisor_decisions',
];

const columns = {
  clients: 'id, cin, first_name, last_name, phone, balance',
  users: 'id, username, role, full_name, client_id',
  insurance_policies: 'id, policy_number, client_id, insurance_type, status, valid_from, valid_until',
  loan_requests: 'id, reference, client_id, amount, duration_months, loan_type, status, monthly_payment, debt_ratio',
  insurance_requests: 'id, reference, client_id, insurance_type, status',
  bank_transactions: 'id, reference, client_id, type, amount, balance_after',
  documents: 'id, document_type, original_name, loan_request_id, insurance_request_id',
  pipeline_events: 'id, loan_request_id, insurance_request_id, stage, actor, status',
  golden_truths: 'id, domain, category, severity, weight, title, embedding_model',
  rag_evaluations: 'id, loan_request_id, insurance_request_id, category, recommendation, score, blocker_count, major_count, minor_count, insufficient_count, engine',
  supervisor_decisions: 'id, loan_request_id, insurance_request_id, supervisor_user_id, decision, is_override, notes',
};

try {
  console.log('Sahelny database report\n');
  for (const table of tables) {
    const count = await pool.query(`SELECT count(*)::int AS count FROM ${table}`);
    console.log(`${table}: ${count.rows[0].count} rows`);
  }

  for (const table of tables) {
    console.log(`\n=== ${table} ===`);
    const result = await pool.query(`SELECT ${columns[table]} FROM ${table} ORDER BY id`);
    if (!result.rows.length) {
      console.log('(empty)');
      continue;
    }
    console.table(result.rows);
  }
} catch (error) {
  console.error('Database report failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
