import { CommercialInput } from "../../../components/utils/filter/CommercialFields";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { FiChevronRight, FiEdit, FiPlus, FiTrash2, FiXCircle, FiZap } from "react-icons/fi";
import {
  useGetAuctionsQuery, useGetLiveAuctionQuery, useGetLotBidsQuery, useGetMyInspectionReportsQuery, useGetMyAuctionSubmissionsQuery, useGetMyAuctionWatchlistQuery, useGetMyCarsQuery,
  useGetMyTokenPaymentsQuery, useGetMyWonAuctionsQuery, useSubmitCarToAuctionMutation,
} from "../../../redux/services/api";
import SearchableSelect from "../../../components/common/SearchableSelect";
import { useCarCategories } from "../../../hooks/useCarCategories";
import { getErrorMessage } from "../../../utils/errorHandler";
import { businessButton, businessInput } from "../../../utils/businessMembershipFormat";
import MyAuctionMoney from "../../../components/payments/MyAuctionMoney";
import MySaleFees from "../../../components/payments/MySaleFees";
import { DownloadInspectionReport, LotInspectionReport } from "../../../components/features/CarInspection/InspectionReport";
import useAuctionClock from "../../../hooks/useAuctionClock";
import { withSaleFee } from "../../../utils/saleFee";
import { inspectionSecondary } from "../../../components/features/CarInspection/inspectionStyles";

const createEmptyAuctionForm = () => ({
  make: "",
  model: "",
  year: "",
  mileage: "",
  condition: "Used",
  fuelType: "",
  transmission: "",
  colorExterior: "",
  country: "",
  state: "",
  city: "",
  location: "",
  startingBid: "",
  reservePrice: "",
  buyNowPrice: "",
  auctionId: "",
  carId: "",
  images: [],
  inspectionReportFile: null,
  inspectionBookingId: "",
});

const MAX_AUCTION_INSPECTION_REPORT_BYTES = 10 * 1024 * 1024; // 10MB
const REPORT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
const plain = (value) => String(value ?? "").trim().toLowerCase();

