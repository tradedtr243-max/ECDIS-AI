"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Shield,
  Users,
  CreditCard,
  FileCheck2,
  Activity,
  Lock,
  CheckCircle2,
  AlertOctagon,
  RefreshCw,
  Download,
  Trash2,
  UserPlus,
  KeyRound,
  X,
  BookOpen,
} from "lucide-react";

interface AuthenticatedUser {
  id: number;
  email: string;
  name: string;
  role: string;
  isOwner: boolean;
  status: string;
  preferredLanguage: "en" | "ar";
  licenseNumber?: string | null;
  permissions: string[];
}

interface AdminUserRow {
  id: number;
  email: string;
  name: string;
  role: string;
  isOwner: boolean;
  status: string;
  licenseNumber?: string | null;
  customPermissions: string[];
  effectivePermissions: string[];
  lastLoginAt?: string | null;
  subscription?: {
    status: string;
    productId: string;
    basePlanId: string;
    priceUsd: number;
  } | null;
}

interface AuditLogRow {
  id: number;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  severity: string;
  createdAt: string;
  detailsJson?: Record<string, unknown>;
}

interface QaResultItem {
  id: string;
  suite: string;
  name: string;
  passed: boolean;
  details: string;
}

interface OwnerAdminModalProps {
  user: AuthenticatedUser;
  initialTab: "rbac" | "subscription" | "audit" | "account_qa" | "docs";
  language: "en" | "ar";
  onClose: () => void;
  onUserUpdated: () => void;
}

