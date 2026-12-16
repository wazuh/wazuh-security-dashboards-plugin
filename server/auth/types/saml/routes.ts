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
import { IRouter, SessionStorageFactory, Logger } from '../../../../../../src/core/server';
// Wazuh: type of the response used to redirect to the single sign-on error page.
import { OpenSearchDashboardsResponseFactory } from '../../../../../../src/core/server';
import { SecuritySessionCookie } from '../../../session/security_cookie';
import { SecurityPluginConfigType } from '../../..';
import { SecurityClient } from '../../../backend/opensearch_security_client';
import { CoreSetup } from '../../../../../../src/core/server';
import { validateNextUrl } from '../../../utils/next_url';
import { AuthType, SAML_AUTH_LOGIN, SAML_AUTH_LOGOUT } from '../../../../common';
// Wazuh: path of the single sign-on error page.
import { CUSTOM_ERROR_PAGE_URI, ERROR_SSO_SIGN_IN_PATH } from '../../../../common';

import {
  clearSplitCookies,
  ExtraAuthStorageOptions,
  setExtraAuthStorage,
} from '../../../session/cookie_splitter';
import { recordLogout } from '../../session_end_record';
import { getSessionTtl } from '../../../session/session_ttl'; // Wazuh

// Wazuh: logged with every single sign-on failure, so administrators know what to check.
const SIGN_IN_FAILURE_HINT =
  'Check the SAML settings of the indexer security configuration ' +
  '(idp.metadata_url, idp.entity_id, sp.entity_id, kibana_url) and the indexer log.';

// Wazuh: logged with every single sign-on failure, so administrators know what to check.
const SIGN_IN_FAILURE_HINT =
  'Check the SAML settings of the indexer security configuration ' +
  '(idp.metadata_url, idp.entity_id, sp.entity_id, kibana_url) and the indexer log.';

// Wazuh: logged with every single sign-on failure, so administrators know what to check.
const SIGN_IN_FAILURE_HINT =
  'Check the SAML settings of the indexer security configuration ' +
  '(idp.metadata_url, idp.entity_id, sp.entity_id, kibana_url) and the indexer log.';

export class SamlAuthRoutes {
  constructor(
    private readonly router: IRouter,
    // @ts-ignore: unused variable
    private readonly config: SecurityPluginConfigType,
    private readonly sessionStorageFactory: SessionStorageFactory<SecuritySessionCookie>,
    private readonly securityClient: SecurityClient,
    private readonly coreSetup: CoreSetup
  ) {}

  private getExtraAuthStorageOptions(logger?: Logger): ExtraAuthStorageOptions {
    // If we're here, we will always have the openid configuration
    return {
      cookiePrefix: this.config.saml.extra_storage.cookie_prefix,
      additionalCookies: this.config.saml.extra_storage.additional_cookies,
      logger,
    };
  }

  // Wazuh: send the browser to the sign-in error page instead of a raw 500. The error details
  // stay in the server log.
  private redirectToSignInError(response: OpenSearchDashboardsResponseFactory) {
    return response.redirected({
      headers: {
        location: `${this.coreSetup.http.basePath.serverBasePath}${CUSTOM_ERROR_PAGE_URI}${ERROR_SSO_SIGN_IN_PATH}`,
      },
    });
  }

