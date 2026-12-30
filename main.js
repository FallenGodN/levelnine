'use strict';
/* Дії, клавіатура, оновлення й вхід. */
const VIEWS = { desk: deskView, people: peopleView, bar: barView, till: tillView, reports: reportsView, mail: mailView, setup: setupView };
function draw() {
  if (!S) return;
  const e = document.activeElement, keep = e && e.id && e !== $('#main') && $('#main').contains(e) ? e.id : ''; // після оновлення Enter має діяти на ту саму кнопку
  $('#main').innerHTML = VIEWS[V.tab](); if (V.tab === 'mail') mailShow(); V.flash = false; tourPlace();
  const again = keep && document.getElementById(keep); if (again) again.focus({ preventScroll: true });
  if (PH.on) stickDraw();
}
function all() { drawRail(); draw(); if ($('#q').value.trim()) { V.hits = look($('#q').value); drawHits(); } }

let dirAt = '';
async function loadDir() { if (dirAt === S.rev) return; const at = S.rev; D = (await api('dir')).rows; dirAt = at; }
/** Свіжий стан після кожної дії й щокілька секунд: заявки з бота з'являються самі. */
async function sync(force) {
  const n = await api('state', { rev: force ? '' : S && S.rev });
  if (n.same) return false;
  if (S && !force) news(n);
  S = n; $('#q').placeholder = `Останні 4 цифри${S.club.scanner ? ', прізвище або код' : ' або прізвище'}`; S.products.sort((a, b) => (a.cat === 'Інше') - (b.cat === 'Інше')); await loadDir();
  if (V.tab === 'till') V.till = await api('till');
  return true;
}
/** Нове з бота: кажемо одразу, щоб людина не чекала на рецепції. */
function news(n) {
  if (root.dataset.phone === 'bot') return; // на вузькому екрані про це скаже цифра біля «Сайт рецепції»
  const fresh = (a, b) => b.filter((x) => !a.some((y) => y.id === x.id)), one = fresh(S.orders, n.orders)[0], ask = fresh(S.asks, n.asks)[0], req = fresh(S.requests, n.requests)[0];
  if (one) toast(`${one.kind === 'bar' ? 'Замовлення в бар' : 'Нова заявка'} з бота: ${one.name}, ${one.title}`, { undo: () => go('desk'), label: 'Показати' });
  else if (ask) toast(`${ask.name} ${ask.kind === 'name' ? 'просить виправити ім’я' : 'пише на рецепцію'}`, { undo: () => go('desk'), label: 'Показати' });
  else if (req) toast(`${req.name} хоче записатися до тренера`, { undo: () => go('desk'), label: 'Показати' });
}
/** Список міг змінитися, поки людина шукає: результати оновлюємо, а вибраний рядок лишаємо тим самим. */
function relook() {
  const q = $('#q').value; if (!q.trim()) return;
  const was = V.hits[V.hi], same = (x) => was && (x.id ? x.id === was.id : x.ext === was.ext);
  V.hits = look(q); V.hi = Math.max(0, V.hits.findIndex(same)); if (!$('#hits').hidden) drawHits();
}
const typing = () => { const e = document.activeElement; return e && $('#main').contains(e) && /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) && !(e.id && e.tagName === 'INPUT' && e.value === e.defaultValue); }; // порожнє поле з курсором оновленню не заважає
async function poll() {
  if (!S) return;
  try { if (!(await sync())) return; if (V.card && !box().open) V.card = await api('card', { id: V.card.client.id }); drawRail(); relook(); if (!typing() && ['desk', 'people', 'bar', 'till'].includes(V.tab)) draw(); } catch { /* спробуємо за кілька секунд */ }
}
setInterval(() => { if (!document.hidden && !busy) poll(); }, 4000);

