"""NGINX_BINARY=/path/to/nginx python3 -m unittest discover -s deploy -v.

Проверки запускают только loopback Nginx, временные сертификат/каталоги и stub upstream.
"""

import http.client
import errno
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import io
import os
from pathlib import Path
import re
from secrets import token_urlsafe
import shutil
import socket
import ssl
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import time
import unittest
from unittest.mock import Mock

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('nginx_log_receiver', ROOT / 'deploy/nginx_log_receiver.py')
receiver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receiver)
MARKER = 'A' * 43
DOMAIN = '212-193-190-179.sslip.io'


class ReceiverTests(unittest.TestCase):
    def test_errors_keep_reason_without_request_upstream_referrer_or_marker(self):
        for status in (403, 404, 413, 500):
            for path in (f'/api/SHARED/{MARKER}/', '/wrong/' + '%41' * 43, f'/wrong/{MARKER}.txt'):
                message = (f'error status={status} permission denied opening "/web{path}", '
                           f'request: "GET {path}?secret=hidden HTTP/1.1", '
                           f'upstream: "http://127.0.0.1{path}", referrer: "https://example.invalid/{MARKER}"')
                safe = receiver.sanitize(message)
                self.assertNotIn(MARKER, safe)
                self.assertNotIn('secret=hidden', safe)
                self.assertIn('permission denied', safe)
                self.assertIn(f'status={status}', safe)

    def test_receiver_only_writes_sanitized_datagram(self):
        source = Mock()
        source.recv.side_effect = [f'Not Found /api/SHARED/{MARKER}/'.encode(), StopIteration]
        output = io.StringIO()
        with self.assertRaises(StopIteration):
            receiver.receive(source, output)
        self.assertIn('Not Found', output.getvalue())
        self.assertNotIn(MARKER, output.getvalue())

    def test_invalid_and_oversized_messages_are_bounded_and_do_not_stop_receiver(self):
        source = Mock()
        source.recv.side_effect = [
            b'\xff' + MARKER.encode() + '\n\x1b\u0085\u2028\u202e'.encode(),
            b'X' * (receiver.MAX_MESSAGE_BYTES + 1), b'normal error reason', StopIteration,
        ]
        output = io.StringIO()
        with self.assertRaises(StopIteration):
            receiver.receive(source, output)
        lines = output.getvalue().splitlines()
        self.assertEqual(len(lines), 3)
        self.assertNotIn(MARKER, output.getvalue())
        self.assertIn('discarded', lines[1])
        self.assertEqual(lines[2], 'normal error reason')
        self.assertLessEqual(max(map(len, lines)), 8192)

    def test_malformed_request_context_cannot_leave_query_values(self):
        for field in ('request', 'upstream', 'referrer'):
            safe = receiver.sanitize(f'permission denied, {field}: "GET /bad?value="secret=hidden\nnext')
            self.assertIn('permission denied', safe)
            self.assertNotIn('secret=hidden', safe)
            self.assertNotIn('next', safe)


