# Калькулятор: память введённых значений и выбор налога категорией — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Калькулятор сохраняет все введённые значения при любой перерисовке раздела, фоновая догрузка не перерисовывает открытый калькулятор, а выбор категории больше не меняет налоговый режим.

**Architecture:** У `Views.calculator` появляются явный словарь полей `FIELDS` и пара `readForm`/`writeForm` — форма и `this.data` синхронизируются целиком (27 полей), справочник категории применяется только по явному действию и никогда не пишет `taxMode`. В `App.refreshCurrent(opts)` добавляется режим `{ silent: true }` для события `deferred → done`: при открытом калькуляторе раздел не пересобирается, вместо этого показывается тост.

**Tech Stack:** renderer на чистом JS (`window.Views`, jsdom-приёмки), Electron-сервис в тестах через `createProfileHub`, `node:assert/strict`, `jsdom`.

**Spec:** `docs/superpowers/specs/2026-11-12-calculator-state-and-tax-design.md`

## Global Constraints

- Формулы расчёта не меняются: НДС ОСНО `k = 22/122`, эффективная логистика с выкупом/возвратами, эквайринг от цены после СПП, брак `(себестоимость + упаковка) × defectPct`, УСН+НДС. Строки внутри `params`/`compute`/`solvePrice` не редактируются.
- Калькулятор ничего не пишет на диск: ни `localStorage`, ни `API.invoke`; память живёт только в `Views.calculator.data` до кнопки «Сбросить» или смены кабинета.
- Подписи результата не меняются (их ждут существующие тесты): «Налог (расчётная нагрузка)», «Упаковка эффективная», «Эффективная логистика на 1 выкуп», «ROI по себестоимости», «Цена для покупателя», «По целевой прибыли:», «В расчёте учтены выкуп, возвраты», «Базовая цена — какую ставить», «Режим расчёта», «Калькулятор свёрнут».
- Текст сообщения дословно: `Данные обновились — введённые в калькуляторе значения сохранены`, вызов `UI.toast(<текст>, 'ok', 5000)`.
- `tools/checks/workspace-v4-ui-flow.js` и `tools/checks/workspace-ui-safety.js` не редактируются и должны пройти как есть.
- Новые renderer-js файлы не создаются → `src/renderer/index.html` не меняется.
- Новый check-файл входит в `package.json` → `scripts.test` (и новый скрипт `test:calculator`), в `REQUIRED` файла `tools/checks/repo-check.js` и в `REQUIRED_FILES` файла `tools/version.js`.
- В коммит попадают только файлы, перечисленные в задаче: `git add` строго по путям; посторонние изменения `M *.bat` в репозитории не добавляются.
- Если тесты падают с `Cannot find module 'jsdom'` — сначала `npm ci --ignore-scripts --no-audit --no-fund` (node_modules не хранится между снимками).
- В доке дизайна написано «26 полей», но в самом перечне имён — 27 (включая `taxMode`); словарь `FIELDS` следует перечню: 27 записей.
- Факт для исполнителя: сквозной тест `workspace-v4-ui-flow.js` категорию **не** выбирает (только проверяет наличие `#calc-category`) и выставляет `#calc-tax` вручную; в доке дизайна абзац об этом поправляется в Task 1.

## Review Focus

1. Пользователь вручную поправил «Логистику», ушёл в раздел и вернулся, затем изменил объём — логистика не должна вернуться к авторасчёту (Task 1, проверка «ручная логистика не пересчитывается по объёму после возврата в раздел»).
2. У категории в справочнике задан свой `taxMode` (в тесте `categoryDefaults['Обувь'].taxMode = 'usn15'`), а пользователь выбрал другой режим в калькуляторе — выбор категории режим всё равно не меняет (Task 1, проверка «выбор категории подставляет ставки, но не меняет налоговый режим»).
3. «Желаемая цена на полке» = 0: после возврата в раздел поле пустое с подсказкой (не «0»), расчёт идёт от базовой цены (Task 1, проверка «нулевая «Желаемая цена на полке» восстанавливается пустым полем»).
4. Сохранение настроек и любое явное обновление (`settings.js` → `App.refreshCurrent()`) при открытом калькуляторе: введённые значения и налоговый режим остаются (Task 1, проверка «явное обновление раздела сохраняет введённые значения»).
5. Две фоновые догрузки подряд, пока открыт калькулятор: узел `#calc-out` тот же, фокус остался в поле, сообщение о сохранении одно (Task 2, проверка «фоновая догрузка не перерисовывает калькулятор и сообщает, что значения сохранены»).
6. Фоновая догрузка, когда открыт другой раздел («Панель»): раздел перерисовывается как раньше, лишнего сообщения «значения сохранены» не появляется (Task 2, проверка «фоновая догрузка в другом разделе перерисовывает его как раньше»).

