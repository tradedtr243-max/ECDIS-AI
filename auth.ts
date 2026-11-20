import crypto from "crypto";
import { cookies } from "next/headers";
import { db } from "@/db";
import { users, sessions, auditLogs, subscriptions } from "@/db/schema";
import { eq, and, gt } from "drizzle-orm";

export const SESSION_COOKIE_NAME = "ecdis_ai_session";
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type UserRole =
  | "owner"
  | "administrator"
  | "navigation_officer"
  | "viewer"
  | "custom";

export const ALL_PERMISSIONS = [
  {
    code: "navigation:view",
    module: "Navigation",
    descriptionEn: "View nautical chart, GPS position, AIS targets, and weather",
    descriptionAr: "عرض الخريطة الملاحية وموقع GPS وأهداف AIS والطقس",
  },
  {
    code: "voyage:manage",
    module: "Route Planning",
    descriptionEn: "Create, modify, verify, import, and export voyage routes & waypoints",
    descriptionAr: "إنشاء وتعديل والتحقق من مسارات الرحلات ونقاط الطريق",
  },
  {
    code: "charts:manage",
    module: "Nautical Charts",
    descriptionEn: "Download, cache offline, and update ENC hydrographic chart cells",
    descriptionAr: "تنزيل وتخزين وتحديث خلايا الخرائط الهيدروغرافية ENC",
  },
  {
    code: "alerts:acknowledge",
    module: "Safety Alerts",
    descriptionEn: "Acknowledge critical navigation and CPA/TCPA alarms",
    descriptionAr: "تأكيد الإنذارات الملاحية الحرجة وتنبيهات CPA/TCPA",
  },
  {
    code: "ai:query",
    module: "ECDIS.AI Assistant",
    descriptionEn: "Consult AI Maritime Decision Support and generate voyage reports",
    descriptionAr: "استشارة المساعد البحري الذكي وإصدار تقارير الرحلة",
  },
  {
    code: "users:manage",
    module: "Administration",
    descriptionEn: "Manage authorized users, roles, and account statuses",
    descriptionAr: "إدارة المستخدمين المصرح لهم والأدوار وحالة الحسابات",
  },
  {
    code: "system:configure",
    module: "Owner Control",
    descriptionEn: "Configure system settings, API integrations, subscriptions, and audit logs",
    descriptionAr: "ضبط إعدادات النظام والتكاملات والاشتراكات وسجلات التدقيق",
  },
] as const;

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, string[]> = {
  owner: ALL_PERMISSIONS.map((p) => p.code),
  administrator: [
    "navigation:view",
    "voyage:manage",
    "charts:manage",
    "alerts:acknowledge",
    "ai:query",
    "users:manage",
  ],
  navigation_officer: [
    "navigation:view",
    "voyage:manage",
    "charts:manage",
    "alerts:acknowledge",
    "ai:query",
  ],
  viewer: ["navigation:view"],
  custom: ["navigation:view"],
};

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .pbkdf2Sync(password, salt, 100000, 64, "sha512")
    .toString("hex");
  return `pbkdf2_sha512$100000$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  try {
    const parts = storedHash.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2_sha512") return false;
    const iterations = parseInt(parts[1], 10);
    const salt = parts[2];
    const originalHash = Buffer.from(parts[3], "hex");
    const candidateHash = crypto.pbkdf2Sync(
      password,
      salt,
      iterations,
      originalHash.length,
      "sha512"
    );
    return crypto.timingSafeEqual(originalHash, candidateHash);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function getEffectivePermissions(user: {
  role: string;
  isOwner: boolean;
  customPermissions?: string[] | null;
}): string[] {
  if (user.isOwner || user.role === "owner") {
    return ALL_PERMISSIONS.map((p) => p.code);
  }
  if (user.role === "custom") {
    return Array.from(
      new Set(["navigation:view", ...(user.customPermissions || [])])
    );
  }
  const roleKey = (user.role as UserRole) || "viewer";
  return ROLE_DEFAULT_PERMISSIONS[roleKey] || ["navigation:view"];
}

export function hasPermission(
  user: {
    role: string;
    isOwner: boolean;
    customPermissions?: string[] | null;
  },
  permissionCode: string
): boolean {
  if (user.isOwner || user.role === "owner") return true;
  const perms = getEffectivePermissions(user);
  return perms.includes(permissionCode);
}

export async function createSession(
  userId: number,
  ipAddress = "127.0.0.1",
  userAgent = "ECDIS-Bridge-Workstation"
): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.insert(sessions).values({
    userId,
    tokenHash,
    ipAddress,
    userAgent,
    expiresAt,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    secure: process.env.NODE_ENV === "production",
  });

  return rawToken;
}

export async function clearSession(): Promise<void> {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (rawToken) {
      const tokenHash = hashSessionToken(rawToken);
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    }
    cookieStore.delete(SESSION_COOKIE_NAME);
  } catch {
    // ignore cookie errors outside request context
  }
}

export async function getAuthenticatedUser() {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!rawToken) return null;

    const tokenHash = hashSessionToken(rawToken);
    const now = new Date();

    const sessionRows = await db
      .select()
      .from(sessions)
      .where(
        and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now))
      )
      .limit(1);

    if (sessionRows.length === 0) return null;

    const userRows = await db
      .select()
      .from(users)
      .where(eq(users.id, sessionRows[0].userId))
      .limit(1);

    if (userRows.length === 0) return null;
    const u = userRows[0];
    if (u.status !== "active") return null;

    const subRows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.userId, u.id))
      .limit(1);

    return {
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role as UserRole,
      isOwner: u.isOwner,
      status: u.status,
      preferredLanguage: (u.preferredLanguage as "en" | "ar") || "en",
      licenseNumber: u.licenseNumber,
      permissions: getEffectivePermissions(u),
      subscription: subRows[0] || null,
    };
  } catch {
    return null;
  }
}

export async function recordAuditLog(params: {
  userId?: number | null;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string;
  ipAddress?: string;
  severity?: "info" | "warning" | "critical";
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId ?? null,
      actorEmail: params.actorEmail,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId ?? null,
      ipAddress: params.ipAddress ?? "127.0.0.1",
      severity: params.severity ?? "info",
      detailsJson: params.details ?? {},
    });
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}
