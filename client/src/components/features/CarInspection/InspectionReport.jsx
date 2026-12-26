import { useNavigate } from "react-router-dom";
import { useGetMeQuery, useLazyGetLotInspectionReportQuery } from "../../../redux/services/api";
import { inspectionInput, inspectionPrimary, inspectionSecondary, inspectionDanger, inspectionLink } from "./inspectionStyles";
import InspectionLoading from "./InspectionLoading";
import toast from "react-hot-toast";
import { useState } from "react";
import { FiDownload, FiFileText } from "react-icons/fi";
import { inspectionApi } from "../../../redux/services/inspectionApi";
import { prepareInspectionPhoto } from "./inspectionPhoto";
import selloLogo from "../../../assets/images/logo.png";
import AccordionSummary from "../../common/AccordionSummary";

const sections = {
  mechanical: "Engine and mechanical condition",
  body: "Body and paint condition",
  tyres: "Tyres and suspension",
  electrical: "Electrical systems",
  interior: "Interior condition",
  remarks: "Inspector observations and remarks",
  overall: "Overall condition",
};
const ratedSections = ["mechanical", "body", "tyres", "electrical", "interior"];
const ratings = { good: "Good", fair: "Fair", poor: "Poor" };
const ratingStyles = { good: "bg-emerald-100 text-emerald-900", fair: "bg-amber-100 text-amber-900", poor: "bg-rose-100 text-rose-900" };
const checks = {
  biometricVerification: "Biometric Verification",
  smartCardAvailable: "Smart Card Available",
  tokenTaxPaid: "Token Tax Paid",
};
const checklistResults = { ok: "OK", attention: "Needs attention", not_checked: "Not checked" };
const disclaimer = "Inspection findings are not official government verification, vehicle ownership verification, or ownership-transfer approval.";
const reportDate = (value) => new Date(value).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium" });
const checkValue = (value) => value === true ? "Yes" : value === false ? "No" : "Not recorded";
const vehicleFields = (vehicle = {}) => [
  ["Make", vehicle.make], ["Model", vehicle.model], ["Year", vehicle.year], ["Variant", vehicle.variant],
  ["Registration", vehicle.registration], ["Mileage", vehicle.mileage != null ? `${vehicle.mileage} km` : null], ["VIN", vehicle.vin],
].filter(([, value]) => value != null && value !== "" && value !== "N/A");

