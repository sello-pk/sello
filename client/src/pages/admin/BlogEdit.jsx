import { LoadError } from "../../components/features/admin/AdminUI";
import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {  useUpdateBlogMutation, useGetAllCategoriesQuery } from "../../redux/services/adminApi";
import { useGetBlogByIdQuery } from "../../redux/services/api";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { Spinner } from "../../components/ui/Loading";
import toast from "react-hot-toast";
import { FiX, FiSave, FiArrowLeft, FiEye } from "react-icons/fi";
import TiptapEditor from "../../components/features/admin/TiptapEditor";

const BlogEdit = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    // Use direct blog query for better performance
    const { data: blogData, isLoading: isLoadingBlog, isError, error, refetch } = useGetBlogByIdQuery(id, { skip: !id });
    const { data: categoriesData, isLoading: categoriesLoading } = useGetAllCategoriesQuery({ type: "blog", isActive: true });
    const [updateBlog, { isLoading }] = useUpdateBlogMutation();
    const blogCategories = categoriesData || [];
    const [formData, setFormData] = useState({
        title: "",
        excerpt: "",
        content: "",
        featuredImage: null,
        category: "",
        tags: "",
        status: "draft",
        isFeatured: false,
        metaTitle: "",
        metaDescription: "",
        metaKeywords: "",
        publishDate: "",
        publishTime: "",
        slug: ""
    });

    const blog = blogData;

    useEffect(() => {
        if (blog) {
            setFormData({
                title: blog.title || "",
                excerpt: blog.excerpt || "",
                content: blog.content || "",
                featuredImage: null,
                category: blog.category?._id || "",
                tags: (() => {
                    const t = blog.tags;
                    if (Array.isArray(t)) return t.join(", ");
                    if (typeof t === "string") {
                        try {
                            const p = JSON.parse(t);
                            return Array.isArray(p) ? p.join(", ") : t;
                        } catch { return t; }
                    }
                    return "";
                })(),
                status: blog.status || "draft",
                isFeatured: blog.isFeatured || false,
                metaTitle: blog.metaTitle || "",
                metaDescription: blog.metaDescription || "",
                metaKeywords: blog.metaKeywords || "",
                slug: blog.slug || "",
                publishDate: blog.publishedAt ? new Date(blog.publishedAt).toISOString().split('T')[0] : "",
                publishTime: blog.publishedAt ? new Date(blog.publishedAt).toTimeString().slice(0, 5) : ""
            });
        }
    }, [blog]);

    const handleChange = (e) => {
        const { name, value, files } = e.target;
        if (name === "featuredImage") {
            setFormData({ ...formData, featuredImage: files[0] });
        } else {
            setFormData({ ...formData, [name]: value });
        }
    };

    const handleContentChange = (content) => {
        setFormData(prev => ({ ...prev, content }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            const formDataToSend = new FormData();
            
            formDataToSend.append("title", formData.title);
            formDataToSend.append("slug", formData.slug);
            formDataToSend.append("content", formData.content);
            formDataToSend.append("excerpt", formData.excerpt);
            formDataToSend.append("status", formData.status);
            formDataToSend.append("category", formData.category);
            formDataToSend.append("isFeatured", formData.isFeatured ? "true" : "false");
            formDataToSend.append("metaTitle", formData.metaTitle || "");
            formDataToSend.append("metaDescription", formData.metaDescription || "");
            formDataToSend.append("metaKeywords", formData.metaKeywords || "");

            if (formData.tags) {
                const tagsArray = formData.tags
                    .split(",")
                    .map((tag) => tag.trim())
                    .filter((tag) => tag);
                formDataToSend.append("tags", JSON.stringify(tagsArray));
            }

            if (formData.featuredImage) {
                formDataToSend.append("featuredImage", formData.featuredImage);
            }

            await updateBlog({ blogId: id, formData: formDataToSend }).unwrap();
            toast.success("Blog updated successfully! Changes will reflect on the public site immediately.");
            // Small delay to ensure cache invalidation completes
            setTimeout(() => {
                navigate("/admin/blogs");
            }, 100);
        } catch (error) {
            toast.error(error?.data?.message || "Failed to update blog");
        }
    };

    if (isLoadingBlog) {
        return (
            <div className="flex justify-center items-center h-64">
                <Spinner fullScreen={false} />
            </div>
        );
    }

    if (isError && error?.status !== 404) return <AdminLayout><LoadError error={error} what="this post" onRetry={refetch} /></AdminLayout>;

    if (!blog) {
        return (
            <div className="text-center py-12">
                <p className="text-gray-600">Blog not found</p>
                <button
                    onClick={() => navigate("/admin/blogs")}
                    className="mt-4 px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90"
                >
                    Back to Blogs
                </button>
            </div>
        );
    }

    return (
        <AdminLayout>
            <div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => navigate("/admin/blogs")}
                            className="p-2 hover:bg-gray-200 rounded-lg transition-colors"
                            title="Back to Blogs"
                        >
                            <FiArrowLeft size={20} />
                        </button>
                        <div>
                            <h1 className="text-2xl font-bold text-[#0B1736]">Edit Blog Post</h1>
                            <p className="text-sm text-gray-500 mt-1">Update your blog content</p>
                        </div>
                    </div>
                    {blog && (
                        <a
                            href={`/blog/${blog.slug || blog._id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 flex items-center gap-2 transition-colors"
                        >
                            <FiEye size={18} />
                            View on Site
                        </a>
                    )}
                </div>

            <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Main Content */}
                    <div className="lg:col-span-2 space-y-6">
                        {/* Title and Slug */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Title *
                                    </label>
                                    <input aria-label="Title"
                                        type="text"
                                        name="title"
                                        value={formData.title}
                                        onChange={handleChange}
                                        required
                                        placeholder="Enter blog post title"
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                                
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Blog URL (Slug)
                                    </label>
                                    <input aria-label="Blog URL (Slug)"
                                        type="text"
                                        name="slug"
                                        value={formData.slug}
                                        onChange={handleChange}
                                        placeholder="auto-generated-from-title"
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Short Summary */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Short Summary *
                                        <span className="text-gray-500 text-xs ml-2">
                                            ({formData.excerpt.length}/200 characters)
                                        </span>
                                    </label>
                                    <textarea aria-label="Short Summary"
                                        name="excerpt"
                                        value={formData.excerpt}
                                        onChange={handleChange}
                                        required
                                        rows="3"
                                        maxLength={200}
                                        placeholder="Enter a brief summary of your blog post (recommended: 150-200 characters)"
                                        className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                                            formData.excerpt.length > 200 ? 'border-red-300' : 'border-gray-300'
                                        }`}
                                    />
                                    {formData.excerpt.length > 200 && (
                                        <p className="text-xs text-red-500 mt-1">Summary should be 200 characters or less</p>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Content Editor */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Post Content *
                                    </label>
                                    
                                    {/* Tiptap Rich Text Editor */}
                                    <TiptapEditor
                                        value={formData.content || ""}
                                        onChange={handleContentChange}
                                        placeholder="Write your blog post content here..."
                                    />
                                </div>
                            </div>
                        </div>

                        {/* SEO Settings */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <h3 className="text-lg font-semibold text-gray-900 mb-4">SEO Settings</h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Meta Title
                                        <span className="text-gray-500 text-xs ml-2">
                                            ({formData.metaTitle.length}/60 characters)
                                        </span>
                                    </label>
                                    <input aria-label="Meta Title"
                                        type="text"
                                        name="metaTitle"
                                        value={formData.metaTitle}
                                        onChange={handleChange}
                                        maxLength={60}
                                        placeholder="Enter meta title for SEO (recommended: 50-60 characters)"
                                        className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                                            formData.metaTitle.length > 60 ? 'border-red-300' : 'border-gray-300'
                                        }`}
                                    />
                                    {formData.metaTitle.length > 60 && (
                                        <p className="text-xs text-red-500 mt-1">Meta title should be 60 characters or less</p>
                                    )}
                                </div>
                                
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Meta Description
                                        <span className="text-gray-500 text-xs ml-2">
                                            ({formData.metaDescription.length}/160 characters)
                                        </span>
                                    </label>
                                    <textarea aria-label="Meta Description"
                                        name="metaDescription"
                                        value={formData.metaDescription}
                                        onChange={handleChange}
                                        rows="3"
                                        maxLength={160}
                                        placeholder="Enter meta description for SEO (recommended: 150-160 characters)"
                                        className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                                            formData.metaDescription.length > 160 ? 'border-red-300' : 'border-gray-300'
                                        }`}
                                    />
                                    {formData.metaDescription.length > 160 && (
                                        <p className="text-xs text-red-500 mt-1">Meta description should be 160 characters or less</p>
                                    )}
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">Meta Keywords</label>
                                    <input aria-label="Meta Keywords"
                                        type="text"
                                        name="metaKeywords"
                                        value={formData.metaKeywords}
                                        onChange={handleChange}
                                        placeholder="e.g. cars, used cars, Pakistan (comma-separated)"
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                    <p className="text-xs text-gray-500 mt-1">Keywords for SEO; used in meta tags.</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Sidebar */}
                    <div className="space-y-6">
                        {/* Publishing Options */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <h3 className="text-lg font-semibold text-gray-900 mb-4">Publishing Options</h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Status
                                    </label>
                                    <select aria-label="Status"
                                        name="status"
                                        value={formData.status}
                                        onChange={handleChange}
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    >
                                        <option value="draft">Draft</option>
                                        <option value="published">Published</option>
                                        <option value="scheduled">Scheduled</option>
                                        <option value="pending">Pending Review</option>
                                    </select>
                                </div>
                                
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Publish Date & Time
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <input aria-label="Publish Date & Time"
                                            type="date"
                                            name="publishDate"
                                            value={formData.publishDate}
                                            onChange={handleChange}
                                            className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        />
                                        <input aria-label="Publish time"
                                            type="time"
                                            name="publishTime"
                                            value={formData.publishTime}
                                            onChange={handleChange}
                                            className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        />
                                    </div>
                                </div>
                                
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Category
                                    </label>
                                    {categoriesLoading ? (
                                        <Spinner fullScreen={false} />
                                    ) : (
                                        <select aria-label="Category"
                                            name="category"
                                            value={formData.category}
                                            onChange={handleChange}
                                            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        >
                                            <option value="">Select a category</option>
                                            {blogCategories.map((category) => (
                                                <option key={category._id} value={category._id}>
                                                    {category.name}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                                
                                <div>
                                    <label className="block text-sm font-medium text-gray-700 mb-1">
                                        Tags
                                    </label>
                                    <input aria-label="Tags"
                                        type="text"
                                        name="tags"
                                        value={formData.tags}
                                        onChange={handleChange}
                                        placeholder="Enter tags separated by commas"
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                                
                                <div>
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            name="isFeatured"
                                            checked={formData.isFeatured}
                                            onChange={(e) => setFormData(prev => ({ ...prev, isFeatured: e.target.checked }))}
                                            className="w-4 h-4 text-primary-500 border-gray-300 rounded focus:ring-primary-500"
                                        />
                                        <span className="text-sm font-medium text-gray-700">
                                            Feature this blog post
                                        </span>
                                    </label>
                                    <p className="text-xs text-gray-500 mt-1">
                                        Featured blogs appear prominently on the homepage
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Featured Image */}
                        <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                            <h3 className="text-lg font-semibold text-gray-900 mb-4">Featured Image</h3>
                            <div className="space-y-4">
                                <div>
                                    <input aria-label="Main picture"
                                        type="file"
                                        name="featuredImage"
                                        onChange={handleChange}
                                        accept="image/*"
                                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                                {blog.featuredImage && !formData.featuredImage && (
                                    <div className="mt-4">
                                        <p className="text-sm text-gray-600 mb-2">Current image:</p>
                                        <div className="relative w-full h-48 rounded-lg overflow-hidden border border-gray-200">
                                            <img 
                                                src={blog.featuredImage} 
                                                alt="Featured" 
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                    </div>
                                )}
                                {formData.featuredImage && (
                                    <div className="mt-4">
                                        <p className="text-sm text-gray-600 mb-2">New image: {formData.featuredImage.name}</p>
                                        <div className="relative w-full h-48 rounded-lg overflow-hidden border border-gray-200">
                                            <img
                                                src={URL.createObjectURL(formData.featuredImage)}
                                                alt="Preview"
                                                className="w-full h-full object-cover"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setFormData(prev => ({ ...prev, featuredImage: null }))}
                                            className="mt-2 text-sm text-red-600 hover:text-red-800"
                                        >
                                            Remove New Image
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Form Footer */}
                <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-3">
                        <button
                            type="button"
                            onClick={() => navigate("/admin/blogs")}
                            className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isLoading}
                            className="px-6 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
                        >
                            {isLoading && <Spinner fullScreen={false} />}
                            <FiSave size={18} />
                            Update Blog
                        </button>
                    </div>
                </div>
            </form>
            </div>
        </AdminLayout>
    );
};

export default BlogEdit;
