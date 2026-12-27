import { readFile } from "node:fs/promises";
import fetch from "node-fetch";
import { jsPDF } from "jspdf";
import { getInspectionReportPhotoType } from "./inspectionReportPhoto.js";
import { accidentLabels, allPanels, checkValue, checklistResults, conditionLabels, conditionSections, inspectionDisclaimer, inspectionLayout, inspectionReference, olderChecks, olderRatings, olderSections, olderVehicle, panelLabels, paperChecks, paperLabels, usageName, usageText } from "../../client/src/utils/inspectionForm.js";

// SELLO's own colours only: navy, orange, and lighter shades of the two.
const NAVY = [11, 23, 54], ORANGE = [255, 166, 2], WHITE = [255, 255, 255];
const SOFT_ORANGE = [255, 236, 179], LAVENDER = [238, 237, 254], MUTED = [84, 93, 117], LINE = [214, 217, 227];
/** How an answer looks: fine is lavender, look at it is light orange, a problem is full orange. The sign also tells them apart in a black and white print. */
const looks = {
  best: { fill: NAVY, ink: WHITE, sign: "check" }, fine: { fill: LAVENDER, ink: NAVY, sign: "check" }, look: { fill: SOFT_ORANGE, ink: NAVY, sign: "dash" },
  problem: { fill: ORANGE, ink: NAVY, sign: "mark" }, unknown: { fill: WHITE, ink: MUTED, line: LINE },
};
const lookOf = { excellent: "best", good: "fine", original: "fine", yes: "fine", none: "fine", ok: "fine", fair: "look", repainted: "look", minor: "look", needs_repair: "problem", damaged: "problem", no: "problem", major: "problem", attention: "problem" };
const day = (value) => value ? new Date(value).toLocaleDateString("en-GB", { timeZone: "Asia/Karachi", day: "numeric", month: "long", year: "numeric" }) : "";

