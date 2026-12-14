const icons = {
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 6-2.5 8h17C20.5 15 18 15 18 9ZM10 20a2.5 2.5 0 0 0 4 0"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  chart: '<path d="M4 3v17h17M9 15v-4m5 4V5m5 10V8"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1"/>',
  pulse: '<path d="M2 12h5l3-9 4 18 3-9h5"/>',
  link: '<path d="m9 15 6-6m-4-2 2-2a4.25 4.25 0 1 1 6 6l-2 2m-4 4-2 2a4.25 4.25 0 1 1-6-6l2-2"/>',
  print: '<path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1"/>',
  sort: '<path d="M7 4v16l-4-4m4 4 4-4M12 5h9m-9 5h6"/>',
  eye: '<path d="M2 12Q12-4 22 12 12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  route: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6h8a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h8"/>',
  routeUp: '<path d="m6 15 6-6 6 6"/>',
  routeDown: '<path d="m6 9 6 6 6-6"/>',
  bookmark: '<path d="M6 4h12v16l-6-4-6 4z"/>',
  book: '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  hardware: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4m-4 0h8"/>',
  program: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18m-13 5 2 2 4-4"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9m-9 4h4"/>',
  flag: '<path d="M5 21V4m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m1-15a3 3 0 0 1 0 6m2 3c2 .6 3 2 3 4v2"/>',
  logout: '<path d="M11 4H5v16h6m4-12 4 4-4 4m-6-4h10"/>',
  edit: '<path d="m4 20 4-1 12-12-3-3L5 16zm10-13 3 3"/>',
  history: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};
const roles = { admin: 'Адміністратор', editor: 'Редактор', reader: 'Читач' };
const categoryStyles = {
  'Обладнання': ['hardware', ''],
  'Мережі': ['network', 'network'],
  'Програми': ['program', 'program'],
};
const app = document.querySelector('#app');
const publicDemo = Boolean(globalThis.TechnoDemo);
let demoAccounts = publicDemo;
let workspaceName = '';
const currentPath = () => publicDemo ? (location.hash.slice(1) || '/') : location.pathname;
const articleHref = id => (publicDemo ? '#' : '') + '/instructions/' + id;
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
let currentUser = null;
let csrfToken = '';
let categories = [];
let devices = {};
let diagnosticDraft = {device: 'printer', model: '', symptom: ''};
let diagnosticMatches = null;
let page = 'articles';
let layout = 'grid';
let sortOrder = '';
let search = '';
let category = '';
let renderId = 0;
let listId = 0;
let quickBookmarksId = 0;
let searchTimer;
let noticeTimer;

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function icon(name) {
  return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
}

const brand = '<div class="brand"><img class="brand-mark" src="' + (publicDemo ? './brand.svg' : '/brand.svg') + '" width="44" height="44" alt="">' +
  '<div class="brand-text"><span class="brand-name">ТехноСервіс</span><span class="brand-product">База знань</span></div></div>';
const canEdit = () => ['admin', 'editor'].includes(currentUser?.role);

function formatDate(value) {
  return new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium' })
    .format(new Date(value.replace(' ', 'T') + 'Z'));
}

async function request(path, method = 'GET', data = {}) {
  if (publicDemo) return globalThis.TechnoDemo.request(path, method, data);
  const options = method === 'GET' ? {} : {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Techno-Request': '1', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify(data),
  };
  let response;
  try {
    response = await fetch('/api' + path, options);
  } catch {
    throw new Error('Не вдалося зв’язатися із сервером. Перевір, чи його запущено.');
  }
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error);
    error.status = response.status;
    if (response.status === 401 && path !== '/login' && currentUser) {
      currentUser = null;
      closeDialog();
      renderLogin();
      notify('Увійди знову, щоб продовжити.');
    }
    throw error;
  }
  return payload;
}

function notify(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4500);
}

function errorBox(element, error) {
  element.textContent = error.message;
  element.hidden = false;
}

function renderLogin() {
  renderId++;
  notice.textContent = '';
  diagnosticDraft = {device: 'printer', model: '', symptom: ''};
  diagnosticMatches = null;
  app.innerHTML =
    '<main class="login"><section class="login-side">' + brand +
    '<div><h1>Знання команди<br>в одному місці</h1><p>Знаходь інструкції, проходь навчальні маршрути й повертайся до незавершених кроків.</p></div>' +
    '<small>' + (publicDemo ? 'Публічне демо · зміни зберігаються у твоєму браузері' : (demoAccounts ? 'Локальна демонстрація кваліфікаційної роботи' : 'Корпоративна база знань')) + '</small></section>' +
    '<section class="login-main"><div class="login-card">' +
    (workspaceName ? '<div class="workspace-label"><span>Робочий простір</span><strong>' + escapeText(workspaceName) + '</strong></div>' : '') +
    '<h2>Вхід до бази знань</h2>' +
    '<p class="muted">Увійди під обліковим записом працівника.</p>' +
    '<form class="fields" id="login-form"><label class="field">Електронна пошта<input name="email" type="email" autocomplete="username" placeholder="' + (demoAccounts ? 'editor@demo.test' : 'name@company.example') + '" maxlength="254" required></label>' +
    '<label class="field">Пароль<span class="password-box"><input name="password" type="password" autocomplete="current-password" maxlength="128" required><button type="button" id="reveal" aria-label="Показати пароль" aria-pressed="false">' + icon('eye') + '</button></span></label>' +
    '<p class="error" role="alert" hidden></p><button class="button primary" type="submit">Увійти ' + icon('arrow') + '</button></form>' +
    (demoAccounts ? '<div class="login-demo"><p>Заповнити форму для демовходу</p><div class="row">' +
    Object.entries(roles).map(([role, name]) => '<button class="button" data-demo="' + role + '">' + name + '</button>').join('') +
    '</div></div>' : '') + '</div></section></main>';
  const form = app.querySelector('form');
  app.querySelector('#reveal').addEventListener('click', event => {
    const input = form.elements.password;
    input.type = input.type === 'password' ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-pressed', String(input.type === 'text'));
  });
  app.querySelectorAll('[data-demo]').forEach(button => button.addEventListener('click', () => {
    app.querySelectorAll('[data-demo]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    form.elements.email.value = button.dataset.demo + '@demo.test';
    form.elements.password.value = 'Demo2026!';
    form.querySelector('[type=submit]').focus();
  }));
  bindForm(form, async data => {
    const session = await request('/login', 'POST', data);
    setSession(session);
    search = category = sortOrder = '';
    await renderLocation();
  });
}

function renderInvitation(token) {
  renderId++;
  closeDialog();
  app.innerHTML = '<main class="login"><section class="login-side">' + brand +
    '<div><h1>Приєднуйся до команди</h1><p>Створи обліковий запис, щоб отримати доступ до робочої бази знань.</p></div></section>' +
    '<section class="login-main"><div class="login-card">' +
    (workspaceName ? '<div class="workspace-label"><span>Робочий простір</span><strong>' + escapeText(workspaceName) + '</strong></div>' : '') +
    '<h2>Прийняти запрошення</h2><p class="muted">Вкажи ім’я та придумай пароль від 16 символів.</p>' +
    '<form class="fields"><label class="field">Ім’я<input name="name" autocomplete="name" maxlength="100" required></label>' +
    '<label class="field">Новий пароль<input name="password" type="password" autocomplete="new-password" minlength="16" maxlength="128" required></label>' +
    '<label class="field">Повтори пароль<input name="repeatPassword" type="password" autocomplete="new-password" minlength="16" maxlength="128" required></label>' +
    '<p class="error" role="alert" hidden></p><button type="submit" class="button primary">Створити обліковий запис</button>' +
    '<button type="button" class="button" id="invite-back">До входу</button></form></div></section></main>';
  app.querySelector('#invite-back').addEventListener('click', () => start());
  bindForm(app.querySelector('form'), async ({name, password, repeatPassword}) => {
    if (password !== repeatPassword) throw new Error('Паролі не збігаються.');
    const {email} = await request('/invitations/accept', 'POST', {token, name, password});
    currentUser = null;
    csrfToken = '';
    renderLogin();
    app.querySelector('[name="email"]').value = email;
    app.querySelector('[name="password"]').focus();
    notify('Обліковий запис створено. Тепер увійди зі своїм паролем.');
  });
}

function takeInvitationToken() {
  if (publicDemo || demoAccounts || !location.hash.startsWith('#invite=')) return '';
  const token = location.hash.slice('#invite='.length);
  history.replaceState(history.state, '', location.pathname + location.search);
  return token;
}

function setSession(session) {
  currentUser = session.user;
  csrfToken = session.csrfToken || '';
  categories = session.categories;
  devices = session.devices || {};
}

function bindForm(form, onSubmit) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    const error = form.querySelector('.error');
    button.disabled = true;
    error.hidden = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
    } catch (failure) {
      errorBox(error, failure);
    } finally {
      button.disabled = false;
    }
  });
}

function navButton(target, label, symbol) {
  const active = page === target || (target === 'articles' && page === 'detail');
  return '<button class="nav-button" data-page="' + target + '"' + (active ? ' aria-current="page"' : '') + '>' + icon(symbol) + label + '</button>';
}

