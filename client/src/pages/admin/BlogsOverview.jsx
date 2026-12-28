import { AdminTabs, LoadError, PageHeader, StatusBadge, adminButton, adminCard, adminField, pkDate } from "../../components/features/admin/AdminUI";
import { useRef, useState } from "react";
import {
  useGetAllBlogsQuery,
  useGetAllCategoriesQuery,
  useDeleteBlogMutation,
} from "../../redux/services/adminApi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { Spinner } from "../../components/ui/Loading";
import Pagination from "../../components/features/admin/Pagination";
import toast from "react-hot-toast";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { FiPlus } from "react-icons/fi";
import ConfirmModal from "../../components/features/admin/ConfirmModal";
import ActionDropdown from "../../components/features/admin/ActionDropdown";

// The link covers its whole tile.
const tileLink = "after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-[#0B1736]";

const BlogsOverview = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState(params.get("category") || "");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [blogToDelete, setBlogToDelete] = useState(null);
  const { currentData: blogsData, isFetching: blogsLoading, isError, error, refetch: refetchBlogs } = useGetAllBlogsQuery({
    page,
    limit: 20,
    status: filter === "reviewed" ? "archived" : filter,
    ...(categoryFilter && { category: categoryFilter }),
    ...(searchQuery && { search: searchQuery }),
    sort: sortBy,
  });
  const { data: categoriesData } =
    useGetAllCategoriesQuery({ type: "blog" });
  const [deleteBlog] = useDeleteBlogMutation();

  const blogs = blogsData?.blogs || [];
  const pagination = blogsData?.pagination || {};
  const categories = categoriesData || [];

  const stats = blogsData?.stats || {};
  const totalBlogs = stats.total || 0;
  const publishedBlogs = stats.published || 0;
  const draftBlogs = stats.draft || 0;
  const pendingBlogs = stats.pending || 0;
  const reviewedBlogs = stats.archived || 0; // Matching "reviewed" to "archived" as per UI logic
  const totalCategories = stats.totalCategories || 0;
  const totalComments = stats.totalComments || 0;
  const totalViews = stats.totalViews || 0;

  const list = useRef(null);
  /** A number at the top opens the articles that it counts. */
  const showList = (target) => {
    setPage(1);
    setSearchQuery("");
    setCategoryFilter("");
    setFilter(target === "views" ? "published" : target);
    setSortBy(target === "views" ? "mostViewed" : "newest");
    list.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const handleDeleteClick = (blogId) => {
    setBlogToDelete(blogId);
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = async () => {
    if (!blogToDelete) return;

    try {
      await deleteBlog(blogToDelete).unwrap();
      toast.success("Blog deleted successfully");
      // Refetch blogs list to show updated data
      refetchBlogs();
    } catch (error) {
      toast.error(error?.data?.message || "Failed to delete blog");
    } finally {
      setShowDeleteModal(false);
      setBlogToDelete(null);
    }
  };

  // Filtering and ordering happen before server pagination.
  const filteredBlogs = blogs;

  return (
    <AdminLayout>
      <div>
        <PageHeader title="Blog" description="Articles, their categories and comments.">
          <Link to="/admin/blogs/categories" className={adminButton.secondary}>Categories</Link>
          <Link to="/admin/blogs/comments" className={adminButton.secondary}>Comments</Link>
          <Link to="/admin/blogs/create" className={adminButton.primary}><FiPlus aria-hidden size={18} /> New article</Link>
        </PageHeader>
        {isError && <LoadError error={error} what="the blog posts" onRetry={refetchBlogs} />}
        <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Articles", totalBlogs, "all"], ["Published", publishedBlogs, "published"], ["Drafts", draftBlogs, "draft"], ["Pending", pendingBlogs, "pending"], ["Reviewed", reviewedBlogs, "reviewed"], ["Categories", totalCategories, "/admin/blogs/categories"], ["Comments", totalComments, "/admin/blogs/comments"], ["Views", totalViews, "views"]].map(([name, value, target]) => <div key={name} className={`${adminCard} relative !p-4 hover:border-[#FFA602]`}>
            <dt className="text-sm text-gray-700 dark:text-gray-200">{target.startsWith("/") ? <Link to={target} className={tileLink}>{name}</Link> : <button type="button" onClick={() => showList(target)} className={tileLink}>{name}</button>}</dt>
            <dd className="mt-1 text-xl font-bold text-[#0B1736] dark:text-white">{Number(value || 0).toLocaleString("en-PK")}</dd></div>)}
        </dl>
        <div ref={list} className="scroll-mt-24" />
        <AdminTabs label="Article status" value={filter} onChange={(id) => { setPage(1); setFilter(id); }} tabs={[["all", "All"], ["published", "Published"], ["draft", "Drafts"], ["scheduled", "Scheduled"], ["pending", "Pending"], ["reviewed", "Reviewed"]].map(([id, label]) => ({ id, label }))} />
        <div className={`${adminCard} mb-6 grid gap-4 text-sm font-semibold sm:grid-cols-3`}>
          <label>Search<input type="search" placeholder="Title, summary or author" value={searchQuery} onChange={(e) => { setPage(1); setSearchQuery(e.target.value); }} className={`mt-1 ${adminField}`} /></label>
          <label>Category<select value={categoryFilter} onChange={(e) => { setPage(1); setCategoryFilter(e.target.value); }} className={`mt-1 ${adminField}`}><option value="">All</option>{categories.map((category) => <option key={category._id} value={category._id}>{category.name}</option>)}</select></label>
          <label>Order<select value={sortBy} onChange={(e) => { setPage(1); setSortBy(e.target.value); }} className={`mt-1 ${adminField}`}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="mostViewed">Most viewed</option><option value="titleAsc">Title A to Z</option><option value="titleDesc">Title Z to A</option></select></label>
          {(searchQuery || categoryFilter || filter !== "all") && <button type="button" onClick={() => { setSearchQuery(""); setCategoryFilter(""); setFilter("all"); setSortBy("newest"); }} className={`${adminButton.secondary} w-fit`}>Clear filters</button>}
        </div>

        {/* Blogs Table */}
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="overflow-x-auto admin-table-scroll">
            <table className="w-full min-w-[600px] sm:min-w-[700px] md:min-w-[760px]">
              <thead>
                <tr className="bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Title
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Author
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Date
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Status
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Views
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Comments
                  </th>
                  <th scope="col" className="px-3 sm:px-4 py-3 text-left text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {blogsLoading ? (
                  <tr>
                    <td colSpan="7" className="px-6 py-8 text-center">
                      <Spinner fullScreen={false} />
                    </td>
                  </tr>
                ) : filteredBlogs.length === 0 ? (
                  <tr>
                    <td
                      colSpan="7"
                      className="px-6 py-8 text-center text-gray-500 dark:text-gray-400"
                    >
                      No data available
                    </td>
                  </tr>
                ) : (
                  filteredBlogs.map((blog) => (
                    <tr
                      key={blog._id}
                      className="hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      <td className="px-3 sm:px-4 py-3 sm:py-4">
                        <div className="font-medium text-gray-900 dark:text-white text-sm sm:text-base">
                          <Link to={`/admin/blogs/${blog._id}/edit`} className="hover:underline">{blog.title}</Link>
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4">
                        <div className="text-sm text-gray-600 dark:text-gray-300">
                          {blog.author?.name || "Admin"}
                        </div>
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4 text-sm text-gray-500 dark:text-gray-400">
                        {pkDate(blog.createdAt)}
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4">
                        <StatusBadge tone={{ published: "good", pending: "warn", reviewed: "info", scheduled: "info" }[blog.status || "pending"] || "quiet"}>{(blog.status || "pending").replace(/^./, (letter) => letter.toUpperCase())}</StatusBadge>
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4 text-sm text-gray-600 dark:text-gray-300">
                        {blog.views || 0}
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4 text-sm text-gray-600 dark:text-gray-300">
                        {blog.commentCount || 0}
                      </td>
                      <td className="px-3 sm:px-4 py-3 sm:py-4 text-right">
                        <ActionDropdown
                          onView={() => window.open(`/blog/${blog.slug || blog._id}`, '_blank')}
                          onEdit={() => navigate(`/admin/blogs/${blog._id}/edit`)}
                          onDelete={(item) => handleDeleteClick(item._id || item)}
                          item={blog}
                          itemName="blog"
                          deleteConfirmMessage="Are you sure you want to delete this blog? This action cannot be undone."
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pagination */}
        <Pagination
          currentPage={page}
          totalPages={pagination.pages || 1}
          onPageChange={setPage}
          itemsPerPage={20}
          totalItems={pagination.total || 0}
        />

        {/* Delete Confirmation Modal */}
        <ConfirmModal
          isOpen={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteConfirm}
          title="Delete Blog"
          message="Are you sure you want to delete this blog? This action cannot be undone."
          confirmText="Delete"
        />
      </div>
    </AdminLayout>
  );
};

export default BlogsOverview;
