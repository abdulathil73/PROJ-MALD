import fs from 'fs';

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

const allCustomers = [
  { id: "c_f92xdtx", name: "KENSA MALDIVES PVT LTD", address: "Rising Sun, Ground Floor Finifenmaa Goali, Maldives 20014", phone: "+9607896188", gstNo: "1138601GST501", email: "", creditLimitDays: 15, creditLimitAmount: 150000 },
  { id: "c_staple", name: "STAPLE FOOD MALDIVES PVT LTD", address: "Boduthakurufaanu Magu, Male', Maldives", phone: "+960 334 5050", gstNo: "1059384751", creditLimitDays: 30, creditLimitAmount: 200000 },
  { id: "c_chitchat", name: "CHIT CHAT MART", address: "Ameenee Magu, Male', Maldives", phone: "+960 790 1122", gstNo: "1059384752" },
  { id: "c_cityshop", name: "CITY SHOP DOWN", address: "Izzuddin Magu, Male', Maldives", phone: "+960 790 2233", gstNo: "1059384753" },
  { id: "c_friendship", name: "FRIENDSHIP MUN", address: "Chaandhanee Magu, Male', Maldives", phone: "+960 790 3344", gstNo: "1059384754" },
  { id: "c_mzaina", name: "M.ZAINA MANZIL", address: "M. Zaina Manzil, Male', Maldives", phone: "+960 790 4455", gstNo: "1059384755" },
  { id: "c_hafil", name: "HAFIL INVESTMENT", address: "H. Hafil, Male', Maldives", phone: "+960 790 5566", gstNo: "1059384756" },
  { id: "c_finesse", name: "FINESSE MARKET LINK", address: "Orchid Magu, Male', Maldives", phone: "+960 790 6677", gstNo: "1059384757" },
  { id: "c_fathuru", name: "FATHURU", address: "Majeedhee Magu, Male', Maldives", phone: "+960 790 7788", gstNo: "1059384758" },
  { id: "c_hasan", name: "HASAN DIDI", address: "Henveiru, Male', Maldives", phone: "+960 790 8899", gstNo: "1059384759" },
  { id: "c_kaan", name: "KAAN BIE", address: "Galolhu, Male', Maldives", phone: "+960 790 9900", gstNo: "1059384760" },
  { id: "c_karadun", name: "KARADUNBUR", address: "Machangoalhi, Male', Maldives", phone: "+960 791 0011", gstNo: "1059384761" },
  { id: "c_iqbal", name: "IQBAL", address: "Maafannu, Male', Maldives", phone: "+960 791 1122", gstNo: "1059384762" },
  { id: "c_naamco", name: "NAAMCO INTERN", address: "Hulhumale Phase 1, Maldives", phone: "+960 791 2233", gstNo: "1059384763" },
  { id: "c1", name: "Taj Hotel Spices", phone: "+91 9876543210", gstNo: "27AAACT1234A1Z1", address: "Mumbai, Maharashtra" },
  { id: "c2", name: "Royal Maldives Imports", phone: "+960 7712345", gstNo: "1029384756", address: "Male, Maldives" },
  { id: "c3", name: "Global Produce LLC", phone: "+971 4 1234567", gstNo: "AE987654321", address: "Dubai, UAE" }
];

const allSuppliers = [
  { id: "s_qp_01", name: "queen palace", address: "queen palace, north street, chennai, tamil nadu", phone: "8667677179", email: "rushwinahmad123456@gmail.com", gstNo: "" },
  { id: "s_bo2disu", name: "ras", address: "asdfg", phone: "236547899", gstNo: "1236L632541", email: "" },
  { id: "s_kerala_growers", name: "Kerala Spice Growers", phone: "+91 9847012345", gstNo: "32AAAAA9999A1Z1", address: "Idukki, Kerala" },
  { id: "s1", name: "Kashmir Spice Producers", phone: "+91 9906123456", gstNo: "01AAAAA0000A1Z5", address: "Srinagar, J&K" },
  { id: "s2", name: "Kerala Cardamom Estates", phone: "+91 9447123456", gstNo: "32BBBBB1111B1Z2", address: "Idukki, Kerala" },
  { id: "s3", name: "California Nut Traders", phone: "+1 555 0192834", gstNo: "US98765432", address: "California, USA" }
];

data.customers = allCustomers;
data.suppliers = allSuppliers;

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');

// Update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_CUSTOMERS: Customer\[\] = \[[\s\S]*?\];/m, `const INITIAL_CUSTOMERS: Customer[] = ${JSON.stringify(allCustomers, null, 2)};`);
dbTsContent = dbTsContent.replace(/const INITIAL_SUPPLIERS: Supplier\[\] = \[[\s\S]*?\];/m, `const INITIAL_SUPPLIERS: Supplier[] = ${JSON.stringify(allSuppliers, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log(`Successfully restored ${allCustomers.length} Customers and ${allSuppliers.length} Suppliers in server/data.json and server/db.ts!`);
