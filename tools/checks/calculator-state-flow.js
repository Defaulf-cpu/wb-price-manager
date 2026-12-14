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
  let stream;
  w.EventSource = class { constructor() { this.listeners = {}; stream = this; } addEventListener(c, fn) { this.listeners[c] = fn; } close() {} };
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
  const fire = (payload) => {
    assert.ok(stream && stream.listeners['svc:deferred'], 'поток событий ещё не подписан на deferred');
    stream.listeners['svc:deferred']({ data: JSON.stringify(payload) });
  };
  return { w, doc, hub, errors, input, fire };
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
  const { w, doc, hub, errors, input, fire } = createRenderer();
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