async function go(tab) {
  V.tab = tab; V.more = 100; close(); clearSearch(); window.scrollTo(0, 0);
  if (location.hash !== '#' + tab) window.history.replaceState(null, '', '#' + tab);
  drawRail(); draw();
  if (tab === 'till') { V.till = await api('till'); draw(); }
  if (tab === 'reports') { await loadReport(R.data ? null : 'd30'); if (PH.on) { PH.nums = true; advance(); phoneDraw(true); } }
  if (tab === 'mail') { MAIL.reach = await api('reach'); draw(); }
  if (tab === 'setup') await loadSetup();
}
function clearSearch() { $('#q').value = ''; V.hits = []; V.hi = 0; $('#hits').hidden = true; $('#q').setAttribute('aria-expanded', 'false'); }
function show(card, { flash = false } = {}) { V.card = card; V.flash = flash; if (V.tab !== 'desk') { V.tab = 'desk'; window.history.replaceState(null, '', '#desk'); } clearSearch(); drawRail(); draw(); window.scrollTo(0, 0); const b = $('#main-act'); (b || $('#main')).focus({ preventScroll: true }); }
const openCard = async (x) => show(await api('card', x.id ? { id: Number(x.id) } : { ext: x.ext }));
/** Відповідь на дію з карткою: показуємо свіжу картку й оновлюємо решту. */
async function done(r, text, opt) { if (r && r.card) V.card = r.card; close(); await sync(true); all(); if (text) toast(text, opt); }
async function enterGym(id) {
  const r = await api('checkin', { id }), c = r.card, m = c.current, left = m && m.visits_left != null ? `. Лишилось ${nVisits(m.visits_left)}` : '';
  await sync(true); show(c, { flash: !r.again });
  if (r.again) toast(`${c.client.name}: сьогодні вже відмічено`); else toast(`${c.client.name}: прихід відмічено${left}`, { undo: async () => done(await api('undo', { id: r.visit }), 'Прихід скасовано') });
  const l = $('#lock'); if (l) l.focus();
}
const needShift = async () => { if (S.shift) return true; shiftModal('open', await api('till')); toast('Спершу відкрий зміну, потім продавай за готівку'); return false; };

