import json
import unittest
from http.client import HTTPResponse
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from urllib.parse import urlencode

from database import DEMO_PASSWORD, connect, initialize, verify_password
from server import Handler, LoginLimiter, https_origin, session_cookie


class MemorySocket:
    def __init__(self, incoming):
        self.incoming = incoming
        self.outgoing = bytearray()

    def makefile(self, mode, *args):
        return BytesIO(self.incoming)

    def sendall(self, data):
        self.outgoing.extend(data)


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class KnowledgeBaseApiTests(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / 'test.sqlite3'
        initialize(self.path)
        self.public_origin = ''
        self.csrf_tokens = {}
        self.login_limiter = LoginLimiter()

    def http(self, method, path, body=None, cookie=None, extra_headers=None):
        with self.response(method, path, body, cookie, extra_headers) as response:
            raw = response.read()
            data = json.loads(raw) if response.headers.get_content_type() == 'application/json' else raw
            return response.status, data, response.getheader('Set-Cookie', '')

    def response(self, method, path, body=None, cookie=None, extra_headers=None):
        payload = json.dumps(body).encode() if body is not None else b''
        host = self.public_origin.removeprefix('https://') if self.public_origin else '127.0.0.1:8000'
        headers = {'Host': host, 'Content-Type': 'application/json', 'Content-Length': len(payload)}
        if method in ('POST', 'PATCH'):
            headers['X-Techno-Request'] = '1'
            headers['X-CSRF-Token'] = self.csrf_tokens.get(cookie, '')
        if cookie:
            headers['Cookie'] = cookie
        headers.update(extra_headers or {})
        request = f'{method} {path} HTTP/1.1\r\n' + ''.join(f'{key}: {value}\r\n' for key, value in headers.items())
        stream = MemorySocket((request + '\r\n').encode() + payload)
        settings = SimpleNamespace(database_path=self.path, allowed_hosts={host},
                                   login_limiter=self.login_limiter, public_origin=self.public_origin,
                                   company_workspaces={})
        QuietHandler(stream, ('127.0.0.1', 1025), settings)
        response = HTTPResponse(MemorySocket(stream.outgoing))
        response.begin()
        return response

    def login(self, role):
        status, data, cookie = self.http('POST', '/api/login', {'email': f'{role}@demo.test', 'password': DEMO_PASSWORD})
        self.assertEqual((status, data['user']['role']), (200, role))
        self.assertIn('HttpOnly', cookie)
        cookie = cookie.split(';', 1)[0]
        self.assertTrue(data['csrfToken'])
        self.csrf_tokens[cookie] = data['csrfToken']
        return cookie

    def test_search_gaps_resolve_after_an_editor_publishes_matching_content(self):
        reader, editor = self.login('reader'), self.login('editor')
        path = '/api/search-gaps'

        def search(q):
            return self.http('GET', '/api/articles?' + urlencode({'q': q}), cookie=reader)[1]

        self.assertEqual([item['id'] for item in search('вайфай')], [2])
        self.assertEqual(self.http('GET', path, cookie=reader)[0], 403)
        self.assertEqual(self.http('POST', path, {'query': 'вайфай'}, reader)[0], 409)
        self.assertEqual(search('принтер смужить'), [])
        for query in ('  ПРИНТЕР   смужить ', 'принтер смужить'):
            self.assertEqual(self.http('POST', path, {'query': query}, reader)[0], 201)
        gaps = self.http('GET', path, cookie=editor)[1]
        self.assertEqual([(item['query'], item['count']) for item in gaps], [('принтер смужить', 2)])
        self.assertEqual(set(gaps[0]), {'query', 'count', 'updated_at'})
        status, created, _ = self.http('POST', '/api/articles', {
            'title': 'Дефекти друку', 'body': '- [ ] Перевір пробний друк',
            'device': 'printer', 'model': 'LaserJet M404', 'symptoms': 'Смуги на папері',
        }, editor)
        self.assertEqual(status, 201)
        self.assertEqual([item['id'] for item in search('принтер смужить')], [created['id']])
        self.assertEqual([item['id'] for item in search('laserjet m404')], [created['id']])
        self.assertEqual(self.http('GET', path, cookie=editor)[1], [])

    def test_restore_text_creates_a_new_revision_and_keeps_other_fields(self):
        editor, reader = self.login('editor'), self.login('reader')
        path = '/api/articles/4'
        original = self.http('GET', path, cookie=reader)[1]
        self.http('PATCH', path + '/bookmark', {'saved': True}, reader)
        self.assertEqual(self.http('PATCH', path, {
            **original, 'title': 'Нова назва', 'body': '- [ ] Нова дія',
        }, editor)[0], 200)
        restore = {'version': 2, 'restore_version': 1}
        self.assertEqual(self.http('PATCH', path, restore, reader)[0], 403)
        self.assertEqual(self.http('PATCH', path, {**restore, 'version': 1}, editor)[0], 409)
        self.assertEqual(self.http('PATCH', path, {**restore, 'restore_version': True}, editor)[0], 400)
        status, saved, _ = self.http('PATCH', path, {**restore, 'body': 'Інший текст'}, editor)
        self.assertEqual((status, saved['version'], saved['title'], saved['body']),
                         (200, 3, 'Нова назва', original['body']))
        history = self.http('GET', path + '/versions', cookie=reader)[1]
        self.assertEqual([item['version'] for item in history], [3, 2, 1])
        self.assertEqual(history[1]['body'], '- [ ] Нова дія')
        self.assertEqual(self.http('GET', '/api/bookmark-updates', cookie=reader)[1][0]['version'], 3)

    def test_login_logout_and_direct_document(self):
        status, page, _ = self.http('GET', '/instructions/1')
        self.assertEqual(status, 200)
        self.assertNotIn('Налаштування принтера'.encode(), page)
        self.assertEqual(self.http('GET', '/api/articles/1')[0], 401)
        status, error, cookie = self.http('POST', '/api/login', {'email': 'reader@demo.test', 'password': 'wrong'})
        self.assertEqual((status, error['error'], cookie), (401, 'Неправильна пошта або пароль', ''))
        with connect(self.path) as db:
            event = db.execute('SELECT kind, user_id FROM audit_events').fetchone()
            self.assertEqual(tuple(event), ('login_failed', None))
        reader = self.login('reader')
        self.assertEqual(self.http('GET', '/api/articles/1', cookie=reader)[0], 200)
        self.assertEqual(self.http('POST', '/api/logout', {}, reader)[0], 200)
        self.assertEqual(self.http('GET', '/api/articles/1', cookie=reader)[0], 401)

    def test_csrf_protection(self):
        credentials = {'email': 'reader@demo.test', 'password': DEMO_PASSWORD}
        self.assertEqual(self.http('POST', '/api/login', credentials,
                                   extra_headers={'X-Techno-Request': ''})[0], 403)
        editor = self.login('editor')
        article = {'title': 'CSRF test', 'body': 'Test', 'category': 'Обладнання'}
        for headers in ({'X-CSRF-Token': ''}, {'X-CSRF-Token': 'wrong'},
                        {'Origin': 'https://other.example'}):
            self.assertEqual(self.http('POST', '/api/articles', article, editor, headers)[0], 403)
        reader = self.login('reader')
        self.assertEqual(self.http('POST', '/api/articles', article, editor,
                                   {'X-CSRF-Token': self.csrf_tokens[reader]})[0], 403)
        status, session, _ = self.http('GET', '/api/session', cookie=editor)
        self.assertEqual(status, 200)
        self.assertEqual(session['csrfToken'], self.csrf_tokens[editor])
        self.assertEqual(self.http('POST', '/api/articles', article, editor)[0], 201)

    def test_login_rate_limit(self):
        self.login_limiter = LoginLimiter(per_address=2)
        credentials = {'email': 'reader@demo.test', 'password': 'wrong'}
        for _ in range(2):
            self.assertEqual(self.http('POST', '/api/login', credentials)[0], 401)
        with self.response('POST', '/api/login', credentials) as response:
            self.assertEqual(response.status, 429)
            self.assertEqual(response.getheader('Retry-After'), '60')

    def test_https_mode_cookies_and_origin(self):
        self.public_origin = 'https://kb.example.com'
        self.assertFalse(self.http('GET', '/api/config')[1]['demoAccounts'])
        credentials = {'email': 'reader@demo.test', 'password': DEMO_PASSWORD}
        self.assertEqual(self.http('POST', '/api/login', credentials)[0], 403)
        status, session, cookie = self.http('POST', '/api/login', credentials,
                                            extra_headers={'Origin': self.public_origin})
        self.assertEqual(status, 200)
        self.assertIn('; Secure', cookie)
        self.assertIn('HttpOnly', cookie)
        self.assertIn('SameSite=Strict', cookie)
        cookie = cookie.split(';', 1)[0]
        self.csrf_tokens[cookie] = session['csrfToken']
        status, _, expired = self.http('POST', '/api/logout', {}, cookie, {'Origin': self.public_origin})
        self.assertEqual(status, 200)
        self.assertIn('; Secure', expired)
        self.assertIn('Max-Age=0', expired)

    def test_production_bootstrap(self):
        production_path = self.path.with_name('production.sqlite3')
        with self.assertRaises(ValueError):
            initialize(production_path, production=True)
        with self.assertRaises(ValueError):
            initialize(self.path, production=True)
        password = 'Unique-test-password-2026'
        initialize(production_path, production=True, admin_email='admin@example.org', admin_password=password)
        initialize(production_path, production=True)
        with connect(production_path) as db:
            users = db.execute('SELECT * FROM users').fetchall()
            self.assertEqual(len(users), 1)
            self.assertEqual((users[0]['email'], users[0]['role']), ('admin@example.org', 'admin'))
            self.assertTrue(verify_password(password, users[0]))
            self.assertEqual(db.execute('SELECT COUNT(*) FROM articles').fetchone()[0], 0)

    def test_public_origin_validation(self):
        self.assertEqual(https_origin('https://kb.example.com:443/'), 'https://kb.example.com')
        for value in ('http://kb.example.com', 'https://kb.example.com/path', 'https://user@kb.example.com'):
            with self.assertRaises(ValueError):
                https_origin(value)
        self.assertNotIn('; Secure', session_cookie('token', 60))

    def test_brand_asset_is_available_before_login(self):
        with self.response('GET', '/brand.svg') as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.getheader('Content-Type').split(';')[0], 'image/svg+xml')
            self.assertIn(b'<svg', response.read())
        with self.response('GET', '/brand.png') as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.getheader('Content-Type'), 'image/png')
            self.assertEqual(response.read(8), b'\x89PNG\r\n\x1a\n')

    def test_create_persists_and_reader_cannot_write(self):
        editor = self.login('editor')
        reader = self.login('reader')
        content = {'title': 'Пробний друк', 'body': 'Перевірити пробну сторінку', 'category': 'Обладнання'}
        self.assertEqual(self.http('POST', '/api/articles', content)[0], 401)
        self.assertEqual(self.http('POST', '/api/articles', content, reader)[0], 403)
        self.assertEqual(self.http('POST', '/api/articles', {**content, 'title': ' '}, editor)[0], 400)
        status, article, _ = self.http('POST', '/api/articles', content, editor)
        self.assertEqual(status, 201)
        initialize(self.path)
        self.assertEqual(self.http('GET', f"/api/articles/{article['id']}", cookie=reader)[1]['title'], 'Пробний друк')

    def test_learning_routes_preserve_order_and_keep_progress_private(self):
        editor = self.login('editor')
        reader = self.login('reader')
        path = '/api/learning-routes'
        draft = {'title': 'Перший день', 'summary': 'Дві інструкції для початку', 'steps': [3, 1]}
        self.assertEqual(self.http('POST', path, draft, reader)[0], 403)
        self.assertEqual(self.http('POST', path, {**draft, 'steps': [1, 1]}, editor)[0], 400)
        status, route, _ = self.http('POST', path, draft, editor)
        self.assertEqual(status, 201)
        route_path = f"{path}/{route['id']}"
        enrolled = self.http('GET', path, cookie=reader)[1][0]
        self.assertEqual([step['id'] for step in enrolled['steps']], [3, 1])
        self.assertEqual(self.http('PATCH', route_path + '/progress',
                                  {'articleId': 3, 'version': 1, 'done': True}, reader)[0], 200)
        reader = self.login('reader')
        self.assertTrue(self.http('GET', path, cookie=reader)[1][0]['steps'][0]['done'])
        self.assertFalse(self.http('GET', path, cookie=editor)[1][0]['steps'][0]['done'])
        self.assertEqual(self.http('PATCH', route_path, {**draft, 'steps': [1, 3], 'revision': 1}, editor)[0], 200)
        reordered = self.http('GET', path, cookie=reader)[1][0]
        self.assertEqual([(step['id'], step['done']) for step in reordered['steps']], [(1, False), (3, True)])
        self.assertEqual(self.http('PATCH', route_path, {**draft, 'revision': 1}, editor)[0], 409)
        updated_article = self.http('GET', '/api/articles/3', cookie=editor)[1]
        self.assertEqual(self.http('PATCH', '/api/articles/3', updated_article, editor)[0], 200)
        self.assertFalse(self.http('GET', path, cookie=reader)[1][0]['steps'][1]['done'])
        self.assertEqual(self.http('PATCH', route_path + '/progress',
                                  {'articleId': 3, 'version': 1, 'done': True}, reader)[0], 409)
        self.assertEqual(self.http('PATCH', '/api/articles/1/archive', {'archived': True}, editor)[0], 200)
        hidden = self.http('GET', path, cookie=reader)[1][0]['steps'][0]
        self.assertEqual((hidden['available'], hidden['title']), (False, ''))

    def test_feedback_review_and_updates_follow_the_current_revision(self):
        reader = self.login('reader')
        editor = self.login('editor')
        admin = self.login('admin')
        path = '/api/articles/1'

        def patch(action, data, cookie=reader):
            return self.http('PATCH', path + action, data, cookie)[0]

        def overview():
            rows = self.http('GET', '/api/overview', cookie=admin)[1]
            return next(item for item in rows if item['id'] == 1)

        self.assertEqual(self.http('GET', '/api/overview', cookie=reader)[0], 403)
        self.assertEqual(self.http('GET', '/api/bookmark-updates')[0], 401)
        self.assertEqual(patch('/review', {'version': 1, 'days': 30}), 403)
        self.assertEqual(patch('/review', {'version': 1, 'days': 31}, editor), 400)
        self.assertEqual(patch('/review', {'version': 1, 'days': 30}, editor), 200)
        self.assertTrue(overview()['valid_until'])
        self.assertEqual(patch('/vote', {'version': 1, 'helpful': 1}), 400)
        for answer in (False, True):
            self.assertEqual(patch('/vote', {'version': 1, 'helpful': answer}), 200)
        self.assertEqual(patch('/vote', {'version': 1, 'helpful': False}, editor), 200)
        self.assertEqual(self.http('POST', path + '/reports', {'message': 'Перевірити'}, reader)[0], 201)
        self.assertEqual((overview()['votes'], overview()['helpful'], overview()['open_reports']), (2, 1, 1))
        self.assertIs(self.http('GET', path, cookie=reader)[1]['helpful'], True)
        self.assertIsNone(self.http('GET', path, cookie=admin)[1]['helpful'])
        self.assertEqual(patch('/bookmark', {'saved': True}), 200)
        self.assertEqual(patch('', {'version': 1, 'title': 'Перевірка', 'body': 'Крок'}, editor), 200)
        self.assertEqual((overview()['votes'], overview()['valid_until']), (0, None))
        self.assertEqual(overview()['open_reports'], 1)
        for action in ('vote', 'review', 'seen'):
            self.assertEqual(patch('/' + action, {'version': 1}, editor), 409)
        updates = '/api/bookmark-updates'
        self.assertEqual(self.http('GET', updates, cookie=editor)[1], [])
        self.assertEqual(self.http('GET', updates, cookie=reader)[1][0]['seen_version'], 1)
        self.assertEqual(patch('/archive', {'archived': True}, editor), 200)
        self.assertEqual(self.http('GET', updates, cookie=reader)[1], [])
        self.assertEqual(patch('/archive', {'archived': False}, editor), 200)
        self.assertEqual(patch('/seen', {'version': 2}), 200)
        self.assertEqual(self.http('GET', updates, cookie=reader)[1], [])

    def test_upgrade_preserves_bookmarks_without_false_alerts(self):
        with connect(self.path) as db:
            db.execute('DROP TABLE bookmarks')
            db.execute('CREATE TABLE bookmarks(user_id INTEGER, article_id INTEGER, saved_at TEXT, PRIMARY KEY(user_id, article_id))')
            db.execute("INSERT INTO bookmarks VALUES (1, 1, '2026-01-01')")
            db.execute('UPDATE articles SET version = 3 WHERE id = 1')
        initialize(self.path)
        initialize(self.path)
        with connect(self.path) as db:
            self.assertEqual(tuple(db.execute('SELECT * FROM bookmarks').fetchone()), (1, 1, '2026-01-01', 3))

    def test_bookmarks_are_private_persistent_and_hide_archived_articles(self):
        reader = self.login('reader')
        editor = self.login('editor')
        path = '/api/articles/1/bookmark'
        saved = '/api/articles?saved=1'
        self.assertEqual(self.http('GET', saved, cookie=reader)[1], [])
        self.assertEqual(self.http('PATCH', path, {'saved': True})[0], 401)
        self.assertEqual(self.http('PATCH', path, {'saved': 'yes'}, reader)[0], 400)
        self.assertEqual(self.http('PATCH', path, {'saved': True}, reader)[:2], (200, {'saved': True}))
        self.assertEqual(self.http('PATCH', path, {'saved': True}, reader)[0], 200)
        self.assertEqual(self.http('GET', saved, cookie=editor)[1], [])
        self.assertFalse(self.http('GET', '/api/articles/1', cookie=editor)[1]['saved'])
        reader = self.login('reader')
        self.assertTrue(self.http('GET', '/api/articles/1', cookie=reader)[1]['saved'])
        self.assertEqual([a['id'] for a in self.http('GET', saved, cookie=reader)[1]], [1])
        self.assertEqual(self.http('GET', saved + '&q=not-matching', cookie=reader)[1], [])
        self.assertEqual(self.http('PATCH', '/api/articles/1/archive', {'archived': True}, editor)[0], 200)
        self.assertEqual(self.http('GET', saved, cookie=reader)[1], [])
        self.assertEqual(self.http('PATCH', '/api/articles/1/archive', {'archived': False}, editor)[0], 200)
        self.assertEqual([a['id'] for a in self.http('GET', saved, cookie=reader)[1]], [1])
        self.assertEqual(self.http('PATCH', path, {'saved': False}, reader)[0], 200)
        self.assertFalse(self.http('GET', '/api/articles/1', cookie=reader)[1]['saved'])
        self.assertEqual(self.http('GET', saved, cookie=reader)[1], [])

    def test_personal_checklist_can_resume_and_is_bound_to_the_article_version(self):
        editor = self.login('editor')
        reader = self.login('reader')
        document = {'title': 'Підготовка стенда', 'category': 'Обладнання',
                    'body': 'Перед початком\r\n- [ ] Підготуй станцію\r\n- [ ] Збережи звіт'}
        status, article, _ = self.http('POST', '/api/articles', document, editor)
        self.assertEqual(status, 201)
        path = f"/api/articles/{article['id']}"
        queue = '/api/checklists/in-progress'
        steps = self.http('GET', path, cookie=reader)[1]['checklist']
        self.assertEqual([(step['line'], step['done']) for step in steps], [(1, False), (2, False)])
        self.assertEqual(self.http('GET', queue, cookie=reader)[1], [])
        toggle = {'version': 1, 'line': 1, 'done': True}
        self.assertEqual(self.http('PATCH', path + '/checklist', {**toggle, 'line': 0}, reader)[0], 400)
        self.assertEqual(self.http('PATCH', path + '/checklist', toggle, reader)[0], 200)
        self.assertEqual(self.http('PATCH', path + '/checklist', toggle, reader)[0], 200)
        self.assertFalse(self.http('GET', path, cookie=editor)[1]['checklist'][0]['done'])
        self.assertEqual(self.http('GET', queue, cookie=editor)[1], [])
        # Another authenticated session for the same reader sees the saved progress.
        reader = self.login('reader')
        self.assertTrue(self.http('GET', path, cookie=reader)[1]['checklist'][0]['done'])
        self.assertEqual(self.http('GET', queue, cookie=reader)[1], [
            {'id': article['id'], 'title': document['title'], 'category': 'Обладнання', 'completed': 1, 'total': 2}])
        self.assertEqual(self.http('PATCH', path + '/checklist', {**toggle, 'line': 2}, reader)[0], 200)
        self.assertEqual(self.http('GET', queue, cookie=reader)[1], [])
        self.assertEqual(self.http('PATCH', path + '/checklist', {**toggle, 'line': 2, 'done': False}, reader)[0], 200)
        self.assertEqual(self.http('GET', queue, cookie=reader)[1][0]['completed'], 1)
        self.assertEqual(self.http('PATCH', path + '/archive', {'archived': True}, editor)[0], 200)
        self.assertEqual(self.http('GET', queue, cookie=reader)[1], [])
        self.assertEqual(self.http('PATCH', path + '/checklist', toggle, editor)[0], 409)
        self.assertEqual(self.http('PATCH', path + '/archive', {'archived': False}, editor)[0], 200)
        self.assertEqual(self.http('PATCH', path, {**document, 'body': '- [ ] Перевір нову версію', 'version': 1}, editor)[0], 200)
        self.assertEqual(self.http('PATCH', path + '/checklist', toggle, reader)[0], 409)
        self.assertFalse(self.http('GET', path, cookie=reader)[1]['checklist'][0]['done'])
        self.assertEqual(self.http('GET', queue, cookie=reader)[1], [])

    def test_search_case_category_and_no_matches(self):
        reader = self.login('reader')
        for query in ('принтер', 'ПРИНТЕР', 'драйвер'):
            status, articles, _ = self.http('GET', '/api/articles?' + urlencode({'q': query}), cookie=reader)
            self.assertEqual(status, 200)
            self.assertEqual([item['title'] for item in articles], ['Налаштування принтера'])
        for query in ({'q': 'документ-якого-немає'}, {'q': 'ПРИНТЕР', 'category': 'Мережі'}):
            self.assertEqual(self.http('GET', '/api/articles?' + urlencode(query), cookie=reader)[1], [])

    def test_diagnostics_model_matching_and_server_permissions(self):
        reader = self.login('reader')
        editor = self.login('editor')
        issue = {'device': 'printer', 'model': 'PR-80', 'symptom': 'Принтер не друкує'}
        self.assertEqual(self.http('POST', '/api/diagnose', issue)[0], 401)
        self.assertEqual(self.http('POST', '/api/diagnose', {**issue, 'device': []}, reader)[0], 400)
        self.assertEqual(self.http('POST', '/api/diagnose', {**issue, 'symptom': ' '}, reader)[0], 400)
        article = {'title': 'Перевірка PR-80', 'body': 'Перевір папір. Виконай пробний друк.',
                   'category': 'Обладнання', 'device': 'printer', 'model': 'PR-80, PR-81',
                   'symptoms': 'не друкує, немає паперу'}
        self.assertEqual(self.http('POST', '/api/articles', article, reader)[0], 403)
        status, saved, _ = self.http('POST', '/api/articles', article, editor)
        self.assertEqual(status, 201)
        diagnose = lambda data: self.http('POST', '/api/diagnose', data, reader)[1]['matches']
        matches = diagnose(issue)
        self.assertEqual(matches[0]['id'], saved['id'])
        self.assertTrue(matches[0]['modelMatched'])
        self.assertTrue(any('Модель збігається' in reason for reason in matches[0]['reasons']))
        for model in ('', 'PR-99'):
            self.assertNotIn(saved['id'], [row['id'] for row in diagnose({**issue, 'model': model})])
        self.assertEqual(diagnose({**issue, 'symptom': 'зебра-невідома-помилка'}), [])
        self.assertNotIn(saved['id'], [row['id'] for row in diagnose({**issue, 'device': 'network'})])
        path = f"/api/articles/{saved['id']}"
        # Earlier clients can edit the text without sending the new applicability fields.
        change = {key: saved[key] for key in ('title', 'category', 'keywords', 'body', 'version')}
        revised = self.http('PATCH', path, change, editor)[1]
        self.assertEqual(revised['model'], 'PR-80, PR-81')
        revised['model'] = 'PR-90'
        self.assertEqual(self.http('PATCH', path, revised, editor)[0], 200)
        versions = self.http('GET', path + '/versions', cookie=reader)[1]
        self.assertEqual([row['model'] for row in versions], ['PR-90', 'PR-80, PR-81', 'PR-80, PR-81'])
        self.http('PATCH', path + '/archive', {'archived': True}, editor)
        archived_matches = self.http('POST', '/api/diagnose', {**issue, 'model': 'PR-90'}, editor)[1]['matches']
        self.assertNotIn(saved['id'], [row['id'] for row in archived_matches])

    def test_diagnostics_migration_keeps_existing_content_and_versions(self):
        with connect(self.path) as db:
            initial = [tuple(row) for row in db.execute('SELECT id, title, body FROM articles')]
            for table in ('articles', 'versions'):
                for column in ('device', 'model', 'symptoms'):
                    db.execute(f'ALTER TABLE {table} DROP COLUMN {column}')
        initialize(self.path)
        initialize(self.path)
        with connect(self.path) as db:
            self.assertEqual(initial, [tuple(row) for row in db.execute('SELECT id, title, body FROM articles')])
            self.assertTrue(all(row['model'] == '' for row in db.execute('SELECT model FROM versions')))
        reader = self.login('reader')
        issue = {'device': 'printer', 'model': '', 'symptom': 'не друкує'}
        matches = self.http('POST', '/api/diagnose', issue, reader)[1]['matches']
        self.assertIn('Налаштування принтера', [row['title'] for row in matches])

    def test_versions_reports_archive_and_role_revocation(self):
        editor = self.login('editor')
        reader = self.login('reader')
        administrator = self.login('admin')
        path = '/api/articles/1'
        initial = self.http('GET', path, cookie=editor)[1]
        change = {**initial, 'body': 'Оновлений текст'}
        self.assertEqual(self.http('PATCH', path, change, reader)[0], 403)
        self.assertEqual(self.http('PATCH', path, change, editor)[1]['version'], 2)
        self.assertEqual(self.http('PATCH', path, change, editor)[0], 409)
        versions = self.http('GET', path + '/versions', cookie=reader)[1]
        self.assertEqual([version['body'] for version in versions], ['Оновлений текст', initial['body']])
        self.assertEqual(self.http('POST', path + '/reports', {'message': 'Уточнити другий крок'}, reader)[0], 201)
        self.assertEqual(self.http('GET', '/api/reports', cookie=reader)[0], 403)
        report = self.http('GET', '/api/reports', cookie=editor)[1][0]
        self.assertEqual(report['message'], 'Уточнити другий крок')
        self.assertEqual(self.http('PATCH', f"/api/reports/{report['id']}", {}, editor)[0], 200)
        self.assertEqual(self.http('PATCH', path + '/archive', {'archived': True}, editor)[0], 200)
        self.assertEqual(self.http('GET', path, cookie=reader)[0], 404)
        self.assertEqual(self.http('GET', '/api/articles?archived=1', cookie=reader)[0], 403)
        self.assertEqual(self.http('PATCH', path + '/archive', {'archived': False}, editor)[0], 200)
        users = self.http('GET', '/api/users', cookie=administrator)[1]
        editor_id = next(user['id'] for user in users if user['role'] == 'editor')
        self.assertEqual(self.http('PATCH', f'/api/users/{editor_id}', {'role': 'reader'}, administrator)[0], 200)
        self.assertEqual(self.http('PATCH', path, {**change, 'version': 2}, editor)[0], 403)
