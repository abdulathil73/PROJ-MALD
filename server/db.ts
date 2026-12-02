import type pg from "pg";
import { ensureSchema, pool, withTransaction } from "./pg.js";

export type Godown = string;
export type Category = "Spices" | "Dry Fruits" | "Fruits" | "Vegetables" | "Other";

export interface Product {
  id: string;
  name: string;
  category: Category;
  unit: string;
  packingType?: string;
  packingTypes?: string[];
  buyPrice: number;
  sellPrice: number;
  isPerishable: boolean;
  expiryDays: number;
}

export interface Customer {
  id: string;
  name: string;
  address: string;
  phone: string;
  gstNo: string;
}

export interface Supplier {
  id: string;
  name: string;
  address: string;
  phone: string;
  gstNo: string;
}

export interface InvoiceItem {
  productId: string;
  godown: Godown;
  quantity: number;
  pricePerUnit: number; // rate
  gstPercent: number;
  subTotal: number;
  grandTotal: number;
  expiryDate?: string; // Calculated for perishable imports
  buyPrice?: number; // Buying rate / acquisition cost at time of sale
  deliveryStatus?: "delivered" | "not_delivered" | "";
}

export interface StockEntry {
  id: string;
  productId: string; // fallback
  godown: Godown;    // fallback
  type: "in" | "out";
  quantity: number;   // fallback
  pricePerUnit: number; // fallback
  date: string; // YYYY-MM-DD
  dueDate?: string; // Credit payment due date
  expiryDate?: string; // Calculated for perishable imports
  partner: string; // Supplier (in) or Customer (out)
  note: string;
  subType?: string; // quotation | billing | delivery_note | credit_note | purchase_order | grn | debit_note
  
  // Invoice details
  paymentType?: "cash" | "credit";
  partnerAddress?: string;
  partnerPhone?: string;
  partnerGST?: string;
  gstPercent?: number; // fallback
  subTotal?: number;
  grandTotal?: number;
  invoiceNo?: string;
  
  items?: InvoiceItem[];
  payments?: { method: "cash" | "card" | "transfer" | "credit"; amount: number }[];
  deliveryStatus?: "delivered" | "not_delivered" | "";
  godownDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  productDeliveryStatus?: Record<string, "delivered" | "not_delivered" | "">;
  billedInvoiceNo?: string;
  isBilled?: boolean;
}

export type VoucherType = "payment" | "receipt" | "contra" | "journal";

export interface Voucher {
  id: string;
  voucherNo: string;
  type: VoucherType;
  date: string; // YYYY-MM-DD
  debitAccount: string;
  creditAccount: string;
  amount: number;
  mode: "cash" | "bank" | "online" | "cheque" | "journal";
  referenceNo?: string;
  narration: string;
}

export interface SpoilageRecord {
  id: string;
  spoilageNo: string;
  productId: string;
  productName: string;
  godown: Godown;
  quantity: number;
  unit: string;
  unitCost: number;
  totalLoss: number;
  date: string;
  reason: string;
  loggedBy?: string;
  notes?: string;
}

export const ALL_GODOWNS: string[] = ["CGD", "CGP", "CGU", "CSD", "CSU"];

export function getGodownClimate(g: string): string {
  if (!g) return "Standard Storage (22°C)";
  const lower = String(g).toLowerCase();
  if (lower.includes("cold") || lower.includes("chilled") || lower.includes("refrigerat") || lower.includes("fruit") || lower.includes("perish")) {
    return "Refrigerated Cold Room (4°C)";
  }
  if (lower.includes("temp") || lower.includes("dry fruit") || lower.includes("cool")) {
    return "Temperate Storage (12°C)";
  }
  return "Spices & Standard Storage (22°C)";
}

