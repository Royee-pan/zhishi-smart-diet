/* ============================================================
   智食 SmartDiet · 推荐引擎
   ------------------------------------------------------------
   三件事：
   1) 算目标：人群分期 + 基础疾病 → 热量/三大营养素/微量/上限
   2) 算缺口：今天差多少 + 近 7 天趋势
   3) 排餐单：早 2 / 午 3 / 晚 3 / 加 1，按角色搭配，边排边扣缺口
   ============================================================ */

const FOOD_MAP = {};
FOODS.forEach(row => {
  const o = {};
  FOOD_SCHEMA.forEach((k, i) => { o[k] = row[i]; });
  FOOD_MAP[o.name] = o;
});

const DISH_MAP = {};
DISHES.forEach(d => { DISH_MAP[d[0]] = d; });

/* ---------- 日期 ---------- */
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function dateStr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function todayStr() { return dateStr(new Date()); }
function addDays(str, n) {
  const d = new Date(str + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dateStr(d);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}
function weekdayCN(str) {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(str + 'T00:00:00').getDay()];
}

/* ---------- 营养折算 ---------- */
const NUTRI_KEYS = ['kcal', 'protein', 'carb', 'fat', 'fiber', 'ca', 'fe', 'zn', 'va', 'vc', 'b1', 'b2', 'k', 'na'];

function emptyNutri() {
  const o = {};
  NUTRI_KEYS.forEach(k => { o[k] = 0; });
  return o;
}

function addNutri(acc, f, grams) {
  const r = grams / 100;
  NUTRI_KEYS.forEach(k => { acc[k] += (f[k] || 0) * r; });
  return acc;
}

const _nutriCache = new Map();
function dishNutri(dish) {
  const id = dish[0];
  if (_nutriCache.has(id)) return _nutriCache.get(id);
  const acc = emptyNutri();
  dish[4].forEach(([name, g]) => {
    const f = FOOD_MAP[name];
    if (f) addNutri(acc, f, g);
  });
  _nutriCache.set(id, acc);
  return acc;
}

function scaledNutri(dish, portions) {
  const base = dishNutri(dish);
  const o = {};
  NUTRI_KEYS.forEach(k => { o[k] = base[k] * portions; });
  return o;
}

/* 一道菜是「自己做」还是「买来就吃」 */
function dishKind(dish) {
  const o = dish[9];
  return (o && o.kind) || 'cook';
}

function dishBuyInfo(dish) {
  const o = dish[9];
  return o && o.kind === 'buy' ? o : null;
}

/* ---------- 菜品属性：嘌呤 / 升糖 / 用油 / 软烂 ---------- */
const _metaCache = new Map();
function dishMeta(dish) {
  const id = dish[0];
  if (_metaCache.has(id)) return _metaCache.get(id);

  let purine = 0, gi = 0, oil = 0, kHigh = 0;
  dish[4].forEach(([name, g]) => {
    if (PURINE_HIGH.indexOf(name) >= 0) purine = Math.max(purine, 2);
    else if (PURINE_MID.indexOf(name) >= 0) purine = Math.max(purine, 1);
    if (GI_HIGH.indexOf(name) >= 0 && g >= 40) gi = Math.max(gi, 2);
    else if (GI_MID.indexOf(name) >= 0 && g >= 60) gi = Math.max(gi, 1);
    if (POTASSIUM_HIGH.indexOf(name) >= 0 && g >= 40) kHigh = 1;
    if (name === '食用油' || name === '橄榄油') oil += g;
  });

  const n = dishNutri(dish);
  const soft = (dish[2].indexOf('汤羹') >= 0) || /粥|羹|蒸蛋|豆腐|泥|烂糊/.test(dish[1]);
  const meta = {
    purine, gi, oil, kHigh, soft,
    na: n.na, saltish: n.na > 700,
    fiber: n.fiber,
    fatRatio: n.kcal > 0 ? (n.fat * 9) / n.kcal : 0
  };
  _metaCache.set(id, meta);
  return meta;
}

/* ---------- 人群分期 ---------- */
function stageFromAge(age) {
  const a = +age || 30;
  if (a < 12) return 'child';
  if (a < 18) return 'teen';
  if (a < 65) return 'adult';
  return 'senior';
}

const STAGE_MICRO = {
  child: { fiber: 15, ca: 1000, fe: 10, zn: 9, va: 600, vc: 60, b1: 0.9, b2: 0.9, k: 1600 },
  teen: { fiber: 25, ca: 1000, fe: 15, zn: 12, va: 800, vc: 100, b1: 1.2, b2: 1.3, k: 2000 },
  adultMale: { fiber: 25, ca: 800, fe: 12, zn: 12.5, va: 800, vc: 100, b1: 1.4, b2: 1.4, k: 2000 },
  adultFemale: { fiber: 25, ca: 800, fe: 20, zn: 7.5, va: 700, vc: 100, b1: 1.2, b2: 1.2, k: 2000 },
  senior: { fiber: 25, ca: 1000, fe: 12, zn: 11, va: 800, vc: 100, b1: 1.2, b2: 1.2, k: 2000 }
};

