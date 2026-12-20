import os
import runpy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient, APITestCase

from accounts.models import User
from files.models import StoredFile

DOMAIN = "212-193-190-179.sslip.io"
ORIGIN = f"https://{DOMAIN}"
PRODUCTION = {
    "DEBUG": False,
    "ALLOWED_HOSTS": [DOMAIN],
    "CSRF_TRUSTED_ORIGINS": [ORIGIN],
    "SESSION_COOKIE_SECURE": True,
    "CSRF_COOKIE_SECURE": True,
    "SECURE_PROXY_SSL_HEADER": ("HTTP_X_FORWARDED_PROTO", "https"),
    "SECURE_SSL_REDIRECT": True,
    "SECURE_HSTS_SECONDS": 300,
    "PUBLIC_APP_ORIGIN": ORIGIN,
}


class EnvironmentSettingsTests(SimpleTestCase):
    def read_settings(self, environment):
        with patch.dict(os.environ, environment, clear=True):
            return runpy.run_path(Path(__file__).with_name("settings.py"))

    def test_defaults_keep_local_http_without_trusting_forwarded_headers(self):
        values = self.read_settings({})
        for name in ("DEBUG", "SESSION_COOKIE_SECURE", "CSRF_COOKIE_SECURE", "SECURE_SSL_REDIRECT"):
            self.assertFalse(values[name], name)
        self.assertIsNone(values["SECURE_PROXY_SSL_HEADER"])
        self.assertEqual(values["CSRF_TRUSTED_ORIGINS"], [])
        self.assertEqual(values["SECURE_HSTS_SECONDS"], 0)
        self.assertEqual(values["ALLOWED_HOSTS"], ["localhost", "127.0.0.1"])

    def test_production_environment_and_security_middleware(self):
        values = self.read_settings({
            "DJANGO_DEBUG": "0", "DJANGO_ALLOWED_HOSTS": f" {DOMAIN}, ,localhost ",
            "DJANGO_CSRF_TRUSTED_ORIGINS": f" {ORIGIN}, ,https://other.example ",
            "DJANGO_SECURE_COOKIES": "1", "DJANGO_TRUST_PROXY_SSL_HEADER": "1",
            "DJANGO_SECURE_SSL_REDIRECT": "1", "DJANGO_HSTS_SECONDS": "300",
            "PUBLIC_APP_ORIGIN": ORIGIN,
        })
        self.assertFalse(values["DEBUG"])
        self.assertEqual(values["ALLOWED_HOSTS"], [DOMAIN, "localhost"])
        self.assertEqual(values["CSRF_TRUSTED_ORIGINS"], [ORIGIN, "https://other.example"])
        for name in ("SESSION_COOKIE_SECURE", "CSRF_COOKIE_SECURE", "SECURE_SSL_REDIRECT"):
            self.assertTrue(values[name], name)
        self.assertEqual(values["SECURE_PROXY_SSL_HEADER"], ("HTTP_X_FORWARDED_PROTO", "https"))
        self.assertEqual(values["SECURE_HSTS_SECONDS"], 300)
        self.assertFalse(values["SECURE_HSTS_INCLUDE_SUBDOMAINS"])
        self.assertFalse(values["SECURE_HSTS_PRELOAD"])
        self.assertTrue(values["SECURE_CONTENT_TYPE_NOSNIFF"])
        self.assertEqual(values["X_FRAME_OPTIONS"], "DENY")
        self.assertIn("django.middleware.clickjacking.XFrameOptionsMiddleware", values["MIDDLEWARE"])
        self.assertEqual(values["PUBLIC_APP_ORIGIN"], ORIGIN)

    def test_debug_can_be_enabled_explicitly_for_development(self):
        self.assertTrue(self.read_settings({"DJANGO_DEBUG": "1"})["DEBUG"])


