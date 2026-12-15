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

import { SecurityPluginConfigType } from '../..';
import { AuthenticationType } from './authentication_type';
import { httpServerMock } from '../../../../../src/core/server/mocks';
import { OpenSearchDashboardsRequest } from '../../../../../src/core/server';
import { setCustomSessionTtl } from '../../session/session_ttl'; // Wazuh

class DummyAuthType extends AuthenticationType {
  authNotRequired(request: OpenSearchDashboardsRequest): boolean {
    return false;
  }
  buildAuthHeaderFromCookie() {}
  getAdditionalAuthHeader() {}
  handleUnauthedRequest() {}
  getCookie() {
    return {};
  }
  isValidCookie() {
    return Promise.resolve(true);
  }
  requestIncludesAuthInfo() {
    return false;
  }
  resolveTenant(): Promise<string | undefined> {
    return Promise.resolve('dummy_tenant');
  }
}

describe('test tenant header', () => {
  const config = {
    multitenancy: {
      enabled: true,
    },
    auth: {
      unauthenticated_routes: [] as string[],
    },
    session: {
      keepalive: false,
    },
  } as SecurityPluginConfigType;
  const sessionStorageFactory = {
    asScoped: jest.fn(() => {
      return {
        clear: jest.fn(),
        get: () => {
          return {
            tenant: 'dummy_tenant',
          };
        },
      };
    }),
  };
  const router = jest.fn();
  const esClient = {
    asScoped: jest.fn().mockImplementation(() => {
      return {
        callAsCurrentUser: jest.fn().mockImplementation(() => {
          return { username: 'dummy-username' };
        }),
      };
    }),
  };
  const coreSetup = jest.fn();
  const logger = {
    error: jest.fn(),
  };

  const dummyAuthType = new DummyAuthType(
    config,
    sessionStorageFactory,
    router,
    esClient,
    coreSetup,
    logger
  );

  it(`common API includes tenant info`, async () => {
    const request = httpServerMock.createOpenSearchDashboardsRequest({
      path: '/api/v1',
    });
    const response = jest.fn();
    const toolkit = {
      authenticated: jest.fn((value) => value),
    };
    const result = await dummyAuthType.authHandler(request, response, toolkit);
    expect(result.requestHeaders.securitytenant).toEqual('dummy_tenant');
  });

  it(`internal API includes tenant info`, async () => {
    const request = httpServerMock.createOpenSearchDashboardsRequest({
      path: '/internal/v1',
    });
    const response = jest.fn();
    const toolkit = {
      authenticated: jest.fn((value) => value),
    };
    const result = await dummyAuthType.authHandler(request, response, toolkit);
    expect(result.requestHeaders.securitytenant).toEqual('dummy_tenant');
  });
});

describe('test capabilities request authinfo', () => {
  const config = {
    auth: {
      unauthenticated_routes: [] as string[],
    },
    session: {
      keepalive: false,
    },
  } as SecurityPluginConfigType;
  const sessionStorageFactory = {
    asScoped: jest.fn(() => {
      return {
        clear: jest.fn(),
        get: jest.fn().mockResolvedValue({}),
      };
    }),
  };
  const router = jest.fn();
  const esClient = {
    asScoped: jest.fn().mockImplementation(() => {
      return {
        callAsCurrentUser: jest.fn().mockImplementation(() => {
          return { username: 'capabilities-username' };
        }),
      };
    }),
  };
  const coreSetup = jest.fn();
  const logger = {
    error: jest.fn(),
  };

  const dummyAuthType = new DummyAuthType(
    config,
    sessionStorageFactory,
    router,
    esClient,
    coreSetup,
    logger
  );

  it(`Capabilities API includes authinfo`, async () => {
    const request = httpServerMock.createOpenSearchDashboardsRequest({
      path: '/api/core/capabilities',
    });
    const response = jest.fn();
    const toolkit = {
      authenticated: jest.fn((value) => value),
    };
    const result = await dummyAuthType.authHandler(request, response, toolkit);
    expect(result.state.authInfo.username).toEqual('capabilities-username');
  });
});

// Wazuh: covers the single sign-on error page served without a session.
describe('test routes that do not require authentication', () => {
  const config = { auth: { unauthenticated_routes: [] as string[] } } as SecurityPluginConfigType;
  const authType = new DummyAuthType(config, {}, jest.fn(), {}, jest.fn(), {});
  const authNotRequired = (path: string) =>
    AuthenticationType.prototype.authNotRequired.call(
      authType,
      httpServerMock.createOpenSearchDashboardsRequest({ path })
    );

  it('serves the sign-in error page without a session', () => {
    expect(authNotRequired('/app/customerror/sso-sign-in-error')).toBe(true);
  });

  it('still requires a session for the missing role page', () => {
    expect(authNotRequired('/app/customerror/missing-role')).toBe(false);
  });
});

// Wazuh: requests the UI sends on its own must not extend the session.
describe('test session keepalive', () => {
  const ttl = 15 * 60 * 1000;
  const config = {
    auth: {
      unauthenticated_routes: [] as string[],
    },
    session: {
      keepalive: true,
      ttl,
    },
  } as SecurityPluginConfigType;
  const set = jest.fn();
  const sessionStorageFactory = {
    asScoped: jest.fn(() => ({
      clear: jest.fn(),
      get: jest.fn().mockResolvedValue({ username: 'dummy-username', expiryTime: 1 }),
      set,
    })),
  };
  const esClient = {
    asScoped: jest.fn(() => ({
      callAsCurrentUser: jest.fn().mockResolvedValue({ username: 'dummy-username' }),
    })),
  };
  const dummyAuthType = new DummyAuthType(
    config,
    sessionStorageFactory,
    jest.fn(),
    esClient,
    jest.fn(),
    { error: jest.fn() }
  );
  const toolkit = {
    authenticated: jest.fn((value) => value),
  };

  beforeEach(() => {
    set.mockClear();
  });

  it('renews the session expiry on a request made by the user', async () => {
    const request = httpServerMock.createOpenSearchDashboardsRequest({ path: '/api/v1' });
    const before = Date.now();
    await dummyAuthType.authHandler(request, jest.fn(), toolkit);
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0].expiryTime).toBeGreaterThanOrEqual(before + ttl);
  });

  // Wazuh
  it('renews the session expiry with the timeout set from the web interface', async () => {
    const customTtl = 30 * 60 * 1000;
    setCustomSessionTtl(customTtl);
    try {
      const request = httpServerMock.createOpenSearchDashboardsRequest({ path: '/api/v1' });
      const before = Date.now();
      await dummyAuthType.authHandler(request, jest.fn(), toolkit);
      expect(set).toHaveBeenCalledTimes(1);
      expect(set.mock.calls[0][0].expiryTime).toBeGreaterThanOrEqual(before + customTtl);
      expect(set.mock.calls[0][0].expiryTime).toBeLessThanOrEqual(Date.now() + customTtl);
    } finally {
      setCustomSessionTtl(undefined);
    }
  });

  it('does not renew the session expiry on a system request', async () => {
    const request = httpServerMock.createOpenSearchDashboardsRequest({
      path: '/api/v1',
      headers: { 'osd-system-request': 'true' },
    });
    expect(request.isSystemRequest).toBe(true);
    const result = await dummyAuthType.authHandler(request, jest.fn(), toolkit);
    expect(set).not.toHaveBeenCalled();
    // The request is still authenticated with the existing session.
    expect(toolkit.authenticated).toHaveBeenCalled();
    expect(result).toBeDefined();
  });
});
