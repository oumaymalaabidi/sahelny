import { api } from './api.js';
import { roleHome } from './format.js';
import { closeModal, toast } from './ui.js';
import { clearUser, setUser, state } from './state.js';
import { renderLogin } from './views/login.js';
import { renderBankDashboard, renderNewDemand } from './views/bank.js';
import { renderInsuranceDashboard, renderNewInsuranceDemand } from './views/insurance.js';
import { renderClientPortal } from './views/client.js';
import { renderSupervisorQueue, renderSupervisorDetail } from './views/supervisor.js';

const app = document.getElementById('app');
let routeToken = 0;

function showFatalError(error) {
  app.innerHTML = `
    <div class="grid min-h-screen place-items-center px-4">
      <div class="card max-w-md p-7 text-center">
        <div class="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-500">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-6 w-6"><path d="M10.3 4.2L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>
        </div>
        <h1 class="mt-4 text-lg font-extrabold text-navy-950">Sahelny could not start</h1>
        <p class="mt-2 text-sm leading-6 text-slate-500">${String(error?.message || 'Unknown error')}</p>
        <button type="button" class="btn btn-primary mt-5" onclick="window.location.reload()">Reload</button>
      </div>
    </div>
  `;
}

function setSidebar(open) {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (!sidebar || !backdrop) return;
  sidebar.classList.toggle('-translate-x-full', !open);
  backdrop.classList.toggle('hidden', !open);
}

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/').filter(Boolean);
  if (!parts.length) return { area: '', page: '', segments: [] };
  return { area: parts[0], page: parts[1] ?? '', segments: parts };
}

async function logout() {
  try {
    await api.logout();
  } catch {
    // Clear local state even if the server session already expired.
  }
  clearUser();
  closeModal();
  toast('You have been signed out.', 'info');
  window.location.hash = '#/login';
}

async function route() {
  const token = ++routeToken;
  state.cleanup?.();
  state.cleanup = null;
  closeModal();

  const parsed = parseRoute();
  const hash = window.location.hash;

  if (!state.user) {
    if (hash !== '#/login') {
      window.location.hash = '#/login';
      return;
    }
    renderLogin(app, {
      onLogin(user) {
        setUser(user);
        window.location.hash = roleHome(user.role);
      },
    });
    return;
  }

  if (!hash || hash === '#/login') {
    window.location.hash = roleHome(state.user.role);
    return;
  }

  let renderView = null;
  if (parsed.area === 'bank' && state.user.role === 'bank_agent') {
    renderView = parsed.page === 'new' ? renderNewDemand : renderBankDashboard;
  } else if (parsed.area === 'insurance' && state.user.role === 'insurance_agent') {
    renderView = parsed.page === 'new' ? renderNewInsuranceDemand : renderInsuranceDashboard;
  } else if (parsed.area === 'client' && state.user.role === 'client') {
    renderView = parsed.page ? null : renderClientPortal;
  } else if (parsed.area === 'supervisor' && state.user.role === 'supervisor') {
    if (
      parsed.segments[1] === 'request' &&
      ['loan', 'insurance'].includes(parsed.segments[2]) &&
      /^\d+$/.test(parsed.segments[3] ?? '')
    ) {
      renderView = (root) => renderSupervisorDetail(root, parsed.segments[2], parsed.segments[3]);
    } else {
      renderView = renderSupervisorQueue;
    }
  }

  if (!renderView) {
    window.location.hash = roleHome(state.user.role);
    return;
  }

  try {
    const cleanup = await renderView(app);
    if (token !== routeToken) {
      if (typeof cleanup === 'function') cleanup();
      return;
    }
    state.cleanup = typeof cleanup === 'function' ? cleanup : null;
  } catch (error) {
    console.error(error);
    if (token === routeToken) {
      toast(error?.message || 'Could not open this page.', 'error');
      window.location.hash = roleHome(state.user.role);
    }
  }
}

document.addEventListener('click', (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'logout') {
    event.preventDefault();
    logout();
  }
  if (action === 'toggle-sidebar') setSidebar(true);
  if (action === 'close-sidebar') setSidebar(false);

  if (event.target.closest('#sidebar a[href^="#/"]')) {
    setSidebar(false);
  }
});

window.addEventListener('hashchange', () => {
  route().catch((error) => showFatalError(error));
});

window.addEventListener('sahelny:unauthorized', () => {
  if (!state.user) return;
  clearUser();
  closeModal();
  toast('Your session expired. Please sign in again.', 'warning');
  window.location.hash = '#/login';
});

async function boot() {
  try {
    const { user } = await api.me();
    setUser(user);
  } catch {
    clearUser();
  }

  if (!window.location.hash) {
    window.location.hash = state.user ? roleHome(state.user.role) : '#/login';
    return;
  }
  if (window.location.hash === '#/login' && state.user) {
    window.location.hash = roleHome(state.user.role);
    return;
  }
  await route();
}

boot().catch((error) => showFatalError(error));
