(() => {
  'use strict';
  const seed = globalThis.TechnoDemoSeed;
  const dataKey = 'techno-service-public-demo-v1';
  const sessionKey = 'techno-service-demo-user';
  const clone = value => JSON.parse(JSON.stringify(value));
  const fold = value => value.normalize('NFKC').toLocaleLowerCase('uk').replace(/[’ʼ]/g, "'");
  const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
  }
  function text(data, key, limit, optional = false) {
    const value = data[key] ?? '';
    if (typeof value !== 'string' || value.trim().length > limit) fail(400, 'Перевір довжину й формат поля.');
    if (!optional && !value.trim()) fail(400, 'Заповни обов’язкові поля.');
    return value.trim();
  }
  function fields(data, previous = {}) {
    const merged = {...previous, ...data};
    const category = merged.category || seed.categories[0];
    const device = merged.device || '';
    if (!seed.categories.includes(category) || (device && !seed.devices[device])) fail(400, 'Обери значення зі списку.');
    const body = text(merged, 'body', 15000);
    if (checklistSteps(body).length > 100) fail(400, 'У чеклісті може бути не більше 100 кроків.');
    return {
      title:text(merged, 'title', 140), category, keywords:text(merged, 'keywords', 240, true),
      body, device, model:text(merged, 'model', 160, true),
      symptoms:text(merged, 'symptoms', 500, true),
    };
  }
  function load() {
    try {
      const saved = localStorage.getItem(dataKey);
      if (!saved) return clone(seed.data);
      const parsed = JSON.parse(saved);
      if (parsed.schema !== 1) fail(409, 'Версія даних у браузері не підтримується.');
      parsed.learningRoutes ??= clone(seed.data.learningRoutes || []);
      if (!parsed.seenVersions) {
        parsed.seenVersions = {};
        const versions = new Map(parsed.articles.map(a => [a.id, a.version]));
        for (const [uid, saved] of Object.entries(parsed.bookmarks || {})) {
          for (const id of Object.keys(saved)) parsed.seenVersions[uid + ':' + id] = versions.get(Number(id));
        }
      }
      return parsed;
    } catch (error) {
      if (error.status) throw error;
      fail(503, 'Браузер не може прочитати збережені дані демо.');
    }
  }
  function save(state) {
    try { localStorage.setItem(dataKey, JSON.stringify(state)); }
    catch { fail(503, 'Браузер не може зберегти зміни. Перевір доступ до локального сховища.'); }
  }
  function requireEditor(user) {
    if (!['editor', 'admin'].includes(user.role)) fail(403, 'Ця дія доступна редактору й адміністратору.');
  }
  function articleById(state, id, user) {
    const article = state.articles.find(item => item.id === Number(id));
    if (!article || (article.archived && user.role === 'reader')) fail(404, 'Інструкцію не знайдено.');
    return article;
  }
  function version(state, article, user) {
    state.versions[article.id] ??= [];
    state.versions[article.id].unshift({...clone(article), name:user.name, created_at:now()});
  }
  function checklistSteps(body) {
    return body.split('\n').flatMap((line, index) => {
      const match = /^[ \t]*-[ \t]+\[ \][ \t]+(.+)$/.exec(line.replace(/\r$/, ''));
      const label = match?.[1].trim();
      return label ? [{line:index, text:label}] : [];
    });
  }
  function checklistKey(article, user) {
    return user.id + ':' + article.id;
  }
  function checklist(state, article, user) {
    const progress = state.checklistProgress?.[checklistKey(article, user)];
    const done = progress?.version === article.version ? new Set(progress.done) : new Set();
    return checklistSteps(article.body).map(step => ({...step, done:done.has(step.line)}));
  }
  function inProgress(state, user) {
    return state.articles.filter(article => {
      const progress = state.checklistProgress?.[checklistKey(article, user)];
      return !article.archived && progress?.version === article.version && progress.done.length;
    }).map(article => {
      const steps = checklist(state, article, user);
      return {id:article.id, title:article.title, category:article.category,
        total:steps.length, completed:steps.filter(step => step.done).length,
        updatedAt:state.checklistProgress[checklistKey(article, user)].updatedAt};
    }).filter(item => item.completed > 0 && item.completed < item.total)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.id - a.id).slice(0, 8);
  }
  function recommendations(state, data) {
    if (!seed.devices[data.device]) fail(400, 'Обери тип обладнання.');
    const model = text(data, 'model', 160, true);
    const symptom = text(data, 'symptom', 1000);
    const terms = [...new Set((fold(symptom).match(/[\p{L}\p{N}_'-]+/gu) || [])
      .filter(word => word.length > 2 && !seed.stopWords.includes(word) && !seed.deviceTerms[data.device].includes(word)))];
    const matches = [];
    for (const article of state.articles) {
      if (article.archived) continue;
      const label = fold(article.title + ' ' + article.keywords);
      const inferred = Object.entries(seed.deviceTerms).filter(([, words]) => words.some(word => label.includes(word))).map(([key]) => key);
      if (article.device && article.device !== data.device) continue;
      if (!article.device && inferred.length && !inferred.includes(data.device)) continue;
      const category = {network:'Мережі', software:'Програми'}[data.device] || 'Обладнання';
      if (!article.device && !inferred.length && article.category !== category) continue;
      const models = article.model.split(',').map(value => fold(value.trim())).filter(Boolean);
      if (models.length && (!model || !models.includes(fold(model)))) continue;
      const haystack = fold([article.title, article.keywords, article.symptoms, article.body].join(' '));
      const found = terms.filter(term => (seed.synonyms.find(group => group.includes(term)) || [term]).some(word => haystack.includes(word)));
      if (!found.length) continue;
      const reasons = [
        'Тип обладнання — ' + seed.devices[data.device],
        'Збіг за описом — ' + found.join(', '),
        models.length ? 'Модель збігається — ' + model : 'Загальна інструкція — модель не обмежена автором',
      ];
      const {body, ...visible} = article;
      matches.push({score:found.length * 10 + (models.length ? 5 : 0),
        article:{...visible, excerpt:body.replace(/\s+/g, ' ').slice(0, 170), reasons, modelMatched:Boolean(models.length)}});
    }
    return matches.sort((a, b) => b.score - a.score || b.article.id - a.article.id).slice(0, 5).map(item => item.article);
  }
  function routeProgressKey(userId, routeId, articleId) {
    return [userId, routeId, articleId].join(':');
  }
  function learningRoutes(state, user) {
    return (state.learningRoutes || []).slice().reverse().map(route => ({
      ...route,
      steps:route.steps.map(id => {
        const article = state.articles.find(item => item.id === id);
        const available = Boolean(article && !article.archived);
        const done = state.learningRouteProgress?.[routeProgressKey(user.id, route.id, id)];
        return {id, title:available ? article.title : '', version:available ? article.version : null,
          available, done:available && done === article.version};
      }),
    }));
  }
  function handleLearningRoute(state, user, route, method, data) {
    const root = route === '/learning-routes';
    const routePath = /^\/learning-routes\/(\d{1,15})(\/progress)?$/.exec(route);
    if (root && method === 'GET') return learningRoutes(state, user);
    if ((!root || method !== 'POST') && (!routePath || method !== 'PATCH')) {
      fail(404, 'Ресурс не знайдено.');
    }
    const all = state.learningRoutes ??= [];
    const item = routePath && all.find(record => record.id === Number(routePath[1]));
    if (routePath?.[2]) {
      const {articleId, version, done} = data;
      if (!Number.isSafeInteger(articleId) || articleId < 1 || articleId >= 10**15 ||
          !Number.isInteger(version) || typeof done !== 'boolean') fail(400, 'Перевір крок і стан виконання.');
      const article = state.articles.find(record => record.id === articleId);
      if (!item?.steps.includes(articleId) || !article || article.archived || article.version !== version) {
        fail(409, 'Крок змінився або недоступний. Відкрий маршрут знову.');
      }
      const progress = state.learningRouteProgress ??= {};
      const key = routeProgressKey(user.id, item.id, articleId);
      if (done) progress[key] = version;
      else delete progress[key];
      save(state);
      return {done};
    }
    requireEditor(user);
    const title = text(data, 'title', 120);
    const summary = text(data, 'summary', 500, true);
    const {steps} = data;
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 20 || new Set(steps).size !== steps.length ||
        steps.some(id => !Number.isSafeInteger(id) || id < 1 || id >= 10**15)) {
      fail(400, 'Додай від 1 до 20 різних інструкцій.');
    }
    if (steps.some(id => !state.articles.some(record => record.id === id && !record.archived))) {
      fail(400, 'Обирай тільки доступні інструкції з цього простору.');
    }
    if (!routePath) {
      const id = (all.at(-1)?.id || 0) + 1;
      all.push({id, title, summary, steps:[...steps], revision:1});
      save(state);
      return {id};
    }
    if (!item) fail(404, 'Маршрут не знайдено.');
    if (item.revision !== data.revision) fail(409, 'Маршрут уже змінено. Відкрий актуальну версію.');
    for (const key of Object.keys(state.learningRouteProgress || {})) {
      const [, routeId, articleId] = key.split(':').map(Number);
      if (routeId === item.id && !steps.includes(articleId)) delete state.learningRouteProgress[key];
    }
    Object.assign(item, {title, summary, steps:[...steps], revision:item.revision + 1});
    save(state);
    return {id:item.id};
  }
  function articleMatches(article, terms) {
    if (!terms.length) return true;
    const haystack = fold([article.title, article.keywords, article.body, article.device, article.model, article.symptoms].join(' '));
    return terms.every(term => {
      const alternatives = Object.hasOwn(seed.searchAliases, term) ? seed.searchAliases[term] : [term];
      return alternatives.some(word => haystack.includes(word));
    });
  }

  function searchGaps(state, user, method, data) {
    const entries = state.searchGaps ??= [];
    const unresolved = query => !state.articles.some(article =>
      !article.archived && articleMatches(article, query.split(' ')));
    const cutoff = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
    if (method === 'GET') {
      requireEditor(user);
      return entries.filter(item => item.updated_at >= cutoff && unresolved(item.query))
        .sort((a, b) => b.count - a.count || b.updated_at.localeCompare(a.updated_at)).slice(0, 10);
    }
    const query = fold(text(data, 'query', 150)).split(/\s+/).filter(Boolean).join(' ');
    if (query.length < 3 || query.length > 150) fail(400, 'Введи від 3 до 150 символів.');
    if (!unresolved(query)) fail(409, 'За цим запитом уже є інструкції. Повтори пошук.');
    const previous = entries.find(item => item.query === query && item.updated_at >= cutoff);
    state.searchGaps = [{query, count:(previous?.count || 0) + 1, updated_at:now()},
      ...entries.filter(item => item.query !== query && item.updated_at >= cutoff)].slice(0, 200);
    save(state);
    return {ok:true};
  }

  function reviewInfo(state, article) {
    return state.reviews?.[article.id + ':' + article.version] || {reviewer:null, valid_until:null};
  }

  async function request(path, method = 'GET', data = {}) {
    const url = new URL(path, 'https://demo.invalid');
    const route = url.pathname;
    const state = load();
    if (route === '/login' && method === 'POST') {
      const user = state.users.find(item => item.email === String(data.email).trim().toLowerCase());
      if (!user || data.password !== 'Demo2026!') fail(401, 'Неправильна пошта або пароль');
      sessionStorage.setItem(sessionKey, String(user.id));
      return {user:clone(user), categories:seed.categories, devices:seed.devices};
    }
    const user = state.users.find(item => String(item.id) === sessionStorage.getItem(sessionKey));
    if (!user) fail(401, 'Увійди, щоб отримати доступ.');
    if (route === '/session' && method === 'GET') return {user:clone(user), categories:seed.categories, devices:seed.devices};
    if (route === '/logout' && method === 'POST') {sessionStorage.removeItem(sessionKey); return {ok:true};}
    if (route === '/bookmark-updates' && method === 'GET') {
      return state.articles.filter(a => !a.archived && Object.hasOwn(state.bookmarks?.[user.id] || {}, a.id))
        .map(({id,title,version,updated_at}) => ({id,title,version,updated_at,seen_version:state.seenVersions[user.id + ':' + id]}))
        .filter(a => a.version > a.seen_version)
        .sort((a,b) => b.updated_at.localeCompare(a.updated_at) || b.id - a.id);
    }
    if (route === '/search-gaps' && ['GET', 'POST'].includes(method)) return searchGaps(state, user, method, data);
    if (route === '/overview' && method === 'GET') {
      requireEditor(user);
      const reports = new Map();
      for (const r of state.reports) if (!r.resolved) reports.set(r.article_id, (reports.get(r.article_id) || 0) + 1);
      return state.articles.filter(a => !a.archived).sort((a,b) => a.updated_at.localeCompare(b.updated_at) || a.id - b.id)
        .map(({id, title, category, version}) => {
          const votes = Object.values(state.votes?.[id + ':' + version] || {});
          return {id, title, category, version, valid_until:reviewInfo(state, {id,version}).valid_until,
            votes:votes.length, helpful:votes.filter(Boolean).length, open_reports:reports.get(id) || 0};
        });
    }
    if (route === '/diagnose' && method === 'POST') return {matches:recommendations(state, data)};
    if (/^\/learning-routes(?:\/|$)/.test(route)) return handleLearningRoute(state, user, route, method, data);
    if (route === '/checklists/in-progress' && method === 'GET') return clone(inProgress(state, user));
    if (route === '/articles' && method === 'GET') {
      const archived = url.searchParams.get('archived') === '1';
      if (archived) requireEditor(user);
      const category = url.searchParams.get('category') || '';
      const bookmarks = state.bookmarks?.[user.id] || {};
      const onlySaved = !archived && url.searchParams.get('saved') === '1';
      const terms = fold(url.searchParams.get('q') || '').split(/\s+/).filter(Boolean);
      return state.articles.filter(article => Boolean(article.archived) === archived && (!category || article.category === category))
        .filter(article => articleMatches(article, terms))
        .filter(article => !onlySaved || Object.hasOwn(bookmarks, article.id))
        .sort((a, b) => onlySaved ? bookmarks[b.id] - bookmarks[a.id] || b.id - a.id :
          b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
        .map(({body, ...article}) => ({...article, ...reviewInfo(state, article), seen_version:state.seenVersions?.[user.id + ':' + article.id] ?? null, saved:Object.hasOwn(bookmarks, article.id), excerpt:body.replace(/\s+/g, ' ').slice(0, 170)}));
    }
    let result;
    if (route === '/articles' && method === 'POST') {
      requireEditor(user);
      const id = Math.max(0, ...state.articles.map(article => article.id)) + 1;
      const article = {...fields(data), id, author:user.name, version:1, archived:0, updated_at:now()};
      state.articles.push(article);
      version(state, article, user);
      result = article;
    }
    const articleRoute = /^\/articles\/(\d+)(?:\/(versions|archive|reports|checklist|bookmark|seen|vote|review))?$/.exec(route);
    if (articleRoute) {
      const article = articleById(state, articleRoute[1], user);
      const action = articleRoute[2];
      const revision = article.id + ':' + article.version;
      const savedKey = user.id + ':' + article.id;
      if (!action && method === 'GET') return clone({...article, ...reviewInfo(state, article),
        seen_version:state.seenVersions?.[savedKey] ?? null, helpful:state.votes?.[revision]?.[user.id] ?? null,
        checklist:checklist(state, article, user),
        saved:Object.hasOwn(state.bookmarks?.[user.id] || {}, article.id)});
      if (['seen','vote','review'].includes(action) && method === 'PATCH') {
        if (action === 'review') requireEditor(user);
        if (article.archived || data.version !== article.version) fail(409, 'Інструкцію змінено або архівовано. Відкрий її знову.');
        if (action === 'seen') {
          if (Object.hasOwn(state.bookmarks?.[user.id] || {}, article.id)) state.seenVersions[savedKey] = article.version;
        } else if (action === 'vote') {
          if (typeof data.helpful !== 'boolean') fail(400, 'Вибери відповідь «Так» або «Ні».');
          state.votes ??= {};
          (state.votes[revision] ??= {})[user.id] = data.helpful;
        } else {
          if (![30,90,180].includes(data.days)) fail(400, 'Обери термін перевірки.');
          state.reviews ??= {};
          const expiry = new Date(Date.now() + data.days * 86400000).toISOString().slice(0,19).replace('T',' ');
          state.reviews[revision] = {reviewer:user.name, valid_until:expiry};
        }
        result = {ok:true};
      }
      if (action === 'bookmark' && method === 'PATCH') {
        if (article.archived) fail(409, 'Архівовану інструкцію не можна змінювати в закладках.');
        if (typeof data.saved !== 'boolean') fail(400, 'Вкажи стан закладки.');
        state.bookmarks ??= {};
        const bookmarks = state.bookmarks[user.id] ??= {};
        state.seenVersions ??= {};
        if (data.saved) {
          bookmarks[article.id] ??= Date.now();
          state.seenVersions[savedKey] ??= article.version;
        } else {
          delete bookmarks[article.id];
          delete state.seenVersions[savedKey];
        }
        result = {saved:data.saved};
      }
      if (action === 'checklist' && method === 'PATCH') {
        if (article.archived || data.version !== article.version) fail(409, 'Інструкцію змінено або архівовано. Відкрий її знову.');
        const steps = checklist(state, article, user);
        if (!Number.isInteger(data.line) || typeof data.done !== 'boolean' || !steps.some(step => step.line === data.line)) {
          fail(400, 'Такого кроку в чеклісті немає.');
        }
        const done = new Set(steps.filter(step => step.done).map(step => step.line));
        if (data.done) done.add(data.line);
        else done.delete(data.line);
        state.checklistProgress ??= {};
        const key = checklistKey(article, user);
        if (done.size) state.checklistProgress[key] = {version:article.version, done:[...done], updatedAt:Date.now()};
        else delete state.checklistProgress[key];
        result = {checklist:checklist(state, article, user)};
      }
      if (action === 'versions' && method === 'GET') return clone(state.versions[article.id] || []);
      if (!action && method === 'PATCH') {
        requireEditor(user);
        if (article.archived || article.version !== data.version) fail(409, 'Відкрий актуальну інструкцію перед редагуванням.');
        if (Object.hasOwn(data, 'restore_version')) {
          const revision = data.restore_version;
          if (!Number.isInteger(revision) || revision < 1 || revision >= article.version) {
            fail(400, 'Обери попередню версію інструкції.');
          }
          const snapshot = state.versions[article.id]?.find(item => item.version === revision);
          if (!snapshot) fail(404, 'Версію інструкції не знайдено.');
          if (snapshot.body === article.body) fail(409, 'У цій версії текст такий самий.');
          data = {...article, body:snapshot.body};
        }
        Object.assign(article, fields(data, article), {version:article.version + 1, updated_at:now()});
        version(state, article, user);
        result = article;
      }
      if (action === 'archive' && method === 'PATCH') {
        requireEditor(user);
        if (typeof data.archived !== 'boolean') fail(400, 'Вкажи стан архівування.');
        article.archived = Number(data.archived);
        result = article;
      }
      if (action === 'reports' && method === 'POST') {
        if (article.archived) fail(409, 'Інструкція перебуває в архіві.');
        const id = Math.max(0, ...state.reports.map(item => item.id)) + 1;
        state.reports.push({id, article_id:article.id, title:article.title,
          message:text(data, 'message', 2000), name:user.name, created_at:now(), resolved:0});
        result = {ok:true};
      }
    }
    if (route === '/reports' && method === 'GET') {
      requireEditor(user);
      return state.reports.map(report => ({...report,
        title:state.articles.find(article => article.id === report.article_id)?.title || report.title}))
        .sort((a, b) => a.resolved - b.resolved || b.id - a.id);
    }
    const reportRoute = /^\/reports\/(\d+)$/.exec(route);
    if (reportRoute && method === 'PATCH') {
      requireEditor(user);
      const report = state.reports.find(item => item.id === Number(reportRoute[1]));
      if (!report) fail(404, 'Повідомлення не знайдено.');
      report.resolved = 1; result = {ok:true};
    }
    if (route === '/users' && method === 'GET') {
      if (user.role !== 'admin') fail(403, 'Ця дія доступна адміністратору.');
      return clone(state.users);
    }
    const userRoute = /^\/users\/(\d+)$/.exec(route);
    if (userRoute && method === 'PATCH') {
      if (user.role !== 'admin') fail(403, 'Ця дія доступна адміністратору.');
      const target = state.users.find(item => item.id === Number(userRoute[1]));
      if (!target) fail(404, 'Обліковий запис не знайдено.');
      if (target.id === user.id || !['admin', 'editor', 'reader'].includes(data.role)) fail(400, 'Перевір вибрану роль.');
      target.role = data.role; result = {ok:true};
    }
    if (result === undefined) fail(404, 'Ресурс не знайдено.');
    save(state);
    return clone(result);
  }
  globalThis.TechnoDemo = {request};
})();
