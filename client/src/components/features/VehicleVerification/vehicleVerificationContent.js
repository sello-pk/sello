import punjabIcon from "../../../assets/images/verification/punjab.png";
import islamabadIcon from "../../../assets/images/verification/islamabad.png";
import sindhIcon from "../../../assets/images/verification/sindh.png";
import kpkIcon from "../../../assets/images/verification/kpk.png";
import balochistanIcon from "../../../assets/images/verification/blochistan.png";
import gilgitBaltistanIcon from "../../../assets/images/verification/gilgitBaltistan.png";
import azadKashmirIcon from "../../../assets/images/verification/azadKashmir.png";
import punjabHeroImg from "../../../assets/images/Access Punjab's Official Vehicle Verification Portal.jpeg";
import howToCheckPunjabImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car.jpeg";
import islamabadHeroImg from "../../../assets/images/Access Islamabad's Official Vehicle Verification Portal.jpeg";
import howToCheckIslamabadImg from "../../../assets/images/How to Check Vehicle Ownership Before Buying a Used Car in Islamabad.jpeg";
import sindhHeroImg from "../../../assets/images/Access Sindh's Official Vehicle Verification Portal.jpeg";
import howToCheckSindhImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car in Sindh.jpeg";
import kpkHeroImg from "../../../assets/images/Access Khyber Pakhtunkhwa's Official Vehicle Verification Portal.jpeg";
import howToCheckKpkImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car in Khyber Pakhtunkhwa.jpeg";
import balochistanHeroImg from "../../../assets/images/Access Balochistan's Official Vehicle Verification Portal.jpeg";
import howToCheckBalochistanImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car in Balochistan.jpeg";
import gbHeroImg from "../../../assets/images/Access Gilgit-Baltistan's Official Vehicle Verification Portal.jpeg";
import howToCheckGbImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car in Gilgit-Baltistan.jpeg";
import ajkHeroImg from "../../../assets/images/Access Azad Kashmir's Official Vehicle Verification Portal.jpeg";
import howToCheckAjkImg from "../../../assets/images/How to Check Vehicle Registration Before Buying a Used Car in Azad Kashmir.jpeg";

/** Hardcoded Vehicle Verification province guides — official portal URLs unchanged. */

export const LAST_VERIFIED_AT = "2026-11-04";

