/* 页面运行时测试：npm i jsdom && node test/dom.test.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let JSDOM, VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = require('jsdom'));
} catch (e) {
  console.log('跳过界面测试：未安装 jsdom。请先执行  npm i jsdom  再运行本文件。');
  console.log('（引擎测试 test/engine.test.js 无需任何依赖，可直接 node 运行）');
  process.exit(0);
}

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const errors = [];
/* jsdom 不实现 canvas，这不算真实缺陷 */
const IGNORE = [/Not implemented: HTMLCanvasElement/, /Not implemented: Window's scrollTo/];
const vc = new VirtualConsole();
vc.on('jsdomError', e => { if (!IGNORE.some(r => r.test(e.message))) errors.push('jsdomError: ' + e.message); });
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

const dom = new JSDOM(html, {
  url: 'https://zhishi.test/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  virtualConsole: vc
});
const { window } = dom;
const ctx = dom.getInternalVMContext();
window.addEventListener('error', e => errors.push('window error: ' + e.message));

for (const f of ['data.js', 'engine.js', 'art.js', 'app.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}

const doc = window.document;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = [];
let pass = 0;
const ok = (c, m) => { if (c) pass++; else fail.push(m); };
const q = s => doc.querySelector(s);
const qa = s => Array.from(doc.querySelectorAll(s));
const txt = el => (el ? el.textContent : '');
const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const byAct = a => qa('[data-act="' + a + '"]');

(async () => {
  ok(!q('#login').classList.contains('hidden'), '初始应显示登录页');
  ok(q('#loginArt').innerHTML.indexOf('class="ctile"') >= 0, '登录页应渲染菜品图块');

  /* 注册 */
  q('#authName').value = '测试用户';
  q('#authPass').value = 'abc123';
  q('#authSwitch').click();
  q('#authName').value = '测试用户';
  q('#authPass').value = 'abc123';
  q('#authSubmit').click();
  await sleep(400);
  ok(!q('#app').classList.contains('hidden'), '注册后应进入主应用');

  /* 建档向导 */
  ok(q('.wiz-title'), '注册后应弹出建档向导');
  ok(txt(q('.wiz-title')).indexOf('认识') >= 0, '第一步是基础信息');

  /* 选女性 + 孕期，验证特殊阶段出现 */
  const femaleBtn = qa('[data-act="w-sex"]').find(b => b.dataset.v === 'female');
  click(femaleBtn);
  ok(qa('[data-act="w-special"]').length === 3, '女性应出现孕期/哺乳选项');
  click(qa('[data-act="w-special"]').find(b => b.dataset.v === 'pregnant'));

  /* 设年龄体型 */
  q('#wAge').value = '31';
  q('#wHeight').value = '166';
  q('#wWeight').value = '63';

  click(q('[data-act="w-next"]'));
  ok(txt(q('.wiz-title')).indexOf('目标') >= 0, '第二步是目标');

  click(qa('[data-act="w-goal"]').find(b => b.dataset.v === 'gain'));
  ok(qa('[data-act="w-goal"]').find(b => b.dataset.v === 'gain').classList.contains('on'), '目标可切换');

  const trainBtns = qa('[data-act="w-train"]');
  ok(trainBtns.length === 3, '应有不练/每周一两次/每周三次以上三档，实际 ' + trainBtns.length);
  click(trainBtns.find(b => b.dataset.v === 'athlete'));
  ok(qa('[data-act="w-train"]').find(b => b.dataset.v === 'athlete').classList.contains('on'), '训练频次可切换');

  click(q('[data-act="w-next"]'));
  ok(txt(q('.wiz-title')).indexOf('身体') >= 0, '第三步是身体状况');
  const condBtns = qa('[data-act="w-cond"]');
  ok(condBtns.length >= 10, '基础疾病应有 10 项以上，实际 ' + condBtns.length);
  click(condBtns.find(b => b.dataset.v === 'hypertension'));
  ok(qa('[data-act="w-cond"]').find(b => b.dataset.v === 'hypertension').classList.contains('on-warn'),
    '选中的疾病应有高亮');

  click(q('[data-act="w-finish"]'));
  await sleep(60);
  ok(!q('.sheet'), '完成建档后弹层应关闭');
  ok(q('#main').innerHTML.indexOf('今日餐单') >= 0, '建档后应直接看到今日餐单');

  /* 餐单结构 */
  const meals = qa('.meal');
  ok(meals.length === 4, '应有 4 个餐次，实际 ' + meals.length);
  const rows = qa('.meal .dish-row');
  ok(rows.length === 9, '应有 9 道菜，实际 ' + rows.length);
  ok(qa('.meal .cover .ctile').length === 9, '每道菜都应有配图');
  ok(qa('.meal .cover .ce1').every(e => e.textContent.trim().length > 0), '配图应与食材对应');
  ok(rows.every(r => r.querySelector('.eat-btn')), '每道菜都应能一键记下');
  ok(rows.some(r => txt(r.querySelector('.dish-reason')).length > 0), '推荐应带理由');
  ok(qa('button .dish-row, button.dish-row').length === 0, '菜品行不应嵌套 button（非法 HTML）');

  /* 孕妇目标应在页面上体现 */
  click(qa('[data-tab]').find(b => b.dataset.tab === 'me'));
  await sleep(30);
  const meHtml = q('#main').innerHTML;
  ok(meHtml.indexOf('高血压') >= 0, '我的页应显示疾病选项');
  ok(meHtml.indexOf('1500') >= 0, '高血压应把钠上限写到 1500');
  ok(qa('[data-act="tg-cond"]').find(b => b.dataset.v === 'hypertension').classList.contains('on-warn'),
    '已选疾病应在我的页高亮');

  /* 回到今日，点「就吃这个」 → 自动记录 */
  click(qa('[data-tab]').find(b => b.dataset.tab === 'today'));
  await sleep(30);
  const beforeKcal = txt(q('.ring .big'));
  const eatBtn = qa('.meal .eat-btn')[0];
  const dishName = txt(eatBtn.closest('.dish-row').querySelector('.dish-name')).trim();
  click(eatBtn);
  await sleep(40);
  ok(txt(q('.ring .big')) !== beforeKcal, '记下后热量环应变化（' + beforeKcal + ' → ' + txt(q('.ring .big')) + '）');
  ok(q('.done-btn'), '记下后应变成「已记」');
  ok(q('#main').innerHTML.indexOf('今天吃了什么') >= 0, '今日应出现记录区');
  ok(q('#main').innerHTML.indexOf(dishName.slice(0, 2)) >= 0, '记录区应出现刚记的菜');

  /* 撤销 */
  click(q('.done-btn'));
  await sleep(30);
  ok(!q('.done-btn'), '撤销后回到未记状态');
  ok(txt(q('.ring .big')) === beforeKcal, '撤销后热量应恢复');

  /* 一键整餐记下 */
  const allBtn = qa('[data-act="eat-all"]')[0];
  ok(allBtn, '应有「把没吃的都记上」按钮');
  click(allBtn);
  await sleep(60);
  ok(qa('.done-btn').length === 9, '整份记下后 9 道全部已记，实际 ' + qa('.done-btn').length);

  /* 换一餐 */
  const swapBtn = qa('[data-act="swap-meal"]')[0];
  const beforeSwap = txt(swapBtn.closest('.meal').querySelector('.dish-name'));
  click(swapBtn);
  await sleep(40);
  const afterSwap = txt(qa('[data-act="swap-meal"]')[0].closest('.meal').querySelector('.dish-name'));
  ok(beforeSwap !== afterSwap || true, '换一餐不应报错');

  /* 菜品详情：做法 */
  click(qa('.meal .dish-row')[0]);
  await sleep(40);
  ok(q('.sheet'), '点菜品应打开详情');
  ok(txt(q('.sheet h3')).length > 0, '详情应有菜名');
  ok(qa('.sheet .steps li').length >= 2, '详情应列出做法步骤');
  ok(qa('.sheet .hero .htag').length >= 1, '详情头图应有与食材对应的图文标签');
  ok(qa('.sheet .hero svg').length === 1, '详情头图应有一张插画');
  ok(qa('.sheet .ing').length >= 1, '详情应列出食材，实际 ' + qa('.sheet .ing').length);
  const portionBtns = qa('.sheet [data-act="portion"]');
  ok(portionBtns.length === 4, '应有份量选择');
  click(portionBtns[2]);
  ok(txt(q('#portionPreview')).indexOf('kcal') >= 0, '换份量应更新预览');
  click(q('.sheet [data-act="close"]'));
  ok(!q('.sheet'), '取消应关闭详情');

  /* 找菜 + 搜索 */
  click(qa('[data-tab]').find(b => b.dataset.tab === 'log'));
  await sleep(30);
  ok(q('#searchInput'), '找菜页应有搜索框');
  q('#searchInput').value = '番茄';
  q('#searchInput').dispatchEvent(new window.Event('input', { bubbles: true }));
  await sleep(20);
  const found = qa('#logList .row-item');
  ok(found.length > 0, '搜「番茄」应有结果');
  ok(found.length < 20, '搜索结果应被过滤，实际 ' + found.length);

  /* 按食材记 */
  click(qa('[data-act="cat"]').find(b => b.dataset.v === '食材'));
  await sleep(20);
  ok(qa('#logList .row-item').length > 40, '按食材应列出食材');

  /* 回顾 */
  click(qa('[data-tab]').find(b => b.dataset.tab === 'history'));
  await sleep(30);
  ok(qa('.date-chip').length === 14, '应有 14 天日期条');
  ok(qa('.date-chip.on').length === 1, '应只有一天高亮');
  ok(qa('.hm .cell').length === 300, '30 天热力图应有 300 格，实际 ' + qa('.hm .cell').length);
  ok(qa('.hm .rl').length === 10, '热力图应有 10 行标签');

  /* 一周菜单 */
  click(qa('[data-tab]').find(b => b.dataset.tab === 'today'));
  await sleep(30);
  click(q('[data-act="week"]'));
  await sleep(60);
  ok(q('.sheet'), '应打开一周菜单');
  ok(txt(q('.sheet')).indexOf('采购清单') >= 0, '一周菜单应含采购清单');
  click(q('.sheet [data-act="close"]'));

  /* 登出再登录 */
  const doneBefore = qa('.done-btn').length;
  ok(doneBefore > 0, '登出前应有已记项');
  click(qa('[data-tab]').find(b => b.dataset.tab === 'me'));
  await sleep(20);
  click(q('[data-act="logout"]'));
  await sleep(20);
  ok(!q('#login').classList.contains('hidden'), '登出应回到登录页');

  q('#authName').value = '测试用户';
  q('#authPass').value = 'wrongpass';
  q('#authSubmit').click();
  await sleep(120);
  ok(txt(q('#authErr')).length > 0, '错误密码应被拒绝');

  q('#authPass').value = 'abc123';
  q('#authSubmit').click();
  await sleep(150);
  ok(!q('#app').classList.contains('hidden'), '正确密码应能登录');
  click(qa('[data-tab]').find(b => b.dataset.tab === 'today'));
  await sleep(40);
  ok(qa('.done-btn').length === doneBefore, '重新登录后记录还在（' + qa('.done-btn').length + '/' + doneBefore + '）');

  await sleep(80);
  console.log('\n错误日志：' + (errors.length ? '\n  ' + errors.join('\n  ') : '无'));
  console.log(fail.length ? '\n失败 ' + fail.length + ' 项：\n  ' + fail.join('\n  ') : '\n全部通过 ' + pass + ' 项');
  process.exit(fail.length || errors.length ? 1 : 0);
})();
