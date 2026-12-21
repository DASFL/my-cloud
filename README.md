# My Cloud

My Cloud — дипломный проект курса «Fullstack-разработчик на Python» в Нетологии. Пользователь может загрузить файл, изменить его название и комментарий, скачать или удалить. Для скачивания без аккаунта можно создать публичную ссылку.

[Работающая версия](https://212-193-190-179.sslip.io/) · [Репозиторий](https://github.com/DASFL/my-cloud)

## Возможности

- Регистрация, вход и выход. Для авторизации используются сессии Django.
- Личное хранилище: список файлов, комментарии, размеры, даты загрузки и последнего скачивания, общая статистика.
- Загрузка, переименование, изменение комментария, скачивание и удаление файлов.
- Публичная ссылка на отдельный файл. После удаления файла ссылка недействительна.
- Управление пользователями и их хранилищами для администратора. Последнего действующего администратора нельзя удалить или лишить прав.

В разделе «Мои файлы» кнопка «Загрузить файл» открывает выбор файла и комментария. Остальные действия находятся в меню «⋯» рядом с файлом. Полное название файла можно посмотреть при наведении или нажатии. Размеры указаны в двоичных единицах, даты — в часовом поясе браузера.

Одинаковые названия не вызывают конфликтов. Лимит одного файла по умолчанию — 25 МиБ; пустые файлы разрешены. Если при загрузке пропала связь, сначала обновите список: файл мог сохраниться до ошибки. В административном разделе ссылка «Просмотреть файлы» открывает хранилище выбранного пользователя.

## Технологии

Backend: Python 3.12, Django, Django REST Framework, PostgreSQL. Frontend: JavaScript, React, Redux Toolkit, React Router, Vite. На сервере используются Gunicorn, Nginx, systemd и Certbot.

Frontend и `/api/` работают с одного адреса. Cookie и CSRF обслуживаются стандартными механизмами Django; пароли и токены не сохраняются в localStorage. Физические файлы находятся в приватном каталоге, PostgreSQL хранит метаданные. Папка хранилища не раздаётся через `/media/`.

## Структура проекта

| Путь | Содержимое |
|---|---|
| `backend/manage.py` | Команды Django: запуск, проверки, миграции и тесты |
| `backend/config/` | Настройки Django и подключения к PostgreSQL в `settings.py`, маршруты в `urls.py`, WSGI, health check и общие ошибки в `views.py` |
| `backend/config/log_filters.py` | Маскирование публичных токенов в сообщениях и исключениях |
| `backend/accounts/` | Пользователь в `models.py`, сериализаторы и валидация, API регистрации/сессий в `views.py`, административные API в `admin_views.py` |
| `backend/accounts/management/commands/` | Создание первоначального администратора (`bootstrap_admin`), поиск и удаление оставшихся файлов (`cleanup_orphan_files`) |
| `backend/files/` | Модель `StoredFile`, сериализаторы, файловые и административные API, операции с диском в `storage.py` |
| `backend/accounts/migrations/`, `backend/files/migrations/` | Схема PostgreSQL и первоначальная запись администратора |
| `backend/*/tests.py`, `backend/*/test_*.py` | Тесты моделей, API, сессий, прав доступа, хранилища и настроек |
| `frontend/src/main.jsx`, `frontend/src/App.jsx` | Инициализация React/Redux и маршрутизация |
| `frontend/src/pages/`, `frontend/src/components/` | Страницы приложения, навигация, защита маршрутов и диалоги |
| `frontend/src/store/` | Redux store и состояние сессии в `authSlice.js` |
| `frontend/src/api/client.js` | Запросы `/api/`, cookie, CSRF, JSON и HTTP-ошибки |
| `frontend/src/validation/`, `frontend/src/utils/`, `frontend/src/styles.css` | Проверки форм, файловые действия, форматирование и стили |
| `frontend/tests/`, `frontend/vite.config.js` | Node- и браузерные тесты; настройка сборки и локального proxy |
| `deploy/requirements.txt`, `deploy/my-cloud.service` | Production-зависимости и запуск Gunicorn |
| `deploy/nginx/` | Сайт Nginx, ACME bootstrap, proxy, защитные заголовки и gate для закрытия API |
| `deploy/nginx_log_receiver.py`, `deploy/my-cloud-nginx-log.*`, `deploy/nginx-log.conf` | Обработчик ошибок Nginx, его socket/service и порядок запуска |
| `deploy/certbot-reload-nginx`, `deploy/test_nginx.py` | Hook продления TLS и изолированные проверки Nginx/Gunicorn/журналирования |
| `.env.example`, `docs/` | Пример настроек, исходное задание и подробная инструкция развёртывания |

## Локальная установка и запуск

Нужны Git, Python 3.12, PostgreSQL и Node.js 24 с npm. Локально использовался PostgreSQL 17, на Ubuntu — PostgreSQL 16. Установите [Python](https://www.python.org/downloads/), [Node.js 24](https://nodejs.org/en/download) и PostgreSQL для своей ОС. Команды рассчитаны на Bash; при необходимости сначала выполните `bash`.

```sh
git clone https://github.com/DASFL/my-cloud.git
cd my-cloud
```

### PostgreSQL

На macOS установите [Postgres.app](https://postgresapp.com/documentation/install.html), запустите его и создайте кластер через Initialize. Для доступа к командам:

```sh
export PATH="/Applications/Postgres.app/Contents/Versions/latest/bin:$PATH"
```

На Ubuntu установите и запустите PostgreSQL:

```sh
sudo apt update
sudo apt install python3.12-venv postgresql postgresql-client
sudo systemctl enable --now postgresql
```

Один раз создайте локальную роль и базу. На macOS с Postgres.app:

```sh
createuser --createdb --pwprompt my_cloud
createdb --owner=my_cloud my_cloud
```

На Ubuntu используйте те же команды от пользователя `postgres`:

```sh
sudo -u postgres createuser --createdb --pwprompt my_cloud
sudo -u postgres createdb --owner=my_cloud my_cloud
```

Пароль задаётся интерактивно. `CREATEDB` нужен локальной роли для Django-тестов; production-роль этого права не получает. Проверьте сервер: `pg_isready -h 127.0.0.1 -p 5432`.

### Django

Из корня новой копии проекта:

```sh
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp ../.env.example ../.env
python -c 'from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())'
```

В корневом `.env` задайте сгенерированный `DJANGO_SECRET_KEY`, пароль роли в `POSTGRES_PASSWORD` и `PUBLIC_APP_ORIGIN=http://localhost:5173`. Остальные локальные значения можно оставить из примера. При другом сервере PostgreSQL измените `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_HOST` и `POSTGRES_PORT`. Существующий `.env` не заменяйте шаблоном.

Значения записывайте как `NAME='value'`, без `export` и подстановок оболочки. Файл должен быть совместим с Bash и systemd EnvironmentFile. Не добавляйте его в Git. Django сам `.env` не читает: загружайте настройки в каждом новом терминале перед командами backend.

```sh
chmod 600 ../.env
set -a
source ../.env
set +a
python manage.py check --database default
python manage.py migrate
```

Миграция создаёт неактивного `admin` без рабочего пароля. Активируйте его скрытым вводом пароля: минимум 6 символов, заглавная латинская буква, цифра и специальный символ.

```sh
read -r -s MY_CLOUD_ADMIN_PASSWORD
export MY_CLOUD_ADMIN_PASSWORD
python manage.py bootstrap_admin
unset MY_CLOUD_ADMIN_PASSWORD
python manage.py runserver 127.0.0.1:8000
```

Повторный `bootstrap_admin` не меняет уже установленный пароль. В другом терминале проверьте `curl -i http://127.0.0.1:8000/api/health/`: при доступной БД ожидается `200` и `{"status":"ok"}`, при недоступной — `503`.

### React

В отдельном терминале из корня проекта:

```sh
cd frontend
npm ci
npm run dev -- --strictPort
```

Откройте `http://localhost:5173`. Vite передаёт `/api/` в Django на `127.0.0.1:8000`; CORS настраивать не нужно. Маршруты: `/`, `/login`, `/register`, `/files`, `/admin`, `/admin/users/{user_id}/files`.

`FILE_STORAGE_ROOT` задаёт приватный каталог, по умолчанию `private_storage/` в корне проекта. Физическое имя строится из папки владельца и UUID файла, оригинальное хранится в БД. Если меняете `FILE_UPLOAD_MAX_BYTES`, задайте такое же `VITE_FILE_UPLOAD_MAX_BYTES` в окружении терминала frontend до запуска или сборки: Vite не читает корневой `.env` автоматически.

## Развёртывание на Ubuntu / Рег.ру

Подробная последовательность и команды: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

1. Подготовьте Ubuntu 24.04, DNS и доступ по SSH, установите PostgreSQL и зависимости.
2. Создайте пользователя приложения, базу и приватный каталог; заполните `.env`.
3. Примените миграции, активируйте администратора и соберите React.
4. Установите Gunicorn и обработчик журналов как службы systemd.
5. Получите сертификат, подключите Nginx и проверьте HTTPS при закрытом API.
6. Откройте API и проверьте пользовательские и административные сценарии.

На существующем сервере следуйте разделу обновления: сохраняйте секреты, данные и состояние gate. В той же инструкции описаны резервирование, контроль журналов и откат.

## Тесты

Backend проверяется на PostgreSQL. Из `backend/`, с активированным `.venv` и загруженным `.env`:

```sh
python manage.py test --noinput
python manage.py check --database default
python manage.py makemigrations --check --dry-run
python manage.py migrate --check
```

Django создаёт отдельную `test_<POSTGRES_DB>`. Локальная роль должна иметь CREATEDB; не запускайте этот набор с production-настройками. Подготовка отдельного серверного тестового окружения описана в [инструкции](docs/DEPLOYMENT.md#проверки).

Frontend, из `frontend/`:

```sh
npm test
npm run build
```

Результат сборки — `frontend/dist/`. Node-тесты проверяют API-клиент, Redux, валидацию и маршруты, не требуя Django. При запущенном Vite доступны `/tests/registration.browser.html`, `/tests/auth.browser.html`, `/tests/files.browser.html`, `/tests/upload.browser.html`, `/tests/actions.browser.html` и `/tests/admin.browser.html`. Они используют имитацию API и не заменяют сквозную проверку с Django. Для мобильного вида установите ширину 390 px.

Проверки настоящих Nginx/Gunicorn и безопасного журналирования описаны в [DEPLOYMENT.md](docs/DEPLOYMENT.md#проверки). При отсутствии этих программ соответствующие тесты пропускаются.

## Документация

- [Исходное задание и критерии оценки](docs/ASSIGNMENT_ORIGINAL.md).
- [Развёртывание, обновление и откат](docs/DEPLOYMENT.md).
- [Django](https://docs.djangoproject.com/en/5.2/), [Django REST Framework](https://www.django-rest-framework.org/), [PostgreSQL](https://www.postgresql.org/docs/).
- [React](https://react.dev/), [Redux Toolkit](https://redux-toolkit.js.org/), [React Router](https://reactrouter.com/), [Vite](https://vite.dev/guide/).
- [Gunicorn](https://docs.gunicorn.org/en/stable/deploy.html), [Nginx](https://nginx.org/en/docs/), [Certbot](https://eff-certbot.readthedocs.io/en/stable/using.html).