const INITIAL_PRODUCTS: Product[] = [
  {
    "id": "p_user_11",
    "name": "COOKING OIL 18 LTR",
    "category": "Other",
    "unit": "NOS",
    "buyPrice": 280,
    "sellPrice": 320,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "18 LTR CAN",
    "packingTypes": [
      "18 LTR CAN"
    ],
    "packingPrices": {
      "18 LTR CAN": 320
    }
  },
  {
    "id": "p_user_12",
    "name": "HOT CHILLI LOCAL",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 45,
    "sellPrice": 60,
    "isPerishable": true,
    "expiryDays": 7,
    "packingType": "KG, 5KG BAG",
    "packingTypes": [
      "KG",
      "5KG BAG"
    ],
    "packingPrices": {
      "KG": 45,
      "5KG BAG": 200
    }
  },
  {
    "id": "p_user_13",
    "name": "EGG",
    "category": "Other",
    "unit": "TRAY",
    "buyPrice": 40,
    "sellPrice": 50,
    "isPerishable": true,
    "expiryDays": 21,
    "packingType": "TRAY, 360 TRAY CTN",
    "packingTypes": [
      "TRAY",
      "360 TRAY CTN"
    ],
    "packingPrices": {
      "TRAY": 40,
      "360 TRAY CTN": 450
    }
  },
  {
    "id": "p_user_14",
    "name": "GREEN CHILLY BOAT",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 35,
    "sellPrice": 48,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "KG, 10KG BOX",
    "packingTypes": [
      "KG",
      "10KG BOX"
    ],
    "packingPrices": {
      "KG": 35,
      "10KG BOX": 320
    }
  },
  {
    "id": "p_user_15",
    "name": "BATANA",
    "category": "Other",
    "unit": "kg",
    "buyPrice": 25,
    "sellPrice": 35,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "KG, 25KG BAG",
    "packingTypes": [
      "KG",
      "25KG BAG"
    ],
    "packingPrices": {
      "KG": 25,
      "25KG BAG": 580
    }
  },
  {
    "id": "p_user_16",
    "name": "BRINJAL BOAT",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 30,
    "sellPrice": 42,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "KG, 10KG BOX",
    "packingTypes": [
      "KG",
      "10KG BOX"
    ],
    "packingPrices": {
      "KG": 30,
      "10KG BOX": 280
    }
  },
  {
    "id": "p_user_17",
    "name": "WATERMELON",
    "category": "Fruits",
    "unit": "kg",
    "buyPrice": 18,
    "sellPrice": 28,
    "isPerishable": true,
    "expiryDays": 14,
    "packingType": "KG, 20KG BAG",
    "packingTypes": [
      "KG",
      "20KG BAG"
    ],
    "packingPrices": {
      "KG": 18,
      "20KG BAG": 320
    }
  },
  {
    "id": "p_user_18",
    "name": "BANANA",
    "category": "Fruits",
    "unit": "kg",
    "buyPrice": 22,
    "sellPrice": 32,
    "isPerishable": true,
    "expiryDays": 7,
    "packingType": "KG, 15KG BOX",
    "packingTypes": [
      "KG",
      "15KG BOX"
    ],
    "packingPrices": {
      "KG": 22,
      "15KG BOX": 300
    }
  },
  {
    "id": "p_user_19",
    "name": "PINEAPPLE",
    "category": "Fruits",
    "unit": "NOS",
    "buyPrice": 25,
    "sellPrice": 38,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "NOS, 6NOS BOX",
    "packingTypes": [
      "NOS",
      "6NOS BOX"
    ],
    "packingPrices": {
      "NOS": 25,
      "6NOS BOX": 140
    }
  },
  {
    "id": "p_user_20",
    "name": "TOMATO",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 28,
    "sellPrice": 40,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "KG, 13KG BOX",
    "packingTypes": [
      "KG",
      "13KG BOX"
    ],
    "packingPrices": {
      "KG": 28,
      "13KG BOX": 340
    }
  },
  {
    "id": "p_user_21",
    "name": "CABBAGE",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 15,
    "sellPrice": 25,
    "isPerishable": true,
    "expiryDays": 14,
    "packingType": "KG, 25KG BAG",
    "packingTypes": [
      "KG",
      "25KG BAG"
    ],
    "packingPrices": {
      "KG": 15,
      "25KG BAG": 340
    }
  },
  {
    "id": "p_user_22",
    "name": "POTATO",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 18,
    "sellPrice": 28,
    "isPerishable": true,
    "expiryDays": 30,
    "packingType": "KG, 25KG BAG",
    "packingTypes": [
      "KG",
      "25KG BAG"
    ],
    "packingPrices": {
      "KG": 18,
      "25KG BAG": 400
    }
  },
  {
    "id": "p_user_23",
    "name": "ONION",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 22,
    "sellPrice": 32,
    "isPerishable": true,
    "expiryDays": 30,
    "packingType": "KG, 25KG BAG",
    "packingTypes": [
      "KG",
      "25KG BAG"
    ],
    "packingPrices": {
      "KG": 22,
      "25KG BAG": 480
    }
  },
  {
    "id": "p_user_24",
    "name": "FRENCH FRIES4X2.5KG",
    "category": "Other",
    "unit": "kg",
    "buyPrice": 85,
    "sellPrice": 110,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "2.5KG, 10KG BOX",
    "packingTypes": [
      "2.5KG",
      "10KG BOX"
    ],
    "packingPrices": {
      "2.5KG": 85,
      "10KG BOX": 320
    }
  },
  {
    "id": "p_user_25",
    "name": "CHICKEN FRANKS(SAUSAGE)-24X340G",
    "category": "Other",
    "unit": "NOS",
    "buyPrice": 15.05,
    "sellPrice": 16.67,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "NOS, 24NOS CTN",
    "packingTypes": [
      "NOS",
      "24NOS CTN"
    ],
    "packingPrices": {
      "NOS": 15.05,
      "24NOS CTN": 350
    }
  },
  {
    "id": "p_user_26",
    "name": "BREAST CHICKEN 6X2KG",
    "category": "Other",
    "unit": "NOS",
    "buyPrice": 180,
    "sellPrice": 220,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "NOS, 6PKT CTN",
    "packingTypes": [
      "NOS",
      "6PKT CTN"
    ],
    "packingPrices": {
      "NOS": 180,
      "6PKT CTN": 1050
    }
  },
  {
    "id": "p_user_27",
    "name": "BAKED BEANS-FRESH-24X425G",
    "category": "Other",
    "unit": "TIN",
    "buyPrice": 16.2,
    "sellPrice": 18.52,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "TIN, 24TIN-CTN",
    "packingTypes": [
      "TIN",
      "24TIN-CTN"
    ],
    "packingPrices": {
      "TIN": 16.2,
      "24TIN-CTN": 370
    }
  },
  {
    "id": "p_user_28",
    "name": "CHILLI SAUCE-SAFA-4X5KG",
    "category": "Other",
    "unit": "NOS",
    "buyPrice": 95,
    "sellPrice": 120,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "NOS, 4X5KG CTN",
    "packingTypes": [
      "NOS",
      "4X5KG CTN"
    ],
    "packingPrices": {
      "NOS": 95,
      "4X5KG CTN": 360
    }
  },
  {
    "id": "p_user_29",
    "name": "COR.LEAVES",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 40,
    "sellPrice": 60,
    "isPerishable": true,
    "expiryDays": 5,
    "packingType": "100G, KG",
    "packingTypes": [
      "100G",
      "KG"
    ],
    "packingPrices": {
      "100G": 5,
      "KG": 40
    }
  },
  {
    "id": "p_user_30",
    "name": "TURMERIC POWDER-RANI-100X100G",
    "category": "Spices",
    "unit": "PKT",
    "buyPrice": 120,
    "sellPrice": 160,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "PKT, 100X100GPKT",
    "packingTypes": [
      "PKT",
      "100X100GPKT"
    ],
    "packingPrices": {
      "PKT": 15,
      "100X100GPKT": 1400
    }
  },
  {
    "id": "p_user_31",
    "name": "CUCUMBER BOAT",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 25,
    "sellPrice": 38,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "KG, 10KG BOX",
    "packingTypes": [
      "KG",
      "10KG BOX"
    ],
    "packingPrices": {
      "KG": 25,
      "10KG BOX": 230
    }
  },
  {
    "id": "p_user_32",
    "name": "LOCAL CUCUMBER",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 20,
    "sellPrice": 30,
    "isPerishable": true,
    "expiryDays": 10,
    "packingType": "KG, 10KG BAG",
    "packingTypes": [
      "KG",
      "10KG BAG"
    ],
    "packingPrices": {
      "KG": 20,
      "10KG BAG": 180
    }
  },
  {
    "id": "p_user_33",
    "name": "LOCAL LETTUCE",
    "category": "Vegetables",
    "unit": "kg",
    "buyPrice": 30,
    "sellPrice": 45,
    "isPerishable": true,
    "expiryDays": 7,
    "packingType": "KG, 5KG BAG",
    "packingTypes": [
      "KG",
      "5KG BAG"
    ],
    "packingPrices": {
      "KG": 30,
      "5KG BAG": 140
    }
  },
  {
    "id": "p_user_34",
    "name": "TOMATO PASTE-SAFA-24X400G",
    "category": "Other",
    "unit": "TIN",
    "buyPrice": 42,
    "sellPrice": 55,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "TIN, 24TIN CTN",
    "packingTypes": [
      "TIN",
      "24TIN CTN"
    ],
    "packingPrices": {
      "TIN": 42,
      "24TIN CTN": 950
    }
  },
  {
    "id": "p_user_35",
    "name": "ALU. CONT. 750ML",
    "category": "Other",
    "unit": "PKT",
    "buyPrice": 35,
    "sellPrice": 50,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "PKT 100 NOS, PKT 250 NOS",
    "packingTypes": [
      "PKT 100 NOS",
      "PKT 250 NOS"
    ],
    "packingPrices": {
      "PKT 100 NOS": 35,
      "PKT 250 NOS": 80
    }
  },
  {
    "id": "p_user_36",
    "name": "TUNA CHUNKS IN OIL",
    "category": "Other",
    "unit": "TIN",
    "buyPrice": 28,
    "sellPrice": 38,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "TIN, 48TIN CTN",
    "packingTypes": [
      "TIN",
      "48TIN CTN"
    ],
    "packingPrices": {
      "TIN": 28,
      "48TIN CTN": 1280
    }
  },
  {
    "id": "p_user_37",
    "name": "VANILLA SHAKE POWDER",
    "category": "Other",
    "unit": "PKT",
    "buyPrice": 65,
    "sellPrice": 85,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "PKT, 12PKT CTN",
    "packingTypes": [
      "PKT",
      "12PKT CTN"
    ],
    "packingPrices": {
      "PKT": 65,
      "12PKT CTN": 720
    }
  },
  {
    "id": "p_user_39",
    "name": "SUGAR KG",
    "category": "Other",
    "unit": "kg",
    "buyPrice": 16,
    "sellPrice": 22,
    "isPerishable": false,
    "expiryDays": 180,
    "packingType": "KG, 50KG BAG",
    "packingTypes": [
      "KG",
      "50KG BAG"
    ],
    "packingPrices": {
      "KG": 16,
      "50KG BAG": 750
    }
  }
];

const INITIAL_CUSTOMERS: Customer[] = [
  {
    "id": "c1",
    "name": "Taj Hotel Spices",
    "phone": "+91 9876543210",
    "gstNo": "27AAACT1234A1Z1",
    "address": "Mumbai, Maharashtra"
  },
  {
    "id": "c2",
    "name": "Royal Maldives Imports",
    "phone": "+960 7712345",
    "gstNo": "1029384756",
    "address": "Male, Maldives"
  },
  {
    "id": "c3",
    "name": "Global Produce LLC",
    "phone": "+971 4 1234567",
    "gstNo": "AE987654321",
    "address": "Dubai, UAE"
  }
];

const INITIAL_SUPPLIERS: Supplier[] = [
  {
    "id": "s_kerala_growers",
    "name": "Kerala Spice Growers",
    "phone": "+91 9847012345",
    "gstNo": "32AAAAA9999A1Z1",
    "address": "Idukki, Kerala"
  },
  {
    "id": "s1",
    "name": "Kashmir Spice Producers",
    "phone": "+91 9906123456",
    "gstNo": "01AAAAA0000A1Z5",
    "address": "Srinagar, J&K"
  },
  {
    "id": "s2",
    "name": "Kerala Cardamom Estates",
    "phone": "+91 9447123456",
    "gstNo": "32BBBBB1111B1Z2",
    "address": "Idukki, Kerala"
  },
  {
    "id": "s3",
    "name": "California Nut Traders",
    "phone": "+1 555 0192834",
    "gstNo": "US98765432",
    "address": "California, USA"
  }
];

