import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

function browser(storage = new Map()) {
  const session = new Map();
  const api = data => ({
    getItem:key => data.get(key) ?? null,
    setItem:(key,value) => data.set(key,String(value)),
    removeItem:key => data.delete(key),
  });
  const context = vm.createContext({localStorage:api(storage), sessionStorage:api(session), URL});
  vm.runInContext(readFileSync(new URL('./dist/demo-data.js', import.meta.url), 'utf8'), context);
  vm.runInContext(readFileSync(new URL('./public/demo-runtime.js', import.meta.url), 'utf8'), context);
  return context.TechnoDemo.request;
}
const login = (request, role) => request('/login','POST',{email:role+'@demo.test',password:'Demo2026!'});

test('Public demo applies roles and keeps each visitor’s changes in their own browser', async () => {
  const storage = new Map();
  const first = browser(storage), other = browser();
  await assert.rejects(()=>first('/session'),{status:401});
  await login(first,'reader');
  const input = {title:'Тестова інструкція',body:'Перевірка друку',category:'Обладнання',device:'printer'};
  await assert.rejects(()=>first('/articles','POST',input),{status:403});
  await login(first,'editor');
  const saved = await first('/articles','POST',input);
  const reopened = browser(storage);
  await login(reopened,'reader');
  assert.equal((await reopened('/articles/'+saved.id)).title,input.title);
  await login(other,'reader');
  await assert.rejects(()=>other('/articles/'+saved.id),{status:404});
});

test('Public model matching, version history and archive work together', async () => {
  const request = browser();
  await login(request,'editor');
  const issue = {device:'printer',model:'PR-80',symptom:'Принтер не друкує'};
  const saved = await request('/articles','POST',{title:'Друк PR-80',body:'Перевір папір і друк.',
    category:'Обладнання',device:'printer',model:'PR-80',symptoms:'не друкує'});
  assert.equal((await request('/diagnose','POST',issue)).matches[0].id,saved.id);
  assert.equal((await request('/diagnose','POST',{...issue,model:'PR-99'})).matches.some(a=>a.id===saved.id),false);
  const edited = await request('/articles/'+saved.id,'PATCH',{...saved,body:'Оновлений друк'});
  assert.equal(edited.version,2);
  await assert.rejects(()=>request('/articles/'+saved.id,'PATCH',saved),{status:409});
  assert.equal((await request('/articles/'+saved.id+'/versions'))[1].body,saved.body);
  await request('/articles/'+saved.id+'/archive','PATCH',{archived:true});
  assert.equal((await request('/diagnose','POST',issue)).matches.some(a=>a.id===saved.id),false);
  await login(request,'reader');
  await assert.rejects(()=>request('/articles/'+saved.id),{status:404});
});

test('Reader reports and admin role changes are local to the demo', async () => {
  const request = browser();
  await login(request,'reader');
  await request('/articles/1/reports','POST',{message:'Уточнити крок'});
  await assert.rejects(()=>request('/reports'),{status:403});
  await login(request,'editor');
  const reports = await request('/reports');
  assert.equal(reports[0].message,'Уточнити крок');
  await request('/reports/'+reports[0].id,'PATCH');
  assert.equal((await request('/reports'))[0].resolved,1);
  await login(request,'admin');
  const users = await request('/users');
  const editor = users.find(user=>user.email==='editor@demo.test');
  await request('/users/'+editor.id,'PATCH',{role:'reader'});
  await login(request,'editor');
  await assert.rejects(()=>request('/articles','POST',{}),{status:403});
});

test('Checklist progress survives a new browser tab and is scoped to the demo account and revision', async () => {
  const storage = new Map();
  const first = browser(storage);
  await login(first,'editor');
  const article = await first('/articles','POST',{title:'Робочий порядок',body:'Опис\n- [ ] Крок один\n- [ ] Крок два',category:'Обладнання'});
  const path = '/articles/' + article.id;
  await login(first,'reader');
  assert.equal((await first(path)).checklist[0].line,1);
  await first(path+'/checklist','PATCH',{version:1,line:1,done:true});
  const otherTab = browser(storage);
  await login(otherTab,'reader');
  assert.equal((await otherTab(path)).checklist[0].done,true);
  assert.equal((await otherTab('/checklists/in-progress'))[0].completed,1);
  await login(otherTab,'editor');
  assert.equal((await otherTab(path)).checklist[0].done,false);
  await otherTab(path,'PATCH',{...article,body:'- [ ] Новий крок'});
  await assert.rejects(()=>first(path+'/checklist','PATCH',{version:1,line:1,done:true}),{status:409});
  assert.equal((await first(path)).checklist[0].done,false);
});

