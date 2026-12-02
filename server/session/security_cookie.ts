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

import { Logger, SessionStorageCookieOptions } from '../../../../src/core/server';
import { SecurityPluginConfigType } from '..';

export interface SecuritySessionCookie {
  // security_authentication
  username?: string;
  credentials?: any;
  authType?: string;
  assignAuthHeader?: boolean;
  isAnonymousAuth?: boolean;
  expiryTime?: number;
  additionalAuthHeaders?: any;

  // security_storage
  tenant?: any;

  // for oidc auth workflow
  oidc?: {
    state?: string;
    nextUrl?: string;
    redirectHash?: boolean;
  };

  // for Saml auth workflow
  saml?: {
    requestId?: string;
    nextUrl?: string;
    redirectHash?: boolean;
  };
}

// Wazuh: resolved once during plugin setup from the actual listener protocol.
// See the `secure` setting in server/index.ts for why the default is derived.
let derivedCookieSecure = false;

// Wazuh: called from the plugin setup, before any request is served.
export function setDerivedCookieSecure(isTlsListener: boolean): void {
  derivedCookieSecure = isTlsListener;
}

// Wazuh: single source of truth for the cookie Secure flag. An explicit
// `opensearch_security.cookie.secure` wins; otherwise the listener decides.
export function isCookieSecure(config: SecurityPluginConfigType): boolean {
  return config.cookie.secure ?? derivedCookieSecure;
}

// Wazuh: sessions whose expiry was already recorded, so that the parallel
// requests of a browser that carry the same expired cookie write one record.
// ponytail: per-process memory, reset at 1000 entries; a duplicate record after
// a reset or across dashboard instances is acceptable.
const recordedExpiries = new Set<string>();

// Wazuh: record the end of a session by inactivity with its user (ENS AUD.1M).
// The server keeps no session state, so the expiry is only seen on the next
// request of the browser that holds the cookie.
function recordSessionExpiry(logger: Logger | undefined, session: SecuritySessionCookie) {
  if (!logger || !session.username || session.isAnonymousAuth) {
    return;
  }
  const key = `${session.username}:${session.expiryTime}`;
  if (recordedExpiries.has(key)) {
    return;
  }
  if (recordedExpiries.size >= 1000) {
    recordedExpiries.clear();
  }
  recordedExpiries.add(key);
  const expiredAt = new Date(session.expiryTime!).toISOString();
  logger.info(`Session expired by inactivity at ${expiredAt} for user [${session.username}]`, {
    event: { action: 'session-expired', outcome: 'success', end: expiredAt },
    user: { name: session.username },
  });
}

export function getSecurityCookieOptions(
  config: SecurityPluginConfigType,
  logger?: Logger
): SessionStorageCookieOptions<SecuritySessionCookie> {
  return {
    name: config.cookie.name,
    encryptionKey: config.cookie.password,
    validate: (sessionStorage: SecuritySessionCookie | SecuritySessionCookie[]) => {
      sessionStorage = sessionStorage as SecuritySessionCookie;
      if (sessionStorage === undefined) {
        return { isValid: false, path: '/' };
      }

      // TODO: with setting redirect attributes to support OIDC and SAML,
      //       we need to do additional cookie validation in AuthenticationHandlers.
      // if SAML fields present
      if (sessionStorage.saml && sessionStorage.saml.requestId) {
        return { isValid: true, path: '/' };
      }

      // if OIDC fields present
      if (sessionStorage.oidc) {
        return { isValid: true, path: '/' };
      }

      if (sessionStorage.expiryTime === undefined) {
        return { isValid: false, path: '/' };
      }
      if (sessionStorage.expiryTime < Date.now()) {
        recordSessionExpiry(logger, sessionStorage);
        return { isValid: false, path: '/' };
      }
      return { isValid: true, path: '/' };
    },
    isSecure: isCookieSecure(config), // Wazuh
    sameSite: config.cookie.isSameSite || undefined,
  };
}

export function clearOldVersionCookieValue(config: SecurityPluginConfigType): string {
  // Wazuh: isCookieSecure() instead of config.cookie.secure
  if (isCookieSecure(config)) {
    return 'security_authentication=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; HttpOnly; Path=/';
  } else {
    return 'security_authentication=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Path=/';
  }
}