const INITIAL_ENTRIES: StockEntry[] = [
  {
    "id": "e_user_14",
    "productId": "p_user_14",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 200,
    "pricePerUnit": 35,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for GREEN CHILLY BOAT",
    "invoiceNo": "GRN-2026-104",
    "subTotal": 7000,
    "grandTotal": 7000,
    "items": [
      {
        "productId": "p_user_14",
        "godown": "CGP GODOWN",
        "quantity": 200,
        "pricePerUnit": 35,
        "gstPercent": 0,
        "subTotal": 7000,
        "grandTotal": 7000
      }
    ]
  },
  {
    "id": "e_user_15",
    "productId": "p_user_15",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 225,
    "pricePerUnit": 25,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BATANA",
    "invoiceNo": "GRN-2026-105",
    "subTotal": 5625,
    "grandTotal": 5625,
    "items": [
      {
        "productId": "p_user_15",
        "godown": "CGP GODOWN",
        "quantity": 225,
        "pricePerUnit": 25,
        "gstPercent": 0,
        "subTotal": 5625,
        "grandTotal": 5625
      }
    ]
  },
  {
    "id": "e_user_16",
    "productId": "p_user_16",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 250,
    "pricePerUnit": 30,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BRINJAL BOAT",
    "invoiceNo": "GRN-2026-106",
    "subTotal": 7500,
    "grandTotal": 7500,
    "items": [
      {
        "productId": "p_user_16",
        "godown": "CGP GODOWN",
        "quantity": 250,
        "pricePerUnit": 30,
        "gstPercent": 0,
        "subTotal": 7500,
        "grandTotal": 7500
      }
    ]
  },
  {
    "id": "e_user_17",
    "productId": "p_user_17",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 275,
    "pricePerUnit": 18,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for WATERMELON",
    "invoiceNo": "GRN-2026-107",
    "subTotal": 4950,
    "grandTotal": 4950,
    "items": [
      {
        "productId": "p_user_17",
        "godown": "CGP GODOWN",
        "quantity": 275,
        "pricePerUnit": 18,
        "gstPercent": 0,
        "subTotal": 4950,
        "grandTotal": 4950
      }
    ]
  },
  {
    "id": "e_user_18",
    "productId": "p_user_18",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 300,
    "pricePerUnit": 22,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BANANA",
    "invoiceNo": "GRN-2026-108",
    "subTotal": 6600,
    "grandTotal": 6600,
    "items": [
      {
        "productId": "p_user_18",
        "godown": "CGP GODOWN",
        "quantity": 300,
        "pricePerUnit": 22,
        "gstPercent": 0,
        "subTotal": 6600,
        "grandTotal": 6600
      }
    ]
  },
  {
    "id": "e_user_19",
    "productId": "p_user_19",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 325,
    "pricePerUnit": 25,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for PINEAPPLE",
    "invoiceNo": "GRN-2026-109",
    "subTotal": 8125,
    "grandTotal": 8125,
    "items": [
      {
        "productId": "p_user_19",
        "godown": "CGP GODOWN",
        "quantity": 325,
        "pricePerUnit": 25,
        "gstPercent": 0,
        "subTotal": 8125,
        "grandTotal": 8125
      }
    ]
  },
  {
    "id": "e_user_20",
    "productId": "p_user_20",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 350,
    "pricePerUnit": 28,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for TOMATO",
    "invoiceNo": "GRN-2026-110",
    "subTotal": 9800,
    "grandTotal": 9800,
    "items": [
      {
        "productId": "p_user_20",
        "godown": "CGP GODOWN",
        "quantity": 350,
        "pricePerUnit": 28,
        "gstPercent": 0,
        "subTotal": 9800,
        "grandTotal": 9800
      }
    ]
  },
  {
    "id": "e_user_21",
    "productId": "p_user_21",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 375,
    "pricePerUnit": 15,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for CABBAGE",
    "invoiceNo": "GRN-2026-111",
    "subTotal": 5625,
    "grandTotal": 5625,
    "items": [
      {
        "productId": "p_user_21",
        "godown": "CGP GODOWN",
        "quantity": 375,
        "pricePerUnit": 15,
        "gstPercent": 0,
        "subTotal": 5625,
        "grandTotal": 5625
      }
    ]
  },
  {
    "id": "e_user_22",
    "productId": "p_user_22",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 400,
    "pricePerUnit": 18,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for POTATO",
    "invoiceNo": "GRN-2026-112",
    "subTotal": 7200,
    "grandTotal": 7200,
    "items": [
      {
        "productId": "p_user_22",
        "godown": "CGP GODOWN",
        "quantity": 400,
        "pricePerUnit": 18,
        "gstPercent": 0,
        "subTotal": 7200,
        "grandTotal": 7200
      }
    ]
  },
  {
    "id": "e_user_23",
    "productId": "p_user_23",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 425,
    "pricePerUnit": 22,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for ONION",
    "invoiceNo": "GRN-2026-113",
    "subTotal": 9350,
    "grandTotal": 9350,
    "items": [
      {
        "productId": "p_user_23",
        "godown": "CGP GODOWN",
        "quantity": 425,
        "pricePerUnit": 22,
        "gstPercent": 0,
        "subTotal": 9350,
        "grandTotal": 9350
      }
    ]
  },
  {
    "id": "e_user_24",
    "productId": "p_user_24",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 450,
    "pricePerUnit": 85,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for FRENCH FRIES4X2.5KG",
    "invoiceNo": "GRN-2026-114",
    "subTotal": 38250,
    "grandTotal": 38250,
    "items": [
      {
        "productId": "p_user_24",
        "godown": "CGP GODOWN",
        "quantity": 450,
        "pricePerUnit": 85,
        "gstPercent": 0,
        "subTotal": 38250,
        "grandTotal": 38250
      }
    ]
  },
  {
    "id": "e_user_25",
    "productId": "p_user_25",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 475,
    "pricePerUnit": 15.05,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for CHICKEN FRANKS(SAUSAGE)-24X340G",
    "invoiceNo": "GRN-2026-115",
    "subTotal": 7148.75,
    "grandTotal": 7148.75,
    "items": [
      {
        "productId": "p_user_25",
        "godown": "CGP GODOWN",
        "quantity": 475,
        "pricePerUnit": 15.05,
        "gstPercent": 0,
        "subTotal": 7148.75,
        "grandTotal": 7148.75
      }
    ]
  },
  {
    "id": "e_user_26",
    "productId": "p_user_26",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 500,
    "pricePerUnit": 180,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BREAST CHICKEN 6X2KG",
    "invoiceNo": "GRN-2026-116",
    "subTotal": 90000,
    "grandTotal": 90000,
    "items": [
      {
        "productId": "p_user_26",
        "godown": "CGP GODOWN",
        "quantity": 500,
        "pricePerUnit": 180,
        "gstPercent": 0,
        "subTotal": 90000,
        "grandTotal": 90000
      }
    ]
  },
  {
    "id": "e_user_27",
    "productId": "p_user_27",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 525,
    "pricePerUnit": 16.2,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BAKED BEANS-FRESH-24X425G",
    "invoiceNo": "GRN-2026-117",
    "subTotal": 8505,
    "grandTotal": 8505,
    "items": [
      {
        "productId": "p_user_27",
        "godown": "CGP GODOWN",
        "quantity": 525,
        "pricePerUnit": 16.2,
        "gstPercent": 0,
        "subTotal": 8505,
        "grandTotal": 8505
      }
    ]
  },
  {
    "id": "e_user_28",
    "productId": "p_user_28",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 550,
    "pricePerUnit": 95,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for CHILLI SAUCE-SAFA-4X5KG",
    "invoiceNo": "GRN-2026-118",
    "subTotal": 52250,
    "grandTotal": 52250,
    "items": [
      {
        "productId": "p_user_28",
        "godown": "CGP GODOWN",
        "quantity": 550,
        "pricePerUnit": 95,
        "gstPercent": 0,
        "subTotal": 52250,
        "grandTotal": 52250
      }
    ]
  },
  {
    "id": "e_user_29",
    "productId": "p_user_29",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 575,
    "pricePerUnit": 40,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for COR.LEAVES",
    "invoiceNo": "GRN-2026-119",
    "subTotal": 23000,
    "grandTotal": 23000,
    "items": [
      {
        "productId": "p_user_29",
        "godown": "CGP GODOWN",
        "quantity": 575,
        "pricePerUnit": 40,
        "gstPercent": 0,
        "subTotal": 23000,
        "grandTotal": 23000
      }
    ]
  },
  {
    "id": "e_user_30",
    "productId": "p_user_30",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 600,
    "pricePerUnit": 120,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for TURMERIC POWDER-RANI-100X100G",
    "invoiceNo": "GRN-2026-120",
    "subTotal": 72000,
    "grandTotal": 72000,
    "items": [
      {
        "productId": "p_user_30",
        "godown": "CGP GODOWN",
        "quantity": 600,
        "pricePerUnit": 120,
        "gstPercent": 0,
        "subTotal": 72000,
        "grandTotal": 72000
      }
    ]
  },
  {
    "id": "e_user_31",
    "productId": "p_user_31",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 625,
    "pricePerUnit": 25,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for CUCUMBER BOAT",
    "invoiceNo": "GRN-2026-121",
    "subTotal": 15625,
    "grandTotal": 15625,
    "items": [
      {
        "productId": "p_user_31",
        "godown": "CGP GODOWN",
        "quantity": 625,
        "pricePerUnit": 25,
        "gstPercent": 0,
        "subTotal": 15625,
        "grandTotal": 15625
      }
    ]
  },
  {
    "id": "e_user_32",
    "productId": "p_user_32",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 650,
    "pricePerUnit": 20,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for LOCAL CUCUMBER",
    "invoiceNo": "GRN-2026-122",
    "subTotal": 13000,
    "grandTotal": 13000,
    "items": [
      {
        "productId": "p_user_32",
        "godown": "CGP GODOWN",
        "quantity": 650,
        "pricePerUnit": 20,
        "gstPercent": 0,
        "subTotal": 13000,
        "grandTotal": 13000
      }
    ]
  },
  {
    "id": "e_user_33",
    "productId": "p_user_33",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 675,
    "pricePerUnit": 30,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for LOCAL LETTUCE",
    "invoiceNo": "GRN-2026-123",
    "subTotal": 20250,
    "grandTotal": 20250,
    "items": [
      {
        "productId": "p_user_33",
        "godown": "CGP GODOWN",
        "quantity": 675,
        "pricePerUnit": 30,
        "gstPercent": 0,
        "subTotal": 20250,
        "grandTotal": 20250
      }
    ]
  },
  {
    "id": "e_user_34",
    "productId": "p_user_34",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 700,
    "pricePerUnit": 42,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for TOMATO PASTE-SAFA-24X400G",
    "invoiceNo": "GRN-2026-124",
    "subTotal": 29400,
    "grandTotal": 29400,
    "items": [
      {
        "productId": "p_user_34",
        "godown": "CGP GODOWN",
        "quantity": 700,
        "pricePerUnit": 42,
        "gstPercent": 0,
        "subTotal": 29400,
        "grandTotal": 29400
      }
    ]
  },
  {
    "id": "e_user_35",
    "productId": "p_user_35",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 725,
    "pricePerUnit": 35,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for ALU. CONT. 750ML",
    "invoiceNo": "GRN-2026-125",
    "subTotal": 25375,
    "grandTotal": 25375,
    "items": [
      {
        "productId": "p_user_35",
        "godown": "CGP GODOWN",
        "quantity": 725,
        "pricePerUnit": 35,
        "gstPercent": 0,
        "subTotal": 25375,
        "grandTotal": 25375
      }
    ]
  },
  {
    "id": "e_user_36",
    "productId": "p_user_36",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 750,
    "pricePerUnit": 28,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for TUNA CHUNKS IN OIL",
    "invoiceNo": "GRN-2026-126",
    "subTotal": 21000,
    "grandTotal": 21000,
    "items": [
      {
        "productId": "p_user_36",
        "godown": "CGP GODOWN",
        "quantity": 750,
        "pricePerUnit": 28,
        "gstPercent": 0,
        "subTotal": 21000,
        "grandTotal": 21000
      }
    ]
  },
  {
    "id": "e_user_37",
    "productId": "p_user_37",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 775,
    "pricePerUnit": 65,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for VANILLA SHAKE POWDER",
    "invoiceNo": "GRN-2026-127",
    "subTotal": 50375,
    "grandTotal": 50375,
    "items": [
      {
        "productId": "p_user_37",
        "godown": "CGP GODOWN",
        "quantity": 775,
        "pricePerUnit": 65,
        "gstPercent": 0,
        "subTotal": 50375,
        "grandTotal": 50375
      }
    ]
  },
  {
    "id": "e_user_38",
    "productId": "p_user_38",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 800,
    "pricePerUnit": 32,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for BEANS",
    "invoiceNo": "GRN-2026-128",
    "subTotal": 25600,
    "grandTotal": 25600,
    "items": [
      {
        "productId": "p_user_38",
        "godown": "CGP GODOWN",
        "quantity": 800,
        "pricePerUnit": 32,
        "gstPercent": 0,
        "subTotal": 25600,
        "grandTotal": 25600
      }
    ]
  },
  {
    "id": "e_user_39",
    "productId": "p_user_39",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 825,
    "pricePerUnit": 16,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for SUGAR KG",
    "invoiceNo": "GRN-2026-129",
    "subTotal": 13200,
    "grandTotal": 13200,
    "items": [
      {
        "productId": "p_user_39",
        "godown": "CGP GODOWN",
        "quantity": 825,
        "pricePerUnit": 16,
        "gstPercent": 0,
        "subTotal": 13200,
        "grandTotal": 13200
      }
    ]
  },
  {
    "id": "e_user_40",
    "productId": "p_user_40",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 850,
    "pricePerUnit": 75,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for COCONUT POWDER-ROYAL-12X1KG",
    "invoiceNo": "GRN-2026-130",
    "subTotal": 63750,
    "grandTotal": 63750,
    "items": [
      {
        "productId": "p_user_40",
        "godown": "CGP GODOWN",
        "quantity": 850,
        "pricePerUnit": 75,
        "gstPercent": 0,
        "subTotal": 63750,
        "grandTotal": 63750
      }
    ]
  },
  {
    "id": "e_user_41",
    "productId": "p_user_41",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 875,
    "pricePerUnit": 24,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for FULL CREAM MILK-PROMES-12X1LTR",
    "invoiceNo": "GRN-2026-131",
    "subTotal": 21000,
    "grandTotal": 21000,
    "items": [
      {
        "productId": "p_user_41",
        "godown": "CGP GODOWN",
        "quantity": 875,
        "pricePerUnit": 24,
        "gstPercent": 0,
        "subTotal": 21000,
        "grandTotal": 21000
      }
    ]
  },
  {
    "id": "e_user_42",
    "productId": "p_user_42",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 900,
    "pricePerUnit": 16.35,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for CASHEW",
    "invoiceNo": "GRN-2026-132",
    "subTotal": 14715.000000000002,
    "grandTotal": 14715.000000000002,
    "items": [
      {
        "productId": "p_user_42",
        "godown": "CGP GODOWN",
        "quantity": 900,
        "pricePerUnit": 16.35,
        "gstPercent": 0,
        "subTotal": 14715.000000000002,
        "grandTotal": 14715.000000000002
      }
    ]
  },
  {
    "id": "e_user_43",
    "productId": "p_user_43",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 925,
    "pricePerUnit": 12,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for LOCAL LETTUCE-BAG",
    "invoiceNo": "GRN-2026-133",
    "subTotal": 11100,
    "grandTotal": 11100,
    "items": [
      {
        "productId": "p_user_43",
        "godown": "CGP GODOWN",
        "quantity": 925,
        "pricePerUnit": 12,
        "gstPercent": 0,
        "subTotal": 11100,
        "grandTotal": 11100
      }
    ]
  },
  {
    "id": "e_user_44",
    "productId": "p_user_44",
    "godown": "CGP GODOWN",
    "type": "in",
    "quantity": 950,
    "pricePerUnit": 154.2,
    "date": "2026-09-20",
    "partner": "Global Produce LLC",
    "note": "Stock inward for pista",
    "invoiceNo": "GRN-2026-134",
    "subTotal": 146490,
    "grandTotal": 146490,
    "items": [
      {
        "productId": "p_user_44",
        "godown": "CGP GODOWN",
        "quantity": 950,
        "pricePerUnit": 154.2,
        "gstPercent": 0,
        "subTotal": 146490,
        "grandTotal": 146490
      }
    ]
  }
];

