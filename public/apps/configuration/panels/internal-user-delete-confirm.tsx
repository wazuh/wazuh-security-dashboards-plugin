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

import { EuiCheckbox, EuiLink, EuiSpacer, EuiText } from '@elastic/eui';
import React from 'react';
import { CoreStart } from 'opensearch-dashboards/public';
import { DataObject } from '../types';
import { isRoleMappingEditable, RoleMapping } from '../utils/internal-user-list-utils';
import { openWazuhRolesMapping } from '../utils/wazuh-role-mapping-utils';

interface DeleteUsersConfirmTextProps {
  application: CoreStart['application'];
  users: string[];
  // Undefined when they could not be read.
  roleMappings?: DataObject<RoleMapping>;
  removeMappings: boolean;
  onChangeRemoveMappings: (value: boolean) => void;
}

export function DeleteUsersConfirmText(props: DeleteUsersConfirmTextProps) {
  const rows = props.users.map((user) => ({
    user,
    roles: Object.entries(props.roleMappings || {}).filter(([, mapping]) =>
      mapping.users?.includes(user)
    ),
  }));
  const roles = rows.flatMap((row) => row.roles);
  const canRemove = roles.some(([, mapping]) => isRoleMappingEditable(mapping));
  const hasLocked = roles.some(([, mapping]) => !isRoleMappingEditable(mapping));

  return (
    <EuiText size="s">
      <p>Do you really want to delete the following users?</p>
      <ul>
        {rows.map((row) => (
          <li key={row.user}>
            <strong>{row.user}</strong>
            {props.roleMappings &&
              (row.roles.length
                ? `: mapped to ${row.roles
                    .map(([name, mapping]) =>
                      isRoleMappingEditable(mapping) ? name : `${name} (cannot be removed here)`
                    )
                    .join(', ')}`
                : ': not listed by name in any indexer role mapping')}
          </li>
        ))}
      </ul>
      {!props.roleMappings && (
        <p>
          The indexer role mappings could not be read. Deleting the users does not remove them from
          any role mapping.
        </p>
      )}
      {hasLocked && (
        <p>
          Mappings that are reserved, hidden, static or use <code>and_backend_roles</code> keep the
          users.
        </p>
      )}
      {canRemove && (
        <EuiCheckbox
          id="remove-role-mappings"
          data-test-subj="remove-role-mappings"
          label="Also remove these users from the indexer role mappings"
          checked={props.removeMappings}
          onChange={(e) => props.onChangeRemoveMappings(e.target.checked)}
        />
      )}
      <EuiSpacer size="m" />
      <p>
        Wazuh role mappings are not removed. They are managed separately in{' '}
        <EuiLink onClick={() => openWazuhRolesMapping(props.application)}>
          Server management &gt; API access control &gt; Roles mapping
        </EuiLink>
        .
      </p>
    </EuiText>
  );
}
