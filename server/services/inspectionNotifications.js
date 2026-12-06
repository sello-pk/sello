import Notification from "../models/notificationModel.js";
import { InspectionProvider } from "../models/inspectionMarketplaceModel.js";

export const notifyInspection = async (booking, title, message, session) => {
  const provider = await InspectionProvider.findById(booking.provider).select("owner kind").session(session).lean();
  return Notification.create([{
    recipient: booking.customer, title, message, actionUrl: "/car-inspection", actionText: "My Inspections",
  }, ...(provider?.owner ? [{
    recipient: provider.owner, title, message,
    actionUrl: provider.kind === "garage" ? "/business-membership" : "/dealer/dashboard", actionText: "Inspection bookings",
  }] : [])], { session, ordered: true });
};
