'use strict';

(() => {
var api = window.api;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const state = {
  info: null,
  config: null,
  versions: [],
  latest: null,
  installed: [],
  news: [],
  newsLoading: false,
  selectedVersionId: 'latest-release',
  page: 'home',
  filter: 'all',
  search: '',
  visibleCount: 60,
  install: null,
  launchBusy: false,
  launchStatus: null,
  running: null,
  javaList: [],
  pickerOpen: false,
  pickerQuery: '',
  logs: [],
  networkOk: false,
  lastLaunchStage: null,
  microsoftFlow: null,
  mods: [],
  modsLoading: false,
  modsError: '',
  modsSource: 'modrinth',
  modsKind: 'mods',
  modsQuery: '',
  modsVersion: '',
  modsLoader: '',
  modsSort: 'relevance',
  modsOffset: 0,
  modsTotal: 0,
  modsHasMore: false,
  installedMods: [],
  curseforgeKeySet: false,
  modsKeyEditing: false,
  skins: [],
  skinsCount: 0,
  skinSelectedId: null,
  skinTab: 'favorites',
  skinCurrent: null,

  instanceDetails: {},
  updateStatus: null,
  updateManualCheck: false,
  updateBannerDismissed: false,
  bedrock: null,
  bedrockBusy: false,

  // Builds editor
  builds: [],
  buildModalOpen: false,
  buildEditingId: null,
  buildSearchQuery: '',
  buildSearchSource: 'modrinth',
  buildSearchLoader: '',
  buildSearchVersion: '',
  buildSearchOffset: 0,
  buildSearchResults: [],
  buildSelectedMods: [],
  buildExportProgress: null,
  buildInstallProgress: null,
};

const accountCache = new Map();
const NICK_SUGGESTIONS = ['Steve', 'Alex', 'Miner', 'Ender', 'Creeper', 'Pixel', 'Sova', 'Nova'];

/* ------------------------------------------------------------------ utils */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatPlaytime(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  if (total < 60) return total > 0 ? 'меньше минуты' : '0 мин';
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  if (hours > 0) return `${hours} ч ${minutes > 0 ? `${minutes} мин` : ''}`.trim();
  return `${minutes} мин`;
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} ГБ`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} МБ`;
  if (value >= 1024) return `${Math.round(value / 1024)} КБ`;
  return `${value} Б`;
}

function typeLabel(type) {
  if (type === 'release') return 'Release';
  if (type === 'snapshot') return 'Snapshot';
  if (type === 'fabric') return 'Fabric';
  if (type === 'forge') return 'Forge';
  if (type === 'neoforge') return 'NeoForge';
  if (type === 'optifine') return 'OptiFine';
  if (type === 'old_beta') return 'Beta';
  if (type === 'old_alpha') return 'Alpha';
  return type || 'Release';
}

function typeClass(type) {
  if (type === 'snapshot') return 'snapshot';
  if (type === 'old_beta' || type === 'old_alpha') return 'old';
  if (type === 'fabric') return 'fabric';
  if (type === 'forge') return 'forge';
  if (type === 'neoforge') return 'neoforge';
  if (type === 'optifine') return 'optifine';
  return '';
}

function recordType(record) {
  if (!record) return 'release';
  return record.loader && record.loader !== 'vanilla' ? record.loader : record.type || 'release';
}

function loaderTag(type) {
  if (type === 'fabric') return 'tag-violet';
  if (type === 'forge') return 'tag-amber';
  if (type === 'neoforge') return 'tag-cyan';
  if (type === 'optifine') return 'tag-lime';
  return '';
}

function recordSub(record) {
  if (!record) return '';
  const game = record.gameVersion || record.id;
  if (record.loader === 'fabric') return `Fabric ${record.loaderVersion || ''} · ${game}`;
  if (record.loader === 'forge') return `Forge ${record.loaderVersion || ''} · ${game}`;
  if (record.loader === 'neoforge') return `NeoForge ${record.loaderVersion || ''} · ${game}`;
  if (record.loader === 'optifine') {
    const version = String(record.loaderVersion || '')
      .replace(/^OptiFine_/i, '')
      .replace(/\.jar$/i, '')
      .replace(new RegExp(`^${String(game).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[_-]?`, 'i'), '');
    return `OptiFine ${version} · ${game}`;
  }
  return `Установлена · ${typeLabel(record.type || 'release')}`;
}

function getAccount() {
  if (!state.config) return null;
  return state.config.accounts.find((account) => account.id === state.config.selectedAccountId) || null;
}

function getInstances() {
  return state.config?.instances || [];
}

function getInstance(id) {
  const instances = getInstances();
  if (id) return instances.find((item) => item.id === id) || null;
  return instances.find((item) => item.id === state.config?.selectedInstanceId) || instances[0] || null;
}

function instanceVersionLabel(instance) {
  if (!instance) return '';
  const versionId = instance.versionId || 'latest-release';
  if (versionId === 'latest-release') {
    return state.latest?.release ? `Последний релиз · ${state.latest.release}` : 'Последний релиз';
  }
  const record = getRecord(versionId);
  return record ? recordSub(record) : versionId;
}

function getSettings() {
  return state.config?.settings || {};
}

function isLite() {
  return Boolean(state.info?.lite || state.updateStatus?.lite);
}

/* Разделы, которые можно скрыть тумблерами в настройках. Главная и
   Настройки скрыть нельзя: Настройки нужны, чтобы вернуть разделы. */
const NAV_SECTIONS = [
  { id: 'versions', label: 'Версии', hint: 'Библиотека версий игры' },
  { id: 'instances', label: 'Профили', hint: 'Игровые профили (Instances)' },
  { id: 'mods', label: 'Моды', hint: 'Каталог и установленные моды' },
  { id: 'builds', label: 'Сборки', hint: 'Редактор сборок модов' },
  { id: 'skins', label: 'Скины', hint: 'Библиотека скинов' },
];

/* В Lite остаются Главная, Версии, Профили, Моды и Настройки. */
const LITE_HIDDEN_PAGES = ['builds', 'bedrock', 'skins'];

function isPageHidden(page) {
  if (page === 'home' || page === 'settings') return false;
  if (isLite() && LITE_HIDDEN_PAGES.includes(page)) return true;
  if (page === 'bedrock') {
    return state.info?.platform !== 'win32' || getSettings().showBedrock === false;
  }
  return (getSettings().hiddenNavSections || []).includes(page);
}

function applyNavVisibility() {
  $$('.nav-item[data-page]').forEach((item) => {
    item.classList.toggle('hidden', isPageHidden(item.dataset.page));
  });
  if (state.page && isPageHidden(state.page)) navigate('home');
}

function renderNavToggles() {
  const grid = $('#nav-toggle-grid');
  if (!grid) return;
  const hidden = getSettings().hiddenNavSections || [];
  grid.innerHTML = NAV_SECTIONS.map((section) => {
    const locked = isLite() && LITE_HIDDEN_PAGES.includes(section.id);
    const checked = !locked && !hidden.includes(section.id);
    const hint = locked ? 'Недоступно в Lite-версии' : section.hint;
    return `<div class="nav-toggle-item">
      <label><input type="checkbox" data-nav-section="${section.id}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''} /> ${escapeHtml(section.label)}</label>
      <small>${escapeHtml(hint)}</small>
    </div>`;
  }).join('');
  $$('[data-nav-section]', grid).forEach((input) => {
    input.addEventListener('change', () => {
      const next = new Set(getSettings().hiddenNavSections || []);
      if (input.checked) next.delete(input.dataset.navSection);
      else next.add(input.dataset.navSection);
      persistSettings({ hiddenNavSections: [...next] });
      applyNavVisibility();
    });
  });
}

function getRecord(id) {
  return state.installed.find((item) => item.id === id) || null;
}

function isKnownVersionId(id) {
  if (!id) return false;
  if (id === 'latest-release' || id === 'latest-snapshot') return true;
  return state.installed.some((item) => item.id === id) || state.versions.some((item) => item.id === id);
}

function resolveSelected() {
  const id = state.selectedVersionId;
  if (!id) return null;

  if (id === 'latest-release' || id === 'latest-snapshot') {
    const target = id === 'latest-release' ? state.latest?.release : state.latest?.snapshot;
    if (!target) return { id, type: 'release', displayName: 'Последний релиз', installed: false };
    const record = getRecord(target);
    const entry = state.versions.find((version) => version.id === target);
    return {
      id: target,
      type: record ? recordType(record) : entry?.type || 'release',
      displayName: record?.displayName || target,
      releaseTime: record?.installedAt || entry?.releaseTime,
      installed: Boolean(record),
      record: record || null,
      sentinel: id,
    };
  }

  const record = getRecord(id);
  if (record) {
    return {
      id,
      type: recordType(record),
      displayName: record.displayName || id,
      releaseTime: record.installedAt,
      installed: true,
      record,
    };
  }

  const entry = state.versions.find((version) => version.id === id);
  return {
    id,
    type: entry?.type || 'release',
    displayName: id,
    releaseTime: entry?.releaseTime,
    installed: false,
    record: null,
  };
}

function setAvatar(img, fallback, name) {
  if (!img) return;
  if (!name) {
    img.classList.remove('loaded');
    img.removeAttribute('src');
    // Иначе тот же ник после пустого аккаунта не загрузится повторно:
    // dataset.url совпадёт, и функция вернётся, не выставив src.
    delete img.dataset.url;
    if (fallback) fallback.textContent = '+';
    return;
  }
  if (fallback) fallback.textContent = name.slice(0, 2);
  const url = `https://mc-heads.net/avatar/${encodeURIComponent(name)}/128`;
  if (img.dataset.url === url) return;
  img.dataset.url = url;
  img.classList.remove('loaded');
  img.onload = () => img.classList.add('loaded');
  img.onerror = () => {
    img.classList.remove('loaded');
    // Не запоминаем битую загрузку: следующий рендер попробует ещё раз.
    delete img.dataset.url;
  };
  img.src = url;
}

function showFatal(error) {
  const box = document.createElement('div');
  box.className = 'fatal';
  box.innerHTML = `
    <div class="fatal-card">
      <div class="welcome-logo">Y</div>
      <h1>Лаунчер не смог запуститься</h1>
      <p>${escapeHtml(error?.message || error || 'Неизвестная ошибка')}</p>
      <p style="font-size:10px;opacity:.6">Попробуйте перезапустить приложение. Если ошибка повторяется — удалите config.json в папке данных лаунчера.</p>
    </div>`;
  document.body.appendChild(box);
}

/* ------------------------------------------------------------------ toasts */
function toast(title, message = '', type = 'success', timeout = 5200) {
  const root = $('#toast-root');
  if (!root) return;
  const icons = { success: 'i-check', error: 'i-warning', info: 'i-sparkles' };
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  element.innerHTML = `
    <span class="toast-icon"><svg><use href="#${icons[type] || icons.success}"/></svg></span>
    <div class="toast-content">
      <strong>${escapeHtml(title)}</strong>
      ${message ? `<span>${escapeHtml(message)}</span>` : ''}
    </div>
    <button class="toast-close" aria-label="Закрыть">×</button>`;
  root.appendChild(element);
  const close = () => {
    element.classList.add('leaving');
    setTimeout(() => element.remove(), 220);
  };
  $('.toast-close', element).addEventListener('click', close);
  if (timeout > 0) setTimeout(close, timeout);
}

/* ------------------------------------------------------------------ modal */
function closeModal() {
  const overlay = $('.modal-overlay');
  if (overlay) {
    const onClose = overlay.__onClose;
    overlay.__onClose = null;
    if (typeof onClose === 'function') {
      try {
        onClose();
      } catch {
        // Never let modal cleanup break the UI.
      }
    }
    overlay.style.animation = 'fadeIn .15s reverse';
    setTimeout(() => overlay.remove(), 120);
  }
}

function openModal(html, { className = '', onMount, onClose } = {}) {
  closeModal();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal ${className}">${html}</div>`;
  overlay.__onClose = onClose;
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) closeModal();
  });
  $('#modal-root').appendChild(overlay);
  const closeBtn = $('.modal-close', overlay);
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (onMount) onMount(overlay);
  return overlay;
}

function openConfirm({ title, text, confirmLabel = 'Подтвердить', danger = true, onConfirm }) {
  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p>Действие можно отменить только до подтверждения.</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="confirm-body">${text}</div>
      <div class="modal-actions">
        <button class="btn btn-ghost" data-confirm="no">Отмена</button>
        <button class="btn ${danger ? 'btn-primary' : 'btn-primary'}" data-confirm="yes">${escapeHtml(confirmLabel)}</button>
      </div>
    </div>`,
  );
  $('[data-confirm="no"]', overlay).addEventListener('click', closeModal);
  $('[data-confirm="yes"]', overlay).addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = 'Подождите…';
    try {
      await onConfirm();
      closeModal();
    } catch (error) {
      toast('Не получилось', error.message, 'error');
      button.disabled = false;
      button.textContent = confirmLabel;
    }
  });
}

/* ------------------------------------------------------------------ accounts */
function randomNick() {
  const base = NICK_SUGGESTIONS[Math.floor(Math.random() * NICK_SUGGESTIONS.length)];
  return `${base}${Math.floor(10 + Math.random() * 90)}`;
}

function microsoftLoginMarkup() {
  return `
    <button class="ms-login-btn" id="account-microsoft" type="button">
      <span class="ms-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span class="ms-login-copy">
        <strong>Войти через Microsoft</strong>
        <small>Лицензионный аккаунт · скины и официальные серверы</small>
      </span>
      <svg class="ms-arrow"><use href="#i-chevron"/></svg>
    </button>`;
}

async function startMicrosoftLogin(button = null) {
  if (state.microsoftFlow) return;
  if (button) {
    button.disabled = true;
    const title = $('.ms-login-copy strong', button);
    if (title) title.textContent = 'Подключаем Microsoft…';
  }
  try {
    const result = await api.microsoftStart();
    if (!result?.ok) throw new Error(result?.error || 'Не удалось начать вход через Microsoft');
    state.microsoftFlow = result;
    openMicrosoftDeviceModal(result);
  } catch (error) {
    if (button) {
      button.disabled = false;
      const title = $('.ms-login-copy strong', button);
      if (title) title.textContent = 'Войти через Microsoft';
    }
    toast('Microsoft недоступен', error.message, 'error', 7000);
  }
}

function openMicrosoftDeviceModal(flow) {
  const minutes = Math.max(1, Math.round((Number(flow.expiresIn) || 900) / 60));
  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>Вход через Microsoft</h2>
        <p>Код действует ${minutes} мин. Браузер откроется автоматически.</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="ms-device-head">
        <span class="ms-mark large" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <div>
          <strong>Подтвердите вход</strong>
          <small>Откройте страницу Microsoft и введите этот код</small>
        </div>
      </div>
      <div class="ms-code-row">
        <code id="ms-code">${escapeHtml(flow.userCode)}</code>
        <button class="btn btn-ghost btn-sm" id="ms-copy" type="button">Копировать</button>
      </div>
      <button class="btn btn-primary ms-open" id="ms-open" type="button">
        Открыть страницу Microsoft
      </button>
      <div class="ms-status" id="ms-status">
        <span class="ms-spinner"></span>
        <span id="ms-status-text">Ожидаем подтверждение в браузере…</span>
      </div>
      <p class="error-text" id="ms-error"></p>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="ms-cancel" type="button">Отмена</button>
        <button class="btn btn-primary" id="ms-retry" type="button" hidden>Попробовать снова</button>
      </div>
    </div>`,
    {
      className: 'ms-modal',
      onClose() {
        if (state.microsoftFlow?.flowId === flow.flowId) {
          const id = state.microsoftFlow.flowId;
          state.microsoftFlow = null;
          api.microsoftCancel(id).catch(() => {});
          setTimeout(
            () => openAccountModal({ welcome: !(state.config?.accounts || []).length }),
            160,
          );
        }
      },
      onMount(root) {
        const copyButton = $('#ms-copy', root);
        copyButton.addEventListener('click', async () => {
          try {
            await api.writeClipboard(flow.userCode);
          } catch {
            try {
              await navigator.clipboard.writeText(flow.userCode);
            } catch {
              // Clipboard may be unavailable on some Linux setups.
            }
          }
          copyButton.textContent = 'Скопировано';
          setTimeout(() => {
            copyButton.textContent = 'Копировать';
          }, 1600);
        });

        $('#ms-open', root).addEventListener('click', () => {
          api.openExternal(flow.verificationUri).catch(() => {});
        });

        const cancel = () => {
          const id = flow.flowId;
          if (state.microsoftFlow?.flowId === id) state.microsoftFlow = null;
          closeModal();
          api.microsoftCancel(id).catch(() => {});
          setTimeout(
            () => openAccountModal({ welcome: !(state.config?.accounts || []).length }),
            160,
          );
        };
        $('#ms-cancel', root).addEventListener('click', cancel);
        $('#ms-retry', root).addEventListener('click', () => {
          const id = flow.flowId;
          if (state.microsoftFlow?.flowId === id) state.microsoftFlow = null;
          closeModal();
          api.microsoftCancel(id).catch(() => {});
          setTimeout(() => openAccountModal(), 160);
        });
      },
    },
  );
  return overlay;
}

function openAccountModal({ welcome = false } = {}) {
  const accounts = state.config?.accounts || [];
  const selectedId = state.config?.selectedAccountId;
  const accountItems = accounts
    .map((account) => {
      const kind =
        account.type === 'microsoft'
          ? account.hasMicrosoftAuth
            ? 'Microsoft'
            : 'Microsoft · требуется вход'
          : 'Офлайн';
      return `
      <div class="account-list-item ${account.id === selectedId ? 'active' : ''}" data-account-id="${account.id}">
        <span class="avatar-wrap"><img data-avatar="${escapeHtml(account.name)}" alt="" /><span class="avatar-fallback">${escapeHtml(
          account.name.slice(0, 2),
        )}</span></span>
        <span class="account-list-info"><strong>${escapeHtml(account.name)}</strong><small>${kind} · ${escapeHtml(
          account.uuid.slice(0, 8),
        )}…</small></span>
        <span class="account-list-check">${account.id === selectedId ? '<svg><use href="#i-check"/></svg>' : ''}</span>
        <button class="icon-mini danger" data-remove-account="${account.id}" title="Удалить">
          <svg><use href="#i-trash"/></svg>
        </button>
      </div>`;
    })
    .join('');

  const overlay = openModal(
    welcome
      ? `
      <div class="modal-body">
        <div class="welcome-logo">Y</div>
        <div class="modal-head">
          <h2>Добро пожаловать!</h2>
        </div>
        <p class="welcome-lead">Это Y LaYncher — быстрый и уютный лаунчер. Войдите через Microsoft или придумайте офлайн-ник.</p>
        ${microsoftLoginMarkup()}
        <div class="auth-or"><span>или офлайн-аккаунт</span></div>
        <div class="input-group">
          <label for="account-nick">Ваш ник</label>
          <input id="account-nick" type="text" maxlength="16" placeholder="Steve" autocomplete="off" value="${escapeHtml(
            randomNick(),
          )}" />
          <div class="suggest-row">${NICK_SUGGESTIONS.slice(0, 5)
            .map((name) => `<button data-suggest="${name}">${name}</button>`)
            .join('')}<button data-suggest-random>Случайный</button></div>
          <p class="error-text" id="account-error"></p>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="account-later">Позже</button>
          <button class="btn btn-primary" id="account-submit">Начать</button>
        </div>
      </div>`
      : `
      <div class="modal-head">
        <div>
          <h2>Аккаунты</h2>
          <p>Выберите аккаунт или подключите новый.</p>
        </div>
        <button class="modal-close"><svg><use href="#i-close"/></svg></button>
      </div>
      <div class="modal-body">
        ${accounts.length ? `<div class="account-list">${accountItems}</div>` : ''}
        ${accounts.length ? '<div class="divider"></div>' : ''}
        <div class="modal-subtitle">Лицензионный аккаунт</div>
        ${microsoftLoginMarkup()}
        <div class="divider"></div>
        <div class="modal-subtitle">Новый офлайн-аккаунт</div>
        <div class="input-group">
          <label for="account-nick">Ник</label>
          <input id="account-nick" type="text" maxlength="16" placeholder="Steve" autocomplete="off" value="${escapeHtml(
            randomNick(),
          )}" />
          <div class="suggest-row">${NICK_SUGGESTIONS.slice(0, 4)
            .map((name) => `<button data-suggest="${name}">${name}</button>`)
            .join('')}<button data-suggest-random>Случайный</button></div>
          <p class="error-text" id="account-error"></p>
        </div>
        <div class="avatar-preview">
          <span class="avatar-wrap"><img id="account-avatar-preview" alt="" /><span class="avatar-fallback">?</span></span>
          <div class="avatar-preview-meta">
            <strong id="account-preview-name">Steve</strong>
            <small>Аватар подтянется автоматически по нику</small>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="account-cancel">Отмена</button>
          <button class="btn btn-primary" id="account-submit">Добавить аккаунт</button>
        </div>
      </div>`,
    {
      className: welcome ? 'welcome-modal' : '',
      onMount(root) {
        const input = $('#account-nick', root);
        const error = $('#account-error', root);
        const previewName = $('#account-preview-name', root);
        const previewImg = $('#account-avatar-preview', root);
        const previewFallback = previewImg ? previewImg.nextElementSibling : null;

        const updatePreview = () => {
          const value = input.value.trim();
          if (previewName) previewName.textContent = value || 'Steve';
          if (previewImg) setAvatar(previewImg, previewFallback, value || 'Steve');
        };

        updatePreview();
        setTimeout(() => {
          input.focus();
          input.select();
        }, 60);

        input.addEventListener('input', () => {
          input.value = input.value.replace(/[^A-Za-z0-9_]/g, '').slice(0, 16);
          error.textContent = '';
          updatePreview();
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') submit();
        });

        $$('[data-suggest]', root).forEach((button) =>
          button.addEventListener('click', () => {
            input.value = button.dataset.suggest;
            updatePreview();
            input.focus();
          }),
        );
        const randomBtn = $('[data-suggest-random]', root);
        if (randomBtn) {
          randomBtn.addEventListener('click', () => {
            input.value = randomNick();
            updatePreview();
          });
        }

        $$('[data-avatar]', root).forEach((img) => {
          const fallback = img.nextElementSibling;
          setAvatar(img, fallback, img.dataset.avatar);
        });

        $('#account-microsoft', root)?.addEventListener('click', (event) =>
          startMicrosoftLogin(event.currentTarget),
        );

        $$('.account-list-item', root).forEach((item) => {
          item.addEventListener('click', async (event) => {
            if (event.target.closest('[data-remove-account]')) return;
            try {
              const result = await api.selectAccount(item.dataset.accountId);
              state.config = result.config;
              renderAccount();
              closeModal();
              toast('Аккаунт выбран', getAccount()?.name || '');
            } catch (err) {
              toast('Ошибка', err.message, 'error');
            }
          });
        });

        $$('[data-remove-account]', root).forEach((button) => {
          button.addEventListener('click', async (event) => {
            event.stopPropagation();
            const id = button.dataset.removeAccount;
            try {
              const result = await api.removeAccount(id);
              state.config = result.config;
              renderAccount();
              closeModal();
              openAccountModal();
              toast('Аккаунт удалён');
            } catch (err) {
              toast('Ошибка', err.message, 'error');
            }
          });
        });

        const submit = async () => {
          const name = input.value.trim();
          if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
            error.textContent = 'Ник: 3–16 символов, только латиница, цифры и _';
            return;
          }
          const submitBtn = $('#account-submit', root);
          submitBtn.disabled = true;
          submitBtn.textContent = 'Добавляем…';
          try {
            const result = await api.addAccount(name);
            state.config = result.config;
            closeModal();
            renderAccount();
            renderHome();
            toast('Аккаунт добавлен', name);
          } catch (err) {
            error.textContent = err.message;
            submitBtn.disabled = false;
            submitBtn.textContent = welcome ? 'Начать' : 'Добавить аккаунт';
          }
        };

        $('#account-submit', root).addEventListener('click', submit);
        const later = $('#account-later', root);
        if (later) later.addEventListener('click', closeModal);
        const cancel = $('#account-cancel', root);
        if (cancel) cancel.addEventListener('click', closeModal);
      },
    },
  );
  return overlay;
}