/* ---------- 基础疾病 → 营养规则 ---------- */
function conditionRules(profile) {
  const conds = (profile && profile.conditions) || [];
  const r = {
    naCap: 2000, kCap: null, proteinPerKg: null,
    carbShare: null, fatShare: null, fiberMin: null,
    lowPurine: false, lowGI: false, lowSalt: false,
    soft: false, lowFat: false, highK: false, lowK: false,
    boost: new Set(), avoid: new Set(), notes: []
  };

  if (conds.indexOf('hypertension') >= 0) {
    r.naCap = 1500; r.highK = true; r.lowSalt = true;
    ['芹菜', '菠菜', '番茄', '土豆', '香蕉', '海带(干)', '毛豆'].forEach(f => r.boost.add(f));
    r.notes.push('高血压：钠上限收到 1500 mg，优先高钾食材');
  }
  if (conds.indexOf('hyperlipidemia') >= 0) {
    r.fatShare = 0.22; r.lowFat = true;
    ['猪五花', '鸡翅', '鸭肉', '奶酪', '食用油', '花生', '核桃'].forEach(f => r.avoid.add(f));
    r.notes.push('高血脂：脂肪供能压到 22%，少肥肉与煎炸');
  }
  if (conds.indexOf('diabetes') >= 0) {
    r.lowGI = true; r.carbShare = 0.42; r.fiberMin = 28;
    r.notes.push('糖尿病：碳水供能 ≤ 42%，主食只推低升糖');
  }
  if (conds.indexOf('gout') >= 0) {
    r.lowPurine = true;
    PURINE_HIGH.forEach(f => r.avoid.add(f));
    r.notes.push('痛风：排除高嘌呤食材，中嘌呤菜品降权');
  }
  if (conds.indexOf('fattyLiver') >= 0) {
    r.lowFat = true; r.carbShare = 0.45;
    r.notes.push('脂肪肝：控总热量与精制碳水，少油');
  }
  if (conds.indexOf('ckd') >= 0) {
    r.proteinPerKg = 0.8; r.kCap = 2000; r.naCap = 1500; r.lowK = true; r.lowSalt = true;
    POTASSIUM_HIGH.forEach(f => r.avoid.add(f));
    r.notes.push('慢性肾病：蛋白降到 0.8 g/kg，钾限 2000 mg，钠限 1500 mg');
  }
  if (conds.indexOf('anemia') >= 0) {
    r.boost.add('猪肝'); r.boost.add('牛肉(瘦)'); r.boost.add('菠菜'); r.boost.add('豆皮');
    r.boost.add('甜椒'); r.boost.add('橙子'); r.boost.add('猕猴桃');
    r.notes.push('缺铁性贫血：铁目标上调，红肉与维 C 同餐');
  }
  if (conds.indexOf('osteoporosis') >= 0) {
    r.naCap = Math.min(r.naCap, 1800);
    ['牛奶', '无糖酸奶', '奶酪', '豆腐(北)', '豆腐(南)', '虾皮', '菜心', '油菜'].forEach(f => r.boost.add(f));
    r.notes.push('骨质疏松：钙目标 1000 mg，控钠减少钙流失');
  }
  if (conds.indexOf('constipation') >= 0) {
    r.fiberMin = 30;
    ['燕麦片', '糙米', '藜麦', '木耳(干)', '红薯', '西兰花', '火龙果'].forEach(f => r.boost.add(f));
    r.notes.push('便秘：纤维目标 30 g，多全谷与菌藻');
  }
  if (conds.indexOf('gastritis') >= 0) {
    r.soft = true; r.lowFat = true;
    r.notes.push('胃炎：偏好软烂少油，避开生冷与粗硬纤维');
  }
  return r;
}

