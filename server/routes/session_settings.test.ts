/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import { SecurityPluginConfigType } from '..';
import { API_ENDPOINT_SESSION_SETTINGS } from '../../common/session_settings';
import { getSessionTtl, setCustomSessionTtl } from '../session/session_ttl';
import { defineSessionSettingsRoutes } from './session_settings';

describe('session settings routes', () => {
  const config = { session: { ttl: 15 * 60 * 1000, keepalive: true } } as SecurityPluginConfigType;
  const routes: Record<string, { validate: any; handler: Function }> = {};
  const router = {
    get: jest.fn((route, handler) => (routes.get = { ...route, handler })),
    put: jest.fn((route, handler) => (routes.put = { ...route, handler })),
  };
  const callAsCurrentUser = jest.fn();
  const esClient = { asScoped: jest.fn(() => ({ callAsCurrentUser })) };
  const httpAuth = {
    get: jest.fn(() => ({ status: 'authenticated', state: { authInfo: { user_name: 'admin' } } })),
  };
  const logger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn() };
  const response = {
    ok: jest.fn((value) => ({ status: 200, ...value })),
    customError: jest.fn((value) => ({ status: value.statusCode, ...value })),
  };
  const request = { body: {} };

  defineSessionSettingsRoutes(
    router as any,
    config,
    esClient as any,
    httpAuth as any,
    logger as any
  );

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => setCustomSessionTtl(undefined));

  it('registers both routes on the session settings endpoint', () => {
    expect(routes.get).toMatchObject({ path: API_ENDPOINT_SESSION_SETTINGS });
    expect(routes.put).toMatchObject({ path: API_ENDPOINT_SESSION_SETTINGS });
  });

  describe('GET', () => {
    it('returns the timeout set from the web interface, read with the user credentials', async () => {
      callAsCurrentUser.mockResolvedValue({ session_ttl: 1800000 });

      const result = await routes.get.handler({}, request, response);

      expect(callAsCurrentUser).toHaveBeenCalledWith('opensearch_security.dashboardsinfo');
      expect(result.body).toEqual({
        ttl: 1800000,
        customTtl: 1800000,
        defaultTtl: 900000,
        keepalive: true,
      });
    });

    it('returns the default when no timeout is set from the web interface', async () => {
      callAsCurrentUser.mockResolvedValue({});

      const result = await routes.get.handler({}, request, response);

      expect(result.body).toMatchObject({ ttl: 900000, customTtl: null, defaultTtl: 900000 });
    });

    it('returns the value in memory when the indexer does not answer', async () => {
      setCustomSessionTtl(1800000);
      callAsCurrentUser.mockRejectedValue(new Error('No Living connections'));

      const result = await routes.get.handler({}, request, response);

      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({ ttl: 1800000, customTtl: 1800000 });
    });
  });

  describe('PUT', () => {
    const validateBody = (body: unknown) => routes.put.validate.body.validate(body);

    it.each([[60000], [86400000], [1800000], [null]])('accepts a ttl of %j', (ttl) => {
      expect(validateBody({ ttl })).toEqual({ ttl });
    });

    it.each([[59999], [86400001], [90000.5], ['abc'], [undefined]])(
      'rejects a ttl of %j',
      (ttl) => {
        expect(() => validateBody({ ttl })).toThrow();
      }
    );

    it('rejects a body without a ttl', () => {
      expect(() => validateBody({})).toThrow();
    });

    it('saves the timeout in the dynamic configuration and applies it at once', async () => {
      callAsCurrentUser.mockResolvedValue({});

      const result = await routes.put.handler({}, { body: { ttl: 1800000 } }, response);

      expect(callAsCurrentUser).toHaveBeenCalledWith('opensearch_security.tenancy_configs', {
        body: { session_ttl: 1800000 },
      });
      expect(result.body).toMatchObject({ ttl: 1800000, customTtl: 1800000 });
      expect(getSessionTtl(config)).toBe(1800000);
      expect(logger.info).toHaveBeenCalledWith(
        'Session inactivity timeout change by user [admin]: success, from 900000 ms to 1800000 ms'
      );
    });

    it('removes the timeout so that opensearch_security.session.ttl applies again', async () => {
      setCustomSessionTtl(1800000);
      callAsCurrentUser.mockResolvedValue({});

      const result = await routes.put.handler({}, { body: { ttl: null } }, response);

      expect(callAsCurrentUser).toHaveBeenCalledWith('opensearch_security.tenancy_configs', {
        body: { session_ttl: null },
      });
      expect(result.body).toMatchObject({ ttl: 900000, customTtl: null });
      expect(logger.info).toHaveBeenCalledWith(
        'Session inactivity timeout change by user [admin]: success, from 1800000 ms to 900000 ms ' +
          '(opensearch_security.session.ttl)'
      );
    });

    it('keeps the timeout and logs the failure when the indexer refuses the user', async () => {
      callAsCurrentUser.mockRejectedValue(
        Object.assign(new Error('Forbidden'), {
          statusCode: 403,
          body: { status: 'FORBIDDEN', message: 'No permission to access the REST API' },
        })
      );

      const result = await routes.put.handler({}, { body: { ttl: 1800000 } }, response);

      expect(result).toMatchObject({
        status: 403,
        body: { message: 'No permission to access the REST API' },
      });
      expect(getSessionTtl(config)).toBe(900000);
      expect(logger.warn).toHaveBeenCalledWith(
        'Session inactivity timeout change by user [admin]: failure ' +
          '(403 No permission to access the REST API), the timeout stays at 900000 ms'
      );
    });

    it('explains that the indexer must be updated when it does not know the setting', async () => {
      callAsCurrentUser.mockRejectedValue(
        Object.assign(new Error('Bad Request'), {
          statusCode: 400,
          body: {
            status: 'error',
            reason: 'Invalid configuration',
            invalid_keys: { keys: 'session_ttl' },
          },
        })
      );

      const result = await routes.put.handler({}, { body: { ttl: 1800000 } }, response);

      expect(result.status).toBe(400);
      expect(result.body.message).toMatch(/indexer does not support/);
      expect(getSessionTtl(config)).toBe(900000);
    });
  });
});
