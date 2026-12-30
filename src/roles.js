export function createRoles(adminId) {
  const owner = (uid) => Number(uid) === Number(adminId);
  const actsAsAdmin = (uid, userRow) => owner(uid) && !userRow?.view_as_user;
  return { owner, actsAsAdmin };
}