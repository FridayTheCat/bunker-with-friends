# Контент и разнообразие — Bunker

Справочник по контент-пакам: структура, размеры пулов, валидация, механики генерации.

## Где живёт контент

Весь игровой контент вынесен из кода в JSON-паки: `packages/shared/src/content/packs/<id>/`. Сейчас два пака — `base` (полный) и `mini` (демонстрационный, для проверки протаскивания паков).

Реестр паков и пулы-константы — в `packages/shared/src/content.ts`. Чистая точка входа без контента — `packages/shared/src/pure.ts`. Код в `rules.ts` и `professions.ts` захардкоженных пулов не содержит.

## Структура пака

Каждый пак — папка с файлами:

| Файл | Форма |
|---|---|
| `pack.json` | `{ id, version, name, tags?: string[] }` |
| `pack.json` tags | опционально, массив слагов `[a-z0-9-]`, до 8 шт., уникальны внутри пака. Рисуются бейджами в `PackSelect` (`TAG_STYLES`); отсутствуют — без бейджей |
| `professions.json` | `[{ id, name, description?, skills?: SkillId[], abilities: { amateur?, experienced?, professional?, expert? } }]` |
| `specialCards.json` | `[{ id, name, description, voteAffecting }]` |
| `catastrophes.json` | `[{ id, name, description, surfaceDanger, survivalRate, stayDuration }]` |
| `traits`, `hobbies`, `phobias`, `diagnoses`, `orientations`, `builds`, `bigInventory`, `backpack`, `facts` | `[{ id, name, description?, skill?: SkillId, consumable?: boolean }]` |
| `bunker.json` | `{ locations, contents, features, preferredContents: { <catastropheId>: [<contentName>] } }`; элементы локаций/содержимого/фич могут содержать `skill?` |

`abilities` — объект `{ name, description, effect? }` на каждую градацию. Поле `description` есть у пуловых секций. Пилот: 5 из 77 диагнозов и 5 из 54 фобий заполнены (скрипт `scripts/seed-descriptions.mjs`, идемпотентный), остальные — постепенно. Одно описание на состояние, степень и телосложение — отдельно; вариантов по степеням не плодим. Резолвер `resolveDescriptions` нормализует ё/е и регистр.

### Авторство и новые опциональные поля

Тексты способностей профессий, словарь навыков и разметка `skill`/`consumable` у предметов, хобби и содержимого бункера импортированы из форка `martitrofan/bunker-with-friends`, коммит `00aa89a07e43ac5ea859b1604b635c671216a401`. Лицензия проекта та же. Импорт — скрипт `scripts/import-fork-content.mjs` (только данные, без cherry-pick и без изменения игрового кода).

Все новые поля опциональны и не влияют на генерацию/правила:

| Поле | Где | Тип | Смысл |
|---|---|---|---|
| `skills` | `professions[]` | массив известных `SkillId`, 1–3 | навыки профессии, первый — основной |
| `effect` | `professions[].abilities[*]` | слаг `[a-z0-9-]` или camelCase id | ключ эффекта/инструкция ведущему, не автоприменение |
| `skill` | `hobbies`, `diagnoses`, `phobias`, `traits`, `orientations`, `builds`, `bigInventory`, `backpack`, `facts`, `bunker.locations/contents/features` | известный `SkillId` | навык предмета/характеристики |
| `consumable` | `bigInventory`, `backpack` (и схема `poolEntry`) | boolean | расходуемый предмет (в форке заполнен не у всех) |

Схема `packs/schema.ts` принимает эти поля; `packs/validate.ts` проверяет, что `skills`/`skill` — известные id, дублей в `skills` нет, а `effect` — слаг/camelCase и код есть в таксономии эффектов (`EFFECT_IDS`). Отсутствие поля `consumable` — неизвестно, требует разметки; НЕ трактовать как `false`. Поля без форк-данных остаются отсутствующими (например, `skill` у `bunker.features/locations` в форке нет, `consumable` — не у всех предметов). База: `version` 1 → 2 (инвалидация клиентского кэша); `mini` не менялся.

### Словарь навыков (код)

`packages/shared/src/skills.ts` — закрытая таксономия 18 навыков: `medicine` Медицина, `science` Наука, `craft` Ремесло, `psych` Психология, `supply` Снабжение, `survival` Выживание, `security` Безопасность, `farm` Земледелие, `detect` Разведка, `mechanics` Механика, `build` Строительство, `electric` Электрика, `tech` Техника, `talk` Переговоры, `teach` Обучение, `morale` Мораль, `food` Продовольствие, `lead` Лидерство. Это не секция пака: добавление навыка — правка кода (и обновление импортированного контента), а не JSON. Экспорт: `SKILLS`, `SkillId`, `SKILL_IDS`, `getSkillName(id)`.

