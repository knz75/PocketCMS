// Скрипт, который выполняется на сервере (Linux с systemd) от root.
// Ставит Node.js и Caddy в /opt/cms (системные пакеты не трогает), разворачивает
// новую версию рядом со старой и переключает на неё; данные - в /opt/cms/data.
// Строки "@@STEP ..." - шаги для журнала в админке, "@@FAIL ..." - понятная ошибка.

export const APP_DIR = "/opt/cms";

/** Значение для bash в одинарных кавычках. */
export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export interface ScriptParams {
  nodeVersion: string;
  bundle: string;
  release: string;
  domain: string | null;
  tokenHash: string;
}

export function setupScript(p: ScriptParams): string {
  const vars = [
    `APP=${shq(APP_DIR)}`,
    `NODE_VERSION=${shq(p.nodeVersion)}`,
    `BUNDLE=${shq(p.bundle)}`,
    `RELEASE=${shq(p.release)}`,
    `DOMAIN=${shq(p.domain ?? "")}`,
    `TOKEN_HASH=${shq(p.tokenHash)}`,
  ].join("\n");
  return `#!/bin/bash
set -euo pipefail
export LC_ALL=C
${vars}
step() { echo "@@STEP $*"; }
fail() { echo "@@FAIL $*"; exit 1; }
trap 'echo "@@FAIL Команда на сервере завершилась с ошибкой (строка $LINENO)"' ERR

[ "$(id -u)" = 0 ] || fail "Нужны права администратора (root или sudo)"
[ "$(uname -s)" = Linux ] || fail "Нужен сервер с Linux"
case "$(uname -m)" in
  x86_64) ARCH=x64; CADDY_ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64; CADDY_ARCH=arm64 ;;
  *) fail "Процессор $(uname -m) не поддерживается" ;;
esac
command -v systemctl >/dev/null || fail "На сервере нет systemd (нужен обычный Ubuntu/Debian/CentOS)"
command -v tar >/dev/null || fail "На сервере нет tar"
dl() {
  if command -v curl >/dev/null; then curl -fsSL --retry 3 "$1" -o "$2"
  elif command -v wget >/dev/null; then wget -q "$1" -O "$2"
  else fail "На сервере нет curl или wget"; fi
}

step "Проверка сервера"
FREE_MB=$(df -Pm / | awk 'NR==2 {print $4}')
[ "\${FREE_MB:-0}" -ge 700 ] || fail "На диске сервера меньше 700 МБ свободного места"
if ! systemctl is-active --quiet cms-caddy 2>/dev/null; then
  if command -v ss >/dev/null && ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq '(^|:)(80|443)$'; then
    fail "Порт 80 или 443 уже занят другой программой (например, nginx или apache). Перенос возможен на сервер без другого сайта."
  fi
fi

FRESH=0
[ -f "$APP/data/config.json" ] || FRESH=1
echo "@@FRESH $FRESH"

step "Пользователь cms и папки"
id cms >/dev/null 2>&1 || useradd --system --home-dir "$APP" --shell /usr/sbin/nologin cms 2>/dev/null || useradd -r -d "$APP" -s /sbin/nologin cms
mkdir -p "$APP/data" "$APP/releases" "$APP/caddy"

step "Node.js $NODE_VERSION"
if [ ! -x "$APP/node/bin/node" ] || [ "$("$APP/node/bin/node" -v 2>/dev/null)" != "v$NODE_VERSION" ]; then
  dl "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-$ARCH.tar.gz" /tmp/cms-node.tgz
  rm -rf "$APP/node.new"; mkdir -p "$APP/node.new"
  tar -xzf /tmp/cms-node.tgz -C "$APP/node.new" --strip-components=1
  rm -rf "$APP/node"; mv "$APP/node.new" "$APP/node"; rm -f /tmp/cms-node.tgz
fi
# Свежим версиям Node.js нужна системная libatomic1, а на минимальных образах (Oracle, AWS) её нет.
if ! "$APP/node/bin/node" -v >/dev/null 2>&1; then
  if command -v apt-get >/dev/null; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o DPkg::Lock::Timeout=180 install -y -qq libatomic1 >/dev/null 2>&1 \
      || { apt-get -o DPkg::Lock::Timeout=180 update -qq >/dev/null 2>&1; apt-get -o DPkg::Lock::Timeout=180 install -y -qq libatomic1 >/dev/null 2>&1; } || true
  elif command -v dnf >/dev/null; then dnf install -y -q libatomic >/dev/null 2>&1 || true
  elif command -v yum >/dev/null; then yum install -y -q libatomic >/dev/null 2>&1 || true
  fi
fi
if ! "$APP/node/bin/node" -v >/dev/null 2>&1; then
  fail "Node.js не запускается на этом сервере: $("$APP/node/bin/node" -v 2>&1 | head -1)"
fi

step "Caddy (веб-сервер, HTTPS-сертификат)"
if [ ! -x "$APP/caddy/caddy" ]; then
  dl "https://caddyserver.com/api/download?os=linux&arch=$CADDY_ARCH" "$APP/caddy/caddy.new"
  chmod +x "$APP/caddy/caddy.new"; mv "$APP/caddy/caddy.new" "$APP/caddy/caddy"
fi

step "Новая версия сайта"
DEST="$APP/releases/$RELEASE"
rm -rf "$DEST"; mkdir -p "$DEST"
tar -xzf "$BUNDLE" -C "$DEST"
rm -f "$BUNDLE"
# Сборка сделана на Windows: картинки (sharp) для Linux не нужны - сайт их не использует.
rm -rf "$DEST/node_modules/@img/sharp-win32-"* 2>/dev/null || true
[ -f "$DEST/server.js" ] || fail "В пакете нет server.js - сборка неполная"
if [ "$FRESH" = 1 ]; then
  printf '{\\n  "embedded": true\\n}\\n' > "$APP/data/config.json"
fi
# Одноразовый ключ приёма данных (хранится только отпечаток, действует час).
printf '%s' "$TOKEN_HASH" > "$APP/data/deploy-token"
chown -R cms:cms "$APP/data" "$APP/caddy" "$DEST"
chmod 700 "$APP/data"; chmod 600 "$APP/data/deploy-token" "$APP/data/config.json"
ln -sfn "$DEST" "$APP/current.new" && mv -Tf "$APP/current.new" "$APP/current"
# Хранить 3 последние версии (для отката).
ls -1dt "$APP"/releases/*/ 2>/dev/null | tail -n +4 | xargs -r rm -rf

step "Службы"
if [ -n "$DOMAIN" ]; then SITE="$DOMAIN"; COOKIE=""; else SITE=":80"; COOKIE="Environment=COOKIE_INSECURE=1"; fi
cat > "$APP/caddy/Caddyfile" <<CADDY
$SITE {
  encode gzip
  # приём данных при переносе - только через SSH-туннель, не из интернета
  respond /api/system/receive* 404
  reverse_proxy 127.0.0.1:3000
}
CADDY
chown cms:cms "$APP/caddy/Caddyfile"
cat > /etc/systemd/system/cms.service <<UNIT
[Unit]
Description=CMS
After=network.target

[Service]
User=cms
WorkingDirectory=$APP/current
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
Environment=CMS_DATA_DIR=$APP/data
$COOKIE
ExecStart=$APP/node/bin/node server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/cms-caddy.service <<UNIT
[Unit]
Description=CMS web server (Caddy)
After=network-online.target cms.service

[Service]
User=cms
Environment=HOME=$APP/caddy
Environment=XDG_DATA_HOME=$APP/caddy
Environment=XDG_CONFIG_HOME=$APP/caddy
ExecStart=$APP/caddy/caddy run --config $APP/caddy/Caddyfile --adapter caddyfile
ExecReload=$APP/caddy/caddy reload --config $APP/caddy/Caddyfile --adapter caddyfile
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable cms cms-caddy >/dev/null 2>&1
systemctl restart cms
systemctl restart cms-caddy

if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
elif command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then
  firewall-cmd --permanent --add-service=http --add-service=https >/dev/null; firewall-cmd --reload >/dev/null
fi
# Образы Ubuntu у Oracle Cloud (и некоторых других) закрывают всё, кроме SSH, правилами iptables с REJECT.
# Открываем 80 и 443 перед REJECT и сохраняем правила, чтобы пережили перезагрузку.
if command -v iptables >/dev/null && iptables -S INPUT 2>/dev/null | grep -q -- "-j REJECT"; then
  for P in 80 443; do
    iptables -C INPUT -p tcp --dport $P -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp -m state --state NEW --dport $P -j ACCEPT
  done
  if command -v netfilter-persistent >/dev/null; then netfilter-persistent save >/dev/null 2>&1 || true
  elif [ -d /etc/iptables ]; then iptables-save > /etc/iptables/rules.v4 2>/dev/null || true; fi
fi

step "Запуск сайта"
for i in $(seq 1 60); do
  if "$APP/node/bin/node" -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"; then
    echo "@@OK"; exit 0
  fi
  sleep 2
done
journalctl -u cms -n 20 --no-pager 2>/dev/null | sed 's/^/@@LOG /' || true
fail "Сайт не запустился за 2 минуты"
`;
}