/* ------------------------------------------------------------------ rendering */
function renderAccount() {
  const account = getAccount();
  const name = account?.name || '';
  const label = name || 'Добавить аккаунт';
  const isMicrosoft = account?.type === 'microsoft';
  const msNeedsLogin = isMicrosoft && !account?.hasMicrosoftAuth;

  $('#sidebar-name').textContent = label;
  $('#sidebar-type').textContent = name
    ? isMicrosoft
      ? msNeedsLogin
        ? 'Требуется вход Microsoft'
        : 'Microsoft-аккаунт'
      : 'Офлайн-аккаунт'
    : 'Нажмите, чтобы войти';
  $('#hello-name').textContent = name || 'игрок';
  setAvatar($('#sidebar-avatar'), $('#sidebar-initials'), name);

  $('#settings-account-name').textContent = name || 'Аккаунт не добавлен';
  $('#settings-account-uuid').textContent = name
    ? `${isMicrosoft ? 'Microsoft ID' : 'UUID'} · ${account.uuid}`
    : 'Подключите Microsoft или добавьте офлайн-ник';
  const badge = $('#settings-account-badge');
  badge.textContent = name ? (isMicrosoft ? (msNeedsLogin ? 'Войти' : 'Microsoft') : 'Offline') : 'Нет';
  badge.className = `tag ${isMicrosoft ? 'tag-violet' : 'tag-lime'}`;
  setAvatar($('#settings-avatar'), $('#settings-initials'), name);

  const hint = $('#settings-account-hint');
  if (hint) {
    hint.textContent = isMicrosoft
      ? msNeedsLogin
        ? 'Сессия Microsoft не найдена. Откройте управление аккаунтом и войдите через Microsoft ещё раз.'
        : 'Лицензионный аккаунт: доступны официальные серверы, скины и достижения. Сессия продлевается автоматически.'
      : 'Офлайн-аккаунт подходит для одиночной игры и серверов без проверки лицензии. Ник можно сменить в любой момент.';
  }

  $('#chip-account').textContent = name || 'нет аккаунта';
  updatePlayUI();
}

function renderHome() {
  const selected = resolveSelected();
  const settings = getSettings();
  const account = getAccount();

  if (selected) {
    $('#picker-version').textContent = selected.displayName || selected.id;
    let sub;
    if (selected.installed) {
      sub = recordSub(selected.record);
    } else {
      sub = `${typeLabel(selected.type)} · ${formatDate(selected.releaseTime)}`;
    }
    $('#picker-sub').textContent = sub;
    const heroType = $('#hero-type');
    heroType.textContent = typeLabel(selected.type);
    heroType.className = `tag ${
      selected.type === 'snapshot' ? 'tag-violet' : loaderTag(selected.type) || (selected.type === 'old_beta' || selected.type === 'old_alpha' ? 'tag-amber' : '')
    }`;
    $('#stat-selected').textContent = selected.displayName || selected.id;

    const record = selected.record;
    $('#chip-mods').textContent = `${record?.mods || 0} модов`;
  }

  const stats = state.config?.stats || {};
  $('#stat-playtime').textContent = formatPlaytime(stats.totalSeconds || 0);
  $('#stat-last-played').textContent = stats.lastPlayed
    ? `Последний запуск ${formatDate(stats.lastPlayed)}`
    : 'Ещё не играли';

  const installedCount = state.installed.length;
  $('#stat-installed').innerHTML = `${installedCount} <small>версий</small>`;
  $('#nav-installed').textContent = installedCount;
  $('#installed-count').textContent = installedCount;

  const selectedRecord = selected?.record;
  $('#chip-mods').textContent = `${selectedRecord?.mods || 0} модов`;

  const memGb = (Number(settings.memoryMax) || 4096) / 1024;
  $('#chip-ram').textContent = `${memGb % 1 === 0 ? memGb : memGb.toFixed(1)} ГБ`;

  const manualJava = state.javaList.find((item) => item.path === settings.javaPath || item.javaPath === settings.javaPath);
  const autoJava = state.javaList[0];
  if (settings.javaPath && manualJava) $('#chip-java').textContent = `Java ${manualJava.major}`;
  else if (settings.javaPath) $('#chip-java').textContent = 'Java: вручную';
  else if (autoJava) $('#chip-java').textContent = `Java ${autoJava.major}`;
  else $('#chip-java').textContent = 'Java: авто';

  if (!account) $('#chip-account').textContent = 'нет аккаунта';

  const instance = getInstance();
  if (instance) {
    $('#chip-instance').textContent = instance.name;
    const quick = $('#quick-instance-name');
    if (quick) quick.textContent = instance.name;
  }
  const navInstances = $('#nav-instances');
  if (navInstances) navInstances.textContent = getInstances().length || 1;

  const latestChip = $('.chip-1');
  if (latestChip && state.latest?.release) latestChip.textContent = state.latest.release;

  updatePlayUI();
  updateProgressUI();
  updateConsoleStatus();
}

function pickerItem(record) {
  return {
    id: record.id,
    label: record.displayName || record.id,
    sub: recordSub(record),
    type: recordType(record),
    installed: true,
  };
}

function pickerVersion(version) {
  return {
    id: version.id,
    label: version.id,
    sub: `${typeLabel(version.type)} · ${formatDate(version.releaseTime)}`,
    type: version.type,
    installed: false,
  };
}

function renderPicker() {
  const menu = $('#picker-menu');
  if (!menu) return;
  const list = $('#picker-list');
  const query = state.pickerQuery.trim().toLowerCase();
  const installedIds = new Set(state.installed.map((item) => item.id));
  const installedItems = state.installed.map(pickerItem);
  const availableVersions = state.versions
    .filter((version) => !installedIds.has(version.id))
    .map(pickerVersion);
  const items = [];

  if (!query) {
    items.push({
      id: 'latest-release',
      label: 'Последний релиз',
      sub: state.latest?.release ? `Автоматически · ${state.latest.release}` : 'Автоматический выбор',
      type: 'release',
      installed: false,
      sentinel: true,
    });

    if (installedItems.length) {
      items.push({ group: `Скачанные · ${installedItems.length}` });
      items.push(...installedItems);
    }

    const suggestions = availableVersions.filter((item) => item.type === 'release').slice(0, 12);
    if (suggestions.length) {
      items.push({ group: 'Доступные для установки' });
      items.push(...suggestions);
    }
  } else {
    const pool = [...installedItems, ...availableVersions];
    for (const item of pool) {
      if (item.id.toLowerCase().includes(query) || item.label.toLowerCase().includes(query)) {
        items.push(item);
        if (items.length >= 80) break;
      }
    }
  }

  const selectedId = state.selectedVersionId === 'latest-release' ? state.latest?.release : state.selectedVersionId;

  if (!items.length) {
    list.innerHTML = '<div class="picker-empty">Ничего не найдено</div>';
    return;
  }

  list.innerHTML = items
    .map((item) => {
      if (item.group) return `<div class="picker-group">${escapeHtml(item.group)}</div>`;
      return `
      <button class="picker-item ${item.sentinel && state.selectedVersionId === 'latest-release' ? 'active' : ''} ${
        item.id === selectedId && state.selectedVersionId !== 'latest-release' ? 'active' : ''
      }" data-select-version="${escapeHtml(item.id)}">
        <span class="picker-item-dot ${typeClass(item.type)}"></span>
        <span class="picker-item-info">
          <strong>${escapeHtml(item.label)}</strong>
          <small>${escapeHtml(item.sub)}</small>
        </span>
        ${item.installed ? '<span class="picker-item-badge">есть</span>' : ''}
      </button>`;
    })
    .join('');

  const active = list.querySelector('.picker-item.active');
  if (active) {
    const listRect = list.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();
    if (activeRect.top < listRect.top) list.scrollTop -= listRect.top - activeRect.top;
    else if (activeRect.bottom > listRect.bottom) list.scrollTop += activeRect.bottom - listRect.bottom;
  }
}

function renderVersionsPage() {
  const installed = state.installed || [];
  $('#installed-count').textContent = installed.length;
  $('#nav-installed').textContent = installed.length;

  const search = state.search.trim().toLowerCase();
  const visibleInstalled = installed.filter(
    (record) =>
      !search ||
      record.id.toLowerCase().includes(search) ||
      (record.displayName || '').toLowerCase().includes(search),
  );

  const installedGrid = $('#installed-grid');
  if (!visibleInstalled.length) {
    installedGrid.innerHTML = `
      <div class="installed-empty">
        <svg><use href="#i-cube"/></svg>
        <span>${search ? 'Среди установленных ничего не найдено.' : 'Пока ничего не установлено. Выберите версию ниже — установка займёт пару минут.'}</span>
      </div>`;
  } else {
    installedGrid.innerHTML = visibleInstalled
      .map((record) => {
        const type = recordType(record);
        const letter =
          record.loader === 'fabric'
            ? 'F'
            : record.loader === 'forge'
              ? 'F'
              : record.loader === 'neoforge'
                ? 'N'
                : record.loader === 'optifine'
                  ? 'O'
                  : '';
        return `
        <article class="installed-card">
          <span class="version-avatar ${typeClass(type)}">
            ${letter || '<svg><use href="#i-cube"/></svg>'}
          </span>
          <div class="installed-info">
            <strong>${escapeHtml(record.displayName || record.id)}</strong>
            <small>${escapeHtml(recordSub(record))}${record.mods ? ` · ${record.mods} мод.` : ''}</small>
          </div>
          <div class="installed-actions">
            <button class="play-mini" data-action="play-version" data-version="${escapeHtml(record.id)}">
              <svg><use href="#i-play"/></svg> Играть
            </button>
            <button class="icon-mini" data-action="open-version-folder" data-version="${escapeHtml(record.id)}" title="Открыть папку версии">
              <svg><use href="#i-folder"/></svg>
            </button>
            <button class="icon-mini danger" data-action="delete-version" data-version="${escapeHtml(record.id)}" title="Удалить версию">
              <svg><use href="#i-trash"/></svg>
            </button>
          </div>
        </article>`;
      })
      .join('');
  }

  const installedSection = $('#installed-section');
  const allSection = $('#versions-list').closest('.section');
  if (state.filter === 'release' || state.filter === 'snapshot') {
    installedSection.style.display = 'none';
    allSection.style.display = 'block';
  } else if (state.filter === 'installed') {
    installedSection.style.display = 'block';
    allSection.style.display = 'none';
  } else {
    installedSection.style.display = 'block';
    allSection.style.display = 'block';
  }

  let versions = state.versions;
  if (state.filter === 'release' || state.filter === 'snapshot') {
    versions = versions.filter((version) => version.type === state.filter);
  }
  if (state.filter === 'installed') {
    versions = [];
  }
  if (search) {
    versions = versions.filter((version) => version.id.toLowerCase().includes(search));
  }

  $('#versions-count').textContent =
    state.filter === 'installed' ? visibleInstalled.length : versions.length;
  $('#versions-hint').textContent =
    state.filter === 'installed'
      ? `${state.installed.length} установленных сборок`
      : state.versions.length
        ? `${state.versions.length} версий от Mojang · свежие сверху`
        : 'Не удалось загрузить список';

  const list = $('#versions-list');
  if (!versions.length) {
    list.innerHTML = `<div class="version-empty">${search ? 'Версия не найдена' : 'Список пуст'}</div>`;
    $('#load-more').hidden = true;
    return;
  }

  const visible = versions.slice(0, state.visibleCount);
  list.innerHTML = visible
    .map((version) => {
      const record = getRecord(version.id);
      const installedLabel = record ? typeLabel(recordType(record)) : '';
      const installing = state.install && state.install.versionId === version.id;
      return `
      <div class="version-row">
        <div class="version-main">
          <span class="version-avatar ${typeClass(version.type)}"><svg><use href="#i-cube"/></svg></span>
          <span class="version-name">
            <strong>${escapeHtml(version.id)} ${record ? '<span class="version-badge">установлена</span>' : ''}</strong>
            <small>${typeLabel(version.type)}</small>
          </span>
        </div>
        <span class="version-date">${formatDate(version.releaseTime)}</span>
        <span class="version-status ${record ? 'installed' : ''}">
          <span class="version-status-dot"></span>${record ? (installedLabel === 'Release' ? 'Установлена' : installedLabel) : 'Не установлена'}
        </span>
        <div class="version-actions">
          ${
            record
              ? `<button class="btn btn-ghost" data-action="play-version" data-version="${escapeHtml(version.id)}">
                   <svg><use href="#i-play"/></svg> Играть
                 </button>`
              : `<button class="btn btn-primary" data-action="install-version" data-version="${escapeHtml(version.id)}" ${
                  installing ? 'disabled' : ''
                }>
                   <svg><use href="#i-download"/></svg> ${installing ? 'Установка…' : 'Установить'}
                 </button>`
          }
          ${
            record
              ? `<button class="icon-mini" data-action="open-version-folder" data-version="${escapeHtml(version.id)}" title="Папка версии">
                   <svg><use href="#i-folder"/></svg>
                 </button>`
              : ''
          }
        </div>
      </div>`;
    })
    .join('');

  $('#load-more').hidden = visible.length >= versions.length;
}

function renderNews() {
  const grid = $('#news-grid');
  if (!grid) return;
  if (state.newsLoading) {
    grid.innerHTML = '<div class="news-skeleton"></div><div class="news-skeleton"></div><div class="news-skeleton"></div>';
    return;
  }
  if (!state.news.length) {
    grid.innerHTML = `
      <div class="installed-empty" style="grid-column:1/-1">
        <svg><use href="#i-globe"/></svg>
        <span>Не удалось загрузить новости. Проверьте подключение к интернету и нажмите «Обновить».</span>
      </div>`;
    return;
  }
  grid.innerHTML = state.news
    .slice(0, 6)
    .map(
      (item) => `
      <button class="news-card" data-news-link="${escapeHtml(item.link)}">
        ${item.image ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" />` : ''}
        <div class="news-body">
          <span class="news-tag">${escapeHtml(item.tag || 'Minecraft')}</span>
          <h4 class="news-title">${escapeHtml(item.title)}</h4>
          <div class="news-meta">${formatDate(item.date)}${item.category ? ` · ${escapeHtml(item.category)}` : ''}</div>
        </div>
      </button>`,
    )
    .join('');
}

/* ------------------------------------------------------------------ instances */
function renderInstances() {
  const grid = $('#instances-grid');
  if (!grid) return;
  const instances = getInstances();
  const current = getInstance();
  const navInstances = $('#nav-instances');
  if (navInstances) navInstances.textContent = instances.length || 1;

  const currentBox = $('#instances-current');
  if (currentBox) {
    currentBox.innerHTML = current
      ? `Текущий профиль: <strong>${escapeHtml(current.name)}</strong> · ${escapeHtml(instanceVersionLabel(current))}` +
        (current.gameDir ? `<br />Папка профиля: ${escapeHtml(current.gameDir)}` : '')
      : 'Профили ещё не созданы.';
  }

  if (!instances.length) {
    grid.innerHTML = '<div class="installed-empty">Нет игровых профилей. Создайте первый кнопкой выше.</div>';
    return;
  }

  grid.innerHTML = instances
    .map((instance) => {
      const active = current && instance.id === current.id;
      const details = state.instanceDetails[instance.id] || {};
      const letter = (instance.name || '?').trim().slice(0, 1).toUpperCase();
      const meta = [
        instance.isDefault ? 'Основной' : null,
        typeof details.saves === 'number' ? `${details.saves} мир.` : null,
        typeof details.mods === 'number' ? `${details.mods} мод.` : null,
        instance.playSeconds ? formatPlaytime(instance.playSeconds) : null,
        instance.lastPlayedAt ? `последний запуск ${formatDate(instance.lastPlayedAt)}` : null,
      ]
        .filter(Boolean)
        .map((item) => `<span class="tag">${escapeHtml(item)}</span>`)
        .join('');
      return `
      <article class="instance-card ${active ? 'active' : ''}">
        <div class="instance-head">
          <span class="instance-avatar">${escapeHtml(letter)}</span>
          <div class="instance-info">
            <strong>${escapeHtml(instance.name)} ${active ? '<span class="tag tag-lime">активен</span>' : ''}</strong>
            <small>${escapeHtml(instanceVersionLabel(instance))}</small>
          </div>
        </div>
        ${meta ? `<div class="instance-meta">${meta}</div>` : ''}
        <div class="instance-path" title="${escapeHtml(instance.gameDir || '')}">${escapeHtml(instance.gameDir || '')}</div>
        <div class="instance-actions">
          <button class="btn btn-primary btn-sm" data-action="instance-play" data-instance="${escapeHtml(instance.id)}">
            <svg><use href="#i-play"/></svg> Играть
          </button>
          ${active ? '' : `<button class="btn btn-ghost btn-sm" data-action="instance-select" data-instance="${escapeHtml(instance.id)}">Выбрать</button>`}
          <button class="btn btn-ghost btn-sm" data-action="instance-edit" data-instance="${escapeHtml(instance.id)}">Изменить</button>
          <button class="btn btn-ghost btn-sm" data-action="instance-duplicate" data-instance="${escapeHtml(instance.id)}">Дублировать</button>
          <button class="icon-mini" data-action="instance-folder" data-instance="${escapeHtml(instance.id)}" title="Открыть папку профиля">
            <svg><use href="#i-folder"/></svg>
          </button>
          ${instance.isDefault ? '' : `<button class="icon-mini danger" data-action="instance-delete" data-instance="${escapeHtml(instance.id)}" title="Удалить профиль">
            <svg><use href="#i-trash"/></svg>
          </button>`}
        </div>
      </article>`;
    })
    .join('');
}

async function loadInstanceDetails() {
  try {
    const result = await api.instancesDetails();
    state.instanceDetails = Object.fromEntries(
      (result?.details || []).map((item) => [item.id, item]),
    );
    renderInstances();
  } catch {
    /* детали необязательны */
  }
}

async function selectInstance(id, { silent = false } = {}) {
  const current = getInstance();
  if (current && current.id === id) return true;
  if (state.running) {
    toast('Игра запущена', 'Остановите игру перед сменой профиля.', 'error');
    return false;
  }
  try {
    const result = await api.instancesSelect({ id });
    if (result.config) state.config = result.config;
    const instance = getInstance(id);
    if (instance?.versionId) state.selectedVersionId = instance.versionId;
    state.instanceDetails = {};
    await loadVersions(false, true);
    await loadInstalledMods();
    renderAll();
    loadInstanceDetails();
    if (!silent) toast('Профиль выбран', instance?.name || '');
    return true;
  } catch (error) {
    toast('Не удалось сменить профиль', error.message, 'error');
    return false;
  }
}

function instanceVersionOptions(selectedId) {
  const options = [
    `<option value="latest-release" ${selectedId === 'latest-release' ? 'selected' : ''}>Последний релиз${state.latest?.release ? ` · ${escapeHtml(state.latest.release)}` : ''} (авто)</option>`,
  ];
  for (const record of state.installed || []) {
    options.push(
      `<option value="${escapeHtml(record.id)}" ${record.id === selectedId ? 'selected' : ''}>${escapeHtml(record.displayName || record.id)} · ${escapeHtml(recordSub(record))}</option>`,
    );
  }
  if (selectedId && selectedId !== 'latest-release' && !getRecord(selectedId)) {
    options.push(`<option value="${escapeHtml(selectedId)}" selected>${escapeHtml(selectedId)} (не установлена)</option>`);
  }
  return options.join('');
}

function openInstanceModal(instance = null) {
  const editing = Boolean(instance);
  const source = instance || getInstance();
  const memoryOptions = ['', 2048, 4096, 8192, 16384, 32768]
    .map((value) => {
      const selected = editing
        ? String(instance.memoryMax || '') === String(value)
        : value === '';
      const label = value === '' ? 'Как в настройках' : `${value / 1024} ГБ`;
      return `<option value="${value}" ${selected ? 'selected' : ''}>${label}</option>`;
    })
    .join('');
  const fullscreenOptions = [
    ['', 'Как в настройках'],
    ['0', 'Оконный'],
    ['1', 'Полный экран'],
  ]
    .map(([value, label]) => {
      const current = editing && instance.fullscreen !== null && instance.fullscreen !== undefined
        ? (instance.fullscreen ? '1' : '0')
        : '';
      return `<option value="${value}" ${current === value ? 'selected' : ''}>${label}</option>`;
    })
    .join('');

  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>${editing ? 'Изменить профиль' : 'Новый игровой профиль'}</h2>
        <p>${editing ? 'Настройки этого профиля применяются при его запусках.' : 'Отдельные миры, моды и настройки. Версии и библиотеки общие.'}</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="input-group">
        <label for="instance-name">Название</label>
        <input id="instance-name" type="text" maxlength="40" placeholder="Выживание с модами" value="${editing ? escapeHtml(instance.name) : ''}" autocomplete="off" />
      </div>
      <div class="input-group">
        <label for="instance-version">Версия игры</label>
        <select id="instance-version">${instanceVersionOptions(editing ? instance.versionId : source?.versionId || 'latest-release')}</select>
        <p class="hint">Сборку можно установить позже на странице «Версии» — профиль запустит её автоматически.</p>
      </div>
      <div class="instance-form-grid">
        <div class="input-group">
          <label for="instance-memory">Память</label>
          <select id="instance-memory">${memoryOptions}</select>
        </div>
        <div class="input-group">
          <label for="instance-fullscreen">Полный экран</label>
          <select id="instance-fullscreen">${fullscreenOptions}</select>
        </div>
        <div class="input-group">
          <label for="instance-width">Ширина окна</label>
          <input id="instance-width" type="number" min="640" max="7680" placeholder="Как в настройках" value="${editing && instance.width ? instance.width : ''}" />
        </div>
        <div class="input-group">
          <label for="instance-height">Высота окна</label>
          <input id="instance-height" type="number" min="480" max="4320" placeholder="Как в настройках" value="${editing && instance.height ? instance.height : ''}" />
        </div>
      </div>
      <div class="input-group" ${isLite() ? 'hidden' : ''}>
        <label for="instance-jvm">JVM-аргументы</label>
        <input id="instance-jvm" type="text" placeholder="Как в настройках" value="${editing && instance.jvmArgs ? escapeHtml(instance.jvmArgs) : ''}" autocomplete="off" spellcheck="false" />
      </div>
      ${editing ? '' : `
      <label class="switch-row">
        <span><strong>Скопировать миры и моды</strong><small>Из текущего профиля «${escapeHtml(source?.name || '')}» (может занять время на больших мирах)</small></span>
        <input type="checkbox" id="instance-copy" />
        <span class="switch"></span>
      </label>`}
      <p class="error-text" id="instance-error"></p>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="instance-cancel">Отмена</button>
        <button class="btn btn-primary" id="instance-submit">${editing ? 'Сохранить' : 'Создать профиль'}</button>
      </div>
    </div>`,
    {
      onMount(root) {
        const errorEl = $('#instance-error', root);
        $('#instance-cancel', root).addEventListener('click', closeModal);
        setTimeout(() => $('#instance-name', root)?.focus(), 60);
        $('#instance-submit', root).addEventListener('click', async () => {
          const name = $('#instance-name', root).value.trim();
          if (!name) {
            errorEl.textContent = 'Укажите название профиля';
            return;
          }
          const patch = {
            name,
            versionId: $('#instance-version', root).value,
            memoryMax: $('#instance-memory', root).value ? Number($('#instance-memory', root).value) : null,
            fullscreen: $('#instance-fullscreen', root).value === ''
              ? null
              : $('#instance-fullscreen', root).value === '1',
            width: $('#instance-width', root).value ? Number($('#instance-width', root).value) : null,
            height: $('#instance-height', root).value ? Number($('#instance-height', root).value) : null,
            jvmArgs: $('#instance-jvm', root).value.trim() || null,
          };
          const submitBtn = $('#instance-submit', root);
          submitBtn.disabled = true;
          submitBtn.textContent = editing ? 'Сохраняем…' : 'Создаём…';
          try {
            if (editing) {
              if (instance.isDefault) {
                // Дремлющий основной профиль не хранит переопределений в папке,
                // но имя и версию менять можно так же, как у остальных.
                await api.instancesUpdate({ id: instance.id, patch });
              } else {
                await api.instancesUpdate({ id: instance.id, patch });
              }
            } else {
              const copy = $('#instance-copy', root)?.checked;
              const createdResult = await api.instancesCreate({
                name: patch.name,
                versionId: patch.versionId,
                copyFromId: copy ? source?.id : undefined,
              });
              if (createdResult?.config) state.config = createdResult.config;
              // Переопределения применяем отдельным запросом к созданному профилю.
              const createdId = createdResult?.instance?.id;
              if (createdId && (patch.memoryMax !== null || patch.jvmArgs !== null || patch.width !== null || patch.height !== null || patch.fullscreen !== null)) {
                const updated = await api.instancesUpdate({ id: createdId, patch });
                if (updated?.config) state.config = updated.config;
              }
            }
            const result = await api.instancesSelect({ id: editing ? instance.id : getInstance()?.id }).catch(() => null);
            if (result?.config) state.config = result.config;
            const current = getInstance();
            if (current?.versionId) state.selectedVersionId = current.versionId;
            closeModal();
            await loadVersions(false, true);
            await loadInstalledMods();
            renderAll();
            loadInstanceDetails();
            toast(editing ? 'Профиль обновлён' : 'Профиль создан', name);
            if (state.page !== 'instances') navigate('instances');
          } catch (err) {
            errorEl.textContent = err.message;
            submitBtn.disabled = false;
            submitBtn.textContent = editing ? 'Сохранить' : 'Создать профиль';
          }
        });
      },
    },
  );
  return overlay;
}

