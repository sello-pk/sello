import ceoImage from "../../../assets/images/team/ceo.jpg";
import contentWriterImage from "../../../assets/images/team/contentWriter.jpeg";
import managingDirectorImage from "../../../assets/images/team/managingDirector.jpeg";
import generalManagerImage from "../../../assets/images/team/generalManager.jpeg";
import developerImage from "../../../assets/images/team/developer.png";
import seoExpertImage from "../../../assets/images/team/seoExpert.jpg";
import socialMediaMarketerImage from "../../../assets/images/team/socialMediaMarketer.jpeg";

// Single source of truth for the leadership roster. Kept out of the component
// file so both the About page markup and the About page structured data read
// from the same list.
export const teamMembers = [
  {
    id: 1,
    name: "Muhammad Adnan Amin",
    position: "Founder & CEO",
    description: "Leads SELLO's vision and growth.",
    image: ceoImage,
  },
  {
    id: 2,
    name: "Mian Muddasar",
    position: "Managing Director",
    description: "Oversees daily operations and planning.",
    image: managingDirectorImage,
  },
  {
    id: 3,
    name: "Muhammad Awais",
    position: "General Manager",
    description: "Manages sales and client relationships.",
    image: generalManagerImage,
  },
  {
    id: 4,
    name: "Raza Ali",
    position: "Full Stack Software Developer",
    description: "Builds and maintains the SELLO website.",
    image: developerImage,
  },
  {
    id: 5,
    name: "Ibtihaj Shah",
    position: "Social Media Marketer",
    description: "Runs SELLO's social media.",
    image: socialMediaMarketerImage,
  },
  {
    id: 7,
    name: "Aznain Hameed",
    position: "SEO Expert",
    description: "Works on SELLO's visibility in search.",
    image: seoExpertImage,
  },
  {
    id: 8,
    name: "Warda Hashmi",
    position: "Content Writer",
    description: "Writes content and guides for SELLO.",
    image: contentWriterImage,
  },
];

export default teamMembers;
