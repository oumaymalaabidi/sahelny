import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { hashPassword } from '../shared/password.js';
import { debtRatio, estimateLoan } from '../shared/finance.js';
import { evaluateLoanPreVerification } from '../shared/ocr/loan-rules.js';
import { evaluateInsurancePreVerification } from '../shared/ocr/insurance-rules.js';
import {
  DEMO_PASSWORDS,
  clients,
  insuranceRequests,
  loans,
  policies,
  transactions,
  users,
} from './seed-data.mjs';

const { Pool } = pg;
const now = new Date();
const json = (value) => JSON.stringify(value);
const round3 = (value) => Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;

function dateOffset(days) {
  const date = new Date(now);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function createdAtFor(row) {
  const days = Number(row.daysAgo ?? 0);
  const hours = Number(row.hoursAgo ?? 0);
  return new Date(now.getTime() - days * 86400000 - hours * 3600000);
}

function formatDateFR(date) {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getUTCFullYear()}`;
}

function loanSalary(client) {
  const annual = Number(client.profileData?.work?.annualSalary);
  if (Number.isFinite(annual) && annual > 0) return round3(annual / 12);
  return round3(2350 + client.id * 65);
}

function makeSyntheticDocument({ fileName, text, confidence = 91.5 }) {
  return {
    fileName,
    mimeType: 'application/pdf',
    size: 118000 + fileName.length * 31,
    text,
    confidence,
  };
}

function buildLoanVerification(client, loan, timestamp) {
  const salary = loanSalary(client);
  const documentDate = new Date(timestamp.getTime() - 5 * 86400000);
  const salaryText = [
    'FICHE DE PAIE - BULLETIN DE PAIE',
    `Nom: ${client.lastName.toUpperCase()} ${client.firstName}`,
    `CIN: ${client.cin}`,
    `Salaire net à payer: ${salary.toFixed(3)} TND`,
    `Date: ${formatDateFR(documentDate)}`,
    'Société: Sahelny Demo SARL',
  ].join('\n');
  const contractText = [
    'CONTRAT DE PRET',
    'Offre de pret bancaire',
    `Emprunteur: ${client.firstName} ${client.lastName}`,
    `CIN: ${client.cin}`,
    `Montant du prêt: ${Number(loan.amount).toFixed(3)} TND`,
    `Durée: ${loan.durationMonths} mois`,
    `Date: ${formatDateFR(documentDate)}`,
  ].join('\n');

  return evaluateLoanPreVerification({
    client,
    loan,
    documents: [
      {
        slot: 'salary_slip',
        ...makeSyntheticDocument({ fileName: 'demo_fiche_paie.pdf', text: salaryText }),
      },
      {
        slot: 'loan_contract',
        ...makeSyntheticDocument({ fileName: 'demo_contrat_pret.pdf', text: contractText }),
      },
    ],
    now: timestamp,
  });
}

function defaultInsuranceData(client, type) {
  if (type === 'motor') {
    return {
      plate: '111 TUN 2026',
      vin: '1HGCM82633A000000',
      fiscalCv: 5,
      brand: 'Peugeot',
      model: '301',
      bonusClass: 4,
      coverageFormula: 'rc',
      ...(client.profileData?.vehicle ?? {}),
    };
  }
  if (type === 'health') {
    return {
      cnamId: String(10000000 + client.id * 137),
      regime: 'complementaire_cnam',
      beneficiaryType: 'individual',
      dependents: 0,
      apci: false,
      ...(client.profileData?.health ?? {}),
    };
  }
  return {
    employer: `${client.lastName} Services`,
    fiscalId: '1234567A',
    jobTitle: 'Employé',
    sector: 'office_admin',
    annualSalary: 36000,
    contractStartDate: '2020-01-15',
    ...(client.profileData?.work ?? {}),
  };
}

function buildInsuranceVerification(client, type, data, timestamp) {
  const day = formatDateFR(new Date(timestamp.getTime() - 4 * 86400000));
  const docs = [];

  if (type === 'motor') {
    docs.push({
      slot: 'carte_grise',
      ...makeSyntheticDocument({
        fileName: 'demo_carte_grise.pdf',
        text: [
          'ROYAUME DE TUNISIE - CARTE GRISE',
          "Certificat d'immatriculation",
          `Titulaire: ${client.firstName} ${client.lastName}`,
          `CIN: ${client.cin}`,
          `Matricule: ${data.plate}`,
          `Numéro de châssis (VIN): ${data.vin}`,
          `Marque / Modèle: ${data.brand} ${data.model}`,
          `Puissance fiscale: ${data.fiscalCv} CV`,
        ].join('\n'),
      }),
    });
    docs.push({
      slot: 'prior_attestation',
      ...makeSyntheticDocument({
        fileName: 'demo_attestation_assurance.pdf',
        text: [
          "ATTESTATION D'ASSURANCE AUTOMOBILE",
          `Assuré: ${client.firstName} ${client.lastName}`,
          `Immatriculation: ${data.plate}`,
          `Bonus-Malus: Classe ${data.bonusClass}`,
          `Validité: ${formatDateFR(new Date(timestamp.getTime() + 90 * 86400000))}`,
          `CIN: ${client.cin}`,
        ].join('\n'),
      }),
    });
  } else if (type === 'health') {
    docs.push({
      slot: 'health_document',
      ...makeSyntheticDocument({
        fileName: 'demo_cnam_attestation.pdf',
        text: [
          "CNAM - ATTESTATION D'AFFILIATION",
          `Nom: ${client.lastName.toUpperCase()} ${client.firstName}`,
          `CIN: ${client.cin}`,
          `Matricule social: ${data.cnamId}`,
          `Date d'affiliation: ${day}`,
          'Régime: CNAM',
        ].join('\n'),
      }),
    });
  } else {
    docs.push({
      slot: 'work_contract',
      ...makeSyntheticDocument({
        fileName: 'demo_contrat_travail.pdf',
        text: [
          'CONTRAT DE TRAVAIL',
          `Employeur: ${data.employer}`,
          `Matricule fiscal: ${data.fiscalId}`,
          `Employé: ${client.firstName} ${client.lastName}`,
          `CIN: ${client.cin}`,
          `Poste: ${data.jobTitle}`,
          `Date de début: ${formatDateFR(new Date(`${data.contractStartDate}T00:00:00Z`))}`,
          `Salaire annuel brut: ${Number(data.annualSalary).toFixed(3)} TND`,
        ].join('\n'),
      }),
    });
  }

  return evaluateInsurancePreVerification({
    client,
    insuranceType: type,
    data,
    documents: docs,
    now: timestamp,
  });
}