const INITIAL_VOUCHERS: Voucher[] = [];

const PRODUCT_KNOWN_KEYS = new Set([
  "id",
  "name",
  "category",
  "unit",
  "packingType",
  "packingTypes",
  "packingPrices",
  "buyPrice",
  "sellPrice",
  "isPerishable",
  "expiryDays",
  "gstPercent",
  "godownStocks",
  "stock",
]);

const CUSTOMER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
  "creditLimitDays",
  "creditLimitAmount",
]);

const SUPPLIER_KNOWN_KEYS = new Set([
  "id",
  "name",
  "address",
  "phone",
  "gstNo",
  "email",
]);

const ENTRY_KNOWN_KEYS = new Set([
  "id",
  "productId",
  "godown",
  "type",
  "quantity",
  "pricePerUnit",
  "date",
  "dueDate",
  "expiryDate",
  "partner",
  "note",
  "subType",
  "paymentType",
  "partnerAddress",
  "partnerPhone",
  "partnerGST",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "invoiceNo",
  "deliveryStatus",
  "godownDeliveryStatus",
  "productDeliveryStatus",
  "billedInvoiceNo",
  "isBilled",
  "paidAmount",
  "isPaid",
  "items",
  "payments",
]);

const ITEM_KNOWN_KEYS = new Set([
  "productId",
  "godown",
  "quantity",
  "pricePerUnit",
  "gstPercent",
  "subTotal",
  "grandTotal",
  "expiryDate",
  "buyPrice",
  "deliveryStatus",
]);

const VOUCHER_KNOWN_KEYS = new Set([
  "id",
  "voucherNo",
  "type",
  "date",
  "debitAccount",
  "creditAccount",
  "amount",
  "mode",
  "referenceNo",
  "narration",
]);

const SPOILAGE_KNOWN_KEYS = new Set([
  "id",
  "spoilageNo",
  "productId",
  "productName",
  "godown",
  "quantity",
  "unit",
  "unitCost",
  "totalLoss",
  "date",
  "reason",
  "loggedBy",
  "notes",
]);

function pickExtra(obj: Record<string, any>, known: Set<string>): Record<string, any> {
  const extra: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!known.has(k) && v !== undefined) {
      extra[k] = v;
    }
  }
  return extra;
}

function rowToProduct(r: any): Product {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const prod: any = {
    ...extra,
    id: r.id,
    name: r.name,
    category: r.category,
    unit: r.unit,
    packingType: r.packing_type || "",
    packingTypes: Array.isArray(r.packing_types) ? r.packing_types : [],
    packingPrices: r.packing_prices && typeof r.packing_prices === "object" ? r.packing_prices : {},
    buyPrice: Number(r.buy_price || 0),
    sellPrice: Number(r.sell_price || 0),
    isPerishable: Boolean(r.is_perishable),
    expiryDays: Number(r.expiry_days || 0),
  };
  if (r.gst_percent !== null && r.gst_percent !== undefined) prod.gstPercent = Number(r.gst_percent);
  if (r.godown_stocks && typeof r.godown_stocks === "object" && Object.keys(r.godown_stocks).length > 0) {
    prod.godownStocks = r.godown_stocks;
  }
  if (r.stock !== null && r.stock !== undefined) prod.stock = Number(r.stock);
  return prod;
}

function rowToCustomer(r: any): Customer & Record<string, any> {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    name: r.name,
    address: r.address,
    phone: r.phone,
    gstNo: r.gst_no,
    ...(r.email ? { email: r.email } : {}),
    ...(r.credit_limit_days ? { creditLimitDays: Number(r.credit_limit_days) } : {}),
    ...(r.credit_limit_amount ? { creditLimitAmount: Number(r.credit_limit_amount) } : {}),
  };
}

function rowToSupplier(r: any): Supplier & Record<string, any> {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    name: r.name,
    address: r.address,
    phone: r.phone,
    gstNo: r.gst_no,
    ...(r.email ? { email: r.email } : {}),
  };
}

