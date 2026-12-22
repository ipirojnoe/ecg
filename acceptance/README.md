# Приёмочные проверки (acceptance)

Исполняемые критерии приёмки: данные, тексты, контент, фронтенд и E2E-сценарии. Каждая проверка имеет ID `CHK-…`
и состояние в `status.json`.

## Состав

| Путь                | Что это                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status.json`       | Реестр всех проверок: вид, состояние (`required`/`pending`/`deferred`/`optional`), задачи-владельцы, команда.                                           |
| `signoffs.json`     | Подписи ручных (`CHK-MAN-*`) и экспертных (`CHK-EXP-*`) проверок. Заполняет только человек.                                                             |
| `run_acceptance.py` | Раннер: запускает проверки, сверяет с `status.json`, печатает таблицу, код выхода 1 при провале `required`.                                             |
| `checks/*.py`       | Детерминированные Python-проверки данных, контента и фронтенда (stdlib, без сети).                                                                      |
| `spec/*.json`       | Машиночитаемые требования: терминология, маршруты, test-id, дизайн-правила, целевые объёмы контента, таблица подсказок для ключей ответов.              |
| `baseline/`         | Замороженный 2026-12-19 медицинский инвентарь (неубывание) и журнал разрешённых удалений.                                                               |
| `ts/unit/*.test.ts` | Vitest-контракты модулей (`src/app/routes.ts`, `src/copy/format.ts`, …) и регрессия оценивания.                                                         |
| `ts/e2e/*.spec.ts`  | Playwright: матрица маршрутов, axe, спойлеры, контекст, разбор, калиперы с клавиатуры, телефон, сбой хранилища, производительность, визуальные эталоны. |
| `ts/fixtures/`      | Реалистичный прогресс v1 для теста миграции.                                                                                                            |

## Запуск

```bash
# Python-проверки (≈2 с, без Node):
python3 -I acceptance/run_acceptance.py
python3 -I acceptance/run_acceptance.py --details --only CHK-CASE-01     # с находками
python3 -I acceptance/run_acceptance.py --list                           # реестр

# Отдельный модуль напрямую:
python3 -I acceptance/checks/check_answer_keys.py .

# Node-наборы (нужен Node ≥ 22, версия — в .nvmrc):
npx vitest run -c acceptance/ts/vitest.acceptance.config.ts
npx playwright test -c acceptance/ts/playwright.acceptance.config.ts
python3 -I acceptance/run_acceptance.py --with-node --strict             # всё вместе (= npm run acceptance:node)
python3 -I acceptance/run_acceptance.py --required-grep playwright       # фильтр --grep обязательных E2E-проверок

# Типизация TS-спеков (ожидаются только TS2307 для ещё не созданных модулей):
node node_modules/typescript/bin/tsc -p acceptance/ts/tsconfig.json
```

Теги `[CHK-…]` в названиях тестов связывают результаты Vitest/Playwright с реестром. Проверка вида
`vitest`/`playwright` проходит, если в отчёте есть хотя бы один тест с её тегом и все такие тесты зелёные.
Набор, который не загрузился (модуль ещё не создан), засчитывается как провал всех тегов из заголовка файла.

Playwright приёмки собирает приложение с тестовыми хуками (`VITE_E2E=1`) в `tmp/acceptance/dist-e2e` и пишет
результаты в `tmp/acceptance/test-results`: production-сборка `dist/` и `test-results/` основного E2E-набора не
затрагиваются. Unit-тесты самого раннера — `tests/acceptance` (`.venv/bin/python -m pytest tests/acceptance -q`).

## Правила

1. `required` → `pending` понижать нельзя. Когда задача выполнена, её проверки переводятся в `required`
   (`--promote` делает это автоматически для всех прошедших `pending`).
2. Нельзя ослаблять проверку, чтобы она прошла: менять пороги в `spec/*.json`, расширять белые списки,
   добавлять исключения без обоснования. Изменение `spec/*.json` допускается только если требование
   изменил владелец продукта или эксперт (подпись в `signoffs.json`).
3. Исключения из правил данных оформляются только в файлах, которые читает проверка, с причиной:
   `medical/mappings/excluded_labels.json`, `medical/review/answer_key_exceptions.json`,
   `medical/coverage/coverage_exceptions.json`, `medical/review/card_gaps.json`.
   Исключение с `reviewer: "pending…"` означает «ждёт эксперта» — случай получает статус `disputed`.
4. `baseline/medical_inventory.json` не пересоздаётся (`--write-baseline` запрещён после 2026-12-19).
   Удаление записи, случая или источника — только через `baseline/removals.json` с причиной.
5. Подписи в `signoffs.json` делает человек-проверяющий. Агент не создаёт подписи и не помечает
   экспертные проверки выполненными.

## Базовая линия

`baseline/medical_inventory.json` заморожен 2026-12-19; `CHK-INV-01` следит, чтобы инвентарь не убывал. Текущие
состояния проверок — в `status.json`.

Полный набор Playwright на медленной машине может не уложиться в час, который раннер даёт одной команде. Тогда запустите
Playwright отдельно (отчёт пишется в `tmp/acceptance/playwright.json`) и передайте раннеру готовые отчёты через
`--vitest-json` и `--playwright-json`.
