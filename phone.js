'use strict';
/* Показ: телефон зі справжнім ботом поруч із сайтом і кроки, що ведуть по всьому шляху клієнта. На робочому сайті цей файл нічого не робить. */
const PH = {
  on: false, who: 'client', d: null, reply: null, steps: null, sheet: null, alert: '', guide: false, at: 0, wide: () => innerWidth >= 1240,
  // крок: де робити, що робити, коли зроблено, які кнопки підсвітити
  path: [
    { k: 'in', in: 'bot', t: 'Увійди як новий клієнт', x: 'Натисни «Почати» й «Увійти», напиши будь-яке ім’я та прізвище, прийми правила.', hint: [/Приймаю правила/, /Увійти/] },
    { k: 'order', in: 'bot', t: 'Купи абонемент', x: '«Абонементи», потім «СИЛА 12», потім «Оплачу на рецепції».', hint: [/на рецепції$/, /СИЛА 12/, /^• Відвідування|^Відвідування/, /^Абонементи/, /Instagram/] },
    { k: 'member', in: 'site', t: 'Прийми оплату на рецепції', x: () => `${esc(PH.steps.name)} вже у списку «Чекають на тебе». Натисни там «Готівка» або «Термінал».`, sel: () => { const o = S && S.orders.find((x) => x.client_id === PH.steps.cid && x.kind === 'plan'); return o ? `[data-a=orderPaid][data-id="${o.id}"]` : ''; } },
    { k: 'visit', in: 'site', t: 'Відміть, що людина прийшла', x: () => `У пошуку зверху набери <b>${PH.steps.last}</b>, це останні цифри її номера. Відкрий картку й натисни «Відмітити прихід».`, sel: () => (V.card && V.card.client.id === PH.steps.cid ? '#main-act' : V.hits.length ? '#hits .hit' : '#q') },
    { k: 'bar', in: 'bot', t: 'Замов воду в барі', x: 'Бот уже написав, скільки занять лишилось. Тепер «Бар», «Напої», будь-який товар, «Кошик» і оплата.', hint: [/Заберу на барі/, /Оплачу на барі/, /^Сплатити/, /Кошик/, /Вода негазована/, /^Напої/, /^Бар/] },
    { k: 'nums', in: 'site', t: 'Подивись цифри власника', x: 'Розділ «Цифри»: дохід, хто продовжує абонемент, коли в залі людно.', sel: () => '#rail [data-v=reports]' },
    { k: 'boss', in: 'bot', who: 'owner', t: 'А тепер те саме з телефона власника', x: 'Перемкни телефон на «Власник» і натисни «Цифри»: усе видно й без сайту.', hint: [/Цифри/, /ПОЧАТИ/] },
  ],
};
const root = document.documentElement;
const STICK = { site: 'Сайт рецепції', bot: 'Бот у Telegram' };