let updatesRequest = 0;
async function refreshUpdates(show = false) {
  const button = app.querySelector('#updates');
  if (!button || !currentUser) return;
  const token = ++updatesRequest;
  try {
    const items = await request('/bookmark-updates');
    if (!button.isConnected || token !== updatesRequest) return;
    const badge = button.querySelector('span');
    badge.hidden = !items.length;
    badge.textContent = items.length > 99 ? '99+' : items.length;
    button.setAttribute('aria-label', 'Оновлення збережених інструкцій, ' + items.length);
    if (!show || dialog.open) return;
    openDialog('Оновлення збережених', items.length ?
      '<p class="muted">Відкрий інструкцію, щоб позначити оновлення переглянутим.</p><div class="updates-list">' +
      items.map(item => '<a data-from-version="' + item.seen_version + '" href="' + articleHref(item.id) + '"><span class="stack"><strong>' + escapeText(item.title) +
        '</strong><small>Версія ' + item.seen_version + ' → ' + item.version + ' · ' + formatDate(item.updated_at) +
        '</small></span>' + icon('arrow') + '</a>').join('') + '</div>' :
      '<p class="muted">Нових версій немає. Збережи інструкцію в закладках, щоб стежити за її змінами.</p>');
    dialog.querySelectorAll('.updates-list a').forEach(link => link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      closeDialog();
      search = category = sortOrder = '';
      go(publicDemo ? link.hash.slice(1) : link.pathname, {fromSaved:true, fromVersion:Number(link.dataset.fromVersion)});
    }));
  } catch (error) {
    if (show && button.isConnected) notify(error.message);
  }
}

function reviewState(item) {
  if (!item.valid_until) return 'pending';
  return Date.parse(item.valid_until.replace(' ', 'T') + 'Z') > Date.now() ? 'valid' : 'expired';
}

function reviewLabel(item) {
  const status = reviewState(item);
  const label = status === 'valid' ? 'Перевірено до ' + formatDate(item.valid_until) :
    status === 'expired' ? 'Час перевірити повторно' : 'Версію ще не перевірено';
  return '<span class="review-status ' + status + '">' + icon(status === 'valid' ? 'check' : 'history') +
    escapeText(label) + '</span>';
}

function reviewForm(article) {
  modalForm('Підтвердити актуальність', '<p>Перевір, що кроки у версії ' + article.version +
    ' відповідають робочому процесу. Після редагування потрібна нова перевірка.</p>' +
    '<label class="field">Наступна перевірка<select name="days"><option value="30">Через 30 днів</option>' +
    '<option value="90" selected>Через 90 днів</option><option value="180">Через 180 днів</option></select></label>',
    'Підтвердити', async data => {
      await request('/articles/' + article.id + '/review', 'PATCH', {version:article.version, days:Number(data.days)});
      closeDialog();
      notify('Актуальність версії підтверджено');
      await renderLocation();
    });
}

function feedbackPanel(article) {
  return '<section class="feedback"><strong>Інструкція допомогла?</strong><div class="row">' +
    [true, false].map(helpful => '<button type="button" class="button compact" data-vote="' + helpful +
      '" aria-pressed="' + (article.helpful === helpful) + '">' + (helpful ? 'Так' : 'Ні') + '</button>').join('') +
    '</div><button class="button subtle compact" id="explain" ' + (article.helpful === false ? '' : 'hidden') +
    '>Описати проблему</button></section>';
}

function bindFeedback(content, article) {
  content.querySelector('#review')?.addEventListener('click', () => reviewForm(article));
  content.querySelector('#explain')?.addEventListener('click', () => reportForm(article));
  const votes = content.querySelectorAll('[data-vote]');
  for (const button of votes) button.addEventListener('click', async () => {
    const helpful = button.dataset.vote === 'true';
    votes.forEach(item => item.disabled = true);
    try {
      await request('/articles/' + article.id + '/vote', 'PATCH', {version:article.version, helpful});
      if (!content.isConnected) return;
      votes.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
      content.querySelector('#explain').hidden = helpful;
      notify('Оцінку збережено для версії ' + article.version);
    } catch (error) {
      if (content.isConnected) notify(error.message);
    } finally {
      votes.forEach(item => item.disabled = false);
    }
  });
}

function reviewPriority(item) {
  if (item.open_reports) return 0;
  if (item.votes > item.helpful) return 1;
  return {expired:2, pending:3, valid:4}[reviewState(item)];
}

function overviewCsv(items) {
  const quote = value => {
    let text = String(value ?? '');
    if (/^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const status = {pending:'Без перевірки', expired:'Перевірити повторно', valid:'Перевірено'};
  const rows = [['Інструкція', 'Категорія', 'Версія', 'Стан', 'Перевірено до (UTC)', 'Допомогла', 'Не допомогла', 'Відкриті неточності'],
    ...items.map(a => [a.title, a.category, a.version, status[reviewState(a)], a.valid_until,
      a.helpful, a.votes - a.helpful, a.open_reports])];
  return '\uFEFF' + rows.map(row => row.map(quote).join(';')).join('\r\n');
}

async function renderOverview(id) {
  page = 'overview';
  renderShell('Огляд бази', '<header class="section-head"><h1 class="section-title">Огляд бази знань</h1>' +
    '<p class="muted">Активні інструкції та відгуки про поточні версії.</p></header>' +
    '<div id="overview"><p class="muted">Завантаження показників…</p></div>');
  const root = app.querySelector('#overview');
  try {
    const items = await request('/overview');
    if (id !== renderId) return;
    items.sort((a,b) => reviewPriority(a) - reviewPriority(b));
    const counts = new Map();
    let votes = 0, helpful = 0, checked = 0, reports = 0;
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
      votes += item.votes;
      helpful += item.helpful;
      reports += item.open_reports;
      if (reviewState(item) === 'valid') checked++;
    }
    const filters = [
      ['Усі', () => true],
      ['До перевірки', a => reviewState(a) !== 'valid'],
      ['Не допомогли', a => a.votes > a.helpful],
      ['З неточностями', a => a.open_reports > 0],
    ];
    root.innerHTML = '<div class="summary-grid"><section class="panel coverage"><h2>Перевірені інструкції</h2>' +
      '<strong>' + checked + ' <small>із ' + items.length + '</small></strong>' +
      '<progress aria-label="Перевірено" value="' + checked + '" max="' + (items.length || 1) + '"></progress>' +
      '<p>Потребують перевірки — ' + (items.length - checked) + '</p></section>' +
      '<section class="panel categories-chart"><h2>За категоріями</h2>' +
      ([...counts].sort((a,b) => b[1] - a[1]).map(([name,n]) =>
        '<div><span>' + escapeText(name) + '</span><progress aria-label="' + escapeText(name) +
        '" value="' + n + '" max="' + items.length + '"></progress><b>' + n + '</b></div>').join('') || '<p>Поки немає інструкцій</p>') +
      '</section><section class="panel"><h2>Корисність</h2><strong>' + (votes ? Math.round(100 * helpful / votes) + '%' : '—') +
      '</strong><p>' + (votes ? 'Позитивних оцінок — ' + helpful + ' із ' + votes : 'Ще немає оцінок') + '</p></section>' +
      '<section class="panel"><h2>Відкриті неточності</h2><strong>' + reports + '</strong>' +
      '<button class="inline-action" id="open-reports">До повідомлень ' + icon('arrow') + '</button></section></div>' +
      '<section id="search-insights" class="panel search-insights" aria-labelledby="search-insights-title">' +
      '<h2 id="search-insights-title">Запити без результатів</h2><div id="search-gaps" aria-live="polite"><p class="muted">Завантаження запитів…</p></div></section>' +
      '<div class="toolbar"><h2>Черга перевірки</h2><button class="button compact" id="export">' + icon('download') + 'Завантажити CSV</button></div>' +
      '<div class="filter-row">' + filters.map(([name],i) => '<button class="filter" data-queue="' + i + '">' + name + '</button>').join('') +
      '</div><div id="queue" aria-live="polite"></div>';
    void showSearchGaps(root.querySelector('#search-gaps'));
    root.querySelector('#open-reports').onclick = () => openPage('reports');
    const buttons = root.querySelectorAll('[data-queue]');
    const download = root.querySelector('#export');
    let visible;
    function select(index) {
      visible = items.filter(filters[index][1]);
      buttons.forEach((button,i) => button.setAttribute('aria-pressed', String(i === index)));
      download.disabled = !visible.length;
      root.querySelector('#queue').innerHTML = visible.map(item =>
        '<a data-article href="' + articleHref(item.id) + '"><span class="stack"><strong>' + escapeText(item.title) +
        '</strong><small>' + escapeText(item.category) + ' · Версія ' + item.version +
        (item.open_reports ? ' · Неточностей — ' + item.open_reports : '') +
        (item.votes ? ' · Допомогла ' + item.helpful + ' із ' + item.votes : '') +
        '</small></span>' + reviewLabel(item) + icon('arrow') + '</a>').join('') ||
        '<p class="empty">За цим фільтром інструкцій немає.</p>';
    }
    buttons.forEach((button,i) => button.onclick = () => select(i));
    select(0);
    download.onclick = () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([overviewCsv(visible)], {type:'text/csv;charset=utf-8'}));
      link.download = 'TechnoService-review-' + new Date().toISOString().slice(0,10) + '.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    };
  } catch (error) {
    if (id === renderId) errorBox(root, error);
  }
}

async function showSearchGaps(root) {
  try {
    const items = await request('/search-gaps');
    if (!root.isConnected) return;
    if (!items.length) {
      root.innerHTML = '<p class="muted">Поки немає запитів, для яких працівники попросили інструкцію.</p>';
      return;
    }
    root.innerHTML = '<p class="muted">Запити, передані редакторам за останні 90 днів.</p><ul>' +
      items.map((item, i) => '<li><span class="stack"><strong>' + escapeText(item.query) +
        '</strong><small>Запитів на інструкцію — ' + item.count + '</small></span>' +
        '<button type="button" class="button compact" data-gap="' + i + '">' + icon('plus') + 'Створити інструкцію</button></li>').join('') +
      '</ul>';
    root.querySelectorAll('[data-gap]').forEach(button => button.onclick = () => {
      const {query} = items[Number(button.dataset.gap)];
      articleForm({keywords:query}, true);
    });
  } catch (error) {
    if (root.isConnected) errorBox(root, error);
  }
}