function loanEvents(status, createdAt) {
  const minute = 60000;
  const add = (i) => new Date(createdAt.getTime() + i * minute);
  const events = [
    { stage: 'intake', actor: 'Intake Agent', status: 'passed', message: 'Dossier received and queued.', offset: 0 },
    { stage: 'documents', actor: 'Document AI Agent', status: 'passed', message: 'OCR and document checks passed.', offset: 2 },
  ];

  if (status === 'approved') {
    events.push({ stage: 'rag_evaluation', actor: 'RAG Underwriting Evaluator', status: 'passed', message: 'RAG underwriting evaluation completed.', offset: 5 });
    events.push({ stage: 'supervisor_decision', actor: 'Supervisor', status: 'passed', message: 'Supervisor approved the loan file.', offset: 8 });
  } else if (status === 'rejected') {
    events.push({ stage: 'rag_evaluation', actor: 'RAG Underwriting Evaluator', status: 'warning', message: 'RAG evaluation required supervisor review.', offset: 5 });
    events.push({ stage: 'supervisor_decision', actor: 'Supervisor', status: 'failed', message: 'Supervisor rejected the loan file.', offset: 8 });
  }

  return events.map((event) => ({
    stage: event.stage,
    actor: event.actor,
    status: event.status,
    message: event.message,
    details: { seeded: true },
    createdAt: add(event.offset),
  }));
}

