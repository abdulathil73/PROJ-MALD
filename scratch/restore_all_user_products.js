import fs from 'fs';
import path from 'path';

const userProductNames = [
  { name: "OLIVE OIL-FGRAGRATA-12X500ML", category: "Other", unit: "NOS", buyPrice: 65, sellPrice: 75, packingType: "12NOS CTN" },
  { name: "COOKING OIL 18 LTR", category: "Other", unit: "NOS", buyPrice: 280, sellPrice: 320, packingType: "NOS" },
  { name: "HOT CHILLI LOCAL", category: "Vegetables", unit: "kg", buyPrice: 45, sellPrice: 60, isPerishable: true, expiryDays: 7 },
  { name: "EGG", category: "Other", unit: "TRAY", buyPrice: 40, sellPrice: 50, isPerishable: true, expiryDays: 21 },
  { name: "GREEN CHILLY BOAT", category: "Vegetables", unit: "kg", buyPrice: 35, sellPrice: 48, isPerishable: true, expiryDays: 10 },
  { name: "BATANA", category: "Other", unit: "kg", buyPrice: 25, sellPrice: 35 },
  { name: "BRINJAL BOAT", category: "Vegetables", unit: "kg", buyPrice: 30, sellPrice: 42, isPerishable: true, expiryDays: 10 },
  { name: "WATERMELON", category: "Fruits", unit: "kg", buyPrice: 18, sellPrice: 28, isPerishable: true, expiryDays: 14 },
  { name: "BANANA", category: "Fruits", unit: "kg", buyPrice: 22, sellPrice: 32, isPerishable: true, expiryDays: 7 },
  { name: "PINEAPPLE", category: "Fruits", unit: "NOS", buyPrice: 25, sellPrice: 38, isPerishable: true, expiryDays: 10 },
  { name: "TOMATO", category: "Vegetables", unit: "kg", buyPrice: 28, sellPrice: 40, isPerishable: true, expiryDays: 10 },
  { name: "CABBAGE", category: "Vegetables", unit: "kg", buyPrice: 15, sellPrice: 25, isPerishable: true, expiryDays: 14 },
  { name: "POTATO", category: "Vegetables", unit: "kg", buyPrice: 18, sellPrice: 28, isPerishable: true, expiryDays: 30 },
  { name: "ONION", category: "Vegetables", unit: "kg", buyPrice: 22, sellPrice: 32, isPerishable: true, expiryDays: 30 },
  { name: "FRENCH FRIES4X2.5KG", category: "Other", unit: "kg", buyPrice: 85, sellPrice: 110 },
  { name: "CHICKEN FRANKS(SAUSAGE)-24X340G", category: "Other", unit: "NOS", buyPrice: 15.05, sellPrice: 16.67 },
  { name: "BREAST CHICKEN 6X2KG", category: "Other", unit: "NOS", buyPrice: 180, sellPrice: 220 },
  { name: "BAKED BEANS-FRESH-24X425G", category: "Other", unit: "TIN", buyPrice: 16.20, sellPrice: 18.52 },
  { name: "CHILLI SAUCE-SAFA-4X5KG", category: "Other", unit: "NOS", buyPrice: 95, sellPrice: 120 },
  { name: "COR.LEAVES", category: "Vegetables", unit: "kg", buyPrice: 40, sellPrice: 60, isPerishable: true, expiryDays: 5 },
  { name: "TURMERIC POWDER-RANI-100X100G", category: "Spices", unit: "PKT", buyPrice: 120, sellPrice: 160 },
  { name: "CUCUMBER BOAT", category: "Vegetables", unit: "kg", buyPrice: 25, sellPrice: 38, isPerishable: true, expiryDays: 10 },
  { name: "LOCAL CUCUMBER", category: "Vegetables", unit: "kg", buyPrice: 20, sellPrice: 30, isPerishable: true, expiryDays: 10 },
  { name: "LOCAL LETTUCE", category: "Vegetables", unit: "kg", buyPrice: 30, sellPrice: 45, isPerishable: true, expiryDays: 7 },
  { name: "TOMATO PASTE-SAFA-24X400G", category: "Other", unit: "TIN", buyPrice: 42, sellPrice: 55 },
  { name: "ALU. CONT. 750ML", category: "Other", unit: "PKT", buyPrice: 35, sellPrice: 50 },
  { name: "TUNA CHUNKS IN OIL", category: "Other", unit: "TIN", buyPrice: 28, sellPrice: 38 },
  { name: "VANILLA SHAKE POWDER", category: "Other", unit: "PKT", buyPrice: 65, sellPrice: 85 },
  { name: "BEANS", category: "Vegetables", unit: "kg", buyPrice: 32, sellPrice: 48, isPerishable: true, expiryDays: 10 },
  { name: "SUGAR KG", category: "Other", unit: "kg", buyPrice: 16, sellPrice: 22 },
  { name: "COCONUT POWDER-ROYAL-12X1KG", category: "Other", unit: "PKT", buyPrice: 75, sellPrice: 98 },
  { name: "FULL CREAM MILK-PROMES-12X1LTR", category: "Other", unit: "PKT", buyPrice: 24, sellPrice: 32 },
  { name: "CASHEW", category: "Dry Fruits", unit: "KG", buyPrice: 16.35, sellPrice: 20.44 },
  { name: "LOCAL LETTUCE-BAG", category: "Vegetables", unit: "BAG", buyPrice: 12.00, sellPrice: 15.00, isPerishable: true, expiryDays: 7 },
  { name: "pista", category: "Dry Fruits", unit: "KG", buyPrice: 154.20, sellPrice: 192.75 }
];