function renderShell(label, contents, options = {}) {
  app.innerHTML = '<div class="shell"><aside class="sidebar">' + brand +
    (workspaceName ? '<div class="workspace-label"><span>Робочий простір</span><strong>' + escapeText(workspaceName) + '</strong></div>' : '') +
    '<button id="menu" class="button subtle icon-button" aria-label="Меню" aria-controls="sections" aria-expanded="false">' + icon('menu') + '</button>' +
    '<nav id="sections" aria-label="Розділи бази знань"><span class="nav-label">Робочий простір</span>' + navButton('articles', 'Інструкції', 'book') + navButton('saved', 'Збережені', 'bookmark') + navButton('recent', 'Нещодавні', 'history') + navButton('routes', 'Навчальні маршрути', 'route') +
    navButton('diagnostics', 'Підібрати рішення', 'pulse') +
    (canEdit() ? '<span class="nav-label">Керування</span>' + navButton('overview', 'Огляд бази', 'chart') + navButton('archive', 'Архів', 'archive') + navButton('reports', 'Неточності', 'flag') : '') +
    (currentUser.role === 'admin' ? navButton('users', 'Користувачі', 'users') : '') +
    '</nav>' + (publicDemo ? '<small class="demo-note"><strong>Деморежим</strong>Зміни зберігаються в цьому браузері.</small>' : '') +
    '<div class="sidebar-account"><span class="avatar" aria-hidden="true">' + escapeText(currentUser.name[0]) + '</span>' +
    '<span class="account-text"><strong>' + escapeText(currentUser.name) + '</strong><small>' + roles[currentUser.role] + '</small></span>' +
    '<button class="button subtle icon-button" id="logout" type="button" aria-label="Вийти" title="Вийти">' + icon('logout') + '</button></div></aside>' +
    '<div class="workspace"><header class="topbar"><div class="breadcrumbs"><span>База знань</span><span aria-hidden="true">/</span><span>' + label + '</span></div>' +
    '<div class="top-actions"><button id="effects" class="button icon-button" aria-pressed="' +
    document.documentElement.classList.contains('solid') + '" title="Зменшити прозорість" aria-label="Зменшити прозорість">' + icon('layers') +
    '</button><button id="updates" class="button icon-button" aria-label="Оновлення збережених" title="Оновлення збережених">' +
    icon('bell') + '<span hidden></span></button>' +
    (options.create ? '<button class="button primary" id="create" aria-label="Створити інструкцію" type="button">' + icon('plus') + '<span>Створити інструкцію</span></button>' : '') +
    '</div></header><main class="content" id="content">' + contents + '</main></div></div>';
  app.querySelector('#effects').onclick = event => {
    const solid = document.documentElement.classList.toggle('solid');
    event.currentTarget.setAttribute('aria-pressed', String(solid));
    try { localStorage.setItem('techno.solid', String(solid)); } catch { /* In-memory preference only. */ }
    notify(solid ? 'Прозорість зменшено' : 'Стандартний вигляд відновлено');
  };
  app.querySelector('#updates').onclick = () => refreshUpdates(true);
  if (page !== 'detail') void refreshUpdates();
  const menu = app.querySelector('#menu');
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
    menu.innerHTML = icon(open ? 'close' : 'menu');
  });
  app.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => {
    if (menu.getAttribute('aria-expanded') === 'true') menu.click();
    if (currentPath() !== '/' || page !== button.dataset.page) openPage(button.dataset.page);
  }));
  app.querySelector('#logout').addEventListener('click', async () => {
    try {
      await request('/logout', 'POST');
      currentUser = null;
      history.replaceState({}, '', publicDemo ? '#/' : '/');
      renderLogin();
    } catch (error) {
      notify(error.message);
    }
  });
  app.querySelector('#create')?.addEventListener('click', () => articleForm());
}

function go(path, state = {}) {
  if (currentPath() !== path || history.state?.section !== state.section) {
    history.pushState(state, '', publicDemo ? '#' + path : path);
  }
  renderLocation();
}

function openPage(target, preserveFilters = false) {
  if (!preserveFilters) {
    sortOrder = '';
    search = '';
    category = '';
  }
  go('/', { section: target });
}

async function renderLocation() {
  const id = ++renderId;
  window.scrollTo(0, 0);
  clearTimeout(searchTimer);
  if (!currentUser) return;
  const match = /^\/instructions\/(\d+)$/.exec(currentPath());
  if (match) {
    await renderDetail(match[1], id);
    return;
  }
  const target = history.state?.section;
  if (target === 'diagnostics') renderDiagnostics();
  else if (target === 'routes') await renderLearningRoutes(id);
  else if (target === 'overview' && canEdit()) await renderOverview(id);
  else if (target === 'reports' && canEdit()) await renderReports(id);
  else if (target === 'users' && currentUser.role === 'admin') await renderUsers(id);
  else renderLibrary(target === 'archive' && canEdit(), target === 'saved', target === 'recent');
}

// Keep document content on the server. Only the last opened IDs and revisions live in this tab.
function recentItems() {
  try {
    const items = JSON.parse(sessionStorage.getItem('techno.recent.' + currentUser.id));
    return Array.isArray(items) ? items.filter(item => Number.isInteger(item?.id) && Number.isInteger(item.version)).slice(0, 20) : [];
  } catch {
    return [];
  }
}

function setRecent(items) {
  try {
    sessionStorage.setItem('techno.recent.' + currentUser.id, JSON.stringify(items));
  } catch {
    notify('Браузер не дозволяє зберегти історію переглядів.');
  }
}

function rememberArticle({id, version}) {
  setRecent([{id, version}, ...recentItems().filter(item => item.id !== id)].slice(0, 20));
}

function orderArticles(articles, recent, order) {
  if (recent) {
    const accessible = new Map(articles.map(article => [article.id, article]));
    articles = recent.flatMap(({id, version}) => {
      const article = accessible.get(id);
      return article ? [{...article, changed: article.version > version}] : [];
    });
  }
  if (order === 'title') articles.sort((a, b) => a.title.localeCompare(b.title, 'uk', {numeric:true}));
  if (order === 'updated') articles.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
  return articles;
}

function libraryControls(saved, recent) {
  return '<div class="display-options"><label class="sort">' + icon('sort') +
    '<select id="order" aria-label="Сортування">' +
    (saved || recent ? '<option value="default">' + (recent ? 'За переглядом' : 'За збереженням') + '</option>' : '') +
    '<option value="updated">За оновленням</option><option value="title">За назвою</option></select></label>' +
    '<div class="switch-view" role="group" aria-label="Вигляд інструкцій">' +
    ['grid','list'].map((view, i) => '<button type="button" data-view="' + view + '" aria-pressed="' + (layout === view) +
      '" title="' + (i ? 'Список' : 'Картки') + '" aria-label="' + (i ? 'Список' : 'Картки') + '">' + icon(view) + '</button>').join('') +
    '</div></div>';
}

document.addEventListener('keydown', event => {
  if (dialog.open || !currentUser || event.altKey || event.isComposing) return;
  const typing = event.target.matches('input, textarea, select, [contenteditable]');
  const shortcut = (event.ctrlKey || event.metaKey) && event.code === 'KeyK';
  if (shortcut || (!typing && !event.ctrlKey && !event.metaKey && event.key === '/')) {
    event.preventDefault();
    if (!app.querySelector('#search')) openPage('articles');
    const input = app.querySelector('#search');
    input?.focus();
    input?.select();
  }
});

function renderLibrary(archived, savedOnly, recent) {
  page = recent ? 'recent' : savedOnly ? 'saved' : archived ? 'archive' : 'articles';
  const isHome = page === 'articles';
  const label = recent ? 'Нещодавні' : savedOnly ? 'Збережені' : archived ? 'Архів' : 'Інструкції';
  const intro = recent ? '<h1>Нещодавні інструкції</h1><p>Останні 20 інструкцій, відкритих у цій вкладці.</p>' :
    savedOnly ? '<h1>Збережені інструкції</h1><p>Твоя добірка для щоденної роботи.</p>' :
    archived ? '<h1>Архів інструкцій</h1>' : '<h1>База знань</h1><p>Шукай за назвою, симптомом або моделлю обладнання.</p>';
  const filter = value => '<button type="button" class="filter" data-category="' + escapeText(value) +
    '" aria-pressed="' + (category === value) + '">' + escapeText(value || 'Усі') + '</button>';
  const filters = categories.length <= 4 ? ['', ...categories].map(filter).join('') :
    '<select id="category" aria-label="Категорія">' + ['', ...categories].map(value =>
      '<option value="' + escapeText(value) + '"' + (category === value ? ' selected' : '') + '>' +
      escapeText(value || 'Усі категорії') + '</option>').join('') + '</select>';
  renderShell(label,
    '<section class="hero' + (isHome ? '' : ' small-hero') + '">' + intro +
    '<label class="searchbox">' + icon('search') + '<span class="visually-hidden">Пошук інструкцій</span><input type="search" id="search" value="' +
    escapeText(search) + '" aria-keyshortcuts="Control+k Meta+k /" placeholder="Шукати інструкцію…" maxlength="150"><kbd>' +
    (/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K') + '</kbd></label></section>' +
    (isHome ? '<div id="shortcuts"><section id="quick-bookmarks" class="quick-bookmarks" hidden></section><section id="resume-checklists" class="resume-section" hidden></section></div>' : '') +
    '<div class="toolbar"><h2>Інструкції <span class="count" id="count" aria-live="polite"></span></h2>' +
    (recent && recentItems().length ? '<button class="button compact" id="clear-recent">Очистити історію</button>' : '') +
    '</div><div class="library-tools"><div class="filter-row" aria-label="Категорії">' + filters + '</div>' +
    libraryControls(savedOnly, recent) + '</div><div id="results" data-layout="' + layout +
    '" aria-busy="true"><p class="empty">Завантаження інструкцій…</p></div>', { create: isHome && canEdit() });

  const refresh = () => {
    clearTimeout(searchTimer);
    updateList(archived, savedOnly, recent);
  };
  const order = app.querySelector('#order');
  if ([...order.options].some(option => option.value === sortOrder)) order.value = sortOrder;
  order.addEventListener('change', () => {
    sortOrder = order.value;
    refresh();
  });
  app.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    layout = button.dataset.view;
    app.querySelector('#results').dataset.layout = layout;
    app.querySelectorAll('[data-view]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
  }));
  app.querySelector('#clear-recent')?.addEventListener('click', () => {
    setRecent([]);
    openPage('recent');
  });
  app.querySelector('#search').addEventListener('input', event => {
    search = event.target.value;
    listId++;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refresh, 150);
  });
  app.querySelector('#category')?.addEventListener('change', event => {
    category = event.target.value;
    refresh();
  });
  app.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => {
    category = button.dataset.category;
    app.querySelectorAll('[data-category]').forEach(filter => filter.setAttribute('aria-pressed', String(filter === button)));
    refresh();
  }));
  refresh();
  if (isHome) {
    void renderQuickBookmarks();
    void renderResumeChecklists();
  }
}