### Таксономия эффектов (код)

`packages/shared/src/effects.ts` — закрытая таксономия 45 кодов эффектов: `EFFECTS`, `EFFECT_IDS`, `getEffect(code)`, `EffectKind`. 4 вида:

- `manual` (19 кодов) — исполнимо ведущим через существующую панель: `audit`, `calm`, `cure`, `cureTwo`, `ease`, `find`, `fix`, `garden`, `group`, `harvest`, `mentor`, `relief`, `repair`, `salvage`, `school`, `teachSelf`, `therapy`, `train`, `upgrade`.
- `inspect` (5 кодов) — рабочий тайный просмотр через панель ведущего: `inspect`, `inspectBag`, `inspectFact`, `investigate`, `readFear`.
- `events` (19 кодов) — ждёт дизайна событий: `choose`, `coach`, `diagnose`, `defend`, `escort`, `help`, `guard`, `inspire`, `master`, `peek`, `peekType`, `predictFood`, `rally`, `repel`, `rescue`, `saveEither`, `saveFood`, `saveObject`, `skip`.
- `rewrite` (2 кода) — ссылается на механики, которых не планируется (очки, групповой кризис), текст подлежит переработке: `improvise`, `unity`.

Метка (`label`) — короткая подсказка для ведущего: `manual` → «Применяется ведущим вручную», `inspect` → «Тайный просмотр через панель ведущего», `events` → «Требует механики событий — в разработке», `rewrite` → «Текст будет переработан».

Добавление кода — правка кода (`effects.ts`), а не JSON; `packs/validate.ts` отвергает `effect`, отсутствующий в `EFFECT_IDS`, с ошибкой `unknown effect "<code>"`. Разделение `events`/`rewrite` предварительное, уточняется после ревизии текстов; `manual`/`inspect` финальные. UI показывает бейдж только для `events`/`rewrite` («пока как аргумент»), `inspect` — рабочий инструмент ведущего, и не меняет тексты способностей.

В `base/professions.json` 616 способностей: manual 256, events 261, inspect 82, rewrite 17; все `effect` известны словарю, сирот нет. Сводка по кодам — `docs/effects-review.md`.

## Размеры пулов

### base

| Пул | Размер |
|---|---:|
| PROFESSIONS | 154 |
| HOBBIES | 98 |
| TRAITS | 89 |
| BUILDS | 26 |
| DIAGNOSES | 77 |
| PHOBIAS | 54 |
| BACKPACK | 105 |
| BIG_INVENTORY | 115 |
| CATASTROPHES | 26 |
| BUNKER_LOCATIONS | 30 |
| BUNKER_CONTENTS | 88 |
| BUNKER_FEATURES | 54 |

### mini

16 профессий, 16 хобби, 16 единиц крупного инвентаря. Особенности:

- **Профессии**: id с префиксом `mini-` (`mini-hirurg`), имена без префикса (`Хирург`). Отдельные сущности, не пересекаются с base по id.
- **Остальные секции**: id совпадают с base (`ohota`, `dizel-generator`), имена с префиксом `Mini ` (`Mini Охота`). Это позволяет тестам отличать контент по имени.

Актуальные размеры любого пака — через `listPackManifests()` или сокет `get_pack_list`.

## Реестр паков

В памяти, синхронно, без чтения диска и сети. В shared нет `fs` / `path` / `process` / `require` / динамического `import()`.

| Функция | Поведение |
|---|---|
| `BASE_PACK`, `BASE_PACK_ID` | базовый пак и его id (`'base'`); id также экспортируется из `pure.ts` |
| `getPack(id)` | вернуть пак, бросает `Error('Пак не найден')` при неизвестном id |
| `hasPack(id)` | проверить наличие |
| `listPacks()` | все зарегистрированные паки (с контентом) |
| `listPackManifests()` | манифесты: `id`, `name`, `version`, `counts`, `tags` — без массивов контента. `counts` содержит `professions`, `hobbies`, `diagnoses`, `phobias`, `traits`, `specialCards`, `catastrophes`, `bunkerLocations` |
| `registerPack(pack)` | зарегистрировать с валидацией |

Реестр засеивается `base` и `mini` при загрузке модуля. Оба участвуют в селекторе лобби.

## Точки входа

