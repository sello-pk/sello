import selloLogo from "../../../assets/images/logo.png";
import { accidentLabels, allPanels, conditionLabels, conditionSections, inspectionLayout, inspectionReference, panelLabels, paperChecks, paperLabels, usageName, usageText } from "../../../utils/inspectionForm.js";

const NAVY = [11, 23, 54];
const ORANGE = [255, 166, 2];
const LAVENDER = [238, 237, 254];
const tint = { excellent: [209, 250, 229], good: [220, 252, 231], fair: [254, 243, 199], needs_repair: [254, 226, 226], original: [220, 252, 231], repainted: [254, 243, 199], damaged: [254, 226, 226], yes: [220, 252, 231], no: [254, 226, 226], none: [220, 252, 231], minor: [254, 243, 199], major: [254, 226, 226] };
const day = (value) => value ? new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "long", year: "numeric" }) : "";

/** A picture as data for the PDF, or null when it cannot be loaded. */
const picture = async (src) => {
  if (!src) return null;
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL("image/png"), ratio: image.naturalWidth / image.naturalHeight };
  } catch { return null; }
};
/** The PDF font has Latin letters only. Other letters are shown as a question mark instead of broken signs. */
const plain = (value) => String(value ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\n\x20-\xFF]/g, "?");

/** Two or three A4 pages: details and findings first, then remarks, photographs and the signature. */
export async function createInspectionPdf(report) {
  const [{ jsPDF }, { autoTable }, sello, garage] = await Promise.all([import("jspdf"), import("jspdf-autotable"), picture(selloLogo), picture(report.completedAt && report.provider?.logo)]);
  const pdf = new jsPDF({ format: "a4", unit: "mm", compress: true });
  const left = 12, width = 186, bottom = 280;
  const direct = report.source === "direct";
  const layout = inspectionLayout(report.vehicle?.category);
  const partName = Object.fromEntries(layout.parts);

  const header = () => {
    pdf.setFillColor(...ORANGE); pdf.rect(0, 0, 210, 3, "F");
    if (sello) { const h = Math.min(13, 34 / sello.ratio); pdf.addImage(sello.data, "PNG", left, 6, h * sello.ratio, h); }
    pdf.setTextColor(...NAVY); pdf.setFont("helvetica", "bold"); pdf.setFontSize(15); pdf.text("Vehicle Inspection Report", 105, 12, { align: "center" });
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(9);
    pdf.text(direct ? "Dealer Direct inspection. Not a SELLO booking." : "SELLO booking", 105, 17, { align: "center" });
    return 23;
  };
  let y = header();
  const title = (text) => { if (y > bottom - 16) { pdf.addPage(); y = header(); } pdf.setFillColor(...NAVY); pdf.rect(left, y, width, 5.6, "F"); pdf.setTextColor(255, 255, 255); pdf.setFont("helvetica", "bold"); pdf.setFontSize(9.5); pdf.text(text, left + 2, y + 4); y += 5.6; };
  const table = (options) => { autoTable(pdf, { startY: y, theme: "grid", rowPageBreak: "avoid", willDrawPage: ({ pageNumber }) => { if (pageNumber > 1) header(); }, margin: { left, right: 12, top: 23, bottom: 17 }, styles: { fontSize: 8.5, cellPadding: 1.05, textColor: NAVY, lineColor: [203, 213, 225], lineWidth: 0.15, overflow: "linebreak" }, ...options }); y = pdf.lastAutoTable.finalY + 2.2; };
  /** Label and value pairs in two columns. Empty ones are left out. */
  const facts = (pairs) => {
    const rows = pairs.filter(([, value]) => value !== undefined && value !== null && value !== "").map(([label, value]) => [label, plain(value)]);
    const body = [];
    for (let i = 0; i < rows.length; i += 2) body.push([...rows[i], ...(rows[i + 1] || ["", ""])]);
    table({ body, columnStyles: { 0: { cellWidth: 30, fillColor: LAVENDER, fontStyle: "bold" }, 1: { cellWidth: 63 }, 2: { cellWidth: 30, fillColor: LAVENDER, fontStyle: "bold" }, 3: { cellWidth: 63 } } });
  };
  const vehicle = report.vehicle || {};
  title("Customer / vehicle owner, garage and vehicle");
  facts([
    ["Reference", inspectionReference(report.id)], ["Customer / owner", report.customer?.name], ["Contact number", report.customer?.phone], ["Email", report.customer?.email], ["Inspection date", day(report.inspectionDate || report.completedAt)],
    ["Garage", report.provider?.name || report.providerName], ["Inspector", report.inspector], ["Garage address", [report.provider?.address, report.provider?.city].filter(Boolean).join(", ")], ["Garage phone", report.provider?.phone],
    ["Vehicle", [vehicle.year, vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ")], ["Vehicle type", vehicle.category], ["Registration no.", vehicle.registration], ["Registration city", report.registrationCity],
    [usageName(vehicle.category), usageText(vehicle)], ["Chassis no. / VIN", vehicle.vin],
  ]);
  title(`Overall Vehicle Condition / Inspection Summary: ${conditionLabels[report.overallCondition] || ""}`);
  table({ body: [[plain(report.overall)]], styles: { fontSize: 9, cellPadding: 1.6, textColor: NAVY, lineColor: [203, 213, 225], lineWidth: 0.15, fillColor: tint[report.overallCondition] } });
  const grid = (cells, columns, labelWidth) => {
    const body = [];
    for (let i = 0; i < cells.length; i += columns) body.push(cells.slice(i, i + columns).flatMap(([label, state]) => [label, state.text]).concat(Array(Math.max(0, (columns - (cells.length - i)) * 2)).fill("")));
    const pair = width / columns;
    table({ body, columnStyles: Object.fromEntries(Array.from({ length: columns * 2 }, (_, i) => [i, { cellWidth: i % 2 ? pair - labelWidth : labelWidth, ...(i % 2 ? { fontStyle: "bold", halign: "center" } : {}) }])),
      didParseCell: ({ column, cell, row }) => { const item = cells[row.index * columns + Math.floor(column.index / 2)]; if (column.index % 2 && item) cell.styles.fillColor = tint[item[1].key] || [241, 245, 249]; } });
  };
  for (const [index, [section, name, keys]] of conditionSections.entries()) {
    title(`${index + 1}. ${name}`);
    const rows = keys.map((key) => (report.conditions || []).find(({ part }) => part === key)).filter(Boolean).map(({ part, condition, note }) => ({ key: condition, cells: [partName[part] || part, conditionLabels[condition] || "", plain(note)] }));
    if (section === "body" && report.accident) rows.push({ key: report.accident, cells: ["Accident history", accidentLabels[report.accident] || "", ""] });
    if (report.findings?.[section]) rows.push({ cells: ["Findings and observations", { content: plain(report.findings[section]), colSpan: 2, styles: { halign: "left", fontStyle: "normal" } }] });
    if (rows.length) table({ body: rows.map(({ cells }) => cells), columnStyles: { 0: { cellWidth: 52, fontStyle: "bold" }, 1: { cellWidth: 40, halign: "center", fontStyle: "bold" } },
      didParseCell: ({ column, cell, row }) => { if (column.index === 1 && rows[row.index]?.key) cell.styles.fillColor = tint[rows[row.index].key] || [241, 245, 249]; } });
    if (section !== "body") continue;
    if (report.panels?.length) grid(report.panels.map(({ panel, state }) => [allPanels[panel] || panel, { key: state, text: panelLabels[state] || "" }]), 3, 36);
  }
  title("Vehicle documentation checks");
  grid(Object.entries(paperChecks).filter(([key]) => report.papers?.[key]).map(([key, label]) => [label, { key: report.papers?.[key], text: paperLabels[report.papers?.[key]] || "" }]), 2, 66);
  if (report.checklist?.length) {
    title("Extra checks of this garage");
    grid(report.checklist.map(({ item, result }) => [plain(item), { key: { ok: "good", attention: "needs_repair" }[result], text: { ok: "OK", attention: "Needs attention", not_checked: "Not checked" }[result] }]), 2, 66);
  }
  if (report.remarks) {
    if (y > bottom - 25) { pdf.addPage(); y = header(); }
    title("Inspector's Observations / Remarks"); table({ body: [[plain(report.remarks)]] });
  }
  if (report.photos?.length) {
    const cell = report.photos.length <= 2 ? 91 : 60, height = report.photos.length <= 2 ? 68 : 46, perRow = report.photos.length <= 2 ? 2 : 3;
    if (y + 6 + Math.ceil(report.photos.length / perRow) * (height + 3) > bottom) { pdf.addPage(); y = header(); }
    title("Photographs");
    y += 2;
    for (const [i, photo] of report.photos.entries()) {
      const x = left + (i % perRow) * (cell + 3), top = y + Math.floor(i / perRow) * (height + 3);
      const data = `data:${photo.contentType};base64,${photo.base64}`;
      pdf.setDrawColor(203, 213, 225); pdf.rect(x, top, cell, height);
      try {
        const size = pdf.getImageProperties(data), scale = Math.min((cell - 2) / size.width, (height - 2) / size.height);
        pdf.addImage(data, photo.contentType === "image/png" ? "PNG" : "JPEG", x + (cell - size.width * scale) / 2, top + (height - size.height * scale) / 2, size.width * scale, size.height * scale);
      } catch { pdf.setFontSize(8); pdf.text("Photo could not be added", x + 3, top + 6); }
    }
    y += Math.ceil(report.photos.length / perRow) * (height + 3);
  }
  // The end of the report: who signed it, with the garage's logo next to the signature.
  if (y + 24 > bottom) { pdf.addPage(); y = header(); }
  pdf.setDrawColor(203, 213, 225); pdf.rect(left, y, width, 22);
  pdf.setTextColor(71, 85, 105); pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.text("Inspected and signed by", left + 3, y + 4.5);
  if (report.signature) pdf.addImage(`data:${report.signature.contentType};base64,${report.signature.base64}`, "PNG", left + 42, y + 1, 41, 12.3);
  else { pdf.setTextColor(...NAVY); pdf.setFont("times", "italic"); pdf.setFontSize(16); pdf.text(pdf.splitTextToSize(plain(report.inspector) || "Not recorded", 95)[0], left + 3, y + 12); }
  pdf.setTextColor(...NAVY);
  pdf.setDrawColor(100, 116, 139); pdf.line(left + 3, y + 14, left + 100, y + 14);
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.text(plain([report.signature && report.inspector, report.provider?.name || report.providerName, day(report.inspectionDate || report.completedAt)].filter(Boolean).join(", ")), left + 3, y + 18.5, { maxWidth: 110 });
  if (garage) { const h = Math.min(17, 50 / garage.ratio), w = h * garage.ratio; pdf.addImage(garage.data, "PNG", left + width - 3 - w, y + 11 - h / 2, w, h); }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page); pdf.setFont("helvetica", "normal"); pdf.setFontSize(7.5); pdf.setTextColor(71, 85, 105);
    pdf.text(pdf.splitTextToSize("These findings describe the vehicle on the inspection date. They are not a government verification, a proof of ownership or a guarantee.", 150), left, 285);
    pdf.text(`${inspectionReference(report.id)}   Page ${page} of ${pages}`, 198, 291, { align: "right" });
  }
  return pdf;
}