/** Only pictures of SELLO's own storage and of Google profiles are loaded. */
const pictureHost = /^https:\/\/(res\.cloudinary\.com|lh3\.googleusercontent\.com)\//;
/** A picture as data for the PDF, or null when it cannot be loaded. A missing logo never stops a report. */
const picture = async (source) => {
  if (!source) return null;
  try {
    let bytes = source;
    if (typeof source === "string") {
      if (!pictureHost.test(source)) return null;
      // The PDF cannot hold WebP, so the storage is asked for a PNG of a sensible size.
      const answer = await fetch(source.replace(/(res\.cloudinary\.com\/[^/]+\/image\/upload\/)/, "$1f_png,c_limit,w_900,h_900/"), { signal: AbortSignal.timeout(6_000), size: 4 * 1024 * 1024 });
      if (!answer.ok) return null;
      bytes = Buffer.from(await answer.arrayBuffer());
    }
    const type = getInspectionReportPhotoType(bytes);
    if (!type) return null;
    const data = `data:${type};base64,${bytes.toString("base64")}`, { width, height } = new jsPDF().getImageProperties(data);
    return width && height ? { data, format: type === "image/png" ? "PNG" : "JPEG", ratio: width / height } : null;
  } catch { return null; }
};
const selloLogo = () => readFile(new URL("../../client/public/email/sello.png", import.meta.url)).catch(() => null);
/** The PDF font has Latin letters only. Other letters are shown as a question mark instead of broken signs. */
const plain = (value) => String(value ?? "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\n\x20-\xFF]/g, "?");

/** The report as a PDF file. It is made on the server, so every phone and every app opens it like a normal web address. */
export const inspectionPdf = async (report) => Buffer.from((await (report.version === 2 ? currentPdf(report) : olderPdf(report))).output("arraybuffer"));

const LEFT = 14, WIDTH = 182, RIGHT = LEFT + WIDTH, BOTTOM = 276;
/** Small drawing tools and the page frame that every inspection PDF shares. */
const sheet = (report, sello) => {
  const pdf = new jsPDF({ format: "a4", unit: "mm", compress: true });
  const font = (size, bold, ink = NAVY) => { pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size); pdf.setTextColor(...ink); };
  const box = (x, y, w, h, fill, line, round = 1.6) => {
    if (fill) pdf.setFillColor(...fill);
    if (line) { pdf.setDrawColor(...line); pdf.setLineWidth(0.25); }
    pdf.roundedRect(x, y, w, h, round, round, fill && line ? "FD" : fill ? "F" : "S");
  };
  const rule = (x, y, w) => { pdf.setDrawColor(...LINE); pdf.setLineWidth(0.2); pdf.line(x, y, x + w, y); };
  const lines = (value, w, size, bold) => { font(size, bold); return pdf.splitTextToSize(plain(value), w); };
  /** A text on one line. A long one gets smaller, then is cut. */
  const fit = (value, x, y, w, size, bold, ink, align) => {
    let text = plain(value), now = size;
    font(now, bold, ink);
    while (now > size * 0.7 && pdf.getTextWidth(text) > w) font(now -= 0.5, bold, ink);
    if (pdf.getTextWidth(text) > w) { while (text && pdf.getTextWidth(`${text}...`) > w) text = text.slice(0, -1); text += "..."; }
    pdf.text(text, x, y, align ? { align } : undefined);
  };
  const vehicle = report.vehicle || {}, vehicleName = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ");
  const from = report.source === "direct" ? "Dealer Direct inspection. Not a SELLO booking." : "SELLO booking";
  const header = () => {
    const first = pdf.getNumberOfPages() === 1, base = first ? 29 : 18;
    pdf.setFillColor(...ORANGE); pdf.rect(0, base, 210, 1.4, "F");
    pdf.setFillColor(...NAVY); pdf.rect(0, base, 62, 1.4, "F");
    if (sello) { const h = first ? 16 : 9; pdf.addImage(sello.data, "PNG", LEFT - 1, first ? 7 : 5, h * sello.ratio, h, "sello", "FAST"); }
    if (first) {
      font(19, true); pdf.text("VEHICLE INSPECTION REPORT", RIGHT, 16, { align: "right" });
      font(9, false, MUTED); pdf.text(from, RIGHT, 22, { align: "right" });
      return 37;
    }
    fit(vehicleName || "Vehicle", RIGHT, 10, 110, 10.5, true, NAVY, "right");
    font(8, false, MUTED); pdf.text("Vehicle inspection report", RIGHT, 14.2, { align: "right" });
    return 26;
  };
  const footer = (note) => {
    const pages = pdf.getNumberOfPages();
    for (let page = 1; page <= pages; page += 1) {
      pdf.setPage(page);
      pdf.setFillColor(...NAVY); pdf.rect(0, 283, 210, 14, "F");
      pdf.setFillColor(...ORANGE); pdf.rect(0, 283, 210, 0.8, "F");
      font(7.2, false, WHITE); pdf.text(pdf.splitTextToSize(note, 112), LEFT, 289);
      font(7.6, true, WHITE); pdf.text(inspectionReference(report.id), RIGHT, 289, { align: "right" });
      font(7.2, false, WHITE); pdf.text(`sello.pk  |  Page ${page} of ${pages}`, RIGHT, 293, { align: "right" });
    }
  };
  return { pdf, font, box, rule, lines, fit, header, footer, vehicle, vehicleName };
};

