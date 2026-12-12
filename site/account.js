/* ============================================================
   YLaYncher Accounts — общая логика сайта.
   Серверная авторизация: браузер использует httpOnly-cookie,
   лаунчер использует тот же API с Bearer-токеном из safeStorage.
   ============================================================ */

(function () {
  'use strict';

  const cfg = window.YL_CONFIG || {};
  const apiBase = String(cfg.apiBase || window.YL_API_BASE || '').replace(/\/+$/, '');
  const page = String(document.body.dataset.accountPage || '');
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const allowedNext = ['profile.html', 'index.html'];

  function safeNext() {
    const value = new URLSearchParams(window.location.search).get('next');
    return allowedNext.includes(value) ? value : 'profile.html';
  }

  function setMessage(text, type) {
    const box = $('#account-message');
    if (!box) return;
    box.hidden = !text;
    box.textContent = text || '';
    if (type) box.dataset.type = type;
  }

  function errorText(error) {
    if (error && error.code === 'NETWORK') {
      return 'Сервер авторизации недоступен. Укажите YL_API_URL в site/config.js или переменной Actions.';
    }
    return (error && error.message) || 'Не удалось выполнить запрос';
  }

  async function request(path, options = {}) {
    const { method = 'GET', body } = options;
    let response;
    try {
      response = await fetch(`${apiBase}${path}`, {
        method,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-YL-Client': 'web',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error('network'), { code: 'NETWORK' });
    }
    let data = {};
    try { data = await response.json(); } catch { data = {}; }
    if (!response.ok || data.ok === false) {
      throw Object.assign(new Error(data.error || `HTTP ${response.status}`), {
        code: data.code || 'ERROR',
        status: response.status,
      });
    }
    return data;
  }

  function setBusy(form, state) {
    const button = $('[type="submit"]', form);
    if (!button) return;
    if (!button.dataset.label) button.dataset.label = button.textContent.trim();
    button.disabled = state;
    button.textContent = state ? 'Подождите…' : button.dataset.label;
  }

  function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function bindResend() {
    const form = $('#resend-form');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage('');
      setBusy(form, true);
      try {
        const data = await request('/api/auth/resend-verification', {
          method: 'POST',
          body: { email: String(formValues(form).email || '').trim() },
        });
        setMessage(data.message, 'success');
      } catch (error) {
        setMessage(errorText(error), 'error');
      } finally {
        setBusy(form, false);
      }
    });
  }

  async function syncHeader() {
    const links = $$('[data-account-link]');
    if (!links.length) return;
    try {
      const data = await request('/api/auth/me');
      links.forEach((link) => {
        link.textContent = data.user.nickname;
        link.href = 'profile.html';
        link.classList.add('is-signed-in');
      });
    } catch {
      links.forEach((link) => {
        link.textContent = 'Войти';
        link.href = 'login.html';
        link.classList.remove('is-signed-in');
      });
    }
  }

  function initLogin() {
    const form = $('#login-form');
    if (!form) return;
    bindResend();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage('');
      const values = formValues(form);
      setBusy(form, true);
      try {
        await request('/api/auth/login', {
          method: 'POST',
          body: { email: String(values.email || '').trim(), password: values.password },
        });
        window.location.assign(safeNext());
      } catch (error) {
        if (error.code === 'EMAIL_NOT_VERIFIED') {
          setMessage('Подтвердите почту по ссылке из письма. Можно запросить новую ссылку ниже.', 'error');
          const resend = $('#resend-form');
          if (resend) {
            resend.hidden = false;
            const input = $('[name="email"]', resend);
            if (input && !input.value) input.value = String(values.email || '').trim();
          }
        } else {
          setMessage(errorText(error), 'error');
        }
        setBusy(form, false);
      }
    });
  }

  function initRegister() {
    const form = $('#register-form');
    if (!form) return;
    bindResend();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage('');
      const values = formValues(form);
      if (values.password !== values.confirm) {
        setMessage('Пароли не совпадают', 'error');
        return;
      }
      setBusy(form, true);
      try {
        const data = await request('/api/auth/register', {
          method: 'POST',
          body: {
            email: String(values.email || '').trim(),
            password: values.password,
            nickname: String(values.nickname || '').trim(),
          },
        });
        form.hidden = true;
        setMessage('Аккаунт создан. Откройте письмо и подтвердите почту.', 'success');
        const resend = $('#resend-form');
        if (resend) {
          resend.hidden = false;
          const input = $('[name="email"]', resend);
          if (input) input.value = String(values.email || '').trim();
        }
      } catch (error) {
        setMessage(errorText(error), 'error');
      } finally {
        setBusy(form, false);
      }
    });
  }

  async function initVerify() {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setMessage('В ссылке нет токена подтверждения', 'error');
      return;
    }
    try {
      await request('/api/auth/verify', { method: 'POST', body: { token } });
      setMessage('Почта подтверждена. Вы вошли в аккаунт — откройте профиль.', 'success');
      const link = $('#profile-link');
      if (link) link.hidden = false;
    } catch (error) {
      setMessage(errorText(error), 'error');
    }
  }

  function initForgot() {
    const form = $('#forgot-form');
    if (!form) return;
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage('');
      setBusy(form, true);
      try {
        const data = await request('/api/auth/forgot', {
          method: 'POST',
          body: { email: String(formValues(form).email || '').trim() },
        });
        setMessage(data.message, 'success');
      } catch (error) {
        setMessage(errorText(error), 'error');
      } finally {
        setBusy(form, false);
      }
    });
  }

  function initReset() {
    const form = $('#reset-form');
    if (!form) return;
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      setMessage('В ссылке нет токена восстановления', 'error');
      form.hidden = true;
      return;
    }
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      setMessage('');
      const values = formValues(form);
      if (values.password !== values.confirm) {
        setMessage('Пароли не совпадают', 'error');
        return;
      }
      setBusy(form, true);
      try {
        const data = await request('/api/auth/reset', {
          method: 'POST',
          body: { token, password: values.password },
        });
        form.hidden = true;
        setMessage(data.message, 'success');
        const link = $('#login-link');
        if (link) link.hidden = false;
      } catch (error) {
        setMessage(errorText(error), 'error');
      } finally {
        setBusy(form, false);
      }
    });
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    try {
      return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    } catch {
      return date.toLocaleDateString('ru-RU');
    }
  }

  async function initProfile() {
    let user;
    try {
      user = (await request('/api/auth/me')).user;
    } catch {
      window.location.replace('login.html?next=profile.html');
      return;
    }

    const renderUser = () => {
      const avatar = $('#profile-avatar');
      if (avatar) {
        avatar.textContent = '';
        if (/^https:\/\//i.test(user.avatarUrl)) {
          const image = document.createElement('img');
          image.src = user.avatarUrl;
          image.alt = 'Аватар';
          avatar.appendChild(image);
        } else {
          avatar.textContent = (user.nickname || 'YL').slice(0, 2).toUpperCase();
        }
      }
      const values = {
        '#profile-nickname': user.nickname,
        '#profile-email': user.email,
        '#profile-nick-stat': user.nickname,
        '#profile-created': formatDate(user.createdAt),
      };
      Object.entries(values).forEach(([selector, value]) => {
        const element = $(selector);
        if (element) element.textContent = value;
      });
      const verified = $('#profile-verified');
      if (verified) {
        verified.textContent = user.emailVerified ? 'Подтверждена' : 'Ожидает подтверждения';
        verified.className = user.emailVerified ? 'verified' : 'pending';
      }
      const nicknameInput = $('[name="nickname"]', $('#profile-form') || document);
      if (nicknameInput && !nicknameInput.dataset.touched) nicknameInput.value = user.nickname;
      const avatarInput = $('[name="avatarUrl"]', $('#profile-form') || document);
      if (avatarInput && !avatarInput.dataset.touched) avatarInput.value = user.avatarUrl || '';
    };
    renderUser();

    const form = $('#profile-form');
    if (form) {
      $$('input', form).forEach((input) => {
        input.addEventListener('input', () => { input.dataset.touched = '1'; });
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        setMessage('');
        const values = formValues(form);
        setBusy(form, true);
        try {
          const data = await request('/api/me', {
            method: 'PATCH',
            body: {
              nickname: String(values.nickname || '').trim(),
              avatarUrl: String(values.avatarUrl || '').trim(),
            },
          });
          user = data.user;
          renderUser();
          setMessage('Профиль обновлён', 'success');
        } catch (error) {
          setMessage(errorText(error), 'error');
        } finally {
          setBusy(form, false);
        }
      });
    }

    const logout = $('#logout-button');
    if (logout) {
      logout.addEventListener('click', async () => {
        logout.disabled = true;
        try {
          await request('/api/auth/logout', { method: 'POST', body: {} });
        } catch {
          /* local state is cleared either way */
        }
        window.location.assign('index.html');
      });
    }
  }

  function init() {
    syncHeader();
    switch (page) {
      case 'login': initLogin(); break;
      case 'register': initRegister(); break;
      case 'verify': initVerify(); break;
      case 'forgot': initForgot(); break;
      case 'reset': initReset(); break;
      case 'profile': initProfile(); break;
      default: break;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