function rowToItem(r: any): InvoiceItem {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    productId: r.product_id,
    godown: r.godown,
    quantity: Number(r.quantity || 0),
    pricePerUnit: Number(r.price_per_unit || 0),
    gstPercent: Number(r.gst_percent || 0),
    subTotal: Number(r.sub_total || 0),
    grandTotal: Number(r.grand_total || 0),
    ...(r.expiry_date ? { expiryDate: r.expiry_date } : {}),
    ...(r.buy_price !== null && r.buy_price !== undefined ? { buyPrice: Number(r.buy_price) } : {}),
    ...(r.delivery_status ? { deliveryStatus: r.delivery_status } : {}),
  };
}

function rowToEntry(r: any, items: InvoiceItem[], payments: { method: "cash" | "card" | "transfer" | "credit"; amount: number }[]): StockEntry {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  const entry: any = {
    ...extra,
    id: r.id,
    productId: r.product_id,
    godown: r.godown,
    type: r.type,
    quantity: Number(r.quantity || 0),
    pricePerUnit: Number(r.price_per_unit || 0),
    date: r.date,
    partner: r.partner,
    note: r.note || "",
    paymentType: r.payment_type || "cash",
    partnerAddress: r.partner_address || "",
    partnerPhone: r.partner_phone || "",
    partnerGST: r.partner_gst || "",
    gstPercent: Number(r.gst_percent || 0),
    subTotal: Number(r.sub_total || 0),
    grandTotal: Number(r.grand_total || 0),
    deliveryStatus: r.delivery_status || "not_delivered",
    godownDeliveryStatus: r.godown_delivery_status || {},
    productDeliveryStatus: r.product_delivery_status || {},
    items,
  };
  if (r.due_date) entry.dueDate = r.due_date;
  if (r.expiry_date) entry.expiryDate = r.expiry_date;
  if (r.sub_type) entry.subType = r.sub_type;
  if (r.invoice_no) entry.invoiceNo = r.invoice_no;
  if (r.billed_invoice_no) entry.billedInvoiceNo = r.billed_invoice_no;
  if (r.is_billed !== null && r.is_billed !== undefined) entry.isBilled = Boolean(r.is_billed);
  if (r.paid_amount) entry.paidAmount = Number(r.paid_amount);
  if (r.is_paid) entry.isPaid = Boolean(r.is_paid);
  if (payments.length > 0) entry.payments = payments;
  return entry;
}

function rowToVoucher(r: any): Voucher {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    voucherNo: r.voucher_no,
    type: r.type,
    date: r.date,
    debitAccount: r.debit_account,
    creditAccount: r.credit_account,
    amount: Number(r.amount || 0),
    mode: r.mode,
    referenceNo: r.reference_no || "",
    narration: r.narration || "",
  };
}