// ---------- розмітка повідомлень ----------
/** Бот надсилає лише прості теги: дозволяємо тільки їх. */
const rich = (m) => (m.html ? m.text.replace(/<(?!\/?(?:b|i|u|s|code)>)/g, '&lt;') : esc(m.text));
const CODE39 = { 0: 'nnnwwnwnn', 1: 'wnnwnnnnw', 2: 'nnwwnnnnw', 3: 'wnwwnnnnn', 4: 'nnnwwnnnw', 5: 'wnnwwnnnn', 6: 'nnwwwnnnn', 7: 'nnnwnnwnw', 8: 'wnnwnnwnn', 9: 'nnwwnnwnn', '*': 'nwnnwnwnn' };
const codePic = (code) => { let x = 4, out = ''; for (const ch of `*${code}*`) { [...CODE39[ch]].forEach((k, i) => { const n = k === 'w' ? 3 : 1; if (i % 2 === 0) out += `<rect x="${x}" y="4" width="${n}" height="44"/>`; x += n; }); x += 1; } return `<svg class="codepic" viewBox="0 0 ${x + 3} 62" role="img" aria-label="Штрих-код ${esc(code)}"><rect width="100%" height="100%" fill="#fff"/><g fill="#111">${out}</g><text x="50%" y="58" text-anchor="middle" font-size="9" fill="#111">${esc(code)}</text></svg>`; };
const lastAsk = () => { const m = PH.d && PH.d.msgs.at(-1); return m && !m.me && m.ask ? m : null; };
const step = () => PH.path[PH.at];
/** Яка кнопка телефону зараз наступна: перша підходяща в останньому повідомленні, інакше в нижньому меню. */
function hinted() {
  const s = PH.guide && step(); if (!s || s.in !== 'bot' || (s.who || 'client') !== PH.who || !PH.d) return null;
  const m = PH.d.msgs.at(-1), kb = m && !m.me ? (m.kb || []).flat() : [];
  for (const re of s.hint) { const b = kb.find((x) => re.test(x.text)); if (b) return b.text; }
  for (const re of s.hint) { const b = (PH.d.keys || []).flat().find((x) => re.test(x.text) || (x.contact && re.test('Увійти'))); if (b) return b.text; }
  return null;
}
function bubble(m, h) {
  const pic = m.photo ? '<img src="img/welcome.jpg" width="1170" height="780" alt="LEVEL NINE">' : m.code ? codePic(m.code) : '';
  const body = m.contact ? `<span class="tgc">${ic('people')}<span><b>Мій номер</b><small>${esc(telText(m.contact))}</small></span></span>` : `${m.re ? `<span class="tgr">${esc(m.re)}</span>` : ''}${rich(m)}`;
  const isLast = m === PH.d.msgs.at(-1);
  return `<div class="tgm ${m.me ? 'me' : ''} ${m.kb ? 'k' : ''}"><div class="tgt">${pic}<p>${body}<time>${m.at}</time></p></div>${m.kb ? `<div class="tgk">${m.kb.map((r) => `<div>${r.map((b) => (b.callback_data === '-' && !b.text.trim() ? '<i></i>' : `<button data-p="tap" data-id="${m.id}" ${b.url ? `data-url="${esc(b.url)}"` : `data-d="${esc(b.callback_data)}"`} class="${isLast && b.text === h ? 'next' : ''}">${esc(b.text)}${b.url ? ' ↗' : ''}</button>`)).join('')}</div>`).join('')}</div>` : ''}</div>`;
}
function phoneDraw(stay = false) {
  const p = $('#phone'), d = PH.d; if (!PH.on || !d) return;
  const h = hinted(), empty = !d.msgs.length, ask = PH.reply, U = d.unread;
  const s = step(), swap = PH.guide && s && s.in === 'bot' && s.who === 'owner' && PH.who !== 'owner';
  $('.tgh', p).innerHTML = `<i class="tgava"></i><span class="g"><b>LEVEL NINE</b><small>бот клубу</small></span><div class="tgw" role="group" aria-label="Чий це телефон">${[['client', 'Клієнт'], ['owner', 'Власник']].map(([k, l]) => `<button data-p="who" data-v="${k}" aria-pressed="${PH.who === k}" class="${swap && k === 'owner' ? 'next' : ''}">${l}${U[k] && PH.who !== k ? `<b>${U[k]}</b>` : ''}</button>`).join('')}</div>${PH.who === 'client' ? `<button class="tgi" data-p="again" title="Новий клієнт із чистого чату" aria-label="Почати з новим клієнтом">${ic('undo')}</button>` : ''}<button class="tgi hide" data-p="hide" title="Сховати телефон" aria-label="Сховати телефон">${ic('x')}</button>`;
  const c = $('.tgchat', p), low = c.scrollHeight - c.scrollTop - c.clientHeight < 90;
  c.innerHTML = empty ? `<div class="tgempty"><i class="tgava"></i><b>${PH.who === 'owner' ? 'Телефон власника' : 'Телефон клієнта'}</b><p>${PH.who === 'owner' ? 'Той самий бот, але власник бачить у ньому цифри, заявки й розсилку.' : 'Так бот виглядає в Telegram. Він працює на одній базі із сайтом, тож усе одразу видно на рецепції.'}</p></div>` : d.msgs.map((m) => bubble(m, h)).join('');
  if (!stay || low) {
    c.scrollTop = c.scrollHeight; // довгу відповідь показуємо з початку, якщо внизу не чекає кнопка наступного кроку
    const mine = [...c.querySelectorAll('.tgm.me')].pop(); if (!stay && mine && !$('.tgk .next', c)) c.scrollTop = Math.min(c.scrollTop, mine.offsetTop - c.offsetTop - 8);
  }
  $('.tgre', p).hidden = !ask; if (ask) $('.tgre span', p).textContent = ask.text;
  const inp = $('.tgin input', p); inp.placeholder = ask ? ask.ask : 'Повідомлення';
  $('.tgin', p).hidden = empty;
  $('.tgkeys', p).innerHTML = empty ? `<div><button class="start ${PH.guide && s && s.in === 'bot' && (s.who || 'client') === PH.who ? 'next' : ''}" data-p="start">ПОЧАТИ</button></div>` : (d.keys || []).map((r) => `<div>${r.map((b) => `<button data-p="key" data-t="${esc(b.text)}" ${b.contact ? 'data-c="1"' : ''} class="${b.text === h ? 'next' : ''}">${esc(b.text)}</button>`).join('')}</div>`).join('');
  const naming = PH.guide && s && s.k === 'in' && !d.keys && /повне ім’я/.test((d.msgs.at(-1) || {}).text || '');
  $('.tgin', p).classList.toggle('next', !!naming);
  $('.tgpop', p).hidden = !PH.alert; if (PH.alert) $('.tgpop p', p).textContent = PH.alert;
  sheetDraw(); stickDraw();
}
function sheetDraw() {
  const e = $('.tgpay'), o = PH.sheet; e.hidden = !o; if (!o) return;
  e.innerHTML = `<div><h2>Оплата</h2><p>${esc(o.title)}</p><b class="num">${nf(o.total)} ₴</b>${o.paid ? '<p class="good">Оплачено</p>' : o.gone ? '<p class="bad">Замовлення вже скасоване</p>' : `<button class="tgbtn" data-p="pay" data-id="${o.id}">Сплатити</button>`}<small>Це тестова оплата, гроші не списуються. У справжньому боті тут відкриється сторінка Monobank: картка, Apple Pay або Google Pay.</small><button class="tglink" data-p="sheetNo">${o.paid || o.gone ? 'Закрити' : 'Назад у чат'}</button></div>`;
}

