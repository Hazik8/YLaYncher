'use strict';

const config = require('./config');
const { createApp } = require('./app');

const app = createApp();

app.listen(config.port, () => {
  console.log(`[yl-accounts] server listening on http://localhost:${config.port}`);
  console.log(`[yl-accounts] public URL: ${config.publicUrl}`);
  console.log(`[yl-accounts] database: ${config.dbFile}`);
  if (!config.smtp.host) {
    console.warn('[yl-accounts] SMTP не настроен: ссылки подтверждения выводятся в консоль (dev-режим).');
  }
});
