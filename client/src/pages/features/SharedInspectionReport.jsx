import { Link, useParams } from "react-router-dom";
import { FiArrowLeft } from "react-icons/fi";
import { inspectionApi } from "../../redux/services/inspectionApi";
import { InspectionReportPreview, SharedReportPdf } from "../../components/features/CarInspection/InspectionReport";
import SEO from "../../components/common/SEO";
import InspectionLoading from "../../components/features/CarInspection/InspectionLoading";
import { inspectionLink, inspectionCard } from "../../components/features/CarInspection/inspectionStyles";

const SharedInspectionReport = () => {
  const { token = "" } = useParams();
  const { data, isLoading, isError } = inspectionApi.useSharedInspectionReportQuery(token);

  return (
    <main className="min-h-[70vh] bg-slate-50 px-4 py-10">
      <SEO
        title="Shared Vehicle Inspection Report | SELLO"
        description="View a vehicle inspection report shared securely through SELLO."
        canonical="https://sello.pk/car-inspection"
        robots="noindex, follow"
      />
      <div className="mx-auto max-w-4xl space-y-5">
        <Link to="/car-inspection" className={inspectionLink}>
          <FiArrowLeft aria-hidden /> SELLO car inspection
        </Link>
        {isLoading && <InspectionLoading>Loading inspection report…</InspectionLoading>}
        {isError && (
          <div role="alert" className={inspectionCard}>
            <h1 className="text-xl font-bold">This inspection report link is unavailable</h1>
            <p className="text-slate-700">The link may have expired or been revoked by the owner. Ask the sender for a new link, or open the report from your SELLO account.</p>
          </div>
        )}
        {data && <SharedReportPdf token={token} />}
        {data && <InspectionReportPreview report={data} headingLevel="h1" />}
        {data && <p className="text-center text-sm text-slate-600">Shared through SELLO. This link can be revoked by the report owner at any time.</p>}
      </div>
    </main>
  );
};

export default SharedInspectionReport;
