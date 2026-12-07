/* MenuLingo app — vanilla JS, no server */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STORE_KEY = 'menulingo.state.v1';
  const BASE_URL = location.origin + location.pathname.replace(/index\.html$/, '');

  /* ── state ─────────────────────────────────────────── */
  let state = null;
  let previewLang = 'en';
  let customerLang = 'en';
  let selectedItemId = null;
  let posterTimer = 0;
  let saveTimer = 0;
  let isCustomer = false;
  let customerState = null;
  let dirty = false;

  const uid = () => Math.random().toString(36).slice(2, 8);

  function normalizeItem(raw) {
    return {
      id: raw.id || uid(),
      ko: raw.ko || '',
      price: Number(raw.price) || 0,
      min: Number(raw.min) || 0,
      cat: raw.cat || (CATS[state ? state.industry : 'hair'][0].id),
      opt: raw.opt || '',
      tr: raw.tr && (raw.tr.en || raw.tr.jp || raw.tr.cn) ? { en: raw.tr.en || '', jp: raw.tr.jp || '', cn: raw.tr.cn || '' } : null,
    };
  }

  function blankState(presetKey) {
    const p = JSON.parse(JSON.stringify(PRESETS[presetKey || 'hair']));
    return {
      industry: p.industry,
      accent: p.accent,
      nameKo: p.nameKo,
      nameEn: p.nameEn,
      area: p.area,
      address: p.address,
      instagram: p.instagram,
      phone: p.phone,
      whatsapp: p.whatsapp,
      kakaoUrl: p.kakaoUrl || '',
      hours: p.hours,
      intro: p.intro,
      notices: p.notices.slice(),
      extraNotice: p.extraNotice || '',
      currency: true,
      items: p.items.map((it) => normalizeItem(it)),
    };
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.items)) return null;
      s.items = s.items.map(normalizeItem);
      s.intro = s.intro || { en: '', jp: '', cn: '' };
      return s;
    } catch (e) { return null; }
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
    }, 250);
  }

  /* ── translations ──────────────────────────────────── */
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s()[\].·,\-+/]/g, '');

  function autoTranslate(ko) {
    const n = norm(ko);
    if (!n) return null;
    let exact = null, partial = null;
    for (const d of DICT) {
      const dn = norm(d.ko);
      if (dn === n) { exact = d; break; }
      if (n.includes(dn) && dn.length >= 2 && (!partial || dn.length > norm(partial.ko).length)) partial = d;
    }
    const hit = exact || partial;
    return hit ? { en: hit.en, jp: hit.jp, cn: hit.cn } : null;
  }

  function trOf(item, lang) {
    if (item.tr && item.tr[lang]) return item.tr[lang];
    const auto = autoTranslate(item.ko);
    if (auto) return auto[lang];
    return item.ko;
  }

  function phraseTranslate(text, lang) {
    if (!text) return '';
    let out = text;
    const sorted = PHRASES.slice().sort((a, b) => b.ko.length - a.ko.length);
    for (const p of sorted) out = out.split(p.ko).join(p[lang]);
    out = out.replace(/(\d)\s?(KRW|ウォン|韩元)/g, '$1 $2');
    out = out.replace(/\s{2,}/g, ' ').trim();
    return out;
  }

  /* ── currency ──────────────────────────────────────── */
  const fmKRW = (n) => '₩' + Math.round(n).toLocaleString('ko-KR');
  function conversions(price) {
    if (!price) return '';
    const usd = price / RATES.usd;
    const usdTxt = usd >= 10 ? String(Math.round(usd)) : usd.toFixed(1);
    const jpy = Math.round(price / RATES.jpy / 10) * 10;
    const cny = Math.round(price / RATES.cny);
    return '≈ $' + usdTxt + ' · JP¥' + jpy.toLocaleString('en-US') + ' · CN¥' + cny.toLocaleString('en-US');
  }

  /* ── url payload ───────────────────────────────────── */
  function b64urlEncode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(str) {
    let s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function pack(s) {
    const compact = {
      v: 1, i: s.industry, n: s.nameKo, ne: s.nameEn, a: s.area, ad: s.address,
      ig: s.instagram, ph: s.phone, wa: s.whatsapp, kk: s.kakaoUrl, h: s.hours,
      ac: s.accent, cur: s.currency ? 1 : 0, no: s.notices, ex: s.extraNotice,
      in: [s.intro.en || '', s.intro.jp || '', s.intro.cn || ''],
      it: s.items.map((x) => {
        const arr = [x.ko, x.price, x.min, x.cat, x.opt || ''];
        if (x.tr) arr.push([x.tr.en || '', x.tr.jp || '', x.tr.cn || '']);
        return arr;
      }),
    };
    return b64urlEncode(JSON.stringify(compact));
  }

  function unpack(payload) {
    const c = JSON.parse(b64urlDecode(payload));
    if (!c || !Array.isArray(c.it)) throw new Error('bad payload');
    return {
      industry: c.i || 'hair',
      accent: c.ac || '#7d3a52',
      nameKo: c.n || '',
      nameEn: c.ne || c.n || '',
      area: c.a || '',
      address: c.ad || '',
      instagram: c.ig || '',
      phone: c.ph || '',
      whatsapp: c.wa || '',
      kakaoUrl: c.kk || '',
      hours: c.h || '',
      intro: { en: (c.in && c.in[0]) || '', jp: (c.in && c.in[1]) || '', cn: (c.in && c.in[2]) || '' },
      notices: Array.isArray(c.no) ? c.no : [],
      extraNotice: c.ex || '',
      currency: !!c.cur,
      items: c.it.map((a) => normalizeItem({
        ko: a[0], price: a[1], min: a[2], cat: a[3], opt: a[4],
        tr: Array.isArray(a[5]) ? { en: a[5][0], jp: a[5][1], cn: a[5][2] } : null,
      })),
    };
  }

  function shareURL(s) {
    return BASE_URL + '#d=' + pack(s);
  }

  /* ── menu renderer ─────────────────────────────────── */
  function catLabel(catId, lang, industry) {
    const list = CATS[industry] || CATS.hair;
    const c = list.find((x) => x.id === catId) || list[0];
    return c[lang] || c.en;
  }

  function industryLabel(s, lang) {
    const l = INDUSTRY_LABEL[s.industry] || INDUSTRY_LABEL.hair;
    return l[lang] || l.en;
  }

  function noticeLine(id, lang) {
    const n = NOTICES.find((x) => x.id === id);
    return n ? n[lang] || n.en : '';
  }

  function langTabsHTML(active, ctx) {
    return LANGS.map((l) => `<button type="button" class="ml-lang${l === active ? ' is-on' : ''}" data-action="lang" data-lang="${l}" data-ctx="${ctx}" aria-pressed="${l === active}">${LANG_LABEL[l]}</button>`).join('');
  }

  function menuHTML(s, lang, ctx) {
    const t = UI[lang];
    const ac = s.accent || '#7d3a52';
    const cats = CATS[s.industry] || CATS.hair;
    const items = s.items.filter((it) => it.ko || it.price);
    const groups = cats.map((c) => ({ c, list: items.filter((it) => it.cat === c.id) }));
    const known = new Set(cats.map((c) => c.id));
    const orphans = items.filter((it) => !known.has(it.cat));
    if (orphans.length) groups[0].list = groups[0].list.concat(orphans);
    const filled = groups.filter((g) => g.list.length);
    const hasIG = !!cleanHandle(s.instagram);
    const hasWA = !!cleanPhone(s.whatsapp);
    const hasKakao = !!String(s.kakaoUrl || '').trim();

    const noticeHTML = s.notices.length
      ? `<section><div class="ml-block-title">${esc(t.notes)}</div><div class="ml-notices">` +
        s.notices.map((id) => { const line = noticeLine(id, lang); return line ? `<div class="ml-notice"><i>◆</i><span>${esc(line)}</span></div>` : ''; }).join('') +
        (s.extraNotice ? `<div class="ml-notice"><i>◆</i><span>${esc(s.extraNotice)}</span></div>` : '') +
        `</div></section>`
      : (s.extraNotice ? `<section><div class="ml-block-title">${esc(t.notes)}</div><div class="ml-notices"><div class="ml-notice"><i>◆</i><span>${esc(s.extraNotice)}</span></div></div></section>` : '');

    const menuHTMLbody = filled.map((g) => `
      <section class="ml-cat">
        <div class="ml-block-title">${esc(g.c[lang] || g.c.en)}</div>
        ${g.list.map((it) => {
          const name = esc(trOf(it, lang));
          const opt = it.opt ? esc(phraseTranslate(it.opt, lang)) : '';
          const min = it.min ? `<span>${it.min} ${esc(t.min)}</span>` : '';
          const conv = s.currency && it.price ? conversions(it.price) : '';
          return `<div class="ml-item${selectedItemId === it.id ? ' is-selected' : ''}" data-action="select" data-id="${it.id}">
            <div class="ml-item-main">
              <div class="ml-item-name">${name}</div>
              <div class="ml-item-sub">${min}</div>
              ${opt ? `<div class="ml-item-opt">${opt}</div>` : ''}
            </div>
            <div class="ml-item-price">
              <div class="ml-price">${it.price ? fmKRW(it.price) : '—'}</div>
              ${conv ? `<div class="ml-conv">${conv}</div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </section>`).join('');

    const bookBtn = hasIG
      ? `<button type="button" class="ml-btn ml-btn-primary" data-action="book" data-ctx="${ctx}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor"/></svg>
          ${esc(t.book)}
        </button>`
      : hasWA
        ? `<a class="ml-btn ml-btn-primary" href="https://wa.me/${cleanPhone(s.whatsapp)}?text=${encodeURIComponent(shortMsg(s))}" target="_blank" rel="noopener">${esc(t.whatsapp)} · ${esc(t.bookShort)}</a>`
        : `<a class="ml-btn ml-btn-primary" href="tel:${esc(cleanPhone(s.phone))}">${esc(t.call)} ${esc(s.phone)}</a>`;

    const secondary = [
      `<a class="ml-btn ml-btn-outline" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address || s.nameKo + ' ' + s.area)}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21s7-5.3 7-11a7 7 0 1 0-14 0c0 5.7 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>
        ${esc(t.directions)}</a>`,
      hasIG && hasWA ? `<a class="ml-btn ml-btn-outline" href="https://wa.me/${cleanPhone(s.whatsapp)}?text=${encodeURIComponent(shortMsg(s))}" target="_blank" rel="noopener">${esc(t.whatsapp)}</a>` : '',
      hasKakao ? `<a class="ml-btn ml-btn-outline" href="${esc(s.kakaoUrl)}" target="_blank" rel="noopener">${esc(t.kakao)}</a>` : '',
      (hasIG || hasWA) && s.phone ? `<a class="ml-btn ml-btn-outline" href="tel:${esc(cleanPhone(s.phone))}">${esc(t.call)}</a>` : '',
    ].filter(Boolean);

    return `<div class="ml" style="--ac:${esc(ac)}">
      <div class="ml-hero">
        <div class="ml-top">
          <span class="ml-brandline">Menu · ${esc(LANG_SHORT[lang])}</span>
          <div class="ml-langs" role="group">${langTabsHTML(lang, ctx)}</div>
        </div>
        <h1 class="ml-store">${esc(s.nameEn || s.nameKo)}</h1>
        <div class="ml-meta">
          <span>${esc(s.area)}</span><span>·</span><span>${esc(industryLabel(s, lang))}</span>
        </div>
        ${s.intro[lang] ? `<p class="ml-intro">${esc(s.intro[lang])}</p>` : ''}
      </div>
      <div class="ml-body">
        ${noticeHTML}
        ${menuHTMLbody || `<p class="ml-pricenote">No items yet.</p>`}
        ${s.hours ? `<div class="ml-hours"><b>${esc(t.hours)}</b><span>${esc(s.hours)}</span>${s.address ? `<span>${esc(s.address)}</span>` : ''}</div>` : ''}
        ${s.currency ? `<p class="ml-pricenote">${esc(t.prices)}</p>` : ''}
      </div>
      <div class="ml-actions">
        ${bookBtn}
        ${secondary.length ? `<div class="ml-btn-row">${secondary.slice(0, 2).join('')}</div>` : ''}
        ${secondary.length > 2 ? `<div class="ml-btn-row">${secondary.slice(2, 4).join('')}</div>` : ''}
      </div>
      <div class="ml-foot">${esc(t.builtWith)} · <a href="${esc(BASE_URL)}">${lang === 'jp' ? 'メニューを作る ↗' : lang === 'cn' ? '制作菜单 ↗' : 'Create yours ↗'}</a></div>
    </div>`;
  }

  function cleanHandle(v) {
    return String(v || '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '').trim();
  }
  function cleanPhone(v) { return String(v || '').replace(/[^\d+]/g, ''); }

  function firstItem(s) {
    const sel = s.items.find((i) => i.id === selectedItemId);
    return sel || s.items.find((i) => i.ko) || null;
  }

  function bookingText(s, lang) {
    const it = firstItem(s);
    const svc = it ? `${trOf(it, 'en')} (${fmKRW(it.price)})` : '—';
    return [
      `Hello! I'd like to book at ${s.nameEn || s.nameKo}.`,
      ``,
      `• Service: ${svc}`,
      `• Preferred date & time:`,
      `• Number of guests:`,
      `• My name:`,
      ``,
      `Could you confirm availability${s.notices.includes('deposit') ? ' and the deposit' : ''}? Thank you!`,
    ].join('\n');
  }

  function shortMsg(s) {
    return `Hello! I'd like to book at ${s.nameEn || s.nameKo}.`;
  }

  /* ── builder ───────────────────────────────────────── */
  const FIELD_MAP = [
    ['nameKo', 'nameKo'], ['nameEn', 'nameEn'], ['area', 'area'], ['instagram', 'instagram'],
    ['phone', 'phone'], ['whatsapp', 'whatsapp'], ['kakaoUrl', 'kakaoUrl'], ['address', 'address'],
    ['hours', 'hours'], ['extraNotice', 'extraNotice'],
  ];

  function syncFields() {
    for (const [id, key] of FIELD_MAP) {
      const el = document.getElementById(id);
      if (el) el.value = state[key] || '';
    }
    $('#introEn').value = state.intro.en || '';
    $('#introJp').value = state.intro.jp || '';
    $('#introCn').value = state.intro.cn || '';
    $('#industry').value = state.industry;
    $('#currencyToggle').checked = !!state.currency;
    $('#accentColor').value = state.accent;
    document.documentElement.style.setProperty('--accent', state.accent);
    $('#industryPill').textContent = (INDUSTRY_LABEL[state.industry] || INDUSTRY_LABEL.hair).ko;
  }

  function renderItems() {
    const box = $('#itemList');
    const cats = CATS[state.industry] || CATS.hair;
    box.innerHTML = state.items.map((it, idx) => {
      const auto = autoTranslate(it.ko);
      const hasCustom = !!it.tr;
      const warn = it.ko && !auto && !it.tr;
      return `<div class="item-row" data-id="${it.id}">
        <div class="item-main">
          <input class="i-name" data-k="ko" type="text" value="${esc(it.ko)}" placeholder="예) 레이어드펌" aria-label="name">
          <div class="i-price"><span>₩</span><input class="i-num" data-k="price" type="number" min="0" step="1000" value="${it.price || ''}" placeholder="0" aria-label="price"></div>
          <div class="i-min"><input class="i-num" data-k="min" type="number" min="0" step="5" value="${it.min || ''}" placeholder="0" aria-label="minutes"><span>분</span></div>
          <button class="i-del" type="button" data-del="${it.id}" aria-label="delete">×</button>
        </div>
        <div class="item-sub">
          <select class="i-cat" data-k="cat" aria-label="category">${cats.map((c) => `<option value="${c.id}"${c.id === it.cat ? ' selected' : ''}>${esc(c.ko)}</option>`).join('')}</select>
          <input class="i-opt" data-k="opt" type="text" value="${esc(it.opt)}" placeholder="${idx === 0 ? '옵션·추가금 (선택) 예) 긴머리 추가 10,000원' : '옵션·추가금 (선택)'}" aria-label="option">
          <button class="i-tr${hasCustom ? ' has-custom' : ''}" type="button" data-tr="${it.id}">${warn ? '번역 필요' : '번역'}</button>
        </div>
        <div class="item-tr" data-trpanel="${it.id}" hidden>
          <label>ENGLISH<input data-t="en" value="${esc(it.tr ? it.tr.en : (auto ? auto.en : ''))}" placeholder="${esc(auto ? auto.en : '')}"></label>
          <label>日本語<input data-t="jp" value="${esc(it.tr ? it.tr.jp : (auto ? auto.jp : ''))}" placeholder="${esc(auto ? auto.jp : '')}"></label>
          <label>中文<input data-t="cn" value="${esc(it.tr ? it.tr.cn : (auto ? auto.cn : ''))}" placeholder="${esc(auto ? auto.cn : '')}"></label>
        </div>
      </div>`;
    }).join('');
    $('#itemCount').textContent = state.items.length + '개';
  }

  function renderNotices() {
    $('#noticeList').innerHTML = NOTICES.map((n) => `
      <label class="notice-chip">
        <input type="checkbox" value="${n.id}" ${state.notices.includes(n.id) ? 'checked' : ''}>
        <span>${esc(n.ko)}</span>
      </label>`).join('');
  }

  function renderPreview(keepScroll) {
    const scr = $('#phoneScreen');
    if (!scr) return;
    const top = keepScroll ? scr.scrollTop : 0;
    scr.innerHTML = menuHTML(state, previewLang, 'preview');
    if (keepScroll) scr.scrollTop = top;
    $$('#previewTabs .tab').forEach((t) => t.classList.toggle('is-on', t.dataset.lang === previewLang));
  }

  function renderShare() {
    const url = shareURL(state);
    $('#shareUrl').value = url;
    $('#linkLength').textContent = '링크 길이 ' + url.length.toLocaleString('ko-KR') + '자 — 서버 없이 이 주소 안에 매장 정보가 담깁니다.';
  }

  function renderBio() {
    const top = state.items.find((i) => i.ko);
    const topName = top ? trOf(top, 'en') : '';
    const topPrice = top && top.price ? fmKRW(top.price) + (state.industry === 'food' ? '' : '~') : '';
    const line1 = '📍 ' + (state.area || 'Seoul');
    const line2 = (state.industry === 'hair' ? '✂️ Hair Salon' : state.industry === 'nail' ? '💅 Nail & Lash Studio' : '🍽 Korean Kitchen') + ' · EN/JP/CN OK';
    const line3 = top ? '✨ ' + topName + ' ' + topPrice : '';
    const line4 = '📩 DM "BOOK" to reserve';
    const line5 = '👇 Menu link below';
    let bio = [line1, line2, line3, line4, line5].filter(Boolean).join('\n');
    if (bio.length > 150) bio = [line1, line2, line4, line5].join('\n');
    if (bio.length > 150) bio = bio.slice(0, 150);
    $('#bioText').value = bio;
    $('#bioCount').textContent = bio.length + '/150';
    let name = (state.nameEn || state.nameKo) + ' | ' + (state.industry === 'hair' ? 'Hair' : state.industry === 'nail' ? 'Nails' : 'Korean Food');
    if (name.length > 30) name = (state.nameEn || state.nameKo).slice(0, 30).trim();
    $('#bioName').value = name;
    $('#bioNameCount').textContent = name.length + '/30';
  }

  function updateAll(opts) {
    renderPreview(opts && opts.keepScroll !== undefined ? opts.keepScroll : true);
    renderShare();
    renderBio();
    clearTimeout(posterTimer);
    posterTimer = setTimeout(drawPoster, 160);
    save();
  }

  /* ── poster ────────────────────────────────────────── */
  function drawPoster() {
    const cvs = $('#posterCanvas');
    if (!cvs) return;
    const W = 1080, H = 1350, ctx = cvs.getContext('2d');
    const s = state;
    const ac = s.accent || '#7d3a52';
    const url = shareURL(s);

    ctx.fillStyle = '#fbf9f4'; ctx.fillRect(0, 0, W, H);
    // accent header block
    ctx.fillStyle = ac; ctx.fillRect(0, 0, W, 300);
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.arc(980, 40, 120 + i * 58, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = '600 24px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('MENU  ·  ENGLISH  ·  日本語  ·  中文', 72, 88);

    ctx.fillStyle = '#fff';
    ctx.font = '400 82px "Instrument Serif", Georgia, serif';
    const name = s.nameEn || s.nameKo || 'Your Store';
    wrapText(ctx, name, 72, 190, 900, 90);
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.font = '500 27px Inter, sans-serif';
    ctx.fillText([s.area, (INDUSTRY_LABEL[s.industry] || INDUSTRY_LABEL.hair).en].filter(Boolean).join('  ·  '), 72, 252);

    // QR card
    const card = { x: 150, y: 400, w: 780, h: 700 };
    ctx.fillStyle = '#fff'; roundRect(ctx, card.x, card.y, card.w, card.h, 34); ctx.fill();
    ctx.strokeStyle = '#e5decf'; ctx.lineWidth = 2; roundRect(ctx, card.x, card.y, card.w, card.h, 34); ctx.stroke();

    const qrSize = 520;
    try {
      drawQR(ctx, url, card.x + (card.w - qrSize) / 2, card.y + 44, qrSize, 1020);
    } catch (e) {
      ctx.fillStyle = ac; ctx.font = '600 22px Inter, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('QR generation unavailable', W / 2, card.y + 300);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#1c1812';
    ctx.font = '600 34px Inter, sans-serif';
    ctx.fillText('Scan for the menu & booking', W / 2, card.y + 620);
    ctx.fillStyle = '#7b7362';
    ctx.font = '400 24px Inter, sans-serif';
    ctx.fillText('카메라로 스캔하면 영어·일본어·중국어 메뉴판이 열립니다', W / 2, card.y + 664);

    // language pills
    const pills = ['English', '日本語', '中文'];
    ctx.font = '600 24px Inter, sans-serif';
    let total = 0; const gaps = 16; const widths = pills.map((p) => ctx.measureText(p).width + 52);
    widths.forEach((w) => { total += w; }); total += gaps * (pills.length - 1);
    let px = (W - total) / 2;
    pills.forEach((p, i) => {
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      roundRect(ctx, px, 1160, widths[i], 56, 28); ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.14)'; ctx.lineWidth = 1.5; roundRect(ctx, px, 1160, widths[i], 56, 28); ctx.stroke();
      ctx.fillStyle = '#3c3629'; ctx.textAlign = 'center';
      ctx.fillText(p, px + widths[i] / 2, 1196);
      px += widths[i] + gaps;
    });

    // footer
    ctx.fillStyle = '#8d8575'; ctx.font = '500 22px Inter, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('@' + (cleanHandle(s.instagram) || 'your.store'), 72, 1278);
    ctx.textAlign = 'right';
    ctx.fillText('MenuLingo', W - 72, 1278);
    ctx.strokeStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.moveTo(72, 1240); ctx.lineTo(W - 72, 1240); ctx.stroke();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, x, y, maxW, lh) {
    if (ctx.measureText(text).width <= maxW) { ctx.fillText(text, x, y); return; }
    const words = text.split(' ');
    let line = '', yy = y;
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, yy); line = w; yy += lh; }
      else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
  }

  function drawQR(ctx, text, x, y, size, pad) {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const cell = size / n;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillStyle = '#17140f';
          ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
  }

  /* ── actions ───────────────────────────────────────── */
  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) {}
      document.body.removeChild(ta);
      return ok;
    }
  }

  function igUrl(handle) { return 'https://ig.me/m/' + encodeURIComponent(cleanHandle(handle)); }
  function mapsUrl(s) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.address || (s.nameKo + ' ' + s.area)); }

  function openBooking(s, lang, preview) {
    const text = bookingText(s, lang === 'en' ? 'en' : lang);
    const t = UI[lang] || UI.en;
    const ig = cleanHandle(s.instagram);
    // copy first (do not await before opening, popup blockers)
    copyText(text);
    if (!preview && ig) window.open(igUrl(ig), '_blank', 'noopener');
    const modal = $('#bookModal');
    if (preview) {
      $('#modalTitle').textContent = '손님에게 전송될 예약 문구';
      $('#modalHelp').textContent = '예약 문구를 복사했습니다. 실제 손님 화면에서는 인스타 DM이 함께 열립니다.';
      $('#modalCopy').textContent = '다시 복사';
      $('#modalGo').textContent = ig ? '인스타 DM 열기 ↗' : 'WhatsApp 열기 ↗';
    } else {
      $('#modalTitle').textContent = t.formTitle;
      $('#modalHelp').textContent = t.formHelp;
      $('#modalCopy').textContent = t.copy;
      $('#modalGo').textContent = ig ? 'Open Instagram DM ↗' : 'WhatsApp ↗';
    }
    $('#modalText').textContent = text;
    $('#modalGo').dataset.href = ig ? mapsUrlSafe(ig) : (cleanPhone(s.whatsapp) ? 'https://wa.me/' + cleanPhone(s.whatsapp) : '');
    modal.hidden = false;
    toast(preview ? '예약 문구를 복사했습니다.' : t.copied);
  }
  function mapsUrlSafe(ig) { return 'https://ig.me/m/' + encodeURIComponent(ig); }

  function handleAction(action, el, s, lang, preview, ctx) {
    if (action === 'lang') {
      const l = el.dataset.lang;
      if (ctx === 'customer') { customerLang = l; renderCustomer(); }
      else { previewLang = l; renderPreview(); }
    } else if (action === 'book') {
      openBooking(s, lang, preview);
    } else if (action === 'select') {
      selectedItemId = el.dataset.id;
      renderAllMenus();
    }
  }

  function renderAllMenus() {
    if (isCustomer) renderCustomer();
    else renderPreview(true);
  }

  /* ── customer page ─────────────────────────────────── */
  function renderCustomer() {
    if (!customerState) return;
    const y = window.scrollY;
    const root = $('#customerRoot');
    root.innerHTML = menuHTML(customerState, customerLang, 'customer');
    document.title = (customerState.nameEn || customerState.nameKo) + ' — Menu';
    const og = document.querySelector('meta[property="og:title"]');
    if (og) og.setAttribute('content', document.title);
    window.scrollTo(0, y);
  }

  function showCustomer(payload) {
    try {
      customerState = unpack(payload);
    } catch (e) {
      toast('링크를 읽을 수 없습니다.');
      return false;
    }
    isCustomer = true;
    document.body.classList.add('customer-mode');
    $('#builderRoot').hidden = true;
    const root = $('#customerRoot');
    root.hidden = false;
    const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
    customerLang = nav === 'ja' ? 'jp' : (nav === 'zh' ? 'cn' : 'en');
    renderCustomer();
    window.scrollTo(0, 0);
    return true;
  }

  function showBuilder() {
    isCustomer = false;
    document.body.classList.remove('customer-mode');
    $('#customerRoot').hidden = true;
    $('#builderRoot').hidden = false;
    document.title = 'MenuLingo — 외국인 손님용 다국어 메뉴판·DM 예약 빌더';
  }

  /* ── routing ───────────────────────────────────────── */
  function getPayload() {
    const h = location.hash || '';
    let m = h.match(/[#&?]d=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    m = location.search.match(/[?&]d=([A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function route() {
    const payload = getPayload();
    if (payload) showCustomer(payload);
    else showBuilder();
  }

  /* ── wire up ───────────────────────────────────────── */
  function bindEditor() {
    for (const [id, key] of FIELD_MAP) {
      const el = document.getElementById(id);
      el.addEventListener('input', () => { state[key] = el.value; dirty = true; updateAll(); });
    }
    $('#introEn').addEventListener('input', (e) => { state.intro.en = e.target.value; dirty = true; updateAll(); });
    $('#introJp').addEventListener('input', (e) => { state.intro.jp = e.target.value; dirty = true; updateAll(); });
    $('#introCn').addEventListener('input', (e) => { state.intro.cn = e.target.value; dirty = true; updateAll(); });
    $('#industry').addEventListener('change', (e) => {
      state.industry = e.target.value;
      const cats = CATS[state.industry];
      state.items.forEach((it) => { if (!cats.some((c) => c.id === it.cat)) it.cat = cats[0].id; });
      if (!state.intro.en && PRESETS[state.industry]) state.intro = JSON.parse(JSON.stringify(PRESETS[state.industry].intro));
      dirty = true; syncFields(); renderItems(); updateAll();
    });
    $('#currencyToggle').addEventListener('change', (e) => { state.currency = e.target.checked; dirty = true; updateAll(); });
    $('#accentColor').addEventListener('input', (e) => { state.accent = e.target.value; document.documentElement.style.setProperty('--accent', state.accent); updateAll(); });
    $$('#swatches .swatch[data-color]').forEach((b) => b.addEventListener('click', () => {
      state.accent = b.dataset.color; $('#accentColor').value = state.accent;
      document.documentElement.style.setProperty('--accent', state.accent); updateAll();
    }));

    // items
    const list = $('#itemList');
    list.addEventListener('input', (e) => {
      const row = e.target.closest('.item-row'); if (!row) return;
      const item = state.items.find((i) => i.id === row.dataset.id); if (!item) return;
      const k = e.target.dataset.k;
      dirty = true;
      if (k === 'price' || k === 'min') item[k] = Math.max(0, parseInt(e.target.value, 10) || 0);
      else if (k) item[k] = e.target.value;
      if (k === 'ko') {
        const btn = row.querySelector('.i-tr');
        const auto = autoTranslate(item.ko);
        if (btn) {
          btn.classList.toggle('has-custom', !!item.tr);
          btn.textContent = item.ko && !auto && !item.tr ? '번역 필요' : '번역';
        }
      }
      updateAll();
      if (k === 'ko' || k === 'price') { renderShare(); }
    });
    list.addEventListener('change', (e) => {
      const row = e.target.closest('.item-row'); if (!row) return;
      const item = state.items.find((i) => i.id === row.dataset.id); if (!item) return;
      if (e.target.dataset.k === 'cat') { item.cat = e.target.value; updateAll(); }
    });
    // translation fields
    list.addEventListener('input', (e) => {
      if (!e.target.dataset.t) return;
      const row = e.target.closest('.item-row'); if (!row) return;
      const item = state.items.find((i) => i.id === row.dataset.id); if (!item) return;
      const lang = e.target.dataset.t;
      const panel = row.querySelector('.item-tr');
      const vals = {};
      panel.querySelectorAll('input[data-t]').forEach((inp) => { vals[inp.dataset.t] = inp.value; });
      const auto = autoTranslate(item.ko);
      item.tr = { en: vals.en, jp: vals.jp, cn: vals.cn };
      if (auto && vals.en === auto.en && vals.jp === auto.jp && vals.cn === auto.cn) item.tr = null;
      row.querySelector('.i-tr').classList.toggle('has-custom', !!item.tr);
      updateAll();
    });
    list.addEventListener('click', (e) => {
      const del = e.target.closest('[data-del]');
      if (del) {
        const id = del.dataset.del;
        state.items = state.items.filter((i) => i.id !== id);
        dirty = true; renderItems(); updateAll(); return;
      }
      const trBtn = e.target.closest('[data-tr]');
      if (trBtn) {
        const id = trBtn.dataset.tr;
        const panel = list.querySelector('[data-trpanel="' + id + '"]');
        panel.hidden = !panel.hidden;
        if (!panel.hidden) panel.querySelector('input').focus();
      }
    });
    $('#addItem').addEventListener('click', () => {
      const cats = CATS[state.industry] || CATS.hair;
      const it = normalizeItem({ ko: '', price: 0, min: 0, cat: cats[0].id, opt: '' });
      state.items.push(it);
      dirty = true; renderItems();
      const row = list.querySelector('[data-id="' + it.id + '"]');
      if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); row.querySelector('.i-name').focus(); }
      updateAll();
    });

    $('#noticeList').addEventListener('change', (e) => {
      const id = e.target.value;
      if (e.target.checked) { if (!state.notices.includes(id)) state.notices.push(id); }
      else state.notices = state.notices.filter((n) => n !== id);
      dirty = true; updateAll();
    });

    $('#previewTabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-lang]');
      if (!tab) return;
      previewLang = tab.dataset.lang;
      renderPreview(true);
    });

    $('#phoneScreen').addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      handleAction(el.dataset.action, el, state, previewLang, true, 'preview');
    });

    $('#openCustomer').addEventListener('click', () => {
      window.open(shareURL(state), '_blank', 'noopener');
    });

    $('#copyLink').addEventListener('click', async () => {
      const ok = await copyText(shareURL(state));
      toast(ok ? '공유 링크를 복사했습니다. 인스타 프로필 링크에 붙여넣으세요.' : '복사에 실패했습니다. 주소창의 링크를 직접 복사해 주세요.');
    });
    $('#openLink').addEventListener('click', () => window.open(shareURL(state), '_blank', 'noopener'));

    $('#downloadPoster').addEventListener('click', () => {
      drawPoster();
      $('#posterCanvas').toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        const safe = (state.nameEn || state.nameKo || 'menulingo').replace(/[^A-Za-z0-9가-힣]+/g, '-');
        a.href = URL.createObjectURL(blob);
        a.download = 'menulingo-qr-' + safe + '.png';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        toast('QR 포스터 PNG를 저장했습니다.');
      }, 'image/png');
    });

    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      const el = document.getElementById(btn.dataset.copy);
      const ok = await copyText(el.value);
      toast(ok ? '복사했습니다.' : '복사에 실패했습니다.');
    });

    $('#bookModal').addEventListener('click', (e) => {
      if (e.target.id === 'bookModal' || e.target.id === 'modalClose') { $('#bookModal').hidden = true; }
    });
    $('#modalCopy').addEventListener('click', async () => {
      await copyText($('#modalText').textContent);
      toast('복사했습니다.');
    });
    $('#modalGo').addEventListener('click', () => {
      const href = $('#modalGo').dataset.href;
      if (href) window.open(href, '_blank', 'noopener');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#bookModal').hidden) $('#bookModal').hidden = true;
    });
  }

  function bindDemoCards() {
    $$('.demo-card').forEach((card) => {
      card.addEventListener('click', () => {
        const key = card.dataset.preset;
        if (dirty && !confirm('현재 작성한 내용을 ' + (key === 'hair' ? '헤어살롱' : key === 'nail' ? '네일샵' : '식당') + ' 데모로 바꿀까요? 저장하지 않은 내용은 사라집니다.')) return;
        state = blankState(key);
        dirty = false;
        selectedItemId = null;
        previewLang = 'en';
        syncFields(); renderItems(); renderNotices(); updateAll();
        $('#studio').scrollIntoView({ behavior: 'smooth', block: 'start' });
        toast('데모를 불러왔습니다. 매장명과 메뉴를 바꿔 보세요.');
      });
    });
  }

  function init() {
    state = loadSaved() || blankState('hair');
    syncFields();
    renderItems();
    renderNotices();
    bindEditor();
    bindDemoCards();
    updateAll();
    route();
    window.addEventListener('hashchange', route);
    document.fonts && document.fonts.ready.then(() => { drawPoster(); });
  }

  /* customer page clicks (delegated once at document level) */
  document.addEventListener('click', (e) => {
    if (!isCustomer) return;
    const el = e.target.closest('[data-action]');
    if (!el) return;
    handleAction(el.dataset.action, el, customerState, customerLang, false, 'customer');
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