const initialProducts = [
  { id: "p1", name: "Saffron", category: "Spices", unit: "kg", buyPrice: 75000, sellPrice: 95000, isPerishable: false, expiryDays: 365 },
  { id: "p2", name: "Cardamom", category: "Spices", unit: "kg", buyPrice: 1800, sellPrice: 2400, isPerishable: false, expiryDays: 365 },
  { id: "p3", name: "Turmeric", category: "Spices", unit: "kg", buyPrice: 120, sellPrice: 180, isPerishable: false, expiryDays: 365 },
  { id: "p4", name: "Black Pepper", category: "Spices", unit: "kg", buyPrice: 450, sellPrice: 600, isPerishable: false, expiryDays: 365 },
  { id: "p5", name: "Almonds", category: "Dry Fruits", unit: "kg", buyPrice: 650, sellPrice: 850, isPerishable: false, expiryDays: 180 },
  { id: "p6", name: "Cashew Nuts", category: "Dry Fruits", unit: "kg", buyPrice: 700, sellPrice: 920, isPerishable: false, expiryDays: 180 },
  { id: "p7", name: "Pistachios", category: "Dry Fruits", unit: "kg", buyPrice: 1100, sellPrice: 1450, isPerishable: false, expiryDays: 180 },
  { id: "p8", name: "Mangoes", category: "Fruits", unit: "boxes", buyPrice: 800, sellPrice: 1200, isPerishable: true, expiryDays: 14 },
  { id: "p9", name: "Fresh Onions", category: "Vegetables", unit: "bags", buyPrice: 350, sellPrice: 500, isPerishable: true, expiryDays: 21 },
];

