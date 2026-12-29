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

import { shallow } from 'enzyme';
import React from 'react';
import { toMountPoint } from '../../../../../../../src/plugins/opensearch_dashboards_react/public';
import { addUserNeedsWazuhRoleToast, openWazuhRolesMapping } from '../wazuh-role-mapping-utils';

jest.mock('../../../../../../../src/plugins/opensearch_dashboards_react/public', () => ({
  toMountPoint: jest.fn(),
}));

const getCoreStart = () => ({
  application: {
    getUrlForApp: jest.fn((appId: string, { path }: { path: string }) => `/app/${appId}${path}`),
    navigateToUrl: jest.fn(),
  },
  notifications: {
    toasts: { addSuccess: jest.fn().mockReturnValue({ id: '1' }), remove: jest.fn() },
  },
});

describe('Wazuh role mapping utils', () => {
  it('opens Roles mapping without a user', () => {
    const { application } = getCoreStart();

    openWazuhRolesMapping(application as any);

    expect(application.navigateToUrl).toHaveBeenCalledWith(
      '/app/security#/security?tab=roleMapping'
    );
  });

  it.each(['a&b', 'a#b', '100%', 'John Doe', 'a=b?c/d+e', 'josé 用户'])(
    'encodes the user name %s',
    (userName) => {
      const { application } = getCoreStart();

      openWazuhRolesMapping(application as any, userName);

      const url: string = application.navigateToUrl.mock.calls[0][0];
      const query = url.split('#/security?')[1];
      expect(url.split('#')).toHaveLength(2);
      expect(query).toBe(`tab=roleMapping&userName=${encodeURIComponent(userName)}`);
      expect(new URLSearchParams(query).get('userName')).toBe(userName);
    }
  );

  it('keeps the notice until dismissed and links to the new user', () => {
    const coreStart = getCoreStart();

    addUserNeedsWazuhRoleToast(coreStart as any, 'User created', 'a&b');

    expect(coreStart.notifications.toasts.addSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'User created', toastLifeTimeMs: 2 ** 31 - 1 })
    );
    const content = shallow(<div>{(toMountPoint as jest.Mock).mock.calls[0][0]}</div>);
    content.find('[data-test-subj="assign-wazuh-role"]').simulate('click');

    expect(coreStart.notifications.toasts.remove).toHaveBeenCalledWith({ id: '1' });
    expect(coreStart.application.navigateToUrl).toHaveBeenCalledWith(
      '/app/security#/security?tab=roleMapping&userName=a%26b'
    );
  });
});
