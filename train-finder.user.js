// ==UserScript==
// @name         기차표 찾기 - 매진 빼고 보기
// @namespace    https://wjdgns7712.github.io/train-ticket-finder/
// @version      1.0.0
// @description  코레일 조회 화면에 나온 서울-대구 네 구간의 열차 중 예매와 예약대기가 되는 것만 한 목록으로 보여 줍니다.
// @match        https://www.korail.com/ticket/search/list*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        none
// @downloadURL  https://wjdgns7712.github.io/train-ticket-finder/train-finder.user.js
// @updateURL    https://wjdgns7712.github.io/train-ticket-finder/train-finder.user.js
// ==/UserScript==

// 「기차표 찾기」에서 버튼을 눌러 들어왔을 때만 움직인다. 화면에 나온 내용만 읽고,
// 저절로 다시 조회하거나 예매를 누르지 않는다. 로그인 정보는 읽지 않는다.
(() => {
'use strict';
if (window.top !== window.self) return;
const mark = /^#train-finder=(.+)$/.exec(location.hash);
if (!mark) return;
let o;
try { o = JSON.parse(decodeURIComponent(mark[1])); } catch { return; }
const int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
if (!o || !['down', 'up'].includes(o.dir) || !/^\d{4}-\d\d-\d\d$/.test(o.date) || !int(o.h1, 0, 23) || !int(o.h2, o.h1 + 1, 24) ||
  !int(o.adult, 0, 9) || !int(o.senior, 0, 9) || !int(o.adult + o.senior, 1, 9)) return;

// 휴대폰에서만 보이는 코레일+ 앱 열기. 앱은 역이나 날짜를 받지 않는다.
const UA = navigator.userAgent;
const APP = /Android/.test(UA) ? 'intent://navigate#Intent;scheme=korailtalk;package=com.korail.talk;end'
  : /iPhone|iPad|iPod/.test(UA) || /Macintosh/.test(UA) && navigator.maxTouchPoints > 1 ? 'korailtalk://' : '';
const HOME = 'https://wjdgns7712.github.io/train-ticket-finder/';
const SEOUL = ['서울', '수서'], DAEGU = ['동대구', '서대구'];
const [FROM, TO] = o.dir === 'down' ? [SEOUL, DAEGU] : [DAEGU, SEOUL];
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const start = o.date === today && o.h1 <= now.getHours() ? pad(now.getHours()) + pad(now.getMinutes()) : pad(o.h1) + '00';
const link = (r, hhmm) => 'https://www.korail.com/ticket/search/list?' + new URLSearchParams({
  searchType: 'GENERAL', txtGoStart: r.from, txtGoEnd: r.to, txtGoAbrdDt: o.date.replaceAll('-', ''), txtGoHour: hhmm + '00',
  txtPsgFlg_1: o.adult, txtPsgFlg_2: 0, txtPsgFlg_3: o.senior, txtPsgFlg_4: 0, txtPsgFlg_5: 0, txtPsgFlg_8: 0 });
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);

// ---- 코레일 화면 읽기
// 좌석 칸의 상태. 모르는 표시는 숨기지 않고 「확인 필요」로 보여 준다.
const STATE = { gen: 'seat', spe: 'seat', yms: 'mix', stnd: 'stand', free: 'free', wait: 'wait', yms_wait: 'mixwait',
  sold_out: '', lack_seat: '', yms_sold_out: '', sold_out_seat: '' };
const flat = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
function seat(cell, srt) {
  if (!cell || !cell.querySelector('a')) return '';
  const text = flat(cell);
  const cls = [...cell.classList].filter(c => !['price_box', 'fl-l', 'active', 'sold_out_soon'].includes(c));
  if (text === '예매링크') return 'sr';
  if (text === '매진') return cls.includes('sold_out_wait') && !srt ? 'spwait' : '';
  return cls.length === 1 && cls[0] in STATE ? STATE[cls[0]] : 'check';
}
function readRow(li, r) {
  const at = [...li.querySelectorAll('.data_box h3 > span')].map(s => /^(.+)\((\d\d:\d\d)\)/.exec(flat(s))).filter(Boolean);
  if (at.length < 2) return null;
  const flag = li.querySelector('.flag_wrap'), kind = flat(flag && flag.querySelector('.blind'));
  const no = /(\d+)\s*$/.exec(flat(flag && flag.querySelector('.num')));
  const cells = [...li.querySelectorAll('.price_box')].slice(0, 2);
  const srt = /SRT/.test(kind || flat(flag));
  return { r, from: at[0][1], dep: at[0][2], to: at[1][1], arr: at[1][2], kind, no: no ? no[1] : '',
    took: flat(li.querySelector('.data_box .s_txt')).replace(/^소요시간:\s*/, ''), stopped: !!li.querySelector('h3.txt_bk_red'), srt,
    lack: !srt && cells.some(c => c.classList.contains('lack_seat') && c.querySelector('a')),
    seats: cells.map((c, i) => ({ name: i ? '특실' : '일반실', st: seat(c, srt), price: flat(c.querySelector('.txt_price')), few: /매진\s*임박/.test(flat(c)) })) };
}
// 다 그려진 화면이면 내용을, 아니면 null 을 돌려준다.
function read(doc, r) {
  if (!doc || !doc.body) return null;
  const val = q => { const e = doc.querySelector(q); return e ? (e.value || flat(e)) : ''; };
  const box = doc.querySelector('#tab_tab_info1');
  if (!box) return null;
  const none = box.querySelector('.tck_confirm_no-data');
  const lis = [...box.querySelectorAll('.tckWrap > ul > li.tckList:not(.ncard)')];
  const busy = [...doc.querySelectorAll('#loadingbar')].some(e => e.getClientRects().length);
  if (busy || !none && (!lis.length || !box.querySelector('.btnList') && !doc.querySelector('.btnList'))) return null;
  if (val('#labelstart') && val('#labelstart') !== r.from || val('#labelend') && val('#labelend') !== r.to) return null;
  const date = val('#dateinput__box input[name=startDate]');
  if (date && !date.startsWith(o.date)) return null;
  const pop = flat(doc.querySelector('.layerPopup .confirm_message'));
  const more = [...doc.querySelectorAll('.btnList a.page_group')].find(a => /더\s*보기/.test(flat(a))) || null;
  const transfer = lis.some(l => l.classList.contains('train-transfer'));
  const rows = transfer ? [] : lis.map(l => readRow(l, r));
  return { rows: rows.filter(Boolean), bad: rows.filter(x => !x).length, transfer, more, empty: !!none, pop: none ? pop : '',
    sig: lis.length + ':' + box.textContent.length };
}

// ---- 네 구간
// 시계가 아니라 실제로 확인한 횟수를 센다. 다른 앱에 다녀와도 실패로 치지 않기 위해서다.
const LIMIT = 90;
const routes = TO.flatMap(to => FROM.map(from => ({ from, to, state: 'load', rows: [], left: LIMIT })));
let timer = 0;
function tick() {
  let change = false;
  for (const r of routes) {
    if (r.state !== 'load' && r.state !== 'late') continue;
    let v = null;
    try { v = read(r.doc(), r); } catch { /* 화면이 아직 바뀌는 중 */ }
    if (v && v.sig === r.sig && v.sig !== r.before) {
      change = true;
      if (v.pop || v.empty && r.rows.length) { r.state = 'fail'; r.note = v.pop; }
      else if (v.transfer && r.rows.length) { r.state = 'ok'; r.more = false; r.end = true; }
      else { r.state = v.transfer ? 'transfer' : v.empty ? 'none' : 'ok'; r.rows = v.rows; r.bad = v.bad; r.more = !!v.more; }
    } else if (r.state === 'load' && --r.left < 0) { r.state = 'late'; change = true; }
    r.sig = v ? v.sig : '';
  }
  if (change) draw();
  // 늦어지는 구간은 화면만 천천히 더 본다. 코레일에 다시 요청하지 않는다.
  if (routes.some(r => r.state === 'load')) wake(500); else if (routes.some(r => r.state === 'late')) wake(2000);
}
function wake(ms) { clearTimeout(timer); timer = setTimeout(tick, ms); }
// 코레일은 한 번에 일부만 보여 준다. 고른 시간대가 아직 덜 나온 구간인지 본다.
const lastDep = r => r.rows.length ? Math.max(...r.rows.map(x => mins(x.dep))) : -1;
const short = r => r.state === 'ok' && r.more && lastDep(r) < o.h2 * 60;
function loadMore() {
  for (const r of routes.filter(short)) {
    const v = read(r.doc(), r);
    if (!v || !v.more) continue;
    r.before = v.sig; r.sig = ''; r.state = 'load'; r.left = LIMIT;
    v.more.click();
  }
  draw(); wake(500);
}

// ---- 화면
const CSS = `:host{all:initial}*{box-sizing:border-box;min-width:0}
.all{position:fixed;inset:0;z-index:2147483647;overflow:auto;-webkit-overflow-scrolling:touch;background:#ff8a1f;color:#1c0f04;font:500 17px/1.45 "Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;-webkit-text-size-adjust:100%}
.in{max-width:680px;margin:auto;padding:calc(18px + env(safe-area-inset-top)) 16px calc(40px + env(safe-area-inset-bottom))}
h1{font-size:28px;font-weight:900;line-height:1.2;margin:0;letter-spacing:-.02em}p{margin:0}
.cond{margin:2px 0 12px}.bar{display:flex;gap:8px;margin:0 0 14px}
button,.bar a{font:inherit;font-weight:700;flex:1;min-height:48px;border:0;border-radius:12px;background:#1a120c;color:#fff;display:flex;align-items:center;justify-content:center;text-decoration:none;cursor:pointer;padding:4px 10px;text-align:center}
.bar .sub{background:#fff;color:#1a120c}button:disabled{opacity:.45;cursor:default}:focus-visible{outline:3px solid #1a120c;outline-offset:2px}
.sum{font-size:19px;font-weight:900;margin:0 0 8px}.other{margin-top:20px}.part{margin:-4px 0 10px;font-size:15px}
.t{background:#fff;color:#1a120c;border-radius:16px;padding:11px 12px 11px 14px;margin:0 0 8px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,150px);gap:10px;align-items:center}
.time{font-size:clamp(19px,5.6vw,23px);white-space:nowrap;font-weight:900;line-height:1.2;font-variant-numeric:tabular-nums}.way{font-weight:700}.info{font-size:14px;color:#5d4c40}
.seats{display:grid;gap:6px}
.seats a{min-height:50px;border-radius:12px;padding:6px 10px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-decoration:none;font-weight:700;line-height:1.25;text-align:center;background:#1a120c;color:#fff;border:2px solid #1a120c}
.seats a.w{background:#ffe0c2;color:#1a120c;border-color:#c65400}.seats a.q{background:#fff;color:#1a120c;border-color:#d9cabd}.seats small{font-size:14px;font-weight:500}
.note{border-top:2px dashed rgba(28,15,4,.4);margin-top:18px;padding-top:12px;font-size:15px}.note li{margin:0 0 6px}.note ul{margin:0;padding-left:1.2em}.note a{color:inherit;font-weight:700}
.empty{background:#fff;color:#1a120c;border-radius:16px;padding:18px 16px;margin:0 0 10px;font-weight:700}.wide{width:100%;margin:4px 0 0}`;
const host = document.createElement('div');
const root = host.attachShadow({ mode: 'open' });
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids.filter(k => k != null && k !== '')); return e; };
const wrap = el('div', { className: 'in' });
const all = el('div', { className: 'all' }, wrap);
root.append(el('style', { textContent: CSS }), all);
const frames = el('div');
frames.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:700px;overflow:hidden;z-index:2147483646';
const day = (() => { const [y, m, d] = o.date.split('-').map(Number); return `${m}월 ${d}일 ${'일월화수목금토'[new Date(y, m - 1, d).getDay()]}요일`; })();
const people = [o.adult && `일반 ${o.adult}명`, o.senior && `경로 ${o.senior}명`].filter(Boolean).join(', ');
const LABEL = { seat: ['예매', ''], mix: ['입석+좌석', ''], stand: ['입석', ''], free: ['자유석', ''], wait: ['예약대기', 'w'],
  mixwait: ['입석+좌석 또는 예약대기', ''], sr: ['SR에서 예매', ''], spwait: ['매진, 대기 신청 확인', 'q'], check: ['확인 필요', 'q'] };