// ---------- смуга показу зверху ----------
function done1(k) { return k === 'nums' ? !!PH.nums : !!(PH.steps && PH.steps[k]); }
function stickDraw() {
  const e = $('#stick'); if (!PH.on) { e.hidden = true; return; }
  const dock = root.dataset.phone === 'dock', s = PH.guide ? step() : null, end = PH.guide && !s;
  const here = dock ? '' : root.dataset.phone === 'gone' ? 'site' : root.dataset.phone, n = S ? waiting() : 0, bot = PH.d ? PH.d.unread.client + PH.d.unread.owner : 0;
  const wide = PH.wide(), tabs = wide ? '' : `<div class="stabs">${['site', 'bot'].map((k) => `<button data-p="side" data-v="${k}" aria-pressed="${here === k}" class="${s && s.in === k && here !== k ? 'next' : ''}">${STICK[k]}${(k === 'site' ? n : bot) && here !== k ? `<b>${k === 'site' ? n : bot}</b>` : ''}</button>`).join('')}</div>`;
  const line = s ? `<div class="sline"><span class="sn">${PH.at + 1}<small>/${PH.path.length}</small></span><p><b>${s.t}</b> <em>${dock ? (s.in === 'bot' ? 'У телефоні праворуч. ' : 'На сайті. ') : ''}</em>${typeof s.x === 'function' ? s.x() : s.x}${dock ? '' : ' <button class="skip" data-p="skip">Пропустити</button>'}</p>${!dock && here !== s.in ? `<button class="btn sm go" data-p="side" data-v="${s.in}">${s.in === 'bot' ? 'До бота' : 'До сайту'}</button>` : ''}${dock ? '<button class="link" data-p="skip">Пропустити</button>' : ''}<button class="x" data-p="guideNo" aria-label="Закрити підказки" title="Далі без підказок">${ic('x')}</button></div>`
    : end ? `<div class="sline"><span class="sn">${ic('check')}</span><p><b>Це весь шлях клієнта.</b> Далі натискай що завгодно: усі дані вигадані, зламати нічого не вийде.</p><button class="btn sm go" data-p="guideNo">Зрозуміло</button></div>` : '';
  const html = tabs + line; e.hidden = !html; if (e.dataset.h !== html) { e.innerHTML = html; e.dataset.h = html; }
  root.style.setProperty('--sw', `${e.hidden ? 0 : e.offsetHeight}px`);
  pointSite();
}
/** Підсвічує на сайті те, що треба натиснути зараз. */
function pointSite() {
  document.querySelectorAll('.point').forEach((x) => x.classList.remove('point'));
  const s = PH.guide && step(); if (!PH.on || !s || s.in !== 'site' || !S) { PH.pt = ''; return; }
  const sel = s.sel(); if (!sel) return; const list = [...document.querySelectorAll(sel)]; list.forEach((x) => x.classList.add('point'));
  if (PH.pt === sel || !list[0] || !list[0].getClientRects().length) return; PH.pt = sel; // нову ціль один раз підводимо на середину екрана
  setTimeout(() => { const e = document.querySelector(sel); if (!e) return; const r = e.getBoundingClientRect(); if (r.top < 150 || r.bottom > innerHeight - 90) e.scrollIntoView({ block: 'center' }); }, 60);
}
/** Повертає true, якщо крок змінився: тоді телефон треба перемалювати, щоб підсвітка стала на нове місце. */
function advance() {
  if (!PH.guide) return false; const was = PH.at;
  while (step() && done1(step().k)) PH.at += 1;
  if (PH.at !== was && step() && step().in === 'site' && root.dataset.phone !== 'bot' && step().k === 'member' && V.tab !== 'desk') act(() => go('desk'));
  return PH.at !== was;
}

