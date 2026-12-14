import fs from 'fs';

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

// User-only Customers
data.customers = [
  {
    id: "c_f92xdtx",
    name: "KENSA MALDIVES PVT LTD",
    address: "Rising Sun, Ground Floor Finifenmaa Goali, Maldives 20014",
    phone: "+9607896188",
    gstNo: "1138601GST501",
    email: "",
    creditLimitDays: 15,
    creditLimitAmount: 150000
  }
];

// User-only Suppliers
data.suppliers = [
  {
    id: "s_qp_01",
    name: "queen palace",
    address: "queen palace, north street, chennai, tamil nadu",
    phone: "8667677179",
    email: "rushwinahmad123456@gmail.com",
    gstNo: ""
  },
  {
    id: "s_bo2disu",
    name: "ras",
    address: "asdfg",
    phone: "236547899",
    gstNo: "1236L632541",
    email: ""
  }
];

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');

// Update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_CUSTOMERS: Customer\[\] = \[[\s\S]*?\];/m, `const INITIAL_CUSTOMERS: Customer[] = ${JSON.stringify(data.customers, null, 2)};`);
dbTsContent = dbTsContent.replace(/const INITIAL_SUPPLIERS: Supplier\[\] = \[[\s\S]*?\];/m, `const INITIAL_SUPPLIERS: Supplier[] = ${JSON.stringify(data.suppliers, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log("Successfully set user-only customers and suppliers in server/data.json and server/db.ts!");
