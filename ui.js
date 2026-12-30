'use strict';
// ---------- дрібниці ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n) => Number(n || 0).toLocaleString('uk-UA').replace(/\s/g, '\u00a0').replace('-', '−');
const uah = (n) => `${nf(n)}\u00a0₴`;
/** Сума великими цифрами: значок гривні звичайним шрифтом. */
const big = (n) => `<span class="uah"><span class="num">${nf(n)}</span>\u00a0₴</span>`;
const plural = (n, a, b, c) => { const x = Math.abs(n) % 100, y = x % 10; return x > 10 && x < 20 ? c : y === 1 ? a : y > 1 && y < 5 ? b : c; };
const nDays = (n) => `${n} ${plural(n, 'день', 'дні', 'днів')}`;
const nVisits = (n) => `${n} ${plural(n, 'заняття', 'заняття', 'занять')}`;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const diff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
const wd = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const MON = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const dm = (d) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const dmy = (d) => `${dm(d)}${d.slice(0, 4) === S.today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}`;
const short = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const kyiv = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kiev', dateStyle: 'short', timeStyle: 'short' });
let lag = 0; // показ уночі живе вчорашнім вечором
const nowD = () => new Date(Date.now() + lag);
const stamp = (iso) => kyiv.format(new Date(iso)).replace(' ', 'T');
const when = (iso) => { const s = stamp(iso), d = s.slice(0, 10); return `${d === S.today ? 'сьогодні' : d === addDays(S.today, -1) ? 'вчора' : dmy(d)} о ${s.slice(11, 16)}`; };
/** 050 123 45 67, останні чотири цифри видно найкраще: за ними шукають. */
const telText = (p) => { const m = String(p || '').match(/^\+38(\d{3})(\d{3})(\d{2})(\d{2})$/); return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : String(p || 'без номера'); };
const tel = (p) => {
  if (!p) return '<span class="mute">Без номера</span>';
   const s = telText(p), i = s.length - 5; return `<span class="tel">${esc(s.slice(0, i))}<b>${esc(s.slice(i))}</b></span>`; };
const HOW = { cash: 'Готівка', card: 'Термінал', online: 'Онлайн', free: 'Без оплати' };

