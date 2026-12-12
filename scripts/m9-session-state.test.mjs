import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountMenuReady, anonymousHeaderReady } from './m9-session-state.mjs';

const origin = 'http://localhost:13001';
const summary = '.pm-account-menu summary';
const logout = '.pm-account-menu [data-account-action=logout]';
const login = '.pm-header__login';
const menu = '.pm-account-menu';

// Execute the exact browser predicate with a minimal DOM fixture.
function check(predicate, elements, currentOrigin = origin) {
  return Boolean(new Function('location', 'document', 'return (' + predicate + ');')(
    { origin: currentOrigin }, { querySelector: selector => elements[selector] ?? null },
  ));
}

test('logout must wait for the real authenticated menu after public navigation', () => {
  const predicate = accountMenuReady(origin);
  assert.equal(check(predicate, {}), false);
  assert.equal(check(predicate, { [summary]: {} }), false);
  assert.equal(check(predicate, { [logout]: {} }), false);
  assert.equal(check(predicate, { [summary]: {}, [logout]: {} }), true);
  assert.equal(check(predicate, { [summary]: {}, [logout]: {} }, 'http://localhost:18081'), false);
});

test('return from logout requires ready anonymous state, not just missing menu', () => {
  const predicate = anonymousHeaderReady(origin);
  const ready = { textContent: ' Se connecter ', disabled: false };
  assert.equal(check(predicate, {}), false);
  assert.equal(check(predicate, { [login]: { textContent: 'Connexion…', disabled: true } }), false);
  assert.equal(check(predicate, { [login]: { ...ready, disabled: true } }), false);
  assert.equal(check(predicate, { [login]: ready, [menu]: {} }), false);
  assert.equal(check(predicate, { [login]: ready }, 'http://localhost:18081'), false);
  assert.equal(check(predicate, { [login]: ready }), true);
});
