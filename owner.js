'use strict';
/* Екрани власника: цифри, розсилка, налаштування. */
const R = { from: '', to: '', key: 'month', data: null, table: false };
const PERIODS = () => { const t = S.today, m = t.slice(0, 7) + '-01', pe = addDays(m, -1); return { today: ['Сьогодні', t, t], week: ['7 днів', addDays(t, -6), t], d30: ['30 днів', addDays(t, -29), t], month: ['Цей місяць', m, t], prev: ['Минулий місяць', pe.slice(0, 7) + '-01', pe], d90: ['90 днів', addDays(t, -89), t] }; };

function delta(a, b, { pct = true } = {}) {
  if (!b) return '<small>Раніше даних немає</small>';
  const d = a - b, s = pct ? `${d > 0 ? '+' : ''}${nf(Math.round((d / b) * 100))}%` : `${d > 0 ? '+' : ''}${nf(d)}`;
  return `<small><b class="${d > 0 ? 'good' : d < 0 ? 'bad' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : ''} ${s}</b> до попереднього періоду</small>`;
}
/** Стовпчики за днями; довгий період складаємо в тижні, щоб їх було видно. */
function buckets(days) {
  if (days.length <= 45) return days.map((d) => ({ ...d, label: dm(d.d) + ', ' + WD[wd(d.d)], x: Number(d.d.slice(8)) }));
  const out = [];
  for (const d of days) { const k = addDays(d.d, -wd(d.d)), last = out.at(-1); if (last && last.k === k) { last.plan += d.plan; last.bar += d.bar; last.visits += d.visits; last.label = `${short(last.d)} – ${short(d.d)}`; } else out.push({ ...d, k, label: short(d.d), x: short(d.d) }); }
  return out;
}
const niceTop = (n) => { if (n <= 0) return 4; const p = 10 ** Math.floor(Math.log10(n)), m = [1, 2, 4, 5, 8, 10].find((x) => x * p >= n); return Math.max(4, m * p); };
const compact = (n) => (n >= 10000 ? `${nf(Math.round(n / 100) / 10)} тис.` : nf(n));
function columns(list, series, fmt) {
  const top = niceTop(Math.max(...list.map((d) => series.reduce((s, x) => s + d[x.k], 0)), 0)), step = Math.ceil(list.length / 14);
  return `<div class="chart"><div class="y" aria-hidden="true">${[1, 0.75, 0.5, 0.25, 0].map((f) => `<span>${compact(top * f)}</span>`).join('')}</div><div class="plot">${list.map((d) => {
    const parts = series.filter((x) => d[x.k] > 0).reverse(), sum = series.reduce((s, x) => s + d[x.k], 0);
    return `<div class="col" tabindex="0" data-tip="${esc(JSON.stringify([d.label, ...(series.length > 1 ? [[fmt(sum), 'разом']] : []), ...series.map((x) => [fmt(d[x.k]), x.l, x.c])]))}" aria-label="${esc(d.label)}: ${fmt(sum)}">${parts.map((x) => `<i style="height:${(d[x.k] / top) * 100}%;background:${x.c}"></i>`).join('')}</div>`;
  }).join('')}</div><div class="xax" aria-hidden="true">${list.map((d, i) => `<span>${i % step ? '' : d.x}</span>`).join('')}</div></div>`;
}
const bars = (list, sub) => { const top = Math.max(1, ...list.map((x) => x.sum)); return list.length ? `<div class="bars">${list.slice(0, 8).map((x) => `<div class="b" tabindex="0" data-tip="${esc(JSON.stringify([x.name, [uah(x.sum), 'сума'], ...sub(x)]))}"><span>${esc(x.name)}</span><span>${uah(x.sum)}</span><span class="tr"><i style="width:${(x.sum / top) * 100}%"></i></span></div>`).join('')}</div>` : '<p class="empty">За цей період нічого немає.</p>'; };
function heatView(r) {
  const h0 = 7, h1 = 22, all = r.heat.map((x) => x.slice(h0, h1)), top = Math.max(1, ...all.flat()), n = h1 - h0;
  let best = [0, 0, 0]; all.forEach((x, i) => x.forEach((v, j) => { if (v > best[0]) best = [v, i, j + h0]; }));
  return `<p class="mute" style="margin-bottom:12px">Скільки людей у середньому приходить щогодини, ${dmy(r.heatFrom)} – ${dmy(r.heatTo)}.${best[0] ? ` Найбільше: ${['понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота', 'неділя'][best[1]]}, ${best[2]}:00.` : ''}</p>
    <div class="heat" style="--n:${n}"><span></span>${Array.from({ length: n }, (_, i) => `<span style="text-align:center">${i % 2 ? '' : i + h0}</span>`).join('')}${all.map((x, i) => `<span>${WD[i]}</span>${x.map((v, j) => `<b tabindex="0" data-tip="${esc(JSON.stringify([`${WD[i]}, ${j + h0}:00–${j + h0 + 1}:00`, [String(v).replace('.', ','), 'людей за годину']]))}" ${v ? `class="v" style="--v:${(0.14 + 0.86 * (v / top)).toFixed(2)}"` : ''}></b>`).join('')}`).join('')}</div>`;
}
function reportsView() {
  const r = R.data, p = PERIODS();
  const top = `${firstBar()}<div class="page"><div><h1>Цифри клубу</h1>${why('Скільки клуб заробив, скільки людей ходить і чи продовжують абонементи.')}</div><button class="btn sm" data-a="csv">${ic('file')}Таблиця для Excel</button></div>
    <div class="row-btns" data-h="period" style="margin-bottom:18px">${seg('period', Object.entries(p).map(([k, v]) => [k, v[0]]), R.key)}<span class="dates"><input class="cell" type="date" id="rFrom" value="${R.from}" max="${S.today}" aria-label="Від"><span class="mute">–</span><input class="cell" type="date" id="rTo" value="${R.to}" max="${S.today}" aria-label="До"></span></div>`;
  if (!r) return top;
  const a = r.now, b = r.prev, list = buckets(r.days), C = [{ k: 'plan', l: 'Абонементи', c: 'var(--copper)' }, { k: 'bar', l: 'Бар', c: 'var(--blue)' }], pr = (x) => (x.n ? Math.round((x.ok / x.n) * 100) : 0);
  const tile = (l, v, sub, d) => `<section class="panel tile"><h2>${l}</h2><span class="num">${v}</span>${sub ? `<p>${sub}</p>` : ''}${d}</section>`;
  const profit = r.goods.filter((g) => g.known).reduce((s, g) => s + g.sum - g.cost, 0);
  return `${top}<div class="tiles" data-h="tiles">
      ${tile('Дохід', uah(a.total).replace('₴', '<span style="font:700 26px var(--cond)">₴</span>'), `Готівка ${uah(a.cash)}, термінал ${uah(a.card)}, онлайн ${uah(a.online)}`, delta(a.total, b.total))}
      ${tile('Чинні абонементи', nf(a.active), `${nf(a.fresh)} ${plural(a.fresh, 'новий клієнт', 'нові клієнти', 'нових клієнтів')} за період`, delta(a.active, b.active))}
      ${tile('Продовжують абонемент', a.renew.n ? `${pr(a.renew)}%` : '0%', a.renew.n ? `${a.renew.ok} з ${a.renew.n}, у кого закінчився абонемент` : 'Ні в кого не закінчився', b.renew.n && a.renew.n ? `<small>Раніше було ${pr(b.renew)}%</small>` : '')}
      ${tile('Відвідування', nf(a.visits), `${nf(Math.round(a.visits / Math.max(1, r.days.length)))} на день у середньому`, delta(a.visits, b.visits))}</div>
    <section class="panel" data-h="chart"><h2>Дохід за ${r.days.length > 45 ? 'тижнями' : 'днями'}</h2>${why(`Кожен стовпчик показує один ${r.days.length > 45 ? 'тиждень' : 'день'}. Наведи мишку, щоб побачити суму.`)}<div class="legend">${C.map((x) => `<span><i style="background:${x.c}"></i>${x.l}</span>`).join('')}<button class="link" data-a="rTable">${R.table ? 'Показати графік' : 'Показати таблицею'}</button></div>
      ${R.table ? `<div class="scroll" style="max-height:420px"><table class="tbl"><thead><tr><th>${r.days.length > 45 ? 'Тиждень' : 'День'}</th><th class="r">Абонементи</th><th class="r">Бар</th><th class="r">Разом</th><th class="r">Прийшло людей</th></tr></thead><tbody>${list.slice().reverse().map((d) => `<tr><td>${esc(d.label)}</td><td class="r">${uah(d.plan)}</td><td class="r">${uah(d.bar)}</td><td class="r"><b>${uah(d.plan + d.bar)}</b></td><td class="r">${d.visits}</td></tr>`).join('')}</tbody></table></div>` : columns(list, C, uah)}</section>
    <div class="half"><section class="panel" data-h="heat"><h2>Коли в залі людно</h2>${why('Що яскравіша клітинка, то більше людей о цій годині.')}${heatView(r)}</section><section class="panel" data-h="plans"><h2>Які абонементи купують</h2>${why('За сумою продажів.')}${bars(r.plans, (x) => [[String(x.n), 'продано']])}</section>
      <section class="panel" data-h="goods2"><h2>Бар</h2>${why('Що продається найкраще.')}${profit ? `<p class="mute" style="margin-bottom:12px">Заробіток після закупки: <b class="lit">${uah(profit)}</b></p>` : ''}${bars(r.goods, (x) => [[String(x.n), 'продано'], ...(x.known ? [[uah(x.sum - x.cost), 'заробіток']] : [])])}</section>
      <section class="panel" data-h="staff"><h2>Хто продавав</h2>${why('«Онлайн» означає, що клієнт заплатив сам у боті.')}${bars(r.staff, (x) => [[String(x.n), plural(x.n, 'продаж', 'продажі', 'продажів')]])}<p class="mute" style="margin-top:16px">Знижок дали на ${uah(a.discount)}. Повернули клієнтам ${uah(r.refunds.sum)}${r.refunds.n ? ` (${r.refunds.n})` : ''}.</p></section></div>`;
}
async function loadReport(k) {
  if (k) { const p = PERIODS()[k]; R.key = k; [, R.from, R.to] = p; }
  const main = $('#main'); if (R.data) main.style.opacity = 0.55;
  try { R.data = await api('report', { from: R.from, to: R.to }); } finally { main.style.opacity = ''; }
  if (V.tab === 'reports') draw();
}
function csv(rows) {
  const cell = (s) => { const t = String(s ?? ''); return `"${(/^[=+@-]/.test(t) && !/^-?\d+$/.test(t) && !/^\+\d+$/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`; };
  const head = ['Дата', '№', 'Що', 'Назва', 'Клієнт', 'Телефон', 'Оплата', 'Знижка', 'Сума', 'Хто провів'], body = rows.map((r) => [r.at, r.id, r.kind, r.title, r.client, r.phone, r.how, r.discount, r.total, r.who]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + [head, ...body].map((x) => x.map(cell).join(';')).join('\r\n')], { type: 'text/csv' })); a.download = `level-nine-${R.from}-${R.to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- розсилка ----------
const MAIL = { tag: 'ending', reach: null, text: '', button: '', url: '' };
const TEXTS = [['Закінчується абонемент', 'ending', 'Привіт! Твій абонемент скоро закінчується. Продовж його на рецепції, щоб не робити паузу в тренуваннях 💪'], ['Давно не бачились', 'lost', 'Давно не бачили тебе в залі. Абонемент ще діє, приходь, чекаємо!'], ['Повертайся', 'ended', 'Скучили за тобою в LEVEL NINE. Заходь, підберемо абонемент під твій графік.'], ['Зміна графіка', 'all', 'Увага, зміна графіка!\n\n31 грудня працюємо до 16:00, 1 січня вихідний. З 2 січня все як завжди.']];
function mailView() {
  const n = MAIL.reach ? MAIL.reach[MAIL.tag] : 0;
  return `${firstBar()}<div class="page"><div><h1>Розсилка в Telegram</h1>${why('Одне повідомлення одразу багатьом клієнтам. Обери кому, напиши текст, перевір праворуч і надішли.')}</div></div><div class="shop"><section class="panel" style="display:grid;gap:18px"><div data-h="whom"><p class="mute" style="margin-bottom:8px">Кому</p>${seg('mTag', TAGS.filter(([k]) => k !== 'new').map(([k, l]) => [k, l, MAIL.reach ? MAIL.reach[k] : 0]), MAIL.tag)}<small style="display:block;margin-top:9px">Число показує, скільки людей із цієї групи є в боті й не вимкнули повідомлення.</small></div>
      <div data-h="ready"><p class="mute" style="margin-bottom:8px">Почати з готового тексту</p><div class="seg">${TEXTS.map((t, i) => `<button data-a="mText" data-v="${i}">${t[0]}</button>`).join('')}</div></div>
      <label class="field" data-h="body"><span>Повідомлення</span><textarea id="mBody" maxlength="1000" style="min-height:170px" data-i="mail">${esc(MAIL.text)}</textarea></label>
      <div class="grid2">${field('mBtn', 'Кнопка (можна без неї)', MAIL.button, 'maxlength="40" data-i="mail"')}${field('mUrl', 'Куди веде', MAIL.url, 'placeholder="https://" data-i="mail"')}</div></section>
    <aside class="panel cart" data-h="show"><h2>Так побачать клієнти</h2><div id="mShow"></div><button class="btn go xl" style="width:100%;margin-top:20px" data-a="mSend" ${n ? '' : 'disabled'}>${n ? `Надіслати ${n} ${plural(n, 'людині', 'людям', 'людям')}` : 'Немає кому надсилати'}</button></aside></div>`;
}
function mailShow() { const x = $('#mShow'); if (!x) return; x.innerHTML = `<div class="bubble">${esc(MAIL.text) || '<span class="mute">Напиши текст ліворуч</span>'}</div>${MAIL.button ? `<div class="tgb">${esc(MAIL.button)}</div>` : ''}`; }

// ---------- налаштування ----------
const SET = { tab: 'plans', data: null, log: null };
function setupView() {
  const d = SET.data; if (!d) return '<div class="page"><h1>Налаштування</h1></div><p class="mute">Завантажую…</p>';
  const s = d.settings, T = {
    plans: () => `<div class="page"><p class="mute">Ціни міняються одразу і тут, і в боті. Уже продані абонементи лишаються як були.</p><button class="btn go" data-a="planAsk">${ic('plus')}Новий абонемент</button></div><section class="panel"><div class="scroll"><table class="tbl"><thead><tr><th>Назва</th><th>Група</th><th>Умови</th><th>Заморозка</th><th class="r">Ціна</th></tr></thead><tbody>${d.plans.map((p) => `<tr class="${p.active ? '' : 'dim'}" data-a="planAsk" data-id="${p.id}" tabindex="0"><td><b>${esc(p.name)}</b>${p.active ? '' : ' <small>не продається</small>'}</td><td>${esc(p.grp)}</td><td>${p.visits ? nVisits(p.visits) : 'Без обмежень'}, ${nDays(p.days)}${p.people > 1 ? `, на ${p.people} людей` : ''}</td><td>${p.freeze_count ? `${p.freeze_count} × ${nDays(p.freeze_days)}` : 'Немає'}</td><td class="r">${big(p.price)}</td></tr>`).join('')}</tbody></table></div></section>`,
    team: () => `<div class="page"><p class="mute">Кожен входить зі своїм PIN, тому завжди видно, хто що продав.</p><button class="btn go" data-a="manAsk">${ic('plus')}Новий працівник</button></div><section class="panel"><div class="rows" style="margin-top:-18px">${d.team.map((m) => `<button class="line ${m.active ? '' : 'gone'}" data-a="manAsk" data-id="${m.id}"><span class="ava">${esc(m.name[0])}</span><span class="g"><b>${esc(m.name)}</b><small>${m.role === 'owner' ? 'Власник, бачить усе' : 'Адміністратор: продажі, приходи, каса'}${m.active ? '' : ', доступ вимкнено'}</small></span><span class="link">Змінити</span></button>`).join('')}</div></section>`,
    club: () => `<form class="panel" style="display:grid;gap:18px;max-width:820px"><div class="grid2">${field('sWeekday', 'Години в будні', s.weekday, 'placeholder="07:00-22:00"')}${field('sWeekend', 'Години у вихідні', s.weekend, 'placeholder="07:00-22:00"')}</div><div class="grid2">${field('sPhone', 'Телефон клубу', s.phone)}${field('sAddress', 'Адреса', s.address)}</div>
        <div class="grid2">${numf('sLockers', 'Скільки шафок', s.lockers || 0, '', '0, якщо ключі не видаєте')}${numf('sTables', 'Скільки столиків у барі', s.tables || 0, '', '0, якщо замовлення забирають самі')}</div><label class="field"><span>Сканер штрих-кодів на рецепції</span><select id="sScanner"><option value="">Немає, шукаємо за 4 цифрами номера</option><option value="1" ${s.scanner ? 'selected' : ''}>Є, показувати клієнтам штрих-код у боті</option></select></label><label class="field"><span>Правила клубу (їх бачить клієнт у боті)</span><textarea id="sRules" maxlength="20000" style="min-height:200px">${esc(s.rules)}</textarea></label><div><button class="btn go" data-a="clubSave">Зберегти</button></div></form>
      ${S.backend === 'instasport' ? `<section class="panel" style="margin-top:18px;max-width:820px"><h2>Перехід з Instasport</h2><p class="mute" style="margin:6px 0 14px">У списку ${S.list.n} людей${S.list.at ? `, оновлено ${when(S.list.at)}` : ''}. Завантаж свіжий XLS зі сторінки «Клієнти». Далі обереш: лише оновити список чи перейти на свою систему.</p><label class="btn">${ic('file')}Обрати файл<input type="file" id="xls" accept=".xls,.xlsx" hidden></label></section>` : ''}
      <section class="panel" style="margin-top:18px;max-width:820px"><h2>Товари бару з файлу</h2><p class="mute" style="margin:6px 0 14px">XLS зі списком товарів з Instasport. Додаються лише нові назви, твої ціни й залишки не зміняться.</p><label class="btn">${ic('file')}Обрати файл<input type="file" id="xlsGoods" accept=".xls,.xlsx" hidden></label></section>`,
    log: () => `<p class="mute" style="margin-bottom:18px">Кожен продаж, прихід і зміна: коли, хто і що зробив. Стерти запис не можна.</p><section class="panel"><div class="scroll"><table class="tbl"><thead><tr><th>Коли</th><th>Хто</th><th>Що зробив</th><th class="r">Сума</th></tr></thead><tbody>${(SET.log || []).map((j) => `<tr><td>${when(j.at)}</td><td>${esc(j.who)}</td><td>${esc(j.text)}${j.client_id ? ` <button class="link" style="min-height:0" data-a="open" data-id="${j.client_id}">Відкрити клієнта</button>` : ''}</td><td class="r">${j.amount == null ? '' : `${nf(j.amount)} ₴`}</td></tr>`).join('')}</tbody></table></div>${SET.log && SET.log.length % 60 === 0 && SET.log.length ? '<button class="btn" style="margin-top:16px" data-a="logMore">Показати старіші</button>' : ''}${SET.log && !SET.log.length ? '<p class="empty">Тут з’явиться кожна дія рецепції.</p>' : ''}</section>`,
  };
  return `${firstBar()}<div class="page"><div><h1>Налаштування</h1>${why('Ціни, працівники й дані клубу. Зміни одразу видно і тут, і в Telegram-боті.')}</div></div><div data-h="settabs" style="margin-bottom:20px">${seg('setTab', [['plans', 'Абонементи'], ['team', 'Команда'], ['club', 'Клуб'], ['log', 'Журнал дій']], SET.tab)}</div><div data-h="setbody">${T[SET.tab]()}</div>`;
}
async function loadSetup() { SET.data = await api('setup'); V.goods = SET.data.products; if (SET.tab === 'log') SET.log = await api('journal'); draw(); }
function planModal(p) {
  const n = p || { grp: 'START', name: '', sub: '', price: '', days: 30, visits: '', freeze_count: 0, freeze_days: '', people: 1, active: 1 };
  M = { k: 'plan', id: p && p.id };
  modal(p ? 'Абонемент' : 'Новий абонемент', `<div class="grid2">${field('pName', 'Назва', n.name, 'maxlength="60"')}${field('pGrp', 'Група', n.grp, 'maxlength="30" list="grps"')}</div><datalist id="grps">${[...new Set(S.plans.map((x) => x.grp))].map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="grid2">${numf('pPrice', 'Ціна, ₴', n.price)}${numf('pDays', 'Діє днів', n.days)}${numf('pVisits', 'Занять', n.visits, 'placeholder="Без обмежень"')}</div><div class="grid2">${numf('pFc', 'Скільки заморозок', n.freeze_count)}${numf('pFd', 'Днів в одній заморозці', n.freeze_days)}${numf('pPeople', 'На скільки людей', n.people)}</div>${field('pSub', 'Опис для клієнта', n.sub, 'maxlength="120"')}
    <label class="check"><input type="checkbox" id="pActive" ${n.active ? 'checked' : ''}>Продається</label>${foot('Зберегти', 'planSave')}`);
}
function manModal(m) {
  const n = m || { name: '', role: 'desk', active: 1 };
  M = { k: 'man', id: m && m.id };
  modal(m ? 'Працівник' : 'Новий працівник', `${field('tName', 'Ім’я', n.name, 'maxlength="40"')}<label class="field"><span>Роль</span><select id="tRole"><option value="desk" ${n.role === 'desk' ? 'selected' : ''}>Адміністратор</option><option value="owner" ${n.role === 'owner' ? 'selected' : ''}>Власник</option></select></label>
    ${numf('tPin', m ? 'Новий PIN (порожньо, якщо не міняєш)' : 'PIN', '', 'type="password" maxlength="8" autocomplete="new-password"', 'Адміністратору від 4 цифр, власнику від 6')}${m ? `<label class="check"><input type="checkbox" id="tActive" ${n.active ? 'checked' : ''}>Може входити</label>` : ''}${foot('Зберегти', 'manSave')}`);
}
function goodModal(p) {
  const n = p || { cat: '', name: '', price: '', cost: '', stock: 0, low: 3, barcode: '', active: 1 };
  M = { k: 'good', id: p && p.id };
  modal(p ? 'Товар' : 'Новий товар', `${field('gName', 'Назва', n.name, 'maxlength="80"')}<div class="grid2">${field('gCat', 'Розділ', n.cat, 'maxlength="30" list="cats"')}${field('gCode', 'Штрих-код', n.barcode || '', `placeholder="${S.club.scanner ? 'Проскануй сюди' : 'Можна не заповнювати'}"`)}</div><datalist id="cats">${[...new Set(S.products.map((x) => x.cat))].map((g) => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="grid2">${numf('gPrice', 'Ціна, ₴', n.price)}${numf('gCost', 'Закупка, ₴', n.cost ?? '')}${p ? '' : numf('gStock', 'Є зараз', n.stock)}${numf('gLow', 'Попередити, коли лишиться', n.low)}</div><label class="check"><input type="checkbox" id="gActive" ${n.active ? 'checked' : ''}>Продається</label>${foot('Зберегти', 'goodSave')}`);
}
