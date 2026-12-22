# Medical Coverage Report

> Automated coverage report. It does **not** claim physician validation. `publishable` = source/license/automated checks cleared; expert review remains required.

## Summary

- Total topics: 132 (mandatory 113, additional 19)
- Mandatory topics with real ECG: 92 / 113
- Mandatory topics with practice tasks: 92 / 113
- Draft topics: 0
- Publishable topics (automated checks only): 132
- Expert-reviewed topics: 0 (requires physician review)
- Validation flags used: `{'sources': True, 'schemas': True, 'knowledge': True, 'curriculum': True, 'signals': True, 'annotations': True, 'measurements': True, 'cases': True, 'public_sync': True, 'licenses': True, 'duplicates': True}`

## Missing materials summary

- Mandatory topics without real ECG (21): DX-006, DX-015, DX-029, DX-039, DX-040, DX-041, DX-052, DX-054, DX-055, DX-057, DX-063, DX-068, DX-069, DX-097, DX-098, DX-099, DX-104, DX-105, DX-107, DX-108, DX-111
- Topics without tasks (35): DX-006, DX-015, DX-029, DX-039, DX-040, DX-041, DX-052, DX-054, DX-055, DX-057, DX-063, DX-068, DX-069, DX-097, DX-098, DX-099, DX-104, DX-105, DX-107, DX-108, DX-111, EXT-01, EXT-02, EXT-03, EXT-05, EXT-07, EXT-09, EXT-10, EXT-11, EXT-12, EXT-13, EXT-14, EXT-15, EXT-16, EXT-17
- Draft topics (0): 
- Topics without criteria (9): EXT-01, EXT-02, EXT-03, EXT-05, EXT-09, EXT-14, EXT-15, EXT-16, EXT-17

## Matrix

