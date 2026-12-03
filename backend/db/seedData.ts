import type { Product, Customer, Supplier, StockEntry, Voucher } from "../types/index.js";

export const INITIAL_PRODUCTS: Product[] = [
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

export const INITIAL_CUSTOMERS: Customer[] = [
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

export const INITIAL_SUPPLIERS: Supplier[] = [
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

export const INITIAL_ENTRIES: StockEntry[] = [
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

export const INITIAL_VOUCHERS: Voucher[] = [];
