import HowtoChoosetheRightCarInsuranceinPakistan from "../assets/images/HowtoChoosetheRightCarInsuranceinPakistan.webp";
import CarInsurancePremiumCalculator from "../assets/images/CarInsurancePremiumCalculator.webp";
import ThirdPartyCarInsuranceExplained from "../assets/images/ThirdPartyCarInsuranceExplained.webp";
import ComprehensiveCarInsuranceinPakistan from "../assets/images/ComprehensiveCarInsuranceinPakistan.webp";

const guides = [
  {
    title: "Comprehensive Car Insurance in Pakistan",
    items: [
      "Check which damage and theft risks the policy covers.",
      "Read the policy terms before choosing cover.",
    ],
    image: ComprehensiveCarInsuranceinPakistan,
    fullContent:
      "Comprehensive car insurance provides broader protection against covered risks such as vehicle damage, theft and other specified incidents, depending on the policy terms. Understand what comprehensive coverage may include and review the policy conditions before choosing an insurance option for your car.",
  },
  {
    title: "Third Party Car Insurance Explained",
    items: [
      "Understand the types of third-party liability the policy can cover.",
      "Compare the protection provided by each coverage option.",
    ],
    image: ThirdPartyCarInsuranceExplained,
    fullContent:
      "Third-party car insurance relates to liability for injury, death or property damage caused to another party, subject to the applicable policy terms. Learn how third-party coverage differs from comprehensive insurance and understand what protection each option provides.",
  },
  {
    title: "Car Insurance Premium Calculator",
    items: [
      "Check how vehicle value, model and year can affect premiums.",
      "Use the calculator for an estimate before requesting a confirmed quote.",
    ],
    image: CarInsurancePremiumCalculator,
    fullContent:
      "Car insurance premiums can vary depending on factors such as vehicle value, model, year, coverage type and insurer-specific conditions. Use SELLO's car insurance calculator to explore an estimated premium. Remember that calculator results are estimates, not confirmed insurance quotations.",
  },
  {
    title: "How to Choose the Right Car Insurance in Pakistan",
    items: [
      "Consider your car’s value, your budget and how you drive.",
      "Compare coverage, exclusions and policy conditions.",
    ],
    image: HowtoChoosetheRightCarInsuranceinPakistan,
    fullContent:
      "Choosing car insurance involves considering your vehicle's value, budget, driving needs and the protection you require. Compare available coverage options, review exclusions and policy conditions, and understand the premium before making your decision.",
  },
];

export const insuranceGuides = guides.map((guide, index) => ({
  ...guide,
  id: index + 1,
  author: "SELLO Editorial Team",
  date: "November 2026",
  readTime: "1 min read",
  category: "Car Insurance",
  imageAlt: "",
}));