async function renderQuickBookmarks() {
  const section = app.querySelector('#quick-bookmarks');
  if (!section) return;
  const id = ++quickBookmarksId;
  try {
    const items = await request('/articles?saved=1');
    if (!section.isConnected || id !== quickBookmarksId) return;
    section.hidden = !items.length;
    if (!items.length) return;
    section.innerHTML = '<div class="quick-bookmarks-head"><h2>Швидкий доступ</h2>' +
      '<button class="button compact" id="all-bookmarks" type="button">Усі збережені</button></div>' +
      '<div class="quick-bookmarks-links">' + items.slice(0, 4).map(item =>
        '<a data-article href="' + articleHref(item.id) + '">' + icon('bookmark') +
        '<span>' + escapeText(item.title) + '</span></a>').join('') + '</div>';
    section.querySelector('#all-bookmarks').addEventListener('click', () => openPage('saved'));
  } catch {
    // A secondary panel does not block normal search.
  }
}

async function renderResumeChecklists() {
  const section = app.querySelector('#resume-checklists');
  try {
    const items = await request('/checklists/in-progress');
    if (!section.isConnected || !items.length) return;
    section.innerHTML = '<h2>Продовжити роботу</h2><p class="muted">Твої незавершені чеклісти</p><div class="resume-grid">' +
      items.map(item => '<a class="resume-card" data-article href="' + articleHref(item.id) + '">' +
        '<span class="resume-category">' + escapeText(item.category) + '</span><strong>' + escapeText(item.title) + '</strong>' +
        '<progress value="' + item.completed + '" max="' + item.total + '" aria-label="Прогрес"></progress>' +
        '<span class="resume-count">' + item.completed + ' із ' + item.total + ' кроків</span></a>').join('') + '</div>';
    section.hidden = false;
  } catch {
    // The instruction list remains usable if the optional resume panel is unavailable.
  }
}

async function updateList(archived, savedOnly, recent) {
  const shortcuts = app.querySelector('#shortcuts');
  if (shortcuts) shortcuts.hidden = Boolean(search.trim() || category);
  const results = app.querySelector('#results');
  const count = app.querySelector('#count');
  const query = new URLSearchParams({ q: search, category, archived: archived ? '1' : '0' });
  if (savedOnly) query.set('saved', '1');
  const id = ++listId;
  results.setAttribute('aria-busy', 'true');
  try {
    const records = await request('/articles?' + query);
    if (!results.isConnected || id !== listId) return;
    const articles = orderArticles(records, recent ? recentItems() : null, app.querySelector('#order').value);
    const missingQuery = query.get('q').trim();
    const canReportGap = page === 'articles' && !query.get('category') && missingQuery.length >= 3;
    count.textContent = String(articles.length);
    results.innerHTML = articles.length ? '<div class="cards">' + articles.map(renderCard).join('') + '</div>' :
      '<p class="empty">' + (search.trim() || category ? 'Нічого не знайдено. Зміни запит або категорію.' :
        recent ? 'Тут з’являться інструкції, які ти відкриєш у цій вкладці.' :
        savedOnly ? 'Ще немає закладок. Натисни значок закладки біля потрібної інструкції.' :
        archived ? 'В архіві поки немає інструкцій.' : 'Інструкцій поки немає.') + '</p>' +
      (canReportGap ? '<div class="missing-query"><button type="button" class="button" id="report-gap">' +
        icon('flag') + 'Попросити додати інструкцію</button></div>' : '');
    results.querySelector('#report-gap')?.addEventListener('click', () => {
      modalForm('Попросити додати інструкцію',
        '<p>Редактор побачить текст запиту. Прибери з нього паролі, адреси та персональні дані.</p>' +
        '<label class="field">Пошуковий запит<input name="query" required minlength="3" maxlength="150" value="' +
        escapeText(missingQuery) + '"></label>',
        'Передати запит', async data => {
          await request('/search-gaps', 'POST', data);
          if (results.isConnected && id === listId && results.querySelector('#report-gap')) {
            results.querySelector('.missing-query').innerHTML = '<p role="status">Запит передано редакторам.</p>';
          }
          closeDialog();
          notify('Запит передано редакторам');
        });
    });
    bindBookmarks(results, () => savedOnly ? updateList(false, true) : renderQuickBookmarks());
  } catch (error) {
    if (results.isConnected && id === listId) results.innerHTML = '<p class="error" role="alert">' + escapeText(error.message) + '</p>';
  } finally {
    if (results.isConnected && id === listId) results.setAttribute('aria-busy', 'false');
  }
}

function bookmarkButton(article, compact = false) {
  return '<button type="button" class="button bookmark-button' + (compact ? ' icon-button bookmark-card-button' : '') +
    '" data-bookmark="' + article.id + '" aria-label="Закладка: ' + escapeText(article.title) +
    '" aria-pressed="' + Boolean(article.saved) + '" title="' + (article.saved ? 'Прибрати зі збережених' : 'Зберегти інструкцію') + '">' +
    icon('bookmark') + (compact ? '' : '<span>' + (article.saved ? 'Збережено' : 'Зберегти') + '</span>') + '</button>';
}

function bindBookmarks(root, onChange = () => {}) {
  root.querySelectorAll('[data-bookmark]').forEach(button => button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const {saved} = await request('/articles/' + button.dataset.bookmark + '/bookmark', 'PATCH',
        {saved: button.getAttribute('aria-pressed') !== 'true'});
      if (!button.isConnected) return;
      button.setAttribute('aria-pressed', String(saved));
      button.title = saved ? 'Прибрати зі збережених' : 'Зберегти інструкцію';
      const label = button.querySelector('span');
      if (label) label.textContent = saved ? 'Збережено' : 'Зберегти';
      notify(saved ? 'Додано до збережених' : 'Прибрано зі збережених');
      void refreshUpdates();
      void onChange();
    } catch (error) {
      if (button.isConnected) notify(error.message);
    } finally {
      button.disabled = false;
    }
  }));
}

function renderCard(article) {
  const [symbol, tone] = Object.hasOwn(categoryStyles, article.category) ? categoryStyles[article.category] : ['file', ''];
  return '<div class="article-card-group' + (!article.archived ? ' with-bookmark' : '') + '">' +
    '<a class="article-card" data-article href="' + articleHref(article.id) + '">' +
    '<div class="card-top"><span class="tile-icon ' + tone + '">' + icon(symbol) + '</span><span class="chip">' + escapeText(article.category) + '</span></div>' +
    '<div class="card-text"><h3>' + escapeText(article.title) +
    (reviewState(article) === 'valid' ? '<span class="verified" title="Перевірено до ' + escapeText(formatDate(article.valid_until)) +
      '">' + icon('check') + '<span class="visually-hidden"> Перевірено</span></span>' : '') + '</h3><p>' +
    escapeText(article.excerpt.split(/\s+(?:1\. |\- \[ \] )/)[0]) + '</p></div>' +
    '<div class="card-bottom">' + icon('history') + formatDate(article.updated_at) +
    ((article.changed || (article.saved && article.seen_version < article.version)) ? '<strong>Нова версія</strong>' : '') + '</div></a>' +
    (!article.archived ? bookmarkButton(article, true) : '') + '</div>';
}

function deviceOptions(selected, includeGeneral = false) {
  return (includeGeneral ? '<option value="">Загальна інструкція</option>' : '') +
    Object.entries(devices).map(([key, label]) =>
      '<option value="' + key + '"' + (key === selected ? ' selected' : '') + '>' + escapeText(label) + '</option>').join('');
}

async function renderLearningRoutes(id) {
  page = 'routes';
  renderShell('Маршрути', '<header class="section-head route-intro">' +
    '<h1 class="section-title">Навчальні маршрути</h1><p class="muted">Проходь інструкції у потрібному порядку та продовжуй зі свого наступного кроку.</p>' +
    (canEdit() ? '<button type="button" id="create-route" class="button primary">' + icon('plus') + 'Створити маршрут</button>' : '') +
    '</header><div class="route-stack" id="learning-routes"><p class="empty">Завантаження маршрутів…</p></div>');
  const list = app.querySelector('#learning-routes');
  app.querySelector('#create-route')?.addEventListener('click', () => openRouteEditor());
  try {
    const routes = await request('/learning-routes');
    if (id !== renderId) return;
    list.innerHTML = routes.length ? routes.map(renderLearningRoute).join('') :
      '<p class="empty">Маршрутів ще немає.' + (canEdit() ? ' Створи перший із наявних інструкцій.' : '') + '</p>';
    for (const route of routes) {
      const card = list.querySelector('[data-route="' + route.id + '"]');
      fillRouteProgress(card, route);
      card.querySelector('[data-edit-route]')?.addEventListener('click', () => openRouteEditor(route));
      card.addEventListener('change', async event => {
        const control = event.target.closest('[data-route-step]');
        if (!control) return;
        const step = route.steps.find(item => item.id === Number(control.dataset.routeStep));
        control.disabled = true;
        try {
          const {done} = await request('/learning-routes/' + route.id + '/progress', 'PATCH',
            {articleId:step.id, version:step.version, done:control.checked});
          step.done = done;
          fillRouteProgress(card, route);
        } catch (error) {
          control.checked = step.done;
          if (card.isConnected) notify(error.message);
        } finally {
          control.disabled = false;
        }
      });
    }
  } catch (error) {
    if (id === renderId) list.innerHTML = '<p class="error" role="alert">' + escapeText(error.message) + '</p>';
  }
}

