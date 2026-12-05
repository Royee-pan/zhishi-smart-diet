/* ============================================================
   智食 SmartDiet · 应用层
   ------------------------------------------------------------
   1) 账号与本机数据（多账号隔离，密码加盐哈希）
   2) 建档向导：人群分期 + 基础疾病 + 忌口
   3) 每日餐单：点「就吃这个」即写入今日记录
   ============================================================ */

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r0 = n => Math.round(n);
const r1 = n => Math.round(n * 10) / 10;

/* ---------------- 存储 ---------------- */
const K_USERS = 'zs_users';
const K_SESSION = 'zs_session';
const K_DATA = id => 'zs_data_' + id;

function readJSON(k, fb) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fb;
  } catch (e) { return fb; }
}
function writeJSON(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch (e) { toast('存储空间不足，保存失败'); return false; }
}
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ } }

async function hashPass(pass, salt) {
  const raw = salt + '::' + pass;
  try {
    if (window.crypto && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) { /* 环境不支持时走降级 */ }
  let h = 5381, h2 = 127;
  for (let i = 0; i < raw.length; i++) {
    h = ((h << 5) + h + raw.charCodeAt(i)) >>> 0;
    h2 = ((h2 * 31) ^ raw.charCodeAt(i)) >>> 0;
  }
  return h.toString(16) + h2.toString(16);
}

function makeId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

/* ---------------- 状态 ---------------- */
const S = {
  user: null,
  data: null,
  tab: 'today',
  authMode: 'login',
  q: '',
  cat: '全部',
  kind: 'all',
  slot: 'lunch',
  logDate: todayStr(),
  histDate: todayStr(),
  why: {},
  sheet: null,
  exclude: new Set(),
  wiz: { step: 1, draft: null }
};

function defaultData() {
  return {
    profile: {
      sex: 'male', age: 30, height: 172, weight: 66, stage: 'adult', special: 'none',
      activity: 'light', goal: 'maintain', cookTime: 25, training: 'none',
      conditions: [], allergies: [], meatDislikes: [], likes: [],
      onboarded: false
    },
    logs: [],
    signals: [],
    pantry: [],
    plan: null
  };
}

function loadUserData(id) {
  const d = readJSON(K_DATA(id), null);
  const base = defaultData();
  if (!d) return base;
  return {
    profile: Object.assign(base.profile, d.profile || {}),
    logs: Array.isArray(d.logs) ? d.logs : [],
    signals: Array.isArray(d.signals) ? d.signals : [],
    pantry: Array.isArray(d.pantry) ? d.pantry : [],
    plan: d.plan || null
  };
}

function save() {
  if (!S.user) return;
  writeJSON(K_DATA(S.user.id), S.data);
}

/* ---------------- 提示 / 弹层 ---------------- */
let toastTimer = null;
function toast(msg) {
  const m = $('#toastMount');
  m.innerHTML = '<div class="toast">' + esc(msg) + '</div>';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { m.innerHTML = ''; }, 2100);
}

function openSheet(html) {
  $('#sheetMount').innerHTML =
    '<div class="sheet-mask" data-act="mask"><div class="sheet">' +
    '<div class="sheet-grab"></div>' + html + '</div></div>';
}
function closeSheet() { $('#sheetMount').innerHTML = ''; S.sheet = null; }

/* ---------------- 认证 ---------------- */
function showLogin(mode) {
  S.authMode = mode || 'login';
  $('#app').classList.add('hidden');
  $('#login').classList.remove('hidden');
  $('#authErr').textContent = '';
  $('#authSubmit').textContent = S.authMode === 'login' ? '登录' : '创建账号';
  $('#authSwitchTip').textContent = S.authMode === 'login' ? '还没有账号？' : '已经有账号了？';
  $('#authSwitch').textContent = S.authMode === 'login' ? '注册一个' : '去登录';
  $('#authPass').setAttribute('autocomplete', S.authMode === 'login' ? 'current-password' : 'new-password');
  renderLoginArt();
  renderHeroStats();
}

function renderLoginArt() {
  const el = $('#loginArt');
  if (!el || el.dataset.done) return;
  el.innerHTML = [3, 1, 2].map(id => {
    const d = DISH_MAP[id];
    return '<div class="cover">' + ArtKit.dishCover(d, { size: 74, eager: true }) +
      '<span class="cover-cap">' + esc(d[1]) + '</span></div>';
  }).join('');
  el.dataset.done = '1';

  /* 漂浮的食物图标：只贴着两侧走，别压住中间的文字 */
  const fl = $('#floatFood');
  if (!fl || fl.dataset.done) return;
  const icons = ['🍅', '🥦', '🥚', '🍤', '🥑', '🍠', '🥛', '🫘', '🍋', '🌽', '🥕', '🐟'];
  let html = '';
  for (let i = 0; i < 10; i++) {
    /* 偶数贴左边、奇数贴右边，中间留出一条干净的阅读带 */
    const left = i % 2 === 0
      ? (2 + (i / 2) * 2.6).toFixed(1)
      : (88 + ((i - 1) / 2) * 2.4).toFixed(1);
    const delay = ((i * 1.63) % 7.5).toFixed(2);
    const dur = (11 + (i % 5) * 1.9).toFixed(1);
    const size = 17 + (i % 4) * 4;
    html += '<i style="left:' + left + '%;bottom:' + (2 + (i % 6) * 7) + '%;' +
      'font-size:' + size + 'px;animation-duration:' + dur + 's;' +
      'animation-delay:' + delay + 's">' + icons[i % icons.length] + '</i>';
  }
  fl.innerHTML = html;
  fl.dataset.done = '1';
}

/* 封面上的数字都从真实数据里取，加了菜就自动跟着变 */
function renderHeroStats() {
  const el = $('#heroStats');
  if (!el || el.dataset.done) return;
  const stats = [
    [DISHES.length, '道菜'],
    [CONDITIONS.length, '类基础疾病'],
    [STAGES.length + SPECIAL_STAGES.length, '类人群'],
    [MEAL_SLOTS.length, '个餐次']
  ];
  el.innerHTML = stats.map(([n, l]) =>
    '<div><b>' + n + '</b><span>' + l + '</span></div>').join('');
  el.dataset.done = '1';
}

async function doAuth() {
  const name = ($('#authName').value || '').trim();
  const pass = ($('#authPass').value || '');
  const err = $('#authErr');
  err.textContent = '';

  if (name.length < 2) { err.textContent = '用户名至少 2 个字符'; return; }
  if (pass.length < 6) { err.textContent = '密码至少 6 位'; return; }

  const users = readJSON(K_USERS, []);
  const exist = users.find(u => u.name.toLowerCase() === name.toLowerCase());

  if (S.authMode === 'register') {
    if (exist) { err.textContent = '这个名字已经有人用了'; return; }
    const salt = makeId();
    const hash = await hashPass(pass, salt);
    const user = { id: makeId(), name, salt, hash, created: Date.now() };
    users.push(user);
    writeJSON(K_USERS, users);
    enterApp(user);
    toast('账号已创建，先花一分钟建档');
    setTimeout(() => openWizard(1), 260);
    return;
  }

  if (!exist) { err.textContent = '账号不存在，先注册一个'; return; }
  const hash = await hashPass(pass, exist.salt);
  if (hash !== exist.hash) { err.textContent = '密码不对'; return; }
  enterApp(exist);
}

function enterApp(user) {
  S.user = user;
  S.data = loadUserData(user.id);
  S.exclude = new Set();
  lsSet(K_SESSION, user.id);
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#authName').value = '';
  $('#authPass').value = '';
  if (!S.data.profile.onboarded) S.tab = 'me';
  renderAll();
}

function logout() {
  lsDel(K_SESSION);
  S.user = null; S.data = null;
  S.exclude = new Set();
  S.wiz.draft = null;
  showLogin('login');
}

/* ---------------- 上下文 ---------------- */
function buildCtx() {
  const profile = S.data.profile;
  const targets = computeTargets(profile);
  const gaps = computeGaps(S.data.logs, targets);
  const taste = tasteProfile(S.data.signals, profile.likes);

  const recentFoods = new Set();
  const recentDishIds = new Set();
  const start3 = addDays(todayStr(), -3);
  const start7 = addDays(todayStr(), -7);

  S.data.logs.forEach(l => {
    if (l.foodName) {
      if (l.date >= start7) recentFoods.add(l.foodName);
      return;
    }
    const d = DISH_MAP[l.dishId];
    if (!d) return;
    if (l.date >= start7) d[4].forEach(([n, g]) => { if (g >= 40) recentFoods.add(n); });
    if (l.date >= start3) recentDishIds.add(l.dishId);
  });

  return {
    profile, targets, gaps, taste, logs: S.data.logs,
    recentFoods, recentDishIds,
    pantry: S.data.pantry,
    pickedToday: logsOn(S.data.logs, todayStr()).map(l => l.dishId).filter(Boolean)
  };
}

