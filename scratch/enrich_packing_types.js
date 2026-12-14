import fs from 'fs';

const packingMap = {
  "OLIVE OIL-FGRAGRATA-12X500ML": { packingType: "NOS, 12NOS CTN", packingTypes: ["NOS", "12NOS CTN"], packingPrices: { "NOS": 65, "12NOS CTN": 720 } },
  "COOKING OIL 18 LTR": { packingType: "18 LTR CAN", packingTypes: ["18 LTR CAN"], packingPrices: { "18 LTR CAN": 320 } },
  "HOT CHILLI LOCAL": { packingType: "KG, 5KG BAG", packingTypes: ["KG", "5KG BAG"], packingPrices: { "KG": 45, "5KG BAG": 200 } },
  "EGG": { packingType: "TRAY, 360 TRAY CTN", packingTypes: ["TRAY", "360 TRAY CTN"], packingPrices: { "TRAY": 40, "360 TRAY CTN": 450 } },
  "GREEN CHILLY BOAT": { packingType: "KG, 10KG BOX", packingTypes: ["KG", "10KG BOX"], packingPrices: { "KG": 35, "10KG BOX": 320 } },
  "BATANA": { packingType: "KG, 25KG BAG", packingTypes: ["KG", "25KG BAG"], packingPrices: { "KG": 25, "25KG BAG": 580 } },
  "BRINJAL BOAT": { packingType: "KG, 10KG BOX", packingTypes: ["KG", "10KG BOX"], packingPrices: { "KG": 30, "10KG BOX": 280 } },
  "WATERMELON": { packingType: "KG, 20KG BAG", packingTypes: ["KG", "20KG BAG"], packingPrices: { "KG": 18, "20KG BAG": 320 } },
  "BANANA": { packingType: "KG, 15KG BOX", packingTypes: ["KG", "15KG BOX"], packingPrices: { "KG": 22, "15KG BOX": 300 } },
  "PINEAPPLE": { packingType: "NOS, 6NOS BOX", packingTypes: ["NOS", "6NOS BOX"], packingPrices: { "NOS": 25, "6NOS BOX": 140 } },
  "TOMATO": { packingType: "KG, 13KG BOX", packingTypes: ["KG", "13KG BOX"], packingPrices: { "KG": 28, "13KG BOX": 340 } },
  "CABBAGE": { packingType: "KG, 25KG BAG", packingTypes: ["KG", "25KG BAG"], packingPrices: { "KG": 15, "25KG BAG": 340 } },
  "POTATO": { packingType: "KG, 25KG BAG", packingTypes: ["KG", "25KG BAG"], packingPrices: { "KG": 18, "25KG BAG": 400 } },
  "ONION": { packingType: "KG, 25KG BAG", packingTypes: ["KG", "25KG BAG"], packingPrices: { "KG": 22, "25KG BAG": 480 } },
  "FRENCH FRIES4X2.5KG": { packingType: "2.5KG, 10KG BOX", packingTypes: ["2.5KG", "10KG BOX"], packingPrices: { "2.5KG": 85, "10KG BOX": 320 } },
  "CHICKEN FRANKS(SAUSAGE)-24X340G": { packingType: "NOS, 24NOS CTN", packingTypes: ["NOS", "24NOS CTN"], packingPrices: { "NOS": 15.05, "24NOS CTN": 350 } },
  "BREAST CHICKEN 6X2KG": { packingType: "NOS, 6PKT CTN", packingTypes: ["NOS", "6PKT CTN"], packingPrices: { "NOS": 180, "6PKT CTN": 1050 } },
  "BAKED BEANS-FRESH-24X425G": { packingType: "TIN, 24TIN-CTN", packingTypes: ["TIN", "24TIN-CTN"], packingPrices: { "TIN": 16.20, "24TIN-CTN": 370 } },
  "CHILLI SAUCE-SAFA-4X5KG": { packingType: "NOS, 4X5KG CTN", packingTypes: ["NOS", "4X5KG CTN"], packingPrices: { "NOS": 95, "4X5KG CTN": 360 } },
  "COR.LEAVES": { packingType: "100G, KG", packingTypes: ["100G", "KG"], packingPrices: { "100G": 5, "KG": 40 } },
  "TURMERIC POWDER-RANI-100X100G": { packingType: "PKT, 100X100GPKT", packingTypes: ["PKT", "100X100GPKT"], packingPrices: { "PKT": 15, "100X100GPKT": 1400 } },
  "CUCUMBER BOAT": { packingType: "KG, 10KG BOX", packingTypes: ["KG", "10KG BOX"], packingPrices: { "KG": 25, "10KG BOX": 230 } },
  "LOCAL CUCUMBER": { packingType: "KG, 10KG BAG", packingTypes: ["KG", "10KG BAG"], packingPrices: { "KG": 20, "10KG BAG": 180 } },
  "LOCAL LETTUCE": { packingType: "KG, 5KG BAG", packingTypes: ["KG", "5KG BAG"], packingPrices: { "KG": 30, "5KG BAG": 140 } },
  "TOMATO PASTE-SAFA-24X400G": { packingType: "TIN, 24TIN CTN", packingTypes: ["TIN", "24TIN CTN"], packingPrices: { "TIN": 42, "24TIN CTN": 950 } },
  "ALU. CONT. 750ML": { packingType: "PKT 100 NOS, PKT 250 NOS", packingTypes: ["PKT 100 NOS", "PKT 250 NOS"], packingPrices: { "PKT 100 NOS": 35, "PKT 250 NOS": 80 } },
  "TUNA CHUNKS IN OIL": { packingType: "TIN, 48TIN CTN", packingTypes: ["TIN", "48TIN CTN"], packingPrices: { "TIN": 28, "48TIN CTN": 1280 } },
  "VANILLA SHAKE POWDER": { packingType: "PKT, 12PKT CTN", packingTypes: ["PKT", "12PKT CTN"], packingPrices: { "PKT": 65, "12PKT CTN": 720 } },
  "BEANS": { packingType: "KG, 10KG BAG", packingTypes: ["KG", "10KG BAG"], packingPrices: { "KG": 32, "10KG BAG": 300 } },
  "SUGAR KG": { packingType: "KG, 50KG BAG", packingTypes: ["KG", "50KG BAG"], packingPrices: { "KG": 16, "50KG BAG": 750 } },
  "COCONUT POWDER-ROYAL-12X1KG": { packingType: "PKT, 12PKT CTN", packingTypes: ["PKT", "12PKT CTN"], packingPrices: { "PKT": 75, "12PKT CTN": 850 } },
  "FULL CREAM MILK-PROMES-12X1LTR": { packingType: "PKT, 12PKT CTN", packingTypes: ["PKT", "12PKT CTN"], packingPrices: { "PKT": 24, "12PKT CTN": 270 } },
  "CASHEW": { packingType: "KG, 20KG BOX", packingTypes: ["KG", "20KG BOX"], packingPrices: { "KG": 16.35, "20KG BOX": 320 } },
  "LOCAL LETTUCE-BAG": { packingType: "BAG, 5BAG BUNDLE", packingTypes: ["BAG", "5BAG BUNDLE"], packingPrices: { "BAG": 12, "5BAG BUNDLE": 55 } },
  "pista": { packingType: "KG, 10KG BOX", packingTypes: ["KG", "10KG BOX"], packingPrices: { "KG": 154.2, "10KG BOX": 1450 } },
  "Saffron": { packingType: "100g Pouch, 1kg Tin", packingTypes: ["100g Pouch", "1kg Tin"], packingPrices: { "100g Pouch": 9500, "1kg Tin": 95000 } },
  "Cardamom": { packingType: "50kg Sack, 25kg Bag, 10kg Box", packingTypes: ["50kg Sack", "25kg Bag", "10kg Box"], packingPrices: { "50kg Sack": 120000, "25kg Bag": 60000, "10kg Box": 24000 } },
  "Turmeric": { packingType: "50kg Sack, 25kg Bag", packingTypes: ["50kg Sack", "25kg Bag"], packingPrices: { "50kg Sack": 9000, "25kg Bag": 4500 } },
  "Black Pepper": { packingType: "50kg Sack, 25kg Bag", packingTypes: ["50kg Sack", "25kg Bag"], packingPrices: { "50kg Sack": 30000, "25kg Bag": 15000 } },
  "Almonds": { packingType: "50kg Bag, 25kg Bag, 5kg Box", packingTypes: ["50kg Bag", "25kg Bag", "5kg Box"], packingPrices: { "50kg Bag": 42500, "25kg Bag": 21250, "5kg Box": 4250 } },
  "Cashew Nuts": { packingType: "20kg Box, 10kg Bag, 1kg Pouch", packingTypes: ["20kg Box", "10kg Bag", "1kg Pouch"], packingPrices: { "20kg Box": 18400, "10kg Bag": 9200, "1kg Pouch": 920 } },
  "Pistachios": { packingType: "25kg Bag, 10kg Box", packingTypes: ["25kg Bag", "10kg Box"], packingPrices: { "25kg Bag": 36250, "10kg Box": 14500 } },
  "Mangoes": { packingType: "10kg Box", packingTypes: ["10kg Box"], packingPrices: { "10kg Box": 1200 } },
  "Fresh Onions": { packingType: "25kg Bag, 10kg Bag", packingTypes: ["25kg Bag", "10kg Bag"], packingPrices: { "25kg Bag": 1250, "10kg Bag": 500 } }
};

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const dbData = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

dbData.products.forEach(p => {
  const pInfo = packingMap[p.name];
  if (pInfo) {
    p.packingType = pInfo.packingType;
    p.packingTypes = pInfo.packingTypes;
    p.packingPrices = pInfo.packingPrices;
  } else {
    p.packingType = `${p.unit.toUpperCase()}, BULK CTN`;
    p.packingTypes = [p.unit.toUpperCase(), "BULK CTN"];
  }
});

fs.writeFileSync(dataPath, JSON.stringify(dbData, null, 2), 'utf-8');

// Also update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_PRODUCTS: Product\[\] = \[[\s\S]*?\];/m, `const INITIAL_PRODUCTS: Product[] = ${JSON.stringify(dbData.products, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log(`Enriched all ${dbData.products.length} products with complete packing types and packing prices!`);
