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

// Wazuh: records the end of a dashboard session with its user and source
// address (ENS AUD.1M/SIEM, AUD.2). Only the user name is written: never the
// cookie nor the credentials it holds.

import { Request as HapiRequest } from '@hapi/hapi';
import { Logger } from '@osd/logging';
import {
  ensureRawRequest,
  OpenSearchDashboardsRequest,
} from '../../../../src/core/server/http/router';
import { SecuritySessionCookie } from '../session/security_cookie';

function sourceAddress(request: OpenSearchDashboardsRequest): string | undefined {
  return (ensureRawRequest(request) as HapiRequest).info?.remoteAddress;
}

/**
 * Records a logout. Call it from every logout route with the session read
 * before it is cleared; a missing session (no cookie, or one rejected as
 * expired or unreadable) writes nothing.
 */
export function recordLogout(
  logger: Logger,
  request: OpenSearchDashboardsRequest,
  session: SecuritySessionCookie | null | undefined
) {
  if (!session?.username) {
    return;
  }
  const address = sourceAddress(request);
  logger.info(`Logout succeeded for user [${session.username}] from [${address}]`, {
    event: { action: 'logout', outcome: 'success' },
    user: { name: session.username },
    source: { address },
  });
}

// Sessions whose expiry was already recorded, so that the parallel requests of
// a browser that carry the same expired cookie write one record.
// ponytail: per-process memory, reset at 1000 entries; a duplicate record after
// a reset or across dashboard instances is acceptable.
const recordedExpiries = new Set<string>();

/**
 * Records a session that expired. The cause depends on the auth type: the
 * inactivity timeout with keepalive on, the absolute `session.ttl` with
 * keepalive off, or the token expiry for SAML and JWT, so the record says
 * "expired" and carries the auth type. The server keeps no session state, so
 * the expiry is only seen when the next request of the browser carries the
 * expired cookie. The session storage rejects that cookie, but
 * hapi still exposes its decrypted value in the request state.
 */
export function recordSessionExpiry(
  logger: Logger,
  request: OpenSearchDashboardsRequest,
  cookieName: string
) {
  const state = (ensureRawRequest(request) as HapiRequest).state ?? {};
  const session: SecuritySessionCookie | undefined = state[cookieName];
  if (
    !session?.username ||
    session.isAnonymousAuth ||
    typeof session.expiryTime !== 'number' ||
    session.expiryTime >= Date.now()
  ) {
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
  const address = sourceAddress(request);
  const expiredAt = new Date(session.expiryTime).toISOString();
  logger.info(`Session expired at ${expiredAt} for user [${session.username}] from [${address}]`, {
    event: { action: 'session-expired', outcome: 'success', end: expiredAt },
    user: { name: session.username },
    source: { address },
    session: { auth_type: session.authType },
  });
}
