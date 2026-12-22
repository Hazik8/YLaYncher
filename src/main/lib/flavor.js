'use strict';

const fs = require('fs');
const path = require('path');

/*
 * Флаг сборки: обычная (full) или Lite. Значение записывает
 * scripts/build-lite.mjs перед сборкой Lite-установщика и возвращает
 * обратно после сборки; в репозитории всегда лежит полная версия.
 */
function readLiteFlag() {
  try {
    const file = path.join(__dirname, '..', '..', 'flavor.json');
    return JSON.parse(fs.readFileSync(file, 'utf8')).lite === true;
  } catch {
    return false;
  }
}

module.exports = { isLite: readLiteFlag() };
