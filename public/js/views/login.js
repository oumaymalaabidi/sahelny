import { api } from '../api.js';
import { escapeHTML } from '../format.js';
import { icon, logoMark, toast } from '../ui.js';

const DEMO_ACCOUNTS = [
  { role: 'Bank agent', username: 'bank1', password: 'Bank@123', initials: 'BA' },
  { role: 'Insurance agent', username: 'insurance1', password: 'Insure@123', initials: 'IA' },
  { role: 'Supervisor', username: 'supervisor1', password: 'Supervisor@123', initials: 'SU' },
  { role: 'Client portal', username: 'client1', password: 'Client@123', initials: 'CL' },
];

export function renderLogin(root, { onLogin }) {
  root.innerHTML = `
    <div class="login-page">
      <section class="login-visual">
        <div class="login-visual-grid" aria-hidden="true"></div>
        <header class="login-brand">
          <span class="login-brand-mark">${logoMark('h-9 w-9 rounded-xl')}</span>
          <span>Sahelny</span>
          <span class="login-brand-tag">FINANCE · INSURANCE</span>
        </header>
        <div class="login-hero">
          <span class="login-eyebrow"><span></span> THE SMARTER FINANCIAL DESK</span>
          <h1>One platform.<br><em>Every decision,</em><br>made simpler.</h1>
          <p>Connect banking and insurance workflows in one secure workspace, from the first client interaction to the final human decision.</p>
          <div class="login-feature-list">
            <div><span>${icon('shield', 'h-5 w-5')}</span><section><strong>Secure by design</strong><small>Role-based access and traceable decisions</small></section></div>
            <div><span>${icon('sparkles', 'h-5 w-5')}</span><section><strong>AI-assisted review</strong><small>Document checks and intelligent evaluation</small></section></div>
            <div><span>${icon('activity', 'h-5 w-5')}</span><section><strong>One clear overview</strong><small>Requests, status and follow-up in one place</small></section></div>
          </div>
        </div>
        <div class="login-visual-footer"><span>SAHELNY WORKSPACE</span><span>BUILT FOR PEOPLE. POWERED BY INTELLIGENCE.</span></div>
        <div class="login-orbit login-orbit-one"></div><div class="login-orbit login-orbit-two"></div>
      </section>

      <section class="login-content">
        <div class="login-content-inner">
          <div class="login-mobile-brand">${logoMark('h-9 w-9 rounded-xl')}<strong>Sahelny</strong></div>
          <div class="login-heading">
            <span class="login-kicker">WELCOME BACK</span>
            <h2>Sign in to your workspace</h2>
            <p>Choose your workspace and continue where you left off.</p>
          </div>

          <form class="login-form" id="login-form" novalidate>
            <div id="login-error" class="hidden items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700" role="alert">
              ${icon('x-circle', 'mt-0.5 h-4 w-4 shrink-0')}
              <span data-error-text></span>
            </div>
            <div>
              <label class="field-label" for="username">Username</label>
              <div class="login-input-wrap">${icon('user', 'h-4 w-4')}<input class="input" id="username" name="username" type="text" autocomplete="username" placeholder="Enter your username" required /></div>
            </div>
            <div>
              <label class="field-label" for="password">Password</label>
              <div class="login-input-wrap">${icon('lock', 'h-4 w-4')}<input class="input" id="password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required />
                <button type="button" id="toggle-password" class="login-password-toggle" aria-label="Show password">
                  <span data-eye-show>${icon('eye', 'h-4 w-4')}</span><span data-eye-hide class="hidden">${icon('eye-off', 'h-4 w-4')}</span>
                </button>
              </div>
            </div>
            <button type="submit" class="btn btn-primary w-full login-submit" id="login-button">
              <span data-button-label>Sign in securely</span><span data-button-spinner class="hidden sahelny-spinner"></span>${icon('arrow-right', 'h-4 w-4')}
            </button>
          </form>

          <div class="login-demo">
            <div class="login-demo-heading"><div><span class="login-kicker">QUICK START</span><h3>Explore the demo</h3></div><span class="login-demo-pill">4 ROLES</span></div>
            <p class="login-demo-copy">Select a role to fill its demo credentials automatically.</p>
            <div class="login-demo-grid">
              ${DEMO_ACCOUNTS.map((account) => `<button type="button" class="login-demo-card" data-demo-user="${account.username}" data-demo-password="${account.password}">
                <span class="login-demo-avatar">${account.initials}</span><span class="login-demo-details"><strong>${escapeHTML(account.role)}</strong><small>${escapeHTML(account.username)}</small></span>${icon('chevron-right', 'h-4 w-4')}
              </button>`).join('')}
            </div>
          </div>
          <p class="login-disclaimer"><span>${icon('info', 'h-3.5 w-3.5')}</span> Synthetic demo data. Not connected to a real bank or insurer.</p>
        </div>
      </section>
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
      toast(`Demo credentials loaded for ${demoButton.dataset.demoUser}. Press “Sign in securely” to continue.`, 'info', 3000);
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
      buttonLabel.textContent = 'Sign in securely';
      buttonSpinner.classList.add('hidden');
      username.disabled = false;
      password.disabled = false;
    }
  });

  username.focus();
}
