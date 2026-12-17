# Cloudflare Workers + Durable Objects (Real-Time Multiplayer)

Этот каталог содержит готовый бэкенд на **Cloudflare Workers + Durable Objects** с поддержкой WebSocket-комнат до 10 игроков, таймеров хода через `DurableObject.alarm()` и ИИ-ведущего.

## Деплой за 2 минуты

1. Соберите клиентскую часть (чистый оптимизированный HTML + CSS + JS в папке `dist/`):
   ```bash
   npm run build
   ```
2. Перейдите в папку воркера и задеплойте:
   ```bash
   cd cloudflare-worker
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler deploy
   ```
3. В интерфейсе игры (в настройках подключения на стартовом экране) можно указать ваш `wss://<имя-воркера>.workers.dev/ws`, либо открывать статику прямо с домена воркера (`[assets]` уже настроен на `../dist`).
