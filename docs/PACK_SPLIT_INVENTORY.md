# Инвентаризация цепочек импорта контента (этап рефакторинга PACK_SPLIT)

> **Исторический документ.** Составлен на этапе 2 и отражает состояние кода ДО разделения точек входа. После рефакторинга клиент импортирует только `@bunker/shared/pure`, пак передаётся явно, контент JSON не попадает в клиентский бандл. Актуальная структура точек входа описана в `PROJECT_CONTEXT.md` и `CONTENT.md`.


## A. Статические импорты контентных JSON

Все в `packages/shared/src/packs/index.ts`:

| Файл:строка | Строка |
|---|---|
| packs/index.ts:4 | `import basePackJson from '../content/packs/base/pack.json'` |
| packs/index.ts:5 | `import baseProfessions from '../content/packs/base/professions.json'` |
| packs/index.ts:6 | `import baseSpecialCards from '../content/packs/base/specialCards.json'` |
| packs/index.ts:7 | `import baseCatastrophes from '../content/packs/base/catastrophes.json'` |
| packs/index.ts:8 | `import baseHobbies from '../content/packs/base/hobbies.json'` |
| packs/index.ts:9 | `import basePhobias from '../content/packs/base/phobias.json'` |
| packs/index.ts:10 | `import baseDiagnoses from '../content/packs/base/diagnoses.json'` |
| packs/index.ts:11 | `import baseTraits from '../content/packs/base/traits.json'` |
| packs/index.ts:12 | `import baseOrientations from '../content/packs/base/orientations.json'` |
| packs/index.ts:13 | `import baseBuilds from '../content/packs/base/builds.json'` |
| packs/index.ts:14 | `import baseBigInventory from '../content/packs/base/bigInventory.json'` |
| packs/index.ts:15 | `import baseBackpack from '../content/packs/base/backpack.json'` |
| packs/index.ts:16 | `import baseFacts from '../content/packs/base/facts.json'` |
| packs/index.ts:17 | `import baseBunker from '../content/packs/base/bunker.json'` |
| packs/index.ts:19 | `import miniPackJson from '../content/packs/mini/pack.json'` |
| packs/index.ts:20-32 | аналогичные импорты для mini (professions, specialCards, catastrophes, hobbies, phobias, diagnoses, traits, orientations, builds, bigInventory, backpack, facts, bunker) |

Итог: packs/index.ts импортирует все JSON базового и мини паков напрямую.

## B. Модульные константы, производные от BASE_PACK

Все в `packages/shared/src/rules.ts` (кроме PROFESSIONS в professions.ts):

| Файл:строка | Строка |
|---|---|
| professions.ts:22 | `export const PROFESSIONS: Profession[] = BASE_PACK.professions as Profession[]` |
| rules.ts:23 | `export const ORIENTATIONS = BASE_PACK.orientations.map((o) => o.name)` |
| rules.ts:24 | `export const HOBBIES = BASE_PACK.hobbies.map((h) => h.name)` |
| rules.ts:25 | `export const TRAITS = BASE_PACK.traits.map((t) => t.name)` |
| rules.ts:26 | `export const BUILDS = BASE_PACK.builds.map((b) => b.name)` |
| rules.ts:27 | `export const DIAGNOSES = BASE_PACK.diagnoses.map((d) => d.name)` |
| rules.ts:30 | `export const PHOBIAS = BASE_PACK.phobias.map((p) => p.name)` |
| rules.ts:32 | `export const BIG_INVENTORY = BASE_PACK.bigInventory.map((b) => b.name)` |
| rules.ts:33 | `export const BACKPACK = BASE_PACK.backpack.map((b) => b.name)` |
| rules.ts:34 | `export const FACTS = BASE_PACK.facts.map((f) => f.name)` |
| rules.ts:35 | `export const SPECIAL_CARDS = BASE_PACK.specialCards.map(...)` |
| rules.ts:41 | `export const CATASTROPHES = BASE_PACK.catastrophes.map(...)` |
| rules.ts:49 | `export const BUNKER_LOCATIONS = BASE_PACK.bunker.locations.map(...)` |
| rules.ts:50 | `export const BUNKER_CONTENTS = BASE_PACK.bunker.contents.map(...)` |
| rules.ts:51 | `export const BUNKER_FEATURES = BASE_PACK.bunker.features.map(...)` |
| rules.ts:53 | `for (const [catId, contents] of Object.entries(BASE_PACK.bunker.preferredContents))` |

## C. Сигнатуры с дефолтом pack = BASE_PACK