/** Sends an existing listing or a new vehicle to an auction. The server decides its first status. */
function SubmitVehicleDialog({ user, auctionOptions, onClose }) {
  const [currentStep, setCurrentStep] = useState(1);
  const [newCar, setNewCar] = useState(() => ({
    ...createEmptyAuctionForm(),
    contactNumber: String(user?.phone || user?.dealerInfo?.businessPhone || user?.dealerInfo?.whatsappNumber || "").replace(/[\s()-]/g, ""),
  }));
  const validContact = /^\+?\d{9,15}$/.test(newCar.contactNumber || "");
  const photoInputRef = useRef(null);
  const [submitCarToAuction, { isLoading: isSubmittingAuctionCar }] = useSubmitCarToAuctionMutation();
  const { data: ownCars } = useGetMyCarsQuery({ page: 1, limit: 100, status: "active" });
  const listings = (ownCars?.cars || []).filter((car) => !car.auctionLot);
  // Only the seller's own SELLO reports for this same vehicle can be attached.
  const { data: savedReports = [] } = useGetMyInspectionReportsQuery();
  const chosen = newCar.carId ? listings.find((car) => car._id === newCar.carId) : newCar;
  const reports = savedReports.filter((row) => chosen && ((newCar.carId && String(row.vehicle.listing || "") === newCar.carId) ||
    ["make", "model", "year"].every((key) => plain(row.vehicle[key]) === plain(chosen[key]))));
  const savedReport = reports.find((row) => row.id === newCar.inspectionBookingId);
  const hasReport = Boolean(savedReport || newCar.inspectionReportFile);
  const reserveTooLow = Boolean(newCar.reservePrice) && Number(newCar.reservePrice) < Number(newCar.startingBid);
  useEffect(() => {
    const close = (event) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  const {
    makes,
    years,
    countries,
    states,
    cities,
    getModelsByMake,
    getStatesByCountry,
    getCitiesByCountry,
    getCitiesByState,
    isLoading: auctionCategoryLoading,
  } = useCarCategories("Car");

  const selectedMake = useMemo(
    () => makes.find((item) => item.name === newCar.make),
    [makes, newCar.make],
  );
  const availableAuctionModels = useMemo(() => {
    if (!selectedMake?._id) return [];
    return getModelsByMake?.[selectedMake._id] || [];
  }, [getModelsByMake, selectedMake]);
  const selectedCountry = useMemo(
    () => countries.find((item) => item.name === newCar.country),
    [countries, newCar.country],
  );
  const selectedState = useMemo(
    () => states.find((item) => item.name === newCar.state),
    [states, newCar.state],
  );
  const availableAuctionStates = useMemo(() => {
    if (!selectedCountry?._id) return states;
    return getStatesByCountry?.[selectedCountry._id] || [];
  }, [getStatesByCountry, selectedCountry, states]);
  const availableAuctionCities = useMemo(() => {
    if (selectedState?._id) {
      return getCitiesByState?.[selectedState._id] || [];
    }
    if (selectedCountry?._id) {
      return getCitiesByCountry?.[selectedCountry._id] || [];
    }
    return cities;
  }, [
    cities,
    getCitiesByCountry,
    getCitiesByState,
    selectedCountry,
    selectedState,
  ]);

  const updateAuctionForm = useCallback((field, value) => {
    setNewCar((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "make") {
        next.model = "";
      }
      if (field === "country") {
        next.state = "";
        next.city = "";
      }
      if (field === "state") {
        next.city = "";
      }
      if (field === "city" && !prev.location) {
        next.location = value;
      }
      return next;
    });
  }, []);

  const closeAuctionModal = useCallback(() => {
    setNewCar((prev) => {
      (prev.images || []).forEach((item) => {
        if (item?.preview) URL.revokeObjectURL(item.preview);
      });
      return createEmptyAuctionForm();
    });
    onClose();
  }, [onClose]);

  const MAX_PHOTOS = 15;
  const MIN_PHOTOS = 3;
  const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png"];

  // Compress image before upload
  const compressImage = (file) => {
    return new Promise((resolve) => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const img = new Image();

      img.onload = () => {
        // Calculate new dimensions (max 1200px)
        const MAX_WIDTH = 1200;
        const MAX_HEIGHT = 1200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;

        // Draw and compress
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            resolve(
              new File([blob], file.name, {
                type: "image/jpeg",
                lastModified: Date.now(),
              }),
            );
          },
          "image/jpeg",
          0.8, // 80% quality
        );
      };

      img.src = URL.createObjectURL(file);
    });
  };

  const processPhotoFiles = async (files) => {
    const list = Array.from(files).filter((f) =>
      ALLOWED_TYPES.includes(f.type),
    );
    const valid = [];

    for (const file of list) {
      if (file.size > 15 * 1024 * 1024) {
        toast.error(`${file.name} is too large. Max 15MB per individual image, 40MB total.`);
        continue;
      }

      try {
        // Compress image
        const compressedFile = await compressImage(file);
        valid.push({
          file: compressedFile,
          preview: URL.createObjectURL(compressedFile),
        });
      } catch (error) {
        console.error("Image compression failed:", error);
        // Use original if compression fails
        valid.push({ file, preview: URL.createObjectURL(file) });
      }
    }

    const current = newCar.images || [];
    if (current.length + valid.length > MAX_PHOTOS) {
      toast.error(`Maximum ${MAX_PHOTOS} photos. Remove some first.`);
      valid.splice(MAX_PHOTOS - current.length);
    }
    if (valid.length)
      setNewCar((prev) => ({
        ...prev,
        images: [...(prev.images || []), ...valid],
      }));
  };

  const handlePhotoSelect = (e) => {
    const files = e.target.files;
    if (files?.length) processPhotoFiles(files);
    e.target.value = "";
  };

  const handlePhotoRemove = (index) => {
    setNewCar((prev) => {
      const next = [...(prev.images || [])];
      const item = next.splice(index, 1)[0];
      if (item?.preview) URL.revokeObjectURL(item.preview);
      return { ...prev, images: next };
    });
  };

  const handlePhotoDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const handlePhotoDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const files = e.dataTransfer?.files;
    if (files?.length) processPhotoFiles(files);
  };

  const handleSetCover = (index) => {
    setNewCar((prev) => {
      const images = [...(prev.images || [])];
      if (index <= 0 || index >= images.length) return prev;
      const target = images.splice(index, 1)[0];
      images.unshift(target);
      return { ...prev, images };
    });
  };

  const handleSubmitAuctionCar = async () => {
    // Validate that either an existing car is selected OR new car details are provided
    const hasNewCarDetails = newCar.make && newCar.model && newCar.year;
    const hasExistingCar = newCar.carId;

    if (!newCar.auctionId || !newCar.startingBid) {
      toast.error("Select auction and starting bid");
      return;
    }

    if (!hasExistingCar && !hasNewCarDetails) {
      toast.error(
        "Please either select an existing listing or provide vehicle details in previous steps",
      );
      return;
    }
    if (!hasReport) {
      toast.error("Choose one of your SELLO reports or upload an inspection report.");
      return;
    }

    // Show progress toast
    const progressToast = toast.loading("Uploading images and documents...", {
      duration: 0,
    });

    try {
      const submissionData = {
        auctionId: newCar.auctionId,
        startingBid: Number(newCar.startingBid),
        reservePrice: Number(newCar.reservePrice),
        buyNowPrice: newCar.buyNowPrice
          ? Number(newCar.buyNowPrice)
          : undefined,
        ...(savedReport ? { inspectionBookingId: savedReport.id } : { inspectionReportFile: newCar.inspectionReportFile }),
      };

      // Include carId only if selecting an existing car
      if (hasExistingCar) {
        submissionData.carId = newCar.carId;
      } else {
        // Include new car details if creating a new listing
        const carDetails = {
          make: newCar.make,
          model: newCar.model,
          year: newCar.year,
          mileage: newCar.mileage,
          seatingCapacity: newCar.seatingCapacity || undefined,
          condition: newCar.condition,
          fuelType: newCar.fuelType,
          transmission: newCar.transmission,
          colorExterior: newCar.colorExterior,
          country: newCar.country,
          city: newCar.city,
          location: newCar.location,
          images: newCar.images || [],
        };

        Object.assign(submissionData, {
          ...carDetails,
          title: `${newCar.year} ${newCar.make} ${newCar.model}`,
          description: `Vehicle submitted for auction: ${newCar.year} ${newCar.make} ${newCar.model}`,
          price: Number(newCar.startingBid),
          vehicleType: "Car",
          city: carDetails.city || "Not specified",
          country: carDetails.country || "Pakistan",
          features: [],
          fuelType: carDetails.fuelType || "Petrol",
          colorExterior: carDetails.colorExterior || "N/A",
          condition: carDetails.condition || "Used",
          transmission: carDetails.transmission || "Manual",
          contactNumber: newCar.contactNumber,
          warranty: "Doesn't Apply",
          ownerType: "Dealer",
          geoLocation: {
            type: "Point",
            coordinates: [0, 0],
          },
          location:
            carDetails.location ||
            carDetails.city ||
            user?.dealerInfo?.city ||
            "Not specified",
        });

        if (carDetails.images && carDetails.images.length > 0) {
          submissionData.images = carDetails.images.map(
            (img) => img.file || img,
          );
        }
      }

      const agreed = await withSaleFee((acceptSaleFee) => submitCarToAuction({ ...submissionData, acceptSaleFee }).unwrap());
      if (!agreed) return toast.dismiss(progressToast);

      // Dismiss progress toast and show success
      toast.dismiss(progressToast);
      toast.success("Vehicle submitted to the auction");
      closeAuctionModal();
    } catch (error) {
      // Dismiss progress toast and show error
      toast.dismiss(progressToast);

      const errorMessage = getErrorMessage(error);

      // Ensure we always have a meaningful error message
      const displayMessage = errorMessage || "Failed to submit vehicle to auction. Please try again.";

      if (displayMessage.includes("Auction not accepting submissions")) {
        toast.error("Selected auction is not open for submissions. Please choose a draft, scheduled, or live auction.");
      } else {
        toast.error(displayMessage);
      }
    }
  };

  return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col">
              <div className="px-4 sm:px-6 py-4 border-b border-gray-200 flex items-center justify-between">
                <h3 className="text-xl font-bold text-gray-900">
                  Submit Vehicle for Auction
                </h3>
                <button
                  type="button"
                  onClick={closeAuctionModal}
                  className="p-1 text-gray-400 hover:text-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  aria-label="Close"
                >
                  <FiXCircle size={24} />
                </button>
              </div>

              {/* Steps Indicator */}
              <div className="px-4 sm:px-6 py-4 border-b border-gray-200 bg-gray-50/50">
                <div className="flex items-center justify-between">
                  {[
                    { num: 1, title: "Vehicle" },
                    { num: 2, title: "Photos" },
                    { num: 3, title: "Report and pricing" },
                  ].map((step, index) => (
                    <React.Fragment key={step.num}>
                      <div
                        className={`flex items-center gap-2 cursor-pointer ${currentStep >= step.num ? "text-primary-600" : "text-gray-400"}`}
                        onClick={() => { if (step.num < currentStep) setCurrentStep(newCar.carId && step.num === 2 ? 1 : step.num); }}
                      >
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                            currentStep >= step.num
                              ? "bg-primary-500 text-white"
                              : "bg-gray-200 text-gray-500"
                          }`}
                        >
                          {step.num}
                        </div>
                        <span className="hidden sm:inline text-sm font-medium">
                          {step.title}
                        </span>
                      </div>
                      {index < 2 && (
                        <div
                          className={`flex-1 h-0.5 mx-2 transition-colors ${currentStep > step.num ? "bg-primary-500" : "bg-gray-200"}`}
                        />
                      )}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">
                {/* Step 1: Vehicle */}
                {currentStep === 1 && (
                  <label className="mb-5 block text-sm font-medium text-gray-700">
                    Use one of my listings
                    <select
                      value={newCar.carId}
                      onChange={(e) => {
                        const selected = listings.find((car) => car._id === e.target.value);
                        setNewCar((prev) => ({ ...prev, carId: e.target.value, startingBid: prev.startingBid || (selected?.price ? String(selected.price) : "") }));
                      }}
                      className={businessInput}
                    >
                      <option value="">No, I will enter a new vehicle</option>
                      {listings.map((car) => <option key={car._id} value={car._id}>{car.year} {car.make} {car.model}</option>)}
                    </select>
                  </label>
                )}
                {currentStep === 1 && !newCar.carId && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm font-medium text-gray-700 sm:col-span-2">
                      Contact number *
                      <input type="tel" value={newCar.contactNumber} placeholder="e.g. 03001234567" className={businessInput}
                        aria-invalid={Boolean(newCar.contactNumber) && !validContact}
                        onChange={(e) => updateAuctionForm("contactNumber", e.target.value.replace(/[\s()-]/g, ""))} />
                      {newCar.contactNumber && !validContact && <span className="mt-1 block text-sm text-rose-800">Enter 9 to 15 digits.</span>}
                    </label>
                    <SearchableSelect
                      label="Make"
                      value={newCar.make}
                      onChange={(value) => updateAuctionForm("make", value)}
                      options={makes.map((make) => ({
                        value: make.name,
                        label: make.name,
                      }))}
                      placeholder={
                        auctionCategoryLoading ? "Loading makes..." : "Select make"
                      }
                      isLoading={auctionCategoryLoading}
                      required
                    />
                    <SearchableSelect
                      label="Model"
                      value={newCar.model}
                      onChange={(value) => updateAuctionForm("model", value)}
                      options={availableAuctionModels.map((model) => ({
                        value: model.name,
                        label: model.name,
                      }))}
                      placeholder={
                        newCar.make ? "Select model" : "Select make first"
                      }
                      disabled={!newCar.make}
                      isLoading={auctionCategoryLoading}
                      required
                    />
                    <SearchableSelect
                      label="Year"
                      value={newCar.year}
                      onChange={(value) => updateAuctionForm("year", value)}
                      options={years.map((year) => ({
                        value: year.name,
                        label: year.name,
                      }))}
                      placeholder={
                        auctionCategoryLoading ? "Loading years..." : "Select year"
                      }
                      isLoading={auctionCategoryLoading}
                      required
                    />
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Mileage (km) *
                      </label>
                      <input
                        type="number"
                        value={newCar.mileage}
                        onChange={(e) =>
                          setNewCar({ ...newCar, mileage: e.target.value })
                        }
                        placeholder="e.g. 35000"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      />
                    </div>
                    <CommercialInput name="seatingCapacity" value={newCar.seatingCapacity} onChange={(name, value) => setNewCar((old) => ({ ...old, [name]: value }))} />
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Condition *
                      </label>
                      <select
                        value={newCar.condition}
                        onChange={(e) => updateAuctionForm("condition", e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      >
                        <option value="Used">Used</option>
                        <option value="New">New</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Fuel Type
                      </label>
                      <select
                        value={newCar.fuelType}
                        onChange={(e) => updateAuctionForm("fuelType", e.target.value)}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      >
                        <option value="">Select fuel type</option>
                        <option value="Petrol">Petrol</option>
                        <option value="Diesel">Diesel</option>
                        <option value="Hybrid">Hybrid</option>
                        <option value="Electric">Electric</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Transmission
                      </label>
                      <select
                        value={newCar.transmission}
                        onChange={(e) =>
                          updateAuctionForm("transmission", e.target.value)
                        }
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      >
                        <option value="">Select transmission</option>
                        <option value="Automatic">Automatic</option>
                        <option value="Manual">Manual</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Exterior Color
                      </label>
                      <input
                        type="text"
                        value={newCar.colorExterior}
                        onChange={(e) =>
                          updateAuctionForm("colorExterior", e.target.value)
                        }
                        placeholder="e.g. White"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      />
                    </div>
                    <SearchableSelect
                      label="Country"
                      value={newCar.country}
                      onChange={(value) => updateAuctionForm("country", value)}
                      options={countries.map((country) => ({
                        value: country.name,
                        label: country.name,
                      }))}
                      placeholder={
                        auctionCategoryLoading
                          ? "Loading countries..."
                          : "Select country"
                      }
                      isLoading={auctionCategoryLoading}
                    />
                    <SearchableSelect
                      label="State"
                      value={newCar.state}
                      onChange={(value) => updateAuctionForm("state", value)}
                      options={availableAuctionStates.map((state) => ({
                        value: state.name,
                        label: state.name,
                      }))}
                      placeholder={
                        newCar.country ? "Select state" : "Select country first"
                      }
                      disabled={!newCar.country}
                      isLoading={auctionCategoryLoading}
                    />
                    <SearchableSelect
                      label="City"
                      value={newCar.city}
                      onChange={(value) => updateAuctionForm("city", value)}
                      options={availableAuctionCities.map((city) => ({
                        value: city.name,
                        label: city.name,
                      }))}
                      placeholder={
                        newCar.country ? "Select city" : "Select country first"
                      }
                      disabled={!newCar.country}
                      isLoading={auctionCategoryLoading}
                    />
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Location
                      </label>
                      <input
                        type="text"
                        value={newCar.location}
                        onChange={(e) =>
                          updateAuctionForm("location", e.target.value)
                        }
                        placeholder="Area, showroom, or auction pickup point"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* Step 2: Photos */}
                {currentStep === 2 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-semibold text-gray-900 mb-2">
                        Vehicle Photos
                      </h3>
                      <p className="text-sm text-gray-500 mb-4">
                        Upload at least 3 photos. Include exterior (front, back,
                        sides), interior, and engine bay.
                      </p>
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/jpg,image/png"
                        multiple
                        className="hidden"
                        onChange={handlePhotoSelect}
                      />
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => photoInputRef.current?.click()}
                        onKeyDown={(e) =>
                          e.key === "Enter" && photoInputRef.current?.click()
                        }
                        onDragOver={handlePhotoDragOver}
                        onDrop={handlePhotoDrop}
                        className="border-2 border-dashed border-gray-300 rounded-xl p-8 text-center cursor-pointer transition-colors hover:border-primary-400 hover:bg-primary-50/30 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                      >
                        <FiPlus
                          className="mx-auto text-primary-500 mb-2"
                          size={32}
                        />
                        <p className="text-gray-700 font-medium">
                          Click to upload images
                        </p>
                        <p className="text-sm text-gray-500 mt-1">
                          PNG, JPG up to 10MB each
                        </p>
                        {(newCar.images?.length || 0) > 0 && (
                          <p className="text-sm text-primary-600 mt-2 font-medium">
                            {newCar.images?.length || 0} photo(s) added
                          </p>
                        )}
                      </div>
                      {(newCar.images?.length || 0) > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-4">
                          {(newCar.images || []).map((item, index) => (
                            <div
                              key={index}
                              className="relative rounded-lg overflow-hidden border border-gray-200 bg-gray-100 aspect-square group"
                            >
                              <img
                                src={item.preview}
                                alt={`Preview ${index + 1}`}
                                className="w-full h-full object-contain object-center"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePhotoRemove(index);
                                }}
                                className="absolute top-1 right-1 p-1.5 bg-red-500 text-white rounded-full opacity-90 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-white"
                                aria-label="Remove photo"
                              >
                                <FiTrash2 size={14} />
                              </button>

                              {index === 0 ? (
                                <div className="absolute bottom-0 left-0 right-0 bg-primary-500/90 text-white text-[10px] font-bold py-1 text-center backdrop-blur-sm">
                                  COVER IMAGE
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSetCover(index);
                                  }}
                                  className="absolute bottom-0 left-0 right-0 bg-black/40 hover:bg-black/60 text-white text-[10px] font-medium py-1 text-center backdrop-blur-sm transition-colors opacity-0 group-hover:opacity-100"
                                >
                                  SET AS COVER
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {(newCar.images?.length || 0) > 0 &&
                        (newCar.images?.length || 0) < MIN_PHOTOS && (
                          <p className="text-sm text-primary-500 mt-2">
                            Add at least {MIN_PHOTOS} photos to continue.
                          </p>
                        )}
                    </div>
                  </div>
                )}

                {/* Step 3: Report and pricing */}
                {currentStep === 3 && (
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Select Auction *
                      </label>
                      <select
                        value={newCar.auctionId}
                        onChange={(e) =>
                          setNewCar({ ...newCar, auctionId: e.target.value })
                        }
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      >
                        <option value="">Select an auction</option>
                        {auctionOptions.map((a) => (
                          <option key={a._id} value={a._id}>
                            {a.title} ({a.status === "live" ? `live, ends ${when(a.endTime)}` : `starts ${when(a.startTime)}${a.durationDays ? `, open ${a.durationDays} days` : ""}`})
                          </option>
                        ))}
                      </select>
                      {auctionOptions.length === 0 && (
                        <p className="text-xs text-primary-600 mt-1">
                          No auction is open for submissions right now. Please try again when SELLO announces the next one.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Starting Bid (PKR) *
                      </label>
                      <input
                        type="number"
                        value={newCar.startingBid}
                        onChange={(e) =>
                          updateAuctionForm("startingBid", e.target.value)
                        }
                        placeholder="e.g. 3000000"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none text-lg"
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        Minimum starting price for bidding
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Minimum (Reserve) Price (PKR) *
                      </label>
                      <input
                        type="number"
                        value={newCar.reservePrice}
                        onChange={(e) =>
                          updateAuctionForm("reservePrice", e.target.value)
                        }
                        placeholder="Minimum price you'll accept"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      />
                      <p className="text-xs text-gray-500 mt-1">
                        The car never sells below this price. Bidding continues above it until the auction ends, and the highest bid wins.
                      </p>
                      {reserveTooLow && <p className="mt-1 text-sm text-rose-800">The reserve price cannot be lower than the starting bid.</p>}
                    </div>

                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <FiZap className="text-emerald-600" size={20} />
                        <label className="text-emerald-800 font-medium">
                          Buy It Now Price (PKR)
                        </label>
                      </div>
                      <input
                        type="number"
                        value={newCar.buyNowPrice}
                        onChange={(e) =>
                          updateAuctionForm("buyNowPrice", e.target.value)
                        }
                        placeholder="Instant purchase price"
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 focus:outline-none"
                      />
                      <p className="text-xs text-emerald-700 mt-2">
                        Allow buyers to skip bidding and purchase immediately at
                        this price (optional)
                      </p>
                    </div>

                    <div className="bg-primary-50 border border-primary-200 rounded-xl p-4">
                      <label className="block text-sm font-medium text-primary-500 mb-2">
                        Inspection Report *
                      </label>
                      {reports.length > 0 && <fieldset className="mb-3 space-y-2"><legend className="mb-1 text-sm font-medium text-gray-900">Use a report from your SELLO account</legend>
                        {reports.map((row) => <label key={row.id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-gray-300 bg-white p-3 text-sm">
                          <input type="radio" name="saved-report" className="mt-1" checked={newCar.inspectionBookingId === row.id} onChange={() => setNewCar((prev) => ({ ...prev, inspectionBookingId: row.id }))} />
                          <span className="min-w-0"><span className="block font-medium text-gray-900">{vehicle(row.vehicle)} · {when(row.completedAt)}</span>
                            <span className="block break-all text-gray-600">{row.providerName} · Report ID {row.id}</span></span></label>)}
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-gray-300 bg-white p-3 text-sm">
                          <input type="radio" name="saved-report" checked={!newCar.inspectionBookingId} onChange={() => setNewCar((prev) => ({ ...prev, inspectionBookingId: "" }))} />Upload a different report</label>
                      </fieldset>}
                      {savedReport && <p className="text-xs text-gray-600">Signed-in bidders can read the findings and photos. The registration number, VIN and your contact details stay hidden. A photo may show the number plate.</p>}
                      {!savedReport && <><p className="text-xs text-gray-700 mb-2">
                        Upload the inspection report as a PDF or photo. No report yet? <Link className="font-semibold underline" to="/car-inspection">Book a vehicle inspection</Link> first.
                      </p>
                      <input
                        type="file"
                        aria-label="Upload inspection report"
                        accept={REPORT_ACCEPT}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file && file.size > MAX_AUCTION_INSPECTION_REPORT_BYTES) {
                            toast.error("Inspection report is too large. Keep it under 10MB.");
                            e.target.value = "";
                            return;
                          }
                          setNewCar((prev) => ({ ...prev, inspectionReportFile: file || null }));
                        }}
                        className="w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-primary-500 file:text-slate-950 file:font-medium"
                      /></>}
                      {!savedReport && newCar.inspectionReportFile && (
                        <p className="text-xs text-emerald-700 mt-2">
                          Selected: {newCar.inspectionReportFile.name}
                        </p>
                      )}
                      <p className="text-xs text-gray-500 mt-2">SELLO shows the report as the inspector wrote it. It is not a government verification.</p>
                    </div>

                  </div>
                )}
              </div>

              {/* Navigation Buttons */}
              <div className="px-4 sm:px-6 py-4 border-t border-gray-200 flex justify-between gap-3 bg-gray-50/50">
                <button
                  type="button"
                  onClick={() => {
                    if (currentStep === 1) closeAuctionModal();
                    else setCurrentStep(newCar.carId ? 1 : currentStep - 1);
                  }}
                  className={inspectionSecondary}
                >
                  {currentStep === 1 ? "Cancel" : "Back"}
                </button>

                {currentStep < 3 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentStep(newCar.carId ? 3 : currentStep + 1)}
                    disabled={
                      (currentStep === 1 && !newCar.carId &&
                        (!newCar.make ||
                          !newCar.model ||
                          !newCar.year ||
                          !newCar.mileage ||
                          !validContact ||
                          !newCar.condition)) ||
                      (currentStep === 2 &&
                        (newCar.images?.length || 0) < MIN_PHOTOS)
                    }
                    className="px-5 py-2.5 bg-primary-500 text-slate-950 rounded-lg hover:bg-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 font-medium transition-colors"
                  >
                    Next
                    <FiChevronRight size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmitAuctionCar}
                    disabled={
                      isSubmittingAuctionCar ||
                      auctionOptions.length === 0 ||
                      !hasReport || !newCar.reservePrice || reserveTooLow ||
                      !newCar.startingBid ||
                      !newCar.auctionId ||
                      (!newCar.carId &&
                        !(newCar.make && newCar.model && newCar.year))
                    }
                    className="px-5 py-2.5 bg-primary-500 text-slate-950 rounded-lg hover:bg-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed font-medium transition-colors"
                  >
                    {isSubmittingAuctionCar
                      ? "Submitting..."
                      : "Submit to auction"}
                  </button>
                )}
              </div>
            </div>
          </div>
  );
}

const card = "min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
const money = (value) => `PKR ${Number(value || 0).toLocaleString("en-PK")}`;
const when = (value) => value ? new Date(value).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) : "";
const vehicle = (car) => [car?.year, car?.make, car?.model].filter(Boolean).join(" ") || "Vehicle";
const views = [["submissions", "My submissions"], ["events", "Live and upcoming"], ["won", "Won cars and payments"], ["watchlist", "Watchlist"], ["tokens", "Token balance"], ["fees", "SELLO fees"], ["auction-money", "Auction money"]];
const lotStates = {
  pending: ["Waiting for approval", "bg-amber-100 text-amber-900"], approved: ["Approved", "bg-emerald-100 text-emerald-800"], live: ["Live now", "bg-emerald-100 text-emerald-800"],
  sold: ["Sold", "bg-slate-200 text-slate-800"], unsold: ["Not sold", "bg-slate-200 text-slate-800"], rejected: ["Rejected", "bg-rose-100 text-rose-900"], withdrawn: ["Withdrawn", "bg-slate-200 text-slate-800"],
};
const paymentStates = { pending: "Under review", verified: "Verified", rejected: "Rejected", refunded: "Refunded" };

const payments = {
  completed: ["Buyer has paid", "bg-emerald-100 text-emerald-800"], pending: ["Waiting for the buyer's payment", "bg-amber-100 text-amber-900"], failed: ["Buyer's payment failed, still open", "bg-amber-100 text-amber-900"],
  expired: ["Buyer did not pay in time", "bg-rose-100 text-rose-900"], refunded: ["Sale closed, money returned to the buyer", "bg-slate-200 text-slate-800"], disputed: ["Under review by SELLO", "bg-amber-100 text-amber-900"],
};
const left = (end, now) => {
  const seconds = Math.max(0, Math.floor((new Date(end) - now) / 1000));
  if (!seconds) return "Closing now";
  const [days, hours, minutes] = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60];
  return days ? `${days}d ${hours}h ${minutes}m` : `${hours}h ${minutes}m ${seconds % 60}s`;
};

function BidHistory({ id }) {
  const { data: bids = [], isLoading, isError } = useGetLotBidsQuery(id, { refetchOnMountOrArgChange: true });
  if (isLoading) return <p role="status" className="text-sm text-slate-600">Loading bids…</p>;
  if (isError) return <p role="alert" className="text-sm">Could not load the bids.</p>;
  return bids.length ? <ul className="divide-y divide-slate-100 rounded-xl bg-slate-50 px-4 text-sm">{bids.map((bid, index) => <li key={bid._id} className="flex flex-wrap justify-between gap-2 py-2">
    <span className="text-slate-600">{bid.bidderName} · {when(bid.createdAt)}</span><strong className="tabular-nums">{money(bid.amount)}{index === 0 ? " · highest" : ""}</strong></li>)}</ul>
    : <p className="text-sm text-slate-600">No bids yet.</p>;
}

/** One submitted vehicle: status, clock, price, bids, result, payment and its inspection report. */
function Submission({ lot, canEdit }) {
  const running = lot.auction?.status === "live" && ["approved", "live"].includes(lot.status);
  const now = useAuctionClock(running);
  const [panel, setPanel] = useState(null);
  const closed = ["sold", "unsold"].includes(lot.status);
  const facts = [
    ["Auction", lot.auction?.title], ["Reserve price", lot.reservePrice ? money(lot.reservePrice) : "Not set"],
    [closed ? "Highest valid bid" : "Highest bid", lot.bidCount ? money(lot.currentBid) : "No bids yet"], ["Bids", lot.bidCount ? `${lot.bidCount} from ${lot.bidders} ${lot.bidders === 1 ? "bidder" : "bidders"}` : "0"],
    ...(lot.bidCount && lot.reservePrice ? [["Reserve reached", lot.reserveMet ? "Yes" : closed ? "No" : "Not yet"]] : []),
    running ? ["Time left", left(lot.auction.endTime, now)] : ["Started", when(lot.auction?.startTime)],
    [closed ? "Ended" : "Ends", lot.auction?.status === "draft" ? "" : when(lot.auction?.endTime)],
    ...(lot.winner ? [["Winner", `${lot.winner.name}${lot.winner.yard ? " (bid in the yard)" : ""}`]] : []),
    ...(lot.payment?.state === "pending" || lot.payment?.state === "failed" ? [["Payment due by", when(lot.payment.deadline)]] : []),
  ].filter(([, value]) => value);
  const toggle = (name) => setPanel(panel === name ? null : name);
  return <li className="space-y-3 py-5 first:pt-0 last:pb-0">
    <div className="flex items-start gap-3">{lot.car?.images?.[0] && <img src={lot.car.images[0]} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-lg bg-slate-100 object-cover" />}
      <div className="min-w-0"><p className="font-semibold">{vehicle(lot.car)}</p><p className="mt-1 flex flex-wrap gap-2">{[lotStates[lot.status], payments[lot.payment?.state]].filter(Boolean).map(([label, style]) =>
        <span key={label} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{label}</span>)}</p></div></div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">{facts.map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold tabular-nums">{value}</dd></div>)}</dl>
    {running && lot.reserveMet && <p className="text-sm text-slate-600">The reserve price is reached. Bidding stays open until the time ends, and the highest bid wins.</p>}
    {lot.status === "rejected" && <p className="text-sm text-slate-600">SELLO did not approve this vehicle. Contact support for the reason.</p>}
    <div className="flex flex-wrap gap-2">
      {["pending", "approved", "rejected"].includes(lot.status) && lot.car && canEdit && <Link className={inspectionSecondary} to={`/edit-auction-car/${lot.car._id}`}><FiEdit aria-hidden size={15} />Edit</Link>}
      {["approved", "live"].includes(lot.status) && <Link className={inspectionSecondary} to={`/auctions/car-detail?id=${lot._id}`}>View</Link>}
      {lot.bidCount > 0 && <button type="button" className={inspectionSecondary} aria-expanded={panel === "bids"} onClick={() => toggle("bids")}>{panel === "bids" ? "Hide bid history" : "Bid history"}</button>}
      {(lot.inspectionBooking || lot.inspectionReportPdfUrl) && <button type="button" className={inspectionSecondary} aria-expanded={panel === "report"} onClick={() => toggle("report")}>{panel === "report" ? "Hide report options" : "Inspection report"}</button>}
    </div>
    {panel === "bids" && <BidHistory id={lot._id} />}
    {panel === "report" && (lot.inspectionBooking ? <DownloadInspectionReport id={lot.inspectionBooking} share /> : <LotInspectionReport id={lot._id} />)}
  </li>;
}

function Row({ image, title, lines, badge, children }) {
  return <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {image && <img src={image} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-lg bg-slate-100 object-cover" />}
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-2 font-semibold">{title}{badge && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badge[1]}`}>{badge[0]}</span>}</p>
        {lines.filter(Boolean).map((line) => <p key={line} className="text-sm text-slate-600">{line}</p>)}</div>
    </div>
    {children && <div className="flex shrink-0 flex-wrap gap-2">{children}</div>}
  </li>;
}

