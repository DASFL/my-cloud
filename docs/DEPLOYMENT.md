# Развёртывание My Cloud

[Основной README](../README.md) содержит описание проекта и локальный запуск. Здесь описана установка на отдельный VPS Ubuntu 24.04: PostgreSQL 16, Python 3.12, Node.js 24, Gunicorn и Nginx 1.24. Команды рассчитаны на Bash и пользователя с sudo.

В конфигурациях указан `212-193-190-179.sslip.io`. Для другого сервера сначала выберите свой домен, направьте его на IP VPS и замените адрес в `.env`, обоих Nginx server-блоках, redirect и путях сертификата. Секреты генерируются при установке, готового пароля администратора нет.

На существующем сервере начинайте с [обновления](#обновление), а не с повторного создания БД или замены `.env`.

## Подготовка сервера

Откройте SSH и порты 80/443 в сетевых правилах. Учтите свой SSH-порт, прежде чем менять firewall. Порты PostgreSQL 5432 и Gunicorn 8000 не открывайте наружу. Проверьте DNS, время сервера, свободный диск и память:

```sh
df -h /
free -m
timedatectl status
sudo apt update
sudo apt install git python3.12-venv postgresql postgresql-client nginx certbot rsync curl openssl
sudo systemctl enable --now postgresql nginx
```

Установите Node.js 24 с npm по [официальной инструкции](https://nodejs.org/en/download). Проверьте `node --version` и `npm --version`; пакет Node.js из стандартного репозитория Ubuntu может иметь другую основную версию. На VPS с 1 ГБ RAM и 10 ГБ диска следите за памятью, swap и размером журналов. При нехватке памяти соберите React на другой машине из того же коммита и перенесите `frontend/dist/`, затем выполните публикацию через rsync из раздела ниже.

| Путь | Назначение |
|---|---|
| `/srv/my-cloud/app` | Репозиторий; корневой `.env` хранится только здесь и не входит в Git |
| `/srv/my-cloud/venv` | Python-окружение с Gunicorn |
| `/var/lib/my-cloud/files` | Приватное содержимое файлов; метаданные находятся в PostgreSQL |
| `/var/www/my-cloud` | Только собранный frontend |
| `/var/www/letsencrypt` | Webroot для HTTP-проверки Certbot |
| `/run/my-cloud-nginx-log.sock` | Приватный socket обработчика ошибок Nginx |

## Первоначальная установка

### Код, PostgreSQL и окружение

Эти команды выполняются один раз на новом сервере:

```sh
sudo adduser --system --group --home /srv/my-cloud mycloud
sudo chmod 751 /srv/my-cloud
sudo install -d -o mycloud -g mycloud -m 751 /srv/my-cloud/app
sudo install -d -o mycloud -g mycloud -m 750 /var/lib/my-cloud/files
sudo -u mycloud git clone https://github.com/DASFL/my-cloud.git /srv/my-cloud/app
sudo -u mycloud python3.12 -m venv /srv/my-cloud/venv
sudo -u mycloud /srv/my-cloud/venv/bin/pip install -r /srv/my-cloud/app/deploy/requirements.txt
sudo -u postgres createuser --pwprompt my_cloud
sudo -u postgres createdb --owner=my_cloud my_cloud
sudo -u mycloud cp /srv/my-cloud/app/.env.example /srv/my-cloud/app/.env
sudo chmod 600 /srv/my-cloud/app/.env
sudo -u mycloud /srv/my-cloud/venv/bin/python -c 'from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())'
sudo -u mycloud nano /srv/my-cloud/app/.env
```

Сохраните сгенерированный ключ в `DJANGO_SECRET_KEY`, пароль созданной роли — в `POSTGRES_PASSWORD`. На новой установке база и роль называются `my_cloud`, PostgreSQL доступен по `127.0.0.1:5432`. Production-роли не нужен CREATEDB. На уже работающем сервере сохраняйте прежние ключ, пароль, имя БД и данные.

### Переменные окружения

В `.env` оставьте заполненные секреты и параметры `POSTGRES_*`, а остальные значения задайте так:

```dotenv
DJANGO_DEBUG=0
DJANGO_ALLOWED_HOSTS=212-193-190-179.sslip.io
DJANGO_LOG_LEVEL=INFO
DJANGO_SECURE_COOKIES=1
DJANGO_CSRF_TRUSTED_ORIGINS=https://212-193-190-179.sslip.io
DJANGO_TRUST_PROXY_SSL_HEADER=1
DJANGO_SECURE_SSL_REDIRECT=1
DJANGO_HSTS_SECONDS=0
PUBLIC_APP_ORIGIN=https://212-193-190-179.sslip.io
FILE_STORAGE_ROOT=/var/lib/my-cloud/files
FILE_UPLOAD_MAX_BYTES=26214400
VITE_FILE_UPLOAD_MAX_BYTES=26214400
```

`ALLOWED_HOSTS` содержит имена без схемы и порта, `CSRF_TRUSTED_ORIGINS` — адрес со схемой HTTPS. Django сам `.env` не читает: systemd использует `EnvironmentFile`, ручные команды — `source`. Записывайте значения в совместимом формате `NAME='value'`, без `export` и подстановок оболочки. Не передавайте пароли аргументами команд, не публикуйте `.env` или его содержимое.

Доверять `X-Forwarded-Proto` можно только за своим Nginx: Gunicorn слушает loopback, proxy заменяет этот заголовок на `$scheme` и не доверяет присланному клиентом `X-Forwarded-For`. Пример рассчитан на один Nginx без CDN; `USE_X_FORWARDED_HOST` не требуется. Secure-cookie и redirect должны оставаться выключенными при обычной локальной работе через HTTP.

### Миграции, администратор и сборка

Откройте оболочку пользователя приложения и загрузите окружение:

```sh
sudo -u mycloud -H bash
cd /srv/my-cloud/app
set -a
source .env
set +a
cd backend
/srv/my-cloud/venv/bin/python manage.py check --database default
/srv/my-cloud/venv/bin/python manage.py check --deploy
/srv/my-cloud/venv/bin/python manage.py migrate --plan
/srv/my-cloud/venv/bin/python manage.py migrate
read -r -s MY_CLOUD_ADMIN_PASSWORD
export MY_CLOUD_ADMIN_PASSWORD
/srv/my-cloud/venv/bin/python manage.py bootstrap_admin
unset MY_CLOUD_ADMIN_PASSWORD
cd ../frontend
npm ci
npm run build
exit
```

Пароль администратора вводится скрыто после `read`: минимум 6 символов, заглавная латинская буква, цифра и специальный символ. Миграция создаёт `admin` без рабочего пароля, `bootstrap_admin` активирует его. Повторный запуск не заменяет установленный пароль; при обновлении эта команда не нужна.

Корневой `.env` экспортирован перед сборкой, поэтому Vite получит `VITE_FILE_UPLOAD_MAX_BYTES`. При отдельной сборке экспортируйте эту переменную самостоятельно. Лимиты frontend и Django должны совпадать. Публикуйте только `dist/`, а не весь репозиторий:

```sh
sudo install -d -o root -g www-data -m 755 /var/www/my-cloud
sudo rsync -a --delete --chown=root:www-data --chmod=D755,F644 /srv/my-cloud/app/frontend/dist/ /var/www/my-cloud/
```

### Gunicorn и обработчик журналов

Gunicorn запускается от `mycloud`, два worker слушают `127.0.0.1:8000`. Настройки находятся в `ExecStart` файла [my-cloud.service](../deploy/my-cloud.service). Запись разрешена в приватное хранилище и временный каталог.

Обработчик ошибок Nginx запускается от `www-data`. Ему нужен доступ только к публичному коду, не к `.env` или файлам пользователей. Дайте проход по родительским каталогам и чтение нужных модулей:

```sh
sudo chmod o+x /srv/my-cloud /srv/my-cloud/app
sudo chmod o+rx /srv/my-cloud/app/backend /srv/my-cloud/app/backend/config /srv/my-cloud/app/deploy
sudo chmod o+r /srv/my-cloud/app/backend/config/__init__.py /srv/my-cloud/app/backend/config/log_filters.py /srv/my-cloud/app/deploy/nginx_log_receiver.py
sudo -u www-data test ! -r /srv/my-cloud/app/.env
sudo -u www-data test ! -x /var/lib/my-cloud/files
sudo -u www-data /usr/bin/python3 -c 'import runpy; runpy.run_path("/srv/my-cloud/app/deploy/nginx_log_receiver.py", run_name="permission_check")'
```

Последние три команды должны завершиться без ошибок. Не добавляйте `www-data` в группу `mycloud` и не открывайте приватные файлы через chmod 777. В Ubuntu Nginx workers обычно работают от `www-data`: сверьте директиву `user` установленного Nginx. Если она другая, согласуйте учётные записи socket/service, не расширяя socket до 666.

Установите units до подключения сайта Nginx:

```sh
cd /srv/my-cloud/app
sudo install -m 644 deploy/my-cloud.service deploy/my-cloud-nginx-log.socket deploy/my-cloud-nginx-log.service /etc/systemd/system/
sudo install -d -m 755 /etc/systemd/system/nginx.service.d
sudo install -m 644 deploy/nginx-log.conf /etc/systemd/system/nginx.service.d/my-cloud-log.conf
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/my-cloud.service /etc/systemd/system/my-cloud-nginx-log.socket /etc/systemd/system/my-cloud-nginx-log.service
sudo systemctl enable --now my-cloud my-cloud-nginx-log.socket
sudo systemctl start my-cloud-nginx-log.service
sudo systemctl is-active my-cloud my-cloud-nginx-log.socket my-cloud-nginx-log.service
sudo ss -ltnp
curl -i -H 'Host: 212-193-190-179.sslip.io' -H 'X-Forwarded-Proto: https' http://127.0.0.1:8000/api/health/
```

Health должен вернуть `200` и `{"status":"ok"}`. Это локальная проверка приложения с заголовком доверенного proxy, а не проверка внешнего HTTPS. Убедитесь, что PostgreSQL и Gunicorn слушают только loopback.

### Nginx и HTTPS

На новом сервере сначала нужен сертификат. Создайте ACME webroot и подключите временный HTTP-сайт:

```sh
sudo install -d -m 755 /var/www/letsencrypt/.well-known/acme-challenge
sudo install -m 644 deploy/nginx/acme-bootstrap.conf /etc/nginx/sites-available/my-cloud-acme
sudo ln -s /etc/nginx/sites-available/my-cloud-acme /etc/nginx/sites-enabled/my-cloud-acme
sudo nginx -t
sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/letsencrypt -d 212-193-190-179.sslip.io
sudo certbot certificates
```

До reload убедитесь, что `nginx -t` прошёл. Не подключайте HTTPS-блок до появления сертификата. Для своего домена предварительно исправьте `acme-bootstrap.conf` и аргумент `-d`. На уже настроенном сервере сертификат повторно не выпускайте: используйте действующие lineage и ACME webroot.

Установите итоговый сайт со snippets:

```sh
sudo install -m 644 deploy/nginx/security-headers.conf /etc/nginx/snippets/my-cloud-security-headers.conf
sudo install -m 644 deploy/nginx/proxy.conf /etc/nginx/snippets/my-cloud-proxy.conf
sudo install -m 644 deploy/nginx/api-gate.conf /etc/nginx/snippets/my-cloud-api-gate.conf
sudo install -m 644 deploy/nginx/my-cloud.conf /etc/nginx/sites-available/my-cloud-final
sudoedit /etc/nginx/sites-available/my-cloud-final
```

Сверьте домен, пути `fullchain.pem`/`privkey.pem` с `certbot certificates` и webroot. Файл подключается в контексте `http` через `sites-enabled`; map/log_format должны остаться вне server-блоков. Общие заголовки наследуются server/location; не добавляйте случайный `add_header` на location, иначе в Nginx 1.24 можно потерять остальные заголовки.

На новом выделенном VPS отключите стандартный Ubuntu-сайт, только если это символьная ссылка. Затем замените созданную выше ACME-ссылку:

```sh
if [ -L /etc/nginx/sites-enabled/default ]; then
    sudo unlink /etc/nginx/sites-enabled/default
fi
sudo unlink /etc/nginx/sites-enabled/my-cloud-acme
sudo ln -s /etc/nginx/sites-available/my-cloud-final /etc/nginx/sites-enabled/my-cloud-final
sudo nginx -t
sudo systemctl reload nginx
```

При ошибке проверки не делайте reload, восстановите прежние ссылки. Не держите несколько активных server-блоков одного домена. На существующем сервере сначала изучите `nginx -T` и удаляйте только подтверждённые ссылки этого сайта, а не файлы по списку из чужой установки.

Шаблон gate содержит `return 503;`: `/api/health/` доступен, остальной API пока закрыт. HTTP переводит на HTTPS, кроме ACME challenge. React-маршруты открывают SPA; отсутствующие assets, `.env` и `/media/` должны давать 404. Лимит тела Nginx — 30 МиБ с запасом для multipart над лимитом файла 25 МиБ; превышение возвращает 413 JSON с `detail`. Приватное хранилище не имеет публичного alias.

### Продление сертификата и открытие API

```sh
sudo install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
sudo install -m 755 deploy/certbot-reload-nginx /etc/letsencrypt/renewal-hooks/deploy/my-cloud-reload
sudo certbot renew --cert-name 212-193-190-179.sslip.io --dry-run --run-deploy-hooks
sudo systemctl enable --now certbot.timer
sudo systemctl list-timers --all
```

В `--cert-name` укажите точное имя из `certbot certificates`, включая суффикс, если он есть. Для приведённого домена это обычно `212-193-190-179.sslip.io`. Hook делает reload только после `nginx -t`; timer или другой механизм renewal должен быть активен. Действующий сертификат сам по себе не доказывает, что продление работает.

Оставьте HSTS выключенным до проверки HTTPS и renewal. Затем при необходимости установите `DJANGO_HSTS_SECONDS=300` в `.env` и раскомментируйте `https "max-age=300";` в map Nginx, перезапустите приложение и выполните проверку/reload Nginx. Внешние заголовки задаёт Nginx, поэтому изменения нужны в двух местах. Для временного sslip.io не включайте includeSubDomains/preload. `check --deploy` при HSTS=0 оставляет W004, при HSTS=300 — W005/W021; остальные предупреждения разберите отдельно, не подавляйте их.

После проверки настроек, миграций, loopback и HTTPS откройте `/etc/nginx/snippets/my-cloud-api-gate.conf` через `sudoedit`, удалите только `return 503;`, выполните `nginx -t` и затем reload. Переходите к внешним проверкам ниже.

## Журналирование и ограничения хранения

Access log находится в `/var/log/nginx/my-cloud-access.log`. Он содержит категории маршрутов, известные методы/протоколы, статус, размер и длительность. Произвольные URI, query string, Referer и публичные токены туда не попадают. Не включайте combined log или Gunicorn access log поверх этого формата.

Ошибки всех location идут через приватный syslog socket 0600 в `nginx_log_receiver.py`, затем в journal. Обработчик использует стандартную библиотеку Python, маскирует токеноподобные строки и request-контекст. Причина ошибки сохраняется. Он не слушает внешних портов; лимиты unit — 48 МиБ RAM и 10% CPU одного ядра. Вход больше 8192 байт заменяется уведомлением без содержимого, UTF-8 и управляющие символы обрабатываются безопасно, вывод ограничен 8192 символами.

`Wants/After` запускает socket раньше Nginx, но его отказ не останавливает сайт. Socket включён при загрузке, service активируется по сообщению; после падения предусмотрен restart через 2 с. При недоступном reader/journal и заполненной очереди записи могут теряться. После восстановления socket по прежнему пути Nginx переподключается при следующих записях. Остановка только service может вызвать повторную активацию; для обслуживания останавливайте socket и service вместе.

```sh
sudo systemctl status my-cloud-nginx-log.socket my-cloud-nginx-log.service --no-pager
sudo journalctl -u my-cloud-nginx-log --since today --no-pager
sudo journalctl -u my-cloud --since today --no-pager
sudo journalctl --disk-usage
```

При failed/start-limit сначала устраните причину (путь, права, память, journal), затем выполните `systemctl reset-failed my-cloud-nginx-log.socket my-cloud-nginx-log.service` и `systemctl start my-cloud-nginx-log.socket my-cloud-nginx-log.service` с sudo. Не включайте сырой error log как обход. Глобальный error log Nginx остаётся для ошибок запуска/конфигурации; дополнительные virtual host и CDN требуют своей проверки.

Django пишет INFO для операций, WARNING для неверного входа и ERROR для сбоев. Контекст — время, тип события, ID действующего пользователя/владельца/файла, новое значение роли. Имена, email, комментарии, пароли, cookie и токены не записываются. `file.download` означает подготовку ответа, не завершение передачи. Worker logger Gunicorn после загрузки Django использует тот же безопасный formatter; при добавлении preload или стороннего logconfig повторите его тест.

Оригинальное имя файла хранится только в БД, физический путь — `<папка владельца>/<UUID без дефисов>`. Изменение имени не переименовывает файл на диске. Удаление сначала подтверждается PostgreSQL, затем очищает диск. При сбое диска API возвращает 500, а оставшийся файл требует восстановления. Для удалённых владельцев есть команда `manage.py cleanup_orphan_files`: сначала запустите без аргументов, просмотрите результат, затем при необходимости с `--delete`. Она не заменяет поиск отдельных файлов без записи у действующего владельца. Прямой ORM cascade удаляет метаданные, но не физические файлы; пользователей удаляйте через административный API.

## Проверки

Для backend используйте локальное тестовое окружение из [README](../README.md#тесты). Если проверки нужны на сервере, один раз создайте отдельные роль и пустую базу, не совпадающие с production:

```sh
sudo -u postgres createuser --createdb --pwprompt my_cloud_checks
sudo -u postgres createdb --owner=my_cloud_checks my_cloud_checks
sudo -u mycloud -H bash
cd /srv/my-cloud/app/backend
export POSTGRES_DB=my_cloud_checks POSTGRES_USER=my_cloud_checks POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5432
read -r -s POSTGRES_PASSWORD
export POSTGRES_PASSWORD
export DJANGO_SECRET_KEY="$(/srv/my-cloud/venv/bin/python -c 'from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())')"
export DJANGO_DEBUG=0 DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1,testserver
export DJANGO_SECURE_COOKIES=0 DJANGO_SECURE_SSL_REDIRECT=0 DJANGO_TRUST_PROXY_SSL_HEADER=0 DJANGO_HSTS_SECONDS=0
export DJANGO_CSRF_TRUSTED_ORIGINS= PUBLIC_APP_ORIGIN=http://localhost:5173
MY_CLOUD_TEST_STORAGE=$(mktemp -d)
export FILE_STORAGE_ROOT="$MY_CLOUD_TEST_STORAGE"
/srv/my-cloud/venv/bin/python manage.py test --noinput
rmdir "$MY_CLOUD_TEST_STORAGE"
exit
```

Введите пароль именно роли `my_cloud_checks`; production `.env` в этой оболочке не загружается. Django создаёт и удаляет `test_my_cloud_checks`, служба приложения не меняет своё окружение. При ошибке тестов сначала изучите результат; если `rmdir` обнаружил файлы, не удаляйте их вслепую. Не выдавайте CREATEDB production-роли. Команды system check и проверки миграций приведены в README; `check --deploy` выполняйте отдельно с настоящими production-настройками, без тестов.

Для изолированных проверок Nginx/Gunicorn нужны Nginx с SSL/PCRE, OpenSSL CLI и зависимости `deploy/requirements.txt`. Из корня проекта запускайте без root:

```sh
sudo -u mycloud env NGINX_BINARY="$(command -v nginx)" /srv/my-cloud/venv/bin/python -m unittest discover -s deploy -v
sh -n deploy/certbot-reload-nginx
```

Тесты создают временные loopback-серверы, сертификат, socket и webroot. Реальные конфигурации из `deploy/nginx/` используются с временными путями/портами и открытым gate только в тестовой копии; upstream Nginx имитируется. Отдельный Gunicorn загружает Django без доступа к БД. Проверяются 413 JSON, статусы, redirect, журналирование, malformed-сообщения и работа при отказах/restart. Отсутствие программы даёт SKIP, а не успешную проверку. Systemd activation, reboot и cgroup-лимиты проверяются на Ubuntu отдельно.

Внешние проверки после открытия API:

```sh
curl -I http://212-193-190-179.sslip.io/files
curl -i https://212-193-190-179.sslip.io/api/health/
curl -i https://212-193-190-179.sslip.io/api/auth/csrf/
curl -I https://212-193-190-179.sslip.io/assets/missing.js
curl -I https://212-193-190-179.sslip.io/.env
curl -I https://212-193-190-179.sslip.io/media/test.txt
curl -i -X POST -H 'Content-Length: 31457281' -H 'Expect: 100-continue' --data-binary @/dev/null https://212-193-190-179.sslip.io/api/files/
```

Ожидаются HTTP→HTTPS redirect, health/CSRF 200, последние GET/HEAD к отсутствующим ресурсам — 404, POST — 413 `application/json` с `detail`, без отправки большого файла. Проверьте сертификат, DENY/nosniff и cookie: обе Secure, сессионная также HttpOnly, SameSite=Lax.

В браузере проверьте регистрацию, вход, сохранение сессии, upload с комментарием, rename, download с совпадением SHA-256, публичную ссылку в гостевом окне, delete и logout. Два временных пользователя должны быть изолированы; администратор управляет выбранным хранилищем и правами, снятые права перестают действовать. Откройте React-маршруты напрямую, проверьте мобильный экран и ошибки ресурсов. Не меняйте основного/последнего администратора ради теста. Удалите только созданные для проверки аккаунты и файлы.

Для журналов запишите начало контрольного интервала и используйте искусственный 43-символьный маркер, а не действующую публичную ссылку. Проверьте HTTP/HTTPS, разные регистры и неверные пути; считайте совпадения только после начала интервала, не выводите токены. Убедитесь, что безопасные события и причины ошибок видны. Старые журналы не удаляйте ради нулевого счётчика. Намеренно вызывать 500 на рабочем сервере не нужно — есть изолированный тест.

## Резервное копирование

Перед обновлением сохраните БД и файлы в одном состоянии. Закройте API через существующий gate, выполните проверку/reload Nginx, дождитесь текущих операций и остановите `my-cloud`. PostgreSQL останавливать не нужно. Убедитесь, что места хватит на копию; на небольшом VPS лучше хранить её также на отдельном защищённом носителе.

Пример для стандартных путей, после закрытия API:

```sh
sudo systemctl stop my-cloud
sudo bash
set -e
umask 077
MY_CLOUD_BACKUP="/root/my-cloud-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -m 700 "$MY_CLOUD_BACKUP"
sudo -u postgres pg_dump -Fc my_cloud > "$MY_CLOUD_BACKUP/database.dump"
tar -C /var/lib/my-cloud -cpf "$MY_CLOUD_BACKUP/files.tar" files
install -m 600 /srv/my-cloud/app/.env "$MY_CLOUD_BACKUP/app.env"
cp -a /etc/nginx "$MY_CLOUD_BACKUP/nginx"
cp -a /etc/letsencrypt "$MY_CLOUD_BACKUP/letsencrypt"
cp -a /etc/systemd/system "$MY_CLOUD_BACKUP/systemd"
cp -a /var/www/my-cloud "$MY_CLOUD_BACKUP/frontend"
sudo -u mycloud git -C /srv/my-cloud/app rev-parse HEAD > "$MY_CLOUD_BACKUP/commit"
/srv/my-cloud/venv/bin/pip freeze > "$MY_CLOUD_BACKUP/requirements.txt"
printf '%s\n' "$MY_CLOUD_BACKUP"
exit
```

При другом имени БД/путях исправьте команды заранее. Проверьте, что dump читается `pg_restore --list`, архив файлов открывается и секретные копии доступны только root. Сохраните путь к копии. Не публикуйте её, не кладите в репозиторий или webroot. Восстановление отработайте в отдельном окружении; само наличие архива не доказывает его пригодность.

## Обновление

1. Проверьте диск, память, состояние служб и чистоту Git. Сделайте согласованную [резервную копию](#резервное-копирование); оставьте API закрытым до конца проверки.
2. В операторской оболочке выполните `sudo -u mycloud git -C /srv/my-cloud/app status --short`, затем с тем же префиксом `fetch origin` и `pull --ff-only origin main`. При локальных изменениях или расхождении истории остановитесь. `.env`, данные и gate не заменяйте шаблонами.
3. Обновите venv командой `sudo -u mycloud /srv/my-cloud/venv/bin/pip install -r /srv/my-cloud/app/deploy/requirements.txt`. Повторите [миграции и сборку](#миграции-администратор-и-сборка) с загруженным production-окружением, без повторного bootstrap администратора. На сервере применяют `migrate`, не создают миграции через `makemigrations`. Если схема не менялась, достаточно подтвердить это `migrate --plan` и `migrate --check`.
4. Проверьте новые unit/snippet-файлы, переносите изменения с сохранением реальных certificate/webroot/HSTS. Не подключайте второй сайт того же домена. При первом добавлении receiver выполните раздел [установки служб](#gunicorn-и-обработчик-журналов) и проверьте права до смены error_log. При обновлении только кода receiver перезапустите его service.
5. Опубликуйте проверенный `dist/` через rsync. После изменения units выполните daemon-reload. Запустите/restart `my-cloud`, убедитесь в активности socket/receiver, выполните `nginx -t` и reload только при успехе.
6. Проверьте health и закрытый gate, затем откройте API и выполните [внешние проверки](#проверки). При сбое снова закройте API; журналы и данные не очищайте.

## Откат

При неудачном обновлении оставьте API закрытым. Восстановите сохранённые Nginx-файлы и только относящиеся к сайту ссылки, затем `nginx -t` и reload. Верните предыдущие units, `.env`, зависимости venv и frontend. У `.env` восстановите владельца `mycloud:mycloud` и права 600, а не права файла из root-архива. После изменения units выполните daemon-reload и restart приложения. Для кода можно создать отдельный checkout сохранённого коммита и переключить `WorkingDirectory` службы, не переписывая историю основной копии; проверьте права путей и остальные ссылки units.

Если откатываете первое добавление receiver, сначала переключите Nginx на прежний рабочий error_log и выполните reload. Затем удалите только новый drop-in `/etc/systemd/system/nginx.service.d/my-cloud-log.conf`, выполните daemon-reload, `systemctl disable --now my-cloud-nginx-log.socket` и `systemctl stop my-cloud-nginx-log.service` с sudo. Только после этого можно удалить добавленные unit-файлы и повторить daemon-reload. Если они существовали до обновления, восстановите сохранённые версии вместо удаления. Не оставляйте Nginx направлять ошибки в отключённый socket.

Старая версия кода может быть несовместима с новой схемой БД. Не запускайте её и не перезаписывайте БД/файлы автоматически: согласуйте восстановление согласованной пары dump+архив в закрытом режиме. Откат Nginx не откатывает миграции. Перед открытием API проверьте health и основные сценарии. Пароли, пользовательские файлы и журналы при обычном откате конфигурации не удаляются.

## Документация инструментов

- [Django deployment checklist](https://docs.djangoproject.com/en/5.2/howto/deployment/checklist/), [proxy HTTPS settings](https://docs.djangoproject.com/en/5.2/ref/settings/#secure-proxy-ssl-header).
- [PostgreSQL backup/restore](https://www.postgresql.org/docs/16/backup-dump.html), [Gunicorn](https://docs.gunicorn.org/en/stable/deploy.html), [Vite](https://vite.dev/guide/).
- [Nginx syslog](https://nginx.org/en/docs/syslog.html), [наследование заголовков](https://nginx.org/en/docs/http/ngx_http_headers_module.html).
- [systemd.socket](https://www.freedesktop.org/software/systemd/man/latest/systemd.socket.html), [зависимости units](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html), [ограничения ресурсов](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html).
- [Certbot и изменение renewal](https://eff-certbot.readthedocs.io/en/stable/using.html#modifying-the-renewal-configuration-of-existing-certificates). При смене ACME webroot проверьте поддержку `certbot reconfigure --cert-name <имя> --webroot-path <путь>`; не редактируйте renewal-конфиг вручную. Для другого authenticator сохраните его действующую процедуру.
