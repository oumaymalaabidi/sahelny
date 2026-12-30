const base = process.env.SAHELNY_URL || 'http://localhost:3000';
let failures = 0;
let passes = 0;

function log(name, ok, detail = '') {
  if (ok) {
    passes += 1;
    console.log(`  PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function request(path, { method = 'GET', body, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const setCookie = response.headers.getSetCookie?.()[0] || response.headers.get('set-cookie') || '';
  const sessionCookie = setCookie.split(';')[0];
  return { status: response.status, json, cookie: sessionCookie };
}

async function login(username, password) {
  const result = await request('/auth/login', { method: 'POST', body: { username, password } });
  return { ...result, cookie: result.json?.user ? result.cookie : '' };
}

console.log(`Sahelny smoke test against ${base}\n`);

try {
  const health = await request('/health');
  log('GET /health', health.status === 200 && health.json?.database === 'connected');

  const badLogin = await login('bank1', 'wrong-password');
  log('Reject invalid password', badLogin.status === 401 && badLogin.json?.error?.code === 'UNAUTHORIZED');

  const bank = await login('bank1', 'Bank@123');
  log('Bank agent login', bank.status === 200 && bank.json?.user?.role === 'bank_agent', bank.json?.user?.fullName);

  const me = await request('/auth/me', { cookie: bank.cookie });
  log('GET /auth/me', me.status === 200 && me.json?.user?.username === 'bank1');

  const lookup = await request('/bank/clients/12345678', { cookie: bank.cookie });
  log('Bank CIN lookup', lookup.status === 200 && lookup.json?.client?.cin === '12345678');
  log('Account masking', lookup.json?.client?.accountMasked === '1234********', lookup.json?.client?.accountMasked);

  const missing = await request('/bank/clients/99999999', { cookie: bank.cookie });
  log(
    'Unknown CIN error',
    missing.status === 404 && missing.json?.error?.message === 'Client not found in database.',
  );

  const forbidden = await request('/insurance/summary', { cookie: bank.cookie });
  log('Bank agent blocked from insurance API', forbidden.status === 403);

  const bankSupervisorBlocked = await request('/supervisor/overview', { cookie: bank.cookie });
  log('Bank agent blocked from supervisor queue', bankSupervisorBlocked.status === 403);

  const insufficient = await request('/bank/transactions', {
    method: 'POST',
    cookie: bank.cookie,
    body: { clientId: 3, type: 'withdraw', amount: '999999' },
  });
  log(
    'Insufficient withdrawal blocked',
    insufficient.status === 400 && insufficient.json?.error?.code === 'INSUFFICIENT_BALANCE',
    insufficient.json?.error?.message,
  );

  const summary = await request('/bank/summary', { cookie: bank.cookie });
  log('Bank dashboard summary', summary.status === 200 && Number.isInteger(summary.json?.stats?.totalClients));

  const insurance = await login('insurance1', 'Insure@123');
  log('Insurance agent login', insurance.status === 200 && insurance.json?.user?.role === 'insurance_agent');
  const insuranceLookup = await request('/insurance/clients/23456789', { cookie: insurance.cookie });
  log(
    'Insurance client lookup and policy state',
    insuranceLookup.status === 200 && ['active', 'expired', 'none'].includes(insuranceLookup.json?.policyStatus?.state),
    insuranceLookup.json?.policyStatus?.label,
  );

  const supervisor = await login('supervisor1', 'Supervisor@123');
  log('Supervisor login', supervisor.status === 200 && supervisor.json?.user?.role === 'supervisor');
  const supervisorQueue = await request('/supervisor/overview', { cookie: supervisor.cookie });
  log(
    'Supervisor queue loads',
    supervisorQueue.status === 200 && Array.isArray(supervisorQueue.json?.items),
    `${supervisorQueue.json?.stats?.pendingSupervisor ?? 0} awaiting decision`,
  );

  const client = await login('client1', 'Client@123');
  log('Client portal login', client.status === 200 && client.json?.user?.clientId === 1);
  const overview = await request('/client/overview', { cookie: client.cookie });
  log(
    'Client overview is scoped to the signed-in client',
    overview.status === 200 && overview.json?.client?.cin === '12345678',
  );
  const ownLoan = await request('/client/loans/1', { cookie: client.cookie });
  log('Client can read own loan', ownLoan.status === 200);
  const otherLoan = await request('/client/loans/2', { cookie: client.cookie });
  log('Client cannot read another client loan', otherLoan.status === 404);

  console.log(`\n${passes} passed, ${failures} failed.`);
  if (failures) process.exitCode = 1;
} catch (error) {
  console.error('Smoke test crashed:', error.message);
  process.exitCode = 1;
}
