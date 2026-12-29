import { FaPhone, FaWhatsapp } from "react-icons/fa";
import { useOfficialContact } from "../../redux/services/publicSiteApi.js";
import { trackContact } from "../../utils/metaPixel.js";
import { trackEvent } from "../../utils/analyticsEvents.js";

export default function OfficialContact({ className = "", whatsapp = true }) {
  const contact = useOfficialContact();
  if (!contact.phone) return null;
  const style = "inline-flex min-h-[44px] items-center gap-2 break-all hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
  return <div data-official-contact className={`flex flex-wrap items-center gap-x-5 gap-y-2 ${className}`}>
    <a href={contact.tel} className={style} onClick={() => trackEvent("phone_click", { contact_target: "sello" })} aria-label={`Call SELLO ${contact.phone}`}><FaPhone aria-hidden />{contact.phone}</a>
    {whatsapp && <a href={contact.whatsapp} className={style} target="_blank" rel="noopener noreferrer" onClick={() => { trackContact(); trackEvent("whatsapp_click", { contact_target: "sello" }); }} aria-label={`WhatsApp SELLO ${contact.phone}`}><FaWhatsapp aria-hidden />WhatsApp: {contact.phone}</a>}
  </div>;
}
