// The local server without APP_TOKEN: web pages only from this computer, the phone app always.

import { originAllowed } from '../server/localAccess';

test('without a token, web pages only from this computer; the phone app sends no Origin', () => {
  expect(originAllowed(undefined, undefined)).toBe(true);
  expect(originAllowed('http://localhost:8081', undefined)).toBe(true);
  expect(originAllowed('http://127.0.0.1:8081', undefined)).toBe(true);
  expect(originAllowed('http://[::1]:8081', undefined)).toBe(true);
  expect(originAllowed('https://some-site.example', undefined)).toBe(false);
  expect(originAllowed('http://localhost.some-site.example', undefined)).toBe(false);
  expect(originAllowed('http://192.168.1.20:8081', undefined)).toBe(false);
  expect(originAllowed('null', undefined)).toBe(false);
});

test('with a token, the token decides', () => {
  expect(originAllowed('https://some-site.example', 'secret')).toBe(true);
});
