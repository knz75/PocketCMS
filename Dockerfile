# Образ CMS - один и тот же для любого места: свой сервер (VPS), Render, Railway, Coolify и т.д.
# Сборка:  docker build -t cms .
# Запуск:  docker run -d -p 80:3000 -v cms-data:/app/data --restart unless-stopped cms
#          (без -v данные пропадут вместе с контейнером; проще - docker compose up -d, см. docker-compose.yml)
# Хостинг, который стирает диск при перезапуске (Render и др.): задайте DATABASE_URL (PostgreSQL) и SECRETS_KEY.
# Подробно: docs/install.md
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 CMS_DATA_DIR=/app/data
# after-build уже положил статику и public рядом с server.js
COPY --from=build /app/.next/standalone ./
# Данные: встроенная база, ключ шифрования, картинки, копии. Подключите сюда том.
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
VOLUME /app/data
EXPOSE 3000
CMD ["node", "server.js"]