/** Two or three A4 pages: the vehicle and the result first, then every check, the photographs and the signature. */
async function currentPdf(report) {
  const [sello, garage] = await Promise.all([selloLogo().then(picture), picture(report.completedAt && report.provider?.logo)]);
  const { pdf, font, box, rule, lines, fit, header, footer, vehicle, vehicleName } = sheet(report, sello);
  let y = header();
  const room = (height) => { if (y + height > BOTTOM) { pdf.addPage(); y = header(); } };

  /** A short answer with a sign in front of it. `x` is its right side. */
  const answer = (key, text, x, middle, size = 8) => {
    if (!text) return;
    const look = looks[lookOf[key] || "unknown"], gap = look.sign ? 4.2 : 0;
    font(size, true, look.ink);
    const w = Math.max(size > 7.5 ? 25 : 21, pdf.getTextWidth(text) + gap + 5), h = size > 7.5 ? 5.2 : 4.4, start = x - w + (w - pdf.getTextWidth(text) - gap) / 2, cx = start + 1.3;
    box(x - w, middle - h / 2, w, h, look.fill, look.line, h / 2);
    font(size, true, look.ink); pdf.text(text, start + gap, middle + size * 0.125);
    pdf.setDrawColor(...look.ink); pdf.setFillColor(...look.ink); pdf.setLineWidth(0.45);
    if (look.sign === "check") { pdf.line(cx - 1.1, middle + 0.1, cx - 0.3, middle + 0.95); pdf.line(cx - 0.3, middle + 0.95, cx + 1.3, middle - 1); }
    if (look.sign === "dash") pdf.line(cx - 1, middle, cx + 1, middle);
    if (look.sign === "mark") { pdf.setLineWidth(0.6); pdf.line(cx, middle - 1.2, cx, middle + 0.25); pdf.circle(cx, middle + 1.15, 0.32, "F"); }
  };
  const heading = (text, number, x = LEFT, w = WIDTH) => {
    if (number) { box(x, y, 6, 6, ORANGE, null, 1.2); font(10, true); pdf.text(String(number), x + 3, y + 4.25, { align: "center" }); }
    font(11, true); pdf.text(text, x + (number ? 8.5 : 0), y + 4.4);
    pdf.setDrawColor(...NAVY); pdf.setLineWidth(0.4); pdf.line(x, y + 7.6, x + w, y + 7.6);
    y += 8.4;
  };
  const filled = (pairs) => pairs.filter(([, value]) => value !== undefined && value !== null && value !== "");
  /** Label and value rows. Answers the position below the last one. */
  const facts = (pairs, x, top, w, label = 31) => {
    let at = top;
    for (const [i, [name, value]] of pairs.entries()) {
      const text = lines(value, w - label - 1, 9, true).slice(0, 3), h = 2.4 + text.length * 3.8;
      if (i) rule(x, at, w);
      font(8.4, false, MUTED); pdf.text(name, x, at + 4.2);
      font(9, true); pdf.text(text, x + label, at + 4.2);
      at += h;
    }
    return at;
  };

  // The vehicle, with the first photograph next to its details.
  const [cover, ...photos] = report.photos || [];
  const pictureOf = (photo) => {
    const data = `data:${photo.contentType};base64,${photo.base64}`;
    try { const { width, height } = pdf.getImageProperties(data); return { data, format: photo.contentType === "image/png" ? "PNG" : "JPEG", ratio: width / height }; } catch { return null; }
  };
  const place = (image, x, top, w, h) => {
    box(x, top, w, h, LAVENDER);
    if (!image) { font(8, false, MUTED); pdf.text("Photo could not be added", x + w / 2, top + h / 2, { align: "center" }); return; }
    const scale = Math.min(w, h * image.ratio);
    pdf.addImage(image.data, image.format, x + (w - scale) / 2, top + (h - scale / image.ratio) / 2, scale, scale / image.ratio);
  };
  const details = filled([["Make", vehicle.make], ["Model", vehicle.model], ["Variant", vehicle.variant], ["Year", vehicle.year], ["Vehicle type", vehicle.category], ["Registration no.", vehicle.registration], ["Registration city", report.registrationCity], [usageName(vehicle.category), usageText(vehicle)], ["Chassis no. / VIN", vehicle.vin]]);
  if (cover) {
    const image = pictureOf(cover), w = 88, h = Math.max(48, Math.min(66, w / (image?.ratio || 1.5))), x = LEFT + w + 8;
    place(image, LEFT, y, w, h);
    fit(vehicleName, x, y + 5.4, RIGHT - x, 16, true);
    pdf.setFillColor(...ORANGE); pdf.rect(x, y + 8.4, 16, 1, "F");
    y = Math.max(y + h, facts(details, x, y + 11, RIGHT - x)) + 6;
  } else {
    fit(vehicleName, LEFT, y + 5.4, WIDTH, 18, true);
    pdf.setFillColor(...ORANGE); pdf.rect(LEFT, y + 8.6, 16, 1, "F");
    const half = Math.ceil(details.length / 2);
    y = Math.max(facts(details.slice(0, half), LEFT, y + 12, 86), facts(details.slice(half), LEFT + 96, y + 12, 86)) + 6;
  }

  // The result in one look.
  const steps = ["needs_repair", "fair", "good", "excellent"], step = steps.indexOf(report.overallCondition), summary = lines(report.overall, WIDTH - 72, 9.2), tall = Math.max(29, 13 + summary.length * 4.1);
  room(tall);
  box(LEFT, y, WIDTH, tall, NAVY, null, 2.4);
  font(7.6, true, SOFT_ORANGE); pdf.text("OVERALL VEHICLE CONDITION", LEFT + 6, y + 7);
  font(20, true, ORANGE); pdf.text(conditionLabels[report.overallCondition] || "", LEFT + 6, y + 16.2);
  for (const i of steps.keys()) box(LEFT + 6 + i * 12.4, y + 21, 11.4, 2.2, i <= step ? ORANGE : [55, 66, 97], null, 1.1);
  font(7.6, true, SOFT_ORANGE); pdf.text("INSPECTION SUMMARY", LEFT + 66, y + 7);
  font(9.2, false, WHITE); pdf.text(summary, LEFT + 66, y + 12.6, { lineHeightFactor: 1.26 });
  y += tall + 6;

  // Who owns it and who checked it.
  const owner = filled([["Name", report.customer?.name], ["Contact number", report.customer?.phone], ["Email", report.customer?.email]]);
  const checked = filled([["Garage", report.provider?.name || report.providerName], ["Garage phone", report.provider?.phone], ["Garage address", [report.provider?.address, report.provider?.city].filter(Boolean).join(", ")], ["Inspector", report.inspector], ["Inspection date", day(report.inspectionDate || report.completedAt)]]);
  room(42);
  const top = y, side = owner.length ? 86 : WIDTH, x2 = owner.length ? LEFT + 96 : LEFT;
  let end = top;
  if (owner.length) { heading("Customer / Vehicle Owner", 0, LEFT, side); end = facts(owner, LEFT, y, side); y = top; }
  heading("Garage and Inspection", 0, x2, side);
  y = Math.max(end, facts(checked, x2, y, side)) + 6;

  /** Name, note and answer in one row. A row never breaks over two pages. */
  const checks = (rows) => {
    for (const { name, note, key, text } of rows) {
      const words = note ? lines(note, 78, 8.4) : [], h = Math.max(7, 3 + words.length * 3.7);
      room(h);
      font(9, true); pdf.text(name, LEFT + 1, y + 4.6);
      if (words.length) { font(8.4, false, MUTED); pdf.text(words, LEFT + 54, y + 4.6); }
      answer(key, text, RIGHT, y + 3.5);
      y += h; rule(LEFT, y, WIDTH);
    }
  };
  /** Short names with an answer, in columns. */
  const columns = (rows, count, x = LEFT, w = WIDTH, size = 8) => {
    const gap = 8, one = (w - gap * (count - 1)) / count, per = Math.ceil(rows.length / count), h = size > 7.5 ? 7 : 5.9;
    for (let r = 0; r < per; r += 1) {
      room(h);
      for (let i = 0; i < count; i += 1) {
        const row = rows[i * per + r], at = x + i * (one + gap);
        if (!row) continue;
        fit(row.name, at + 1, y + h / 2 + 1.1, one - 34, size + 0.6, false);
        answer(row.key, row.text, at + one, y + h / 2, size);
        rule(at, y + h, one);
      }
      y += h;
    }
  };
  const paragraph = (label, value, fill = LAVENDER) => {
    const words = lines(value, WIDTH - 8, 9), h = (label ? 9.6 : 5.6) + words.length * 4;
    room(h + 1.5); y += 1.5;
    box(LEFT, y, WIDTH, h, fill);
    if (label) { font(7.8, true, MUTED); pdf.text(label, LEFT + 4, y + 4.8); }
    font(9, false); pdf.text(words, LEFT + 4, y + (label ? 9.2 : 5.2), { lineHeightFactor: 1.26 });
    y += h;
  };
  /** The car opened flat: seen from above in the middle, with its two sides next to it. Every panel has the colour of its answer. */
  const bodyMap = (state, x, top) => {
    const size = 0.78, middle = x + 33, start = top + 3;
    /** Draws a shape of [x, y] points and [x1, y1, x2, y2, x, y] curves. `side` -1 mirrors it to the left. */
    const shape = ([[mx, my], ...rest], fill, { side = 1, line = NAVY, width = 0.3, open } = {}) => {
      const px = (value) => middle + side * value * size, py = (value) => start + value * size;
      pdf.setLineWidth(width); pdf.setDrawColor(...line); if (fill) pdf.setFillColor(...fill);
      pdf.moveTo(px(mx), py(my));
      for (const p of rest) if (p.length === 2) pdf.lineTo(px(p[0]), py(p[1])); else pdf.curveTo(px(p[0]), py(p[1]), px(p[2]), py(p[3]), px(p[4]), py(p[5]));
      if (!open) pdf.close();
      if (fill) pdf.fillStroke(); else pdf.stroke();
    };
    const colour = (key) => looks[lookOf[state[key]] || "unknown"].fill, glass = [55, 66, 97], thin = { line: MUTED, width: 0.18, open: true };
    // From above: bumper, bonnet, windscreen, roof, rear window, trunk, bumper.
    shape([[-17.5, 10.4], [-17.8, 4.6, -12, 1, 0, 1], [12, 1, 17.8, 4.6, 17.5, 10.4], [9, 8.1, -9, 8.1, -17.5, 10.4]], colour("frontBumper"));
    shape([[-6, 3.2], [-2, 2.7, 2, 2.7, 6, 3.2], [5.2, 5.6], [2, 5.2, -2, 5.2, -5.2, 5.6]], NAVY);
    shape([[-16.4, 11.8], [-8, 9.6, 8, 9.6, 16.4, 11.8], [15.9, 29.4], [8, 26.6, -8, 26.6, -15.9, 29.4]], colour("bonnet"));
    shape([[-15.2, 31], [-8, 28.2, 8, 28.2, 15.2, 31], [12.6, 39.4], [6, 37.7, -6, 37.7, -12.6, 39.4]], glass);
    shape([[-12.8, 40.8], [-6, 39.1, 6, 39.1, 12.8, 40.8], [13.3, 48, 13.3, 55, 12.8, 62], [6, 63.4, -6, 63.4, -12.8, 62], [-13.3, 55, -13.3, 48, -12.8, 40.8]], colour("roof"));
    shape([[-12.6, 63.5], [-6, 64.9, 6, 64.9, 12.6, 63.5], [15.2, 70.6], [8, 73, -8, 73, -15.2, 70.6]], glass);
    shape([[-15.7, 72.2], [-8, 74.7, 8, 74.7, 15.7, 72.2], [16.3, 85.6], [8, 88, -8, 88, -16.3, 85.6]], colour("trunk"));
    shape([[-17.4, 87.1], [-8, 89.7, 8, 89.7, 17.4, 87.1], [17.7, 93, 12, 96.6, 0, 96.6], [-12, 96.6, -17.7, 93, -17.4, 87.1]], colour("rearBumper"));
    shape([[-4.5, 91.2], [4.5, 91.2], [4.5, 94], [-4.5, 94]], WHITE, { width: 0.2 });
    for (const [side, name] of [[-1, "left"], [1, "right"]]) {
      const at = { side };
      shape([[9.4, 3.6], [12.6, 4.2, 15, 5.8, 15.8, 8.6], [13, 8, 10.6, 7.6, 8.6, 7.4]], WHITE, { side, width: 0.2 });
      shape([[15.9, 89.2], [16, 91.6, 13.6, 93.6, 9.6, 94.4], [9, 91.2], [11.6, 90.8, 13.8, 90.2, 15.9, 89.2]], LINE, { side, width: 0.2 });
      shape([[10, 13], [9.4, 18, 8.8, 22, 7.8, 26]], null, { side, ...thin });
      shape([[15.6, 33.6], [17, 32.4, 18.6, 33, 18.4, 34.6], [17.6, 35.6, 16, 35.4, 15, 35.4]], NAVY, at);
      // The side, with the windows to the inside and the wheels to the outside.
      for (const wheel of [20, 77]) {
        const cx = middle + side * 36.2 * size, cy = start + wheel * size;
        pdf.setFillColor(...NAVY); pdf.circle(cx, cy, 5.5 * size, "F");
        pdf.setFillColor(...LINE); pdf.circle(cx, cy, 3.3 * size, "F"); pdf.setFillColor(...NAVY); pdf.circle(cx, cy, 1 * size, "F");
      }
      shape([[25, 32], [25.4, 24, 26, 15, 28.4, 8.8], [30, 7.4, 33.4, 7.8, 34.6, 9.6], [35.4, 13.2], [31.6, 13.2, 28.6, 16.2, 28.6, 20], [28.6, 23.8, 31.6, 26.8, 35.4, 26.8], [35.6, 32.4]], colour(`${name}FrontFender`), at);
      shape([[35.6, 33.4], [25, 33], [22.6, 36, 20.6, 39, 19.2, 42.6], [19, 51], [35.8, 51]], colour(`${name}FrontDoor`), at);
      shape([[24.2, 36], [22.6, 38.2, 21.4, 40.4, 20.5, 43], [20.4, 49.8], [24.4, 49.8]], glass, at);
      shape([[19, 52], [35.8, 52], [35.6, 68.4], [32, 69, 29.6, 70.2, 28, 72.2], [25, 71.6], [22.2, 69, 20, 66, 19.2, 61.6]], colour(`${name}RearDoor`), at);
      shape([[20.4, 53.2], [24.4, 53.2], [24.4, 68.8], [22.4, 66.6, 21, 64.4, 20.5, 61.4]], glass, at);
      shape([[25, 72.8], [27.4, 73.2], [28, 74.4, 28.6, 75.6, 28.6, 77], [28.6, 80.8, 31.6, 83.8, 35.4, 83.8], [34.8, 88.4], [33.4, 90.6, 30, 91, 28.2, 89.8], [26.2, 85, 25.2, 79, 25, 72.8]], colour(`${name}RearFender`), at);
      shape([[29.4, 8.6], [28.4, 10.2, 27.8, 11.8, 27.4, 13.6], [29, 13, 30.2, 11, 30.6, 8.4]], WHITE, { side, width: 0.2 });
      shape([[28, 89], [27.2, 87, 26.8, 85.4, 26.5, 83.6], [28, 84.4, 29.4, 86.8, 29.8, 89.8]], LINE, { side, width: 0.2 });
      for (const y1 of [46, 64]) shape([[26.8, y1], [26.8, y1 + 3]], null, { side, width: 0.6, open: true });
    }
    font(6.8, true, MUTED); pdf.text("FRONT", middle, top + 1.4, { align: "center" }); pdf.text("REAR", middle, start + 100.4 * size, { align: "center" });
    pdf.text("LEFT", middle - 37.6 * size, start + 49.5 * size + 2.6, { angle: 90 }); pdf.text("RIGHT", middle + 40 * size, start + 49.5 * size + 3.2, { angle: 90 });
  };

  const partName = Object.fromEntries(inspectionLayout(vehicle.category).parts);
  for (const [index, [section, name, keys]] of conditionSections.entries()) {
    const rows = keys.map((key) => (report.conditions || []).find(({ part }) => part === key)).filter(Boolean).map(({ part, condition, note }) => ({ name: partName[part] || part, note, key: condition, text: conditionLabels[condition] || "" }));
    if (section === "body" && report.accident) rows.push({ name: "Accident history", key: report.accident, text: accidentLabels[report.accident] || "" });
    const panels = section === "body" ? (report.panels || []).map(({ panel, state }) => ({ panel, name: allPanels[panel] || panel, key: state, text: panelLabels[state] || "" })) : [];
    const finding = report.findings?.[section], map = panels.some(({ panel }) => panel === "leftRearDoor");
    if (!rows.length && !panels.length && !finding) continue;
    room(Math.min(110, 9 + rows.length * 7 + (finding ? 11 + lines(finding, WIDTH - 8, 9).length * 4 : 0)));
    heading(name, index + 1);
    checks(rows);
    if (finding) paragraph("Findings and observations", finding);
    if (map) {
      room(86); y += 4;
      const start = y;
      bodyMap(Object.fromEntries(panels.map(({ panel, key }) => [panel, key])), LEFT, start);
      const at = LEFT + 70, w = WIDTH - 70;
      y += 2; columns(panels, 1, at, w, 7.4);
      y = Math.max(y, start + 82);
    } else if (panels.length) { y += 2; columns(panels, 2); }
    y += 6;
  }

  const papers = Object.entries(paperChecks).filter(([key]) => report.papers?.[key]).map(([key, label]) => ({ name: label, key: report.papers[key], text: paperLabels[report.papers[key]] || "" }));
  if (papers.length) { room(24); heading("Vehicle Documentation"); columns(papers, 2); y += 6; }
  if (report.checklist?.length) { room(18); heading("Extra Checks of this Garage"); columns(report.checklist.map(({ item, result }) => ({ name: item, key: result, text: checklistResults[result] || "" })), 2); y += 6; }
  if (report.remarks) { room(14 + lines(report.remarks, WIDTH - 8, 9).length * 4); heading("Inspector's Observations / Remarks"); paragraph("", report.remarks); y += 6; }

  if (photos.length) {
    const perRow = photos.length === 1 ? 1 : 2, w = (WIDTH - 6) / 2, h = 66;
    room(9 + h);
    heading("Photographs"); y += 2;
    for (let i = 0; i < photos.length; i += perRow) {
      room(h);
      for (const [n, photo] of photos.slice(i, i + perRow).entries()) place(pictureOf(photo), LEFT + n * (w + 6), y, w, h);
      y += h + 5;
    }
    y += 1;
  }

  // The end of the report: who signed it, with the garage's logo next to the signature.
  room(39);
  heading("Inspector Signature"); y += 1.5;
  box(LEFT, y, WIDTH, 28, null, LINE, 2);
  if (report.signature) { const image = pictureOf(report.signature); if (image) { const w = Math.min(60, 15 * image.ratio); pdf.addImage(image.data, image.format, LEFT + 6, y + 2 + (15 - w / image.ratio), w, w / image.ratio); } }
  else { pdf.setTextColor(...NAVY); pdf.setFont("times", "italic"); pdf.setFontSize(18); pdf.text(pdf.splitTextToSize(plain(report.inspector) || "Not recorded", 95)[0], LEFT + 6, y + 14); }
  pdf.setDrawColor(...NAVY); pdf.setLineWidth(0.4); pdf.line(LEFT + 6, y + 18, LEFT + 104, y + 18);
  fit(report.inspector || "", LEFT + 6, y + 22.2, 98, 9, true);
  fit([report.provider?.name || report.providerName, day(report.inspectionDate || report.completedAt)].filter(Boolean).join(", "), LEFT + 6, y + 26, 98, 8, false, MUTED);
  if (garage) { const h = Math.min(20, 58 / garage.ratio), w = h * garage.ratio; pdf.addImage(garage.data, garage.format, RIGHT - 6 - w, y + 14 - h / 2, w, h); }
  footer("These findings describe the vehicle on the inspection date. They are not a government verification, a proof of ownership or a guarantee.");
  return pdf;
}