| Файл:строка | Функция |
|---|---|
| professions.ts:24 | `getProfessionById(id, pack: Pack = BASE_PACK)` |
| professions.ts:28 | `getProfessionByName(name, pack: Pack = BASE_PACK)` |
| rules.ts:90 | `getProfessionAbility(professionId, experienceMonths, pack: Pack = BASE_PACK)` |
| rules.ts:185 | `generateCharacter(used, forceHealth?, pack: Pack = BASE_PACK, rng)` |
| rules.ts:331 | `generateHealthElements(count, pack: Pack = BASE_PACK, rng)` |
| rules.ts:345 | `regenerateHealth(currentHealth, pack: Pack = BASE_PACK, rng)` |
| rules.ts:364 | `randomDiagnosisValue(pack: Pack = BASE_PACK, rng)` |
| rules.ts:383 | `randomizeCharacteristic(char, key, pack: Pack = BASE_PACK)` |
| rules.ts:500 | `randomCharacteristicValue(..., pack: Pack = BASE_PACK, ...)` |
| rules.ts:553 | `generateCatastrophe(id?, pack: Pack = BASE_PACK, rng)` |
| rules.ts:595 | `generateBunker(rng?, pack: Pack = BASE_PACK, catastropheId?)` |
| rules.ts:698 | `characterTextValue(char, key, pack: Pack = BASE_PACK)` |
| rules.ts:769 | `getEntryAbility(entry, pack: Pack = BASE_PACK)` |
| server/src/professionOps.ts:15 | `findProfession(query, pack: Pack = BASE_PACK)` |
| server/src/professionOps.ts:42 | `entryAbility(entry, pack: Pack = BASE_PACK)` |
| server/src/professionOps.ts:50 | `parseProfessionInput(text, pack: Pack = BASE_PACK)` |
| server/src/professionOps.ts:74 | `syncRevealed(character, revealed, pack)` — без дефолта |
| server/src/professionOps.ts:118 | `pickFreeProfession(used, pack: Pack = BASE_PACK)` |

Клиентские call-sites с `pack ?? undefined` (mолчаливый fallback на base):
- client/src/screens/Play.tsx:66, :78, :512, :608, :841
- client/src/screens/Host.tsx:81, :232
- client/src/components/PromptsTab.tsx:33

## D. Вызовы функций без передачи пака

### shared (внутри правил, rely на дефолт)
- rules.ts:297 `getProfessionById(entry.professionId)` — внутри `formatProfession` (без пака)
- prompts.ts:29 `getProfessionById(e.professionId)` — внутри `describeCharacter` (без пака)

### server
Все вызовы передают `pack` (packFor(room) или локальную переменную pack), кроме:
- server/src/game.ts:747 `findProfession(valueToRemove)` — без пака, relies on default

### client
Все клиентские вызовы используют `pack ?? undefined` (см. пункт C). pack приходит из usePack/useActivePack и может быть null.

### tests
Все вызовы в тестах не передают пак (rely on default BASE_PACK):
- tests/bunker-round2-test.js:434, 450, 522, 523, 533, 537, 632, 633, 657, 658
- tests/bunker-round2-browser.js:428, 442, 444, 484, 485, 654, 658, 669, 791, 848, 951, 986, 1191, 1192
- tests/bunker-migration-smoke.js:153, 215, 386, 443, 445, 503, 511, 519, 1426, 1431, 1434

## E. Что клиент импортирует из '@bunker/shared'

| Файл | Имена |
|---|---|
| client/src/store.ts | type PlayerView, type Pack |
| client/src/hooks/useRoomSession.ts | type PlayerView |
| client/src/hooks/useGame.ts | type PlayerView |
| client/src/hooks/useActivePack.ts | type Pack, value BASE_PACK_ID |
| client/src/components/SessionGate.tsx | type PlayerView |
| client/src/screens/Lobby.tsx | type PlayerView, type Pack, type PackManifest; value seatsFor, BASE_PACK_ID, hasPack |
| client/src/screens/Play.tsx | type PlayerView, type RevealedFlags, type Pack; value characterTextValue, experienceLabel, getProfessionAbility |
| client/src/screens/Host.tsx | type PlayerView, type PlayerViewOther, type RevealedFlags, type Pack; value characterTextValue, experienceLabel, parseHealthString, getProfessionAbility, HEALTHY_TEXT, HEALTH_SEVERITIES, PHOBIA_DEGREES, HOBBY_LEVELS |
| client/src/components/PromptsTab.tsx | type PlayerView, type FullCharacterData, type Bunker, type Catastrophe, type Character, type PlayerStatus, type Pack; value getProfessionById, experienceLabel, parseHealthString, generateSurvivalPrompt |

## F. Функции генерации в shared, тянущие BASE_PACK

| Функция | Файл | Использует контент пака |
|---|---|---|
| generateCharacter | rules.ts:185 | pack.traits, pack.professions |
| generateBunker | rules.ts:595 | pack.bunker.locations |
| generateCatastrophe | rules.ts:553 | pack.catastrophes |
| randomizeCharacteristic | rules.ts:383 | pack (через randomCharacteristicValue) |
| randomCharacteristicValue | rules.ts:500 | pack |
| regenerateHealth | rules.ts:345 | pack.diagnoses |
| generateHealthElements | rules.ts:331 | pack.diagnoses |

## Цепочка удержания контента в бандле клиента

client (import '@bunker/shared') -> index.ts (export * from './packs/index') -> packs/index.ts (статические import всех JSON) -> BASE_PACK (модульная константа) -> rules.ts/professions.ts (PROFESSIONS = BASE_PACK.*) -> дефолтные параметры pack = BASE_PACK -> функции, экспортируемые в клиентский баррель.

Разрыв цепочки: клиент должен импортировать только `pure` баррель (без packs/index, без content JSON), а пак передавать явно через `useActivePack`/`get_pack`.