function renderLearningRoute(route) {
  return '<section class="panel learning-route" data-route="' + route.id + '">' +
    '<header class="learning-route-head"><div><h2>' + escapeText(route.title) + '</h2>' +
    (route.summary ? '<p class="muted">' + escapeText(route.summary) + '</p>' : '') + '</div>' +
    (canEdit() ? '<button type="button" class="button compact" data-edit-route>' + icon('edit') + 'Редагувати</button>' : '') + '</header>' +
    '<div class="learning-route-progress"><p data-route-count aria-live="polite"></p><progress value="0" max="' + route.steps.length +
    '" aria-label="Прогрес маршруту"></progress></div>' +
    '<ol class="learning-route-steps">' + route.steps.map((step, index) =>
      '<li><span class="route-number" aria-hidden="true">' + (index + 1) + '</span>' +
      (step.available ? '<a data-article href="' + articleHref(step.id) + '">' + escapeText(step.title) + '</a>' :
        '<span class="muted">Інструкція недоступна</span>') +
      '<span class="route-next" data-route-next="' + step.id + '" hidden>Наступний крок</span>' +
      (step.available ? '<label class="route-done"><input type="checkbox" data-route-step="' + step.id +
        '" aria-label="Виконано: ' + escapeText(step.title) + '"' + (step.done ? ' checked' : '') + '><span>Готово</span></label>' : '') +
      '</li>').join('') + '</ol></section>';
}

function fillRouteProgress(card, route) {
  const done = route.steps.filter(step => step.done).length;
  const next = route.steps.find(step => step.available && !step.done);
  card.querySelector('progress').value = done;
  card.querySelector('[data-route-count]').textContent = done === route.steps.length ? 'Маршрут пройдено' :
    'Виконано ' + done + ' із ' + route.steps.length;
  card.querySelectorAll('[data-route-next]').forEach(badge => {
    badge.hidden = Number(badge.dataset.routeNext) !== next?.id;
  });
}

async function openRouteEditor(route) {
  const id = renderId;
  try {
    const available = await request('/articles');
    if (id !== renderId) return;
    if (!available.length) {
      notify('Спочатку створи хоча б одну інструкцію.');
      return;
    }
    let order = route ? route.steps.map(step => step.id) : [];
    const articles = new Map(available.map(item => [item.id, item.title]));
    modalForm(route ? 'Редагувати маршрут' : 'Створити маршрут',
      '<label class="field">Назва маршруту<input name="title" required maxlength="120" value="' + escapeText(route?.title) + '"></label>' +
      '<label class="field">Опис<textarea name="summary" rows="3" maxlength="500">' + escapeText(route?.summary) + '</textarea></label>' +
      '<label class="field">Додати інструкцію<select id="route-article-choice"></select></label>' +
      '<button type="button" class="button" id="route-add-step">Додати крок</button>' +
      '<ol class="route-order" id="route-order"></ol>', 'Зберегти маршрут', async data => {
        await request(route ? '/learning-routes/' + route.id : '/learning-routes', route ? 'PATCH' : 'POST',
          {...data, steps:order, ...(route ? {revision:route.revision} : {})});
        closeDialog();
        notify('Маршрут збережено');
        await renderLocation();
      });
    const choice = dialog.querySelector('#route-article-choice');
    const list = dialog.querySelector('#route-order');
    const add = dialog.querySelector('#route-add-step');
    function draw() {
      const remaining = available.filter(item => !order.includes(item.id));
      choice.innerHTML = remaining.length ? remaining.map(item =>
        '<option value="' + item.id + '">' + escapeText(item.title) + '</option>').join('') :
        '<option value="">Немає інших інструкцій</option>';
      add.disabled = !remaining.length || order.length >= 20;
      list.innerHTML = order.map((articleId, index) => '<li><span>' + escapeText(articles.get(articleId) || 'Недоступна інструкція') +
        '</span><div class="row"><button type="button" class="button compact icon-button" aria-label="Підняти крок ' + (index + 1) +
        '" data-order="up" data-index="' + index + '"' + (index === 0 ? ' disabled' : '') + '>' + icon('routeUp') + '</button>' +
        '<button type="button" class="button compact icon-button" aria-label="Опустити крок ' + (index + 1) +
        '" data-order="down" data-index="' + index + '"' + (index === order.length - 1 ? ' disabled' : '') + '>' + icon('routeDown') + '</button>' +
        '<button type="button" class="button compact" aria-label="Прибрати крок ' + (index + 1) + '" data-order="remove" data-index="' + index +
        '">Прибрати</button></div></li>').join('');
    }
    add.addEventListener('click', () => {
      const selected = Number(choice.value);
      if (articles.has(selected) && !order.includes(selected) && order.length < 20) {
        order.push(selected);
        draw();
      }
    });
    list.addEventListener('click', event => {
      const button = event.target.closest('[data-order]');
      if (!button) return;
      const index = Number(button.dataset.index);
      if (button.dataset.order === 'remove') order.splice(index, 1);
      else {
        const other = index + (button.dataset.order === 'up' ? -1 : 1);
        [order[index], order[other]] = [order[other], order[index]];
      }
      draw();
    });
    draw();
  } catch (error) {
    if (id === renderId) notify(error.message);
  }
}

function renderDiagnostics() {
  page = 'diagnostics';
  renderShell('Підібрати рішення',
    '<header class="section-head"><h1 class="section-title">Що сталося з обладнанням?</h1>' +
    '<p class="muted">Вкажи пристрій і симптом. Знайдені інструкції можна перевірити перед виконанням кроків.</p></header>' +
    '<div class="diagnostic-layout"><form class="panel fields" id="diagnostic-form">' +
    '<label class="field">Тип обладнання<select name="device">' + deviceOptions(diagnosticDraft.device) + '</select></label>' +
    '<label class="field">Модель (якщо відома)<input name="model" maxlength="160" value="' + escapeText(diagnosticDraft.model) + '" placeholder="Модель із наліпки на корпусі"></label>' +
    '<label class="field">Що не працює?<textarea name="symptom" rows="4" required maxlength="1000" placeholder="Наприклад, принтер не друкує після встановлення драйвера">' +
    escapeText(diagnosticDraft.symptom) + '</textarea></label>' +
    '<p class="error" role="alert" hidden></p><button class="button primary" type="submit">Знайти відповідні інструкції</button>' +
    '</form><section id="diagnostic-results" class="diagnostic-results" aria-live="polite"></section></div>');
  const form = app.querySelector('#diagnostic-form');
  const results = app.querySelector('#diagnostic-results');
  const updateDraft = () => {
    diagnosticDraft = Object.fromEntries(new FormData(form));
    diagnosticMatches = null;
    results.innerHTML = '<p class="empty">Натисни «Знайти відповідні інструкції», щоб перевірити новий опис.</p>';
  };
  form.addEventListener('input', updateDraft);
  form.addEventListener('change', updateDraft);
  bindForm(form, async data => {
    diagnosticDraft = data;
    const submitted = JSON.stringify(data);
    const response = await request('/diagnose', 'POST', data);
    if (!form.isConnected || JSON.stringify(diagnosticDraft) !== submitted) return;
    diagnosticMatches = response.matches;
    showDiagnosticResults(results);
  });
  showDiagnosticResults(results);
  if (diagnosticMatches !== null) form.requestSubmit();
}

function showDiagnosticResults(element) {
  if (diagnosticMatches === null) {
    element.innerHTML = '<div class="panel diagnostic-intro"><h2>Знайди інструкцію для свого випадку</h2>' +
      '<p>Модель допомагає відсіяти матеріали для іншого обладнання. В описі вкажи дію або текст повідомлення, наприклад «не друкує» чи «відмовлено в доступі».</p></div>';
    return;
  }
  element.innerHTML = '<h2>' + (diagnosticMatches.length ? 'Матеріали для перевірки' : 'Відповідної інструкції поки немає') + '</h2>' +
    (diagnosticMatches.length ? '<div class="diagnostic-list">' + diagnosticMatches.map(article =>
      '<article class="panel diagnostic-match"><div class="row"><span class="chip">' + escapeText(article.category) + '</span>' +
      '<span class="chip">Версія ' + article.version + '</span></div><h3><a data-article data-diagnosis href="' + articleHref(article.id) + '">' +
      escapeText(article.title) + '</a></h3><p>' + escapeText(article.excerpt) + '</p><ul class="match-reasons">' +
      article.reasons.map(reason => '<li>' + escapeText(reason) + '</li>').join('') +
      '</ul><small class="muted">Оновлено ' + formatDate(article.updated_at) + '</small></article>').join('') + '</div>' :
      '<p class="muted">Уточни модель або опиши симптом іншими словами. Для підтримки можна підготувати звернення з усіма спостереженнями.</p>') +
    '<section class="panel handoff"><h3>Потрібна допомога підтримки?</h3><p>Додай серійний номер і виконані перевірки, щоб підготувати текст звернення.</p>' +
    '<button class="button" id="prepare-support" type="button">Підготувати звернення</button></section>';
  element.querySelector('#prepare-support').addEventListener('click', supportForm);
}

