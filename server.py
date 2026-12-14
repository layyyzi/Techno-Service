import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import webbrowser
from collections import deque
from dataclasses import dataclass
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import parse_qs, urlsplit

from database import CATEGORIES, DEVICES, ROLES, connect, hash_password, initialize, log_event, save_version, verify_password
from diagnostics import article_matches, normalize, recommend


ROOT = Path(__file__).resolve().parent
SESSION_SECONDS = 8 * 3600
INVITATION_SECONDS = 48 * 3600
COOKIE = 'knowledge_session'
STATIC = {'/': ('index.html', 'text/html'), '/app.js': ('app.js', 'text/javascript'),
          '/brand.svg': ('brand.svg', 'image/svg+xml'),
          '/ridge.svg': ('ridge.svg', 'image/svg+xml'),
          '/style.css': ('style.css', 'text/css'), '/brand.png': ('brand.png', 'image/png')}
ARTICLE_FIELDS = '''a.id, a.title, a.category, a.keywords, a.body, a.device, a.model, a.symptoms, a.version, a.archived,
                    a.updated_at, u.name AS author, r.valid_until, reviewer.name AS reviewer
                    FROM articles a JOIN users u ON u.id = a.author_id
                    LEFT JOIN article_reviews r ON r.article_id = a.id AND r.version = a.version
                    LEFT JOIN users reviewer ON reviewer.id = r.reviewer_id'''


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def required_text(data, key, label, limit, optional=False, trim=True):
    value = data.get(key, '')
    if not isinstance(value, str):
        raise ApiError(400, f'Поле «{label}» має містити текст.')
    if trim:
        value = value.strip()
    if not optional and not value:
        raise ApiError(400, f'Заповни поле «{label}».')
    if len(value) > limit:
        raise ApiError(400, f'Поле «{label}» має містити до {limit} символів.')
    return value


def checklist_steps(body):
    steps = []
    for line_number, line in enumerate(body.split('\n')):
        match = re.fullmatch(r'[ \t]*-[ \t]+\[ \][ \t]+(.+)', line.rstrip('\r'))
        if match and (text := match[1].strip()):
            steps.append({'line': line_number, 'text': text})
    return steps


def article_checklist(db, article, user_id):
    steps = checklist_steps(article['body'])
    if steps:
        rows = db.execute('''SELECT step FROM checklist_progress
                             WHERE user_id = ? AND article_id = ? AND version = ?''',
                          (user_id, article['id'], article['version']))
        completed = {row['step'] for row in rows}
        for step in steps:
            step['done'] = step['line'] in completed
    return steps


def in_progress_checklists(db, user_id):
    rows = db.execute('''SELECT a.id, a.title, a.category, a.body, COUNT(*) AS completed
                         FROM checklist_progress p JOIN articles a ON a.id = p.article_id
                         WHERE p.user_id = ? AND a.archived = 0 AND p.version = a.version
                         GROUP BY a.id ORDER BY MAX(p.updated_at) DESC, a.id DESC''', (user_id,))
    result = []
    for row in rows:
        total = len(checklist_steps(row['body']))
        if 0 < row['completed'] < total:
            result.append({'id': row['id'], 'title': row['title'], 'category': row['category'],
                           'completed': row['completed'], 'total': total})
            if len(result) == 8:
                break
    return result


def learning_route_payload(db, user_id):
    routes = {row['id']: {**dict(row), 'steps': []}
              for row in db.execute('SELECT id, title, summary, revision FROM learning_routes ORDER BY id DESC')}
    rows = db.execute('''SELECT s.route_id, a.id, a.title, a.archived, a.version,
                                (p.article_version = a.version) AS done
                         FROM learning_route_steps s JOIN articles a ON a.id = s.article_id
                         LEFT JOIN learning_route_progress p ON p.route_id = s.route_id
                             AND p.article_id = s.article_id AND p.user_id = ?
                         ORDER BY s.route_id, s.position''', (user_id,))
    for row in rows:
        route = routes[row['route_id']]
        available = not row['archived']
        route['steps'].append({'id': row['id'], 'title': row['title'] if available else '',
                               'version': row['version'] if available else None,
                               'available': available, 'done': available and bool(row['done'])})
    return list(routes.values())


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session_cookie(token, max_age, secure=False):
    value = f'{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}'
    return value + ('; Secure' if secure else '')


def https_origin(value):
    if not value:
        return ''
    parsed = urlsplit(value)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username is not None
            or parsed.password is not None or parsed.path not in ('', '/')
            or parsed.query or parsed.fragment
            or not re.fullmatch(r'[a-zA-Z0-9.-]+', parsed.hostname)):
        raise ValueError('TECHNO_PUBLIC_URL must be an HTTPS origin, e.g. https://kb.example.com')
    port = parsed.port
    return 'https://' + parsed.hostname + (f':{port}' if port not in (None, 443) else '')


def csrf_token(token):
    # Domain separation: never expose the stored session-token hash.
    return hashlib.sha256(('csrf:' + token).encode()).hexdigest()