const A = {
  help: () => helpModal(), looks: () => lookModal(), tour: () => tourStart(), tourNext: () => tourGo(1), tourBack: () => tourGo(-1), tourEnd: () => tourEnd(), seen() { LOOK.saw(helpKey()); draw(); },
  look(d) { LOOK.set(d.v); if (S) { box().querySelectorAll('[data-a=look]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === d.v))); } else loginDraw(); },
  go: (d) => go(d.v), close, shut() { V.card = null; draw(); $('#q').focus(); },
  async logout() { await api('logout'); if (PH.on) phoneStop(); close(); clearSearch(); S = null; dirAt = ''; R.data = null; Object.assign(V, { card: null, cart: {}, buyer: null, off: 0, till: null }); L.id = null; L.pin = ''; await boot(); },
  hit: (d) => openCard(V.hits[Number(d.i)]), open: async (d) => openCard({ id: d.id, ext: d.ext }),
  tagGo(d) { V.tag = d.v; return go('people'); },
  checkin: () => enterGym(V.card.client.id),
  async undo(d) { await done(await api('undo', { id: Number(d.id) }), 'Прихід скасовано'); },
  async lockOut(d) { await done(await api('locker', { id: Number(d.id), out: true }), 'Ключ повернули'); },

  // абонементи
  sell: (d) => sellModal(d.plan ? Number(d.plan) : null),
  async sellFor(d) { await openCard({ id: d.id }); sellModal(Number(d.plan)); },
  plan(d) { M.plan = Number(d.id); M.off = 0; sellDraw(); },
  offPct(d) { const p = S.plans.find((x) => x.id === M.plan); M.off = Math.round((p.price * Number(d.v)) / 100); sellDraw(); },
  async sellPay(d) {
    if (d.v === 'cash' && !(await needShift())) return;
    const p = S.plans.find((x) => x.id === M.plan), members = Array.from({ length: p.people - 1 }, (_, i) => ({ name: val(`mN${i}`), phone: val(`mP${i}`) })), now = !V.card.current;
    const r = await api('sell', { clientId: V.card.client.id, planId: p.id, how: d.v, discount: M.off || 0, starts: val('sStart') || undefined, members });
    await done(r, `Продано: ${p.name}, ${uah(p.price - M.off)}`);
    if (now && V.card.current && !V.card.today) { const b = $('#main-act'); if (b) b.focus(); }
  },
  freezeAsk() { const m = V.card.current, n = Math.min(7, m.freeze_days); M = { k: 'freeze', id: m.id }; modal('Заморозити абонемент', `<p>«${esc(m.name)}» стане на паузу з сьогодні, а термін дії зсунеться на стільки ж днів. Лишилось заморозок: ${m.freezes_left}.</p>${numf('fzN', `На скільки днів (до ${m.freeze_days})`, n, 'autofocus')}${foot('Заморозити', 'freeze')}`); },
  async freeze() { await done(await api('freeze', { clientId: V.card.client.id, id: M.id, days: Number(val('fzN')) }), 'Абонемент заморожено'); },
  async unfreeze(d) { await done(await api('unfreeze', { clientId: V.card.client.id, id: Number(d.id) }), 'Абонемент знову діє'); },
  async unbook(d) { await done(await api('unbook', { id: Number(d.id) }), 'Запис скасовано'); },
  adjustAsk() { const m = V.card.current; M = { k: 'adjust', id: m.id }; modal('Змінити термін', `<p>«${esc(m.name)}», діє до ${dmy(m.ends)}.</p><div class="grid2">${field('aEnds', 'Новий кінець', m.ends, 'type="date" autofocus')}${m.visits_left != null ? numf('aVis', 'Лишилось занять', m.visits_left) : ''}</div>${field('aWhy', 'Причина', '', 'maxlength="200" placeholder="Наприклад: зал був зачинений"')}${foot('Зберегти', 'adjust')}`); },
  async adjust() { await done(await api('adjust', { clientId: V.card.client.id, id: M.id, ends: val('aEnds'), visits: val('aVis'), why: val('aWhy') }), 'Збережено'); },
  existAsk() { M = { k: 'exist' }; modal('Уже має абонемент', `<p class="mute">Запиши абонемент, який купили раніше. Гроші в касу не додаються.</p><label class="field"><span>Абонемент</span><select id="xPlan" data-i="exist">${S.plans.filter((p) => !p.trial).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><div class="grid2">${field('xEnds', 'Діє до', '', `type="date" min="${S.today}"`)}<div id="xMore" class="grid2" style="grid-column:1/-1"></div></div>${foot('Записати', 'exist')}`); existMore(); },
  async exist() { await done(await api('existing', { clientId: V.card.client.id, planId: Number(val('xPlan')), ends: val('xEnds'), visits: val('xVis'), freezes: val('xFz') }), 'Записано'); },

  // клієнт
  addClient: () => clientModal(false), edit: () => clientModal(true),
  async clientSave() {
    const b = { name: val('cName'), phone: val('cPhone'), birth: val('cBirth'), note: val('cNote'), source: val('cSrc') || undefined };
    if (M.edit) { if (V.card.client.tg) delete b.phone; await done(await api('client/edit', { id: V.card.client.id, ...b }), 'Збережено'); return; }
    const r = await api('client/add', b); close(); await sync(true); show(r.card); toast(r.known ? 'Цей номер уже є в базі' : `Додано: ${r.card.client.name}`);
  },

  // справи збоку
  async orderPaid(d) { if (d.v === 'cash' && !(await needShift())) return; await api('order', { id: Number(d.id), action: 'paid', how: d.v }); await fresh('Оплату записано'); },
  async orderDone(d) { await api('order', { id: Number(d.id), action: 'done' }); await fresh('Видано'); },
  async orderNo(d) { await api('order', { id: Number(d.id), action: 'cancel' }); await fresh('Заявку скасовано'); },
  async reqYes(d) { await api('request', { id: Number(d.id), ok: true }); await fresh('Клієнту написали, що час підтверджено'); }, async reqNo(d) { await api('request', { id: Number(d.id), ok: false }); await fresh('Клієнту написали, що тренер не може'); },
  async askOk(d) { await api('ask', { id: Number(d.id), ok: true }); await fresh('Готово'); }, async askNo(d) { await api('ask', { id: Number(d.id), ok: false }); await fresh('Ім’я лишили без змін'); },
  askReply(d) { const a = S.asks.find((x) => x.id === Number(d.id)); M = { k: 'reply', id: a.id }; modal(a.name, `<p>${esc(a.text)}</p><label class="field"><span>Відповідь</span><textarea id="rText" maxlength="1000" autofocus></textarea></label>${foot('Надіслати', 'replyGo')}`); },
  async replyGo() { await api('ask', { id: M.id, ok: true, reply: val('rText') }); close(); await fresh('Відповідь надіслано'); },
  async synced(d) { await api('sync', { id: Number(d.id) }); await fresh(); },

  // бар
  cat(d) { V.cat = d.v; draw(); }, add(d) { const p = S.products.find((x) => x.id === Number(d.id)), n = V.cart[p.id] || 0; if (n >= p.stock) return toast(`«${p.name}»: лишилось ${p.stock}`, { bad: true }); V.cart[p.id] = n + 1; draw(); },
  sub(d) { const n = (V.cart[d.id] || 0) - 1; if (n > 0) V.cart[d.id] = n; else delete V.cart[d.id]; draw(); }, cartClear() { V.cart = {}; V.off = 0; draw(); },
  barFor() { V.buyer = { id: V.card.client.id, name: V.card.client.name }; V.stock = false; return go('bar'); }, buyerNo() { V.buyer = null; draw(); },
  barOff() { M = { k: 'off' }; modal('Знижка в барі', `${numf('bOff', 'Знижка, ₴', V.off || '', 'autofocus')}${foot('Застосувати', 'barOffGo')}`); }, barOffGo() { V.off = Math.max(0, Number(val('bOff')) || 0); close(); draw(); },
  async barPay(d) {
    if (d.v === 'cash' && !(await needShift())) return;
    const items = cart().map((l) => ({ id: l.p.id, qty: l.n })), full = cart().reduce((s, l) => s + l.n * l.p.price, 0), g = $('#main .given .cash'), given = g && Number(g.value.replace(/\D/g, ''));
    const r = await api('bar', { items, clientId: V.buyer && V.buyer.id, discount: Math.min(V.off, full), how: d.v });
    V.cart = {}; V.off = 0; V.buyer = null; await sync(true); all();
    toast(`Продано на ${uah(r.total)}${d.v === 'cash' && given > r.total ? `. Решта ${uah(given - r.total)}` : ''}`);
  },
  given(d, el) { const i = $('input', el.closest('.given')); i.value = d.v; change(i); },
  async stockView() { V.stock = !V.stock; if (V.stock && owner()) V.goods = (await api('setup')).products; draw(); }, async stockGo() { V.stock = true; if (owner()) V.goods = (await api('setup')).products; await go('bar'); },
  stockAsk(d) { stockModal((V.goods || S.products).find((p) => p.id === Number(d.id)) || S.products.find((p) => p.id === Number(d.id)), d.v); },
  async stockGoSave() { const p = await api('stock', { id: M.id, op: M.op, qty: val('stN'), cost: val('stC'), note: val('stT') }); close(); await goodsAgain(`${p.name}: стало ${p.stock}`); },
  async movesAsk(d) { const p = [...(V.goods || []), ...S.products].find((x) => x.id === Number(d.id)), list = await api('moves', { id: p.id }); M = { k: 'moves' }; modal(p.name, list.length ? `<table class="tbl"><thead><tr><th>Коли</th><th>Що</th><th class="r">Кількість</th><th class="r">Стало</th></tr></thead><tbody>${list.map((m) => `<tr><td>${when(m.at)}</td><td>${esc(m.label)}${m.note || m.by_who ? `<br><small>${esc([m.by_who, m.note].filter(Boolean).join(', '))}</small>` : ''}</td><td class="r">${m.qty > 0 ? '+' : '−'}${Math.abs(m.qty)}</td><td class="r">${m.rest}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Змін ще не було.</p>'); },
  goodAsk(d) { goodModal(d.id ? V.goods.find((p) => p.id === Number(d.id)) : null); },
  async goodSave() { await api('product', { id: M.id || undefined, name: val('gName'), cat: val('gCat'), barcode: val('gCode'), price: val('gPrice'), cost: val('gCost'), stock: val('gStock') || 0, low: val('gLow'), active: val('gActive') }); close(); await goodsAgain('Збережено'); },

  // каса
  async shiftOpen() { shiftModal('open', await api('till')); }, async shiftClose() { await sync(true); shiftModal('close', await api('till')); },
  async shiftOpenGo() { await api('shift/open', { cash: sumVal('shCash') }); close(); await fresh('Зміну відкрито'); }, async shiftCloseGo() { const s = await api('shift/close', { cash: sumVal('shCash'), card: sumVal('shCard'), note: val('shNote') }); close(); await fresh(s.cash_end !== s.cash_must || (s.card_end != null && s.card_end !== s.card_must) ? 'Зміну закрито' : s.card_end == null ? 'Зміну закрито, каса зійшлася' : 'Зміну закрито, каса й термінал зійшлися'); },
  cashAsk(d) { M = { k: 'cash', kind: d.v }; modal(d.v === 'in' ? 'Внести в касу' : 'Видати з каси', `${numf('caN', 'Сума, ₴', '', 'autofocus')}${field('caT', 'Для чого', '', `maxlength="200" placeholder="${d.v === 'in' ? 'Наприклад: розмін' : 'Наприклад: забрав власник'}"`)}${foot(d.v === 'in' ? 'Внести' : 'Видати', 'cashGo')}`); },
  async cashGo() { await api('cash', { kind: M.kind, amount: val('caN'), note: val('caT') }); close(); await fresh('Записано'); },
  async shiftShow(d) { const s = V.till.past.find((x) => x.id === Number(d.id)), r = await api('till', { shift: s.id }); M = { k: 'shift' }; modal(`Зміна ${dm(stamp(s.opened_at))}, ${s.opened_by}`, opsTable(r.ops), { wide: true }); },
  refundAsk(d) { M = { k: 'refund', id: Number(d.id) }; modal('Повернути гроші', `<p><b>${esc(d.t)}</b>, ${uah(Number(d.sum))}</p><p>${d.kind === 'plan' ? 'Абонемент перестане діяти. ' : ''}${d.how === 'cash' ? 'Віддай клієнту готівку з каси: програма відніме її сама.' : d.how === 'card' ? 'Поверни гроші через термінал: програма лише запише це.' : 'Гроші повертають у Monobank: програма лише запише це.'}</p>${d.kind === 'bar' ? '<label class="check"><input type="checkbox" id="rBack">Товар повернувся на склад</label>' : ''}<div class="mf"><button type="button" class="btn" data-a="close">Не повертати</button><button class="btn no" data-a="refund">Повернути ${uah(Number(d.sum))}</button></div>`); },
  async refund() { const r = await api('refund', { id: M.id, restock: val('rBack') === true }); if (r.card && V.card && V.card.client.id === r.card.client.id) V.card = r.card; close(); await fresh('Повернення записано'); },

  // клієнти, цифри, розсилка, налаштування
  tag(d) { V.tag = d.v; V.more = 100; draw(); }, sort(d) { V.sort = d.v; draw(); }, more() { V.more += 200; draw(); },
  period: (d) => loadReport(d.v), rTable() { R.table = !R.table; draw(); }, async csv() { if (window.L9) return toast('У цьому демо файли не завантажуються. На робочому сайті це працює'); const rows = await api('report/rows', { from: R.from, to: R.to }); if (!rows.length) return toast('За цей період продажів немає'); csv(rows); toast(`Збережено файл: ${rows.length} ${plural(rows.length, 'рядок', 'рядки', 'рядків')}`); },
  mTag(d) { MAIL.tag = d.v; draw(); }, mText(d) { const t = TEXTS[Number(d.v)]; MAIL.tag = t[1]; MAIL.text = t[2]; draw(); },
  mSend() { if (!MAIL.text.trim()) return toast('Напиши текст повідомлення', { bad: true }); const n = MAIL.reach[MAIL.tag]; M = { k: 'mail' }; modal('Надіслати розсилку?', `<p>Повідомлення одразу піде в Telegram: <b>${n} ${plural(n, 'людині', 'людям', 'людям')}</b>. Забрати його назад не вийде.</p><div class="bubble">${esc(MAIL.text)}</div>${foot('Надіслати', 'mGo')}`); },
  async mGo() { const n = await api('broadcast', { tag: MAIL.tag, text: MAIL.text, button: MAIL.button, url: MAIL.url }); MAIL.text = MAIL.button = MAIL.url = ''; close(); draw(); toast(`Надіслано: ${n}`); },
  async setTab(d) { SET.tab = d.v; draw(); if (d.v === 'log') { SET.log = await api('journal'); draw(); } }, async logMore() { SET.log = [...SET.log, ...(await api('journal', { before: SET.log.at(-1).id }))]; draw(); },
  planAsk(d) { planModal(d.id ? SET.data.plans.find((p) => p.id === Number(d.id)) : null); },
  async planSave() { await api('plan', { id: M.id || undefined, name: val('pName'), grp: val('pGrp'), sub: val('pSub'), price: val('pPrice'), days: val('pDays'), visits: val('pVisits'), freeze_count: val('pFc') || 0, freeze_days: val('pFd'), people: val('pPeople') || 1, active: val('pActive') }); close(); await sync(true); await loadSetup(); toast('Збережено'); },
  manAsk(d) { manModal(d.id ? SET.data.team.find((m) => m.id === Number(d.id)) : null); },
  async manSave() { const self = M.id === S.me.id && val('tPin'); await api('team', { id: M.id || undefined, name: val('tName'), role: val('tRole'), pin: val('tPin'), active: M.id ? val('tActive') : true }); close(); if (self) return location.reload(); await sync(true); drawRail(); await loadSetup(); toast('Збережено'); },
  async clubSave() { await api('settings', { weekday: val('sWeekday'), weekend: val('sWeekend'), phone: val('sPhone'), address: val('sAddress'), lockers: val('sLockers'), scanner: val('sScanner') === '1', tables: val('sTables'), rules: val('sRules') }); await sync(true); await loadSetup(); toast('Збережено'); },
  async xlsGo() { const r = await api('import?apply=1', M.file); close(); await sync(true); await loadSetup(); toast(`Список оновлено: ${r.total}`); },
  async goodsGo() { const r = await api('goods?apply=1', M.file); close(); await sync(true); toast(`Додано товарів: ${r.fresh}`); },
  xlsAll() {
    M = { k: 'xlsAll', file: M.file, fix: M.fix };
    modal('Перейти на свою систему', `<p>Усі клієнти з файлу стануть нашими. Завдань «Внести в Instasport» більше не буде: продажі й приходи записуємо лише тут.</p>
      <p class="mute">Файл має бути завантажений з Instasport щойно, після останнього продажу. Перед переходом програма сама збереже копію бази.${M.fix ? ` У ${M.fix} людей номер треба уточнити, у їхніх картках буде нотатка.` : ''}</p>
      <label class="check"><input type="checkbox" id="xFreeze" checked><span>Дати заморозки за умовами абонемента. У файлі не видно, хто свої вже використав.</span></label>${foot('Перейти зараз', 'xlsAllGo')}`);
  },
  async xlsAllGo() { const r = await api(`import?apply=all&freezes=${$('#xFreeze').checked ? 1 : 0}`, M.file); close(); await sync(true); await loadSetup(); drawRail(); toast(`Готово. У нашій базі ${r.clients} клієнтів`); },

  // вхід
  async enter(d) { PH.guide = !!d.guide; PH.at = 0; PH.nums = false; PH.who = 'client'; PH.side = d.guide ? 'bot' : 'site'; await api('login', { id: Number(d.id), pin: { 1: '1111', 2: '2222', 3: '999999' }[d.id] }); if (d.guide) window.history.replaceState(null, '', '#desk'); await boot(); },
  face(d) { L.id = Number(d.id); L.pin = ''; loginDraw(); }, faceNo() { L.id = null; L.pin = ''; loginDraw(); }, key: (d) => pinKey(d.v), demoIn: (d) => pinIn(d.v),
  async firstGo() { await api('first', { name: val('fName'), pin: val('fPin') }); location.reload(); },
};
async function fresh(text) { const id = V.card && V.card.client.id; await sync(true); if (id) V.card = await api('card', { id }); all(); if (text) toast(text); }
async function goodsAgain(text) { await sync(true); if (owner()) V.goods = (await api('setup')).products; draw(); toast(text); }
/** Закриття зміни: різниця по готівці й терміналу, а якщо вони дзеркальні, підказуємо, що сплутали спосіб оплати. */
function countCheck() {
  const s = M.t.shift, diff = (id, must) => { const v = sumVal(id); return typeof v === 'number' ? v - must : null; }, c = diff('shCash', s.must), k = diff('shCard', s.card_must);
  const say = (id, d, empty, ok, text) => { const o = $(id); o.textContent = d == null ? empty : d ? text(d) : ok; o.className = d == null ? 'mute' : d ? 'warn' : 'good'; };
  say('#shDiff', c, '', 'Сходиться', (d) => `${d > 0 ? 'Лишок' : 'Нестача'} ${uah(Math.abs(d))}`);
  say('#shCardDiff', k, 'Порожньо: термінал не звіряли', 'Сходиться', (d) => `На терміналі на ${uah(Math.abs(d))} ${d > 0 ? 'більше' : 'менше'}, ніж на сайті`);
  const h = $('#shHint'), n = Math.abs(c || k || 0);
  h.hidden = !c && !k;
  h.textContent = c && k && c === -k ? (k > 0 ? `Схоже, оплату на ${uah(n)} картою записали як готівку.` : `Схоже, оплату на ${uah(n)} готівкою записали як термінал.`) + ' Подивись операції за зміну й напиши це в примітці.'
    : k > 0 && !c ? 'Мабуть, на терміналі взяли оплату, а на сайті продаж не записали. Або на терміналі ще лежать учорашні оплати.' : k < 0 && !c ? 'Мабуть, на сайті натиснули «Термінал», а оплата не пройшла. Подивись операції на терміналі.' : 'Перерахуй ще раз. Якщо все одно не сходиться, напиши причину.';
}
function existMore() { const p = S.plans.find((x) => x.id === Number(val('xPlan'))); $('#xMore').innerHTML = `${p.visits ? numf('xVis', 'Лишилось занять', p.visits) : ''}${p.freeze_count ? numf('xFz', 'Лишилось заморозок', p.freeze_count) : ''}`; }

// ---------- миша й поля ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) { if (!e.target.closest('.find')) $('#hits').hidden = true; return; }
  e.preventDefault(); act(() => A[el.dataset.a](el.dataset, el), el);
});
document.addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'q') { V.hits = look(t.value); V.hi = 0; drawHits(); }
  else if (t.classList.contains('cash')) change(t);
  else if (t.id === 'sOff') { const p = S.plans.find((x) => x.id === M.plan), n = Math.min(p.price, Number(t.value.replace(/\D/g, '')) || 0); M.off = n; $('#sTotal').innerHTML = big(p.price - n); $('#sPay').innerHTML = payBox(p.price - n, 'sellPay'); }
  else if ((t.id === 'shCash' || t.id === 'shCard') && M && M.k === 'close') countCheck();
  else if (t.dataset.i === 'mail') { MAIL.text = val('mBody'); MAIL.button = val('mBtn'); MAIL.url = val('mUrl'); mailShow(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'xPlan') existMore();
  else if (t.id === 'hOn') { LOOK.hint(t.checked); draw(); }
  else if (t.id === 'lock') act(async () => { const r = await api('locker', { id: Number(t.dataset.id), n: t.value.trim() }); await done(r, t.value.trim() ? `Шафка ${t.value.trim()}` : 'Шафку прибрано'); });
  else if ((t.id === 'rFrom' || t.id === 'rTo') && val('rFrom') && val('rTo')) act(async () => { R.from = val('rFrom'); R.to = val('rTo'); R.key = ''; await loadReport(); });
  else if (t.id === 'xlsGoods' && t.files[0]) act(async () => { const f = t.files[0], r = await api('goods', f); t.value = ''; if (!r.fresh) { toast('Нових товарів у файлі немає'); return; } M = { k: 'goods', file: f }; modal('Товари бару', `<p>У файлі <b>${r.total}</b> товарів, нових для нас: <b>${r.fresh}</b>.</p><p class="mute">Залишки візьмемо з файлу. Після цього їх варто перерахувати.</p>${foot('Додати', 'goodsGo')}`); });
  else if (t.id === 'xls' && t.files[0]) act(async () => { const f = t.files[0], r = await api('import', f); M = { k: 'xls', file: f, fix: r.fix }; t.value = ''; modal('Список з Instasport', `<p>У файлі <b>${r.total}</b> людей, чинних абонементів: <b>${r.plans}</b>.</p><p class="mute">Уже є в нашій базі: ${r.known}. Без номера телефону: ${r.noPhone}. Номер з помилкою: ${r.badPhone}.</p>${foot('Перейти на свою систему', 'xlsAll', '<button type="button" class="btn" data-a="xlsGo">Лише оновити список</button>')}`); });
});
document.addEventListener('focusin', (e) => { if (e.target.id === 'q' && e.target.value.trim()) drawHits(); });
$('#modal').addEventListener('close', () => { if (!box().open) M = null; }); // подія приходить із запізненням, коли вже може бути відкрите наступне вікно

// підказки на графіках: текст ставимо як текст, не як розмітку
function tip(el, x, y) {
  const t = $('#tip'); if (!el) { t.hidden = true; return; }
  const [head, ...rows] = JSON.parse(el.dataset.tip); t.textContent = '';
  const h = document.createElement('div'); h.textContent = head; t.append(h);
  rows.forEach(([v, l, c]) => { const r = document.createElement('div'), b = document.createElement('b'); if (c) { const k = document.createElement('i'); k.style.cssText = `display:inline-block;width:13px;height:3px;border-radius:2px;margin-right:7px;vertical-align:4px;background:${c}`; r.append(k); } b.textContent = v; r.append(b, ` ${l}`); t.append(r); });
  t.hidden = false; const w = t.offsetWidth, hh = t.offsetHeight; t.style.left = `${Math.min(innerWidth - w - 10, Math.max(10, x + 14))}px`; t.style.top = `${y - hh - 12 < 8 ? y + 18 : y - hh - 12}px`;
}
document.addEventListener('pointermove', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el || !$('#tip').hidden) tip(el, e.clientX, e.clientY); });
document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) { const b = el.getBoundingClientRect(); tip(el, b.left + b.width / 2, b.top); } else if (!el) tip(null); });