- `pure.ts` — типы, протокол, `packs/schema.ts`, `packs/validate.ts`, чистые хелперы, функции с обязательным `pack`. **Клиент импортирует только отсюда** (`@bunker/shared/pure`).
- `content.ts` — JSON-паки, реестр, пулы-константы.
- `index.ts` = `pure` + `content` — для сервера и тестов.

Пулы-константы (`HOBBIES`, `PHOBIAS`, `DIAGNOSES`, `TRAITS`, `ORIENTATIONS`, `BUILDS`, `BIG_INVENTORY`, `BACKPACK`, `FACTS`) используются в коде как массивы имён; `PROFESSIONS`, `SPECIAL_CARDS`, `CATASTROPHES` — как массивы объектов. Все производны от `BASE_PACK`.

## Пак как обязательный параметр

Дефолтов `pack = BASE_PACK` в контент-потребляющих функциях нет:

- `rules.ts`: `generateCharacter`, `generateCatastrophe`, `generateBunker`, `randomizeCharacteristic`, `randomCharacteristicValue`, `randomDiagnosisValue`, `generateHealthElements`, `regenerateHealth`, `getProfessionAbility`, `getEntryAbility`, `characterTextValue`, `formatProfession`
- `professions.ts`: `getProfessionById`, `getProfessionByName`
- `prompts.ts`: `describeCharacter`, `generateSurvivalPrompt`
- `professionOps.ts`: `pickFreeProfession`, `pickFreeHobby`, `pickFreeBigInventory`, `findProfession`, `parseProfessionInput`, `entryAbility`, `syncRevealed`

В `game.ts` пак резолвится хелпером `packFor(room)` по `settings.packId` и пробрасывается во все вызовы.

Сигнатуры генераторов:
- `generateCharacter(used, pack, forceHealth?, rng?)`
- `generateCatastrophe(pack, id?, rng?)`
- `generateBunker(pack, rng?, catastropheId?)`
- `regenerateHealth(currentHealth, pack, rng?)`

## Валидация

`packs/validate.ts` — `validatePack(pack): ValidationError[]`. Проверяет:

- уникальность `id` внутри каждой секции
- `name` не пустой и не содержит `", "` (списки склеиваются через `splitList` / `joinList`)
- у `hobbies`, `phobias`, `diagnoses` — `name` без `(` и `)`
- `abilities`: только ключи `amateur` / `experienced` / `professional` / `expert`, у каждой непустые `name` и `description`
- `preferredContents` ссылается на существующий id катаклизма и существующие имена содержимого бункера
- размеры пулов для 15 человек: профессии, хобби, крупный инвентарь ≥ 15
- `tags` (если есть) — уникальны внутри пака, слаги `[a-z0-9-]`, до 8
- `survivalRate` — конечное число, `stayDuration` парсится форматом `parseStayWindow`

Схема (`packs/schema.ts`, Zod) дополнительно требует непустые массивы во всех секциях.

Команда: `npm run content:validate` — валидирует все паки в `content/packs/*`.

## Как добавить пак

1. Создать папку `packages/shared/src/content/packs/<id>/` с полным набором файлов из таблицы выше.
2. Собрать объект пака и зарегистрировать в `content.ts` (импорт JSON + запись в `registry`).
3. `npm run content:validate` — убедиться, что пак проходит.
4. (опционально) `pack.json` может содержать `tags` — они рисуются бейджами в селекторе пака (`PackSelect`, `TAG_STYLES`; demo → янтарный, new → acid, hot → alarm, beta → teal).
5. Пак автоматически появится в селекторе лобби (селектор строится из манифестов).

JSON-файлы клиент в бандл не тянет — пак приходит по сокету.

## Форматы строк персонажа

Генератор добавляет метки в скобках:

- `profession` — «Название (метка стажа)»
- `health` — «диагноз (степень) · телосложение: X» либо «Идеально здоров · телосложение: X»; несколько диагнозов через `", "`
- `hobby` — «Название (уровень)», несколько через `", "`
- `phobia` — «Название (степень)», несколько через `", "`

Разделитель списка — `", "` (запятая + пробел), поэтому имена не могут его содержать.

## Здоровье

- При старте каждому живому игроку выдаётся **ровно 1 элемент**: либо «Идеально здоров», либо один диагноз со степенью. Телосложение добавляется всегда.
- Квота здоровых — около 25 % от числа игроков: случайное округление `0.25 · N`, минимум 1.
- «Идеально здоров» не сосуществует с диагнозами: при добавлении диагноза маркер исчезает, при удалении последнего — возвращается.
- `regenerateHealth` сохраняет число слотов.
- «Добавить случайно» для здоровья добавляет только болезнь.
- Степени: **лёгкая, средняя, тяжелая, критическая**. Поддерживаются при установке, рандомизации, перегенерации и обмене.

