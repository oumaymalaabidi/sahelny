import {
  escapeHTML,
  formatDate,
  formatDateTime,
  formatPercent,
  formatTND,
  initials,
  roleHome,
  roleLabel,
  statusMeta,
} from './format.js';

const ICONS = {
  bank: '<path d="M3 21h18M4 21V10l8-6 8 6v11M9 21v-6h6v6M4 10h16"/>',
  shield: '<path d="M12 3l7 3v5c0 4.4-2.9 8.4-7 10-4.1-1.6-7-5.6-7-10V6l7-3z"/><path d="M9.2 12.2l1.9 1.9 3.8-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  'arrow-left': '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  'arrow-right': '<path d="M5 12h14M12 5l7 7-7 7"/>',
  'chevron-right': '<path d="M9 18l6-6-6-6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  users: '<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>',
  wallet: '<path d="M4 7a2 2 0 012-2h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7z"/><path d="M16 12h4v4h-4a2 2 0 010-4z"/><path d="M4 8h12"/>',
  'arrow-down-left': '<path d="M17 7L7 17M7 9v8h8"/>',
  'arrow-up-right': '<path d="M7 17L17 7M9 7h8v8"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
  car: '<path d="M5 17h14M6 17l-1-5 2-5h10l2 5-1 5"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/><path d="M5 12h14M9 7l1-3h4l1 3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.6l-1-1a5.5 5.5 0 00-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 000-7.8z"/>',
  hardhat: '<path d="M4 15a8 8 0 0116 0M2 15h20M6 15V9M18 15V9M9 5a3 3 0 016 0v4M12 5v4"/>',
  file: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
  upload: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12l2.7 2.7L16 9"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  'alert-triangle': '<path d="M10.3 4.2L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  refresh: '<path d="M21 12a9 9 0 01-15.5 6.3L3 16M3 12a9 9 0 0115.5-6.3L21 8"/><path d="M3 21v-5h5M21 3v5h-5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M3 3l18 18M10.6 6.1A11 11 0 0112 6c6.5 0 10 6 10 6a17 17 0 01-2.2 3M6.1 6.8A17 17 0 002 12s3.5 7 10 7c1.6 0 3.1-.3 4.4-.9M9.9 9.9A3 3 0 0014.1 14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v7H6z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  sparkles: '<path d="M12 3l1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4L12 3zM5 15l.8 2.2L8 18l-2.2.8L5 21l-.8-2.2L2 18l2.2-.8L5 15zM19 14l.7 1.8 1.8.7-1.8.7L19 19l-.7-1.8-1.8-.7 1.8-.7L19 14z"/>',
  pipeline: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="12" r="2"/><circle cx="5" cy="18" r="2"/><path d="M7 6h5a3 3 0 013 3v0a3 3 0 003 3M7 18h5a3 3 0 003-3v0a3 3 0 013-3"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  phone: '<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.4 19.4 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 2 .7 2.9a2 2 0 01-.5 2.1L8 10a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.5c.9.3 1.9.6 2.9.7A2 2 0 0122 16.9z"/>',
  'id-card': '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-1.5 1.5-2 3-2s2.5.5 3 2M14 10h4M14 14h4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  'external-link': '<path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M3 12h18M10 12v2h4v-2"/>',
  activity: '<path d="M3 12h4l2-7 4 14 2-7h6"/>',
  'credit-card': '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  'x-circle': '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  'document-check': '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z"/><path d="M14 2v6h6M9 15l2 2 4-4"/>',
  building: '<path d="M3 21h18M5 21V5a2 2 0 012-2h6a2 2 0 012 2v16M15 21V9h4a2 2 0 012 2v10M9 7h2M9 11h2M9 15h2"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5z"/>',
  'arrow-up': '<path d="M12 19V5M5 12l7-7 7 7"/>',
  'arrow-down': '<path d="M12 5v14M19 12l-7 7-7-7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 010 18M12 3a15 15 0 000 18"/>',
  'badge-check': '<path d="M12 2l2.3 2.1 3.1-.3 1 3 2.7 1.6-1 3 1 3-2.7 1.6-1 3-3.1-.3L12 22l-2.3-2.1-3.1.3-1-3L2.9 15.6l1-3-1-3 2.7-1.6 1-3 3.1.3L12 2z"/><path d="M8.5 12l2.2 2.2 4.8-4.8"/>',
};

