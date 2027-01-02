/*!
 * games-page.js —— 「游戏」游戏库页（/games/）
 * ---------------------------------------------------------------------------
 * 数据来源：source/_data/game-platforms.json（由 Pug 模板写入 #game-data JSON）
 * 功能：平台切换（Steam / Switch / Xbox / Epic / PlayStation）、游戏列表分页、
 *       游玩时长 / 近两周 / 最近游玩 / 成就预览 / 商店与 SteamDB 链接。
 * 适配：Butterfly 5.5.4 + PJAX，幂等初始化。
 */

(function () {
  'use strict';

  var PAGE_SIZE = 12;
  var PLATFORMS = [
    { key: 'steam', label: 'Steam', icon: 'fa-steam-symbol', fa: 'fab' },
    { key: 'switch', label: 'Switch', mark: 'NS', fa: '' },
    { key: 'xbox', label: 'Xbox', icon: 'fa-xbox', fa: 'fab' },
    { key: 'epic', label: 'Epic', mark: 'EPIC', fa: '' },
    { key: 'playstation', label: 'PlayStation', icon: 'fa-playstation', fa: 'fab' }
  ];

  function str(value) {
    return value == null ? '' : String(value).trim();
  }

  function num(value, fallback) {
    var n = parseFloat(value);
    return isFinite(n) ? n : (fallback || 0);
  }

  function round1(value) {
    return Math.round(num(value) * 10) / 10;
  }

  function normalizeUrl(url) {
    var u = str(url);
    if (!u) return '';
    var lower = u.toLowerCase();
    if (lower.indexOf('javascript:') === 0 || lower.indexOf('data:') === 0) return '';
    if (/^(https?:)?\/\//i.test(u) || u.charAt(0) === '/') return u;
    return 'https://' + u;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function platformMeta(key) {
    for (var i = 0; i < PLATFORMS.length; i += 1) {
      if (PLATFORMS[i].key === key) return PLATFORMS[i];
    }
    return { key: key, label: key, fa: 'fas', icon: 'fa-gamepad' };
  }

  function platformIcon(key) {
    var meta = platformMeta(key);
    var icon;
    if (meta.mark) {
      icon = el('span', 'gp-mark', meta.mark);
      icon.setAttribute('aria-hidden', 'true');
      return icon;
    }
    icon = el('i', (meta.fa || 'fas') + ' ' + meta.icon);
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function normalizeAchievement(raw, platform, fallbackUrl) {
    if (!raw) return null;
    if (typeof raw === 'string') {
      var imageString = normalizeUrl(raw);
      return imageString ? { name: '成就', image: imageString, url: fallbackUrl || '' } : null;
    }
    if (typeof raw !== 'object') return null;
    var image = normalizeUrl(raw.image || raw.icon || raw.img || '');
    if (!image) return null;
    return {
      name: str(raw.name || raw.title) || '成就',
      image: image,
      url: normalizeUrl(raw.url) || fallbackUrl || ''
    };
  }

  function normalizeGame(raw, platform) {
    if (!raw || typeof raw !== 'object') return null;
    var appid = raw.appid != null && raw.appid !== '' ? String(raw.appid) : '';
    var name = str(raw.name || raw.title);
    if (!name) return null;

    var minutes = num(raw.playtime_forever, 0) || num(raw.minutes, 0);
    var hours = num(raw.hours, minutes > 0 ? minutes / 60 : 0);
    var twoWeekMinutes = num(raw.two_week_minutes, 0) || num(raw.playtime_2weeks, 0);
    var twoWeekHours = num(raw.two_week_hours, twoWeekMinutes > 0 ? twoWeekMinutes / 60 : 0);

    var cover = normalizeUrl(raw.cover);
    if (!cover && platform === 'steam' && appid) {
      cover = 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + encodeURIComponent(appid) + '/header.jpg';
    }

    var storeUrl = normalizeUrl(raw.store_url || raw.storeUrl || raw.store);
    if (!storeUrl && platform === 'steam' && appid) {
      storeUrl = 'https://store.steampowered.com/app/' + encodeURIComponent(appid) + '/';
    }
    var dbUrl = normalizeUrl(raw.db_url || raw.dbUrl);
    if (!dbUrl && platform === 'steam' && appid) {
      dbUrl = 'https://steamdb.info/app/' + encodeURIComponent(appid) + '/';
    }

    var achievementsUrl = normalizeUrl(
      raw.achievements_url || raw.achievement_url || raw.exophase_achievements_url ||
      raw.exophase_awards_url || raw.awards_url || raw.exophase_url || ''
    );
    if (!achievementsUrl && platform === 'steam' && appid) {
      achievementsUrl = 'https://steamcommunity.com/stats/' + encodeURIComponent(appid) + '/achievements';
    }

    var achievementsList = raw.achievements || raw.achievement_icons || [];
    if (!Array.isArray(achievementsList)) achievementsList = [];
    var achievements = achievementsList.map(function (item) {
      return normalizeAchievement(item, platform, achievementsUrl);
    }).filter(Boolean);

    var earned = raw.earned_achievements != null && raw.earned_achievements !== ''
      ? Math.max(0, Math.floor(num(raw.earned_achievements, 0)))
      : null;
    var total = raw.total_achievements != null && raw.total_achievements !== ''
      ? Math.max(0, Math.floor(num(raw.total_achievements, 0)))
      : (achievements.length || null);

    if (earned == null && total != null) earned = 0;

    var lastPlayed = str(raw.last_played || raw.lastPlayed);
    if (!lastPlayed && raw.rtime_last_played) {
      var date = new Date(num(raw.rtime_last_played) * 1000);
      if (!isNaN(date.getTime())) lastPlayed = date.toISOString().slice(0, 10);
    }

    return {
      appid: appid,
      name: name,
      cover: cover,
      hours: hours > 0 ? hours : 0,
      twoWeekHours: twoWeekHours > 0 ? twoWeekHours : 0,
      lastPlayed: lastPlayed,
      note: str(raw.note),
      storeUrl: storeUrl,
      dbUrl: dbUrl,
      achievementsUrl: achievementsUrl,
      achievements: achievements,
      earned: earned,
      total: total
    };
  }

  function readData() {
    var out = {};
    var node = document.getElementById('game-data');
    var parsed = null;
    if (node) {
      try { parsed = JSON.parse(node.textContent || '{}'); } catch (e) { parsed = null; }
    }
    if (Array.isArray(parsed)) parsed = { steam: parsed };
    if (!parsed || typeof parsed !== 'object') parsed = {};

    PLATFORMS.forEach(function (platform) {
      var rawList = Array.isArray(parsed[platform.key]) ? parsed[platform.key] : [];
      out[platform.key] = rawList.map(function (game) {
        return normalizeGame(game, platform.key);
      }).filter(Boolean);
    });
    return out;
  }

  function formatNumber(value) {
    var rounded = round1(value);
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
    return rounded.toFixed(1);
  }

  function formatHours(value) {
    return formatNumber(value) + ' 小时';
  }

  function getPageNumbers(total, current) {
    var pages = [];
    var i;
    if (total <= 7) {
      for (i = 1; i <= total; i += 1) pages.push(i);
      return pages;
    }
    if (current <= 4) return [1, 2, 3, 4, 5, '...', total];
    if (current >= total - 3) return [1, '...', total - 4, total - 3, total - 2, total - 1, total];
    return [1, '...', current - 1, current, current + 1, '...', total];
  }

  function createIconElement(className) {
    var icon = el('i', className);
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function buildCover(game, platformKey) {
    var meta = platformMeta(platformKey);
    var coverNode;
    if (game.storeUrl) {
      coverNode = el('a', 'gp-cover');
      coverNode.href = game.storeUrl;
      coverNode.target = '_blank';
      coverNode.rel = 'noopener noreferrer';
      coverNode.setAttribute('aria-label', '在商店查看《' + game.name + '》');
    } else {
      coverNode = el('div', 'gp-cover');
    }

    function showPlaceholder() {
      if (!coverNode) return;
      var old = coverNode.querySelector('.gp-cover-placeholder');
      if (old) return;
      var placeholder = el('div', 'gp-cover-placeholder');
      placeholder.appendChild(platformIcon(platformKey));
      placeholder.appendChild(el('span', 'gp-cover-placeholder-name', game.name));
      var img = coverNode.querySelector('img');
      if (img && img.parentNode === coverNode) coverNode.removeChild(img);
      coverNode.appendChild(placeholder);
    }

    if (game.cover) {
      var img = el('img');
      img.src = game.cover;
      img.alt = game.name + ' 封面';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', showPlaceholder);
      coverNode.appendChild(img);
    } else {
      showPlaceholder();
    }
    return coverNode;
  }

  function buildAchievements(game, platformKey) {
    if (game.total == null || game.total <= 0) return null;
    if (game.earned == null) return null;
    var supported = platformKey === 'steam' || platformKey === 'xbox' || platformKey === 'epic';
    if (!supported) return null;

    var preview = game.achievements.slice(0, 5);
    var hasMore = game.achievementsUrl && (game.total > preview.length || game.total > 5);
    if (!preview.length && !hasMore) return null;

    var area = el('div', 'gp-achievements');
    area.setAttribute('aria-label', '成就预览');

    preview.forEach(function (achievement) {
      var item = achievement.url ? el('a', 'gp-achievement') : el('span', 'gp-achievement');
      if (achievement.url) {
        item.href = achievement.url;
        item.target = '_blank';
        item.rel = 'noopener noreferrer';
      }
      item.title = achievement.name + '（已解锁）';
      var img = el('img');
      img.src = achievement.image;
      img.alt = achievement.name;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      });
      item.appendChild(img);
      area.appendChild(item);
    });

    if (hasMore) {
      var more = el('a', 'gp-achievement gp-achievement-more');
      more.href = game.achievementsUrl;
      more.target = '_blank';
      more.rel = 'noopener noreferrer';
      more.title = '查看全部成就';
      more.appendChild(createIconElement('fas fa-trophy'));
      more.appendChild(el('span', '', game.earned + '/' + game.total));
      area.appendChild(more);
    }

    return area.childNodes.length ? area : null;
  }

  function buildActions(game) {
    var actions = el('div', 'gp-actions');
    if (game.storeUrl) {
      var store = el('a', 'gp-action gp-action-primary');
      store.href = game.storeUrl;
      store.target = '_blank';
      store.rel = 'noopener noreferrer';
      store.appendChild(createIconElement('fas fa-store'));
      store.appendChild(el('span', '', '商店'));
      actions.appendChild(store);
    }
    if (game.dbUrl) {
      var db = el('a', 'gp-action');
      db.href = game.dbUrl;
      db.target = '_blank';
      db.rel = 'noopener noreferrer';
      db.appendChild(createIconElement('fas fa-chart-line'));
      db.appendChild(el('span', '', 'SteamDB'));
      actions.appendChild(db);
    }
    if (game.achievementsUrl && game.total > 0 && !(game.achievements && game.achievements.length)) {
      var ach = el('a', 'gp-action');
      ach.href = game.achievementsUrl;
      ach.target = '_blank';
      ach.rel = 'noopener noreferrer';
      ach.appendChild(createIconElement('fas fa-trophy'));
      ach.appendChild(el('span', '', '成就'));
      actions.appendChild(ach);
    }
    return actions.childNodes.length ? actions : null;
  }

  function buildCard(game, platformKey, index) {
    var card = el('article', 'gp-card');
    card.style.animationDelay = Math.min(index, 8) * 35 + 'ms';
    card.appendChild(buildCover(game, platformKey));

    var info = el('div', 'gp-info');
    var mainline = el('div', 'gp-mainline');
    var name = el('h2', 'gp-name');
    if (game.storeUrl) {
      var nameLink = el('a', '', game.name);
      nameLink.href = game.storeUrl;
      nameLink.target = '_blank';
      nameLink.rel = 'noopener noreferrer';
      name.appendChild(nameLink);
    } else {
      name.textContent = game.name;
    }
    mainline.appendChild(name);

    var meta = platformMeta(platformKey);
    var pill = el('span', 'gp-platform-pill');
    pill.appendChild(platformIcon(platformKey));
    pill.appendChild(el('span', '', meta.label));
    mainline.appendChild(pill);
    info.appendChild(mainline);

    var stats = el('div', 'gp-stats');

    var totalStat = el('span', 'gp-stat');
    totalStat.appendChild(createIconElement('fas fa-clock'));
    totalStat.appendChild(el('span', '', '总时长'));
    totalStat.appendChild(el('b', '', formatNumber(game.hours) + 'h'));
    stats.appendChild(totalStat);

    if (game.twoWeekHours > 0) {
      var recentStat = el('span', 'gp-stat gp-stat-recent');
      recentStat.appendChild(createIconElement('fas fa-fire'));
      recentStat.appendChild(el('span', '', '近两周'));
      recentStat.appendChild(el('b', '', formatNumber(game.twoWeekHours) + 'h'));
      stats.appendChild(recentStat);
    }

    if (game.lastPlayed) {
      var lastStat = el('span', 'gp-stat');
      lastStat.appendChild(createIconElement('fas fa-calendar-day'));
      lastStat.appendChild(el('span', '', '最近'));
      lastStat.appendChild(el('b', '', game.lastPlayed));
      stats.appendChild(lastStat);
    }

    if (game.total != null && game.total > 0 && game.earned != null) {
      var achievementStat = el('span', 'gp-stat');
      achievementStat.appendChild(createIconElement('fas fa-trophy'));
      achievementStat.appendChild(el('span', '', '成就'));
      achievementStat.appendChild(el('b', '', game.earned + '/' + game.total));
      stats.appendChild(achievementStat);
    }

    info.appendChild(stats);

    var progress = el('div', 'gp-progress');
    var percent = Math.max(0, Math.min(100, Math.floor((game.hours / 300) * 100)));
    var tone = 'low';
    if (game.hours >= 200) tone = 'legend';
    else if (game.hours >= 100) tone = 'high';
    else if (game.hours >= 30) tone = 'mid';
    progress.setAttribute('data-tone', tone);
    progress.setAttribute('role', 'img');
    progress.setAttribute('aria-label', '游玩时长 ' + formatHours(game.hours));
    progress.title = '已游玩 ' + formatHours(game.hours);
    var bar = el('span');
    bar.style.width = percent + '%';
    progress.appendChild(bar);
    info.appendChild(progress);

    if (game.note) {
      info.appendChild(el('p', 'gp-note', game.note));
    }

    var achievements = buildAchievements(game, platformKey);
    if (achievements) info.appendChild(achievements);

    var actions = buildActions(game);
    if (actions) info.appendChild(actions);

    card.appendChild(info);
    return card;
  }

  function init() {
    var root = document.getElementById('game-app');
    if (!root) return;
    if (root.getAttribute('data-gp-ready') === '1') return;
    root.setAttribute('data-gp-ready', '1');

    var data = readData();
    var activeKey = 'steam';
    var currentPage = 1;
    clear(root);

    var inner = el('div', 'gp-inner');
    root.appendChild(inner);

    var header = el('header', 'gp-header');
    var heading = el('div', 'gp-heading');
    heading.appendChild(el('p', 'gp-kicker', 'GAME LIBRARY'));
    heading.appendChild(el('h1', 'gp-title', '我的游戏库'));
    var summary = el('p', 'gp-summary');
    heading.appendChild(summary);
    header.appendChild(heading);

    var tabs = el('div', 'gp-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '游戏平台');
    PLATFORMS.forEach(function (platform) {
      var count = data[platform.key] ? data[platform.key].length : 0;
      var button = el('button', 'gp-tab');
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.setAttribute('data-platform', platform.key);
      button.setAttribute('aria-selected', platform.key === activeKey ? 'true' : 'false');
      if (platform.key === activeKey) button.className += ' active';
      button.appendChild(platformIcon(platform.key));
      button.appendChild(el('span', '', platform.label));
      button.appendChild(el('span', 'gp-tab-count', String(count)));
      button.addEventListener('click', function () {
        if (activeKey === platform.key) return;
        activeKey = platform.key;
        currentPage = 1;
        Array.prototype.forEach.call(tabs.children, function (tab) {
          var isActive = tab.getAttribute('data-platform') === activeKey;
          tab.className = 'gp-tab' + (isActive ? ' active' : '');
          tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });
        renderPanel();
      });
      tabs.appendChild(button);
    });
    header.appendChild(tabs);
    inner.appendChild(header);

    var panel = el('div', 'gp-panel');
    panel.setAttribute('role', 'tabpanel');
    inner.appendChild(panel);

    var pagination = el('nav', 'gp-pagination');
    pagination.setAttribute('aria-label', '游戏列表分页');
    inner.appendChild(pagination);

    function updateSummary() {
      var meta = platformMeta(activeKey);
      var games = data[activeKey] || [];
      var totalHours = 0;
      games.forEach(function (game) { totalHours += game.hours; });
      var text = meta.label + ' 共 ' + games.length + ' 款游戏';
      if (games.length) text += ' · 累计 ' + formatHours(totalHours);
      summary.textContent = text;
      panel.setAttribute('aria-label', meta.label + ' 游戏列表');
    }

    function renderPagination(totalPages) {
      clear(pagination);
      if (totalPages <= 1) {
        pagination.hidden = true;
        return;
      }
      pagination.hidden = false;

      function addButton(label, page, className, disabled, ariaLabel) {
        var btn = el('button', 'gp-page-btn' + (className ? ' ' + className : ''), label);
        btn.type = 'button';
        btn.disabled = !!disabled;
        if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
        if (!disabled) {
          btn.addEventListener('click', function () {
            if (page === currentPage) return;
            currentPage = page;
            renderPanel();
            scrollToTop();
          });
        }
        pagination.appendChild(btn);
      }

      addButton('', currentPage - 1, 'gp-page-arrow', currentPage === 1, '上一页');
      pagination.lastChild.appendChild(createIconElement('fas fa-chevron-left'));
      getPageNumbers(totalPages, currentPage).forEach(function (item) {
        if (item === '...') {
          pagination.appendChild(el('span', 'gp-page-ellipsis', '…'));
        } else {
          addButton(String(item), item, item === currentPage ? 'current' : '', false, '第 ' + item + ' 页');
        }
      });
      addButton('', currentPage + 1, 'gp-page-arrow', currentPage === totalPages, '下一页');
      pagination.lastChild.appendChild(createIconElement('fas fa-chevron-right'));
    }

    function renderEmpty(platformKey) {
      var meta = platformMeta(platformKey);
      var empty = el('div', 'gp-empty');
      var iconWrap = el('div', 'gp-empty-icon');
      iconWrap.appendChild(platformIcon(platformKey));
      empty.appendChild(iconWrap);
      empty.appendChild(el('h2', '', '还没有 ' + meta.label + ' 游戏数据'));
      empty.appendChild(el('p', '', '游戏库正在整理中，稍后再来看看吧。'));
      panel.appendChild(empty);
    }

    function renderPanel() {
      clear(panel);
      clear(pagination);
      updateSummary();

      var games = data[activeKey] || [];
      if (!games.length) {
        renderEmpty(activeKey);
        pagination.hidden = true;
        return;
      }

      var totalPages = Math.max(1, Math.ceil(games.length / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;
      var start = (currentPage - 1) * PAGE_SIZE;
      var pageGames = games.slice(start, start + PAGE_SIZE);

      var list = el('div', 'gp-list');
      pageGames.forEach(function (game, index) {
        list.appendChild(buildCard(game, activeKey, index));
      });
      panel.appendChild(list);
      renderPagination(totalPages);
    }

    renderPanel();
  }

  function scrollToTop() {
    var root = document.getElementById('game-app');
    if (!root) return;
    var top = root.getBoundingClientRect().top + window.pageYOffset - 84;
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
      window.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' });
    } catch (e) {
      window.scrollTo(0, Math.max(0, top));
    }
  }

  document.addEventListener('DOMContentLoaded', init);
  ['pjax:complete', 'pjax:success', 'pjax:end'].forEach(function (eventName) {
    document.addEventListener(eventName, init);
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) init();
  });
})();
