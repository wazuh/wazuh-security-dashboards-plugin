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

import { schema } from '@osd/config-schema';
import { IRouter, SessionStorageFactory, CoreSetup } from 'opensearch-dashboards/server';
import {
  SecuritySessionCookie,
  clearOldVersionCookieValue,
} from '../../../session/security_cookie';
import { SecurityPluginConfigType } from '../../..';
import { User } from '../../user';
import { SecurityClient } from '../../../backend/opensearch_security_client';
// Wazuh: this fork already imports validateNextUrl below; a second import fails with
// "Identifier 'validateNextUrl' has already been declared".
// import { validateNextUrl } from '../../../utils/next_url';
import {
  ANONYMOUS_AUTH_LOGIN,
  API_AUTH_LOGIN,
  API_AUTH_LOGOUT,
  LOGIN_PAGE_URI,
} from '../../../../common';
import { resolveTenant } from '../../../multitenancy/tenant_resolver';
import { encodeUriQuery } from '../../../../../../src/plugins/opensearch_dashboards_utils/common/url/encode_uri_query';
import { AuthType } from '../../../../common';
import { validateNextUrl } from '../../../utils/next_url';
import { recordLogout, recordSessionExpiry } from '../../session_end_record';
import { getSessionTtl } from '../../../session/session_ttl'; // Wazuh

export class BasicAuthRoutes {
  constructor(
    private readonly router: IRouter,
    private readonly config: SecurityPluginConfigType,
    private readonly sessionStorageFactory: SessionStorageFactory<SecuritySessionCookie>,
    private readonly securityClient: SecurityClient,
    private readonly coreSetup: CoreSetup
  ) {}

