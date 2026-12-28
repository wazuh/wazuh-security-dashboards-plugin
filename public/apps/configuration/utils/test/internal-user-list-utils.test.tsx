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

import {
  fetchUserNameList,
  getUserList,
  removeUsersFromRoleMappings,
  requestDeleteUsers,
  transformUserData,
} from '../internal-user-list-utils';
// Import RequestContext

const mockedHttpGet = jest.fn().mockResolvedValue({ data: {} });
const mockedHttpPost = jest.fn();
const mockedHttpDelete = jest.fn();

jest.mock('../../utils/request-utils', () => ({
  createRequestContextWithDataSourceId: jest.fn(() => ({
    httpGet: mockedHttpGet,
    httpPost: mockedHttpPost,
    httpDelete: mockedHttpDelete,
  })),
}));

describe('Internal user list utils', () => {
  const userList = {
    attributes: { attribute1: 'value1', attribute2: 'value2' },
    backend_roles: ['backendRole1', 'backendRole2'],
  };

  it('transform user list', () => {
    const result = transformUserData({ user1: userList });
    const expectedUserList = [
      {
        username: 'user1',
        attributes: userList.attributes,
        backend_roles: userList.backend_roles,
      },
    ];
    expect(result).toEqual(expectedUserList);
  });

  it('getUserList calls httpGet with the correct parameters', async () => {
    const httpMock = {};

    const test = await getUserList(httpMock, 'test');

    expect(mockedHttpGet).toHaveBeenCalledWith({
      http: httpMock,
      url: '/api/v1/configuration/internalusers',
    });
    expect(test).toEqual([]);
  });

  it('fetchUserNameList calls httpGet with the correct parameters', async () => {
    const httpMock = {};

    const test = await fetchUserNameList(httpMock, '');

    expect(mockedHttpGet).toHaveBeenCalledWith({
      http: httpMock,
      url: '/api/v1/configuration/internalusers',
    });
    expect(test).toEqual([]);
  });

  it('requestDeleteUsers tries every user and returns the ones that failed', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});
    mockedHttpDelete.mockRejectedValueOnce(new Error());

    expect(await requestDeleteUsers({} as any, ['a', 'b'], '')).toEqual(['a']);
    expect(mockedHttpDelete).toHaveBeenCalledTimes(2);
  });

  it('removeUsersFromRoleMappings keeps the rest of each mapping and skips locked ones', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => {});
    const mapping = { users: ['a', 'keep'], backend_roles: ['br'], hosts: ['h'] };
    mockedHttpGet.mockResolvedValueOnce({
      data: {
        editable: { ...mapping, description: 'd', reserved: false, and_backend_roles: [] },
        failing: mapping,
        reserved: { ...mapping, reserved: true },
        hidden: { ...mapping, hidden: true },
        fixed: { ...mapping, static: true },
        anded: { ...mapping, and_backend_roles: ['x'] },
        other: { ...mapping, users: ['keep'] },
      },
    });
    mockedHttpPost.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error());

    const failed = await removeUsersFromRoleMappings({} as any, ['a'], '');

    expect(failed).toEqual([{ roleName: 'failing', users: ['a'] }]);
    expect(mockedHttpPost).toHaveBeenCalledTimes(2);
    expect(mockedHttpPost.mock.calls[0][0]).toEqual({
      http: {},
      url: '/api/v1/configuration/rolesmapping/editable',
      body: { description: 'd', users: ['keep'], backend_roles: ['br'], hosts: ['h'] },
    });
  });
});