function supportForm() {
  const context = {...diagnosticDraft};
  modalForm('Звернення до техпідтримки',
    '<label class="field">Серійний номер<input name="serial" maxlength="160" required placeholder="S/N на корпусі пристрою"></label>' +
    '<label class="check-field"><input name="noSerial" type="checkbox"> На пристрої немає серійного номера</label>' +
    '<label class="field" id="serial-explanation" hidden>Пояснення (за бажанням)<input name="reason" maxlength="500" disabled></label>' +
    '<label class="field">Що вже перевірено?<textarea name="checked" maxlength="2000" rows="3" placeholder="Наприклад, живлення підключене, пробний друк не виконується"></textarea></label>',
    'Сформувати текст', async data => {
      if (!data.noSerial && !data.serial?.trim()) throw new Error('Вкажи серійний номер або познач його відсутність.');
      const identity = data.noSerial ? 'На пристрої немає серійного номера' : data.serial.trim();
      const text = [
        'Звернення до техпідтримки',
        'Обладнання — ' + devices[context.device],
        'Модель — ' + (context.model.trim() || 'Не вказана'),
        'Серійний номер — ' + identity,
        ...(data.noSerial && data.reason?.trim() ? ['Пояснення — ' + data.reason.trim()] : []),
        '', 'Опис проблеми', context.symptom.trim(),
        '', 'Виконані перевірки', data.checked.trim() || 'Не вказані',
      ].join('\n');
      openDialog('Текст звернення готовий',
        '<p class="muted">Скопіюй текст у свою систему заявок або завантаж його файлом.</p>' +
        '<label class="field">Текст звернення<textarea id="support-text" readonly rows="12"></textarea></label>' +
        '<div class="row dialog-actions"><button class="button" id="download-support" type="button">Завантажити .txt</button>' +
        '<button class="button primary" id="copy-support" type="button">Скопіювати текст</button></div>');
      dialog.querySelector('#support-text').value = text;
      dialog.querySelector('#download-support').addEventListener('click', () => {
        const url = URL.createObjectURL(new Blob([text], {type: 'text/plain;charset=utf-8'}));
        const link = document.createElement('a');
        link.href = url; link.download = 'techno-service-request.txt'; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      dialog.querySelector('#copy-support').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); notify('Текст звернення скопійовано'); }
        catch {
          dialog.querySelector('#support-text').select();
          notify('Натисни Ctrl+C, щоб скопіювати виділений текст.');
        }
      });
    });
  const form = dialog.querySelector('form');
  form.elements.noSerial.addEventListener('change', event => {
    const missing = event.target.checked;
    form.elements.serial.required = !missing;
    form.elements.serial.disabled = missing;
    form.elements.reason.disabled = !missing;
    form.querySelector('#serial-explanation').hidden = !missing;
  });
}

function checklistCount(done, total) {
  return done === total ? 'Усі кроки виконано' : 'Виконано ' + done + ' із ' + total;
}

function renderInstructionBody(article) {
  const steps = article.checklist || [];
  if (!steps.length) return '<div class="panel article-body">' + escapeText(article.body) + '</div>';
  const byLine = new Map(steps.map(step => [step.line, step]));
  const done = steps.filter(step => step.done).length;
  return '<section class="panel article-body with-checklist" id="article-checklist">' +
    '<header class="checklist-status"><div><h2>Чекліст виконання</h2><p id="checklist-count" aria-live="polite">' + checklistCount(done, steps.length) + '</p></div>' +
    '<progress id="checklist-progress" value="' + done + '" max="' + steps.length + '" aria-label="Прогрес чекліста"></progress></header>' +
    article.body.split('\n').map((line, index) => {
      const step = byLine.get(index);
      if (!step) return '<div class="instruction-line">' + escapeText(line) + '</div>';
      return '<label class="checklist-step"><input type="checkbox" data-step="' + step.line + '"' +
        (step.done ? ' checked' : '') + (article.archived ? ' disabled' : '') + '><span>' + escapeText(step.text) + '</span></label>';
    }).join('') + '<p id="checklist-error" class="error" role="alert" hidden></p></section>';
}