@unittest.skipUnless(os.environ.get('NGINX_BINARY') or shutil.which('nginx'), 'Nginx is not installed')
class NginxHTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = TemporaryDirectory(prefix='my-cloud-nginx-')
        cls.addClassCleanup(cls.directory.cleanup)
        cls.root = Path(cls.directory.name)
        (cls.root / 'logs').mkdir()
        cls.binary = os.environ.get('NGINX_BINARY') or shutil.which('nginx')
        cls.http_port, cls.https_port, cls.upstream_port = cls.free_port(), cls.free_port(), cls.free_port()
        (cls.root / 'web').mkdir()
        (cls.root / 'web/index.html').write_text('SPA')
        subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                        '-subj', '/CN=localhost', '-keyout', str(cls.root / 'key.pem'),
                        '-out', str(cls.root / 'cert.pem')], check=True, capture_output=True)
        cls.log_socket = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        cls.log_socket.bind(str(cls.root / 'errors.sock'))
        cls.addClassCleanup(cls.log_socket.close)
        # Тот же receiver и тот же Unix datagram протокол, что в systemd socket.
        cls.error_output = (cls.root / 'errors.log').open('w')
        cls.addClassCleanup(cls.error_output.close)
        cls.receiver_stderr = (cls.root / 'receiver.stderr').open('w')
        cls.addClassCleanup(cls.receiver_stderr.close)
        cls.start_receiver()
        snippets = cls.root / 'snippets'
        snippets.mkdir()
        for path in (ROOT / 'deploy/nginx').glob('*.conf'):
            (snippets / ('my-cloud-' + path.name)).write_text(path.read_text())
        proxy = snippets / 'my-cloud-proxy.conf'
        proxy.write_text(proxy.read_text().replace('127.0.0.1:8000', f'127.0.0.1:{cls.upstream_port}'))
        # Открываем gate только в изолированном тестовом экземпляре.
        (snippets / 'my-cloud-api-gate.conf').write_text('')
        config = (ROOT / 'deploy/nginx/my-cloud.conf').read_text()
        config = config.replace('listen 80;', f'listen 127.0.0.1:{cls.http_port};')
        config = config.replace('listen 443 ssl;', f'listen 127.0.0.1:{cls.https_port} ssl;')
        config = re.sub(r'\s*listen \[::\]:[^;]+;', '', config)
        config = config.replace('/etc/nginx/snippets/', str(snippets) + '/')
        config = config.replace('/etc/letsencrypt/live/' + DOMAIN + '/fullchain.pem', str(cls.root / 'cert.pem'))
        config = config.replace('/etc/letsencrypt/live/' + DOMAIN + '/privkey.pem', str(cls.root / 'key.pem'))
        config = config.replace('/var/www/my-cloud', str(cls.root / 'web'))
        config = config.replace('/var/www/letsencrypt', str(cls.root / 'acme'))
        config = config.replace('/var/log/nginx/my-cloud-access.log', str(cls.root / 'access.log'))
        config = config.replace('/run/my-cloud-nginx-log.sock', str(cls.root / 'errors.sock'))
        cls.config = cls.root / 'nginx.conf'
        cls.config.write_text(f'pid {cls.root}/nginx.pid;\nerror_log {cls.root}/startup.log warn;\n'
                              f'events {{}}\nhttp {{ client_body_temp_path {cls.root}/body;\n' + config + '\n}\n')
        result = cls.nginx('-t')
        if result.returncode:
            raise RuntimeError(result.stderr)
        cls.nginx_stderr = (cls.root / 'nginx.stderr').open('w')
        cls.addClassCleanup(cls.nginx_stderr.close)
        cls.start_nginx()

    @classmethod
    def start_nginx(cls):
        cls.process = subprocess.Popen([cls.binary, '-p', str(cls.root), '-c', str(cls.config), '-g', 'daemon off;'],
                                        stdout=subprocess.DEVNULL, stderr=cls.nginx_stderr)
        cls.addClassCleanup(cls.stop_process, cls.process)
        for _ in range(100):
            try:
                with socket.create_connection(('127.0.0.1', cls.http_port), timeout=0.1):
                    break
            except OSError:
                time.sleep(0.02)
        else:
            raise RuntimeError('Nginx did not start')

    @classmethod
    def start_receiver(cls):
        fd = cls.log_socket.fileno()
        launcher = ('import os,sys; os.dup2(int(sys.argv[1]),3); os.set_inheritable(3,True); '
                    'os.environ.update(LISTEN_PID=str(os.getpid()),LISTEN_FDS="1"); '
                    'os.execv(sys.executable,[sys.executable,sys.argv[2]])')
        cls.receiver = subprocess.Popen([sys.executable, '-c', launcher, str(fd),
                                         str(ROOT / 'deploy/nginx_log_receiver.py')],
                                        pass_fds=(fd,), stdout=cls.error_output, stderr=cls.receiver_stderr)
        cls.addClassCleanup(cls.stop_process, cls.receiver)

    @staticmethod
    def stop_process(process):
        process.terminate()
        process.communicate(timeout=5)

    @staticmethod
    def free_port():
        with socket.socket() as source:
            source.bind(('127.0.0.1', 0))
            return source.getsockname()[1]

    @classmethod
    def nginx(cls, *arguments):
        return subprocess.run([cls.binary, '-p', str(cls.root), '-c', str(cls.config), *arguments],
                              capture_output=True, text=True)

    def request(self, path, method='GET', headers=None, secure=True):
        if secure:
            context = ssl._create_unverified_context()  # Только собственный одноразовый сертификат.
            connection = http.client.HTTPSConnection('127.0.0.1', self.https_port, context=context, timeout=5)
        else:
            connection = http.client.HTTPConnection('127.0.0.1', self.http_port, timeout=5)
        connection.request(method, path, headers={'Host': DOMAIN, **(headers or {})})
        response = connection.getresponse()
        status, headers, body = response.status, dict(response.getheaders()), response.read()
        connection.close()
        return status, headers, body

    def test_real_413_is_json_and_preserves_headers(self):
        import json
        status, headers, body = self.request('/api/files/', 'POST', {
            'Content-Type': 'multipart/form-data; boundary=example',
            'Content-Length': str(30 * 1024 * 1024 + 1), 'Expect': '100-continue',
        })
        self.assertEqual(status, 413)
        self.assertEqual(headers['Content-Type'], 'application/json')
        self.assertTrue(json.loads(body)['detail'])
        self.assertEqual(headers['X-Frame-Options'], 'DENY')
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')

    def test_configured_limit_remains_30_mib(self):
        self.assertIn('client_max_body_size 30m;', (ROOT / 'deploy/nginx/my-cloud.conf').read_text())

    def test_untrusted_method_and_protocol_cannot_put_tokens_in_access_log(self):
        self.request('/missing.txt', method=MARKER)
        with socket.create_connection(('127.0.0.1', self.http_port), timeout=3) as connection:
            connection.sendall(f'GET / HTTP/{MARKER}\r\nHost: {DOMAIN}\r\n\r\n'.encode())
            connection.recv(8192)
        time.sleep(0.05)
        self.assertNotIn(MARKER, (self.root / 'access.log').read_text())

    def test_acme_bootstrap_syntax_uses_the_same_error_receiver(self):
        config = (ROOT / 'deploy/nginx/acme-bootstrap.conf').read_text()
        self.assertNotIn('error_log /dev/null', config)
        config = config.replace('listen 80;', f'listen 127.0.0.1:{self.free_port()};')
        config = re.sub(r'\s*listen \[::\]:[^;]+;', '', config)
        config = config.replace('/run/my-cloud-nginx-log.sock', str(self.root / 'errors.sock'))
        config = config.replace('/var/www/letsencrypt', str(self.root / 'acme'))
        path = self.root / 'bootstrap.conf'
        path.write_text(f'pid {self.root}/bootstrap.pid; events {{}} http {{' + config + '}')
        result = subprocess.run([self.binary, '-p', str(self.root), '-c', str(path), '-t'], capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode())

    def test_http_redirect_and_https_errors_do_not_expose_markers_in_logs(self):
        paths = [f'/api/shared/{MARKER}/download/', f'/api/SHARED/{MARKER}/download/',
                 '/api%2fSHARED%2f' + '%41' * 43 + '/download/',
                 f'/missing/{MARKER}.txt', f'/api//SHARED/{MARKER}/bad?token={MARKER}',
                 '/missing/' + '%2541' * 43 + '.txt', f'/api/shared/{MARKER}/%ZZ']
        for path in paths:
            with self.subTest(path=path):
                status, _, _ = self.request(path, secure=False)
                self.assertIn(status, (308, 400))
                self.request(path)
                self.request(path, 'POST', {'Content-Length': str(30 * 1024 * 1024 + 1)})
        # Неверный URI отклоняется ещё до выбора location; token не должен попасть в raw error log.
        self.request(f'/missing/{MARKER}.txt?bad=%ZZ')
        time.sleep(0.15)
        self.assertIsNone(self.receiver.poll())
        access = (self.root / 'access.log').read_text()
        errors = (self.root / 'errors.log').read_text()
        self.assertNotIn(MARKER, access + errors)
        self.assertNotIn('%41' * 43, access + errors)
        self.assertNotIn(MARKER, (self.root / 'startup.log').read_text())
        self.assertIn('too large body', errors)
        self.assertIn('connect() failed', errors)
        self.assertIn('[redacted]', errors)
        self.assertIn(' 413 ', access)
        self.assertIn(' 308 ', access)
        self.assertIn(' 404 ', access)
        self.assertIn(' 502 ', access)

    def test_missing_assets_do_not_become_spa(self):
        self.assertEqual(self.request('/missing.js')[0], 404)
        self.assertEqual(self.request('/files')[2], b'SPA')

    def test_nginx_403_and_500_keep_error_reason_without_tokens(self):
        (self.root / 'web/denied').mkdir(exist_ok=True)
        self.assertEqual(self.request(f'/denied/?token={MARKER}')[0], 403)
        index = self.root / 'web/index.html'
        index.rename(self.root / 'saved-index')
        try:
            self.assertEqual(self.request(f'/missing/{MARKER}/')[0], 500)
        finally:
            (self.root / 'saved-index').rename(index)
        time.sleep(0.1)
        logs = (self.root / 'errors.log').read_text()
        self.assertNotIn(MARKER, logs)
        self.assertIn('directory index', logs)
        self.assertIn('internal redirection cycle', logs)

    def test_upstream_403_404_500_are_preserved_and_access_log_is_safe(self):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                code = int(self.path.split('status=')[-1])
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(b'{"detail":"Test upstream error"}')

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(('127.0.0.1', self.upstream_port), Handler) as upstream:
            thread = threading.Thread(target=upstream.serve_forever, daemon=True)
            thread.start()
            try:
                for code in (403, 404, 500):
                    status, headers, _ = self.request(f'/api/shared/{MARKER}/download/?status={code}')
                    self.assertEqual(status, code)
                    self.assertEqual(headers['Content-Type'], 'application/json')
            finally:
                upstream.shutdown()
                thread.join(timeout=5)
        time.sleep(0.1)
        logs = (self.root / 'access.log').read_text()
        self.assertNotIn(MARKER, logs)
        for code in (403, 404, 500):
            self.assertIn(f' {code} ', logs)

    def test_z_receiver_failure_missing_socket_and_nginx_restart_do_not_block_http(self):
        cls = type(self)
        # Падение reader при живом socket: очередь может заполниться, HTTP не должен зависать.
        cls.receiver.kill()
        cls.receiver.communicate(timeout=5)
        started = time.monotonic()
        for _ in range(32):
            self.assertEqual(self.request(f'/api/SHARED/{MARKER}/', 'POST', {
                'Content-Length': str(30 * 1024 * 1024 + 1),
            })[0], 413)
        self.assertLess(time.monotonic() - started, 5)
        cls.start_receiver()
        time.sleep(0.1)
        self.assertIsNone(cls.receiver.poll())

        # Полная потеря socket: не должно быть зависимости доступности сайта от логгера.
        self.stop_process(cls.receiver)
        cls.log_socket.close()
        (self.root / 'errors.sock').unlink()
        self.assertEqual(self.nginx('-s', 'reload').returncode, 0)
        self.assertEqual(self.request('/files')[2], b'SPA')
        self.assertEqual(self.request(f'/api/SHARED/{MARKER}/', 'POST', {
            'Content-Length': str(30 * 1024 * 1024 + 1),
        })[0], 413)
        self.assertEqual(self.nginx('-s', 'quit').returncode, 0)
        cls.process.communicate(timeout=5)
        cls.start_nginx()
        self.assertEqual(self.request('/files')[2], b'SPA')

        cls.log_socket = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
        cls.log_socket.bind(str(self.root / 'errors.sock'))
        cls.addClassCleanup(cls.log_socket.close)
        cls.start_receiver()
        # После восстановления Nginx переподключается к тому же pathname.
        for _ in range(3):
            self.request('/api/SHARED/' + MARKER + '/', 'POST', {'Content-Length': str(30 * 1024 * 1024 + 1)})
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as sender:
            try:
                sender.sendto(b'X' * (receiver.MAX_MESSAGE_BYTES + 1), str(self.root / 'errors.sock'))
                oversized_delivered = True
            except OSError as error:
                # macOS может отклонить datagram раньше лимита reader.
                self.assertEqual(error.errno, errno.EMSGSIZE)
                oversized_delivered = False
            sender.sendto(b'\xff invalid message /api/SHARED/' + MARKER.encode(), str(self.root / 'errors.sock'))
        time.sleep(0.15)
        self.assertIsNone(cls.receiver.poll())
        if oversized_delivered:
            self.assertIn('discarded', (self.root / 'errors.log').read_text())
        self.assertIn('invalid message', (self.root / 'errors.log').read_text())
        for name in ('access.log', 'errors.log', 'startup.log', 'nginx.stderr', 'receiver.stderr'):
            self.assertNotIn(MARKER, (self.root / name).read_text())


