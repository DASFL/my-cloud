import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registrationErrors, validateRegistration } from '../src/validation/registration.js';

const valid = { username: 'Alice7', full_name: 'Алиса Иванова', email: 'alice@example.com', password: 'Example7!' };

test('valid registration and username boundaries are accepted', () => {
  assert.deepEqual(validateRegistration(valid), {});
  for (const username of ['Ab12', `A${'1'.repeat(19)}`]) {
    assert.deepEqual(validateRegistration({ ...valid, username }), {});
  }
});

test('all registration fields are required', () => {
  const errors = validateRegistration({ username: '', full_name: '', email: '', password: '' });
  assert.deepEqual(Object.keys(errors).sort(), ['email', 'full_name', 'password', 'username']);
  assert.ok(Object.values(errors).every((message) => message.length > 0));
});

test('username length, alphabet, leading character and trailing newline are checked', () => {
  for (const username of ['Ab1', 'A'.repeat(21), '1Alice', 'Алиса7', 'Alice_7', 'Alice 7', 'Alice7\n']) {
    assert.ok(validateRegistration({ ...valid, username }).username, 'Invalid username must be rejected');
  }
});

test('full name cannot contain only whitespace', () => {
  assert.ok(validateRegistration({ ...valid, full_name: ' \t\n ' }).full_name);
});

test('email format is checked without rejecting Django localhost addresses', () => {
  for (const email of ['wrong', 'alice@', '@example.com', 'a@@example.com', 'a b@example.com', 'a@.com']) {
    assert.ok(validateRegistration({ ...valid, email }).email);
  }
  assert.deepEqual(validateRegistration({ ...valid, email: 'a@localhost' }), {});
});

test('each password requirement is independently checked', () => {
  const cases = [['Aa1!', 'Минимум'], ['example7!', 'заглавную'], ['Example!', 'цифру'], ['Example7', 'специальный'], ['Пример7!', 'заглавную'], ['Example7 ', 'специальный'], ['Example7\n', 'специальный']];
  for (const [password, message] of cases) {
    assert.ok(validateRegistration({ ...valid, password }).password.includes(message));
  }
  assert.ok(validateRegistration({ ...valid, password: 'A1!😀😀' }).password.includes('Минимум'));
  assert.deepEqual(validateRegistration({ ...valid, password: 'Abcd1_' }), {});
});

test('server field errors, including occupied username, are preserved', () => {
  assert.deepEqual(registrationErrors({ status: 400, data: { username: ['Этот логин уже занят.'], email: ['Неверный email.'], internal: ['hidden'] } }), {
    fields: { username: 'Этот логин уже занят.', email: 'Неверный email.' }, message: '',
  });
});

test('network, CSRF and server failures use safe Russian messages', () => {
  for (const status of [0, 403, 500, 503, 200]) {
    const result = registrationErrors({ status, data: '<html>private trace</html>', message: 'secret details' });
    assert.deepEqual(result.fields, {});
    assert.ok(result.message);
    assert.ok(!result.message.includes('secret details') && !result.message.includes('private trace'));
  }
});

test('Django default English messages become Russian field errors', () => {
  assert.deepEqual(registrationErrors({ status: 400, data: {
    username: ['user with this username already exists.'],
    email: ['Enter a valid email address.'],
    full_name: ['Ensure this field has no more than 150 characters.'],
  } }), { fields: { username: 'Этот логин уже занят.', email: 'Укажите корректный email.', full_name: 'Не более 150 символов.' }, message: '' });
});