/* ---------- 目标值 ---------- */
function computeTargets(profile) {
  const p = profile || {};
  const sex = p.sex === 'female' ? 'female' : 'male';
  const stage = p.stage || stageFromAge(p.age);
  const age = +p.age || (stage === 'child' ? 8 : stage === 'teen' ? 15 : stage === 'senior' ? 70 : 30);
  const w = +p.weight || (stage === 'child' ? 32 : 62);
  const h = +p.height || (stage === 'child' ? 138 : 170);
  const activity = ACTIVITY.find(a => a.key === p.activity) || ACTIVITY[1];
  const goal = p.goal || 'maintain';
  const special = p.special || 'none';
  const rules = conditionRules(p);

  const bmr = 10 * w + 6.25 * h - 5 * age + (sex === 'male' ? 5 : -161);
  let tdee = bmr * activity.pal;
  if (stage === 'child') tdee *= 1.12;
  if (stage === 'teen') tdee *= 1.06;

  let adj = goal === 'lose' ? -400 : goal === 'gain' ? 300 : 0;
  /* 儿童不主动限能量；老年减重更温和 */
  if (stage === 'child') adj = Math.max(0, adj);
  if (stage === 'senior') adj = Math.min(adj, 200);
  if (special === 'pregnant') adj += 300;
  if (special === 'lactating') adj += 500;

  const floor = stage === 'child' ? 1000 : stage === 'teen' ? 1400 : sex === 'male' ? 1500 : 1200;
  const kcal = Math.max(floor, Math.round(tdee + adj));

  /* 蛋白质 g/kg */
  let pk = goal === 'gain' ? 1.8 : goal === 'lose' ? 1.5 : 1.2;
  if (stage === 'child') pk = 1.5;
  if (stage === 'teen') pk = 1.5;
  if (stage === 'senior') pk = 1.2;

  /* 训练频次再叠一层：健身的人 1.2 g/kg 明显不够 */
  const train = (typeof TRAINING !== 'undefined' ? TRAINING : []).find(t => t.key === (p.training || 'none')) || { protein: 0, carb: 0 };
  pk += train.protein;

  /* 疾病上限最后覆盖：肾病该限就限，练得再狠也不加 */
  if (rules.proteinPerKg) pk = Math.min(pk, rules.proteinPerKg);
  let protein = Math.round(w * pk);
  if (special === 'pregnant') protein += 15;
  if (special === 'lactating') protein += 20;

  const fatShare = rules.fatShare || (stage === 'child' ? 0.30 : 0.27);
  const fat = Math.round(kcal * fatShare / 9);
  const carbShare = rules.carbShare || Math.min(0.58, 0.50 + train.carb);
  const carb = Math.max(50, Math.round(kcal * carbShare / 4));

  const base = stage === 'adult' ? STAGE_MICRO[sex === 'male' ? 'adultMale' : 'adultFemale'] : STAGE_MICRO[stage];
  const micro = Object.assign({}, base);
  if (special === 'pregnant' || special === 'lactating') {
    micro.ca = Math.max(micro.ca, 1000);
    micro.fe = Math.max(micro.fe, 25);
    micro.zn = Math.max(micro.zn, 9.5);
  }
  if ((p.conditions || []).indexOf('osteoporosis') >= 0) micro.ca = Math.max(micro.ca, 1000);
  if ((p.conditions || []).indexOf('anemia') >= 0) {
    micro.fe = Math.max(micro.fe, sex === 'female' ? 25 : 20);
  }
  if (rules.fiberMin) micro.fiber = Math.max(micro.fiber, rules.fiberMin);
  if (rules.highK) micro.k = 3500;
  if (rules.lowK) micro.k = 2000;

  micro.na = rules.naCap;

  const notes = rules.notes.slice();
  if (stage === 'child') notes.push('儿童：按年龄别能量给，不做限能量减重');
  if (stage === 'senior') notes.push('老年：蛋白质 1.2 g/kg 保肌肉，减重幅度收窄');
  if (special === 'pregnant') notes.push('孕期：+300 kcal，蛋白 +15 g，铁 25 mg');
  if (special === 'lactating') notes.push('哺乳期：+500 kcal，蛋白 +20 g，钙 1000 mg');

  return {
    kcal, protein, fat, carb, micro, bmr: Math.round(bmr), tdee: Math.round(tdee),
    /* 蛋白上限的松紧：由疾病规则给定的 g/kg 必须严守，健康人群放宽到 1.25 倍 */
    proteinStrict: !!rules.proteinPerKg,
    stage, sex, age, weight: w, height: h, special, rules, notes,
    caps: { na: rules.naCap, k: rules.lowK ? rules.kCap || 2000 : null }
  };
}

/* ---------- 摄入汇总 ---------- */
function sumLogs(logs) {
  const acc = emptyNutri();
  (logs || []).forEach(l => {
    NUTRI_KEYS.forEach(k => { acc[k] += (+l[k] || 0); });
  });
  return acc;
}

function logsOn(logs, date) { return (logs || []).filter(l => l.date === date); }

function logsInWindow(logs, days) {
  const start = addDays(todayStr(), -(days - 1));
  return (logs || []).filter(l => l.date >= start);
}

/* ---------- 缺口 ---------- */
const LOWER_NUTRIENTS = ['protein', 'fiber', 'ca', 'fe', 'zn', 'va', 'vc', 'b1', 'b2', 'k'];

function computeGaps(logs, targets, extra) {
  const today = todayStr();
  const todayIntake = sumLogs(logsOn(logs, today));
  if (extra) NUTRI_KEYS.forEach(k => { todayIntake[k] += (extra[k] || 0); });

  const win = logsInWindow(logs, 7);
  const dates = {};
  win.forEach(l => { dates[l.date] = true; });
  const dataDays = Math.max(1, Math.min(7, Object.keys(dates).length));
  const avg = sumLogs(win);
  NUTRI_KEYS.forEach(k => { avg[k] = avg[k] / dataDays; });

  const micro = LOWER_NUTRIENTS.map(key => {
    const meta = MICRO_META[key];
    const target = key === 'protein' ? targets.protein : targets.micro[key];
    const now = todayIntake[key] || 0;
    const avg7 = avg[key] || 0;
    return {
      key, label: meta.label, unit: meta.unit, type: 'lower',
      target, today: now,
      remain: Math.max(0, target - now),
      avg7,
      ratioToday: target > 0 ? Math.max(0, Math.min(1, (target - now) / target)) : 0,
      ratio7: target > 0 ? Math.max(0, Math.min(1, (target - avg7) / target)) : 0
    };
  });
  micro.sort((a, b) => b.ratioToday - a.ratioToday);

  const na = {
    key: 'na', label: '钠', unit: 'mg', type: 'upper',
    target: targets.micro.na, today: todayIntake.na || 0, avg7: avg.na || 0,
    over: Math.max(0, (todayIntake.na || 0) - targets.micro.na)
  };

  let k = null;
  if (targets.caps && targets.caps.k) {
    k = {
      key: 'k', label: '钾', unit: 'mg', type: 'upper',
      target: targets.caps.k, today: todayIntake.k || 0,
      over: Math.max(0, (todayIntake.k || 0) - targets.caps.k)
    };
  }

  const kcal = {
    target: targets.kcal,
    today: todayIntake.kcal || 0,
    remain: targets.kcal - (todayIntake.kcal || 0)
  };

  return { micro, na, k, kcal, dataDays, tdee: targets.tdee, intake: todayIntake };
}

/* ---------- 口味画像 ---------- */
const SIGNAL_WEIGHT = { log: 1.0, fav: 1.4, swap: -0.55, view: 0.2, dislike: -1.2 };

