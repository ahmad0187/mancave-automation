export type Role = "owner" | "admin" | "manager" | "viewer";

export const ROLES: Role[] = ["owner", "admin", "manager", "viewer"];

export type Permission =
  | "dashboard:view"
  | "customers:view"
  | "customers:edit"
  | "customers:delete"
  | "imports:run"
  | "segments:edit"
  | "templates:edit"
  | "campaigns:view"
  | "campaigns:edit"
  | "campaigns:launch"
  | "analytics:view"
  | "settings:view"
  | "settings:edit"
  | "users:manage"
  | "audit:view"
  | "ai:use";

const viewer: Permission[] = ["dashboard:view", "customers:view", "campaigns:view", "analytics:view"];
const manager: Permission[] = [
  ...viewer,
  "customers:edit",
  "imports:run",
  "segments:edit",
  "templates:edit",
  "campaigns:edit",
  "ai:use",
];
const admin: Permission[] = [
  ...manager,
  "customers:delete",
  "campaigns:launch",
  "settings:view",
  "settings:edit",
  "audit:view",
];
const owner: Permission[] = [...admin, "users:manage"];

const MATRIX: Record<Role, Set<Permission>> = {
  owner: new Set(owner),
  admin: new Set(admin),
  manager: new Set(manager),
  viewer: new Set(viewer),
};

export function can(role: Role | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role]?.has(permission) ?? false;
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Administrator",
  manager: "Campaign manager",
  viewer: "Viewer",
};
