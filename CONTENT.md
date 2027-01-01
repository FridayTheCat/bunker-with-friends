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
| `professions.json` | `[{ id, name, description?, abilities: { amateur?, experienced?, professional?, expert? } }]` |
| `specialCards.json` | `[{ id, name, description, voteAffecting }]` |
| `catastrophes.json` | `[{ id, name, description, surfaceDanger, survivalRate, stayDuration }]` |
| `traits`, `hobbies`, `phobias`, `diagnoses`, `orientations`, `builds`, `bigInventory`, `backpack`, `facts` | `[{ id, name, description? }]` |
| `bunker.json` | `{ locations, contents, features, preferredContents: { <catastropheId>: [<contentName>] } }` |

`abilities` — объект `{ name, description }` на каждую градацию. Поле `description` у остальных секций есть в схеме, но пока не заполнено (задел под тултипы).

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

Способности профессий пока заглушки: «тестовое название - {профессия}» / «тестовое описание - {градация}». Реальный контент — позже. Порядок силы: `ABILITY_TIERS = amateur, experienced, professional, expert`.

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
| `scripts/extract-content-pack.mjs` | извлечь base-пак из кода в JSON (исторический, для сверки) |
| `scripts/validate-content.mjs` | валидировать все паки (`npm run content:validate`) |
| `scripts/check.mjs` | lint → format:check → content:validate → build |

В сборку не включаются.

## Планы по контенту

- Описания болезней, фобий и прочего + тултипы (поле `description` в схеме уже есть)
- Реальные способности профессий вместо заглушек
- События раундов (секция `events` в паке — задел)
- Snapshot-restore (пак обязан попадать в снапшот)