function tasteProfile(signals, likes) {
  const today = todayStr();
  const acc = {};
  TASTE_DIMS.forEach(d => { acc[d.key] = 0; });

  (likes || []).forEach(tag => { if (acc[tag] !== undefined) acc[tag] += 1.6; });

  (signals || []).forEach(s => {
    const dish = DISH_MAP[s.dishId];
    if (!dish) return;
    const w = (SIGNAL_WEIGHT[s.type] || 0) * Math.pow(0.97, Math.max(0, daysBetween(s.date, today)));
    if (!w) return;
    dish[2].forEach(tag => { if (acc[tag] !== undefined) acc[tag] += w; });
  });

  const keys = TASTE_DIMS.map(d => d.key);
  const vals = keys.map(k => acc[k]);
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  let maxDev = 0.001;
  vals.forEach(v => { maxDev = Math.max(maxDev, Math.abs(v - avg)); });

  const out = {};
  keys.forEach((k, i) => {
    out[k] = { raw: vals[i], score: (vals[i] - avg) / maxDev, count: Math.round(Math.abs(vals[i]) * 10) / 10 };
  });
  return out;
}

function tasteAffinity(dish, taste) {
  const dims = dish[2].filter(t => t in taste);
  if (!dims.length) return 0.5;
  let s = 0;
  dims.forEach(t => { s += (taste[t].score + 1) / 2; });
  return s / dims.length;
}

/* ---------- 硬过滤 ---------- */
function bannedFoods(profile) {
  const set = new Set();
  ((profile && profile.allergies) || []).forEach(a => (ALLERGENS[a] || []).forEach(f => set.add(f)));
  ((profile && profile.meatDislikes) || []).forEach(m => (MEAT_GROUPS[m] || []).forEach(f => set.add(f)));
  return set;
}

function blockedReason(dish, profile, rules) {
  const banned = bannedFoods(profile);
  const hit = dish[4].find(([name]) => banned.has(name));
  if (hit) return hit[0];
  if (rules && rules.lowPurine) {
    const p = dish[4].find(([name]) => PURINE_HIGH.indexOf(name) >= 0);
    if (p) return p[0] + '（高嘌呤）';
  }
  return null;
}

function coreIngredients(dish) {
  return dish[4].filter(([, g]) => g >= 40).map(([n]) => n);
}

/* ---------- 疾病适配度 0~1 ---------- */
function conditionFit(dish, meta, rules) {
  if (!rules) return 0.7;
  const subs = [];

  if (rules.lowPurine) subs.push(meta.purine === 0 ? 1 : meta.purine === 1 ? 0.45 : 0);
  if (rules.lowGI) subs.push(meta.gi === 0 ? 1 : meta.gi === 1 ? 0.6 : 0.15);
  if (rules.lowSalt) subs.push(meta.na <= 400 ? 1 : meta.na <= 700 ? 0.6 : 0.2);
  if (rules.soft) subs.push(meta.soft ? 1 : 0.35);
  if (rules.lowFat) subs.push(meta.oil <= 6 ? 1 : meta.oil <= 10 ? 0.7 : 0.35);
  if (rules.lowK) subs.push(meta.kHigh ? 0.35 : 1);
  if (rules.fiberMin) subs.push(Math.min(1, 0.4 + meta.fiber / 8));

  let bonus = 0;
  dish[4].forEach(([name]) => {
    if (rules.boost.has(name)) bonus += 0.06;
    if (rules.avoid.has(name)) bonus -= 0.10;
  });
  const base = subs.length ? subs.reduce((a, b) => a + b, 0) / subs.length : 0.8;
  return Math.max(0, Math.min(1, base + bonus));
}