export function icon(name, classes = 'h-5 w-5', strokeWidth = 1.8) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" class="${classes}" aria-hidden="true">${ICONS[name] ?? ICONS.sparkles}</svg>`;
}

export function logoMark(classes = 'h-10 w-10') {
  return `<img src="/assets/logo.svg" alt="" class="${classes}" />`;
}

export function roleNavigation(role) {
  if (role === 'client') {
    return [
      { key: 'dashboard', label: 'Status portal', href: '#/client', icon: 'activity' },
    ];
  }
  if (role === 'insurance_agent') {
    return [
      { key: 'dashboard', label: 'Overview', href: '#/insurance', icon: 'home' },
      { key: 'new', label: 'New demand', href: '#/insurance/new', icon: 'plus' },
    ];
  }
  if (role === 'supervisor') {
    return [
      { key: 'queue', label: 'Decision queue', href: '#/supervisor', icon: 'pipeline' },
    ];
  }
  return [
    { key: 'dashboard', label: 'Overview', href: '#/bank', icon: 'home' },
    { key: 'new', label: 'New demand', href: '#/bank/new', icon: 'plus' },
  ];
}

export function renderPageHeading({ eyebrow = '', title, subtitle = '', actions = '' }) {
  return `
    <div class="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div class="min-w-0">
        ${eyebrow ? `<p class="mb-1 text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-slate-400">${escapeHTML(eyebrow)}</p>` : ''}
        <h1 class="text-xl font-bold tracking-tight text-slate-900">${escapeHTML(title)}</h1>
        ${subtitle ? `<p class="mt-1 max-w-2xl text-xs leading-5 text-slate-500">${escapeHTML(subtitle)}</p>` : ''}
      </div>
      ${actions ? `<div class="flex shrink-0 flex-wrap items-center gap-2">${actions}</div>` : ''}
    </div>
  `;
}