const P = {
  in: '<path d="M10 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-8"/><path d="M4 12h10m-4-4 4 4-4 4"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.8 20c.4-3.8 2.8-6 6.2-6s5.8 2.2 6.2 6M16 4.8a3.5 3.5 0 0 1 0 6.4M17.5 14.4c2.1.7 3.4 2.6 3.7 5.6"/>',
  cup: '<path d="M6 8h12l-1.2 12H7.2zM5 8l1-4h12l1 4M10 12v4"/>', cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v5M17.5 9.5v5"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V5M17 16V9"/>', send: '<path d="M21 4 3 11l6 2.5L11.5 20 21 4zM9 13.5 21 4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', check: '<path d="m5 12.5 4.5 4.5L19 7"/>', snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', pen: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>', gift: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M12 9v11M4 13h16M12 9S9 4 7.5 6 12 9 12 9s3-5 4.5-3S12 9 12 9"/>',
  alert: '<path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.2v.1"/>', box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>', file: '<path d="M12 4v11m-4-4 4 4 4-4M5 19h14"/>', undo: '<path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-4"/>',
};
/** Коротке пояснення під заголовком. Вимикається в «Вигляді». */
const why = (t) => `<p class="why">${t}</p>`;
const ic = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[k]}</svg>`;

// ---------- зв'язок ----------
class Gone extends Error {}
async function api(name, body = {}) {
  if (window.L9) return window.L9(name, body); // демо без сервера: tools/web-demo.js
  const raw = body instanceof Blob;
  const r = await fetch('/api/desk/' + name, { method: 'POST', headers: { 'X-Desk': '1', 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }, body: raw ? body : JSON.stringify(body) })
    .catch(() => { throw new Error('Немає зв’язку з програмою. Перевір, чи вона запущена'); });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { if (S) location.reload(); throw new Gone('Увійди ще раз'); }
  if (!r.ok) throw new Error(j.error || 'Щось пішло не так. Спробуй ще раз');
  return j.ok;
}

// ---------- повідомлення ----------
function toast(text, { bad = false, undo = null, label = 'Скасувати' } = {}) {
  const t = document.createElement('div'), s = document.createElement('span');
  t.className = 'toast' + (bad ? ' bad' : ''); s.textContent = text; t.append(s);
  const go = () => t.remove();
  if (undo) { const b = document.createElement('button'); b.className = 'link'; b.textContent = label; b.onclick = () => { go(); act(undo); }; t.append(b); }
  $('#toasts').append(t); while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(go, undo ? 9000 : bad ? 6500 : 3800);
}
/** Кожна дія йде сюди: друге натискання не спрацює, доки не закінчилась перша, а помилка завжди видима. */
let busy = false;
async function act(fn, el) {
  if (busy) return; busy = true;
  if (el && el.tagName === 'BUTTON') el.disabled = true;
  try { await fn(); } catch (e) { if (!(e instanceof Gone)) { toast(e.message, { bad: true }); console.error(e); } } finally { busy = false; if (el && el.isConnected) el.disabled = false; if (PH.on) { pointSite(); phonePull(); } }
}

// ---------- вікна ----------
const box = () => $('#modal');
function modal(title, body, { wide = false } = {}) {
  const d = box();
  d.className = wide ? 'wide' : '';
  d.innerHTML = `<div class="mh"><h2>${esc(title)}</h2><button class="x" data-a="close" aria-label="Закрити">${ic('x')}</button></div><form class="mb" novalidate>${body}</form>`;
  d.setAttribute('aria-label', title);
  if (!d.open) d.showModal();
  const f = $('[autofocus]', d) || $('input:not([type=hidden]),select,textarea', d); if (f) { f.focus(); if (f.select) f.select(); }
}
const close = () => { if (box().open) box().close(); M = null; };
/** Гроші з поля: «4 980,00» теж число. Що числом не є, лишаємо як є, про це скаже сервер. */
const sumVal = (id) => { const v = val(id), n = Number(v.replace(/[\s₴]/g, '').replace(',', '.')); return v === '' || Number.isNaN(n) ? v : n; };
const val = (id) => { const e = document.getElementById(id); return e ? (e.type === 'checkbox' ? e.checked : e.value.trim()) : ''; };
const field = (id, label, value = '', attr = '', hint = '') => `<label class="field"><span>${label}</span><input id="${id}" value="${esc(value)}" autocomplete="off" ${attr}>${hint ? `<small>${hint}</small>` : ''}</label>`;
const numf = (id, label, value = '', attr = '', hint = '') => field(id, label, value ?? '', `inputmode="numeric" ${attr}`, hint);
const seg = (a, list, now) => `<div class="seg">${list.map(([k, l, n]) => `<button type="button" data-a="${a}" data-v="${k}" aria-pressed="${k === now}">${l}${n == null ? '' : ` <span class="num">${n}</span>`}</button>`).join('')}</div>`;
const foot = (label, a, extra = '') => `<div class="mf">${extra}<button type="button" class="btn" data-a="close">Назад</button><button class="btn go" data-a="${a}">${label}</button></div>`;

/** Оплата: однакова для абонемента й бару. Готівку можна порахувати разом із рештою. */
function payBox(total, a, off = '') {
  if (!total) return `<button type="button" class="btn go xl" style="width:100%" data-a="${a}" data-v="free" ${off}>Оформити без оплати</button>`;
  const notes = [...new Set((total < 200 ? [50, 100, 200, 500] : total % 100 ? [100, 500, 1000] : [500, 1000]).map((s) => (Math.floor(total / s) + 1) * s))].sort((a, b) => a - b).slice(0, 3);
  return `<div class="given" data-total="${total}"><input class="cash" inputmode="numeric" placeholder="Дали, ₴" aria-label="Скільки готівки дали">${notes.map((x) => `<button type="button" data-a="given" data-v="${x}">${nf(x)}</button>`).join('')}<output></output></div>
    <div class="pay"><button type="button" class="btn go" data-a="${a}" data-v="cash" ${off}><span>Готівка<small>гроші в касу</small></span></button><button type="button" class="btn go" data-a="${a}" data-v="card" ${off}><span>Термінал<small>картка або телефон</small></span></button></div>`;
}
/** Решта рахується в тому самому блоці, де пишуть суму: у вікні продажу є ще поле знижки, а під вікном може бути кошик бару. */
function change(el) {
  const g = el && el.closest('.given'); if (!g) return;
  const d = Number($('input', g).value.replace(/\D/g, '')) - Number(g.dataset.total), o = $('output', g);
  o.textContent = $('input', g).value ? (d < 0 ? `Бракує ${uah(-d)}` : `Решта ${uah(d)}`) : ''; o.className = d < 0 ? 'bad' : '';
}