export function InspectionReportPreview({ report, headingLevel = "h3" }) {
  const Heading = headingLevel;
  return <article className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm">
    <header className="space-y-4 border-b border-t-4 border-t-primary-500 bg-slate-50 p-5 sm:p-7">
      <img src={selloLogo} alt="SELLO" className="h-9 w-auto object-contain" />
      <div><p className="text-sm text-slate-600">Vehicle inspection report</p>
        <Heading className="break-words text-2xl font-bold tracking-tight">{[report.vehicle?.year, report.vehicle?.make, report.vehicle?.model].filter(Boolean).join(" ")}</Heading>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4 border-t pt-4 text-sm">
        {[["Report ID", report.id], ["Inspection date", reportDate(report.completedAt)], ["Provider", report.providerName], ["Inspector", report.inspector]].filter(([, value]) => value).map(([label, value]) =>
          <div className="min-w-0" key={label}><dt className="text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
      </dl>
    </header>
    <div className="space-y-6 p-5 sm:p-7">
      {report.overall && <section className="rounded-lg border-l-4 border-primary-500 bg-primary-50 p-4">
        <h4 className="font-semibold">Overall vehicle condition</h4><p className="mt-1 whitespace-pre-wrap break-words">{report.overall}</p>
      </section>}
      <section><h4 className="mb-2 font-semibold">Vehicle information</h4>
        <dl className="grid gap-3 rounded-lg border p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {vehicleFields(report.vehicle).map(([label, value]) => <div key={label}><dt className="text-slate-600">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}
        </dl>
      </section>
      <section aria-label="Inspection findings" className="divide-y border-y">
        {Object.entries(sections).filter(([key]) => key !== "overall" && report[key]).map(([key, label]) =>
          <div className="py-4" key={key}><h4 className="flex flex-wrap items-center gap-2 font-semibold">{label}{ratings[report.ratings?.[key]] && <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${ratingStyles[report.ratings[key]]}`}>{ratings[report.ratings[key]]}</span>}</h4><p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{report[key]}</p></div>)}
      </section>
      {report.checklist?.length > 0 && <section><h4 className="mb-2 font-semibold">Inspection checklist</h4>
        <dl className="divide-y rounded-lg border px-4">{report.checklist.map(({ item, result }) => <div key={item} className="flex items-center justify-between gap-2 py-3">
          <dt className="min-w-0 break-words">{item}</dt><dd className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${result === "ok" ? "bg-emerald-100 text-emerald-900" : result === "attention" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>{checklistResults[result]}</dd>
        </div>)}</dl></section>}
      <section><h4 className="mb-2 font-semibold">Inspection photographs</h4>
        {report.photos?.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{report.photos.map((photo, index) =>
          <figure key={index}><img src={`data:${photo.contentType};base64,${photo.base64}`} alt={`Inspection photograph ${index + 1}`}
            className="aspect-[4/3] w-full rounded-lg border bg-slate-100 object-contain" loading="lazy" />
            <figcaption className="mt-1 text-xs text-slate-600">Photograph {index + 1}</figcaption></figure>
        )}</div> : <p className="text-sm text-slate-600">No photographs attached.</p>}
      </section>
      <section><h4 className="mb-2 font-semibold">Vehicle documentation</h4>
        <dl className="divide-y rounded-lg border px-4">{Object.entries(checks).map(([key, label]) => {
          const value = report.documentation?.[key];
          return <div key={key} className="flex items-center justify-between gap-2 py-3">
            <dt>{label}</dt><dd className={`rounded-full px-2.5 py-1 text-xs font-semibold ${value === true ? "bg-emerald-100 text-emerald-900" : "bg-slate-100 text-slate-700"}`}>{checkValue(value)}</dd>
          </div>;
        })}</dl>
      </section>
      <p className="border-t pt-3 text-sm text-slate-600">{disclaimer}</p>
    </div>
  </article>;
}

/** The report of an auction vehicle for a signed-in visitor. A file opens through a link that expires. */
export function LotInspectionReport({ id }) {
  const [load, { data, isFetching }] = useLazyGetLotInspectionReportQuery();
  const [open, setOpen] = useState(false);
  const show = async () => {
    if (open) return setOpen(false);
    const tab = window.open("", "_blank");
    try {
      const result = await load(id).unwrap();
      if (result.kind === "file") { if (tab) { tab.opener = null; tab.location = result.url; } return; }
      tab?.close();
      setOpen(true);
    } catch (error) {
      tab?.close();
      toast.error(error?.data?.message || "Could not open the inspection report.");
    }
  };
  return <div className="space-y-3"><button type="button" aria-expanded={open} disabled={isFetching} className={inspectionPrimary} onClick={show}><FiFileText aria-hidden />{isFetching ? "Loading report…" : open ? "Hide report" : "View inspection report"}</button>
    {open && data?.report && <InspectionReportPreview report={data.report} />}</div>;
}

export function DownloadInspectionReport({ id, admin = false, share = false }) {
  const [load, { isFetching, currentData, isError }] = inspectionApi.useLazyInspectionReportQuery();
  const [createShare, { isLoading: sharing }] = inspectionApi.useCreateInspectionShareLinkMutation();
  const [revokeShare, { isLoading: revoking }] = inspectionApi.useRevokeInspectionShareLinkMutation();
  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [shareFile, setShareFile] = useState(null);
  const [shareLink, setShareLink] = useState(null);
  const [copied, setCopied] = useState(false);
  const [includeIdentifiers, setIncludeIdentifiers] = useState(false);
  const [includePhotos, setIncludePhotos] = useState(true);
  const createLink = async () => {
    try {
      const { path } = await createShare({ id, includeIdentifiers, includePhotos }).unwrap();
      setShareLink(`${window.location.origin}${path}`);
      toast.success("Share link created. Anyone with the link can view this report.");
    } catch (error) {
      toast.error(error?.data?.message || "Could not create a share link.");
    }
  };
  const stopSharing = async () => {
    try {
      await revokeShare(id).unwrap();
      setShareLink(null);
      toast.success("Share link revoked.");
    } catch (error) {
      toast.error(error?.data?.message || "Could not revoke the share link.");
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
    } catch {
      toast.error("Copy the link manually from the field.");
    }
  };
  const generate = async (forSharing = false) => {
    setGenerating(true);
    try {
      const report = await load({ id, admin }).unwrap();
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ format: "a4", unit: "mm", compress: true });
      const page = () => {
        pdf.setFillColor(255, 166, 2);
        pdf.rect(0, 0, 210, 4, "F");
        pdf.setFillColor(255, 166, 2);
        pdf.rect(0, 4, 210, 1, "F");
        return 22;
      };
      let y = page();
      const write = (text, size = 10, bold = false) => {
        pdf.setFont("helvetica", bold ? "bold" : "normal");
        pdf.setTextColor(15, 23, 42);
        pdf.setFontSize(size);
        for (const line of pdf.splitTextToSize(text, 172)) {
          if (y > 275) { pdf.addPage(); y = page(); }
          pdf.text(line, 18, y);
          y += size * 0.48;
        }
        y += 3;
      };
      const logo = new Image();
      logo.src = selloLogo;
      try {
        await logo.decode();
        const width = Math.min(29, 10 * logo.naturalWidth / logo.naturalHeight);
        const height = width * logo.naturalHeight / logo.naturalWidth;
        pdf.addImage(logo, "PNG", 18, 13, width, height);
        y = 32;
      } catch {
        // Keep the printable title if the image cannot be decoded.
      }
      write("SELLO Vehicle Inspection", 21, true);
      write(`Report ID: ${report.id}`);
      write(`Inspector: ${report.inspector} | ${report.providerName}`);
      write(`Inspection date: ${reportDate(report.completedAt)}`);
      write("Vehicle information", 13, true);
      for (const [label, value] of vehicleFields(report.vehicle)) write(`${label}: ${value}`);
      for (const [key, label] of Object.entries(sections)) {
        if (!report[key]) continue;
        if (y > 255) { pdf.addPage(); y = page(); }
        write(ratings[report.ratings?.[key]] ? `${label} - ${ratings[report.ratings[key]]}` : label, 13, true);
        write(report[key]);
      }
      if (report.checklist?.length) {
        if (y > 255) { pdf.addPage(); y = page(); }
        write("Inspection checklist", 13, true);
        for (const { item, result } of report.checklist) write(`${item}: ${checklistResults[result]}`);
      }
      if (y > 248) { pdf.addPage(); y = page(); }
      write("Vehicle documentation", 13, true);
      for (const [key, label] of Object.entries(checks)) write(`${label}: ${checkValue(report.documentation?.[key])}`);
      write(disclaimer);
      for (const [index, photo] of (report.photos || []).entries()) {
        const image = `data:${photo.contentType};base64,${photo.base64}`;
        pdf.addPage();
        y = page();
        write(`Inspection photograph ${index + 1}`, 13, true);
        try {
          const { width, height } = pdf.getImageProperties(image);
          const scale = Math.min(172 / width, 230 / height);
          pdf.addImage(image, photo.contentType === "image/png" ? "PNG" : "JPEG", 18, y, width * scale, height * scale);
        } catch {
          pdf.setFontSize(11);
          pdf.text("An inspection photo could not be embedded.", 18, 25);
        }
      }
      for (let pageNumber = 1; pageNumber <= pdf.getNumberOfPages(); pageNumber += 1) {
        pdf.setPage(pageNumber);
        pdf.setFontSize(9);
        pdf.setTextColor(71, 85, 105);
        pdf.text(`SELLO Inspection  |  ${pageNumber} / ${pdf.getNumberOfPages()}`, 18, 287);
      }
      const filename = `SELLO-inspection-${report.id}.pdf`;
      if (forSharing) {
        const file = new File([pdf.output("blob")], filename, { type: "application/pdf" });
        if (navigator.canShare?.({ files: [file] })) setShareFile(file);
        else {
          pdf.save(filename);
          toast("PDF downloaded. Attach it in the app you want to share it through.");
        }
      } else pdf.save(filename);
    } catch (error) {
      toast.error(error?.data?.message || "Could not generate the inspection PDF.");
    } finally {
      setGenerating(false);
    }
  };
  const message = encodeURIComponent(`SELLO vehicle inspection report: ${shareLink || ""}`);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-3 text-sm">
    <button type="button" aria-expanded={open} disabled={isFetching} className={inspectionPrimary} onClick={() => {
      if (!open && !currentData) load({ id, admin });
      setOpen(!open);
    }}><FiFileText aria-hidden /> {open ? "Hide report" : "View inspection report"}</button>
    <button type="button" disabled={isFetching || generating} className={inspectionSecondary} onClick={() => generate()}><FiDownload aria-hidden /> Download PDF</button>
    {share && <>
      <button type="button" className={inspectionLink} disabled={isFetching || generating} onClick={async () => {
        if (!shareFile) return generate(true);
        try { await navigator.share({ files: [shareFile], title: "SELLO inspection report" }); }
        catch (error) { if (error.name !== "AbortError") toast.error("Could not share the PDF. Download it to share manually."); }
      }}>{shareFile ? "Open PDF sharing options" : "Prepare PDF to share"}</button>
      {!shareLink && <div className="space-y-2 rounded-lg border p-3 text-sm">
        <p>Anyone with this link can view the vehicle details, inspection findings and documentation checks for 30 days. You can revoke it here. Shared links omit customer contact details and private business documents. Review findings for personal information before sharing.</p>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={includeIdentifiers} onChange={(event) => setIncludeIdentifiers(event.target.checked)} /> Include registration number and VIN</label>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={includePhotos} onChange={(event) => setIncludePhotos(event.target.checked)} /> Include inspection photos (a photo may show the number plate)</label>
        <button type="button" className={inspectionLink} disabled={sharing} onClick={createLink}>{sharing ? "Creating link…" : "Share by WhatsApp, email or link"}</button>
      </div>}
    </>}
    </div>
    {share && shareLink && <div className="space-y-2 rounded-lg border bg-slate-50 p-3 text-sm">
      <p className="font-semibold">Anyone with this link can view the report until you stop sharing.</p>
      <div className="flex flex-wrap items-center gap-2">
        <input readOnly value={shareLink} aria-label="Inspection report share link" className={inspectionInput + " flex-1"} onFocus={(event) => event.target.select()} />
        <button type="button" className={inspectionSecondary} onClick={copyLink}>{copied ? "Copied" : "Copy link"}</button>
        <button type="button" className={inspectionDanger} disabled={revoking} onClick={stopSharing}>{revoking ? "Stopping…" : "Stop sharing"}</button>
      </div>
      <div className="flex flex-wrap gap-3">
        <a className={inspectionLink} href={`mailto:?subject=SELLO%20inspection%20report&body=${message}`}>Share via email</a>
        <a className={inspectionLink} href={`https://wa.me/?text=${message}`} target="_blank" rel="noopener noreferrer">Share via WhatsApp</a>
      </div>
    </div>}
    {open && isFetching && <InspectionLoading>Loading inspection report…</InspectionLoading>}
    {open && isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">The report could not be loaded. <button type="button" className={inspectionLink} onClick={() => load({ id, admin })}>Try again</button></p>}
    {open && currentData && !isError && <InspectionReportPreview report={currentData} />}
  </div>;
}

export function InspectionReportForm({ id, template, checklist = [] }) {
  const navigate = useNavigate();
  const { data: user } = useGetMeQuery();
  const [complete, { isLoading }] = inspectionApi.useCompleteInspectionReportMutation();
  const { data: draft, isError } = inspectionApi.useInspectionReportDraftQuery(id);
  const [saveDraft, { isLoading: savingDraft }] = inspectionApi.useSaveInspectionReportDraftMutation();
  const [preparing, setPreparing] = useState(false);
  const draftFields = ["inspector", ...Object.keys(sections), ...Object.keys(checks), ...ratedSections.map((key) => `${key}Rating`)];
  return (
    <details className="group/accordion [&>summary]:min-h-11 [&>summary]:py-2 [&>summary:hover]:text-slate-950">
      <AccordionSummary>Complete inspection report</AccordionSummary>
      {template?.instructions && <p className="mt-2 whitespace-pre-wrap">{template.instructions}</p>}
      {isError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">The report draft could not be loaded.</p>}
      {!draft && !isError && <InspectionLoading>Loading report draft…</InspectionLoading>}
      {draft && <form className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const documentation = Object.fromEntries(Object.keys(checks).map((key) => [key, data.get(key) === "yes"]));
        const report = Object.fromEntries(["inspector", ...Object.keys(sections)].map((key) => [key, data.get(key)]));
        const sectionRatings = Object.fromEntries(ratedSections.map((key) => [key, data.get(`${key}Rating`)]));
        const photos = data.getAll("photos").filter((file) => file.size);
        if (photos.length > 5) return toast.error("Choose up to five photos.");
        const body = new FormData();
        body.set("report", JSON.stringify({ ...report, documentation, ratings: sectionRatings, checklist: checklist.map((_, index) => data.get(`checklist-${index}`)) }));
        setPreparing(true);
        try { for (const file of photos) body.append("photos", await prepareInspectionPhoto(file)); }
        catch (error) { return toast.error(error.message || "A photo could not be prepared. Choose a JPG or PNG photo."); }
        finally { setPreparing(false); }
        try { await complete({ id, body }).unwrap(); toast.success("Inspection completed. Report ready.");
          navigate(user?.role === "admin" ? "/admin/inspection-marketplace?status=completed" : user?.role === "dealer" ? "/dealer/dashboard?tab=inspections" : "/garage/dashboard?tab=inspections", { replace: true }); }
        catch (error) { toast.error(error?.data?.message || "Could not complete the inspection."); }
      }}>
        <label className="block text-sm font-medium">Inspector name<input name="inspector" defaultValue={draft.inspector} required maxLength={120} className={inspectionInput + " mt-1.5"} /></label>
        {checklist.length > 0 && <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3"><legend className="px-1 font-semibold">Inspection checklist</legend>
          {checklist.map((item, index) => <label key={item} className="grid items-center gap-1.5 text-sm font-medium sm:grid-cols-[minmax(0,1fr)_12rem]"><span className="min-w-0 break-words">{item}</span>
            <select name={`checklist-${index}`} required defaultValue={draft.checklist?.[index] || ""} className={inspectionInput}><option value="">Select</option>
              {Object.entries(checklistResults).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>)}
        </fieldset>}
        {Object.entries(sections).map(([key, label]) => <div className="space-y-2 rounded-lg border border-slate-200 p-3" key={key}>
          {ratedSections.includes(key) && <fieldset><legend className="text-sm font-medium">{label} rating</legend>
            <div className="mt-1 flex flex-wrap gap-4">{Object.entries(ratings).map(([value, text]) => <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" name={`${key}Rating`} value={value} required defaultChecked={draft[`${key}Rating`] === value} className="size-5" />{text}</label>)}</div>
          </fieldset>}
          <label className="block text-sm font-medium">{label}<textarea name={key} defaultValue={draft[key]} required maxLength={2000} className={inspectionInput + " mt-1.5"} /></label>
        </div>)}
        <label className="block text-sm font-medium">Inspection photos (up to five JPG or PNG files; large photos are resized for you)
          <input className={inspectionInput + " mt-1.5"} name="photos" type="file" accept="image/jpeg,image/png" required={template?.requirePhotos} multiple />
        </label>
        <fieldset className="grid gap-3 sm:grid-cols-3">
          <legend className="font-semibold">Documentation checks</legend>
          {Object.entries(checks).map(([key, label]) => <label key={key}>{label}
            <select name={key} required defaultValue={draft[key] || ""} className={inspectionInput + " mt-1.5"}><option value="">Select</option><option value="yes">Yes</option><option value="no">No</option></select>
          </label>)}
        </fieldset>
        <button type="submit" disabled={isLoading || preparing} className={inspectionPrimary}>{preparing ? "Preparing photos…" : isLoading ? "Submitting…" : "Submit report"}</button>
        <button type="button" className={inspectionSecondary + " ml-2"} disabled={savingDraft} onClick={async (event) => {
          const values = new FormData(event.currentTarget.form);
          const input = { ...Object.fromEntries(draftFields.map(key => [key, values.get(key)])), checklist: checklist.map((_, index) => values.get(`checklist-${index}`)) };
          try { await saveDraft({ id, draft: input }).unwrap(); toast.success("Text and documentation draft saved. Attach photos when submitting."); }
          catch (error) { toast.error(error?.data?.message || "Could not save the report draft."); }
        }}>Save draft</button>
      </form>}
    </details>
  );
}