function confirmDeleteInstance(id) {
  const instance = getInstance(id);
  if (!instance || instance.isDefault) return;
  openConfirm({
    title: 'Удалить профиль?',
    text: `Профиль <strong>${escapeHtml(instance.name)}</strong> и вся его папка будут удалены безвозвратно:<br /><code>${escapeHtml(instance.gameDir || '')}</code><br />Миры, моды и настройки оттуда восстановить не получится. Общие версии и библиотеки не затронуты.`,
    confirmLabel: 'Удалить профиль',
    onConfirm: async () => {
      const result = await api.instancesDelete({ id });
      if (result.config) state.config = result.config;
      const current = getInstance();
      if (current?.versionId) state.selectedVersionId = current.versionId;
      await loadVersions(false, true);
      await loadInstalledMods();
      renderAll();
      loadInstanceDetails();
      toast('Профиль удалён', instance.name);
    },
  });
}

/* ------------------------------------------------------------------ updates */
function renderUpdateUI() {
  const status = state.updateStatus;
  const banner = $('#update-banner');
  const settingsText = $('#update-status-text');
  const badge = $('#update-version-badge');
  const downloadBtn = $('#update-download-btn');
  const installBtn = $('#update-install-btn');
  const version = state.info?.launcherVersion || '1.0.0';
  if (badge) badge.textContent = `v${version}`;

  if (!status) {
    if (banner) banner.hidden = true;
    return;
  }

  const available = status.status === 'available';
  const downloading = status.status === 'downloading';
  const downloaded = status.status === 'downloaded';
  const showBanner = (available || downloading || downloaded) && !state.updateBannerDismissed;

  if (banner) {
    banner.hidden = !showBanner;
    const title = $('#update-banner-title');
    const text = $('#update-banner-text');
    const track = $('#update-banner-track');
    const fill = $('#update-banner-fill');
    const bannerDownload = $('#update-banner-download');
    const bannerInstall = $('#update-banner-install');
    if (title) {
      title.textContent = downloaded
        ? `Обновление v${status.availableVersion || ''} скачано`
        : downloading
          ? 'Скачивание обновления…'
          : `Доступно обновление v${status.availableVersion || ''}`;
    }
    if (text) {
      text.textContent = downloaded
        ? 'Перезапустите лаунчер, чтобы завершить обновление.'
        : downloading
          ? `${status.percent || 0}%`
          : `Сейчас установлена версия v${version}.`;
    }
    if (track) track.hidden = !downloading;
    if (fill) fill.style.width = `${status.percent || 0}%`;
    if (bannerDownload) bannerDownload.hidden = downloaded || downloading;
    if (bannerInstall) bannerInstall.hidden = !downloaded;
  }

  if (settingsText) {
    if (isLite() || status.lite) {
      settingsText.textContent =
        'Lite-версия обновляется вручную: скачайте новый Lite-установщик на странице релиза.';
    } else if (!status.supported) {
      settingsText.textContent = 'Автообновление доступно в установленной сборке лаунчера.';
    } else if (status.status === 'checking') {
      settingsText.textContent = 'Проверка обновлений…';
    } else if (available) {
      settingsText.textContent = `Доступна версия v${status.availableVersion}. Нажмите «Скачать обновление».`;
    } else if (downloading) {
      settingsText.textContent = `Скачивание обновления: ${status.percent || 0}%`;
    } else if (downloaded) {
      settingsText.textContent = `Обновление v${status.availableVersion} скачано и готово к установке.`;
    } else if (status.status === 'error') {
      settingsText.textContent = `Не удалось проверить обновления: ${status.error || 'ошибка сети'}`;
    } else {
      settingsText.textContent = `Установлена последняя версия v${version}.`;
    }
  }
  if (downloadBtn) downloadBtn.hidden = !(available || (status.status === 'error' && status.supported));
  if (installBtn) installBtn.hidden = !downloaded;
}

async function checkUpdates(manual = false) {
  state.updateManualCheck = manual;
  try {
    const result = await api.updatesCheck();
    state.updateStatus = result;
    renderUpdateUI();
    if (manual) {
      if (result.lite || isLite()) {
        toast('Lite-версия', 'Обновления ставятся вручную со страницы релиза.', 'info', 5000);
      } else if (!result.supported) {
        toast('Автообновление недоступно', 'В сборке из исходников обновляйтесь через git pull.', 'info', 5000);
      } else if (result.status === 'available') {
        toast('Доступно обновление', `v${result.availableVersion}`, 'info', 6000);
      } else if (result.status === 'error') {
        toast('Не удалось проверить обновления', result.error || 'Проверьте интернет.', 'error', 6000);
      } else if (result.status !== 'checking') {
        toast('У вас последняя версия', '', 'info', 3000);
      }
    }
    return result;
  } catch (error) {
    if (manual) toast('Не удалось проверить обновления', error.message, 'error');
    return null;
  }
}

function renderSettings() {
  const settings = getSettings();
  const info = state.info || {};
  const totalMemGb = Math.max(4, Math.round((info.totalMemMb || 8192) / 1024));
  const maxMem = Math.min(32768, Math.max(4096, totalMemGb * 1024));

  const memRange = $('#mem-range');
  memRange.max = String(maxMem);
  memRange.value = String(Math.min(settings.memoryMax || 4096, maxMem));
  updateMemRange();

  $('#width-input').value = settings.width || 1280;
  $('#height-input').value = settings.height || 720;
  $('#fullscreen-toggle').checked = Boolean(settings.fullscreen);
  $('#close-launch-toggle').checked = Boolean(settings.closeOnLaunch);
  $('#console-setting-toggle').checked = Boolean(settings.showConsole);
  const bedrockToggle = $('#bedrock-toggle');
  if (bedrockToggle) {
    bedrockToggle.checked = !isLite() && settings.showBedrock !== false;
    bedrockToggle.disabled = isLite();
  }
  const catsToggle = $('#cats-toggle');
  if (catsToggle) {
    catsToggle.checked = !isLite() && Boolean(settings.showCats);
    catsToggle.disabled = isLite();
  }
  $('#jvm-args').value = settings.jvmArgs || '';
  const jvmField = $('#jvm-args')?.closest('.field');
  if (jvmField) jvmField.hidden = isLite();
  const updateToggleEl = $('#update-auto-toggle');
  if (updateToggleEl) updateToggleEl.disabled = isLite();
  $('#game-dir-path').textContent = info.gameDir || settings.gameDir || '…';
  $('#game-dir-path').title = info.gameDir || settings.gameDir || '';
  $('#about-version').textContent = `v${info.launcherVersion || '1.0.0'}`;
  const logoVer = $('#logo-ver');
  if (logoVer) logoVer.textContent = `v${info.launcherVersion || '1.0.0'}`;
  const updateToggle = $('#update-auto-toggle');
  if (updateToggle) updateToggle.checked = settings.autoCheckUpdates !== false;
  renderUpdateUI();

  const javaSelect = $('#java-select');
  javaSelect.innerHTML =
    '<option value="">Автоматически (рекомендуется)</option>' +
    state.javaList
      .map(
        (java) =>
          `<option value="${escapeHtml(java.path)}">Java ${java.major} · ${escapeHtml(java.version)} · ${
            java.bits || 64
          }-bit</option>`,
      )
      .join('') +
    (settings.javaPath && !state.javaList.some((java) => java.path === settings.javaPath)
      ? `<option value="${escapeHtml(settings.javaPath)}">Текущий путь · ${escapeHtml(settings.javaPath)}</option>`
      : '');
  javaSelect.value = settings.javaPath || '';

  renderNavToggles();
  renderAccount();
}

function updateMemRange() {
  const range = $('#mem-range');
  const value = Number(range.value) || 4096;
  const min = Number(range.min) || 1024;
  const max = Number(range.max) || 32768;
  const percent = ((value - min) / Math.max(1, max - min)) * 100;
  range.style.setProperty('--fill', `${Math.max(2, percent)}%`);
  $('#mem-output').textContent = `${(value / 1024).toLocaleString('ru-RU', {
    maximumFractionDigits: 1,
  })} ГБ`;
}

function updatePlayUI() {
  const selected = resolveSelected();
  const play = $('#play-btn');
  const stop = $('#stop-btn');
  const label = $('#play-label');
  const account = getAccount();
  if (!play || !label) return;

  const running = state.running;
  const isSame = running && selected && running.versionId === selected.id;
  const installing = Boolean(state.install);

  play.classList.toggle('loading', state.launchBusy && !installing);
  stop.hidden = !running;
  play.hidden = Boolean(running);
  play.disabled = false;

  if (running) {
    label.textContent = isSame ? 'Игра запущена' : 'Игра уже запущена';
    play.disabled = true;
    play.classList.remove('loading');
  } else if (!account) {
    label.textContent = 'Добавить аккаунт';
  } else if (installing) {
    label.textContent = `Установка ${Math.round(state.install.percent || 0)}%`;
    play.disabled = true;
  } else if (state.launchBusy) {
    label.textContent = 'Запуск…';
    play.disabled = true;
  } else if (selected?.installed) {
    label.textContent = 'Играть';
  } else {
    label.textContent = 'Установить и играть';
  }
}

function updateProgressUI() {
  const source = state.install || (state.launchBusy ? state.launchStatus : null);
  const hero = $('#hero-progress');
  const versionsBar = $('#versions-progress');

  if (!source) {
    if (hero) hero.hidden = true;
    if (versionsBar) versionsBar.hidden = true;
    return;
  }

  const percent = Math.max(0, Math.min(100, Number(source.percent) || 0));
  const stage = source.message || 'Подготовка…';
  const metaParts = [];
  if (source.speed > 0) metaParts.push(`${formatBytes(source.speed)}/с`);
  if (source.totalFiles) metaParts.push(`${source.doneFiles || 0} / ${source.totalFiles} файлов`);
  if (source.totalBytes) metaParts.push(formatBytes(source.totalBytes));

  for (const [root, stageEl, percentEl, fillEl, metaEl] of [
    [hero, $('#hero-progress-stage'), $('#hero-progress-percent'), $('#hero-progress-fill'), $('#hero-progress-meta')],
    [versionsBar, $('#versions-progress-stage'), $('#versions-progress-percent'), $('#versions-progress-fill'), null],
  ]) {
    if (!root) continue;
    root.hidden = false;
    if (stageEl) stageEl.textContent = stage;
    if (percentEl) percentEl.textContent = `${Math.round(percent)}%`;
    if (fillEl) fillEl.style.width = `${percent}%`;
    if (metaEl) metaEl.textContent = metaParts.join(' · ');
  }
  const cancel = $('#cancel-install');
  if (cancel) cancel.style.display = state.install?.jobId ? 'inline-flex' : 'none';
}

function updateConsoleStatus() {
  const status = $('#console-status');
  if (!status) return;
  if (state.running) status.textContent = 'игра запущена';
  else if (state.install) status.textContent = 'установка…';
  else if (state.launchBusy) status.textContent = 'запуск…';
  else status.textContent = 'готова';
}

function renderAll() {
  applyNavVisibility();
  renderAccount();
  renderHome();
  renderVersionsPage();
  renderInstances();
  renderBedrock();
  renderCat();
  renderSettings();
}

/* ------------------------------------------------------------------ logs */
function logTimestamp(ms) {
  return new Date(ms || Date.now()).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function logElement(entry) {
  const line = document.createElement('div');
  const source = entry.source || 'game';
  line.className = `log-line ${source}${/error|exception|fatal|crash/i.test(entry.line) ? ' error' : ''}`;
  line.innerHTML = `<span class="log-time">${logTimestamp(entry.at)}</span><span class="log-text"></span>`;
  $('.log-text', line).textContent = entry.line;
  return line;
}

function addLogLine(line, source = 'launcher') {
  const entry = { at: Date.now(), line, source };
  state.logs.push(entry);
  if (state.logs.length > 2000) state.logs = state.logs.slice(-1500);
  const body = $('#console-body');
  if (body && !$('#console-dock').hidden) {
    const empty = $('.console-empty', body);
    if (empty) empty.remove();
    body.appendChild(logElement(entry));
    body.scrollTop = body.scrollHeight;
  }
  updateConsoleStatus();
}

function renderConsole() {
  const body = $('#console-body');
  if (!body) return;
  body.innerHTML = '';
  if (!state.logs.length) {
    body.innerHTML = '<div class="console-empty">Консоль пуста. Здесь появятся логи установки и запуска игры.</div>';
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const entry of state.logs.slice(-1200)) fragment.appendChild(logElement(entry));
  body.appendChild(fragment);
  body.scrollTop = body.scrollHeight;
}

function openConsole() {
  const dock = $('#console-dock');
  if (!dock) return;
  const wasHidden = dock.hidden;
  dock.hidden = false;
  $('#console-toggle')?.classList.add('active');
  if (wasHidden) renderConsole();
  const body = $('#console-body');
  body.scrollTop = body.scrollHeight;
}

function closeConsole() {
  $('#console-dock').hidden = true;
  $('#console-toggle')?.classList.remove('active');
}

function toggleConsole() {
  if ($('#console-dock').hidden) openConsole();
  else closeConsole();
}

/* ------------------------------------------------------------------ data */
async function refreshConfig() {
  try {
    state.config = await api.getConfig();
    const instance = getInstance();
    if (instance?.versionId) {
      state.selectedVersionId = instance.versionId;
    } else if (!getAccount()) {
      state.selectedVersionId = state.config.settings.selectedVersion || state.selectedVersionId;
    }
  } catch {
    /* ignore */
  }
}

async function loadVersions(force = false, silent = false) {
  const button = $('#refresh-all');
  const versionRefresh = $('#versions-refresh');
  button?.classList.add('spinning');
  versionRefresh?.classList.add('spinning');
  try {
    const data = await api.versions(force);
    state.versions = data.versions || [];
    state.latest = data.latest || null;
    state.installed = data.installed || [];
    state.networkOk = true;
    if (state.config) {
      state.config.stats = data.stats || state.config.stats;
      state.config.settings.selectedVersion = data.selectedVersion || state.config.settings.selectedVersion;
      if (Array.isArray(data.instances)) state.config.instances = data.instances;
      if (data.selectedInstanceId) state.config.selectedInstanceId = data.selectedInstanceId;
    }
    // A saved selection may point to a version that was deleted or is no
    // longer supported (for example an inherited Forge profile).
    if (!isKnownVersionId(state.selectedVersionId)) {
      state.selectedVersionId = 'latest-release';
      persistSettings({ selectedVersion: 'latest-release' });
    }
    if (state.selectedVersionId === 'latest-release' && state.latest?.release) {
      // keep the sentinel; display resolves to the actual latest release
    }
    $('#sys-network').textContent = 'Онлайн';
    $('#sys-network').style.color = '';
    renderHome();
    renderVersionsPage();
    if (state.page === 'mods') populateModsVersionSelect();
  } catch (error) {
    state.networkOk = false;
    $('#sys-network').textContent = 'Нет связи';
    $('#sys-network').style.color = 'var(--red)';
    $('#versions-hint').textContent = 'Не удалось загрузить версии';
    if (!silent) toast('Список версий недоступен', error.message, 'error');
  } finally {
    button?.classList.remove('spinning');
    versionRefresh?.classList.remove('spinning');
  }
}

async function loadNews(force = false) {
  state.newsLoading = true;
  renderNews();
  try {
    state.news = await api.getNews(force);
  } catch {
    state.news = [];
  } finally {
    state.newsLoading = false;
    renderNews();
  }
}

async function detectJava({ silent = false } = {}) {
  const badge = $('#java-badge');
  if (badge) badge.textContent = 'Поиск…';
  try {
    state.javaList = await api.detectJava();
    if (badge) {
      badge.textContent = state.javaList.length ? `${state.javaList.length} найдено` : 'Не найдена';
      badge.className = `tag ${state.javaList.length ? 'tag-lime' : 'tag-amber'}`;
    }
    const best = state.javaList[0];
    $('#sys-java').textContent = best ? `Java ${best.major}` : 'скачаем при запуске';
    if (!silent && state.javaList.length) {
      toast('Java найдена', `Java ${best.major} · ${best.version}`, 'info', 3000);
    } else if (!silent && !state.javaList.length) {
      toast('Java не найдена', 'Лаунчер скачает официальную Java при первом запуске.', 'info', 5000);
    }
    renderSettings();
    renderHome();
  } catch (error) {
    if (badge) badge.textContent = 'Ошибка';
    if (!silent) toast('Не удалось проверить Java', error.message, 'error');
  }
}

/* ------------------------------------------------------------------ actions */
async function persistSettings(patch) {
  state.config.settings = { ...state.config.settings, ...patch };
  try {
    await api.patchSettings(patch);
  } catch (error) {
    toast('Не удалось сохранить настройку', error.message, 'error');
  }
}

let settingsTimer = null;
function persistSettingsDebounced(patch, delay = 350) {
  state.config.settings = { ...state.config.settings, ...patch };
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => persistSettings(patch), delay);
}

