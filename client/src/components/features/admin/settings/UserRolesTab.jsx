import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "react-hot-toast";
import { FaPlus, FaUserPlus } from "react-icons/fa";
import { FiEdit2, FiTrash2 } from "react-icons/fi";
import { API_BASE_URL } from "../../../../redux/config";
import { useGetMeQuery } from "../../../../redux/services/api";
import { hasRolePermission, isSuperAdmin } from "../../../../utils/roleAccess";
import { getAccessToken } from "../../../../utils/tokenRefresh";
import { AdminTabs, EmptyState, LoadError, StatusBadge, adminButton, adminCard, adminField, pkDate, pkDateTime, useConfirm } from "../AdminUI";
import InviteUserModal from "./InviteUserModal";
import RoleForm from "./RoleForm";

const call = async (method, url, data) => (await axios({
  method, url: `${API_BASE_URL}${url}`, data, withCredentials: true, headers: { Authorization: `Bearer ${getAccessToken()}` },
})).data;
const problem = (error, fallback) => toast.error(error.response?.data?.message || fallback);
/** Old role names were saved with "&" written as a code, sometimes many times over. */
const clean = (text) => typeof text === "string" ? text.replace(/&(?:amp;)+/g, "&") : text;
const small = `${adminButton.secondary} !px-3`;

