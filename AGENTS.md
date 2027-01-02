# AGENTS.md

Карта проекта для ИИ-агентов. Подробная архитектура — `PROJECT_CONTEXT.md`, контент — `CONTENT.md`, ручные проверки — `SMOKE_TEST.md`.

## Проект

Онлайн-игра «Бункер» (дискуссионная игра на социальное взаимодействие). Монорепо на npm workspaces:

- `packages/shared` — типы, Zod-схемы протокола, правила, промпты, контент-паки
- `packages/server` — Express + Socket.IO, состояние комнат в памяти
- `packages/client` — React 18 + Vite + Tailwind + zustand

## Окружение

- Windows, **Windows PowerShell 5.1**, не pwsh. Проверка: `$PSVersionTable.PSVersion`.
- Нет `&&`, `||`, `grep`, `head`, `2>/dev/null`. Использовать `;` или отдельные команды, `Select-String`, `Select-Object -First`.
- `Set-Content -Encoding utf8` в 5.1 пишет BOM. Файлы репозитория читать/писать только через `[System.IO.File]::ReadAllText` и `WriteAllText` с `UTF8Encoding(false)`.
- Node >= 22.\n- Browser e2e depends on global WebSocket (Node 22+); does not run on Node 20.
- Зависимость на shared в server и client объявлена как `"@bunker/shared": "*"`. npm не поддерживает протокол `workspace:` (это pnpm/yarn); обычный диапазон резолвится в локальный симлинк.

## Команды

| Команда | Назначение |
|---|---|
| `npm run build` | shared → server → typecheck клиента → vite build |
| `npm start` | сервер на :4000, раздаёт `client/dist` |
| `npm run dev` | сервер :4000 + Vite :5173 (HMR) |
| `npm run lint` / `lint:fix` | ESLint |
| `npm run format` / `format:check` | Prettier |
| `npm run content:validate` | валидация всех контент-паков |
| `npm run check` | lint → format:check → build → content:validate |
| `npm run test:smoke` | сокет-смоук, 37 кейсов |
| `npm run test:socket` | socket e2e |
| `npm run test:browser` | browser e2e (headless Edge через CDP). Конфигурируется через env: BUNKER_BROWSER, BUNKER_HEADLESS, BUNKER_CDP_PORT, BUNKER_SERVER_URL, BUNKER_CLIENT_URL |

`test:socket` и `test:browser` ожидают **запущенный сервер** на `http://localhost:4000`. Локально сервер можно не поднимать вручную: `node scripts/with-server.mjs test:smoke test:socket` поднимет собранный сервер на `PORT` (по умолчанию 4000), дождётся готовности, прогонит скрипты и погасит только свой процесс по PID. Для автономного прогона используйте свободный `PORT`: если на порту уже слушается другой сервер, скрипт дойдёт до готовности по нему и не тронет его. В CI тот же скрипт вызывается из workflow; оба e2e-job'а явно задают `BUNKER_SERVER_URL` и `BUNKER_CLIENT_URL` = `http://127.0.0.1:4000`, а логи уходят артефактами `server-ci-log-socket` и `server-ci-log-browser`. Prettier запинена в `package.json` (`3.10.3`).

## Известные риски CI

- `package-lock.json` сгенерирован на Windows: при `npm ci` на ubuntu возможна нехватка platform-specific optional-зависимостей `rollup`/`esbuild`. Если `static` падает с `Cannot find module '@rollup/rollup-linux-x64-gnu'` — это оно; чинить добавлением явной `optionalDependency` или перегенерацией лока, не отключением job'а.

## Как читать файлы (важно)

- **Не читать целиком** контентные JSON (`content/packs/base/professions.json` ~130 КБ и др.). Достаточно `packs/schema.ts` и размеров из `CONTENT.md`.
- **Не читать целиком** `rules.ts`, `game.ts`, `Host.tsx`, `Play.tsx`, тесты. Искать через `Select-String -Context` и читать найденный фрагмент.
- Перед правками составить инвентаризацию по grep, дальше работать по ней.
- Не выдумывать пути — сверять перед чтением.

