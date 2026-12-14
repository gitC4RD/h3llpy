# Развёртывание Discord-бота на Ubuntu/Debian с отдельным системным пользователем

Инструкция рассчитана на VPS с Ubuntu 22.04/24.04 или Debian 12. Бот работает как systemd-служба от пользователя `h3llpy`, без входа по SSH и без root-прав.

## 0. Сначала замените токен

Токен бота ранее находился в `config.json` и мог попасть в Git-историю. Удаление файла/строки из текущей версии не удаляет его из истории. В Discord Developer Portal откройте приложение → **Bot** → **Reset Token**, затем сохраните новый токен только в `/etc/h3llpy/h3llpy.env` на сервере. Не присылайте токен в чат и не добавляйте его в Git.

## 1. Подготовьте VPS

Подключитесь к серверу под администратором с `sudo` и установите Node.js 22 LTS, Git и системные инструменты:

```bash
sudo apt update
sudo apt install -y git ca-certificates curl
```

Установите Node.js 22 из доверенного источника/репозитория Node.js, затем проверьте:

```bash
node --version   # v22.x
npm --version
```

Создайте отдельного системного пользователя и каталог приложения:

```bash
sudo useradd --system --user-group --create-home --home-dir /var/lib/h3llpy \
  --shell /usr/sbin/nologin h3llpy
sudo install -d -o h3llpy -g h3llpy /opt/h3llpy
```

Клонируйте репозиторий в `/opt/h3llpy` (подставьте URL своего репозитория):

```bash
sudo -u h3llpy git clone <URL-репозитория> /opt/h3llpy
cd /opt/h3llpy
sudo -u h3llpy npm ci --omit=dev
```

`npm ci` использует `package-lock.json` и установит ровно зафиксированные зависимости.

## 2. Секрет и конфигурация

Создайте закрытый env-файл. Запишите в `DISCORD_TOKEN` **новый** токен из Developer Portal:

```bash
sudo install -d -m 0750 -o root -g h3llpy /etc/h3llpy
sudo install -m 0640 -o root -g h3llpy /dev/null /etc/h3llpy/h3llpy.env
sudo nano /etc/h3llpy/h3llpy.env
```

Содержимое файла:

```ini
DISCORD_TOKEN=вставьте_новый_токен_сюда
```

Убедитесь, что у `config.json` верны `clientId` и `guildId`, а также остальные значения. Токен в `config.json` больше не используется. Для разрешения Discord-команд у бота должны быть необходимые права и intents. В Developer Portal включите **Message Content Intent**, **Server Members Intent** и **Presence Intent**, если функциональность бота их использует; при приглашении добавьте scopes `bot` и `applications.commands` и выдайте только необходимые права.

## 3. Однократно зарегистрируйте slash-команды

Подставьте секрет из закрытого файла только в окружение процесса. Команда не записывает его в Git или историю оболочки:

```bash
sudo -u h3llpy bash -c 'set -a; . /etc/h3llpy/h3llpy.env; set +a; cd /opt/h3llpy && npm run deploy-commands'
```

При успехе будет сообщение о числе зарегистрированных команд. Если токен уже отозван/сброшен, используйте только новый.

## 4. Создайте systemd-службу

```bash
sudo tee /etc/systemd/system/h3llpy.service >/dev/null <<'EOF'
[Unit]
Description=h3llpy Discord bot
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=h3llpy
Group=h3llpy
WorkingDirectory=/opt/h3llpy
EnvironmentFile=/etc/h3llpy/h3llpy.env
ExecStart=/usr/bin/node /opt/h3llpy/index.js
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=/opt/h3llpy/data

[Install]
WantedBy=multi-user.target
EOF
```

Если Node.js установлен не в `/usr/bin/node`, замените путь в `ExecStart` на результат `command -v node`. Убедитесь, что пользователь службы может читать исходники и писать в `data/`:

```bash
sudo chown -R h3llpy:h3llpy /opt/h3llpy
sudo chmod 0750 /opt/h3llpy
sudo chmod 0750 /opt/h3llpy/data
sudo systemctl daemon-reload
sudo systemctl enable --now h3llpy
```

## 5. Проверка и обслуживание

```bash
sudo systemctl status h3llpy
sudo journalctl -u h3llpy -f
```

После обновления кода:

```bash
cd /opt/h3llpy
sudo -u h3llpy git pull --ff-only
sudo -u h3llpy npm ci --omit=dev
sudo systemctl restart h3llpy
```

Если менялся список slash-команд, повторите шаг 3. Не запускайте второй экземпляр бота параллельно — Discord отключит одну из сессий. Не открывайте для этого бота входящие порты: Discord Gateway использует исходящее подключение.
