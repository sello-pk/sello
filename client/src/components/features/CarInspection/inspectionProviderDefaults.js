export const inspectionProviderTemplate = {
  name: "", kind: "dealer", city: "", address: "", status: "pending",
  capacity: 1, holdMinutes: 15, slotMinutes: 15, bufferMinutes: 15, cancellationHours: 24,
  commissionMode: "default", commissionBasisPoints: 0, taxBasisPoints: 0, vehicleCategories: ["Car"], blockedDates: [],
  reportTemplate: { instructions: "", requirePhotos: false },
  hours: [{ weekday: 1, opens: 540, closes: 1020 }],
  services: [{ name: "Vehicle inspection", durationMinutes: 60, pricePaisas: "", active: true, modes: ["onsite"] }],
};