function selectVersion(id, { persist = true } = {}) {
  state.selectedVersionId = id;
  state.pickerQuery = '';
  const search = $('#picker-search');
  if (search) search.value = '';
  closePicker();
  renderHome();
  if (persist) {
    persistSettings({ selectedVersion: id });
    const instance = getInstance();
    if (instance && instance.versionId !== id) {
      instance.versionId = id;
      api
        .instancesUpdate({ id: instance.id, patch: { versionId: id } })
        .then((result) => {
          if (result?.config?.instances) state.config.instances = result.config.instances;
          renderInstances();
        })
        .catch(() => {});
    }
  }
}

function closePicker() {
  state.pickerOpen = false;
  $('#version-picker')?.classList.remove('open');
  const menu = $('#picker-menu');
  if (menu) menu.hidden = true;
}

function placePicker() {
  const menu = $('#picker-menu');
  const button = $('#picker-btn');
  if (!menu || !button) return;

  const rect = button.getBoundingClientRect();
  const margin = 8;
  const edge = 14;
  const spaceBelow = window.innerHeight - rect.bottom - margin - edge;
  const spaceAbove = rect.top - margin - edge;
  const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;
  const available = Math.max(150, (openUp ? spaceAbove : spaceBelow) - 100);
  const listMax = Math.max(120, Math.min(320, available));

  $('#version-picker')?.classList.toggle('open-up', openUp);
  menu.style.setProperty('--picker-list-max', `${Math.round(listMax)}px`);
}

function togglePicker(force) {
  const open = force ?? !state.pickerOpen;
  state.pickerOpen = open;
  $('#version-picker')?.classList.toggle('open', open);
  const menu = $('#picker-menu');
  if (!menu) return;
  menu.hidden = !open;
  if (open) {
    placePicker();
    renderPicker();
    setTimeout(() => $('#picker-search')?.focus(), 50);
  }
}

async function onPlay() {
  const account = getAccount();
  if (!account) {
    openAccountModal({ welcome: !state.config?.accounts?.length });
    return;
  }
  if (state.install || state.launchBusy || state.running) return;
  const selected = resolveSelected();
  if (!selected) return;
  if (!state.versions.length && !selected.installed) {
    toast('Подождите', 'Список версий ещё загружается.', 'info', 2500);
    return;
  }
  if (selected.id === 'latest-release') return;

  state.launchBusy = true;
  updatePlayUI();
  updateProgressUI();
  if (getSettings().showConsole) openConsole();
  addLogLine(`[Launcher] Подготовка к запуску ${selected.displayName || selected.id}…`, 'launcher');

  try {
    const result = await api.launch(selected.id);
    if (!result.ok) {
      toast('Не удалось запустить игру', result.error, 'error', 7000);
      addLogLine(`[Launcher] Ошибка: ${result.error}`, 'launcher');
      openConsole();
      if (result.authRequired) {
        setTimeout(() => openAccountModal(), 250);
      }
    }
  } catch (error) {
    toast('Ошибка запуска', error.message, 'error', 7000);
    addLogLine(`[Launcher] Ошибка: ${error.message}`, 'launcher');
    openConsole();
  } finally {
    state.launchBusy = false;
    state.launchStatus = null;
    updatePlayUI();
    updateProgressUI();
  }
}

async function startInstall(versionId, loader = 'vanilla', loaderVersion) {
  if (state.install) {
    toast('Установка уже идёт', 'Дождитесь завершения текущей задачи.', 'info');
    return;
  }
  if (state.running) {
    toast('Игра запущена', 'Остановите игру перед установкой.', 'info');
    return;
  }
  try {
    const result = await api.installVersion({ versionId, loader, loaderVersion });
    if (!result.ok) throw new Error('Задача не создана');
    state.install = {
      jobId: result.jobId,
      versionId,
      loader,
      percent: 0,
      stage: 'meta',
      message: 'Подготовка к установке…',
      speed: 0,
    };
    updatePlayUI();
    updateProgressUI();
    if (loader === 'fabric') addLogLine(`[Установка] Fabric ${loaderVersion || ''} для ${versionId}`, 'launcher');
    else if (loader === 'forge') addLogLine(`[Установка] Forge ${loaderVersion || ''} для ${versionId}`, 'launcher');
    else if (loader === 'neoforge') addLogLine(`[Установка] NeoForge ${loaderVersion || ''} для ${versionId}`, 'launcher');
    else if (loader === 'optifine') addLogLine(`[Установка] OptiFine ${loaderVersion || ''} для ${versionId}`, 'launcher');
    else addLogLine(`[Установка] Minecraft ${versionId}`, 'launcher');
    if (getSettings().showConsole) openConsole();
  } catch (error) {
    toast('Не удалось начать установку', error.message, 'error');
  }
}

function confirmDelete(versionId) {
  const record = getRecord(versionId);
  const name = record?.displayName || versionId;
  openConfirm({
    title: 'Удалить версию?',
    text: `Сборка <strong>${escapeHtml(name)}</strong> будет удалена вместе с нативными библиотеками этой версии. Миры, настройки и папка mods останутся на месте.`,
    confirmLabel: 'Удалить',
    onConfirm: async () => {
      const result = await api.deleteVersion(versionId);
      state.installed = result.installed || state.installed.filter((item) => item.id !== versionId);
      if (state.selectedVersionId === versionId) {
        state.selectedVersionId = 'latest-release';
        persistSettings({ selectedVersion: 'latest-release' });
      }
      renderHome();
      renderVersionsPage();
      renderSettings();
      toast('Версия удалена', name);
    },
  });
}

/* ------------------------------------------------------------------ skins library */
const skinPreviewCache = new Map();
let skinRenderToken = 0;

function skinPreviewDataUrl(id, dataUrl, variant = 'classic') {
  const key = `${id || ''}:${variant}:${dataUrl.length}`;
  if (skinPreviewCache.has(key)) return Promise.resolve(skinPreviewCache.get(key));
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const slim = variant === 'slim';
        const armWidth = slim ? 3 : 4;
        // Собираем вид спереди из атласа скина 64×64.
        ctx.drawImage(img, 8, 8, 8, 8, 12, 0, 8, 8); // голова
        ctx.drawImage(img, 20, 20, 8, 12, 12, 8, 8, 12); // тело
        ctx.drawImage(img, 44, 20, armWidth, 12, 20, 8, armWidth, 12); // правая рука
        ctx.drawImage(img, 36, 52, armWidth, 12, 8, 8, armWidth, 12); // левая рука
        ctx.drawImage(img, 4, 20, 4, 12, 12, 20, 4, 12); // правая нога
        ctx.drawImage(img, 20, 52, 4, 12, 16, 20, 4, 12); // левая нога
        const out = canvas.toDataURL('image/png');
        skinPreviewCache.set(key, out);
        resolve(out);
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

let skinViewer = null;
let skinViewerLoopStarted = false;
let skinviewLoading = null;

/* Бандл skinview3d (466 КБ) не подключается при старте: грузится один раз,
   когда на странице Скинов впервые нужен 3D-просмотр. */
function ensureSkinview() {
  if (window.skinview3d) return Promise.resolve(true);
  if (!skinviewLoading) {
    skinviewLoading = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'vendor/skinview3d.bundle.js';
      script.onload = () => resolve(Boolean(window.skinview3d));
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }
  return skinviewLoading;
}

async function renderSkin3d(dataUrl) {
  if (isLite()) return false;
  const view = $('#skin-3d-view');
  const canvas = $('#skin-3d-canvas');
  if (!view || !canvas || !dataUrl) return false;
  if (!(await ensureSkinview())) return false;
  try {
    if (!skinViewer) {
      skinViewer = new window.skinview3d.SkinViewer({
        canvas,
        width: 260,
        height: 230,
        pixelRatio: window.devicePixelRatio || 1,
      });
      skinViewer.controls.enableZoom = false;
      skinViewer.controls.enablePan = false;
      try {
        skinViewer.background = null;
      } catch {
        /* transparent by default */
      }
    }
    view.hidden = false;
    requestAnimationFrame(() => {
      const width = view.clientWidth || 260;
      skinViewer.setSize(width, 230);
      skinViewer
        .loadSkin(dataUrl, { model: 'auto-detect' })
        .then(() => skinViewer.render())
        .catch(() => {});
      if (!skinViewerLoopStarted) {
        skinViewerLoopStarted = true;
        const tick = () => {
          if (skinViewer && state.page === 'skins' && !view.hidden) skinViewer.render();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    });
    return true;
  } catch {
    return false;
  }
}

function skinCountLabel(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  const word = mod10 === 1 && mod100 !== 11 ? 'скин' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'скина' : 'скинов';
  return `${count} ${word}`;
}

function getSelectedSkin() {
  return state.skins.find((skin) => skin.id === state.skinSelectedId) || null;
}

async function renderSkinLibrary() {
  const token = ++skinRenderToken;
  const grid = $('#skin-lib-grid');
  if (!grid) return;
  const account = getAccount();
  const favorites = state.skins.filter((skin) => skin.favorite);
  const visible = state.skinTab === 'favorites' ? favorites : state.skins;

  const count = $('#skin-lib-count');
  if (count) {
    count.textContent =
      state.skinTab === 'favorites'
        ? `${skinCountLabel(favorites.length)} в избранном · всего ${skinCountLabel(state.skins.length)}`
        : skinCountLabel(state.skins.length);
  }
  $$('#skin-lib-tabs button').forEach((button) => {
    const active = button.dataset.skinTab === state.skinTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const previews = new Map();
  for (const skin of visible) {
    previews.set(skin.id, await skinPreviewDataUrl(skin.id, skin.dataUrl, skin.variant));
    if (token !== skinRenderToken) return;
  }

  const addCard = `
    <button class="skin-card skin-card-add" data-skin-add="1" type="button">
      <span class="skin-card-figure">
        <span class="skin-card-add-icon"><svg><use href="#i-plus"/></svg></span>
      </span>
      <strong>Добавить скин</strong>
      <small>Перетащите PNG</small>
    </button>`;

  const cards = visible
    .map((skin) => {
      const preview = previews.get(skin.id) || '';
      return `
      <article class="skin-card ${skin.id === state.skinSelectedId ? 'selected' : ''} ${skin.active ? 'active' : ''}" data-skin-id="${escapeHtml(skin.id)}">
        ${skin.active ? '<span class="skin-card-ribbon">Активен</span>' : ''}
        <span class="skin-card-figure">
          ${preview ? `<img src="${preview}" alt="${escapeHtml(skin.name)}" />` : '<svg><use href="#i-user"/></svg>'}
        </span>
        <span class="skin-card-name" title="${escapeHtml(skin.name)}">${escapeHtml(skin.name)}</span>
        <span class="skin-card-actions">
          <button type="button" data-skin-action="wear" title="Надеть на аккаунт">Надеть</button>
          <button type="button" data-skin-action="favorite" class="${skin.favorite ? 'is-fav' : ''}" title="В избранное">${skin.favorite ? '★' : '☆'}</button>
          <button type="button" data-skin-action="rename" title="Переименовать">✎</button>
          <button type="button" data-skin-action="delete" class="danger" title="Удалить">×</button>
        </span>
      </article>`;
    })
    .join('');

  grid.innerHTML =
    addCard +
    (visible.length
      ? cards
      : `<div class="installed-empty" style="grid-column:1/-1">${
          state.skinTab === 'favorites' && state.skins.length
            ? 'В избранном пока пусто. Отметьте скины звёздочкой в «Библиотеке».'
            : 'Скинов пока нет. Добавьте PNG-файл 64×64 или 64×32.'
        }</div>`);

  const name = $('#skin-account-name');
  const type = $('#skin-account-type');
  if (name) name.textContent = account?.name || 'Аккаунт';
  if (type) type.textContent = account ? (account.type === 'microsoft' ? 'Microsoft' : 'Офлайн') : 'Добавьте Microsoft-аккаунт';
  const mini = $('#skin-account-mini');
  if (mini) {
    if (account?.name) setAvatar(mini, null, account.name);
    else mini.removeAttribute('src');
  }
  const figure = $('#skin-account-figure');
  const view3d = $('#skin-3d-view');
  const badge = $('#skin-account-badge');
  const currentData = state.skinCurrent?.dataUrl;
  const selectedSkin = getSelectedSkin();
  const textureData = selectedSkin?.dataUrl;
  const textureVariant = selectedSkin?.variant || state.skinCurrent?.variant || 'classic';
  const has3d = Boolean(view3d && textureData && (await renderSkin3d(textureData)));
  if (view3d) view3d.hidden = !has3d;
  if (figure) {
    figure.hidden = has3d;
    if (!has3d) {
      if (currentData) {
        figure.src = await skinPreviewDataUrl('current', currentData, state.skinCurrent?.variant || 'classic');
      } else if (account?.name) {
        figure.src = `https://mc-heads.net/body/${encodeURIComponent(account.name)}/128`;
      } else {
        figure.removeAttribute('src');
      }
    }
  }
  if (badge) {
    const active = state.skins.find((skin) => skin.active) || getSelectedSkin();
    badge.textContent = active ? active.name : currentData ? 'Скин аккаунта' : 'Нет скина';
  }
  const status = $('#skin-lib-status');
  if (status) {
    status.textContent = account?.type === 'microsoft'
      ? 'Надевание скина использует официальный API Minecraft — пароль не нужен.'
      : 'Чтобы надеть скин на аккаунт, подключите Microsoft-аккаунт.';
  }
}

async function loadSkinLibrary({ reloadCurrent = false } = {}) {
  try {
    const result = await api.skinsList();
    state.skins = Array.isArray(result?.skins) ? result.skins : [];
    const currentSelected = state.skins.find((skin) => skin.id === state.skinSelectedId);
    const active = state.skins.find((skin) => skin.active);
    if (!currentSelected) state.skinSelectedId = active?.id || state.skins[0]?.id || null;
  } catch {
    state.skins = [];
  }
  if (reloadCurrent || state.skinCurrent === null) {
    try {
      const current = await api.skinsCurrent();
      state.skinCurrent = current?.ok && current.dataUrl ? current : null;
    } catch {
      state.skinCurrent = null;
    }
  }
  await renderSkinLibrary();
}

async function addSkinFiles(files) {
  const list = [...(files || [])].filter((file) => /\.png$/i.test(file.name || ''));
  if (!list.length) {
    toast('Нужен PNG-файл', 'Поддерживаются скины 64×64 и 64×32.', 'error');
    return;
  }
  for (const file of list) {
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Не удалось прочитать файл'));
        reader.readAsDataURL(file);
      });
      const name = String(file.name).replace(/\.png$/i, '');
      const result = await api.skinsAdd({ name, pngDataUrl: dataUrl, variant: 'classic' });
      if (!result?.ok) throw new Error(result?.error || 'Не удалось добавить скин');
      state.skinSelectedId = result.skin?.id || state.skinSelectedId;
      toast('Скин добавлен', name);
    } catch (error) {
      toast('Не удалось добавить скин', error.message, 'error', 6000);
    }
  }
  await loadSkinLibrary({ reloadCurrent: false });
}

async function wearSelectedSkin() {
  const skin = getSelectedSkin();
  if (!skin) {
    toast('Выберите скин', 'Кликните по карточке скина в коллекции.', 'info');
    return;
  }
  if (getAccount()?.type !== 'microsoft') {
    toast('Нужен Microsoft-аккаунт', 'Подключите лицензионный аккаунт, чтобы надеть скин.', 'error');
    return;
  }
  try {
    const result = await api.skinsUpload({ pngDataUrl: skin.dataUrl, variant: skin.variant });
    if (!result?.ok) throw new Error(result?.error || 'Не удалось надеть скин');
    await api.skinsSetActive({ id: skin.id });
    state.skinCurrent = {
      dataUrl: skin.dataUrl,
      variant: skin.variant,
    };
    toast('Скин надет', skin.name);
    await loadSkinLibrary({ reloadCurrent: false });
  } catch (error) {
    toast('Не удалось надеть скин', error.message, 'error', 7000);
  }
}

async function removeSkin(id) {
  const skin = state.skins.find((item) => item.id === id);
  if (!skin) return;
  openConfirm({
    title: 'Удалить скин?',
    text: `Скин <strong>${escapeHtml(skin.name)}</strong> будет удалён из локальной библиотеки. Надетый скин на аккаунте Minecraft останется прежним.`,
    confirmLabel: 'Удалить',
    onConfirm: async () => {
      const result = await api.skinsRemove({ id });
      if (!result?.ok) throw new Error(result?.error || 'Не удалось удалить скин');
      if (state.skinSelectedId === id) state.skinSelectedId = null;
      skinPreviewCache.clear();
      toast('Скин удалён', skin.name);
      await loadSkinLibrary({ reloadCurrent: false });
    },
  });
}

async function toggleSkinFavorite(id) {
  const skin = state.skins.find((item) => item.id === id);
  if (!skin) return;
  const result = await api.skinsUpdate({ id, patch: { favorite: !skin.favorite } }).catch(() => null);
  if (!result?.ok) {
    toast('Не удалось обновить скин', result?.error || 'Ошибка', 'error');
    return;
  }
  await loadSkinLibrary({ reloadCurrent: false });
}

function renameSkin(id) {
  const skin = state.skins.find((item) => item.id === id);
  if (!skin) return;
  openModal(
    `<div class="modal-head">
       <div><h2>Переименовать скин</h2><p>Название хранится только в локальной библиотеке.</p></div>
       <button class="modal-close"><svg><use href="#i-close"/></svg></button>
     </div>
     <div class="modal-body">
       <div class="input-group">
         <label for="skin-rename-input">Название</label>
         <input id="skin-rename-input" type="text" maxlength="40" value="${escapeHtml(skin.name)}" />
         <p class="error-text" id="skin-rename-error"></p>
       </div>
       <div class="modal-actions">
         <button class="btn btn-ghost" id="skin-rename-cancel">Отмена</button>
         <button class="btn btn-primary" id="skin-rename-save">Сохранить</button>
       </div>
     </div>`,
    {
      onMount(root) {
        const input = $('#skin-rename-input', root);
        setTimeout(() => {
          input?.focus();
          input?.select();
        }, 40);
        $('#skin-rename-cancel', root)?.addEventListener('click', closeModal);
        const save = async () => {
          const name = String(input?.value || '').trim().slice(0, 40);
          if (!name) {
            $('#skin-rename-error', root).textContent = 'Введите название';
            return;
          }
          const result = await api.skinsUpdate({ id, patch: { name } }).catch(() => null);
          if (!result?.ok) {
            $('#skin-rename-error', root).textContent = result?.error || 'Ошибка';
            return;
          }
          closeModal();
          toast('Скин переименован', name);
          await loadSkinLibrary({ reloadCurrent: false });
        };
        $('#skin-rename-save', root)?.addEventListener('click', save);
        input?.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') save();
        });
      },
    },
  );
}
/* ------------------------------------------------------------------ cat pet */
const CAT_PHRASES = [
  'Мяу!',
  'Мур-мур…',
  'Котик доволен.',
  'Мяу! Ещё погладьте.',
  'Котик хочет играть.',
  'Мурррр.',
  'Котик одобряет эту сборку.',
];

function renderCat() {
  const on = !isLite() && Boolean(getSettings().showCats);
  $$('.cat-peek').forEach((peek) => {
    peek.hidden = !on;
  });
}

function petTheCat(peek) {
  const target = peek || $('.cat-peek');
  if (!target) return;
  target.classList.remove('jump');
  void target.offsetWidth;
  target.classList.add('jump');
  const phrase = CAT_PHRASES[Math.floor(Math.random() * CAT_PHRASES.length)];
  toast('Котик', phrase, 'info', 2200);
}

/* ------------------------------------------------------------------ builds editor */

function loaderTagClass(loader) {
  if (loader === 'fabric') return 'tag-violet';
  if (loader === 'forge') return 'tag-amber';
  if (loader === 'neoforge') return 'tag-cyan';
  if (loader === 'optifine') return 'tag-lime';
  return '';
}

function loaderDisplayName(loader) {
  if (loader === 'fabric') return 'Fabric';
  if (loader === 'forge') return 'Forge';
  if (loader === 'neoforge') return 'NeoForge';
  if (loader === 'optifine') return 'OptiFine';
  return 'Vanilla';
}

async function loadBuilds() {
  try {
    const result = await api.buildsList();
    state.builds = Array.isArray(result?.builds) ? result.builds : [];
  } catch {
    state.builds = [];
  }
  renderBuildsList();
  updateBuildsNavBadge();
}

function updateBuildsNavBadge() {
  const badge = $('#nav-builds');
  if (badge) badge.textContent = state.builds.length;
}