export function renderShell({ user, active = 'dashboard', title = 'Workspace', subtitle = '', content }) {
  const nav = roleNavigation(user.role);
  const home = roleHome(user.role);
  const navMarkup = nav
    .map(
      (item) => `
        <a href="${item.href}" class="nav-link ${active === item.key ? 'nav-link-active' : ''}" ${active === item.key ? 'aria-current="page"' : ''}>
          ${icon(item.icon, 'h-4 w-4')}
          <span>${escapeHTML(item.label)}</span>
        </a>`,
    )
    .join('');

  return `
    <div class="min-h-screen bg-slate-50">
      <div id="sidebar-backdrop" class="fixed inset-0 z-40 hidden bg-slate-900/30 lg:hidden" data-action="close-sidebar"></div>
      <aside id="sidebar" class="fixed inset-y-0 left-0 z-50 flex w-64 -translate-x-full flex-col border-r border-slate-200 bg-white transition-transform duration-200 ease-out lg:translate-x-0">
        <div class="flex h-14 items-center justify-between border-b border-slate-200 px-4">
          <a href="${home}" class="flex min-w-0 items-center gap-2.5">
            ${logoMark('h-8 w-8 shrink-0 rounded-lg')}
            <span class="truncate text-base font-bold tracking-tight text-slate-900">Sahelny</span>
          </a>
          <button type="button" class="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden" data-action="close-sidebar" aria-label="Close navigation">
            ${icon('x', 'h-4 w-4')}
          </button>
        </div>

        <nav class="flex-1 space-y-1 px-3 py-4" aria-label="Main navigation">
          <p class="px-2 pb-2 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-slate-400">Workspace</p>
          ${navMarkup}
        </nav>

        <div class="border-t border-slate-200 p-3">
          <div class="flex items-center gap-2.5 rounded-lg bg-slate-50 px-2.5 py-2">
            <div class="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-slate-900 text-[0.7rem] font-bold text-white">${escapeHTML(initials(user.fullName))}</div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-xs font-semibold text-slate-800">${escapeHTML(user.fullName)}</p>
              <p class="truncate text-[0.62rem] text-slate-400">${escapeHTML(roleLabel(user.role))}</p>
            </div>
            <button type="button" class="rounded-md p-1.5 text-slate-400 hover:bg-white hover:text-slate-700" data-action="logout" title="Sign out">
              ${icon('logout', 'h-4 w-4')}
            </button>
          </div>
        </div>
      </aside>

      <div class="lg:pl-64">
        <header class="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div class="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button type="button" class="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden" data-action="toggle-sidebar" aria-label="Open navigation">
              ${icon('menu', 'h-4 w-4')}
            </button>
            <div class="flex min-w-0 items-baseline gap-2">
              <span class="truncate text-sm font-semibold text-slate-900">${escapeHTML(subtitle || title)}</span>
              ${title && subtitle ? `<span class="hidden text-[0.65rem] text-slate-400 sm:inline">${escapeHTML(title)}</span>` : ''}
            </div>
            <div class="ml-auto flex items-center gap-3">
              <span class="hidden text-[0.65rem] font-medium text-slate-400 sm:inline">${escapeHTML(formatDate(new Date()))}</span>
              <span class="rounded-md border border-slate-200 px-2 py-1 text-[0.62rem] font-semibold text-slate-500">${escapeHTML(roleLabel(user.role))}</span>
            </div>
          </div>
        </header>

        <main class="px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
          <div class="mx-auto w-full max-w-7xl">${content}</div>
        </main>
      </div>
    </div>
  `;
}

export function statusBadge(status, labelOverride = null) {
  const meta = statusMeta(status, labelOverride);
  return `<span class="badge ${meta.classes}"><span class="badge-dot"></span>${escapeHTML(meta.label)}</span>`;
}

export function emptyState({ iconName = 'info', title, description = '', action = '' }) {
  return `
    <div class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
      <div class="grid h-12 w-12 place-items-center rounded-2xl bg-white text-slate-400 shadow-sm">${icon(iconName, 'h-6 w-6')}</div>
      <p class="mt-4 text-sm font-bold text-slate-700">${escapeHTML(title)}</p>
      ${description ? `<p class="mt-1 max-w-md text-xs leading-5 text-slate-500">${escapeHTML(description)}</p>` : ''}
      ${action ? `<div class="mt-4">${action}</div>` : ''}
    </div>
  `;
}

export function toast(message, type = 'success', timeout = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const style = {
    success: { icon: 'check-circle', wrap: 'border-emerald-200', iconClass: 'text-emerald-600' },
    error: { icon: 'x-circle', wrap: 'border-rose-200', iconClass: 'text-rose-600' },
    warning: { icon: 'alert-triangle', wrap: 'border-amber-200', iconClass: 'text-amber-600' },
    info: { icon: 'info', wrap: 'border-sky-200', iconClass: 'text-sky-600' },
  }[type] ?? { icon: 'info', wrap: 'border-slate-200', iconClass: 'text-slate-600' };

  const element = document.createElement('div');
  element.className = `toast ${style.wrap}`;
  element.setAttribute('role', type === 'error' ? 'alert' : 'status');
  element.innerHTML = `
    <span class="${style.iconClass} mt-0.5 shrink-0">${icon(style.icon, 'h-5 w-5')}</span>
    <p class="min-w-0 flex-1 text-xs font-semibold leading-5 text-slate-700">${escapeHTML(message)}</p>
    <button type="button" class="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Dismiss notification">
      ${icon('x', 'h-4 w-4')}
    </button>
  `;
  root.appendChild(element);

  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    element.style.opacity = '0';
    element.style.transform = 'translateY(8px)';
    setTimeout(() => element.remove(), 180);
  };
  element.querySelector('button')?.addEventListener('click', remove);
  setTimeout(remove, timeout);
}

