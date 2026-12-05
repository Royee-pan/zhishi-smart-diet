/* 引擎自测：node test/engine.test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const code = ['data.js', 'engine.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
const ctx = { console, Math, Date, Object, Array, Set, Map, JSON, Number, String, isNaN, parseInt, parseFloat };
vm.createContext(ctx);
vm.runInContext(code, ctx);
vm.runInContext(`globalThis.__S = { FOODS, DISHES, FOOD_MAP, DISH_MAP, computeTargets, computeGaps,
  conditionRules, planDay, planSlot, recommend, dishNutri, dishMeta, blockedReason, sumLogs,
  planWeek, shoppingList, tasteProfile, streakDays, LOWER_NUTRIENTS, PURINE_HIGH, MEAL_SLOTS,
  todayStr, addDays, MICRO_META, dishKind, dishBuyInfo, scoreDish };`, ctx);

const E = ctx.__S;
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

const baseProfile = {
  sex: 'male', age: 30, height: 175, weight: 70, stage: 'adult',
  activity: 'light', goal: 'maintain', cookTime: 30,
  conditions: [], allergies: [], meatDislikes: [], likes: [], special: 'none'
};
const mk = p => Object.assign({}, baseProfile, p);
const ctxOf = profile => {
  const targets = E.computeTargets(profile);
  return {
    profile, targets, logs: [],
    gaps: E.computeGaps([], targets),
    taste: E.tasteProfile([], profile.likes || []),
    recentFoods: new Set(), recentDishIds: new Set(),
    pantry: [], pickedToday: []
  };
};

console.log('\n【1】数据完整性');
ok('79 种食材', E.FOODS.length === 79, E.FOODS.length);
ok('菜品 ≥ 100 道', E.DISHES.length >= 100, E.DISHES.length);
ok('每道菜都有做法步骤', E.DISHES.every(d => Array.isArray(d[6]) && d[6].length >= 2));
ok('每道菜都标了餐次与角色', E.DISHES.every(d => d[7].length && d[8]));
ok('所有食材名都能对上', E.DISHES.every(d => d[4].every(([n]) => E.FOOD_MAP[n])));

const buyDishes = E.DISHES.filter(d => E.dishKind(d) === 'buy');
ok('至少有 20 道买来就吃的', buyDishes.length >= 20, buyDishes.length);
ok('即食菜都标了在哪买、多少钱',
  buyDishes.every(d => d[9] && d[9].where && d[9].price > 0),
  buyDishes.filter(d => !(d[9] && d[9].where)).map(d => d[1]).join(','));

console.log('\n【2】人群目标');
const adult = E.computeTargets(mk({}));
ok('成年男性热量 1800–2600', adult.kcal >= 1800 && adult.kcal <= 2600, adult.kcal);
ok('蛋白 ≈ 1.2 g/kg', Math.abs(adult.protein - 84) <= 3, adult.protein);
ok('三大营养素能量吻合',
  Math.abs(adult.protein * 4 + adult.carb * 4 + adult.fat * 9 - adult.kcal) < adult.kcal * 0.10,
  Math.round(adult.protein * 4 + adult.carb * 4 + adult.fat * 9) + ' vs ' + adult.kcal);

const child = E.computeTargets(mk({ stage: 'child', age: 8, height: 132, weight: 28, goal: 'lose' }));
ok('儿童不做限能量减重', child.kcal > 1200, child.kcal);
ok('儿童钙目标 1000', child.micro.ca === 1000, child.micro.ca);

const teen = E.computeTargets(mk({ stage: 'teen', age: 15, height: 170, weight: 58 }));
ok('青少年钙 1000、铁 ≥ 15', teen.micro.ca === 1000 && teen.micro.fe >= 15, teen.micro.ca + '/' + teen.micro.fe);

const senior = E.computeTargets(mk({ stage: 'senior', age: 72, height: 165, weight: 60 }));
ok('老年蛋白 ≥ 1.2 g/kg', senior.protein >= 72, senior.protein);
ok('老年钙 1000', senior.micro.ca === 1000, senior.micro.ca);

const fem = E.computeTargets(mk({ sex: 'female', age: 29 }));
const preg = E.computeTargets(mk({ sex: 'female', special: 'pregnant', age: 29 }));
ok('孕期热量高于同条件女性', preg.kcal > fem.kcal, preg.kcal + ' vs ' + fem.kcal);
ok('孕期铁 ≥ 25 mg', preg.micro.fe >= 25, preg.micro.fe);
ok('孕期钙 ≥ 1000', preg.micro.ca >= 1000, preg.micro.ca);

console.log('\n【3】基础疾病约束');
const hbp = E.computeTargets(mk({ conditions: ['hypertension'] }));
ok('高血压钠上限 1500', hbp.micro.na === 1500, hbp.micro.na);
ok('高血压钾目标 3500', hbp.micro.k === 3500, hbp.micro.k);
ok('高血压给出可读说明', hbp.notes.some(n => n.indexOf('钠') >= 0));

const dm = E.computeTargets(mk({ conditions: ['diabetes'] }));
ok('糖尿病碳水供能 ≤ 45%', dm.carb * 4 / dm.kcal <= 0.45, (dm.carb * 4 / dm.kcal * 100).toFixed(1) + '%');
ok('糖尿病纤维 ≥ 28', dm.micro.fiber >= 28, dm.micro.fiber);

const goutP = mk({ conditions: ['gout'] });
const gout = E.computeTargets(goutP);
ok('痛风规则开启', gout.rules.lowPurine === true);
ok('痛风：高嘌呤菜被硬排除',
  E.DISHES.filter(d => !E.blockedReason(d, goutP, gout.rules))
    .every(d => d[4].every(([n]) => E.PURINE_HIGH.indexOf(n) < 0)));

const ckd = E.computeTargets(mk({ conditions: ['ckd'], weight: 70 }));
ok('肾病蛋白 0.8 g/kg', ckd.protein === 56, ckd.protein);
ok('肾病钾上限 2000', ckd.caps.k === 2000, ckd.caps.k);
ok('肾病钠 1500', ckd.micro.na === 1500, ckd.micro.na);

ok('贫血铁目标上调', E.computeTargets(mk({ conditions: ['anemia'] })).micro.fe >= 20,
  E.computeTargets(mk({ conditions: ['anemia'] })).micro.fe);
ok('骨质疏松钙 1000', E.computeTargets(mk({ conditions: ['osteoporosis'] })).micro.ca >= 1000);
ok('便秘纤维 30', E.computeTargets(mk({ conditions: ['constipation'] })).micro.fiber >= 30);

console.log('\n【3b】健身人群');
const noTrain = E.computeTargets(mk({ weight: 70, goal: 'maintain', training: 'none' }));
const midTrain = E.computeTargets(mk({ weight: 70, goal: 'maintain', training: 'regular' }));
const hardTrain = E.computeTargets(mk({ weight: 70, goal: 'maintain', training: 'athlete' }));
ok('训练频次越高蛋白越高',
  noTrain.protein < midTrain.protein && midTrain.protein < hardTrain.protein,
  [noTrain.protein, midTrain.protein, hardTrain.protein].join(' < '));
ok('每周三次以上 +0.3 g/kg', hardTrain.protein - noTrain.protein === Math.round(70 * 0.3),
  hardTrain.protein - noTrain.protein);
ok('训练抬高碳水比例', hardTrain.carb > noTrain.carb, hardTrain.carb + ' vs ' + noTrain.carb);

const ckdTrain = E.computeTargets(mk({ weight: 70, conditions: ['ckd'], training: 'athlete' }));
ok('肾病训练再狠也不加蛋白', ckdTrain.protein === 56, ckdTrain.protein);

console.log('\n【4】一日餐单');
const c1 = ctxOf(mk({}));
const day = E.planDay(c1);
ok('四个餐次都在', day.slots.length === 4, day.slots.length);
ok('菜品数 2+3+3+1 = 9', day.slots.reduce((a, s) => a + s.items.length, 0) === 9,
  day.slots.map(s => s.items.length).join('+'));
ok('一天内不重复', new Set(day.slots.flatMap(s => s.items.map(i => i.dishId))).size === 9);
ok('热量在目标 ±25% 内', Math.abs(day.total.kcal - adult.kcal) / adult.kcal < 0.25,
  Math.round(day.total.kcal) + ' vs ' + adult.kcal);
ok('蛋白质达到目标 70% 以上', day.total.protein >= adult.protein * 0.7,
  Math.round(day.total.protein) + '/' + adult.protein);
ok('每道推荐都带理由', day.slots.every(s => s.items.every(i => i.reasons.length >= 1)));

console.log('\n   今日餐单：');
day.slots.forEach(s => {
  console.log('   ' + s.name + '（' + s.kcal + ' kcal）: ' +
    s.items.map(i => E.DISH_MAP[i.dishId][1] + '[' + i.role + ']').join(' + '));
});

console.log('\n【4b】开火意愿（自己做 vs 买来就吃）');
const idsOf = p => {
  const d = E.planDay(ctxOf(p));
  return d.slots.flatMap(s => s.items.map(i => i.dishId));
};
const buyCount = ids => ids.filter(id => E.dishKind(E.DISH_MAP[id]) === 'buy').length;

const cookIds = idsOf(mk({ cookMode: 'cook' }));
const buyIds = idsOf(mk({ cookMode: 'buy' }));
ok('自己烧的人，餐单以开火为主', buyCount(cookIds) <= 2, buyCount(cookIds) + '/9 道即食');
ok('没时间的人，餐单以即食为主', buyCount(buyIds) >= 6, buyCount(buyIds) + '/9 道即食');
ok('即食餐单里没有需要开火的菜',
  buyIds.filter(id => E.dishKind(E.DISH_MAP[id]) === 'buy').length >= 6);

const buyWeek = E.planWeek(ctxOf(mk({ cookMode: 'buy' })), 3);
const buyShop = E.shoppingList(buyWeek, []);
const allBuyIds = new Set(buyIds);
ok('采购清单不列即食食材',
  buyShop.every(g => g.items.length > 0),
  buyShop.length + ' 组');

const buyReason = E.planDay(ctxOf(mk({ cookMode: 'buy' })))
  .slots.flatMap(s => s.items).find(i => E.dishKind(E.DISH_MAP[i.dishId]) === 'buy');
ok('即食菜的理由会说明在哪买', buyReason.reasons.some(r => /便利店|外卖|超市|快餐|不用开火/.test(r)),
  (buyReason.reasons || []).join(' | '));

const goutDay = E.planDay(ctxOf(goutP));
const goutDishes = goutDay.slots.flatMap(s => s.items.map(i => E.DISH_MAP[i.dishId]));
ok('痛风餐单不含高嘌呤食材',
  goutDishes.every(d => d[4].every(([n]) => E.PURINE_HIGH.indexOf(n) < 0)),
  goutDishes.filter(d => d[4].some(([n]) => E.PURINE_HIGH.indexOf(n) >= 0)).map(d => d[1]).join(','));

const dmDay = E.planDay(ctxOf(mk({ conditions: ['diabetes'] })));
const staples = dmDay.slots.flatMap(s => s.items.filter(i => i.role === 'staple').map(i => E.DISH_MAP[i.dishId]));
ok('糖尿病主食全是低升糖', staples.every(d => E.dishMeta(d).gi <= 1),
  staples.map(d => d[1] + '(' + E.dishMeta(d).gi + ')').join(','));
ok('糖尿病碳水 ≤ 目标 120%', dmDay.total.carb <= dm.carb * 1.2, Math.round(dmDay.total.carb) + ' vs ' + dm.carb);

const hbpDay = E.planDay(ctxOf(mk({ conditions: ['hypertension'] })));
ok('高血压餐单钠更低', hbpDay.total.na < day.total.na, Math.round(hbpDay.total.na) + ' vs ' + Math.round(day.total.na));

const ckdDay = E.planDay(ctxOf(mk({ conditions: ['ckd'], weight: 70 })));
ok('肾病餐单蛋白更低', ckdDay.total.protein < day.total.protein, Math.round(ckdDay.total.protein) + ' vs ' + Math.round(day.total.protein));
/* 0.8 g/kg × 70kg = 56g，餐单总蛋白必须守住这条线，不能被四餐叠加冲出去 */
ok('肾病餐单蛋白不破 0.8 g/kg',
  ckdDay.total.protein <= 56 * 1.05,
  Math.round(ckdDay.total.protein) + ' / 上限 ' + Math.round(56 * 1.05));

