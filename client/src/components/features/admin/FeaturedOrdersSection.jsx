import { Link } from "react-router-dom";
import { pkDateTime } from "./AdminUI";
import { useState } from "react";
import { useDispatch } from "react-redux";
import toast from "react-hot-toast";
import { API_BASE_URL } from "../../../redux/config";
import { getAccessToken } from "../../../utils/tokenRefresh";
import { api } from "../../../redux/services/api";
import {
  useGetAdminFeaturedOrdersQuery, useGetFeaturedPaymentMethodsQuery,
  useReconcileFeaturedOrderMutation, useReviewFeaturedOrderMutation, useSaveFeaturedPaymentMethodsMutation,
} from "../../../redux/services/adminApi";

const methods = { jazzcash: "JazzCash", easypaisa: "Easypaisa", bank_transfer: "Bank transfer" };
const statusLabels = { draft: "Draft", awaiting_payment: "Awaiting Safepay", manual_review: "Receipt review", paid: "Paid", rejected: "Rejected", cancelled: "Cancelled", expired: "Expired", refunded: "Refunded", disputed: "Disputed" };
const input = "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm";
const button = "rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";

const FeaturedOrdersSection = () => {
  const dispatch = useDispatch();
  const [filter, setFilter] = useState({ status: "", orderId: "", page: 1 });
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState(null);
  const [review, setReview] = useState(null);
  const { data, isFetching, error } = useGetAdminFeaturedOrdersQuery(filter);
  const { data: settings, error: settingsError } = useGetFeaturedPaymentMethodsQuery();
  const [saveMethods, { isLoading: saving }] = useSaveFeaturedPaymentMethodsMutation();
  const [reviewOrder, { isLoading: reviewing }] = useReviewFeaturedOrderMutation();
  const [reconcileOrder, { isLoading: reconciling }] = useReconcileFeaturedOrderMutation();
  const config = draft || settings || {};

  const save = async (event) => {
    event.preventDefault();
    try {
      await saveMethods(config).unwrap();
      dispatch(api.util.invalidateTags(["FeaturedPackages"]));
      setDraft(null);
      toast.success("Featured payment methods saved.");
    } catch (err) {
      toast.error(err?.data?.message || "Could not save payment methods.");
    }
  };

  const download = async (id) => {
    try {
      const token = getAccessToken();
      const response = await fetch(`${API_BASE_URL}/billing/admin/featured-orders/${id}/receipt`, {
        credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error("Could not download receipt.");
      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `featured-receipt.${{ "image/png": "png", "application/pdf": "pdf" }[file.type] || "jpg"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error("Could not download receipt.");
    }
  };

  const submitReview = async (event) => {
    event.preventDefault();
    try {
      let result;
      if (review.action === "reconcile") {
        const { id, reason, reference } = review;
        await reconcileOrder({ id, reason, reference }).unwrap();
      } else {
        result = await reviewOrder(review).unwrap();
      }
      setReview(null);
      toast.success((result?.data ?? result)?.waitsForSecondPerson ? "Recorded. Another staff member must approve it." : "Payment review recorded.");
    } catch (err) {
      toast.error(err?.data?.message || "Could not review payment.");
    }
  };

  return (
    <section className="space-y-5 rounded-xl border border-gray-200 bg-white p-5">
      <h2 className="text-lg font-semibold">Featured Orders</h2>
      {settingsError && <p role="alert">Could not load payment settings.</p>}
      {settings && (
        <form onSubmit={save} className="space-y-3 rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold">Payment methods</h3>
          <fieldset disabled={saving} className="space-y-3">
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={config.safepay === true} onChange={(event) => setDraft({ ...config, safepay: event.target.checked })} /> Safepay</label>
            <p className="text-sm text-gray-600">JazzCash, Easypaisa and bank accounts are kept in one place for all of SELLO: <Link className="font-semibold underline" to="/admin/auction-financial-settings?view=paymentAccounts">Payment accounts</Link>.</p>
            {Object.entries(methods).filter(([id]) => settings[id]?.instructions).map(([id, label]) => (
              <div key={id} className="space-y-2">
                <label className="flex gap-2 text-sm"><input type="checkbox" checked={config[id]?.enabled === true}
                  onChange={(event) => setDraft({ ...config, [id]: { ...config[id], enabled: event.target.checked } })} /> {label} (older Featured instructions, used only while the shared account is empty)</label>
                <textarea aria-label={`${label} payment instructions`} placeholder={`${label} payment instructions`} className={`w-full ${input}`}
                  maxLength={500} required={config[id]?.enabled === true} value={config[id]?.instructions || ""}
                  onChange={(event) => setDraft({ ...config, [id]: { ...config[id], instructions: event.target.value } })} />
              </div>
            ))}
            <button type="submit" disabled={!draft || saving} className={button}>Save payment methods</button>
          </fieldset>
        </form>
      )}
      <form onSubmit={(event) => { event.preventDefault(); setFilter({ ...filter, orderId: search.trim(), page: 1 }); }} className="flex flex-wrap gap-2">
        <input aria-label="Order ID" placeholder="Order ID" value={search} onChange={(event) => setSearch(event.target.value)} className={input} />
        <select aria-label="Payment status" value={filter.status} onChange={(event) => setFilter({ ...filter, status: event.target.value, page: 1 })} className={input}>
          <option value="">All statuses</option>
          {Object.entries(statusLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="submit" className={button}>Search</button>
      </form>
      {isFetching && <p role="status">Loading orders…</p>}
      {error && <p role="alert">{error?.data?.message || "Could not load orders."}</p>}
      {!isFetching && !error && !data?.orders.length && <p>No matching orders.</p>}
      {data?.orders.map((order) => (
        <article key={order._id} className="space-y-2 rounded-lg border border-gray-200 p-4 text-sm">
          <p className="font-semibold">{order.target?.title || "Vehicle unavailable"} · {order.productSnapshot?.name}</p>
          <p>{order.buyer?.email || "Customer unavailable"} · PKR {(order.amountPaisas / 100).toLocaleString()} · {statusLabels[order.status]}</p>
          <p className="break-all text-gray-600">{order._id}</p>
          {order.safepayTracker && <p className="break-all">Safepay tracker: {order.safepayTracker}</p>}
          {order.payment?.lastFailureAt && <p>Last failed attempt: {pkDateTime(order.payment.lastFailureAt)}</p>}
          {order.fulfillment?.status === "active" && order.fulfillment.expiresAt && <p>{new Date(order.fulfillment.expiresAt) > new Date() ? "Featured until" : "Featured expired"} {pkDateTime(order.fulfillment.expiresAt)}</p>}
          {order.fulfillment?.status === "needs_review" && <p>Paid. Placement needs review.</p>}
          {order.adjustment?.state && <p>Adjustment: {order.adjustment.state.replaceAll("_", " ")} · {order.adjustment.reference}</p>}
          {["paid", "disputed"].includes(order.status) && (
            <button type="button" className={button}
              onClick={() => setReview({ id: order._id, action: "reconcile", reason: "", reference: "" })}>
              {order.manualPayment?.method ? "Record completed refund" : "Verify Safepay refund or dispute"}
            </button>
          )}
          {order.manualPayment?.method && (
            <>
              <p>{methods[order.manualPayment.method]} · Ref. {order.manualPayment.reference}</p>
              {order.status === "manual_review" && order.manualPayment.received && <p>Recorded by {order.manualPayment.received.name || "staff"}. Another staff member must approve it.</p>}
              {order.manualPayment.reason && <p>Review: {order.manualPayment.reason}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => download(order._id)} className={button}>Download receipt</button>
                {order.status === "manual_review" && ["approve", "reject"].map((action) => (
                  <button key={action} type="button" onClick={() => setReview({ id: order._id, action, reason: "" })} className={button}>{action === "reject" ? "Reject" : order.manualPayment.received ? "Approve payment" : "Record payment"}</button>
                ))}
              </div>
            </>
          )}
          {review?.id === order._id && (
            <form onSubmit={submitReview} className="flex flex-wrap gap-2">
              <input aria-label="Review reason" placeholder="Review reason" required maxLength={500} value={review.reason}
                className={input} onChange={(event) => setReview({ ...review, reason: event.target.value })} />
              {review.action === "reconcile" && order.manualPayment?.method && (
                <input aria-label="Completed refund reference" placeholder="Completed refund reference" required maxLength={120}
                  value={review.reference} className={input} onChange={(event) => setReview({ ...review, reference: event.target.value })} />
              )}
              <button type="submit" disabled={reviewing || reconciling || !review.reason.trim()} className={button}>{review.action === "approve" ? order.manualPayment?.received ? "Approve payment" : "Money received" : `Confirm ${review.action}`}</button>
              <button type="button" disabled={reviewing || reconciling} onClick={() => setReview(null)} className={button}>Cancel</button>
            </form>
          )}
        </article>
      ))}
      {data?.total > 25 && (
        <div className="flex gap-2">
          <button type="button" disabled={filter.page <= 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })} className={button}>Previous</button>
          <button type="button" disabled={filter.page * 25 >= data.total} onClick={() => setFilter({ ...filter, page: filter.page + 1 })} className={button}>Next</button>
        </div>
      )}
    </section>
  );
};

export default FeaturedOrdersSection;