## Точные пути

Хуки с JSX имеют расширение `.tsx`:
- `packages/client/src/hooks/useSocket.tsx` — **не** `useSocket.ts`
- `packages/client/src/hooks/useRoomSession.ts`, `useActivePack.ts` — без JSX, `.ts`

Экраны: `packages/client/src/screens/{Landing,Lobby,Play,Host}.tsx`
Компоненты: `packages/client/src/components/{PromptsTab,SelectWithSearch,CompositeSelect,PackSelect,ErrorBoundary,SessionGate,PrivatePeekNotice,Tooltip}.tsx`
Утилиты: `packages/client/src/util/safeStorage.ts`, `store.ts`
Сервер: `packages/server/src/{game,room,sockets,index,professionOps}.ts`
Shared: `packages/shared/src/{types,protocol,rules,descriptions,professions,prompts,skills,effects,content,pure,index}.ts`
Shared/packs: `packages/shared/src/packs/{schema,validate,index}.ts`
Контент: `packages/shared/src/content/packs/{base,mini}/*.json`
Тесты: `tests/bunker-migration-smoke.js`, `tests/bunker-round2-test.js`, `tests/bunker-round2-browser.js`
Скрипты: `scripts/{check,validate-content,extract-content-pack,seed-descriptions,import-fork-content}.mjs`

## Контент-паки и точки входа

Весь игровой контент — в JSON-паках. Реестр и пулы-константы — в `content.ts`.

- `pure.ts` — баррель **без контента**: типы, протокол, схема/валидатор пака, чистые хелперы, функции с обязательным параметром `pack`.
- `content.ts` — JSON-паки, `BASE_PACK`, реестр (`getPack`, `hasPack`, `listPacks`, `listPackManifests`, `registerPack`), пулы-константы.
- `index.ts` = `pure` + `content` (для сервера и тестов).

### Правило для клиента

Клиент импортирует **исключительно** из `@bunker/shared/pure`. Запрет закреплён правилом `no-restricted-imports` в `eslint.config.mjs`.

Причина: любой импорт из полного барреля тянет `content.ts` со всеми JSON в клиентский бандл. Разделение точек входа дало −43,8 % размера бандла.

Контент-потребляющие функции принимают пак **обязательным** параметром. Молчаливый fallback на base при `pack === null` не допускается — клиент показывает «Загрузка пака…».

### Доставка паков

Сервер хранит только `settings.packId`. Полный пак клиент получает по запросу:

- `get_pack` → callback с `{ ok, pack }` + событие `pack_data`
- `get_pack_list` → callback с `{ ok, packs }` + событие `pack_list` (манифесты: `id`, `name`, `version`, `counts`, `tags` — без контента)

Хук `useActivePack(roomCode, packId)` эмитит `get_pack`, слушает `pack_data`, кеширует в `localStorage` по `packId` + `version`, отдаёт `Pack | null`. Селектор пака в лобби строится из манифестов, не из `listPacks()`. Селектор — кастомный дропдаун `PackSelect` с фиксированной шириной (`w-56`), бейджами тэгов (`TAG_STYLES`) и вертикальным скроллом списка; поле «Минимум игроков» и селектор пака живут в панели «Настройки партии» лобби (в шапке — только строка статистики). Под селектором — размеры пулов из манифеста (`professions`/`catastrophes`/`bunkerLocations`) и зарезервированный слот подсказки `demo` (`pack-demo-hint` в `pack-demo-slot`, текст только для `demo`-паков). Панель ведущего (`HostPanel`) показывает баннер ошибки `role="alert"` с кнопкой закрытия `×` (`aria-label="Закрыть"`) и автоскрытием через 8 с.

### Новые поля контента и skills