/* ---------------- 今日餐单 ---------------- */
function ensurePlan(force) {
  const today = todayStr();
  if (!force && S.data.plan && S.data.plan.date === today) return S.data.plan;
  const ctx = buildCtx();
  const plan = planDay(ctx);
  plan.generated = Date.now();
  S.data.plan = plan;
  save();
  return plan;
}

function planSlotIndex(slotId) {
  const plan = S.data.plan;
  if (!plan) return -1;
  for (let i = 0; i < plan.slots.length; i++) if (plan.slots[i].id === slotId) return i;
  return -1;
}

/* ---------------- 记录 ---------------- */
function addDishLog(dishId, portions, slotId, source) {
  const dish = DISH_MAP[dishId];
  if (!dish) return null;
  const n = scaledNutri(dish, portions);
  const entry = {
    id: makeId(),
    date: todayStr(),
    slot: slotId || S.slot,
    dishId,
    name: dish[1],
    portions,
    kcal: n.kcal, protein: n.protein, carb: n.carb, fat: n.fat,
    fiber: n.fiber, ca: n.ca, fe: n.fe, zn: n.zn, va: n.va, vc: n.vc,
    b1: n.b1, b2: n.b2, k: n.k, na: n.na,
    source: source || 'manual',
    ts: Date.now()
  };
  S.data.logs.push(entry);
  S.data.signals.push({ dishId, type: 'log', date: entry.date, ts: Date.now() });
  save();
  return entry;
}

function addFoodLog(foodName, grams) {
  const f = FOOD_MAP[foodName];
  if (!f) return;
  const acc = addNutri(emptyNutri(), f, grams);
  S.data.logs.push({
    id: makeId(), date: todayStr(), slot: S.slot,
    dishId: null, foodName, name: foodName, grams,
    kcal: acc.kcal, protein: acc.protein, carb: acc.carb, fat: acc.fat,
    fiber: acc.fiber, ca: acc.ca, fe: acc.fe, zn: acc.zn, va: acc.va, vc: acc.vc,
    b1: acc.b1, b2: acc.b2, k: acc.k, na: acc.na,
    source: 'food', ts: Date.now()
  });
  save();
  toast('已记录 ' + foodName);
  renderAll();
}

function removeLog(id) {
  S.data.logs = S.data.logs.filter(l => l.id !== id);
  if (S.data.plan) {
    S.data.plan.slots.forEach(s => s.items.forEach(it => {
      if (it.logId === id) { it.done = false; it.logId = null; }
    }));
  }
  save();
  renderAll();
  toast('已删除');
}

/* ---------------- 渲染入口 ---------------- */
const TAB_META = {
  today: { title: '今日', sub: () => { const d = new Date(); return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · ' + weekdayCN(todayStr()); } },
  log: { title: '找菜', sub: () => '搜菜名或食材，点一下就记下' },
  history: { title: '回顾', sub: () => '你吃过的每一顿，都在这' },
  me: { title: '我的', sub: () => '档案越准，餐单越准' }
};

function renderAll() {
  if (!S.user || !S.data) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === S.tab));
  const meta = TAB_META[S.tab];
  $('#headTitle').textContent = meta.title;
  $('#headSub').textContent = meta.sub();
  $('#headAvatar').textContent = (S.data.profile.nickname || S.user.name).slice(0, 1).toUpperCase();

  const main = $('#main');
  const tabChanged = S._lastTab !== S.tab;
  main.classList.remove('enter');
  if (S.tab === 'today') main.innerHTML = viewToday();
  else if (S.tab === 'log') main.innerHTML = viewLog();
  else if (S.tab === 'history') main.innerHTML = viewHistory();
  else main.innerHTML = viewMe();
  /* 只在换标签时播入场动画：点筛选、点记录都重绘，不该每次都重放 */
  if (tabChanged) {
    void main.offsetWidth;
    main.classList.add('enter');
  }
  S._lastTab = S.tab;

  if (S.tab === 'me') drawRadar();
  if (S.tab === 'history') {
    const strip = document.querySelector('.dates');
    if (strip) strip.scrollLeft = strip.scrollWidth;
  }
  playRing();
}

/* 热量环从 0 长到实际值。CSS 里注册了 --p，所以这个变量能过渡 */
function playRing() {
  const ring = document.querySelector('.ring');
  if (!ring) return;
  const target = ring.style.getPropertyValue('--p');
  if (!target) return;
  ring.style.setProperty('--p', '0');
  requestAnimationFrame(() => ring.style.setProperty('--p', target));
}

/* ---------------- 今日 ---------------- */
function viewToday() {
  const ctx = buildCtx();
  const plan = ensurePlan(false);
  const t = ctx.targets;
  const gaps = ctx.gaps;
  const intake = gaps.intake;

  const pctRaw = t.kcal > 0 ? intake.kcal / t.kcal * 100 : 0;
  const over = intake.kcal > t.kcal * 1.02;
  const ringPct = Math.min(100, pctRaw);
  const tier = kcalTier(pctRaw);

  const doneSlots = plan.slots.filter(s => s.items.length && s.items.every(i => i.done)).length;
  const doneItems = plan.slots.reduce((a, s) => a + s.items.filter(i => i.done).length, 0);
  const totalItems = plan.slots.reduce((a, s) => a + s.items.length, 0);

  let html = '';

  if (!S.data.profile.onboarded) {
    html += '<div class="card" style="background:var(--green-soft);box-shadow:none;border-color:#dcecdf">' +
      '<div style="font-size:13.4px;line-height:1.65;color:#27603f">还差一步：填一下年龄、身体状况和忌口，餐单才排得准。' +
      '<button class="btn sm primary" style="margin-left:8px;vertical-align:middle" data-act="wizard">去建档</button></div></div>';
  }

  /* 概览 */
  html += '<div class="card">' +
    '<div class="hero">' +
      '<div class="ring ' + tier.cls + '" style="--p:' + ringPct.toFixed(1) + '">' +
        '<div class="inner"><div class="big">' + r0(intake.kcal) + '</div>' +
        '<div class="unit">/ ' + t.kcal + ' kcal</div></div>' +
      '</div>' +
      '<div class="hero-side">' +
        '<div class="khead"><span class="kpill ' + tier.cls + '">' + tier.label + '</span>' +
          '<span class="kpct">' + Math.round(pctRaw) + '%</span></div>' +
        '<div class="row"><span>' + (over ? '已超出' : '今天还可以吃') + '</span><span><b>' +
          r0(Math.abs(t.kcal - intake.kcal)) + '</b> kcal</span></div>' +
        macroBar('蛋白质', intake.protein, t.protein, 'p') +
        macroBar('碳水', intake.carb, t.carb, 'c') +
        macroBar('脂肪', intake.fat, t.fat, 'f') +
        '<div class="row" style="margin:9px 0 0;font-size:11.5px;color:var(--ink-3)">' +
          '<span>餐单已记 ' + doneItems + '/' + totalItems + ' 道</span>' +
          '<span>' + doneSlots + '/4 餐</span></div>' +
      '</div>' +
    '</div>' +
    kcalLegend() +
  '</div>';

  /* 餐单 */
  html += '<div class="card">' +
    '<div class="card-title">今日餐单 <span class="tag">按你的目标排的</span>' +
      '<span class="spacer"></span>' +
      '<button class="mini-btn" data-act="replan">换一份</button>' +
    '</div>' +
    plan.slots.map(s => mealCard(s, t)).join('') +
    (totalItems ? '<div style="height:12px"></div>' +
      '<button class="btn block" data-act="eat-all">把没吃的都记上</button>' : '') +
    '<div class="hint">点「就吃这个」直接记进今天，不用再填份量。点菜名看做法。</div>' +
  '</div>';

  /* 缺口 */
  html += gapsCard(gaps, t);

  /* 一周菜单入口 */
  html += '<div class="card" style="display:flex;align-items:center;gap:12px">' +
    '<div style="flex:1"><div style="font-size:13.5px;font-weight:600">排一周菜单，顺手出采购清单</div>' +
    '<div style="font-size:11.8px;color:var(--ink-3);margin-top:3px">按你的缺口和口味排 7 天，自动扣掉家里已有的</div></div>' +
    '<button class="btn primary sm" data-act="week">生成</button></div>';

  /* 今日已记 */
  html += todayLogCard();

  return html;
}