// ---------- зв'язок ----------
async function phoneGo(name, body = {}) {
  const v = await api('phone/' + name, { who: PH.who, ...body }); phoneTake(v); return v;
}
function phoneTake(v, stay) {
  const n = PH.d ? PH.d.msgs.length : -1; if (v.same) { PH.steps = v.steps; } else { PH.d = v; PH.steps = v.steps; if (v.alert) PH.alert = v.alert; PH.reply = lastAsk(); }
  const moved = advance(); if (!v.same || moved) phoneDraw(stay && (v.same || v.msgs.length === n)); else stickDraw();
}
let pulling = false;
async function phonePull() { if (!PH.on || pulling) return; pulling = true; try { const peek = root.dataset.phone === 'site' || root.dataset.phone === 'gone'; phoneTake(await api('phone/state', { who: PH.who, rev: PH.d ? PH.d.rev : '', peek }), true); } catch { /* спробуємо за мить */ } finally { pulling = false; } }
/** Дія в телефоні: спершу відповідь бота, потім сайт одразу показує те саме. */
async function phoneDo(name, body) { await phoneGo(name, body); await poll(); }
const P_ACT = {
  start: () => phoneDo('start'),
  key: (d) => { PH.reply = null; return d.c ? phoneDo('contact') : phoneDo('say', { text: d.t }); },
  async tap(d) {
    if (!d.url) { await phoneDo('tap', { id: Number(d.id), data: d.d }); if (PH.reply && !coarse()) $('.tgin input').focus({ preventScroll: true }); return; }
    const m = /^\/demo-pay\?order=(\d+)$/.exec(d.url); if (m) { PH.sheet = await api('phone/order', { order: Number(m[1]) }); sheetDraw(); } else toast(`Посилання відкриється в Telegram: ${d.url}`);
  },
  async pay(d) { const id = Number(d.id); await phoneGo('pay', { order: id }); PH.sheet = null; phoneDraw(); await poll(); },
  sheetNo() { PH.sheet = null; sheetDraw(); }, popNo() { PH.alert = ''; phoneDraw(true); }, reNo() { PH.reply = null; phoneDraw(true); },
  async who(d) { PH.who = d.v; PH.d = null; PH.sheet = null; PH.alert = ''; await phoneGo('state'); },
  async again() { PH.who = 'client'; PH.sheet = null; PH.alert = ''; await phoneGo('again'); if (PH.guide) { PH.at = 0; PH.nums = false; advance(); } phoneDraw(); await poll(); },
  hide() { PH.hidden = true; phoneFit(); }, back() { PH.hidden = false; phoneFit(); return phoneGo('state'); },
  side(d) { PH.side = d.v; if (d.v === 'bot') PH.hidden = false; $('#toasts').innerHTML = ''; phoneFit(); if (d.v === 'bot' && step() && PH.guide && step().who === 'owner' && PH.who !== 'owner') return P_ACT.who({ v: 'owner' }); if (d.v === 'bot') return phoneGo('state'); return PH.guide && step() && step().k === 'member' && V.tab !== 'desk' ? go('desk') : null; },
  skip() { PH.at += 1; advance(); phoneDraw(true); }, guideNo() { PH.guide = false; phoneDraw(true); },
  guide() { PH.guide = true; PH.at = 0; PH.nums = false; PH.hidden = false; PH.side = 'bot'; close(); phoneFit(); return P_ACT.again(); },
};
const coarse = () => matchMedia('(pointer:coarse)').matches;
/** Телефон стоїть поруч, якщо є місце; на вузькому екрані сайт і бот перемикаються зверху. */
function phoneFit() {
  const mode = !PH.on ? 'off' : PH.wide() ? (PH.hidden ? 'gone' : 'dock') : PH.side || 'site';
  root.dataset.phone = mode; LOOK.fit(); $('#phone').hidden = !(mode === 'dock' || mode === 'bot'); $('#phoneback').hidden = mode !== 'gone';
  if (PH.on) { stickDraw(); if (mode === 'dock' || mode === 'bot') phoneDraw(); }
  if (S) tourPlace();
}
async function phoneStart() {
  if (!L.hi || !L.hi.demo) return; PH.on = true; if (!PH.side) PH.side = PH.guide ? 'bot' : 'site';
  phoneFit(); await phoneGo('state');
}
function phoneStop() { PH.on = false; PH.guide = false; PH.side = null; PH.hidden = false; phoneFit(); }