function bindChecklist(content, article) {
  const section = content.querySelector('#article-checklist');
  if (!section || article.archived) return;
  const inputs = [...section.querySelectorAll('[data-step]')];
  const errorBox = section.querySelector('#checklist-error');
  let saved = new Map(article.checklist.map(step => [step.line, step.done]));
  const pending = new Map();
  let saving = false;
  section.addEventListener('change', event => {
    const input = event.target.closest('[data-step]');
    if (!input) return;
    pending.set(Number(input.dataset.step), input.checked);
    if (!saving) void savePending();
  });

  async function savePending() {
    saving = true;
    section.setAttribute('aria-busy', 'true');
    errorBox.hidden = true;
    try {
      while (section.isConnected && pending.size) {
        const [line, done] = pending.entries().next().value;
        pending.delete(line);
        const {checklist} = await request('/articles/' + article.id + '/checklist', 'PATCH',
          {version:article.version, line, done});
        saved = new Map(checklist.map(step => [step.line, step.done]));
        for (const control of inputs) {
          const key = Number(control.dataset.step);
          control.checked = pending.has(key) ? pending.get(key) : saved.get(key);
        }
        const completed = checklist.filter(step => step.done).length;
        section.querySelector('#checklist-progress').value = completed;
        section.querySelector('#checklist-count').textContent = checklistCount(completed, checklist.length);
      }
    } catch (error) {
      pending.clear();
      if (section.isConnected) {
        for (const control of inputs) control.checked = saved.get(Number(control.dataset.step));
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    } finally {
      saving = false;
      section.setAttribute('aria-busy', 'false');
    }
  }
}

async function renderDetail(articleId, id) {
  page = 'detail';
  renderShell('Інструкція', '<p class="empty">Завантаження інструкції…</p>');
  try {
    const article = await request('/articles/' + articleId);
    if (id !== renderId) return;
    const content = app.querySelector('#content');
    const seenVersion = history.state?.fromVersion || article.seen_version;
    const hasUpdate = Number.isInteger(seenVersion) && seenVersion < article.version;
    if (!article.archived) rememberArticle(article);
    content.innerHTML = '<article class="detail"><div class="row detail-tools"><button id="back" type="button" class="button">До списку інструкцій</button>' +
      '<button class="button" id="copy-link" type="button">' + icon('link') + 'Копіювати посилання</button>' +
      '<button class="button" id="print" type="button">' + icon('print') + 'Друк</button></div><header class="section-head">' +
      '<div class="row"><span class="chip">' + escapeText(article.category) + '</span><span class="chip">Версія ' + article.version + '</span>' +
      (article.archived ? '<span class="chip">В архіві</span>' : '') +
      (!article.archived ? bookmarkButton(article) : '') + '</div><h1>' + escapeText(article.title) + '</h1>' +
      '<p class="muted">Оновлено ' + formatDate(article.updated_at) + ' · ' + escapeText(article.author) + '</p></header>' +
      ((article.device || article.model || article.symptoms) ? '<dl class="panel applicability"><div><dt>Обладнання</dt><dd>' +
      escapeText(devices[article.device] || 'Загальна інструкція') + '</dd></div><div><dt>Моделі</dt><dd>' +
      escapeText(article.model || 'Загальні дії для цього типу') + '</dd></div>' +
      (article.symptoms ? '<div><dt>Симптоми</dt><dd>' + escapeText(article.symptoms) + '</dd></div>' : '') + '</dl>' : '') +
      (article.archived ? '' : '<div class="review-line">' + reviewLabel(article) +
        (article.reviewer ? '<span>' + escapeText(article.reviewer) + '</span>' : '') +
        (canEdit() ? '<button id="review" class="inline-action">Підтвердити актуальність</button>' : '') + '</div>') +
      (hasUpdate ? '<div class="version-update row"><span>Доступна версія ' + article.version +
        '</span><button type="button" class="inline-action" id="show-changes">' + icon('history') + 'Що змінилося</button></div>' : '') +
      renderInstructionBody(article) + (article.archived ? '' : feedbackPanel(article)) + '<div class="row detail-actions">' +
      '<button class="button" data-action="history">' + icon('history') + 'Історія версій</button>' +
      (!article.archived ? '<button class="button" data-action="report">' + icon('flag') + 'Повідомити про неточність</button>' : '') +
      (canEdit() && !article.archived ? '<button class="button" data-action="edit">' + icon('edit') + 'Редагувати</button>' : '') +
      (canEdit() ? '<button class="button" data-action="archive">' + icon('archive') + (article.archived ? 'Повернути з архіву' : 'Архівувати') + '</button>' : '') +
      '</div></article>';
    content.querySelector('#print').addEventListener('click', () => window.print());
    content.querySelector('#copy-link').addEventListener('click', async () => {
      const url = new URL(articleHref(article.id), location.href).href;
      try {
        await navigator.clipboard.writeText(url);
        notify('Посилання скопійовано');
      } catch {
        if (!content.isConnected) return;
        openDialog('Скопіюй посилання', '<label class="field">Адреса інструкції<input readonly value="' + escapeText(url) + '"></label>');
        dialog.querySelector('input').select();
      }
    });
    bindFeedback(content, article);
    bindChecklist(content, article);
    bindBookmarks(content);
    const fromDiagnosis = history.state?.fromDiagnosis;
    const fromSaved = history.state?.fromSaved;
    const fromRoute = history.state?.fromRoute;
    const backTarget = history.state?.fromOverview && canEdit() ? 'overview' : history.state?.fromRecent ? 'recent' : fromRoute ? 'routes' : fromDiagnosis ? 'diagnostics' : fromSaved ? 'saved' : (article.archived ? 'archive' : 'articles');
    const back = content.querySelector('#back');
    if (backTarget === 'overview') back.textContent = 'До огляду бази';
    else if (history.state?.fromRecent) back.textContent = 'До нещодавніх';
    else if (fromRoute) back.textContent = 'До маршрутів';
    else if (fromDiagnosis) back.textContent = 'Повернутися до підбору';
    else if (fromSaved) back.textContent = 'До збережених';
    back.addEventListener('click', () => openPage(backTarget, true));
    content.querySelector('[data-action=edit]')?.addEventListener('click', () => articleForm(article));
    content.querySelector('[data-action=report]')?.addEventListener('click', () => reportForm(article));
    content.querySelector('[data-action=history]').addEventListener('click', () => showVersions(article));
    content.querySelector('#show-changes')?.addEventListener('click', () => showVersions(article, seenVersion));
    content.querySelector('[data-action=archive]')?.addEventListener('click', () => archiveForm(article));
    if (!article.archived && article.saved && article.seen_version < article.version) {
      try {
        await request('/articles/' + article.id + '/seen', 'PATCH', {version:article.version});
      } catch (error) {
        if (content.isConnected) notify(error.message);
      }
    }
    if (content.isConnected) void refreshUpdates();
  } catch (error) {
    if (id !== renderId) return;
    app.querySelector('#content').innerHTML = '<p class="error" role="alert">' + escapeText(error.message) + '</p><button class="button" id="back">До списку інструкцій</button>';
    app.querySelector('#back').addEventListener('click', () => openPage('articles'));
  }
}

function openDialog(title, body) {
  dialog.innerHTML = '<header class="dialog-head"><h2 id="dialog-title">' + escapeText(title) + '</h2><button type="button" class="button subtle icon-button" aria-label="Закрити" data-close>' + icon('close') + '</button></header>' + body;
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', closeDialog));
  if (!dialog.open) dialog.showModal();
}

function closeDialog() {
  if (dialog.open) dialog.close();
}

function modalForm(title, body, submit, handler) {
  openDialog(title, '<form><div class="fields">' + body + '</div><p class="error" role="alert" hidden></p>' +
    '<div class="row dialog-actions"><button type="button" class="button" data-close>Скасувати</button><button type="submit" class="button primary">' + submit + '</button></div></form>');
  bindForm(dialog.querySelector('form'), handler);
}

const articleTemplates = [
  {label:'Діагностика несправності', body:'Симптоми\nОпиши, що бачить працівник і за яких умов виникає збій.\n\nПеревірка\n- [ ] Визнач, яких пристроїв або користувачів стосується збій.\n- [ ] Запиши повідомлення про помилку та умови відтворення.\n- [ ] Перевір результат після виправлення.\n\nКоли передати в підтримку\nОпиши умови передачі та дані для заявки.'},
  {label:'Навчання нового працівника', body:'Результат навчання\nОпиши, що працівник має вміти після проходження.\n\nПеред початком\nПереліч необхідні доступи й матеріали.\n\nПрактика\n- [ ] Ознайомся з робочим процесом.\n- [ ] Виконай типове завдання.\n- [ ] Звір результат за прикладом.'},
  {label:'Робоча процедура', body:'Мета\nОпиши, коли застосовується процедура.\n\nПеред початком\nПереліч потрібні матеріали та доступи.\n\nПорядок дій\n- [ ] Підготуй робоче місце.\n- [ ] Виконай основну операцію.\n- [ ] Перевір і зафіксуй результат.'},
];

function articleForm(article = {}, fromSearchGap = false) {
  const updating = Boolean(article.id);
  modalForm(updating ? 'Редагувати інструкцію' : 'Створити інструкцію',
    '<label class="field">Назва<input name="title" value="' + escapeText(article.title) + '" required maxlength="140"></label>' +
    '<label class="field">Категорія<select name="category">' + [...new Set([...categories, ...(article.category ? [article.category] : [])])].map(value =>
      '<option' + (article.category === value ? ' selected' : '') + '>' + escapeText(value) + '</option>').join('') + '</select></label>' +
    '<label class="field">Ключові слова<input name="keywords" value="' + escapeText(article.keywords) + '" placeholder="Через кому" maxlength="240"></label>' +
    '<div class="template-tools"><label class="field">Шаблон<select id="article-template"><option value="">Вибери шаблон</option>' +
    articleTemplates.map(({label}, i) => '<option value="' + i + '">' + label + '</option>').join('') +
    '</select></label><button type="button" class="button" id="insert-template" disabled>Додати до тексту</button></div>' +
    '<label class="field">Текст інструкції<textarea name="body" rows="8" required maxlength="15000">' + escapeText(article.body) + '</textarea></label>' +
    '<div class="checklist-author"><button type="button" class="button compact" id="insert-checklist">' + icon('plus') +
    'Додати шаблон чекліста</button><small class="muted">Почни рядок із <code>- [ ]</code>, щоб він став кроком.</small></div>' +
    '<fieldset class="context-fields"><legend>Для підбору за проблемою</legend><div class="fields">' +
    '<label class="field">Тип обладнання<select name="device">' + deviceOptions(article.device, true) + '</select></label>' +
    '<label class="field">Моделі (через кому, за потреби)<input name="model" maxlength="160" value="' + escapeText(article.model) + '" placeholder="Порожнє поле — загальні дії для цього типу"></label>' +
    '<label class="field">Симптоми й тексти помилок<textarea name="symptoms" maxlength="500" rows="3" placeholder="Наприклад, немає паперу, помилка друку">' +
    escapeText(article.symptoms) + '</textarea></label></div></fieldset>',
    'Зберегти', async data => {
      if (updating) data.version = article.version;
      const saved = await request(updating ? '/articles/' + article.id : '/articles', updating ? 'PATCH' : 'POST', data);
      closeDialog();
      notify('Інструкцію збережено');
      if (updating || fromSearchGap) go('/instructions/' + saved.id, {fromOverview:fromSearchGap});
      else {
        search = '';
        category = '';
        await renderLocation();
      }
    });
  const templates = dialog.querySelector('#article-template');
  const insertTemplate = dialog.querySelector('#insert-template');
  templates.onchange = () => { insertTemplate.disabled = !templates.value; };
  insertTemplate.onclick = () => appendBody(articleTemplates[Number(templates.value)].body);
  dialog.querySelector('#insert-checklist').onclick = () => {
    appendBody('- [ ] Виконай перший крок\n- [ ] Перевір результат\n- [ ] Зафіксуй завершення');
  };

  function appendBody(value) {
    const body = dialog.querySelector('[name=body]');
    const start = body.value.length;
    const addition = (start ? '\n\n' : '') + value;
    if (start + addition.length > body.maxLength) {
      errorBox(dialog.querySelector('.error'), new Error('Скороти текст інструкції, щоб додати шаблон.'));
      return;
    }
    dialog.querySelector('.error').hidden = true;
    body.setRangeText(addition, start, start, 'start');
    body.focus();
  }
  dialog.querySelector('[name=title]').focus();
}

function reportForm(article) {
  modalForm('Повідомити про неточність',
    '<label class="field">Опис неточності<textarea name="message" required maxlength="2000" placeholder="Який крок або фрагмент тексту потрібно уточнити?"></textarea></label>',
    'Надіслати', async data => {
      await request('/articles/' + article.id + '/reports', 'POST', data);
      closeDialog();
      notify('Повідомлення надіслано');
    });
}

function archiveForm(article) {
  const restoring = Boolean(article.archived);
  modalForm(restoring ? 'Повернути з архіву' : 'Архівувати інструкцію',
    '<p>' + (restoring ? 'Інструкція знову з’явиться в загальному списку.' : 'Інструкція зникне із загального списку й залишиться в архіві.') + '</p>',
    restoring ? 'Повернути' : 'Архівувати', async () => {
      await request('/articles/' + article.id + '/archive', 'PATCH', { archived: !restoring });
      closeDialog();
      notify(restoring ? 'Інструкцію повернуто з архіву' : 'Інструкцію архівовано');
      openPage(restoring ? 'articles' : 'archive');
    });
}

function changedLines(before, after) {
  const oldLines = before.replaceAll('\r\n', '\n').split('\n');
  const newLines = after.replaceAll('\r\n', '\n').split('\n');
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
  let oldEnd = oldLines.length, newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const removed = oldLines.slice(start, oldEnd);
  const added = newLines.slice(start, newEnd);
  const changed = [];
  // Keep large comparisons responsive by showing the full changed block after trimming identical edges.
  if ((removed.length + 1) * (added.length + 1) > 250000 || !removed.length || !added.length) {
    return [...removed.map(line => ['removed', line]), ...added.map(line => ['added', line])];
  }
  const common = Array.from({length:removed.length + 1}, () => new Uint16Array(added.length + 1));
  for (let i = removed.length - 1; i >= 0; i--) {
    for (let j = added.length - 1; j >= 0; j--) {
      common[i][j] = removed[i] === added[j] ? 1 + common[i + 1][j + 1] : Math.max(common[i + 1][j], common[i][j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < removed.length || j < added.length) {
    if (i < removed.length && j < added.length && removed[i] === added[j]) {
      i++;
      j++;
    } else if (j === added.length || (i < removed.length && common[i + 1][j] >= common[i][j + 1])) {
      changed.push(['removed', removed[i++]]);
    } else {
      changed.push(['added', added[j++]]);
    }
  }
  return changed;
}

async function showVersions(article, fromVersion) {
  openDialog('Історія версій', '<p class="muted" id="version-list">Завантаження…</p>');
  const loading = dialog.querySelector('#version-list');
  try {
    const versions = await request('/articles/' + article.id + '/versions');
    if (!loading.isConnected || !dialog.open) return;
    const [current, ...previous] = versions;
    if (!current) { loading.textContent = 'Історії версій поки немає.'; return; }
    loading.outerHTML = '<section class="version-comparison" aria-labelledby="comparison-title">' +
      '<h3 id="comparison-title">Порівняння з версією ' + current.version + '</h3>' +
      (previous.length ? '<label class="field">Попередня версія<select id="compare-version">' +
        previous.map(v => '<option value="' + v.version + '">' + v.version + ' · ' + formatDate(v.created_at) +
          ' · ' + escapeText(v.name) + '</option>').join('') +
        '</select></label><div id="version-diff" aria-live="polite"></div>' +
        (canEdit() && !article.archived ? '<button class="button" id="restore-text" type="button">Відновити текст вибраної версії</button>' : '') :
        '<p class="muted">Порівняння з’явиться після першого редагування.</p>') +
      '</section><div>' + versions.map(version => '<details class="version"><summary>Версія ' +
      version.version + ' · ' + formatDate(version.created_at) + ' · ' + escapeText(version.name) + '</summary>' +
      '<div class="article-body"><strong>' + escapeText(version.title) + '</strong><p>' + escapeText(version.body) + '</p>' +
      '<p class="muted">' + escapeText(devices[version.device] || 'Загальна інструкція') +
      (version.model ? ' · Моделі — ' + escapeText(version.model) : '') +
      (version.symptoms ? '\nСимптоми — ' + escapeText(version.symptoms) : '') + '</p></div></details>').join('') + '</div>';
    const select = dialog.querySelector('#compare-version');
    if (!select) return;
    const diff = dialog.querySelector('#version-diff');
    const restore = dialog.querySelector('#restore-text');
    if (previous.some(item => item.version === fromVersion)) select.value = String(fromVersion);

    function compare() {
      const older = previous.find(item => item.version === Number(select.value));
      const lines = changedLines(older.body, current.body);
      diff.innerHTML = (older.title === current.title ? '' : '<p class="version-title-change">Назва <del>' +
        escapeText(older.title) + '</del> <ins>' + escapeText(current.title) + '</ins></p>') +
        (lines.length ? '<ul class="diff-lines" aria-label="Зміни в тексті">' + lines.map(([kind, line]) =>
          '<li class="diff-' + kind + '"><span class="visually-hidden">' + (kind === 'removed' ? 'Вилучено' : 'Додано') +
          '</span><span aria-hidden="true">' + (kind === 'removed' ? '−' : '+') + '</span><span>' +
          (escapeText(line) || '&nbsp;') + '</span></li>').join('') + '</ul>' : '<p class="muted">Текст інструкції в цих версіях однаковий.</p>');
      if (restore) {
        restore.disabled = !lines.length;
        restore.onclick = () => modalForm('Відновити текст версії ' + older.version,
          '<p>Текст стане версією ' + (current.version + 1) + '. Назва, категорія та інші поля збережуться. Чекліст нової версії почнеться заново.</p>',
          'Відновити текст', async () => {
            await request('/articles/' + article.id, 'PATCH', {version:current.version, restore_version:older.version});
            closeDialog();
            notify('Попередній текст збережено як нову версію');
            await renderLocation();
          });
      }
    }
    select.onchange = compare;
    compare();
  } catch (error) {
    if (loading.isConnected && dialog.open) errorBox(loading, error);
  }
}

async function renderReports(id) {
  page = 'reports';
  renderShell('Неточності', '<header class="section-head"><h1 class="section-title">Повідомлення про неточності</h1></header><div class="list" id="rows"></div>');
  const rows = app.querySelector('#rows');
  try {
    const items = await request('/reports');
    if (id !== renderId) return;
    rows.innerHTML = items.length ? items.map(item => '<section class="panel list-item"><div class="stack"><a data-article href="' + articleHref(item.article_id) + '">' +
      escapeText(item.title) + '</a><p class="article-body">' + escapeText(item.message) + '</p><small>' + escapeText(item.name) + ' · ' + formatDate(item.created_at) +
      '</small></div>' + (item.resolved ? '<span class="chip">Опрацьовано</span>' :
        '<button class="button" data-resolve="' + item.id + '">Позначити опрацьованим</button>') + '</section>').join('') :
      '<p class="empty">Повідомлень поки немає.</p>';
    rows.querySelectorAll('[data-resolve]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await request('/reports/' + button.dataset.resolve, 'PATCH');
        if (id === renderId) renderLocation();
      } catch (error) {
        notify(error.message);
      } finally {
        button.disabled = false;
      }
    }));
  } catch (error) {
    if (id === renderId) errorBox(rows, error);
  }
}

function showInvitationLink(token) {
  openDialog('Посилання готове', '<div class="fields"><p>Передай посилання лише запрошеній людині. Воно дійсне 48 годин та лише один раз.</p>' +
    '<label class="field">Посилання-запрошення<input id="invite-link" readonly></label>' +
    '<button type="button" class="button primary" id="copy-invite">Скопіювати посилання</button></div>');
  const input = dialog.querySelector('#invite-link');
  input.value = location.origin + '/#invite=' + token;
  dialog.querySelector('#copy-invite').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(input.value);
      notify('Посилання скопійовано');
    } catch {
      input.focus();
      input.select();
      notify('Скопіюй виділене посилання вручну.');
    }
  });
}

