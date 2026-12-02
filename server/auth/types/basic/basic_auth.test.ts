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

import { httpServerMock } from '../../../../../../src/core/server/http/http_server.mocks';

import { SecurityPluginConfigType } from '../../../index';
import { SecuritySessionCookie } from '../../../session/security_cookie';
import {
  IRouter,
  CoreSetup,
  ILegacyClusterClient,
  Logger,
  SessionStorageFactory,
} from '../../../../../../src/core/server';
import { BasicAuthentication } from './basic_auth';

describe('Basic auth tests', () => {
  let router: IRouter;
  let core: CoreSetup;
  let esClient: ILegacyClusterClient;
  let sessionStorageFactory: SessionStorageFactory<SecuritySessionCookie>;
  let logger: Logger;

  const config = {
    session: {
      ttl: 1000,
    },
  } as SecurityPluginConfigType;

  test('getKeepAliveExpiry', () => {
    const realDateNow = Date.now.bind(global.Date);
    const dateNowStub = jest.fn(() => 0);
    global.Date.now = dateNowStub;
    const basicAuthentication = new BasicAuthentication(
      config,
      sessionStorageFactory,
      router,
      esClient,
      core,
      logger
    );

    const cookie: SecuritySessionCookie = {
      credentials: {
        authHeaderValueExtra: true,
      },
      expiryTime: 0,
    };

    const request = httpServerMock.createOpenSearchDashboardsRequest({
      path: '/internal/v1',
    });

    expect(basicAuthentication.getKeepAliveExpiry(cookie, request)).toBe(1000);
    global.Date.now = realDateNow;
  });

  // Wazuh: the session storage rejects an expired cookie, so the handler
  // records the end of the session from the decrypted request state.
  test('records a session expired by inactivity before sending it to the login', async () => {
    const info = jest.fn();
    const clear = jest.fn();
    const basicAuthentication = new BasicAuthentication(
      {
        ...config,
        cookie: { name: 'security_authentication' },
        auth: { unauthenticated_routes: [], anonymous_auth_enabled: false },
      } as any,
      { asScoped: () => ({ get: jest.fn().mockResolvedValue(null), clear }) } as any,
      router,
      esClient,
      core,
      ({ info, error: jest.fn() } as unknown) as Logger
    );
    const request = {
      url: new URL('https://dashboard/api/status'),
      headers: {},
      info: { remoteAddress: '10.0.0.5' },
      state: {
        security_authentication: { username: 'admin', expiryTime: Date.UTC(2026, 11, 2, 19) },
      },
    };
    const response = { unauthorized: jest.fn(() => 'unauthorized') };

    const result = await basicAuthentication.authHandler(
      request as any,
      response as any,
      {} as any
    );

    expect(result).toBe('unauthorized');
    expect(clear).toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith(
      'Session expired by inactivity at 2026-12-02T19:00:00.000Z for user [admin] from [10.0.0.5]',
      expect.objectContaining({ event: expect.objectContaining({ action: 'session-expired' }) })
    );
  });
});
