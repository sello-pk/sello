import { images } from "../../../assets/assets";
import PageHero from "../../common/PageHero";

const UserListingHero = () => (
  <PageHero
    backgroundImage={images.userHeroSectionImg}
    eyebrow="Your vehicle dashboard"
    title="My Listings"
    description="Manage your vehicle listings in one place. Track views, edit details, and monitor how your posted cars are performing."
    primaryAction={{ label: "Add a new listing", to: "/create-post" }}
    secondaryAction={{ label: "Browse cars", to: "/listings" }}
    trustItems={[
      { label: "Manage vehicle details" },
      { label: "Track listing views" },
      { label: "See listing performance" },
    ]}
  />
);

export default UserListingHero;