function renderBuildsList() {
  const list = $('#builds-list');
  const empty = $('#builds-empty');
  if (!list) return;

  if (!state.builds.length) {
    list.innerHTML = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  list.innerHTML = state.builds
    .map((build) => {
      const loaderClass = loaderTagClass(build.loader);
      const modsCount = build.mods?.length || 0;
      const versionText = build.gameVersion || '—';
      const loaderText = loaderDisplayName(build.loader);
      const desc = build.description ? escapeHtml(build.description) : '';
      const updated = build.updatedAt ? formatDate(build.updatedAt) : '';
      return `
      <article class="build-card" data-build-id="${escapeHtml(build.id)}">
        <div class="build-card-header">
          <div class="build-card-icon"><svg><use href="#i-layers"/></svg></div>
          <div class="build-card-meta">
            <div class="build-card-name">${escapeHtml(build.name)}</div>
            <div class="build-card-sub">
              <span class="build-tag loader ${loaderClass}">${escapeHtml(loaderText)}</span>
              <span class="build-tag version">${escapeHtml(versionText)}</span>
              <span class="build-tag mods">${modsCount} мод${modsCount === 1 ? '' : modsCount < 5 ? 'а' : 'ов'}</span>
            </div>
          </div>
        </div>
        ${desc ? `<div class="build-card-desc">${desc}</div>` : ''}
        <div class="build-card-actions">
          <button class="btn btn-primary btn-sm" data-action="build-install" data-build-id="${escapeHtml(build.id)}">
            <svg><use href="#i-play"/></svg> Установить
          </button>
          <button class="btn btn-ghost btn-sm" data-action="build-edit" data-build-id="${escapeHtml(build.id)}">
            <svg><use href="#i-terminal"/></svg> Изменить
          </button>
          <button class="btn btn-ghost btn-sm" data-action="build-export-mrpack" data-build-id="${escapeHtml(build.id)}">
            <svg><use href="#i-download"/></svg> .mrpack
          </button>
          <button class="btn btn-ghost btn-sm" data-action="build-export-zip" data-build-id="${escapeHtml(build.id)}">
            <svg><use href="#i-folder"/></svg> .zip
          </button>
          <button class="btn btn-ghost btn-sm" data-action="build-duplicate" data-build-id="${escapeHtml(build.id)}" title="Дублировать сборку">
            <svg><use href="#i-copy"/></svg> Копия
          </button>
          <button class="icon-mini danger" data-action="build-delete" data-build-id="${escapeHtml(build.id)}" title="Удалить сборку">
            <svg><use href="#i-trash"/></svg>
          </button>
        </div>
        ${updated ? `<div style="font-size:10.5px;color:var(--muted-2);margin-top:6px;">Обновлено: ${escapeHtml(updated)}</div>` : ''}
      </article>`;
    })
    .join('');
}

async function openBuildModal(build = null) {
  const editing = Boolean(build);
  state.buildEditingId = editing ? build.id : null;
  state.buildSearchQuery = '';
  state.buildSearchSource = 'modrinth';
  state.buildSearchLoader = editing ? (build.loader || '') : '';
  state.buildSearchVersion = editing ? (build.gameVersion || '') : '';
  state.buildSearchOffset = 0;
  state.buildSearchResults = [];
  state.buildSelectedMods = editing ? (build.mods || []).map((m) => ({ ...m })) : [];

  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>${editing ? 'Изменить сборку' : 'Новая сборка'}</h2>
        <p>${editing ? 'Настройте моды, версию и загрузчик.' : 'Создайте свою сборку модов: выберите версию, загрузчик и добавьте моды.'}</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="build-modal-tabs" role="tablist">
        <button class="build-modal-tab active" data-build-tab="general" role="tab" aria-selected="true">Общее</button>
        <button class="build-modal-tab" data-build-tab="mods" role="tab" aria-selected="false">Моды</button>
      </div>

      <div class="build-modal-panel active" data-build-panel="general" role="tabpanel">
        <div class="build-form-grid">
          <div class="input-group">
            <label class="field-label" for="build-name">Название</label>
            <input id="build-name" type="text" maxlength="60" placeholder="Моя сборка" value="${editing ? escapeHtml(build.name) : ''}" autocomplete="off" />
          </div>
          <div class="input-group">
            <label class="field-label" for="build-loader">Загрузчик</label>
            <select id="build-loader">
              <option value="fabric" ${editing && build.loader === 'fabric' ? 'selected' : ''}>Fabric</option>
              <option value="forge" ${editing && build.loader === 'forge' ? 'selected' : ''}>Forge</option>
              <option value="neoforge" ${editing && build.loader === 'neoforge' ? 'selected' : ''}>NeoForge</option>
              <option value="optifine" ${editing && build.loader === 'optifine' ? 'selected' : ''}>OptiFine</option>
              <option value="vanilla" ${editing && build.loader === 'vanilla' ? 'selected' : ''}>Vanilla</option>
            </select>
          </div>
          <div class="input-group">
            <label class="field-label" for="build-game-version">Версия игры</label>
            <input id="build-game-version" type="text" list="build-versions-list" placeholder="1.21.8" value="${editing ? escapeHtml(build.gameVersion || '') : ''}" autocomplete="off" spellcheck="false" />
            <datalist id="build-versions-list">${(state.versions || []).filter((v) => v.type === 'release').slice(0, 60).map((v) => `<option value="${escapeHtml(v.id)}"></option>`).join('')}</datalist>
            <p class="hint">Например: 1.21.8, 1.20.6, 1.19.4 — можно выбрать из списка или вписать вручную</p>
          </div>
          <div class="input-group">
            <label class="field-label" for="build-loader-version">Версия загрузчика</label>
            <input id="build-loader-version" type="text" placeholder="Необязательно — последняя" value="${editing ? escapeHtml(build.loaderVersion || '') : ''}" autocomplete="off" spellcheck="false" />
            <p class="hint">Пусто — установится последняя подходящая для версии игры</p>
          </div>
          <div class="input-group">
            <label class="field-label" for="build-desc">Описание</label>
            <input id="build-desc" type="text" maxlength="200" placeholder="Краткое описание сборки" value="${editing ? escapeHtml(build.description || '') : ''}" />
          </div>
        </div>
      </div>

      <div class="build-modal-panel" data-build-panel="mods" role="tabpanel" hidden>
        <div class="build-mods-section">
          <div class="build-mods-header">
            <span class="build-mods-title">Поиск модов</span>
            <span class="build-mods-count">${state.buildSelectedMods.length} добавлено</span>
          </div>
          <div class="build-mods-search">
            <label class="search-box" style="flex:1">
              <svg><use href="#i-search"/></svg>
              <input id="build-mods-search" type="text" placeholder="Найти мод: JEI, Create, Sodium…" autocomplete="off" />
            </label>
            <button class="btn btn-primary btn-sm" id="build-mods-search-btn">
              <svg><use href="#i-search"/></svg> Найти
            </button>
          </div>
          <div class="build-mods-source-tabs" role="tablist">
            <button class="build-mods-source-tab active" data-build-source="modrinth" role="tab" aria-selected="true">
              <span class="mods-source-mark modrinth">MR</span> Modrinth
            </button>
            <button class="build-mods-source-tab" data-build-source="curseforge" role="tab" aria-selected="false">
              <span class="mods-source-mark curseforge">CF</span> CurseForge
            </button>
          </div>
          <div class="build-mods-filters">
            <div class="build-mods-filter">
              <label>Загрузчик</label>
              <select id="build-mods-loader-filter">
                <option value="">Любой</option>
                <option value="fabric">Fabric</option>
                <option value="forge">Forge</option>
                <option value="neoforge">NeoForge</option>
                <option value="quilt">Quilt</option>
              </select>
            </div>
            <div class="build-mods-filter">
              <label>Версия игры</label>
              <input id="build-mods-version-filter" type="text" placeholder="1.21.8" value="${escapeHtml(state.buildSearchVersion)}" />
            </div>
          </div>
          <div class="build-mods-results" id="build-mods-results"></div>
          <button class="btn btn-ghost btn-sm" id="build-mods-load-more" hidden>Показать ещё</button>
        </div>
        <div class="build-selected-mods">
          <div class="build-selected-mods-title">Выбранные моды (${state.buildSelectedMods.length})</div>
          <div class="build-selected-mods-list" id="build-selected-mods-list"></div>
        </div>
      </div>

      <p class="error-text" id="build-error"></p>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="build-cancel">Отмена</button>
        <button class="btn btn-primary" id="build-submit">${editing ? 'Сохранить' : 'Создать сборку'}</button>
      </div>
    </div>`,
    {
      className: 'build-modal',
      onMount(root) {
        const errorEl = $('#build-error', root);

        // Tabs
        $$('.build-modal-tab', root).forEach((tab) => {
          tab.addEventListener('click', () => {
            $$('.build-modal-tab', root).forEach((t) => {
              t.classList.remove('active');
              t.setAttribute('aria-selected', 'false');
            });
            $$('.build-modal-panel', root).forEach((p) => {
              p.hidden = true;
              p.classList.remove('active');
            });
            tab.classList.add('active');
            tab.setAttribute('aria-selected', 'true');
            const panel = $(`.build-modal-panel[data-build-panel="${tab.dataset.buildTab}"]`, root);
            if (panel) {
              panel.hidden = false;
              panel.classList.add('active');
            }
            if (tab.dataset.buildTab === 'mods' && !state.buildSearchResults.length) {
              searchBuildMods(root);
            }
          });
        });

        // Source tabs
        $$('.build-mods-source-tab', root).forEach((tab) => {
          tab.addEventListener('click', () => {
            state.buildSearchSource = tab.dataset.buildSource;
            $$('.build-mods-source-tab', root).forEach((t) => {
              t.classList.toggle('active', t === tab);
              t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
            });
            state.buildSearchOffset = 0;
            state.buildSearchResults = [];
            searchBuildMods(root);
          });
        });

        // Loader filter
        const loaderFilter = $('#build-mods-loader-filter', root);
        loaderFilter?.addEventListener('change', () => {
          state.buildSearchLoader = loaderFilter.value;
          state.buildSearchOffset = 0;
          state.buildSearchResults = [];
          searchBuildMods(root);
        });

        // Version filter
        const versionFilter = $('#build-mods-version-filter', root);
        versionFilter?.addEventListener('input', () => {
          state.buildSearchVersion = versionFilter.value.trim();
        });
        versionFilter?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            state.buildSearchOffset = 0;
            state.buildSearchResults = [];
            searchBuildMods(root);
          }
        });

        // Search
        const searchInput = $('#build-mods-search', root);
        searchInput?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            state.buildSearchQuery = searchInput.value.trim();
            state.buildSearchOffset = 0;
            state.buildSearchResults = [];
            searchBuildMods(root);
          }
        });
        $('#build-mods-search-btn', root)?.addEventListener('click', () => {
          state.buildSearchQuery = searchInput?.value.trim() || '';
          state.buildSearchOffset = 0;
          state.buildSearchResults = [];
          searchBuildMods(root);
        });

        // Load more
        $('#build-mods-load-more', root)?.addEventListener('click', () => searchBuildMods(root, true));

        // Sync general tab inputs
        const nameInput = $('#build-name', root);
        const loaderSelect = $('#build-loader', root);
        const versionInput = $('#build-game-version', root);
        const loaderVersionInput = $('#build-loader-version', root);
        const descInput = $('#build-desc', root);

        if (editing) {
          state.buildSearchLoader = build.loader || '';
          state.buildSearchVersion = build.gameVersion || '';
          loaderFilter.value = build.loader || '';
          versionFilter.value = build.gameVersion || '';
        }

        // Render selected mods
        renderSelectedMods(root);

        $('#build-cancel', root).addEventListener('click', closeModal);
        $('#build-submit', root).addEventListener('click', async () => {
          const name = nameInput.value.trim();
          if (!name) {
            errorEl.textContent = 'Укажите название сборки';
            return;
          }
          const gameVersion = versionInput.value.trim();
          if (!gameVersion) {
            errorEl.textContent = 'Укажите версию игры';
            return;
          }
          const loader = loaderSelect.value;
          const description = descInput.value.trim();

          const patch = {
            name,
            gameVersion,
            loader,
            loaderVersion: loaderVersionInput?.value.trim() || null,
            description,
            mods: state.buildSelectedMods,
          };

          $('#build-submit', root).disabled = true;
          $('#build-submit', root).textContent = editing ? 'Сохраняем…' : 'Создаём…';

          try {
            if (editing) {
              await api.buildsUpdate(state.buildEditingId, patch);
            } else {
              await api.buildsCreate(patch);
            }
            closeModal();
            await loadBuilds();
            toast(editing ? 'Сборка обновлена' : 'Сборка создана', name);
            if (state.page !== 'builds') navigate('builds');
          } catch (err) {
            errorEl.textContent = err.message || 'Не удалось сохранить сборку';
            $('#build-submit', root).disabled = false;
            $('#build-submit', root).textContent = editing ? 'Сохранить' : 'Создать сборку';
          }
        });

        // Initial search if editing
        if (editing && build.gameVersion) {
          searchBuildMods(root);
        }
      },
    },
  );
  return overlay;
}

async function searchBuildMods(root, append = false) {
  const resultsEl = $('#build-mods-results', root);
  const loadMoreBtn = $('#build-mods-load-more', root);
  const searchBtn = $('#build-mods-search-btn', root);

  if (!append) {
    resultsEl.innerHTML = '<div class="mods-skeleton"></div><div class="mods-skeleton"></div><div class="mods-skeleton"></div>';
    loadMoreBtn.hidden = true;
  }
  searchBtn.disabled = true;
  searchBtn.textContent = 'Поиск…';

  try {
    const result = await api.buildsSearchMods({
      query: state.buildSearchQuery,
      gameVersion: state.buildSearchVersion,
      loader: state.buildSearchLoader,
      source: state.buildSearchSource,
      limit: 20,
      offset: state.buildSearchOffset,
    });

    if (!append) state.buildSearchResults = [];
    if (result.ok && result.mods) {
      state.buildSearchResults.push(...result.mods);
      state.buildSearchOffset += result.mods.length;
      const total = Number(result.total || 0);
      loadMoreBtn.hidden = !(result.mods.length >= 20 && (!total || state.buildSearchOffset < total));
    }

    renderBuildModsResults(root);
  } catch (err) {
    resultsEl.innerHTML = `<div class="installed-empty" style="grid-column:1/-1"><svg><use href="#i-warning"/></svg><span>Ошибка поиска: ${escapeHtml(err.message)}</span></div>`;
  } finally {
    searchBtn.disabled = false;
    searchBtn.innerHTML = '<svg><use href="#i-search"/></svg> Найти';
  }
}

function renderBuildModsResults(root) {
  const resultsEl = $('#build-mods-results', root);
  if (!resultsEl) return;

  const selectedIds = new Set(state.buildSelectedMods.map((m) => m.projectId));

  if (!state.buildSearchResults.length) {
    resultsEl.innerHTML = '<div class="installed-empty" style="grid-column:1/-1"><svg><use href="#i-mod"/></svg><span>Моды не найдены. Попробуйте другие фильтры.</span></div>';
    return;
  }

  resultsEl.innerHTML = state.buildSearchResults
    .map((mod) => {
      const isSelected = selectedIds.has(mod.projectId);
      const iconHtml = mod.icon
        ? `<img src="${escapeHtml(mod.icon)}" alt="" loading="lazy" />`
        : '<svg><use href="#i-mod"/></svg>';
      const sourceTag = mod.source === 'curseforge' ? 'CF' : 'MR';
      const sourceClass = mod.source === 'curseforge' ? 'tag-amber' : 'tag-violet';
      return `
      <div class="build-mod-result ${isSelected ? 'selected' : ''}" data-project-id="${escapeHtml(mod.projectId)}">
        <div class="build-mod-result-icon">${iconHtml}</div>
        <div class="build-mod-result-info">
          <div class="build-mod-result-name">${escapeHtml(mod.title)}</div>
          <div class="build-mod-result-meta">by ${escapeHtml(mod.author || '—')} · ${mod.downloads ? `${mod.downloads.toLocaleString()} скачиваний` : ''}</div>
        </div>
        <div class="build-mod-result-version">
          <span class="tag ${sourceClass}">${sourceTag}</span>
        </div>
        <div class="build-mod-result-actions">
          ${isSelected
            ? `<button class="btn btn-ghost btn-sm" data-build-mod-action="remove" data-project-id="${escapeHtml(mod.projectId)}">Убрать</button>`
            : `<button class="btn btn-primary btn-sm" data-build-mod-action="add" data-project-id="${escapeHtml(mod.projectId)}">Добавить</button>`
          }
        </div>
      </div>`;
    })
    .join('');

  // Add mod actions
  $$('[data-build-mod-action="add"]', resultsEl).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const projectId = btn.dataset.projectId;
      const mod = state.buildSearchResults.find((m) => m.projectId === projectId);
      if (!mod) return;
      // Fetch versions for this mod
      await addModToBuild(mod, root);
    });
  });
  $$('[data-build-mod-action="remove"]', resultsEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const projectId = btn.dataset.projectId;
      state.buildSelectedMods = state.buildSelectedMods.filter((m) => m.projectId !== projectId);
      renderSelectedMods(root);
      renderBuildModsResults(root);
    });
  });
}

async function addModToBuild(mod, root) {
  const errorEl = $('#build-error', root);
  errorEl.textContent = '';

  try {
    const versionsResult = await api.buildsModVersions({
      projectId: mod.projectId,
      gameVersion: state.buildSearchVersion,
      loader: state.buildSearchLoader,
      source: state.buildSearchSource,
    });

    if (!versionsResult.ok || !versionsResult.versions?.length) {
      errorEl.textContent = 'Для этого мода нет совместимых версий';
      return;
    }

    // Pick the best version (first release, or first available)
    let selectedFile = versionsResult.versions.find((v) => v.releaseType === 1) || versionsResult.versions[0];

    // For Modrinth, find the primary file
    if (mod.source === 'modrinth' && selectedFile.files) {
      const primaryFile = selectedFile.files.find((f) => f.primary) || selectedFile.files[0];
      if (primaryFile) {
        selectedFile = {
          ...selectedFile,
          fileName: primaryFile.filename,
          downloadUrl: primaryFile.url,
          sha1: primaryFile.hashes?.sha1,
          size: primaryFile.size,
        };
      }
    }

    // For CurseForge, the file info is already in the list
    if (mod.source === 'curseforge') {
      selectedFile = {
        ...selectedFile,
        fileName: selectedFile.fileName,
        downloadUrl: selectedFile.downloadUrl,
        sha1: undefined,
        size: selectedFile.fileLength,
      };
    }

    state.buildSelectedMods.push({
      projectId: mod.projectId,
      source: mod.source,
      title: mod.title,
      icon: mod.icon,
      selectedFile: {
        fileName: selectedFile.fileName,
        downloadUrl: selectedFile.downloadUrl,
        sha1: selectedFile.sha1,
        size: selectedFile.size,
        fileLength: selectedFile.fileLength,
      },
    });

    renderSelectedMods(root);
    renderBuildModsResults(root);
  } catch (err) {
    errorEl.textContent = err.message || 'Не удалось добавить мод';
  }
}

function renderSelectedMods(root) {
  const listEl = $('#build-selected-mods-list', root);
  const countEl = root ? $('.build-mods-count', root) : null;
  if (countEl) countEl.textContent = `${state.buildSelectedMods.length} добавлено`;
  const titleEl = root ? $('.build-selected-mods-title', root) : null;
  if (titleEl) titleEl.textContent = `Выбранные моды (${state.buildSelectedMods.length})`;

  if (!listEl) return;

  if (!state.buildSelectedMods.length) {
    listEl.innerHTML = '<div style="color:var(--muted-2);font-size:12px;padding:12px;text-align:center">Модов пока нет. Перейдите на вкладку «Моды» и добавьте их.</div>';
    return;
  }

  listEl.innerHTML = state.buildSelectedMods
    .map((mod) => {
      const iconHtml = mod.icon
        ? `<img src="${escapeHtml(mod.icon)}" alt="" loading="lazy" />`
        : '<svg><use href="#i-mod"/></svg>';
      const file = mod.selectedFile;
      const fileName = file?.fileName || '—';
      return `
      <div class="build-selected-mod-item" data-project-id="${escapeHtml(mod.projectId)}">
        <div class="build-selected-mod-icon">${iconHtml}</div>
        <div class="build-selected-mod-info">
          <div class="build-selected-mod-name">${escapeHtml(mod.title)}</div>
          <div class="build-selected-mod-version">${escapeHtml(fileName)}</div>
        </div>
        <button class="build-selected-mod-remove" data-build-mod-remove="${escapeHtml(mod.projectId)}" title="Удалить мод">
          <svg><use href="#i-trash"/></svg>
        </button>
      </div>`;
    })
    .join('');

  $$('[data-build-mod-remove]', listEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const projectId = btn.dataset.buildModRemove;
      state.buildSelectedMods = state.buildSelectedMods.filter((m) => m.projectId !== projectId);
      renderSelectedMods(root);
      renderBuildModsResults(root);
    });
  });
}

/* Export build */
async function exportBuild(buildId, format) {
  const build = state.builds.find((b) => b.id === buildId);
  if (!build) return;

  const suggestedName = `${build.name.replace(/[^a-zA-Z0-9а-яА-ЯёЁ0-9_-]/g, '_')}.${format === 'mrpack' ? 'mrpack' : 'zip'}`;

  const result = await api.pickSaveFile({
    suggestedName,
    filters: [{ name: format === 'mrpack' ? 'Modrinth Pack' : 'ZIP Archive', extensions: [format === 'mrpack' ? 'mrpack' : 'zip'] }],
  });

  if (result.canceled || !result.filePath) return;

  // Show export progress modal
  const progressOverlay = openModal(
    `
    <div class="modal-head">
      <div><h2>Экспорт в .${format}</h2></div>
      <button class="modal-close" disabled><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="export-progress" id="export-progress">
        <div class="export-progress-head"><span>Подготовка…</span><span>0%</span></div>
        <div class="export-progress-bar"><div class="export-progress-fill" id="export-progress-fill"></div></div>
        <div class="export-progress-status" id="export-progress-status">Инициализация…</div>
      </div>
    </div>`,
    { className: 'export-modal', onClose: () => {} },
  );

  const unsub = api.onBuildExportProgress((payload) => {
    if (payload.buildId !== buildId) return;
    const fill = $('#export-progress-fill', progressOverlay);
    const status = $('#export-progress-status', progressOverlay);
    const head = $('.export-progress-head', progressOverlay);
    if (fill) fill.style.width = `${payload.percent || 0}%`;
    if (status) status.textContent = payload.message || '';
    if (head) head.innerHTML = `<span>${escapeHtml(payload.stage)}</span><span>${payload.percent || 0}%</span>`;
    if (payload.stage === 'done') {
      unsub();
      closeModal();
      toast('Экспорт завершён', `Сборка сохранена в ${escapeHtml(payload.path)}`, 'success');
    }
    if (payload.stage === 'error') {
      unsub();
      toast('Ошибка экспорта', payload.message, 'error');
    }
  });

  try {
    if (format === 'mrpack') {
      await api.buildsExportMrpack(buildId, result.filePath);
    } else {
      await api.buildsExportZip(buildId, result.filePath);
    }
  } catch (err) {
    unsub();
    closeModal();
    toast('Ошибка экспорта', err.message, 'error');
  }
}

/* Install build */
async function installBuild(buildId) {
  const build = state.builds.find((b) => b.id === buildId);
  if (!build) return;

  // Show install progress toast-like panel
  const progressEl = document.createElement('div');
  progressEl.className = 'build-install-progress';
  progressEl.innerHTML = `
    <div class="build-install-progress-head"><span>Установка сборки «${escapeHtml(build.name)}»</span><span>0%</span></div>
    <div class="build-install-progress-bar"><div class="build-install-progress-fill" id="build-install-progress-fill"></div></div>
    <div class="build-install-progress-status" id="build-install-progress-status">Подготовка…</div>
  `;
  document.body.appendChild(progressEl);

  const unsub = api.onBuildInstallProgress((payload) => {
    if (payload.pack !== build.name) return;
    const fill = $('#build-install-progress-fill');
    const status = $('#build-install-progress-status');
    const head = $('.build-install-progress-head', progressEl);
    if (fill) fill.style.width = `${payload.percent || 0}%`;
    if (status) status.textContent = payload.message || '';
    if (head) head.innerHTML = `<span>Установка «${escapeHtml(payload.pack)}»</span><span>${payload.percent || 0}%</span>`;
    if (payload.stage === 'done') {
      unsub();
      progressEl.remove();
      toast('Сборка установлена', `Создан профиль «${escapeHtml(payload.pack)}»`, 'success');
      navigate('instances');
      loadBuilds();
    }
    if (payload.stage === 'error') {
      unsub();
      progressEl.remove();
      toast('Ошибка установки', payload.message || payload.error, 'error');
    }
  });

  api.onBuildInstallError((payload) => {
    if (payload.pack !== build.name) return;
    unsub();
    progressEl.remove();
    toast('Ошибка установки', payload.error, 'error');
  });

  await api.buildsInstall(buildId);
}

/* Delete build */
function confirmDeleteBuild(buildId) {
  const build = state.builds.find((b) => b.id === buildId);
  if (!build) return;
  openConfirm({
    title: 'Удалить сборку?',
    text: `Сборка <strong>${escapeHtml(build.name)}</strong> будет удалена безвозвратно.`,
    confirmLabel: 'Удалить',
    onConfirm: async () => {
      await api.buildsDelete(buildId);
      await loadBuilds();
      toast('Сборка удалена', build.name);
    },
  });
}

/* Duplicate build */
async function duplicateBuild(buildId) {
  const build = state.builds.find((b) => b.id === buildId);
  if (!build) return;
  await api.buildsDuplicate(buildId);
  await loadBuilds();
  toast('Сборка дублирована', `${build.name} (копия)`);
}

/* ------------------------------------------------------------------ bedrock */
function renderBedrock() {
  const stateBed = state.bedrock;
  const tag = $('#bedrock-status-tag');
  const text = $('#bedrock-status-text');
  const detail = $('#bedrock-detail');
  const downloadBtn = $('#bedrock-download');
  const installBtn = $('#bedrock-install');
  const launchBtn = $('#bedrock-launch');
  const worldsBtn = $('#bedrock-worlds');
  const isWindows = state.info?.platform === 'win32';
  const showBedrock = !isLite() && isWindows && getSettings().showBedrock !== false;

  applyNavVisibility();
  if (!isWindows) {
    if (text) text.textContent = 'Bedrock доступен только на Windows 10/11 — этот раздел скрыт.';
    return;
  }
  if (!showBedrock) {
    if (text) text.textContent = 'Раздел Bedrock скрыт в настройках. Включите его в «Настройки → Поведение лаунчера».';
    return;
  }
  if (!stateBed) {
    if (text) text.textContent = 'Проверяем, установлен ли Minecraft Launcher и Bedrock…';
    return;
  }

  const installed = Boolean(stateBed.installed);
  if (tag) {
    tag.textContent = installed ? 'Установлен' : 'Не установлен';
    tag.className = `tag ${installed ? 'tag-lime' : 'tag-amber'}`;
  }
  if (text) {
    text.textContent = installed
      ? 'Minecraft Launcher / Bedrock найден. Можно запустить его отсюда.'
      : 'Bedrock не найден. Скачайте официальный установщик и установите его — затем войдите в Microsoft-аккаунт внутри Minecraft Launcher и докачайте игру.';
  }
  if (detail) {
    const rows = [
      ['Текущая версия Bedrock', stateBed.appxVersion || 'не найдена'],
      ['Minecraft Launcher', stateBed.launcherPath || 'не найден'],
      ['Официальный MSI', stateBed.installerReady ? 'скачан' : 'не скачан'],
      ['Папка миров', stateBed.worldsDir || ''],
    ];
    detail.innerHTML = rows
      .map(
        ([label, value]) =>
          `<span><span>${escapeHtml(label)}</span><strong class="${value && value !== 'не найден' && value !== 'не найдена' && value !== 'не скачан' ? 'bedrock-ok' : 'bedrock-warn'}">${escapeHtml(value || '—')}</strong></span>`,
      )
      .join('');
  }
  if (downloadBtn) {
    downloadBtn.disabled = stateBed.downloading || stateBedBusy;
    downloadBtn.hidden = false;
    downloadBtn.textContent = stateBed.installerReady ? 'Скачать установщик заново' : 'Скачать установщик';
  }
  if (installBtn) installBtn.hidden = !stateBed.installerReady || installed;
  if (launchBtn) launchBtn.hidden = !installed;
  if (worldsBtn) worldsBtn.hidden = !installed;
  const progress = $('#bedrock-progress');
  if (progress) progress.hidden = !stateBed.downloading;
  const fill = $('#bedrock-progress-fill');
  if (fill) fill.style.width = `${Number(stateBed.progress) || 0}%`;
  const progressText = $('#bedrock-progress-text');
  if (progressText) progressText.textContent = stateBed.progressMessage || '';
}

async function loadBedrock() {
  if (state.info?.platform !== 'win32') {
    renderBedrock();
    return;
  }
  try {
    state.bedrock = await api.bedrockStatus();
  } catch (error) {
    state.bedrock = { supported: true, installed: false, error: error.message };
  }
  renderBedrock();
}

async function downloadBedrockInstaller() {
  if (stateBedrockBusy()) return;
  stateBedrockBusy(true);
  state.bedrock = { ...(state.bedrock || {}), downloading: true, progress: 0, progressMessage: 'Подготовка…' };
  renderBedrock();
  if (getSettings().showConsole) openConsole();
  addLogLine('[Bedrock] Скачивание официального установщика…', 'launcher');
  try {
    const result = await api.bedrockDownload();
    addLogLine(`[Bedrock] Установщик ${result?.cached ? 'уже был скачан' : 'скачан'}`, 'launcher');
    toast('Установщик скачан', 'Нажмите «Установить» — понадобится подтверждение Windows.', 'success', 6000);
  } catch (error) {
    addLogLine(`[Bedrock] Ошибка: ${error.message}`, 'launcher');
    toast('Не удалось скачать установщик', error.message, 'error', 7000);
    openConsole();
  } finally {
    stateBedrockBusy(false);
    await loadBedrock();
  }
}

async function installBedrock() {
  if (stateBedrockBusy()) return;
  openConfirm({
    title: 'Установить Minecraft Launcher (Bedrock)?',
    text: 'Будет запущен официальный MSI-установщик Mojang. Windows запросит подтверждение (UAC), а после установки нужно войти в Microsoft-аккаунт и докачать саму игру Bedrock внутри Minecraft Launcher.',
    confirmLabel: 'Установить',
    danger: false,
    onConfirm: async () => {
      stateBedrockBusy(true);
      if (getSettings().showConsole) openConsole();
      addLogLine('[Bedrock] Запуск msiexec…', 'launcher');
      try {
        const result = await api.bedrockInstall();
        if (!result?.ok) throw new Error(result?.error || 'Установщик завершился с ошибкой');
        addLogLine('[Bedrock] Установка завершена', 'launcher');
        toast('Minecraft Launcher установлен', 'Войдите в Microsoft-аккаунт и докачайте Bedrock.', 'success', 8000);
      } catch (error) {
        addLogLine(`[Bedrock] Ошибка установки: ${error.message}`, 'launcher');
        toast('Не удалось установить Bedrock', error.message, 'error', 8000);
        openConsole();
      } finally {
        stateBedrockBusy(false);
        await loadBedrock();
      }
    },
  });
}

async function launchBedrock() {
  try {
    const result = await api.bedrockLaunch();
    if (!result?.ok) throw new Error(result?.error || 'Не удалось запустить Bedrock');
    addLogLine('[Bedrock] Запуск Minecraft Launcher…', 'launcher');
    toast('Bedrock запускается', '', 'info', 3000);
  } catch (error) {
    toast('Не удалось запустить Bedrock', error.message, 'error', 6000);
  }
}

function stateBedrockBusy(value) {
  if (typeof value === 'boolean') {
    state.bedrockBusy = value;
    if (state.bedrock) state.bedrock.downloading = value;
    renderBedrock();
  }
  return state.bedrockBusy;
}

/* ------------------------------------------------------------------ mods page */

function updateModsNavBadge() {
  const badge = $('#nav-mods');
  if (badge) badge.textContent = state.installedMods.length;
}

function setModsSource(source) {
  state.modsSource = source === 'curseforge' ? 'curseforge' : 'modrinth';
  $$('.mods-source').forEach((button) => {
    const active = button.dataset.modsSource === state.modsSource;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  updateModsKeyBanner();
  updateModsSourceStates();
}

function setModsKind(kind) {
  state.modsKind = kind === 'modpacks' ? 'modpacks' : 'mods';
  $$('#mods-kind button').forEach((button) => {
    const active = button.dataset.modsKind === state.modsKind;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const input = $('#mods-query');
  if (input) {
    input.placeholder =
      state.modsKind === 'modpacks'
        ? 'Найти сборку: RLCraft, Better MC, Prominence…'
        : 'Найти мод: JEI, Create, Sodium…';
  }
  state.modsList = [];
  state.modsOffset = 0;
  state.modsTotal = 0;
  state.modsHasMore = false;
  renderModsGrid();
  renderModsStatus(
    state.modsKind === 'modpacks'
      ? 'Сборка установится в новый игровой профиль со всеми модами и загрузчиком.'
      : '',
  );
  updateModsMoreButton();
  updateModsTarget();
}

function updateModsKeyBanner() {
  const banner = $('#mods-key-banner');
  const current = $('#mods-key-current');
  const isCf = state.modsSource === 'curseforge';
  if (banner) banner.hidden = !(isCf && (!state.curseforgeKeySet || state.modsKeyEditing));
  if (current) current.hidden = !(isCf && state.curseforgeKeySet && !state.modsKeyEditing);
}

function updateModsSourceStates() {
  $$('[data-source-state]').forEach((element) => {
    const source = element.dataset.sourceState;
    if (source === 'curseforge') {
      element.textContent = state.curseforgeKeySet ? 'ключ сохранён' : 'нужен ключ';
      element.classList.toggle('warn', !state.curseforgeKeySet);
    } else {
      element.textContent = 'готов';
      element.classList.remove('warn');
    }
  });
}

function populateModsVersionSelect() {
  const select = $('#mods-version');
  if (!select) return;
  const previous = state.modsVersion || select.value;
  const releases = (state.versions || []).filter((version) => version.type === 'release');
  const options = ['<option value="">Любая</option>']
    .concat(releases.slice(0, 250).map((version) => `<option value="${escapeHtml(version.id)}">${escapeHtml(version.id)}</option>`))
    .join('');
  select.innerHTML = options;

  let nextValue = '';
  if (previous && [...select.options].some((option) => option.value === previous)) {
    nextValue = previous;
  } else {
    const selected = resolveSelected();
    if (selected && selected.id && selected.id !== 'latest-release' && selected.id !== 'latest-snapshot') {
      nextValue = selected.id;
    } else if (state.latest?.release) {
      nextValue = state.latest.release;
    }
  }
  if (nextValue && [...select.options].some((option) => option.value === nextValue)) {
    select.value = nextValue;
  }
  state.modsVersion = select.value;
  updateModsTarget();
}

function updateModsTarget() {
  const element = $('#mods-target');
  if (!element) return;
  const version = state.modsVersion || 'любая';
  const loader = state.modsLoader || 'любой';
  const suffix = state.modsKind === 'modpacks' ? ' · сборка → новый профиль' : '';
  element.innerHTML = `<span>Цель: <strong>${escapeHtml(version)}</strong> · ${escapeHtml(loader)}${suffix}</span>`;
}

function renderModsStatus(message = '', type = '') {
  const element = $('#mods-status');
  if (!element) return;
  element.textContent = message;
  element.className = `mods-status${type ? ` ${type}` : ''}`;
}

function renderModsGrid() {
  const grid = $('#mods-grid');
  if (!grid) return;
  const isPacks = state.modsKind === 'modpacks';
  if (!state.modsList.length) {
    grid.innerHTML = `<div class="version-empty">${isPacks ? 'Сборки не найдены. Попробуйте изменить фильтры.' : 'Моды не найдены. Попробуйте изменить фильтры.'}</div>`;
    return;
  }
  grid.innerHTML = state.modsList
    .map((mod) => {
      const downloads = Number(mod.downloads || 0).toLocaleString('ru-RU');
      const categories = (Array.isArray(mod.categories) ? mod.categories : []).slice(0, 4);
      const versions = Array.isArray(mod.versions) ? mod.versions.slice(0, 3) : [];
      return `
        <article class="mod-card">
          <div class="mod-card-head">
            ${mod.icon ? `<img class="mod-icon" src="${escapeHtml(mod.icon)}" alt="" onerror="this.style.display='none'" />` : ''}
            <div class="mod-card-title">
              <strong>${escapeHtml(mod.title)}</strong>
              <small>${escapeHtml(mod.author || 'Неизвестен')} · ${downloads} скачиваний</small>
            </div>
          </div>
          <p class="mod-desc">${escapeHtml(mod.description || '')}</p>
          <div class="mod-meta">
            ${categories.map((category) => `<span class="tag">${escapeHtml(category)}</span>`).join('')}
            ${versions.length ? `<span class="tag">MC ${escapeHtml(versions.join(', '))}</span>` : ''}
            ${mod.source === 'curseforge' ? '<span class="tag tag-amber">CurseForge</span>' : '<span class="tag tag-lime">Modrinth</span>'}
          </div>
          <div class="mod-actions">
            ${mod.url ? `<button class="btn btn-ghost btn-sm" data-mod-open="${escapeHtml(mod.url)}">Страница</button>` : ''}
            ${
              isPacks
                ? `<button class="btn btn-primary btn-sm" data-pack-install="1" data-pack-project="${escapeHtml(mod.id)}" data-pack-title="${escapeHtml(mod.title)}">
                     <svg><use href="#i-download"/></svg> Установить сборку
                   </button>`
                : `<button class="btn btn-primary btn-sm" data-mod-install="1" data-mod-project="${escapeHtml(mod.id)}">
                     <svg><use href="#i-download"/></svg> Установить
                   </button>`
            }
          </div>
        </article>`;
    })
    .join('');
}

function updateModsMoreButton() {
  const button = $('#mods-more');
  if (!button) return;
  button.hidden = !state.modsHasMore || state.modsLoading;
}

async function searchModsPage(reset = true) {
  if (state.modsLoading) return;
  const input = $('#mods-query');
  const query = String(input?.value || '').trim();
  state.modsQuery = query;
  state.modsLoader = $('#mods-loader')?.value || '';
  state.modsSort = $('#mods-sort')?.value || 'relevance';
  state.modsVersion = $('#mods-version')?.value || '';
  updateModsTarget();

  if (reset) {
    state.modsOffset = 0;
    state.modsList = [];
    state.modsTotal = 0;
    state.modsHasMore = false;
  }

  state.modsLoading = true;
  renderModsStatus('Поиск…');
  updateModsMoreButton();
  const grid = $('#mods-grid');
  if (grid && reset) grid.innerHTML = '<div class="version-empty">Поиск…</div>';

  try {
    const searchPayload = {
      source: state.modsSource,
      query,
      gameVersion: state.modsVersion,
      loader: state.modsLoader,
      sort: state.modsSort,
      offset: state.modsOffset,
      limit: 20,
    };
    const data =
      state.modsKind === 'modpacks'
        ? await api.modpacksSearch(searchPayload)
        : await api.modsSearch(searchPayload);
    if (!data?.ok) throw new Error(data?.error || 'Не удалось выполнить поиск');
    const mods = Array.isArray(data.mods) ? data.mods : [];
    state.modsList = reset ? mods : state.modsList.concat(mods);
    state.modsTotal = Number(data.total || state.modsList.length);
    state.modsOffset = state.modsList.length;
    state.modsHasMore = mods.length >= 20 && state.modsList.length < state.modsTotal;
    renderModsGrid();
    renderModsStatus(
      state.modsList.length
        ? `Найдено: ${state.modsTotal || state.modsList.length}`
        : 'Ничего не найдено для выбранных фильтров.',
      state.modsList.length ? 'ok' : 'empty',
    );
  } catch (error) {
    state.modsError = error?.message || 'Не удалось выполнить поиск';
    if (grid) grid.innerHTML = '';
    renderModsStatus(state.modsError, 'error');
    toast(state.modsKind === 'modpacks' ? 'Поиск сборок не удался' : 'Поиск модов не удался', state.modsError, 'error');
  } finally {
    state.modsLoading = false;
    updateModsMoreButton();
  }
}

async function installModFromCatalog(projectId) {
  if (!projectId || state.modsLoading) return;
  state.modsLoading = true;
  try {
    const result = await api.modsInstall({
      source: state.modsSource,
      projectId,
      gameVersion: state.modsVersion,
      loader: state.modsLoader,
    });
    if (!result?.ok) throw new Error(result?.error || 'Не удалось установить мод');
    toast('Мод установлен', result.file || result.displayName || '');
    await loadInstalledMods();
  } catch (error) {
    toast('Не удалось установить мод', error?.message || 'Неизвестная ошибка', 'error');
  } finally {
    state.modsLoading = false;
  }
}

async function finishModpackInstall(result, fallbackTitle) {
  if (result.config) state.config = result.config;
  if (result.instance?.versionId) state.selectedVersionId = result.instance.versionId;
  for (const warning of result.warnings || []) addLogLine(`[Сборка] ${warning}`, 'launcher');
  await loadVersions(false, true);
  await loadInstalledMods();
  renderAll();
  loadInstanceDetails();
  toast(
    'Сборка установлена',
    `${result.instance?.name || fallbackTitle || ''} · файлов: ${result.files || 0}`,
    'success',
    8000,
  );
  navigate('instances');
}

async function installModpackFromFile() {
  if (state.modsLoading || state.running) {
    toast(state.running ? 'Игра запущена' : 'Подождите', 'Сначала завершите текущую операцию.', 'error');
    return;
  }
  const filePath = await api.pickModpackFile().catch(() => null);
  if (!filePath) return;
  const title = String(filePath).split(/[\\/]/).pop() || 'Сборка';
  openConfirm({
    title: 'Установить сборку из файла?',
    text: `Файл <strong>${escapeHtml(title)}</strong> будет установлен в новый игровой профиль. Для CurseForge-сборок моды скачиваются с CurseForge — нужен API-ключ во вкладке CurseForge, если он ещё не добавлен.`,
    confirmLabel: 'Установить сборку',
    danger: false,
    onConfirm: async () => {
      state.modsLoading = true;
      if (getSettings().showConsole) openConsole();
      addLogLine(`[Сборка] Установка из файла «${title}»…`, 'launcher');
      try {
        const result = await api.modpacksInstallFile({ filePath });
        if (!result?.ok) throw new Error(result?.error || 'Не удалось установить сборку');
        await finishModpackInstall(result, title);
      } catch (error) {
        addLogLine(`[Сборка] Ошибка: ${error.message}`, 'launcher');
        toast('Не удалось установить сборку', error?.message || 'Неизвестная ошибка', 'error', 9000);
        openConsole();
      } finally {
        state.modsLoading = false;
      }
    },
  });
}

async function installModpackFromCatalog(projectId, title) {
  if (!projectId || state.modsLoading) return;
  openConfirm({
    title: 'Установить сборку?',
    text: `Сборка <strong>${escapeHtml(title || '')}</strong> будет установлена в новый игровой профиль: скачаются все моды сборки, наложатся её конфиги, а нужная версия игры и загрузчик установятся автоматически. Текущий профиль не изменится.`,
    confirmLabel: 'Установить сборку',
    danger: false,
    onConfirm: async () => {
      state.modsLoading = true;
      if (getSettings().showConsole) openConsole();
      addLogLine(`[Сборка] Установка «${title || ''}»…`, 'launcher');
      try {
        const result = await api.modpacksInstall({
          source: state.modsSource,
          projectId,
          name: title || '',
          gameVersion: state.modsVersion,
          loader: state.modsLoader,
        });
        if (!result?.ok) throw new Error(result?.error || 'Не удалось установить сборку');
        await finishModpackInstall(result, title);
      } catch (error) {
        addLogLine(`[Сборка] Ошибка: ${error.message}`, 'launcher');
        toast('Не удалось установить сборку', error?.message || 'Неизвестная ошибка', 'error', 9000);
        openConsole();
      } finally {
        state.modsLoading = false;
      }
    },
  });
}

function renderInstalledMods() {
  const container = $('#mods-installed');
  if (!container) return;
  const count = $('#mods-installed-count');
  if (count) count.textContent = state.installedMods.length;
  updateModsNavBadge();

  if (!state.installedMods.length) {
    container.innerHTML = '<div class="version-empty">Модов пока нет</div>';
    return;
  }
  container.innerHTML = state.installedMods
    .map((mod) => {
      const title = mod.name || mod.baseName || mod.fileName;
      const meta = [mod.version, mod.loader, formatBytes(mod.size)].filter(Boolean).join(' · ');
      return `
        <div class="installed-mod${mod.enabled ? '' : ' disabled'}">
          <div class="installed-mod-info">
            <strong>${escapeHtml(title)}</strong>
            <small>${escapeHtml(meta || mod.fileName)}</small>
          </div>
          <div class="installed-mod-actions">
            <button class="btn btn-ghost btn-sm" data-mod-toggle="${escapeHtml(mod.fileName)}" data-enabled="${mod.enabled ? '0' : '1'}">
              ${mod.enabled ? 'Выключить' : 'Включить'}
            </button>
            <button class="icon-mini danger" data-mod-delete="${escapeHtml(mod.fileName)}" title="Удалить">
              <svg><use href="#i-trash"/></svg>
            </button>
          </div>
        </div>`;
    })
    .join('');
}

async function loadInstalledMods() {
  try {
    const result = await api.modsInstalled();
    state.installedMods = result?.ok ? result.mods || [] : [];
  } catch {
    state.installedMods = [];
  }
  renderInstalledMods();
}

async function loadModsStatus() {
  try {
    const result = await api.modsStatus();
    state.curseforgeKeySet = Boolean(result?.curseforgeKey);
  } catch {
    state.curseforgeKeySet = false;
  }
  updateModsKeyBanner();
  updateModsSourceStates();
}

function initModsPage() {
  populateModsVersionSelect();
  loadModsStatus();
  loadInstalledMods();
  updateModsTarget();
  updateModsSourceStates();
  updateModsKeyBanner();
}

function openModsModal() {
  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>Меню модов</h2>
        <p>Forge и Modrinth — установка и поиск модов для выбранной версии.</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="loader-tabs mods-source-tabs" id="mods-source-tabs">
        <button data-mods-source="forge" class="active">Forge</button>
        <button data-mods-source="modrinth">Modrinth</button>
      </div>

      <div id="mods-source-forge">
        <div class="input-group">
          <label>Модлоадер Forge</label>
          <p class="hint">Установите Forge как отдельный профиль, затем добавляйте моды в папку <strong>mods</strong>.</p>
          <button class="btn btn-primary" id="mods-forge-open">Открыть установку Forge</button>
        </div>
      </div>

      <div id="mods-source-modrinth" class="hidden">
        <div class="input-group">
          <label for="mods-search">Поиск по Modrinth</label>
          <div class="row-gap">
            <input id="mods-search" type="text" placeholder="Название мода…" />
            <button class="btn btn-primary" id="mods-search-btn">Найти</button>
          </div>
        </div>
        <div class="mods-results" id="mods-results"></div>
        <p class="error-text" id="mods-error"></p>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="mods-cancel">Отмена</button>
    </div>`,
    {
      onMount(root) {
        const tabs = $$('[data-mods-source]', root);
        const forgeSource = $('#mods-source-forge', root);
        const modrinthSource = $('#mods-source-modrinth', root);
        let currentSource = 'forge';

        const setSource = (source) => {
          currentSource = source;
          tabs.forEach((button) => button.classList.toggle('active', button.dataset.modsSource === source));
          forgeSource.classList.toggle('hidden', source !== 'forge');
          modrinthSource.classList.toggle('hidden', source !== 'modrinth');
        };

        tabs.forEach((button) => {
          button.addEventListener('click', () => setSource(button.dataset.modsSource));
        });

        $('#mods-forge-open', root).addEventListener('click', () => {
          closeModal();
          openLoaderModal('forge');
        });
        $('#mods-cancel', root).addEventListener('click', closeModal);
        $('#mods-search-btn', root).addEventListener('click', () => searchMods(root));

        root.addEventListener('click', async (event) => {
          const installButton = event.target.closest('[data-mod-install]');
          if (!installButton) return;
          const projectId = installButton.dataset.modProject;
          const gameVersion = installButton.dataset.modVersion;
          const loader = installButton.dataset.modLoader;
          if (!projectId) return;
          await installModrinthMod({ projectId, gameVersion, loader });
        });
        root.addEventListener('input', (event) => {
          if (event.target.id === 'mods-search') state.modsQuery = event.target.value;
        });
      },
    },
  );
}