function macroBar(label, now, target, cls) {
  const p = Math.min(100, target > 0 ? now / target * 100 : 0);
  const ratio = target > 0 ? now / target : 0;
  const state = ratio > 1.1 ? ' over' : ratio >= 0.8 ? ' ok' : '';
  return '<div class="macro"><div class="row"><span>' + label + '</span>' +
    '<span><b>' + r0(now) + '</b> / ' + r0(target) + ' g</span></div>' +
    '<div class="bar"><i class="' + cls + state + '" style="width:' + p.toFixed(1) + '%"></i></div></div>';
}

/* ------------------------------------------------------------
   热量分档：同一个数字，用颜色告诉你它在哪个区间
   偏低蓝 → 接近青绿 → 达标深绿 → 偏高姜黄 → 超标陶土红
   ------------------------------------------------------------ */
const KCAL_TIERS = [
  { upTo: 45, cls: 't1', label: '吃得太少' },
  { upTo: 75, cls: 't2', label: '还差一些' },
  { upTo: 105, cls: 't3', label: '刚好达标' },
  { upTo: 125, cls: 't4', label: '稍微超了' },
  { upTo: Infinity, cls: 't5', label: '超出不少' }
];

function kcalTier(pct) {
  return KCAL_TIERS.find(x => pct < x.upTo) || KCAL_TIERS[KCAL_TIERS.length - 1];
}

/* 图例：让人一眼明白颜色在说什么，不用猜 */
function kcalLegend() {
  return '<div class="klegend">' + KCAL_TIERS.map(t =>
    '<span class="kl ' + t.cls + '"><i></i>' +
    (t.upTo === Infinity ? '125% 以上' : t === KCAL_TIERS[0] ? '45% 以下' :
      '≤ ' + t.upTo + '%') + '</span>'
  ).join('') + '</div>';
}

function mealCard(slot, targets) {
  const allDone = slot.items.length && slot.items.every(i => i.done);
  /* 单餐也分档：这一餐的热量相对它自己的预算，是不是排得合适 */
  const slotMeta = MEAL_SLOTS.find(m => m.id === slot.id) || { share: 0.3 };
  const budget = targets ? targets.kcal * slotMeta.share : 0;
  const mtier = budget > 0 ? kcalTier(slot.kcal / budget * 100) : null;
  const head = '<div class="meal-head">' +
    '<div class="meal-time">' + (slot.id === 'breakfast' ? '早' : slot.id === 'lunch' ? '午' : slot.id === 'dinner' ? '晚' : '加') + '</div>' +
    '<div class="meal-name">' + esc(slot.name) + '</div>' +
    '<div class="meal-kcal ' + (mtier ? mtier.cls : '') + '">' + slot.kcal + ' kcal</div>' +
    '<div class="spacer"></div>' +
    '<button class="mini-btn" data-act="swap-meal" data-v="' + slot.id + '">换一餐</button>' +
    '</div>';

  return '<div class="meal ' + (allDone ? 'done' : '') + '" data-meal="' + slot.id + '">' + head +
    slot.items.map((it, i) => dishRow(it.dishId, {
      role: it.role, portions: it.portions, done: it.done,
      logId: it.logId, reasons: it.reasons,
      eatAttr: 'data-act="eat" data-slot="' + slot.id + '" data-i="' + i + '"'
    })).join('') +
    '</div>';
}

function cover(dish, cls, badge) {
  return '<div class="cover ' + (cls || '') + '">' + ArtKit.dishCover(dish, { size: 56, single: true }) +
    (badge ? '<span class="pbadge">' + badge + '</span>' : '') + '</div>';
}

function dishRow(dishId, o) {
  const d = DISH_MAP[dishId];
  if (!d) return '';
  const n = dishNutri(d);
  const p = (o && o.portions) || 1;
  const reason = (o && o.reasons && o.reasons[0]) || '';
  const info = d[9] || null;
  const isBuy = !!(info && info.kind === 'buy');
  /* 角色/渠道角标一直显示；份量不再挤在名字旁边（会把「全麦鸡蛋三明治」
     截成「全麦鸡蛋…」），改成写进第二行的数据串里，名字就能完整露出 */
  const roleLabel = o && o.role
    ? '<span class="role' + (isBuy ? ' buy' : '') + '"' +
      (isBuy ? ' data-ch="' + esc(info.where) + '"' : ' data-role="' + esc(o.role) + '"') + '>' +
      (isBuy ? esc(info.where) : (ROLE_LABEL[o.role] || '')) + '</span>'
    : '';
  const kcal = Math.round(n.kcal * p);
  /* 份量改成缩略图角标：副行留给「热量 · 蛋白」，一行就装得下，
     不会出现「285 kcal · 蛋…」这种半截话 */
  const portBadge = p !== 1 ? '×' + p : '';
  /* 即食的把价格换上去，比「蛋白 24g」更能帮人下决定 */
  const sub = isBuy
    ? '¥' + info.price + ' · ' + kcal + ' kcal'
    : kcal + ' kcal · 蛋白 ' + r1(n.protein * p) + 'g';
  const act = o && o.done
    ? '<button class="done-btn" data-act="undo" data-v="' + esc(o.logId) + '">✓ 已记</button>'
    : '<button class="eat-btn" ' + ((o && o.eatAttr) || 'data-act="eat-one" data-v="' + dishId + '"') + '>就吃这个</button>';

  return '<div class="dish-row ' + (o && o.done ? 'is-done' : '') + '"' +
    ' data-role="' + esc((o && o.role) || '') + '"' +
    ' data-kind="' + (isBuy ? 'buy' : 'cook') + '"' +
    ' data-act="detail" data-v="' + dishId + '">' +
    cover(d, '', portBadge) +
    '<div class="dish-main">' +
      '<div class="dish-name"><span class="nm">' + esc(d[1]) + '</span>' + roleLabel + '</div>' +
      '<div class="dish-sub">' + sub + '</div>' +
      (reason ? '<div class="dish-reason">' + esc(reason) + '</div>' : '') +
    '</div>' +
    '<div class="dish-act">' + act + '</div>' +
  '</div>';
}

function gapsCard(gaps, targets) {
  const top = gaps.micro.filter(m => m.type === 'lower').slice(0, 4);
  let html = '<div class="card">' +
    '<div class="card-title">今天还缺什么 <span class="tag">今天剩余 × 0.6 + 七天趋势 × 0.4</span></div>' +
    top.map(m => {
      const done = m.remain <= 0.01;
      const w = Math.min(100, m.target > 0 ? m.today / m.target * 100 : 0);
      return '<div class="gap ' + (done ? 'done' : '') + '">' +
        '<div class="gap-head"><span class="gap-name">' + m.label + '</span>' +
        '<span class="gap-num">' + (done ? '已达标' :
          '还差 <b>' + (m.unit === 'g' ? r1(m.remain) : r0(m.remain)) + '</b> ' + m.unit +
          ' <em>/ ' + m.target + '</em>') + '</span></div>' +
        '<div class="bar"><i style="width:' + Math.max(2, w).toFixed(1) + '%"></i></div>' +
      '</div>';
    }).join('');

  if (gaps.na.over > 0) {
    html += '<div class="notice danger">钠已经超出 ' + r0(gaps.na.over) + ' mg（上限 ' + gaps.na.target +
      '），下一餐少盐少酱油。</div>';
  }
  if (gaps.k && gaps.k.over > 0) {
    html += '<div class="notice danger">钾超出 ' + r0(gaps.k.over) + ' mg（上限 ' + gaps.k.target +
      '），避开香蕉、菠菜、海带这类高钾食材。</div>';
  }
  if (!gaps.na.over) {
    const worst = gaps.micro.slice().sort((a, b) => b.ratio7 - a.ratio7)[0];
    if (worst && worst.ratio7 >= 0.45) {
      html += '<div class="notice">近 7 天「' + worst.label + '」日均只到目标的 ' +
        Math.round((1 - worst.ratio7) * 100) + '%，是长期短板，比今天缺多少更值得盯。</div>';
    }
  }
  const conds = (S.data.profile.conditions || []);
  if (conds.length) {
    const labels = conds.map(k => (CONDITIONS.find(c => c.key === k) || {}).label).filter(Boolean);
    html += '<div class="hint">已按「' + labels.join('、') + '」调整目标与筛选。</div>';
  }
  return html + '</div>';
}

function todayLogCard() {
  const logs = logsOn(S.data.logs, todayStr());
  if (!logs.length) {
    return '<div class="card"><div class="card-title">今天吃了什么</div>' +
      '<div class="empty"><b>还没有记录</b>点上面餐单里的「就吃这个」，这里就自动记上了</div></div>';
  }
  return '<div class="card"><div class="card-title">今天吃了什么 <span class="tag">' +
    r0(logs.reduce((a, l) => a + l.kcal, 0)) + ' kcal</span></div>' +
    renderLogGroups(logs, true) + '</div>';
}

