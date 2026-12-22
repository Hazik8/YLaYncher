/* ============================================================
   Y LaYncher — landing page logic
   Релизы берутся из GitHub Releases:
   1) сначала статический releases.json (его обновляет GitHub Actions);
   2) если файла нет — напрямую из GitHub API.
   ============================================================ */

(function () {
  'use strict';

  const cfg = window.YL_CONFIG || {};

  function detectRepoFromLocation() {
    const host = location.hostname.toLowerCase();
    if (!host.endsWith('.github.io')) return '';
    const owner = host.slice(0, -'.github.io'.length);
    const segments = location.pathname.split('/').filter(Boolean);
    if (!segments.length) return `${owner}/${owner}.github.io`;
    return `${owner}/${segments[0]}`;
  }

  let repo = String(cfg.repo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.includes('YOUR_GITHUB_LOGIN')) {
    repo = detectRepoFromLocation() || repo;
  }
  const isConfigured = /^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.includes('YOUR_GITHUB_LOGIN');
  const configuredRepoUrl = String(cfg.repoUrl || '');
  const repoUrl = isConfigured
    ? (configuredRepoUrl && !configuredRepoUrl.includes('YOUR_GITHUB_LOGIN')
      ? configuredRepoUrl
      : `https://github.com/${repo}`).replace(/\/$/, '')
    : '';
  const releasesUrl = repoUrl ? `${repoUrl}/releases` : '';
  const apiUrl = isConfigured ? `https://api.github.com/repos/${repo}/releases?per_page=30` : '';
  const feedUrl = cfg.releaseFeed || 'releases.json';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  let releases = [];

  /* ---------------- helpers ---------------- */

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(value) {
    const url = String(value || '');
    return /^https?:\/\//i.test(url) ? escapeHtml(url) : '#';
  }

  function formatBytes(bytes) {
    const size = Number(bytes) || 0;
    if (!size) return 'размер неизвестен';
    if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} КБ`;
    const mb = size / (1024 * 1024);
    return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1).replace('.', ',')} МБ`;
  }

  function formatDate(value, short) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'дата неизвестна';
    try {
      return new Intl.DateTimeFormat('ru-RU', short
        ? { day: '2-digit', month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'long', year: 'numeric' }
      ).format(date);
    } catch {
      return date.toLocaleDateString('ru-RU');
    }
  }

  function plural(number, one, few, many) {
    const n = Math.abs(Number(number) || 0) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 > 1 && n1 < 5) return few;
    if (n1 === 1) return one;
    return many;
  }

  function detectPlatform(name) {
    const n = String(name || '').toLowerCase();
    if (/\.(exe|msi)$/.test(n) || /win(dows)?|setup/.test(n) && /\.(exe|msi|zip)$/.test(n)) return 'windows';
    if (/\.(dmg|pkg)$/.test(n) || /mac|darwin|osx/.test(n)) return 'macos';
    if (/\.(appimage|deb|rpm)$/.test(n) || /linux/.test(n)) return 'linux';
    return 'other';
  }

  function platformLabel(platform) {
    return {
      windows: 'Windows',
      macos: 'macOS',
      linux: 'Linux',
      other: 'Архив',
    }[platform] || 'Файл';
  }

  function downloadLabel(platform) {
    if (platform === 'windows') return 'Скачать для Windows';
    if (platform === 'macos') return 'Скачать для macOS';
    if (platform === 'linux') return 'Скачать для Linux';
    return 'Скачать архив';
  }

  function platformIcon(platform) {
    return {
      windows: 'i-windows',
      macos: 'i-apple',
      linux: 'i-linux',
    }[platform] || 'i-download';
  }

  function isLiteAsset(asset) {
    return /lite/i.test(String(asset?.name || ''));
  }

  function isInstaller(name) {
    const n = String(name || '').toLowerCase();
    if (!n || /\.(blockmap|yml|yaml|json|txt|sha256|sig|asc)$/.test(n)) return false;
    return /\.(exe|msi|dmg|pkg|appimage|deb|rpm|zip|7z|tar\.gz)$/.test(n);
  }

  function normalizeAsset(raw) {
    const name = String(raw.name || '');
    if (!isInstaller(name)) return null;
    const url = raw.browser_download_url || raw.url;
    if (!url) return null;
    const platform = raw.platform || detectPlatform(name);
    return {
      name,
      url,
      size: Number(raw.size) || 0,
      downloads: Number(raw.downloads != null ? raw.downloads : raw.download_count) || 0,
      platform,
    };
  }

  function normalizeRelease(raw) {
    if (!raw || raw.draft) return null;
    const assets = (Array.isArray(raw.assets) ? raw.assets : [])
      .map(normalizeAsset)
      .filter(Boolean);
    const tag = raw.tag || raw.tag_name || '';
    if (!tag) return null;
    return {
      tag,
      name: raw.name || tag,
      url: raw.html_url || raw.url || '',
      publishedAt: raw.publishedAt || raw.published_at || raw.created_at || '',
      prerelease: Boolean(raw.prerelease),
      body: String(raw.body || ''),
      assets,
      downloads: assets.reduce((sum, asset) => sum + asset.downloads, 0),
    };
  }

  function summaryFromBody(body) {
    let text = String(body || '');
    if (!text.trim()) return '';
    text = text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/^[-*+]\s+/gm, '• ')
      .replace(/^(что нового|изменения|changelog|what'?s new)[:\s-]*/i, '')
      .replace(/[*_~`>]/g, '')
      .replace(/\r/g, '')
      .replace(/\n{2,}/g, ' ')
      .replace(/\n/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (text.length <= 240) return text;
    const cut = text.slice(0, 240);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 180)).trim()}…`;
  }

  function bodyLines(body) {
    return String(body || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .map((line) => line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, ''))
      .map((line) => line
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/[*_~`>#]/g, ''))
      .map((line) => line.replace(/\s{2,}/g, ' ').trim())
      .filter((line, index) => line && !(
        index === 0 && /^(что нового|изменения|changelog|what'?s new)[:\s-]*/i.test(line)
      ))
      .slice(0, 10);
  }

  function primaryAsset(release) {
    if (!release || !release.assets.length) return null;
    // Полная версия — не Lite: Lite-установщик лежит в том же релизе
    // отдельным файлом и скачивается своей кнопкой.
    const full = release.assets.filter((asset) => !isLiteAsset(asset));
    const windows = full.filter((asset) => asset.platform === 'windows');
    const notArm = (asset) => !/arm64|aarch64/i.test(asset.name);
    return (
      windows.find((asset) => /setup|install/i.test(asset.name) && notArm(asset)) ||
      windows.find(notArm) ||
      windows.find((asset) => /setup|install/i.test(asset.name)) ||
      windows[0] ||
      full[0] ||
      null
    );
  }

  function latestRelease() {
    return releases.find((release) => !release.prerelease) || releases[0] || null;
  }

  /* Lite-установщик из самого свежего релиза, где он есть: кнопка Lite
     всегда ведёт на последнюю версию, а не на захардкоженный тег. */
  function latestLiteAsset() {
    for (const release of releases) {
      const asset = release.assets.find(isLiteAsset);
      if (asset) return { release, asset };
    }
    return null;
  }

  function renderLiteButton() {
    const button = $('#lite-download');
    if (!button) return;
    const lite = latestLiteAsset();
    button.hidden = !lite;
    if (!lite) return;
    button.href = lite.asset.url;
    button.removeAttribute('target');
    button.removeAttribute('rel');
    button.setAttribute('download', lite.asset.name);
    const meta = $('#lite-download-meta', button);
    if (meta) meta.textContent = `${lite.release.tag} · ${formatBytes(lite.asset.size)}`;
  }

  function setRepoLinks() {
    $$('[data-repo-link]').forEach((link) => {
      if (repoUrl) {
        link.href = repoUrl;
        link.target = '_blank';
        link.rel = 'noopener';
      } else {
        link.href = '#download';
        link.removeAttribute('target');
        link.removeAttribute('rel');
      }
    });

    $$('[data-releases-link]').forEach((link) => {
      if (releasesUrl) {
        link.href = releasesUrl;
        link.target = '_blank';
        link.rel = 'noopener';
      } else {
        link.href = '#download';
        link.removeAttribute('target');
        link.removeAttribute('rel');
      }
    });
  }

  /* ---------------- hero ---------------- */

  function renderHero() {
    const latest = latestRelease();
    const asset = primaryAsset(latest);
    const versionEl = $('#hero-version');
    const sizeEl = $('#hero-size');
    const dateEl = $('#hero-date');
    const metaEl = $('#hero-download-meta');
    const heroBtn = $('#hero-download');
    const ctaBtn = $('#cta-download');

    if (versionEl) versionEl.textContent = latest ? latest.tag : cfg.fallbackVersion || 'v1.0.0';
    if (dateEl) dateEl.textContent = latest ? `обновлено ${formatDate(latest.publishedAt)}` : 'обновлено недавно';

    if (asset) {
      if (sizeEl) sizeEl.textContent = `${platformLabel(asset.platform)} · ${formatBytes(asset.size)}`;
      if (metaEl) metaEl.textContent = `${asset.name} · ${formatBytes(asset.size)}`;
      [heroBtn, ctaBtn].forEach((button) => {
        if (!button) return;
        button.href = asset.url;
        button.removeAttribute('target');
        button.removeAttribute('rel');
        button.setAttribute('download', asset.name);
      });
      const label = heroBtn && $('strong', heroBtn);
      if (label) label.textContent = downloadLabel(asset.platform);
      const ctaLabel = ctaBtn && $('strong', ctaBtn);
      if (ctaLabel) ctaLabel.textContent = 'Скачать Y LaYncher';
    } else {
      if (sizeEl) sizeEl.textContent = 'Windows · .exe';
      if (metaEl) metaEl.textContent = latest ? 'Открыть релиз' : 'Последний релиз';
      [heroBtn, ctaBtn].forEach((button) => {
        if (!button) return;
        button.href = releasesUrl || '#download';
        button.removeAttribute('download');
        if (releasesUrl) {
          button.target = '_blank';
          button.rel = 'noopener';
        }
      });
    }
  }

  /* ---------------- releases ---------------- */

  function skeletonMarkup() {
    return `
      <div class="latest-skeleton">
        <span class="sk sk-line-sm"></span>
        <span class="sk sk-line-lg"></span>
        <span class="sk sk-line"></span>
        <span class="sk sk-btn"></span>
      </div>`;
  }

  function setupMarkup() {
    return `
      <div class="latest-empty">
        <span class="empty-icon"><svg><use href="#i-github"/></svg></span>
        <h3>Подключите репозиторий</h3>
        <p>Укажите владельца и название репозитория в <code>site/config.js</code> — или опубликуйте сайт через GitHub Actions: конфигурация подставится автоматически.</p>
        <a class="btn btn-primary" href="https://github.com/new" target="_blank" rel="noopener">
          <svg><use href="#i-github"/></svg> Создать репозиторий
        </a>
      </div>`;
  }

  function emptyMarkup() {
    return `
      <div class="latest-empty">
        <span class="empty-icon"><svg><use href="#i-download"/></svg></span>
        <h3>Релизов пока нет</h3>
        <p>Соберите установщик командой <code>npm run dist</code> и прикрепите файл к релизу на GitHub — он появится здесь автоматически.</p>
        ${releasesUrl
          ? `<a class="btn btn-ghost" href="${safeUrl(releasesUrl)}" target="_blank" rel="noopener"><svg><use href="#i-github"/></svg> Открыть GitHub Releases</a>`
          : ''}
      </div>`;
  }

  function assetButton(asset) {
    return `
      <a class="asset-btn" href="${safeUrl(asset.url)}" target="_blank" rel="noopener" title="${escapeHtml(asset.name)}">
        <svg><use href="#${platformIcon(asset.platform)}"/></svg>
        ${escapeHtml(platformLabel(asset.platform))}${isLiteAsset(asset) ? ' · Lite' : ''} · ${escapeHtml(formatBytes(asset.size))}
      </a>`;
  }

  function renderLatest() {
    const card = $('#latest-release');
    if (!card) return;
    card.setAttribute('aria-busy', 'false');

    const latest = latestRelease();
    if (!latest) {
      card.innerHTML = isConfigured ? emptyMarkup() : setupMarkup();
      return;
    }

    const asset = primaryAsset(latest);
    const summary = summaryFromBody(latest.body) ||
      'Свежая сборка Y LaYncher: установка версий, модлоадеры, аккаунт Microsoft и аккуратный интерфейс.';
    const otherAssets = latest.assets
      .filter((item) => item !== asset && !isLiteAsset(item))
      .slice(0, 4);
    const platforms = Array.from(new Set(latest.assets.map((item) => platformLabel(item.platform)))).join(' · ');
    const downloads = latest.downloads || latest.assets.reduce((sum, item) => sum + item.downloads, 0);
    const notes = bodyLines(latest.body);
    const notesHtml = notes.length
      ? `<details class="release-notes">
           <summary>
             <svg><use href="#i-list"/></svg> Что нового в ${escapeHtml(latest.tag)}
             <svg class="chev"><use href="#i-chevron"/></svg>
           </summary>
           <ul>${notes.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
           ${notes.length >= 10 ? '<p class="notes-foot">Полный текст релиза доступен на странице выпуска.</p>' : ''}
         </details>`
      : '';

    card.innerHTML = `
      <div class="latest-inner">
        <div class="latest-main">
          <div class="latest-top">
            <span class="latest-tag${latest.prerelease ? ' pre' : ''}">${latest.prerelease ? 'Пробный релиз' : 'Последний релиз'}</span>
            <span class="latest-date">${escapeHtml(formatDate(latest.publishedAt))}</span>
          </div>
          <h3>Y LaYncher <span>${escapeHtml(latest.tag)}</span></h3>
          <p class="latest-summary">${escapeHtml(summary)}</p>
          <div class="latest-stats">
            <span><svg><use href="#i-download"/></svg> <b>${downloads.toLocaleString('ru-RU')}</b>&nbsp;${plural(downloads, 'скачивание', 'скачивания', 'скачиваний')}</span>
            <span><svg><use href="#i-cube"/></svg> <b>${latest.assets.length}</b>&nbsp;${plural(latest.assets.length, 'файл', 'файла', 'файлов')}</span>
            ${platforms ? `<span><svg><use href="#i-windows"/></svg> ${escapeHtml(platforms)}</span>` : ''}
          </div>
          ${notesHtml}
        </div>
        <div class="latest-actions">
          ${asset
            ? `<a class="btn btn-primary btn-lg" href="${safeUrl(asset.url)}" download="${escapeHtml(asset.name)}">
                 <svg><use href="#i-download"/></svg>
                 <span class="btn-stack">
                   <strong>${escapeHtml(downloadLabel(asset.platform))}</strong>
                   <small>${escapeHtml(asset.name)} · ${escapeHtml(formatBytes(asset.size))}</small>
                 </span>
               </a>`
            : `<a class="btn btn-ghost btn-lg" href="${safeUrl(latest.url)}" target="_blank" rel="noopener">
                 <svg><use href="#i-external"/></svg> Открыть релиз
               </a>`}
          ${latest.url ? `<a class="link-btn" href="${safeUrl(latest.url)}" target="_blank" rel="noopener">Страница релиза <svg><use href="#i-external"/></svg></a>` : ''}
          ${otherAssets.length ? `<div class="asset-row">${otherAssets.map(assetButton).join('')}</div>` : ''}
        </div>
      </div>`;
  }

  function renderReleaseList() {
    const list = $('#releases-list');
    if (!list) return;

    if (!releases.length) {
      list.innerHTML = `<div class="release-empty">${isConfigured
        ? 'Здесь появятся релизы, опубликованные в GitHub.'
        : 'Подключите GitHub-репозиторий, чтобы показывать релизы.'}</div>`;
      return;
    }

    const latest = latestRelease();
    list.innerHTML = releases.map((release) => {
      const isLatest = latest && release.tag === latest.tag;
      const badges = [
        isLatest ? '<span class="release-badge">latest</span>' : '',
        release.prerelease ? '<span class="release-badge pre">pre</span>' : '',
      ].join('');
      const assets = release.assets.slice(0, 3).map((asset) => `
        <a class="asset-btn" href="${safeUrl(asset.url)}" target="_blank" rel="noopener" title="${escapeHtml(asset.name)}">
          <svg><use href="#${platformIcon(asset.platform)}"/></svg>
          ${escapeHtml(platformLabel(asset.platform))}${isLiteAsset(asset) ? ' · Lite' : ''}
        </a>`).join('');
      const setupDownloads = release.assets
        .filter((asset) => !isLiteAsset(asset))
        .reduce((sum, asset) => sum + (asset.downloads || 0), 0);
      const releaseLink = release.url
        ? `<a class="asset-btn" href="${safeUrl(release.url)}" target="_blank" rel="noopener" title="Страница релиза на GitHub">
             <svg><use href="#i-external"/></svg> Релиз
           </a>`
        : '';
      return `
        <article class="release-item${isLatest ? ' is-latest' : ''}">
          <span class="release-dot" aria-hidden="true"></span>
          <div class="release-info">
            <span class="release-version">${escapeHtml(release.tag)}</span>
            ${badges}
            <span class="release-date" title="${escapeHtml(formatDate(release.publishedAt))}">${escapeHtml(formatDate(release.publishedAt, true))}</span>
            <span class="release-downloads" title="Скачивания файла Setup полной версии"><svg><use href="#i-download"/></svg> ${setupDownloads.toLocaleString('ru-RU')} ${plural(setupDownloads, 'скачивание', 'скачивания', 'скачиваний')}</span>
          </div>
          <div class="release-assets">
            ${assets}
            ${releaseLink}
          </div>
        </article>`;
    }).join('');
  }

  function updateCopyLink() {
    const button = $('#copy-download');
    if (!button) return;
    const asset = primaryAsset(latestRelease());
    button.hidden = !asset || !/^https?:\/\//i.test(asset.url || '');
    button.dataset.url = asset ? asset.url : '';
  }

  function renderAll() {
    renderHero();
    renderLatest();
    renderReleaseList();
    renderLiteButton();
    updateCopyLink();
  }

  function setLoading() {
    const card = $('#latest-release');
    const list = $('#releases-list');
    if (card) {
      card.setAttribute('aria-busy', 'true');
      card.innerHTML = skeletonMarkup();
    }
    if (list) list.innerHTML = '<div class="release-loading">Загружаем релизы из GitHub…</div>';
  }

  /* ---------------- data loading ---------------- */

  async function loadLocalFeed(force) {
    try {
      const url = force ? `${feedUrl}?t=${Date.now()}` : feedUrl;
      const response = await fetch(url, { cache: force ? 'no-store' : 'default' });
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data.releases) ? data.releases.map(normalizeRelease).filter(Boolean) : [];
    } catch {
      return [];
    }
  }

  async function loadFromApi() {
    if (!apiUrl) return [];
    try {
      const response = await fetch(apiUrl, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        console.warn(`[Y LaYncher] GitHub API ответил ${response.status}`);
        return [];
      }
      const data = await response.json();
      return Array.isArray(data) ? data.map(normalizeRelease).filter(Boolean) : [];
    } catch (error) {
      console.warn('[Y LaYncher] Не удалось загрузить релизы из GitHub API:', error);
      return [];
    }
  }

  function sortReleases(items) {
    return items.sort((a, b) => {
      const dateA = new Date(a.publishedAt).getTime() || 0;
      const dateB = new Date(b.publishedAt).getTime() || 0;
      return dateB - dateA;
    });
  }

  async function loadReleases(force) {
    if (force) setLoading();

    let items = [];

    // Кнопка «Обновить» сначала спрашивает GitHub API, чтобы показать
    // релиз, который появился после последней сборки сайта.
    if (force && isConfigured) items = await loadFromApi();

    if (!items.length) items = await loadLocalFeed(force);

    if (!items.length && isConfigured && !force) items = await loadFromApi();

    // Статический releases.json может отставать от GitHub (старая сборка
    // сайта, локальный просмотр). Если в нём нет Lite-установщика, а в
    // GitHub-релизах он уже есть — берём данные из API, иначе кнопка
    // Lite на сайте так и не появится.
    const hasLite = (list) => list.some((release) => release.assets.some(isLiteAsset));
    if (!force && isConfigured && items.length && !hasLite(items)) {
      const fromApi = await loadFromApi();
      if (fromApi.length && hasLite(fromApi)) items = fromApi;
    }

    releases = sortReleases(items);
    renderAll();
  }

  /* ---------------- UI behaviour ---------------- */

  function initHeader() {
    const header = $('.site-header');
    const onScroll = () => {
      if (header) header.classList.toggle('scrolled', window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    const menuButton = $('#menu-btn');
    const nav = $('#nav');
    if (menuButton && nav) {
      const setOpen = (open) => {
        menuButton.setAttribute('aria-expanded', String(open));
        menuButton.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
        nav.classList.toggle('open', open);
      };
      menuButton.addEventListener('click', () => {
        setOpen(menuButton.getAttribute('aria-expanded') !== 'true');
      });
      nav.addEventListener('click', (event) => {
        if (event.target.closest('a')) setOpen(false);
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') setOpen(false);
      });
      window.addEventListener('resize', () => {
        if (window.innerWidth > 940) setOpen(false);
      });
    }
  }

  function initAnchorScroll() {
    // Нативный переход по якорю на длинных страницах идёт слишком медленно и
    // заголовок может оказаться под шапкой — скроллим сами к началу секции.
    document.addEventListener('click', (event) => {
      const link = event.target.closest && event.target.closest('a[href^="#"]');
      if (!link) return;
      const id = link.getAttribute('href');
      if (!id || id === '#') return;
      const target = document.querySelector(id);
      if (!target) return;
      event.preventDefault();
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      history.replaceState(null, '', id);
    });
  }

  function initReveal() {
    const targets = $$('.section-head, .feature-card, .shot-card, .step-card, .benefits-panel, .benefit-card, .requirements, .faq, .latest-card, .install-note, .release-head, .cta-card');
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      targets.forEach((element) => element.classList.add('visible'));
      return;
    }
    targets.forEach((element) => element.classList.add('reveal'));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    targets.forEach((element) => observer.observe(element));

    // Страховка: контент не должен остаться невидимым, если IntersectionObserver
    // не сработал (старый браузер, встроенный просмотрщик, печать страницы).
    window.setTimeout(() => {
      targets.forEach((element) => element.classList.add('visible'));
    }, 2200);
  }

  function initDemo() {
    const buttons = $$('[data-demo-tab]');
    const panels = $$('[data-demo-panel]');
    if (!buttons.length || !panels.length) return;

    const select = (button) => {
      const name = button.dataset.demoTab;
      buttons.forEach((item) => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', String(active));
      });
      panels.forEach((panel) => {
        panel.hidden = panel.dataset.demoPanel !== name;
      });
    };

    buttons.forEach((button, index) => {
      button.addEventListener('click', () => select(button));
      button.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const next = buttons[(index + step + buttons.length) % buttons.length];
        next.focus();
        select(next);
      });
    });
  }

  function initFaq() {
    const button = $('#faq-toggle-all');
    const items = $$('.faq-item');
    if (!button || !items.length) return;
    const label = $('span', button);
    const sync = () => {
      const allOpen = items.every((item) => item.open);
      if (label) label.textContent = allOpen ? 'Свернуть всё' : 'Развернуть всё';
    };
    button.addEventListener('click', () => {
      const open = !items.every((item) => item.open);
      items.forEach((item) => { item.open = open; });
      sync();
    });
    items.forEach((item) => item.addEventListener('toggle', sync));
    sync();
  }

  function initScrollUI() {
    const bar = $('#scroll-progress');
    const toTop = $('#to-top');
    const navLinks = $$('.nav a[href^="#"]');
    const sections = navLinks
      .map((link) => $(link.getAttribute('href')))
      .filter(Boolean);
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;

    const update = () => {
      frame = 0;
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (bar) bar.style.width = `${max ? Math.min(100, (window.scrollY / max) * 100) : 0}%`;
      if (toTop) toTop.hidden = window.scrollY < 500;

      const marker = window.scrollY + Math.min(280, window.innerHeight * 0.35);
      // Выбираем самую нижнюю секцию, чей верх уже прошёл marker, — по позиции
      // в документе, а не по порядку ссылок в меню (иначе пункты, стоящие в
      // меню не по порядку страниц, никогда не подсвечиваются).
      let active = '';
      let activeTop = -Infinity;
      sections.forEach((section) => {
        const top = section.getBoundingClientRect().top + window.scrollY;
        if (top <= marker && top >= activeTop) {
          activeTop = top;
          active = section.id;
        }
      });
      navLinks.forEach((link) => {
        link.classList.toggle('is-active', link.getAttribute('href') === `#${active}`);
      });
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();

    if (toTop) {
      toTop.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      });
    }
  }

  function initCopyLink() {
    const button = $('#copy-download');
    if (!button) return;
    const label = $('span', button);
    let timer = 0;

    button.addEventListener('click', async () => {
      const url = button.dataset.url || '';
      if (!url) return;
      let copied = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(url);
          copied = true;
        }
      } catch { /* fall back to the legacy method below */ }
      if (!copied) {
        const area = document.createElement('textarea');
        area.value = url;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        area.remove();
      }
      if (!copied) return;
      button.classList.add('copied');
      if (label) label.textContent = 'Ссылка скопирована';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        button.classList.remove('copied');
        if (label) label.textContent = 'Скопировать ссылку';
      }, 2200);
    });
  }

  function initSpotlight() {
    if (!window.matchMedia || window.matchMedia('(pointer: coarse)').matches) return;
    $$('.feature-card, .step-card, .benefit-card').forEach((card) => {
      card.addEventListener('pointermove', (event) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--spot-x', `${(event.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--spot-y', `${(event.clientY - rect.top).toFixed(1)}px`);
      });
    });
  }

  function initParallax() {
    const visual = $('#hero-visual');
    const scene = $('.scene');
    if (!visual || !scene || !window.matchMedia) return;
    if (window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    visual.addEventListener('pointermove', (event) => {
      const rect = visual.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      scene.style.setProperty('--px', `${(-x * 12).toFixed(1)}px`);
      scene.style.setProperty('--py', `${(-y * 10).toFixed(1)}px`);
    });
    visual.addEventListener('pointerleave', () => {
      scene.style.setProperty('--px', '0px');
      scene.style.setProperty('--py', '0px');
    });
  }

  function init() {
    setRepoLinks();
    initHeader();
    initAnchorScroll();
    initReveal();
    initDemo();
    initFaq();
    initScrollUI();
    initCopyLink();
    initSpotlight();
    initParallax();

    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());

    const refresh = $('#releases-refresh');
    if (refresh) {
      refresh.addEventListener('click', async () => {
        refresh.disabled = true;
        try {
          await loadReleases(true);
        } finally {
          refresh.disabled = false;
        }
      });
    }

    loadReleases(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