async function searchMods(root) {
  const input = $('#mods-search', root);
  const results = $('#mods-results', root);
  const errorEl = $('#mods-error', root);
  const query = String(input?.value || state.modsQuery || '').trim();
  state.modsQuery = query;
  state.modsLoading = true;
  state.modsError = '';
  results.innerHTML = '<div class="version-empty">Поиск…</div>';

  try {
    const selected = resolveSelected();
    const gameVersion =
      selected && selected.id && selected.id !== 'latest-release' && selected.id !== 'latest-snapshot'
        ? selected.id
        : String(state.latest?.release || '');
    const loader = selected?.record?.loader || (selected?.type && selected.type !== 'release' ? selected.type : 'forge');
    const data = await api.modsSearch({ query, gameVersion, loader, limit: 20 });
    state.mods = data.mods || [];
    results.innerHTML = state.mods.length
      ? state.mods
          .map((mod) => {
            const downloads = Number(mod.downloads || 0).toLocaleString('ru-RU');
            return `
            <article class="mod-card">
              <div class="mod-info">
                <strong>${escapeHtml(mod.title)}</strong>
                <small>${escapeHtml(mod.author || 'Неизвестен')} · ${downloads} скачиваний</small>
                <p>${escapeHtml(mod.description)}</p>
              </div>
              <button class="btn btn-ghost" data-mod-install="1" data-mod-project="${escapeHtml(mod.projectId)}" data-mod-version="${escapeHtml(gameVersion)}" data-mod-loader="${escapeHtml(loader)}">
                <svg><use href="#i-download"/></svg> Установить
              </button>
            </article>`;
          })
          .join('')
      : `<div class="version-empty">Моды не найдены для <strong>${escapeHtml(gameVersion)}</strong>.</div>`;
  } catch (error) {
    state.mods = [];
    results.innerHTML = '';
    state.modsError = error?.message || 'Не удалось выполнить поиск';
    errorEl.textContent = state.modsError;
    toast('Поиск модов не удался', state.modsError, 'error');
  } finally {
    state.modsLoading = false;
  }
}