function renderLogGroups(logs, allowDelete) {
  const bySlot = {};
  MEAL_SLOTS.forEach(s => { bySlot[s.id] = []; });
  logs.forEach(l => { if (bySlot[l.slot]) bySlot[l.slot].push(l); });

  return MEAL_SLOTS.filter(s => bySlot[s.id].length).map(s => {
    const list = bySlot[s.id];
    const kcal = list.reduce((a, l) => a + l.kcal, 0);
    return '<div class="slot-block">' +
      '<div class="slot-head"><b>' + s.name + '</b><span>' + list.length + ' 项</span>' +
      '<span class="kcal">' + r0(kcal) + ' kcal</span></div>' +
      list.map(l =>
        '<div class="entry"><div style="min-width:0">' +
          '<div class="nm">' + esc(l.name) + '</div>' +
          '<div class="sub">' + (l.portions && l.portions !== 1 ? l.portions + ' 份 · ' : '') +
          '蛋白 ' + r1(l.protein) + ' g · 钙 ' + r0(l.ca) + ' mg</div>' +
        '</div><div class="kcal">' + r0(l.kcal) + '</div>' +
        (allowDelete ? '<button class="del" data-act="del-log" data-v="' + esc(l.id) + '">×</button>' : '') +
        '</div>'
      ).join('') +
    '</div>';
  }).join('');
}

/* ---------------- 找菜 ---------------- */
function viewLog() {
  const slotChips = MEAL_SLOTS.map(s =>
    '<button class="chip ' + (S.slot === s.id ? 'on' : '') + '" data-act="slot" data-v="' + s.id + '">' + s.name + '</button>'
  ).join('');

  const cats = ['全部', '家常', '快手', '清淡', '汤羹', '健身'];
  const catChips = cats.map(c =>
    '<button class="chip ' + (S.cat === c ? 'on' : '') + '" data-act="cat" data-v="' + c + '">' + c + '</button>'
  ).join('') + '<button class="chip ' + (S.cat === '食材' ? 'on' : '') + '" data-act="cat" data-v="食材">按食材记</button>';

  /* 有没有时间做饭，比菜系更能决定今天吃什么 */
  const kindChips = [['all', '全部'], ['cook', '自己做'], ['buy', '直接买']].map(([k, l]) =>
    '<button class="chip ' + (S.kind === k ? 'on' : '') + '" data-act="kind" data-v="' + k + '">' + l + '</button>'
  ).join('');

  return '<div class="card">' +
      '<div class="card-title">记到哪一餐 <span class="tag">' + todayStr() + '</span></div>' +
      '<div class="chips scroll">' + slotChips + '</div>' +
      '<div class="divider" style="margin:14px 0 12px"></div>' +
      '<div class="card-title" style="margin-bottom:9px">今天开不开火 <span class="tag">' +
        DISHES.filter(d => d[9] && d[9].kind === 'buy').length + ' 道可以直接买</span></div>' +
      '<div class="chips">' + kindChips + '</div>' +
    '</div>' +
    '<div class="search">' +
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8d9a92" stroke-width="2" stroke-linecap="round">' +
      '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>' +
      '<input id="searchInput" type="text" placeholder="搜菜名或食材，比如「番茄」" value="' + esc(S.q) + '">' +
    '</div>' +
    '<div class="chips scroll" style="margin-bottom:14px">' + catChips + '</div>' +
    '<div id="logList">' + logListHtml() + '</div>';
}

function logListHtml() {
  const q = S.q.trim();

  if (S.cat === '食材') {
    let foods = FOODS.filter(f => f[1] !== '调味');
    if (q) foods = foods.filter(f => f[0].indexOf(q) >= 0);
    if (!foods.length) return '<div class="card"><div class="empty"><b>没找到</b>换个关键词试试</div></div>';
    return '<div class="card">' + foods.map(f =>
      '<button class="row-item" data-act="pick-food" data-v="' + esc(f[0]) + '">' +
        '<div><div class="t">' + esc(f[0]) + '</div>' +
        '<div class="d">' + f[1] + ' · ' + f[2] + ' kcal/100g · 蛋白 ' + f[3] + ' g</div></div>' +
        '<div class="r">记</div></button>'
    ).join('') + '</div>';
  }

  let dishes = DISHES.slice();
  if (S.kind === 'cook') dishes = dishes.filter(d => !(d[9] && d[9].kind === 'buy'));
  else if (S.kind === 'buy') dishes = dishes.filter(d => d[9] && d[9].kind === 'buy');
  if (S.cat !== '全部') dishes = dishes.filter(d => d[2].indexOf(S.cat) >= 0);
  if (q) {
    dishes = dishes.filter(d =>
      d[1].indexOf(q) >= 0 || d[4].some(([n]) => n.indexOf(q) >= 0) || d[2].some(t => t.indexOf(q) >= 0)
    );
  }
  if (!dishes.length) return '<div class="card"><div class="empty"><b>没找到</b>换个关键词，或切到「按食材记」</div></div>';

  dishes.sort((a, b) => a[1].localeCompare(b[1], 'zh'));

  return '<div class="card">' + dishes.map(d => {
    const n = dishNutri(d);
    const m = dishMeta(d);
    const info = d[9] || null;
    const isBuy = !!(info && info.kind === 'buy');
    const bad = (S.data.profile.conditions || []).indexOf('gout') >= 0 && m.purine === 2;
    /* 即食的写「便利店 · ¥16」，自己做的写「12 分钟」——两种人关心的是不一样的东西 */
    const meta = isBuy
      ? esc(info.where) + ' · ¥' + info.price + ' · ' + r0(n.kcal) + ' kcal'
      : d[3] + ' 分钟 · ' + r0(n.kcal) + ' kcal · 蛋白 ' + r1(n.protein) + ' g';
    return '<button class="row-item" data-act="detail" data-v="' + d[0] + '">' +
      cover(d) +
      '<div style="min-width:0"><div class="t">' + esc(d[1]) +
        (isBuy ? ' <span class="role buy">即食</span>' : '') +
        (bad ? ' <span class="role" style="color:#bf4436">高嘌呤</span>' : '') + '</div>' +
        '<div class="d">' + meta + '</div></div>' +
      '<div class="r">记</div></button>';
  }).join('') + '</div>';
}

/* ---------------- 回顾 ---------------- */
function viewHistory() {
  const targets = computeTargets(S.data.profile);
  const today = todayStr();

  let dates = '';
  for (let i = 13; i >= 0; i--) {
    const d = addDays(today, -i);
    const has = logsOn(S.data.logs, d).length > 0;
    const dd = new Date(d + 'T00:00:00');
    dates += '<button class="date-chip ' + (S.histDate === d ? 'on' : '') + '" data-act="hist-date" data-v="' + d + '">' +
      '<div class="w">' + (i === 0 ? '今天' : weekdayCN(d)) + '</div>' +
      '<div class="n">' + dd.getDate() + '</div>' +
      '<div class="dot" style="' + (has ? '' : 'opacity:0') + '"></div></button>';
  }

  const dayLogs = logsOn(S.data.logs, S.histDate);
  const dayIntake = sumLogs(dayLogs);

  let detail;
  if (!dayLogs.length) {
    detail = '<div class="empty"><b>这天没有记录</b>要么漏记了，要么真的没吃</div>';
  } else {
    detail = '<div class="stat-grid" style="margin-bottom:14px">' +
      stat('摄入', r0(dayIntake.kcal), 'kcal') +
      stat('蛋白质', r0(dayIntake.protein), 'g') +
      stat('碳水', r0(dayIntake.carb), 'g') +
      stat('脂肪', r0(dayIntake.fat), 'g') +
      '</div>' + renderLogGroups(dayLogs, true);
  }

  const hm = nutrientHeatmap(S.data.logs, targets, 30);
  let grid = '<div class="hm"><div></div>';
  for (let c = 0; c < 30; c++) grid += '<div></div>';
  LOWER_NUTRIENTS.forEach((key, ri) => {
    grid += '<div class="rl">' + MICRO_META[key].label.replace('维生素 ', '维') + '</div>';
    for (let c = 0; c < 30; c++) {
      const row = hm[c];
      const v = row.cells[ri];
      let cls = '';
      if (!row.has) cls = 'none';
      else if (v >= 0.8) cls = 'l4';
      else if (v >= 0.5) cls = 'l3';
      else if (v > 0.05) cls = 'l2';
      grid += '<div class="cell ' + cls + '" title="' + row.date + ' · ' + MICRO_META[key].label + ' ' + Math.round(v * 100) + '%"></div>';
    }
  });
  grid += '</div>';

  const foods = topFoods(S.data.logs, 8);
  const streak = streakDays(S.data.logs);

  return '<div class="card">' +
      '<div class="card-title">最近 14 天</div>' +
      '<div class="dates">' + dates + '</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-title">' + S.histDate + ' ' + weekdayCN(S.histDate) + '</div>' + detail +
    '</div>' +
    '<div class="card">' +
      '<div class="card-title">30 天营养达成 <span class="tag">每格 = 当天达成率</span></div>' +
      grid +
      '<div class="hm-legend">低 <i style="background:#f6e3c4"></i><i style="background:#d8e9cf"></i>' +
      '<i style="background:#a9d3b8"></i><i style="background:#3d9963"></i> 达标 · 灰色 = 未记录</div>' +
    '</div>' +
    '<div class="card">' +
      '<div class="card-title">常吃食材 <span class="tag">连续记录 ' + streak + ' 天</span></div>' +
      (foods.length ? foods.map(f =>
        '<div class="row-item"><div><div class="t">' + esc(f.name) + '</div>' +
        '<div class="d">' + (FOOD_MAP[f.name] ? FOOD_MAP[f.name].cat : '') + '</div></div>' +
        '<div class="r">' + f.grams + ' g</div></div>').join('') :
        '<div class="empty"><b>还没有数据</b>记录几天后这里会长出你的饮食画像</div>') +
    '</div>';
}