/* ---------- 单道菜打分 ---------- */
function scoreDish(dish, ctx) {
  const { targets, gaps, taste, profile, recentFoods, recentDishIds, pantry, slotId } = ctx;
  const n = dishNutri(dish);
  const meta = dishMeta(dish);
  const maxMin = +profile.cookTime || 30;

  /* 1 缺口覆盖 */
  let wSum = 0, cSum = 0;
  const coverDetail = [];
  gaps.micro.forEach(m => {
    if (m.type === 'upper') return;
    const w = m.ratioToday * 0.6 + m.ratio7 * 0.4;
    if (w <= 0.001) return;
    const need = Math.max(m.remain, m.target * 0.12);
    const cover = Math.min(1, (n[m.key] || 0) / need);
    wSum += w;
    cSum += w * cover;
    if (cover > 0.03) coverDetail.push({ key: m.key, label: m.label, cover, w });
  });
  const gapCover = wSum > 0 ? cSum / wSum : 0.5;

  /* 2 热量贴合 */
  let kcalFit;
  if (gaps.kcal.remain > 0) {
    const ideal = gaps.kcal.remain;
    kcalFit = n.kcal <= ideal ? 1 : Math.max(0, 1 - (n.kcal - ideal) / Math.max(ideal, 300));
  } else {
    kcalFit = n.kcal <= 300 ? 1 : Math.max(0, 1 - (n.kcal - 300) / 500);
  }

  /* 3 口味 / 4 多样性 / 5 时长 / 6 库存 / 7 餐次 */
  const tasteScore = tasteAffinity(dish, taste);
  const core = coreIngredients(dish);
  const hit = core.filter(f => recentFoods.has(f)).length;
  const diversity = core.length ? 1 - hit / core.length : 0.5;

  /* 时长：即食恒为「不花时间」；全靠买的人，做菜的时长分要打下去 */
  const kind = dishKind(dish);
  const cookMode = profile.cookMode || 'cook';
  const minutes = kind === 'buy' ? 0 : dish[3];
  let timeFit = minutes <= maxMin ? 1 : Math.max(0, 1 - (minutes - maxMin) / 30);
  if (kind === 'buy') timeFit = 1;
  else if (cookMode === 'buy') timeFit *= 0.25;
  else if (cookMode === 'mix') timeFit *= 0.8;

  const inPantry = core.filter(f => (pantry || []).indexOf(f) >= 0).length;
  const pantryFit = core.length ? inPantry / core.length : 0;

  let mealFit = 0.6;
  if (slotId === 'breakfast') mealFit = minutes <= 15 ? 1 : minutes <= 25 ? 0.5 : 0.2;
  else if (slotId === 'snack') mealFit = n.kcal <= 260 ? 1 : 0.35;
  else mealFit = minutes >= 12 || kind === 'buy' ? 0.85 : 0.6;

  /* 8 疾病适配 */
  const condFit = conditionFit(dish, meta, targets.rules);

  /* 9 重复惩罚 */
  let penalty = 0;
  if (recentDishIds.has(dish[0])) penalty += 0.22;
  if ((ctx.pickedToday || []).indexOf(dish[0]) >= 0) penalty += 0.3;
  if (ctx.exclude && ctx.exclude.has(dish[0])) penalty += 5;

  /* 10 同一餐内主料撞车：一顿两盘都是鸡蛋，吃起来也不像一顿饭 */
  if (ctx.mealCore && ctx.mealCore.size) {
    const clash = core.filter(f => ctx.mealCore.has(f)).length;
    penalty += 0.20 * clash;
  }

  /* 11 内脏：不是缺铁的话，不必天天吃肝 */
  if (targets.rules && !targets.rules.boost.has('猪肝') && dish[4].some(([n]) => n === '猪肝')) {
    penalty += 0.18;
  }

  /* 12 宏量刹车：蛋白质吃够了就别再堆，脂肪碳水同理。
        没有这一条，引擎会一路「补缺口」补成 2.3 g/kg 的蛋白。 */
  const acc = ctx.gaps.intake || { protein: 0, fat: 0, carb: 0 };
  const overP = (acc.protein + n.protein) / Math.max(1, targets.protein);
  if (overP > 1.05) penalty += Math.min(0.85, (overP - 1.05) * 2.2);
  const overF = (acc.fat + n.fat) / Math.max(1, targets.fat);
  if (overF > 1.12) penalty += Math.min(0.28, (overF - 1.12) * 0.7);
  const overC = (acc.carb + n.carb) / Math.max(1, targets.carb);
  if (overC > 1.15) penalty += Math.min(0.28, (overC - 1.15) * 0.6);

  const parts = {
    gapCover: 0.34 * gapCover,
    condition: 0.14 * condFit,
    taste: 0.13 * tasteScore,
    diversity: 0.12 * diversity,
    kcalFit: 0.10 * kcalFit,
    timeFit: 0.09 * timeFit,
    pantry: 0.05 * pantryFit,
    mealFit: 0.03 * mealFit
  };

  /* 开火意愿：全靠买的人不该被推一桌子要炒的菜，反过来也一样 */
  let readyBias = 0;
  if (kind === 'buy') readyBias = cookMode === 'buy' ? 0.12 : cookMode === 'mix' ? 0.0 : -0.12;
  else readyBias = cookMode === 'buy' ? -0.10 : 0;

  /* 有实拍图的菜更容易被点开，所以给一点点倾向。
     权重刻意压得很小：只当同分时的拨动，不能扭曲营养逻辑。 */
  const photoBias = (typeof DISH_PHOTO !== 'undefined' && DISH_PHOTO[dish[0]]) ? 0.12 : 0;

  const score = Object.keys(parts).reduce((a, k) => a + parts[k], 0) - penalty + readyBias + photoBias;

  return {
    dish, nutri: n, meta, score, parts, condFit, kind,
    detail: { gapCover, tasteScore, diversity, kcalFit, timeFit, pantryFit, mealFit, condFit, penalty, readyBias, coverDetail, minutes, inPantry, core, kind }
  };
}

/* ---------- 可解释 ---------- */
function buildReasons(res, ctx) {
  const out = [];
  const soft = [];
  const d = res.detail;
  const n = res.nutri;
  const rules = ctx.targets.rules;

  /* 疾病相关的理由排在最前面：它回答的是「为什么这道适合我」 */
  if (rules && rules.lowPurine && res.meta.purine === 0) out.push('低嘌呤，痛风期也能吃');
  if (rules && rules.lowGI && res.meta.gi === 0) out.push('低升糖，血糖不容易冲高');
  if (rules && rules.soft && res.meta.soft) out.push('软烂好消化');
  if (rules && rules.lowK && !res.meta.kHigh) out.push('钾不高，肾病饮食也能安排');
  if (d.condFit >= 0.92 && out.length) out.push('完全符合你的病情要求');

  const top = d.coverDetail.slice().sort((a, b) => (b.cover * b.w) - (a.cover * a.w))[0];
  if (top) {
    const m = ctx.gaps.micro.find(x => x.key === top.key);
    const pct = Math.round(top.cover * 100);
    if (m) {
      if (pct >= 95) soft.push('这一道基本补足今天缺的' + m.label);
      else if (pct >= 12) soft.push('能顶今天' + m.label + '缺口的 ' + pct + '%');
    }
  }

  if (d.tasteScore >= 0.7) {
    const dims = res.dish[2].filter(t => t in ctx.taste);
    if (dims.length) soft.push('合你口味：最近偏「' + dims[0] + '」');
  }
  if (d.diversity >= 0.99 && d.core.length) soft.push('「' + d.core[0] + '」这周还没上过桌');
  if (res.kind === 'buy') {
    const info = dishBuyInfo(res.dish);
    soft.unshift((info && info.where ? info.where : '买到') + '就有，不用开火');
  } else if (d.pantryFit >= 0.99 && d.core.length >= 2) soft.push('食材家里都有，不用买');
  else if (d.inPantry > 0) soft.push('家里已有 ' + d.inPantry + '/' + d.core.length + ' 样食材');
  if (d.minutes > 0 && d.minutes <= 10) soft.push(d.minutes + ' 分钟搞定');

  return out.concat(soft).slice(0, 4);
}

