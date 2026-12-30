import { api } from '../api.js';
import { escapeHTML } from '../format.js';
import { icon, logoMark, toast } from '../ui.js';

const DEMO_ACCOUNTS = [
  { role: 'Bank agent', username: 'bank1', password: 'Bank@123' },
  { role: 'Insurance agent', username: 'insurance1', password: 'Insure@123' },
  { role: 'Supervisor', username: 'supervisor1', password: 'Supervisor@123' },
  { role: 'Client portal', username: 'client1', password: 'Client@123' },
];

export function renderLogin(root, { onLogin }) {
  root.innerHTML = `
    <div class="flex min-h-screen flex-col bg-slate-50">
      <header class="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
        <div class="flex items-center gap-2.5">
          ${logoMark('h-8 w-8 rounded-lg')}
          <span class="text-base font-bold tracking-tight text-slate-900">Sahelny</span>
        </div>
        <span class="text-[0.65rem] font-medium text-slate-400">Bancassurance & underwriting</span>
      </header>

      <main class="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
        <div class="w-full max-w-md">
          <div class="rounded-xl border border-slate-200 bg-white p-6 sm:p-7">
            <h1 class="text-xl font-bold tracking-tight text-slate-900">Sign in</h1>
            <p class="mt-1 text-sm text-slate-500">Access your counter, underwriting queue, or client status portal.</p>

            <form class="mt-6 space-y-4" id="login-form" novalidate>
              <div id="login-error" class="hidden items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700" role="alert">
                ${icon('x-circle', 'mt-0.5 h-4 w-4 shrink-0')}
                <span data-error-text></span>
              </div>

              <div>
                <label class="field-label" for="username">Username</label>
                <input class="input" id="username" name="username" type="text" autocomplete="username" placeholder="e.g. bank1" required />
              </div>

              <div>
                <label class="field-label" for="password">Password</label>
                <div class="relative">
                  <input class="input pr-10" id="password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required />
                  <button type="button" id="toggle-password" class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Show password">
                    <span data-eye-show>${icon('eye', 'h-4 w-4')}</span>
                    <span data-eye-hide class="hidden">${icon('eye-off', 'h-4 w-4')}</span>
                  </button>
                </div>
              </div>

              <button type="submit" class="btn btn-primary w-full" id="login-button">
                <span data-button-label>Sign in</span>
                <span data-button-spinner class="hidden sahelny-spinner"></span>
              </button>
            </form>
          </div>

          <div class="mt-4 rounded-xl border border-slate-200 bg-white p-4">
            <div class="flex items-center justify-between">
              <p class="text-[0.65rem] font-bold uppercase tracking-wider text-slate-400">Demo access</p>
              <span class="text-[0.62rem] text-slate-400">Click to fill</span>
            </div>
            <div class="mt-2.5 grid gap-2 sm:grid-cols-2">
              ${DEMO_ACCOUNTS.map(
                (account) => `<button type="button" class="rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-slate-300 hover:bg-slate-50" data-demo-user="${account.username}" data-demo-password="${account.password}">
                  <span class="block text-[0.68rem] font-semibold text-slate-700">${escapeHTML(account.role)}</span>
                  <span class="mt-0.5 block text-[0.62rem] text-slate-400">${escapeHTML(account.username)} · ${escapeHTML(account.password)}</span>
                </button>`,
              ).join('')}
            </div>
          </div>

          <p class="mt-4 text-center text-[0.62rem] text-slate-400">Synthetic demo data. Not connected to a real bank or insurer.</p>
        </div>
      </main>
    </div>
  `;

  const form = root.querySelector('#login-form');
  const username = root.querySelector('#username');
  const password = root.querySelector('#password');
  const errorBox = root.querySelector('#login-error');
  const errorText = root.querySelector('[data-error-text]');
  const button = root.querySelector('#login-button');
  const buttonLabel = root.querySelector('[data-button-label]');
  const buttonSpinner = root.querySelector('[data-button-spinner]');
  const toggle = root.querySelector('#toggle-password');

  const showError = (message) => {
    errorText.textContent = message;
    errorBox.classList.remove('hidden');
    errorBox.classList.add('flex');
  };
  const clearError = () => {
    errorBox.classList.add('hidden');
    errorBox.classList.remove('flex');
  };

  toggle.addEventListener('click', () => {
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    toggle.querySelector('[data-eye-show]').classList.toggle('hidden', show);
    toggle.querySelector('[data-eye-hide]').classList.toggle('hidden', !show);
  });

  root.querySelectorAll('[data-demo-user]').forEach((demoButton) => {
    demoButton.addEventListener('click', () => {
      username.value = demoButton.dataset.demoUser;
      password.value = demoButton.dataset.demoPassword;
      clearError();
      password.focus();
      toast(`Loaded ${demoButton.dataset.demoUser}.`, 'info', 2200);
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearError();
    const user = username.value.trim();
    const pass = password.value;
    if (!user || !pass) {
      showError('Enter both your username and password.');
      (user ? password : username).focus();
      return;
    }

    button.disabled = true;
    buttonLabel.textContent = 'Signing in...';
    buttonSpinner.classList.remove('hidden');
    username.disabled = true;
    password.disabled = true;

    try {
      const data = await api.login(user, pass);
      onLogin(data.user);
    } catch (error) {
      showError(error.message || 'Could not sign in.');
      password.select();
    } finally {
      button.disabled = false;
      buttonLabel.textContent = 'Sign in';
      buttonSpinner.classList.add('hidden');
      username.disabled = false;
      password.disabled = false;
    }
  });

  username.focus();
}