function inviteEmployee() {
  modalForm('Запросити працівника',
    '<p>Обери роль. Працівник сам створить пароль після відкриття посилання.</p>' +
    '<label class="field">Електронна пошта<input name="email" type="email" maxlength="254" required></label>' +
    '<label class="field">Роль<select name="role"><option value="reader">Читач</option><option value="editor">Редактор</option></select></label>' +
    '<small class="muted">Нове посилання для тієї самої пошти скасує попереднє.</small>',
    'Створити посилання', async data => {
      const {token} = await request('/invitations', 'POST', data);
      if (page !== 'users' || !currentUser) return;
      showInvitationLink(token);
      await showPendingInvitations(renderId);
    });
}

async function showPendingInvitations(id) {
  const panel = app.querySelector('#pending-invitations');
  if (!panel) return;
  try {
    const pending = await request('/invitations');
    if (id !== renderId) return;
    const expiresAt = timestamp => new Intl.DateTimeFormat('uk-UA', {
      dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date(timestamp * 1000));
    panel.innerHTML = pending.length ? pending.map(invite =>
      '<section class="panel list-item"><div class="stack"><strong>' + escapeText(invite.email) +
      '</strong><small>' + roles[invite.role] + ' · до ' + expiresAt(invite.expires) + '</small></div>' +
      '<button type="button" class="button" data-revoke="' + invite.id + '">Відкликати</button></section>').join('') :
      '<p class="empty">Активних запрошень немає.</p>';
    panel.querySelectorAll('[data-revoke]').forEach(button => button.addEventListener('click', () => {
      const invite = pending.find(record => record.id === Number(button.dataset.revoke));
      modalForm('Відкликати запрошення?',
        '<p>Посилання для <strong>' + escapeText(invite.email) + '</strong> більше не діятиме.</p>',
        'Відкликати', async () => {
          await request('/invitations/' + invite.id, 'PATCH', {});
          closeDialog();
          notify('Запрошення відкликано');
          await showPendingInvitations(id);
        });
    }));
  } catch (error) {
    if (id === renderId) {
      panel.textContent = error.message;
    }
  }
}

async function renderUsers(id) {
  page = 'users';
  const canInvite = !publicDemo && !demoAccounts;
  renderShell('Користувачі', '<header class="section-head"><h1 class="section-title">Права користувачів</h1><p class="muted">' +
    (canInvite ? 'Учасники й ролі в цьому робочому просторі' : 'Ролі демонстраційних облікових записів') + '</p>' +
    (canInvite ? '<button class="button primary" id="invite-employee" type="button">' + icon('plus') + 'Запросити працівника</button>' : '') +
    '</header><div class="list" id="rows"></div>' +
    (canInvite ? '<section class="invitation-section"><h2>Активні запрошення</h2><div class="list" id="pending-invitations"></div></section>' : ''));
  const rows = app.querySelector('#rows');
  if (canInvite) {
    app.querySelector('#invite-employee').addEventListener('click', inviteEmployee);
    void showPendingInvitations(id);
  }
  try {
    const users = await request('/users');
    if (id !== renderId) return;
    rows.innerHTML = users.map(user => '<section class="panel list-item"><div class="stack"><strong>' +
      escapeText(user.email) + '</strong><small>' + roles[user.role] + '</small></div>' +
      (user.id === currentUser.id ? '<span class="chip">Твій обліковий запис</span>' :
        '<button class="button" data-user="' + user.id + '">Змінити роль</button>') + '</section>').join('');
    rows.querySelectorAll('[data-user]').forEach(button => button.addEventListener('click', () => {
      const user = users.find(record => record.id === Number(button.dataset.user));
      modalForm('Змінити роль',
        '<p>' + escapeText(user.email) + '</p><label class="field">Роль<select name="role">' +
        Object.entries(roles).map(([role, name]) => '<option value="' + role + '"' + (role === user.role ? ' selected' : '') + '>' + name + '</option>').join('') + '</select></label>',
        'Зберегти роль', async data => {
          await request('/users/' + user.id, 'PATCH', data);
          closeDialog();
          notify('Роль оновлено');
          await renderLocation();
        });
    }));
  } catch (error) {
    if (id === renderId) errorBox(rows, error);
  }
}

app.addEventListener('click', event => {
  const link = event.target.closest('a[data-article]');
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    go(publicDemo ? link.hash.slice(1) : link.pathname, {fromOverview:page === 'overview', fromDiagnosis: link.hasAttribute('data-diagnosis'), fromSaved: page === 'saved', fromRecent: page === 'recent', fromRoute: page === 'routes'});
  }
});
window.addEventListener('focus', () => { if (!dialog.open) void refreshUpdates(); });
window.addEventListener('popstate', () => {
  const token = takeInvitationToken();
  if (token) return renderInvitation(token);
  closeDialog();
  renderLocation();
});

async function start() {
  try { document.documentElement.classList.toggle('solid', localStorage.getItem('techno.solid') === 'true'); }
  catch { /* Storage may be disabled. */ }
  try {
    if (!publicDemo) {
      const config = await request('/config');
      demoAccounts = Boolean(config.demoAccounts);
      workspaceName = config.workspaceName || '';
      const token = takeInvitationToken();
      if (token) {
        renderInvitation(token);
        return;
      }
    }
    setSession(await request('/session'));
    await renderLocation();
  } catch (error) {
    renderLogin();
    if (error.status !== 401) notify(error.message);
  }
}

start();