test('Bookmarks remain in the browser and belong to the signed-in demo account', async () => {
  const storage = new Map();
  const first = browser(storage);
  await login(first,'reader');
  await first('/articles/1/bookmark','PATCH',{saved:true});
  assert.equal((await first('/articles/1')).saved,true);
  assert.equal((await first('/articles?saved=1'))[0].id,1);
  const later = browser(storage);
  await login(later,'editor');
  assert.equal((await later('/articles?saved=1')).length,0);
  await login(later,'reader');
  assert.equal((await later('/articles?saved=1'))[0].id,1);
  await later('/articles/1/bookmark','PATCH',{saved:false});
  assert.equal((await later('/articles?saved=1')).length,0);
});

test('Learning routes can be ordered by an editor and progress is personal', async () => {
  const request = browser();
  await login(request,'editor');
  const {id} = await request('/learning-routes','POST',{title:'Перші кроки',steps:[2,1]});
  const path = '/learning-routes/'+id;
  await login(request,'reader');
  const [route] = await request('/learning-routes');
  assert.equal(route.steps.map(step => step.id).join(','),'2,1');
  await request(path+'/progress','PATCH',{articleId:2,version:1,done:true});
  assert.equal((await request('/learning-routes'))[0].steps[0].done,true);
  await assert.rejects(()=>request(path,'PATCH',{title:'Зміна',steps:[1,2],revision:1}),{status:403});
  await login(request,'editor');
  assert.equal((await request('/learning-routes'))[0].steps[0].done,false);
  await request(path,'PATCH',{title:'Перші кроки',steps:[1,2],revision:1});
  await login(request,'reader');
  assert.equal((await request('/learning-routes'))[0].steps[1].done,true);
});

function catalogue() {
  const storage = new Map();
  const element = {addEventListener() {}};
  const context = vm.createContext({
    document:{...element, querySelector:() => element}, window:element,
    sessionStorage:{getItem:key => storage.get(key), setItem:(key,value) => storage.set(key,value)},
  });
  const script = readFileSync(new URL('./public/app.js', import.meta.url), 'utf8');
  vm.runInContext(script.replace(/\nstart\(\);\s*$/, ''), context);
  context.signIn = id => vm.runInContext('currentUser = {id:' + id + '}', context);
  context.signIn(1);
  return context;
}

test('Recent items are per account, capped at 20, deduplicated and contain no document text', () => {
  const ui = catalogue();
  for (let id = 1; id <= 22; id++) ui.rememberArticle({id, version:1, title:'Private'});
  ui.rememberArticle({id:12, version:2, body:'Private'});
  const items = ui.recentItems();
  assert.equal(items.length, 20);
  assert.equal(JSON.stringify(items[0]), '{"id":12,"version":2}');
  assert.equal(items.filter(item => item.id === 12).length, 1);
  assert.ok(items.every(item => item.id > 2));
  ui.signIn(2);
  assert.equal(ui.recentItems().length, 0);
  ui.signIn(1);
  assert.equal(ui.recentItems().length, 20);
  ui.setRecent([]);
  assert.equal(ui.recentItems().length, 0);
});

test('Recent results respect access, search, revision changes and Ukrainian sorting', () => {
  const ui = catalogue();
  const articles = [
    {id:1, version:2, title:'Інструкція 10', updated_at:'2026-11-20'},
    {id:2, version:1, title:'Інструкція 2', updated_at:'2026-11-21'},
    {id:3, version:1, title:'А', updated_at:'2026-11-19'},
  ];
  const recent = [7,1,2].map(id => ({id, version:1}));
  const results = ui.orderArticles(articles, recent, 'default');
  assert.deepEqual(Array.from(results, a => [a.id, a.changed]), [[1,true],[2,false]]);
  assert.equal(ui.orderArticles(articles, recent, 'title')[0].id, 2);
  assert.equal(ui.orderArticles(articles, recent, 'updated')[0].id, 2);
  assert.equal(ui.orderArticles(articles, [], 'default').length, 0);
  assert.equal(ui.orderArticles(articles, null, 'title')[0].id, 3);
});