@override_settings(**PRODUCTION)
class ProxySecurityTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient(HTTP_HOST=DOMAIN, HTTP_X_FORWARDED_PROTO="https")

    def test_forwarded_https_sets_headers_without_redirect_loop(self):
        response = self.client.get(reverse("csrf"))
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.wsgi_request.is_secure())
        self.assertEqual(response["X-Frame-Options"], "DENY")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response["Strict-Transport-Security"], "max-age=300")
        self.assertTrue(response.cookies[settings.CSRF_COOKIE_NAME]["secure"])

    def test_http_redirects_to_https(self):
        response = self.client.get(reverse("csrf"), HTTP_X_FORWARDED_PROTO="http")
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response["Location"], ORIGIN + reverse("csrf"))
        self.assertNotIn("Strict-Transport-Security", response)

    @override_settings(SECURE_PROXY_SSL_HEADER=None)
    def test_proxy_header_is_ignored_when_trust_is_disabled(self):
        response = self.client.get(reverse("csrf"))
        self.assertEqual(response.status_code, 301)
        self.assertFalse(response.wsgi_request.is_secure())

    def test_invalid_host_returns_safe_error(self):
        response = self.client.get(reverse("csrf"), HTTP_HOST="untrusted.example")
        self.assertEqual(response.status_code, 400)
        self.assertNotIn(b"Traceback", response.content)
        self.assertNotIn(str(settings.PROJECT_ROOT).encode(), response.content)
        self.assertNotIn(settings.SECRET_KEY.encode(), response.content)

    @override_settings(
        SECURE_PROXY_SSL_HEADER=None, SECURE_SSL_REDIRECT=False, SECURE_HSTS_SECONDS=0,
        SESSION_COOKIE_SECURE=False, CSRF_COOKIE_SECURE=False, ALLOWED_HOSTS=["localhost"],
    )
    def test_local_http_remains_available(self):
        response = self.client.get(reverse("csrf"), HTTP_HOST="localhost")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.wsgi_request.is_secure())
        self.assertFalse(response.cookies[settings.CSRF_COOKIE_NAME]["secure"])
        self.assertNotIn("Strict-Transport-Security", response)