function List({ query, empty, children }) {
  if (query.isError) return <p role="alert" className="text-sm">Could not load this list. <button type="button" className="font-semibold underline" onClick={query.refetch}>Try again</button></p>;
  if (query.isLoading) return <p role="status" className="text-sm text-slate-600">Loading…</p>;
  return children.length ? <ul className="divide-y divide-slate-100">{children}</ul> : <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">{empty}</p>;
}

/** Everything about auctions is on this one screen. Past records stay readable when access is locked. */
export default function DealerAuctions({ user, eligibility }) {
  const [parameters, setParameters] = useSearchParams();
  const requested = parameters.get("view");
  const view = views.some(([key]) => key === requested) ? requested : "submissions";
  const [submitting, setSubmitting] = useState(false);
  const closeDialog = useCallback(() => setSubmitting(false), []);
  const submissions = useGetMyAuctionSubmissionsQuery(undefined, { skipPollingIfUnfocused: true, pollingInterval: 60_000 });
  const live = useGetLiveAuctionQuery();
  const upcoming = useGetAuctionsQuery({ page: 1, limit: 50 }, { refetchOnMountOrArgChange: true });
  const won = useGetMyWonAuctionsQuery();
  const watchlist = useGetMyAuctionWatchlistQuery();
  const tokens = useGetMyTokenPaymentsQuery();
  const events = useMemo(() => {
    const found = new Map();
    for (const auction of [live.data, ...(Array.isArray(upcoming.data) ? upcoming.data : [])]) {
      if (auction?._id && ["live", "scheduled"].includes(auction.status)) found.set(auction._id, auction);
    }
    return [...found.values()].sort((a, b) => new Date(a.startTime) - new Date(b.startTime));
  }, [live.data, upcoming.data]);
  const open = (key) => setParameters((current) => { const next = new URLSearchParams(current); next.set("tab", "auctions"); next.set("view", key); return next; });
  return <div className="space-y-5">
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-slate-600">Send a vehicle to an auction, follow its status, and see the cars you won.</p>
        {eligibility?.auctionSubmissions && <button type="button" className={businessButton} onClick={() => setSubmitting(true)}><FiPlus aria-hidden />Submit a vehicle</button>}
      </div>
      <div role="group" aria-label="Auction sections" className="flex flex-wrap gap-2">{views.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={view === key} onClick={() => open(key)}
          className={`min-h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 ${view === key ? "border-[#050B20] bg-[#050B20] text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>{label}</button>)}</div>
    </section>
    <section className={card}>
      <h2 className="text-lg font-semibold">{views.find(([key]) => key === view)[1]}</h2>
      {view === "submissions" && <List query={submissions} empty="You have not submitted a vehicle yet.">
        {(submissions.data || []).map((lot) => <Submission key={lot._id} lot={lot} canEdit={eligibility?.auctionSubmissions} />)}</List>}
      {view === "events" && <List query={upcoming} empty="No live or upcoming auctions right now.">
        {events.map((auction) => <Row key={auction._id} title={auction.title} badge={auction.status === "live" ? lotStates.live : ["Upcoming", "bg-sky-100 text-sky-900"]}
          lines={[auction.status === "live" ? `Ends ${when(auction.endTime)}` : `Starts ${when(auction.startTime)}`]}>
          <Link className={auction.status === "live" ? businessButton : inspectionSecondary} to={auction.status === "live" ? "/auctions/live" : "/auctions/schedule"}>{auction.status === "live" ? "Enter auction" : "View schedule"}</Link></Row>)}</List>}
      {view === "won" && <><List query={won} empty="You have not won an auction yet.">
        {(won.data || []).map((lot) => <Row key={lot._id} image={lot.car?.images?.[0]} title={vehicle(lot.car)} badge={["Won", "bg-emerald-100 text-emerald-800"]} lines={[`Final price ${money(lot.finalPrice)}`, lot.soldAt && when(lot.soldAt)]}>
          <Link className={inspectionSecondary} to={`/auctions/result?car_id=${lot._id}`}>View result</Link></Row>)}</List>
        <Link className={inspectionSecondary} to="/auctions/transactions">Open payments and transactions</Link></>}
      {view === "watchlist" && <List query={watchlist} empty="Your watchlist is empty. Add cars from a live auction.">
        {(watchlist.data || []).map(({ _id, auctionCar }) => <Row key={_id} image={auctionCar.car?.images?.[0]} title={vehicle(auctionCar.car)} badge={lotStates[auctionCar.status]}
          lines={[auctionCar.auction && `${auctionCar.auction.title} · ends ${when(auctionCar.auction.endTime)}`, `Current bid ${money(auctionCar.currentBid || auctionCar.startingBid)}`]}>
          <Link className={inspectionSecondary} to={`/auctions/car-detail?id=${auctionCar._id}`}>View car</Link></Row>)}</List>}
      {view === "tokens" && <>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4"><div><p className="text-sm text-slate-600">Available for bidding</p><p className="text-2xl font-semibold tabular-nums">{money(tokens.data?.tokenBalance)}</p></div>
          {eligibility?.auctions && <Link className={businessButton} to="/auctions/token-payment">Add tokens</Link>}</div>
        <List query={tokens} empty="No token payments yet.">
          {(tokens.data?.payments || []).map((payment) => <Row key={payment._id} title={money(payment.amount)} badge={[paymentStates[payment.status] || payment.status, "bg-slate-200 text-slate-800"]}
            lines={[when(payment.createdAt), payment.status === "rejected" && payment.rejectionReason]} />)}</List></>}
      {view === "fees" && <MySaleFees />}
      {view === "auction-money" && <MyAuctionMoney />}
    </section>
    {submitting && <SubmitVehicleDialog user={user} auctionOptions={events} onClose={closeDialog} />}
  </div>;
}
