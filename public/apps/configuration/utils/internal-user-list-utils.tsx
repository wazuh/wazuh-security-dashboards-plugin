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

import { map } from 'lodash';
import { HttpStart } from '../../../../../../src/core/public';
import { createRequestContextWithDataSourceId } from './request-utils';
import { API_ENDPOINT_INTERNALUSERS } from '../constants';
import { DataObject, InternalUser, ObjectsMessage, RoleMappingDetail } from '../types';
import { getResourceUrl } from './resource-utils';
import { fetchRoleMapping } from './role-list-utils';
import { updateRoleMapping } from './role-mapping-utils';

export interface InternalUsersListing extends InternalUser {
  username: string;
}

export function transformUserData(rawData: DataObject<InternalUser>): InternalUsersListing[] {
  return map(rawData, (value: InternalUser, key?: string) => ({
    username: key || '',
    attributes: value.attributes,
    backend_roles: value.backend_roles,
  }));
}

// Tries every user, so one failure does not stop the rest. Returns the users that were not deleted.
export async function requestDeleteUsers(http: HttpStart, users: string[], dataSourceId: string) {
  const failed: string[] = [];
  for (const user of users) {
    try {
      await createRequestContextWithDataSourceId(dataSourceId).httpDelete({
        http,
        url: getResourceUrl(API_ENDPOINT_INTERNALUSERS, user),
      });
    } catch (e) {
      console.error(e);
      failed.push(user);
    }
  }
  return failed;
}

export interface RoleMapping extends RoleMappingDetail {
  description?: string;
  and_backend_roles?: string[];
  reserved?: boolean;
  hidden?: boolean;
  static?: boolean;
}

// The API rejects changes to reserved, hidden and static mappings. The save route does not accept
// `and_backend_roles`, so saving a mapping that has them would drop them.
export function isRoleMappingEditable(mapping: RoleMapping) {
  return !(
    mapping.reserved ||
    mapping.hidden ||
    mapping.static ||
    mapping.and_backend_roles?.length
  );
}

export async function getRoleMappings(
  http: HttpStart,
  dataSourceId: string
): Promise<DataObject<RoleMapping>> {
  return (await fetchRoleMapping(http, dataSourceId)).data;
}

// Removes the users from every editable role mapping. Reads the mappings again, to not overwrite
// changes made while the confirmation was open. Returns the mappings that could not be saved.
export async function removeUsersFromRoleMappings(
  http: HttpStart,
  users: string[],
  dataSourceId: string
) {
  const mappings = await getRoleMappings(http, dataSourceId);
  const failed: Array<{ roleName: string; users: string[] }> = [];
  for (const [roleName, mapping] of Object.entries(mappings)) {
    const mapped = users.filter((user) => mapping.users?.includes(user));
    if (!mapped.length || !isRoleMappingEditable(mapping)) continue;
    try {
      await updateRoleMapping(
        http,
        roleName,
        {
          ...(mapping.description !== undefined && { description: mapping.description }),
          backend_roles: mapping.backend_roles,
          hosts: mapping.hosts,
          users: mapping.users.filter((user) => !users.includes(user)),
        } as RoleMapping,
        dataSourceId
      );
    } catch (e) {
      console.error(e);
      failed.push({ roleName, users: mapped });
    }
  }
  return failed;
}

export async function getUserListRaw(
  http: HttpStart,
  dataSourceId: string
): Promise<ObjectsMessage<InternalUser>> {
  return await createRequestContextWithDataSourceId(dataSourceId).httpGet<
    ObjectsMessage<InternalUser>
  >({ http, url: API_ENDPOINT_INTERNALUSERS });
}

export async function getUserList(
  http: HttpStart,
  dataSourceId: string
): Promise<InternalUsersListing[]> {
  const rawData = await getUserListRaw(http, dataSourceId);
  return transformUserData(rawData.data);
}

export async function fetchUserNameList(http: HttpStart, dataSourceId: string): Promise<string[]> {
  return Object.keys((await getUserListRaw(http, dataSourceId)).data);
}
