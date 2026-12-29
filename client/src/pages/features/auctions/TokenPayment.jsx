import { motion } from "framer-motion";
import OfficialContact from "../../../components/common/OfficialContact";
import React from "react";

import { useNavigate, Link } from "react-router-dom";
import toast from "react-hot-toast";
import Logger from "@/utils/logger";
import {
  IoShieldCheckmarkOutline as ShieldCheck,
  IoWalletOutline as Wallet,
  IoCheckmarkCircleOutline as CheckCircle,
  IoInformationCircleOutline as Info,
  IoArrowBack as ArrowLeft,
  IoCallOutline as Phone,
  IoCopyOutline as Copy,
  IoCloseOutline as Close,
  IoCardOutline as Card,
  IoPhonePortraitOutline as PhonePayment,
  IoBusinessOutline as Bank,
} from "react-icons/io5";
import {
  useSubmitTokenPaymentMutation,
  useGetMyTokenPaymentsQuery,
  useGetMyAuctionAccessStatusQuery,
  useGetTokenPaymentMetaQuery,
  useStartTokenCheckoutMutation,
} from "@redux/services/api";
import PaymentOptions, { openSafepay, receiptDataUrl } from "../../../components/payments/PaymentOptions";
import SEO from "../../../components/common/SEO";

const Button = ({
  children,
  variant = "default",
  className = "",
  disabled,
  ...props
}) => {
  const v = {
    default:
      "bg-gradient-to-r from-primary to-amber-500 text-white hover:from-amber-500 hover:to-primary shadow-lg shadow-primary/30",
    outline: "border border-slate-300 text-slate-700 hover:bg-slate-100",
  };
  return (
    <button
      className={`inline-flex items-center justify-center font-medium px-5 py-2.5 text-sm transition-all duration-300 rounded-xl focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${v[variant]} ${className}`}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
};

const StatusBadge = ({ status }) => {
  const classes = {
    pending: "bg-amber-100 text-amber-700",
    verified: "bg-emerald-100 text-emerald-700",
    rejected: "bg-red-100 text-red-700",
    refunded: "bg-blue-100 text-blue-700",
  };
  return (
    <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold capitalize ${classes[status] || "bg-slate-100 text-slate-700"}`}>
      {status || "unknown"}
    </span>
  );
};

const getLatestAuctionSettlement = (payment) => {
  const settlements = Array.isArray(payment?.auctionSettlements)
    ? [...payment.auctionSettlements]
    : [];
  if (!settlements.length) return null;
  settlements.sort(
    (a, b) =>
      new Date(b?.processedAt || b?.createdAt || 0).getTime() -
      new Date(a?.processedAt || a?.createdAt || 0).getTime(),
  );
  return settlements[0];
};

export default function TokenPayment() {
  const navigate = useNavigate();
  const { data: tokenData, isLoading } = useGetMyTokenPaymentsQuery(
    undefined,
    {
      skipPollingIfUnfocused: true, pollingInterval: 15000,
      refetchOnMountOrArgChange: true,
    },
  );
  const { data: auctionAccess } = useGetMyAuctionAccessStatusQuery();
  const { data: tokenMeta, isLoading: metaLoading } = useGetTokenPaymentMetaQuery();
  const [submitPayment] = useSubmitTokenPaymentMutation();
  const [startCheckout] = useStartTokenCheckoutMutation();

  const tokenDepositAmount = tokenMeta?.tokenDepositAmount || tokenData?.tokenDepositAmount || 10000;
  const paymentWindowHours = tokenMeta?.paymentWindowHours || tokenData?.paymentWindowHours || 48;

  const payByReceipt = async ({ method, reference, receipt }) => {
    await submitPayment({ paymentMethod: method, transactionId: reference, receiptUrl: await receiptDataUrl(receipt) }).unwrap();
    toast.success("Payment submitted. You can bid after admin verifies it.");
  };

  if (isLoading) {
    return (
      <>
        <SEO
          title="Auction Token Payment | Secure Bid Access - Sello.pk"
          description="Pay your auction token on Sello.pk to unlock bidding access for verified car auctions in Pakistan. Review payment methods, status, and approval details."
          canonical="https://sello.pk/auctions/token-payment"
        />
        <div className="min-h-screen bg-slate-50 flex items-center justify-center">
          <p className="text-slate-600">Loading token payment...</p>
        </div>
      </>
    );
  }

  const hasVerified = tokenData?.hasVerifiedToken;
  const payments = tokenData?.payments || [];
  const walletBalance = tokenData?.tokenBalance || 0;
  const bidderStatus = auctionAccess?.auctionCapabilities?.auctionBidder?.status || "not_requested";
  const dealerStatus = auctionAccess?.auctionCapabilities?.auctionDealer?.status || "not_requested";
  const hasAuctionAccess = auctionAccess?.dealerFeatureEligibility
    ? Boolean(auctionAccess.dealerFeatureEligibility?.auctions)
    : bidderStatus === "approved" || dealerStatus === "approved";

  return (
    <>
      <SEO
        title="Auction Token Payment | Secure Bid Access - Sello.pk"
        description="Pay your auction token on Sello.pk to unlock bidding access for verified car auctions in Pakistan. Review payment methods, status, and approval details."
        canonical="https://sello.pk/auctions/token-payment"
      />
      <div className="min-h-screen bg-slate-100 pb-8">
      <section className="bg-gradient-to-r from-slate-900 to-slate-800 text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <button
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 text-slate-300 hover:text-white mb-3"
          >
            <ArrowLeft className="w-5 h-5" /> Back
          </button>
          <h1 className="text-2xl font-bold">Token Payment</h1>
          <p className="text-slate-300 mt-1 text-sm">
            Secure token verification with a refundable deposit. Once approved, the token amount is credited to your auction wallet, unlocks bidding access, and any loser settlement is shown here after the auction ends.
          </p>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 -mt-4">
        {hasVerified ? (
          <div className="bg-white rounded-2xl border border-emerald-200 p-6 text-center shadow-sm">
            <CheckCircle className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
            <h2 className="text-xl font-bold text-emerald-700 mb-1">Token Verified</h2>
            <p className="text-slate-600 mb-4 text-sm">
              Your token is verified. This refundable deposit is now credited to your auction wallet and works as your bidding access pass for live auctions.
            </p>
            <Button onClick={() => navigate("/auctions/live")}>Go to Live Auction</Button>
          </div>
        ) : (
          <div className="grid lg:grid-cols-3 gap-4">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="lg:col-span-2">
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-200">
                <div className="p-4">
                  <div className="grid md:grid-cols-2 gap-3">
                  <div className="rounded-2xl p-4 bg-gradient-to-r from-primary to-primary text-white">
                    <div className="flex items-center justify-between">
                      <p className="text-xs opacity-90">Token Amount</p>
                      <span className="text-xs bg-white/20 rounded-full px-2 py-1">Refundable</span>
                    </div>
                    <p className="text-3xl font-bold mt-2">PKR {Number(tokenDepositAmount).toLocaleString()}</p>
                    <p className="text-xs mt-1 opacity-90">Applied to your first winning bid.</p>
                  </div>

                  <div className="rounded-2xl p-4 border border-slate-200 bg-slate-50">
                    <div className="flex items-center gap-2 text-slate-700 font-semibold mb-2">
                      <Wallet className="w-5 h-5" /> Your Token Balance
                    </div>
                    <p className="text-3xl font-bold text-slate-900">PKR {Number(walletBalance).toLocaleString()}</p>
                    <p className="text-xs text-slate-500 mt-1">Current balance</p>
                  </div>
                </div>
                </div>

                <div className="p-4">
                  {payments.some((payment) => payment.status === "pending")
                    ? <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Your receipt is waiting for a check by SELLO. Please do not pay again. We will notify you.</p>
                    : metaLoading ? <p role="status" className="text-sm">Loading payment methods…</p>
                      : <PaymentOptions methods={tokenMeta?.paymentMethods || []} amountText={`PKR ${Number(tokenDepositAmount).toLocaleString()}`}
                        onSafepay={async () => openSafepay((await startCheckout().unwrap()).url)} onManual={payByReceipt} />}
                  {!hasAuctionAccess && (
                    <div className="mt-3 bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-xs text-amber-700">
                      Bidding still requires auction approval (current status: {bidderStatus.replaceAll("_", " ")}).
                      <Link to="/profile?section=auction-access" className="ml-1 font-semibold underline">Request access</Link>
                    </div>
                  )}

                </div>
              </div>
            </motion.div>

            <motion.aside initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-200">
                <div className="p-4 bg-slate-900 text-white">
                  <div className="flex items-center gap-2 mb-1.5">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    <h4 className="font-semibold text-sm">Secure Payment</h4>
                  </div>
                  <p className="text-xs text-slate-300">
                    Your payment information is encrypted. We never store sensitive financial details.
                  </p>
                </div>

                <div className="p-4">
                  <h4 className="font-semibold text-slate-900 text-sm mb-1.5">Need help?</h4>
                  <p className="text-xs text-slate-600 mb-2">Contact support for payment assistance.</p>
                  <OfficialContact whatsapp={false} />
                </div>

                <div className="p-4">
                  <h4 className="font-semibold text-slate-900 text-sm mb-1.5">Refund Policy</h4>
                  <ul className="space-y-1 text-xs text-slate-600">
                    <li className="flex items-start gap-2"><CheckCircle className="w-3.5 h-3.5 text-emerald-500 mt-0.5" /> Losing bidders keep their balance. Any deduction is shown on the vehicle page before you bid</li>
                    <li className="flex items-start gap-2"><CheckCircle className="w-3.5 h-3.5 text-emerald-500 mt-0.5" /> Winner token is handled separately as part of the winning payment flow</li>
                    <li className="flex items-start gap-2"><Info className="w-3.5 h-3.5 text-primary mt-0.5" /> Wallet and token history update automatically after settlement</li>
                    <li className="flex items-start gap-2"><Info className="w-3.5 h-3.5 text-primary mt-0.5" /> Winner pays remaining amount within {paymentWindowHours} hours</li>
                  </ul>
                </div>
              </div>
            </motion.aside>
          </div>
        )}

        {payments.length > 0 && (
          <div className="mt-6 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <h3 className="text-base font-semibold text-slate-900 mb-3">Payment History</h3>
            <div className="space-y-2.5">
              {payments.map((payment) => {
                const latestSettlement = getLatestAuctionSettlement(payment);
                return (
                  <div key={payment._id} className="border border-slate-200 rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="font-semibold text-slate-900">PKR {Number(payment.amount || 0).toLocaleString()}</p>
                        <p className="text-xs text-slate-500">{payment.paymentMethod} - {payment.transactionId}</p>
                        {payment.receiptUrl && (
                          <a
                            href={payment.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-primary hover:underline"
                          >
                            View receipt proof
                          </a>
                        )}
                        <p className="text-[11px] text-slate-400">{new Date(payment.createdAt).toLocaleString()}</p>
                      </div>
                      <StatusBadge status={payment.status} />
                    </div>
                    {latestSettlement?.outcome === "loser" && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                        Auction ended. PKR {Number(latestSettlement.refundAmount || 0).toLocaleString()} remains in your wallet after a PKR {Number(latestSettlement.feeAmount || 0).toLocaleString()} participation fee.
                      </div>
                    )}
                    {latestSettlement?.outcome === "winner" && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                        Congratulations! You won the auction. Please proceed with the next payment steps.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      </div>
    </>
  );
}
