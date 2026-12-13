import fs from 'fs';

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

data.customers = [
  { id: "c_f92xdtx", name: "KENSA MALDIVES PVT LTD", address: "Rising Sun, Ground Floor Finifenmaa Goali, Maldives 20014", phone: "+9607896188", gstNo: "1138601GST501", email: "", creditLimitDays: 15, creditLimitAmount: 150000 },
  { id: "c1", name: "Taj Hotel Spices", phone: "+91 9876543210", gstNo: "27AAACT1234A1Z1", address: "Mumbai, Maharashtra" },
  { id: "c2", name: "Royal Maldives Imports", phone: "+960 7712345", gstNo: "1029384756", address: "Male, Maldives" },
  { id: "c3", name: "Global Produce LLC", phone: "+971 4 1234567", gstNo: "AE987654321", address: "Dubai, UAE" }
];

data.suppliers = [
  { id: "s_qp_01", name: "queen palace", address: "queen palace, north street, chennai, tamil nadu", phone: "8667677179", email: "rushwinahmad123456@gmail.com", gstNo: "" },
  { id: "s_bo2disu", name: "ras", address: "asdfg", phone: "236547899", gstNo: "1236L632541", email: "" },
  { id: "s1", name: "Kashmir Spice Producers", phone: "+91 9906123456", gstNo: "01AAAAA0000A1Z5", address: "Srinagar, J&K" },
  { id: "s2", name: "Kerala Cardamom Estates", phone: "+91 9447123456", gstNo: "32BBBBB1111B1Z2", address: "Idukki, Kerala" },
  { id: "s3", name: "California Nut Traders", phone: "+1 555 0192834", gstNo: "US98765432", address: "California, USA" }
];

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');

// Update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_CUSTOMERS: Customer\[\] = \[[\s\S]*?\];/m, `const INITIAL_CUSTOMERS: Customer[] = ${JSON.stringify(data.customers, null, 2)};`);
dbTsContent = dbTsContent.replace(/const INITIAL_SUPPLIERS: Supplier\[\] = \[[\s\S]*?\];/m, `const INITIAL_SUPPLIERS: Supplier[] = ${JSON.stringify(data.suppliers, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log("Successfully updated server/data.json and server/db.ts with all 4 Customers and 5 Suppliers!");
