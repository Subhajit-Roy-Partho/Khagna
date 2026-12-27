// Bonus-category calendar of rotating-5% cards (docs/24). Researched 2026-12-27 from issuer press releases where they
// exist (confidence "official"); Discover's own calendar page is dynamic, so its 2022-2026 quarters come from two agreeing
// independent trackers (confidence "secondary"). The seed ADDS missing quarters only and never overwrites an edit made
// in the admin "Cycles" tab. Wording is canonicalised so the same category compares across years.
import type { CycleCategory } from "./cycles";

export type CycleSeed = {
  /** "Bank|Card name", matched to the catalog like the card seed does */
  card: string;
  year: number;
  /** quarter 1-4 */
  period: number;
  rate: number;
  cap: string;
  activation_required: boolean;
  activate_by: string;
  categories: CycleCategory[];
  status: "announced" | "confirmed";
  confidence: "official" | "secondary" | "single";
  source_url: string;
  source_quote: string;
};

export const CYCLES_RESEARCHED = "2026-12-27";

export const CYCLE_SEEDS: CycleSeed[] = [
 {
  "card": "Chase|Freedom Flex",
  "year": 2021,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "as worded in release; the release says 'excluding Target & Walmart'"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/freedom-announces-q3-quarterly-categories",
  "source_quote": "grocery stores (excluding Target & Walmart) and select streaming services"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2022,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "eBay",
    "category": "online",
    "place": "ebay"
   },
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-announces-ebay-grocery-stores-quarterly-categories",
  "source_quote": "the first new rotating quarterly categories of 2022 for Freedom and Freedom Flex cardmembers: eBay and grocery stores."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2022,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "DoC notes in-store Whole Foods not included (secondary)"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-announces-amazon-and-select-streaming-services-as-quarterly-categories-in-q2-2022",
  "source_quote": "rotating quarterly categories for Freedom and Freedom Flex cardmembers: Amazon.com and select streaming services."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2022,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "release groups as 'Gas Stations & Car Rental Agencies'"
   },
   {
    "label": "Car rental",
    "category": "travel",
    "place": "rental"
   },
   {
    "label": "Movie theaters",
    "category": "entertainment",
    "place": "any",
    "notes": "release groups as 'Select Live Entertainment & Movie Theaters'"
   },
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any",
    "notes": "includes major professional sporting events, zoos and aquariums, concerts, theatrical productions, museums, tourist attractions and exhibits, amusement parks, circuses, carnivals ("
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-announces-gas-stations-car-rentals-movie-theaters-select-live-entertainment-q3-2022-quarterly-categories",
  "source_quote": "gas stations, car rental agencies, movie theaters and select live entertainment."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2022,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "PayPal",
    "category": "online",
    "place": "online"
   },
   {
    "label": "Walmart",
    "category": "grocery",
    "place": "walmart",
    "notes": "DoC: includes Walmart stores, Walmart.com, Walmart-branded gas"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2022-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "earn 5% back this quarter on up to $1,500 in spend at Paypal and Walmart."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2023,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "release lists 'grocery stores (excluding Walmart)'; qualifying grocery purchases at Target earn a total of 5% only"
   },
   {
    "label": "Fitness clubs & gyms",
    "category": "entertainment",
    "place": "fitness"
   },
   {
    "label": "Target",
    "category": "grocery",
    "place": "target",
    "notes": "new quarterly category for Chase Freedom"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-announces-q1-2023-quarterly-categories",
  "source_quote": "grocery stores (excluding Walmart), fitness club & gym memberships and Target"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2023,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Lowe's",
    "category": "shopping",
    "place": "home",
    "notes": "Lowes.com and in-store"
   },
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "Chase terms (via Doctor of Credit) also count Whole Foods Market in the Amazon.com category; not in the press release text"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-announces-q2-2023-quarterly-categories",
  "source_quote": "Lowe’s (Lowes.com and in-store) and Amazon.com"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2023,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any",
    "notes": "Excludes bowling alleys, movie theaters, gambling facilities or third-party vendor purchases"
   },
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "Excludes truck stops, marinas, and oil distribution"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-q3-categories",
  "source_quote": "Select Live Entertainment, Gas Stations and Electric Vehicle (EV) Charging"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2023,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Wholesale clubs",
    "category": "grocery",
    "place": "wholesale",
    "notes": "warehouse-style/bulk merchants; gas, travel, insurance, cell phone, home improvement do not qualify; Mastercard not accepted at Costco warehouses"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity",
    "notes": "list in release incl. American Red Cross, Feeding America, Habitat for Humanity, UNICEF USA, United Way, World Central Kitchen and others"
   },
   {
    "label": "PayPal",
    "category": "online",
    "place": "online",
    "notes": "P2P transactions may not be eligible; Xoom not eligible"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-q4-categories",
  "source_quote": "Wholesale Clubs, Select Charities and PayPal."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2024,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "select grocery stores, including Instacart"
   },
   {
    "label": "Fitness clubs & gyms",
    "category": "entertainment",
    "place": "fitness",
    "notes": "select"
   },
   {
    "label": "Self-care, hair & spa",
    "category": "shopping",
    "place": "spa",
    "notes": "beauty or recovery treatments at participating spa or salon"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2024-q1-categories",
  "source_quote": "5% cash back at select grocery stores (including Instacart), fitness club & gym memberships, and self-care and spa services"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2024,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Chase Travel",
    "category": "travel",
    "place": "portal",
    "notes": "Flex stacks to 9% total on hotels via Chase Travel"
   },
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "Flex stacks to 7% total"
   },
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "includes purchases at Whole Foods Market"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2024-q2-categories",
  "source_quote": "9% total cash back on hotel stays booked through Chase Travel and 7% total cash back on restaurants, plus 5% cash back on Amazon.com purchases."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2024,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any"
   },
   {
    "label": "Movie theaters",
    "category": "entertainment",
    "place": "any"
   },
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2024-q3-categories",
  "source_quote": "Q3 2024 Cash Back Categories: Select Live Entertainment, Movie Theaters and Gas Stations, EV Charging"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2024,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "2024-12-14",
  "categories": [
   {
    "label": "McDonald's",
    "category": "dining",
    "place": "fastfood",
    "notes": "Flex stacks 7% total; release says 7% on all McDonald's purchases"
   },
   {
    "label": "PayPal",
    "category": "online",
    "place": "online",
    "notes": "connect Freedom card to PayPal"
   },
   {
    "label": "Pet shops & vet",
    "category": "shopping",
    "place": "pets"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2024-q4-categories",
  "source_quote": "5% cash back (up to $1,500) at PayPal, pet shops and vet services as well as select charities."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2025,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Norwegian Cruise Line",
    "category": "travel",
    "place": "cruise",
    "notes": "booking"
   },
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets"
   },
   {
    "label": "Fitness clubs & gyms",
    "category": "entertainment",
    "place": "fitness"
   },
   {
    "label": "Self-care, hair & spa",
    "category": "shopping",
    "place": "spa"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2025-q1-categories",
  "source_quote": "5% cash back across four categories, including Norwegian Cruise Lines, Grocery Stores, Fitness Clubs and Hair, Nails and Spa Services."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2025,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "includes Amazon.com, digital downloads, gift cards, Amazon Fresh, Prime subscriptions, third-party marketplace items and Whole Foods Market"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming"
   },
   {
    "label": "Utilities, internet & phone",
    "category": "utilities",
    "place": "any",
    "notes": "BONUS category June 1 through June 30, 2025 only, for those who activate for Q2"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2025-q2-categories",
  "source_quote": "5% cash back on Amazon Purchases and Select Streaming Services."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2025,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Instacart",
    "category": "grocery",
    "place": "delivery",
    "notes": "grocery and retail purchases through Instacart"
   },
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any",
    "notes": "ticketed experiences like concerts, festivals, sporting events, museums"
   },
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2025-q3-categories",
  "source_quote": "Q3 2025 Cash Back Categories: Instacart, Select Live Entertainment, Gas Stations, EV Charging"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2025,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Chase Travel",
    "category": "travel",
    "place": "portal",
    "notes": "eligible purchases on ChaseTravel.com; Flex total 9%"
   },
   {
    "label": "Department stores",
    "category": "shopping",
    "place": "department"
   },
   {
    "label": "Old Navy",
    "category": "shopping",
    "place": "clothing"
   },
   {
    "label": "PayPal",
    "category": "online",
    "place": "online",
    "notes": "December only"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2025-q4-categories",
  "source_quote": "5% cash back on Chase Travel, at department stores, Old Navy as well as purchases made through PayPal"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2026,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "restaurants incl. dine-in, takeout and eligible delivery services"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity",
    "notes": "donations"
   },
   {
    "label": "Norwegian Cruise Line",
    "category": "travel",
    "place": "cruise",
    "notes": "booking directly with Norwegian Cruise Line"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2026-q1-categories",
  "source_quote": "5% cash back on the following rotating categories: Dining, donations to the American Heart Association, and Norwegian Cruise Line purchases."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2026,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online"
   },
   {
    "label": "Chase Travel",
    "category": "travel",
    "place": "portal",
    "notes": "ChaseTravel.com: flights, hotels, car rentals, cruises"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity",
    "notes": "donations"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2026-q2-categories",
  "source_quote": "5% cash back on Amazon, Whole Foods Market and Chase Travel purchases, plus donations to Feeding America from April 1 through June 30, 2026."
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2026,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "2026-09-14",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any"
   },
   {
    "label": "Public transit",
    "category": "transit",
    "place": "any",
    "notes": "trains, buses, ferries, toll bridges and highways, parking lots and garages"
   },
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any",
    "notes": "concerts, sporting events, zoos, amusement parks"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity",
    "notes": "donations through official channels"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2026-q3-categories",
  "source_quote": "5% cash back on gas stations and electric vehicle charging, public transit, select live entertainment and donations to United Way"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2026,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "2026-12-14",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Walmart and Target are excluded"
   },
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any"
   },
   {
    "label": "Charity donations",
    "category": "shopping",
    "place": "charity",
    "notes": "eligible donations"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2026-q4-categories",
  "source_quote": "5% cash back at grocery stores (excluding Walmart and Target), on dining purchases and donations to the American Red Cross"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2027,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "2027-03-14",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Walmart and Target are excluded"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming",
    "notes": "Apple Music, Spotify, Netflix, Hulu, Max, ESPN+, YouTube TV, Disney+, Paramount+, Peacock and more"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2027-q1-categories",
  "source_quote": "5% cash back at grocery stores (excluding Walmart and Target) and on top streaming services"
 },
 {
  "card": "Chase|Freedom Flex",
  "year": 2027,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1% (assumed: not yet published)",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any"
   },
   {
    "label": "Public transit",
    "category": "transit",
    "place": "any"
   },
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any"
   }
  ],
  "status": "announced",
  "confidence": "official",
  "source_url": "https://media.chase.com/news/chase-freedom-2027-q1-categories",
  "source_quote": "Categories for Q2 2027 are gas stations, EV charging, public transit and live entertainment."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2022,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Walmart, Target, convenience stores, wholesale clubs, discount stores, supercenters not eligible"
   },
   {
    "label": "Fitness clubs & gyms",
    "category": "entertainment",
    "place": "fitness"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q1-2022-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Grocery Stores (stand-alone) and Fitness Club & Gym Memberships from 1/1/22"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2022,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "stations affiliated with supermarkets, supercenters, wholesale clubs may not be eligible"
   },
   {
    "label": "Target",
    "category": "grocery",
    "place": "target",
    "notes": "Target.com, app, in-store; stand-alone merchants inside Target may not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q2-2022-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Gas Stations (stand-alone) and Target from 4/1/22"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2022,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "full-service restaurants, cafes, cafeterias, fast-food, restaurant delivery services"
   },
   {
    "label": "PayPal",
    "category": "online",
    "place": "online",
    "notes": "Xoom not eligible; PayPal on restaurant purchases earns 5% total"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q3-2022-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Restaurants and PayPal from 7/1/22"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2022,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "includes digital downloads, gift cards, Amazon Fresh, Prime subscriptions, 3rd-party marketplace; in-store Amazon Go/Bookstore/4-Star"
   },
   {
    "label": "Digital wallets",
    "category": "online",
    "place": "wallet",
    "notes": "Apple Pay, Google Pay, Samsung Pay, Garmin Pay online or in-store"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2022-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "earn 5% back this quarter on up to $1,500 in purchases at Amazon and with Digital Wallets."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2023,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Walmart, Target, convenience stores, wholesale clubs, discount stores, supercenters not eligible"
   },
   {
    "label": "Drugstores",
    "category": "pharmacy",
    "place": "any",
    "notes": "stand-alone drug stores, pharmacies incl. inside retail stores, online pharmacies"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming",
    "notes": "e.g. Spotify, YouTube TV, Peacock, HBO Max; bundled/third-party-billed subscriptions may not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q1-2023-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "earn 5% back this quarter on up to $1,500 in purchases at Grocery Stores, Drugstores, and on select Streaming services."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2023,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "full-service restaurants, cafes, cafeterias, fast-food, restaurant delivery"
   },
   {
    "label": "Wholesale clubs",
    "category": "grocery",
    "place": "wholesale",
    "notes": "affiliated services (delivery, travel, cell phone) and stand-alone merchants inside clubs may not be eligible"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q2-2023-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "earn 5% back this quarter on up to $1,500 in purchases at Restaurants and Wholesale Clubs."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2023,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "stations affiliated with supermarkets, supercenters, wholesale clubs may not be eligible; public EV charging stations included"
   },
   {
    "label": "Digital wallets",
    "category": "online",
    "place": "wallet",
    "notes": "Apple Pay, Samsung Pay, Garmin Pay, in-store Google Pay"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q3-2023-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Gas Stations and on Digital Wallets."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2023,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "incl. digital downloads, Fresh, Prime subscriptions, third-party marketplace, Amazon Go"
   },
   {
    "label": "Target",
    "category": "grocery",
    "place": "target",
    "notes": "Target.com, app, in-store; stand-alone merchants inside Target may not be eligible"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2023-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Amazon.com and Target from 10/1/23"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2024,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "full-service restaurants, cafes, cafeterias, fast-food, restaurant delivery"
   },
   {
    "label": "Drugstores",
    "category": "pharmacy",
    "place": "any",
    "notes": "stand-alone drug stores, pharmacies, online pharmacies, some pharmacies inside retail stores"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q1-2024-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Restaurants and Drug Stores from 1/1/24"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2024,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "stations affiliated with supermarkets, supercenters, wholesale clubs may not be eligible; some parking garages may not be eligible"
   },
   {
    "label": "Home improvement stores",
    "category": "shopping",
    "place": "home"
   },
   {
    "label": "Public transit",
    "category": "transit",
    "place": "any"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q2-2024-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Gas Stations & Electric Vehicle Charging Stations, Home Improvement Stores, and Public Transit"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2024,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Target, convenience stores, wholesale clubs, discount stores not eligible"
   },
   {
    "label": "Walmart",
    "category": "grocery",
    "place": "walmart",
    "notes": "Walmart.com, app, Discount Stores, Supercenters, Neighborhood Markets, gas"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q3-2024-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Grocery Stores and Walmart from 7/1/24"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2024,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online",
    "notes": "Whole Foods Market not included"
   },
   {
    "label": "Target",
    "category": "grocery",
    "place": "target"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2024-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Amazon.com and Target."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2025,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any"
   },
   {
    "label": "Home improvement stores",
    "category": "shopping",
    "place": "home"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q1-2025-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Activate to earn 5% Cashback Bonus at Restaurants, Home Improvement Stores, and Select Streaming Services from 1/1/25"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2025,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "Walmart and Target not eligible; convenience and discount stores may not qualify"
   },
   {
    "label": "Wholesale clubs",
    "category": "grocery",
    "place": "wholesale",
    "notes": "affiliated services and stand-alone merchants may not be eligible"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q2-2025-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "Grocery Store – Grocery is always a useful category. Purchases include those made at supermarkets, meat lockers, bakeries"
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2025,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any"
   },
   {
    "label": "Public transit",
    "category": "transit",
    "place": "any",
    "notes": "local commuter bus, rail, ferry; taxi/rideshare/water transport not included"
   },
   {
    "label": "Utilities, internet & phone",
    "category": "utilities",
    "place": "any",
    "notes": "residential electricity, gas, water; internet/cable/satellite/phone when paid online or by phone; retail-store purchases do not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q3-2025-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Gas Stations, EV charging, Public Transit, and Utilities."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2025,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Drugstores",
    "category": "pharmacy",
    "place": "any"
   },
   {
    "label": "Amazon.com",
    "category": "online",
    "place": "online"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2025-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Drugstores and Amazon."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2026,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "All purchases made from Walmart or Target are not eligible; convenience and discount stores may not qualify"
   },
   {
    "label": "Wholesale clubs",
    "category": "grocery",
    "place": "wholesale"
   },
   {
    "label": "Streaming services",
    "category": "online",
    "place": "streaming",
    "notes": "add-ons/bundled/third-party-billed may not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q1-2026-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Grocery Stores, Wholesale Clubs, and select Streaming services."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2026,
  "period": 2,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "bakeries and restaurants inside/affiliated with another business may not qualify"
   },
   {
    "label": "Home improvement stores",
    "category": "shopping",
    "place": "home"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q2-2026-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases at Restaurants and Home Improvement Stores."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2026,
  "period": 3,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Gas stations & EV charging",
    "category": "fuel",
    "place": "any",
    "notes": "stations affiliated with supermarkets/supercenters/wholesale clubs may not be eligible"
   },
   {
    "label": "Transportation",
    "category": "transit",
    "place": "any",
    "notes": "airlines and local commuter passenger transport (bus, rail, ferry); car rental, cruise lines, taxi/rideshare, limousines, parking, tolls not included; third-party bookings may not "
   },
   {
    "label": "Drugstores",
    "category": "pharmacy",
    "place": "any",
    "notes": "pharmacies inside other retail stores may not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q3-2026-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases on Gas, Transportation, and Drugstores."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2026,
  "period": 4,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Utilities, internet & phone",
    "category": "utilities",
    "place": "any",
    "notes": "residential electricity, natural gas, water; internet/cable/satellite/phone when bought online or by phone; physical retail store purchases do not qualify; landlord/HOA-billed may "
   },
   {
    "label": "Restaurants",
    "category": "dining",
    "place": "any",
    "notes": "full-service, cafes, cafeterias, fast-food, caterers; restaurants inside hotels/retail or bakeries may not qualify"
   },
   {
    "label": "Live entertainment",
    "category": "entertainment",
    "place": "any",
    "notes": "first time Discover has offered this category; tickets at movie theaters, sports/theatrical/concert promoters, amusement parks, zoos, aquariums etc.; streaming/subscriptions exclud"
   }
  ],
  "status": "confirmed",
  "confidence": "secondary",
  "source_url": "https://www.doctorofcredit.com/q4-2026-5-quarterly-categories-activate-offers-suggestions-freedom-flex-discover-dividend-cash-more",
  "source_quote": "activate to earn 5% back this quarter on up to $1,500 in purchases on Utilities, Restaurants, and Entertainment."
 },
 {
  "card": "Discover|it Cash Back",
  "year": 2027,
  "period": 1,
  "rate": 5,
  "cap": "$1,500/qtr combined, then 1%",
  "activation_required": true,
  "activate_by": "",
  "categories": [
   {
    "label": "Grocery stores",
    "category": "grocery",
    "place": "supermarkets",
    "notes": "per release; AwardWallet: convenience stores, wholesale clubs, discount stores may not qualify"
   },
   {
    "label": "Home improvement stores",
    "category": "shopping",
    "place": "home"
   },
   {
    "label": "Department stores",
    "category": "shopping",
    "place": "department",
    "notes": "superstores incl. Target/Walmart, wholesale clubs, discount stores, electronics and specialty stores do not qualify"
   }
  ],
  "status": "confirmed",
  "confidence": "official",
  "source_url": "https://www.capitalone.com/about/newsroom/discover-reveals-5-percent-cash-back-categories-for-q1-2027/",
  "source_quote": "across Grocery Stores (excluding Walmart and Target), Home Improvement Stores, and Department Stores."
 }
];
