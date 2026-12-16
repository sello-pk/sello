import Notification from "../models/notificationModel.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";

export const notifyInspection = async (booking, title, message, session) => {
  const provider = await InspectionProvider.findById(booking.provider).select("owner kind").session(session).lean();
  const metadata = { inspectionBooking: String(booking._id), businessOwner: String(booking.customer) };
  return Notification.create([{
    metadata,
    recipient: booking.customer, title, message, actionUrl: "/car-inspection", actionText: "My Inspections",
  }, ...(provider?.owner ? [{
    metadata, recipient: provider.owner, title, message,
    actionUrl: provider.kind === "garage" ? "/business-membership" : "/dealer/dashboard?tab=inspections", actionText: "Inspection bookings",
  }] : [{ metadata, targetRole: "admin", title, message, actionUrl: "/admin/inspection-marketplace", actionText: "Inspection bookings" }])], { session, ordered: true });
};
