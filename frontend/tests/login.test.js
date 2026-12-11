import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginErrors, validateLogin } from '../src/validation/login.js';

test('login validates required fields without applying registration rules', () => {
  assert.deepEqual(validateLogin({ username: ' ', password: '' }), { username: 'Укажите логин.', password: 'Укажите пароль.' });
  assert.deepEqual(validateLogin({ username: 'Alice7', password: 'short' }), {});
});

test('wrong password and unknown username always use the same safe error', () => {
  for (const detail of ['Неверный логин или пароль.', 'Unknown user', 'Wrong password']) {
    assert.deepEqual(loginErrors({ status: 403, data: { detail } }), { fields: {}, message: 'Неверный логин или пароль.' });
  }
});

test('login maps field errors and hides server and network internals', () => {
  assert.deepEqual(loginErrors({ status: 400, data: { username: ['Required'] } }).fields, { username: 'Проверьте логин.' });
  for (const status of [0, 500, 503, 200]) {
    const result = loginErrors({ status, data: { detail: 'private details' } });
    assert.ok(result.message && !result.message.includes('private details'));
  }
  assert.ok(loginErrors({ status: 403, data: { detail: 'Проверка CSRF не пройдена.' } }).message.includes('защищённый'));
});
