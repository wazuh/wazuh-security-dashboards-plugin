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

import { recordLogout, recordSessionExpiry } from './session_end_record';
import { BasicAuthRoutes } from './types/basic/routes';
import { OpenIdAuthRoutes } from './types/openid/routes';
import { SamlAuthRoutes } from './types/saml/routes';
import { JwtAuthRoutes } from './types/jwt/routes';
import { ProxyAuthRoutes } from './types/proxy/routes';

const AUTH_HEADER = 'Basic YWRtaW46YWRtaW4=';
const session = { username: 'admin', credentials: { authHeaderValue: AUTH_HEADER } };
const logger = { info: jest.fn(), error: jest.fn() };
const requestFrom = (remoteAddress: string, state = {}) => ({ info: { remoteAddress }, state });

beforeEach(() => jest.clearAllMocks());

describe('recordLogout', () => {
  it('records the user and the source address without the credentials', () => {
    recordLogout(logger as any, requestFrom('10.0.0.7') as any, session);

    expect(logger.info).toHaveBeenCalledWith('Logout succeeded for user [admin] from [10.0.0.7]', {
      event: { action: 'logout', outcome: 'success' },
      user: { name: 'admin' },
      source: { address: '10.0.0.7' },
    });
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(AUTH_HEADER);
  });

  it.each([
    ['no session', null],
    ['a session without user', { expiryTime: 1 }],
  ])('writes no record for %s', (_, value) => {
    recordLogout(logger as any, requestFrom('10.0.0.7') as any, value);

    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe('recordSessionExpiry', () => {
  const expiryTime = Date.UTC(2026, 11, 2, 19, 0, 0);

  it('records an expired session once with the user, the address and the expiry time', () => {
    const request = requestFrom('10.0.0.8', {
      security_authentication: { ...session, authType: 'saml', expiryTime },
    });

    recordSessionExpiry(logger as any, request as any, 'security_authentication');
    recordSessionExpiry(logger as any, request as any, 'security_authentication');

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      'Session expired at 2026-12-02T19:00:00.000Z for user [admin] from [10.0.0.8]',
      {
        event: { action: 'session-expired', outcome: 'success', end: '2026-12-02T19:00:00.000Z' },
        user: { name: 'admin' },
        source: { address: '10.0.0.8' },
        session: { auth_type: 'saml' },
      }
    );
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(AUTH_HEADER);
  });

  it.each([
    ['no cookie', undefined],
    ['a valid session', { ...session, expiryTime: Date.now() + 60000 }],
    ['a session without expiry', session],
    ['an expired session without user', { expiryTime }],
    [
      'an expired anonymous session',
      { username: 'opendistro_security_anonymous', isAnonymousAuth: true, expiryTime },
    ],
  ])('writes no record for %s', (_, cookie) => {
    const request = requestFrom('10.0.0.8', { security_authentication: cookie });

    recordSessionExpiry(logger as any, request as any, 'security_authentication');

    expect(logger.info).not.toHaveBeenCalled();
  });
});

describe('logout routes', () => {
  const sessionStorage = { get: jest.fn(), clear: jest.fn(), set: jest.fn() };
  const sessionStorageFactory = { asScoped: () => sessionStorage };
  const context = { security_plugin: { logger } };
  const response = {
    ok: jest.fn((value) => value),
    redirected: jest.fn((value) => value),
    badRequest: jest.fn(),
  };
  const config = {
    cookie: { secure: true, name: 'security_authentication' },
    openid: {
      logout_url: 'https://idp/logout',
      base_redirect_url: 'https://dashboard',
      extra_storage: { cookie_prefix: 'security_authentication_oidc', additional_cookies: 0 },
    },
    saml: {
      extra_storage: { cookie_prefix: 'security_authentication_saml', additional_cookies: 0 },
    },
  };
  const coreSetup = {
    http: { basePath: { serverBasePath: '' }, resources: { register: jest.fn() } },
  };
  const securityClient = { authinfo: jest.fn().mockResolvedValue({ sso_logout_url: undefined }) };

  const handlers: Record<string, Function> = {};
  const router = (prefix: string) => {
    const register = (route: { path: string }, handler: Function) => {
      handlers[`${prefix} ${route.path}`] = handler;
    };
    return { get: jest.fn(register), post: jest.fn(register) } as any;
  };

  new BasicAuthRoutes(
    router('basic'),
    config as any,
    sessionStorageFactory as any,
    securityClient as any,
    coreSetup as any
  ).setupRoutes();
  new OpenIdAuthRoutes(
    router('openid'),
    config as any,
    sessionStorageFactory as any,
    { endSessionEndpoint: 'https://idp/logout' } as any,
    securityClient as any,
    coreSetup as any,
    {} as any
  ).setupRoutes();
  new SamlAuthRoutes(
    router('saml'),
    config as any,
    sessionStorageFactory as any,
    securityClient as any,
    coreSetup as any
  ).setupRoutes();
  new JwtAuthRoutes(router('jwt'), sessionStorageFactory as any, config as any).setupRoutes();
  new ProxyAuthRoutes(
    router('proxy'),
    config as any,
    sessionStorageFactory as any,
    securityClient as any,
    coreSetup as any
  ).setupRoutes();

  it.each([
    'basic /auth/logout',
    'openid /auth/openid/logout',
    'saml /auth/saml/logout',
    'jwt /api/v1/auth/logout',
    'proxy /auth/proxy/logout',
  ])('%s clears the session and records the logout', async (route) => {
    sessionStorage.get.mockResolvedValue({
      ...session,
      credentials: { authHeaderValue: 'Bearer token' },
    });

    await handlers[route](context, requestFrom('10.0.0.9'), response);

    expect(sessionStorage.clear).toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      'Logout succeeded for user [admin] from [10.0.0.9]',
      expect.objectContaining({ user: { name: 'admin' }, source: { address: '10.0.0.9' } })
    );
  });

  it.each(['basic /auth/logout', 'jwt /api/v1/auth/logout'])(
    '%s records the expiry of a session that expired before the logout',
    async (route) => {
      sessionStorage.get.mockResolvedValue(null);
      const expiryTime = Date.now() - (route.startsWith('basic') ? 1000 : 2000);
      const request = requestFrom('10.0.0.9', {
        security_authentication: { username: 'admin', authType: 'basicauth', expiryTime },
      });

      await handlers[route](context, request, response);

      expect(sessionStorage.clear).toHaveBeenCalled();
      expect(logger.info).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringMatching(/^Session expired at .* for user \[admin\] from \[10\.0\.0\.9\]$/),
        expect.objectContaining({ event: expect.objectContaining({ action: 'session-expired' }) })
      );
    }
  );

  it.each(['basic /auth/logout', 'jwt /api/v1/auth/logout', 'proxy /auth/proxy/logout'])(
    '%s clears the session without a record when there is no valid session',
    async (route) => {
      sessionStorage.get.mockResolvedValue(null);

      await handlers[route](context, requestFrom('10.0.0.9'), response);

      expect(sessionStorage.clear).toHaveBeenCalled();
      expect(logger.info).not.toHaveBeenCalled();
    }
  );
});