Все новые поля пака опциональны: `professions[].skills`, `abilities[].effect`, `poolEntry.skill`, `poolEntry.consumable`. Схема в `packs/schema.ts`, проверки в `packs/validate.ts` (известные id, дублей в `skills` нет, формат и наличие `effect` в словаре `EFFECT_IDS`). Словарь навыков — `packages/shared/src/skills.ts` (18 id, `SKILLS`/`SkillId`/`SKILL_IDS`/`getSkillName`), таксономия эффектов — `packages/shared/src/effects.ts` (45 кодов, `EFFECTS`/`EFFECT_IDS`/`getEffect`, виды `manual`/`inspect`/`events`/`rewrite`); добавление навыка или эффекта — правка кода, не JSON. `effect` — ключ/инструкция ведущему, не автоприменение; UI помечает `events`/`rewrite` бейджем «пока как аргумент». `inspect` — рабочий тайный просмотр через панель ведущего, бейджа не имеет. Группы (б) «тайный просмотр», (в) очки/события и неизвестные коды ожидают механиков; разделение `events`/`rewrite` предварительное. Импорт данных — `scripts/import-fork-content.mjs` (не в сборке).

### Тултипы и описания

`packages/shared/src/descriptions.ts` — чистый резолвер `resolveDescriptions(key, value, pack)` (реэкспорт из `pure.ts`, контент только параметром): `health` через `parseHealthString` (диагнозы, телосложение отрезается), `phobia`/`hobby` через `parsePhobiaText`/`parseHobbyText`, `trait`/`bigInventory`/`backpack`/`fact` — по пулу пака; только записи с непустым `description`, дедуп по имени, порядок как в value, неизвестное → []. `normalize` тянет ё→е, trim и lowercase. `resolveBunkerLocation(pack, location)` в том же файле (реэкспорт через `pure.ts`): normalize-матч по `pack.bunker.locations` (по имени, fallback id) возвращает непустой `description` или null. В `Play.tsx` и `Host.tsx` в блоке/секции «Бункер» под строкой локации выводится абзац `text-xs text-slate-400` с этим текстом; при пустом описании (mini) абзаца нет, тултип не используется — описание показывается целиком, как у катастрофы.
`packages/client/src/components/Tooltip.tsx` — без зависимостей: `<span>`-обёртка, поповер absolute z-30; hover/focus показ, mouseleave/blur/Escape скрытие, tap на touch переключает; пустой content не рендерит.

### Промпты и описания

`packages/shared/src/prompts.ts`: `describeCharacter(character, pack)` возвращает plain-значения полей без пояснений. `generateSurvivalPrompt` после `местоположение: …` добавляет `описание места: …` при непустом `resolveBunkerLocation`; описание катастрофы идёт целиком, без внутренней обрезки. `PromptsTab` переиспользует общий `describeCharacter` и `resolveBunkerLocation`; в промпты включаются описание катастрофы и описание места там, где по смыслу нужны, поля персонажа — plain, способности не добавляются. Внутриигровые тултипы по-прежнему показывают описания — отдельный механизм. Промпты — host-only через `get_full_characters`, payload не-ведущему не расширяется. Катастрофы: 26/26 base, источник `scripts/descriptions/catastrophes.mjs`, посев `scripts/seed-catastrophe-descriptions.mjs` (авторитетная перезапись), версия pack.json 7; тексты ≤900, без переносов/латиницы, попарно уникальны.
Правило видимости: тултип ТОЛЬКО там, где значение видно — своя карта всегда, чужие только раскрытые; пустое значение без тултипа. Один тултип на значение, не на сегменты; вёрстка ячеек не ломается (inline обёртка, перенос сохраняется). Описание — публичная справка, не секрет.
Пилот контента — `scripts/seed-descriptions.mjs`: первые 5 диагнозов и 5 фобий, версия base 4, идемпотентно; один текст на состояние, степень отдельно, вариантов по степеням не плодить. Тесты: `testDescriptionResolver` (socket) и case 4 в `bunker-round2-browser.js`.