let activeModalClose = null;

export function closeModal() {
  activeModalClose?.();
}

export function openModal({
  title,
  subtitle = '',
  content = '',
  footer = '',
  width = 'lg',
  closeOnBackdrop = true,
}) {
  closeModal();
  const root = document.getElementById('modal-root');
  if (!root) return null;

  const sizes = { sm: '42rem', md: '48rem', lg: '56rem', xl: '72rem' };
  const previousFocus = document.activeElement;
  const wrapper = document.createElement('div');
  wrapper.className = 'modal-backdrop';
  wrapper.setAttribute('role', 'dialog');
  wrapper.setAttribute('aria-modal', 'true');
  wrapper.setAttribute('aria-label', String(title || 'Dialog'));
  wrapper.innerHTML = `
    <div class="modal-panel" style="max-width:${sizes[width] ?? sizes.lg}" tabindex="-1">
      <div class="flex items-start gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-extrabold tracking-tight text-navy-950">${escapeHTML(title || '')}</h2>
          ${subtitle ? `<p class="mt-1 text-xs leading-5 text-slate-500">${escapeHTML(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-700" data-modal-close aria-label="Close dialog">
          ${icon('x', 'h-4 w-4')}
        </button>
      </div>
      <div class="modal-body" data-modal-body>${content}</div>
      ${footer ? `<div class="border-t border-slate-200 bg-slate-50/70 px-5 py-4 sm:px-6 no-print" data-modal-footer>${footer}</div>` : ''}
    </div>
  `;
  root.appendChild(wrapper);
  document.body.style.overflow = 'hidden';

  const panel = wrapper.querySelector('.modal-panel');
  const body = wrapper.querySelector('[data-modal-body]');
  const close = () => {
    if (!wrapper.isConnected) return;
    document.removeEventListener('keydown', onKeyDown);
    wrapper.remove();
    document.body.style.overflow = '';
    activeModalClose = null;
    if (previousFocus instanceof HTMLElement) previousFocus.focus();
  };
  const onKeyDown = (event) => {
    if (event.key === 'Escape') close();
  };

  wrapper.querySelectorAll('[data-modal-close]').forEach((button) => button.addEventListener('click', close));
  if (closeOnBackdrop) {
    wrapper.addEventListener('click', (event) => {
      if (event.target === wrapper) close();
    });
  }
  document.addEventListener('keydown', onKeyDown);
  activeModalClose = close;
  requestAnimationFrame(() => panel?.focus());

  return { wrapper, panel, body, footer: wrapper.querySelector('[data-modal-footer]'), close };
}

export function renderPipelineTimeline(events = [], { compact = false } = {}) {
  if (!Array.isArray(events) || !events.length) {
    return emptyState({
      iconName: 'pipeline',
      title: 'No pipeline events yet',
      description: 'The workflow timeline will appear after the dossier is submitted.',
    });
  }

  const sorted = [...events].sort((a, b) => {
    const time = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return time || (a.id ?? 0) - (b.id ?? 0);
  });

  return `
    <div class="timeline">
      ${sorted
        .map((event) => {
          const meta = statusMeta(event.status);
          const dotClasses = {
            passed: 'border-emerald-200 bg-emerald-50 text-emerald-600',
            warning: 'border-amber-200 bg-amber-50 text-amber-600',
            warn: 'border-amber-200 bg-amber-50 text-amber-600',
            failed: 'border-rose-200 bg-rose-50 text-rose-600',
            fail: 'border-rose-200 bg-rose-50 text-rose-600',
            pending: 'border-slate-200 bg-slate-50 text-slate-400',
          }[event.status] ?? 'border-slate-200 bg-slate-50 text-slate-400';
          const dotIcon = {
            passed: 'check',
            warning: 'alert-triangle',
            warn: 'alert-triangle',
            failed: 'x',
            fail: 'x',
            pending: 'clock',
          }[event.status] ?? 'clock';
          const notes = Array.isArray(event.details?.notes) ? event.details.notes : [];
          const chips = [];
          if (event.details?.riskScore !== undefined) chips.push(`Risk score ${event.details.riskScore}`);
          if (event.details?.debtRatioPct !== undefined && event.details.debtRatioPct !== null) {
            chips.push(`DTI ${event.details.debtRatioPct}%`);
          }

          return `
            <div class="timeline-item">
              <div class="timeline-dot ${dotClasses}">${icon(dotIcon, 'h-3.5 w-3.5')}</div>
              <div class="rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-[0_10px_28px_-28px_rgba(15,23,42,.3)]">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <p class="text-xs font-extrabold text-navy-950">${escapeHTML(event.actor || event.stage)}</p>
                    <span class="badge ${meta.classes}">${escapeHTML(meta.label)}</span>
                  </div>
                  <span class="text-[0.64rem] font-medium text-slate-400">${escapeHTML(formatDateTime(event.createdAt))}</span>
                </div>
                <p class="mt-1.5 text-xs leading-5 text-slate-600">${escapeHTML(event.message)}</p>
                ${
                  !compact && (notes.length || chips.length)
                    ? `<div class="mt-2 flex flex-wrap gap-1.5">
                        ${chips.map((chip) => `<span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[0.62rem] font-bold text-slate-500">${escapeHTML(chip)}</span>`).join('')}
                        ${notes.map((note) => `<span class="rounded-md bg-amber-50 px-1.5 py-0.5 text-[0.62rem] font-semibold text-amber-700">${escapeHTML(note)}</span>`).join('')}
                      </div>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

const EXTRACTED_LABELS = {
  salary: 'Net salary',
  salaryKeyword: 'Salary keyword',
  documentDate: 'Document date',
  contractDate: 'Contract date',
  validityDate: 'Validity date',
  contractStartDate: 'Contract start',
  plate: 'Plate',
  vin: 'VIN',
  bonusClass: 'Bonus-Malus',
  cnamId: 'CNAM ID',
  employer: 'Employer',
  confidence: 'Confidence',
};

function extractedChipValue(key, value) {
  if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return null;
  if (key === 'salary') return formatTND(value);
  if (key === 'confidence') return `${Number(value).toFixed(1)}%`;
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

export function renderVerificationReport(
  report,
  { title = 'Document verification', showText = true, compact = false } = {},
) {
  if (!report || typeof report !== 'object') {
    return emptyState({
      iconName: 'document-check',
      title: 'No verification report',
      description: 'Upload the required documents and run the pre-verification step.',
    });
  }

  const documents = Array.isArray(report.documents) ? report.documents : [];
  const passed = Boolean(report.passed);
  const summary = report.summary ?? {
    mandatoryPassed: 0,
    mandatoryFailed: 0,
    warnings: 0,
    totalChecks: 0,
  };
  const headerClasses = passed
    ? 'border-emerald-200 bg-emerald-50/70'
    : 'border-rose-200 bg-rose-50/70';
  const headerIcon = passed ? 'badge-check' : 'alert-triangle';
  const headerColor = passed ? 'text-emerald-700' : 'text-rose-700';
  const affordability = report.affordability;

  return `
    <section class="overflow-hidden rounded-2xl border ${headerClasses}">
      <div class="flex flex-col gap-3 border-b ${passed ? 'border-emerald-100' : 'border-rose-100'} px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex items-center gap-3">
          <div class="grid h-9 w-9 place-items-center rounded-xl bg-white ${headerColor} shadow-sm">${icon(headerIcon, 'h-5 w-5')}</div>
          <div>
            <p class="text-sm font-extrabold ${headerColor}">${escapeHTML(title)} · ${passed ? 'Passed' : 'Needs attention'}</p>
            <p class="mt-0.5 text-[0.68rem] font-medium text-slate-500">${escapeHTML(report.engine || 'Tesseract.js OCR + Sahelny rules')}</p>
          </div>
        </div>
        <div class="flex flex-wrap gap-1.5">
          <span class="rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[0.62rem] font-bold text-emerald-700">${Number(summary.mandatoryPassed) || 0} passed</span>
          <span class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[0.62rem] font-bold text-slate-500">${Number(summary.warnings) || 0} warnings</span>
          <span class="rounded-lg border ${Number(summary.mandatoryFailed) ? 'border-rose-200 text-rose-600' : 'border-slate-200 text-slate-500'} bg-white px-2 py-1 text-[0.62rem] font-bold">${Number(summary.mandatoryFailed) || 0} failed</span>
        </div>
      </div>

      <div class="space-y-3 bg-white/55 p-3 sm:p-4">
        ${documents
          .map((document) => {
            const checks = Array.isArray(document.checks) ? document.checks : [];
            const docPassed = !checks.some((check) => check.mandatory && check.status === 'fail');
            const extractedEntries = Object.entries(document.extracted || {})
              .map(([key, value]) => {
                const display = extractedChipValue(key, value);
                return display ? { key, display } : null;
              })
              .filter(Boolean)
              .filter(({ key }) => !['cins', 'amounts', 'dates'].includes(key));

            return `
              <article class="rounded-xl border ${docPassed ? 'border-slate-200' : 'border-rose-200'} bg-white p-3.5 shadow-[0_12px_30px_-28px_rgba(15,23,42,.3)]">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="flex min-w-0 items-start gap-2.5">
                    <div class="grid h-8 w-8 shrink-0 place-items-center rounded-lg ${docPassed ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-500'}">${icon('file', 'h-4 w-4')}</div>
                    <div class="min-w-0">
                      <p class="truncate text-xs font-extrabold text-navy-950">${escapeHTML(document.label || document.slot)}</p>
                      <p class="mt-0.5 truncate text-[0.65rem] text-slate-400">${escapeHTML(document.fileName || 'Document')}</p>
                    </div>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[0.62rem] font-bold text-slate-500">OCR ${Number(document.confidence || 0).toFixed(1)}%</span>
                  </div>
                </div>

                <div class="mt-3 grid gap-1.5 sm:grid-cols-2">
                  ${checks
                    .map((check) => {
                      const meta = statusMeta(check.status);
                      const checkIcon = {
                        pass: 'check-circle',
                        warn: 'alert-triangle',
                        fail: 'x-circle',
                      }[check.status] ?? 'info';
                      const color = {
                        pass: 'text-emerald-600',
                        warn: 'text-amber-600',
                        fail: 'text-rose-500',
                      }[check.status] ?? 'text-slate-400';
                      return `
                        <div class="flex items-start gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2">
                          <span class="${color} mt-0.5 shrink-0">${icon(checkIcon, 'h-3.5 w-3.5')}</span>
                          <div class="min-w-0">
                            <p class="text-[0.68rem] font-bold text-slate-700">${escapeHTML(check.label)} ${check.mandatory ? '<span class="ml-0.5 font-semibold text-slate-400">· required</span>' : '<span class="ml-0.5 font-semibold text-slate-400">· advisory</span>'}</p>
                            <p class="mt-0.5 text-[0.62rem] leading-4 text-slate-500">${escapeHTML(check.detail || meta.label)}</p>
                          </div>
                        </div>`;
                    })
                    .join('')}
                </div>

                ${
                  extractedEntries.length
                    ? `<div class="mt-2.5 flex flex-wrap gap-1.5">
                        ${extractedEntries
                          .map(
                            ({ key, display }) =>
                              `<span class="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[0.6rem] font-semibold text-slate-500">${escapeHTML(EXTRACTED_LABELS[key] || key)}: <span class="text-slate-700">${escapeHTML(display)}</span></span>`,
                          )
                          .join('')}
                      </div>`
                    : ''
                }

                ${
                  showText && document.text
                    ? `<details class="mt-2.5">
                        <summary class="cursor-pointer text-[0.65rem] font-bold text-slate-400 hover:text-slate-600">Raw OCR text</summary>
                        <pre class="code-box mt-2 max-h-48">${escapeHTML(document.text)}</pre>
                      </details>`
                    : ''
                }
              </article>
            `;
          })
          .join('')}

        ${
          affordability && affordability.monthlyPayment
            ? `<div class="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3">
                <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Est. installment</p><p class="mt-0.5 text-xs font-extrabold text-navy-950 mono">${escapeHTML(formatTND(affordability.monthlyPayment))}</p></div>
                <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Detected salary</p><p class="mt-0.5 text-xs font-extrabold text-navy-950 mono">${affordability.monthlySalary ? escapeHTML(formatTND(affordability.monthlySalary)) : 'Not detected'}</p></div>
                <div><p class="text-[0.6rem] font-extrabold uppercase tracking-wider text-slate-400">Debt ratio</p><p class="mt-0.5 text-xs font-extrabold ${Number(affordability.debtRatio) > 0.4 ? 'text-amber-600' : 'text-emerald-600'} mono">${affordability.debtRatio === null ? '—' : escapeHTML(formatPercent(affordability.debtRatio))}</p></div>
              </div>`
            : ''
        }

        ${!compact ? `<p class="px-1 text-[0.62rem] leading-4 text-slate-400">Rules use OCR confidence ≥ 55%, an exact 8-digit CIN match, fuzzy name matching, document-type keywords, and type-specific field checks. Warnings are advisory; only required failures block submission.</p>` : ''}
      </div>
    </section>
  `;
}

export function renderStatCard({ label, value, hint = '', iconName = 'activity', tone = 'brand' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700',
    navy: 'bg-navy-100 text-navy-700',
    amber: 'bg-amber-50 text-amber-700',
    sky: 'bg-sky-50 text-sky-700',
    rose: 'bg-rose-50 text-rose-700',
  };
  return `
    <div class="metric-card">
      <div class="relative flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[0.66rem] font-extrabold uppercase tracking-[0.13em] text-slate-400">${escapeHTML(label)}</p>
          <p class="mt-2 text-2xl font-extrabold tracking-tight text-navy-950 mono">${escapeHTML(value)}</p>
          ${hint ? `<p class="mt-1 text-[0.68rem] font-medium text-slate-400">${escapeHTML(hint)}</p>` : ''}
        </div>
        <div class="grid h-10 w-10 shrink-0 place-items-center rounded-xl ${tones[tone] ?? tones.brand}">${icon(iconName, 'h-5 w-5')}</div>
      </div>
    </div>
  `;
}

export function renderLoadingCard(message = 'Loading...') {
  return `
    <div class="flex min-h-[14rem] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white text-slate-500">
      <span class="sahelny-spinner sahelny-spinner-lg text-brand-600"></span>
      <p class="text-xs font-semibold">${escapeHTML(message)}</p>
    </div>
  `;
}

export function renderErrorCard(message, retryAction = 'data-retry') {
  return `
    <div class="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center">
      <div class="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-white text-rose-500">${icon('alert-triangle', 'h-5 w-5')}</div>
      <p class="mt-3 text-sm font-extrabold text-rose-700">Something went wrong</p>
      <p class="mx-auto mt-1 max-w-lg text-xs leading-5 text-rose-600">${escapeHTML(message)}</p>
      <button type="button" class="btn btn-secondary btn-sm mt-4" ${retryAction}>${icon('refresh', 'h-3.5 w-3.5')} Try again</button>
    </div>
  `;
}