## Градации стажа и уровни хобби

Стаж (`experienceLabel`), месяцев:

| Градация | Месяцы | Способность |
|---|---|---|
| Новичок | 1–3 | нет |
| Стажёр | 4–12 | нет |
| Любитель | 13–24 | есть |
| Опытный | 25–60 | есть |
| Профессионал | 61–120 | есть |
| Эксперт | 121–180 | есть |

Уровни хобби (`hobbyLabel`): Новичок, Любитель, Опытный, Продвинутый, Мастер (гуру).

Степени фобии: лёгкая, выраженная, паническая.

**Случайный выбор равновероятен по градациям**, не по месяцам: сначала выбирается одна из 6 градаций стажа (или 5 уровней хобби), затем месяцы внутри диапазона. Следствие: Новичок/Стажёр выпадают с шансом ≈ 1/3, то есть примерно треть случайных профессий без способности.

Хелперы: `randomExperienceMonths(rng)`, `randomHobbyLevel(rng)`, `randomExperienceMonthsDifferent(oldMonths, rng)` — последний исключает старую градацию.

Ручная установка стажа числом или градацией (`monthsForTier`) и ручные уровни хобби не меняются.

Способности профессий — реальные данные форка (не заглушки): все 154 профессии имеют 4 градации с `name`, `description` и `effect`, плюс `skills` (1–3 известных id). Тексты группы (в) импортированы как есть; их переработка — отдельно. Порядок силы: `ABILITY_TIERS = amateur, experienced, professional, expert`.

## Effect и известные ограничения

`effect` — ключ эффекта. В текущем коде он интерпретируется как инструкция ведущему (через текст способности), а не как автоприменение; механики очков/событий пока нет, тайный просмотр реализован через панель ведущего (`private_peek`). Импортированные значения: 616, 45 различных.

| Группа | Смысл | Количество | Коды |
|---|---|---|---|
| (а) | исполнимо ведущим руками через существующую панель | 216 | audit 23, ease 23, find 23, fix 23, salvage 22, cure 19, calm 13, group 12, harvest 11, teachSelf 11, repair 10, upgrade 10, garden 9, cureTwo 7 |
| (б) | исполняется тайным просмотром через панель ведущего | 70 | inspectFact 20, inspect 19, investigate 19, readFear 12 |
| (в) | ждёт механик очков/событий | 253 | master 30, coach 26, peek 24, rescue 22, help 20, rally 20, choose 17, inspire 17, predictFood 17, peekType 13, diagnose 10, saveFood 9, escort 8, guard 8, saveEither 7, saveObject 5 |
| неизвестные | не угадывать, нужна отдельная проработка | 77 | school 14, inspectBag 12, unity 12, mentor 9, train 9, improvise 5, relief 5, skip 4, therapy 3, defend 2, repel 2 |

Known issue: часть текстов способностей группы (в) ссылается на очки и события, которых в проекте пока нет; их тексты импортированы как есть, вопрос переработки решается отдельно. Тексты группы (б) описывают тайный просмотр, который доступен через панель ведущего. Описания: заполнено 10/131 (5/77 диагнозов, 5/54 фобий) пилотом; остальное постепенно.

## Уникальность и произвольный текст

Уникальность — ограничение **случайного выбора**, а не запрет ведущему.

| Действие | Уникальность | Справочник |
|---|---|---|
| Случайная раздача / рандомизация / случайное добавление | профессии, хобби, крупный инвентарь не повторяются между игроками | из пула |
| «Добавить текстом» | не проверяется ни для одного ключа | профессия, хобби, фобия, диагноз, степень — проверяются |
| «Установить / Заменить» — профессия | **проверяется** («уже занята другим игроком») | проверяется |
| «Установить / Заменить» — хобби, фобия | не проверяется | проверяется |
| «Установить / Заменить» — черта, инвентарь, рюкзак, факт | не проверяется | не проверяется |

Таблица описывает целевое поведение. Текущие отклонения — в разделе «Известные расхождения кода с целевым поведением».

При исчерпании пула — понятная ошибка («Профессии в комнате закончились» и т.п.).

## Семантика сроков

- **Катаклизм** = окно опасности поверхности. Его `stayDuration` — насколько долго поверхность опасна. О ресурсах бункера ничего не говорит.
- **Бункер** = ресурсная автономность. Его `stayDuration` (в UI «Автономность бункера») **вычисляется из окна катаклизма**: середина диапазона в месяцах × случайный коэффициент 0.6–1.4, округление до месяцев, вывод в тех же единицах, что у катаклизма.
- **Еда** (`food` + `foodNote`) — отдельный модификатор. Нехватка означает вылазки наружу независимо от автономности.

