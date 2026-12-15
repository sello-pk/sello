import express from "express";
const router = express.Router();

// Domain Routes (Consolidated)
import authRoutes from "./authRoutes.js";
import contentRoutes from "./contentDomainRoutes.js";
import messagingRoutes from "./messagingDomainRoutes.js";
import adminDomainRoutes from "./adminDomainRoutes.js";
import userDomainRoutes from "./userDomainRoutes.js";
import inventoryDomainRoutes from "./inventoryDomainRoutes.js";
import billingDomainRoutes from "./billingDomainRoutes.js";
import featuredRoutes from "./featuredRoutes.js";
import inspectionMarketplaceRoutes from "./inspectionMarketplaceRoutes.js";
import businessMembershipRoutes from "./businessMembershipRoutes.js";
import auctionMembershipRoutes from "./auctionMembershipRoutes.js";
import profileVerificationRoutes from "./profileVerificationRoutes.js";
import utilityDomainRoutes from "./utilityDomainRoutes.js";
import auctionRoutes, { inspectionRouter } from "./auctionRoutes.js";
import escrowRoutes from "./escrowRoutes.js";
import paymentRoutes from "./paymentRoutes.js";
import insuranceRoutes from "./insuranceRoutes.js";
import listingFeedbackRoutes from "./listingFeedbackRoutes.js";
import publicSiteRoutes from "./publicSiteRoutes.js";

// Mapping
router.use("/", publicSiteRoutes);
router.use("/auth", authRoutes); // Auth remains separate as it's the core entry point
router.use("/", contentRoutes); // /banners, /blogs, /testimonials, /newsletter, /categories
router.use("/", messagingRoutes); // /support-chat, /car-chat, /chat, /contact
router.use("/", adminDomainRoutes); // /admin, /roles, /settings
router.use("/", userDomainRoutes); // /users, /notifications, /verification, /account-deletion, /saved-searches, /reviews
router.use("/", inventoryDomainRoutes); // /cars, /valuations, /vehicle-attributes
router.use("/", billingDomainRoutes); // /billing, /subscription-plans
router.use("/", featuredRoutes);
router.use("/", inspectionMarketplaceRoutes);
router.use("/", businessMembershipRoutes);
router.use("/", auctionMembershipRoutes);
router.use("/", profileVerificationRoutes);
router.use("/", utilityDomainRoutes); // /utility (analytics, maps, upload, seo)
router.use("/auctions", auctionRoutes); // /auctions (live auction system)
router.use("/escrow", escrowRoutes);   // /escrow/:id, /escrow/pay (winner escrow payment)
router.use("/inspections", inspectionRouter); // /inspections/book, /inspections/my-bookings
router.use("/payments", paymentRoutes); // /payments (wallet, deposits, refunds)
router.use("/insurance", insuranceRoutes);
router.use("/listing-feedback", listingFeedbackRoutes);

export default router;
