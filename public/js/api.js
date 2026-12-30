export class ApiError extends Error {
  constructor(message, { status = 0, code = 'REQUEST_FAILED', meta = undefined } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.meta = meta;
  }
}

async function request(path, { method = 'GET', body, headers = {}, redirectOnAuth = true } = {}) {
  const options = {
    method,
    credentials: 'same-origin',
    headers: { Accept: 'application/json', ...headers },
  };

  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`/api${path}`, options);
  } catch {
    throw new ApiError('Cannot reach the Sahelny server.', { code: 'NETWORK_ERROR' });
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    const error = data?.error ?? {};
    const apiError = new ApiError(error.message || 'Request failed.', {
      status: response.status,
      code: error.code || 'REQUEST_FAILED',
      meta: error.meta,
    });
    if (response.status === 401 && redirectOnAuth && path !== '/auth/login') {
      window.dispatchEvent(new CustomEvent('sahelny:unauthorized'));
    }
    throw apiError;
  }

  return data;
}

export const api = {
  login(username, password) {
    return request('/auth/login', {
      method: 'POST',
      body: { username, password },
      redirectOnAuth: false,
    });
  },
  logout() {
    return request('/auth/logout', { method: 'POST', redirectOnAuth: false });
  },
  me() {
    return request('/auth/me', { redirectOnAuth: false });
  },

  bankLookup(cin) {
    return request(`/bank/clients/${encodeURIComponent(cin)}`);
  },
  bankSummary() {
    return request('/bank/summary');
  },
  bankCreateTransaction(clientId, type, amount) {
    return request('/bank/transactions', {
      method: 'POST',
      body: { clientId, type, amount },
    });
  },
  bankCreateLoan(formData) {
    return request('/bank/loans', { method: 'POST', body: formData });
  },
  bankLoan(id) {
    return request(`/bank/loans/${id}`);
  },
  bankActivity() {
    return request('/bank/activity');
  },

  insuranceLookup(cin) {
    return request(`/insurance/clients/${encodeURIComponent(cin)}`);
  },
  insuranceSummary() {
    return request('/insurance/summary');
  },
  insuranceCreateRequest(formData) {
    return request('/insurance/requests', { method: 'POST', body: formData });
  },
  insuranceRequest(id) {
    return request(`/insurance/requests/${id}`);
  },

  supervisorOverview() {
    return request('/supervisor/overview');
  },
  supervisorRequest(kind, id) {
    return request(`/supervisor/requests/${encodeURIComponent(kind)}/${id}`);
  },
  supervisorDecision(kind, id, decision, notes) {
    return request(`/supervisor/requests/${encodeURIComponent(kind)}/${id}/decision`, {
      method: 'POST',
      body: { decision, notes },
    });
  },

  clientOverview() {
    return request('/client/overview');
  },
  clientLoan(id) {
    return request(`/client/loans/${id}`);
  },
  clientInsuranceRequest(id) {
    return request(`/client/insurance-requests/${id}`);
  },
};