Если `catastropheId` не передан или не найден, используется дефолтное окно «6-12 месяцев».

## Катаклизмы base (26)

Первые 12 id сохранены для совместимости со снапшотами: `nuclear_winter`, `pandemic`, `solar_flare`, `volcanic_winter`, `asteroid`, `emp`, `chemical`, `bioweapon`, `flood`, `ice_age`, `radiation`, `anomaly`.

Остальные 14: `nanoswarm`, `cordyceps`, `gravity_anomaly`, `ai_revolt`, `prion_zombies`, `eternal_night`, `acid_rain`, `rat_plague`, `magnetic_flip`, `moon_dust`, `silence_plague`, `solar_second_wave`, `ocean_anomaly`, `crop_blight`.

`preferredContents` — карта «катаклизм → 2–3 предпочтительных содержимого бункера». В `generateBunker` с вероятностью 0.5 один элемент содержимого берётся из предпочтительных для текущего катаклизма. Полная карта — в `content/packs/base/bunker.json`.

## Скрипты

| Скрипт | Назначение |
|---|---|
- `scripts/seed-descriptions.mjs` | пилотно заполнить описания 5 диагнозов и 5 фобий, поднять версию base до 4; идемпотентно
| `scripts/seed-location-descriptions.mjs` | перезаписать описания 30 локаций бункера из `scripts/descriptions/locations.mjs`, поднять версию base до 6; идемпотентно |
| `scripts/extract-content-pack.mjs` | извлечь base-пак из кода в JSON (исторический, для сверки) |
| `scripts/import-fork-content.mjs` | импорт новых данных (`skills`, `effect`, `consumable`, `description`) из форка в base; не в сборке |
| `scripts/validate-content.mjs` | валидировать все паки (`npm run content:validate`) |
| `scripts/check.mjs` | lint → format:check → content:validate → build |

В сборку не включаются.

## Планы по контенту

- Описания болезней и фобий: пилот 10/131 (5/77 и 5/54), резолвер `resolveDescriptions` нормализует ё/е и регистр, остальное постепенно; один описательный текст на состояние, степень отдельно
- Описания локаций бункера: 30/30 готовы (источник `scripts/descriptions/locations.mjs`, посев `scripts/seed-location-descriptions.mjs`); содержимое и возможности бункера — пока без описаний, следующий шаг
- Интерпретация `effect`: механики группы (б) «тайный просмотр» и группы (в) очков/событий; группа (а) — ведущий вручную
- События раундов (секция `events` в паке — задел)
- Snapshot-restore (пак обязан попадать в снапшот)

## Описания
Все диагнозы (77) и фобии (54) base-пака имеют описания. Источники: scripts/descriptions/*.mjs. Посев: scripts/seed-descriptions.mjs (forceIds для перезаписи, версия pack.json 5). Формат: «Название — суть, следствие в бункере», ≤160 символов, без переносов, одно описание на состояние.
Локации бункера (30) base-пака описаны дословно из `scripts/descriptions/locations.mjs`; посев `scripts/seed-location-descriptions.mjs` перезаписывает `description` (авторитетный источник) и идемпотентен, версия base/pack.json 6. Катастрофы (26) base-пака описаны расширенными текстами из `scripts/descriptions/catastrophes.mjs`; посев `scripts/seed-catastrophe-descriptions.mjs` авторитетно перезаписывает `description`, идемпотентен и поднимает `pack.json` до 7. Требования: непустой текст, ≤900 символов, без переносов строк и латиницы, попарно уникальный; 26/26. Содержимое и возможности бункера — пока без описаний, следующий шаг. В промптах ведущего включаются описание катастрофы и описание места (локации бункера) там, где по смыслу нужны (промпт катаклизма, бункера, выживших, моделирования); поля персонажа остаются plain-значениями без пояснений, способности в промпты не включаются. Внутриигровые тултипы по-прежнему показывают описания — это отдельный механизм. Промпты host-only через `get_full_characters`.

Символьный состав: допустимы кириллица (включая ё/Ё), цифры, пробел и пунктуация `.,;:!?—–-«»()%№/`. Латиница запрещена — посев и тест падают на первом встреченном латинском тексте.

Особенности пула: autofobiya и eremofobiya близки по смыслу (одиночество / быть покинутым), тексты разведены намеренно, записи не удалять — удаление меняет размер и порядок пула, на котором завязан randomPick. gemofobiya и hemofobiya — разные страхи (кровь и химические вещества), тексты корректны.