export const formatVerifiedDate = (value) => {
  if (!value) return "Not recorded";
  try {
    return new Date(value).toLocaleDateString("en-PK", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  } catch {
    return "Not recorded";
  }
};

export const PROVINCE_META = {
  punjab: {
    icon: punjabIcon,
    accent: "bg-emerald-50",
    portalLabel: "Punjab Excise MTMIS",
  },
  islamabad: {
    icon: islamabadIcon,
    accent: "bg-violet-50",
    portalLabel: "Islamabad Excise",
  },
  sindh: {
    icon: sindhIcon,
    accent: "bg-sky-50",
    portalLabel: "Sindh Excise Vehicle Search",
  },
  kpk: {
    icon: kpkIcon,
    accent: "bg-amber-50",
    portalLabel: "KPK Excise MV Records",
  },
  balochistan: {
    icon: balochistanIcon,
    accent: "bg-rose-50",
    portalLabel: "ETANB / Balochistan Excise Verification",
  },
  "gilgit-baltistan": {
    icon: gilgitBaltistanIcon,
    accent: "bg-teal-50",
    portalLabel: "GB Excise Vehicle Search",
  },
  "azad-kashmir": {
    icon: azadKashmirIcon,
    accent: "bg-indigo-50",
    portalLabel: "AJK IRD Token Tax Verification",
  },
};

export const PROVINCE_ORDER = [
  "punjab",
  "islamabad",
  "sindh",
  "kpk",
  "balochistan",
  "gilgit-baltistan",
  "azad-kashmir",
];

export const PORTAL_LABELS = Object.fromEntries(
  Object.entries(PROVINCE_META).map(([slug, meta]) => [slug, meta.portalLabel]),
);

const sharedWhatYouCanCheck = [
  "Registration number and registration city or district",
  "Make, model and body type where published",
  "Engine and chassis details where published",
  "Registration date and available ownership information",
  "Token tax / fee status where the portal shows it",
];

const sharedBeforeYouBuy = [
  "Use only the official portal linked on this page — never enter CNIC or registration numbers on unofficial forms.",
  "Compare portal results with the registration book, chassis plate and engine number on the vehicle.",
  "Ask the seller for original documents and match CNIC details carefully before paying.",
  "If anything looks inconsistent, stop and verify at the relevant Excise office.",
];

const buildGuide = ({
  slug,
  name,
  heroTitle,
  heroImage,
  overviewTitle,
  overviewImage,
  faqTitle,
  shortDescription,
  authorityName,
  officialPortalUrl,
  portalHomeUrl,
  howToVerify,
  whatYouCanCheck = sharedWhatYouCanCheck,
  tips = sharedBeforeYouBuy,
  faqs,
  seoTitle,
  seoDescription,
  actionNotes = {},
  cnicPortalUrl,
  extraActions = [],
  lastVerifiedAt = LAST_VERIFIED_AT,
  pageCopy,
}) => {
  const homeUrl = portalHomeUrl || officialPortalUrl;
  const conciseAuthorityName = authorityName || `${name} Excise Department`;
  const concisePageCopy = pageCopy
    ? {
        ...pageCopy,
        ...(pageCopy.portalOverview
          ? {
              portalOverview: {
                ...pageCopy.portalOverview,
                content: `${conciseAuthorityName} provides official vehicle registration and related services. Choose the service you need and follow the instructions on its portal.`,
              },
            }
          : {}),
        ...(pageCopy.disclaimer
          ? {
              disclaimer:
                "SELLO is an independent information guide. Use official government services and compare results with the original documents and vehicle.",
            }
          : {}),
      }
    : pageCopy;
  return {
    slug,
    name,
    heroTitle,
    heroDescription: `Check ${name} vehicle records on the official ${conciseAuthorityName} portal. Compare results with original documents; SELLO does not collect your CNIC or registration number.`,
    heroImage,
    overviewTitle,
    overviewContent: `Search the official ${name} vehicle portal and compare available details with the original documents and vehicle. Online records do not replace a physical inspection.`,
    overviewImage,
    faqTitle,
    shortDescription,
    authorityName,
    officialPortalUrl,
    cnicPortalUrl,
    portalHomeUrl: homeUrl,
    introduction: `${conciseAuthorityName} manages vehicle registration and provides official verification services for ${name}.`,
    howToVerify,
    whatYouCanCheck,
    tips,
    actionLinks: [
      {
        key: "verify",
        label: "Verify Vehicle Online",
        url: officialPortalUrl,
        note:
          actionNotes.verify ||
          "Leaves Sello and opens the official verification form",
      },
      ...(cnicPortalUrl
        ? [{
            key: "cnic",
            label: "Verify Vehicles by CNIC",
            url: cnicPortalUrl,
            note: actionNotes.cnic,
          }]
        : []),
      {
        key: "portal",
        label: "Visit Official Portal",
        url: homeUrl,
        note:
          actionNotes.portal ||
          "Official department website / services hub",
      },
      ...extraActions,
    ],
    sourceUrls: [
      ...new Set([
        officialPortalUrl,
        homeUrl,
        cnicPortalUrl,
        ...extraActions.map(({ url }) => url),
        ...(pageCopy?.registrationServices?.links.map(({ url }) => url) || []),
      ].filter(Boolean)),
    ],
    faqs,
    seoTitle,
    seoDescription,
    lastVerifiedAt,
    pageCopy: concisePageCopy,
    isPublished: true,
  };
};

export const VEHICLE_VERIFICATION_GUIDES = [
  buildGuide({
    slug: "punjab",
    name: "Punjab",
    heroTitle: "Punjab Vehicle Verification Online – Check Vehicle Registration Through MTMIS",
    heroDescription: "Looking to look up vehicle registration info in Punjab, Pakistan? Sello puts forth that which you need to know on Punjab vehicle verification and access to the official Excise and Taxation portal. Whether you are a buyer of used cars or motorcycles, checking registration info can help you make a better decision.\n\nUse the Punjab MTMIS system for your vehicle record check. Go through the given steps and proceed to the government portal. Sello does not collect your CNIC, vehicle registration number or personal info.",
    heroImage: punjabHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car",
    overviewContent: "Before you buy a used car or motorcycle in Punjab check out its registration records through the official Punjab Excise vehicle verification system. This online service allows you to compare the info recorded by the government with that of the vehicle and its original documents.\n\nOpen the MTMIS site, input the registration number and provide the requested additional info. Go over the results carefully and check the put forth details against the registration book or smart card, engine number and chassis number.\n\nOnline verification is a first step but it does not do away with a physical inspection, ownership transfer confirmation or legal disputes check. If at any point things do not add up, report to the relevant Excise office before you pay.",
    overviewImage: howToCheckPunjabImg,
    shortDescription: "Verify Punjab vehicle registration records",
    authorityName: "Punjab Excise & Taxation – MTMIS",
    officialPortalUrl: "https://mtmis.excise.punjab.gov.pk/",
    portalHomeUrl: "https://excise.punjab.gov.pk/",
    actionNotes: {
      verify: "Access the official MTMIS Punjab vehicle verification to see available registration details for your Punjab registered car or motorcycle.",
      portal: "Visit the Punjab Excise, Taxation and Narcotics Control Department website for vehicle verification, tax services and other official facilities.",
    },
    introduction: "Looking to look up vehicle registration info in Punjab, Pakistan? Sello puts forth that which you need to know on Punjab vehicle verification and access to the official Excise and Taxation portal. Whether you are a buyer of used cars or motorcycles, checking registration info can help you make a better decision.",
    howToVerify: [
      "Visit the official Punjab MTMIS site: https://mtmis.excise.punjab.gov.pk/.",
      "Select the Vehicle Verification option and enter the vehicle’s registration number as it appears on the number plate or documents.",
      "Enter the date of registration from the vehicle’s registration book or smart card if the portal requests it.",
      "Fill out the captcha and present the info.",
      "Review the physical vehicle and the original documents which are available before purchase.",
    ],
    whatYouCanCheck: [
      "Vehicle registration number and registration details.",
      "Make, model, colour and vehicle category.",
      "Engine and chassis numbers, where available.",
      "Registration date and registration district.",
      "Available ownership information.",
      "Token status or payment where displayed.",
    ],
    tips: [
      "Check the official record: Use of Punjab Excise MTMIS instead of the seller’s info or screen shots.",
      "Compare vehicle details: Match the serial numbers of the engine and chassis with the physical car and original documents.",
      "Confirm ownership: Check the seller’s identity and ownership as reported in the official records.",
      "Inspect the vehicle: Schedule a physical inspection and if required a mechanic’s assessment before payment.",
      "Verify the transfer: Complete out the transfer of ownership through the authorized Excise process and keep the payment and application receipts.",
    ],
    faqTitle: "Frequently Asked Questions About Punjab Vehicle Verification",
    faqs: [
      {
        question: "How can I check vehicle registration online in Punjab?",
        answer: "Mtmis.excise.punjab.gov.pk. Go to the vehicle registration number field and fill in any other required info, solve the captcha and then submit the form to see the available registration details.",
      },
      {
        question: "What is MTMIS Punjab?",
        answer: "MTMIS is the term used for Motor Transport Management Information System which is used by Punjab’s Excise, Taxation and Narcotics Control Department for motor vehicle registration records management and also for online vehicle verification.",
      },
      {
        question: "Can I verify a car or motorcycle online in Punjab?",
        answer: "Yes. MTMIS Punjab is a resource which is used to check in on cars and motorcycles registered in that area. What is put forward is the info from the official record.",
      },
      {
        question: "Is Punjab MTMIS vehicle verification free?",
        answer: "An online public vehicle verification facility is available at the Punjab Excise portal. Go to the government site directly and do not use third party sites which ask for extra payment or personal info.",
      },
      {
        question: "What information can I find through Punjab vehicle verification?",
        answer: "MTMIS may present the vehicle’s registration number, make, model, colour, engine and chassis details, registration date, ownership info and tax status.",
      },
    ],
    seoTitle: "Punjab Vehicle Verification Online – MTMIS Excise Punjab Check",
    seoDescription: "Check out the online vehicle verification for Punjab through MTMIS Excise Punjab. See how to verify your cars and bikes, check registration info and track applications.",
    lastVerifiedAt: "2026-11-22",
    pageCopy: {
      expandOverview: true,
      regionTitle: "Explore Vehicle Verification by Region",
      actionsTitle: "Official Punjab Vehicle Verification Actions",
      actionsDescription: "These links will take you to the Punjab government services. Vehicle checks and application tracking are done through official portals.",
      stepsTitle: "How Punjab Vehicle Verification Works",
      stepsDescription: "Follow these steps to do your vehicle verification online in Punjab:",
      recordsIntro: "The MTMIS Punjab vehicle verification may display:",
      recordsNote: "The information provided is from the government record and what is available through the portal. Also that an online success is a surety for a vehicle free from legal, financial or ownership issues is not the case.",
      officialOnly: "Official portal only",
      officialOnlyNote: "Enter your vehicle info into the Punjab Excise MTMIS. Sello does not ask for or save your registration details.",
      tipsTitle: "Before You Buy or Sell a Vehicle",
      tipsNote: "These are for when you are buying a car or motorcycle. Also they may help sellers out in preparing their documents before they put a vehicle up for sale.",
      relatedTitle: "Vehicle Verification Guides for Other Regions",
      relatedDescription: "To check a vehicle registered outside Punjab open the appropriate Sello guide and go to the government portal.",
      related: {
        "islamabad": { description: "Find out from Islamabad’s official sources which you should present for vehicle registration and ownership info.", label: "Explore" },
        "sindh": { description: "Check out your vehicle registration with Sindh Excise and Taxation.", label: "Explore" },
        "kpk": { description: "Access KPK’s vehicle verification and official registration record services.", label: "Explore" },
        "balochistan": { description: "Find out about Balochistan vehicle registration and Excise verification.", label: "Explore" },
        "gilgit-baltistan": {
          description: "Explore the registration of vehicles in Gilgit-Baltistan.",
          label: "Visit the relevant official regional authority.",
          opensAuthority: true,
        },
        "azad-kashmir": {
          description: "Find out vehicle verification info for Azad Kashmir.",
          label: "Visit the relevant official regional authority.",
          opensAuthority: true,
        },
      },
      disclaimer: "Sello. PK is an independent information platform and does not associate with the Punjab Excise, Taxation and Narcotics Control Department. We provide general advice only. Vehicle verification, registration records, ownership transfers and tax payments are handled by the relevant government authorities.\n\nGovernment procedures and portal requirements are subject to change. Check the latest info at the official Punjab Excise website before you purchase a vehicle or submit an application. Also to check online records against original documents and the physical vehicle.",
      moreTitle: "Explore more on Sello",
    },
  }),
  buildGuide({
    slug: "islamabad",
    name: "Islamabad",
    heroTitle: "Islamabad Vehicle Verification Online – Check Vehicle Registration Through the Official Excise Portal",
    heroDescription: "Looking for online Islamabad vehicle verification? At SELLO we have put together a guide for you to see how to check vehicle registration on the official Islamabad Excise  Taxation Department website. We cover the check for cars, motorbikes and any other registered vehicle. When you are looking for that service which is relevant to your vehicle go to the government service we have listed and look at the info which is made available.\n\nUse the official government site for your vehicle verification Islamabad online. SELLO provides guidance only and does not access, collect or store your CNIC or vehicle registration number through this page.",
    heroImage: islamabadHeroImg,
    overviewTitle: "How to Check Vehicle Ownership Before Buying a Used Car in Islamabad",
    overviewContent: "Before you buy a used car or motorcycle check the available registration info through the Islamabad Excise department. Also an online car verification is a great tool to use in which you can compare the vehicle’s recorded info with what the seller is providing.\n\nIf you are looking for a car owner check Islamabad service, use the official vehicle info service and go over the ownership info which is put out by the government. Also do not think that an online report is a substitute for identity checks, original documents or a proper inspection.\n\nCompare the issue number, make, model, engine number and chassis number where this info is available. Request that the seller produce the original registration book or smart card and that the info which is provided matches the car.\n\nOnline records are a good start but due to that a car may not be verified free of theft reports, outstanding claims, financing issues or any other legal problems. Get the right checks in place before you pay.",
    overviewImage: howToCheckIslamabadImg,
    shortDescription: "Verify Islamabad vehicle ownership records",
    authorityName: "Islamabad Excise & Taxation",
    officialPortalUrl: "https://www.islamabadexcise.gov.pk/",
    actionNotes: {
      verify: "Visit the official Excise site and go to the Online Services section. Look for the Vehicle Services Portal and the available vehicle detail service.",
      portal: "Access to official vehicle registration services, tax info, smart card guidance and other Excise related services.",
    },
    introduction: "The Excise and Taxation Department in Islamabad is the body which handles vehicle registration and related services in the Islamabad Capital Territory (ICT). Also via its website which goes online you may access vehicle details and other registration related services.",
    howToVerify: [
      "Visit out official link which takes you to the Islamabad Excise  Taxation Department website.",
      "In the Online Services section choose the Vehicle Services Portal or the appropriate vehicle detail option.",
      "If the portal requires a Google account sign in, follow the instructions. Go to the vehicle detail service and enter the registration information as requested by the government form.",
      "Check out the details as they appear in the official system. Go over the info which is present in the vehicle’s original registration documents and physical identification numbers.",
      "If the info is incorrect do not go ahead with the payment until the issue is clarified with the seller and the relevant Excise department.",
    ],
    whatYouCanCheck: [
      "Vehicle registration number and registration details",
      "Vehicle make, model and type",
      "Engine and chassis information, where available",
      "Registration date and other vehicle details.",
      "Registered ownership information, where displayed",
      "Token and payment info where available.",
      "Smart card information from the proper service.",
    ],
    tips: [
      "For Islamabad car number verification go to the official Excise website instead of using random third party forms or unverified apps.",
      "Compare the information of the engine and chassis numbers in the records to that which is physically on the car.",
      "Request the original registration book or smart card from the seller. Also check the seller’s identity documents against the ownership information.",
      "If at the time of registration the details do not match, that is to pause the transaction and get in touch with the proper Excise office for clarification.",
    ],
    faqTitle: "Frequently Asked Questions About Islamabad Vehicle Verification",
    faqs: [
      {
        question: "How can I check Islamabad vehicle registration online?",
        answer: "Visit the official Islamabad Excise site, go to Online Services and access the Vehicle Services Portal. Choose the vehicle information service you need and follow the instructions. The portal may ask for your Google account info.",
      },
      {
        question: "Can I check car and motorcycle registration online in Islamabad?",
        answer: "You can use Islamabad Excise Department services to check out info on registered vehicles which are in ICT. Go to the relevant vehicle service and follow the which are put forth on the government portal.",
      },
      {
        question: "Is Islamabad vehicle verification the same as MTMIS?",
        answer: "No. MTMIS is a feature of Punjab’s vehicle verification system. In Islamabad we have our own Excise  Taxation Department site and official vehicle services. Should you go to search for MTMIS related to Islamabad vehicle verification use the government ICT service instead of a Punjab based portal.",
      },
      {
        question: "Can I check a vehicle owner's name online in Islamabad?",
        answer: "The official system reports ownership info as part of the vehicle record. But it is not a full CNIC based people search. Use what is put out by the official government portal and verify ownership documents before purchase.",
      },
      {
        question: "Does Islamabad vehicle verification confirm whether a car is stolen?",
        answer: "An everyday registration check is not the same as proof that a car is not stolen or free from legal issues. If in doubt contact the appropriate law enforcement body and check the car’s papers and identification before you buy.",
      },
    ],
    seoTitle: "Islamabad Vehicle Verification Online – Check Car & Bike Registration",
    seoDescription: "Check out Islamabad’s vehicle records online at the official Excise portal. Also see how to research car and motorcycle registration info before you buy.",
    lastVerifiedAt: "2026-11-22",
    pageCopy: {
      expandOverview: true,
      portalOverview: {
        title: "Islamabad Excise & Taxation – Official Vehicle Verification",
        content: "The Excise and Taxation Department in Islamabad is the body which handles vehicle registration and related services in the Islamabad Capital Territory (ICT). Also via its website which goes online you may access vehicle details and other registration related services.\n\nfor online vehicle verification Islamabad go to the department’s website and to the Online Services. At times you may have to sign in with a Google account to access the services on Vehicle Services Portal. Follow the instructions which are put forth live on the government portal.\n\nThe department reports that PAK APP is an official channel for services which include viewing vehicle registration info and checking smart card status. We ask that you access the application via the official department website to stay away from the unofficial apps and misleading services.",
        image: islamabadHeroImg,
      },
      heroPortalLabel: "Verify on Official Portal",
      heroActionsLabel: "Official Actions",
      trustLabels: ["Secure Guidance", "Official Government Sources", "No CNIC Collected by SELLO"],
      regionTitle: "Vehicle Verification Guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These links will take you away from SELLO out to Islamabad government services. For vehicle check you must go to the official government website or its recognized app.",
      actionLabels: { verify: "Verify Vehicle Online", portal: "Visit Islamabad Excise" },
      actionSubtitles: { verify: "Islamabad Excise – Online Vehicle Services", portal: "Excise & Taxation Department, Islamabad" },
      processLinkLabel: "View Step-by-Step Process",
      stepsTitle: "How Islamabad Vehicle Verification Works",
      stepsDescription: "Follow these steps to check out the registration info through the official Islamabad Excise services.",
      stepTitles: [
        "Visit the Official Islamabad Excise Website.",
        "Online Open Services.",
        "Sign in and choose your vehicle detail check.",
        "Check out the Vehicle Report.",
        "Verify the Details Before Buying.",
      ],
      recordsTitle: "Information You May Be Able to Verify",
      recordsIntro: "The information available varies by government service, the vehicle record and what the department puts out at present. As to which portal or application you use, you may see:",
      officialOnly: "Official Sources Only",
      officialOnlyNote: "Enter your vehicle info only on the official Islamabad Excise website or through the department’s application. SELLO does not have a separate government vehicle database nor do we collect your registration details.",
      tipsTitle: "Before You Buy or Sell a Vehicle in Islamabad",
      tipTitles: ["Use the Official Government Service", "Identify the VINs.", "Review Original Registration Papers.", "Check for any discrepancies first."],
      relatedTitle: "Other Regions",
      relatedDescription: "Need to check a vehicle registered out of Islamabad? Go to the related SELLO guide which has information on that region's formal vehicle check system.",
      related: {
        "punjab": { description: "Learn how to access Punjab vehicle registration records in the MTMIS system." },
        "sindh": { description: "Find out how to check Sindh vehicle registration online." },
        "kpk": { description: "Check out the official verification process for KPK registered vehicles." },
        "balochistan": { description: "Find out the locations of Balochistan vehicle registration and Excise services." },
        "gilgit-baltistan": { description: "Look into the vehicle registration in Gilgit-Baltistan." },
        "azad-kashmir": { description: "In Azad Kashmir find out how to access vehicle verification services." },
      },
      disclaimer: "SELLO. PK provides information only and is not associated with the Islamabad Excise  Taxation Department. Vehicle verification, registration records and government services are handled by separate authorities. For all transactions use the official government website or its recognized application and verify the info against original documents and the physical vehicle before you buy or sell.",
      sourceLabel: "Official Source",
      moreTitle: "Explore More on SELLO",
      allGuidesLabel: "All Vehicle Verification Guides",
    },
  }),
  buildGuide({
    slug: "sindh",
    name: "Sindh",
    heroTitle: "Sindh Vehicle Verification Online – Check Vehicle Registration Through the Official Excise Portal",
    heroDescription: "Looking to check out vehicle registration in Sindh, Pakistan? SELLO has put together resources to help you through the Sindh vehicle verification process and to access the official Sindh Excise portal. Whether you are looking to check a car, motorcycle or any other registered vehicle you can choose the vehicle category and put in the registration number on the government website which will in turn display the info you require.\n\nYou also have access to the separate official CNIC based vehicle verification service which is for vehicles registered against a CNIC. Go through the steps below to see both options and which government service is right for you.\n\nSELLO does not request your CNIC or vehicle registration number at this stage. All verification checks to be done through the official Sindh Excise website.",
    heroImage: sindhHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car in Sindh",
    overviewContent: "Before you buy a used car or motorcycle in Sindh check out its past registration and ownership records at the official Excise department. A Karachi registration check or a vehicle search in any other Sindh city’s records will help you to see that the government information matches up with what the seller is telling you.\n\nVisit the Sindh Excise vehicle verification site, choose the right vehicle category and put in the registration number which is as it appears on the number plate. Go over the info which is put forth and check it with what is in the original registration book or smart card.\n\nFor car registration check Sindh note down the registration number, make, model, engine number and chassis number if they are shown. If you are registering a motorcycle go to the Two Wheelers option before putting in its registration number.\n\nOnline verification is a start but it does not do away with the need for a physical inspection, document checks or separate theft and legal status checks. Confirm everything before making payment.",
    overviewImage: howToCheckSindhImg,
    shortDescription: "Verify Sindh vehicle registration records",
    authorityName: "Sindh Excise, Taxation & Narcotics Control",
    officialPortalUrl: "https://excise.gos.pk/online-services/vehicle-verification",
    cnicPortalUrl: "https://excise.gos.pk/online-services/vehicle-verification-by-cnic",
    portalHomeUrl: "https://excise.gos.pk/",
    actionNotes: {
      verify: "Check out registration info by choosing Four Wheelers or Two Wheelers and input the vehicle registration number which appears on the number plate.",
      cnic: "Use the government database to find out which vehicles are registered to a CNIC. Choose the vehicle type and put in the CNIC on the official government site.",
      portal: "Access to official vehicle verification, tax payment, number plate tracking and other departmental services.",
    },
    introduction: "The Government of Sindh’s Excise, Taxation  Narcotics Control Department which is also in charge of vehicle registration and related services in the province. Also they run a website which puts out online services like that of checking vehicle records, finding which vehicles are registered to a CNIC, tracking number plates and tax related services.",
    howToVerify: [
      "Open the Vehicle Verification by CNIC page.",
      "Select Four Wheelers or Two Wheelers.",
      "Enter your 13 digit CNIC number as requested by the form.",
      "Submit the search and go over the results of the vehicle records.",
    ],
    whatYouCanCheck: [
      "Vehicle registration number",
      "Vehicle category, including four-wheelers and two-wheelers",
      "Report of make, model and body type, where published.",
      "Engine and chassis details, where available",
      "Registration date and available ownership information",
      "Tax status of vehicle or token tax which is shown.",
    ],
    tips: [
      "For online vehicle verification in Karachi or any Sindh city use the official Excise portal. Do not go to unverified websites which claim to have government records.",
      "Compare the information of the engine and chassis numbers in the records to that which is physically stamped on the vehicle.",
      "Request the original registration book or smart card from the seller. Also check the seller’s identity documents against the ownership information before you pay.",
      "If the vehicle information does not match the official records or original documents stop the transaction and report to the appropriate Sindh Excise office for clarification.",
      "A successful Excise registration search is not proof that a vehicle is stolen or part of a legal dispute. Do check with the proper authorities before you buy.",
    ],
    faqTitle: "Frequently Asked Questions About Sindh Vehicle Verification",
    faqs: [
      {
        question: "How can I check vehicle registration online in Sindh?",
        answer: "Visit the official Sindh Excise site and go to Online Vehicle Verification. Choose between Four Wheelers or Two Wheelers, enter the registration number as it appears on the number plate, pass any security check if present and submit the request.",
      },
      {
        question: "Can I check car and motorcycle registration online in Sindh?",
        answer: "Visit the official Sindh Excise site and go to Online Vehicle Verification. Choose between Four Wheelers or Two Wheelers, enter the registration number as it appears on the number plate, pass any security check if present and submit the request.",
      },
      {
        question: "Can I check vehicles registered against my CNIC in Sindh?",
        answer: "Yes. Sindh Excise also has a separate Vehicle Verification by CNIC service. Choose your vehicle type and put in your 13 digit CNIC on the government’s official page. Do not post your CNIC on any unofficial site.",
      },
      {
        question: "Is Sindh online vehicle verification free?",
        answer: "The official website has an online vehicle search feature. Go to the live government portal for service terms or charges before you proceed. Do not use third party websites that ask for payment or personal info without first confirmation.",
      },
      {
        question: "What should I do if a vehicle's details do not match the official record?",
        answer: "Do not finalize the purchase until the issue is resolved. Compare the registration number, engine and chassis numbers with the original documents and physical vehicle. Contact the related Sindh Excise office for clarification and arrange for any additional checks which may be required.",
      },
    ],
    seoTitle: "Sindh Vehicle Verification Online – Check Car & Bike Registration",
    seoDescription: "Check out the online vehicle verification for Sindh through the official Excise portal. Also you can verify car and bike registration info by number plate or do CNIC verification.",
    lastVerifiedAt: "2026-12-01",
    pageCopy: {
      expandOverview: true,
      portalOverview: {
        title: "Sindh Excise, Taxation & Narcotics Control",
        content: "The Government of Sindh’s Excise, Taxation  Narcotics Control Department which is also in charge of vehicle registration and related services in the province. Also they run a website which puts out online services like that of checking vehicle records, finding which vehicles are registered to a CNIC, tracking number plates and tax related services.\n\nFor online vehicle verification Sindh, what we have is a choice of Four Wheelers and Two Wheelers which users may select from before putting in the vehicle’s number plate. The site then presents you with the available info.\n\nIf you wish to check vehicles registered to your own CNIC, go for the separate CNIC based verification service. These services are distinct so pick the one which best fits what you wish to check.",
        image: sindhHeroImg,
      },
      heroPortalLabel: "Verify on Official Portal",
      heroActionsLabel: "Official Actions",
      trustLabels: ["Secure Guidance", "Official Government Sources", "No CNIC Collected by SELLO"],
      regionTitle: "Vehicle Verification Guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These buttons take you to Sindh government services. Only vehicle checks on the official portals.",
      actionSubtitles: { verify: "Official Sindh Excise Online Vehicle Search", cnic: "Official Sindh Excise CNIC-Based Vehicle Search", portal: "Excise, Taxation & Narcotics Control Department, Government of Sindh" },
      stepsTitle: "How to Check Vehicles Registered Against a CNIC in Sindh",
      stepsIntro: "The Sindh Excise Department also has a separate Vehicle Verification by CNIC service. We have put in a system which allows users to check out vehicle records related to their CNIC.",
      stepsDescription: "Follow these steps:",
      stepsNote: "Only fill in your CNIC on the official Sindh Excise website. At no time does SELLO ask for, collect or store your CNIC for this service.",
      recordsIntro: "In the Sindh Excise system what you see may vary per vehicle record and service type. We also see which details are put out.",
      officialOnly: "Official Only",
      officialOnlyNote: "Enter your vehicle registration details or CNIC info only in the official Sindh Excise forms. Stay away from unofficial sites which request that info.",
      tipsTitle: "Before You Buy or Sell a Vehicle in Sindh",
      tipTitles: ["Use the Official Vehicle Search", "Identify the VINs.", "Review Original Registration Papers.", "Fix Any Difference.", "Full Separate Safety Assessments."],
      relatedTitle: "Other Regions",
      relatedDescription: "Need to check out a vehicle registered in a different province or territory? Go to the appropriate SELLO guide which will walk you through access to their official government vehicle verification service.",
      related: {
        "punjab": { description: "Learn how to access Punjab vehicle registration records in the MTMIS system." },
        "islamabad": { description: "Find out about Islamabad vehicle registration and ownership records." },
        "kpk": { description: "Access info for KPK vehicle registration." },
        "balochistan": { description: "Learn to access Balochistan’s vehicle registration and Excise services." },
        "gilgit-baltistan": { description: "Find out about checking Gilgit-Baltistan vehicle registration." },
        "azad-kashmir": { description: "Examine vehicle verification in Azad Kashmir." },
      },
      disclaimer: "SELLO. PK issues out information related materials only and is not related to the Excise, Taxation  Narcotics Control Department of the Government of Sindh. Vehicle registration and verification is done by the respective government bodies. For all transactions use official government portals, compare online results with the original documents and inspect the vehicle before you buy or sell.",
      moreTitle: "Explore More on SELLO",
      allGuidesLabel: "All Vehicle Verification Guides",
    },
  }),
  buildGuide({
    slug: "kpk",
    name: "Khyber Pakhtunkhwa",
    heroTitle: "KPK Vehicle Verification Online – Check Vehicle Registration Through the Official Excise Portal",
    heroDescription: "Looking to check out vehicle registration info in Khyber Pakhtunkhwa, Pakistan? SELLO has put together a guide to help you through the KPK vehicle verification process and access the official KP Excise  Taxation Department website. Whether you are looking at a car, motorcycle or any other registered vehicle you can use the government’s online vehicle info service to view available registration records.\n\nLearn how to check out vehicle history, look at ownership info and review tax records before you buy a used car. Go through the steps below to access the official government site.\n\nSELLO we only provide you guidance and do not collect your CNIC or vehicle registration number on this page.",
    heroImage: kpkHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car in Khyber Pakhtunkhwa",
    overviewContent: "Before you buy a used car or motorcycle in KPK check out its registration and ownership info through the official Excise system. Also an online KPK vehicle ownership check is a good idea to go over the government records against what the seller is telling you.\n\nOpen up the official KP Excise vehicle info page and fill out the form as instructed. The registration book info service has you choose the appropriate options and put in the vehicle registration number.\n\nFor a KPK car registration check pay close attention to the registration number, make, model, engine number and chassis number where that info is provided. If you are checking a motorcycle go ahead and do the same process with its correct registration details.\n\nOnline verification is a must do first step but we must also do a physical inspection and independent legal checks. From the seller, get the original documents and check that the vehicle’s identification numbers match before you pay.",
    overviewImage: howToCheckKpkImg,
    shortDescription: "Access KPK vehicle verification services",
    authorityName: "KP Excise & Taxation",
    officialPortalUrl: "https://www.kpexcise.gov.pk/mvregbooks/",
    portalHomeUrl: "https://www.kpexcise.gov.pk/",
    actionNotes: {
      verify: "Access the official vehicle info service to check out what registration details you can use which the government form requests.",
      portal: "Visit the official department site for vehicle verification, registration book info, motor vehicle taxes and also other e-services.",
    },
    introduction: "The Excise, Taxation and Narcotics Control Department in Khyber Pakhtunkhwa issues vehicle registration and related motor vehicle tax services.",
    howToVerify: [
      "Visit the Khyber Pakhtunkhwa Excise  Taxation Department’s website which is provided at the top.",
      "In the department’s e-Services section choose the Vehicle Verification or related Motor Vehicle Records service.",
      "Follow the given instructions on the live form. For some services you may have to choose from the options which include registration district and also to put in the vehicle registration number.",
      "Submit the form and see what the official system reports. If the old MV records link is broken or doesn’t work, go to the department site and find the present Vehicle Verification or Registration Book Information service.",
      "Compare the original registration book or smart card with the present record, engine number and chassis number which are also physically marked on the vehicle.",
    ],
    whatYouCanCheck: [
      "Vehicle registration number and registration details",
      "Registration district or city, where published",
      "Vehicle make, model and body type",
      "Engine and chassis details, where available",
      "Registration date and available ownership information",
      "Token fees or tax info where available in the service.",
    ],
    tips: [
      "For in Peshawar and other KPK districts the issue of your vehicle’s verification go to the official KP Excise website which we recommend over the unofficial forms and third party websites.",
      "Check the engine and chassis numbers in the records against what is physically stamped on the vehicle.",
      "Request the original registration document or smart card. Before paying out, compare the ownership info with the seller’s identity documents.",
      "Check out the available tax info at the official site. Go to the Excise Department for any past due payments.",
      "If the info on registration, ownership or identification numbers is not a match, stop the transaction and report to the appropriate Excise office for more info.",
    ],
    faqTitle: "Frequently Asked Questions About KPK Vehicle Verification",
    faqs: [
      {
        question: "How can I check vehicle registration online in KPK?",
        answer: "Visit the KP Excise and Taxation Department’s website and go to the Vehicle Verification or Motor Vehicle Records service. Fill out the forms as instructed, put in the required registration info and go over the info of the vehicle which is put forth.",
      },
      {
        question: "Can I check a car or motorcycle registration online in Khyber Pakhtunkhwa?",
        answer: "Yes. You can access the official KP Excise vehicle info service to check out which vehicle records we have for registered cars. Follow the portal’s instructions and input the right registration info.",
      },
      {
        question: "How can I check a car owner's name by number in KPK?",
        answer: "Use the official vehicle verification service to check the information which is put out by the government record. The info may be limited. Do not go to unofficial sites which claim to provide private owner details.",
      },
      {
        question: "How can I check a car's token tax status in KPK?",
        answer: "Visit the official KP Excise site and use its vehicle info or motor vehicle tax services. Go over the info which is available and see any outstanding dues through the department before you pay.",
      },
      {
        question: "Can I verify a vehicle registered in another province using MTMIS KPK?",
        answer: "No. Vehicle registration records are kept by the proper provincial authorities. The KP Excise portal is for KPK vehicle records. For a vehicle registered in Punjab, Sindh, Islamabad or a different area use the appropriate official verification service.",
      },
    ],
    seoTitle: "KPK Vehicle Verification Online – Check Car & Bike Registration",
    seoDescription: "Check out KPK vehicle verification online at the official Excise portal. See how to verify car and bike registration, ownership details and token tax info.",
    lastVerifiedAt: "2026-12-01",
    pageCopy: {
      expandOverview: true,
      portalOverview: {
        title: "Khyber Pakhtunkhwa Excise & Taxation – Vehicle Verification",
        content: "The Excise, Taxation and Narcotics Control Department in Khyber Pakhtunkhwa issues vehicle registration and related motor vehicle tax services.\n\nIts official site has online vehicle info and registration book services. These include government records for vehicles registered in KPK which owners and buyers may access.\n\nIf you are looking for MTMIS KPK or MTMIS Peshawar online verification use the official KP Excise vehicle info service. The department’s portal is the right place to check KPK registered vehicle records.\n\nThe information available may differ based on the vehicle record and service used. We recommend that you compare online results with the original registration documents and the physical vehicle.",
        image: kpkHeroImg,
      },
      heroPortalLabel: "Verify on Official Portal",
      heroActionsLabel: "Official Actions",
      trustLabels: ["Secure Guidance", "Official Government Sources", "No CNIC Collected by SELLO"],
      regionTitle: "Vehicle Verification Guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These buttons take you to Khyber Pakhtunkhwa government services. For vehicle checks go only to official government portals.",
      actionSubtitles: { verify: "KP Excise – Motor Vehicle Records", portal: "Khyber Pakhtunkhwa Excise & Taxation Department" },
      stepsTitle: "How Khyber Pakhtunkhwa Vehicle Verification Works",
      stepsDescription: "Follow these steps to check out vehicle registration info at the KP Excise website.",
      stepTitles: [
        "Visit the Official KP Excise Website.",
        "Open Vehicle File or MV Records.",
        "Enter your Registration Information.",
        "Check out the Available Information.",
        "Match up the Info to the Vehicle.",
      ],
      recordsTitle: "Information You May Be Able to Verify",
      recordsIntro: "The information that is put forward is based on the official service and what is available in the vehicle’s record. This may include:",
      officialOnly: "Official Only",
      officialOnlyNote: "Enter your vehicle details only at the official KP Excise website. SELLO does not run a government vehicle database or collect private registration info.",
      registrationServices: {
        title: "KPK Vehicle Token Tax and Registration Services",
        paragraphs: [
          "The Khyber Pakhtunkhwa Excise and Tax Department also issues out info on motor vehicle taxes and registration fees.",
          "If you wish to check KPK vehicle tax information online go to the official department’s tax and vehicle services. While the info may be present in your vehicle’s record which may include tax details, go to the official site to check out any outstanding dues and payment status.",
          "The department also reports on registration fees and number plate charges. These costs which may vary by vehicle type, engine size, vehicle value and which also fall under certain government regulations.",
          "For the latest on KPK vehicle registration fee, KPK number plate fee, token tax and other motor vehicle charges go to:",
        ],
        links: [
          { label: "KP Excise Motor Vehicle Tax", url: "https://kpexcise.gov.pk/new/mvtax/" },
        ],
        closingNote: "For a KPK vehicle transfer of ownership contact the appropriate Excise office or check out the present official transfer process and fee requirements before you apply.",
      },
      tipsTitle: "Before You Buy or Sell a Vehicle in KPK",
      tipTitles: ["Use the Government Website.", "Compare VIN numbers.", "Request for Original Registration Documents.", "Confirm Tax Token and Other Fees.", "Settle Issues First Before Payment."],
      relatedTitle: "Other Regions",
      relatedDescription: "Need to check a vehicle registered out of Khyber Pakhtunkhwa? Go to the other SELLO guide which has the info for that region’s government portal.",
      related: {
        "punjab": { description: "Check Punjab vehicle registration in the MTMIS system." },
        "islamabad": { description: "Check out Islamabad vehicle registration and info." },
        "sindh": { description: "Check out how to get that Sindh vehicle registration info online." },
        "balochistan": { description: "Access to Balochistan vehicle registration and Excise records." },
        "gilgit-baltistan": { description: "Find out about checking Gilgit-Baltistan vehicle registration." },
        "azad-kashmir": { description: "Examine vehicle verification in Azad Kashmir." },
      },
      disclaimer: "SELLO. PK issues information which is not related to the Khyber Pakhtunkhwa Excise, Taxation  Narcotics Control Department. Vehicle verification, registration records and tax services are run by the relevant government authorities. Use only official government portals for these services and verify online results against the vehicle and original documents before you buy or sell.",
      moreTitle: "Explore More on SELLO",
      allGuidesLabel: "All Vehicle Verification Guides",
    },
  }),
  buildGuide({
    slug: "balochistan",
    name: "Balochistan",
    heroTitle: "Balochistan Vehicle Verification Online – Check Vehicle Registration Through the Official Excise Portal",
    heroDescription: "Looking to check out vehicle registration in Balochistan, Pakistan? SELLO has put together a guide to help you through the Balochistan vehicle verification process and to the official Excise, Taxation  Anti-Narcotics Department website. Whether you are looking up info on a car, a motor cycle or any other registered vehicle you can use the government’s online vehicle verification service which has all the info you require.\n\nLearn to research vehicle history, go over past ownership records and look into vehicle tax info before you buy a used car. Go to the steps below to access the official government site.\n\nSELLO we only provide you guidance and do not collect your CNIC or vehicle registration number on this page.",
    heroImage: balochistanHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car in Balochistan",
    overviewContent: "Before you buy a used car or motorcycle in Balochistan do a check of its present registration and ownership info at the official Excise department. A Balochistan vehicle registration check also helps you to see that the government records match up with what the seller is telling you.\n\nOpen the official Balochistan Excise website and go to Online Vehicle Verification. Follow the instructions which are given on the verification form, put in the registration number as it appears on the number plate and choose the relevant district if that is what is asked for.\n\nReview the provided info and compare it to the original registration book or certificate. Go to the physical vehicle where you can and check the engine and chassis numbers.\n\nWhether you are a buyer of used cars in Balochistan or a customer looking for a vehicle in Quetta, note that online verification is but a step in the purchase process. Do a thorough physical inspection, check original documents and settle any issues before you pay.",
    overviewImage: howToCheckBalochistanImg,
    shortDescription: "Open Balochistan Excise vehicle records",
    authorityName: "Balochistan Excise & Taxation",
    officialPortalUrl: "https://etanb.com/vehicle-verification/",
    portalHomeUrl: "https://excise.balochistan.gov.pk/",
    actionNotes: {
      verify: "Access the online vehicle verification tool to check out available registration info. Follow the forms’ instructions and input the required vehicle details.",
      portal: "Visit the official department site to access online vehicle verification, tax payment, number plate status checks, motor vehicle tax rates and other services.",
    },
    introduction: "The Excise, Taxation and Anti-Narcotics Department of Government of Balochistan is in charge of vehicle registration and motor vehicle taxation in the province. Also, the Department’s website is a resource for online services which include vehicle verification, online tax payment and number plate status check.",
    howToVerify: [
      "Visit our official Excise, Taxation  Anti-Narcotics Department website which you can access from the link above.",
      "Find the Online Vehicle Verification service which is located in the Services section. The department’s website also brings to you the government associated ETANB verification form.",
      "Fill out the verification form. Enter the registration number as it appears on the vehicle’s plate and choose the district or other requested info if it applies.",
      "Submit your search and go over the registration info provided by the service. What is available may depend on the vehicle’s record and the portal.",
      "Match up the online information with the original registration documents, also check the engine number and chassis number of the vehicle. Should you find anything that does not match, report to the appropriate Excise office before you finalize the purchase.",
    ],
    whatYouCanCheck: [
      "Vehicle registration number and registration details",
      "Registration district or city, where available",
      "Vehicle make, model and body type",
      "Engine and chassis details, where published",
      "Registration date and available ownership information",
      "Token fees or tax info where available.",
    ],
    tips: [
      "For vehicle verification Quetta Balochistan or any other district you may access the verification service through the official Excise website. Do not use unofficial forms which ask for your personal or vehicle info.",
      "Check the engine and chassis numbers in the records against what is present on the vehicle.",
      "Request the primary registration document or book. Go over the ownership details in comparison to the seller’s identity documents before paying.",
      "Vehicle check and transfer of ownership are separate things. If you buy a vehicle go to the appropriate Excise office to do the transfer and get new registration documents.",
    ],
    faqTitle: "Frequently Asked Questions About Balochistan Vehicle Verification",
    faqs: [
      {
        question: "How can I do vehicle verification in Balochistan?",
        answer: "Visit the official Balochistan Excise website and go to Online Vehicle Verification. The department will direct you to their vehicle verification service. Fill in the registration details as requested by the form and go over the info.",
      },
      {
        question: "Is online vehicle verification available in Balochistan?",
        answer: "Yes. The Balochistan Excise, Taxation and Anti-Narcotics Department reports that it is providing Online Vehicle Verification as one of its services. You may access this service via the department website which will provide you with info on available vehicle registration.",
      },
      {
        question: "How do I verify a vehicle in Quetta?",
        answer: "Open up the official Balochistan Excise website, go to Online Vehicle Verification and follow the instructions. Put in the vehicle registration number and if the form asks which district Quetta is the one to choose. Also check the results against the original vehicle documents.",
      },
      {
        question: "Can I verify a Balochistan vehicle through NADRA's Pak ID app?",
        answer: "Do not assume the NADRA Pak ID app has a vehicle registration feature. For Balochistan vehicle info use the official Excise Department website and its related verification service. Use the Pak ID app only for services which are put forth by NADRA.",
      },
      {
        question: "Is vehicle verification the same as ownership transfer?",
        answer: "No. Vehicle check up allows you to go over available registration info, in the meantime ownership transfer is a distinct legal process. At the time of the transfer the buyer and seller must fill out the required forms, pass on documents and pay at the appropriate Excise office.",
      },
    ],
    seoTitle: "Balochistan Vehicle Verification Online – Check Car & Bike Records",
    seoDescription: "Check out Balochistan vehicle verification online at the official Excise portal. See how to verify car and bike registration, ownership details and token tax.",
    pageCopy: {
      expandOverview: true,
      portalOverview: {
        title: "Balochistan Excise & Taxation – Official Vehicle Verification",
        content: "The Excise, Taxation and Anti-Narcotics Department of Government of Balochistan is in charge of vehicle registration and motor vehicle taxation in the province. Also, the Department’s website is a resource for online services which include vehicle verification, online tax payment and number plate status check.\n\nFor Balochistan Excise vehicle verification,  the department’s website puts out the online vehicle verification service. This service which in turn gives vehicle owners and buyers access to info on registered vehicles in Balochistan.\n\nIf you are in search of online vehicle verification in Balochistan start with the official department website and use its vehicle verification feature. Also you can use the department’s number plate status service to see the progress of a number plate.",
        image: balochistanHeroImg,
      },
      openPortalOverview: true,
      heroPortalLabel: "Verify on Official Portal",
      heroActionsLabel: "Official Actions",
      trustLabels: ["Secure Guidance", "Official Government Sources", "No CNIC Collected by SELLO"],
      regionTitle: "Vehicle Verification Guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These buttons take you to SELLO and also the Balochistan government services. For vehicle check and tax payment you access the official services which are linked to the department.",
      actionSubtitles: { verify: "ETANB – Official Balochistan Vehicle Verification", portal: "Balochistan Excise, Taxation & Anti-Narcotics Department" },
      stepsTitle: "How Balochistan Vehicle Verification Works",
      stepsDescription: "Follow these steps to check out the available registration info through the official Balochistan vehicle verification service.",
      stepTitles: ["Open the Official Balochistan Excise site.", "Choose Online Vehicle Check.", "Enter your vehicle information.", "Check out the Vehicle Report.", "Before you buy out."],
      recordsTitle: "Information You May Be Able to Verify",
      recordsIntro: "The information presented is from the government record and what is available via the verification service. This may include",
      officialOnly: "Official Only",
      officialOnlyNote: "Enter your vehicle details only at the official Balochistan Excise website or through the verification service which is linked from it. At SELLO we do not have a government vehicle database and we do not ask you to submit your CNIC or registration number through this page.",
      registrationServices: {
        title: "Balochistan Vehicle Token Tax and Online Payment",
        paragraphs: [
          "The Balochistan Excise and Tax Department provides online tax payment services and also publishes motor vehicle tax rates for various vehicle types.",
          "If you wish to check Balochistan vehicle token tax online, go to the department’s website and use the Online Tax Payment option. Follow the instructions for payment and confirm the tax amount which applies to your vehicle before you pay.",
          "The department also issues our motor vehicle tax schedules and we have a tax calculator which we put forward to help users determine what the tax will be. Tax amounts may also depend on vehicle type, engine size, registration age and other relevant factors.",
          "For present Balochistan token tax rates and payment info, use these official resources:",
        ],
        links: [
          { label: "Online Tax Payment", url: "https://taxes.excise.gob.pk/" },
          { label: "Motor Vehicle Tax Rates", url: "https://excise.balochistan.gov.pk/wp-content/uploads/2026/01/mvtx.pdf" },
          { label: "Official Department Website", url: "https://excise.balochistan.gov.pk/" },
        ],
        closingNote: "Also you can use the department’s separate number plate status service to see if a plate is still in process or is ready. This is to note that it is a different service from that of vehicle registration details.",
      },
      tipsTitle: "Before You Buy or Sell a Vehicle in Balochistan",
      tipTitles: ["Use the Official Verification Portal", "Compare VIN numbers.", "Request for Original Registration Documents.", "Full Ownership Transfer Properly."],
      relatedTitle: "Other Regions",
      relatedDescription: "Need to check out a vehicle from another province or territory? Go to the appropriate SELLO guide which will walk you through access to the government’s verification service.",
      related: {
        "punjab": { description: "Check Punjab vehicle registration in the MTMIS system." },
        "islamabad": { description: "Check out Islamabad vehicle registration and info." },
        "sindh": { description: "Check out how to get that Sindh vehicle registration info online." },
        "kpk": { description: "Access to KPK vehicle verification services." },
        "gilgit-baltistan": { description: "Find out about checking Gilgit-Baltistan vehicle registration." },
        "azad-kashmir": { description: "Examine vehicle verification in Azad Kashmir." },
      },
      disclaimer: "SELLO. PK issues out informational guidelines which also do not put it in the Balochistan Excise, Taxation  Anti-Narcotics Department’s fold. Vehicle registration, tax services and transfer of ownership are the responsibility of the government authorities. For all transactions related to vehicles use government resources and always cross check online results with the original documents and the physical vehicle.",
      moreTitle: "Explore More on SELLO",
      allGuidesLabel: "All Vehicle Verification Guides",
    },
  }),
  buildGuide({
    slug: "gilgit-baltistan",
    name: "Gilgit-Baltistan",
    heroTitle: "Gilgit Baltistan Vehicle Verification Online",
    heroDescription: "Looking to get information on vehicle registration in Gilgit-Baltistan, Pakistan? SELLO has put together a guide to help you through the Gilgit Baltistan vehicle verification process and access the official Excise and Taxation Department site.\n\nThe portal may show registration details, engine and chassis info, and tax validity as per what is available in the record.\n\nFollow the steps below to access the government verification service. At no point will SELLO collect your CNIC or vehicle registration number from you at this page. Vehicle checks are performed on the official government portal.",
    heroImage: gbHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car in Gilgit-Baltistan",
    overviewContent: "Before you buy a used car or motorcycle do check out its registration record at the official Gilgit Baltistan Excise vehicle verification portal. This is a very important step when it comes to the purchase of used cars in Gilgit, Skardu or the rest of the region.\n\nOpen up the official GB Excise website, go to the vehicle’s registration district, and input the registration number and original registration date as you see in the request. Go over the record which shows up and check that the details match what is in the vehicle’s original registration documents.\n\nPay great attention to the engine and chassis numbers. What is put forth online should match the documents and the car itself. Online check is a good first step but it does not take the place of a physical inspection or confirmation of legal ownership and transfer requirements.",
    overviewImage: howToCheckGbImg,
    shortDescription: "Access Gilgit-Baltistan vehicle verification services",
    authorityName: "Gilgit-Baltistan Excise & Taxation",
    officialPortalUrl: "https://gbexcise.gov.pk/vehsearch/vehicle-search.php",
    portalHomeUrl: "https://gbexcise.gov.pk/",
    actionNotes: {
      verify: "Search out vehicle registration records by the required district, registration number and registration date.",
      portal: "Visit the department’s site for vehicle registration info, online services and also to see the latest from the department.",
    },
    extraActions: [
      {
        key: "permit",
        label: "Route Permit Verification",
        url: "https://gbexcise.gov.pk/vehsearch/route-permit-search.php",
        note: "Check out the available route permits which require you to give the district and vehicle or permit details.",
      },
    ],
    introduction: "Before you buy a used car or motorcycle do check out its registration record at the official Gilgit Baltistan Excise vehicle verification portal. This is a very important step when it comes to the purchase of used cars in Gilgit, Skardu or the rest of the region.",
    howToVerify: [
      "Open the official GB Excise vehicle verification site using the button above.",
      "From the given options select the vehicle’s registration district.",
      "Enter the registration and issue date as they appear in the registration documents.",
      "Submit the search and review the available data. If a record comes up, compare it to the vehicle and original documents before making payment.",
    ],
    whatYouCanCheck: [
      "Vehicle registration details and registration number",
      "Registration district",
      "Engine and chassis information",
      "Token tax validity",
      "Other details of registration in the departmental record.",
    ],
    tips: [
      "Check out your vehicle’s registration record at the official GB Excise site. Don’t put forward your personal or vehicle info to non official websites.",
      "Compare the serial numbers of the engine, chassis and registration of the vehicle with that which is in the records and the original registration documents.",
      "Request the original registration document from the seller as well as any related registration papers. Also verify the seller’s identity and check into the transfer requirements with the relevant Excise office.",
      "Have your vehicle looked at by a professional mechanic. Check for accident damage, signs of tampering and that the vehicle’s in fact what is presented in the documents.",
      "If the record is not present online or the information does not match, get in touch with the appropriate GB Excise office before you proceed with the purchase.",
    ],
    faqTitle: "Frequently Asked Questions About Gilgit-Baltistan Vehicle Verification",
    faqs: [
      {
        question: "Can I check a Gilgit-Baltistan vehicle's registration online?",
        answer: "Yes. You can use the official GB Excise vehicle verification site to look up registration records. For that you will need to provide the vehicle’s registration district, registration number and original registration date.",
      },
      {
        question: "What information is required for GB vehicle verification?",
        answer: "You will have to select the registration district and enter the vehicle registration number and original registration date as the official portal requires. Also see to it that the details match what is on the registration documents.",
      },
      {
        question: "What information can I find through Gilgit-Baltistan vehicle verification?",
        answer: "In our departmental records the portal may display vehicle registration details, engine and chassis info, and tax validity. Also that info may vary by record.",
      },
      {
        question: "Is Gilgit-Baltistan vehicle verification free?",
        answer: "The official portal has online vehicle search. Go to the live government site for present charges and any extra requirements. Also note that other services like registration and ownership transfer are not free.",
      },
      {
        question: "What should I do if the GB vehicle verification portal shows no record found?",
        answer: "First, make sure you have chosen the right registration district and that the registration number and original registration date are correct. If the issue is not resolved, contact the relevant GB Excise office to confirm the record before you buy or sell the vehicle.",
      },
    ],
    seoTitle: "Gilgit Baltistan Vehicle Verification Online – Check GB Vehicle Records",
    seoDescription: "Check out the online vehicle verification facility in Gilgit Baltistan at the official GB Excise portal. We also go over how to check into car and bike registration, token tax and route permit details.",
    lastVerifiedAt: "2026-11-26",
    pageCopy: {
      expandOverview: true,
      openPortalOverview: true,
      heroPortalLabel: "Verify on the official portal",
      trustLabels: ["Secure search", "Official government source", "No CNIC collected by SELLO"],
      regionTitle: "Explore vehicle verification guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These links will take you out of the SELLO site and into the Gilgit-Baltistan government services. On the official Excise portal vehicle and route permit checks are done.",
      actionSubtitles: { verify: "Official GB Excise vehicle search", portal: "Gilgit-Baltistan Excise and Taxation Department", permit: "Official route permit search" },
      processLinkLabel: "View the step-by-step process",
      stepsTitle: "How Gilgit-Baltistan Vehicle Verification Works",
      stepsDescription: "Here are the steps to check a vehicle’s available registration details online.",
      recordsIntro: "The official GB vehicle verification service has access to the MVRTMS database which may present you with:",
      recordsNote: "The portal also has a separate tool for permit verification. This in turn allows users to check out available permit validity, route and expiry info for vehicles that have route permits.",
      officialOnly: "Official only",
      officialOnlyNote: "Enter your vehicle details on the official GB Excise website. SELLO does not run the government verification database or issue out results.",
      registrationTopicsAfterTips: [
        {
          title: "Gilgit Baltistan Excise and Taxation Department",
          paragraphs: [
            "The Gilgit Baltistan Excise and Taxation Department issues and registers vehicles and is in charge of related departmental services in the region. Also its website gives out info on vehicle registration, token tax and online verification.",
            "The department reports that it has its Motor Vehicle Registration section which serves all districts of Gilgit-Baltistan and that at present we are collecting token taxes. For the latest registration requirements, applicable charges and payment info see the department’s site or contact the department.",
          ],
        },
        {
          title: "Gilgit Baltistan Token Tax",
          paragraphs: [
            "Vehicle owners are to keep their Gilgit Baltistan token tax status current. The official vehicle verification site includes token tax validity among the details which may be found in a vehicle record.",
            "To check the status of your vehicle’s registration open the official GB Excise vehicle search engine and input the relevant info. For payment info, past due amounts or the current due amount, check the department’s website or the Excise office. Do not use out of date information as government fees and processes may change.",
          ],
        },
      ],
      tipsTitle: "Before You Buy or Sell a Vehicle in Gilgit-Baltistan",
      tipsIntro: "When it comes to buying a car in Gilgit or in the market of used cars in Skardu take time out to check the documents and vehicle condition before paying.",
      tipTitles: ["Use the official verification page.", "Identify the vehicle info.", "Check out the seller’s documents.", "Conduct a physical inspection.", "Settle any differences before payment."],
      relatedTitle: "Other Regions",
      relatedDescription: "Looking for info on vehicle verification in a different part of Pakistan? We have regional guides on SELLO which will point you to the right government service.",
      related: {
        "punjab": { description: "Check Punjab vehicle registration records." },
        "islamabad": { description: "Explore Islamabad vehicle verification services." },
        "sindh": { description: "Check Sindh vehicle registration details." },
        "kpk": { description: "Access KPK vehicle verification services." },
        "balochistan": { description: "Open Balochistan vehicle verification guidance." },
        "azad-kashmir": { description: "Explore Azad Kashmir vehicle verification services." },
      },
      disclaimer: "SELLO. PK provides info only. Vehicle check is done through government portals, what is displayed is based on the available records with the relevant department. Online check is a supplement to physical inspection, legal ownership verification or the official transfer process. Before you finalize a deal always check vehicle details and documents with the relevant Excise office.",
    },
  }),
  buildGuide({
    slug: "azad-kashmir",
    name: "Azad Kashmir",
    heroTitle: "Azad Kashmir Vehicle Verification Online",
    heroDescription: "In the province of Azad Jammu and Kashmir (AJK) in Pakistan which vehicle registration details you are after? At SELLO we have put together guides to help you with the vehicle verification  Azad Kashmir and also to access the IRD verification portal.\n\nThe official AJK online motor vehicle verification service which allows you to search through vehicle records using your CNIC or motor vehicle registration number. You may look over the info which is returned by the government system and compare it to the vehicle’s original registration documents.\n\nFollow the steps below to get to the official verification service. At no point does SELLO collect your CNIC or vehicle registration number from this page. Also all vehicle searches are done on the official government portal.",
    heroImage: ajkHeroImg,
    overviewTitle: "How to Check Vehicle Registration Before Buying a Used Car in Azad Kashmir",
    overviewContent: "Before you buy a used car or motorcycle in Azad Jammu and Kashmir check the available registration info through the official AJK vehicle verification service.\n\nGo to the government portal and choose the right search option. You can search by vehicle registration number or CNIC whichever has the info you are looking for. Carefully go over the results and compare the provided details with the vehicle’s original registration documents.\n\nWhether you are in the market for a used car in Mirpur, Muzaffarabad or Kotli do not put your faith in what you see online. Go over the vehicle in person, check the engine and chassis numbers, do a full condition check and also verify the seller’s ownership and transfer documents before you pay.",
    overviewImage: howToCheckAjkImg,
    shortDescription: "Access Azad Kashmir vehicle verification services",
    authorityName: "Azad Jammu & Kashmir IRD",
    officialPortalUrl: "https://ird.ajk.gov.pk/tokentax/verification.php",
    portalHomeUrl: "https://ird.ajk.gov.pk/",
    actionNotes: {
      verify: "Search out AJK vehicle registration info by choosing the search type and input the required CNIC or vehicle registration number.",
      portal: "Visit the official department site for your vehicle registration info, token tax resources, forms and departmental updates.",
    },
    extraActions: [
      {
        key: "forms",
        label: "Vehicle Registration and History Forms",
        url: "https://ird.ajk.gov.pk/ministry-posts/vehicle-forms/",
        note: "The department issues out forms for vehicle registration, ownership transfer, duplicate documents and application of a Certificate of Vehicle History.",
      },
    ],
    introduction: "Before you buy a used car or motorcycle in Azad Jammu and Kashmir check the available registration info through the official AJK vehicle verification service.",
    howToVerify: [
      "Open the AJK Online Motor Vehicle Verification Service by clicking the action button at the top.",
      "Select what type of search you would like to do.",
      "Enter your information precisely and hit submit.",
      "Review the government records. Go over the info with the vehicle’s registration documents and seller’s details before you buy.",
    ],
    whatYouCanCheck: [
      "Vehicle registration information",
      "Vehicles associated with a searched CNIC",
      "Registration info by vehicle ID.",
      "Available to you is the department’s record of vehicle info.",
    ],
    tips: [
      "Use the AJK government vehicle verification service. Do not input your CNIC or vehicle info into unauthentic sites or forms.",
      "Compare your vehicle’s info with what is in the registration book and the physical vehicle. Pay close attention to the engine and frame numbers.",
      "Request the original registration documents and to verify the seller’s identity. Also check that the person selling the vehicle has the authority to carry out the transfer.",
      "Confirm with the appropriate AJK Inland Revenue office the transfer requirements. Do not base the completion of the ownership transfer on an online verification result or a signed sale agreement.",
    ],
    faqTitle: "Frequently Asked Questions About Azad Kashmir Vehicle Verification",
    faqs: [
      {
        question: "How can I do vehicle verification in Azad Kashmir?",
        answer: "Open up the AJK Online Motor Vehicle Verification Service. Choose between the CNIC or motor vehicle registration number search options, input the required info and submit the search to see the government records.",
      },
      {
        question: "Can I use MTMIS to check an AJK-registered vehicle?",
        answer: "AJK has its own separate Inland Revenue Department motor vehicle verification service. Use the AJK government portal instead of the assumption that provincial MTMIS service covers AJK registered vehicles.",
      },
      {
        question: "Can I check AJK vehicle ownership using a CNIC number?",
        answer: "The official AJK site has a feature to look up vehicles by CNIC. Use this only on the official government site. Go back to the original documents and check the seller’s identity before you buy.",
      },
      {
        question: "Is online vehicle verification available in Azad Kashmir?",
        answer: "Yes. The Inland Revenue Department, AJK provides a service of online motor vehicle verification. We have CNIC or motor vehicle registration number search options as per your need.",
      },
      {
        question: "How can I get an official record of a vehicle's history in AJK?",
        answer: "The AJK Inland Revenue Department issues a form for Vehicle History. Contact the department to confirm the application process, what documents are required and any associated charges.",
      },
    ],
    seoTitle: "Azad Kashmir Vehicle Verification Online – Check AJK Vehicle Records",
    seoDescription: "Check out Azad Kashmir vehicle verification online at the official AJK Inland Revenue portal. Use CNIC or vehicle number to check registration info and also get info on token tax and vehicle history.",
    lastVerifiedAt: "2026-11-26",
    pageCopy: {
      expandOverview: true,
      openPortalOverview: true,
      heroPortalLabel: "Verify on the official portal",
      heroActionsLabel: "Official actions",
      trustLabels: ["Official actions", "Government records", "No CNIC collected by SELLO"],
      regionTitle: "Explore vehicle verification guides",
      actionsTitle: "Official Actions",
      actionsDescription: "These links will take you out of SELLO and into Azad Kashmir government services. Vehicle check is done through the Inland Revenue Department system.",
      actionSubtitles: { verify: "Official AJK Online Motor Vehicle Verification Service", portal: "Azad Jammu and Kashmir Inland Revenue Department", forms: "Official AJK vehicle forms" },
      processLinkLabel: "View the step-by-step process",
      stepsTitle: "How Azad Kashmir Vehicle Verification Works",
      stepsDescription: "Follow these steps to check out vehicle registration info at the AJK portal.",
      recordsIntro: "The official AJK Inland Revenue Department verification service has access to motor vehicle records. What is returned is based on the search type and the info in the government database.\n\nBased on the record we may also have services that check:",
      recordsNote: "For more information, such as a formal certificate of vehicle history AJK, contact the Inland Revenue Department and apply as per their official procedure. The online verification report is not a vehicle history certificate.",
      officialOnly: "Official only",
      officialOnlyNote: "Enter your CNIC or vehicle registration number only on the official AJK government verification site. SELLO does not run the government database or issue verification results.",
      registrationTopics: [
        {
          title: "AJK Inland Revenue Vehicle Registration",
          paragraphs: [
            "In Azad Jammu and Kashmir the AJK Inland Revenue Department is the body which handles motor vehicle registration and related revenue services. Also they run a website which is a resource for vehicle registration info, tax details, forms and online services.",
            "For vehicle registration, ownership transfer, number plate issues, or other departmental requests go to the appropriate forms and also reach out to the department for clarification.",
            "If you are in the market for a car in Muzaffarabad, Mirpur or any other AJK district, see to it that the registration papers are in order and that the seller is able to carry out the official transfer of ownership.",
          ],
        },
        {
          title: "AJK Vehicle Token Tax and Registration",
          paragraphs: [
            "Vehicle owners are to keep their applicable AJK vehicle token tax current. The Inland Revenue Department posts vehicle registration and tax info on their website.",
            "To check vehicle info use the online verification portal. For present tax rates, outstanding dues, payment info or registration charges go to the department’s current info instead of old fee tables.",
            "Also note that we distinguish between checking out a vehicle’s registration status and completing a tax payment or a transfer of ownership. These are different processes and may have different requirements.",
          ],
        },
        {
          title: "AJK Number Plate Verification and Vehicle History",
          paragraphs: [
            "If you are to check a number plate or confirm vehicle information go to the official AJK vehicle verification portal. Check the registration number against the provided record at the site.",
            "If you need a formal certificate of vehicle history  AJK, the Inland Revenue Department issues a set of official vehicle forms for this purpose. Go to the department to get the details of what is required in terms of documents, the fee and the application process.",
            "Do not assume that an online registration search will provide a full history of past owners, accidents, legal issues or other vehicle records.",
          ],
        },
      ],
      tipsTitle: "Before You Buy or Sell a Vehicle in Azad Kashmir",
      tipsIntro: "When it comes to buying used cars in Azad Kashmir or selling your vehicle do the following.",
      tipTitles: ["Use the official verification page.", "Identify the vehicle info.", "Check out the seller’s documents.", "Finalize the transfer."],
      tipsNote: "If you are to put your car up for sale online in Pakistan, present accurate info on the vehicle, clear photos of it and also that you are honest about its condition. Also allow for potential buyers to check the car out for themselves and to verify the documents.",
      faqIntro: "Commonly Asked Questions on Azad Kashmir Vehicle Verification.",
      relatedTitle: "Other Regions",
      relatedDescription: "Looking for info on vehicle verification in a different part of Pakistan? We have regional guides on SELLO which will point you to the right government service.",
      related: {
        "punjab": { description: "Check Punjab vehicle registration records." },
        "islamabad": { description: "Explore Islamabad vehicle verification services." },
        "sindh": { description: "Check Sindh vehicle registration details." },
        "kpk": { description: "Access KPK vehicle verification services." },
        "balochistan": { description: "Open Balochistan vehicle verification guidance." },
        "gilgit-baltistan": { description: "Check Gilgit-Baltistan vehicle registration details." },
      },
      disclaimer: "SELLO. PK provides info only. Vehicle verification done through government agencies. What is displayed is based on the records we have with the relevant department. Online search is a supplement to physical inspection, legal ownership verification, a formal vehicle history report or the official transfer process.\n\nAlways check the records against the vehicle and original documents. For clarification approach the AJK Inland Revenue Department. While buying or selling a vehicle.",
    },
  }),
];

export const getGuideBySlug = (slug) =>
  VEHICLE_VERIFICATION_GUIDES.find((g) => g.slug === slug) || null;

export const LANDING_PROVINCES = [
  ...VEHICLE_VERIFICATION_GUIDES.map((guide) => ({
    slug: guide.slug,
    name: guide.name,
    desc: guide.shortDescription,
    icon: PROVINCE_META[guide.slug]?.icon,
    to: `/vehicle-verification/${guide.slug}`,
    external: false,
  })),
  {
    slug: "listings",
    name: "Browse Vehicles",
    desc: "Explore a wide range of vehicles for sale",
    icon: null,
    to: "/listings",
    external: false,
  },
];