async function installModrinthMod({ projectId, gameVersion, loader }) {
  state.modsLoading = true;
  state.modsError = '';
  try {
    const result = await api.modsInstall({ projectId, gameVersion, loader, modsDir: getSettings().gameDir });
    toast('Мод установлен', result?.file);
    await loadVersions(true);
  } catch (error) {
    state.modsError = error?.message || 'Не удалось установить мод';
    toast('Не удалось установить мод', state.modsError, 'error');
  } finally {
    state.modsLoading = false;
  }
}

function openLoaderModal(initialLoader = 'fabric') {
  const releases = state.versions.filter((version) => version.type === 'release');
  if (!releases.length) {
    toast('Список версий ещё загружается', 'Попробуйте через пару секунд.', 'info');
    return;
  }
  const preferred = resolveSelected();
  const preferredId =
    preferred && releases.some((version) => version.id === preferred.id)
      ? preferred.id
      : releases[0].id;

  const options = releases
    .slice(0, 160)
    .map(
      (version) =>
        `<option value="${version.id}" ${version.id === preferredId ? 'selected' : ''}>${version.id} · ${formatDate(
          version.releaseTime,
        )}</option>`,
    )
    .join('');

  const overlay = openModal(
    `
    <div class="modal-head">
      <div>
        <h2>Установить модлоадер</h2>
        <p>Fabric, Forge, NeoForge или OptiFine — отдельной сборкой, без изменения ванильной версии.</p>
      </div>
      <button class="modal-close"><svg><use href="#i-close"/></svg></button>
    </div>
    <div class="modal-body">
      <div class="loader-tabs" id="loader-tabs">
        <button data-loader-kind="fabric" class="${initialLoader === 'fabric' ? 'active' : ''}">Fabric</button>
        <button data-loader-kind="forge" class="${initialLoader === 'forge' ? 'active' : ''}">Forge</button>
        <button data-loader-kind="neoforge" class="${initialLoader === 'neoforge' ? 'active' : ''}">NeoForge</button>
        <button data-loader-kind="optifine" class="${initialLoader === 'optifine' ? 'active' : ''}">OptiFine</button>
      </div>
      <div class="fabric-form">
        <div class="input-group">
          <label for="loader-game">Версия Minecraft</label>
          <select id="loader-game">${options}</select>
        </div>
        <div class="input-group">
          <label for="loader-build" id="loader-build-label">Версия Fabric Loader</label>
          <select id="loader-build"><option>Загрузка…</option></select>
          <div class="loader-info" id="loader-info"></div>
        </div>
        <div class="fabric-note">
          <svg><use href="#i-sparkles"/></svg>
          <span id="loader-note"></span>
        </div>
        <p class="error-text" id="loader-error"></p>
      </div>
      <div class="modal-actions">
        <button class="btn btn-ghost" id="loader-cancel">Отмена</button>
        <button class="btn btn-primary" id="loader-install" disabled>Установить</button>
      </div>
    </div>`,
    {
      onMount(root) {
        const gameSelect = $('#loader-game', root);
        const buildSelect = $('#loader-build', root);
        const buildLabel = $('#loader-build-label', root);
        const info = $('#loader-info', root);
        const note = $('#loader-note', root);
        const errorEl = $('#loader-error', root);
        const installBtn = $('#loader-install', root);
        const tabs = $$('[data-loader-kind]', root);
        let currentLoader = initialLoader;
        let requestToken = 0;

        const loaderName = () => typeLabel(currentLoader);

        const setInfo = (count, best) => {
          const hint = currentLoader === 'neoforge' ? 'актуальная' : 'рекомендуется';
          info.innerHTML =
            count && best
              ? `<span class="tag ${loaderTag(currentLoader)}">${loaderName()}</span> <span>${count} сборок · ${hint} ${escapeHtml(
                  best,
                )}</span>`
              : '';
        };

        const setNote = () => {
          if (currentLoader === 'fabric') {
            note.innerHTML =
              'Fabric ставится отдельной сборкой — ванильная версия останется нетронутой. Моды кладите в папку <strong>mods</strong>.';
          } else if (currentLoader === 'forge') {
            note.innerHTML =
              'Forge использует официальный установщик. После установки появится отдельный профиль с поддержкой модов.';
          } else if (currentLoader === 'neoforge') {
            note.innerHTML =
              'NeoForge использует официальный установщик. После установки появится отдельный профиль с поддержкой модов.';
          } else {
            note.innerHTML =
              'OptiFine устанавливается официальным установщиком в выбранную папку игры. Профиль также появится отдельно.';
          }
        };

        const normalizeBuilds = (items) => {
          if (currentLoader === 'fabric') {
            return items.map((loader) => ({
              value: loader.version,
              label: loader.version,
              note: loader.stable ? 'стабильная' : '',
              best: loader.stable,
            }));
          }
          if (currentLoader === 'forge' || currentLoader === 'neoforge') {
            return items.map((build) => ({
              value: build.version,
              label: build.version,
              note: build.recommended
                ? 'рекомендуемая'
                : build.latest
                  ? 'последняя'
                  : build.beta
                    ? 'beta'
                    : '',
              best: build.recommended || build.latest || build.stable,
            }));
          }
          return items.map((build) => ({
            value: build.fileName,
            label: build.label || build.fileName,
            note: [build.preview ? 'preview' : build.old ? 'старая' : '', build.forge !== 'Forge N/A' ? build.forge : '']
              .filter(Boolean)
              .join(' · '),
            best: build.main,
            date: build.date,
          }));
        };

        const loadBuilds = async () => {
          const gameVersion = gameSelect.value;
          const token = ++requestToken;
          buildSelect.innerHTML = '<option>Загрузка…</option>';
          buildSelect.disabled = true;
          installBtn.disabled = true;
          info.innerHTML = '';
          errorEl.textContent = '';
          buildLabel.textContent = `Версия ${loaderName()}`;
          setNote();
          try {
            const builds = normalizeBuilds(await api.loaderBuilds(currentLoader, gameVersion));
            if (token !== requestToken) return;
            if (!builds.length) {
              buildSelect.innerHTML = '<option>Нет доступных сборок</option>';
              errorEl.textContent = `${loaderName()} пока не поддерживает Minecraft ${gameVersion}.`;
              info.innerHTML = `<span class="tag ${loaderTag(currentLoader)}">${loaderName()}</span> <span>Нет сборок для ${escapeHtml(
                gameVersion,
              )}</span>`;
              return;
            }
            buildSelect.innerHTML = builds
              .slice(0, 120)
              .map(
                (build) =>
                  `<option value="${escapeHtml(build.value)}">${escapeHtml(build.label)}${
                    build.note ? ` · ${escapeHtml(build.note)}` : ''
                  }</option>`,
              )
              .join('');
            buildSelect.disabled = false;
            installBtn.disabled = false;
            const best = builds.find((build) => build.best) || builds[0];
            buildSelect.value = best.value;
            setInfo(builds.length, best.label);
          } catch (err) {
            if (token !== requestToken) return;
            buildSelect.innerHTML = '<option>Ошибка загрузки</option>';
            errorEl.textContent = err.message;
          }
        };

        tabs.forEach((button) => {
          button.classList.toggle('active', button.dataset.loaderKind === currentLoader);
          button.addEventListener('click', () => {
            if (currentLoader === button.dataset.loaderKind) return;
            currentLoader = button.dataset.loaderKind;
            tabs.forEach((tab) => tab.classList.toggle('active', tab === button));
            loadBuilds();
          });
        });

        gameSelect.addEventListener('change', loadBuilds);
        loadBuilds();

        $('#loader-cancel', root).addEventListener('click', closeModal);
        installBtn.addEventListener('click', () => {
          const gameVersion = gameSelect.value;
          const loaderVersion = buildSelect.value;
          if (!gameVersion || !loaderVersion) return;
          closeModal();
          startInstall(gameVersion, currentLoader, loaderVersion);
        });
      },
    },
  );
  return overlay;
}

async function handleAction(action, element) {
  const versionId = element.dataset.version;
  switch (action) {
    case 'play':
      onPlay();
      break;
    case 'stop':
      await api.stopGame();
      break;
    case 'play-version':
      if (versionId) {
        selectVersion(versionId);
        await onPlay();
      }
      break;
    case 'install-version':
      if (versionId) startInstall(versionId);
      break;
    case 'delete-version':
      if (versionId) confirmDelete(versionId);
      break;
    case 'open-version-folder':
      if (versionId) await api.openFolder({ kind: 'version', versionId });
      break;
    case 'open-mods':
      await api.openFolder({ kind: 'mods' });
      break;
    case 'open-mods-page':
      navigate('mods');
      break;
    case 'open-instances':
      navigate('instances');
      break;
    case 'instance-play': {
      const id = element.dataset.instance;
      const instance = getInstance(id);
      if (instance) {
        const ok = await selectInstance(id, { silent: true });
        if (ok) {
          if (instance.versionId) state.selectedVersionId = instance.versionId;
          navigate('home');
          await onPlay();
        }
      }
      break;
    }
    case 'instance-select':
      await selectInstance(element.dataset.instance);
      break;
    case 'instance-edit':
      openInstanceModal(getInstance(element.dataset.instance));
      break;
    case 'instance-duplicate': {
      const button = element;
      const original = button.innerHTML;
      button.disabled = true;
      button.textContent = 'Копируем…';
      try {
        const result = await api.instancesDuplicate({ id: element.dataset.instance });
        if (result.config) state.config = result.config;
        const created = result.instance;
        if (created?.versionId) state.selectedVersionId = created.versionId;
        await loadVersions(false, true);
        await loadInstalledMods();
        renderAll();
        loadInstanceDetails();
        toast('Профиль дублирован', created?.name || '');
      } catch (error) {
        toast('Не удалось дублировать профиль', error.message, 'error');
      } finally {
        button.disabled = false;
        button.innerHTML = original;
      }
      break;
    }
    case 'instance-delete':
      confirmDeleteInstance(element.dataset.instance);
      break;
    case 'instance-folder':
      await api.openFolder({ kind: 'instance', instanceId: element.dataset.instance });
      break;
    case 'open-mods-menu':
      openModsModal();
      break;
    case 'open-game':
      await api.openFolder({ kind: 'game' });
      break;
    case 'open-saves':
      await api.openFolder({ kind: 'saves' });
      break;
    case 'open-logs':
      await api.openFolder({ kind: 'logs' });
      break;
    case 'open-fabric':
    case 'open-loader':
      openLoaderModal('fabric');
      break;
    case 'open-site':
      await api.openExternal('https://www.minecraft.net/');
      break;
    case 'open-eula':
      await api.openExternal('https://www.minecraft.net/en-us/eula');
      break;
    case 'open-data':
      if (state.info?.userData) await api.openPath(state.info.userData);
      break;
    case 'cancel-install':
      if (state.install?.jobId) {
        await api.cancelInstall(state.install.jobId);
        toast('Установка отменяется', 'Завершаем текущий файл…', 'info', 3000);
      }
      break;
    case 'build-install':
      installBuild(element.dataset.buildId);
      break;
    case 'build-edit':
      openBuildModal(state.builds.find((b) => b.id === element.dataset.buildId));
      break;
    case 'build-export-mrpack':
      exportBuild(element.dataset.buildId, 'mrpack');
      break;
    case 'build-export-zip':
      exportBuild(element.dataset.buildId, 'zip');
      break;
    case 'build-delete':
      confirmDeleteBuild(element.dataset.buildId);
      break;
    case 'build-duplicate':
      duplicateBuild(element.dataset.buildId);
      break;
    default:
      break;
  }
}