## Ключевые механики (не ломать)

- Фаз, раундов, таймеров нет. Голосование запускает/завершает/сбрасывает ведущий; автозавершение только когда проголосовали все допущенные.
- Приватность голосования проверяется и в `state` (hostOnly-фильтрация `voteCounts`/`pendingElimination` при `voting`, `voteTarget === null` у чужих), и в исходящих эвентах: цель голоса не транслируется никому во время активного голосования, отдельным `emit` или иначе.
- Раскрытие/скрытие в любой момент; повтор уже раскрытого ключа запрещён.
- Состав партии и `seats` считаются по всем `alive`, **включая оффлайн**.
- **Места:** авто `seatsFor(alive)` или `Room.seatsOverride` (ведущий, 2..participantCount, целое). Override живёт до `reset_to_lobby`, не пересчитывается при выходе/кике и не клампится; финал сравнивает живых с override. `set_seats` — host_action, только ведущий, до финала; `null` возвращает авто. Редактирование — только во вкладке «Редактирование» панели ведущего (`Host.tsx`, блок «Места в бункере», draft commit на blur/Enter, «Авто» → null, disabled при finished); в лобби только чтение (`view.seatsOverride`/«авто»/«(вручную)»). Ввод в блоке редактирования ограничен `view.players.length + 1` (`max` и кламп в `onChange`; пусто — «авто»). Пересчёт только через `seatsForRoom`.
- Тултип (`components/Tooltip.tsx`) рендерится порталом в `document.body` с `position: fixed`: иначе поповер внутри `<td>` обрезается `overflow-x-auto` и расширяет раскладку. Позиция — из `getBoundingClientRect` триггера (слева по левому краю, сверху `rect.bottom + 6`), затем clamp в вьюпорт; при нехватке снизу — над триггером; пересчёт на scroll (capture) и resize, листенеры снимаются при закрытии/размонтировании. Ширина `22rem`, `maxWidth: calc(100vw - 16px)`, `z-[60]`. Контент — только `description` (не имя), несколько записей через `\n\n`; `resolveDescriptions` и его сигнатуру не менять. В окне тайного просмотра (`PrivatePeekNotice`) тултип оборачивает значение по тому же правилу; при пустом `resolveDescriptions` значение рендерится без тултипа.
- Наблюдатель: `join` после `started`/`finished`, `character = null`, не голосует и не раскрывает; после `reset_to_lobby` становится `alive`.
- `reset_to_lobby` только после `finished`; перегенерирует бункер и катастрофу **на сбросе**, первый старт использует текущие значения комнаты.
- `leave_room` / `kick_from_lobby` / `close_room` только в лобби. Ведущий не может выйти — вместо этого `close_room`.
- Кик — не бан: возврат по коду и имени возможен, токен кикнутого мёртв.
- Мёртвый токен стирается из `localStorage`, одна попытка `join` по сохранённому имени.
- При обмене характеристикой флаг раскрытия остаётся **у игрока**; исключение — ключи `professionAbility:<entryId>` переезжают вместе с записью профессии.
- Секретны только нераскрытые характеристики персонажей. Бункер и катаклизм публичны.
- Жетоны поддержки публичны: `_supportToken` (0/1/2) и `groupSupportToken` видны в view всех игроков и в host view. `set_support` только ведущий, только при started && !finished; личный жетон с value>0 при уже имеющемся — ошибка, value=0 всегда разрешён; исключённый — ошибка; исключение и сброс до лобби обнуляют жетоны. Жетон сгорает при применении эффекта (механика ведущего, не авто).
- Тайный просмотр (`private_peek`): только ведущий, `started && !finished`, `source.character !== null`, `receiver` существует, `sourceId !== receiverId`, `key ∈ REVEAL_KEYS`. Значение читается из `room.players` (не из маски) и отправляется отдельным событием только сокетам получателя; TTL 15 с, состояния в `Room`/снапшоте нет, `revealed` не ставится. Журнал — `hostOnly` факт без значения. Жетон поддержки = повторная передача.
- Смена пака открепляет закреплённую катастрофу, если её id нет в новом паке.