function insuranceEvents(status, createdAt) {
  const minute = 60000;
  const add = (i) => new Date(createdAt.getTime() + i * minute);
  const events = [
    { stage: 'intake', actor: 'Intake Agent', status: 'passed', message: 'Insurance demand received.', offset: 0 },
    { stage: 'documents', actor: 'Document AI Agent', status: 'passed', message: 'Insurance document checks passed.', offset: 2 },
  ];

  if (status === 'policy_issued') {
    events.push({ stage: 'rag_evaluation', actor: 'RAG Underwriting Evaluator', status: 'passed', message: 'RAG underwriting evaluation completed.', offset: 5 });
    events.push({ stage: 'supervisor_decision', actor: 'Supervisor', status: 'passed', message: 'Supervisor approved the insurance demand.', offset: 7 });
    events.push({ stage: 'policy_issuance', actor: 'Policy Issuance Agent', status: 'passed', message: 'Policy issued and activated.', offset: 9 });
  } else if (status === 'rejected') {
    events.push({ stage: 'rag_evaluation', actor: 'RAG Underwriting Evaluator', status: 'warning', message: 'RAG evaluation required supervisor review.', offset: 5 });
    events.push({ stage: 'supervisor_decision', actor: 'Supervisor', status: 'failed', message: 'Supervisor rejected the insurance demand.', offset: 8 });
  }

  return events.map((event) => ({
    stage: event.stage,
    actor: event.actor,
    status: event.status,
    message: event.message,
    details: { seeded: true },
    createdAt: add(event.offset),
  }));
}

