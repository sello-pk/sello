import { useState, useEffect, useMemo, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import AdminLayout from "../../components/features/admin/AdminLayout";
import ProfileVerificationQueue from "../../components/features/admin/ProfileVerificationQueue";
import { ROUTES } from "../../routes";
import { usePolling } from "../../hooks/usePolling";
import {
    useGetAllUsersQuery,
    useLazyGetAllUsersQuery,
    useGetUserByIdQuery,
    useUpdateUserMutation,
    useDeleteUserMutation,
    useEraseUserPersonalDataMutation,
    useGetAccountFileCleanupQuery,
    useRunAccountFileCleanupMutation,
    useAllowUserRegistrationMutation,
} from "../../redux/services/adminApi";
import { TableSkeleton } from "../../components/ui/Loading";
import Pagination from "../../components/features/admin/Pagination";
import FilterPanel from "../../components/features/admin/FilterPanel";
import DataTable from "../../components/features/admin/DataTable";
import Tooltip from "../../components/features/admin/Tooltip";
import { collectAllRows, exportToCSV, formatDateForExport } from "../../utils/exportUtils";
import { notifyActionSuccess, notifyActionError, notifyError } from "../../utils/notifications";
import toast from "react-hot-toast";
import { FiEdit2, FiTrash2, FiX, FiSave, FiDownload, FiEye, FiEyeOff } from "react-icons/fi";
import ConfirmModal from "../../components/features/admin/ConfirmModal";
import { AdminTabs, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField } from "../../components/features/admin/AdminUI";

const fileStatusText = { waiting: "Waiting", failed: "Failed", kept: "Kept" };

const AccountFileCleanup = () => {
    const { data } = useGetAccountFileCleanupQuery();
    const [runCleanup, { isLoading }] = useRunAccountFileCleanupMutation();
    if (!data) return null;
    const { counts, files, enabled } = data;
    const pending = counts.waiting + counts.failed;
    const handleRun = async () => {
        try {
            const { data: result } = await runCleanup().unwrap();
            if (result.counts.failed) notifyError(`${result.counts.failed} files could not be deleted. You can try again.`);
            else toast.success("File cleanup finished");
        } catch (error) {
            notifyActionError("clean up", "files", error);
        }
    };
    return (
        <section className="mb-6 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800" aria-label="Uploaded files of deleted accounts">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h3 className="font-semibold text-gray-900 dark:text-white">Uploaded files of deleted accounts</h3>
                    <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
                        {counts.waiting} waiting, {counts.failed} failed, {counts.deleted} deleted, {counts.kept} kept
                    </p>
                    {!enabled && <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">File cleanup is turned off, so no file is deleted yet.</p>}
                </div>
                {enabled && pending > 0 && <button type="button" onClick={handleRun} disabled={isLoading} className="rounded-lg bg-primary-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">
                    {isLoading ? "Working..." : counts.failed ? "Try again" : "Delete waiting files"}
                </button>}
            </div>
            {files.length > 0 && <ul className="mt-3 max-h-56 divide-y divide-gray-200 overflow-y-auto border-t border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700">
                {files.map((file) => (
                    <li key={file._id} className="flex flex-wrap justify-between gap-x-4 py-2 text-gray-800 dark:text-gray-200">
                        <span>{file.kind} <span className="text-gray-600 dark:text-gray-400">(User ID ends {String(file.user).slice(-6)})</span></span>
                        <span>{fileStatusText[file.status]}{file.note && `: ${file.note}`}</span>
                    </li>
                ))}
            </ul>}
        </section>
    );
};

const Users = () => {
    const { userId } = useParams();
    const navigate = useNavigate();
    const [page, setPage] = useState(1);
    const [visibleUserId, setVisibleUserId] = useState(null);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [selectedUser, setSelectedUser] = useState(null);
    const [showEditModal, setShowEditModal] = useState(false);
    const [showStatusModal, setShowStatusModal] = useState(false);
    const [userToChangeStatus, setUserToChangeStatus] = useState(null);
    const [newStatus, setNewStatus] = useState(null);
    const [userToDelete, setUserToDelete] = useState(null);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
    const [advancedFilters, setAdvancedFilters] = useState({});
    
    // If userId is in URL, fetch that user
    const { data: userDetail } = useGetUserByIdQuery(
        userId,
        { skip: !userId }
    );
    
    useEffect(() => {
        if (userId && userDetail) {
            setSelectedUser(userDetail);
            setShowEditModal(true);
        }
    }, [userId, userDetail]);
    
    // Build query params - memoized to prevent unnecessary re-renders
    const queryParams = useMemo(() => ({ 
        page, 
        limit: 20, 
        search,
        ...(roleFilter && { role: roleFilter }),
        ...(statusFilter && { status: statusFilter }),
        ...(advancedFilters.dateRange?.start && { dateFrom: advancedFilters.dateRange.start }),
        ...(advancedFilters.dateRange?.end && { dateTo: advancedFilters.dateRange.end }),
        ...(advancedFilters.boostCredits?.min && { boostCreditsMin: advancedFilters.boostCredits.min }),
        ...(advancedFilters.boostCredits?.max && { boostCreditsMax: advancedFilters.boostCredits.max }),
        ...(advancedFilters.emailVerified && { emailVerified: advancedFilters.emailVerified === 'yes' })
    }), [page, search, roleFilter, statusFilter, advancedFilters]);
    
    const { data, isLoading, isError, error, refetch } = useGetAllUsersQuery(queryParams);
    const [loadUsers] = useLazyGetAllUsersQuery();
    const [updateUser] = useUpdateUserMutation();
    const [deleteUser] = useDeleteUserMutation();
    const [eraseUser, { isLoading: isErasing }] = useEraseUserPersonalDataMutation();
    const [userToErase, setUserToErase] = useState(null);
    const [allowRegistration] = useAllowUserRegistrationMutation();
    const handleAllowRegistration = async (id) => {
        try {
            await allowRegistration(id).unwrap();
            toast.success("This person can register again");
        } catch (error) {
            notifyActionError("allow registration for", "user", error);
        }
    };
    const handleEraseConfirm = async () => {
        try {
            await eraseUser(userToErase).unwrap();
            notifyActionSuccess('removed', 'Personal data');
            refetch();
        } catch (error) {
            notifyActionError('remove', 'personal data', error);
        } finally {
            setUserToErase(null);
        }
    };

    // Enable polling for real-time updates (every 30 seconds)
    usePolling(refetch, 30000, true);

    const users = data?.users || [];
    const pagination = data?.pagination || {};
    const totalItems = pagination.total ?? data?.total ?? users.length;
    const totalPages =
        pagination.pages || Math.max(Math.ceil(totalItems / 20), 1);

    const handleToggleStatus = useCallback((userId, currentStatus) => {
        const status = currentStatus === 'suspended' ? 'active' : 'suspended';
        setUserToChangeStatus(userId);
        setNewStatus(status);
        setShowStatusModal(true);
    }, []);

    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    const handleStatusConfirm = useCallback(async () => {
        if (!userToChangeStatus || !newStatus) return;
        setIsUpdatingStatus(true);
        try {
            await updateUser({ userId: userToChangeStatus, status: newStatus }).unwrap();
            notifyActionSuccess(newStatus === 'suspended' ? 'suspended' : 'activated', 'User');
            refetch();
        } catch (error) {
            notifyActionError('update status for', 'user', error);
        } finally {
            setIsUpdatingStatus(false);
            setShowStatusModal(false);
            setUserToChangeStatus(null);
            setNewStatus(null);
        }
    }, [userToChangeStatus, newStatus, updateUser, refetch]);

    const handleEdit = useCallback((user) => {
        setSelectedUser(user);
        setShowEditModal(true);
        // Update URL if not already there
        if (!userId) {
            navigate(ROUTES.admin.userDetail(user._id));
        }
    }, [userId, navigate]);
    
    const handleCloseModal = useCallback(() => {
        setShowEditModal(false);
        setSelectedUser(null);
        if (userId) {
            navigate("/admin/users");
        }
    }, [userId, navigate]);

    const handleDelete = useCallback((userId) => {
        setUserToDelete(userId);
        setShowDeleteModal(true);
    }, []);

    const handleDeleteConfirm = useCallback(async () => {
        if (!userToDelete) return;
        setIsDeleting(true);
        try {
            await deleteUser(userToDelete).unwrap();
            notifyActionSuccess('deleted', 'User');
            refetch();
        } catch (error) {
            notifyActionError('delete', 'user', error);
        } finally {
            setIsDeleting(false);
            setShowDeleteModal(false);
            setUserToDelete(null);
        }
    }, [userToDelete, deleteUser, refetch]);

    const formatDate = useCallback((dateString) => {
        if (!dateString) return "N/A";
        const date = new Date(dateString);
        return date.toLocaleDateString('en-US', { 
            year: 'numeric', 
            month: 'short', 
            day: 'numeric' 
        });
    }, []);

    const [exporting, setExporting] = useState(false);
    const handleExportCSV = useCallback(async () => {
        setExporting(true);
        let rows = [];
        try {
            rows = await collectAllRows(async (nextPage, limit) => {
                const result = await loadUsers({ ...queryParams, page: nextPage, limit }).unwrap();
                return { rows: result.users, total: result.total };
            });
        } catch { notifyError("The export could not be made. Please try again."); return; } finally { setExporting(false); }
        if (!rows.length) return notifyError("No users to export");

        const headers = [
            { label: 'Name', accessor: 'name' },
            { label: 'Email', accessor: 'email' },
            { label: 'Role', accessor: 'role' },
            { label: 'Status', accessor: 'status' },
            { label: 'Joined Date', accessor: (user) => formatDateForExport(user.createdAt) },
            { label: 'Last Login', accessor: (user) => formatDateForExport(user.lastLogin) },
            { label: 'Email Verified', accessor: (user) => user.isEmailVerified ? 'Yes' : 'No' },
            { label: 'Phone', accessor: 'phone' }
        ];

        exportToCSV(rows, headers, `users_export_${new Date().toISOString().split('T')[0]}`);
        notifyActionSuccess('exported', `${rows.length} users`);
    }, [queryParams, loadUsers]);

    const handleApplyFilters = useCallback((filters) => {
        setAdvancedFilters(filters);
        setPage(1);
    }, []);

    const handleResetFilters = useCallback(() => {
        setAdvancedFilters({});
        setPage(1);
    }, []);

    const filterConfig = useMemo(() => [
        {
            id: 'dateRange',
            label: 'Joined Date Range',
            type: 'daterange'
        },
        {
            id: 'boostCredits',
            label: 'Boost Credits',
            type: 'number'
        },
        {
            id: 'emailVerified',
            label: 'Email Verified',
            type: 'select',
            options: [
                { value: 'yes', label: 'Verified' },
                { value: 'no', label: 'Not Verified' }
            ]
        }
    ], []);

    return (
        <AdminLayout>
            <div>
                <PageHeader title="Users" description="Customers and dealers. Staff accounts are under Settings and Staff.">
                    <button
                        onClick={handleExportCSV}
                        disabled={users.length === 0 || isLoading || exporting}
                        className={adminButton.primary}
                        aria-label="Export users to CSV"
                    >
                        <FiDownload size={18} aria-hidden="true" />
                        {exporting ? "Preparing…" : `Export all ${totalItems}`}
                    </button>
                </PageHeader>
                <ProfileVerificationQueue />

                {/* Advanced Filters */}
                <FilterPanel
                    isOpen={showAdvancedFilters}
                    onToggle={() => setShowAdvancedFilters(!showAdvancedFilters)}
                    onApply={handleApplyFilters}
                    onReset={handleResetFilters}
                    filters={filterConfig}
                    className="mb-4"
                />

                <AdminTabs label="Account type" value={roleFilter} onChange={setRoleFilter} tabs={[{ id: "", label: "All" }, { id: "individual", label: "Customers" }, { id: "dealer", label: "Dealers" }]} />
                <div className={`${adminCard} mb-6 grid gap-4 text-sm font-semibold sm:grid-cols-2`}>
                    <label>Search<input type="search" placeholder="Name or email" value={search} onChange={(e) => setSearch(e.target.value)} className={`mt-1 ${adminField}`} /></label>
                    <label>Status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`mt-1 ${adminField}`}><option value="">Active and suspended</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deleted">Deleted</option></select></label>
                </div>

                {statusFilter === "deleted" && <AccountFileCleanup />}

                {/* User Table */}
                {isLoading ? (
                    <TableSkeleton rows={10} columns={7} />
                ) : isError ? (
                    <LoadError error={error} what="the users" onRetry={refetch} />
                ) : (
                    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
                        <div className="overflow-x-auto admin-table-scroll">
                        <table className="w-full min-w-[760px]">
                            <thead className="bg-gray-50 dark:bg-gray-700 border-b border-gray-200 dark:border-gray-600">
                                <tr>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Name
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Email
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Role
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Joined Date
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Delete
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Status
                                    </th>
                                    <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                                        Edit
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                                {users.length === 0 ? (
                                    <tr>
                                        <td colSpan="7" className="px-6 py-12 text-center text-gray-700 dark:text-gray-300 text-sm">
                                            No users found
                                        </td>
                                    </tr>
                                ) : (
                                    users.map((user) => (
                                        <tr key={user._id} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <div className="text-sm font-medium text-gray-900 dark:text-white">
                                                    {user.name || "N/A"}
                                                </div>
                                                <div className="mt-1 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                                                    <span>User ID <code>{visibleUserId === user._id ? user._id : "••••••••"}</code></span>
                                                    <button
                                                        type="button"
                                                        className="rounded p-1 hover:bg-gray-100 dark:hover:bg-gray-700"
                                                        aria-label={visibleUserId === user._id ? "Hide user ID" : "Show user ID"}
                                                        onClick={() => setVisibleUserId(current => current === user._id ? null : user._id)}
                                                    >
                                                        {visibleUserId === user._id ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="font-medium underline underline-offset-2"
                                                        onClick={async () => {
                                                            try {
                                                                await navigator.clipboard.writeText(user._id);
                                                                toast.success("User ID copied");
                                                            } catch {
                                                                notifyError("Could not copy the user ID. Select and copy it manually.");
                                                            }
                                                        }}
                                                    >
                                                        Copy ID
                                                    </button>
                                                </div>
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <div className="text-sm text-gray-600">
                                                    {user.personalDataErasedAt ? "Personal data removed" : user.deletedEmail || user.email}
                                                </div>
                                                {user.deletedAt && <div className="text-xs text-gray-600">Deleted {formatDate(user.deletedAt)}</div>}
                                                {user.signupBlocked && <div className="text-xs text-gray-600">
                                                    Cannot register again (was suspended).{" "}
                                                    <button type="button" className="font-semibold underline" onClick={() => handleAllowRegistration(user._id)}>Allow</button>
                                                </div>}
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <StatusBadge tone={user.role === "dealer" ? "info" : "quiet"}>{user.role === "dealer" ? "Dealer" : user.role === "admin" ? "Staff" : "Customer"}</StatusBadge>
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-600">
                                                {formatDate(user.createdAt)}
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                {user.deletedAt && !user.personalDataErasedAt && <button
                                                    onClick={() => setUserToErase(user._id)}
                                                    className="text-sm font-semibold text-red-700 underline"
                                                >
                                                    Remove personal data
                                                </button>}
                                                {!user.deletedAt && <Tooltip content="Delete user">
                                                    <button
                                                        onClick={() => handleDelete(user._id)}
                                                        className="text-red-600 hover:text-red-800 transition-colors"
                                                        aria-label="Delete user"
                                                    >
                                                        <FiTrash2 size={18} />
                                                    </button>
                                                </Tooltip>}
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                {user.personalDataErasedAt ? null : user.deletedAt ? <button
                                                    onClick={() => handleToggleStatus(user._id, 'suspended')}
                                                    className="text-sm font-semibold underline"
                                                >
                                                    Reopen
                                                </button> : <><StatusBadge tone={user.status === 'suspended' ? 'bad' : 'good'}>{user.status === 'suspended' ? 'Suspended' : 'Active'}</StatusBadge>{' '}<Tooltip content={user.status === 'suspended' ? 'Activate user' : 'Suspend user'}>
                                                    <button
                                                        onClick={() => handleToggleStatus(user._id, user.status)}
                                                        className={`${adminButton.secondary} !px-3`}
                                                        aria-label={user.status === 'suspended' ? 'Activate user' : 'Suspend user'}
                                                    >
                                                        {user.status === 'suspended' ? 'Activate' : 'Suspend'}
                                                    </button>
                                                </Tooltip></>}
                                            </td>
                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <Tooltip content="Edit user">
                                                    <button
                                                        onClick={() => handleEdit(user)}
                                                        className="text-gray-600 hover:text-primary-500 transition-colors"
                                                        aria-label="Edit user"
                                                    >
                                                        <FiEdit2 size={18} />
                                                    </button>
                                                </Tooltip>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                        </div>
                    </div>
                )}

                {/* Pagination */}
                <Pagination
                    currentPage={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                    itemsPerPage={20}
                    totalItems={totalItems}
                />

                {/* Status Change Confirmation Modal */}
                <ConfirmModal
                    isOpen={showStatusModal}
                    onClose={() => {
                        setShowStatusModal(false);
                        setUserToChangeStatus(null);
                        setNewStatus(null);
                    }}
                    onConfirm={handleStatusConfirm}
                    title={newStatus === 'suspended' ? 'Suspend User' : 'Activate User'}
                    message={`Are you sure you want to ${newStatus === 'suspended' ? 'suspend' : 'activate'} this user? ${newStatus === 'suspended' ? 'They will not be able to access their account.' : 'They will regain access to their account.'}`}
                    confirmText={newStatus === 'suspended' ? 'Suspend' : 'Activate'}
                    variant={newStatus === 'suspended' ? 'danger' : 'default'}
                    isLoading={isUpdatingStatus}
                />

                {/* Delete User Confirmation Modal */}
                <ConfirmModal
                    isOpen={showDeleteModal}
                    onClose={() => {
                        if (isDeleting) return;
                        setShowDeleteModal(false);
                        setUserToDelete(null);
                    }}
                    onConfirm={handleDeleteConfirm}
                    title="Delete User"
                    message="The person can no longer sign in and their ads leave the website. Listings, auctions, payments and chats are kept for Admin under Deleted. They can register again with the same email, unless the account was suspended."
                    confirmText="Delete"
                    variant="danger"
                    isLoading={isDeleting}
                />

                <ConfirmModal
                    isOpen={Boolean(userToErase)}
                    onClose={() => { if (!isErasing) setUserToErase(null); }}
                    onConfirm={handleEraseConfirm}
                    title="Remove personal data"
                    message="This removes the name, email, phone, photo, address, identity documents, chat messages and uploaded files of this deleted account. Payment, auction, inspection and reported-chat records stay without the name. This cannot be undone, and the account cannot be reopened."
                    confirmText="Remove personal data"
                    variant="danger"
                    isLoading={isErasing}
                />

                {/* Edit User Modal */}
                {(showEditModal || userId) && (selectedUser || userDetail) && (
                    <EditUserModal
                        user={selectedUser || userDetail}
                        onClose={handleCloseModal}
                        onUpdate={async (formData) => {
                            try {
                                const targetUser = selectedUser || userDetail;
                                await updateUser({ userId: targetUser._id, ...formData }).unwrap();
                                notifyActionSuccess('updated', 'User');
                                handleCloseModal();
                                refetch();
                            } catch (error) {
                                notifyActionError('update', 'user', error);
                            }
                        }}
                    />
                )}
            </div>
        </AdminLayout>
    );
};

// Edit User Modal Component
const EditUserModal = ({ user, onClose, onUpdate }) => {
    const [formData, setFormData] = useState({
        name: user?.name || "",
        role: user?.role || "individual",
        status: user?.status || "active",
        boostCredits: user?.boostCredits || 0,
    });
    
    // Update form data when user changes
    useEffect(() => {
        if (user) {
            setFormData({
                name: user.name || "",
                role: user.role || "individual",
                status: user.status || "active",
                boostCredits: user.boostCredits || 0,
            });
        }
    }, [user]);
    
    if (!user) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        await onUpdate(formData);
    };

    // Get role badge color
    const getRoleBadgeColor = (role) => {
        switch (role) {
            case 'admin':
                return 'bg-[#0B1736] text-white';
            case 'dealer':
                return 'bg-[#EEEDFE] text-[#0B1736]';
            case 'individual':
                return 'bg-emerald-100 text-emerald-900';
            default:
                return 'bg-gray-200 text-gray-800';
        }
    };

    // Get status badge color
    const getStatusBadgeColor = (status) => {
        switch (status) {
            case 'active':
                return 'bg-emerald-100 text-emerald-900';
            case 'suspended':
                return 'bg-red-100 text-red-900';
            case 'inactive':
                return 'bg-gray-200 text-gray-800';
            default:
                return 'bg-gray-200 text-gray-800';
        }
    };

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-lg w-full max-h-[90vh] flex flex-col">
                {/* Fixed Header */}
                <div className="p-6 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white">Edit User</h3>
                        <button
                            onClick={onClose}
                            className="text-gray-400 hover:text-gray-600"
                            aria-label="Close user edit modal"
                        >
                            <FiX size={20} />
                        </button>
                    </div>
                </div>
                {/* Scrollable Content */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar">
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Name</label>
                        <input aria-label="Name"
                            type="text"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500 dark:bg-gray-700 dark:text-white text-sm"
                            required
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Role</label>
                        <div className="space-y-3">
                            {/* Current Role Badge */}
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-700">Current:</span>
                                <span className={`px-3 py-1 inline-flex text-xs font-semibold rounded-full ${getRoleBadgeColor(formData.role)}`}>
                                    {formData.role.charAt(0).toUpperCase() + formData.role.slice(1)}
                                </span>
                            </div>
                            {/* Role Selection */}
                            <select aria-label="Account type"
                                value={formData.role}
                                onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500 dark:bg-gray-700 dark:text-white text-sm"
                            >
                                <option value="individual">Individual</option>
                                <option value="dealer">Dealer</option>
                                <option value="admin">Admin</option>
                            </select>
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Status</label>
                        <div className="space-y-3">
                            {/* Current Status Badge */}
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-700">Current:</span>
                                <span className={`px-3 py-1 inline-flex text-xs font-semibold rounded-full ${getStatusBadgeColor(formData.status)}`}>
                                    {formData.status.charAt(0).toUpperCase() + formData.status.slice(1)}
                                </span>
                            </div>
                            {/* Status Selection */}
                            <select aria-label="Account status"
                                value={formData.status}
                                onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500 dark:bg-gray-700 dark:text-white text-sm"
                            >
                                <option value="active">Active</option>
                                <option value="inactive">Inactive</option>
                                <option value="suspended">Suspended</option>
                            </select>
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Boost Credits</label>
                        <input aria-label="Boost Credits"
                            type="number"
                            value={formData.boostCredits}
                            onChange={(e) => setFormData({ ...formData, boostCredits: parseInt(e.target.value) || 0 })}
                            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-yellow-500 text-sm"
                            min="0"
                        />
                    </div>
                    
                    {/* Dealer Information Section */}
                    {user?.role === "dealer" && user?.dealerInfo && (
                        <div className="border-t border-gray-200 pt-4 mt-4">
                            <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Dealer Information</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <p className="text-sm text-gray-600">Business Name</p>
                                    <p className="font-semibold text-gray-900 dark:text-white">
                                        {user.dealerInfo.businessName || "N/A"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sm text-gray-600">Location</p>
                                    <p className="font-semibold text-gray-900 dark:text-white">
                                        {user.dealerInfo.city || "N/A"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sm text-gray-600">Phone</p>
                                    <p className="font-semibold text-gray-900 dark:text-white">
                                        {user.dealerInfo.businessPhone || "N/A"}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sm text-gray-600">Verification Status</p>
                                    <span
                                        className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-semibold ${
                                            user.dealerInfo.verified
                                                ? "bg-green-100 text-green-700"
                                                : "bg-yellow-100 text-yellow-700"
                                        }`}
                                    >
                                        {user.dealerInfo.verified ? "✓ Verified" : "Pending"}
                                    </span>
                                </div>
                                {user.dealerInfo.businessLicense && (
                                    <div className="md:col-span-2">
                                        <p className="text-sm text-gray-600 mb-2">Business License</p>
                                        <a
                                            href={user.dealerInfo.businessLicense}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-primary-500 hover:underline text-sm"
                                        >
                                            View License Document
                                        </a>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </form>
                {/* Fixed Footer */}
                <div className="flex justify-end gap-3 p-6 pt-4 border-t border-gray-200 flex-shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-6 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 text-sm font-medium transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        className="px-6 py-2 bg-yellow-500 text-white rounded-lg hover:bg-yellow-600 text-sm font-medium transition-colors"
                    >
                        <FiSave className="inline mr-2" />
                        Save Changes
                    </button>
                </div>
            </div>
        </div>
    );
};

export default Users;