/* ---------------- 我的 ---------------- */
function viewMe() {
  const p = S.data.profile;
  const t = computeTargets(p);
  const stage = STAGES.find(s => s.key === t.stage) || STAGES[2];
  const goalLabel = { lose: '减脂', maintain: '维持', gain: '增肌' }[p.goal] || '维持';
  const condLabels = (p.conditions || []).map(k => (CONDITIONS.find(c => c.key === k) || {}).label).filter(Boolean);

  const condChips = CONDITIONS.map(c =>
    '<button class="chip ' + ((p.conditions || []).indexOf(c.key) >= 0 ? 'on-warn' : '') +
    '" data-act="tg-cond" data-v="' + c.key + '">' + c.label + '</button>'
  ).join('');

  const allergyChips = Object.keys(ALLERGENS).map(k =>
    '<button class="chip ' + ((p.allergies || []).indexOf(k) >= 0 ? 'on' : '') + '" data-act="tg-allergy" data-v="' + k + '">' + k + '</button>'
  ).join('');

  const meatChips = Object.keys(MEAT_GROUPS).map(k =>
    '<button class="chip ' + ((p.meatDislikes || []).indexOf(k) >= 0 ? 'on' : '') + '" data-act="tg-meat" data-v="' + k + '">不吃' + k + '</button>'
  ).join('');

  const likeChips = TASTE_DIMS.map(d =>
    '<button class="chip ' + ((p.likes || []).indexOf(d.key) >= 0 ? 'on-green' : '') + '" data-act="tg-like" data-v="' + d.key + '">' + d.label + '</button>'
  ).join('');

  const pantryFoods = ['鸡蛋', '番茄', '鸡胸肉', '牛奶', '豆腐(北)', '西兰花', '米饭', '面条',
    '燕麦片', '土豆', '胡萝卜', '虾', '牛肉(瘦)', '猪里脊', '菠菜', '甜椒', '菜心', '芦笋'].filter(f => FOOD_MAP[f]);
  const pantryChips = pantryFoods.map(f =>
    '<button class="chip ' + (S.data.pantry.indexOf(f) >= 0 ? 'on-green' : '') + '" data-act="tg-pantry" data-v="' + esc(f) + '">' + esc(f) + '</button>'
  ).join('');

  const notes = t.notes.length
    ? t.notes.map(n => '<div class="hint" style="margin-top:6px">· ' + esc(n) + '</div>').join('')
    : '<div class="hint">按 Mifflin-St Jeor 推算基础代谢，再乘活动系数。</div>';

  return '<div class="card">' +
      '<div class="profile-head">' +
        '<div class="profile-avatar">' + esc((S.user.name || '智').slice(0, 1).toUpperCase()) + '</div>' +
        '<div><div class="profile-name">' + esc(S.user.name) + '</div>' +
        '<div class="profile-meta">' + stage.label + ' · ' + t.age + ' 岁 · ' + t.height + ' cm · ' + t.weight + ' kg · ' + goalLabel +
        (p.training && p.training !== 'none'
          ? ' · ' + (TRAINING.find(x => x.key === p.training) || {}).label
          : '') +
        (condLabels.length ? ' · ' + condLabels.length + ' 项基础疾病' : '') + '</div></div>' +
        '<div class="spacer"></div>' +
        '<button class="btn sm" data-act="wizard">编辑</button>' +
      '</div>' +
      '<div class="stat-grid">' +
        stat('目标热量', t.kcal, 'kcal') +
        stat('蛋白质', t.protein, 'g') +
        stat('碳水', t.carb, 'g') +
        stat('脂肪', t.fat, 'g') +
      '</div>' + notes +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">基础疾病 <span class="tag">影响目标与筛选</span></div>' +
      '<div class="chips">' + condChips + '</div>' +
      '<div class="hint">勾选后会立刻改变营养目标、每餐钠钾上限和菜品筛选——不是标签，是算进去的。</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">忌口与过敏 <span class="tag">命中直接排除</span></div>' +
      '<div class="field"><label>过敏原</label><div class="chips">' + allergyChips + '</div></div>' +
      '<div class="field" style="margin-bottom:0"><label>不吃的肉</label><div class="chips">' + meatChips + '</div></div>' +
      '<div class="hint">含酱油的菜不会因为「大豆」被排除，只有明确的豆制品原料才算。这是有意的取舍。</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">口味偏好 <span class="tag">只作冷启动</span></div>' +
      '<div class="chips">' + likeChips + '</div>' +
      '<div class="hint">勾选只给一个初始先验，之后系统用你实际的选择覆盖它。</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">家里有什么 <span class="tag">优先推荐</span></div>' +
      '<div class="chips">' + pantryChips + '</div>' +
      '<div class="hint">勾上的食材会优先出现在餐单里，采购清单也会自动扣掉。</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">系统学到的口味 <span class="tag">记录越多越准</span></div>' +
      '<div class="radar-wrap"><canvas id="radar" width="150" height="150"></canvas>' +
        '<div class="taste-legend" id="tasteLegend"></div></div>' +
      '<div class="hint">记下 +1、换一道 −0.55、收藏 +1.4，按天衰减 3%。刻度是相对你自己的均值：' +
      '50 是平均水平，100 是最常选的一路。</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-title">数据</div>' +
      '<div class="row-item"><div><div class="t">导出备份</div><div class="d">下载 JSON，含档案、记录与餐单</div></div>' +
        '<button class="btn sm" data-act="export">导出</button></div>' +
      '<div class="row-item"><div><div class="t">清空记录</div><div class="d">保留账号与档案，只删吃过的</div></div>' +
        '<button class="btn sm danger" data-act="clear-logs">清空</button></div>' +
      '<div class="row-item"><div><div class="t">退出登录</div><div class="d">数据留在本机，下次还能进来</div></div>' +
        '<button class="btn sm" data-act="logout">退出</button></div>' +
    '</div>' +
    '<p class="foot-note">菜品照片由 AI 生成，只作外观示意；营养数值按食材克重折算，供参考，不作为医学建议。</p>';
}

function stat(k, v, unit) {
  return '<div class="stat"><div class="k">' + k + '</div><div class="v">' + v +
    (unit ? '<small>' + unit + '</small>' : '') + '</div></div>';
}