/* ---------- 推荐（记录页用） ---------- */
function recommend(ctx, slotId, count, extra) {
  const c = Object.assign({}, ctx, { slotId });
  const pool = [];
  DISHES.forEach(d => {
    if (blockedReason(d, c.profile, c.targets.rules)) return;
    if (slotId && d[7].indexOf(slotId) < 0) return;
    const res = scoreDish(d, c);
    res.reasons = buildReasons(res, c);
    pool.push(res);
  });
  pool.sort((a, b) => b.score - a.score);

  const picked = [];
  const usedCore = new Set();
  for (const r of pool) {
    if (picked.length >= count) break;
    const mains = r.detail.core.filter(f => {
      const fo = FOOD_MAP[f];
      return fo && (fo.cat === '蛋白' || fo.cat === '豆类');
    });
    if (mains.some(m => usedCore.has(m)) && picked.length < count - 1) continue;
    picked.push(r);
    mains.forEach(m => usedCore.add(m));
  }
  return picked;
}

/* ---------- 每日餐单 ---------- */
const ROLE_PLAN = {
  breakfast: ['staple', 'main'],
  lunch: ['main', 'veg', 'staple'],
  dinner: ['main', 'veg', 'staple'],
  snack: ['snack']
};

const ROLE_LABEL = { main: '主菜', veg: '素菜', staple: '主食', snack: '加餐' };

/* 午晚餐的「正经主食」：一碗饭，而不是一碗面顶一顿 */
const PLAIN_STAPLE = ['白米饭', '杂粮饭', '蒸玉米', '烤红薯'];

function poolForRole(slotId, role, profile, rules) {
  return DISHES.filter(d => {
    if (blockedReason(d, profile, rules)) return false;
    if (d[7].indexOf(slotId) < 0) return false;
    if (d[8] === role) return true;
    /* 早餐的第二道：牛奶、酸奶、豆浆这类高蛋白加餐，也算合格的搭配 */
    if (slotId === 'breakfast' && role === 'main' && d[8] === 'snack') return dishNutri(d).protein >= 5;
    return false;
  });
}

/* 在某个餐次里挑一道指定角色的菜。extra 是已排餐单的营养累计 */
function pickForRole(ctx, slotId, role, exclude, extra) {
  const rules = ctx.targets.rules;
  let pool = poolForRole(slotId, role, ctx.profile, rules);
  if (!pool.length) return null;

  /* 同一餐里主料撞车的先剔掉，实在没得选才放开 */
  if (ctx.mealCore && ctx.mealCore.size) {
    const clean = pool.filter(d => !coreIngredients(d).some(f => ctx.mealCore.has(f)));
    if (clean.length) pool = clean;
  }

  const gaps = computeGaps(ctx.logs, ctx.targets, extra || null);
  const budgetKcal = ctx.targets.kcal * ((MEAL_SLOTS.find(m => m.id === slotId) || {}).share || 0.25);
  const c = Object.assign({}, ctx, { gaps, slotId, exclude: exclude || new Set(), mealCore: ctx.mealCore });

  let best = null;
  pool.forEach(d => {
    const res = scoreDish(d, c);
    /* 用「这一餐已排了多少」比预算，而不是全天累计 */
    const after = (ctx.mealKcal || 0) + res.nutri.kcal;
    if (after > budgetKcal * 1.10) res.score -= 0.25;
    if (after > budgetKcal * 1.30) res.score -= 0.45;
    /* 午晚餐的主食就老老实实是米饭这类，不要用一碗面顶掉整顿 */
    if (role === 'staple' && slotId !== 'breakfast') {
      res.score += PLAIN_STAPLE.indexOf(d[1]) >= 0 ? 0.12 : -0.08;
    }
    if (!best || res.score > best.score) best = res;
  });

  if (best) best.reasons = buildReasons(best, Object.assign({}, c, { gaps }));
  return best;
}

