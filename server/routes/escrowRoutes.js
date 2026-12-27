import express from "express";
import { auth } from "../middlewares/authMiddleware.js";
import {
  getEscrowById,
  payBuyerFee,
  payEscrow,
  raiseEscrowDispute,
} from "../controllers/auctionController.js";

const router = express.Router();

router.post("/pay", auth, payEscrow);
router.post("/:id/buyer-fee", auth, payBuyerFee);
router.post("/:id/dispute", auth, raiseEscrowDispute);
router.get("/:id", auth, getEscrowById);

export default router;
