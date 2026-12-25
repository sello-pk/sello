import ourStoryImg from "./ourStoryImg.webp";
import selloGroupImg from "./selloGroupImg.webp";

export const ourStoryData = {
  title: "A Car Marketplace Built for Pakistan",
  img: ourStoryImg,
  paragraphs: [
    "SELLO is operated by Sello Automotive (Private) Limited, with its head office in Okara, Punjab. We bring car listings, auctions, inspection booking and practical car tools together on one website.",
    "Prices are shown in Pakistani rupees, and our guides cover vehicle checks and driving licences across Pakistan.",
  ],
};

export const servicesData = {
  title: "What You Can Do on SELLO",
  img: selloGroupImg,
  items: [
    { title: "Buy and sell", to: "/listings", text: "Browse listings or post your own vehicle." },
    { title: "Compare cars", to: "/car-compare", text: "View vehicles side by side." },
    { title: "Estimate a price", to: "/car-estimator", text: "Get a guide price before you buy or sell." },
    { title: "Join auctions", to: "/auctions", text: "View and bid on vehicles in SELLO auctions." },
    { title: "Book an inspection", to: "/car-inspection", text: "Choose an inspection provider and time, where available." },
    { title: "Check a vehicle", to: "/vehicle-verification", text: "Find the official registration-check portal for your province or territory." },
    { title: "Plan your costs", to: "/car-loan-calculator", text: "Use our loan and insurance calculators and fuel price pages." },
  ],
};
