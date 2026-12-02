/*
 *   Copyright OpenSearch Contributors
 *
 *   Licensed under the Apache License, Version 2.0 (the "License").
 *   You may not use this file except in compliance with the License.
 *   A copy of the License is located at
 *
 *       http://www.apache.org/licenses/LICENSE-2.0
 *
 *   or in the "license" file accompanying this file. This file is distributed
 *   on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either
 *   express or implied. See the License for the specific language governing
 *   permissions and limitations under the License.
 */

// Wazuh: covers the derived Secure flag added for
// https://github.com/wazuh/wazuh-dashboard/issues/1520

import {
  isCookieSecure,
  setDerivedCookieSecure,
  clearOldVersionCookieValue,
  getSecurityCookieOptions,
} from './security_cookie';
import { SecurityPluginConfigType } from '..';

// A narrow literal, cast once. `as unknown as T` is avoided on purpose: the two
// Prettier versions used by the pipeline format that construct differently.
const configWith = (secure?: boolean) => ({ cookie: { secure } } as SecurityPluginConfigType);

describe('isCookieSecure', () => {
  beforeEach(() => {
    setDerivedCookieSecure(false);
  });

  it('derives true from a TLS listener when the setting is unset', () => {
    setDerivedCookieSecure(true);
    expect(isCookieSecure(configWith(undefined))).toBe(true);
  });

  it('derives false from a plain HTTP listener when the setting is unset', () => {
    expect(isCookieSecure(configWith(undefined))).toBe(false);
  });

  it('honours an explicit true on a plain HTTP listener (TLS-terminating proxy)', () => {
    expect(isCookieSecure(configWith(true))).toBe(true);
  });

  it('honours an explicit false on a TLS listener', () => {
    setDerivedCookieSecure(true);
    expect(isCookieSecure(configWith(false))).toBe(false);
  });
});

describe('clearOldVersionCookieValue', () => {
  beforeEach(() => {
    setDerivedCookieSecure(false);
  });

  it('adds Secure when the listener uses TLS', () => {
    setDerivedCookieSecure(true);
    expect(clearOldVersionCookieValue(configWith(undefined))).toContain('Secure');
  });

  it('omits Secure when the listener is plain HTTP', () => {
    expect(clearOldVersionCookieValue(configWith(undefined))).not.toContain('Secure');
  });
});

describe('session expiry record', () => {
  const logger = { info: jest.fn() };
  const validate = getSecurityCookieOptions(
    { cookie: { name: 'security_authentication', password: 'x'.repeat(32) } } as any,
    logger as any
  ).validate;

  beforeEach(() => jest.clearAllMocks());

  it('records an expired session once with the user name and the expiry time', () => {
    const expiryTime = Date.UTC(2026, 11, 2, 19, 0, 0);
    const session = {
      username: 'admin',
      credentials: { authHeaderValue: 'Basic YWRtaW46YWRtaW4=' },
      expiryTime,
    };

    expect(validate(session)).toEqual({ isValid: false, path: '/' });
    expect(validate({ ...session })).toEqual({ isValid: false, path: '/' });

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      'Session expired by inactivity at 2026-12-02T19:00:00.000Z for user [admin]',
      {
        event: { action: 'session-expired', outcome: 'success', end: '2026-12-02T19:00:00.000Z' },
        user: { name: 'admin' },
      }
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('YWRtaW46YWRtaW4=');
  });

  it.each([
    ['a valid session', { username: 'admin', expiryTime: Date.now() + 60000 }, true],
    ['a session without expiry', { username: 'admin' }, false],
    ['an expired session without user', { expiryTime: 1 }, false],
    [
      'an expired anonymous session',
      { username: 'opendistro_security_anonymous', isAnonymousAuth: true, expiryTime: 1 },
      false,
    ],
  ])('writes no record for %s', (_, session, isValid) => {
    expect(validate(session)).toEqual({ isValid, path: '/' });
    expect(logger.info).not.toHaveBeenCalled();
  });
});
