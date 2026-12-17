# Хтивий каталог

Каталог хтивого українського контенту: канали, автори та спільноти. Сторінка каталогу з фільтрами та окрема сторінка
для кожного каналу. Сайт не зберігає матеріалів, лише відомості про канали й посилання на їхні власні ресурси.

Стек: [Astro](https://astro.build) (статичні сторінки), дані — JSON у репозиторії. Референс коду й правил —
каталог [KKHUI](https://github.com/saiaku501d/KKHUI).

## Що потрібно

- **Node.js 22.23.5**: версія записана в `.node-version`, її підхоплюють `fnm`, `nvm` (через `nvm use 22.23.5`) і `volta`.
- **Git**.
- Редактор: VS Code з розширенням Astro (`astro-build.astro-vscode`).

## Перший запуск

```bash
git clone https://github.com/saiaku501d/KHUK.git
cd KHUK
npm ci
npm run dev
```

Сайт відкриється на http://127.0.0.1:4321/ (каталог — http://127.0.0.1:4321/channels/).

## Команди

| Команда | Що робить |
| --- | --- |
| `npm run dev` | Локальний сервер з оновленням на льоту |
| `npm run build` | Перевірка даних і збірка сайту в `dist/` |
| `npm run preview` | Перегляд зібраного сайту |
| `npm test` | Тести |
| `npx astro check` | Перевірка типів |
| `npm run validate:data` | Перевірка `src/data/channels.json` |
| `npm run import:sheet` | Імпорт таблиці «Сирі дані» (див. нижче) |
| `node scripts/render-tags-proposal.mjs` | Пропозиція тегів `docs/tags-proposal.md` з чернетки `data/review/tags-draft.json` (після занесення тегів у дані не перезаписує її) |

## Дані

Усі канали — у `src/data/channels.json`. Один запис — один рядок таблиці «Сирі дані»:

| Поле | Зміст |
| --- | --- |
| `id` | Сталий ідентифікатор `ch-xxxxxxxx` |
| `slug` | Адреса сторінки: `/channels/<slug>/` |
| `name` | Назва |
| `links` | Посилання в порядку виводу: `platform`, `url`, за потреби `label` і `subscribers` (`below` — межа з форми, `count` — точне число, `checkedAt`) |
| `category`, `subcategory` | Категорія й підкатегорія з таблиці |
| `level` | Рівень відвертості: `light` — легка еротика, `erotic` — еротика, `explicit` — відверто; `null` — не визначено |
| `explicitness` | Частка відвертого: `full` — увесь вміст, `partial` — частина |
| `depicted` | Хто зображений: `women`, `men`, `futa` |
| `interactions` | Взаємодії: `solo`, `mf` (Ч/Ж), `mm` (Ч/Ч), `ff` (Ж/Ж) |
| `tags` | Теги зі словника `src/data/tags.json` (групи: тематика, практики, фандоми, походження, не лише відверте, діяльність каналу) |
| `format` | Формат |
| `comment` | Коментар: те, що не лягло в теги й інші поля, або `null` |
| `cover`, `coverNsfw` | Адреса обкладинки; `coverNsfw: true` — показати заглушку NSFW |
| `inactive` | Лише для неактивних: `since` — обов'язкова дата, `note` — опис |
| `verified` | Чи перевірено; на сайті лише `true` |
| `submittedAt`, `updatedAt` | Коли канал додано до каталогу і коли запис востаннє змінено |

Порядок посилань задає реєстр платформ у `src/lib/platforms.ts`: Telegram, збірки посилань (LinkTree, Carrd), сайт,
соцмережі, арт-майданчики, підтримка, Discord. Перевірка даних стежить, щоб посилання в записі стояли в цьому порядку.

Новий тег спершу додають у групу в `src/data/tags.json`, потім — у `tags` каналу: перевірка даних не пропустить тег поза словником.
Коли змінюєте запис, оновлюйте `updatedAt`: з нього береться «Запис оновлено» на сторінці каналу.

### Імпорт таблиці

Таблицю імпортовано один раз. Повторний імпорт **перезаписує** `channels.json`, тож ручні правки в ньому буде втрачено.

```bash
npm run import:sheet                          # з Google Таблиць
npm run import:sheet -- --dry-run             # лише підсумок, без запису
npm run import:sheet -- --file шлях/до.csv    # з CSV, завантаженого вручну
```

Колонки таблиці та їхні поля налаштовуються в `config/sheet-import.json`.

## Робота з Git

Код змінюється в окремій гілці, у `main` він потрапляє через pull request.

```bash
git switch main && git pull          # свіжий main
git switch -c назва-гілки            # нова гілка
git add -A && git commit -m "Що зроблено"
git push -u origin назва-гілки       # далі — pull request на GitHub
```

Рішення й плани проєкту: [`docs/decisions.md`](docs/decisions.md), [`docs/roadmap.md`](docs/roadmap.md).
