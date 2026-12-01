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
  heroDescription,
  heroImage,
  overviewTitle,
  overviewContent,
  overviewImage,
  faqTitle,
  shortDescription,
  authorityName,
  officialPortalUrl,
  portalHomeUrl,
  introduction,
  howToVerify,
  whatYouCanCheck = sharedWhatYouCanCheck,
  tips = sharedBeforeYouBuy,
  faqs,
  seoTitle,
  seoDescription,
  actionNotes = {},
  cnicPortalUrl,
  lastVerifiedAt = LAST_VERIFIED_AT,
  pageCopy,
}) => {
  const homeUrl = portalHomeUrl || officialPortalUrl;
  return {
    slug,
    name,
    heroTitle,
    heroDescription,
    heroImage,
    overviewTitle,
    overviewContent,
    overviewImage,
    faqTitle,
    shortDescription,
    authorityName,
    officialPortalUrl,
    cnicPortalUrl,
    portalHomeUrl: homeUrl,
    introduction,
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
    ],
    sourceUrls: [...new Set([officialPortalUrl, homeUrl, cnicPortalUrl].filter(Boolean))],
    faqs,
    seoTitle,
    seoDescription,
    lastVerifiedAt,
    pageCopy,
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
    heroTitle:
      "Access Khyber Pakhtunkhwa's Official Vehicle Verification Portal",
    heroDescription:
      "Check KPK vehicle registration details with SELLO. Learn how to verify cars, motorcycles and other vehicles through the official KP Excise portal. SELLO provides guidance only and does not collect personal information.",
    heroImage: kpkHeroImg,
    overviewTitle:
      "How to Check Vehicle Registration Before Buying a Used Car in Khyber Pakhtunkhwa",
    overviewContent:
      "Before purchasing a used car or motorcycle in Khyber Pakhtunkhwa, it is important to check its available registration and ownership records. Visit the official KP Excise Department website and use its Online Vehicle Information service to check the available vehicle details. Compare the information with the vehicle and its original registration documents, including the engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    overviewImage: howToCheckKpkImg,
    shortDescription: "Access KPK vehicle verification services",
    authorityName: "Khyber Pakhtunkhwa Excise & Taxation",
    officialPortalUrl: "https://www.kpexcise.gov.pk/mvrecords/",
    portalHomeUrl: "https://www.kpexcise.gov.pk/new/",
    actionNotes: {
      verify: "KP Excise MV records / Vehicle Verification service",
      portal: "KP Excise department website (e-Services)",
    },
    introduction:
      "Before purchasing a used car or motorcycle in Khyber Pakhtunkhwa, it is important to check its available registration and ownership records. Visit the official KP Excise Department website and use its Online Vehicle Information service to check the available vehicle details. Compare the information with the vehicle and its original registration documents, including the engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    howToVerify: [
      "Open the official KP Excise MV records / Vehicle Verification link from the action button.",
      "If the form asks for a district, select the registration district, then enter the registration number.",
      "If the old MV records page redirects, use e-Services → Vehicle Verification on the KP Excise site.",
      "Compare portal data with documents and physical identification numbers on the vehicle.",
    ],
    faqTitle:
      "Frequently Asked Questions About Khyber Pakhtunkhwa Vehicle Verification",
    faqs: [
      {
        question:
          "How can I check vehicle registration online in Khyber Pakhtunkhwa?",
        answer:
          "You can check available vehicle registration information through the official Khyber Pakhtunkhwa Excise, Taxation & Narcotics Control Department website. Visit the Online Vehicle Info service and follow the instructions to search for vehicle records.",
      },
      {
        question: "What is KP Vehicle Verification?",
        answer:
          "KP Vehicle Verification is an online facility that helps users access available registration information for vehicles registered in Khyber Pakhtunkhwa, Pakistan.",
      },
      {
        question:
          "Can I check car and motorcycle registration online in KP?",
        answer:
          "Yes. The official KP Excise Department provides an Online Vehicle Info service for accessing vehicle information. Check the portal for the available vehicle categories and search options.",
      },
      {
        question: "Is Khyber Pakhtunkhwa vehicle verification free?",
        answer:
          "You can access the official government website to check the available online vehicle information service. Any applicable charges for other services, such as registration or transfer, should be confirmed through the official department.",
      },
      {
        question:
          "What information can I find through KP vehicle verification?",
        answer:
          "Depending on the available government records, information may include the vehicle registration number, make, model, engine number, chassis number and other registration details.",
      },
      {
        question:
          "Can I check vehicle ownership before buying a used car in KP?",
        answer:
          "Yes. You can review the available vehicle registration information through the official KP Excise portal. Compare the details with the original registration documents and physically check the engine and chassis numbers before purchasing.",
      },
      {
        question:
          "Can I verify a Khyber Pakhtunkhwa vehicle using its registration number?",
        answer:
          "The official Online Vehicle Info service provides access to vehicle records. Follow the current portal instructions and enter the required registration information in the requested format.",
      },
      {
        question:
          "Can I check token tax information for a vehicle registered in KP?",
        answer:
          "The KP Excise Department provides motor vehicle tax information and related services. Visit its official website to check the available tax details and applicable payment procedures.",
      },
      {
        question:
          "What should I do if vehicle details do not match the official records?",
        answer:
          "Do not proceed with the purchase until the discrepancy is clarified. Compare the vehicle’s registration documents, engine number and chassis number with the available government records. Contact the KP Excise Department for assistance.",
      },
      {
        question:
          "Can I verify vehicles registered in other provinces through the KP vehicle verification portal?",
        answer:
          "The KP Excise vehicle information service is intended for vehicles registered in Khyber Pakhtunkhwa. For vehicles registered in Punjab, Sindh, Islamabad or Balochistan, use the relevant government’s official verification portal.",
      },
    ],
    seoTitle: "KPK Vehicle Verification Online | Excise MV Records – Sello.pk",
    seoDescription:
      "Verify Khyber Pakhtunkhwa vehicle registration via official KP Excise MV records. Read the guide on Sello, then open the government portal.",
  }),
  buildGuide({
    slug: "balochistan",
    name: "Balochistan",
    heroTitle: "Access Balochistan's Official Vehicle Verification Portal",
    heroDescription:
      "Check Balochistan vehicle registration details with SELLO. Learn how to verify cars, motorcycles and other vehicles through the official Excise Department portal. SELLO provides guidance only and does not collect personal information.",
    heroImage: balochistanHeroImg,
    overviewTitle:
      "How to Check Vehicle Registration Before Buying a Used Car in Balochistan",
    overviewContent:
      "Before purchasing a used car or motorcycle in Balochistan, it is important to check its available registration and ownership records. Visit the official Balochistan Excise Department website and select its Online Vehicle Verification service. Follow the portal instructions and provide the required vehicle information to access available records. Compare the information with the vehicle and its original registration documents. Always arrange a proper physical inspection before making your final purchase decision.",
    overviewImage: howToCheckBalochistanImg,
    shortDescription: "Open Balochistan Excise vehicle records",
    authorityName: "Balochistan Excise & Taxation",
    officialPortalUrl: "https://www.etanb.com/vehicle-verification/",
    portalHomeUrl: "https://excise.balochistan.gov.pk/",
    actionNotes: {
      verify: "Official ETANB / Balochistan Excise vehicle verification form",
      portal: "Balochistan Excise department website",
    },
    introduction:
      "Before purchasing a used car or motorcycle in Balochistan, it is important to check its available registration and ownership records. Visit the official Balochistan Excise Department website and select its Online Vehicle Verification service. Follow the portal instructions and provide the required vehicle information to access available records. Compare the information with the vehicle and its original registration documents. Always arrange a proper physical inspection before making your final purchase decision.",
    howToVerify: [
      "Open the official Balochistan / ETANB vehicle verification form from this page.",
      "Enter the registration number exactly as on the plate; select the registration district if asked.",
      "Review published registration information.",
      "Confirm numbers on the vehicle and documents match before purchase.",
    ],
    faqs: [
      {
        question: "Where should I verify a Balochistan-registered car?",
        answer:
          "Use the official ETANB vehicle verification form linked from this guide (also reached via Balochistan Excise online services).",
      },
      {
        question: "Will Sello ask for my CNIC to verify?",
        answer:
          "No. Enter personal or vehicle details only on the official government portal.",
      },
    ],
    seoTitle:
      "Balochistan Vehicle Verification Online | Excise Check – Sello.pk",
    seoDescription:
      "Check Balochistan vehicle registration through official Excise online verification. Guide on Sello, live check on the government portal.",
  }),
  buildGuide({
    slug: "gilgit-baltistan",
    name: "Gilgit-Baltistan",
    heroTitle: "Access Gilgit-Baltistan's Official Vehicle Verification Portal",
    heroDescription:
      "Check Gilgit-Baltistan vehicle registration details with SELLO. Learn how to search vehicle records through the official Excise portal. SELLO provides guidance only and does not collect personal information.",
    heroImage: gbHeroImg,
    overviewTitle:
      "How to Check Vehicle Registration Before Buying a Used Car in Gilgit-Baltistan",
    overviewContent:
      "Before purchasing a used car or motorcycle in Gilgit-Baltistan, it is important to check its available registration records. Visit the official GB Excise vehicle verification portal, select the vehicle’s registration district and enter its registration number and original registration date as requested. Compare the available government record with the vehicle and its original registration documents, including the engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    overviewImage: howToCheckGbImg,
    shortDescription: "Check Gilgit-Baltistan vehicle registration details",
    authorityName: "Gilgit-Baltistan Excise",
    officialPortalUrl: "https://gbexcise.gov.pk/vehsearch/vehicle-search.php",
    portalHomeUrl: "https://gbexcise.gov.pk/",
    actionNotes: {
      verify: "Official GB Excise vehicle search form",
      portal: "Gilgit-Baltistan Excise department website",
    },
    introduction:
      "Before purchasing a used car or motorcycle in Gilgit-Baltistan, it is important to check its available registration records. Visit the official GB Excise vehicle verification portal, select the vehicle’s registration district and enter its registration number and original registration date as requested. Compare the available government record with the vehicle and its original registration documents, including the engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    howToVerify: [
      "Open the official GB Excise vehicle search from the action button.",
      "Select the registration district and enter the registration number and date from the book.",
      "Review available results from the government database.",
      "Match the result with chassis, engine and paperwork before paying.",
    ],
    faqTitle:
      "Frequently Asked Questions About Gilgit-Baltistan Vehicle Verification",
    faqs: [
      {
        question:
          "How can I check vehicle registration online in Gilgit-Baltistan?",
        answer:
          "You can check vehicle registration through the official Gilgit-Baltistan Excise and Taxation Department portal. Select the registration district, enter the vehicle registration number and registration date, then submit your search to view available records.",
      },
      {
        question: "What is Gilgit-Baltistan Vehicle Verification?",
        answer:
          "Gilgit-Baltistan Vehicle Verification is an online service provided by the Excise and Taxation Department, Government of Gilgit-Baltistan. It allows users to check available vehicle registration records through the department’s MVRTMS database.",
      },
      {
        question:
          "What information is required to verify a vehicle in Gilgit-Baltistan?",
        answer:
          "You generally need three details: Vehicle registration district, vehicle registration number, and original vehicle registration date. Make sure the information matches the vehicle’s registration documents.",
      },
      {
        question: "Is Gilgit-Baltistan vehicle verification free?",
        answer:
          "The official portal provides an online vehicle search facility. Check the government website or contact the Excise Department for confirmation of any applicable charges related to additional services.",
      },
      {
        question:
          "What information can I find through GB vehicle verification?",
        answer:
          "Depending on the available government records, the portal may display vehicle registration details, chassis number, engine information and token tax validity.",
      },
      {
        question:
          "Can I check vehicle ownership before buying a used car in Gilgit-Baltistan?",
        answer:
          "Yes. You can review available registration records through the official GB Excise portal. Compare the information with the original registration book and physically check the vehicle’s engine and chassis numbers before purchasing.",
      },
      {
        question:
          "Can I verify a Gilgit-Baltistan vehicle using only its registration number?",
        answer:
          "No. The official vehicle search requires additional information, including the registration district and registration date. Keep the original vehicle registration documents available before starting the search.",
      },
      {
        question:
          "Why does the GB vehicle verification portal show no vehicle record found?",
        answer:
          "This may happen if the registration district, vehicle number or registration date is incorrect. Check all three details against the original registration documents. If the problem continues, contact the relevant district Excise office for assistance.",
      },
      {
        question:
          "Can I check route permit details through the Gilgit-Baltistan Excise portal?",
        answer:
          "Yes. The official portal provides a separate Route Permit Verification service. You can search available permit information using the required district and vehicle or permit details.",
      },
      {
        question:
          "Can I verify vehicles registered in other provinces through the GB vehicle verification portal?",
        answer:
          "No. The Gilgit-Baltistan portal is intended for vehicles registered in the region. For vehicles registered in Punjab, Sindh, Islamabad, Khyber Pakhtunkhwa or Balochistan, use the relevant government’s official vehicle verification service.",
      },
    ],
    seoTitle:
      "Gilgit-Baltistan Vehicle Verification | GB Excise Search – Sello.pk",
    seoDescription:
      "Verify Gilgit-Baltistan vehicle registration via official GB Excise vehicle search. Read the Sello guide, then open the government portal.",
  }),
  buildGuide({
    slug: "azad-kashmir",
    name: "Azad Kashmir",
    heroTitle: "Access Azad Kashmir's Official Vehicle Verification Portal",
    heroDescription:
      "Check AJK vehicle registration details with SELLO. Learn how to verify vehicle records through official government resources. SELLO provides guidance only and does not collect personal information.",
    heroImage: ajkHeroImg,
    overviewTitle:
      "How to Check Vehicle Registration Before Buying a Used Car in Azad Kashmir",
    overviewContent:
      "Before purchasing a used car or motorcycle in Azad Jammu & Kashmir, it is important to check its available registration and ownership records. Visit the official AJK government vehicle verification service and follow the instructions to access available vehicle information. Compare the government record with the vehicle’s original registration documents, including its engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    overviewImage: howToCheckAjkImg,
    shortDescription: "Access Azad Kashmir vehicle verification services",
    authorityName: "Azad Jammu & Kashmir IRD",
    officialPortalUrl: "https://ird.ajk.gov.pk/tokentax/verification.php",
    portalHomeUrl: "https://ird.ajk.gov.pk/",
    actionNotes: {
      verify: "Official AJK IRD online MV / token tax verification",
      portal: "AJK Inland Revenue Department website",
    },
    introduction:
      "Before purchasing a used car or motorcycle in Azad Jammu & Kashmir, it is important to check its available registration and ownership records. Visit the official AJK government vehicle verification service and follow the instructions to access available vehicle information. Compare the government record with the vehicle’s original registration documents, including its engine and chassis numbers. Online verification is an important first step, but always arrange a proper physical inspection before making your final purchase decision.",
    howToVerify: [
      "Open the official AJK IRD online MV verification page from this guide.",
      "Enter CNIC or MV registration number as requested on the government form.",
      "Review the verification response carefully.",
      "Confirm documents and vehicle identification numbers in person before purchase.",
    ],
    faqTitle:
      "Frequently Asked Questions About Azad Jammu & Kashmir (AJK) Vehicle Verification",
    faqs: [
      {
        question:
          "How can I check vehicle registration online in Azad Kashmir?",
        answer:
          "You can check vehicle registration through the official AJK Inland Revenue Department’s Online Motor Vehicle Verification portal. Select the registration number search option, enter the required details and submit your search to view available vehicle records.",
      },
      {
        question: "What is AJK Vehicle Verification?",
        answer:
          "AJK Vehicle Verification is an online service provided by the Department of Inland Revenue, Government of Azad Jammu & Kashmir. It allows users to access available vehicle registration records through the official government system.",
      },
      {
        question: "Can I check AJK vehicle ownership using a CNIC number?",
        answer:
          "Yes. The official AJK verification portal provides a CNIC-based search option. Enter the registered owner’s CNIC in the required format to check available vehicles associated with that CNIC. Only use someone else’s CNIC with their permission.",
      },
      {
        question: "Can I verify an AJK vehicle using its registration number?",
        answer:
          "Yes. Select the MV Reg. No. search option on the official portal and enter the vehicle registration number as shown on its registration documents. Submit the search to view the available vehicle information.",
      },
      {
        question: "Is AJK online vehicle verification free?",
        answer:
          "The official portal provides an online vehicle search facility. Check the government website for any applicable charges related to additional services, such as vehicle registration, transfer or documentation.",
      },
      {
        question:
          "What information can I find through AJK vehicle verification?",
        answer:
          "Depending on the available government records, vehicle information may include registration number, make, model, engine number, chassis number, ownership details and motor vehicle tax information.",
      },
      {
        question:
          "Can I check vehicle ownership before buying a used car in Azad Kashmir?",
        answer:
          "Yes. You can use the official AJK vehicle verification portal to review available registration and ownership information. Compare the results with the seller’s original registration documents and physically check the engine and chassis numbers before purchasing.",
      },
      {
        question:
          "What should I do if the AJK vehicle verification portal shows no record?",
        answer:
          "First, check that you selected the correct search option and entered the CNIC or registration number accurately. If the vehicle record still does not appear, contact the relevant AJK Inland Revenue or Excise office for assistance.",
      },
      {
        question: "Can I check AJK vehicle token tax information online?",
        answer:
          "You can use the official AJK Inland Revenue vehicle verification service to review available vehicle and tax-related information. For outstanding dues, payment procedures or updated tax details, consult the official department.",
      },
      {
        question:
          "Can I verify an AJK-registered vehicle from another city in Pakistan?",
        answer:
          "Yes. You can access the online AJK vehicle verification portal from anywhere with an internet connection. This is useful when checking an AJK-registered car or motorcycle before purchasing it in another city or province.",
      },
    ],
    seoTitle:
      "Azad Kashmir Vehicle Verification Online | AJK IRD – Sello.pk",
    seoDescription:
      "Verify Azad Kashmir vehicle token tax / registration-related details via official AJK IRD. Guide on Sello, verification on the government portal.",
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