function planSlot(ctx, slotId, exclude, extra) {
  const roles = ROLE_PLAN[slotId] || ['main'];
  const items = [];
  const used = new Set(exclude || []);
  const mealCore = new Set();
  let acc = Object.assign({}, extra || emptyNutri());
  let mealKcal = 0;

  roles.forEach(role => {
    const r = pickForRole(Object.assign({}, ctx, { mealCore, mealKcal }), slotId, role, used, acc);
    if (!r) return;
    used.add(r.dish[0]);
    coreIngredients(r.dish).forEach(f => mealCore.add(f));
    mealKcal += r.nutri.kcal;
    items.push({
      dishId: r.dish[0], role,
      portions: 1,
      kcal: Math.round(r.nutri.kcal),
      protein: Math.round(r.nutri.protein),
      reasons: r.reasons
    });
    NUTRI_KEYS.forEach(k => { acc[k] += r.nutri[k]; });
  });

  /* 按这一餐的能量与蛋白双重预算折算份量：吃不下就别硬塞一整份 */
  const share = (MEAL_SLOTS.find(m => m.id === slotId) || {}).share || 0.25;
  const budget = ctx.targets.kcal * share;
  const rawK = items.reduce((a, i) => a + i.kcal, 0);
  const rawP = items.reduce((a, i) => a + i.protein, 0);

  let factor = 1;
  if (rawK > budget * 1.12) factor = budget / rawK;
  else if (rawK < budget * 0.72) factor = Math.min(slotId === 'snack' ? 1.2 : 1.3, budget / rawK);

  const pCap = ctx.targets.protein * share * 1.12;
  if (rawP > pCap) factor = Math.min(factor, Math.max(0.8, pCap / rawP));

  factor = Math.max(0.6, Math.min(1.3, Math.round(factor * 10) / 10));
  if (Math.abs(factor - 1) >= 0.1) {
    items.forEach(i => {
      i.portions = factor;
      i.kcal = Math.round(i.kcal * factor);
      i.protein = Math.round(i.protein * factor);
    });
  }

  return {
    id: slotId,
    name: (MEAL_SLOTS.find(m => m.id === slotId) || {}).name || slotId,
    items,
    kcal: Math.round(items.reduce((a, i) => a + i.kcal, 0))
  };
}

/* 排一整天的餐单。exclude 会作用于所有餐次 */
function planDay(ctx, exclude) {
  const ex = new Set(exclude || []);
  const slots = [];
  let acc = emptyNutri();

  MEAL_SLOTS.forEach(slot => {
    const s = planSlot(ctx, slot.id, ex, acc);
    s.items.forEach(it => ex.add(it.dishId));
    s.items.forEach(it => {
      const d = DISH_MAP[it.dishId];
      if (d) NUTRI_KEYS.forEach(k => { acc[k] += dishNutri(d)[k]; });
    });
    slots.push(s);
  });

  trimProtein(slots, ctx.targets);
  refillKcal(slots, ctx.targets);

  const total = {};
  NUTRI_KEYS.forEach(k => { total[k] = 0; });
  slots.forEach(s => {
    s.kcal = Math.round(s.items.reduce((a, i) => a + i.kcal, 0));
    s.items.forEach(it => {
      const n = dishNutri(DISH_MAP[it.dishId]);
      NUTRI_KEYS.forEach(k => { total[k] += n[k] * (it.portions || 1); });
    });
  });

  return { date: todayStr(), slots, total };
}

/* 全天蛋白刹车。
   单餐折算只管得住一餐，四餐叠起来仍会超；这里从蛋白密度最高的一道往下调份量，
   而不是整体等比缩小 —— 这样掉的蛋白多、掉的热量少。
   肾病人群 0.8 g/kg 的上限、儿童的小胃口，都靠这一层兜住。 */
function proteinCap(targets) {
  return targets.protein * (targets.proteinStrict ? 1.02 : 1.25);
}

function trimProtein(slots, targets) {
  if (!targets || !targets.protein) return;
  const cap = proteinCap(targets);
  /* 用未取整的值求和，避免 9 道菜各自 round 之后累加超出上限 */
  const sumP = () => slots.reduce((a, s) => a + s.items.reduce(
    (x, i) => x + dishNutri(DISH_MAP[i.dishId]).protein * i.portions, 0), 0);

  /* 疾病给定 g/kg 的人群把下限放到更低：宁可一份菜只剩三口，
     也不能让「肾病蛋白不超 0.8 g/kg」这条硬约束被份量下限顶破 */
  const floorOf = i => {
    if (targets.proteinStrict) return i.role === 'staple' ? 0.55 : 0.3;
    return i.role === 'staple' ? 0.7 : 0.4;
  };

  let guard = 0;
  /* 每轮只削 0.1 份，从 66 g 削到 54 g 要几十轮，上限给足 */
  while (sumP() > cap && guard++ < 240) {
    let pick = null;
    slots.forEach(s => s.items.forEach(i => {
      /* 主食是热量的主要来源，尽量不动它，先削蛋白密度高的菜 */
      if (i.portions > floorOf(i) + 1e-9 &&
          (!pick || i.protein / Math.max(1, i.kcal) > pick.protein / Math.max(1, pick.kcal))) pick = i;
    }));
    if (!pick) break;
    const floor = floorOf(pick);
    pick.portions = Math.max(floor, Math.round((pick.portions - 0.1) * 10) / 10);
    const n = dishNutri(DISH_MAP[pick.dishId]);
    pick.kcal = Math.round(n.kcal * pick.portions);
    pick.protein = Math.round(n.protein * pick.portions);
  }
}

/* 蛋白削下来之后热量会一起掉，用「蛋白密度最低」的那几道把热量补回去。
   补的时候盯着三件事：蛋白上限、碳水上限、以及每一餐自己的预算。
   最后这条很关键——不守它，补热量会全部堆到最便宜的那道菜上，
   出现「烤红薯 ×2.4 份」这种既难看也不像话的份量。 */