---

### Task 1: калькулятор помнит все поля; категория не трогает налоговый режим

**Files:**
- Create: `tools/checks/calculator-state-flow.js`
- Modify: `src/renderer/js/views/calculator.js`
- Modify: `package.json`
- Modify: `tools/checks/repo-check.js`
- Modify: `tools/version.js`
- Modify: `docs/superpowers/specs/2026-11-12-calculator-state-and-tax-design.md` (один абзац о сквозном тесте)

**Interfaces:**

- Consumes (существует): `U.num`, `EC.calcLogistics`, `EC.TAX_MODES`, `S.state.settings`, `S.getRows()`, `S.categories()`, `UI.toast(message, kind, ms)` (дедупликация 8000 мс).
- Produces:
  - `Views.calculator.FIELDS` — массив из 27 записей `{ id, key, kind: 'text' | 'number' | 'check', zeroAsEmpty? }` (точный список — в шаге 4).
  - `Views.calculator.readForm(container) → object`: читает все поля FIELDS; `number` через `U.num`, `check` → boolean, `text` → строка.
  - `Views.calculator.writeForm(container, data) → void`: пишет значения в форму; числа — строкой, `zeroAsEmpty` и ноль → `''`, переключатели — `.checked`, `<select>` — только если такой вариант есть среди `options`.
  - `Views.calculator.categoryValues(category, settings, volumeLiters) → { commissionPct, adPct, packagingRub, storageRub, acceptRub, acquiringPct, logisticsRub }` — ставки справочника/настроек; НЕ содержит `taxMode`.
  - `Views.calculator.data` — 27 полей формы + `logisticsAuto: boolean`; создаётся в `render()` при первом открытии, очищается кнопкой «Сбросить» и `resetViewsForProfile()` (смена кабинета).

- [ ] **Step 1: Написать падающий тест** — создать `tools/checks/calculator-state-flow.js`:

