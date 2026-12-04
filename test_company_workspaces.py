import json
import os
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch

from database import connect
from server import create_server, load_company_workspaces, token_hash


class CompanyWorkspaceTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.primary_db = self.root / 'primary.sqlite3'
        self.primary_origin = 'https://main.example.test'
        self.config = self.root / 'companies.json'
        self.north = {
            'origin': 'https://north.example.test',
            'name': 'Компанія «Північ»',
            'database': str(self.root / 'north.sqlite3'),
            'admin_email': 'north-admin@example.test',
            'admin_password_env': 'NORTH_TEST_PASSWORD',
            'categories': ['Навчання'],
        }
        self.south = {
            'origin': 'https://south.example.test',
            'name': 'Компанія «Південь»',
            'database': str(self.root / 'south.sqlite3'),
            'admin_email': 'south-admin@example.test',
            'admin_password_env': 'SOUTH_TEST_PASSWORD',
            'categories': ['Логістика'],
        }
        self.passwords = {'NORTH_TEST_PASSWORD': 'unused-north-test-pass',
                          'SOUTH_TEST_PASSWORD': 'unused-south-test-pass'}
        self.write_config(self.north, self.south)

    def write_config(self, *entries):
        self.config.write_text(json.dumps(entries), encoding='utf-8')

    def start_server(self):
        with patch.dict(os.environ, self.passwords):
            self.server = create_server(0, self.primary_db, public_url=self.primary_origin,
                                        admin_email='main-admin@example.test',
                                        admin_password='unused-primary-test-pass',
                                        companies_file=self.config)
        worker = Thread(target=self.server.serve_forever, daemon=True)
        worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(worker.join, 3)
        self.addCleanup(self.server.shutdown)

    def request(self, origin, path, method='GET', data=None, session=None):
        headers = {'Host': origin.removeprefix('https://'), 'Origin': origin, 'X-Techno-Request': '1'}
        if session:
            headers.update({'Cookie': session[0], 'X-CSRF-Token': session[1]})
        if data is not None:
            headers['Content-Type'] = 'application/json'
        conn = HTTPConnection('127.0.0.1', self.server.server_port, timeout=3)
        try:
            conn.request(method, path, None if data is None else json.dumps(data), headers)
            with conn.getresponse() as response:
                return response.status, json.loads(response.read()), response.getheader('Set-Cookie', '')
        finally:
            conn.close()

    def login(self, company):
        credentials = {'email': company['admin_email'], 'password': self.passwords[company['admin_password_env']]}
        status, body, cookie = self.request(company['origin'], '/api/login', 'POST', credentials)
        self.assertEqual(status, 200)
        self.assertIn('; Secure', cookie)
        self.assertNotIn('Domain=', cookie)
        return (cookie.split(';', 1)[0], body['csrfToken']), body

    def test_company_users_documents_and_categories_are_separate(self):
        self.start_server()
        north, south = self.north['origin'], self.south['origin']
        self.assertEqual(self.request(north, '/api/config')[:2],
                         (200, {'demoAccounts': False, 'workspaceName': self.north['name']}))
        self.assertEqual(self.request(south, '/api/config')[1]['workspaceName'], self.south['name'])
        self.assertEqual(self.request(self.primary_origin, '/api/config')[1], {'demoAccounts': False})
        self.assertEqual(self.request('https://unknown.example.test', '/api/config')[0], 403)
        north_session, north_body = self.login(self.north)
        south_session, south_body = self.login(self.south)
        self.assertIn('Навчання', north_body['categories'])
        self.assertNotIn('Навчання', south_body['categories'])
        self.assertEqual([u['email'] for u in self.request(south, '/api/users', session=south_session)[1]],
                         [self.south['admin_email']])

        article = {'title': 'Внутрішня інструкція «Північ»', 'body': 'Тестові дані', 'category': 'Навчання'}
        status, created, _ = self.request(north, '/api/articles', 'POST', article, north_session)
        self.assertEqual(status, 201)
        path = '/api/articles/' + str(created['id'])
        self.assertEqual(self.request(north, path, session=north_session)[1]['title'], article['title'])
        self.assertEqual(self.request(south, '/api/articles', session=south_session)[:2], (200, []))
        self.assertEqual(self.request(south, path, session=south_session)[0], 404)
        self.assertEqual(self.request(south, '/api/articles', 'POST', article, south_session)[0], 400)
        self.assertEqual(self.request(north, '/api/learning-routes', 'POST',
                                      {'title': 'Новачок', 'steps': [created['id']]}, north_session)[0], 201)
        self.assertEqual(self.request(south, '/api/learning-routes', session=south_session)[:2], (200, []))
        self.assertEqual(self.request(south, '/api/session', session=north_session)[0], 401)
        self.assertEqual(self.request(self.primary_origin, '/api/session', session=north_session)[0], 401)

    def test_rejects_duplicate_hostname_even_with_different_port(self):
        self.write_config(self.north, {**self.south, 'origin': self.north['origin'] + ':8443'})
        with self.assertRaisesRegex(ValueError, 'distinct HTTPS hostname'):
            load_company_workspaces(self.config, self.primary_origin, self.primary_db)

    def test_rejects_shared_database_and_demo_configuration(self):
        self.write_config({**self.north, 'database': str(self.primary_db)})
        with self.assertRaisesRegex(ValueError, 'different SQLite file'):
            load_company_workspaces(self.config, self.primary_origin, self.primary_db)
        with self.assertRaisesRegex(ValueError, 'requires a primary HTTPS origin'):
            load_company_workspaces(self.config, '', self.primary_db)

    def issue(self, session, email='new-hire@example.test', role='reader'):
        return self.request(self.north['origin'], '/api/invitations', 'POST',
                            {'email': email, 'role': role}, session)

    def accept(self, origin, token, **overrides):
        fields = {'token': token, 'name': 'Новий працівник', 'password': 'separate-test-passphrase'}
        return self.request(origin, '/api/invitations/accept', 'POST', {**fields, **overrides})

    def test_invitation_is_single_use_and_bound_to_company(self):
        self.start_server()
        north, south = self.north['origin'], self.south['origin']
        admin, _ = self.login(self.north)
        self.assertEqual(self.issue(admin, role='admin')[0], 400)
        status, invitation, _ = self.issue(admin)
        self.assertEqual(status, 201)
        with connect(self.root / 'north.sqlite3') as db:
            self.assertEqual(db.execute('SELECT token_hash FROM invitations').fetchone()[0],
                             token_hash(invitation['token']))
        pending = self.request(north, '/api/invitations', session=admin)[1]
        self.assertNotIn('token', pending[0])
        self.assertNotIn('token_hash', pending[0])
        self.assertEqual(self.accept(south, invitation['token'])[0], 404)
        self.assertEqual(self.accept(north, invitation['token'], password='too-short')[0], 400)
        self.assertEqual(self.accept(north, invitation['token'], role='admin')[:2],
                         (201, {'email': 'new-hire@example.test'}))
        self.assertEqual(self.accept(north, invitation['token'])[0], 404)
        status, user, cookie = self.request(north, '/api/login', 'POST',
                                            {'email': 'new-hire@example.test', 'password': 'separate-test-passphrase'})
        self.assertEqual((status, user['user']['role']), (200, 'reader'))
        worker = (cookie.split(';', 1)[0], user['csrfToken'])
        self.assertEqual(self.issue(worker, 'other@example.test')[0], 403)
        self.assertEqual(self.request(north, '/api/invitations', session=worker)[0], 403)
        self.assertEqual(self.request(north, '/api/invitations', session=admin)[1], [])
        self.assertEqual(self.issue(admin)[0], 409)

    def test_renewed_revoked_and_expired_invitations_do_not_work(self):
        self.start_server()
        north = self.north['origin']
        admin, _ = self.login(self.north)
        first = self.issue(admin)[1]
        replacement = self.issue(admin, role='editor')[1]
        self.assertNotEqual(first['token'], replacement['token'])
        self.assertEqual(self.accept(north, first['token'])[0], 404)
        pending = self.request(north, '/api/invitations', session=admin)[1]
        self.assertEqual([row['role'] for row in pending], ['editor'])
        path = '/api/invitations/' + str(pending[0]['id'])
        self.assertEqual(self.request(north, path, 'PATCH', {}, admin)[0], 200)
        self.assertEqual(self.accept(north, replacement['token'])[0], 404)

        expires = self.issue(admin)[1]
        with connect(self.root / 'north.sqlite3') as db:
            db.execute('UPDATE invitations SET expires = 0')
        self.assertEqual(self.accept(north, expires['token'])[0], 404)
        self.assertEqual(self.request(north, '/api/invitations', session=admin)[1], [])
