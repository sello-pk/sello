export const feeStates = {
  pending: ["Being checked", "bg-amber-100 text-amber-900"], payable: ["To pay", "bg-sky-100 text-sky-900"], paid: ["Paid", "bg-emerald-100 text-emerald-800"],
  waived: ["Waived", "bg-slate-200 text-slate-800"], reversed: ["Cancelled", "bg-slate-200 text-slate-800"],
};
export const feeChannels = { marketplace: "Marketplace sale", auction: "Auction sale" };

/**
 * Run a sale action. When a seller fee applies, the server answers with its exact amount first.
 * The seller must agree to that amount before the action is sent again. Returns false when the seller says no.
 */
export async function withSaleFee(action) {
  try {
    await action();
    return true;
  } catch (error) {
    const { code, saleFee, message } = error?.data || {};
    if (code !== "SALE_FEE") throw error;
    if (!window.confirm(message)) return false;
    await action(saleFee);
    return true;
  }
}
