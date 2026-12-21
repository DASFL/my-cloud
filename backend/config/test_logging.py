import io
import logging
import sys
from pathlib import Path
from secrets import token_urlsafe
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase
from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import User
from config.log_filters import RedactShareTokens, SafeConsoleFormatter, redact_message
from files.models import StoredFile


class LogRedactionTests(SimpleTestCase):
    def test_shared_paths_and_encoded_or_malformed_variants(self):
        marker = 'A' * 43
        paths = [
            f'/api/shared/{marker}/download/', f'/api/SHARED/{marker}/download/',
            f'//api//ShArEd/{marker}/wrong', f'/wrong/{marker}.txt',
            '/api%2fSHARED%2f' + '%41' * 43, '/api/shared/' + '%2541' * 43,
            f'/wrong?url=https://example.invalid/api/shared/{marker}/download/',
        ]
        for path in paths:
            with self.subTest(path=path):
                record = logging.LogRecord('django.request', logging.WARNING, '', 0, 'Not Found: %s', (path,), None)
                RedactShareTokens().filter(record)
                self.assertNotIn(marker, record.getMessage())
                self.assertIn('[redacted]', record.getMessage())

    def test_record_keeps_level_timestamp_and_safe_error_reason(self):
        record = logging.LogRecord('django.request', logging.ERROR, '', 0,
                                   'upstream unavailable /api/SHARED/%s/', ('B' * 43,), None)
        RedactShareTokens().filter(record)
        message = logging.Formatter('%(asctime)s %(levelname)s %(message)s').format(record)
        self.assertRegex(message, r'^\d{4}-\d{2}-\d{2} .* ERROR upstream unavailable')
        self.assertNotIn('B' * 43, message)

    def test_control_characters_cannot_forge_log_lines(self):
        message = redact_message('Not Found: /api/SHARED/' + '%41' * 43 + '%0Aforged')
        self.assertNotIn('\n', message)
        self.assertNotIn('A' * 43, message)

    def test_exception_text_is_redacted_after_formatting(self):
        marker = 'A' * 43
        output = io.StringIO()
        handler = logging.StreamHandler(output)
        handler.setFormatter(SafeConsoleFormatter('%(asctime)s %(levelname)s %(message)s'))
        try:
            raise ValueError('/api/SHARED/' + marker + '/download/')
        except ValueError:
            handler.handle(logging.LogRecord('test', logging.ERROR, '', 0, 'Request failed', (), sys.exc_info()))
        self.assertNotIn(marker, output.getvalue())
        self.assertIn('ValueError', output.getvalue())


class ApplicationEventTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.password = 'A7!' + token_urlsafe(16)
        cls.owner = User.objects.create_user(username='Alice7', password=cls.password,
                                            full_name='Алиса', email='alice@example.invalid')
        cls.admin = User.objects.create_user(username='Admin7', password=cls.password,
                                            full_name='Администратор', email='admin@example.invalid', is_staff=True)

    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(self.settings(FILE_STORAGE_ROOT=self.root, PUBLIC_APP_ORIGIN='https://example.invalid'))
        self.client.force_login(self.owner)
        self.secret = token_urlsafe(32)
        self.cookie_values = [cookie.value for cookie in self.client.cookies.values() if cookie.value]

    def assert_safe(self, logs):
        output = '\n'.join(logs.output)
        for value in (self.password, self.owner.password, self.secret, str(self.root), *self.cookie_values):
            if value:
                self.assertNotIn(value, output)
        return output

    def stored(self):
        stored = StoredFile.objects.create(owner=self.owner, original_name='private.txt', size_bytes=7,
                                           comment=self.secret, share_token=self.secret)
        stored.storage_path.parent.mkdir(parents=True, exist_ok=True)
        stored.storage_path.write_bytes(b'private')
        return stored

    def test_registration_event_has_only_user_id(self):
        with self.assertLogs('accounts.views', 'INFO') as logs:
            response = self.client.post(reverse('register'), {
                'username': 'NewUser7', 'full_name': self.secret, 'email': 'new@example.invalid',
                'password': self.password,
            }, format='json')
        self.assertEqual(response.status_code, 201)
        self.assertIn('event=auth.register user_id=', self.assert_safe(logs))

    def test_login_and_logout_events(self):
        self.client.logout()
        with self.assertLogs('accounts.views', 'INFO') as logs:
            self.assertEqual(self.client.post(reverse('login'), {
                'username': self.owner.username, 'password': self.password,
            }, format='json').status_code, 200)
            self.cookie_values.extend(cookie.value for cookie in self.client.cookies.values() if cookie.value)
            self.assertEqual(self.client.post(reverse('logout'), {}, format='json').status_code, 200)
        output = self.assert_safe(logs)
        self.assertIn('event=auth.login user_id=', output)
        self.assertIn('event=auth.logout user_id=', output)

    def test_failed_login_does_not_log_attempted_credentials(self):
        self.client.logout()
        with self.assertLogs('accounts.views', 'WARNING') as logs:
            response = self.client.post(reverse('login'), {'username': self.secret, 'password': self.password}, format='json')
        self.assertEqual(response.status_code, 403)
        self.assertIn('event=auth.login_rejected', self.assert_safe(logs))

    def test_upload_logs_ids_without_name_comment_or_content(self):
        with self.assertLogs('files.views', 'INFO') as logs:
            response = self.client.post(reverse('files'), {
                'file': SimpleUploadedFile(self.secret + '.txt', self.secret.encode()), 'comment': self.secret,
            }, format='multipart')
        self.assertEqual(response.status_code, 201)
        output = self.assert_safe(logs)
        self.assertIn('event=file.upload', output)
        self.assertIn(f'owner_id={self.owner.pk}', output)

    def test_rename_and_comment_events_without_values(self):
        stored = self.stored()
        for data, event in (({'original_name': self.secret + '.txt'}, 'file.rename'),
                            ({'comment': self.secret}, 'file.comment_updated')):
            with self.assertLogs('files.views', 'INFO') as logs:
                response = self.client.patch(reverse('file-detail', args=[stored.pk]), data, format='json')
            self.assertEqual(response.status_code, 200)
            self.assertIn('event=' + event, self.assert_safe(logs))

    def test_download_and_public_download_do_not_log_token(self):
        stored = self.stored()
        for name, argument in (('file-download', stored.pk), ('shared-download', self.secret)):
            with self.assertLogs('files.views', 'INFO') as logs:
                response = self.client.get(reverse(name, args=[argument]))
                self.assertEqual(b''.join(response.streaming_content), b'private')
            output = self.assert_safe(logs)
            self.assertIn('event=file.download', output)
            self.assertIn(f'public={name == "shared-download"}', output)

    def test_share_and_delete_events(self):
        stored = self.stored()
        with self.assertLogs('files.views', 'INFO') as logs:
            self.assertEqual(self.client.post(reverse('file-share', args=[stored.pk]), {}, format='json').status_code, 200)
            self.assertEqual(self.client.delete(reverse('file-detail', args=[stored.pk])).status_code, 204)
        output = self.assert_safe(logs)
        self.assertIn('event=file.share', output)
        self.assertIn('event=file.delete', output)

    def test_admin_actions_identify_actor_and_target(self):
        stored = self.stored()
        self.client.force_login(self.admin)
        with self.assertLogs(level='INFO') as logs:
            role = reverse('admin-user-detail', args=[self.owner.pk])
            self.assertEqual(self.client.patch(role, {'is_staff': True}, format='json').status_code, 200)
            self.assertEqual(self.client.patch(reverse('admin-file-detail', args=[self.owner.pk, stored.pk]),
                                               {'comment': self.secret}, format='json').status_code, 200)
            self.assertEqual(self.client.delete(role).status_code, 204)
        output = self.assert_safe(logs)
        self.assertIn('event=admin.role_changed', output)
        self.assertIn('event=admin.user_deleted', output)
        self.assertIn(f'actor_id={self.admin.pk} owner_id={self.owner.pk}', output)

    def test_failed_upload_does_not_emit_success(self):
        with patch('files.views.save_upload', side_effect=OSError), self.assertLogs('files.views', 'INFO') as logs:
            response = self.client.post(reverse('files'), {'file': SimpleUploadedFile('file.txt', b'abc')}, format='multipart')
        self.assertEqual(response.status_code, 500)
        self.assertNotIn('event=file.upload', self.assert_safe(logs))
        self.assertEqual(logs.records[0].levelno, logging.ERROR)