const allProducts = [...initialProducts];
const allEntries = [
  { id: "e1", productId: "p1", godown: "CGP GODOWN", type: "in", quantity: 50, pricePerUnit: 75000, date: "2026-09-10", partner: "Kashmir Spice Producers", note: "Initial Saffron procurement", invoiceNo: "GRN-2026-001", subTotal: 3750000, grandTotal: 3750000, items: [{ productId: "p1", godown: "CGP GODOWN", quantity: 50, pricePerUnit: 75000, gstPercent: 0, subTotal: 3750000, grandTotal: 3750000 }] },
  { id: "e2", productId: "p1", godown: "CGP GODOWN", type: "out", quantity: 15, pricePerUnit: 95000, date: "2026-09-15", partner: "Taj Hotel Spices", note: "Saffron export sale", invoiceNo: "INV-2026-101", subTotal: 1425000, grandTotal: 1425000, items: [{ productId: "p1", godown: "CGP GODOWN", quantity: 15, pricePerUnit: 95000, gstPercent: 0, subTotal: 1425000, grandTotal: 1425000 }] },
  { id: "e3", productId: "p2", godown: "CGP GODOWN", type: "in", quantity: 200, pricePerUnit: 1800, date: "2026-09-12", partner: "Kerala Cardamom Estates", note: "Green Cardamom stock inward", invoiceNo: "GRN-2026-002", subTotal: 360000, grandTotal: 360000, items: [{ productId: "p2", godown: "CGP GODOWN", quantity: 200, pricePerUnit: 1800, gstPercent: 0, subTotal: 360000, grandTotal: 360000 }] },
  { id: "e4", productId: "p5", godown: "CGP GODOWN", type: "in", quantity: 500, pricePerUnit: 650, date: "2026-09-14", partner: "California Nut Traders", note: "Almonds container import", invoiceNo: "GRN-2026-003", subTotal: 325000, grandTotal: 325000, items: [{ productId: "p5", godown: "CGP GODOWN", quantity: 500, pricePerUnit: 650, gstPercent: 0, subTotal: 325000, grandTotal: 325000 }] },
];

userProductNames.forEach((uP, idx) => {
  if (!allProducts.some(p => p.name.toLowerCase() === uP.name.toLowerCase())) {
    const pId = `p_user_${idx + 10}`;
    const pObj = {
      id: pId,
      name: uP.name,
      category: uP.category,
      unit: uP.unit,
      buyPrice: uP.buyPrice,
      sellPrice: uP.sellPrice,
      isPerishable: !!uP.isPerishable,
      expiryDays: uP.expiryDays || 180
    };
    allProducts.push(pObj);

    // Create stock entry
    const qty = 100 + (idx * 25);
    allEntries.push({
      id: `e_user_${idx + 10}`,
      productId: pId,
      godown: "CGP GODOWN",
      type: "in",
      quantity: qty,
      pricePerUnit: uP.buyPrice,
      date: "2026-09-20",
      partner: "Global Produce LLC",
      note: `Stock inward for ${uP.name}`,
      invoiceNo: `GRN-2026-${100 + idx}`,
      subTotal: qty * uP.buyPrice,
      grandTotal: qty * uP.buyPrice,
      items: [{ productId: pId, godown: "CGP GODOWN", quantity: qty, pricePerUnit: uP.buyPrice, gstPercent: 0, subTotal: qty * uP.buyPrice, grandTotal: qty * uP.buyPrice }]
    });
  }
});

const dataJsonPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const dbSchema = {
  products: allProducts,
  entries: allEntries,
  customers: [
    { id: "c1", name: "Taj Hotel Spices", phone: "+91 9876543210", gstNo: "27AAACT1234A1Z1", address: "Mumbai, Maharashtra" },
    { id: "c2", name: "Royal Maldives Imports", phone: "+960 7712345", gstNo: "1029384756", address: "Male, Maldives" },
    { id: "c3", name: "Global Produce LLC", phone: "+971 4 1234567", gstNo: "AE987654321", address: "Dubai, UAE" },
  ],
  suppliers: [
    { id: "s1", name: "Kashmir Spice Producers", phone: "+91 9906123456", gstNo: "01AAAAA0000A1Z5", address: "Srinagar, J&K" },
    { id: "s2", name: "Kerala Cardamom Estates", phone: "+91 9447123456", gstNo: "32BBBBB1111B1Z2", address: "Idukki, Kerala" },
    { id: "s3", name: "California Nut Traders", phone: "+1 555 0192834", gstNo: "US98765432", address: "California, USA" },
  ],
  vouchers: [],
  spoilages: []
};

fs.writeFileSync(dataJsonPath, JSON.stringify(dbSchema, null, 2), 'utf-8');
console.log(`Successfully wrote ${allProducts.length} products and ${allEntries.length} stock entries to server/data.json!`);