@unittest.skipUnless(importlib.util.find_spec('gunicorn'), 'Gunicorn is not installed')
class GunicornLoggingTests(unittest.TestCase):
    def test_gunicorn_parser_stderr_is_redacted_after_django_initialization(self):
        with TemporaryDirectory(prefix='my-cloud-gunicorn-') as directory:
            root = Path(directory)
            port = NginxHTTPTests.free_port()
            environment = {**os.environ, 'DJANGO_SECRET_KEY': token_urlsafe(50),
                           'DJANGO_ALLOWED_HOSTS': '127.0.0.1', 'DJANGO_DEBUG': '0',
                           'DJANGO_SECURE_SSL_REDIRECT': '0', 'DJANGO_LOG_LEVEL': 'INFO',
                           'XDG_RUNTIME_DIR': str(root)}
            environment.pop('GUNICORN_CMD_ARGS', None)
            with (root / 'stderr').open('w') as errors, (root / 'stdout').open('w') as output:
                process = subprocess.Popen([
                    sys.executable, '-m', 'gunicorn', 'config.wsgi:application',
                    '--bind', f'127.0.0.1:{port}', '--workers', '1', '--error-logfile', '-',
                ], cwd=ROOT / 'backend', env=environment, stdout=output, stderr=errors)
                try:
                    for _ in range(100):
                        try:
                            connection = http.client.HTTPConnection('127.0.0.1', port, timeout=1)
                            connection.request('GET', '/api/auth/csrf/')
                            response = connection.getresponse()
                            self.assertEqual(response.status, 200)
                            response.read()
                            connection.close()
                            break
                        except OSError:
                            time.sleep(0.02)
                    else:
                        self.fail('Gunicorn did not start')
                    connection = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
                    connection.request(MARKER, '/api/SHARED/' + MARKER + '/download/')
                    response = connection.getresponse()
                    self.assertEqual(response.status, 400)
                    response.read()
                    connection.close()
                finally:
                    NginxHTTPTests.stop_process(process)
            logs = (root / 'stderr').read_text() + (root / 'stdout').read_text()
            self.assertIn('Invalid request', logs)
            self.assertNotIn(MARKER, logs)


if __name__ == '__main__':
    unittest.main()
