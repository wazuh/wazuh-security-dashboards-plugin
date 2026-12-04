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
// https://github.com/wazuh/wazuh-dashboard/issues/1520 and the derived SameSite
// attribute.

import {
  getCookieSameSite,
  getSecurityCookieOptions,
  isCookieSecure,
  setDerivedCookieSecure,
  clearOldVersionCookieValue,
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

type SameSite = SecurityPluginConfigType['cookie']['isSameSite'];
type AuthTypeSetting = SecurityPluginConfigType['auth']['type'];

const sameSiteConfig = (isSameSite: SameSite, type: AuthTypeSetting = '') =>
  ({ cookie: { isSameSite }, auth: { type } } as SecurityPluginConfigType);

describe('getCookieSameSite', () => {
  it.each([
    ['empty (the default)', ''],
    ['basicauth', ['basicauth']],
    ['openid', ['basicauth', 'openid']],
    ['jwt', 'jwt'],
  ])('derives Lax when the setting is unset and auth.type is %s', (_, type) => {
    expect(getCookieSameSite(sameSiteConfig(undefined, type))).toBe('Lax');
  });

  it.each([
    ['a string', 'saml'],
    ['a list', ['basicauth', 'saml']],
    ['any case', ['basicauth', 'SAML']],
  ])('derives no attribute when auth.type includes saml as %s', (_, type) => {
    expect(getCookieSameSite(sameSiteConfig(undefined, type))).toBeUndefined();
  });

  it('honours an explicit false as no attribute', () => {
    expect(getCookieSameSite(sameSiteConfig(false, ['basicauth']))).toBeUndefined();
  });

  it.each(['Strict', 'Lax', 'None'] as const)('honours an explicit %s, even with saml', (value) => {
    expect(getCookieSameSite(sameSiteConfig(value, ['basicauth', 'saml']))).toBe(value);
  });
});

describe('getSecurityCookieOptions', () => {
  it('sets the derived SameSite on the session cookie', () => {
    expect(getSecurityCookieOptions(sameSiteConfig(undefined)).sameSite).toBe('Lax');
    expect(getSecurityCookieOptions(sameSiteConfig(undefined, 'saml')).sameSite).toBeUndefined();
  });
});