// ---------- клавіатура й сканер ----------
document.addEventListener('keydown', (e) => {
  if (TOUR.on) { tourKey(e); return; }
  if (S && e.key === 'F1') { e.preventDefault(); if (!box().open) helpModal(); return; }
  if (S && e.altKey && /^[1-9]$/.test(e.key) && !box().open) { const t = TABS()[Number(e.key) - 1]; if (t) { e.preventDefault(); act(() => go(t[0])); } return; }
  if (!S) { if (L.id && !e.target.matches('input') && (/^\d$/.test(e.key) || e.key === 'Backspace')) pinKey(e.key === 'Backspace' ? 'del' : e.key); return; }
  if (box().open) return;
  const q = $('#q'), inQ = e.target === q;
  if (e.key === 'Escape') { if (q.value) clearSearch(); else if (V.tab === 'desk' && V.card) A.shut(); return; }
  if (inQ) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = Math.min(8, V.hits.length); if (n) { V.hi = (V.hi + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; drawHits(); } return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const s = q.value.trim(), good = S.products.find((p) => p.barcode && p.barcode === s), code = /^\d{6,12}$/.test(s) && V.hits.length === 1 && V.hits[0].c === s, x = V.hits[V.hi];
    if (good) { V.stock = false; act(async () => { if (V.tab !== 'bar') await go('bar'); clearSearch(); A.add({ id: good.id }); q.focus(); }); return; }
    if (!x) { act(async () => { await sync(); relook(); if (V.hits.length === 1) await openCard(V.hits[0]); }); return; } // щойно зайшов через бота
    if (code || e.ctrlKey) act(async () => { const id = x.id || (await api('card', { ext: x.ext })).client.id; const c = await api('card', { id }); if (c.current && c.current.status === 'active') await enterGym(id); else { show(c); toast(c.current ? 'Абонемент заморожений' : 'Немає чинного абонемента', { bad: true }); } });
    else act(() => openCard(x));
    return;
  }
  if (e.key === 'Enter' && e.target.matches('tr[data-a]')) { act(() => A[e.target.dataset.a](e.target.dataset)); return; }
  if (e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); q.focus(); q.select(); } else if (/^[\p{L}\d+]$/u.test(e.key)) { q.value = ''; q.focus(); } // друкуй будь-де: літера потрапить у пошук
});