/** Reports made before the current form keep their own list of details. */
async function olderPdf(report) {
  const logo = await selloLogo().then(picture);
  const { pdf, header, footer } = sheet(report, logo);
  let y = header() + 3;
  const page = () => header() + 3;
  const write = (text, size = 10, bold = false) => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setTextColor(...NAVY);
    pdf.setFontSize(size);
    if (bold) y += 4;
    for (const line of pdf.splitTextToSize(plain(text), WIDTH)) {
      if (y > BOTTOM) { pdf.addPage(); y = page(); }
      pdf.text(line, LEFT, y);
      y += size * 0.48;
    }
    y += 3;
  };
  write(`Report ID: ${report.id}`);
  write(`Inspector: ${report.inspector} | ${report.providerName}`);
  write(`Inspection date: ${day(report.completedAt)}`);
  write("Vehicle information", 13, true);
  for (const [label, value] of olderVehicle(report.vehicle)) write(`${label}: ${value}`);
  for (const [key, label] of Object.entries(olderSections)) {
    if (!report[key]) continue;
    if (y > 255) { pdf.addPage(); y = page(); }
    write(olderRatings[report.ratings?.[key]] ? `${label} - ${olderRatings[report.ratings[key]]}` : label, 13, true);
    write(report[key]);
  }
  if (report.checklist?.length) {
    if (y > 255) { pdf.addPage(); y = page(); }
    write("Inspection checklist", 13, true);
    for (const { item, result } of report.checklist) write(`${item}: ${checklistResults[result]}`);
  }
  if (y > 248) { pdf.addPage(); y = page(); }
  write("Vehicle documentation", 13, true);
  for (const [key, label] of Object.entries(olderChecks)) write(`${label}: ${checkValue(report.documentation?.[key])}`);
  for (const [index, photo] of (report.photos || []).entries()) {
    const image = `data:${photo.contentType};base64,${photo.base64}`;
    pdf.addPage();
    y = page();
    write(`Inspection photograph ${index + 1}`, 13, true);
    try {
      const { width, height } = pdf.getImageProperties(image);
      const scale = Math.min(WIDTH / width, 230 / height);
      pdf.addImage(image, photo.contentType === "image/png" ? "PNG" : "JPEG", LEFT, y, width * scale, height * scale);
    } catch {
      pdf.setFontSize(11);
      pdf.text("An inspection photo could not be embedded.", LEFT, y);
    }
  }
  footer(inspectionDisclaimer);
  return pdf;
}