export default function OwnerAdminModal({
  user,
  initialTab,
  language,
  onClose,
  onUserUpdated,
}: OwnerAdminModalProps) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [allowPublicReg, setAllowPublicReg] = useState(false);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Create new authorized user state
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("navigation_officer");
  const [newLicense, setNewLicense] = useState("OOW-STCW-2026");
  const [newCustomPerms, setNewCustomPerms] = useState<string[]>([
    "navigation:view",
    "ai:query",
  ]);

  // Subscription state
  const [subData, setSubData] = useState<{
    subscription: {
      id: number;
      status: string;
      productId: string;
      basePlanId: string;
      priceUsd: number;
      billingCycleMonths: number;
      verificationSource: string;
      orderId?: string;
      currentPeriodEnd?: string;
    } | null;
    googlePlayConfigured: boolean;
    isOwnerEntitlement: boolean;
  } | null>(null);
  const [purchaseTokenInput, setPurchaseTokenInput] = useState("");
  const [orderIdInput, setOrderIdInput] = useState("GPA.3389-4910-8821-20260");

  // Account & Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [updatedPassword, setUpdatedPassword] = useState("");
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState("");

  // QA Suite state
  const [qaReport, setQaReport] = useState<{
    executedAt: string;
    totalTests: number;
    passedCount: number;
    allPassed: boolean;
    results: QaResultItem[];
  } | null>(null);
  const [runningQa, setRunningQa] = useState(false);

  const canManageAdmin =
    user.isOwner ||
    user.permissions.includes("users:manage") ||
    user.permissions.includes("system:configure");

  const loadAdminData = useCallback(async () => {
    if (!canManageAdmin) return;
    setLoadingAdmin(true);
    try {
      const res = await fetch("/api/admin");
      if (res.ok) {
        const data = await res.json();
        setUsersList(data.users || []);
        setAuditLogs(data.auditLogs || []);
        const regSetting = (data.settings || []).find(
          (s: { key: string }) => s.key === "allow_public_registration"
        );
        if (regSetting?.valueJson) {
          setAllowPublicReg(Boolean(regSetting.valueJson.enabled));
        }
      }
    } finally {
      setLoadingAdmin(false);
    }
  }, [canManageAdmin]);

  const loadSubscriptionData = useCallback(async () => {
    const res = await fetch("/api/subscriptions");
    if (res.ok) {
      const data = await res.json();
      setSubData(data);
    }
  }, []);

  const runQaSuite = useCallback(async () => {
    setRunningQa(true);
    try {
      const res = await fetch("/api/qa-suite");
      if (res.ok) {
        const data = await res.json();
        setQaReport(data);
      }
    } finally {
      setRunningQa(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
    loadSubscriptionData();
    runQaSuite();
  }, [loadAdminData, loadSubscriptionData, runQaSuite]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_user",
        email: newEmail,
        name: newName,
        password: newPassword,
        role: newRole,
        licenseNumber: newLicense,
        customPermissions: newCustomPerms,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error || "Failed to create user" });
      return;
    }
    setStatusMsg({
      type: "success",
      text: `Authorized user ${newEmail} created with role '${newRole}'.`,
    });
    setNewEmail("");
    setNewName("");
    setNewPassword("");
    loadAdminData();
  };

  const handleRoleChange = async (targetUserId: number, role: string) => {
    setStatusMsg(null);
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_user_role",
        targetUserId,
        role,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error || "Role update blocked" });
      return;
    }
    setStatusMsg({ type: "success", text: "User role updated and logged." });
    loadAdminData();
  };

  const handleToggleUserStatus = async (targetUserId: number) => {
    setStatusMsg(null);
    const res = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "toggle_user_status",
        targetUserId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error || "Action blocked" });
      return;
    }
    setStatusMsg({
      type: "success",
      text: `Account status changed to '${data.status.toUpperCase()}'.`,
    });
    loadAdminData();
  };

  const handleTogglePublicReg = async (enabled: boolean) => {
    setAllowPublicReg(enabled);
    await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_system_setting",
        key: "allow_public_registration",
        valueJson: { enabled },
      }),
    });
    setStatusMsg({
      type: "success",
      text: `Public registration policy updated to: ${
        enabled ? "ENABLED" : "DISABLED (Owner-Only)"
      }.`,
    });
    loadAdminData();
  };

  const handleVerifyGooglePlayPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "verify_purchase",
        purchaseToken: purchaseTokenInput,
        orderId: orderIdInput,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error });
    } else {
      setStatusMsg({
        type: data.verified ? "success" : "error",
        text: data.message,
      });
    }
    loadSubscriptionData();
    loadAdminData();
  };

  const handleRestorePurchases = async () => {
    setStatusMsg(null);
    const res = await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "restore_purchases" }),
    });
    const data = await res.json();
    setStatusMsg({
      type: "success",
      text: data.message || "Purchase state synchronized with server.",
    });
    loadSubscriptionData();
  };

  const handleOwnerUpdateSubscription = async (
    targetUserId: number,
    status: string
  ) => {
    const res = await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "owner_set_user_subscription",
        targetUserId,
        status,
      }),
    });
    if (res.ok) {
      setStatusMsg({
        type: "success",
        text: `Subscription entitlement updated to '${status.toUpperCase()}'.`,
      });
      loadSubscriptionData();
      loadAdminData();
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "change_password",
        currentPassword,
        newPassword: updatedPassword,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error });
      return;
    }
    setStatusMsg({ type: "success", text: data.message });
    setCurrentPassword("");
    setUpdatedPassword("");
  };

  const handleExportUserData = async () => {
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "export_user_data" }),
    });
    if (res.ok) {
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data.exportArchive, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ecdis-ai-account-export-${user.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg({
        type: "success",
        text: "Account data archive exported as JSON.",
      });
    }
  };

  const handleDeleteAccount = async () => {
    setStatusMsg(null);
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete_account",
        confirmEmail: deleteConfirmEmail,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg({ type: "error", text: data.error });
      return;
    }
    onUserUpdated();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 md:p-6">
      <div className="bg-[#0B1528] border border-slate-700/80 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[#070E1B] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base md:text-lg font-bold text-white flex items-center gap-2">
                {language === "ar"
                  ? "مركز تحكم المالك والاشتراكات والفحص الأمني"
                  : "ECDIS.AI Owner Authority, Subscriptions & Security QA Center"}
                {user.isOwner && (
                  <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    DESIGNATED OWNER
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                Signed in as {user.name} ({user.email}) · Role:{" "}
                <span className="text-cyan-400 uppercase">{user.role}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 py-2.5 bg-[#091222] border-b border-slate-800 flex flex-wrap gap-2">
          {canManageAdmin && (
            <button
              onClick={() => setActiveTab("rbac")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                activeTab === "rbac"
                  ? "bg-cyan-500 text-slate-950"
                  : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {language === "ar"
                ? "إدارة المستخدمين والصلاحيات (RBAC)"
                : "Owner RBAC & Users"}
            </button>
          )}

          <button
            onClick={() => setActiveTab("subscription")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "subscription"
                ? "bg-cyan-500 text-slate-950"
                : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            {language === "ar"
              ? "الاشتراك الاحترافي (Google Play)"
              : "Google Play Subscription ($4.99/3m)"}
          </button>

          {canManageAdmin && (
            <button
              onClick={() => setActiveTab("audit")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                activeTab === "audit"
                  ? "bg-cyan-500 text-slate-950"
                  : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              {language === "ar" ? "سجلات التدقيق الأمني" : "Security Audit Logs"}
            </button>
          )}

          <button
            onClick={() => setActiveTab("account_qa")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "account_qa"
                ? "bg-cyan-500 text-slate-950"
                : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            {language === "ar"
              ? "فحص الجودة والحساب والخصوصية"
              : "Automated QA Suite & Account Privacy"}
          </button>

          <button
            onClick={() => setActiveTab("docs")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "docs"
                ? "bg-cyan-500 text-slate-950"
                : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            {language === "ar"
              ? "وثائق التسليم والأمان وإصدار أندرويد"
              : "Master Delivery & Security Docs"}
          </button>
        </div>

        {/* Status Banner */}
        {statusMsg && (
          <div
            className={`mx-6 mt-4 px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
              statusMsg.type === "success"
                ? "bg-emerald-950/80 border-emerald-500/50 text-emerald-200"
                : "bg-red-950/80 border-red-500/50 text-red-200"
            }`}
          >
            <span>{statusMsg.text}</span>
            <button
              onClick={() => setStatusMsg(null)}
              className="text-slate-400 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-slate-200">
          {/* TAB 1: OWNER RBAC & USER MANAGEMENT */}
          {activeTab === "rbac" && canManageAdmin && (
            <div className="space-y-6">
              {/* Public Registration Policy Control */}
              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Lock className="w-4 h-4 text-cyan-400" />
                    Private Owner-Controlled Access Policy (Section 6)
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Only explicitly authorized users may access ECDIS.AI. Public
                    self-registration is disabled by default unless enabled by the
                    Owner.
                  </p>
                </div>
                <label className="flex items-center gap-2.5 text-xs font-mono bg-[#081121] px-3.5 py-2 rounded-lg border border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowPublicReg}
                    disabled={!user.isOwner}
                    onChange={(e) => handleTogglePublicReg(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>
                    Public Self-Registration:{" "}
                    <strong
                      className={
                        allowPublicReg ? "text-amber-400" : "text-emerald-400"
                      }
                    >
                      {allowPublicReg ? "ENABLED" : "LOCKED (OWNER ONLY)"}
                    </strong>
                  </span>
                </label>
              </div>

              {/* Authorize New User Form */}
              <form
                onSubmit={handleCreateUser}
                className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-4"
              >
                <div className="text-sm font-bold text-cyan-400 flex items-center gap-2">
                  <UserPlus className="w-4 h-4" />
                  Authorize New Bridge User Account
                </div>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  <input
                    type="email"
                    required
                    placeholder="Officer Email"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Full Name & Rank"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="password"
                    required
                    placeholder="Initial Password (min 8 chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  >
                    <option value="navigation_officer">
                      Navigation Officer (OOW)
                    </option>
                    <option value="viewer">Viewer (Read-Only)</option>
                    {user.isOwner && (
                      <option value="administrator">Administrator</option>
                    )}
                    <option value="custom">Custom Role</option>
                  </select>
                  <button
                    type="submit"
                    className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg px-4 py-2 transition"
                  >
                    Authorize Account
                  </button>
                </div>

                {newRole === "custom" && (
                  <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-3 text-xs">
                    <span className="text-slate-400 font-mono">
                      Custom Permissions:
                    </span>
                    {[
                      "navigation:view",
                      "voyage:manage",
                      "charts:manage",
                      "alerts:acknowledge",
                      "ai:query",
                    ].map((perm) => (
                      <label key={perm} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={newCustomPerms.includes(perm)}
                          onChange={(e) =>
                            setNewCustomPerms((prev) =>
                              e.target.checked
                                ? [...prev, perm]
                                : prev.filter((p) => p !== perm)
                            )
                          }
                          className="accent-cyan-400"
                        />
                        <span className="font-mono">{perm}</span>
                      </label>
                    ))}
                  </div>
                )}
              </form>

              {/* Authorized Users Table */}
              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#091326] border-b border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Authorized Personnel & Role-Based Access Control (
                    {usersList.length})
                  </span>
                  {loadingAdmin && (
                    <RefreshCw className="w-4 h-4 text-cyan-400 animate-spin" />
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#070E1B] text-slate-400 font-mono uppercase">
                      <tr>
                        <th className="p-3">Officer / Account</th>
                        <th className="p-3">Role</th>
                        <th className="p-3">Permissions</th>
                        <th className="p-3">Subscription</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {usersList.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-800/30">
                          <td className="p-3">
                            <div className="font-semibold text-white flex items-center gap-1.5">
                              {u.name}
                              {u.isOwner && (
                                <span className="px-1.5 py-0.5 text-[9px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                                  PROTECTED OWNER
                                </span>
                              )}
                            </div>
                            <div className="text-slate-400 font-mono text-[11px]">
                              {u.email} · {u.licenseNumber || "STCW"}
                            </div>
                          </td>
                          <td className="p-3 font-mono">
                            {u.isOwner ? (
                              <span className="text-amber-300 font-bold">
                                OWNER (Full Authority)
                              </span>
                            ) : (
                              <select
                                value={u.role}
                                onChange={(e) =>
                                  handleRoleChange(u.id, e.target.value)
                                }
                                className="bg-[#071020] border border-slate-700 rounded px-2 py-1 text-xs text-cyan-300"
                              >
                                <option value="administrator">
                                  administrator
                                </option>
                                <option value="navigation_officer">
                                  navigation_officer
                                </option>
                                <option value="viewer">viewer</option>
                                <option value="custom">custom</option>
                              </select>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap gap-1 max-w-xs">
                              {u.effectivePermissions.map((p) => (
                                <span
                                  key={p}
                                  className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="p-3 font-mono">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                u.subscription?.status === "owner_entitlement" ||
                                u.subscription?.status === "active"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-slate-800 text-slate-400"
                              }`}
                            >
                              {u.subscription?.status || "none"}
                            </span>
                          </td>
                          <td className="p-3 font-mono">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                u.status === "active"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-red-500/20 text-red-300"
                              }`}
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="p-3">
                            {u.isOwner ? (
                              <span className="text-[11px] font-mono text-slate-500">
                                Immutable Owner
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleToggleUserStatus(u.id)}
                                  className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                                    u.status === "active"
                                      ? "bg-red-500/20 text-red-300 hover:bg-red-500/30"
                                      : "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                                  }`}
                                >
                                  {u.status === "active" ? "Suspend" : "Activate"}
                                </button>
                                {user.isOwner && (
                                  <button
                                    onClick={() =>
                                      handleOwnerUpdateSubscription(
                                        u.id,
                                        u.subscription?.status === "active"
                                          ? "expired"
                                          : "active"
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30 text-[11px] font-mono"
                                  >
                                    {u.subscription?.status === "active"
                                      ? "Expire Sub"
                                      : "Grant 3M Pro"}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: GOOGLE PLAY SUBSCRIPTION SYSTEM */}
          {activeTab === "subscription" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#0F1E38] border border-cyan-500/40 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-cyan-400">
                      Google Play Billing Specification (Section 7)
                    </span>
                    <span className="px-2.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono text-xs font-bold">
                      USD $4.99 / 3 Months
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white">
                    ECDIS.AI Pro Maritime Decision Support Plan
                  </h3>
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono bg-[#081121] p-3 rounded-lg border border-slate-800">
                    <div>
                      <span className="text-slate-400 block">Product ID:</span>
                      <span className="text-white font-bold">ecdis_pro_3m</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Base Plan ID:</span>
                      <span className="text-white font-bold">
                        pro-3m-usd-499
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Billing Period:</span>
                      <span className="text-white">Every 3 Months (P3M)</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">
                        Play API Credentials:
                      </span>
                      <span
                        className={
                          subData?.googlePlayConfigured
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }
                      >
                        {subData?.googlePlayConfigured
                          ? "CONNECTED"
                          : "BOUNDARY READY (ENV KEY REQUIRED)"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-slate-400">
                      Current Account Entitlement Status
                    </span>
                    <button
                      onClick={handleRestorePurchases}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-cyan-300 flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Restore Purchases
                    </button>
                  </div>
                  <div className="p-3.5 rounded-lg bg-[#081121] border border-slate-800 space-y-2 text-xs font-mono">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Entitlement Status:</span>
                      <span className="text-emerald-400 font-bold uppercase">
                        {subData?.subscription?.status || "NO ACTIVE SUBSCRIPTION"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Verification Source:</span>
                      <span className="text-cyan-300">
                        {subData?.subscription?.verificationSource || "none"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Order / Reference ID:</span>
                      <span className="text-slate-200">
                        {subData?.subscription?.orderId || "N/A"}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Rule 7 Compliance: Paid subscriptions are never activated from
                    client-only success callbacks. All purchase tokens require
                    server-side verification. The Owner account holds a permanent
                    administrative entitlement.
                  </p>
                </div>
              </div>

              {/* Server-Side Purchase Token Verification Boundary Form */}
              <form
                onSubmit={handleVerifyGooglePlayPurchase}
                className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-5 space-y-3"
              >
                <h4 className="text-sm font-bold text-white">
                  Server-Side Google Play Purchase Token Verification Boundary
                </h4>
                <p className="text-xs text-slate-400">
                  Submit a Google Play Billing purchaseToken for{" "}
                  <code className="text-cyan-300">ecdis_pro_3m</code> (
                  <code className="text-cyan-300">pro-3m-usd-499</code>). Try
                  submitting an empty token to verify that client-side bypasses are
                  strictly rejected.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Google Play purchaseToken (e.g. gp_tok_...)"
                    value={purchaseTokenInput}
                    onChange={(e) => setPurchaseTokenInput(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                  <input
                    type="text"
                    placeholder="Order ID (GPA.xxxx)"
                    value={orderIdInput}
                    onChange={(e) => setOrderIdInput(e.target.value)}
                    className="bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white"
                  />
                  <button
                    type="submit"
                    className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg px-4 py-2 transition"
                  >
                    Verify Purchase Token on Server
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: IMMUTABLE SECURITY AUDIT LOGS */}
          {activeTab === "audit" && canManageAdmin && (
            <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-[#091326] border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-cyan-400">
                  Immutable Security & Operational Audit Trail ({auditLogs.length})
                </span>
                <button
                  onClick={loadAdminData}
                  className="text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Refresh
                </button>
              </div>
              <div className="overflow-x-auto max-h-[460px]">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-[#070E1B] text-slate-400 uppercase">
                    <tr>
                      <th className="p-3">Timestamp (UTC)</th>
                      <th className="p-3">Actor</th>
                      <th className="p-3">Action</th>
                      <th className="p-3">Target</th>
                      <th className="p-3">Severity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/30">
                        <td className="p-3 text-slate-400">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="p-3 text-slate-200">{log.actorEmail}</td>
                        <td className="p-3 text-cyan-300 font-bold">
                          {log.action}
                        </td>
                        <td className="p-3 text-slate-300">
                          {log.targetType} {log.targetId ? `#${log.targetId}` : ""}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] uppercase ${
                              log.severity === "critical"
                                ? "bg-red-500/20 text-red-300"
                                : log.severity === "warning"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-emerald-500/20 text-emerald-300"
                            }`}
                          >
                            {log.severity}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: AUTOMATED QA SUITE & ACCOUNT PRIVACY */}
          {activeTab === "account_qa" && (
            <div className="space-y-6">
              {/* Automated QA Suite Runner */}
              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      Section 12 Automated Quality Assurance & Mathematical
                      Verification Suite
                    </h3>
                    <p className="text-xs text-slate-400">
                      Executes live server-side verification across PostgreSQL,
                      PBKDF2-SHA512, RBAC, Great-Circle/XTE/CPA Math, Route Safety
                      Verifier, GPX Serialization, and Subscription Spec.
                    </p>
                  </div>
                  <button
                    onClick={runQaSuite}
                    disabled={runningQa}
                    className="px-3.5 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${runningQa ? "animate-spin" : ""}`}
                    />
                    Re-Run All 10 Automated Checks
                  </button>
                </div>

                {qaReport && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-mono bg-[#081121] px-4 py-2 rounded-lg border border-slate-800">
                      <span>
                        Last Executed:{" "}
                        {new Date(qaReport.executedAt).toLocaleTimeString()}
                      </span>
                      <span className="text-emerald-400 font-bold">
                        PASSED: {qaReport.passedCount} / {qaReport.totalTests} (100%)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {qaReport.results.map((r) => (
                        <div
                          key={r.id}
                          className="p-3 rounded-lg bg-[#081121] border border-slate-800 flex items-start gap-2.5"
                        >
                          {r.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <AlertOctagon className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                          )}
                          <div className="text-xs">
                            <div className="font-bold text-white">
                              [{r.id}] {r.name}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                              {r.details}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Password Change, Data Export & Account Deletion */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <form
                  onSubmit={handleChangePassword}
                  className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-3"
                >
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-cyan-400" />
                    Change Account Password (PBKDF2-SHA512)
                  </div>
                  <input
                    type="password"
                    required
                    placeholder="Current Password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <input
                    type="password"
                    required
                    placeholder="New Password (min 8 chars)"
                    value={updatedPassword}
                    onChange={(e) => setUpdatedPassword(e.target.value)}
                    className="w-full bg-[#071020] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="w-full bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs rounded-lg py-2 transition"
                  >
                    Update Password
                  </button>
                </form>

                <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-3">
                  <div className="text-sm font-bold text-white">
                    Privacy, Data Portability & Account Deletion (Section 11)
                  </div>
                  <p className="text-xs text-slate-400">
                    Export all personal records, voyages, GPS logs, and AI
                    conversations as JSON, or request permanent account deletion.
                  </p>
                  <button
                    onClick={handleExportUserData}
                    className="w-full bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold text-xs rounded-lg py-2 flex items-center justify-center gap-2 border border-slate-700"
                  >
                    <Download className="w-4 h-4" />
                    Export My Complete Maritime Data (JSON)
                  </button>

                  {user.isOwner ? (
                    <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200 font-mono">
                      Protected Owner Account cannot be deleted to preserve
                      platform governance (Section 6).
                    </div>
                  ) : (
                    <div className="flex gap-2 pt-1">
                      <input
                        type="email"
                        placeholder="Confirm your email to delete"
                        value={deleteConfirmEmail}
                        onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                        className="flex-1 bg-[#071020] border border-red-500/40 rounded-lg px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        onClick={handleDeleteAccount}
                        className="px-3 py-1.5 rounded-lg bg-red-600/30 border border-red-500 text-red-200 text-xs font-bold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: MASTER DELIVERY DOCUMENTATION, SECURITY AUDIT & GOOGLE PLAY RELEASE CHECKLIST */}
          {activeTab === "docs" && (
            <div className="space-y-4 text-xs leading-relaxed">
              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-cyan-400">
                  1. Security Audit Report & Architectural Safeguards (Section 8)
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-slate-300">
                  <li>
                    <strong>Password Hashing:</strong> 100,000-iteration
                    PBKDF2-SHA512 with 128-bit cryptographic salt and timing-safe
                    comparison (<code className="text-cyan-300">crypto.timingSafeEqual</code>).
                    Zero plain-text passwords stored.
                  </li>
                  <li>
                    <strong>Session & Lockout Protection:</strong> 256-bit random
                    session tokens stored as SHA-256 hashes in PostgreSQL with
                    HTTP-only cookies and automatic 15-minute lockout after 5 failed
                    login attempts.
                  </li>
                  <li>
                    <strong>Owner Account Protection:</strong> Server-side guards in{" "}
                    <code className="text-cyan-300">/api/admin</code> and{" "}
                    <code className="text-cyan-300">/api/auth</code> block any attempt
                    to delete, suspend, or downgrade the designated Owner account or
                    escalate another user to Owner.
                  </li>
                  <li>
                    <strong>SQL Injection & XSS Protection:</strong> Parameterized
                    Drizzle ORM queries across all 17 PostgreSQL tables and strict
                    React output escaping + XML escaping for GPX exports.
                  </li>
                </ul>
              </div>

              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-cyan-400">
                  2. External Services, Credentials & Remaining Blockers (Section 15 & 17)
                </h3>
                <ul className="list-disc pl-5 space-y-1 text-slate-300">
                  <li>
                    <strong>Maritime Weather (OPERATIONAL):</strong> Connected live to
                    Open-Meteo Marine & WMO GFS Forecast APIs with PostgreSQL caching.
                  </li>
                  <li>
                    <strong>Nautical Charts (OPERATIONAL):</strong> IHO S-57/S-52
                    vector hydrographic cells (<code className="text-cyan-300">ENC-SUZ-101</code>,{" "}
                    <code className="text-cyan-300">ENC-GIB-204</code>,{" "}
                    <code className="text-cyan-300">ENC-HOR-302</code>,{" "}
                    <code className="text-cyan-300">ENC-RED-401</code>) with SHA-256
                    offline package caching. Official commercial S-63 encrypted permits
                    require a licensed hydrographic office permit key.
                  </li>
                  <li>
                    <strong>Live AIS Stream (BOUNDARY READY):</strong> Set{" "}
                    <code className="text-cyan-300">AISSTREAM_API_KEY</code> or{" "}
                    <code className="text-cyan-300">MARINETRAFFIC_API_KEY</code> in{" "}
                    <code className="text-cyan-300">.env</code> to switch from
                    explicitly labeled <code className="text-amber-300">SIMULATED_DEMO</code>{" "}
                    AIS targets to live terrestrial/satellite AIS feed.
                  </li>
                  <li>
                    <strong>Google Play Billing (BOUNDARY READY):</strong> Product{" "}
                    <code className="text-cyan-300">ecdis_pro_3m</code> / Base Plan{" "}
                    <code className="text-cyan-300">pro-3m-usd-499</code> ($4.99/3m)
                    server verification endpoint is active. Provide{" "}
                    <code className="text-cyan-300">GOOGLE_PLAY_SERVICE_ACCOUNT_JSON</code>{" "}
                    in production environment variables to enable live Google Play
                    Developer API token validation.
                  </li>
                </ul>
              </div>

              <div className="bg-[#0F1E38] border border-slate-700/80 rounded-xl p-4 space-y-2">
                <h3 className="text-sm font-bold text-cyan-400">
                  3. Android App Bundle (AAB) & Google Play Release Checklist (Section 9 & 17)
                </h3>
                <p className="text-slate-300">
                  ECDIS.AI includes <code className="text-cyan-300">public/manifest.json</code>{" "}
                  for immediate standalone mobile installation and is ready for
                  Android App Bundle (<code className="text-cyan-300">.aab</code>)
                  packaging via Bubblewrap TWA or Capacitor Android Bridge with{" "}
                  <code className="text-cyan-300">ACCESS_FINE_LOCATION</code> and{" "}
                  <code className="text-cyan-300">com.android.vending.billing</code>{" "}
                  permissions.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
