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

import { EuiCheckbox, EuiLink } from '@elastic/eui';
import { shallow } from 'enzyme';
import React from 'react';
import { DeleteUsersConfirmText } from '../internal-user-delete-confirm';

describe('DeleteUsersConfirmText', () => {
  const application = {
    navigateToUrl: jest.fn(),
    getUrlForApp: jest.fn((app: string, options: { path: string }) => `/app/${app}${options.path}`),
  };
  const mapping = { users: ['user_1'], backend_roles: [], hosts: [] };
  const render = (roleMappings?: any) =>
    shallow(
      <DeleteUsersConfirmText
        application={application as any}
        users={['user_1', 'user_2']}
        roleMappings={roleMappings}
        removeMappings={true}
        onChangeRemoveMappings={jest.fn()}
      />
    );

  it('names each user with its indexer roles and offers to remove them', () => {
    const component = render({ readall: mapping, locked: { ...mapping, reserved: true } });
    const items = component.find('li').map((item) => item.text());

    expect(items[0]).toBe('user_1: mapped to readall, locked (cannot be removed here)');
    expect(items[1]).toBe('user_2: not listed by name in any indexer role mapping');
    expect(component.find(EuiCheckbox).prop('checked')).toBe(true);
  });

  it('does not offer to remove mappings that cannot be edited', () => {
    const component = render({ locked: { ...mapping, reserved: true } });

    expect(component.find(EuiCheckbox)).toHaveLength(0);
  });

  it('says when the role mappings could not be read', () => {
    const component = render(undefined);

    expect(component.find('p').at(1).text()).toContain('could not be read');
    expect(component.find(EuiCheckbox)).toHaveLength(0);
  });

  it('links to the Wazuh roles mapping', () => {
    render({}).find(EuiLink).simulate('click');

    expect(application.navigateToUrl).toBeCalledWith('/app/security#/security?tab=roleMapping');
  });
});