function navigate(page) {
  if (isPageHidden(page)) {
    if (page !== 'home') navigate('home');
    return;
  }
  if (state.page === page) return;
  state.page = page;
  $$('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.page === page));
  $$('.page').forEach((section) => section.classList.toggle('active', section.dataset.page === page));
  $('#content').scrollTop = 0;
  if (page === 'versions') {
    loadVersions(false, true).catch(() => {});
  }
  if (page === 'instances') {
    renderInstances();
    loadInstanceDetails();
  }
  if (page === 'bedrock') {
    loadBedrock();
  }
  if (page === 'mods') {
    initModsPage();
  }
  if (page === 'skins') {
    loadSkinLibrary().catch(() => {});
  }
  if (page === 'builds') {
    loadBuilds();
  }
}

/* ------------------------------------------------------------------ events */
function bindEvents() {
  // window
  $('#win-minimize').addEventListener('click', () => api.window.minimize());
  $('#win-maximize').addEventListener('click', () => api.window.maximize());
  $('#win-close').addEventListener('click', () => api.window.close());
  api.window.onMaximized((maximized) => {
    const btn = $('#win-maximize');
    if (btn) btn.title = maximized ? 'Восстановить' : 'Развернуть';
  });

  // navigation
  $$('.nav-item').forEach((item) => item.addEventListener('click', () => navigate(item.dataset.page)));

  // console
  $('#console-toggle').addEventListener('click', toggleConsole);
  $('#sidebar-console').addEventListener('click', toggleConsole);
  $('#console-close').addEventListener('click', closeConsole);
  $('#console-clear').addEventListener('click', async () => {
    await api.clearLogs();
    state.logs = [];
    renderConsole();
    toast('Консоль очищена', '', 'info', 2000);
  });
  $('#console-copy').addEventListener('click', async () => {
    const text = state.logs.map((entry) => `${logTimestamp(entry.at)} ${entry.line}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Логи скопированы', `${state.logs.length} строк`, 'info', 2500);
    } catch {
      toast('Не удалось скопировать', 'Буфер обмена недоступен.', 'error');
    }
  });

  // account
  $('#account-card').addEventListener('click', () => openAccountModal());
  $('#settings-account-btn').addEventListener('click', () => openAccountModal());

  // instances
  $('#instance-create-btn')?.addEventListener('click', () => openInstanceModal(null));
  $('#chip-instance-btn')?.addEventListener('click', () => navigate('instances'));

  // builds
  $('#build-create-btn')?.addEventListener('click', () => openBuildModal(null));

  // bedrock
  $('#bedrock-refresh')?.addEventListener('click', () => loadBedrock());
  $('#bedrock-download')?.addEventListener('click', () => downloadBedrockInstaller());
  $('#bedrock-install')?.addEventListener('click', () => installBedrock());
  $('#bedrock-launch')?.addEventListener('click', () => launchBedrock());
  $('#bedrock-store')?.addEventListener('click', async () => {
    const result = await api.bedrockStore().catch(() => null);
    if (result && !result.ok) toast('Не удалось открыть Store', result.error, 'error');
  });
  $('#bedrock-worlds')?.addEventListener('click', async () => {
    const result = await api.bedrockWorlds().catch(() => null);
    if (result && !result.ok) toast('Не удалось открыть папку', result.error, 'error');
  });

  // updates
  $('#update-check-btn')?.addEventListener('click', () => checkUpdates(true));
  $('#update-auto-toggle')?.addEventListener('change', (event) =>
    persistSettings({ autoCheckUpdates: event.target.checked }),
  );
  const downloadUpdate = async () => {
    try {
      const result = await api.updatesDownload();
      state.updateStatus = result;
      renderUpdateUI();
    } catch (error) {
      toast('Не удалось скачать обновление', error.message, 'error');
    }
  };
  const installUpdate = async () => {
    if (state.running) {
      toast('Игра запущена', 'Остановите игру перед установкой обновления.', 'error');
      return;
    }
    openConfirm({
      title: 'Установить обновление?',
      text: 'Лаунчер перезапустится, и обновление применится. Текущая сессия игры не должна быть запущена.',
      confirmLabel: 'Перезапустить и установить',
      danger: false,
      onConfirm: async () => {
        await api.updatesInstall();
      },
    });
  };
  $('#update-download-btn')?.addEventListener('click', downloadUpdate);
  $('#update-install-btn')?.addEventListener('click', installUpdate);
  $('#update-banner-download')?.addEventListener('click', downloadUpdate);
  $('#update-banner-install')?.addEventListener('click', installUpdate);
  $('#update-banner-later')?.addEventListener('click', () => {
    state.updateBannerDismissed = true;
    renderUpdateUI();
  });

  // play / stop
  $('#play-btn').addEventListener('click', onPlay);
  $('#stop-btn').addEventListener('click', async () => {
    await api.stopGame();
    toast('Останавливаем игру', 'Процесс завершается…', 'info', 3000);
  });

  // picker
  $('#picker-btn').addEventListener('click', (event) => {
    event.stopPropagation();
    togglePicker();
  });
  $('#picker-search').addEventListener('input', (event) => {
    state.pickerQuery = event.target.value;
    renderPicker();
  });
  $('#picker-all').addEventListener('click', () => {
    closePicker();
    navigate('versions');
  });
  $('#content').addEventListener(
    'scroll',
    () => {
      if (state.pickerOpen) closePicker();
    },
    { passive: true },
  );
  window.addEventListener('resize', () => {
    if (state.pickerOpen) closePicker();
  });
  document.fonts?.ready.then(() => {
    if (state.pickerOpen) placePicker();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('#version-picker')) closePicker();
    if (!event.target.closest('#play-btn') && !event.target.closest('#stop-btn')) {
      /* noop */
    }
  });

  // refresh
  $('#refresh-all').addEventListener('click', async () => {
    await Promise.all([loadVersions(true), loadNews(true), detectJava({ silent: true })]);
    toast('Данные обновлены', '', 'info', 2000);
  });
  $('#news-refresh').addEventListener('click', () => loadNews(true));
  $('#versions-refresh').addEventListener('click', () => loadVersions(true));
  $('#open-fabric').addEventListener('click', () => openLoaderModal('fabric'));
  $('#open-mods-page')?.addEventListener('click', () => navigate('mods'));

  // skins library
  $$('#skin-lib-tabs button').forEach((button) =>
    button.addEventListener('click', () => {
      state.skinTab = button.dataset.skinTab === 'library' ? 'library' : 'favorites';
      renderSkinLibrary();
    }),
  );
  const skinInput = $('#skin-lib-file');
  $('#skin-lib-grid')?.addEventListener('click', (event) => {
    if (event.target.closest('[data-skin-add]')) {
      skinInput?.click();
      return;
    }
    const card = event.target.closest('[data-skin-id]');
    if (!card) return;
    const id = card.dataset.skinId;
    const action = event.target.closest('[data-skin-action]')?.dataset.skinAction;
    if (action === 'wear') {
      state.skinSelectedId = id;
      renderSkinLibrary();
      wearSelectedSkin();
      return;
    }
    if (action === 'favorite') {
      toggleSkinFavorite(id);
      return;
    }
    if (action === 'rename') {
      renameSkin(id);
      return;
    }
    if (action === 'delete') {
      removeSkin(id);
      return;
    }
    state.skinSelectedId = id;
    renderSkinLibrary();
  });
  skinInput?.addEventListener('change', (event) => {
    addSkinFiles(event.target.files);
    event.target.value = '';
  });
  const skinGrid = $('#skin-lib-grid');
  if (skinGrid) {
    skinGrid.addEventListener('dragover', (event) => {
      event.preventDefault();
      skinGrid.classList.add('drag-over');
    });
    skinGrid.addEventListener('dragleave', () => skinGrid.classList.remove('drag-over'));
    skinGrid.addEventListener('drop', (event) => {
      event.preventDefault();
      skinGrid.classList.remove('drag-over');
      addSkinFiles(event.dataTransfer?.files);
    });
  }
  $('#skin-lib-wear')?.addEventListener('click', () => wearSelectedSkin());
  $('#skin-lib-reload')?.addEventListener('click', async () => {
    await loadSkinLibrary({ reloadCurrent: true });
    toast('Скин аккаунта обновлён', '', 'info', 2500);
  });
  $('#skin-lib-rename')?.addEventListener('click', () => {
    const skin = getSelectedSkin();
    if (skin) renameSkin(skin.id);
    else toast('Выберите скин', 'Кликните по карточке скина.', 'info');
  });
  // mods page
  $$('#mods-kind button').forEach((button) =>
    button.addEventListener('click', () => setModsKind(button.dataset.modsKind)),
  );
  $$('.mods-source').forEach((button) => {
    button.addEventListener('click', () => {
      setModsSource(button.dataset.modsSource);
      updateModsKeyBanner();
    });
  });
  $('#mods-search-btn')?.addEventListener('click', () => searchModsPage(true));
  $('#mods-query')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') searchModsPage(true);
  });
  $('#mods-version')?.addEventListener('change', (event) => {
    state.modsVersion = event.target.value;
    updateModsTarget();
  });
  $('#mods-loader')?.addEventListener('change', (event) => {
    state.modsLoader = event.target.value;
    updateModsTarget();
  });
  $('#mods-sort')?.addEventListener('change', (event) => {
    state.modsSort = event.target.value;
  });
  $('#mods-more')?.addEventListener('click', () => searchModsPage(false));
  $('#mods-open-folder')?.addEventListener('click', () => handleAction('open-mods', $('#mods-open-folder')));
  $('#mods-pack-file')?.addEventListener('click', () => installModpackFromFile());
  $('#mods-refresh')?.addEventListener('click', async () => {
    await Promise.all([loadModsStatus(), loadInstalledMods()]);
    toast('Список модов обновлён', '', 'info', 2000);
  });
  $('#mods-installed-refresh')?.addEventListener('click', () => loadInstalledMods());
  $('#mods-key-save')?.addEventListener('click', async () => {
    const input = $('#mods-key-input');
    const key = String(input?.value || '').trim();
    if (!key) {
      toast('Введите API-ключ', '', 'error');
      return;
    }
    try {
      await api.modsSetCurseForgeKey(key);
      state.curseforgeKeySet = true;
      state.modsKeyEditing = false;
      if (input) input.value = '';
      updateModsKeyBanner();
      updateModsSourceStates();
      toast('Ключ сохранён', 'CurseForge готов к поиску');
    } catch (error) {
      toast('Не удалось сохранить ключ', error?.message || 'Ошибка', 'error');
    }
  });
  $('#mods-key-input')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('#mods-key-save')?.click();
  });
  $('#mods-key-change')?.addEventListener('click', () => {
    state.modsKeyEditing = true;
    updateModsKeyBanner();
    setTimeout(() => $('#mods-key-input')?.focus(), 30);
  });
  $('#mods-key-clear')?.addEventListener('click', async () => {
    try {
      await api.modsSetCurseForgeKey('');
      state.curseforgeKeySet = false;
      state.modsKeyEditing = false;
      updateModsKeyBanner();
      updateModsSourceStates();
      toast('Ключ удалён', 'Введите новый ключ в баннере выше', 'info', 3500);
    } catch (error) {
      toast('Не удалось удалить ключ', error?.message || 'Ошибка', 'error');
    }
  });
  $('#mods-key-open')?.addEventListener('click', () =>
    api.openExternal('https://console.curseforge.com/'),
  );

  document.addEventListener('click', async (event) => {
    const openLink = event.target.closest('[data-mod-open]');
    if (openLink) {
      event.preventDefault();
      api.openExternal(openLink.dataset.modOpen);
      return;
    }
    const installButton = event.target.closest('[data-mod-install]');
    if (installButton) {
      event.preventDefault();
      await installModFromCatalog(installButton.dataset.modProject);
      return;
    }
    const packButton = event.target.closest('[data-pack-install]');
    if (packButton) {
      event.preventDefault();
      await installModpackFromCatalog(packButton.dataset.packProject, packButton.dataset.packTitle || '');
      return;
    }
    const toggleButton = event.target.closest('[data-mod-toggle]');
    if (toggleButton) {
      event.preventDefault();
      const fileName = toggleButton.dataset.modToggle;
      const enabled = toggleButton.dataset.enabled === '1';
      await (async () => {
        try {
          const result = await api.modsToggle(fileName, enabled);
          if (!result?.ok) throw new Error(result?.error || 'Не удалось переключить мод');
          state.installedMods = result.mods || state.installedMods;
          renderInstalledMods();
        } catch (error) {
          toast('Не удалось переключить мод', error?.message || 'Ошибка', 'error');
        }
      })();
      return;
    }
    const deleteButton = event.target.closest('[data-mod-delete]');
    if (deleteButton) {
      event.preventDefault();
      const fileName = deleteButton.dataset.modDelete;
      openConfirm({
        title: 'Удалить мод?',
        text: `Файл <strong>${escapeHtml(fileName)}</strong> будет удалён из папки mods.`,
        confirmLabel: 'Удалить',
        onConfirm: async () => {
          try {
            const result = await api.modsDelete(fileName);
            if (!result?.ok) throw new Error(result?.error || 'Не удалось удалить мод');
            state.installedMods = result.mods || state.installedMods;
            renderInstalledMods();
            toast('Мод удалён', fileName);
          } catch (error) {
            toast('Не удалось удалить мод', error?.message || 'Ошибка', 'error');
          }
        },
      });
    }
  });

  // settings - memory
  $('#mem-range').addEventListener('input', () => {
    updateMemRange();
    persistSettingsDebounced({ memoryMax: Number($('#mem-range').value) }, 250);
    renderHome();
  });

  // settings - resolution
  $('#width-input').addEventListener('change', (event) => {
    persistSettings({ width: Number(event.target.value) || 1280 });
  });
  $('#height-input').addEventListener('change', (event) => {
    persistSettings({ height: Number(event.target.value) || 720 });
  });
  $$('#resolution-presets button').forEach((button) =>
    button.addEventListener('click', () => {
      const [width, height] = button.dataset.res.split('x').map(Number);
      $('#width-input').value = width;
      $('#height-input').value = height;
      persistSettings({ width, height });
      toast('Разрешение сохранено', `${width}×${height}`, 'info', 2200);
    }),
  );

  // settings - toggles
  $('#fullscreen-toggle').addEventListener('change', (event) => persistSettings({ fullscreen: event.target.checked }));
  $('#close-launch-toggle').addEventListener('change', (event) => persistSettings({ closeOnLaunch: event.target.checked }));
  $('#console-setting-toggle').addEventListener('change', (event) => persistSettings({ showConsole: event.target.checked }));
  $('#bedrock-toggle')?.addEventListener('change', (event) => {
    persistSettings({ showBedrock: event.target.checked });
    renderBedrock();
    if (!event.target.checked && state.page === 'bedrock') navigate('home');
  });
  $('#cats-toggle')?.addEventListener('change', (event) => {
    persistSettings({ showCats: event.target.checked });
    renderCat();
    if (event.target.checked) petTheCat();
  });
  $$('.cat-peek').forEach((peek) =>
    peek.addEventListener('click', (event) => {
      event.stopPropagation();
      petTheCat(peek);
    }),
  );

  $('#jvm-args').addEventListener('input', (event) => persistSettingsDebounced({ jvmArgs: event.target.value }));

  // settings - folder
  $('#browse-game-dir').addEventListener('click', async () => {
    const folder = await api.pickFolder(getSettings().gameDir);
    if (!folder) return;
    persistSettings({ gameDir: folder });
    state.info = await api.info();
    renderSettings();
    loadVersions(true, true);
    toast('Папка игры изменена', folder, 'info');
  });

  // settings - java
  $('#java-detect').addEventListener('click', () => detectJava());
  $('#java-browse').addEventListener('click', async () => {
    const file = await api.pickJava(getSettings().javaPath || undefined);
    if (!file) return;
    persistSettings({ javaPath: file });
    await detectJava({ silent: true });
    renderSettings();
    toast('Java выбрана вручную', file, 'info');
  });
  $('#java-select').addEventListener('change', (event) => {
    persistSettings({ javaPath: event.target.value });
    renderHome();
    toast('Настройка Java сохранена', event.target.value || 'Автоматический выбор', 'info', 2200);
  });

  // dynamic actions
  document.addEventListener('click', async (event) => {
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      event.preventDefault();
      await handleAction(actionEl.dataset.action, actionEl).catch((error) =>
        toast('Ошибка', error.message, 'error'),
      );
      return;
    }
    const versionEl = event.target.closest('[data-select-version]');
    if (versionEl) {
      selectVersion(versionEl.dataset.selectVersion);
      return;
    }
    const newsEl = event.target.closest('[data-news-link]');
    if (newsEl) {
      api.openExternal(newsEl.dataset.newsLink);
    }
  });

  // keyboard
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePicker();
      closeModal();
    }
    if ((event.ctrlKey || event.metaKey) && event.key === '`') {
      event.preventDefault();
      toggleConsole();
    }
  });

  // backend events
  api.onInstallProgress((payload) => {
    const previousStage = state.install?.stage;
    state.install = {
      ...(state.install || {}),
      ...payload,
    };
    if (previousStage !== payload.stage) {
      addLogLine(`[Установка] ${payload.message}`, 'launcher');
    }
    if (payload.stage === 'done') {
      state.install = null;
    }
    updatePlayUI();
    updateProgressUI();
    updateConsoleStatus();
    if (state.page === 'versions') renderVersionsPage();
  });

  api.onInstallDone((payload) => {
    state.install = null;
    if (payload.config) state.config = payload.config;
    state.installed = payload.installed || state.installed;
    addLogLine(`[Установка] ${payload.record?.displayName || payload.versionId} установлена`, 'launcher');
    if (payload.record) {
      selectVersion(payload.record.id);
    }
    toast('Установка завершена', payload.record?.displayName || payload.versionId);
    updatePlayUI();
    updateProgressUI();
    renderHome();
    renderVersionsPage();
  });

  api.onInstallError((payload) => {
    state.install = null;
    updatePlayUI();
    updateProgressUI();
    if (payload.cancelled) {
      addLogLine('[Установка] Отменена пользователем', 'launcher');
      toast('Установка отменена', '', 'info', 3500);
    } else {
      addLogLine(`[Установка] Ошибка: ${payload.error}`, 'launcher');
      toast('Установка не удалась', payload.error, 'error', 7000);
      openConsole();
    }
    renderVersionsPage();
  });

  api.onBedrockProgress?.((payload) => {
    state.bedrock = {
      ...(state.bedrock || {}),
      downloading: true,
      progress: Number(payload?.percent) || 0,
      progressMessage: payload?.message || '',
    };
    renderBedrock();
    if (payload?.message) addLogLine(`[Bedrock] ${payload.message}`, 'launcher');
  });

  api.onModpackProgress?.((payload) => {
    const key = `${payload.stage}:${payload.percent}:${payload.message}`;
    if (state.__modpackLogKey !== key) {
      state.__modpackLogKey = key;
      addLogLine(`[Сборка] ${payload.message}`, 'launcher');
    }
  });

  api.onModpackError?.((payload) => {
    addLogLine(`[Сборка] Ошибка: ${payload.error}`, 'launcher');
  });

  api.onLaunchStatus((payload) => {
    state.launchStatus = payload;
    const key = `${payload.stage}:${payload.message}`;
    if (state.lastLaunchStage !== key && payload.stage !== 'launch') {
      state.lastLaunchStage = key;
      addLogLine(`[Запуск] ${payload.message}`, 'launcher');
    }
    updateProgressUI();
    updateConsoleStatus();
  });

  api.onGameStarted((payload) => {
    state.running = payload;
    state.launchBusy = false;
    state.install = null;
    state.launchStatus = null;
    state.lastLaunchStage = null;
    addLogLine(`[Launcher] Игра запущена · PID ${payload.pid}`, 'launcher');
    toast('Удачной игры!', `${payload.displayName || payload.versionId} · ${payload.account?.name || ''}`, 'success');
    updatePlayUI();
    updateProgressUI();
    updateConsoleStatus();
    if (state.page === 'home') renderHome();
  });

  api.onGameExit((payload) => {
    state.running = null;
    state.launchBusy = false;
    state.launchStatus = null;
    state.install = null;
    addLogLine(
      `[Launcher] Игра завершена · код ${payload.code} · ${formatPlaytime(payload.seconds)}`,
      'launcher',
    );
    if (payload.stopped) {
      toast('Игра остановлена', '', 'info', 3500);
    } else if (payload.hint) {
      toast('Игра завершилась с ошибкой', payload.hint, 'error', 9000);
      openConsole();
    } else if (payload.code !== 0) {
      toast('Игра закрылась', `Код выхода ${payload.code}. Подробности в консоли.`, 'error', 6000);
      openConsole();
    } else {
      toast('Игра закрыта', `В этот раз — ${formatPlaytime(payload.seconds)}`, 'info', 4000);
    }
    refreshConfig().then(() => {
      renderHome();
      renderSettings();
    });
    updatePlayUI();
    updateProgressUI();
    updateConsoleStatus();
  });

  api.onGameLog((payload) => {
    addLogLine(payload.line, payload.source || 'game');
  });

  api.onMicrosoftStatus((payload) => {
    if (state.microsoftFlow?.flowId !== payload.flowId) return;
    const status = $('#ms-status');
    const text = $('#ms-status-text');
    if (status) status.classList.remove('error');
    if (text && payload.message) text.textContent = payload.message;
  });

  api.onMicrosoftDone((payload) => {
    if (state.microsoftFlow?.flowId !== payload.flowId) return;
    state.microsoftFlow = null;
    if (payload.config) state.config = payload.config;
    closeModal();
    renderAccount();
    renderHome();
    renderSettings();
    toast('Microsoft подключён', payload.account?.name || 'Аккаунт готов к игре');
  });

  api.onMicrosoftError((payload) => {
    if (state.microsoftFlow?.flowId !== payload.flowId) return;
    state.microsoftFlow = null;
    if (payload.cancelled) {
      closeModal();
      return;
    }
    const status = $('#ms-status');
    const text = $('#ms-status-text');
    const error = $('#ms-error');
    const retry = $('#ms-retry');
    if (status) status.classList.add('error');
    if (text) text.textContent = 'Не удалось войти';
    if (error) error.textContent = payload.error || 'Неизвестная ошибка';
    if (retry) retry.hidden = false;
  });

  // backend update events
  api.onUpdateChecking?.((payload) => {
    state.updateStatus = payload;
    renderUpdateUI();
  });
  api.onUpdateAvailable?.((payload) => {
    state.updateStatus = payload;
    state.updateBannerDismissed = false;
    renderUpdateUI();
    toast('Доступно обновление', `v${payload.availableVersion || ''} — скачайте его в баннере сверху или в настройках.`, 'info', 8000);
  });
  api.onUpdateDownloaded?.((payload) => {
    state.updateStatus = payload;
    state.updateBannerDismissed = false;
    renderUpdateUI();
    toast('Обновление скачано', 'Перезапустите лаунчер, чтобы установить его.', 'success', 8000);
  });
  api.onUpdateProgress?.((payload) => {
    state.updateStatus = payload;
    renderUpdateUI();
  });
  api.onUpdateError?.((payload) => {
    state.updateStatus = payload;
    renderUpdateUI();
    if (state.updateManualCheck) {
      toast('Не удалось проверить обновления', payload.error || 'Проверьте интернет.', 'error', 6000);
    }
    state.updateManualCheck = false;
  });
  api.onUpdateNotAvailable?.((payload) => {
    state.updateStatus = payload;
    renderUpdateUI();
    if (state.updateManualCheck) {
      toast('У вас последняя версия', '', 'info', 3000);
    }
    state.updateManualCheck = false;
  });
}

/* ------------------------------------------------------------------ boot */
async function boot() {
  if (!api) {
    showFatal(new Error('Мост Electron не инициализирован. Запустите приложение через npm start.'));
    return;
  }
  bindEvents();

  try {
    const [info, config, runningResult, logs] = await Promise.all([
      api.info(),
      api.getConfig(),
      api.running().catch(() => ({ running: null })),
      api.getLogs().catch(() => []),
    ]);
    state.info = info;
    state.config = config;
    document.documentElement.classList.toggle('lite', isLite());
    if (info.platform === 'win32' && !isLite()) {
      loadBedrock().catch(() => {});
    }
    const bootInstance = (config.instances || []).find(
      (item) => item.id === config.selectedInstanceId,
    );
    state.selectedVersionId =
      bootInstance?.versionId || config.settings.selectedVersion || 'latest-release';
    state.running = runningResult?.running || null;
    state.javaList = info.java || [];
    state.logs = Array.isArray(logs) ? logs : [];

    $('#sys-ram').textContent = `${Math.round((info.totalMemMb || 0) / 1024)} ГБ ОЗУ`;
    $('#sys-java').textContent = state.javaList[0] ? `Java ${state.javaList[0].major}` : 'поиск…';
    renderAll();
    renderConsole();
    renderNews();

    if (!config.accounts.length) {
      setTimeout(() => openAccountModal({ welcome: true }), 350);
    }

    loadVersions();
    loadNews();
    detectJava({ silent: true });
    loadInstalledMods();
    loadModsStatus();
    loadInstanceDetails();
    if (!isLite()) loadSkinLibrary().catch(() => {});
    api
      .updatesStatus()
      .then((status) => {
        state.updateStatus = status;
        renderUpdateUI();
      })
      .catch(() => {});
  } catch (error) {
    showFatal(error);
  }
}

boot();
})();
