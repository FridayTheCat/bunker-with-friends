> Архивный файл: отражает состояние на момент миграции профессий и удаления заявок карт, не актуализируется под текущие задачи.

# MIGRATION_TODO — открытые пункты после миграции профессий и удаления заявок карт

## Что удалено в этом ходе
- protocol.ts: убраны zod-схемы CardRequestSchema/CardApplySchema/CardRejectSchema и их Input-типы, а также события card_request/card_apply/card_reject из ClientToServerEvents и ServerToClientEvents.
- game.ts: удалена неиспользуемая функция makeRequestId().
- applyCard/rejectCard удалены намеренно, восстановлению не подлежат.

## Живой путь активации спецкарт (текущий)
1. Персонаж генерируется с двумя разными спецкартами (specialCardId, specialCardId2) из пула SPECIAL_CARDS.
2. Карты отображаются в блоке "Ваши возможности" (играет всегда) и в таблице "Возможности" (только раскрытые).
3. Раскрытие/скрытие — через обычное событие reveal/hide_reveal с ключами specialCard / specialCard2.
4. Эффекты карт на голосование (x2, бан) не привязаны к активации карты — voteX2/voteBan/resetVoteEffect вызываются ведущим отдельными действиями host_action и попадают в tally через _voteWeight/_voteBanned.

## Таблица связности (фактический код)
Имя | определение | экспортируется | sockets.ts | протокол/zod | UI Host.tsx | статус
--- | --- | --- | --- | --- | --- | ---
startGame | да | нет | да | StartGameSchema | — | цела
reveal | да | нет | да | RevealSchema | кнопки (Play) | цела
hideReveal | да | нет | да | HideRevealSchema | кнопки (Play) | цела
vote | да | нет | да | VoteSchema | кнопка (Play) | цела
startVoting | да | нет | да | host_action | кнопка (Host) | цела
endVoting | да | нет | да | host_action | кнопка (Host) | цела
clearVotes | да | нет | да | ClearVotesSchema | кнопка (Host) | цела
computeVoteTally | да | да | нет | — | табло | цела
manualEliminate | да | нет | да | ManualEliminateSchema | кнопка (Host) | цела
manualReturn | да | нет | да | ManualReturnSchema | кнопка (Host) | цела
nextSpeaker | да | нет | да | host_action | кнопка (Host) | цела
getPlayerView | да | да | да | — | состояние | цела
maskCharacter | да | нет | нет | — | маска | цела
randomizeCharacteristic | да | нет | да | host_action | рандомизация (Host) | цела
setCharacteristicValue (добавление) | да | нет | да | host_action | редактирование (Host) | цела
removeCharacteristicValue | да | нет | да | host_action | удаление (Host) | цела
swapCharacteristic | да | нет | да | host_action | обмен (Host) | цела
voteX2 | да | нет | да | host_action | кнопка (Host) | цела
voteBan | да | нет | да | host_action | кнопка (Host) | цела
resetVoteEffect | да | нет | да | host_action | кнопка (Host) | цела
editBunker | да | нет | да | host_action | бункер (Host) | цела
saveNote (заметки) | да | нет | да | SaveNoteSchema | поле (Host) | цела
applyCard | нет | нет | нет | было, удалено | — | удалено намеренно
rejectCard | нет | нет | нет | было, удалено | — | удалено намеренно

## Результаты рантайм-смоука (tests/bunker-migration-smoke.js, 12 из 12 PASS)
- Case 1 (3 профессии): PASS — text-ветка setCharacteristicValue заменяет список профессий целиком (replace), кейс шлёт replace через установку значения и получает ровно 3 профессии. Раскрытие одной способности не раскрывает остальные; ключи подбираются из записей с ненулевой способностью.
- Case 2 (эталон обмена): PASS
- Case 3 (Новичок удаляет ключ): PASS
- Case 4 (рандомизация профессии): PASS — ветка 'profession' сеет used всеми игроками (включая собственные профессии добавляющего) и перебрасывает experienceMonths каждой записи; ключ 'стаж' исправлен на 'стаж'.
- Case 5 (добавление второй профессии): PASS
- Case 6 (удаление записи, до нуля): PASS
- Case 7 (секретность): PASS
- Case 8 (Раскрыть всё): PASS
- Case 9 (уникальность на 15): PASS — used включает всех игроков, не выбирает собственную профессию при рандомизации.
- Case 10 (финал при живых <= мест): PASS — исправлен вызов: manual_eliminate/manual_return — отдельные сокет-события (не host_action типы), broadcastState вызывается перед cb() в sockets.ts.
- Case 11 (voteX2/voteBan/сброс): PASS
- Case 12 (apply/reject_card отвергаются): PASS

## Исправления в этом ходе
### packages/server/src/sockets.ts
- broadcastState(cur.room.code) вызывается ПЕРЕД if (cb) cb({ ok: true }) в обработчике host_action, manual_eliminate и manual_return — чтобы состояние транслировалось клиентам до завершения вызова, устраняя гонку между ответом callback и событием 'state'.
- broadcastState обёрнут в try/catch на poziomie отдельного сокета — ошибка сборки представления одного игрока не блокирует рассылку остальным.

### packages/server/src/game.ts
- Роллбэк remove-flag контракта из шага 30: текстовая ветка setCharacteristicValue заменяет список профессий целиком; ветка random добавляет запись (append), сея used всеми игроками.
- manualEliminate в финале дополнительно выставляет revealed.height = true.

### tests/bunker-migration-smoke.js
- Case 1: ключи для проверки изоляции раскрытия берутся из разных entryId, чтобы key0/key1/key2 не совпадали.
- Case 6: для раскрытия выбирается запись с ненулевой способностью (getProfessionAbility !== null).
- Case 10: manual_eliminate/manual_return вызываются как отдельные сокет-события (не через host_action с type:), что corresponded реальной архитектуре sockets.ts.

## Открытые пункты
- [x] Кейс 1 (3 профессии) — закрыт
- [x] Кейс 9 (уникальность на 15) — закрыт
- [x] Кейс 10 (финал при живых <= мест) — закрыт
- [x] Документация README.md / CONTENT.md / PROJECT_CONTEXT.md / SMOKE_TEST.md обновлена под новую модель профессий

## Кодировка
Все правки в репозитории через [System.IO.File]::ReadAllText/WriteAllText с UTF8 без BOM. Никаких Get-Content/Set-Content без кодировки.

## Статус
Чекпойнт: ..\bunker-checkpoint-2026-12-24_2116 (папки packages и tests). Код не коммичен (git запрещён пользователем).

## Итог прогонов (финал)
- npm run test:smoke — 12/12 PASS
- npm run test:socket — ROUND2_E2E_OK
- npm run test:browser — BROWSER_ROUND2_E2E_OK
