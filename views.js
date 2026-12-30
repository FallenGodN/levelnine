'use strict';
/* Екрани рецепції. S — стан із сервера, D — список людей, V — що відкрито, M — вікно. */
let S = null, D = [], M = null;
const V = { tab: 'desk', card: null, flash: false, hits: [], hi: 0, cart: {}, buyer: null, off: 0, cat: '', gq: '', stock: false, tag: 'all', pq: '', sort: 'n', more: 100, till: null };
const WDF = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'П’ятниця', 'Субота', 'Неділя'];
const owner = () => S.me.role === 'owner';

// ---------- пошук ----------
const plain = (s) => String(s || '').toLocaleLowerCase('uk').replace(/['’ʼ`]/g, '');
/** Цифри: код повністю або кінець номера. Літери: початок імені чи прізвища, у будь-якому порядку. */
function look(raw) {
  const s = raw.trim(), d = s.replace(/\D/g, '');
  if (!s) return [];
  if (/^[\d\s()+-]+$/.test(s)) {
    if (d.length < 3) return [];
    const code = D.filter((x) => x.c === d);
    return code.length ? code : [...D.filter((x) => (x.p || '').endsWith(d)), ...(d.length > 4 ? D.filter((x) => (x.p || '').includes(d) && !x.p.endsWith(d)) : [])];
  }
  const w = plain(s).split(/\s+/).filter(Boolean);
  if (w.join('').length < 2) return [];
  return D.filter((x) => { const parts = plain(x.n).split(/[\s-]+/); return w.every((v) => parts.some((p) => p.startsWith(v))); }).sort((a, b) => (b.s.includes('active') ? 1 : 0) - (a.s.includes('active') ? 1 : 0));
}
function status(m) {
  if (!m) return '<span class="mute">Без абонемента</span>';
  if (m.s === 'active') { const low = m.l != null ? m.l <= 1 : m.d <= 3; return `<span class="${low ? 'warn' : 'good'}">${m.l != null ? `Ще ${nVisits(m.l)}` : `Ще ${nDays(m.d)}`}</span>`; }
  if (m.s === 'frozen') return `<span class="cold">Заморожено${m.f ? ` до ${short(m.f)}` : ''}</span>`;
  if (m.s === 'waiting') return '<span class="mute">Ще не почався</span>';
  return `<span class="bad">${m.s === 'used' ? 'Заняття скінчились' : `Закінчився ${short(m.e)}`}</span>`;
}
function drawHits() {
  const box = $('#hits'), q = $('#q').value, list = V.hits;
  $('#q').setAttribute('aria-expanded', String(!!q.trim()));
  box.hidden = !q.trim(); if (box.hidden) return;
  const digits = /^[\d\s()+-]+$/.test(q.trim());
  box.innerHTML = list.slice(0, 8).map((x, i) => `<button class="hit" role="option" aria-selected="${i === V.hi}" data-a="hit" data-i="${i}"><b>${esc(x.n)}</b>${tel(x.p)}<span class="st">${status(x.m)}</span></button>`).join('')
    + (list.length ? `<div class="hint"><span><kbd>Enter</kbd> відкрити</span><span><kbd>Ctrl</kbd> <kbd>Enter</kbd> одразу відмітити прихід</span>${list.length > 8 ? `<span>Ще ${list.length - 8}, допиши</span>` : ''}</div>`
      : digits && q.replace(/\D/g, '').length < 3 ? '<div class="hint">Набери останні 4 цифри</div>' : `<div class="hint"><span>Нікого не знайшли.</span><button class="link" style="min-height:0" data-a="addClient">Додати нового клієнта</button></div>`);
}

// ---------- бічне меню й зміна ----------
const TABS = () => [['desk', 'Рецепція', 'in'], ['people', 'Клієнти', 'people'], ['bar', 'Бар', 'cup'], ['till', 'Каса', 'cash'], ...(owner() ? [['reports', 'Цифри', 'chart'], ['mail', 'Розсилка', 'send'], ['setup', 'Налаштування', 'gear']] : [])];
const waiting = () => S.orders.length + S.requests.length + S.asks.length;
function drawRail() {
  $('#rail').innerHTML = `<div class="logo" role="img" aria-label="LEVEL NINE"></div>${TABS().map(([k, l, i], n) => `${k === 'reports' ? '<small class="cap">Для власника</small>' : ''}<button data-a="go" data-v="${k}" title="${l} (Alt+${n + 1})" ${V.tab === k ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span>${k === 'desk' && waiting() ? `<b class="n">${waiting()}</b>` : ''}</button>`).join('')}
    <div class="me">${L.hi && L.hi.demo ? '<button class="demo" data-p="guide" title="Усі люди, продажі й суми вигадані">Демо, дані вигадані. <u>Показати по кроках</u></button>' : ''}<button data-a="looks" title="Темна або світла тема">${ic('sun')}<span>Вигляд</span></button><button data-a="logout" title="Змінити працівника">${ic('lock')}<span>${esc(S.me.name)}</span></button></div>`;
  const sh = $('#shift');
  sh.className = S.shift ? '' : 'off'; sh.dataset.a = S.shift ? 'go' : 'shiftOpen'; sh.title = S.shift ? 'Перейти в касу' : 'Відкрити зміну';
  sh.innerHTML = S.shift ? `<i></i><span>У касі ${uah(S.shift.must)}<small>Зміна з ${stamp(S.shift.opened_at).slice(11, 16)}, ${esc(S.shift.opened_by)}</small></span>` : '<i></i><span>Зміна закрита<small>Натисни, щоб відкрити</small></span>';
}

// ---------- рецепція ----------
const light = (m) => { const p = m.visits_left != null && S.plans.find((x) => x.id === m.plan_id); return Math.max(0.05, Math.min(1, p && p.visits ? m.visits_left / p.visits : m.daysLeft / m.total)); };
const sign = (cls, p) => `<div class="sign"><i></i>${cls === 'lit' ? '' : `<i class="${cls}" ${p != null ? `style="--p:${p.toFixed(3)}"` : ''}></i>`}</div>`;
function hello() {
  const n = S.visits.length, now = nowD(), hour = Number(kyiv.format(now).slice(11, 13)), by = {}, inside = S.visits.filter((v) => !v.out && (Number(v.at.slice(0, 2)) * 60 + Number(v.at.slice(3))) > hour * 60 + now.getMinutes() - 120).length;
  S.visits.forEach((v) => { const h = Number(v.at.slice(0, 2)); by[h] = (by[h] || 0) + 1; });
  const hours = Array.from({ length: 16 }, (_, i) => i + 7), top = Math.max(4, ...Object.values(by));
  return `<section class="wall hello" data-h="hello">${sign('lit')}<div class="in"><p class="day">${WDF[wd(S.today)]}, ${dm(S.today)}</p><div style="display:flex;align-items:flex-end;gap:16px"><span class="big">${n}</span><h1 style="font-size:27px">${plural(n, 'людина прийшла', 'людини прийшли', 'людей прийшли')} сьогодні</h1></div>
    ${n ? `<p style="margin-top:10px">Зараз у залі приблизно ${inside}.</p>` : ''}${why(`Прийшла людина? Набери зверху останні 4 цифри її номера${S.club.scanner ? ' або скануй код із бота' : ''}, обери її й натисни «Відмітити прихід».`)}
    <div class="flow" aria-hidden="true">${hours.map((h) => `<span class="${by[h] ? 'on' : ''}" style="height:${by[h] ? Math.max(8, (by[h] / top) * 100) : 5}%" title="${h}:00, ${by[h] || 0}"></span>`).join('')}</div><div class="flowx" aria-hidden="true">${hours.map((h) => `<small>${h % 3 === 1 ? h : ''}</small>`).join('')}</div></div></section>`;
}
const who = (x) => (x.id ? `data-a="open" data-id="${x.id}"` : `data-a="open" data-ext="${esc(x.ext)}"`);
function idle() {
  const end = D.filter((x) => x.s.includes('ending')).sort((a, b) => a.m.d - b.m.d), born = D.filter((x) => x.b != null && x.s.includes('active')).sort((a, b) => a.b - b.b), low = S.products.filter((p) => p.stock <= p.low);
  return `${firstBar()}${hello()}<div class="three">
    <section class="panel" data-h="ending"><h2>Закінчується абонемент <span class="num">${end.length}</span></h2>${why('Коли прийдуть, запропонуй продовжити.')}${end.length ? `<div class="rows">${end.slice(0, 7).map((x) => `<button class="line" ${who(x)}><span class="g"><b>${esc(x.n)}</b><small>${esc(x.m.n)}</small></span><span class="warn">${x.m.d <= 7 ? (x.m.d ? `Ще ${nDays(x.m.d)}` : 'Останній день') : `Ще ${nVisits(x.m.l)}`}</span></button>`).join('')}${end.length > 7 ? '<button class="line" data-a="tagGo" data-v="ending"><span class="link">Показати всіх</span></button>' : ''}</div>` : '<p class="empty">Цього тижня ні в кого.</p>'}</section>
    ${low.length ? `<section class="panel" data-h="low"><h2>Закінчується в барі <span class="num">${low.length}</span></h2>${why('Час замовити. Натисни, щоб відкрити склад.')}<div class="rows">${low.slice(0, 7).map((p) => `<button class="line" data-a="stockGo" data-id="${p.id}"><span class="g"><b>${esc(p.name)}</b></span><span class="${p.stock ? 'warn' : 'bad'}">${p.stock ? `Лишилось ${p.stock}` : 'Немає'}</span></button>`).join('')}</div></section>` : ''}
    ${born.length ? `<section class="panel" data-h="born"><h2>День народження</h2>${why('Привітай, коли прийде.')}<div class="rows">${born.slice(0, 7).map((x) => `<button class="line" ${who(x)}><span class="g"><b>${esc(x.n)}</b></span><span class="${x.b ? 'mute' : 'lit'}">${x.b ? (x.b === 1 ? 'Завтра' : `Через ${nDays(x.b)}`) : 'Сьогодні'}</span></button>`).join('')}</div></section>` : ''}</div>`;
}
function passView(c) {
  const m = c.current, t = c.today, lockers = S.club.lockers, wait = c.memberships.find((x) => x.status === 'waiting');
  const last = c.memberships.find((x) => !x.cancelled), again = last && S.plans.find((p) => p.id === last.plan_id && !p.trial), byN = m && m.visits_left != null;
  const inside = t && `<div class="in-ok">${ic('check')}<span>Прихід о ${t.at}</span></div>${t.out ? '<span class="mute">Уже не в залі</span>' : lockers ? `<div class="locker"><label class="mute" for="lock">Шафка</label><input id="lock" inputmode="numeric" maxlength="3" value="${t.locker ?? ''}" data-id="${t.id}">${t.locker ? `<button class="btn sm" data-a="lockOut" data-id="${t.id}">Ключ повернули</button>` : ''}</div>` : ''}<button class="link" data-a="undo" data-id="${t.id}">${ic('undo')}Скасувати прихід</button>`;
  if (!m) return `<section class="wall pass" data-h="pass">${sign('off all')}<div class="mid"><div class="about"><b>${wait ? `«${esc(wait.name)}» почне діяти ${dm(wait.starts)}` : last ? (last.status === 'used' ? 'Заняття скінчились' : `Абонемент закінчився ${dmy(last.ends)}`) : 'Абонемента ще не було'}</b>${last && !wait ? `Останній: ${esc(last.name)}` : wait ? '' : 'Перше тренування безкоштовне'}</div></div>
    <div class="act" data-h="act">${inside || (wait ? '<button class="btn go xl" data-a="sell">Продати разове</button>' : again ? `<button class="btn go xl" id="main-act" data-a="sell" data-plan="${again.id}">Продовжити, ${uah(again.price)}</button><button class="btn" data-a="sell">Інший абонемент</button>` : `<button class="btn go xl" id="main-act" data-a="sell">Обрати абонемент</button>`)}</div></section>`;
  const n = byN ? m.visits_left : m.daysLeft, ice = m.status === 'frozen';
  return `<section class="wall pass ${V.flash ? 'hit-ok' : ''}" data-h="pass">${sign(ice ? 'cold' : light(m) < 1 ? 'off' : 'lit', ice ? null : light(m))}
    <div class="mid"><div class="big ${ice ? 'cold' : n <= (byN ? 1 : 3) ? 'warn' : ''}">${n}<small>${byN ? plural(n, 'заняття', 'заняття', 'занять') : plural(n, 'день', 'дні', 'днів')}</small></div>
      <div class="about"><b>${esc(m.name)}</b>${ice ? `Пауза до ${dm(m.frozen_to)}, потім діє до ${dmy(m.ends)}` : `Діє до ${dmy(m.ends)}${byN ? `, ще ${nDays(m.daysLeft)}` : ''}`}${wait ? `<br>Далі «${esc(wait.name)}», з ${dm(wait.starts)}` : ''}</div></div>
    <div class="act" data-h="act">${inside || (ice ? `<button class="btn go xl" id="main-act" data-a="unfreeze" data-id="${m.id}">Розморозити</button>` : `<button class="btn go xl" id="main-act" data-a="checkin">${ic('check')}Відмітити прихід <kbd>Enter</kbd></button>`)}</div></section>`;
}
function visitCal(c) {
  const weeks = 26, from = addDays(S.today, -wd(S.today) - (weeks - 1) * 7), set = new Set(c.visits), out = [];
  for (let i = 0; i < weeks * 7; i += 1) { const d = addDays(from, i); out.push(`<i class="${d > S.today ? 'z' : set.has(d) ? 'v' : ''} ${d === S.today ? 't' : ''}" ${set.has(d) ? `title="${dm(d)}"` : ''}></i>`); }
  const month = c.visits.filter((d) => d > addDays(S.today, -30)).length, last = c.visits.filter((d) => d < S.today).at(-1);
  return `<section class="panel" data-h="cal"><h2>Відвідування</h2>${why('Зафарбовані клітинки: дні, коли людина була в залі.')}<div class="kv"><div><span class="num">${month}</span>за 30 днів</div><div><span class="num">${c.visitsAll + c.before}</span>усього</div>${last ? `<div><span class="num">${diff(last, S.today)}</span>${plural(diff(last, S.today), 'день', 'дні', 'днів')} перерви</div>` : ''}</div>
    <div class="cal" role="img" aria-label="Дні відвідувань за пів року">${out.join('')}</div><div class="calx"><span>${dm(from)}</span><span>сьогодні</span></div></section>`;
}
const OST = { await: 'чекає онлайн-оплати', desk: 'чекає оплати', paid: 'видати на барі', cancelled: 'скасовано', refunded: 'гроші повернено' };
function buys(c) {
  return `<section class="panel" data-h="buys"><h2>Покупки ${c.spent ? `<span class="link" style="color:var(--mute)">Разом ${uah(c.spent)}</span>` : ''}</h2>${c.orders.length ? `<div class="rows">${c.orders.map((o) => `<div class="line ${['cancelled', 'refunded'].includes(o.status) ? 'gone' : ''}"><div class="g"><b>${esc(o.title)}</b><small>${o.paid_at ? `${when(o.paid_at)}, ${(HOW[o.paid_how] || '').toLowerCase()}` : when(o.created)}${OST[o.status] ? `, ${OST[o.status]}` : ''}</small></div>${big(o.total)}${owner() && o.paid_at && o.status !== 'refunded' ? `<span class="quiet"><button class="link" data-a="refundAsk" data-id="${o.id}" data-sum="${o.total}" data-kind="${o.kind}" data-how="${o.paid_how}" data-t="${esc(o.title)}">Повернути</button></span>` : ''}</div>`).join('')}</div>` : '<p class="empty">Покупок ще не було.</p>'}</section>
    ${c.journal.length ? `<section class="panel" data-h="log" style="margin-top:18px"><h2>Хто що робив</h2><div class="rows">${c.journal.map((j) => `<div class="line"><div class="g">${esc(j.text)}<small>${when(j.at)}${j.who ? `, ${esc(j.who)}` : ''}</small></div></div>`).join('')}</div></section>` : ''}`;
}
function cardView(c) {
  const m = c.current, k = c.client, b = k.birth && k.birth.slice(5) === S.today.slice(5);
  return `${firstBar()}<div class="who" data-h="who"><div class="g"><h1>${esc(k.name)}</h1><div class="facts">${tel(k.phone)}${S.club.scanner ? `<span>Код ${esc(k.code || '')}</span>` : ''}${k.tg ? '<span class="chip">Є в боті</span>' : '<span>Ще не в боті</span>'}${b ? `<span class="chip lit">${ic('gift')}Сьогодні день народження</span>` : k.birth ? `<span>Народження ${dm(k.birth)}</span>` : ''}${Number(String(c.balance || '').replace(/\s/g, '').replace(',', '.')) > 0 ? `<span class="chip lit">На рахунку в Instasport ${esc(c.balance)} ₴</span>` : ''}</div></div>
      <button class="btn sm" data-a="edit">${ic('pen')}Змінити дані</button><button class="x" data-a="shut" aria-label="Закрити картку" title="Закрити (Esc)">${ic('x')}</button></div>
    ${k.note ? `<div class="note" data-h="note">${ic('alert')}<span>${esc(k.note)}</span></div>` : ''}${passView(c)}
    <div class="acts" data-h="acts"><button class="btn" data-a="sell">Продати абонемент</button><button class="btn" data-a="barFor">${ic('cup')}Продати в барі</button>${m && m.status === 'active' && m.freezes_left ? `<button class="btn" data-a="freezeAsk">${ic('snow')}Заморозити</button>` : ''}${m && m.status === 'active' && owner() ? '<button class="btn" data-a="adjustAsk">Змінити термін</button>' : ''}${!m ? '<button class="btn" data-a="existAsk">Уже має абонемент</button>' : ''}</div>
    ${c.bookings.length ? `<section class="panel" style="margin-bottom:18px"><h2>Записи до тренера</h2><div class="rows">${c.bookings.map((x) => `<div class="line"><div class="g"><b>${dm(x.date)} о ${x.time}</b><small>${esc(x.trainer || 'Зал')}${x.status === 'request' ? ', чекає підтвердження' : ''}</small></div><button class="link" data-a="unbook" data-id="${x.id}">Скасувати</button></div>`).join('')}</div></section>` : ''}
    <div class="two">${visitCal(c)}<div>${buys(c)}</div></div>`;
}
function tasks() {
  const o = S.orders.map((x) => {
    const bar = x.kind === 'bar', pay = x.status === 'desk';
    return `<div class="task"><p><b>${esc(x.name)}</b>${bar ? `${x.table_no ? `Столик ${x.table_no}: ` : 'Бар: '}` : ''}${esc(x.title)}, ${uah(x.total)}</p><div class="row-btns">${!pay ? `<button class="btn sm go" data-a="orderDone" data-id="${x.id}">Видано</button><span class="good">Оплачено</span>` : x.people > 1 ? `<button class="btn sm go" data-a="sellFor" data-id="${x.client_id}" data-plan="${x.plan_id}">Оформити</button>` : x.total ? `<button class="btn sm go" data-a="orderPaid" data-id="${x.id}" data-v="cash">Готівка</button><button class="btn sm go" data-a="orderPaid" data-id="${x.id}" data-v="card">Термінал</button>` : `<button class="btn sm go" data-a="orderPaid" data-id="${x.id}" data-v="free">Підтвердити</button>`}<button class="link" data-a="open" data-id="${x.client_id}" title="Відкрити картку клієнта">Відкрити</button>${pay ? `<button class="link" style="margin-left:auto;color:var(--mute)" data-a="orderNo" data-id="${x.id}">Скасувати</button>` : ''}</div></div>`;
  });
  const r = S.requests.map((x) => `<div class="task"><p><b>${esc(x.name)}</b>До тренера ${esc(x.trainer)}, ${dm(x.date)} о ${x.time}</p><div class="row-btns"><button class="btn sm go" data-a="reqYes" data-id="${x.id}">Підтвердити</button><button class="btn sm" data-a="reqNo" data-id="${x.id}">Не може</button></div></div>`);
  const a = S.asks.map((x) => `<div class="task"><p><b>${esc(x.name)}</b>${x.kind === 'name' ? `Просить виправити ім’я на «${esc(x.text)}»` : esc(x.text)}</p><div class="row-btns">${x.kind === 'name' ? `<button class="btn sm go" data-a="askOk" data-id="${x.id}">Виправити</button><button class="btn sm" data-a="askNo" data-id="${x.id}">Не міняти</button>` : `<button class="btn sm go" data-a="askReply" data-id="${x.id}">Відповісти</button><button class="btn sm" data-a="askOk" data-id="${x.id}">Вирішено</button>`}</div></div>`);
  const list = [...o, ...r, ...a], sync = S.sync;
  return `${list.length ? `<section class="panel" data-h="tasks"><h2>Чекають на тебе <span class="num">${list.length}</span></h2>${why('Заявки й прохання людей із Telegram-бота.')}<div class="rows">${list.join('')}</div></section>` : ''}
    ${sync.length ? `<section class="panel"><h2>Внести в Instasport <span class="num">${sync.length}</span></h2>${why('Повтори це в Instasport і натисни «Внесено».')}<div class="rows">${sync.slice(0, 5).map((x) => `<div class="task"><p>${esc(x.text)}</p><div class="row-btns"><button class="btn sm" data-a="synced" data-id="${x.id}">Внесено</button></div></div>`).join('')}${sync.length > 5 ? `<p class="line mute">І ще ${sync.length - 5}</p>` : ''}</div></section>` : ''}`;
}
function came() {
  return `<section class="panel" data-h="came"><h2>Прийшли сьогодні <span class="num">${S.visits.length}</span></h2>${S.club.lockers ? why('Число біля замка: шафка, ключ від якої ще не повернули.') : ''}${S.visits.length ? `<div class="rows">${S.visits.slice().sort((a, b) => b.at.localeCompare(a.at)).map((v) => `<button class="line ${v.out ? 'gone' : ''}" data-a="open" data-id="${v.cid}"><span class="num" style="width:48px">${v.at}</span><span class="g"><b>${esc(v.name)}</b><small>${v.l != null ? `Ще ${nVisits(v.l)}` : `Ще ${nDays(Math.max(0, v.d))}`}</small></span>${v.locker && !v.out ? `<span class="chip" title="Шафка">${ic('lock')}${v.locker}</span>` : ''}</button>`).join('')}</div>` : '<p class="empty">Поки що нікого.</p>'}</section>`;
}
const deskView = () => `<div class="desk"><div>${V.card ? cardView(V.card) : idle()}</div><aside class="side">${tasks()}${came()}</aside></div>`;

// ---------- клієнти ----------
const SORT = { n: (a, b) => a.n.localeCompare(b.n, 'uk'), v: (a, b) => (b.v || '').localeCompare(a.v || ''), e: (a, b) => ((a.m && a.m.e) || '9999').localeCompare((b.m && b.m.e) || '9999') };
const picked = () => { const w = V.pq.trim(), base = w ? look(w) : D; return (V.tag === 'all' ? base : base.filter((x) => x.s.includes(V.tag))).slice().sort(SORT[V.sort]); };
const TAGS = [['all', 'Усі'], ['active', 'З абонементом'], ['ending', 'Закінчується'], ['ended', 'Не продовжили'], ['lost', 'Зникають'], ['new', 'Нові'], ['bday', 'День народження']];
const TAGHINT = { ending: 'Абонемент закінчується за тиждень або лишилось одне заняття, а наступного ще немає.', ended: 'Абонемент закінчився за останні 60 днів, і нового не купили.', lost: 'Абонемент діє, але людина не приходила 14 днів або довше.', new: 'З’явилися за останні 30 днів.', bday: 'Сьогодні або за найближчі 7 днів.' };
function peopleView() {
  const list = picked(), n = (k) => (k === 'all' ? D.length : D.filter((x) => x.s.includes(k)).length), th = (k, l) => `<th><button data-a="sort" data-v="${k}" aria-pressed="${V.sort === k}">${l}${V.sort === k ? ' ↓' : ''}</button></th>`;
  return `${firstBar()}<div class="page"><div><h1>Клієнти</h1>${why('Усі люди клубу. Обери групу, щоб побачити, кому варто нагадати про себе.')}</div></div><div data-h="tags">${seg('tag', TAGS.map(([k, l]) => [k, l, n(k)]), V.tag)}</div><p class="mute" style="margin:14px 0">${TAGHINT[V.tag] || 'Натисни на рядок, щоб відкрити картку. Шукати можна зверху.'}</p>
    <section class="panel" data-h="list"><div class="scroll"><table class="tbl"><thead><tr>${th('n', 'Ім’я')}<th>Телефон</th><th>Абонемент</th>${th('e', 'Діє до')}<th>Стан</th>${th('v', 'Останній прихід')}<th>Бот</th></tr></thead><tbody>${list.slice(0, V.more).map((x) => `<tr ${who(x)} tabindex="0"><td><b>${esc(x.n)}</b></td><td>${tel(x.p)}</td><td>${x.m ? esc(x.m.n) : ''}</td><td>${x.m ? short(x.m.e) + '.' + x.m.e.slice(2, 4) : ''}</td><td>${status(x.m)}</td><td>${x.v ? (x.v === S.today ? 'Сьогодні' : dmy(x.v)) : ''}</td><td>${x.t ? 'Так' : ''}</td></tr>`).join('')}</tbody></table></div>
    ${list.length ? '' : '<p class="empty">У цій групі нікого.</p>'}${list.length > V.more ? `<button class="btn" style="margin-top:16px" data-a="more">Показати ще, лишилось ${list.length - V.more}</button>` : ''}</section>`;
}

// ---------- бар ----------
const cart = () => S.products.filter((p) => V.cart[p.id]).map((p) => ({ p, n: V.cart[p.id] }));
function barView() {
  if (V.stock) return stockView();
  const cats = [...new Set(S.products.map((p) => p.cat))], list = S.products.filter((p) => !V.cat || p.cat === V.cat), lines = cart(), full = lines.reduce((s, l) => s + l.n * l.p.price, 0), off = Math.min(V.off, full);
  return `${firstBar()}<div class="shop"><div><div class="page" style="margin-bottom:0"><div><h1>Бар</h1>${why('Натискай на товари, які купують, потім обери оплату праворуч.')}</div><button class="btn sm" data-a="stockView">${ic('box')}Склад</button></div><div data-h="cats" style="margin-top:14px">${seg('cat', [['', 'Усе'], ...cats.map((c) => [esc(c), esc(c)])], V.cat)}</div>
      <div class="goods" data-h="goods">${list.map((p) => { const n = V.cart[p.id] || 0; return `<button class="item ${n ? 'sel' : ''}" data-a="add" data-id="${p.id}" ${p.stock ? '' : 'disabled'}><b style="${n ? 'padding-right:38px' : ''}">${esc(p.name)}</b><span class="f">${big(p.price)}<small class="${p.stock <= p.low ? 'warn' : ''}">${p.stock ? `${p.stock} шт.` : 'немає'}</small></span>${n ? `<span class="q">${n}</span>` : ''}</button>`; }).join('')}</div></div>
    <aside class="panel cart" data-h="cart"><h2>Продаж ${lines.length ? '<button class="link" data-a="cartClear">Очистити</button>' : ''}</h2>
      ${V.buyer ? `<div class="line" style="padding:0 0 8px;border:0;min-height:44px"><span class="g"><b>${esc(V.buyer.name)}</b></span><button class="link" data-a="buyerNo">Прибрати</button></div>` : '<p class="mute" style="margin-bottom:8px">Без картки. Щоб записати на клієнта, знайди його зверху й натисни «Продати в барі».</p>'}
      ${lines.length ? `<div class="rows" style="margin-bottom:0">${lines.map(({ p, n }) => `<div class="line"><span class="g"><b style="white-space:normal">${esc(p.name)}</b><small>${uah(p.price * n)}</small></span><span class="step"><button data-a="sub" data-id="${p.id}" aria-label="Менше">−</button><span class="num">${n}</span><button data-a="add" data-id="${p.id}" aria-label="Більше" ${n >= p.stock ? 'disabled' : ''}>+</button></span></div>`).join('')}</div>
        <div class="sum"><span>${off ? `<small>Знижка ${uah(off)}</small><br>` : ''}<button class="link" data-a="barOff">${off ? 'Змінити знижку' : 'Знижка'}</button></span><span>${big(full - off)}</span></div>${payBox(full - off, 'barPay')}` : `<p class="empty">${S.club.scanner ? 'Натисни на товар або проскануй його.' : 'Натисни на товар ліворуч, і він з’явиться тут.'}</p>`}</aside></div>`;
}
function stockView() {
  const all = (owner() && V.goods) || S.products;
  return `${firstBar()}<div class="page"><div><h1>Склад бару</h1>${why('Скільки кожного товару є. Продажі віднімаються самі, решту записуєш тут.')}</div><div class="row-btns"><button class="btn sm" data-a="stockView">До продажу</button>${owner() ? `<button class="btn sm go" data-a="goodAsk">${ic('plus')}Новий товар</button>` : ''}</div></div>
    <section class="panel" data-h="stock"><div class="scroll"><table class="tbl"><thead><tr><th>Товар</th><th>Розділ</th><th class="r">Залишок</th><th class="r">Ціна</th>${owner() ? '<th class="r">Закупка</th><th class="r">Націнка</th>' : ''}<th></th></tr></thead><tbody>${all.map((p) => `<tr class="${p.active ? '' : 'dim'}"><td><b>${esc(p.name)}</b>${p.active ? '' : ' <small>сховано</small>'}</td><td>${esc(p.cat)}</td><td class="r ${p.stock <= p.low ? 'warn' : ''}"><span class="num">${p.stock}</span></td><td class="r">${uah(p.price)}</td>${owner() ? `<td class="r">${p.cost == null ? '' : uah(p.cost)}</td><td class="r">${p.cost ? `${Math.round(((p.price - p.cost) / p.cost) * 100)}%` : ''}</td>` : ''}<td class="r quiet"><button class="link" data-a="stockAsk" data-v="in" data-id="${p.id}">Прийняти</button> <button class="link" data-a="stockAsk" data-v="off" data-id="${p.id}">Списати</button> <button class="link" data-a="stockAsk" data-v="count" data-id="${p.id}">Перерахувати</button> <button class="link" data-a="movesAsk" data-id="${p.id}">Історія</button>${owner() ? ` <button class="link" data-a="goodAsk" data-id="${p.id}">Змінити</button>` : ''}</td></tr>`).join('')}</tbody></table></div></section>`;
}

// ---------- каса ----------
const OPS = { in: 'Внесли в касу', out: 'Видали з каси', refund: 'Повернення' };
const opsTable = (ops) => (ops.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Час</th><th>Що</th><th>Клієнт</th><th>Оплата</th><th>Хто провів</th><th class="r">Сума</th>${owner() ? '<th></th>' : ''}</tr></thead><tbody>${ops.map((o) => `<tr class="${o.back ? 'dim' : ''}"><td>${stamp(o.at).slice(0, 10) === S.today ? '' : short(stamp(o.at)) + ' '}${stamp(o.at).slice(11, 16)}</td><td>${OPS[o.type] ? `<small>${OPS[o.type]}</small><br>` : ''}<b>${esc(o.title)}</b>${o.discount ? `<br><small>Знижка ${uah(o.discount)}</small>` : ''}</td><td>${o.clientId ? `<button class="link" data-a="open" data-id="${o.clientId}">${esc(o.client)}</button>` : ''}</td><td class="t">${HOW[o.how] || ''}</td><td>${esc(o.who)}</td><td class="r ${o.sum < 0 ? 'bad' : ''}"><span class="num">${nf(o.sum)}</span> ₴</td>${owner() ? `<td class="r quiet">${o.type === 'sale' && !o.back ? `<button class="link" data-a="refundAsk" data-id="${o.order}" data-sum="${o.sum}" data-kind="${o.kind}" data-how="${o.how}" data-t="${esc(o.title)}">Повернути</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">Ще нічого не було.</p>');
function tillView() {
  const t = V.till; if (!t) return '<div class="page"><h1>Каса</h1></div><p class="mute">Завантажую…</p>';
  const s = t.shift, f = s && s.flow, row = (l, n, c = '') => (n ? `<div class="line" style="padding:8px 0;min-height:44px"><span class="g ${c}">${l}</span><span>${big(n)}</span></div>` : '');
  return `${firstBar()}<div class="page"><div><h1>Каса</h1>${why('Готівка й усі оплати за зміну. Зміна триває від відкриття каси зранку до закриття ввечері.')}</div>${s ? `<div class="row-btns" data-h="cashbtn"><button class="btn" data-a="cashAsk" data-v="in">Внести</button><button class="btn" data-a="cashAsk" data-v="out">Видати</button><button class="btn go" data-a="shiftClose">Закрити зміну</button></div>` : ''}</div>
    <div class="shop till"><aside class="side"><section class="panel" data-h="now">${s ? `<h2>Зараз у касі</h2>${why('Стільки готівки має лежати в касі просто зараз.')}<div style="font-size:26px;margin:6px 0 12px">${big(s.must).replace('class="num"', 'class="num" style="font-size:66px;line-height:.9"')}</div>
        ${row('Було на початку', s.cash_start)}${row('Продажі готівкою', f.cash)}${row('Внесли', f.in)}${row('Видали', -f.out, 'mute')}${row('Повернули клієнтам', -f.backCash, 'mute')}` : `<h2>Зміна закрита</h2><p class="mute" style="margin:6px 0 16px">Відкрий зміну, щоб продавати за готівку.</p><button class="btn go xl" style="width:100%" data-a="shiftOpen">Відкрити зміну</button>`}</section>
      ${s ? `<section class="panel" data-h="sum"><h2>За зміну</h2>${why('Термінал і онлайн ідуть на рахунок клубу, у касі їх немає.')}${row('Готівка', f.cash)}${row('Термінал', f.card)}${row('Онлайн', f.online)}<div class="line" style="padding:8px 0"><span class="g"><b>Усього</b></span><span>${big(f.cash + f.card + f.online)}</span></div><small>З них абонементи ${uah(f.plan)}, бар ${uah(f.bar)}.<br>Відкрито ${when(s.opened_at)}, ${esc(s.opened_by)}</small></section>` : ''}</aside>
    <div class="side"><section class="panel" data-h="ops"><h2>Операції</h2>${why('Кожен продаж, внесення й видача за цю зміну.')}${opsTable(t.ops)}</section>
      ${t.past && t.past.length ? `<section class="panel" data-h="past"><h2>Минулі зміни</h2>${why('«Звірка»: чи збіглися готівка й термінал із сайтом. Натисни на день, щоб побачити всі його операції.')}<div class="scroll"><table class="tbl"><thead><tr><th>День</th><th>Час</th><th>Хто</th><th class="r">Готівка</th><th class="r">Термінал</th><th class="r">Лишили в касі</th><th>Звірка</th></tr></thead><tbody>${t.past.map((x) => { const d = x.cash_end - x.cash_must, c = x.card_end == null ? 0 : x.card_end - x.card_must; return `<tr data-a="shiftShow" data-id="${x.id}" tabindex="0"><td class="t"><b>${dm(stamp(x.opened_at))}</b></td><td class="t">${stamp(x.opened_at).slice(11, 16)}–${stamp(x.closed_at).slice(11, 16)}</td><td>${esc(x.opened_by)}</td><td class="r">${uah(x.flow.cash)}</td><td class="r">${uah(x.flow.card)}</td><td class="r">${uah(x.cash_end)}</td><td>${d ? `<span class="bad">${d > 0 ? 'Лишок' : 'Нестача'} ${uah(Math.abs(d))}</span><br>` : ''}${c ? `<span class="bad">На терміналі на ${uah(Math.abs(c))} ${c > 0 ? 'більше' : 'менше'}</span><br>` : ''}${d || c ? `<small>${esc(x.note)}</small>` : `<span class="good">Зійшлося</span>${x.card_end == null ? '<br><small>Термінал не звіряли</small>' : ''}`}</td></tr>`; }).join('')}</tbody></table></div></section>` : ''}</div></div>`;
}

// ---------- вікна рецепції ----------
function sellModal(planId) {
  const c = V.card, live = c.memberships.filter((m) => ['active', 'frozen', 'waiting'].includes(m.status)).sort((a, b) => b.ends.localeCompare(a.ends))[0];
  const now = c.current && S.plans.find((p) => p.id === c.current.plan_id && !p.trial);
  M = { k: 'sell', plan: planId || (now ? now.id : null), off: 0, live };
  sellDraw(true);
}
function sellDraw(first) {
  const list = S.plans.filter((p) => !p.trial || V.card.sellTrial), groups = [...new Set(list.map((p) => p.grp))], p = list.find((x) => x.id === M.plan), keep = first ? null : { s: val('sStart'), o: val('sOff') };
  const total = p ? Math.max(0, p.price - M.off) : 0, from = p && M.live && p.days > 1 ? addDays(M.live.ends, 1) : S.today, start = keep && keep.s > from ? keep.s : from;
  const bill = !p ? '<p class="mute">Обери абонемент зі списку.</p>' : `<h2 style="font-size:22px">${esc(p.name)}</h2><p class="mute" style="margin:4px 0 14px">${p.visits ? nVisits(p.visits) : 'Без обмежень'}, ${nDays(p.days)}${p.freeze_count ? `<br>Заморозка: ${p.freeze_count} × ${nDays(p.freeze_days)}` : ''}</p>
      ${p.days > 1 ? field('sStart', 'Почне діяти', start, `type="date" min="${from}" max="${addDays(S.today, 60)}"`, from > S.today ? 'Одразу після чинного, щоб дні не згоріли' : '') : ''}
      ${p.people > 1 ? Array.from({ length: p.people - 1 }, (_, i) => `<div class="grid2" style="grid-template-columns:1fr 1fr;margin-top:12px">${field(`mN${i}`, `Учасник ${i + 2}: ім’я`, first ? '' : val(`mN${i}`))}${field(`mP${i}`, 'Телефон', first ? '' : val(`mP${i}`), 'inputmode="tel"')}</div>`).join('') : ''}
      ${p.price ? `<div class="field" style="margin-top:12px"><span>Знижка</span><div class="given" style="margin:0"><input id="sOff" inputmode="numeric" placeholder="0 ₴" value="${M.off || ''}" aria-label="Знижка в гривнях">${[5, 10].map((x) => `<button type="button" data-a="offPct" data-v="${x}">−${x}%</button>`).join('')}</div></div>` : ''}
      <div class="sum"><span>До сплати</span><span id="sTotal">${big(total)}</span></div><div id="sPay">${payBox(total, 'sellPay')}</div>`;
  const html = `<div class="sell"><div>${groups.map((g) => `<h2>${esc(g)}</h2><div class="plans">${list.filter((x) => x.grp === g).map((x) => `<button type="button" class="plan" data-a="plan" data-id="${x.id}" aria-pressed="${x.id === M.plan}"><b>${esc(x.name)}</b><small>${x.visits ? nVisits(x.visits) : 'Безліміт'}, ${nDays(x.days)}</small><span>${x.price ? big(x.price) : 'Безкоштовно'}</span></button>`).join('')}</div>`).join('')}</div><div class="bill">${bill}</div></div>`;
  if (first) modal(`Абонемент: ${V.card.client.name}`, html, { wide: true }); else { const y = box().scrollTop; $('.mb', box()).innerHTML = html; box().scrollTop = y; }
  if (first && p) { const b = $('.bill .pay .btn'); if (b) b.focus(); }
}
function clientModal(edit) {
  const k = edit ? V.card.client : { name: '', phone: '', birth: '', note: '' }, q = $('#q').value.trim(), digits = /^[\d\s()+-]+$/.test(q);
  M = { k: 'client', edit };
  modal(edit ? 'Змінити дані' : 'Новий клієнт', `<div class="grid2">${field('cName', 'Ім’я та прізвище', edit ? k.name : digits ? '' : q, 'autofocus')}${field('cPhone', 'Телефон', edit ? (k.phone ? telText(k.phone) : '') : digits && q.replace(/\D/g, '').length > 8 ? q : '', `inputmode="tel" ${edit && k.tg ? 'disabled' : ''}`, edit && k.tg ? 'Підтверджено в Telegram' : '')}</div>
    <div class="grid2">${field('cBirth', 'Дата народження', k.birth, `type="date" max="${S.today}"`)}<label class="field"><span>Звідки дізнався</span><select id="cSrc"><option value="">Не питали</option>${[['ig', 'Instagram'], ['google', 'Google або карти'], ['friend', 'Рекомендація'], ['street', 'Проходив повз'], ['other', 'Інше']].map(([v, l]) => `<option value="${v}" ${edit && V.card.source === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label class="field"><span>Нотатка для рецепції й тренера</span><textarea id="cNote" maxlength="500" style="min-height:76px" placeholder="Наприклад: болить коліно">${esc(k.note)}</textarea></label>${foot(edit ? 'Зберегти' : 'Додати', 'clientSave')}`);
}
function shiftModal(kind, t) {
  M = { k: kind, t };
  if (kind === 'open') modal('Відкрити зміну', `${numf('shCash', 'Скільки готівки в касі', t.expected ?? '', 'autofocus', t.expected != null ? `Має бути ${uah(t.expected)} з минулої зміни` : 'Порахуй гроші в касі')}${foot('Відкрити', 'shiftOpenGo')}`);
  else modal('Закрити зміну', `<div class="grid2 count"><section><h3>Готівка</h3><p>Має бути <b>${uah(t.shift.must)}</b></p>${numf('shCash', 'Порахуй і впиши, скільки є', '', 'autofocus')}<p id="shDiff" class="mute"></p></section><section><h3>Термінал</h3><p>Має бути <b>${uah(t.shift.card_must)}</b></p>${numf('shCard', 'Впиши підсумок за день із термінала', '')}<p id="shCardDiff" class="mute">Порожньо: термінал не звіряли</p></section></div><p id="shHint" class="tipbox" hidden></p>${field('shNote', 'Примітка', '', 'maxlength="300" placeholder="Потрібна, якщо щось не сходиться"')}${foot('Закрити зміну', 'shiftCloseGo')}`, { wide: true });
}
const STOCK = { in: ['Прийняти товар', 'Скільки привезли', 'Прийняти'], off: ['Списати товар', 'Скільки списати', 'Списати'], count: ['Перерахувати', 'Скільки є насправді', 'Записати'] };
function stockModal(p, op) {
  M = { k: 'stock', op, id: p.id };
  modal(STOCK[op][0], `<p><b>${esc(p.name)}</b><br><span class="mute">За програмою: ${p.stock}</span></p><div class="grid2">${numf('stN', STOCK[op][1], '', 'autofocus')}${op === 'in' ? numf('stC', 'Закупівельна ціна, ₴', p.cost ?? '') : ''}</div>${field('stT', op === 'off' ? 'Причина' : 'Примітка', '', `maxlength="200" ${op === 'off' ? 'placeholder="Наприклад: прострочено"' : ''}`)}${foot(STOCK[op][2], 'stockGoSave')}`);
}