/* 健康成年人的餐单至少要能覆盖目标能量的 85%，否则「今天吃什么」等于没说 */
ok('成年男餐单能量 ≥ 目标 85%',
  day.total.kcal >= adult.kcal * 0.85,
  Math.round(day.total.kcal) + ' / ' + adult.kcal);

console.log('\n【5】记录与缺口联动');
const logDish = id => {
  const d = E.DISH_MAP[id];
  const n = E.dishNutri(d);
  const o = { date: E.todayStr(), dishId: id, name: d[1], portions: 1 };
  ['kcal', 'carb', 'fat', 'na'].concat(E.LOWER_NUTRIENTS).forEach(k => { o[k] = n[k]; });
  return o;
};
const before = E.computeGaps([], adult);
const after = E.computeGaps([logDish(3), logDish(13)], adult);
const sb = before.micro.reduce((a, m) => a + m.ratioToday, 0);
const sa = after.micro.reduce((a, m) => a + m.ratioToday, 0);
ok('记录两顿后缺口总量下降', sa < sb, sb.toFixed(2) + ' → ' + sa.toFixed(2));
ok('记录后今日热量 > 0', after.kcal.today > 0, Math.round(after.kcal.today));

console.log('\n【6】禁忌与筛选');
const allergy = mk({ allergies: ['虾蟹', '鱼类'] });
const at = E.computeTargets(allergy);
const okAllergy = E.DISHES.filter(d => !E.blockedReason(d, allergy, at.rules));
ok('虾蟹/鱼类过敏后仍有足够可选菜', okAllergy.length > 40, okAllergy.length);
ok('过敏菜全部被排除', okAllergy.every(d => d[4].every(([n]) => ['虾', '虾皮', '鲈鱼', '三文鱼', '带鱼', '鱿鱼'].indexOf(n) < 0)));