const isOpen = s => ['seat', 'mix', 'stand', 'free', 'mixwait', 'sr'].includes(s.st);
const isWait = s => ['wait', 'mixwait'].includes(s.st);
const outside = (href, text, cls) => el('a', { href, textContent: text, target: '_blank', rel: 'noopener', className: cls || '' });

function card(t) {
  // 특실 「매진」 칸의 대기 신청은 다른 방법이 없을 때만 알린다.
  const sure = t.seats.filter(s => s.st && s.st !== 'spwait');
  const seats = (sure.length ? sure : t.seats.filter(s => s.st)).map(s => {
    const [label, cls] = LABEL[s.st];
    const a = outside(link(t.r, t.dep.replace(':', '')), '', cls);
    a.append(el('span', { textContent: `${s.name} ${label}` }), s.price ? el('small', { textContent: s.price + (s.few ? ', 매진 임박' : '') }) : '');
    return a;
  });
  return el('article', { className: 't' },
    el('div', null, el('div', { className: 'time', textContent: `${t.dep} → ${t.arr}` }),
      el('div', { className: 'way', textContent: `${t.from} → ${t.to}` }),
      el('div', { className: 'info', textContent: [`${t.kind} ${t.no}`.trim(), t.took].filter(Boolean).join(', ') })),
    el('div', { className: 'seats' }, ...seats));
}
function draw() {
  const loading = routes.filter(r => r.state === 'load').length;
  const every = routes.flatMap(r => r.rows).filter(t => !t.stopped).sort((a, b) => mins(a.dep) - mins(b.dep) || mins(a.arr) - mins(b.arr));
  const within = t => mins(t.dep) >= o.h1 * 60 && mins(t.dep) <= o.h2 * 60, has = t => t.seats.some(s => s.st);
  const inTime = every.filter(within), list = inTime.filter(has), gone = inTime.filter(t => !has(t));
  // 동대구와 서대구에 모두 서는 열차는 두 구간에 나오므로 편수는 열차 번호로 센다.
  const uniq = l => new Set(l.map(t => `${t.kind} ${t.no || t.from + t.dep}`)).size;
  const open = uniq(list.filter(t => t.seats.some(isOpen))), wait = uniq(list.filter(t => t.seats.some(s => isOpen(s) || isWait(s)))) - open;
  const unsure = uniq(list) - open - wait, sold = uniq(inTime) - uniq(list), lack = uniq(gone.filter(t => t.lack));
  const failed = routes.filter(r => ['fail', 'none', 'late'].includes(r.state)), cut = routes.filter(short), bad = routes.reduce((n, r) => n + (r.bad || 0), 0);
  const again = el('button', { type: 'button', textContent: '다시 조회', disabled: !!loading });
  again.onclick = () => { const u = link(routes[0], start) + mark[0]; if (location.href === u) location.reload(); else { history.replaceState(null, '', u); location.reload(); } };
  const kids = [el('h1', { textContent: `${o.dir === 'down' ? '서울 → 대구' : '대구 → 서울'}` }),
    el('p', { className: 'cond', textContent: `${day}, ${o.h1}시~${o.h2}시, ${people}` }),
    el('div', { className: 'bar' }, again, el('a', { href: HOME, textContent: '조건 바꾸기', className: 'sub' }),
      APP ? el('a', { href: APP, textContent: '앱 열기', className: 'sub' }) : '')];
  kids.push(el('p', { className: 'sum', textContent: loading
    ? `네 구간 중 ${4 - loading}곳을 확인했습니다. 10초 넘게 걸릴 수 있습니다.`
    : failed.length === 4 && !list.length ? '네 구간 모두 열차를 확인하지 못했습니다.'
    : `예매 가능 ${open}편, 예약대기 ${wait}편${unsure ? `, 확인 필요 ${unsure}편` : ''}` }));
  if (!loading && (failed.length || cut.length) && !(failed.length === 4 && !list.length))
    kids.push(el('p', { className: 'part', textContent: '일부만 확인한 결과입니다. 확인하지 못한 구간과 시간은 맨 아래에 있습니다.' }));
  kids.push(...list.map(card));
  if (!loading && !list.length && failed.length < 4) kids.push(el('p', { className: 'empty', textContent: inTime.length
    ? `이 시간대에 확인한 열차 ${sold}편이 모두 ${lack ? '매진이거나 좌석이 부족합니다' : '매진입니다'}.` : '이 시간대에 확인된 직통 열차가 없습니다.' }));
  if (!loading && cut.length) {
    const b = el('button', { type: 'button', className: 'wide', textContent: '뒤 시간 열차 더 확인' });
    b.onclick = loadMore; kids.push(b);
  }
  const other = !loading && !list.length ? every.filter(t => !within(t) && has(t)) : [];
  if (other.length) kids.push(el('p', { className: 'sum other', textContent: '고른 시간대 밖에 있는 표' }), ...other.map(card));
  const notes = [];
  if (!loading) {
    if (sold) notes.push(el('li', { textContent: `${lack ? '매진이거나 좌석이 부족한' : '매진된'} ${sold}편은 뺐습니다.` }));
    if (lack) notes.push(el('li', { textContent: `좌석이 부족한 ${lack}편은 인원을 줄이면 자리가 있을 수 있습니다.` }));
    const srt = uniq(gone.filter(t => t.srt));
    if (srt) notes.push(el('li', { textContent: `뺀 열차 중 SRT ${srt}편의 예약대기는 코레일 화면에 나오지 않습니다. SR에서 확인하세요.` }));
    for (const r of routes.filter(r => r.end)) notes.push(el('li', { textContent: `${r.from} → ${r.to}: 뒤 시간 직통 열차는 더 나오지 않았습니다.` }));
    for (const r of cut) { const t = lastDep(r); notes.push(el('li', { textContent: `${r.from} → ${r.to}: ${pad(Math.floor(t / 60))}:${pad(t % 60)} 출발까지만 확인했습니다.` })); }
    const WHY = { none: '코레일 화면에 열차가 없다고 나왔습니다. 오류일 때도 같은 문구가 나옵니다. ',
      late: '아직 결과가 나오지 않았습니다. 코레일 대기 화면일 수 있습니다. 결과가 나오면 여기에 더합니다. ' };
    for (const r of failed) notes.push(el('li', null, `${r.from} → ${r.to}: ${WHY[r.state] || `코레일 화면을 읽지 못했습니다. ${r.note ? `안내: ${r.note} ` : ''}`}`, outside(link(r, start), '직접 보기')));
    for (const r of routes.filter(r => r.state === 'transfer')) notes.push(el('li', null, `${r.from} → ${r.to}: 직통 열차가 없어 환승만 나옵니다. `, outside(link(r, start), '직접 보기')));
    if (bad) notes.push(el('li', { textContent: `읽지 못한 열차가 ${bad}편 있습니다. 코레일 화면에서 확인하세요.` }));
  }
  const plain = el('button', { type: 'button', className: 'wide', textContent: '코레일 원래 화면 보기' });
  plain.onclick = () => { host.remove(); frames.remove(); document.documentElement.style.overflow = ''; };
  kids.push(el('div', { className: 'note' }, notes.length ? el('ul', null, ...notes) : '', plain));
  const y = all.scrollTop; wrap.replaceChildren(...kids); all.scrollTop = y;
}

// ---- 시작: 첫 구간은 이 화면, 나머지 세 구간은 한 번씩만 연다.
function begin() {
  document.documentElement.append(frames, host);
  document.documentElement.style.overflow = 'hidden';
  routes.forEach((r, i) => {
    if (!i) { r.doc = () => document; return; }
    const f = el('iframe', { src: link(r, start), title: `${r.from}에서 ${r.to}` });
    f.style.cssText = 'position:absolute;left:0;top:0;width:390px;height:700px;border:0;background:#fff';
    r.doc = () => f.contentDocument; frames.append(f);
  });
  draw(); wake(500);
}
if (document.body) begin(); else addEventListener('DOMContentLoaded', begin, { once: true });
})();