document.addEventListener('click', (e) => { const el = e.target.closest('[data-p]'); if (!el) return; e.preventDefault(); act(() => P_ACT[el.dataset.p](el.dataset), el); });
$('#phone .tgin').addEventListener('submit', (e) => {
  e.preventDefault(); const i = $('.tgin input'), t = i.value.trim(); if (!t) return;
  act(async () => { const re = PH.reply; i.value = ''; PH.reply = null; await phoneDo('say', { text: t, reply: re ? re.id : null }); if (coarse()) i.blur(); });
});
// поки людина пише з телефона, меню внизу лише забирає місце
$('#phone .tgin input').addEventListener('focus', () => { if (coarse()) $('#phone').classList.add('typing'); });
$('#phone .tgin input').addEventListener('blur', () => setTimeout(() => $('#phone').classList.remove('typing'), 150));
addEventListener('resize', () => { if (PH.on) phoneFit(); else LOOK.fit(); });
// клавіатура на телефоні закриває низ екрана: чат стає нижчим, а не ховається під нею
if (window.visualViewport) visualViewport.addEventListener('resize', () => { root.style.setProperty('--vh', `${visualViewport.height}px`); const c = $('.tgchat'); c.scrollTop = c.scrollHeight; });
setInterval(() => { if (PH.on && !document.hidden && !busy) phonePull(); }, 2000);
