/*!
 * stats-page.js —— 文章统计页（/tags/，由原标签页改造）图表与样式（站点独立脚本，不改主题源码）
 * ---------------------------------------------------------------------------
 * 参考 fomalhaut1998/hexo-theme-fomalhaut 的「文章统计」页移植到 Butterfly 5.5.4：
 *   1) 文章发布统计（近一年每月发文量，折线面积图）
 *   2) 全部标签胶囊云
 *   3) Top 10 标签统计图（柱状图，带最大值气泡与平均线）
 *   4) 文章分类统计图（南丁格尔玫瑰图）
 *   5) 全部分类胶囊云
 * 数据来自构建期写进页面的 <script type="application/json" id="ar-index">（scripts/archive-index.js）。
 * ECharts 用本地 /js/lib/echarts.min.js（5.4.3），只在进入本页时按需加载。
 * 守卫：页面里存在 #page .tag-cloud-list 且有 ar-index 才接管；否则原样。
 * 幂等：已生成 #st-index 直接返回（pjax 往返安全）。
 * 卸载：删掉 _config.butterfly.yml inject.bottom 的 stats-page.js 引入即可。
 */

(function () {
  'use strict';

  var ECHARTS_LOCAL = '/js/lib/echarts.min.js';
  var ECHARTS_CDN = 'https://cdn.jsdelivr.net/npm/echarts@5.4.3/dist/echarts.min.js';
  var chartIds = { posts: 'st-posts-chart', tags: 'st-tags-chart', cats: 'st-cats-chart' };
  var charts = { posts: null, tags: null, cats: null };
  var loadingEcharts = false;
  var echartsWaiters = [];
  var themeTimer = null;
  var resizeTimer = null;
  var themeWatching = false;

  /* ---------------------------------------------------------------- 小工具 */

  function getJSON(id) {
    try {
      var elx = document.getElementById(id);
      if (!elx) return null;
      return JSON.parse(elx.textContent || elx.innerHTML || 'null');
    } catch (e) {
      return null;
    }
  }

  function el(tag, cls, text) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }

  function cssVar(name, fallback) {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue(name);
      v = (v || '').trim();
      return v || fallback;
    } catch (e) {
      return fallback;
    }
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function parseColor(str) {
    str = String(str || '').trim();
    var m = /^#([0-9a-f]{3})$/i.exec(str);
    if (m) {
      return [parseInt(m[1].charAt(0) + m[1].charAt(0), 16),
        parseInt(m[1].charAt(1) + m[1].charAt(1), 16),
        parseInt(m[1].charAt(2) + m[1].charAt(2), 16)];
    }
    m = /^#([0-9a-f]{6})$/i.exec(str);
    if (m) {
      var n = parseInt(m[1], 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(str);
    if (m) return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    return null;
  }

  function themeRgb() {
    return parseColor(cssVar('--default-bg-color', '#39c5bb')) || [57, 197, 187];
  }

  function rgbCss(rgb) { return 'rgb(' + rgb.join(', ') + ')'; }

  function tintRgb(rgb, ratio) {
    return rgb.map(function (c) { return Math.round(c + (255 - c) * ratio); });
  }

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2;
    var d = max - min;
    var h = 0, s = 0;
    if (d) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }

  function hslCss(h, s, l) {
    return 'hsl(' + Math.round(((h % 360) + 360) % 360) + ', ' +
      Math.round(Math.min(92, Math.max(30, s))) + '%, ' +
      Math.round(Math.min(78, Math.max(30, l))) + '%)';
  }

  function hslAlpha(color, alpha) {
    var m = /^hsl\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%\s*\)$/.exec(String(color));
    if (m) return 'hsla(' + m[1] + ', ' + m[2] + '%, ' + m[3] + '%, ' + alpha + ')';
    return color;
  }

  // 分类玫瑰配色：围绕主题色相左右摆动 + 明度分层（同 fomalhaut stats.js）
  function palette() {
    var hsl = rgbToHsl(themeRgb());
    var dark = isDark();
    var steps = [
      [0, 0], [-20, -11], [16, 9], [-34, 15], [30, -6], [8, -17], [-46, 5], [46, 19]
    ];
    return steps.map(function (st) {
      return hslCss(hsl[0] + st[0], hsl[1], dark ? hsl[2] + st[1] + 8 : hsl[2] + st[1]);
    });
  }

  function themeLook(narrow) {
    var rgb = themeRgb();
    var dark = isDark();
    var fontRgb = parseColor(cssVar('--font-color', dark ? '#ffffff' : '#1f2d3d')) ||
      (dark ? [255, 255, 255] : [31, 45, 61]);
    var cardBg = cssVar('--card-bg', dark ? '#1e1e1e' : '#ffffff');
    var alphaLine = dark ? 0.26 : 0.20;
    var alphaStrong = dark ? 0.46 : 0.34;
    function rgba(a) { return 'rgba(' + rgb.join(', ') + ', ' + a + ')'; }
    return {
      dark: dark,
      narrow: !!narrow,
      rgb: rgb,
      accent: rgbCss(rgb),
      cardBg: cardBg,
      text: rgbCss(fontRgb),
      muted: 'rgba(' + fontRgb.join(', ') + ', ' + (dark ? 0.55 : 0.58) + ')',
      line: rgba(alphaLine),
      lineStrong: rgba(alphaStrong),
      soft: rgba(dark ? 0.11 : 0.07),
      soft2: rgba(dark ? 0.20 : 0.14),
      rgba: rgba,
      rgbHsl: rgbToHsl(rgb)
    };
  }

  function tooltip(look, extra) {
    var tip = {
      confine: true,
      backgroundColor: look.cardBg,
      borderColor: look.lineStrong,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: look.text, fontSize: 12 },
      extraCssText: 'border-radius: 10px; box-shadow: 0 10px 26px -14px rgba(7, 17, 27, 0.45);'
    };
    for (var k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k)) tip[k] = extra[k]; }
    return tip;
  }

  /* ---------------------------------------------------------------- 数据整理 */

  function sortedTags(index) {
    var list = Array.isArray(index.tags) ? index.tags.slice() : [];
    if (!list.length) {
      var map = {};
      Object.keys(index.posts || {}).forEach(function (k) {
        var ts = (index.posts[k] && index.posts[k].ts) || [];
        ts.forEach(function (n) { map[n] = (map[n] || 0) + 1; });
      });
      list = Object.keys(map).map(function (n) {
        return { n: n, p: '/tags/' + encodeURIComponent(n) + '/', c: map[n] };
      });
    }
    return list.sort(function (a, b) {
      return (b.c - a.c) || String(a.n).localeCompare(String(b.n), 'zh');
    });
  }

  function sortedCats(index) {
    var list = Array.isArray(index.cats) ? index.cats.slice() : [];
    if (!list.length) {
      var map = {};
      Object.keys(index.posts || {}).forEach(function (k) {
        var cs = (index.posts[k] && index.posts[k].cs) || [];
        cs.forEach(function (n) { map[n] = (map[n] || 0) + 1; });
      });
      list = Object.keys(map).map(function (n) {
        return { n: n, p: '/categories/' + encodeURIComponent(n) + '/', c: map[n] };
      });
    }
    return list.sort(function (a, b) {
      return (b.c - a.c) || String(a.n).localeCompare(String(b.n), 'zh');
    });
  }

  function monthlyCounts(index) {
    var now = new Date();
    var months = [];
    for (var i = 12; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(d.getFullYear() + '-' + pad2(d.getMonth() + 1));
    }
    var map = {};
    months.forEach(function (m) { map[m] = 0; });
    Object.keys(index.posts || {}).forEach(function (k) {
      var d = String((index.posts[k] || {}).d || '').slice(0, 7);
      if (Object.prototype.hasOwnProperty.call(map, d)) map[d] += 1;
    });
    return {
      months: months,
      counts: months.map(function (m) { return map[m]; })
    };
  }

  /* ---------------------------------------------------------------- DOM 搭建 */

  function makeHead(icon, title, desc) {
    var head = el('div', 'st-head');
    head.appendChild(el('span', 'st-ico', icon));
    head.appendChild(el('span', 'st-title', title));
    if (desc) head.appendChild(el('span', 'st-desc', desc));
    head.appendChild(el('span', 'st-rule'));
    return head;
  }

  function makeSection(icon, title, desc, chartId, height) {
    var sec = el('section', 'st-sec');
    sec.appendChild(makeHead(icon, title, desc));
    var box = el('div', 'st-chart');
    box.id = chartId;
    box.style.height = height + 'px';
    sec.appendChild(box);
    return sec;
  }

  function makeCloud(title, items) {
    var wrap = el('div', 'st-cloud');
    wrap.appendChild(el('div', 'st-cloud-title', title));
    var pills = el('div', 'st-pills');
    items.forEach(function (item) {
      var a = el('a', 'st-pill');
      a.setAttribute('href', item.p || '#');
      a.setAttribute('title', item.n + ' · ' + item.c + ' 篇');
      a.appendChild(el('span', 'st-pill-name', item.n));
      a.appendChild(el('sup', 'st-pill-n', String(item.c || 0)));
      pills.appendChild(a);
    });
    wrap.appendChild(pills);
    return wrap;
  }

  function buildDOM(index) {
    var root = el('div');
    root.id = 'st-index';

    var mc = monthlyCounts(index);
    var tags = sortedTags(index);
    var cats = sortedCats(index);

    root.appendChild(makeSection('📃', '文章发布统计', '近一年每月发文量', chartIds.posts, 360));
    if (tags.length) root.appendChild(makeCloud('全部标签', tags));
    root.appendChild(makeSection('📌', 'Top 10 标签统计图', '文章数最多的 10 个标签', chartIds.tags, 360));
    root.appendChild(makeSection('📇', '文章分类统计图', '扇形面积代表文章数占比', chartIds.cats, 400));
    if (cats.length) root.appendChild(makeCloud('全部分类', cats));

    root.setAttribute('data-st-months', JSON.stringify(mc.months));
    root.setAttribute('data-st-counts', JSON.stringify(mc.counts));
    root.setAttribute('data-st-tags', JSON.stringify(tags.slice(0, 10)));
    root.setAttribute('data-st-cats', JSON.stringify(cats));
    return root;
  }

  /* ---------------------------------------------------------------- ECharts 加载 */

  function loadScript(src, ok, fail) {
    var s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = ok;
    s.onerror = fail;
    document.head.appendChild(s);
  }

  function flushEcharts() {
    loadingEcharts = false;
    var ok = !!(window.echarts && typeof window.echarts.init === 'function');
    var list = echartsWaiters.slice();
    echartsWaiters = [];
    if (!ok) return;
    list.forEach(function (fn) { try { fn(); } catch (e) {} });
  }

  function ensureEcharts(cb) {
    if (window.echarts && typeof window.echarts.init === 'function') { cb(); return; }
    echartsWaiters.push(cb);
    if (loadingEcharts) return;
    loadingEcharts = true;
    loadScript(ECHARTS_LOCAL, flushEcharts, function () {
      // 本地没有 / 加载失败时兜底走 CDN（只会发生在部署缺文件的情况下）
      loadScript(ECHARTS_CDN, flushEcharts, flushEcharts);
    });
  }

  /* ---------------------------------------------------------------- 图表配置 */

  function postsOption(look, mc) {
    var area = new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: look.rgba(0.34) },
      { offset: 1, color: look.rgba(0.02) }
    ]);
    return {
      backgroundColor: 'transparent',
      color: [look.accent],
      tooltip: tooltip(look, {
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: look.accent, width: 1, type: 'dashed' } }
      }),
      grid: { left: 6, right: 22, top: 34, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: mc.months,
        axisLine: { lineStyle: { color: look.line } },
        axisTick: { show: false },
        axisLabel: { color: look.muted, fontSize: 11, hideOverlap: true }
      },
      yAxis: {
        type: 'value',
        name: '文章篇数',
        minInterval: 1,
        nameTextStyle: { color: look.muted, fontSize: 11, align: 'left' },
        axisLine: { show: true, lineStyle: { color: look.line } },
        axisTick: { show: false },
        axisLabel: { color: look.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: look.line, type: 'dashed' } }
      },
      series: [{
        name: '文章篇数',
        type: 'line',
        smooth: true,
        symbol: 'none',
        data: mc.counts,
        lineStyle: {
          color: look.accent,
          width: 2,
          shadowBlur: 12,
          shadowColor: look.rgba(0.35),
          shadowOffsetY: 6
        },
        itemStyle: { color: look.accent },
        areaStyle: { color: area }
      }]
    };
  }

  function tagsOption(look, topTags) {
    var names = topTags.map(function (t) { return t.n; });
    var counts = topTags.map(function (t) { return t.c; });
    var barGrad = new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: rgbCss(tintRgb(look.rgb, 0.45)) },
      { offset: 1, color: look.accent }
    ]);
    return {
      backgroundColor: 'transparent',
      tooltip: tooltip(look, {}),
      grid: { left: 6, right: 22, top: 34, bottom: 4, containLabel: true },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { lineStyle: { color: look.line } },
        axisTick: { show: false },
        axisLabel: { color: look.muted, fontSize: 11, interval: 0, hideOverlap: true }
      },
      yAxis: {
        type: 'value',
        name: '文章篇数',
        minInterval: 1,
        nameTextStyle: { color: look.muted, fontSize: 11 },
        axisLine: { show: true, lineStyle: { color: look.line } },
        axisTick: { show: false },
        axisLabel: { color: look.muted, fontSize: 11 },
        splitLine: { lineStyle: { color: look.line, type: 'dashed' } }
      },
      series: [{
        name: '标签统计',
        type: 'bar',
        data: counts,
        barMaxWidth: 32,
        itemStyle: { color: barGrad, borderRadius: [6, 6, 0, 0] },
        emphasis: { itemStyle: { color: barGrad } },
        markPoint: {
          symbolSize: 40,
          itemStyle: { color: look.accent },
          label: { color: '#fff', fontSize: 11, fontWeight: 600 },
          data: [
            { type: 'max', name: '最大值', itemStyle: { color: look.accent } },
            { type: 'min', name: '最小值', itemStyle: { color: look.accent } }
          ]
        },
        markLine: {
          symbol: 'none',
          lineStyle: { color: look.rgba(0.55), width: 1, type: 'dashed' },
          label: {
            color: look.muted,
            fontSize: 11,
            position: 'insideEndTop',
            formatter: '平均 {c}'
          },
          data: [{
            type: 'average',
            name: '平均值',
            itemStyle: { color: look.rgba(0.55) },
            lineStyle: { color: look.rgba(0.55), type: 'dashed' }
          }]
        }
      }]
    };
  }

  function catsOption(look, cats) {
    var pal = palette();
    var data = cats.map(function (c, i) {
      var color = pal[i % pal.length];
      return {
        name: c.n,
        value: c.c,
        itemStyle: { color: color },
        labelLine: { lineStyle: { color: hslAlpha(color, 0.72), width: 1.3 } }
      };
    });
    return {
      backgroundColor: 'transparent',
      color: pal,
      tooltip: tooltip(look, { formatter: '{b}：{c} 篇（{d}%）' }),
      legend: {
        top: 'auto',
        bottom: look.narrow ? 4 : 0,
        icon: 'circle',
        itemWidth: look.narrow ? 8 : 9,
        itemHeight: look.narrow ? 8 : 9,
        itemGap: look.narrow ? 10 : 16,
        textStyle: { color: look.muted, fontSize: look.narrow ? 11 : 12 },
        inactiveColor: look.line
      },
      series: [{
        name: '分类统计',
        type: 'pie',
        radius: look.narrow ? ['16%', '48%'] : ['20%', '66%'],
        center: look.narrow ? ['50%', '39%'] : ['50%', '45%'],
        roseType: 'area',
        itemStyle: {
          borderRadius: 6,
          borderColor: look.cardBg,
          borderWidth: 2
        },
        label: {
          color: look.text,
          fontSize: look.narrow ? 11 : 12,
          formatter: '{b} {c}'
        },
        labelLine: {
          length: look.narrow ? 6 : 10,
          length2: look.narrow ? 6 : 12,
          lineStyle: { color: look.lineStrong, width: 1.3 }
        },
        emphasis: { itemStyle: { shadowBlur: 18, shadowColor: look.rgba(0.45) } },
        data: data
      }]
    };
  }

  /* ---------------------------------------------------------------- 图表绘制 */

  function disposeStale() {
    ['posts', 'tags', 'cats'].forEach(function (k) {
      var c = charts[k];
      if (!c) return;
      var dom = document.getElementById(chartIds[k]);
      if (!dom || c.getDom() !== dom) {
        try { c.dispose(); } catch (e) {}
        charts[k] = null;
      }
    });
  }

  function disposeAll() {
    ['posts', 'tags', 'cats'].forEach(function (k) {
      if (charts[k]) {
        try { charts[k].dispose(); } catch (e) {}
        charts[k] = null;
      }
    });
  }

  function drawCharts() {
    var root = document.getElementById('st-index');
    if (!root || !window.echarts || typeof window.echarts.init !== 'function') return;
    disposeStale();

    var mc = { months: [], counts: [] };
    try {
      mc.months = JSON.parse(root.getAttribute('data-st-months') || '[]');
      mc.counts = JSON.parse(root.getAttribute('data-st-counts') || '[]');
    } catch (e) {}
    var tags = [], cats = [];
    try { tags = JSON.parse(root.getAttribute('data-st-tags') || '[]'); } catch (e) {}
    try { cats = JSON.parse(root.getAttribute('data-st-cats') || '[]'); } catch (e) {}

    var narrow = window.innerWidth <= 600;
    var look = themeLook(narrow);

    function mount(key, option) {
      var dom = document.getElementById(chartIds[key]);
      if (!dom) return;
      if (!charts[key] || charts[key].isDisposed()) {
        charts[key] = echarts.init(dom);
      }
      charts[key].resize();
      charts[key].setOption(option, true);
    }

    if (mc.months.length) mount('posts', postsOption(look, mc));
    if (tags.length) mount('tags', tagsOption(look, tags));
    if (cats.length) mount('cats', catsOption(look, cats));
  }

  /* ---------------------------------------------------------------- 入口与生命周期 */

  function watchTheme() {
    if (themeWatching || !window.MutationObserver) return;
    themeWatching = true;
    function onChange() {
      if (!document.getElementById('st-index')) return;
      clearTimeout(themeTimer);
      themeTimer = setTimeout(function () { drawCharts(); }, 80);
    }
    try {
      new MutationObserver(onChange).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class']
      });
      var colorStyle = document.getElementById('themeColor');
      if (colorStyle) {
        new MutationObserver(onChange).observe(colorStyle, { childList: true, characterData: true, subtree: true });
      }
    } catch (e) {}
  }

  function init() {
    if (document.getElementById('st-index')) return;
    var page = document.getElementById('page');
    if (!page) {
      disposeAll(); // 已离开统计页（pjax 换页），释放旧图表实例
      return;
    }
    var oldCloud = page.querySelector('.tag-cloud-list');
    if (!oldCloud) {
      disposeAll();
      return;
    }
    var index = getJSON('ar-index');
    if (!index || !index.posts) return; // 没有构建期索引就保持主题原样

    var root = buildDOM(index);
    oldCloud.parentNode.insertBefore(root, oldCloud);
    oldCloud.parentNode.removeChild(oldCloud);
    root.classList.add('st-ready');

    watchTheme();
    ensureEcharts(function () {
      if (!document.getElementById('st-index')) return;
      drawCharts();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  ['pjax:complete', 'pjax:success', 'pjax:end'].forEach(function (ev) {
    document.addEventListener(ev, function () { setTimeout(init, 0); });
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) init(); });

  window.addEventListener('resize', function () {
    if (!document.getElementById('st-index')) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawCharts, 150);
  }, { passive: true });
})();