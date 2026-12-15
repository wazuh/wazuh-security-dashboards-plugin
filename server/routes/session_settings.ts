/*
 * Copyright Wazuh
 * SPDX-License-Identifier: Apache-2.0
 */

import { schema } from '@osd/config-schema';
import {
  HttpAuth,
  ILegacyClusterClient,
  IRouter,
  Logger,
  OpenSearchDashboardsRequest,
} from 'opensearch-dashboards/server';
import { SecurityPluginConfigType } from '..';
import {
  API_ENDPOINT_SESSION_SETTINGS,
  SESSION_TTL_MAX_MS,
  SESSION_TTL_MIN_MS,
  SessionSettings,
} from '../../common/session_settings';
import { OpenSearchDashboardsAuthState } from '../auth/types/authentication_type';
import { getCustomSessionTtl, getSessionTtl, setCustomSessionTtl } from '../session/session_ttl';

const UNSUPPORTED_BY_INDEXER_MESSAGE =
  'The indexer does not support the session inactivity timeout setting. ' +
  'Update the indexer and try again.';

function getSessionSettings(config: SecurityPluginConfigType): SessionSettings {
  return {
    ttl: getSessionTtl(config),
    customTtl: getCustomSessionTtl() ?? null,
    defaultTtl: config.session.ttl,
    keepalive: config.session.keepalive,
  };
}

function isRejectedAsUnknownKey(error: any): boolean {
  return (
    error?.statusCode === 400 &&
    JSON.stringify(error?.body?.invalid_keys ?? '').includes('session_ttl')
  );
}

function getErrorMessage(error: any): string {
  return error?.body?.reason || error?.body?.message || error?.message || 'Unknown error';
}

export function defineSessionSettingsRoutes(
  router: IRouter,
  config: SecurityPluginConfigType,
  esClient: ILegacyClusterClient,
  httpAuth: HttpAuth,
  logger: Logger
) {
  const getUserName = (request: OpenSearchDashboardsRequest): string =>
    (httpAuth.get(request).state as OpenSearchDashboardsAuthState)?.authInfo?.user_name ??
    'unknown';

  router.get(
    {
      path: API_ENDPOINT_SESSION_SETTINGS,
      validate: false,
    },
    async (context, request, response) => {
      try {
        const dashboardsInfo = await esClient
          .asScoped(request)
          .callAsCurrentUser('opensearch_security.dashboardsinfo');
        setCustomSessionTtl(dashboardsInfo?.session_ttl);
      } catch (error: any) {
        // Serve the value in memory: it is the one sessions use.
        logger.debug(`Could not read the session inactivity timeout: ${error.message}`);
      }
      return response.ok({ body: getSessionSettings(config) });
    }
  );

  router.put(
    {
      path: API_ENDPOINT_SESSION_SETTINGS,
      validate: {
        body: schema.object({
          // null removes the value, so opensearch_security.session.ttl applies again. The key is
          // required: a body without it must not reset the timeout.
          ttl: schema.oneOf([
            schema.literal(null),
            schema.number({
              min: SESSION_TTL_MIN_MS,
              max: SESSION_TTL_MAX_MS,
              validate: (value) =>
                Number.isInteger(value) ? undefined : 'must be a whole number of milliseconds',
            }),
          ]),
        }),
      },
    },
    async (context, request, response) => {
      const { ttl } = request.body;
      const userName = getUserName(request);
      const previousTtl = getSessionTtl(config);

      try {
        // The indexer checks that the user is allowed to change its security configuration.
        await esClient.asScoped(request).callAsCurrentUser('opensearch_security.tenancy_configs', {
          body: { session_ttl: ttl },
        });
      } catch (error: any) {
        const statusCode = error?.statusCode || 500;
        const message = isRejectedAsUnknownKey(error)
          ? UNSUPPORTED_BY_INDEXER_MESSAGE
          : getErrorMessage(error);
        logger.warn(
          `Session inactivity timeout change by user [${userName}]: failure (${statusCode} ${message}), ` +
            `the timeout stays at ${previousTtl} ms`
        );
        return response.customError({ statusCode, body: { message } });
      }

      setCustomSessionTtl(ttl);
      const settings = getSessionSettings(config);
      logger.info(
        `Session inactivity timeout change by user [${userName}]: success, from ${previousTtl} ms ` +
          `to ${settings.ttl} ms${ttl === null ? ' (opensearch_security.session.ttl)' : ''}`
      );
      return response.ok({ body: settings });
    }
  );
}
