import React from "react";
import { FaWhatsapp } from "react-icons/fa";
import { FiMail, FiPhone, FiMapPin, FiClock } from "react-icons/fi";
import { trackContact } from "../../../utils/metaPixel.js";
import { trackEvent } from "../../../utils/analyticsEvents.js";
import { OFFICE_ADDRESS } from "../../../config/socialLinks.js";
import { useOfficialContact } from "../../../redux/services/publicSiteApi.js";
import OfficialContact from "../../common/OfficialContact";

const ContactInformation = () => {
  const contact = useOfficialContact();
  const contactInfo = [
    {
      icon: FiMail,
      title: "Email Address",
      items: [
        {
          label: "General Inquiries",
          value: contact.email,
          link: `mailto:${contact.email}`,
        },
        {
          label: "Support",
          value: "support@sello.pk",
          link: "mailto:support@sello.pk",
        },
      ],
      color: "bg-primary-50 text-primary-600",
    },
    {
      icon: FiPhone,
      title: "Phone Number",
      items: [
        {
          label: "Support Line",
          value: contact.phone,
          link: contact.tel,
        },
        {
          label: "WhatsApp",
          value: contact.phone,
          link: contact.whatsapp,
        },
      ],
      color: "bg-green-50 text-green-600",
    },
    {
      icon: FiMapPin,
      title: "Office Address",
      items: [
        {
          label: "Head Office",
          value: OFFICE_ADDRESS,
          link: null,
        },
      ],
      color: "bg-purple-50 text-purple-600",
    },
    {
      icon: FiClock,
      title: "Business Hours",
      items: [
        { label: "Customer support", value: "8:00 AM - 10:00 PM", link: null },
        { label: "Office, Sunday - Thursday", value: "9:00 AM - 6:00 PM", link: null },
        { label: "Office, Friday", value: "9:00 AM - 1:00 PM", link: null },
        { label: "Office, Saturday", value: "Closed", link: null },
      ],
      color: "bg-primary-50 text-primary-600",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-linear-to-r  from-bg-primary-400 to-bg-primary-500 rounded-2xl shadow-xl p-8 md:p-10 border border-gray-100">
        <h2 className="text-2xl md:text-3xl font-bold text-gray-900 mb-2">
          Contact Information
        </h2>
        <p className="text-gray-600 mb-8">
          We are with you at every step of the way. Our team will guide you for
          any of your questions or concerns.
        </p>

        <div className="space-y-6">
          {contactInfo.filter(info => info.title !== "Phone Number" || contact.phone).map((info, index) => {
            const IconComponent = info.icon;
            return (
              <div
                key={index}
                className="p-6 rounded-xl border border-gray-200 hover:border-primary-300 hover:shadow-md transition-all duration-200"
              >
                <div className="flex items-start gap-4">
                  <div className={`${info.color} p-3 rounded-lg flex-shrink-0`}>
                    <IconComponent size={24} />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-gray-900 mb-3">
                      {info.title}
                    </h3>
                    <div className="space-y-2">
                      {info.items.map((item, itemIndex) => (
                        <div key={itemIndex}>
                          {item.link ? (
                            <a
                              href={item.link}
                              className="block text-gray-700 hover:text-primary-500 transition-colors"
                              target={item.label === "WhatsApp" ? "_blank" : "_self"}
                              rel={item.label === "WhatsApp" ? "noopener noreferrer" : ""}
                              onClick={
                                item.label === "WhatsApp" ? () => { trackContact(); trackEvent("whatsapp_click", { contact_target: "sello" }); } : item.link?.startsWith("tel:") ? () => trackEvent("phone_click", { contact_target: "sello" }) : undefined
                              }
                            >
                              <span className="text-sm font-medium text-gray-500 block mb-1">
                                {item.label}:
                              </span>
                              <span className="text-base inline-flex items-center gap-2">
                                {item.value}
                                {item.label === "WhatsApp" && <FaWhatsapp size={16} />}
                              </span>
                            </a>
                          ) : (
                            <div>
                              <span className="text-sm font-medium text-gray-500 block mb-1">
                                {item.label}:
                              </span>
                              <span className="text-base text-gray-700">
                                {item.value}
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {/* Quick Help Section */}
      <div className="bg-gradient-to-r from-primary-500 to-primary-400 rounded-2xl shadow-xl p-8 text-white">
        <h3 className="text-xl font-bold mb-3">Customer support from 8 AM to 10 PM</h3>
        <p className="text-primary-100 mb-4">
          Call, message or email us in these hours.
        </p>
        <div className="flex flex-col sm:flex-row gap-4">
          <OfficialContact className="rounded-lg bg-white px-4 text-slate-950" />
        </div>
      </div>
    </div>
  );
};

export default ContactInformation;
