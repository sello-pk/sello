// src/components/createPost/ImagesUpload.js
import React, { useState, useRef } from "react";
import toast from "react-hot-toast";
import { compressImageFiles } from "../../../utils/imageCompress";
import {
  LISTING_MAX_IMAGES as MAX_FILES,
  LISTING_MAX_TOTAL_MB,
  LISTING_MAX_FILE_MB,
  MSG_INVALID_TYPE,
  msgFileTooLarge,
  msgTotalExceeded,
  MSG_FITTED_PARTIAL,
} from "../../../constants/listingImages";

const MAX_TOTAL_BYTES = LISTING_MAX_TOTAL_MB * 1024 * 1024;
const MAX_SINGLE_BYTES = LISTING_MAX_FILE_MB * 1024 * 1024;

/** "savedCount" is the number of photos the listing already has, so old and new photos together stay within the limit. */
const ImagesUpload = ({ onImagesChange, savedCount = 0 }) => {
  const [uploads, setUploads] = useState([]);
  const [coverId, setCoverId] = useState(null);
  const [activeIndex, setActiveIndex] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const fileInputRef = useRef(null);

  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;
    processFiles(files);
    e.target.value = "";
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length > 0) processFiles(files);
  };

  const processFiles = async (files) => {
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

    const validFiles = files.filter((file) => {
      if (!allowedTypes.includes(file.type)) {
        toast.error(MSG_INVALID_TYPE);
        return false;
      }
      if (file.size > MAX_SINGLE_BYTES) {
        toast.error(msgFileTooLarge(file.name));
        return false;
      }
      return true;
    });

    if (validFiles.length === 0) return;

    const currentCount = savedCount + uploads.length;
    if (currentCount + validFiles.length > MAX_FILES) {
      const remainingSlots = MAX_FILES - currentCount;
      if (remainingSlots > 0) {
        toast.error(
          `Only ${remainingSlots} more image(s) allowed. Maximum ${MAX_FILES} per listing.`,
        );
        validFiles.splice(remainingSlots);
      } else {
        toast.error(
          `Maximum ${MAX_FILES} images per listing. Remove some first.`,
        );
        return;
      }
    }

    // Compress before adding so the live API is less likely to reject the payload size.
    setIsCompressing(true);
    toast.loading('Optimizing images for faster upload...');
    let processedFiles;
    try {
      processedFiles = await compressImageFiles(validFiles);
      toast.dismiss();
      toast.success(`Optimized ${processedFiles.length} image(s) successfully!`);
    } catch {
      toast.dismiss();
      toast.error('Image optimization failed. Proceeding with original files.');
      processedFiles = validFiles;
    } finally {
      setIsCompressing(false);
    }

    const totalExisting = uploads.reduce((s, u) => s + (u.file?.size || 0), 0);
    const totalNew = processedFiles.reduce((s, f) => s + (f.size || 0), 0);
    if (totalExisting + totalNew > MAX_TOTAL_BYTES) {
      toast.error(msgTotalExceeded());
      let acc = totalExisting;
      const fitted = [];
      for (const f of processedFiles) {
        if (acc + f.size <= MAX_TOTAL_BYTES) {
          fitted.push(f);
          acc += f.size;
        }
      }
      if (fitted.length === 0) return;
      processedFiles = fitted;
      if (fitted.length < validFiles.length) {
        toast.error(MSG_FITTED_PARTIAL);
      }
    }

    const newUploads = processedFiles.map((file, idx) => {
      const id = Date.now() + Math.random() + idx;
      return {
        id,
        file,
        preview: URL.createObjectURL(file),
        progress: 0,
        status: "uploading",
      };
    });

    setUploads((prev) => {
      const updated = [...prev, ...newUploads];
      
      // If no cover is set, use the very first image in the entire list
      if (!coverId && updated.length > 0) {
        setCoverId(updated[0].id);
      }
      
      if (onImagesChange) {
        // Reorder for the form: cover goes first
        const currentCover = updated.find(u => u.id === (coverId || (updated[0]?.id)));
        const others = updated.filter(u => u.id !== currentCover?.id);
        const ordered = currentCover ? [currentCover.file, ...others.map(o => o.file)] : updated.map(u => u.file);
        onImagesChange(ordered);
      }
      return updated;
    });

    newUploads.forEach((upload) => simulateUpload(upload));
  };

  const simulateUpload = (upload) => {
    const startTime = Date.now();
    const duration = 800;

    const animate = () => {
      const elapsed = Date.now() - startTime;
      const progress = Math.min((elapsed / duration) * 100, 100);

      setUploads((prev) =>
        prev.map((u) => (u.id === upload.id ? { ...u, progress } : u)),
      );

      if (progress < 100) {
        requestAnimationFrame(animate);
      } else {
        setUploads((prev) => {
          const updated = prev.map((u) =>
            u.id === upload.id ? { ...u, progress: 100, status: "done" } : u,
          );
          if (activeIndex === null) {
            const newIndex = updated.findIndex((u) => u.id === upload.id);
            setActiveIndex(newIndex);
          }
          return updated;
        });
      }
    };

    requestAnimationFrame(animate);
  };

  const removeFile = (id) => {
    setUploads((prev) => {
      const indexToRemove = prev.findIndex((u) => u.id === id);
      if (indexToRemove === -1) return prev;

      URL.revokeObjectURL(prev[indexToRemove].preview);
      const newUploads = prev.filter((u) => u.id !== id);

      let nextCoverId = coverId;
      if (coverId === id) {
        nextCoverId = newUploads.length > 0 ? newUploads[0].id : null;
        setCoverId(nextCoverId);
      }

      if (onImagesChange) {
        const currentCover = newUploads.find(u => u.id === nextCoverId);
        const others = newUploads.filter(u => u.id !== nextCoverId);
        const ordered = currentCover ? [currentCover.file, ...others.map(o => o.file)] : newUploads.map(u => u.file);
        onImagesChange(ordered);
      }

      if (newUploads.length === 0) {
        setActiveIndex(null);
      } else if (activeIndex === indexToRemove) {
        setActiveIndex(0);
      } else if (activeIndex > indexToRemove) {
        setActiveIndex((prevIndex) => prevIndex - 1);
      }

      return newUploads;
    });
  };

  const setAsCover = (id) => {
    setCoverId(id);
    const item = uploads.find(u => u.id === id);
    if (!item) return;

    if (onImagesChange) {
      const currentCover = item;
      const others = uploads.filter(u => u.id !== id);
      const ordered = [currentCover.file, ...others.map(o => o.file)];
      onImagesChange(ordered);
    }
  };

  const completedUploads = uploads.filter((u) => u.status === "done");
  const doneIndices = uploads
    .map((u, i) => (u.status === "done" ? i : -1))
    .filter((i) => i >= 0);

  const goToPreviousImage = (e) => {
    e.stopPropagation();
    if (doneIndices.length < 2) return;
    let pos = doneIndices.indexOf(activeIndex);
    if (pos < 0) pos = 0;
    const prevIdx =
      doneIndices[(pos - 1 + doneIndices.length) % doneIndices.length];
    setActiveIndex(prevIdx);
  };

  const goToNextImage = (e) => {
    e.stopPropagation();
    if (doneIndices.length < 2) return;
    let pos = doneIndices.indexOf(activeIndex);
    if (pos < 0) pos = 0;
    const nextIdx = doneIndices[(pos + 1) % doneIndices.length];
    setActiveIndex(nextIdx);
  };

  const openFileInput = () => fileInputRef.current?.click();

  return (
    <div className="max-w-xl mx-auto">
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp"
          multiple
          onChange={handleImageUpload}
          className="hidden"
          id="imagesFileInput"
        />

        <div
          role="button"
          tabIndex={0}
          onClick={openFileInput}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openFileInput();
            }
          }}
          className={`relative min-h-[200px] md:min-h-[220px] rounded-xl border-2 border-dashed flex items-center justify-center overflow-hidden transition-colors cursor-pointer select-none ${
            isDragging
              ? "border-primary-300 bg-primary-30/50"
              : "border-gray-300 bg-white"
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {activeIndex !== null && uploads[activeIndex]?.preview ? (
            <>
              <img
                src={uploads[activeIndex].preview}
                alt="preview"
                className="w-full h-full min-h-[200px] object-contain transition-transform duration-500 group-hover:scale-105"
              />
              {uploads[activeIndex]?.id === coverId ? (
                <div className="absolute top-3 left-3 bg-primary-500 text-white text-xs px-2 py-1 rounded-full shadow-lg flex items-center gap-1 font-bold z-10 transition-transform scale-110">
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                  </svg>
                  COVER
                </div>
              ) : (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAsCover(uploads[activeIndex].id);
                  }}
                  className="absolute top-3 left-3 bg-white/90 text-slate-700 text-[10px] uppercase tracking-wider px-2 py-1 rounded hover:bg-white shadow group font-bold border border-slate-200"
                >
                  Set as Cover
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFile(uploads[activeIndex].id);
                }}
                className="absolute top-3 right-3 bg-red-500 text-white text-xs px-2 py-1 rounded hover:bg-red-600 shadow"
              >
                Remove
              </button>
              {doneIndices.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={goToPreviousImage}
                    className="absolute left-2 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-gray-800 shadow-md ring-1 ring-black/5 transition hover:bg-white hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                  >
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M15 19l-7-7 7-7"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={goToNextImage}
                    className="absolute right-2 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-gray-800 shadow-md ring-1 ring-black/5 transition hover:bg-white hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                  >
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M9 5l7 7-7 7"
                      />
                    </svg>
                  </button>
                </>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-4 py-8 px-4">
              <div className="flex items-center justify-center w-14 h-14 rounded-xl bg-primary-500">
                <svg
                  className="w-8 h-8 text-white"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.8}
                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </div>
              <p className="text-gray-700 text-sm text-center">
                Drop your images here. or{" "}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFileInput();
                  }}
                  className="text-primary-400 font-medium hover:text-primary-500 hover:underline focus:outline-none"
                >
                  browse
                </button>
              </p>
            </div>
          )}
        </div>

        {(isCompressing || uploads.some((u) => u.status === "uploading")) && (
          <div className="px-4 py-3 space-y-2 border-t border-gray-100">
            {isCompressing && (
              <p className="text-sm text-gray-600">
                Optimizing images for faster upload...
              </p>
            )}
            {uploads
              .filter((u) => u.status === "uploading")
              .map((upload) => (
                <div key={upload.id} className="flex flex-col gap-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-700 truncate pr-2">
                      {upload.file.name}
                    </span>
                    <span className="text-primary-500 font-medium shrink-0">
                      {Math.round(upload.progress)}%
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-1.5">
                    <div
                      className="h-1.5 rounded-full bg-primary-500 transition-all"
                      style={{ width: `${upload.progress}%` }}
                    />
                  </div>
                </div>
              ))}
          </div>
        )}

        <div className="px-4 py-3 border-t border-gray-100 bg-gray-50/50">
          <p className="text-xs text-gray-500 text-center">
            Up to {MAX_FILES} photos, {LISTING_MAX_TOTAL_MB}MB total, JPG, PNG,
            WebP. Use high-quality images to attract more buyers. Your full photo is kept. Lists show
            the middle of it, so keep the vehicle in the centre.
          </p>
        </div>

        {completedUploads.length > 0 && (
          <div className="flex justify-center py-3 gap-2 flex-wrap">
            {uploads.map(
              (upload, idx) =>
                upload.status === "done" && (
                  <button
                    type="button"
                    key={upload.id}
                    onClick={() => setActiveIndex(idx)}
                    className={`w-3 h-3 rounded-full transition-colors relative ${
                      activeIndex === idx
                        ? "bg-primary-300 ring-2 ring-primary-300 ring-offset-1"
                        : "bg-gray-300 hover:bg-gray-400"
                    }`}
                  >
                    {upload.id === coverId && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-primary-500 rounded-full border border-white" />
                    )}
                  </button>
                ),
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ImagesUpload;