```js
'use strict';

/**
 * Память калькулятора: все введённые поля переживают перерисовку раздела,
 * а выбор категории не меняет налоговый режим.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { JSDOM, VirtualConsole } = require('jsdom');
const { createProfileHub } = require('../../electron/profiles');
const { createService } = require('../../electron/service');

const ROOT = path.join(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

let passed = 0, failed = 0;
const hubs = [], dirs = [], windows = [];

async function check(name, fn) {
  try { await fn(); passed++; console.log('OK   калькулятор: ' + name); }
  catch (e) { failed++; console.error('FAIL калькулятор: ' + name + ' — ' + e.stack); }
}
async function until(fn, label) {
  for (let i = 0; i < 300; i++) { if (fn()) return; await sleep(10); }
  throw new Error('Не дождались: ' + label);
}

/** Реальный renderer и настоящий сервис в демо-режиме; настройки задаёт тест. */
function createRenderer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-calc-state-'));
  dirs.push(dir);
  const errors = [];
  const goods = [{ nmID: 100000101, price: 2490, discount: 35, vendorCode: 'CALC-1', title: 'Товар калькулятора', categoryName: 'Женская одежда' }];
  const hub = createProfileHub({ dataDir: dir, createService: (store, emit, electron, hooks) => {
    // Налоговый режим в общих настройках и в справочнике категории «Обувь» разный:
    // выбор категории обязан его игнорировать.
    store.saveSettings({ demoMode: true, firstRun: false, taxMode: 'usn15', categoryDefaults: { 'Обувь': { taxMode: 'usn15' } } });
    const service = createService(store, emit, electron, hooks);
    service.getDemo().getGoods = async () => ({ items: goods.map((g) => ({ ...g })), source: 'demo', complete: true, scope: 'full', total: goods.length, totalKnown: true });
    service.handlers['wb:goods'] = async () => ({ demo: true, dataContext: (await service.handlers['app:state']()).dataContext, items: goods.map((g) => ({ ...g })), stats: [], overrides: store.loadCosts().items || {}, settings: service.getSettings() });
    service.handlers['wb:promos'] = async () => [];
    return service;
  } });
  hubs.push(hub);
  const html = read('src/renderer/index.html');
  const vc = new VirtualConsole();
  vc.on('error', (...args) => errors.push(args.join(' ')));
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc });
  const w = dom.window, doc = w.document;
  windows.push(w);
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    try {
      const data = await hub.handlers[body.channel](...body.args);
      return { json: async () => ({ ok: true, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) }) };
    } catch (e) { return { json: async () => ({ ok: false, error: { message: e.message, code: e.code } }) }; }
  };
  w.eval(read('electron/economics.js')); w.eval(read('electron/repricer-engine.js'));
  for (const m of html.matchAll(/<script src="\.\/(js\/[^"?]+)(?:\?[^"\s]+)?"><\/script>/g)) w.eval(read('src/renderer/' + m[1]));
  doc.dispatchEvent(new w.Event('DOMContentLoaded'));
  const input = (selector, value, event = 'input') => {
    const el = doc.querySelector(selector); assert.ok(el, selector);
    if (el.type === 'checkbox') el.checked = Boolean(value); else el.value = String(value);
    el.dispatchEvent(new w.Event(event, { bubbles: true })); return el;
  };
  return { w, doc, hub, errors, input };
}

const FILL = [
  ['#calc-category', 'Обувь', 'change'],
  ['#calc-tax', 'osno_vat22_credit', 'change'],
  ['#calc-base', 3200], ['#calc-discount', 25], ['#calc-cost', 740], ['#calc-volume', 3.2],
  ['#calc-commission', 17.5], ['#calc-logistics', 88], ['#calc-storage', 4.5], ['#calc-packaging', 19],
  ['#calc-accept', 6], ['#calc-buyout', 82], ['#calc-return-logistics', 55], ['#calc-repack', true],
  ['#calc-defect', 2.5], ['#calc-ad-pct', 6.5], ['#calc-ad-rub', 13], ['#calc-acquiring', 1.8],
  ['#calc-other-pct', 1.2], ['#calc-other-rub', 9], ['#calc-spp', 12], ['#calc-shelf', 2100],
  ['#calc-purchase-vat', true], ['#calc-profit-tax', true], ['#calc-qty', 7], ['#calc-target', 18],
  ['#calc-target-profit', 240]
];

async function main() {
  const { w, doc, hub, errors, input } = createRenderer();
  const open = async () => { await w.App.go('calculator'); await until(() => doc.querySelector('#calc-out') && !w.API.pending(), 'калькулятор'); };
  const fill = () => FILL.forEach(([sel, val, ev]) => input(sel, val, ev || 'input'));
  const expectFilled = () => FILL.forEach(([sel, val]) => {
    const el = doc.querySelector(sel);
    if (el.type === 'checkbox') assert.equal(el.checked, true, sel);
    else assert.equal(String(el.value), String(val), sel);
  });
  await until(() => w.S.state.appState && w.S.state.items.length && !w.API.pending(), 'запуск');

  await check('первое открытие берёт налоговый режим из общих настроек и ставки справочника категории', async () => {
    await open();
    assert.equal(doc.querySelector('#calc-category').value, 'Женская одежда');
    assert.equal(doc.querySelector('#calc-tax').value, 'usn15');
    assert.equal(doc.querySelector('#calc-commission').value, '22.5');
    assert.equal(doc.querySelector('#calc-packaging').value, '15');
    assert.equal(doc.querySelector('#calc-ad-pct').value, '8');
  });

  await check('выбор категории подставляет ставки, но не меняет налоговый режим', async () => {
    assert.equal(w.S.state.settings.categoryDefaults['Обувь'].taxMode, 'usn15');
    input('#calc-tax', 'usn6_vat5', 'change');
    input('#calc-category', 'Обувь', 'change');
    assert.equal(doc.querySelector('#calc-tax').value, 'usn6_vat5');
    assert.equal(doc.querySelector('#calc-commission').value, '19.5');
    assert.equal(doc.querySelector('#calc-packaging').value, '18');
    assert.equal(doc.querySelector('#calc-ad-pct').value, '9');
    assert.match(doc.querySelector('#calc-source').textContent, /Обувь/);
  });

  await check('смена налогового режима не меняет категорию и ставки', async () => {
    input('#calc-tax', 'osno_vat22_credit', 'change');
    assert.equal(doc.querySelector('#calc-category').value, 'Обувь');
    assert.equal(doc.querySelector('#calc-commission').value, '19.5');
    assert.equal(doc.querySelector('#calc-packaging').value, '18');
  });

  await check('кнопка «Подставить категорию заново» возвращает ставки справочника, сохраняя налог и введённое', async () => {
    input('#calc-commission', 5); input('#calc-base', 3100);
    doc.querySelector('#calc-apply-category').click();
    assert.equal(doc.querySelector('#calc-commission').value, '19.5');
    assert.equal(doc.querySelector('#calc-tax').value, 'osno_vat22_credit');
    assert.equal(doc.querySelector('#calc-base').value, '3100');
  });

  await check('все 27 полей переживают уход в другой раздел и возврат', async () => {
    fill(); expectFilled();
    await w.App.go('dashboard'); await until(() => !w.API.pending(), 'панель');
    await open(); expectFilled();
    const text = doc.querySelector('#calc-out').textContent.replace(/\s+/g, ' ');
    assert.match(text, /Режим расчётаот желаемой цены на полке/);
    assert.match(text, /Исходящий НДС 22%−/);
  });

  await check('явное обновление раздела сохраняет введённые значения', async () => {
    const before = doc.querySelector('#calc-out');
    w.App.refreshCurrent();
    await until(() => doc.querySelector('#calc-out') !== before && !w.API.pending(), 'перерисовка раздела');
    expectFilled();
  });

  await check('«Рассчитать нужную цену» не сбрасывает введённые значения', async () => {
    doc.querySelector('#calc-solve').click();
    expectFilled();
    const reverse = doc.querySelector('#calc-reverse-out').textContent;
    assert.match(reverse, /По целевой прибыли:/);
    assert.match(reverse, /В расчёте учтены выкуп, возвраты/);
  });

  await check('ручная логистика не пересчитывается по объёму после возврата в раздел', async () => {
    await w.App.go('dashboard'); await open();
    assert.equal(doc.querySelector('#calc-logistics').value, '88');
    input('#calc-volume', 4.5);
    assert.equal(doc.querySelector('#calc-logistics').value, '88');
    assert.equal(doc.querySelector('#calc-volume').value, '4.5');
  });

  await check('нулевая «Желаемая цена на полке» восстанавливается пустым полем', async () => {
    input('#calc-shelf', 0);
    await w.App.go('dashboard'); await open();
    assert.equal(doc.querySelector('#calc-shelf').value, '');
    assert.match(doc.querySelector('#calc-shelf').placeholder, /0 — считать от базовой цены/);
    assert.match(doc.querySelector('#calc-out').textContent.replace(/\s+/g, ' '), /Режим расчётаот базовой цены/);
  });

  await check('кнопка «Сбросить» очищает память и возвращает значения по умолчанию', async () => {
    doc.querySelector('#calc-reset').click();
    assert.equal(doc.querySelector('#calc-base').value, '2490');
    assert.equal(doc.querySelector('#calc-category').value, 'Женская одежда');
    assert.equal(doc.querySelector('#calc-tax').value, 'usn15');
    assert.equal(doc.querySelector('#calc-commission').value, '22.5');
    assert.equal(doc.querySelector('#calc-shelf').value, '');
  });

  await check('память калькулятора живёт только во вкладке: в localStorage пишется лишь свёрнутость панели', async () => {
    input('#calc-base', 3456); input('#calc-tax', 'usn6_vat5', 'change');
    const keys = [];
    for (let i = 0; i < w.localStorage.length; i++) keys.push(w.localStorage.key(i));
    assert.deepEqual(keys.filter((k) => k.startsWith('wb.calculator.')), ['wb.calculator.inputsCollapsed']);
  });

  await check('переключение кабинета сбрасывает значения калькулятора', async () => {
    input('#calc-base', 3100); input('#calc-tax', 'usn6_vat5', 'change'); input('#calc-category', 'Обувь', 'change');
    const bid = (await hub.handlers['profiles:create']({ name: 'Второй кабинет' })).profile.id;
    await until(() => !w.API.pending(), 'перед сменой кабинета');
    assert.equal(await w.App.switchProfile(bid, true), true);
    await until(() => doc.querySelector('#calc-out') && !w.API.pending() && w.API.activeProfileId() === bid && w.S.state.view === 'calculator', 'калькулятор второго кабинета');
    assert.equal(doc.querySelector('#calc-base').value, '2490');
    assert.equal(doc.querySelector('#calc-category').value, 'Женская одежда');
    // Ручной выбор 'usn6_vat5' сброшен: значение снова берётся из настроек кабинета ('usn15' — их задаёт стенд для каждого кабинета).
    assert.equal(doc.querySelector('#calc-tax').value, 'usn15');
  });

  await check('сценарии калькулятора не породили ошибок JavaScript', async () => {
    assert.deepEqual(errors, []);
  });
}

main().catch((e) => { failed++; console.error('FAIL калькулятор: запуск — ' + e.stack); }).finally(() => {
  windows.forEach((w) => { try { w.close(); } catch (_) { /* окно уже закрыто */ } });
  for (const h of hubs) h.stopAllSchedulers();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  console.log(`\nИТОГО калькулятор: ${passed} пройдено, ${failed} ошибок`);
  process.exitCode = failed ? 1 : 0;
});
```

