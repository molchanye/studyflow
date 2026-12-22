# Настройка StudyFlow: аккаунты, профили и серверный ИИ

Этот файл описывает обязательную настройку сервисов. Код уже подготовлен в репозитории, но аккаунты Supabase и Cloudflare нельзя создать автоматически из GitHub: владелец сайта должен создать проекты и добавить свои значения в панели сервисов.

Перед регистрацией школьников обсуди запуск с родителем/опекуном или преподавателем. Не проси посетителей писать полное имя, название школы, адрес, телефон или другие чувствительные данные.

## Что получится

- Регистрация и вход по электронной почте и паролю через Supabase Auth.
- Отдельный профиль с отображаемым именем.
- Личные задачи, календарь, текст PDF и история чатов в Supabase.
- Правила Row Level Security: пользователь видит только собственные записи.
- Четыре роли ИИ работают через сервер Cloudflare Workers AI, а не загружают модель на устройства посетителей.
- Секреты Cloudflare хранятся в настройках Worker, не в GitHub.

## 1. Создать проект Supabase

1. Открой https://supabase.com/ и создай проект. Проектом должен управлять взрослый, который отвечает за публикацию и данные пользователей.
2. Выбери регион в ЕС, если он доступен и соответствует требованиям владельца проекта.
3. После создания открой **SQL Editor → New query**.
4. Открой файл [supabase/schema.sql](./supabase/schema.sql), скопируй весь SQL, вставь в редактор и нажми **Run**.
5. Проверь, что созданы таблицы:
   - `profiles`
   - `studyflow_workspaces`
   - `studyflow_ai_usage`

В SQL уже включён Row Level Security. Не отключай RLS и не добавляй политики, разрешающие всем читать строки.

## 2. Настроить Supabase Auth

1. В Supabase открой **Authentication → Providers → Email** и проверь, что вход по email и паролю включён.
2. Открой **Authentication → URL Configuration**.
3. Установи Site URL:
   `https://molchanye.github.io/studyflow/`
4. Добавь этот же адрес в Redirect URLs.
5. Оставь подтверждение email включённым для публичного сайта.
6. Для отправки писем обычным посетителям настрой SMTP-провайдера в **Authentication → SMTP Settings**.

Важно: встроенный почтовый сервис Supabase предназначен для тестов. Он ограничен 2 письмами в час и по умолчанию отправляет письма только адресам участников команды проекта. Для открытой регистрации другим пользователям нужен настроенный custom SMTP. Не отключай подтверждение почты ради обхода этого ограничения на публичном сайте. Ограничения описаны в документации Supabase: https://supabase.com/docs/guides/auth/rate-limits

Если SMTP ещё не настроен, вход уже созданных подтверждённых пользователей работает, но регистрация новых посетителей может не завершаться.

## 3. Внести публичные настройки Supabase в config.js

В Supabase открой **Project Settings → API** (или раздел с API keys) и скопируй:

- Project URL
- publishable key (или legacy anon key)

Открой файл `config.js` в корне репозитория и замени только эти значения:

```js
window.STUDYFLOW_CONFIG = {
  SUPABASE_URL: "https://ТВОЙ-PROJECT.supabase.co",
  SUPABASE_ANON_KEY: "ТВОЙ_PUBLISHABLE_ИЛИ_ANON_KEY",
  AI_WORKER_URL: "https://ТВОЙ-WORKER.workers.dev/api/chat"
};
```

Project URL и publishable/anon key используются браузером и могут находиться в клиентском файле только потому, что таблицы защищены RLS. **Никогда не вставляй сюда service_role key, database password или Cloudflare API token.**

Пока Worker не развёрнут, временно оставь значение AI_WORKER_URL как placeholder. После шага 4 вернись и замени его.

## 4. Развернуть сервер ИИ в Cloudflare Workers

Нужно создать Cloudflare аккаунт и развернуть Worker. Для этого обычно используют Node.js и Wrangler CLI. Действия с аккаунтами и секретами выполняй вместе со взрослым владельцем проекта.

1. Установи Node.js LTS с официального сайта: https://nodejs.org/
2. Скачай репозиторий GitHub на компьютер (Code → Download ZIP) или клонируй его.
3. Открой терминал в папке `cloudflare/worker`.
4. Выполни:

```bash
npx wrangler login
```

5. Добавь URL проекта Supabase в секрет Worker:

```bash
npx wrangler secret put SUPABASE_URL
```

Когда терминал попросит значение, вставь Project URL из Supabase.

6. Добавь publishable/anon key:

