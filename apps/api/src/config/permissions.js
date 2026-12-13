export const ROLE_PERMISSIONS = {
  patient: ['appointments:read', 'appointments:write', 'services:read', 'dentists:read'],
  receptionist: [
    'appointments:read',
    'appointments:write',
    'appointments:manage',
    'services:read',
    'dentists:read',
    'users:read',
    'patients:notes:write',
  ],
  admin: [
    'appointments:read',
    'appointments:write',
    'appointments:manage',
    'services:read',
    'services:write',
    'dentists:read',
    'dentists:write',
    'users:read',
    'users:write',
    'patients:notes:write',
  ],
};

export function hasPermission(roles, permission) {
  return roles.some((role) => ROLE_PERMISSIONS[role]?.includes(permission));
}

export function isStaff(roles) {
  return roles.includes('admin') || roles.includes('receptionist');
}