- [ ] **Step 2: Прогнать тест и убедиться, что он падает**

Run: `node tools/checks/calculator-state-flow.js`
Expected: красное: FAIL минимум у проверок «выбор категории подставляет ставки, но не меняет налоговый режим», «кнопка «Подставить категорию заново» возвращает ставки справочника, сохраняя налог и введённое», «все 27 полей переживают уход в другой раздел и возврат», «явное обновление раздела сохраняет введённые значения»; итог — «ошибок» больше нуля, код возврата 1. Проверки «первое открытие…» и «смена налогового режима…» проходят и сейчас — они фиксируют поведение, которое ломать нельзя. Если запуск падает с `Cannot find module 'jsdom'` — сначала `npm ci --ignore-scripts --no-audit --no-fund` и повторить.

- [ ] **Step 3: Провязать новый check в репозиторий**

- `package.json`: в конец `scripts.test` перед `node --expose-gc … uitest.js` добавить `&& node tools/checks/calculator-state-flow.js`; в `scripts` добавить `"test:calculator": "node tools/checks/calculator-state-flow.js"`.
- `tools/version.js`: в массив `REQUIRED_FILES` добавить `'tools/checks/calculator-state-flow.js'`.
- `tools/checks/repo-check.js`: в массив `REQUIRED` добавить `'tools/checks/calculator-state-flow.js'`.