class LoginLimiter:
    """Bounded rolling window for a single server process."""
    def __init__(self, window=60, per_address=10, total=120):
        self.window = window
        self.per_address = per_address
        self.total = total
        self.attempts = deque()
        self.lock = Lock()

    def allow(self, address):
        now = time.monotonic()
        with self.lock:
            while self.attempts and self.attempts[0][0] <= now - self.window:
                self.attempts.popleft()
            if len(self.attempts) >= self.total:
                return False
            if sum(ip == address for _, ip in self.attempts) >= self.per_address:
                return False
            self.attempts.append((now, address))
            return True


@dataclass(frozen=True)
class CompanyWorkspace:
    origin: str
    name: str
    database_path: Path
    categories: tuple[str, ...]


def load_company_workspaces(config_path, primary_origin, primary_db):
    """Read the operator's allowlist before initializing any company database."""
    if not config_path:
        return []
    if not primary_origin:
        raise ValueError('TECHNO_COMPANIES_FILE requires a primary HTTPS origin')
    with Path(config_path).open(encoding='utf-8-sig') as source:
        entries = json.load(source)
    if not isinstance(entries, list):
        raise ValueError('Company configuration must be a JSON array')
    hosts = {urlsplit(primary_origin).hostname.rstrip('.')}
    paths = {primary_db.resolve()}
    inodes = set()

    def remember_inode(path):
        if path.exists():
            info = path.stat()
            key = (info.st_dev, info.st_ino)
            if key in inodes:
                raise ValueError('Each company must use a different SQLite file')
            inodes.add(key)

    remember_inode(primary_db)
    result = []
    required = {'name', 'origin', 'database', 'admin_email', 'admin_password_env'}
    for index, entry in enumerate(entries, start=1):
        if (not isinstance(entry, dict) or not required <= entry.keys() <= required | {'categories'}
                or any(not isinstance(entry[key], str) for key in required)):
            raise ValueError(f'Invalid company record #{index}')
        name = entry['name'].strip()
        origin = https_origin(entry['origin'])
        hostname = urlsplit(origin).hostname
        # Cookies are scoped by hostname, not by port.
        if not name or len(name) > 80 or not hostname or hostname.rstrip('.') in hosts or hostname.endswith('.'):
            raise ValueError(f'Company #{index} needs a distinct HTTPS hostname and a name of up to 80 characters')
        raw_path = Path(entry['database'])
        if not raw_path.is_absolute() or raw_path.suffix != '.sqlite3':
            raise ValueError(f'Company #{index} needs an absolute .sqlite3 path')
        path = raw_path.resolve()
        if path in paths or (path.exists() and not path.is_file()):
            raise ValueError('Each company must use a different SQLite file')
        env_name = entry['admin_password_env']
        if not re.fullmatch(r'[A-Z_][A-Z0-9_]*', env_name):
            raise ValueError(f'Invalid admin password variable for company #{index}')
        categories = entry.get('categories', [])
        if (not isinstance(categories, list) or len(categories) > 25
                or any(not isinstance(value, str) or not 1 <= len(value.strip()) <= 60 for value in categories)):
            raise ValueError(f'Invalid additional categories for company #{index}')
        categories = tuple(dict.fromkeys([*CATEGORIES, *(value.strip() for value in categories)]))
        remember_inode(path)
        hosts.add(hostname)
        paths.add(path)
        result.append((CompanyWorkspace(origin, name, path, categories), entry['admin_email'], os.environ.get(env_name, '')))
    return result


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, payload, content_type='application/json', cookie=None):
        if content_type == 'application/json':
            payload = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        if content_type.startswith('text/') or content_type == 'application/json':
            content_type += '; charset=utf-8'
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(payload)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        if self.public_origin:
            self.send_header('Strict-Transport-Security', 'max-age=31536000')
        if status == 429:
            self.send_header('Retry-After', str(self.login_limiter.window))
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.end_headers()
        self.wfile.write(payload)

    def session_token(self):
        cookie = SimpleCookie()
        try:
            cookie.load(self.headers.get('Cookie', ''))
            return cookie[COOKIE].value if COOKIE in cookie else ''
        except CookieError:
            return ''

    def request_data(self):
        if self.headers.get_content_type() != 'application/json':
            raise ApiError(415, 'Запит має бути у форматі JSON.')
        try:
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size <= 128_000:
                raise ApiError(400, 'Некоректний розмір запиту.')
            data = json.loads(self.rfile.read(size).decode('utf-8'))
            if isinstance(data, dict):
                return data
        except (UnicodeError, ValueError):
            pass
        raise ApiError(400, 'Некоректний формат запиту.')

    def handle_request(self):
        self.public_origin = self.server.public_origin
        self.login_limiter = self.server.login_limiter
        self.company_name = ''
        self.categories = CATEGORIES
        try:
            url = urlsplit(self.path)
            path = url.path
            hosts = self.headers.get_all('Host', [])
            if len(hosts) != 1:
                raise ApiError(403, 'Ця адреса недоступна.')
            host = hosts[0].lower()
            company = self.server.company_workspaces.get(host)
            if company:
                workspace, self.login_limiter = company
                self.public_origin = workspace.origin
                self.company_name = workspace.name
                self.categories = workspace.categories
                database_path = workspace.database_path
            elif host in self.server.allowed_hosts:
                database_path = self.server.database_path
            else:
                raise ApiError(403, 'Ця адреса недоступна.')
            if self.command in ('POST', 'PATCH'):
                origin = self.headers.get('Origin')
                expected_origin = self.public_origin or f'http://{host}'
                if (self.public_origin and origin != expected_origin) or (origin and origin != expected_origin):
                    raise ApiError(403, 'Запит з іншого сайту відхилено.')
                if self.headers.get('X-Techno-Request') != '1':
                    raise ApiError(403, 'Запит не пройшов перевірку безпеки.')
            if self.command == 'GET' and (path in STATIC or re.fullmatch(r'/instructions/\d+', path)):
                file, content_type = STATIC.get(path, STATIC['/'])
                self.respond(200, (ROOT / 'public' / file).read_bytes(), content_type)
                return
            if not path.startswith('/api/'):
                raise ApiError(404, 'Сторінку не знайдено.')
            data = self.request_data() if self.command in ('POST', 'PATCH') else {}
            if path == '/api/login' and self.command == 'POST':
                if not self.login_limiter.allow(self.client_address[0]):
                    raise ApiError(429, 'Забагато спроб входу. Спробуй через хвилину.')
            with connect(database_path) as db:
                if self.command in ('POST', 'PATCH'):
                    db.execute('BEGIN IMMEDIATE')
                status, payload, cookie = self.dispatch(db, path, parse_qs(url.query), data)
            self.respond(status, payload, cookie=cookie)
        except ApiError as error:
            self.respond(error.status, {'error': error.message})
        except sqlite3.Error:
            self.log_error('Database operation failed')
            self.respond(503, {'error': 'База даних тимчасово недоступна. Спробуй ще раз.'})

    do_GET = handle_request
    do_POST = handle_request
    do_PATCH = handle_request

    def dispatch(self, db, path, query, data):
        method = self.command
        session = self.session_token()
        if path == '/api/config' and method == 'GET':
            config = {'demoAccounts': not bool(self.public_origin)}
            if self.company_name:
                config['workspaceName'] = self.company_name
            return 200, config, None
        if path == '/api/login' and method == 'POST':
            return self.login(db, data, session)

        if path == '/api/invitations/accept' and method == 'POST' and self.public_origin:
            return self.accept_invitation(db, data)
        user = db.execute('''SELECT u.id, u.email, u.name, u.role FROM users u
                             JOIN sessions s ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?''',
                          (token_hash(session), int(time.time()))).fetchone()
        if not user:
            raise ApiError(401, 'Увійди, щоб отримати доступ.')
        if method in ('POST', 'PATCH'):
            supplied = self.headers.get('X-CSRF-Token', '')
            if not hmac.compare_digest(supplied.encode(), csrf_token(session).encode()):
                raise ApiError(403, 'Недійсний захисний токен. Онови сторінку.')
        can_edit = user['role'] in ('admin', 'editor')

        if path == '/api/logout' and method == 'POST':
            db.execute('DELETE FROM sessions WHERE token_hash = ?', (token_hash(session),))
            return 200, {'ok': True}, session_cookie('', 0, bool(self.public_origin))
        if path == '/api/session' and method == 'GET':
            return 200, {'user': dict(user), 'categories': self.categories, 'devices': DEVICES,
                         'csrfToken': csrf_token(session)}, None
        if path == '/api/bookmark-updates' and method == 'GET':
            rows = db.execute('''SELECT a.id, a.title, a.version, a.updated_at, b.seen_version FROM bookmarks b
                                 JOIN articles a ON a.id = b.article_id
                                 WHERE b.user_id = ? AND a.archived = 0 AND a.version > b.seen_version
                                 ORDER BY a.updated_at DESC, a.id DESC''', (user['id'],))
            return 200, [dict(row) for row in rows], None
        if path == '/api/search-gaps':
            if method == 'GET':
                self.require_editor(can_edit)
            if method in ('GET', 'POST'):
                return self.search_gaps(db, method, data)
        if path == '/api/overview' and method == 'GET':
            self.require_editor(can_edit)
            rows = db.execute('''SELECT a.id, a.title, a.category, a.version, r.valid_until,
                                    COUNT(v.user_id) AS votes, COALESCE(SUM(v.helpful), 0) AS helpful,
                                    COALESCE(p.open_reports, 0) AS open_reports
                                 FROM articles a
                                 LEFT JOIN article_reviews r ON r.article_id = a.id AND r.version = a.version
                                 LEFT JOIN article_votes v ON v.article_id = a.id AND v.version = a.version
                                 LEFT JOIN (SELECT article_id, COUNT(*) AS open_reports FROM reports
                                            WHERE resolved = 0 GROUP BY article_id) p ON p.article_id = a.id
                                 WHERE a.archived = 0 GROUP BY a.id ORDER BY a.updated_at, a.id''')
            return 200, [dict(row) for row in rows], None
        if path == '/api/diagnose' and method == 'POST':
            device = data.get('device')
            if not isinstance(device, str) or device not in DEVICES:
                raise ApiError(400, 'Обери тип обладнання.')
            model = required_text(data, 'model', 'Модель', 160, optional=True)
            symptom = required_text(data, 'symptom', 'Опис проблеми', 1000)
            articles = db.execute(f'SELECT {ARTICLE_FIELDS} WHERE a.archived = 0').fetchall()
            return 200, {'matches': recommend([dict(row) for row in articles], device, model, symptom)}, None
        if path == '/api/learning-routes' and method == 'GET':
            return 200, learning_route_payload(db, user['id']), None
        if path == '/api/learning-routes' and method == 'POST':
            self.require_editor(can_edit)
            return self.save_learning_route(db, data)
        route = re.fullmatch(r'/api/learning-routes/(\d{1,15})(/progress)?', path)
        if route and method == 'PATCH':
            route_id = int(route[1])
            if route[2]:
                return self.mark_learning_step(db, route_id, user['id'], data)
            self.require_editor(can_edit)
            return self.save_learning_route(db, data, route_id)
        if path == '/api/checklists/in-progress' and method == 'GET':
            return 200, in_progress_checklists(db, user['id']), None
        if path == '/api/articles':
            if method == 'GET':
                archived = query.get('archived', ['0'])[0] == '1'
                if archived and not can_edit:
                    raise ApiError(403, 'Архів доступний редактору й адміністратору.')
                return 200, self.list_articles(db, query, archived, user['id']), None
            if method == 'POST':
                self.require_editor(can_edit)
                fields = self.article_fields(data)
                row = db.execute('''INSERT INTO articles (title, category, keywords, body, device, model, symptoms, author_id)
                                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)''', (*fields, user['id']))
                save_version(db, row.lastrowid, user['id'])
                return 201, self.get_article(db, row.lastrowid, can_edit), None

        article_route = re.fullmatch(r'/api/articles/(\d{1,15})(?:/(versions|archive|reports|checklist|bookmark|seen|vote|review))?', path)
        if article_route:
            article_id, action = article_route.groups()
            article_id = int(article_id)
            article = self.get_article(db, article_id, can_edit)
            result = self.article_action(db, article_id, action, article, user, can_edit, data)
            if result:
                return result

        if path == '/api/reports' and method == 'GET':
            self.require_editor(can_edit)
            rows = db.execute('''SELECT r.id, r.article_id, a.title, r.message, r.created_at, r.resolved,
                                 u.name FROM reports r JOIN articles a ON a.id = r.article_id
                                 JOIN users u ON u.id = r.user_id ORDER BY r.resolved, r.id DESC''')
            return 200, [dict(row) for row in rows], None
        report_route = re.fullmatch(r'/api/reports/(\d{1,15})', path)
        if report_route and method == 'PATCH':
            self.require_editor(can_edit)
            row = db.execute('UPDATE reports SET resolved = 1 WHERE id = ?', (int(report_route[1]),))
            if not row.rowcount:
                raise ApiError(404, 'Повідомлення не знайдено.')
            return 200, {'ok': True}, None

        if self.public_origin and (path == '/api/invitations' or re.fullmatch(r'/api/invitations/\d{1,15}', path)):
            if user['role'] != 'admin':
                raise ApiError(403, 'Ця дія доступна адміністратору.')
            return self.manage_invitations(db, path, method, data, user['id'])
        user_route = re.fullmatch(r'/api/users/(\d{1,15})', path)
        if path == '/api/users' or user_route:
            if user['role'] != 'admin':
                raise ApiError(403, 'Ця дія доступна адміністратору.')
            if path == '/api/users' and method == 'GET':
                rows = db.execute('SELECT id, name, email, role FROM users ORDER BY id')
                return 200, [dict(row) for row in rows], None
            if user_route and method == 'PATCH':
                return self.change_role(db, int(user_route[1]), user, data)
        raise ApiError(404, 'Ресурс не знайдено.')

    @staticmethod
    def save_learning_route(db, data, route_id=None):
        title = required_text(data, 'title', 'Назва', 120)
        summary = required_text(data, 'summary', 'Опис', 500, optional=True)
        steps = data.get('steps')
        if (not isinstance(steps, list) or not 1 <= len(steps) <= 20
                or any(type(step) is not int or not 1 <= step < 10**15 for step in steps)
                or len(set(steps)) != len(steps)):
            raise ApiError(400, 'Додай від 1 до 20 різних інструкцій.')
        markers = ','.join('?' for _ in steps)
        count = db.execute(f'SELECT COUNT(*) FROM articles WHERE archived = 0 AND id IN ({markers})',
                           steps).fetchone()[0]
        if count != len(steps):
            raise ApiError(400, 'Обирай тільки доступні інструкції з цього простору.')
        if route_id is None:
            row = db.execute('INSERT INTO learning_routes (title, summary) VALUES (?, ?)', (title, summary))
            route_id = row.lastrowid
            status = 201
        else:
            row = db.execute('SELECT revision FROM learning_routes WHERE id = ?', (route_id,)).fetchone()
            if row is None:
                raise ApiError(404, 'Маршрут не знайдено.')
            if type(data.get('revision')) is not int or row['revision'] != data['revision']:
                raise ApiError(409, 'Маршрут уже змінено. Відкрий актуальну версію.')
            db.execute('UPDATE learning_routes SET title = ?, summary = ?, revision = revision + 1 WHERE id = ?',
                       (title, summary, route_id))
            db.execute(f'DELETE FROM learning_route_steps WHERE route_id = ? AND article_id NOT IN ({markers})',
                       (route_id, *steps))
            status = 200
        db.executemany('''INSERT INTO learning_route_steps (route_id, article_id, position) VALUES (?, ?, ?)
                          ON CONFLICT (route_id, article_id) DO UPDATE SET position = excluded.position''',
                       ((route_id, article_id, position) for position, article_id in enumerate(steps)))
        return status, {'id': route_id}, None

    @staticmethod
    def mark_learning_step(db, route_id, user_id, data):
        article_id, version, done = data.get('articleId'), data.get('version'), data.get('done')
        if (type(article_id) is not int or not 1 <= article_id < 10**15
                or type(version) is not int or type(done) is not bool):
            raise ApiError(400, 'Перевір крок і стан виконання.')
        step = db.execute('''SELECT a.version, a.archived FROM articles a
                             JOIN learning_route_steps s ON s.article_id = a.id
                             WHERE s.route_id = ? AND a.id = ?''', (route_id, article_id)).fetchone()
        if not step or step['archived'] or step['version'] != version:
            raise ApiError(409, 'Крок змінився або недоступний. Відкрий маршрут знову.')
        key = (user_id, route_id, article_id)
        if done:
            db.execute('''INSERT INTO learning_route_progress (user_id, route_id, article_id, article_version)
                          VALUES (?, ?, ?, ?) ON CONFLICT (user_id, route_id, article_id)
                          DO UPDATE SET article_version = excluded.article_version''', (*key, version))
        else:
            db.execute('DELETE FROM learning_route_progress WHERE user_id = ? AND route_id = ? AND article_id = ?', key)
        return 200, {'done': done}, None

    @staticmethod
    def manage_invitations(db, path, method, data, admin_id):
        now = int(time.time())
        if path == '/api/invitations' and method == 'GET':
            rows = db.execute('SELECT id, email, role, expires FROM invitations WHERE expires > ? ORDER BY id DESC',
                              (now,))
            return 200, [dict(row) for row in rows], None
        if path == '/api/invitations' and method == 'POST':
            email = required_text(data, 'email', 'Електронна пошта', 254).lower()
            if (not re.fullmatch(r'[^@\s]+@[^@\s]+', email) or email.endswith('@demo.test')):
                raise ApiError(400, 'Укажи робочу електронну пошту.')
            role = data.get('role')
            if role not in ('editor', 'reader'):
                raise ApiError(400, 'Обери роль читача або редактора.')
            if db.execute('SELECT 1 FROM users WHERE email = ?', (email,)).fetchone():
                raise ApiError(409, 'Обліковий запис із цією поштою вже існує.')
            token = secrets.token_urlsafe(32)
            db.execute('DELETE FROM invitations WHERE expires <= ? OR email = ?', (now, email))
            expires = now + INVITATION_SECONDS
            db.execute('INSERT INTO invitations (email, role, token_hash, expires) VALUES (?, ?, ?, ?)',
                       (email, role, token_hash(token), expires))
            log_event(db, 'invitation_created', admin_id)
            return 201, {'token': token, 'expires': expires}, None
        if path != '/api/invitations' and method == 'PATCH':
            invitation_id = int(path.rsplit('/', 1)[1])
            removed = db.execute('DELETE FROM invitations WHERE id = ? AND expires > ?', (invitation_id, now))
            if not removed.rowcount:
                raise ApiError(404, 'Активного запрошення не знайдено.')
            log_event(db, 'invitation_revoked', admin_id)
            return 200, {'ok': True}, None
        raise ApiError(404, 'Ресурс не знайдено.')

    @staticmethod
    def accept_invitation(db, data):
        token = data.get('token')
        message = 'Запрошення недійсне. Попроси адміністратора надіслати нове.'
        if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
            raise ApiError(404, message)
        invite = db.execute('SELECT id, email, role FROM invitations WHERE token_hash = ? AND expires > ?',
                            (token_hash(token), int(time.time()))).fetchone()
        if not invite:
            raise ApiError(404, message)
        name = required_text(data, 'name', 'Ім’я', 100)
        password = required_text(data, 'password', 'Пароль', 128, trim=False)
        if len(password) < 16 or not password.strip():
            raise ApiError(400, 'Пароль має містити щонайменше 16 символів.')
        if db.execute('SELECT 1 FROM users WHERE email = ?', (invite['email'],)).fetchone():
            raise ApiError(409, 'Обліковий запис із цією поштою вже існує.')
        salt = secrets.token_bytes(16)
        user = db.execute('INSERT INTO users (email, name, role, salt, password_hash) VALUES (?, ?, ?, ?, ?)',
                          (invite['email'], name, invite['role'], salt, hash_password(password, salt)))
        # Both writes commit together in the request transaction.
        db.execute('DELETE FROM invitations WHERE id = ?', (invite['id'],))
        log_event(db, 'invitation_accepted', user.lastrowid)
        return 201, {'email': invite['email']}, None

    def login(self, db, data, old_token):
        email = required_text(data, 'email', 'Електронна пошта', 254).lower()
        password = required_text(data, 'password', 'Пароль', 128, trim=False)
        user = db.execute('SELECT * FROM users WHERE email = ?', (email,)).fetchone()
        if not verify_password(password, user):
            log_event(db, 'login_failed')
            return 401, {'error': 'Неправильна пошта або пароль'}, None
        now = int(time.time())
        token = secrets.token_urlsafe(32)
        db.execute('DELETE FROM sessions WHERE expires <= ? OR token_hash = ?', (now, token_hash(old_token)))
        db.execute('INSERT INTO sessions VALUES (?, ?, ?)', (token_hash(token), user['id'], now + SESSION_SECONDS))
        log_event(db, 'login_ok', user['id'])
        public_user = {key: user[key] for key in ('id', 'email', 'name', 'role')}
        return 200, {'user': public_user, 'categories': self.categories, 'devices': DEVICES,
                     'csrfToken': csrf_token(token)}, session_cookie(token, SESSION_SECONDS, bool(self.public_origin))

    @staticmethod
    def require_editor(can_edit):
        if not can_edit:
            raise ApiError(403, 'Ця дія доступна редактору й адміністратору.')

    @staticmethod
    def get_article(db, article_id, can_edit):
        row = db.execute(f'SELECT {ARTICLE_FIELDS} WHERE a.id = ?', (article_id,)).fetchone()
        if not row or (row['archived'] and not can_edit):
            raise ApiError(404, 'Інструкцію не знайдено.')
        return dict(row)

    @staticmethod
    def search_gaps(db, method, data):
        fields = 'title, keywords, body, device, model, symptoms'
        articles = db.execute(f'SELECT {fields} FROM articles WHERE archived = 0').fetchall()
        if method == 'POST':
            query = ' '.join(normalize(required_text(data, 'query', 'Запит', 150)).split())
            if not 3 <= len(query) <= 150:
                raise ApiError(400, 'Введи від 3 до 150 символів.')
            if any(article_matches(article, query.split()) for article in articles):
                raise ApiError(409, 'За цим запитом уже є інструкції. Повтори пошук.')
            db.execute('''INSERT INTO search_gaps (query) VALUES (?)
                          ON CONFLICT (query) DO UPDATE SET
                          count = CASE WHEN updated_at < datetime('now', '-90 days') THEN 1 ELSE count + 1 END,
                          updated_at = CURRENT_TIMESTAMP''', (query,))
            db.execute('''DELETE FROM search_gaps WHERE updated_at < datetime('now', '-90 days')
                          OR query NOT IN (SELECT query FROM search_gaps ORDER BY updated_at DESC, rowid DESC LIMIT 200)''')
            return 201, {'ok': True}, None
        rows = db.execute('''SELECT query, count, updated_at FROM search_gaps
                             WHERE updated_at >= datetime('now', '-90 days') ORDER BY count DESC, updated_at DESC, rowid DESC''')
        result = []
        for row in rows:
            if not any(article_matches(article, row['query'].split()) for article in articles):
                result.append(dict(row))
                if len(result) == 10:
                    break
        return 200, result, None

    @staticmethod
    def list_articles(db, query, archived, user_id):
        category = query.get('category', [''])[0]
        terms = normalize(query.get('q', [''])[0]).split()
        only_saved = not archived and query.get('saved', ['0'])[0] == '1'
        rows = db.execute(f'''SELECT a.*, (b.article_id IS NOT NULL) AS saved, b.seen_version
                              FROM (SELECT {ARTICLE_FIELDS}) AS a
                              LEFT JOIN bookmarks b ON b.article_id = a.id AND b.user_id = ?
                              WHERE a.archived = ? AND (? = '' OR a.category = ?)
                                  AND (? = 0 OR b.article_id IS NOT NULL)
                              ORDER BY CASE WHEN ? THEN b.saved_at ELSE a.updated_at END DESC,
                                       CASE WHEN ? THEN b.rowid ELSE a.id END DESC''',
                          (user_id, int(archived), category, category, only_saved, only_saved, only_saved))
        result = []
        for row in rows:
            if article_matches(row, terms):
                article = dict(row)
                article['saved'] = bool(article['saved'])
                article['excerpt'] = ' '.join(article.pop('body').split())[:170]
                result.append(article)
        return result

    def article_fields(self, data, previous=None):
        title = required_text(data, 'title', 'Назва', 140)
        body = required_text(data, 'body', 'Текст інструкції', 15_000)
        if len(checklist_steps(body)) > 100:
            raise ApiError(400, 'У чеклісті може бути не більше 100 кроків.')
        previous = previous or {}
        category = data.get('category') or previous.get('category') or self.categories[0]
        if category not in self.categories and category != previous.get('category'):
            raise ApiError(400, 'Обери категорію зі списку.')
        keywords = required_text(data, 'keywords', 'Ключові слова', 240, optional=True)
        device = data.get('device', previous.get('device', ''))
        if not isinstance(device, str) or (device and device not in DEVICES):
            raise ApiError(400, 'Обери тип обладнання зі списку.')
        context = {key: data.get(key, previous.get(key, '')) for key in ('model', 'symptoms')}
        model = required_text(context, 'model', 'Моделі обладнання', 160, optional=True)
        symptoms = required_text(context, 'symptoms', 'Симптоми', 500, optional=True)
        return title, category, keywords, body, device, model, symptoms

    def article_action(self, db, article_id, action, article, user, can_edit, data):
        method = self.command
        if action is None and method == 'GET':
            key = (user['id'], article_id)
            bookmark = db.execute('SELECT seen_version FROM bookmarks WHERE user_id = ? AND article_id = ?', key).fetchone()
            vote = db.execute('SELECT helpful FROM article_votes WHERE user_id = ? AND article_id = ? AND version = ?',
                              (*key, article['version'])).fetchone()
            return 200, {**article, 'checklist': article_checklist(db, article, user['id']),
                         'saved': bookmark is not None, 'seen_version': bookmark[0] if bookmark else None,
                         'helpful': bool(vote[0]) if vote else None}, None
        if action in ('seen', 'vote', 'review') and method == 'PATCH':
            if action == 'review':
                self.require_editor(can_edit)
            if article['archived'] or type(data.get('version')) is not int or data['version'] != article['version']:
                raise ApiError(409, 'Інструкцію змінено або архівовано. Відкрий її знову.')
            key = (article_id, article['version'], user['id'])
            if action == 'seen':
                db.execute('UPDATE bookmarks SET seen_version = ? WHERE user_id = ? AND article_id = ?',
                           (article['version'], user['id'], article_id))
            elif action == 'vote':
                if type(data.get('helpful')) is not bool:
                    raise ApiError(400, 'Вибери відповідь «Так» або «Ні».')
                db.execute('''INSERT INTO article_votes (article_id, version, user_id, helpful) VALUES (?, ?, ?, ?)
                              ON CONFLICT (article_id, version, user_id) DO UPDATE SET helpful = excluded.helpful''',
                           (*key, data['helpful']))
            else:
                days = data.get('days')
                if type(days) is not int or days not in (30, 90, 180):
                    raise ApiError(400, 'Обери термін перевірки.')
                db.execute('''INSERT INTO article_reviews (article_id, version, reviewer_id, valid_until)
                              VALUES (?, ?, ?, datetime('now', ?)) ON CONFLICT (article_id, version)
                              DO UPDATE SET reviewer_id = excluded.reviewer_id, valid_until = excluded.valid_until''',
                           (*key, f'+{days} days'))
            return 200, {'ok': True}, None
        if action == 'bookmark' and method == 'PATCH':
            if article['archived']:
                raise ApiError(409, 'Архівовану інструкцію не можна змінювати в закладках.')
            saved = data.get('saved')
            if type(saved) is not bool:
                raise ApiError(400, 'Вкажи стан закладки.')
            key = (user['id'], article_id)
            if saved:
                db.execute('''INSERT INTO bookmarks (user_id, article_id, seen_version) VALUES (?, ?, ?)
                              ON CONFLICT (user_id, article_id) DO NOTHING''', (*key, article['version']))
            else:
                db.execute('DELETE FROM bookmarks WHERE user_id = ? AND article_id = ?', key)
            return 200, {'saved': saved}, None
        if action == 'checklist' and method == 'PATCH':
            if article['archived'] or type(data.get('version')) is not int or data['version'] != article['version']:
                raise ApiError(409, 'Інструкцію змінено або архівовано. Відкрий її знову.')
            line, done = data.get('line'), data.get('done')
            if (type(line) is not int or type(done) is not bool
                    or not any(step['line'] == line for step in checklist_steps(article['body']))):
                raise ApiError(400, 'Такого кроку в чеклісті немає.')
            key = (user['id'], article_id, article['version'], line)
            if done:
                db.execute('''INSERT INTO checklist_progress (user_id, article_id, version, step) VALUES (?, ?, ?, ?)
                              ON CONFLICT (user_id, article_id, version, step) DO UPDATE SET updated_at = CURRENT_TIMESTAMP''', key)
            else:
                db.execute('DELETE FROM checklist_progress WHERE user_id = ? AND article_id = ? AND version = ? AND step = ?', key)
            return 200, {'checklist': article_checklist(db, article, user['id'])}, None
        if action is None and method == 'PATCH':
            self.require_editor(can_edit)
            if article['archived']:
                raise ApiError(409, 'Спочатку поверни інструкцію з архіву.')
            if type(data.get('version')) is not int or data['version'] != article['version']:
                raise ApiError(409, 'Інструкцію вже оновлено. Відкрий її знову перед редагуванням.')
            if 'restore_version' in data:
                revision = data['restore_version']
                if type(revision) is not int or not 0 < revision < article['version']:
                    raise ApiError(400, 'Обери попередню версію інструкції.')
                snapshot = db.execute('SELECT body FROM versions WHERE article_id = ? AND version = ?',
                                      (article_id, revision)).fetchone()
                if snapshot is None:
                    raise ApiError(404, 'Версію інструкції не знайдено.')
                if snapshot['body'] == article['body']:
                    raise ApiError(409, 'У цій версії текст такий самий.')
                data = {**article, 'body': snapshot['body']}
            fields = self.article_fields(data, article)
            db.execute('''UPDATE articles SET title = ?, category = ?, keywords = ?, body = ?, device = ?, model = ?, symptoms = ?,
                          version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?''',
                       (*fields, article_id))
            db.execute('DELETE FROM checklist_progress WHERE article_id = ?', (article_id,))
            save_version(db, article_id, user['id'])
            return 200, self.get_article(db, article_id, can_edit), None
        if action == 'versions' and method == 'GET':
            rows = db.execute('''SELECT v.version, v.title, v.category, v.keywords, v.body, v.device, v.model, v.symptoms, v.created_at, u.name
                                 FROM versions v JOIN users u ON v.user_id = u.id
                                 WHERE v.article_id = ? ORDER BY v.version DESC''', (article_id,))
            return 200, [dict(row) for row in rows], None
        if action == 'archive' and method == 'PATCH':
            self.require_editor(can_edit)
            archived = data.get('archived')
            if type(archived) is not bool:
                raise ApiError(400, 'Вкажи стан архівування.')
            db.execute('UPDATE articles SET archived = ? WHERE id = ?', (int(archived), article_id))
            return 200, self.get_article(db, article_id, can_edit), None
        if action == 'reports' and method == 'POST':
            if article['archived']:
                raise ApiError(409, 'Інструкція перебуває в архіві.')
            message = required_text(data, 'message', 'Опис неточності', 2000)
            db.execute('INSERT INTO reports (article_id, user_id, message) VALUES (?, ?, ?)',
                       (article_id, user['id'], message))
            return 201, {'ok': True}, None
        return None

    @staticmethod
    def change_role(db, user_id, administrator, data):
        if administrator['id'] == user_id:
            raise ApiError(400, 'Змінити власну роль тут неможливо.')
        role = data.get('role')
        if role not in ROLES:
            raise ApiError(400, 'Обери доступну роль.')
        row = db.execute('UPDATE users SET role = ? WHERE id = ?', (role, user_id))
        if not row.rowcount:
            raise ApiError(404, 'Обліковий запис не знайдено.')
        return 200, {'ok': True}, None