  public setupRoutes() {
    this.router.get(
      {
        path: SAML_AUTH_LOGIN,
        validate: {
          query: schema.object({
            nextUrl: schema.maybe(
              schema.string({
                validate: (nexturl) => {
                  return validateNextUrl(nexturl, this.coreSetup.http.basePath.serverBasePath);
                },
              })
            ),
            redirectHash: schema.string(),
          }),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        if (request.auth.isAuthenticated) {
          return response.redirected({
            headers: {
              location: `${this.coreSetup.http.basePath.serverBasePath}/app/wz-home`,
            },
          });
        }

        try {
          const samlHeader = await this.securityClient.getSamlHeader(request);
          // const { nextUrl = '/' } = request.query;
          const cookie: SecuritySessionCookie = {
            saml: {
              nextUrl: request.query.nextUrl,
              requestId: samlHeader.requestId,
              redirectHash: request.query.redirectHash === 'true',
            },
          };
          this.sessionStorageFactory.asScoped(request).set(cookie);
          return response.redirected({
            headers: {
              location: samlHeader.location,
            },
          });
        } catch (error) {
          // Wazuh: commented out to add what to check to the log and to show the sign-in error
          // page instead of a raw 500.
          // context.security_plugin.logger.error(`Failed to get saml header: ${error}`);
          // return response.internalError(); // TODO: redirect to error page?
          context.security_plugin.logger.error(
            `Failed to get saml header: ${error}. ${SIGN_IN_FAILURE_HINT}`
          );
          return this.redirectToSignInError(response);
        }
      }
    );

    // Wazuh: the sign-in error page is shown to users without a session, so it is rendered
    // without reading their UI settings.
    this.coreSetup.http.resources.register(
      {
        path: `${CUSTOM_ERROR_PAGE_URI}${ERROR_SSO_SIGN_IN_PATH}`,
        validate: false,
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        return response.renderAnonymousCoreApp();
      }
    );

    this.router.post(
      {
        path: `/_opendistro/_security/saml/acs`,
        validate: {
          body: schema.any(),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        let requestId: string = '';
        let nextUrl: string = '/';
        let redirectHash: boolean = false;
        try {
          const cookie = await this.sessionStorageFactory.asScoped(request).get();
          if (cookie) {
            requestId = cookie.saml?.requestId || '';
            nextUrl =
              cookie.saml?.nextUrl || `${this.coreSetup.http.basePath.serverBasePath}/app/wz-home`;
            redirectHash = cookie.saml?.redirectHash || false;
          }
          if (!requestId) {
            return response.badRequest({
              body: 'Invalid requestId',
            });
          }
        } catch (error) {
          context.security_plugin.logger.error(`Failed to parse cookie: ${error}`);
          return response.badRequest();
        }

        try {
          const credentials = await this.securityClient.authToken({
            requestId,
            samlResponse: request.body.SAMLResponse,
            acsEndpoint: undefined,
            authRequestType: AuthType.SAML,
          });
          const user = await this.securityClient.authenticateWithHeader(
            request,
            'authorization',
            credentials.authorization
          );

          let expiryTime = Date.now() + getSessionTtl(this.config);
          const [headerEncoded, payloadEncoded, signature] = credentials.authorization.split('.');
          if (!payloadEncoded) {
            context.security_plugin.logger.error('JWT token payload not found');
          }
          const tokenPayload = JSON.parse(Buffer.from(payloadEncoded, 'base64').toString());

          if (tokenPayload.exp) {
            expiryTime = parseInt(tokenPayload.exp, 10) * 1000;
          }

          const cookie: SecuritySessionCookie = {
            username: user.username,
            credentials: {
              authHeaderValueExtra: true,
            },
            authType: AuthType.SAML, // TODO: create constant
            expiryTime,
          };

          setExtraAuthStorage(
            request,
            credentials.authorization,
            this.getExtraAuthStorageOptions(context.security_plugin.logger)
          );

          this.sessionStorageFactory.asScoped(request).set(cookie);

          if (redirectHash) {
            return response.redirected({
              headers: {
                location: `${
                  this.coreSetup.http.basePath.serverBasePath
                }/auth/saml/redirectUrlFragment?nextUrl=${escape(nextUrl)}`,
              },
            });
          } else {
            return response.redirected({
              headers: {
                location: nextUrl,
              },
            });
          }
        } catch (error) {
          // Wazuh: commented out to add what to check to the log.
          // context.security_plugin.logger.error(
          //   `SAML SP initiated authentication workflow failed: ${error}`
          // );
          context.security_plugin.logger.error(
            `SAML SP initiated authentication workflow failed: ${error}. ${SIGN_IN_FAILURE_HINT}`
          );
        }

        // Wazuh: commented out to show the sign-in error page instead of a raw 500.
        // return response.internalError();
        return this.redirectToSignInError(response);
      }
    );

    this.router.post(
      {
        path: `/_opendistro/_security/saml/acs/idpinitiated`,
        validate: {
          body: schema.any(),
        },
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        const acsEndpoint = `${this.coreSetup.http.basePath.serverBasePath}/_opendistro/_security/saml/acs/idpinitiated`;
        try {
          const credentials = await this.securityClient.authToken({
            requestId: undefined,
            samlResponse: request.body.SAMLResponse,
            acsEndpoint,
            authRequestType: AuthType.SAML,
          });
          const user = await this.securityClient.authenticateWithHeader(
            request,
            'authorization',
            credentials.authorization
          );

          let expiryTime = Date.now() + getSessionTtl(this.config);
          const [headerEncoded, payloadEncoded, signature] = credentials.authorization.split('.');
          if (!payloadEncoded) {
            context.security_plugin.logger.error('JWT token payload not found');
          }
          const tokenPayload = JSON.parse(Buffer.from(payloadEncoded, 'base64').toString());
          if (tokenPayload.exp) {
            expiryTime = parseInt(tokenPayload.exp, 10) * 1000;
          }

          const cookie: SecuritySessionCookie = {
            username: user.username,
            credentials: {
              authHeaderValueExtra: true,
            },
            authType: AuthType.SAML, // TODO: create constant
            expiryTime,
          };

          setExtraAuthStorage(
            request,
            credentials.authorization,
            this.getExtraAuthStorageOptions(context.security_plugin.logger)
          );

          this.sessionStorageFactory.asScoped(request).set(cookie);
          return response.redirected({
            headers: {
              location: `${this.coreSetup.http.basePath.serverBasePath}/app/wz-home`,
            },
          });
        } catch (error) {
          // Wazuh: commented out to add what to check to the log.
          // context.security_plugin.logger.error(
          //   `SAML IDP initiated authentication workflow failed: ${error}`
          // );
          context.security_plugin.logger.error(
            `SAML IDP initiated authentication workflow failed: ${error}. ${SIGN_IN_FAILURE_HINT}`
          );
        }
        // Wazuh: commented out to show the sign-in error page instead of a raw 500.
        // return response.internalError();
        return this.redirectToSignInError(response);
      }
    );

    // captureUrlFragment is the first route that will be invoked in the SP initiated login.
    // This route will execute the captureUrlFragment.js script.
    this.coreSetup.http.resources.register(
      {
        path: '/auth/saml/captureUrlFragment',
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
        this.sessionStorageFactory.asScoped(request).clear();
        const serverBasePath = this.coreSetup.http.basePath.serverBasePath;
        return response.renderHtml({
          body: `
            <!DOCTYPE html>
            <title>OSD SAML Capture</title>
            <link rel="icon" href="data:,">
            <script src="${serverBasePath}/auth/saml/captureUrlFragment.js"></script>
          `,
        });
      }
    );

    // This script will store the URL Hash in browser's local storage.
    this.coreSetup.http.resources.register(
      {
        path: '/auth/saml/captureUrlFragment.js',
        validate: false,
        options: {
          authRequired: false,
        },
      },
      async (context, request, response) => {
        this.sessionStorageFactory.asScoped(request).clear();
        return response.renderJs({
          body: `let samlHash=window.location.hash.toString();
                 let redirectHash = false;
                 if (samlHash !== "") {
                    window.localStorage.removeItem('samlHash');
                    window.localStorage.setItem('samlHash', samlHash);
                     redirectHash = true;
                  }
                 let params = new URLSearchParams(window.location.search);
                 let nextUrl = params.get("nextUrl");
                 finalUrl = "login?redirectHash=" + encodeURIComponent(redirectHash);
                 if (!!nextUrl) {
                   finalUrl += "&nextUrl=" + encodeURIComponent(nextUrl);
                 }
                 window.location.replace(finalUrl);
                `,
        });
      }
    );

    //  Once the User is authenticated via the '_opendistro/_security/saml/acs' route,
    //  the browser will be redirected to '/auth/saml/redirectUrlFragment' route,
    //  which will execute the redirectUrlFragment.js.
    this.coreSetup.http.resources.register(
      {
        path: '/auth/saml/redirectUrlFragment',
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
          authRequired: true,
        },
      },
      async (context, request, response) => {
        const serverBasePath = this.coreSetup.http.basePath.serverBasePath;
        return response.renderHtml({
          body: `
            <!DOCTYPE html>
            <title>OSD SAML Success</title>
            <link rel="icon" href="data:,">
            <script src="${serverBasePath}/auth/saml/redirectUrlFragment.js"></script>
          `,
        });
      }
    );

    // This script will pop the Hash from local storage if it exists.
    // And forward the browser to the next url.
    this.coreSetup.http.resources.register(
      {
        path: '/auth/saml/redirectUrlFragment.js',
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
          authRequired: true,
        },
      },
      async (context, request, response) => {
        return response.renderJs({
          body: `let samlHash=window.localStorage.getItem('samlHash');
                 window.localStorage.removeItem('samlHash');
                 let params = new URLSearchParams(window.location.search);
                 let nextUrl = params.get("nextUrl");
                 finalUrl = nextUrl + samlHash;
                 window.location.replace(finalUrl);
                `,
        });
      }
    );

    this.router.get(
      {
        path: SAML_AUTH_LOGOUT,
        validate: false,
      },
      async (context, request, response) => {
        try {
          const authInfo = await this.securityClient.authinfo(request);
          // Wazuh: read the session before clearing it, to record the logout.
          const session = await this.sessionStorageFactory
            .asScoped(request)
            .get()
            .catch(() => null);
          await clearSplitCookies(
            request,
            this.getExtraAuthStorageOptions(context.security_plugin.logger)
          );
          this.sessionStorageFactory.asScoped(request).clear();
          recordLogout(context.security_plugin.logger, request, session);
          // TODO: need a default logout page
          const redirectUrl =
            authInfo.sso_logout_url || this.coreSetup.http.basePath.serverBasePath || '/';
          return response.redirected({
            headers: {
              location: redirectUrl,
            },
          });
        } catch (error) {
          context.security_plugin.logger.error(`SAML logout failed: ${error}`);
          return response.badRequest();
        }
      }
    );
  }
}
