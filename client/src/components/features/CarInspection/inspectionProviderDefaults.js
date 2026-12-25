export const inspectionProviderTemplate = {
  name: "", kind: "dealer", city: "", address: "", status: "pending",
  capacity: 1, holdMinutes: 15, slotMinutes: 15, bufferMinutes: 15, cancellationHours: 24,
  commissionMode: "default", commissionBasisPoints: 0, taxBasisPoints: 0, vehicleCategories: ["Car"], blockedDates: [],
  reportTemplate: { instructions: "", requirePhotos: false },
  hours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: 540, closes: 1020 })),
  services: [{ name: "Vehicle inspection", durationMinutes: 60, pricePaisas: "", active: true, modes: ["onsite"] }],
};

// A new provider profile has no hours or inspections yet, so start from the defaults.
export const inspectionStartingRows = (provider) => ({
  hours: provider?.hours?.length ? provider.hours : inspectionProviderTemplate.hours,
  services: provider?.services?.length ? provider.services : inspectionProviderTemplate.services,
});