## Грабли тестов

- Источник истины — **host view**, не stale view отдельных сокетов.
- Предикаты `waitFor` / `waitForView` должны терпеть `undefined` (try/catch внутри `waitFor`).
- После leave/kick удалять сокет из `room.sockets` и `room.states`; не использовать удалённые id.
- Возврат оффлайн-игрока: новый сокет + `reconnect` по токену или `join`. Не `.connect()`.
- Перед `finish_game` гарантировать `started = true`. Перед стартом после leave/kick восполнять состав до `minPlayers`.
- `syncRevealed` принимает `Character | null` (наблюдатель).
- Проверки способностей в mini-комнате делать с `getPack('mini')`, не с `BASE_PACK`.
- Жетоны публичны, проверять видимость у всех: `me._supportToken`, записи чужих `players[]._supportToken`, `groupSupportToken` на верхнем уровне view.
- Приватные события (`private_peek`) не в `state`; проверять отдельным слушателем на получателе и пустыми массивами у источника/наблюдателя. Browser-порядок: сначала `setSession(receiver)` и ожидание рендера, затем триггер отдельным host-сокетом; для UI-блока ведущего держать страницу в receiver-сессии, проверять только рендер блока, а доставку — сокетом.
- `seats` пересчитывать только через `seatsForRoom` (не руками и не `seatsFor` при override).
- Контролируемые инпуты с серверным коммитом на keystroke откатывают ввод (например, «1» < 2) — локальный draft + commit на blur/Enter; при ошибке не откатывать draft, синхронизировать по следующему успешному ответу.

## Проверка перед коммитом

- `npm run build`
- `npm run lint` — 0 ошибок
- `npm run content:validate`
- `content:validate` и скрипты экстракции контента требуют собранного `@bunker/shared` (dist). `npm run check` теперь идёт lint → format:check → build → content:validate.
- `npm run test:smoke`
- `npm run test:socket` — 5 прогонов подряд
- `npm run test:browser` — 3 прогона подряд

## Git

`main` — линейная история рабочих состояний. Ветки сливаются через **squash**; после squash ветку продолжать нельзя (её коммиты не стали предками `main`) — всегда новая ветка от свежего `main`.

История была один раз переписана снапшотами деревьев (`git commit-tree`): 68 коммитов свёрнуты в 13 логических блоков, промежуточные и нерабочие состояния исключены. Код при этом не менялся.

`.git-blame-ignore-revs` содержит SHA форматирующего коммита Prettier, актуальный для текущей истории. Форматирующий коммит обязан оставаться отдельным: если смешать его с функциональными правками, игнорировать его будет нельзя — вместе с форматированием спрячутся реальные изменения. При новой переписи истории SHA пересчитать и обновить файл.

Browser e2e waits for committed document (origin/pathname/readyState) before touching localStorage; navigations are absolute from CLIENT. This avoids the about:blank race under --headless=new.
## Описания и тултипы контента
Все диагнозы (77) и фобии (54) base-пака имеют описания. Источники текстов: scripts/descriptions/*.mjs. Посев: scripts/seed-descriptions.mjs (forceIds для перезаписи, версия pack.json 5). Формат: «Название — суть, следствие в бункере», ≤160 символов, без переносов, одно описание на состояние. Тултип показывает только description. Катастрофы (26) base-пака описаны расширенными текстами (≤900, без переносов/латиницы, уникальны; источник `scripts/descriptions/catastrophes.mjs`, посев `scripts/seed-catastrophe-descriptions.mjs`, версия pack.json 7).