- [ ] **Step 4: Добавить `FIELDS`, `readForm`, `writeForm` в `Views.calculator`** (`src/renderer/js/views/calculator.js`, члены объекта перед `render`):

```js
  FIELDS: [
    { id: 'calc-category', key: 'category', kind: 'text' },
    { id: 'calc-tax', key: 'taxMode', kind: 'text' },
    { id: 'calc-base', key: 'basePrice', kind: 'number' },
    { id: 'calc-discount', key: 'discount', kind: 'number' },
    { id: 'calc-cost', key: 'costPrice', kind: 'number' },
    { id: 'calc-volume', key: 'volume', kind: 'number' },
    { id: 'calc-commission', key: 'commissionPct', kind: 'number' },
    { id: 'calc-logistics', key: 'logisticsRub', kind: 'number' },
    { id: 'calc-storage', key: 'storageRub', kind: 'number' },
    { id: 'calc-packaging', key: 'packagingRub', kind: 'number' },
    { id: 'calc-accept', key: 'acceptRub', kind: 'number' },
    { id: 'calc-buyout', key: 'buyoutPct', kind: 'number' },
    { id: 'calc-return-logistics', key: 'returnLogisticsRub', kind: 'number' },
    { id: 'calc-repack', key: 'repackReturns', kind: 'check' },
    { id: 'calc-defect', key: 'defectPct', kind: 'number' },
    { id: 'calc-ad-pct', key: 'adPct', kind: 'number' },
    { id: 'calc-ad-rub', key: 'adRub', kind: 'number' },
    { id: 'calc-acquiring', key: 'acquiringPct', kind: 'number' },
    { id: 'calc-other-pct', key: 'otherPct', kind: 'number' },
    { id: 'calc-other-rub', key: 'otherRub', kind: 'number' },
    { id: 'calc-spp', key: 'spp', kind: 'number' },
    { id: 'calc-shelf', key: 'shelfPrice', kind: 'number', zeroAsEmpty: true },
    { id: 'calc-purchase-vat', key: 'purchaseWithVat', kind: 'check' },
    { id: 'calc-profit-tax', key: 'useProfitTax', kind: 'check' },
    { id: 'calc-qty', key: 'qtyDay', kind: 'number' },
    { id: 'calc-target', key: 'targetMargin', kind: 'number' },
    { id: 'calc-target-profit', key: 'targetProfit', kind: 'number' }
  ],

  /** Одно чтение всех полей формы: ключи — ровно те, что хранит this.data. */
  readForm(container) {
    const out = {};
    for (const f of this.FIELDS) {
      const el = container.querySelector('#' + f.id);
      if (!el) continue;
      out[f.key] = f.kind === 'check' ? el.checked : (f.kind === 'number' ? U.num(el.value) : el.value);
    }
    return out;
  },

  /** Запись всех полей: числа строкой (ноль в zeroAsEmpty — пусто), списки — только существующим вариантом. */
  writeForm(container, data) {
    for (const f of this.FIELDS) {
      const el = container.querySelector('#' + f.id);
      if (!el || !data || data[f.key] === undefined) continue;
      const v = data[f.key];
      if (f.kind === 'check') { el.checked = !!v; continue; }
      if (f.kind === 'text' && el.tagName === 'SELECT') {
        if (Array.from(el.options).some((o) => o.value === String(v))) el.value = String(v);
        continue;
      }
      el.value = f.zeroAsEmpty && !v ? '' : String(v);
    }
  },
```

