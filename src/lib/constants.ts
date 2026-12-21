export const CATEGORIES = [
  "Mobile Phones",
  "Electronics",
  "Cars & Vehicles",
  "Furniture",
  "Fashion",
  "Jobs",
  "Real Estate",
  "Services",
] as const;

// Categories where "New / Used" makes no sense
export const NO_CONDITION_CATEGORIES = ["Jobs", "Services", "Real Estate"] as const;

// Real Estate uses property fields instead of condition
export const PROPERTY_TYPES = [
  "Apartment",
  "Duplex",
  "Bungalow",
  "Self-Contain",
  "Mini Flat",
  "Land",
  "Office / Shop",
] as const;

export const BEDROOM_OPTIONS = [
  { value: "0", label: "Self-contain / Studio" },
  { value: "1", label: "1 bedroom" },
  { value: "2", label: "2 bedrooms" },
  { value: "3", label: "3 bedrooms" },
  { value: "4", label: "4 bedrooms" },
  { value: "5", label: "5 bedrooms" },
  { value: "6", label: "6+ bedrooms" },
] as const;

// Nigerian states + FCT (Craigslist-style location: state + city, no zip)
export const NIGERIAN_STATES = [
  "Abia",
  "Adamawa",
  "Akwa Ibom",
  "Anambra",
  "Bauchi",
  "Bayelsa",
  "Benue",
  "Borno",
  "Cross River",
  "Delta",
  "Ebonyi",
  "Edo",
  "Ekiti",
  "Enugu",
  "FCT (Abuja)",
  "Gombe",
  "Imo",
  "Jigawa",
  "Kaduna",
  "Kano",
  "Katsina",
  "Kebbi",
  "Kogi",
  "Kwara",
  "Lagos",
  "Nasarawa",
  "Niger",
  "Ogun",
  "Ondo",
  "Osun",
  "Oyo",
  "Plateau",
  "Rivers",
  "Sokoto",
  "Taraba",
  "Yobe",
  "Zamfara",
] as const;