```bash
npx wrangler secret put SUPABASE_ANON_KEY
```

Вставь publishable/anon key. Не используй service_role key.

7. Разверни Worker:

```bash
npx wrangler deploy
```

Wrangler прочитает файл `wrangler.toml`, создаст AI binding с именем `AI` и опубликует Worker. Документация: https://developers.cloudflare.com/workers-ai/get-started/workers-wrangler/

8. После успешного deploy Cloudflare покажет адрес Worker вида:
   `https://studyflow-ai.ТВОЙ-SUBDOMAIN.workers.dev`

Проверь health endpoint, открыв:
`https://studyflow-ai.ТВОЙ-SUBDOMAIN.workers.dev/health`

В ответ должен прийти JSON с `"ok": true`.

9. Вернись в `config.js` и вставь полный адрес endpoint с суффиксом `/api/chat`:

```js
AI_WORKER_URL: "https://studyflow-ai.ТВОЙ-SUBDOMAIN.workers.dev/api/chat"
```

10. Commit changes в GitHub. GitHub Pages автоматически опубликует обновлённый config.js.

Worker ограничивает запросы: максимум 10 запросов ИИ в сутки на аккаунт. Дополнительно действует общий бесплатный лимит Cloudflare Workers AI — 10 000 Neurons в сутки на аккаунт Cloudflare. После исчерпания бесплатного лимита ИИ временно перестанет отвечать; на Workers Free запросы сверх квоты не превращаются в платный счёт. Подробности: https://developers.cloudflare.com/workers-ai/platform/pricing/

Выбранная модель: `@cf/qwen/qwen3.8-27b`. В каталоге Cloudflare она помечена как Zero Data Retention, но запрос всё равно обрабатывает внешний облачный сервис. Не отправляй в ИИ пароли и чувствительные сведения.

## 5. Проверить работу сайта

1. Открой https://molchanye.github.io/studyflow/ и обнови страницу сочетанием Ctrl+Shift+R.
2. Создай тестовый аккаунт с адресом, к которому у тебя есть доступ.
3. Подтверди email по письму, затем войди.
4. Открой профиль, измени отображаемое имя и сохрани.
5. Добавь тестовую задачу, обнови страницу, проверь сохранение.
6. Выйди и войди снова. Данные должны загрузиться из облачной базы.
7. Нажми «Проверить подключение» у ИИ-помощников. Статус должен стать «ИИ СЕРВЕРА ГОТОВ».
8. Отправь вопрос репетитору. Например: «Объясни, как решать линейные уравнения, и покажи один пример».
9. Добавь задачу и попроси Планировщика распределить её по шагам.
10. Загрузить PDF с текстовым слоем и попроси агента «Разобрать PDF».

## 6. Что хранится и где

- Supabase Auth: email и проверка пароля. Пароли в таблицы StudyFlow не записываются.
- Supabase Database: имя профиля, задачи, события ICS, извлечённый текст PDF и история диалогов.
- Cloudflare Workers AI: получает сообщение, нужную роль, до 10 активных задач, до 16 событий календаря и до 3200 символов текста PDF для генерации ответа.
- Браузер: кэширует данные для отображения и использует сессию Supabase.

У каждого аккаунта своя строка в `studyflow_workspaces`, доступ к которой проверяет RLS. Сервер ИИ принимает только действующий Supabase access token и сам проверяет его через Supabase Auth.

## 7. Бесплатные ограничения и эксплуатация

- Supabase Free: 50 000 monthly active users и 500 MB database в актуальном публичном тарифе; неактивные проекты могут приостанавливаться после недели бездействия.
- Встроенная почта Supabase не подходит для массовой публичной регистрации. Нужен внешний SMTP-провайдер; его бесплатность и лимиты зависят от отдельного провайдера.
- Cloudflare Workers AI: 10 000 Neurons в сутки на бесплатном плане; квота общая для всего сайта, не каждому пользователю отдельно.
- На один аккаунт StudyFlow дополнительно установлено 10 запросов ИИ в сутки.
- Нет гарантии безлимитной или постоянной доступности бесплатных тарифов.
- Для полноценного публичного запуска нужен понятный процесс удаления аккаунта и данных. В текущем MVP самостоятельное удаление аккаунта ещё не реализовано.

Ссылки на официальные ограничения:
- Supabase: https://supabase.com/pricing
- Supabase email: https://supabase.com/docs/guides/auth/rate-limits
- Cloudflare Workers AI: https://developers.cloudflare.com/workers-ai/platform/pricing/
- Cloudflare secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Supabase RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