- [ ] **Step 5: Добавить `categoryValues` и новые значения при первом открытии**

Добавить член объекта (после `writeForm`) — ровно те же формулы, что сегодня в `applyCategory`, но без `taxMode`:

```js
  /** Ставки справочника категории и общих настроек для полей-ставок (налоговый режим сюда не входит). */
  categoryValues(category, settings, volumeLiters) {
    const s = settings || {};
    const def = (s.categoryDefaults || {})[category] || {};
    return {
      commissionPct: def.commissionPct ?? s.commissionDefault ?? 0,
      adPct: def.adPct ?? s.adPctDefault ?? 0,
      packagingRub: def.packagingRub ?? s.packagingRub ?? 0,
      storageRub: s.storageRubPerUnit ?? 0,
      acceptRub: s.acceptRub ?? 0,
      acquiringPct: U.num(s.acquiringPct) || 1.5,
      logisticsRub: EC.calcLogistics({ volumeLiters, logisticsRub: 0,
        logisticsBaseRub: def.logisticsBaseRub ?? s.logisticsBaseRub ?? 0,
        logisticsPerLiterRub: def.logisticsPerLiterRub ?? s.logisticsPerLiterRub ?? 0,
        literThreshold: def.literThreshold ?? s.literThreshold ?? 5,
        logisticsLargeRub: def.logisticsLargeRub ?? s.logisticsLargeRub ?? 0 })
    };
  },
```

В `render(container)` в блок `if (!this.data) { this.data = {...}; }` оставить существующие поля как есть и добавить после закрывающей скобки объекта:

```js
      this.data.taxMode = s.taxMode || 'usn6';
      this.data.logisticsAuto = true;
      Object.assign(this.data, { adRub: 0, otherPct: 0, otherRub: 0 }, this.categoryValues(this.data.category, s, this.data.volume));
```

- [ ] **Step 6: Шаблон без инлайновых значений + `writeForm` + источник и первый `draw()`**

- В `container.innerHTML` убрать у всех полей формы инлайновые значения: `value="…"` у `input`, `selected` у `<option>` категории, `checked` у чекбоксов (в т.ч. `value="0"` у «Реклама, ₽/шт», «Прочие расходы, %/₽»). Плейсхолдер «Желаемая цена на полке» и все подписи/структуру не трогать.
- Сразу после `container.innerHTML = ...` вызвать `this.writeForm(container, this.data);`.
- Строку `let logisticsAuto = true;` заменить на `let logisticsAuto = this.data.logisticsAuto !== false;`.
- Рядом с `setInputsCollapsed` добавить хелпер источника:

```js
    const setSource = () => {
      const cat = $('#calc-category').value;
      $('#calc-source').textContent = cat ? 'Категория «' + cat + '»: комиссия и ставки подставлены из справочника, их можно править вручную.' : 'Категории нет: использованы общие настройки приложения.';
    };
```

- В конце `render` строку `applyCategory();` заменить на `setSource();` и `draw();` (в этом порядке), `setInputsCollapsed(inputsCollapsed);` остаётся выше.

- [ ] **Step 7: `draw()` хранит все поля, `applyCategory` — только явное действие без налога**

- В начале `draw()` (перед `const p = params();`) добавить:

```js
      Object.assign(this.data, this.readForm(container));
      this.data.logisticsAuto = logisticsAuto;
```

  и удалить прежнюю строку `Object.assign(this.data, { category: p.categoryName, … })` (18 полей).
- Тело `applyCategory` заменить на:

```js
    const applyCategory = () => {
      const cat = $('#calc-category').value;
      this.data.category = cat;
      Object.assign(this.data, this.categoryValues(cat, s, U.num(this.data.volume)));
      logisticsAuto = true;
      this.data.logisticsAuto = true;
      this.writeForm(container, this.data);
      setSource();
      draw();
    };
```

  (`taxMode` здесь не присваивается ни при каких условиях.)