test('Reviews, votes and alerts follow revisions and account permissions', async () => {
  const storage = new Map(), reader = browser(storage), editor = browser(storage);
  await login(reader, 'reader');
  await login(editor, 'editor');
  const path = '/articles/1';
  const overview = async () => (await editor('/overview')).find(a => a.id === 1);
  await assert.rejects(reader('/overview'), {status:403});
  await assert.rejects(reader(path + '/review','PATCH',{version:1,days:90}), {status:403});
  await assert.rejects(editor(path + '/review','PATCH',{version:1,days:91}), {status:400});
  await editor(path + '/review','PATCH',{version:1,days:90});
  assert.ok((await overview()).valid_until);
  await reader(path + '/bookmark','PATCH',{saved:true});
  await reader(path + '/vote','PATCH',{version:1,helpful:true});
  await reader(path + '/vote','PATCH',{version:1,helpful:false});
  assert.equal((await overview()).votes,1);
  assert.equal((await overview()).helpful,0);
  assert.equal((await editor(path)).helpful,null);
  await editor(path,'PATCH',{version:1,title:'Виправлення'});
  assert.equal((await overview()).votes,0);
  assert.equal((await overview()).valid_until,null);
  assert.equal((await reader('/bookmark-updates'))[0].version,2);
  assert.equal((await editor('/bookmark-updates')).length,0);
  await assert.rejects(reader(path + '/seen','PATCH',{version:1}),{status:409});
  await editor(path + '/archive','PATCH',{archived:true});
  assert.equal((await reader('/bookmark-updates')).length,0);
  await editor(path + '/archive','PATCH',{archived:false});
  await reader(path + '/seen','PATCH',{version:2});
  assert.equal((await reader('/bookmark-updates')).length,0);
});

test('Expired reviews, priority and Excel-safe CSV', () => {
  const ui = catalogue();
  const item = {title:'=1+1', category:'A;"B"', version:1, votes:2, helpful:1, open_reports:0, valid_until:'2000-01-01 00:00:00'};
  assert.equal(ui.reviewState(item),'expired');
  assert.ok(ui.reviewPriority({...item,open_reports:1}) < ui.reviewPriority(item));
  assert.ok(ui.reviewPriority(item) < ui.reviewPriority({...item,helpful:2}));
  const csv = ui.overviewCsv([item]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=1+1"));
  assert.ok(csv.includes('A;""B""'));
});

test('Search by model and synonym resolves the reported query', async () => {
  const data = new Map(), reader = browser(data), editor = browser(data);
  await login(reader, 'reader');
  await login(editor, 'editor');
  const articleIds = async q => Array.from(await reader('/articles?q=' + encodeURIComponent(q)), item => item.id);
  assert.deepEqual(await articleIds('вайфай'), [2]);
  await assert.rejects(reader('/search-gaps'), {status:403});
  await assert.rejects(reader('/search-gaps', 'POST', {query:'wifi'}), {status:409});
  for (const query of ['  ПРИНТЕР   смужить', 'принтер смужить']) {
    await reader('/search-gaps', 'POST', {query});
  }
  assert.deepEqual(Array.from(await editor('/search-gaps'), item => [item.query, item.count]), [['принтер смужить', 2]]);
  const saved = await editor('/articles', 'POST', {
    title:'Дефекти друку', body:'- [ ] Перевір пробний друк',
    device:'printer', model:'LaserJet M404', symptoms:'Смуги на папері',
  });
  assert.deepEqual(await articleIds('laserjet m404'), [saved.id]);
  assert.deepEqual(await articleIds('принтер смужить'), [saved.id]);
  assert.equal((await editor('/search-gaps')).length, 0);
});

test('Restoring a past text keeps the newer name and both history entries', async () => {
  const request = browser(), path = '/articles/4';
  await login(request, 'editor');
  const original = await request(path);
  await request(path, 'PATCH', {version:1, title:'Нова назва', body:'Нова дія'});
  await assert.rejects(request(path, 'PATCH', {version:1, restore_version:1}), {status:409});
  const restored = await request(path, 'PATCH', {version:2, restore_version:1, body:'Інший текст'});
  assert.equal(restored.title, 'Нова назва');
  assert.equal(restored.body, original.body);
  const history = await request(path + '/versions');
  assert.deepEqual(Array.from(history, item => item.version), [3, 2, 1]);
  assert.equal(history[1].body, 'Нова дія');
});

test('Version comparison skips shared lines and reports removed and added text', () => {
  const ui = catalogue();
  const lines = ui.changedLines('A\r\nOld\r\nKeep\r\nTail', 'A\nNew\nKeep\nTail\nExtra');
  assert.equal(JSON.stringify(lines), JSON.stringify([['removed','Old'],['added','New'],['added','Extra']]));
  assert.equal(ui.changedLines('A\nB', 'A\nB').length, 0);
});
