# Legend Garage / Гараж легенд

Мерж + idle: покупай машины, сливай одинаковые, плати аренду, расширяй гараж, собери «Легенду гаража».
Карточка игры, метрики и планы — в репозитории штаба `youtube-studio` (`company/knowledge/games.md`).

## Файлы
| Файл | Что это |
|---|---|
| `index.html` | Вся игра (чистый JS, SVG-графика), общий исходник для всех площадок |
| `playgama-bridge-config.json` | Конфиг Playgama Bridge с плейсментами рекламы (обязателен в архиве) |
| `sounds/`, `fonts/` | Звуки CC0 (`sounds/CREDITS.txt`), шрифты OFL (`fonts/OFL.txt`) |
| `tools/build-playgama.mjs` | Сборка архива Playgama → `dist/legend-garage-<версия>.zip` |
| `tools/test.mjs` | QA: 9 экранов, консоль, новичок за 30 с, реклама, сохранение, миграция |
| `legal/` | Страницы Terms/Privacy для приложения студии (не часть игры, в архив не входит) |

## Запуск локально
```bash
python3 -m http.server 8000   # из корня репозитория
# http://localhost:8000/                           — исходник, демо-режим (RU, реклама-заглушка 3 с)
# http://localhost:8000/dist/legend-garage-1.3.0/  — сборка Playgama (нужен доступ к bridge.playgama.com: mock-платформа, EN)
```

## Площадки
Слой `PF` в `index.html`: Яндекс Игры, Playgama (Bridge), VK, Telegram (AdsGram), без SDK — демо.
Код только для Telegram помечен `<!--<tg>-->…<!--</tg>-->` / `/*<tg>*/…/*</tg>*/`, localStorage — `/*<local>*/…/*</local>*/`:
сборка Playgama вырезает эти блоки (требования 1.2.5, 2.1.1, 3.2.1) и вставляет Bridge первым скриптом.

## Сборка и проверка архива Playgama
```bash
node tools/build-playgama.mjs                                   # проверки + zip
node tools/test.mjs                                             # исходник (демо)
node tools/test.mjs --dist --sdk path/to/playgama-bridge.js     # архив на mock-платформе Bridge (npm @playgama/bridge)
```
Версия — `<meta name="game-version">` в `index.html` (уходит в `bridge.gameVersion` и имя архива).

## Сохранения
Ключ `s` в хранилище площадки. Формат `v:2` (1.3.0): поля `q` (цель) и `qr` (награда ждёт). Старые сохранения
мигрирует `norm()`: выполненные цели засчитываются без награды. Менять формат — только с миграцией и тестом в `tools/test.mjs`.
