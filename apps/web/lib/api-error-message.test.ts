import { describe, expect, it } from 'vitest';
import { ApiError, userRequestError } from './api';

describe('userRequestError', () => {
  const fallback = 'Vérifiez votre connexion, puis réessayez.';

  it.each([
    new TypeError('Failed to fetch'),
    new TypeError('NetworkError when attempting to fetch resource.'),
    new Error('Load failed'),
    undefined,
    'unexpected transport error',
  ])('uses the localized fallback for untyped errors: %s', (reason) => {
    expect(userRequestError(reason, fallback)).toBe(fallback);
  });

  it('preserves explicit business and HTTP errors', () => {
    const reason = new ApiError(429, 'Trop de demandes envoyées. Réessayez plus tard.');
    expect(userRequestError(reason, fallback)).toBe(reason.message);
  });
});
