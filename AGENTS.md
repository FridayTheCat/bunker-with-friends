# AGENTS.md

## Проект
Онлайн-игра "Бункер" (social deduction). Монорепо npm workspaces: packages/shared (типы, протокол, правила, промпты), packages/server (Express + Socket.IO, состояние в памяти), packages/client (React + Vite + Tailwind + zustand).

## Команды
- npm run build — сборка shared -> server -> client
- npm start — сервер на :4000, раздаёт client/dist
- npm run dev — сервер :4000 + Vite :5173 (HMR)
- npm run lint / lint:fix / format / format:check
- npm run content:validate — валидация всех контент-паков
- npm run test:smoke / test:socket / test:browser
- socket/browser тесты ожидают запущенный сервер на http://localhost:4000 (npm start перед прогоном)

## Контент-паки
Весь игровой контент вынесен в JSON-паки в `packages/shared/src/content/packs/` (базовый пак `base`). Статический реестр в `packages/shared/src/packs/index.ts` с API `BASE_PACK`, `BASE_PACK_ID`, `getPack(id)`, `hasPack(id)`, `listPacks()`, `registerPack(pack)`. Контент-потребляющие функции принимают пак явным параметром со значением по умолчанию `BASE_PACK`. В `game.ts` пак резолвится по `settings.packId` (дефолт `'base'`); `update_settings` принимает `packId`, неизвестный id → ошибка `'Пак не найден'`.

## Окружение
- Windows PowerShell 5.1, не pwsh: нет &&, ||, grep, head; использовать ; или отдельные команды, Select-String, Select-Object -First.
- Set-Content -Encoding utf8 пишет BOM; файлы читать/писать через [System.IO.File]::ReadAllText / WriteAllText с UTF8Encoding(false).
- Node >= 20.

## Точные пути и расширения
- Хуки с JSX имеют расширение .tsx: packages/client/src/hooks/useSocket.tsx (НЕ useSocket.ts).
- Экраны: packages/client/src/screens/{Landing,Lobby,Play,Host}.tsx
- Компоненты: packages/client/src/components/{PromptsTab,SelectWithSearch,CompositeSelect,ErrorBoundary,SessionGate}.tsx
- Сервер: packages/server/src/{game,room,sockets,index,professionOps}.ts
- Shared: packages/shared/src/{types,protocol,rules,professions,prompts,packs,index}.ts
- Тесты: tests/bunker-migration-smoke.js, tests/bunker-round2-test.js, tests/bunker-round2-browser.js
- Документация: README.md, PROJECT_CONTEXT.md, CONTENT.md, SMOKE_TEST.md
- Не выдумывать файлы; сверять путь перед чтением.

## Ключевые механики (не ломать)
- Фаз/раундов/таймеров нет. Голосование запускает/завершает/сбрасывает ведущий; автозавершение только когда все допущенные проголосовали.
- Раскрытие/скрытие в любой момент; повтор уже раскрытого ключа запрещён.
- Состав партии и seats считаются по всем alive, включая оффлайн.
- Наблюдатель: join после started/finished, character=null, не голосует/не раскрывает; после reset_to_lobby становится alive.
- reset_to_lobby только после finished; перегенерирует бункер/катастрофу на сбросе, первый старт использует текущие значения комнаты.
- leave_room/kick_from_lobby/close_room только в лобби; ведущий не может выйти, вместо этого close_room.
- Кик — не бан: возврат по коду и имени возможен; токен кикнутого/вышедшего мёртв.
- Мёртвый токен очищается из localStorage, одна попытка join по сохранённому имени.
- Секретны только нераскрытые характеристики персонажей; бункер/катаклизм публичны.

## Грабли тестов
- Источник истины — host view, не stale view отдельных сокетов.
- waitFor/waitForView предикаты должны терпеть undefined state (try/catch внутри waitFor).
- После leave/kick удалять сокет из room.sockets и room.states; не использовать удалённые id.
- Возврат оффлайн-игрока: новый сокет + reconnect по токену или join, не .connect().
- Перед finish_game гарантировать started=true; перед стартом после leave/kick восполнять состав до minPlayers.
- syncRevealed должен принимать Character | null (наблюдатель).

## Проверка перед коммитом
- npm run build
- npm run lint (0 ошибок)
- npm run content:validate
- npm run test:smoke, test:socket, test:browser (socket/browser с запущенным сервером)
- test:socket прогнать 5 раз подряд без падений