function refillKcal(slots, targets) {
  if (!targets || !targets.kcal) return;
  const pCap = proteinCap(targets);
  const kFloor = targets.kcal * 0.92;
  const sumK = () => slots.reduce((a, s) => a + s.items.reduce(
    (x, i) => x + dishNutri(DISH_MAP[i.dishId]).kcal * i.portions, 0), 0);
  const sumP = () => slots.reduce((a, s) => a + s.items.reduce(
    (x, i) => x + dishNutri(DISH_MAP[i.dishId]).protein * i.portions, 0), 0);
  /* 糖尿病这类限碳水的，补热不能补破碳水上限 */
  const cCap = targets.carb ? targets.carb * 1.15 : Infinity;
  const sumC = () => slots.reduce((a, s) => a + s.items.reduce(
    (x, i) => x + dishNutri(DISH_MAP[i.dishId]).carb * i.portions, 0), 0);

  const budgetOf = s => {
    const m = MEAL_SLOTS.find(x => x.id === s.id);
    return targets.kcal * ((m && m.share) || 0.25);
  };
  const slotK = s => s.items.reduce(
    (a, i) => a + dishNutri(DISH_MAP[i.dishId]).kcal * i.portions, 0);

  let guard = 0;
  while (sumK() < kFloor && guard++ < 80) {
    let pick = null;
    slots.forEach(s => {
      const budget = budgetOf(s);
      const fill = budget > 0 ? slotK(s) / budget : 1;
      /* 这一餐已经吃到 115% 预算就不再往里堆 */
      if (fill >= 1.28) return;
      s.items.forEach(i => {
        const n = dishNutri(DISH_MAP[i.dishId]);
        /* 主食最多加到 2.2 份，菜 2 份 —— 再多就不像一人份了 */
        const ceil = i.role === 'staple' ? 2.2 : 2;
        if (i.portions >= ceil) return;
        if (sumP() + n.protein * 0.1 > pCap) return;
        if (sumC() + n.carb * 0.1 > cCap) return;
        const dens = i.protein / Math.max(1, i.kcal);
        /* 先补最空的那一餐，同餐里再挑蛋白密度最低的那道 */
        if (!pick || fill < pick.fill - 1e-9 ||
            (Math.abs(fill - pick.fill) < 1e-9 && dens < pick.dens * 0.95)) {
          pick = { item: i, n, dens, fill, ceil };
        }
      });
    });
    if (!pick) break;
    pick.item.portions = Math.min(pick.ceil, Math.round((pick.item.portions + 0.1) * 10) / 10);
    pick.item.kcal = Math.round(pick.n.kcal * pick.item.portions);
    pick.item.protein = Math.round(pick.n.protein * pick.item.portions);
  }
}

/* ---------- 一周菜单与采购 ---------- */
function planWeek(baseCtx, days) {
  const plan = [];
  const consumed = new Set();
  for (let i = 0; i < days; i++) {
    const date = addDays(todayStr(), i);
    const row = { date, slots: [] };
    ['breakfast', 'lunch', 'dinner'].forEach(slotId => {
      const ctx = Object.assign({}, baseCtx, {
        recentDishIds: new Set(Array.from(consumed)),
        pickedToday: row.slots.map(s => s.dishId)
      });
      const s = planSlot(ctx, slotId, consumed, null);
      if (s.items.length) {
        s.items.forEach(it => consumed.add(it.dishId));
        row.slots.push({ slotId, dish: DISH_MAP[s.items[0].dishId], items: s.items });
      }
    });
    plan.push(row);
  }
  return plan;
}

function shoppingList(plan, pantry) {
  const need = {};
  plan.forEach(row => {
    row.slots.forEach(s => {
      const items = s.items || [{ dishId: s.dish[0] }];
      items.forEach(it => {
        const dish = DISH_MAP[it.dishId] || s.dish;
        if (!dish) return;
        /* 买来就吃的不用买回家 */
        if (dishKind(dish) === 'buy') return;
        dish[4].forEach(([name, g]) => {
          const f = FOOD_MAP[name];
          if (f && f.cat === '调味') return;
          need[name] = (need[name] || 0) + g;
        });
      });
    });
  });
  const groups = {};
  Object.keys(need).forEach(name => {
    if ((pantry || []).indexOf(name) >= 0) return;
    const f = FOOD_MAP[name];
    const cat = f ? f.cat : '其他';
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push({ name, grams: Math.round(need[name] / 10) * 10 });
  });
  const order = ['谷薯', '蛋白', '豆类', '蔬菜', '菌藻', '水果', '乳类', '坚果'];
  return order.filter(c => groups[c]).map(c => ({ cat: c, items: groups[c] }));
}

/* ---------- 统计 ---------- */
function nutrientHeatmap(logs, targets, days) {
  const rows = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(todayStr(), -i);
    const dayLogs = logsOn(logs, date);
    const intake = sumLogs(dayLogs);
    const cells = LOWER_NUTRIENTS.map(key => {
      const t = key === 'protein' ? targets.protein : targets.micro[key];
      return Math.min(1.2, t > 0 ? (intake[key] || 0) / t : 0);
    });
    rows.push({ date, has: dayLogs.length > 0, cells, kcal: intake.kcal });
  }
  return rows;
}

function topFoods(logs, limit) {
  const count = {};
  (logs || []).forEach(l => {
    const dish = DISH_MAP[l.dishId];
    if (!dish) return;
    dish[4].forEach(([name, g]) => {
      const f = FOOD_MAP[name];
      if (!f || f.cat === '调味') return;
      count[name] = (count[name] || 0) + g;
    });
  });
  return Object.keys(count)
    .sort((a, b) => count[b] - count[a])
    .slice(0, limit || 8)
    .map(name => ({ name, grams: Math.round(count[name]) }));
}

function streakDays(logs) {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = addDays(todayStr(), -i);
    if (logsOn(logs, d).length) n++;
    else if (i > 0) break;
  }
  return n;
}