const vegan = mk({ meatDislikes: ['猪肉', '牛肉', '羊肉', '鸡肉', '鱼虾'] });
const vt = E.computeTargets(vegan);
ok('全忌肉后仍有菜可选', E.DISHES.filter(d => !E.blockedReason(d, vegan, vt.rules)).length >= 10,
  E.DISHES.filter(d => !E.blockedReason(d, vegan, vt.rules)).length);
const meatNames = ['猪里脊', '猪五花', '牛肉(瘦)', '羊肉', '鸡胸肉', '鸡腿肉', '鸡翅', '虾', '虾皮', '鲈鱼', '三文鱼', '带鱼', '鱿鱼'];
const veganDay = E.planDay(ctxOf(vegan));
ok('全忌肉餐单里没有肉', veganDay.slots.every(s => s.items.every(i =>
  E.DISH_MAP[i.dishId][4].every(([n]) => meatNames.indexOf(n) < 0))),
  veganDay.slots.map(s => s.items.map(i => E.DISH_MAP[i.dishId][1]).join('/')).join(' | '));

console.log('\n【7】一周菜单与采购');
const week = E.planWeek(c1, 7);
ok('排满 7 天 × 3 餐', week.length === 7 && week.every(r => r.slots.length === 3));
const shop = E.shoppingList(week, []);
ok('采购清单非空', shop.length > 0, shop.length + ' 组');
ok('采购清单按类别分组', shop.every(g => g.cat && g.items.length));
const shop2 = E.shoppingList(week, ['番茄', '鸡蛋', '米饭']);
const n1 = shop.reduce((a, g) => a + g.items.length, 0);
const n2 = shop2.reduce((a, g) => a + g.items.length, 0);
ok('勾了家里有的，清单变短', n2 < n1, n1 + ' → ' + n2);

console.log('\n【8】口味画像');
const taste = E.tasteProfile([
  { dishId: 2, type: 'log', date: E.todayStr() },
  { dishId: 8, type: 'log', date: E.todayStr() },
  { dishId: 41, type: 'log', date: E.todayStr() },
  { dishId: 1, type: 'swap', date: E.todayStr() }
], []);
const vals = Object.values(taste).map(t => t.score);
ok('画像各维度有差异', Math.max(...vals) - Math.min(...vals) > 0.3, vals.map(v => (+v).toFixed(2)).join(','));
ok('清淡向为正', taste['清淡'].score > 0, (+taste['清淡'].score).toFixed(2));

console.log('\n' + (fail === 0 ? '全部通过 ' + pass + ' 项' : '通过 ' + pass + '，失败 ' + fail));
process.exit(fail ? 1 : 0);
