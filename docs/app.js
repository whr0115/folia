(function () {
  'use strict';

  var REPO_API = 'https://api.github.com/repos/whr0115/folia/releases?per_page=30';
  var FALLBACK = {
    tag: 'v0.7.29.25',
    version: '0.7.29.25',
    note: "## Folia 0.7.29.25（lite-extreme 分支 · Folia 原界面 C# 原生版） - 按 Folia 原界面重做 C# 界面层：全局深色 zinc 色板，移除 KaMusic 蓝紫渐变与液态玻璃 - 主壳、播放页、登录页、详情页统一为 Folia 视觉 - 仅保留 KaMusic 技术底座：AvaloniaLyrics、AvaloniaSilkEffects、BASS 音频与 KuGou.Net，快速启动与歌词流畅不卡 - 帮助页只留捐赠，保留仿图更新弹窗与下载页跳转 构建 commit: `34bdd0acd83a1f0188435e59367cf92ce8589143`",
    url: 'https://github.com/whr0115/folia/releases/download/v0.7.29.25/folia-0.7.29.25-lite-extreme-arm64-release.apk',
    size: 44515635
  };
  var MAIN_FALLBACK = {
    tag: 'v0.7.29.18',
    note: '主分支：完整功能版，需要较大的内存和储存以及较高的 Web 版本。',
    url: 'https://github.com/whr0115/folia/releases/download/v0.7.29.18/folia-0.7.29.18-a77b912-release-signed.apk',
    file: 'folia-0.7.29.18-a77b912-release-signed.apk',
    size: 168974064
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function setText(sel, text) { $$(sel).forEach(function (el) { el.textContent = text; }); }
  function setHref(sel, href) { $$(sel).forEach(function (el) { el.setAttribute('href', href); }); }
  function mb(bytes) { return bytes ? (bytes / 1048576).toFixed(1) + ' MB' : ''; }
  function routeAttr(url, name, size) {
    return 'class="dl" data-route=\'' + escapeHtml(JSON.stringify({
      url: url, name: name || (url || '').split('/').pop(), size: Number(size) || 0
    })) + '\'';
  }
  function setBranch(key, item) {
    var el = $('[data-branch="' + key + '"]');
    if (!el || !item || !item.url) return;
    el.classList.add('dl');
    el.setAttribute('href', item.url);
    el.setAttribute('data-route', JSON.stringify({
      url: item.url, name: item.file || item.url.split('/').pop(), size: Number(item.size) || 0
    }));
    setText('[data-branch-' + key + '-tag]', item.tag || '');
    setText('[data-branch-' + key + '-size]', mb(item.size));
  }
  function setDownloadRoutes(info) {
    $$('[data-download]').forEach(function (a) {
      a.classList.add('dl');
      a.setAttribute('data-route', JSON.stringify({
        url: info.url, name: info.name || (info.url || '').split('/').pop(), size: Number(info.size) || 0
      }));
    });
  }

  /* ---------- scroll UI ---------- */
  var header = $('[data-header]');
  var progress = $('[data-progress]');
  function onScroll() {
    var y = window.scrollY || 0;
    var h = document.documentElement.scrollHeight - window.innerHeight;
    if (progress) {
      progress.style.transform = 'scaleX(' + (h > 0 ? Math.min(1, y / h) : 0) + ')';
      progress.classList.toggle('is-on', y > 20);
    }
    if (header) header.classList.toggle('is-scrolled', y > 16);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- entrance animation ---------- */
  var flies = $$('[data-fly]');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    flies.forEach(function (el) { io.observe(el); });
  } else {
    flies.forEach(function (el) { el.classList.add('is-in'); });
  }
  document.documentElement.setAttribute('data-motion-init', '');

  /* ---------- mobile nav ---------- */
  var toggle = $('[data-menu-toggle]');
  var mobileNav = $('[data-mobile-nav]');
  function closeNav() {
    if (!toggle || !mobileNav) return;
    toggle.setAttribute('aria-expanded', 'false');
    mobileNav.classList.remove('is-open');
    mobileNav.setAttribute('aria-hidden', 'true');
  }
  if (toggle && mobileNav) {
    toggle.addEventListener('click', function () {
      var open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      mobileNav.classList.toggle('is-open', open);
      mobileNav.setAttribute('aria-hidden', String(!open));
    });
    $$('a', mobileNav).forEach(function (a) { a.addEventListener('click', closeNav); });
  }

  /* ---------- version dropdown ---------- */
  var verToggle = $('[data-version-toggle]');
  var verMenu = $('[data-version-menu]');
  function closeMenu() {
    if (!verToggle || !verMenu) return;
    verToggle.setAttribute('aria-expanded', 'false');
    verMenu.hidden = true;
  }
  if (verToggle && verMenu) {
    verMenu.hidden = true;
    verToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = verToggle.getAttribute('aria-expanded') !== 'true';
      verToggle.setAttribute('aria-expanded', String(open));
      verMenu.hidden = !open;
    });
    document.addEventListener('click', function (e) {
      if (!verMenu.contains(e.target) && !verToggle.contains(e.target)) closeMenu();
    });
  }

  function applySelected(item) {
    if (!item) return;
    var tag = item.tag || FALLBACK.tag;
    setText('[data-version-btn]', tag);
    setText('[data-release-version]', tag);
    if (item.note) setText('[data-release-note]', item.note);
    $$('[data-version]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-version') === tag);
    });
    closeMenu();
  }

  if (verMenu) {
    verMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-version]');
      if (!btn) return;
      applySelected({
        tag: btn.getAttribute('data-version'),
        url: btn.getAttribute('data-url'),
        note: btn.getAttribute('data-note'),
        file: btn.getAttribute('data-file'),
        size: Number(btn.getAttribute('data-size')) || 0
      });
    });
  }

  $$('[data-channel-btn]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      $$('[data-channel-btn]').forEach(function (b) { b.classList.remove('is-active'); });
      btn.classList.add('is-active');
      if (btn.getAttribute('data-channel') === 'history' && verToggle) {
        verToggle.click();
      } else {
        closeMenu();
      }
    });
  });

  /* ---------- OS detection ---------- */
  var ua = navigator.userAgent || '';
  var isAndroid = /Android/i.test(ua);
  setText('[data-os-matched]', isAndroid ? '已识别 Android 设备' : 'Android 安装包 · 手机端适用');

  /* ---------- live GitHub releases ---------- */
  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderReleases(releases) {
    var valid = releases.filter(function (r) {
      return !r.draft && /^v\d+\.\d+\.\d+/.test(r.tag_name || '') &&
        (r.assets || []).some(function (a) { return /\.apk$/i.test(a.name); });
    });
    if (!valid.length) return;

    function apkOf(r) {
      return (r.assets || []).find(function (x) { return /\.apk$/i.test(x.name); });
    }
    function itemOf(r) {
      var x = apkOf(r);
      return x ? {
        tag: r.tag_name, url: x.browser_download_url, size: x.size, file: x.name,
        note: (r.body || FALLBACK.note).trim().replace(/\r/g, '')
      } : null;
    }
    var mainRel = valid.find(function (r) { var x = apkOf(r); return x && !/lite-extreme/i.test(x.name); });
    var liteRel = valid.find(function (r) { var x = apkOf(r); return x && /lite-extreme/i.test(x.name); });
    if (mainRel) setBranch('main', itemOf(mainRel));
    if (liteRel) setBranch('lite', itemOf(liteRel));

    var first = itemOf(liteRel || mainRel || valid[0]);
    applySelected(first);
    setText('[data-live-version]', first.tag);
    setText('[data-hero-version]', first.tag.replace(/^v/, ''));
    setText('[data-latest-note]', '最新 ' + first.tag);
    setText('[data-release-status]', '已同步最新发行版');
    $('[data-release-status]').classList.add('is-ok');

    var list = $('[data-version-list]');
    if (list) {
      list.innerHTML = '<div class="ver-head">正式发行版</div>' + valid.map(function (r, i) {
        var x = apkOf(r);
        var note = (r.body || '').trim().split('\n')[0].replace(/^[-*]\s*/, '');
        return '<button type="button" class="ver-item' + (i === 0 ? ' is-active' : '') + '"' +
          ' data-version="' + escapeHtml(r.tag_name) + '"' +
          ' data-url="' + escapeHtml(x.browser_download_url) + '"' +
          ' data-size="' + Number(x.size || 0) + '"' +
          ' data-note="' + escapeHtml((r.body || '').trim()) + '" data-file="' + escapeHtml(x.name) + '">' +
          '<b>' + escapeHtml(r.tag_name) + '</b>' +
          '<span>' + (i === 0 ? '最新 · ' : '') + escapeHtml(note.slice(0, 22)) + '</span>' +
          '</button>';
      }).join('');
    }

    var rows = $('[data-release-list]');
    if (rows) {
      rows.innerHTML = valid.map(function (r, i) {
        var x = apkOf(r);
        var body = (r.body || '').trim().replace(/\r/g, '').replace(/\n+/g, ' ');
        return '<div class="ver-row' + (i === 0 ? ' is-latest' : '') + '">' +
          '<div><b>' + escapeHtml(r.tag_name) + '</b>' + (i === 0 ? '<span>最新</span>' : '') + '</div>' +
          '<p>' + escapeHtml(body || FALLBACK.note) + '</p>' +
          '<a ' + routeAttr(x.browser_download_url, x.name, x.size) + ' href="' + escapeHtml(x.browser_download_url) + '" target="_blank" rel="noreferrer">下载 APK</a>' +
          '</div>';
      }).join('');
    }
  }

  fetch(REPO_API, { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function (data) { if (Array.isArray(data)) renderReleases(data); })
    .catch(function () {
      setText('[data-release-status]', '离线展示 · 发行版信息以 GitHub 为准');
    });
  /* ---------- 静态回退数据（两个分支下载键） ---------- */
  setBranch('main', MAIN_FALLBACK);
  setBranch('lite', FALLBACK);
})();