const UserRolesTab = () => {
  const { data: me } = useGetMeQuery();
  const [section, setSection] = useState("staff");
  const [data, setData] = useState({ staff: [], roles: [], invites: [] });
  const [state, setState] = useState({ loading: true, error: null });
  const [search, setSearch] = useState("");
  const [inviting, setInviting] = useState(false);
  const [roleForm, setRoleForm] = useState(null);
  const [assign, setAssign] = useState(null);
  const [ask, dialog] = useConfirm();
  const owner = isSuperAdmin(me);

  const load = useCallback(async () => {
    setState((old) => ({ ...old, loading: true }));
    try {
      const [staff, roles, invites] = await Promise.all([call("get", "/roles/staff"), call("get", "/roles"), call("get", "/roles/invites/all")]);
      setData({ staff: (staff.data || []).map((row) => ({ ...row, roleName: clean(row.roleName) })), roles: (roles.data || []).map((row) => ({ ...row, displayName: clean(row.displayName), purpose: clean(row.purpose) })), invites: invites.data || [] });
      setState({ loading: false, error: null });
    } catch (error) { setState({ loading: false, error }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (work, fallback) => {
    try { const result = await work(); toast.success(result?.message || "Saved"); await load(); return true; } catch (error) { problem(error, fallback); return false; }
  };
  const changeStatus = async (person) => {
    const suspend = person.status === "active";
    const reason = await ask({
      title: suspend ? `Suspend ${person.name}?` : `Make ${person.name} active again?`, danger: suspend,
      message: suspend ? "They are signed out everywhere and cannot sign in until the account is active again." : "They can sign in again with the same role.",
      input: { label: "Reason", min: 5, hint: "Saved in the Activity Log." }, confirmText: suspend ? "Suspend" : "Make active",
    });
    if (reason) run(() => call("put", `/roles/staff/${person._id}/status`, { status: suspend ? "suspended" : "active", reason }), "Could not change this account");
  };
  const saveRole = async (event) => {
    event.preventDefault();
    const done = await run(() => call("put", `/roles/assign/${assign.person._id}`, { name: assign.name.trim(), roleId: assign.roleId, reason: assign.reason }), "Could not save this account");
    if (done) setAssign(null);
  };
  const removeStaff = async (person) => {
    const reason = await ask({
      title: `Delete ${person.name}?`, danger: true, input: { label: "Reason", min: 5, hint: "Saved in the Activity Log." }, confirmText: "Delete",
      message: "The account leaves the staff list, is signed out everywhere and cannot sign in again. Its past work stays on record. To stop access only for a while, use Suspend.",
    });
    if (reason) run(() => call("delete", `/roles/staff/${person._id}`, { reason }), "Could not delete this account");
  };
  const removeRole = async (role) => {
    if (await ask({ title: `Delete the role "${role.displayName}"?`, message: "This works only when nobody has this role.", danger: true, confirmText: "Delete" })) run(() => call("delete", `/roles/${role._id}`), "Could not delete the role");
  };
  const removeInvite = async (invite) => {
    if (await ask({ title: "Cancel this invitation?", message: `The link sent to ${invite.email} stops working.`, danger: true, confirmText: "Cancel invitation", cancelText: "Keep it" })) run(() => call("delete", `/roles/invites/${invite._id}`), "Could not cancel the invitation");
  };
  const copyLink = async (invite) => {
    const link = `${window.location.origin}/accept-invite/${invite.token}`;
    try { await navigator.clipboard.writeText(link); toast.success("Invitation link copied"); } catch { await ask({ title: "Copy this link", input: { label: "Invitation link", type: "text", value: link }, confirmText: "Done" }); }
  };

  if (roleForm) return <RoleForm role={roleForm.role} onSuccess={() => { setRoleForm(null); load(); }} onCancel={() => setRoleForm(null)} />;

  const query = search.trim().toLowerCase();
  const matches = (...values) => !query || values.some((value) => String(value || "").toLowerCase().includes(query));
  const staff = data.staff.filter((row) => matches(row.name, row.email, row.roleName));
  const roles = data.roles.filter((row) => matches(row.displayName, row.purpose));
  const invites = data.invites.filter((row) => row.status !== "cancelled" && matches(row.email, row.fullName, row.role));
  const head = "px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide";

  return (
    <div>
      {dialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <AdminTabs label="Staff and roles" value={section} onChange={setSection} tabs={[{ id: "staff", label: "Staff accounts" }, { id: "invites", label: "Invitations", count: invites.filter((row) => row.status === "pending").length }, { id: "roles", label: "Roles and rights" }]} />
        {section === "roles" ? hasRolePermission(me, "createRoles") && <button type="button" className={adminButton.primary} onClick={() => setRoleForm({ role: null })}><FaPlus aria-hidden="true" /> New role</button>
          : <button type="button" className={adminButton.primary} onClick={() => setInviting(true)}><FaUserPlus aria-hidden="true" /> Invite staff</button>}
      </div>
      <label className="mb-4 block text-sm font-semibold text-gray-800 dark:text-gray-100">Search
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email or role" className={`mt-1 ${adminField}`} />
      </label>
      {state.error && <LoadError error={state.error} what="staff and roles" onRetry={load} />}
      {state.loading && !data.staff.length && <p role="status" className="py-8 text-center text-gray-600">Loading…</p>}

      {section === "staff" && !state.error && data.staff.length > 0 && (
        <div className={`${adminCard} overflow-x-auto !p-0`}><table className="w-full text-sm">
          <thead className="bg-[#EEEDFE] text-[#0B1736]"><tr>{["Person", "Role", "Status", "Last sign-in", "Joined", "Actions"].map((text) => <th key={text} scope="col" className={head}>{text}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{staff.map((person) => {
            const self = person._id === me?._id;
            const locked = self || (person.isOwner && !owner);
            return <tr key={person._id}>
              <td className="px-4 py-3"><div className="min-w-0"><strong className="block text-gray-900 dark:text-white">{person.name}{self && " (you)"}</strong><span className="text-gray-600 dark:text-gray-300">{person.email}</span></div></td>
              <td className="px-4 py-3">{person.roleName || "No role"}{person.noAccess && <span className="ml-2"><StatusBadge tone="warn">No access until a role is given</StatusBadge></span>}</td>
              <td className="px-4 py-3"><StatusBadge tone={person.status === "active" ? "good" : "bad"}>{person.status === "active" ? "Active" : person.status === "suspended" ? "Suspended" : "Inactive"}</StatusBadge></td>
              <td className="whitespace-nowrap px-4 py-3">{pkDateTime(person.lastLogin)}</td>
              <td className="whitespace-nowrap px-4 py-3">{pkDate(person.createdAt)}</td>
              <td className="px-4 py-3">{locked ? <span className="text-gray-600 dark:text-gray-300">{self ? "Another Owner changes your account" : "Only an Owner"}</span>
                : <div className="flex flex-wrap gap-2">
                  <button type="button" className={small} onClick={() => setAssign({ person, name: person.name || "", roleId: person.roleId || "", reason: "" })}><FiEdit2 aria-hidden="true" /> Edit</button>
                  <button type="button" className={small} onClick={() => changeStatus(person)}>{person.status === "active" ? "Suspend" : "Make active"}</button>
                  <button type="button" className={`${adminButton.danger} !px-3`} onClick={() => removeStaff(person)}><FiTrash2 aria-hidden="true" /> Delete</button>
                </div>}</td>
            </tr>;
          })}</tbody></table>
          {!staff.length && <p className="p-6 text-center text-gray-600">No staff account matches your search.</p>}
        </div>
      )}

      {section === "invites" && !state.error && !state.loading && (invites.length ? (
        <div className={`${adminCard} overflow-x-auto !p-0`}><table className="w-full text-sm">
          <thead className="bg-[#EEEDFE] text-[#0B1736]"><tr>{["Email", "Role", "Invited by", "Sent", "Status", "Actions"].map((text) => <th key={text} scope="col" className={head}>{text}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">{invites.map((invite) => <tr key={invite._id}>
            <td className="px-4 py-3">{invite.email}</td><td className="px-4 py-3">{clean(invite.role)}</td><td className="px-4 py-3">{invite.invitedBy?.name || "—"}</td>
            <td className="whitespace-nowrap px-4 py-3">{pkDate(invite.createdAt)}</td>
            <td className="px-4 py-3"><StatusBadge tone={{ pending: "warn", accepted: "good" }[invite.status]}>{invite.status}</StatusBadge></td>
            <td className="px-4 py-3">{invite.status !== "accepted" && <div className="flex flex-wrap gap-2">
              {invite.status === "pending" && invite.token && <button type="button" className={small} onClick={() => copyLink(invite)}>Copy link</button>}
              <button type="button" className={small} onClick={() => run(() => call("post", `/roles/invites/${invite._id}/resend`), "Could not send it again")}>Send again</button>
              <button type="button" className={small} onClick={() => removeInvite(invite)}>Cancel</button></div>}</td>
          </tr>)}</tbody></table></div>
      ) : <EmptyState>No invitations.</EmptyState>)}

      {section === "roles" && !state.error && (
        <ul className="grid gap-4 md:grid-cols-2">{roles.map((role) => {
          const count = Object.values(role.permissions || {}).filter(Boolean).length;
          return <li key={role._id} className={adminCard}>
            <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold text-[#0B1736] dark:text-white">{role.displayName || role.name}</h2>{role.isPreset && <StatusBadge tone="info">Built in</StatusBadge>}<StatusBadge>{count} rights</StatusBadge></div>
            <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">{role.purpose}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {role.isPreset ? <p className="text-sm text-gray-600 dark:text-gray-300">Built-in roles are fixed. Copy one to make your own.</p>
                : hasRolePermission(me, "editRoles") && <button type="button" className={small} onClick={() => setRoleForm({ role })}>Edit</button>}
              {hasRolePermission(me, "createRoles") && <button type="button" className={small} onClick={() => setRoleForm({ role: { ...role, _id: undefined, isPreset: false, name: `${role.name}-copy-${Date.now()}`, displayName: `${role.displayName} (copy)` } })}>Copy</button>}
              {!role.isPreset && hasRolePermission(me, "deleteRoles") && <button type="button" className={small} onClick={() => removeRole(role)}>Delete</button>}
            </div>
          </li>;
        })}</ul>
      )}

      <InviteUserModal isOpen={inviting} onClose={() => setInviting(false)} onInviteSuccess={load} roles={owner ? data.roles : data.roles.filter((role) => role.name !== "Owner" && !Object.entries(role.permissions || {}).some(([key, value]) => value && !me?.permissions?.[key]))} />

      {assign && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <form onSubmit={saveRole} role="dialog" aria-modal="true" aria-labelledby="assign-title" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
          <h2 id="assign-title" className="text-lg font-bold text-[#0B1736] dark:text-white">Edit {assign.person.name}</h2>
          <label className="mt-4 block text-sm font-semibold">Name
            <input className={`mt-1 ${adminField}`} required minLength={2} maxLength={80} value={assign.name} onChange={(event) => setAssign({ ...assign, name: event.target.value })} /></label>
          <label className="mt-4 block text-sm font-semibold">Role
            <select required className={`mt-1 ${adminField}`} value={assign.roleId} onChange={(event) => setAssign({ ...assign, roleId: event.target.value })}>
              <option value="">Choose a role</option>
              {data.roles.filter((role) => owner || role.name !== "Owner").map((role) => <option key={role._id} value={role._id}>{role.displayName || role.name}</option>)}
            </select></label>
          {assign.roleId && <p className="mt-2 text-sm text-gray-700 dark:text-gray-200">{data.roles.find((role) => role._id === assign.roleId)?.purpose}</p>}
          <label className="mt-4 block text-sm font-semibold">Reason
            <input className={`mt-1 ${adminField}`} required minLength={5} maxLength={300} value={assign.reason} onChange={(event) => setAssign({ ...assign, reason: event.target.value })} /></label>
          <div className="mt-6 flex justify-end gap-3"><button type="button" className={adminButton.secondary} onClick={() => setAssign(null)}>Cancel</button><button type="submit" className={adminButton.primary}>Save</button></div>
        </form></div>}
    </div>
  );
};

export default UserRolesTab;
