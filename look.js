'use strict';
/* Вигляд запам'ятовує сам комп'ютер. Файл стоїть у <head>, щоб сторінка не блимала не тим кольором. */
const LOOK = (() => {
  const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } }, put = (k, v) => { try { localStorage.setItem(k, v); } catch { /* просто не запам'ятається */ } };
  const day = window.matchMedia('(prefers-color-scheme: light)'), root = document.documentElement;
  const o = {
    mode: get('l9-look', 'dark'), hints: get('l9-hints', 'on') === 'on', seen: new Set(get('l9-seen', '').split(',').filter(Boolean)),
    apply() {
      const light = o.mode === 'light' || (o.mode === 'auto' && day.matches);
      root.dataset.look = light ? 'light' : 'dark'; root.dataset.hints = o.hints ? 'on' : 'off';
      const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = light ? '#e9e7e4' : '#171412';
    },
    set(mode) { o.mode = mode; put('l9-look', mode); o.apply(); },
    /** Скільки ширини лишається сайту: телефон показу забирає свою частину. */
    fit() { const w = innerWidth - (root.dataset.phone === 'dock' ? 392 : 0); root.classList.toggle('mid', w <= 1180); root.classList.toggle('small', w <= 820); },
    hint(on) { o.hints = on; put('l9-hints', on ? 'on' : 'off'); o.apply(); },
    saw(k) { o.seen.add(k); put('l9-seen', [...o.seen].join()); },
  };
  if (day.addEventListener) day.addEventListener('change', o.apply);
  o.apply(); o.fit(); window.addEventListener('resize', o.fit); return o;
})();