function rowToSpoilage(r: any): SpoilageRecord {
  const extra = r.extra && typeof r.extra === "object" ? r.extra : {};
  return {
    ...extra,
    id: r.id,
    spoilageNo: r.spoilage_no,
    productId: r.product_id,
    productName: r.product_name,
    godown: r.godown,
    quantity: Number(r.quantity || 0),
    unit: r.unit,
    unitCost: Number(r.unit_cost || 0),
    totalLoss: Number(r.total_loss || 0),
    date: r.date,
    reason: r.reason,
    ...(r.logged_by ? { loggedBy: r.logged_by } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
  };
}

export function computeStockFromEntries(entries: StockEntry[], productId: string, godown?: Godown): number {
  let total = 0;
  for (const e of entries) {
    if (e.subType === "quotation" || e.subType === "purchase_order") continue;
    const isGRN = e.subType === "grn" || e.subType === "purchase-grn" || e.subType === "purchase_grn";
    const isDN = e.subType === "delivery_note" || e.subType === "sales-delivery";
    const coeff = e.type === "in" ? 1 : -1;

    if (e.items && e.items.length > 0) {
      for (const item of e.items) {
        if (item.productId === productId && (!godown || item.godown === godown)) {
          if (isGRN || isDN) {
            const itemDelivered = item.deliveryStatus === "delivered" || (!item.deliveryStatus && e.deliveryStatus === "delivered");
            if (!itemDelivered) continue;
          }
          total += item.quantity * coeff;
        }
      }
    } else if (e.productId === productId && (!godown || e.godown === godown)) {
      if ((isGRN || isDN) && e.deliveryStatus !== "delivered") continue;
      total += (e.quantity || 0) * coeff;
    }
  }
  return total;
}

type QueryRunner = pg.Pool | pg.PoolClient;

async function fetchEntriesWithChildren(dbClient: QueryRunner): Promise<StockEntry[]> {
  const [entryRes, itemRes, payRes] = await Promise.all([
    dbClient.query(`SELECT * FROM stock_entries ORDER BY seq_order ASC`),
    dbClient.query(`SELECT * FROM invoice_items ORDER BY id ASC`),
    dbClient.query(`SELECT * FROM entry_payments ORDER BY id ASC`),
  ]);

  const itemsByEntry = new Map<string, InvoiceItem[]>();
  for (const r of itemRes.rows) {
    const list = itemsByEntry.get(r.entry_id) || [];
    list.push(rowToItem(r));
    itemsByEntry.set(r.entry_id, list);
  }

  const paysByEntry = new Map<string, { method: "cash" | "card" | "transfer" | "credit"; amount: number }[]>();
  for (const r of payRes.rows) {
    const list = paysByEntry.get(r.entry_id) || [];
    list.push({ method: r.method, amount: Number(r.amount || 0) });
    paysByEntry.set(r.entry_id, list);
  }

  return entryRes.rows.map((r) =>
    rowToEntry(r, itemsByEntry.get(r.id) || [], paysByEntry.get(r.id) || [])
  );
}

async function insertEntryRow(client: pg.PoolClient, entry: StockEntry): Promise<void> {
  await client.query(
    `INSERT INTO stock_entries (
      id, product_id, godown, type, quantity, price_per_unit, date, due_date, expiry_date,
      partner, note, sub_type, payment_type, partner_address, partner_phone, partner_gst,
      gst_percent, sub_total, grand_total, invoice_no, delivery_status,
      godown_delivery_status, product_delivery_status, billed_invoice_no, is_billed,
      paid_amount, is_paid, extra
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
    )`,
    [
      entry.id,
      entry.productId || "",
      entry.godown || "",
      entry.type,
      Number(entry.quantity || 0),
      Number(entry.pricePerUnit || 0),
      entry.date,
      entry.dueDate || null,
      entry.expiryDate || null,
      entry.partner || "",
      entry.note || "",
      entry.subType || null,
      entry.paymentType || "cash",
      entry.partnerAddress || "",
      entry.partnerPhone || "",
      entry.partnerGST || "",
      Number(entry.gstPercent || 0),
      Number(entry.subTotal || 0),
      Number(entry.grandTotal || 0),
      entry.invoiceNo || null,
      entry.deliveryStatus || "not_delivered",
      JSON.stringify(entry.godownDeliveryStatus || {}),
      JSON.stringify(entry.productDeliveryStatus || {}),
      entry.billedInvoiceNo || null,
      entry.isBilled !== undefined ? Boolean(entry.isBilled) : null,
      Number((entry as any).paidAmount || 0),
      Boolean((entry as any).isPaid),
      JSON.stringify(pickExtra(entry as any, ENTRY_KNOWN_KEYS)),
    ]
  );

  for (const item of entry.items || []) {
    await client.query(
      `INSERT INTO invoice_items (
        entry_id, product_id, godown, quantity, price_per_unit, gst_percent,
        sub_total, grand_total, expiry_date, buy_price, delivery_status, extra
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        entry.id,
        item.productId || "",
        item.godown || "",
        Number(item.quantity || 0),
        Number(item.pricePerUnit || 0),
        Number(item.gstPercent || 0),
        Number(item.subTotal || 0),
        Number(item.grandTotal || 0),
        item.expiryDate || null,
        item.buyPrice !== undefined && item.buyPrice !== null ? Number(item.buyPrice) : null,
        item.deliveryStatus || "",
        JSON.stringify(pickExtra(item as any, ITEM_KNOWN_KEYS)),
      ]
    );
  }

  for (const pay of entry.payments || []) {
    await client.query(
      `INSERT INTO entry_payments (entry_id, method, amount) VALUES ($1,$2,$3)`,
      [entry.id, pay.method, Number(pay.amount || 0)]
    );
  }
}

export class Database {
  static async init(): Promise<void> {
    await ensureSchema();
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM products) AS p_cnt,
        (SELECT COUNT(*)::int FROM deleted_products) AS d_cnt,
        (SELECT COUNT(*)::int FROM stock_entries) AS e_cnt
    `);
    const counts = rows[0];
    if (counts.p_cnt === 0 && counts.d_cnt === 0 && counts.e_cnt === 0) {
      await withTransaction(async (client) => {
        for (const p of INITIAL_PRODUCTS) {
          await this.upsertProductWithClient(client, p);
        }
        for (const c of INITIAL_CUSTOMERS) {
          await client.query(
            `INSERT INTO customers (id, name, address, phone, gst_no) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
            [c.id, c.name, c.address, c.phone, c.gstNo]
          );
        }
        for (const s of INITIAL_SUPPLIERS) {
          await client.query(
            `INSERT INTO suppliers (id, name, address, phone, gst_no) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
            [s.id, s.name, s.address, s.phone, s.gstNo]
          );
        }
        for (const e of INITIAL_ENTRIES) {
          await insertEntryRow(client, e);
        }
        for (const v of INITIAL_VOUCHERS) {
          await client.query(
            `INSERT INTO vouchers (id, voucher_no, type, date, debit_account, credit_account, amount, mode, reference_no, narration)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
            [v.id, v.voucherNo, v.type, v.date, v.debitAccount, v.creditAccount, v.amount, v.mode, v.referenceNo || "", v.narration]
          );
        }
      });
    }
  }

  static async healthCheck(): Promise<boolean> {
    await pool.query("SELECT 1");
    return true;
  }

  private static async upsertProductWithClient(
    client: QueryRunner,
    productData: Partial<Product> & Record<string, any>
  ): Promise<Product> {
    const existingRes = productData.id
      ? await client.query(`SELECT * FROM products WHERE id = $1`, [productData.id])
      : await client.query(`SELECT * FROM products WHERE LOWER(name) = LOWER($1)`, [productData.name]);

    if (existingRes.rows.length > 0) {
      const existing = rowToProduct(existingRes.rows[0]);
      const merged: any = { ...existing, ...productData };
      await client.query(
        `UPDATE products SET
          name = $2, category = $3, unit = $4, packing_type = $5,
          packing_types = $6, packing_prices = $7, buy_price = $8, sell_price = $9,
          is_perishable = $10, expiry_days = $11, gst_percent = $12,
          godown_stocks = $13, stock = $14, extra = $15
        WHERE id = $1`,
        [
          existing.id,
          merged.name,
          merged.category || "Other",
          merged.unit || "kg",
          merged.packingType || "",
          JSON.stringify(merged.packingTypes || []),
          JSON.stringify(merged.packingPrices || {}),
          Number(merged.buyPrice || 0),
          Number(merged.sellPrice || 0),
          Boolean(merged.isPerishable),
          Number(merged.expiryDays || 0),
          merged.gstPercent !== undefined ? Number(merged.gstPercent) : null,
          JSON.stringify(merged.godownStocks || {}),
          merged.stock !== undefined ? Number(merged.stock) : null,
          JSON.stringify(pickExtra(merged, PRODUCT_KNOWN_KEYS)),
        ]
      );
      return merged;
    }

    const { rows: cntRows } = await client.query(`SELECT COUNT(*)::int AS cnt FROM products`);
    const newProduct: any = {
      id: "p" + (cntRows[0].cnt + 1) + "_" + Math.random().toString(36).substring(2, 5),
      isPerishable: false,
      expiryDays: 0,
      buyPrice: 0,
      sellPrice: 0,
      ...productData,
    };

    await client.query(
      `INSERT INTO products (
        id, name, category, unit, packing_type, packing_types, packing_prices,
        buy_price, sell_price, is_perishable, expiry_days, gst_percent,
        godown_stocks, stock, extra
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        newProduct.id,
        newProduct.name,
        newProduct.category || "Other",
        newProduct.unit || "kg",
        newProduct.packingType || "",
        JSON.stringify(newProduct.packingTypes || []),
        JSON.stringify(newProduct.packingPrices || {}),
        Number(newProduct.buyPrice || 0),
        Number(newProduct.sellPrice || 0),
        Boolean(newProduct.isPerishable),
        Number(newProduct.expiryDays || 0),
        newProduct.gstPercent !== undefined ? Number(newProduct.gstPercent) : null,
        JSON.stringify(newProduct.godownStocks || {}),
        newProduct.stock !== undefined ? Number(newProduct.stock) : null,
        JSON.stringify(pickExtra(newProduct, PRODUCT_KNOWN_KEYS)),
      ]
    );
    return newProduct;
  }

  // PRODUCTS
  static async getProducts(): Promise<Product[]> {
    const [prodRes, delRes] = await Promise.all([
      pool.query(`SELECT * FROM products ORDER BY seq_order ASC`),
      pool.query(`SELECT identifier FROM deleted_products`),
    ]);
    const delSet = new Set(delRes.rows.map((r) => String(r.identifier).toLowerCase().trim()));
    return prodRes.rows
      .map(rowToProduct)
      .filter((p) => p && p.name && !delSet.has(p.id.toLowerCase().trim()) && !delSet.has(p.name.toLowerCase().trim()));
  }

  static async getProductsWithStocks(): Promise<(Product & { stock: number; godownStocks: Record<string, number> })[]> {
    const [products, entries] = await Promise.all([
      this.getProducts(),
      this.getEntries(),
    ]);
    return products.map((p) => {
      const godownStocks: Record<string, number> = {};
      for (const g of ALL_GODOWNS) {
        godownStocks[g] = computeStockFromEntries(entries, p.id, g);
      }
      return {
        ...p,
        stock: computeStockFromEntries(entries, p.id),
        godownStocks,
      };
    });
  }

  static async addProduct(productData: Partial<Product> & { name?: string; category?: Category; unit?: string }): Promise<Product> {
    return this.upsertProductWithClient(pool, productData);
  }

  static async deleteProduct(id: string): Promise<boolean> {
    return withTransaction(async (client) => {
      const query = String(id).toLowerCase().trim();
      const { rows } = await client.query(
        `SELECT id, name FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2`,
        [id, query]
      );
      const target = rows[0];
      const targetId = target ? target.id : id;
      const targetName = target ? String(target.name).toLowerCase().trim() : query;

      await client.query(
        `DELETE FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2`,
        [targetId, targetName]
      );
      await client.query(
        `INSERT INTO deleted_products (identifier) VALUES ($1), ($2) ON CONFLICT (identifier) DO NOTHING`,
        [targetId, targetName]
      );
      return true;
    });
  }

  // CUSTOMERS
  static async getCustomers(): Promise<Customer[]> {
    const { rows } = await pool.query(`SELECT * FROM customers ORDER BY seq_order ASC`);
    return rows.map(rowToCustomer);
  }

  static async deleteCustomer(id: string): Promise<boolean> {
    await pool.query(`DELETE FROM customers WHERE id = $1`, [id]);
    return true;
  }

  static async addCustomer(customerData: Omit<Customer, "id"> & Record<string, any>): Promise<Customer> {
    const dup = await pool.query(`SELECT 1 FROM customers WHERE LOWER(name) = LOWER($1) LIMIT 1`, [customerData.name]);
    if (dup.rows.length > 0) {
      throw new Error(`Customer "${customerData.name}" is already registered.`);
    }
    const newCustomer: any = {
      id: "c_" + Math.random().toString(36).substring(2, 9),
      ...customerData,
    };
    await pool.query(
      `INSERT INTO customers (id, name, address, phone, gst_no, email, credit_limit_days, credit_limit_amount, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        newCustomer.id,
        newCustomer.name,
        newCustomer.address || "N/A",
        newCustomer.phone || "N/A",
        newCustomer.gstNo || "URP",
        newCustomer.email || "",
        Number(newCustomer.creditLimitDays || 0),
        Number(newCustomer.creditLimitAmount || 0),
        JSON.stringify(pickExtra(newCustomer, CUSTOMER_KNOWN_KEYS)),
      ]
    );
    return newCustomer;
  }

  static async updateCustomer(id: string, customerData: Partial<Customer> & Record<string, any>): Promise<Customer> {
    let { rows } = await pool.query(`SELECT * FROM customers WHERE id = $1`, [id]);
    if (rows.length === 0 && customerData.name) {
      rows = (await pool.query(`SELECT * FROM customers WHERE LOWER(name) = LOWER($1)`, [customerData.name])).rows;
    }
    if (rows.length === 0) {
      throw new Error("Customer not found.");
    }
    const current = rowToCustomer(rows[0]);
    const updated: any = { ...current, ...customerData };
    await pool.query(
      `UPDATE customers SET name = $2, address = $3, phone = $4, gst_no = $5, email = $6, credit_limit_days = $7, credit_limit_amount = $8, extra = $9 WHERE id = $1`,
      [
        current.id,
        updated.name,
        updated.address || "N/A",
        updated.phone || "N/A",
        updated.gstNo || "URP",
        updated.email || "",
        Number(updated.creditLimitDays || 0),
        Number(updated.creditLimitAmount || 0),
        JSON.stringify(pickExtra(updated, CUSTOMER_KNOWN_KEYS)),
      ]
    );
    return updated;
  }

  // SUPPLIERS
  static async getSuppliers(): Promise<Supplier[]> {
    const { rows } = await pool.query(`SELECT * FROM suppliers ORDER BY seq_order ASC`);
    return rows.map(rowToSupplier);
  }

  static async addSupplier(supplierData: Omit<Supplier, "id"> & Record<string, any>): Promise<Supplier> {
    const dup = await pool.query(`SELECT 1 FROM suppliers WHERE LOWER(name) = LOWER($1) LIMIT 1`, [supplierData.name]);
    if (dup.rows.length > 0) {
      throw new Error(`Supplier "${supplierData.name}" is already registered.`);
    }
    const newSupplier: any = {
      id: "s_" + Math.random().toString(36).substring(2, 9),
      ...supplierData,
    };
    await pool.query(
      `INSERT INTO suppliers (id, name, address, phone, gst_no, email, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        newSupplier.id,
        newSupplier.name,
        newSupplier.address || "N/A",
        newSupplier.phone || "N/A",
        newSupplier.gstNo || "URP",
        newSupplier.email || "",
        JSON.stringify(pickExtra(newSupplier, SUPPLIER_KNOWN_KEYS)),
      ]
    );
    return newSupplier;
  }

  static async deleteSupplier(id: string): Promise<boolean> {
    await pool.query(`DELETE FROM suppliers WHERE id = $1`, [id]);
    return true;
  }

  static async updateSupplier(id: string, supplierData: Partial<Supplier> & Record<string, any>): Promise<Supplier> {
    let { rows } = await pool.query(`SELECT * FROM suppliers WHERE id = $1`, [id]);
    if (rows.length === 0 && supplierData.name) {
      rows = (await pool.query(`SELECT * FROM suppliers WHERE LOWER(name) = LOWER($1)`, [supplierData.name])).rows;
    }
    if (rows.length === 0) {
      throw new Error("Supplier not found.");
    }
    const current = rowToSupplier(rows[0]);
    const updated: any = { ...current, ...supplierData };
    await pool.query(
      `UPDATE suppliers SET name = $2, address = $3, phone = $4, gst_no = $5, email = $6, extra = $7 WHERE id = $1`,
      [
        current.id,
        updated.name,
        updated.address || "N/A",
        updated.phone || "N/A",
        updated.gstNo || "URP",
        updated.email || "",
        JSON.stringify(pickExtra(updated, SUPPLIER_KNOWN_KEYS)),
      ]
    );
    return updated;
  }

  // ENTRIES / LEDGER
  static async getEntries(): Promise<StockEntry[]> {
    return fetchEntriesWithChildren(pool);
  }

  static async deleteEntry(idOrInvoiceNo: string): Promise<boolean> {
    const res = await pool.query(
      `DELETE FROM stock_entries WHERE id = $1 OR invoice_no = $1`,
      [idOrInvoiceNo]
    );
    return (res.rowCount || 0) > 0;
  }

  static async updateEntry(idOrInvoiceNo: string, updates: Partial<StockEntry>): Promise<StockEntry | null> {
    return withTransaction(async (client) => {
      const q = String(idOrInvoiceNo).toLowerCase().trim();
      const qStripped = q.replace(/^(inv|bill|pur|dn|grn)-/i, "").trim();
      const entries = await fetchEntriesWithChildren(client);
      const target = entries.find(
        (e) =>
          (e.id && e.id.toLowerCase().trim() === q) ||
          (e.invoiceNo && e.invoiceNo.toLowerCase().trim() === q) ||
          (e.invoiceNo && e.invoiceNo.toLowerCase().replace(/^(inv|bill|pur|dn|grn)-/i, "").trim() === qStripped)
      );
      if (!target) return null;

      const updated: StockEntry = { ...target, ...updates };
      await client.query(
        `UPDATE stock_entries SET
          product_id = $2, godown = $3, type = $4, quantity = $5, price_per_unit = $6,
          date = $7, due_date = $8, expiry_date = $9, partner = $10, note = $11,
          sub_type = $12, payment_type = $13, partner_address = $14, partner_phone = $15,
          partner_gst = $16, gst_percent = $17, sub_total = $18, grand_total = $19,
          invoice_no = $20, delivery_status = $21, godown_delivery_status = $22,
          product_delivery_status = $23, billed_invoice_no = $24, is_billed = $25,
          paid_amount = $26, is_paid = $27, extra = $28
        WHERE id = $1`,
        [
          updated.id,
          updated.productId || "",
          updated.godown || "",
          updated.type,
          Number(updated.quantity || 0),
          Number(updated.pricePerUnit || 0),
          updated.date,
          updated.dueDate || null,
          updated.expiryDate || null,
          updated.partner || "",
          updated.note || "",
          updated.subType || null,
          updated.paymentType || "cash",
          updated.partnerAddress || "",
          updated.partnerPhone || "",
          updated.partnerGST || "",
          Number(updated.gstPercent || 0),
          Number(updated.subTotal || 0),
          Number(updated.grandTotal || 0),
          updated.invoiceNo || null,
          updated.deliveryStatus || "not_delivered",
          JSON.stringify(updated.godownDeliveryStatus || {}),
          JSON.stringify(updated.productDeliveryStatus || {}),
          updated.billedInvoiceNo || null,
          updated.isBilled !== undefined ? Boolean(updated.isBilled) : null,
          Number((updated as any).paidAmount || 0),
          Boolean((updated as any).isPaid),
          JSON.stringify(pickExtra(updated as any, ENTRY_KNOWN_KEYS)),
        ]
      );

      if (updates.items) {
        await client.query(`DELETE FROM invoice_items WHERE entry_id = $1`, [updated.id]);
        for (const item of updates.items) {
          await client.query(
            `INSERT INTO invoice_items (
              entry_id, product_id, godown, quantity, price_per_unit, gst_percent,
              sub_total, grand_total, expiry_date, buy_price, delivery_status, extra
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [
              updated.id,
              item.productId || "",
              item.godown || "",
              Number(item.quantity || 0),
              Number(item.pricePerUnit || 0),
              Number(item.gstPercent || 0),
              Number(item.subTotal || 0),
              Number(item.grandTotal || 0),
              item.expiryDate || null,
              item.buyPrice !== undefined && item.buyPrice !== null ? Number(item.buyPrice) : null,
              item.deliveryStatus || "",
              JSON.stringify(pickExtra(item as any, ITEM_KNOWN_KEYS)),
            ]
          );
        }
      }

      if (updates.payments) {
        await client.query(`DELETE FROM entry_payments WHERE entry_id = $1`, [updated.id]);
        for (const pay of updates.payments) {
          await client.query(
            `INSERT INTO entry_payments (entry_id, method, amount) VALUES ($1,$2,$3)`,
            [updated.id, pay.method, Number(pay.amount || 0)]
          );
        }
      }

      return updated;
    });
  }

  static async addEntry(
    entryData: Omit<StockEntry, "id" | "invoiceNo" | "productId" | "godown" | "quantity" | "pricePerUnit"> & {
      productId?: string;
      godown?: Godown;
      quantity?: number;
      pricePerUnit?: number;
      items?: InvoiceItem[];
    }
  ): Promise<StockEntry> {
    return withTransaction(async (client) => {
      // Serialize concurrent stock checks and invoice number generation
      await client.query(`SELECT pg_advisory_xact_lock(7301)`);

      const [prodRes, entries] = await Promise.all([
        client.query(`SELECT * FROM products`),
        fetchEntriesWithChildren(client),
      ]);
      const products = prodRes.rows.map(rowToProduct);

      const items: InvoiceItem[] = entryData.items ? [...entryData.items] : [];
      if (items.length === 0) {
        if (!entryData.productId || !entryData.godown || !entryData.quantity || !entryData.pricePerUnit) {
          throw new Error("Missing transaction items or product details.");
        }
        items.push({
          productId: entryData.productId,
          godown: entryData.godown,
          quantity: entryData.quantity,
          pricePerUnit: entryData.pricePerUnit,
          gstPercent: entryData.gstPercent || 0,
          subTotal: entryData.subTotal || entryData.quantity * entryData.pricePerUnit,
          grandTotal: entryData.grandTotal || entryData.quantity * entryData.pricePerUnit,
        });
      }

      for (const item of items) {
        const product = products.find((p) => p.id === item.productId);
        if (!product) {
          throw new Error(`Product with ID ${item.productId} not found`);
        }

        if (item.buyPrice === undefined || item.buyPrice === null) {
          item.buyPrice = product.buyPrice || 0;
        }

        if (entryData.type === "out") {
          const currentStock = computeStockFromEntries(entries, item.productId, item.godown);
          if (currentStock < item.quantity) {
            throw new Error(
              `Insufficient stock for ${product.name} in Godown ${item.godown}. Available: ${currentStock} ${product.unit}, Requested: ${item.quantity} ${product.unit}`
            );
          }
        }

        if (entryData.type === "in" && product.isPerishable) {
          const baseDate = new Date(entryData.date);
          baseDate.setDate(baseDate.getDate() + product.expiryDays);
          item.expiryDate = baseDate.toISOString().split("T")[0];
        }
      }

      let prefix = entryData.type === "in" ? "PUR" : "INV";
      if (entryData.subType === "quotation") prefix = "QTN";
      else if (entryData.subType === "delivery_note") prefix = "DLN";
      else if (entryData.subType === "credit_note") prefix = "CRN";
      else if (entryData.subType === "purchase_order") prefix = "PO";
      else if (entryData.subType === "grn") prefix = "GRN";
      else if (entryData.subType === "debit_note") prefix = "DBN";

      const dateStr = entryData.date.replace(/-/g, "").substring(2, 8);
      const count =
        entries.filter((e) => e.subType === entryData.subType || (e.type === entryData.type && !e.subType)).length + 1;
      const invoiceNo = `${prefix}-${dateStr}-${String(count).padStart(4, "0")}`;

      const totalSub = items.reduce((sum, i) => sum + i.subTotal, 0);
      const totalGrand = items.reduce((sum, i) => sum + i.grandTotal, 0);
      const firstItem = items[0];

      const newEntry: StockEntry = {
        ...entryData,
        id: (entryData as any).id || "e_" + Math.random().toString(36).substring(2, 9),
        productId: firstItem.productId,
        godown: firstItem.godown,
        type: entryData.type,
        quantity: firstItem.quantity,
        pricePerUnit: firstItem.pricePerUnit,
        expiryDate: firstItem.expiryDate,
        date: entryData.date,
        dueDate: entryData.dueDate,
        partner: entryData.partner,
        note: entryData.note || "",
        subType: entryData.subType,
        paymentType: entryData.paymentType || "cash",
        partnerAddress: entryData.partnerAddress || "",
        partnerPhone: entryData.partnerPhone || "",
        partnerGST: entryData.partnerGST || "",
        gstPercent: firstItem.gstPercent,
        subTotal: totalSub,
        grandTotal: totalGrand,
        invoiceNo: (entryData as any).invoiceNo || invoiceNo,
        items,
        payments: (entryData as any).payments,
        deliveryStatus: (entryData as any).deliveryStatus || "not_delivered",
        godownDeliveryStatus: (entryData as any).godownDeliveryStatus || {},
        productDeliveryStatus: (entryData as any).productDeliveryStatus || {},
        billedInvoiceNo: (entryData as any).billedInvoiceNo,
        isBilled: (entryData as any).isBilled,
      };

      await insertEntryRow(client, newEntry);
      return newEntry;
    });
  }

  static async getStock(productId: string, godown?: Godown): Promise<number> {
    const entries = await this.getEntries();
    return computeStockFromEntries(entries, productId, godown);
  }

  static async getAnalytics() {
    const [products, entries] = await Promise.all([this.getProducts(), this.getEntries()]);
    let totalRevenue = 0;
    let totalCost = 0;

    const productPL: Record<string, { revenue: number; cost: number; profit: number; sold: number; stock: number }> = {};
    for (const p of products) {
      productPL[p.id] = { revenue: 0, cost: 0, profit: 0, sold: 0, stock: 0 };
    }

    for (const e of entries) {
      if (e.subType === "quotation" || e.subType === "purchase_order") continue;

      const processItem = (prodId: string, qty: number, rate: number) => {
        const item = productPL[prodId];
        if (!item) return;
        const val = qty * rate;
        if (e.type === "in") {
          item.cost += val;
          totalCost += val;
        } else {
          item.revenue += val;
          totalRevenue += val;
          item.sold += qty;
        }
      };

      if (e.items && e.items.length > 0) {
        for (const item of e.items) {
          processItem(item.productId, item.quantity, item.pricePerUnit);
        }
      } else if (e.productId) {
        processItem(e.productId, e.quantity || 0, e.pricePerUnit || 0);
      }
    }

    for (const p of products) {
      const item = productPL[p.id];
      if (item) {
        item.stock = computeStockFromEntries(entries, p.id);
        item.profit = item.revenue - item.cost;
      }
    }

    const godowns = await this.getGodowns();
    const godownStats = godowns.map((g) => {
      let totalIn = 0;
      let totalOut = 0;
      const uniqueProductIds = new Set<string>();

      for (const e of entries) {
        if (e.items && e.items.length > 0) {
          for (const item of e.items) {
            if (item.godown === g) {
              uniqueProductIds.add(item.productId);
              if (e.type === "in") totalIn += item.quantity;
              else totalOut += item.quantity;
            }
          }
        } else if (e.godown === g) {
          if (e.productId) uniqueProductIds.add(e.productId);
          if (e.type === "in") totalIn += e.quantity || 0;
          else totalOut += e.quantity || 0;
        }
      }

      return {
        godown: g,
        totalIn,
        totalOut,
        current: totalIn - totalOut,
        uniqueProducts: uniqueProductIds.size,
      };
    });

    return {
      revenue: totalRevenue,
      cost: totalCost,
      profit: totalRevenue - totalCost,
      productPL,
      godownStats,
    };
  }

  static async getGodowns(): Promise<string[]> {
    const [entryG, itemG, spoilG, prodG] = await Promise.all([
      pool.query(`SELECT DISTINCT godown FROM stock_entries WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT godown FROM invoice_items WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT godown FROM spoilages WHERE godown <> ''`),
      pool.query(`SELECT DISTINCT jsonb_object_keys(godown_stocks) AS godown FROM products WHERE jsonb_typeof(godown_stocks) = 'object'`),
    ]);

    const set = new Set<string>();
    for (const res of [entryG, itemG, spoilG, prodG]) {
      for (const r of res.rows) {
        if (r.godown) set.add(r.godown);
      }
    }

    if (set.size === 0) {
      set.add("CGP GODOWN");
      set.add("Spices Warehouse");
      set.add("Cold Storage Warehouse");
    }

    return Array.from(set);
  }

  // VOUCHERS
  static async getVouchers(): Promise<Voucher[]> {
    const { rows } = await pool.query(`SELECT * FROM vouchers ORDER BY seq_order ASC`);
    return rows.map(rowToVoucher);
  }

  static async addVoucher(voucherData: Omit<Voucher, "id" | "voucherNo"> & { voucherNo?: string }): Promise<Voucher> {
    return withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(7302)`);

      const prefixMap: Record<VoucherType, string> = {
        payment: "PAY",
        receipt: "REC",
        contra: "CNT",
        journal: "JRN",
      };

      const dateStr = (voucherData.date || new Date().toISOString().split("T")[0]).replace(/-/g, "").slice(2, 8);
      const { rows } = await client.query(`SELECT COUNT(*)::int AS cnt FROM vouchers WHERE type = $1`, [voucherData.type]);
      const count = rows[0].cnt + 1;
      const generatedNo = `${prefixMap[voucherData.type]}-${dateStr}-${String(count).padStart(4, "0")}`;

      const newVoucher: Voucher = {
        id: "v_" + Math.random().toString(36).substring(2, 9),
        voucherNo: voucherData.voucherNo || generatedNo,
        ...voucherData,
      };

      await client.query(
        `INSERT INTO vouchers (id, voucher_no, type, date, debit_account, credit_account, amount, mode, reference_no, narration, extra)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          newVoucher.id,
          newVoucher.voucherNo,
          newVoucher.type,
          newVoucher.date,
          newVoucher.debitAccount,
          newVoucher.creditAccount,
          Number(newVoucher.amount || 0),
          newVoucher.mode || "cash",
          newVoucher.referenceNo || "",
          newVoucher.narration || "",
          JSON.stringify(pickExtra(newVoucher as any, VOUCHER_KNOWN_KEYS)),
        ]
      );

      return newVoucher;
    });
  }

  // SPOILAGE RECORDS
  static async getSpoilages(): Promise<SpoilageRecord[]> {
    const { rows } = await pool.query(`SELECT * FROM spoilages ORDER BY seq_order ASC`);
    return rows.map(rowToSpoilage);
  }

  static async addSpoilage(spoilageData: Omit<SpoilageRecord, "id" | "spoilageNo"> & { spoilageNo?: string }): Promise<SpoilageRecord> {
    return withTransaction(async (client) => {
      await client.query(`SELECT pg_advisory_xact_lock(7303)`);

      const { rows } = await client.query(`SELECT COUNT(*)::int AS cnt FROM spoilages`);
      const count = rows[0].cnt + 1;
      const dateStr = (spoilageData.date || new Date().toISOString().split("T")[0]).replace(/-/g, "").slice(2, 8);
      const generatedNo = `SPL-${dateStr}-${String(count).padStart(4, "0")}`;

      const newRecord: SpoilageRecord = {
        id: "spl_" + Math.random().toString(36).substring(2, 9),
        spoilageNo: spoilageData.spoilageNo || generatedNo,
        ...spoilageData,
      };

      await client.query(
        `INSERT INTO spoilages (
          id, spoilage_no, product_id, product_name, godown, quantity, unit,
          unit_cost, total_loss, date, reason, logged_by, notes, extra
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          newRecord.id,
          newRecord.spoilageNo,
          newRecord.productId || "",
          newRecord.productName,
          newRecord.godown,
          Number(newRecord.quantity || 0),
          newRecord.unit || "kg",
          Number(newRecord.unitCost || 0),
          Number(newRecord.totalLoss || 0),
          newRecord.date,
          newRecord.reason || "",
          newRecord.loggedBy || "",
          newRecord.notes || "",
          JSON.stringify(pickExtra(newRecord as any, SPOILAGE_KNOWN_KEYS)),
        ]
      );

      const prodRes = await client.query(
        `SELECT * FROM products WHERE id = $1 OR LOWER(TRIM(name)) = $2 LIMIT 1`,
        [spoilageData.productId, spoilageData.productName.toLowerCase().trim()]
      );
      if (prodRes.rows.length > 0) {
        const prod = rowToProduct(prodRes.rows[0]) as any;
        const godownStocks: Record<string, number> = { ...(prod.godownStocks || {}) };
        const currentGdnStock = Number(godownStocks[spoilageData.godown] || 0);
        godownStocks[spoilageData.godown] = Math.max(0, currentGdnStock - spoilageData.quantity);
        const totalStock = Object.values(godownStocks).reduce((s, v) => s + Number(v || 0), 0);

        await client.query(
          `UPDATE products SET godown_stocks = $2, stock = $3 WHERE id = $1`,
          [prod.id, JSON.stringify(godownStocks), totalStock]
        );
      }

      return newRecord;
    });
  }

  static async clearHistory(): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(`DELETE FROM stock_entries`);
      await client.query(`DELETE FROM vouchers`);
      await client.query(`DELETE FROM spoilages`);
    });
  }
}