/* ---------------- 雷达图 ---------------- */
function drawRadar() {
  const cv = $('#radar');
  if (!cv) return;
  const taste = tasteProfile(S.data.signals, S.data.profile.likes);
  const legend = $('#tasteLegend');
  if (legend) {
    legend.innerHTML = TASTE_DIMS.map(d => {
      const v = (taste[d.key].score + 1) / 2;
      return '<div class="it"><span style="width:34px">' + d.label + '</span>' +
        '<span class="bar"><i style="width:' + (v * 100).toFixed(0) + '%"></i></span>' +
        '<em>' + Math.round(v * 100) + '</em></div>';
    }).join('');
  }

  const size = 150;
  const dpr = window.devicePixelRatio || 1;
  cv.width = size * dpr; cv.height = size * dpr;
  cv.style.width = size + 'px'; cv.style.height = size + 'px';
  const c = cv.getContext ? cv.getContext('2d') : null;
  if (!c) return;
  if (c.setTransform) c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, size, size);

  const cx = size / 2, cy = size / 2, R = 52;
  const n = TASTE_DIMS.length;

  for (let ring = 1; ring <= 3; ring++) {
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / n;
      const r = R * ring / 3;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.closePath();
    c.strokeStyle = ring === 3 ? '#dfe3d8' : '#eef0ea';
    c.lineWidth = 1;
    c.stroke();
  }

  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    c.strokeStyle = '#eef0ea';
    c.stroke();
  }

  c.beginPath();
  TASTE_DIMS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const v = Math.max(0.04, (taste[d.key].score + 1) / 2);
    const x = cx + Math.cos(a) * R * v, y = cy + Math.sin(a) * R * v;
    i ? c.lineTo(x, y) : c.moveTo(x, y);
  });
  c.closePath();
  c.fillStyle = 'rgba(44,122,76,.15)';
  c.fill();
  c.strokeStyle = '#2c7a4c';
  c.lineWidth = 1.6;
  c.stroke();

  TASTE_DIMS.forEach((d, i) => {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n;
    const v = Math.max(0.04, (taste[d.key].score + 1) / 2);
    const x = cx + Math.cos(a) * R * v, y = cy + Math.sin(a) * R * v;
    c.beginPath();
    c.arc(x, y, 2.6, 0, Math.PI * 2);
    c.fillStyle = '#2c7a4c';
    c.fill();
  });
}

/* ---------------- 菜品详情 ---------------- */
function openDishSheet(dishId, opts) {
  const d = DISH_MAP[dishId];
  if (!d) return;
  const o = opts || {};
  const n = dishNutri(d);
  const m = dishMeta(d);
  const p = o.portions || 1;
  S.sheet = { type: 'dish', dishId, slot: o.slot || S.slot, portions: p, itemIndex: o.itemIndex };

  const ctx = buildCtx();
  let reasons = o.reasons;
  if (!reasons) {
    const res = scoreDish(d, Object.assign({}, ctx, { slotId: S.sheet.slot, exclude: new Set() }));
    reasons = buildReasons(res, Object.assign({}, ctx, { slotId: S.sheet.slot }));
  }

  const tags = d[2].map(t => '<span class="chip" style="padding:3px 9px;font-size:11px">' + esc(t) + '</span>').join('');
  const info = d[9] || null;
  const isBuy = !!(info && info.kind === 'buy');
  const slotName = o.slotName || (MEAL_SLOTS.find(s => s.id === S.sheet.slot) || {}).name || '';

  let html = ArtKit.heroCard(d) +
    '<div style="height:14px"></div>' +
    '<h3>' + esc(d[1]) + '</h3>' +
    '<div class="sub">' + (isBuy
      ? '<span class="buy-sub">即食 · ' + esc(info.where) + ' · 约 ¥' + info.price + '</span> · ' + r0(n.kcal * p) + ' kcal'
      : d[3] + ' 分钟 · ' + slotName + ' · ' + r0(n.kcal * p) + ' kcal') + '</div>' +
    '<div class="chips" style="margin-bottom:16px">' + tags +
      (m.purine === 2 ? '<span class="chip on-warn" style="padding:3px 9px;font-size:11px">高嘌呤</span>' : '') +
      (m.gi === 2 ? '<span class="chip on-warn" style="padding:3px 9px;font-size:11px">高升糖</span>' : '') +
    '</div>' +

    '<div class="stat-grid" style="margin-bottom:18px">' +
      stat('热量', r0(n.kcal * p), 'kcal') +
      stat('蛋白质', r1(n.protein * p), 'g') +
      stat('纤维', r1(n.fiber * p), 'g') +
      stat('钠', r0(n.na * p), 'mg') +
    '</div>';

  /* 即食类先告诉你在哪买、大概多少钱；自己做的才讲步骤 */
  if (isBuy) {
    html += '<div class="buy-box">' +
      '<div class="buy-row"><span>在哪买</span><b>' + esc(info.where) + '</b></div>' +
      '<div class="buy-row"><span>大概价格</span><b>¥' + info.price + '</b></div>' +
      '<div class="buy-row"><span>要不要开火</span><b>不用，直接吃</b></div>' +
      '</div>';
  }

  /* 做法 */
  html += '<div class="card-title" style="margin-bottom:10px">' +
    (isBuy ? '怎么买、怎么吃' : '做法') +
    ' <span class="tag">' + d[6].length + ' 步</span></div>' +
    '<ol class="steps">' + d[6].map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<div class="notice" style="margin-top:12px">要领：' + esc(d[5]) + '</div>';

  /* 食材 */
  const drop = (S.data.profile.meatDislikes || []);
  html += '<div style="height:18px"></div><div class="card-title" style="margin-bottom:10px">食材 <span class="tag">按 1 份</span></div>' +
    '<div class="ing-list">' + d[4].map(([name, g]) => {
      const em = (typeof FOOD_EMOJI !== 'undefined' && FOOD_EMOJI[name]) || '';
      return '<span class="ing">' + (em ? '<i class="iem">' + em + '</i>' : ArtKit.foodDot(name, 15)) +
        esc(name) + ' <b>' + Math.round(g * p) + 'g</b></span>';
    }).join('') + '</div>';

  /* 为什么 */
  if (reasons && reasons.length) {
    html += '<div style="height:18px"></div><div class="card-title" style="margin-bottom:10px">为什么推荐它</div>' +
      reasons.map(r => '<div class="dish-reason" style="font-size:12.6px;white-space:normal;margin-bottom:6px">· ' + esc(r) + '</div>').join('');
  }

  /* 份量 + 动作 */
  const portions = [0.5, 1, 1.5, 2];
  html += '<div style="height:18px"></div>' +
    '<div class="field"><label>吃几份</label><div class="portion-row">' +
      portions.map(v => '<button class="' + (v === p ? 'on' : '') + '" data-act="portion" data-v="' + v + '">' +
        (v === 0.5 ? '半份' : v === 1 ? '一份' : v === 1.5 ? '一份半' : '两份') + '</button>').join('') +
    '</div></div>' +
    '<div style="font-size:12.4px;color:var(--ink-2);margin-bottom:14px" id="portionPreview">' +
      '将记录 ' + r0(n.kcal * p) + ' kcal · 蛋白 ' + r1(n.protein * p) + ' g</div>' +
    '<button class="btn primary block" data-act="confirm-dish" data-v="' + dishId + '">记下这一份</button>' +
    '<div style="height:8px"></div>' +
    '<button class="btn block" data-act="close">取消</button>';

  openSheet(html);
}

/* ---------------- 食材弹层 ---------------- */
function openFoodSheet(name) {
  const f = FOOD_MAP[name];
  if (!f) return;
  openSheet('<h3>' + esc(name) + '</h3>' +
    '<div class="sub">每 100 g：' + f.kcal + ' kcal · 蛋白 ' + f.protein + ' g · 纤维 ' + f.fiber + ' g</div>' +
    '<div class="field"><label>吃了多少克</label>' +
      '<input type="number" id="foodGrams" value="100" min="1" max="2000"></div>' +
    '<button class="btn primary block" data-act="confirm-food" data-n="' + esc(name) + '">记下</button>' +
    '<div style="height:8px"></div><button class="btn block" data-act="close">取消</button>');
}

/* ---------------- 一周菜单 ---------------- */
function openWeekSheet() {
  const ctx = buildCtx();
  const plan = planWeek(ctx, 7);
  const shop = shoppingList(plan, S.data.pantry);

  const rows = plan.map(row => {
    const dd = new Date(row.date + 'T00:00:00');
    return '<tr><td class="d">' + (dd.getMonth() + 1) + '/' + dd.getDate() + '<br>' + weekdayCN(row.date) + '</td>' +
      '<td>' + row.slots.map(s => {
        const slotName = (MEAL_SLOTS.find(m => m.id === s.slotId) || {}).name;
        return '<div style="margin-bottom:3px"><span style="color:var(--ink-3);font-size:11px">' + slotName + '</span> ' +
          esc(s.items.map(i => DISH_MAP[i.dishId][1]).join(' + ')) + '</div>';
      }).join('') + '</td></tr>';
  }).join('');

  const shopHtml = shop.map(g =>
    '<div style="margin-bottom:12px"><div style="font-size:11.5px;color:var(--ink-3);margin-bottom:6px">' + g.cat + '</div>' +
    '<div class="ing-list">' + g.items.map(i => '<span class="ing">' + esc(i.name) + ' <b>' + i.grams + 'g</b></span>').join('') +
    '</div></div>'
  ).join('') || '<div class="empty">清单空了——家里什么都有</div>';

  openSheet('<h3>这一周吃什么</h3>' +
    '<div class="sub">按你的缺口、口味和时长排的，21 餐里尽量不重复主食材</div>' +
    '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12.5px">' + rows + '</table></div>' +
    '<div class="divider"></div>' +
    '<div class="card-title">采购清单 <span class="tag">已扣掉家里有的</span></div>' +
    shopHtml +
    '<button class="btn block" data-act="close">收起</button>');
}