- `updateLogistics`, `params`, `compute`, `solvePrice`, `draw` (кроме первой добавленной строки), обработчики `#calc-solve` и `#calc-reset` — без изменений.
- В обработчике `input` добавить запоминание ручной логистики:

```js
      el.addEventListener('input', () => {
        if (el.id === 'calc-logistics') { logisticsAuto = false; this.data.logisticsAuto = false; }
        if ((el.id === 'calc-volume') && logisticsAuto) updateLogistics();
        draw();
      });
```

  Обработчик `change` остаётся: `if (el.id === 'calc-category') applyCategory(); else draw();`.

- [ ] **Step 8: Поправить абзац дока дизайна** — в `docs/superpowers/specs/2026-11-12-calculator-state-and-tax-design.md` заменить первый пункт раздела «Влияние на существующие проверки» (строки 105–111: от «`tools/checks/workspace-v4-ui-flow.js:215–234` — сквозной тест калькулятора.» до «то есть его это не задевает.») на:

```markdown
- `tools/checks/workspace-v4-ui-flow.js:214–234` — сквозной тест калькулятора. Категорию
  он не выбирает (только проверяет наличие `#calc-category`), налоговый режим выставляет
  вручную (`input('#calc-tax', …)` с событием `change`), остальные поля вводит через
  `input`. После правки он должен пройти **без изменений**: все вводимые им поля остаются
  в форме, а `applyCategory` больше не вызывается на перерисовке.
```

- [ ] **Step 9: Прогнать новый тест до зелёного**

Run: `node tools/checks/calculator-state-flow.js`
Expected: все 13 строк `OK   калькулятор: …`, ошибок 0, код возврата 0. Если красное — отладка по `superpowers:systematic-debugging`, не подгонять тест под код.

- [ ] **Step 10: Прогнать затронутые приёмки и целостность**

Run: `node tools/checks/workspace-v4-ui-flow.js && node tools/checks/workspace-upgrade-flow.js && node tools/checks/repo-check.js && node tools/version.js`
Expected: у каждого — итог без FAIL, код возврата 0; `version.js` печатает «ИТОГ: копия совпадает с эталонной версией.»

- [ ] **Step 11: Полный прогон перед коммитом**

Run: `npm test > /tmp/task1-test.log 2>&1; echo exit=$?; tail -5 /tmp/task1-test.log`
Expected: `exit=0`, в хвосте — «ИТОГО» без ошибок.

- [ ] **Step 12: Коммит (строго по путям, `.bat` не добавлять)**

```bash
git add tools/checks/calculator-state-flow.js src/renderer/js/views/calculator.js package.json tools/checks/repo-check.js tools/version.js docs/superpowers/specs/2026-11-12-calculator-state-and-tax-design.md
git commit -m "Calculator keeps every entered field; category no longer changes tax mode"
```

### Task 2: фоновая догрузка не перерисовывает открытый калькулятор

**Files:**
- Modify: `tools/checks/calculator-state-flow.js`
- Modify: `src/renderer/js/app.js`

**Interfaces:**

- Consumes: `Views.calculator.data` (Task 1: значения переживают `go(...)`/перерисовку), `UI.toast(message, kind, ms)` с дедупликацией 8000 мс, событие `deferred` (`API.on('deferred', …)`, app.js:611–621).
- Produces: `App.refreshCurrent(opts)` — при `opts.silent === true` и `S.state.view === 'calculator'` обновляет счётчики/шапку, показывает тост «Данные обновились — введённые в калькуляторе значения сохранены» и **не** вызывает `go(...)`; без опций — прежнее поведение. Только обработчик `deferred → done` передаёт `{ silent: true }`; вызовы из «Повторить сейчас», `refreshAllData`, `switchProfile`, `switchToLive` и `settings.js` остаются без опций.

- [ ] **Step 1: Добавить падающие проверки** в `tools/checks/calculator-state-flow.js`:

1) В `createRenderer` после `windows.push(w);` добавить мок потока событий:

```js
  let stream;
  w.EventSource = class { constructor() { this.listeners = {}; stream = this; } addEventListener(c, fn) { this.listeners[c] = fn; } close() {} };
```

2) После `const input = …` добавить и вернуть `fire`:

```js
  const fire = (payload) => {
    assert.ok(stream && stream.listeners['svc:deferred'], 'поток событий ещё не подписан на deferred');
    stream.listeners['svc:deferred']({ data: JSON.stringify(payload) });
  };
  return { w, doc, hub, errors, input, fire };