// ---------- вхід ----------
const L = { id: null, pin: '', hi: null };
function pinKey(k) { if (k === 'del') L.pin = L.pin.slice(0, -1); else if (k === 'ok') return pinIn(L.pin); else if (L.pin.length < 8) L.pin += k; loginDraw(); return null; }
async function pinIn(pin) { if (pin.length < 4) return; try { await api('login', { id: L.id, pin }); await boot(); } catch (e) { L.pin = ''; loginDraw(); toast(e.message, { bad: true }); } }
function loginDraw() {
  const h = L.hi, who = h.team.find((x) => x.id === L.id), demo = h.demo && { 1: '1111', 2: '2222', 3: '999999' }[L.id];
  $('#login').hidden = false; $('#shell').hidden = true;
  $('#login').innerHTML = `<div class="art" role="img" aria-label="LEVEL NINE"></div><div class="box">${h.first ? (h.local ? `<h1>Перший вхід</h1><p class="mute" style="margin-bottom:20px">Створи доступ власника. PIN знатимеш лише ти, його ніде не видно.</p><form style="display:grid;gap:14px">${field('fName', 'Ім’я', '', 'maxlength="40" autofocus')}${numf('fPin', 'PIN, від 6 до 8 цифр', '', 'type="password" maxlength="8" autocomplete="new-password"')}<button class="btn go xl" data-a="firstGo">Створити</button></form>` : '<h1>Сайт ще не налаштовано</h1><p class="mute">Відкрий його на комп’ютері, де працює програма, і створи доступ власника.</p>')
    : who ? `<h1>${esc(who.name)}</h1><p class="mute" style="margin-bottom:14px">Введи свій PIN</p><div class="pins" aria-label="Введено цифр: ${L.pin.length}">${Array.from({ length: Math.max(4, L.pin.length) }, (_, i) => `<i class="${i < L.pin.length ? 'on' : ''}"></i>`).join('')}</div><div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-a="key" data-v="${n}">${n}</button>`).join('')}<button class="t" data-a="key" data-v="del">Стерти</button><button data-a="key" data-v="0">0</button><button class="t lit" data-a="key" data-v="ok">Увійти</button></div><div class="row-btns" style="margin-top:22px"><button class="link" data-a="faceNo">Інший працівник</button>${demo ? `<button class="btn" data-a="demoIn" data-v="${demo}">Увійти в демо без PIN</button>` : ''}</div>`
      : h.demo ? demoHello(h) : `<h1>Хто сьогодні на рецепції?</h1><div class="faces">${h.team.map((x) => `<button class="face" data-a="face" data-id="${x.id}"><span class="ava">${esc(x.name[0])}</span><span><b>${esc(x.name)}</b><small>${x.role === 'owner' ? 'Бачить цифри й налаштування' : 'Адміністратор'}</small></span></button>`).join('')}</div>`}<div class="lookrow">${seg('look', [['dark', 'Темна'], ['light', 'Світла'], ['auto', 'Як на комп’ютері']], LOOK.mode)}</div></div>`;
}
document.addEventListener('keydown', (e) => { if (!S && L.id && e.key === 'Enter' && !e.target.closest('button')) pinIn(L.pin); });
/** Перший екран показу: одна головна кнопка, решта для тих, хто хоче роздивлятися сам. */
function demoHello(h) {
  const face = (x, t) => `<button class="face" data-a="enter" data-id="${x.id}"><span class="ava">${esc(x.name[0])}</span><span><b>${esc(x.name)}</b><small>${t}</small></span></button>`, own = h.team.find((x) => x.role === 'owner'), adm = h.team.find((x) => x.role !== 'owner');
  return `<div class="demo0"><h1>Сайт рецепції та бот для клієнтів</h1><p class="lead">Вони працюють разом: клієнт купує в боті, і рецепція одразу бачить це на сайті. Спробуй сам, від першого входу клієнта до цифр власника.</p>
    <button class="btn go xl" data-a="enter" data-guide="1" data-id="${own.id}">Провести мене, 3 хвилини</button><h2>Або роздивляйся сам</h2><div class="duo">${face(own, 'Бачить усе: рецепцію, бар, касу, цифри й налаштування')}${face(adm, 'Адміністратор: без цифр і налаштувань')}</div>
    <p class="mute" style="margin-top:20px">Усі люди, продажі й суми вигадані. Натискай що завгодно, нічого не зламаєш. На справжньому сайті в кожного працівника свій PIN.</p></div>`;
}
async function boot() {
  const h = await api('hello'); L.hi = h; if (h.demo && h.now) lag = h.now - Date.now();
  if (!h.me) { loginDraw(); return; }
  await sync(true); $('#login').hidden = true; $('#login').innerHTML = ''; $('#shell').hidden = false;
  const want = location.hash.slice(1); await go(TABS().some(([k]) => k === want) ? want : 'desk'); if (h.demo) await phoneStart(); if (V.tab === 'desk' && !coarse()) $('#q').focus();
}
boot().catch((e) => toast(e.message, { bad: true }));