@override_settings(**PRODUCTION)
class ProductionSessionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.credentials = {"username": "Alice7", "password": "Example7!"}
        cls.owner = User.objects.create_user(
            **cls.credentials, full_name="Алиса", email="alice@example.com",
        )
        cls.other = User.objects.create_user(
            username="Boris8", password="Example7!", full_name="Борис", email="boris@example.com",
        )

    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(self.settings(FILE_STORAGE_ROOT=self.root))
        self.client = self.new_client()

    def new_client(self):
        return APIClient(
            enforce_csrf_checks=True, HTTP_HOST=DOMAIN,
            HTTP_X_FORWARDED_PROTO="https", HTTP_ORIGIN=ORIGIN,
        )

    def csrf(self, client=None):
        client = self.client if client is None else client
        response = client.get(reverse("csrf"))
        self.assertEqual(response.status_code, 200)
        return {"HTTP_X_CSRFTOKEN": response.json()["csrf_token"]}

    def sign_in(self):
        response = self.client.post(
            reverse("login"), self.credentials, format="json", **self.csrf(),
        )
        self.assertEqual(response.status_code, 200)
        return response

    def upload(self):
        response = self.client.post(reverse("files"), {
            "file": SimpleUploadedFile("Отчёт.txt", b"production test"),
        }, format="multipart", **self.csrf())
        self.assertEqual(response.status_code, 201)
        return StoredFile.objects.get(pk=response.json()["id"])

    def assert_safe_error(self, response, status=403):
        self.assertEqual(response.status_code, status)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertTrue(response.json()["detail"])
        for value in (str(self.root), str(settings.PROJECT_ROOT), self.credentials["password"], self.owner.password):
            self.assertNotIn(value.encode(), response.content)

    def test_https_session_and_public_link_lifecycle(self):
        registered = self.client.post(reverse("register"), {
            "username": "Carol9", "password": "Example9!", "full_name": "Каролина",
            "email": "carol@example.com",
        }, format="json", **self.csrf())
        self.assertEqual(registered.status_code, 201)
        self.assertNotIn("password", registered.json())
        login = self.sign_in()
        self.assertTrue(login.cookies[settings.SESSION_COOKIE_NAME]["secure"])
        self.assertTrue(login.cookies[settings.SESSION_COOKIE_NAME]["httponly"])
        self.assertTrue(login.cookies[settings.CSRF_COOKIE_NAME]["secure"])
        self.assertEqual(self.client.get(reverse("me")).json()["id"], self.owner.pk)
        stored = self.upload()
        detail = reverse("file-detail", args=[stored.pk])
        renamed = self.client.patch(detail, {"original_name": "Новый отчёт.txt"}, format="json", **self.csrf())
        self.assertEqual(renamed.status_code, 200)
        shared = self.client.post(reverse("file-share", args=[stored.pk]), {}, format="json", **self.csrf())
        self.assertEqual(shared.status_code, 200)
        public_url = shared.json()["url"]
        self.assertTrue(public_url.startswith(ORIGIN + "/api/shared/"))
        downloaded = self.new_client().get(urlsplit(public_url).path)
        self.assertEqual(downloaded.status_code, 200)
        self.assertEqual(b"".join(downloaded.streaming_content), b"production test")
        self.assertTrue(downloaded.closed)
        listing = self.client.get(reverse("files"))
        for value in (str(self.root), stored.relative_path, urlsplit(public_url).path.split("/")[3]):
            self.assertNotIn(value.encode(), listing.content)
        deleted = self.client.delete(detail, **self.csrf())
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(stored.storage_path.exists())
        self.assert_safe_error(self.new_client().get(urlsplit(public_url).path), 404)
        self.assertEqual(self.client.post(reverse("logout"), {}, format="json", **self.csrf()).status_code, 200)
        self.assert_safe_error(self.client.get(reverse("files")))

    def test_auth_posts_require_csrf_and_reject_foreign_origin(self):
        registration = {
            "username": "Carol9", "password": "Example9!", "full_name": "Каролина",
            "email": "carol@example.com",
        }
        for name, data in (("register", registration), ("login", self.credentials)):
            with self.subTest(endpoint=name):
                self.assert_safe_error(self.client.post(reverse(name), data, format="json"))
                self.assert_safe_error(self.client.post(
                    reverse(name), data, format="json", HTTP_ORIGIN="https://untrusted.example", **self.csrf(),
                ))
        self.assertFalse(User.objects.filter(username="Carol9").exists())

    def test_https_without_origin_requires_matching_referer(self):
        headers = self.csrf()
        del self.client.defaults["HTTP_ORIGIN"]
        self.assert_safe_error(self.client.post(reverse("login"), self.credentials, format="json", **headers))
        self.assert_safe_error(self.client.post(
            reverse("login"), self.credentials, format="json",
            HTTP_REFERER="http://212-193-190-179.sslip.io/login", **headers,
        ))
        response = self.client.post(
            reverse("login"), self.credentials, format="json", HTTP_REFERER=ORIGIN + "/login", **headers,
        )
        self.assertEqual(response.status_code, 200)

    def test_authenticated_writes_require_csrf_and_valid_origin(self):
        self.sign_in()
        stored = self.upload()
        cases = (
            ("post", reverse("files"), {}, "multipart"),
            ("patch", reverse("file-detail", args=[stored.pk]), {"comment": "changed"}, "json"),
            ("delete", reverse("file-detail", args=[stored.pk]), {}, "json"),
            ("post", reverse("file-share", args=[stored.pk]), {}, "json"),
            ("post", reverse("logout"), {}, "json"),
        )
        for method, url, data, format_name in cases:
            with self.subTest(method=method, url=url):
                request = getattr(self.client, method)
                self.assert_safe_error(request(url, data, format=format_name))
                self.assert_safe_error(request(
                    url, data, format=format_name, HTTP_ORIGIN="https://untrusted.example", **self.csrf(),
                ))
        stored.refresh_from_db()
        self.assertEqual(stored.comment, "")
        self.assertIsNone(stored.share_token)
        self.assertTrue(stored.storage_path.is_file())
        self.assertEqual(self.client.get(reverse("me")).status_code, 200)

    def test_foreign_files_are_indistinguishable_from_missing_files(self):
        self.sign_in()
        stored = StoredFile.objects.create(
            owner=self.other, original_name="report.txt", size_bytes=13,
        )
        stored.storage_path.parent.mkdir(parents=True)
        stored.storage_path.write_bytes(b"private bytes")
        cases = (
            ("get", "file-download", {}),
            ("patch", "file-detail", {"comment": "changed"}),
            ("delete", "file-detail", {}),
            ("post", "file-share", {}),
        )
        for method, name, data in cases:
            responses = []
            for file_id in (stored.pk, uuid4()):
                request = getattr(self.client, method)
                url = reverse(name, args=[file_id])
                response = request(url) if method == "get" else request(url, data, format="json", **self.csrf())
                self.assert_safe_error(response, 404)
                responses.append(response.json())
            self.assertEqual(*responses)
        self.assertEqual(self.client.get(reverse("files")).json(), [])

    def test_session_does_not_allow_system_field_changes(self):
        self.sign_in()
        stored = self.upload()
        response = self.client.patch(reverse("file-detail", args=[stored.pk]), {
            "comment": "changed", "owner_id": self.other.pk, "relative_path": "outside",
        }, format="json", **self.csrf())
        self.assertEqual(response.status_code, 400)
        stored.refresh_from_db()
        self.assertEqual(stored.owner_id, self.owner.pk)
        self.assertEqual(stored.comment, "")
        self.assertNotEqual(stored.relative_path, "outside")
