'use strict';

const nodemailer = require('nodemailer');

function createMailer(config, transportFactory) {
  const smtp = config.smtp || {};
  let transport = null;
  if (smtp.host) {
    transport = transportFactory
      ? transportFactory(smtp)
      : nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      });
  }

  return {
    async send(to, subject, text) {
      if (!transport) {
        // No SMTP configured: print the real one-time link for local development.
        // Accounts and tokens are still created on the server; only delivery is mocked.
        console.log(`[mail:dev] ${subject} → ${to}\n${text}`);
        return { delivered: false, dev: true };
      }
      await transport.sendMail({ from: smtp.from, to, subject, text });
      return { delivered: true, dev: false };
    },
  };
}

function verificationMessage(config, token) {
  const url = `${config.publicUrl}/verify.html?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Подтверждение почты — YLaYncher',
    text: [
      'Добро пожаловать в YLaYncher!',
      '',
      'Подтвердите электронную почту, перейдя по ссылке:',
      url,
      '',
      'Ссылка действительна 24 часа. Если это были не вы — просто проигнорируйте письмо.',
    ].join('\n'),
  };
}

function resetMessage(config, token) {
  const url = `${config.publicUrl}/reset.html?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Восстановление пароля — YLaYncher',
    text: [
      'Запрошено восстановление пароля YLaYncher.',
      '',
      'Перейдите по ссылке, чтобы задать новый пароль:',
      url,
      '',
      'Ссылка действительна 1 час. Если это были не вы — проигнорируйте письмо.',
    ].join('\n'),
  };
}

module.exports = { createMailer, verificationMessage, resetMessage };