| ID | Topic | Status | Practice | Theory | Sources | Criteria (structured) | Real ECG | Expert-annotated | Tasks | E2E ECG | Expert review |
|---|---|---|---|---|---|---|---|---|---|---|---|
| DX-001 | Синусовый ритм | publishable | has_tasks | True | 7 | 1 (1) | 80 | 24 | 80 | 42 | not_expert_reviewed |
| DX-002 | Синусовая аритмия | publishable | has_tasks | True | 4 | 1 (1) | 8 | 5 | 8 | 5 | not_expert_reviewed |
| DX-003 | Синусовая брадикардия | publishable | has_tasks | True | 6 | 1 (1) | 12 | 6 | 12 | 9 | not_expert_reviewed |
| DX-004 | Синусовая тахикардия | publishable | has_tasks | True | 5 | 1 (1) | 9 | 1 | 9 | 5 | not_expert_reviewed |
| DX-005 | Миграция водителя ритма предсердий в пределах синусового узла | publishable | has_tasks | True | 4 | 1 (0) | 3 | 3 | 3 | 1 | not_expert_reviewed |
| DX-006 | Миграция водителя ритма предсердий к АВ-соединению | publishable | no_real_ecg | True | 4 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-007 | Остановка (пауза) синусового узла | publishable | has_tasks | True | 5 | 1 (1) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-008 | Блокада выхода из синусового узла | publishable | has_tasks | True | 6 | 1 (0) | 3 | 1 | 3 | 2 | not_expert_reviewed |
| DX-009 | Эктопический предсердный ритм | publishable | has_tasks | True | 7 | 1 (1) | 4 | 0 | 4 | 2 | not_expert_reviewed |
| DX-010 | Предсердные экстрасистолы с нормальным проведением | publishable | has_tasks | True | 4 | 1 (0) | 12 | 3 | 12 | 8 | not_expert_reviewed |
| DX-011 | Предсердные экстрасистолы с аберрантным проведением | publishable | has_tasks | True | 3 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-012 | Блокированные предсердные экстрасистолы | publishable | has_tasks | True | 4 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-013 | Многофокусный предсердный ритм | publishable | has_tasks | True | 4 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-014 | Многофокусная предсердная тахикардия | publishable | has_tasks | True | 4 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-015 | Стойкая предсердная тахикардия с регулярным АВ-проведением 1:1 | publishable | no_real_ecg | True | 5 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-016 | Короткий пароксизм предсердной тахикардии с регулярным АВ-проведением 1:1 | publishable | has_tasks | True | 4 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-017 | Предсердная тахикардия с блокадой АВ-проведения | publishable | has_tasks | True | 4 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-018 | Недифференцированная суправентрикулярная тахикардия | publishable | has_tasks | True | 6 | 1 (0) | 4 | 1 | 4 | 3 | not_expert_reviewed |
| DX-019 | Трепетание предсердий | publishable | has_tasks | True | 6 | 1 (0) | 9 | 3 | 9 | 7 | not_expert_reviewed |
| DX-020 | Фибрилляция предсердий | publishable | has_tasks | True | 7 | 1 (0) | 10 | 5 | 10 | 9 | not_expert_reviewed |
| DX-021 | АВ-узловой ритм | publishable | has_tasks | True | 9 | 1 (0) | 5 | 2 | 5 | 3 | not_expert_reviewed |
| DX-022 | АВ-узловой выскальзывающий ритм | publishable | has_tasks | True | 6 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-023 | Ускоренный АВ-узловой ритм | publishable | has_tasks | True | 6 | 1 (0) | 3 | 0 | 3 | 1 | not_expert_reviewed |
| DX-024 | АВ-узловые выскальзывающие комплексы | publishable | has_tasks | True | 6 | 1 (0) | 7 | 3 | 7 | 7 | not_expert_reviewed |
| DX-025 | Экстрасистолы из АВ-соединения | publishable | has_tasks | True | 5 | 1 (0) | 3 | 3 | 3 | 3 | not_expert_reviewed |
| DX-026 | Мономорфные желудочковые экстрасистолы | publishable | has_tasks | True | 4 | 1 (0) | 5 | 4 | 5 | 3 | not_expert_reviewed |
| DX-027 | Полиморфные желудочковые экстрасистолы | publishable | has_tasks | True | 5 | 1 (0) | 3 | 2 | 3 | 2 | not_expert_reviewed |
| DX-028 | Парные желудочковые экстрасистолы | publishable | has_tasks | True | 5 | 1 (0) | 2 | 2 | 2 | 2 | not_expert_reviewed |
| DX-029 | Желудочковая парасистолия | publishable | no_real_ecg | True | 4 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-030 | Желудочковая тахикардия | publishable | has_tasks | True | 8 | 1 (0) | 5 | 1 | 5 | 4 | not_expert_reviewed |
| DX-031 | Ускоренный идиовентрикулярный ритм | publishable | has_tasks | True | 5 | 1 (1) | 3 | 2 | 3 | 1 | not_expert_reviewed |
| DX-032 | Фибрилляция желудочков | publishable | has_tasks | True | 5 | 1 (0) | 5 | 1 | 5 | 4 | not_expert_reviewed |
| DX-033 | Тахикардия типа «пируэт» (Torsades de pointes) | publishable | has_tasks | True | 5 | 1 (0) | 5 | 0 | 5 | 3 | not_expert_reviewed |
| DX-034 | Однокамерный стимулятор: предсердная стимуляция | publishable | has_tasks | True | 4 | 1 (0) | 1 | 1 | 1 | 1 | not_expert_reviewed |
| DX-035 | Однокамерный стимулятор: стимуляция желудочков по требованию | publishable | has_tasks | True | 8 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-036 | Однокамерный стимулятор: стимуляция с эффективным захватом желудочков | publishable | has_tasks | True | 5 | 1 (0) | 4 | 4 | 4 | 3 | not_expert_reviewed |
| DX-037 | Двухкамерный стимулятор: детекция в предсердиях и стимуляция желудочков | publishable | has_tasks | True | 2 | 1 (0) | 2 | 2 | 2 | 2 | not_expert_reviewed |
| DX-038 | Двухкамерный стимулятор: детекция и стимуляция предсердий и желудочков | publishable | has_tasks | True | 3 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-039 | Нарушение работы стимулятора: отсутствие захвата предсердий или желудочков | publishable | no_real_ecg | True | 2 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-040 | Нарушение работы стимулятора: отсутствие детекции предсердных или желудочковых комплексов | publishable | no_real_ecg | True | 3 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-041 | Нарушение работы стимулятора: отсутствие стимуляции по требованию | publishable | no_real_ecg | True | 5 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-042 | АВ-блокада I степени | publishable | has_tasks | True | 6 | 1 (1) | 15 | 3 | 15 | 7 | not_expert_reviewed |
| DX-043 | АВ-блокада II степени типа Мобитц I | publishable | has_tasks | True | 6 | 1 (0) | 5 | 0 | 5 | 2 | not_expert_reviewed |
| DX-044 | АВ-блокада II степени типа Мобитц II | publishable | has_tasks | True | 6 | 1 (0) | 5 | 0 | 5 | 4 | not_expert_reviewed |
| DX-045 | АВ-блокада II степени с проведением 2:1 | publishable | has_tasks | True | 8 | 1 (1) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-046 | АВ-блокада высокой степени | publishable | has_tasks | True | 5 | 1 (1) | 2 | 0 | 2 | 2 | not_expert_reviewed |
| DX-047 | Полная АВ-блокада III степени | publishable | has_tasks | True | 4 | 1 (0) | 6 | 3 | 6 | 5 | not_expert_reviewed |
| DX-048 | Укорочение интервала PR при нормальной продолжительности QRS | publishable | has_tasks | True | 6 | 1 (1) | 3 | 0 | 3 | 1 | not_expert_reviewed |
| DX-049 | Предвозбуждение желудочков, феномен WPW | publishable | has_tasks | True | 9 | 1 (1) | 5 | 0 | 5 | 2 | not_expert_reviewed |
| DX-050 | Физиологическое замедление АВ-проведения при суправентрикулярных тахиаритмиях | publishable | has_tasks | True | 5 | 1 (0) | 2 | 0 | 2 | 2 | not_expert_reviewed |
| DX-051 | Патологическое замедление АВ-проведения при суправентрикулярных тахиаритмиях | publishable | has_tasks | True | 5 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-052 | Вентрикулофазная синусовая аритмия | publishable | no_real_ecg | True | 4 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-053 | АВ-диссоциация | publishable | has_tasks | True | 5 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-054 | Реципрокные комплексы | publishable | no_real_ecg | True | 3 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-055 | Ретроградная активация предсердий из желудочкового очага | publishable | no_real_ecg | True | 6 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-056 | Сливные комплексы | publishable | has_tasks | True | 6 | 1 (0) | 7 | 6 | 5 | 6 | not_expert_reviewed |
| DX-057 | Захваты желудочков | publishable | no_real_ecg | True | 5 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-058 | Интерполированные желудочковые экстрасистолы | publishable | has_tasks | True | 5 | 1 (0) | 2 | 2 | 2 | 2 | not_expert_reviewed |
| DX-059 | Изменения правого предсердия | publishable | has_tasks | True | 5 | 1 (1) | 3 | 2 | 3 | 3 | not_expert_reviewed |
| DX-060 | Изменения левого предсердия | publishable | has_tasks | True | 5 | 1 (0) | 24 | 22 | 24 | 17 | not_expert_reviewed |
| DX-061 | Изменения обоих предсердий | publishable | has_tasks | True | 5 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-062 | Неспецифические изменения предсердий | publishable | has_tasks | True | 4 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-063 | Депрессия сегмента PR | publishable | no_real_ecg | True | 6 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-064 | Отклонение электрической оси влево | publishable | has_tasks | True | 9 | 2 (2) | 26 | 19 | 26 | 18 | not_expert_reviewed |
| DX-065 | Отклонение электрической оси вправо | publishable | has_tasks | True | 9 | 2 (2) | 6 | 3 | 6 | 3 | not_expert_reviewed |
| DX-066 | Недостаточное нарастание амплитуды зубца R | publishable | has_tasks | True | 7 | 1 (1) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-067 | Низкая амплитуда в отведениях от конечностей | publishable | has_tasks | True | 6 | 1 (1) | 3 | 0 | 3 | 3 | not_expert_reviewed |
| DX-068 | Низкая амплитуда в грудных отведениях | publishable | no_real_ecg | True | 5 | 1 (1) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-069 | Электрическая альтернация | publishable | no_real_ecg | True | 3 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-070 | Полная блокада правой ножки пучка Гиса | publishable | has_tasks | True | 6 | 1 (1) | 8 | 3 | 8 | 6 | not_expert_reviewed |
| DX-071 | Неполная блокада правой ножки пучка Гиса | publishable | has_tasks | True | 4 | 1 (1) | 9 | 5 | 9 | 6 | not_expert_reviewed |
| DX-072 | Блокада передней ветви левой ножки пучка Гиса | publishable | has_tasks | True | 7 | 1 (0) | 15 | 7 | 15 | 12 | not_expert_reviewed |
| DX-073 | Блокада задней ветви левой ножки пучка Гиса | publishable | has_tasks | True | 6 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-074 | Полная блокада левой ножки пучка Гиса | publishable | has_tasks | True | 7 | 1 (1) | 6 | 4 | 6 | 5 | not_expert_reviewed |
| DX-075 | Неполная блокада левой ножки пучка Гиса | publishable | has_tasks | True | 5 | 1 (1) | 3 | 3 | 3 | 2 | not_expert_reviewed |
| DX-076 | Неспецифическое замедление внутрижелудочкового проведения | publishable | has_tasks | True | 6 | 1 (1) | 7 | 1 | 7 | 6 | not_expert_reviewed |
| DX-077 | Возможное аберрантное внутрижелудочковое проведение при суправентрикулярной аритмии | publishable | has_tasks | True | 10 | 1 (0) | 2 | 1 | 2 | 2 | not_expert_reviewed |
| DX-078 | Гипертрофия левого желудочка с изменениями ST-T или без них | publishable | has_tasks | True | 7 | 1 (1) | 23 | 20 | 23 | 19 | not_expert_reviewed |
| DX-079 | Гипертрофия правого желудочка | publishable | has_tasks | True | 6 | 1 (0) | 4 | 3 | 4 | 2 | not_expert_reviewed |
| DX-080 | Гипертрофия обоих желудочков | publishable | has_tasks | True | 7 | 1 (0) | 1 | 1 | 1 | 1 | not_expert_reviewed |
| DX-081 | Переднеперегородочный инфаркт, острая или подострая стадия | publishable | has_tasks | True | 11 | 2 (1) | 8 | 4 | 8 | 6 | not_expert_reviewed |
| DX-082 | Переднеперегородочный инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 10 | 1 (0) | 12 | 4 | 12 | 10 | not_expert_reviewed |
| DX-083 | Передний инфаркт, острая или подострая стадия | publishable | has_tasks | True | 11 | 2 (1) | 5 | 4 | 5 | 3 | not_expert_reviewed |
| DX-084 | Передний инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 10 | 1 (0) | 4 | 4 | 4 | 4 | not_expert_reviewed |
| DX-085 | Переднебоковой инфаркт, острая или подострая стадия | publishable | has_tasks | True | 10 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-086 | Переднебоковой инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 6 | 1 (0) | 4 | 0 | 4 | 2 | not_expert_reviewed |
| DX-087 | Обширный передний инфаркт, острая или подострая стадия | publishable | has_tasks | True | 9 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-088 | Обширный передний инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 9 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-089 | Боковой или высокобоковой инфаркт, острая или подострая стадия | publishable | has_tasks | True | 10 | 2 (1) | 7 | 4 | 7 | 5 | not_expert_reviewed |
| DX-090 | Боковой инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 9 | 1 (0) | 3 | 1 | 3 | 3 | not_expert_reviewed |
| DX-091 | Нижний инфаркт, острая или подострая стадия | publishable | has_tasks | True | 10 | 2 (1) | 9 | 0 | 9 | 6 | not_expert_reviewed |
| DX-092 | Нижний инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 9 | 1 (0) | 4 | 2 | 4 | 2 | not_expert_reviewed |
| DX-093 | Задний инфаркт, острая или подострая стадия | publishable | has_tasks | True | 11 | 1 (0) | 5 | 0 | 5 | 3 | not_expert_reviewed |
| DX-094 | Задний инфаркт, рубцовые изменения или неопределённая давность | publishable | has_tasks | True | 9 | 1 (0) | 5 | 4 | 5 | 3 | not_expert_reviewed |
| DX-095 | Подозрение на аневризму желудочка | publishable | has_tasks | True | 8 | 1 (0) | 3 | 0 | 3 | 2 | not_expert_reviewed |
| DX-096 | Изолированная элевация точки J, феномен ранней реполяризации | publishable | has_tasks | True | 8 | 1 (0) | 4 | 3 | 4 | 2 | not_expert_reviewed |
| DX-097 | Изолированная депрессия точки J | publishable | no_real_ecg | True | 6 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-098 | Вариант нормы с конфигурацией rSr' в V1 | publishable | no_real_ecg | True | 5 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-099 | Ювенильная форма зубца T | publishable | no_real_ecg | True | 5 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-100 | Изменения ST-T, подозрительные в отношении острого или подострого инфаркта | publishable | has_tasks | True | 10 | 2 (2) | 3 | 0 | 3 | 1 | not_expert_reviewed |
| DX-101 | Реципрокные или ишемические изменения ST-T при остром инфаркте | publishable | has_tasks | True | 10 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-102 | Изменения ST-T, подозрительные в отношении ишемии без острого инфаркта | publishable | has_tasks | True | 7 | 1 (1) | 7 | 4 | 7 | 6 | not_expert_reviewed |
| DX-103 | Изменения ST-T, связанные с гипертрофией желудочков | publishable | has_tasks | True | 7 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-104 | Изменения ST-T, связанные с нарушениями внутрижелудочкового проведения | publishable | no_real_ecg | True | 7 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-105 | Изменения ST-T при подозрении на острый перикардит | publishable | no_real_ecg | True | 10 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-106 | Неспецифические изменения ST-T | publishable | has_tasks | True | 6 | 1 (0) | 26 | 6 | 26 | 9 | not_expert_reviewed |
| DX-107 | Постэкстрасистолические изменения зубца T | publishable | no_real_ecg | True | 6 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-108 | Высокие остроконечные зубцы T | publishable | no_real_ecg | True | 6 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-109 | Удлинение интервала QT | publishable | has_tasks | True | 7 | 1 (1) | 6 | 0 | 6 | 3 | not_expert_reviewed |
| DX-110 | Увеличение зубца U | publishable | has_tasks | True | 6 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-111 | Инверсия зубца U | publishable | no_real_ecg | True | 4 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| DX-112 | Неправильная установка электродов | publishable | has_tasks | True | 7 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| DX-113 | Артефакты, обусловленные тремором | publishable | has_tasks | True | 6 | 1 (0) | 1 | 0 | 1 | 1 | not_expert_reviewed |
| EXT-01 | Основы электрофизиологии сердца | publishable | no_real_ecg | True | 1 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-02 | Принципы регистрации ЭКГ | publishable | no_real_ecg | True | 3 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-03 | Стандартные, усиленные и грудные отведения | publishable | no_real_ecg | True | 2 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-04 | Зубцы, сегменты и интервалы ЭКГ | publishable | no_real_ecg | True | 7 | 3 (3) | 0 | 0 | 52 | 0 | not_expert_reviewed |
| EXT-05 | Калибровка и скорость записи | publishable | no_real_ecg | True | 3 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-06 | Расчёт частоты сердечных сокращений | publishable | no_real_ecg | True | 4 | 1 (1) | 0 | 0 | 52 | 0 | not_expert_reviewed |
| EXT-07 | Определение электрической оси сердца | publishable | no_real_ecg | True | 4 | 1 (1) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-08 | Расчёт QTc и ограничения формул коррекции | publishable | no_real_ecg | True | 6 | 3 (3) | 0 | 0 | 52 | 0 | not_expert_reviewed |
| EXT-09 | Систематический алгоритм интерпретации ЭКГ | publishable | no_real_ecg | True | 2 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-10 | Электролитные нарушения | publishable | no_real_ecg | True | 3 | 2 (2) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-11 | Синдром Бругада | publishable | no_real_ecg | True | 2 | 1 (1) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-12 | Синдром короткого QT | publishable | no_real_ecg | True | 4 | 1 (1) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-13 | ЭКГ-признаки ТЭЛА и ограничения диагностической значимости | publishable | no_real_ecg | True | 1 | 1 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-14 | Дифференциальная диагностика ЭКГ-паттернов | publishable | no_real_ecg | True | 4 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-15 | Неотложные состояния в ЭКГ | publishable | no_real_ecg | True | 7 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-16 | Сочетанные патологии и комбинированные аритмии | publishable | no_real_ecg | True | 2 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-17 | Сравнение ЭКГ в динамике | publishable | no_real_ecg | True | 5 | 0 (0) | 0 | 0 | 0 | 0 | not_expert_reviewed |
| EXT-18 | Нормальная ЭКГ | publishable | has_tasks | True | 6 | 1 (1) | 5 | 0 | 5 | 2 | not_expert_reviewed |
| EXT-19 | Аннотированные типы ударов и ритмов в цифровых датасетах | publishable | has_tasks | True | 8 | 2 (1) | 7 | 7 | 7 | 6 | not_expert_reviewed |