def create_server(port, database_path, bind='127.0.0.1', public_url='', admin_email='',
                  admin_password='', companies_file=None):
    origin = https_origin(public_url)
    if bind not in ('127.0.0.1', '0.0.0.0'):
        raise ValueError('TECHNO_BIND must be 127.0.0.1 or 0.0.0.0')
    if bind != '127.0.0.1' and not origin:
        raise ValueError('External binding requires TECHNO_PUBLIC_URL and an HTTPS reverse proxy')
    company_configs = load_company_workspaces(companies_file, origin, database_path)
    initialize(database_path, production=bool(origin), admin_email=admin_email, admin_password=admin_password)
    workspaces = {}
    for workspace, email, password in company_configs:
        initialize(workspace.database_path, production=True, admin_email=email, admin_password=password)
        workspaces[urlsplit(workspace.origin).netloc] = (workspace, LoginLimiter())
    server = ThreadingHTTPServer((bind, port), Handler)
    server.company_workspaces = workspaces
    server.database_path = database_path
    server.login_limiter = LoginLimiter()
    server.public_origin = origin
    server.allowed_hosts = ({urlsplit(origin).netloc} if origin else
                            {f'{address}:{server.server_port}' for address in ('127.0.0.1', 'localhost')})
    return server


def main():
    parser = argparse.ArgumentParser(description='ТехноСервіс — база знань')
    parser.add_argument('--port', type=int, default=os.environ.get('PORT', '8000'))
    parser.add_argument('--db', type=Path, default=os.environ.get('TECHNO_DB', ROOT / 'data' / 'knowledge.sqlite3'))
    parser.add_argument('--open', action='store_true', help='Відкрити демо у браузері')
    args = parser.parse_args()
    with create_server(args.port, args.db, bind=os.environ.get('TECHNO_BIND', '127.0.0.1'),
                       public_url=os.environ.get('TECHNO_PUBLIC_URL', ''),
                       admin_email=os.environ.get('TECHNO_ADMIN_EMAIL', ''),
                       admin_password=os.environ.get('TECHNO_ADMIN_PASSWORD', ''),
                       companies_file=os.environ.get('TECHNO_COMPANIES_FILE')) as server:
        url = server.public_origin or f'http://127.0.0.1:{server.server_port}'
        print(f'База знань працює: {url} (Ctrl+C — зупинити)', flush=True)
        if args.open:
            Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print('\nСервер зупинено.')


if __name__ == '__main__':
    main()