/* ---------------- 建档向导 ---------------- */
function openWizard(step) {
  const p = S.data.profile;
  S.wiz.step = step || 1;
  S.wiz.draft = {
    sex: p.sex, age: p.age, height: p.height, weight: p.weight,
    stage: p.stage || stageFromAge(p.age), special: p.special || 'none',
    activity: p.activity, goal: p.goal, cookTime: p.cookTime,
    training: p.training || 'none',
    conditions: (p.conditions || []).slice(),
    allergies: (p.allergies || []).slice(),
    meatDislikes: (p.meatDislikes || []).slice(),
    likes: (p.likes || []).slice()
  };
  renderWizard();
}

function collectWizard() {
  const w = S.wiz.draft;
  if (!w) return;
  const age = $('#wAge'), h = $('#wHeight'), wt = $('#wWeight'), act = $('#wAct');
  if (age) w.age = +age.value || w.age;
  if (h) w.height = +h.value || w.height;
  if (wt) w.weight = +wt.value || w.weight;
  if (act) w.activity = act.value;
}

function renderWizard() {
  const w = S.wiz.draft;
  const step = S.wiz.step;
  const dots = '<div class="wiz-dots">' + [1, 2, 3].map(i =>
    '<i class="' + (i <= step ? 'on' : '') + '"></i>').join('') + '</div>' +
    '<div class="wiz-step">' + step + ' / 3</div>';

  let body = '';

  if (step === 1) {
    body = '<div class="wiz-title">先认识一下你</div>' +
      '<div class="wiz-sub">年龄和体型决定热量与蛋白，人群分期决定钙铁锌的基准。</div>' +
      '<div class="field"><label>生理性别</label><div class="seg">' +
        '<button class="' + (w.sex === 'male' ? 'on' : '') + '" data-act="w-sex" data-v="male">男</button>' +
        '<button class="' + (w.sex === 'female' ? 'on' : '') + '" data-act="w-sex" data-v="female">女</button>' +
      '</div></div>' +
      '<div class="field"><label>年龄段</label><div class="chips">' +
        STAGES.map(s => '<button class="chip ' + (w.stage === s.key ? 'on' : '') + '" data-act="w-stage" data-v="' + s.key + '">' +
          s.label + '<span style="opacity:.6;font-size:11px"> ' + s.range + '</span></button>').join('') +
      '</div></div>' +
      '<div style="display:flex;gap:10px">' +
        '<div class="field" style="flex:1"><label>年龄</label>' +
          '<input type="number" id="wAge" value="' + w.age + '" min="3" max="100"></div>' +
        '<div class="field" style="flex:1"><label>身高 cm</label>' +
          '<input type="number" id="wHeight" value="' + w.height + '" min="80" max="220"></div>' +
        '<div class="field" style="flex:1"><label>体重 kg</label>' +
          '<input type="number" id="wWeight" value="' + w.weight + '" min="10" max="200"></div>' +
      '</div>' +
      (w.sex === 'female'
        ? '<div class="field"><label>特殊阶段</label><div class="seg">' +
            SPECIAL_STAGES.map(s => '<button class="' + (w.special === s.key ? 'on' : '') + '" data-act="w-special" data-v="' + s.key + '">' + s.label + '</button>').join('') +
          '</div></div>'
        : '');
  } else if (step === 2) {
    body = '<div class="wiz-title">你的目标</div>' +
      '<div class="wiz-sub">同一个人，减脂和增肌的蛋白能差 40 g。做饭时间决定推不推快手菜。</div>' +
      '<div class="field"><label>日常活动量</label><select id="wAct">' +
        ACTIVITY.map(a => '<option value="' + a.key + '" ' + (w.activity === a.key ? 'selected' : '') + '>' +
          a.label + ' · ' + a.desc + '</option>').join('') + '</select></div>' +
      '<div class="field"><label>目标</label><div class="seg">' +
        [['lose', '减脂'], ['maintain', '维持'], ['gain', '增肌']].map(([k, l]) =>
          '<button class="' + (w.goal === k ? 'on' : '') + '" data-act="w-goal" data-v="' + k + '">' + l + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>规律训练</label><div class="seg">' +
        TRAINING.map(t => '<button class="' + (w.training === t.key ? 'on' : '') + '" data-act="w-train" data-v="' + t.key + '">' + t.label + '</button>').join('') +
      '</div></div>' +
      '<div class="wiz-hint">练得越多，蛋白给得越高：不练按 1.2–1.5，每周三次以上 +0.3 g/kg，主食比例也会抬。有肾病时以肾病上限为准。</div>' +
      '<div class="field"><label>愿意花在做饭上的时间</label><div class="seg">' +
        [[15, '15 分'], [25, '25 分'], [40, '40 分'], [60, '不赶时间']].map(([v, l]) =>
          '<button class="' + (+w.cookTime === v ? 'on' : '') + '" data-act="w-cook" data-v="' + v + '">' + l + '</button>').join('') +
      '</div></div>';
  } else {
    body = '<div class="wiz-title">身体状况</div>' +
      '<div class="wiz-sub">这一步不是打标签——高血压会把钠上限收到 1500 mg，痛风会直接剔除高嘌呤食材。</div>' +
      '<div class="field"><label>基础疾病（可多选）</label><div class="chips">' +
        CONDITIONS.map(c => '<button class="chip ' + (w.conditions.indexOf(c.key) >= 0 ? 'on-warn' : '') +
          '" data-act="w-cond" data-v="' + c.key + '">' + c.label + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>过敏原</label><div class="chips">' +
        Object.keys(ALLERGENS).map(k => '<button class="chip ' + (w.allergies.indexOf(k) >= 0 ? 'on' : '') +
          '" data-act="w-allergy" data-v="' + k + '">' + k + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>不吃的肉</label><div class="chips">' +
        Object.keys(MEAT_GROUPS).map(k => '<button class="chip ' + (w.meatDislikes.indexOf(k) >= 0 ? 'on' : '') +
          '" data-act="w-meat" data-v="' + k + '">不吃' + k + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>口味偏好</label><div class="chips">' +
        TASTE_DIMS.map(d => '<button class="chip ' + (w.likes.indexOf(d.key) >= 0 ? 'on-green' : '') +
          '" data-act="w-like" data-v="' + d.key + '">' + d.label + '</button>').join('') +
      '</div></div>';
  }

  const next = step < 3
    ? '<button class="btn primary block" data-act="w-next">下一步</button>'
    : '<button class="btn primary block" data-act="w-finish">完成，给我排今天的餐单</button>';

  openSheet('<div class="wiz-head">' + dots + '</div>' + body +
    '<div style="height:6px"></div>' + next +
    (step > 1 ? '<div style="height:8px"></div><button class="btn block" data-act="w-back">上一步</button>' : '') +
    (step < 3 ? '<div style="text-align:center;margin-top:12px"><button class="mini-btn" data-act="w-skip">跳过，用默认设置</button></div>' : ''));
}

function finishWizard() {
  const w = S.wiz.draft;
  const p = S.data.profile;
  p.sex = w.sex; p.age = w.age; p.height = w.height; p.weight = w.weight;
  p.stage = w.stage || stageFromAge(w.age);
  p.special = w.sex === 'female' ? w.special : 'none';
  p.activity = w.activity; p.goal = w.goal; p.cookTime = w.cookTime;
  p.training = w.training || 'none';
  p.conditions = w.conditions; p.allergies = w.allergies;
  p.meatDislikes = w.meatDislikes; p.likes = w.likes;
  p.onboarded = true;

  if (!(p.age >= 3 && p.age <= 100)) p.age = 30;
  if (!(p.height >= 80 && p.height <= 220)) p.height = 170;
  if (!(p.weight >= 10 && p.weight <= 200)) p.weight = 60;

  save();
  ensurePlan(true);
  closeSheet();
  S.wiz.draft = null;
  S.tab = 'today';
  renderAll();
  toast('档案已保存，餐单按新目标重排');
}

/* ---------------- 事件 ---------------- */
document.addEventListener('click', e => {
  const tabEl = e.target.closest('[data-tab]');
  if (tabEl) {
    S.tab = tabEl.dataset.tab;
    renderAll();
    window.scrollTo(0, 0);
    return;
  }

  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const v = el.dataset.v;

  /* 点遮罩关闭，但点卡片内不算 */
  if (act === 'mask') {
    if (e.target.closest('.sheet')) return;
    closeSheet();
    return;
  }

  switch (act) {
    case 'tab':
      S.tab = v;
      renderAll();
      break;

    case 'slot':
      S.slot = v;
      renderAll();
      break;

    case 'cat':
      S.cat = v;
      S.q = '';
      renderAll();
      break;

    case 'kind':
      S.kind = v;
      renderAll();
      break;

    /* ---- 餐单 ---- */
    case 'eat': {
      const slotId = el.dataset.slot;
      const idx = +el.dataset.i;
      const si = planSlotIndex(slotId);
      if (si < 0) return;
      const item = S.data.plan.slots[si].items[idx];
      if (!item || item.done) return;
      const entry = addDishLog(item.dishId, item.portions || 1, slotId, 'plan');
      item.done = true;
      item.logId = entry.id;
      save();
      toast('已记下 ' + DISH_MAP[item.dishId][1]);
      renderAll();
      break;
    }

    case 'undo':
      removeLog(v);
      break;

    case 'eat-all': {
      const plan = S.data.plan;
      let n = 0;
      plan.slots.forEach(s => s.items.forEach(it => {
        if (it.done) return;
        const entry = addDishLog(it.dishId, it.portions || 1, s.id, 'plan');
        it.done = true;
        it.logId = entry.id;
        n++;
      }));
      save();
      toast(n ? '已记下 ' + n + ' 道' : '都已经记过了');
      renderAll();
      break;
    }

    case 'swap-meal': {
      const ctx = buildCtx();
      const si = planSlotIndex(v);
      if (si < 0) return;
      const cur = S.data.plan.slots[si];
      const ex = new Set(cur.items.map(i => i.dishId));
      S.data.signals.push({ dishId: cur.items[0] ? cur.items[0].dishId : 0, type: 'swap', date: todayStr(), ts: Date.now() });
      const fresh = planSlot(ctx, v, ex, null);
      if (fresh.items.length) {
        S.data.plan.slots[si] = fresh;
        save();
        toast('这餐换好了');
      } else {
        toast('没有别的组合了');
      }
      renderAll();
      break;
    }

    case 'replan': {
      ensurePlan(true);
      renderAll();
      toast('餐单重排了');
      break;
    }

    /* ---- 详情 ---- */
    case 'detail':
      openDishSheet(+v, {});
      break;

    case 'portion': {
      if (!S.sheet) return;
      S.sheet.portions = +v;
      const row = el.parentElement;
      Array.from(row.children).forEach(c => c.classList.remove('on'));
      el.classList.add('on');
      const d = DISH_MAP[S.sheet.dishId];
      const n = dishNutri(d);
      const pv = $('#portionPreview');
      if (pv) pv.textContent = '将记录 ' + r0(n.kcal * (+v)) + ' kcal · 蛋白 ' + r1(n.protein * (+v)) + ' g';
      break;
    }

    case 'confirm-dish': {
      const id = +v;
      const p = (S.sheet && S.sheet.portions) || 1;
      const slot = (S.sheet && S.sheet.slot) || S.slot;
      const entry = addDishLog(id, p, slot, 'manual');
      closeSheet();
      if (entry) toast('已记下 ' + DISH_MAP[id][1]);
      renderAll();
      break;
    }

    case 'eat-one': {
      const entry = addDishLog(+v, 1, S.slot, 'manual');
      if (entry) toast('已记下 ' + DISH_MAP[+v][1]);
      renderAll();
      break;
    }

    case 'pick-food':
      openFoodSheet(v);
      break;

    case 'confirm-food': {
      const name = el.dataset.n;
      const grams = +($('#foodGrams') ? $('#foodGrams').value : 100);
      if (!(grams > 0) || grams > 2000) { toast('克数看着不太对'); return; }
      closeSheet();
      addFoodLog(name, grams);
      break;
    }

    case 'del-log':
      removeLog(v);
      break;

    case 'hist-date':
      S.histDate = v;
      renderAll();
      break;

    /* ---- 我的 ---- */
    case 'tg-cond': {
      toggleIn(S.data.profile.conditions, v);
      save();
      ensurePlan(true);
      renderAll();
      toast('目标与餐单已按新状况重算');
      break;
    }
    case 'tg-allergy':
      toggleIn(S.data.profile.allergies, v);
      save();
      ensurePlan(true);
      renderAll();
      break;
    case 'tg-meat':
      toggleIn(S.data.profile.meatDislikes, v);
      save();
      ensurePlan(true);
      renderAll();
      break;
    case 'tg-like':
      toggleIn(S.data.profile.likes, v);
      save();
      renderAll();
      break;
    case 'tg-pantry':
      toggleIn(S.data.pantry, v);
      save();
      renderAll();
      break;

    case 'wizard': openWizard(1); break;

    /* ---- 向导 ---- */
    case 'w-sex': collectWizard(); S.wiz.draft.sex = v; renderWizard(); break;
    case 'w-stage': collectWizard(); S.wiz.draft.stage = v; renderWizard(); break;
    case 'w-special': collectWizard(); S.wiz.draft.special = v; renderWizard(); break;
    case 'w-goal': collectWizard(); S.wiz.draft.goal = v; renderWizard(); break;
    case 'w-train': collectWizard(); S.wiz.draft.training = v; renderWizard(); break;
    case 'w-cook': collectWizard(); S.wiz.draft.cookTime = +v; renderWizard(); break;
    case 'w-cond': collectWizard(); toggleIn(S.wiz.draft.conditions, v); renderWizard(); break;
    case 'w-allergy': collectWizard(); toggleIn(S.wiz.draft.allergies, v); renderWizard(); break;
    case 'w-meat': collectWizard(); toggleIn(S.wiz.draft.meatDislikes, v); renderWizard(); break;
    case 'w-like': collectWizard(); toggleIn(S.wiz.draft.likes, v); renderWizard(); break;
    case 'w-next': collectWizard(); S.wiz.step = Math.min(3, S.wiz.step + 1); renderWizard(); break;
    case 'w-back': collectWizard(); S.wiz.step = Math.max(1, S.wiz.step - 1); renderWizard(); break;
    case 'w-skip': S.wiz.step = 3; renderWizard(); break;
    case 'w-finish': collectWizard(); finishWizard(); break;

    case 'week': openWeekSheet(); break;

    case 'export': exportData(); break;

    case 'clear-logs':
      if (confirm('清空所有饮食记录？档案和偏好会保留，但记录无法恢复。')) {
        S.data.logs = [];
        S.data.signals = [];
        if (S.data.plan) S.data.plan.slots.forEach(s => s.items.forEach(i => { i.done = false; i.logId = null; }));
        save();
        renderAll();
        toast('记录已清空');
      }
      break;

    case 'logout': logout(); break;

    case 'close': closeSheet(); break;
    case 'mask': break;
  }
});

function toggleIn(arr, v) {
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
  else arr.push(v);
}

/* 搜索：只重绘列表，保住焦点 */
document.addEventListener('input', e => {
  if (e.target.id === 'searchInput') {
    S.q = e.target.value;
    const box = $('#logList');
    if (box) box.innerHTML = logListHtml();
  }
});

/* ---------------- 导出 ---------------- */
function exportData() {
  const payload = {
    app: '智食 SmartDiet',
    version: 2,
    exportedAt: new Date().toISOString(),
    user: { name: S.user.name },
    data: S.data
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '智食备份-' + todayStr() + '.json';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast('已导出');
}

/* ---------------- 启动 ---------------- */
(function boot() {
  $('#authSubmit').addEventListener('click', doAuth);
  $('#authSwitch').addEventListener('click', () => showLogin(S.authMode === 'login' ? 'register' : 'login'));
  $('#authPass').addEventListener('keydown', e => { if (e.key === 'Enter') doAuth(); });
  $('#authName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#authPass').focus(); });

  if (!lsSet('zs_probe', '1')) {
    showLogin('login');
    $('#authErr').textContent =
      '这个环境禁用了本地存储，数据存不下来。用本地服务器打开即可（在项目目录执行 python -m http.server 8000）。';
    return;
  }
  lsDel('zs_probe');

  const sid = lsGet(K_SESSION);
  const users = readJSON(K_USERS, []);
  const u = sid ? users.find(x => x.id === sid) : null;

  if (u) {
    S.user = u;
    S.data = loadUserData(u.id);
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    if (!S.data.profile.onboarded) S.tab = 'me';
    renderAll();
  } else {
    showLogin('login');
  }
})();