```

3) В `main()` заменить деструктуризацию на `const { w, doc, hub, errors, input, fire } = createRenderer();`.

4) Перед проверкой «сценарии калькулятора не породили ошибок JavaScript» вставить три проверки:

```js
  await check('фоновая догрузка не перерисовывает калькулятор и сообщает, что значения сохранены', async () => {
    fill();
    const out = doc.querySelector('#calc-out');
    const base = doc.querySelector('#calc-base');
    base.focus();
    fire({ type: 'done', name: 'stats', title: 'Статистика', detail: 'строк: 0' });
    fire({ type: 'done', name: 'stats', title: 'Статистика', detail: 'строк: 0' });
    await until(() => /введённые в калькуляторе значения сохранены/.test(doc.querySelector('#toast-root').textContent) && !w.API.pending(), 'сообщение о сохранении');
    await sleep(60);
    assert.equal(doc.querySelector('#calc-out'), out);
    assert.ok(out.isConnected);
    assert.equal(doc.activeElement, base);
    expectFilled();
    const saved = Array.from(doc.querySelectorAll('#toast-root .toast')).filter((t) => t.textContent === 'Данные обновились — введённые в калькуляторе значения сохранены');
    assert.equal(saved.length, 1);
  });

  await check('после фоновой догрузки явное обновление перерисовывает раздел, значения остаются', async () => {
    const out = doc.querySelector('#calc-out');
    w.App.refreshCurrent();
    await until(() => doc.querySelector('#calc-out') !== out && !w.API.pending(), 'перерисовка калькулятора');
    expectFilled();
  });

  await check('фоновая догрузка в другом разделе перерисовывает его как раньше', async () => {
    await w.App.go('dashboard');
    await until(() => doc.querySelector('#view').firstElementChild && !w.API.pending(), 'панель');
    const first = doc.querySelector('#view').firstElementChild;
    const count = () => Array.from(doc.querySelectorAll('#toast-root .toast')).filter((t) => /введённые в калькуляторе значения сохранены/.test(t.textContent)).length;
    const before = count();
    fire({ type: 'done', name: 'facts', title: 'Фактические расходы', detail: 'строк: 0' });
    await until(() => doc.querySelector('#view').firstElementChild !== first && !w.API.pending(), 'перерисовка панели');
    assert.equal(w.S.state.view, 'dashboard');
    assert.equal(count(), before);
  });
```

- [ ] **Step 2: Прогнать тест и убедиться, что новые проверки падают**

Run: `node tools/checks/calculator-state-flow.js`
Expected: FAIL у «фоновая догрузка не перерисовывает калькулятор и сообщает, что значения сохранены» (нет сообщения — «Не дождались: сообщение о сохранении»); остальные, включая две новые соседние, — OK. Код возврата 1.

- [ ] **Step 3: Реализовать `refreshCurrent(opts)` в `src/renderer/js/app.js`**

```js
  function refreshCurrent(opts) {
    updateNavCounts();
    updateSyncInfo();
    setModeBadge();
    if (opts && opts.silent && S.state.view === 'calculator') {
      toast('Данные обновились — введённые в калькуляторе значения сохранены', 'ok', 5000);
      return;
    }
    go(S.state.view, { keepTab: true });
  }
```

- [ ] **Step 4: Тихий режим только для `deferred → done`** — в `API.on('deferred', …)` (app.js:619) заменить `refreshCurrent();` на `refreshCurrent({ silent: true });`. Другие вызовы `refreshCurrent()` (app.js:168, 317, 357, 455; settings.js:891, 974, 1223) не менять.

- [ ] **Step 5: Прогнать новый тест до зелёного**

Run: `node tools/checks/calculator-state-flow.js`
Expected: все 16 строк `OK   калькулятор: …`, ошибок 0, код возврата 0.

- [ ] **Step 6: Прогнать затронутые приёмки, целостность и полный набор**

Run: `node tools/checks/workspace-v4-ui-flow.js && node tools/checks/workspace-upgrade-flow.js && node tools/checks/repo-check.js && node tools/version.js && npm test > /tmp/task2-test.log 2>&1; echo exit=$?; tail -5 /tmp/task2-test.log`
Expected: все — без FAIL; `exit=0`.

- [ ] **Step 7: Коммит (строго по путям)**

```bash
git add tools/checks/calculator-state-flow.js src/renderer/js/app.js
git commit -m "Background reload keeps the open calculator untouched and says so"
```