export async function seed(pool) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`
      TRUNCATE TABLE supervisor_decisions, rag_evaluations, pipeline_events, documents,
        insurance_requests, insurance_policies, loan_requests, bank_transactions, users, clients
      RESTART IDENTITY CASCADE
    `);

    for (const client of clients) {
      await db.query(
        `INSERT INTO clients
          (id, cin, first_name, last_name, phone, account_number, balance, profile_data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          client.id,
          client.cin,
          client.firstName,
          client.lastName,
          client.phone,
          client.accountNumber,
          client.balance,
          json(client.profileData),
        ],
      );
    }

    const bankHash = hashPassword(DEMO_PASSWORDS.bank);
    const insuranceHash = hashPassword(DEMO_PASSWORDS.insurance);
    const clientHash = hashPassword(DEMO_PASSWORDS.client);
    const supervisorHash = hashPassword(DEMO_PASSWORDS.supervisor);

    for (const user of users) {
      const passwordHash =
        user.role === 'bank_agent'
          ? bankHash
          : user.role === 'insurance_agent'
            ? insuranceHash
            : user.role === 'supervisor'
              ? supervisorHash
              : clientHash;
      await db.query(
        `INSERT INTO users (id, username, password_hash, role, full_name, client_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [user.id, user.username, passwordHash, user.role, user.fullName, user.clientId],
      );
    }

    for (const policy of policies) {
      await db.query(
        `INSERT INTO insurance_policies
          (policy_number, client_id, insurance_type, status, valid_from, valid_until, insurer, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          policy.policyNumber,
          policy.clientId,
          policy.insuranceType,
          policy.status,
          dateOffset(policy.validFromOffset),
          dateOffset(policy.validUntilOffset),
          'Sahelny Assurance',
          json(policy.details),
        ],
      );
    }

    for (const transaction of transactions) {
      const created = createdAtFor(transaction);
      await db.query(
        `INSERT INTO bank_transactions
          (reference, client_id, agent_user_id, type, amount, balance_after, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          transaction.reference,
          transaction.clientId,
          transaction.agentId,
          transaction.type,
          transaction.amount,
          transaction.balanceAfter,
          created,
        ],
      );
    }

    for (const loan of loans) {
      const client = clients.find((item) => item.id === loan.clientId);
      const created = createdAtFor(loan);
      const estimate = estimateLoan(loan.amount, loan.loanType, loan.durationMonths);
      const salary = loanSalary(client);
      const ratio = debtRatio(estimate.monthlyPayment, salary);
      const verification = buildLoanVerification(client, loan, created);

      const inserted = await db.query(
        `INSERT INTO loan_requests
          (reference, client_id, agent_user_id, amount, duration_months, loan_type, status,
           monthly_payment, debt_ratio, verification, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $11)
         RETURNING id`,
        [
          loan.reference,
          loan.clientId,
          loan.agentId,
          loan.amount,
          loan.durationMonths,
          loan.loanType,
          loan.status,
          estimate.monthlyPayment,
          ratio === null ? null : Math.round(ratio * 10000) / 10000,
          json(verification),
          created,
        ],
      );

      for (const event of loanEvents(loan.status, created)) {
        await db.query(
          `INSERT INTO pipeline_events
            (loan_request_id, stage, actor, status, message, details, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [inserted.rows[0].id, event.stage, event.actor, event.status, event.message, json(event.details), event.createdAt],
        );
      }
    }

    for (const request of insuranceRequests) {
      const client = clients.find((item) => item.id === request.clientId);
      const created = createdAtFor(request);
      const data = defaultInsuranceData(client, request.insuranceType);
      const verification = buildInsuranceVerification(client, request.insuranceType, data, created);

      const inserted = await db.query(
        `INSERT INTO insurance_requests
          (reference, client_id, agent_user_id, insurance_type, status, data, verification, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $8)
         RETURNING id`,
        [
          request.reference,
          request.clientId,
          request.agentId,
          request.insuranceType,
          request.status,
          json(data),
          json(verification),
          created,
        ],
      );

      for (const event of insuranceEvents(request.status, created)) {
        await db.query(
          `INSERT INTO pipeline_events
            (insurance_request_id, stage, actor, status, message, details, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [inserted.rows[0].id, event.stage, event.actor, event.status, event.message, json(event.details), event.createdAt],
        );
      }
    }

    await db.query(`SELECT setval('loan_ref_seq', (SELECT count(*) FROM loan_requests), true)`);
    await db.query(`SELECT setval('insurance_ref_seq', (SELECT count(*) FROM insurance_requests), true)`);
    await db.query(`SELECT setval('transaction_ref_seq', (SELECT count(*) FROM bank_transactions), true)`);
    await db.query(`SELECT setval('policy_ref_seq', (SELECT count(*) FROM insurance_policies), true)`);
    await db.query(`SELECT setval(pg_get_serial_sequence('clients', 'id'), (SELECT max(id) FROM clients), true)`);
    await db.query(`SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users), true)`);

    await db.query('COMMIT');

    return {
      clients: clients.length,
      bankAgents: users.filter((user) => user.role === 'bank_agent').length,
      insuranceAgents: users.filter((user) => user.role === 'insurance_agent').length,
      clientLogins: users.filter((user) => user.role === 'client').length,
      supervisors: users.filter((user) => user.role === 'supervisor').length,
      policies: policies.length,
      loans: loans.length,
      insuranceRequests: insuranceRequests.length,
      transactions: transactions.length,
    };
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

async function runAsCli() {
  const url = process.env.DATABASE_URL || 'postgresql://sahelny:sahelny_dev@127.0.0.1:5432/sahelny';
  const pool = new Pool({ connectionString: url });
  try {
    const summary = await seed(pool);
    console.log('Seed complete:', summary);
    console.log(`Demo logins: bank1..bank5 / ${DEMO_PASSWORDS.bank}`);
    console.log(`Demo logins: insurance1..insurance5 / ${DEMO_PASSWORDS.insurance}`);
    console.log(`Demo logins: client1..client5 / ${DEMO_PASSWORDS.client}`);
  } finally {
    await pool.end();
  }
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  runAsCli().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