  public setupRoutes() {
    // bootstrap an empty page so that browser app can render the login page
    // using client side routing.
    this.coreSetup.http.resources.register(
      {
        path: LOGIN_PAGE_URI,
        validate: {
          query: schema.object({
            nextUrl: schema.maybe(
              schema.string({
                validate: (nexturl) => {
                  return validateNextUrl(nexturl, this.coreSetup.http.basePath.serverBasePath);
                },
              })
            ),
          }),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        // Wazuh: a GET can come from a navigation started by another site, so it must not
        // end a valid session. A logged-in user is sent to the app instead. The credentials
        // are checked, so a session whose password changed can still reach the login page.
        const cookie = await this.sessionStorageFactory
          .asScoped(request)
          .get()
          .catch(() => null);
        const authHeaderValue =
          cookie?.authType === AuthType.BASIC && !cookie.isAnonymousAuth
            ? cookie.credentials?.authHeaderValue
            : undefined;
        const isValidSession =
          !!authHeaderValue &&
          (await this.securityClient.authinfo(request, { authorization: authHeaderValue }).then(
            () => true,
            () => false
          ));
        if (isValidSession) {
          return response.redirected({
            headers: {
              location: request.query.nextUrl || this.coreSetup.http.basePath.serverBasePath || '/',
            },
          });
        }

        // Wazuh: with multiple authentication types, this route also receives OpenID, SAML and
        // JWT sessions. A navigation started by another site renders the login page without
        // clearing any of them. The cookie of the previous version has the same name and path,
        // so it is not cleared either. Requests of the same origin, typed URLs and clients
        // without fetch metadata clear the session as before.
        const fetchSite = request.headers['sec-fetch-site'];
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          return response.renderAnonymousCoreApp();
        }

        this.sessionStorageFactory.asScoped(request).clear();
        const clearOldVersionCookie = clearOldVersionCookieValue(this.config);
        return response.renderAnonymousCoreApp({
          headers: {
            'set-cookie': clearOldVersionCookie,
          },
        });
      }
    );

    // login using username and password
    this.router.post(
      {
        path: API_AUTH_LOGIN,
        validate: {
          body: schema.object({
            username: schema.string(),
            password: schema.string(),
          }),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        const forbiddenUsernames: string[] = this.config.auth.forbidden_usernames;
        if (forbiddenUsernames.indexOf(request.body.username) > -1) {
          context.security_plugin.logger.error(
            `Denied login for forbidden username ${request.body.username}`
          );
          return response.badRequest({
            // Cannot login using forbidden user name.
            body: 'Invalid username or password',
          });
        }

        let user: User;
        try {
          user = await this.securityClient.authenticate(request, {
            username: request.body.username,
            password: request.body.password,
          });
        } catch (error: any) {
          context.security_plugin.logger.error(`Failed authentication: ${error}`);
          return response.unauthorized({
            headers: {
              'www-authenticate': error.message,
            },
          });
        }

        this.sessionStorageFactory.asScoped(request).clear();
        const encodedCredentials = Buffer.from(
          `${request.body.username}:${request.body.password}`
        ).toString('base64');
        const sessionStorage: SecuritySessionCookie = {
          username: user.username,
          credentials: {
            authHeaderValue: `Basic ${encodedCredentials}`,
          },
          authType: AuthType.BASIC,
          isAnonymousAuth: false,
          expiryTime: Date.now() + getSessionTtl(this.config),
        };

        if (user.multitenancy_enabled) {
          const selectTenant = resolveTenant({
            request,
            username: user.username,
            roles: user.roles,
            availableTenants: user.tenants,
            config: this.config,
            cookie: sessionStorage,
            multitenancyEnabled: user.multitenancy_enabled,
            privateTenantEnabled: user.private_tenant_enabled,
            defaultTenant: user.default_tenant,
          });
          // const selectTenant = user.default_tenant;
          sessionStorage.tenant = selectTenant;
        }
        this.sessionStorageFactory.asScoped(request).set(sessionStorage);
        return response.ok({
          body: {
            username: user.username,
            tenants: user.tenants,
            roles: user.roles,
            backendroles: user.backendRoles,
            selectedTenants: this.config.multitenancy?.enabled ? sessionStorage.tenant : undefined,
          },
        });
      }
    );

    // logout
    this.router.post(
      {
        path: API_AUTH_LOGOUT,
        validate: false,
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        const sessionStorage = this.sessionStorageFactory.asScoped(request);
        // Wazuh: record the logout with the user of the session (ENS AUD.1M).
        // get() returns null for a missing, expired or unreadable cookie.
        const session = await sessionStorage.get().catch(() => null);
        sessionStorage.clear();
        recordLogout(context.security_plugin.logger, request, session);
        // Wazuh: this route skips the authentication handler, so record here
        // a session that expired before the logout.
        if (!session) {
          recordSessionExpiry(context.security_plugin.logger, request, this.config.cookie.name);
        }
        return response.ok({
          body: {},
        });
      }
    );

    // anonymous auth
    this.router.get(
      {
        path: ANONYMOUS_AUTH_LOGIN,
        validate: {
          query: schema.object({
            nextUrl: schema.maybe(
              schema.string({
                validate: (nexturl) =>
                  validateNextUrl(nexturl, this.coreSetup.http.basePath.serverBasePath),
              })
            ),
          }),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        if (this.config.auth.anonymous_auth_enabled) {
          let user: User;
          // If the request contains no redirect path, simply redirect to basepath.
          let redirectUrl: string = this.coreSetup.http.basePath.serverBasePath
            ? this.coreSetup.http.basePath.serverBasePath
            : '/';
          const requestQuery = request.url.searchParams;
          const nextUrl = requestQuery?.get('nextUrl');
          if (nextUrl) {
            redirectUrl = nextUrl;
          }
          context.security_plugin.logger.info('The Redirect Path is ' + redirectUrl);
          try {
            user = await this.securityClient.authenticateWithHeaders(request, {});
          } catch (error) {
            context.security_plugin.logger.error(
              `Failed authentication: ${error}. Redirecting to Login Page`
            );
            return response.redirected({
              headers: {
                location: `${this.coreSetup.http.basePath.serverBasePath}${LOGIN_PAGE_URI}${
                  nextUrl ? '?nextUrl=' + encodeUriQuery(redirectUrl) : ''
                }`,
              },
            });
          }

          this.sessionStorageFactory.asScoped(request).clear();
          const sessionStorage: SecuritySessionCookie = {
            username: user.username,
            authType: AuthType.BASIC,
            isAnonymousAuth: true,
            expiryTime: Date.now() + getSessionTtl(this.config),
          };

          if (user.multitenancy_enabled) {
            const selectTenant = resolveTenant({
              request,
              username: user.username,
              roles: user.roles,
              availableTenants: user.tenants,
              config: this.config,
              cookie: sessionStorage,
              multitenancyEnabled: user.multitenancy_enabled,
              privateTenantEnabled: user.private_tenant_enabled,
              defaultTenant: user.default_tenant,
            });
            sessionStorage.tenant = selectTenant;
          }
          this.sessionStorageFactory.asScoped(request).set(sessionStorage);

          return response.redirected({
            headers: {
              location: `${redirectUrl}`,
            },
          });
        } else {
          context.security_plugin.logger.error(
            'Anonymous auth is disabled. Redirecting to Login Page'
          );
          return response.redirected({
            headers: {
              location: `${this.coreSetup.http.basePath.serverBasePath}${LOGIN_PAGE_URI}`,
            },
          });
        }
      }
    );
  }
}
