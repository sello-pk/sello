import { LoadError, PageHeader, StatusBadge, adminButton } from "../../components/features/admin/AdminUI";
import { useState } from "react";
import {
    useGetAllCategoriesQuery,
    useCreateCategoryMutation,
    useUpdateCategoryMutation,
    useDeleteCategoryMutation,
} from "../../redux/services/adminApi";
import AdminLayout from "../../components/features/admin/AdminLayout";
import { Spinner } from "../../components/ui/Loading";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";
import { FiPlus, FiX, FiBook } from "react-icons/fi";
import ConfirmModal from "../../components/features/admin/ConfirmModal";
import ActionDropdown from "../../components/features/admin/ActionDropdown";

const BlogCategories = () => {
    const [showModal, setShowModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [categoryToDelete, setCategoryToDelete] = useState(null);
    const [editingCategory, setEditingCategory] = useState(null);
    const [formData, setFormData] = useState({
        name: "",
        slug: "",
        description: "",
        image: null,
        imagePreview: null,
    });

    const { data, isLoading, isError, error, refetch } = useGetAllCategoriesQuery({ type: "blog" });
    const [createCategory] = useCreateCategoryMutation();
    const [updateCategory] = useUpdateCategoryMutation();
    const [deleteCategory] = useDeleteCategoryMutation();

    const categories = data || [];

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: value
        }));
    };

    const handleOpenModal = () => {
        setEditingCategory(null);
        setFormData({
            name: "",
            slug: "",
            description: "",
            image: null,
            imagePreview: null,
        });
        setShowModal(true);
    };

    const handleEdit = (category) => {
        setEditingCategory(category);
        setFormData({
            name: category.name || "",
            slug: category.slug || "",
            description: category.description || "",
            image: null,
            imagePreview: category.image || null,
        });
        setShowModal(true);
    };

    const handleDeleteClick = (categoryId) => {
        setCategoryToDelete(categoryId);
        setShowDeleteModal(true);
    };

    const handleDeleteConfirm = async () => {
        if (!categoryToDelete) return;
        
        try {
            await deleteCategory(categoryToDelete).unwrap();
            toast.success("Category deleted successfully");
            refetch();
        } catch (error) {
            toast.error(error?.data?.message || "Failed to delete category");
        } finally {
            setShowDeleteModal(false);
            setCategoryToDelete(null);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        
        try {
            const submitData = new FormData();
            submitData.append("name", formData.name);
            submitData.append("slug", formData.slug);
            submitData.append("description", formData.description);
            submitData.append("type", "blog");
            if (formData.image) {
                submitData.append("image", formData.image);
            } else if (
                formData.imagePreview &&
                typeof formData.imagePreview === "string" &&
                formData.imagePreview.startsWith("http")
            ) {
                // Preserve existing image when updating without selecting a new file
                submitData.append("image", formData.imagePreview);
            }
            
            if (editingCategory) {
                await updateCategory({ 
                    categoryId: editingCategory._id, 
                    data: submitData 
                }).unwrap();
                toast.success("Category updated successfully");
            } else {
                await createCategory(submitData).unwrap();
                toast.success("Category created successfully");
            }
            
            setShowModal(false);
            setEditingCategory(null);
            setFormData({
                name: "",
                slug: "",
                description: "",
                image: null,
                imagePreview: null,
            });
            refetch();
        } catch (error) {
            toast.error(error?.data?.message || "Failed to save category");
        }
    };

    const handleImageChange = (e) => {
        const file = e.target.files[0];
        if (file) {
            setFormData((prev) => ({
                ...prev,
                image: file,
                imagePreview: URL.createObjectURL(file),
            }));
        }
    };

    return (
        <AdminLayout>
            <div>
            <PageHeader title="Blog categories" description="Groups for the blog articles.">
                <button type="button" onClick={handleOpenModal} className={adminButton.primary}><FiPlus aria-hidden size={18} /> Add a category</button>
            </PageHeader>
            {isError && <LoadError error={error} what="the categories" onRetry={refetch} />}

            {/* Categories Table */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
                <div className="overflow-x-auto admin-table-scroll">
                    <table className="w-full min-w-[760px]">
                        <thead>
                            <tr className="bg-gray-50 border-b border-gray-200">
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Name</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Slug</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Image</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Posts</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Type</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Order</th>
                                <th scope="col" className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {isLoading ? (
                                <tr>
                                    <td colSpan="4" className="px-6 py-8 text-center">
                                        <Spinner fullScreen={false} />
                                    </td>
                                </tr>
                            ) : categories.length === 0 ? (
                                <tr>
                                    <td colSpan="5" className="px-6 py-8 text-center text-gray-500">
                                        No data available
                                    </td>
                                </tr>
                            ) : (
                                categories.map((category) => (
                                    <tr key={category._id} className="hover:bg-gray-50">
                                        <td className="px-6 py-4">
                                            <div className="font-medium text-gray-900"><Link to={`/admin/blogs?category=${category._id}`} className="hover:underline" title="Show the articles in this category">{category.name}</Link></div>
                                        </td>
                                        <td className="px-6 py-4 text-gray-500">
                                            {category.slug}
                                        </td>
                                        <td className="px-6 py-4">
                                            {category.image ? (
                                                <img
                                                    src={category.image}
                                                    alt={category.name}
                                                    className="w-12 h-12 object-cover rounded"
                                                />
                                            ) : (
                                                <span className="text-xs text-gray-400">
                                                    No image
                                                </span>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-gray-600">
                                            {category.postCount || 0}
                                        </td>
                                        <td className="px-6 py-4">
                                            <StatusBadge tone="info">{category.type}</StatusBadge>
                                        </td>
                                        <td className="px-6 py-4 text-gray-600">
                                            {category.order || 0}
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <ActionDropdown
                                                onEdit={() => handleEdit(category)}
                                                onDelete={() => handleDeleteClick(category._id)}
                                                item={category}
                                                itemName="category"
                                                deleteConfirmMessage="Are you sure you want to delete this category? This action cannot be undone. Blogs in this category will need to be reassigned."
                                            />
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modal */}
            {showModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                    <div className="bg-white rounded-lg p-6 w-full max-w-md relative">
                        <button
                            onClick={() => setShowModal(false)}
                            className="absolute top-4 right-4 text-gray-500 hover:text-gray-700"
                        >
                            <FiX size={20} />
                        </button>
                        
                        <h3 className="text-lg font-semibold text-gray-900 mb-4">
                            {editingCategory ? "Edit Category" : "Add New Category"}
                        </h3>
                        
                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Category Name *
                                </label>
                                <input aria-label="Category Name"
                                    type="text"
                                    name="name"
                                    value={formData.name}
                                    onChange={handleInputChange}
                                    required
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Slug
                                </label>
                                <input aria-label="Slug"
                                    type="text"
                                    name="slug"
                                    value={formData.slug}
                                    onChange={handleInputChange}
                                    placeholder="auto-generated-from-name"
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Description
                                </label>
                                <textarea aria-label="Description"
                                    name="description"
                                    value={formData.description}
                                    onChange={handleInputChange}
                                    rows="3"
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">
                                    Category Image
                                </label>
                                <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
                                    {formData.imagePreview ? (
                                        <div className="space-y-2">
                                            <img
                                                src={formData.imagePreview}
                                                alt="Preview"
                                                className="w-24 h-24 object-cover mx-auto rounded"
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setFormData((prev) => ({
                                                        ...prev,
                                                        image: null,
                                                        imagePreview: null,
                                                    }))
                                                }
                                                className="text-sm text-red-600 hover:text-red-800"
                                            >
                                                Remove
                                            </button>
                                        </div>
                                    ) : (
                                        <div>
                                            <p className="text-sm text-gray-600 mb-2">
                                                Upload an image to represent this category.
                                            </p>
                                            <input
                                                type="file"
                                                accept="image/*"
                                                onChange={handleImageChange}
                                                className="hidden"
                                                id="blog-category-image-upload"
                                            />
                                            <label
                                                htmlFor="blog-category-image-upload"
                                                className="cursor-pointer inline-block px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90 text-sm"
                                            >
                                                Choose File
                                            </label>
                                        </div>
                                    )}
                                </div>
                            </div>
                            
                            <div className="flex justify-end gap-3 pt-4">
                                <button
                                    type="button"
                                    onClick={() => setShowModal(false)}
                                    className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-primary-500 text-white rounded-lg hover:opacity-90"
                                >
                                    {editingCategory ? "Update" : "Create"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            <ConfirmModal
                isOpen={showDeleteModal}
                onClose={() => setShowDeleteModal(false)}
                onConfirm={handleDeleteConfirm}
                title="Delete Category"
                message="Are you sure you want to delete this category? This action cannot be undone."
                confirmText="Delete"
            />
            </div>
        </AdminLayout>
    );
};

export default BlogCategories;
