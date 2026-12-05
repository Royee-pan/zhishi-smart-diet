/* ============================================================
   智食 SmartDiet · 菜品插图
   ------------------------------------------------------------
   没有外链图片，也没有一张 PNG：每道菜的插画由它的食材实时
   生成——取主料的配色与形态，摆进盘里或碗里。所以
   「番茄炒蛋」必然是红的配黄的，「西兰花虾仁」必然是绿配粉。
   离线可用，永不裂图，79 道菜各画各的。
   ============================================================ */

const ArtKit = (function () {
  let uid = 0;

  function hash(str) {
    let x = 2166136261;
    for (let i = 0; i < str.length; i++) {
      x ^= str.charCodeAt(i);
      x = Math.imul(x, 16777619);
    }
    return x >>> 0;
  }

  /* 确定性随机：同一道菜每次画出来完全一样 */
  function rngOf(seed) {
    let a = seed >>> 0;
    return function () {
      a += 0x6D2B79F5;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hex2rgb(h) {
    const v = h.replace('#', '');
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  /* p > 0 提亮，p < 0 压暗 */
  function shade(hex, p) {
    const [r, g, b] = hex2rgb(hex);
    const t = p < 0 ? 0 : 255;
    const k = Math.abs(p);
    const f = v => Math.round(v + (t - v) * k);
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }

  function rgba(hex, a) {
    const [r, g, b] = hex2rgb(hex);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  /* 太浅的食材（米饭、豆腐、鱼）在缩略图里会糊成一片，压深一点 */
  function vivid(hex) {
    const [r, g, b] = hex2rgb(hex);
    if ((r + g + b) / 3 > 210) return shadeHex(hex, -0.16);
    return hex;
  }

  function shadeHex(hex, p) {
    const [r, g, b] = hex2rgb(hex);
    const t = p < 0 ? 0 : 255;
    const k = Math.abs(p);
    const f = v => Math.round(v + (t - v) * k).toString(16).padStart(2, '0');
    return '#' + f(r) + f(g) + f(b);
  }

  function colorDist(a, b) {
    const p = hex2rgb(a), q = hex2rgb(b);
    return Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
  }

  /* 番茄配牛肉、南瓜配蛋黄这类同色系组合，直接摆进盘里会糊成一坨。
     给同类色强行拉开明暗，才看得出「这是几样东西」 */
  function separate(cols) {
    const out = [];
    cols.forEach(c => {
      let cur = c, guard = 0;
      while (guard++ < 5 && out.some(o => colorDist(o, cur) < 74)) {
        cur = shadeHex(cur, guard % 2 ? -0.26 : 0.3);
      }
      out.push(cur);
    });
    return out;
  }

  function artOf(name) {
    return (typeof FOOD_ART !== 'undefined' && FOOD_ART[name]) || ['#d9c9a8', '#c2b190', 'chunk'];
  }

  /* 一道菜的配色取自它克数最大的几样主料 */
  function paletteOf(dish) {
    const ings = (dish[4] || []).filter(([n]) => {
      const f = typeof FOOD_MAP !== 'undefined' ? FOOD_MAP[n] : null;
      return !f || f.cat !== '调味';
    });
    const sorted = ings.slice().sort((a, b) => b[1] - a[1]);
    const cols = sorted.slice(0, 3).map(([n]) => artOf(n)[0]);
    while (cols.length < 2) cols.push('#e6d6b8');
    return cols;
  }

  function blobCluster(cx, cy, rad, color, form, rnd, n) {
    let s = '';
    const base = vivid(color);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * rad;
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d * 0.84;
      const r = rad * 0.48 + rnd() * rad * 0.34;
      const c = shade(base, (rnd() - 0.5) * 0.22);
      const rot = Math.round(rnd() * 120 - 60);
      if (form === 'leaf') {
        s += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + r.toFixed(1) +
          '" ry="' + (r * 0.64).toFixed(1) + '" fill="' + c +
          '" transform="rotate(' + rot + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
      } else if (form === 'grain') {
        s += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + (r * 0.82).toFixed(1) +
          '" ry="' + (r * 0.44).toFixed(1) + '" fill="' + c +
          '" transform="rotate(' + rot + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
      } else if (form === 'slab') {
        s += '<rect x="' + (x - r * 0.82).toFixed(1) + '" y="' + (y - r * 0.66).toFixed(1) +
          '" width="' + (r * 1.64).toFixed(1) + '" height="' + (r * 1.32).toFixed(1) +
          '" rx="' + (r * 0.3).toFixed(1) + '" fill="' + c +
          '" transform="rotate(' + rot + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
      } else {
        s += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) +
          '" fill="' + c + '"/>';
      }
    }
    return s;
  }

  /* 盘子里那一堆食物：不规则圆丘，比散落色块更像「一盘菜」 */
  function mound(cx, cy, r, color, rnd) {
    const N = 11;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2;
      const rr = r * (0.84 + rnd() * 0.26);
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.9]);
    }
    const mid = (p, q) => [((p[0] + q[0]) / 2).toFixed(1), ((p[1] + q[1]) / 2).toFixed(1)];
    const start = mid(pts[0], pts[N - 1]);
    let d = 'M' + start[0] + ' ' + start[1];
    for (let i = 0; i < N; i++) {
      const p = pts[i], q = pts[(i + 1) % N];
      const m = mid(p, q);
      d += ' Q' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + ' ' + m[0] + ' ' + m[1];
    }
    return '<path d="' + d + 'Z" fill="' + color + '"/>';
  }

  /* 主料的特征形态：让人一眼认出这是什么 */
  function signature(name, x, y, r, rnd, override) {
    const a = artOf(name);
    const c0 = vivid(override || a[0]), c1 = vivid(a[1]), form = a[2];
    if (form === 'egg') {
      return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + r * 1.2 + '" ry="' + (r * 0.98) + '" fill="' + shade(c1, 0.5) + '"/>' +
        '<circle cx="' + x + '" cy="' + y + '" r="' + (r * 0.6) + '" fill="' + c0 + '"/>' +
        '<circle cx="' + (x - r * 0.22) + '" cy="' + (y - r * 0.22) + '" r="' + (r * 0.17) + '" fill="#fff" opacity=".6"/>';
    }
    if (form === 'shrimp') {
      return '<path d="M' + (x - r) + ' ' + (y + r * 0.3) + ' q' + (r * 0.4) + ' ' + (-r * 1.1) + ' ' + (r * 1.1) + ' ' + (-r * 0.6) +
        ' q' + (r * 0.6) + ' ' + (r * 0.4) + ' ' + (r * 0.1) + ' ' + (r * 0.9) + '" fill="none" stroke="' + c0 +
        '" stroke-width="' + (r * 0.66) + '" stroke-linecap="round"/>' +
        '<path d="M' + (x + r * 0.2) + ' ' + (y - r * 0.3) + ' l' + (r * 0.9) + ' ' + (-r * 0.5) + ' l0 ' + (r * 0.9) + ' z" fill="' + c1 + '"/>';
    }
    if (form === 'fish') {
      return '<ellipse cx="' + x + '" cy="' + y + '" rx="' + (r * 1.2) + '" ry="' + (r * 0.66) + '" fill="' + c0 + '"/>' +
        '<path d="M' + (x + r * 1.0) + ' ' + y + ' l' + (r * 0.8) + ' ' + (-r * 0.6) + ' l0 ' + (r * 1.2) + ' z" fill="' + c1 + '"/>' +
        '<circle cx="' + (x - r * 0.58) + '" cy="' + (y - r * 0.1) + '" r="' + (r * 0.12) + '" fill="#3b3b3b"/>';
    }
    if (form === 'mushroom') {
      return '<path d="M' + (x - r) + ' ' + (y + r * 0.12) + ' a' + r + ' ' + r + ' 0 0 1 ' + (r * 2) + ' 0 z" fill="' + c0 + '"/>' +
        '<rect x="' + (x - r * 0.3) + '" y="' + (y + r * 0.05) + '" width="' + (r * 0.6) + '" height="' + (r * 0.85) + '" rx="' + (r * 0.18) + '" fill="' + shade(c1, -0.06) + '"/>';
    }
    if (form === 'round') {
      return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c0 + '"/>' +
        '<circle cx="' + (x - r * 0.34) + '" cy="' + (y - r * 0.34) + '" r="' + (r * 0.28) + '" fill="#fff" opacity=".5"/>';
    }
    if (form === 'bean') {
      let s = '';
      for (let i = 0; i < 3; i++) {
        s += '<circle cx="' + (x + (rnd() - 0.5) * r * 1.7).toFixed(1) + '" cy="' + (y + (rnd() - 0.5) * r * 1.5).toFixed(1) +
          '" r="' + (r * 0.44).toFixed(1) + '" fill="' + (i % 2 ? c0 : shade(c1, -0.05)) + '"/>';
      }
      return s;
    }
    return '';
  }

  function dishArt(dish, opts) {
    const o = opts || {};
    const size = o.size || 100;
    const id = 'd' + (++uid);
    const rnd = rngOf(hash((dish[1] || '') + '#' + dish[0]));
    const pal = paletteOf(dish);
    const isSoup = (dish[2] || []).indexOf('汤羹') >= 0 || /粥|汤|羹/.test(dish[1]);

    const ings = (dish[4] || []).filter(([n]) => {
      const f = typeof FOOD_MAP !== 'undefined' ? FOOD_MAP[n] : null;
      return !f || f.cat !== '调味';
    }).sort((a, b) => b[1] - a[1]);

    const picks = ings.slice(0, 4);
    if (!picks.length) picks.push(['鸡蛋', 100]);

    /* 每样主料一个颜色，同色系先拉开明暗 */
    const cols = separate(picks.map(([n]) => vivid(artOf(n)[0])));

    let food = '';

    if (isSoup) {
      food += '<ellipse cx="50" cy="83" rx="30" ry="4" fill="rgba(20,30,25,.10)"/>';
      food += '<path d="M13,44 Q13,80 50,86 Q87,80 87,44 Z" fill="#fffdf8"/>';
      food += '<path d="M13,44 Q13,80 50,86 Q87,80 87,44" fill="none" stroke="rgba(20,30,25,.10)" stroke-width="1.4"/>';
      food += '<ellipse cx="50" cy="44" rx="37" ry="9.6" fill="#fffdf8"/>';
      food += '<ellipse cx="50" cy="44" rx="33" ry="7.6" fill="' + rgba(vivid(pal[0]), 0.55) + '"/>';

      const n = Math.min(picks.length, 3);
      picks.slice(0, n).forEach(([name], idx) => {
        const a = (idx / n) * Math.PI * 2 + 0.7;
        food += blobCluster(50 + Math.cos(a) * 15, 45 + Math.sin(a) * 4, 9.4, cols[idx], artOf(name)[2], rnd, 5);
      });
      food += signature(picks[0][0], 50, 43, 6.6, rnd, cols[0]);
      food += '<g opacity=".3" stroke="#8fa295" stroke-width="2.6" fill="none" stroke-linecap="round">' +
        '<path d="M37,30 q5,-8 0,-14"/><path d="M50,27 q5,-8 0,-14"/><path d="M63,30 q5,-8 0,-14"/></g>';
    } else {
      food += '<ellipse cx="50" cy="81" rx="29" ry="4.2" fill="rgba(20,30,25,.10)"/>';
      food += '<circle cx="50" cy="53" r="38" fill="#fffdf8"/>';
      food += '<circle cx="50" cy="53" r="38" fill="none" stroke="rgba(20,30,25,.09)" stroke-width="1.4"/>';
      food += '<circle cx="50" cy="53" r="33" fill="none" stroke="rgba(20,30,25,.05)" stroke-width="1"/>';

      /* 底盘：最重的那样主料铺满盘子 */
      food += mound(50, 54, 29, shade(cols[0], 0.04), rnd);
      food += '<ellipse cx="40" cy="40" rx="11" ry="6" fill="#fff" opacity=".16" transform="rotate(-24 40 40)"/>';

      /* 其余食材压在主体上，颜色对比才看得出是几样东西 */
      picks.slice(1, 4).forEach(([name], i) => {
        const a = -0.75 + i * 2.15 + rnd() * 0.5;
        const d = 10 + rnd() * 10;
        food += blobCluster(
          50 + Math.cos(a) * d,
          54 + Math.sin(a) * d * 0.8,
          9.2,
          cols[i + 1], artOf(name)[2], rnd, 5
        );
      });

      food += signature(picks[0][0], 50, 54, 8.4, rnd, cols[0]);
    }

    const bare = !!o.bare;
    const label = String(dish[1] || '').replace(/"/g, '');

    // 只有需要自带底色时才生成渐变 defs，避免详情页里出现重复 id
    const bg = bare ? '' : '<defs><linearGradient id="bg' + id + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + shade(pal[0], 0.34) + '"/>' +
      '<stop offset="1" stop-color="' + shade(pal[1], 0.34) + '"/></linearGradient></defs>' +
      '<rect width="100" height="100" fill="url(#bg' + id + ')"/>' +
      '<circle cx="80" cy="16" r="20" fill="#fff" opacity=".16"/>' +
      '<circle cx="16" cy="88" r="16" fill="#fff" opacity=".10"/>';

    return '<svg viewBox="0 0 100 100" width="' + size + '" height="' + size + '" role="img" aria-label="' +
      label + ' 插图" class="art">' + bg + food + '</svg>';
  }

  function esc2(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* 详情页头图：有实拍图就用实拍图做底（压一层渐变保证白字可读），
     没有就退回「主料色调的底 + 一盘插画」。底部始终压一排
     「图形 + 名字」的标签。文字和图片必须对得上，这是重点。 */
  function heroCard(dish) {
    const pal = paletteOf(dish);
    const map = (typeof FOOD_EMOJI !== 'undefined') ? FOOD_EMOJI : {};
    const ings = (dish[4] || []).filter(([n]) => {
      const f = typeof FOOD_MAP !== 'undefined' ? FOOD_MAP[n] : null;
      return !f || f.cat !== '调味';
    }).sort((a, b) => b[1] - a[1]).slice(0, 3);

    const tags = ings.map(([n]) =>
      '<span class="htag">' + (map[n] ? '<i>' + map[n] + '</i>' : '') + esc2(n) + '</span>'
    ).join('');

    const photo = photoOf(dish);
    if (photo) {
      return '<div class="hero hero-photo">' +
        '<img class="hero-img" src="' + photo + '" alt="' +
        String(dish[1] || '').replace(/"/g, '') + '">' +
        '<div class="hero-veil"></div>' +
        (tags ? '<div class="hero-tags">' + tags + '</div>' : '') +
        '</div>';
    }

    return '<div class="hero" style="background:' +
      'radial-gradient(120% 90% at 50% 8%,' + shade(pal[0], 0.68) + ' 0%,' + shade(pal[1], 0.34) + ' 72%,' +
      shade(pal[1], 0.14) + ' 100%)">' +
      '<div class="hero-art">' + dishArt(dish, { size: 172, bare: true }) + '</div>' +
      (tags ? '<div class="hero-tags">' + tags + '</div>' : '') +
      '</div>';
  }

  /* 食材小圆点，用在食材清单里 */
  function foodDot(name, size) {
    const a = artOf(name);
    const s = size || 16;
    return '<svg viewBox="0 0 16 16" width="' + s + '" height="' + s + '" class="fd">' +
      '<circle cx="8" cy="8" r="7.4" fill="' + vivid(a[0]) + '"/>' +
      '<circle cx="5.6" cy="5.4" r="2" fill="#fff" opacity=".4"/></svg>';
  }

  /* 缩略图：54 px 下插画认不出是哪道菜，改用「食材图形 + 主料配色」，
     一眼就能读出「番茄 + 蛋」。详情页仍用大幅插画。 */
  function dishEmoji(dish) {
    const map = (typeof FOOD_EMOJI !== 'undefined') ? FOOD_EMOJI : {};
    const ings = (dish[4] || []).filter(([n]) => {
      const f = typeof FOOD_MAP !== 'undefined' ? FOOD_MAP[n] : null;
      return !f || f.cat !== '调味';
    }).sort((a, b) => b[1] - a[1]);
    const out = [];
    ings.forEach(([n]) => {
      const e = map[n];
      if (e && out.indexOf(e) < 0) out.push(e);
    });
    return [out[0] || '🍽️', out[1] || ''];
  }

  /* 有实拍图就用实拍图，没有就退回「渐变底 + 食材图形」。
     这是缩略图、详情页头图、封面菜卡共用的取图口。 */
  function photoOf(dish) {
    if (typeof DISH_PHOTO === 'undefined' || !dish) return '';
    return DISH_PHOTO[dish[0]] || '';
  }

  function dishCover(dish, opts) {
    const o = opts || {};
    const size = o.size || 56;
    const pal = paletteOf(dish);
    const photo = photoOf(dish);

    if (photo) {
      /* eager：首屏可见的图（登录封面卡）走同步解码。
         async 解码在部分渲染路径下会先留白再绘制，首屏一闪就是空白卡片；
         列表里几十张图仍用 async，避免一次性阻塞解析。 */
      const dec = o.eager ? '' : ' decoding="async"';
      return '<span class="ctile ctile-photo">' +
        '<img src="' + photo + '" alt="' + String(dish[1] || '').replace(/"/g, '') + '"' +
        dec + ' draggable="false">' +
        '</span>';
    }

    const em = dishEmoji(dish);
    /* 右下角要放份量角标时，第二枚图标让位，免得挤在一起 */
    const second = em[1] && !o.single;
    return '<span class="ctile" style="background:linear-gradient(140deg,' +
      shade(pal[0], 0.52) + ',' + shade(pal[1], 0.2) + ')">' +
      '<i class="ce1" style="font-size:' + Math.round(size * (size <= 60 ? 0.54 : 0.46)) + 'px;line-height:1">' + em[0] + '</i>' +
      (second ? '<i class="ce2" style="font-size:' + Math.round(size * 0.30) + 'px;line-height:1">' + em[1] + '</i>' : '') +
      '</span>';
  }

  return {
    dishArt: dishArt, foodDot: foodDot, paletteOf: paletteOf,
    dishCover: dishCover, dishEmoji: dishEmoji, heroCard: heroCard,
    photoOf: photoOf
  };
})();

if (typeof module !== 'undefined') module.exports = { ArtKit };
