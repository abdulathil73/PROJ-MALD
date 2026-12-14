import fs from 'fs';

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

// 1. Remove IQBAL from customers
data.customers = data.customers.filter(c => c.name.toLowerCase() !== 'iqbal');

// 2. Add complete list of old and user suppliers
const completeSuppliers = [
  {
    id: "s_sto",
    name: "STATE TRADING ORGANIZATION PLC (STO)",
    address: "Boduthakurufaanu Magu, Male', Maldives",
    phone: "+960 334 4333",
    email: "sto@gmail.com",
    gstNo: "1017575GST501",
    creditLimitDays: 15
  },
  {
    id: "s_kabul",
    name: "Kabul Importers Ltd",
    address: "Kabul Trade Sector, Afghanistan",
    phone: "+93 700 123456",
    email: "kabulimporters@trade.af",
    gstNo: "AF98765432"
  },
  {
    id: "s_dxb",
    name: "DXB International Trading",
    address: "Al Ras Spice Market, Deira, Dubai, UAE",
    phone: "+971 4 74265752",
    email: "dxbinternationaltrading@gmail.com",
    gstNo: "AE74265752"
  },
  {
    id: "s_alihava",
    name: "KDM SHP NO.1 (ALIHAVA)",
    address: "Hasan Didi Magu, Male', Maldives",
    phone: "+960 332 3266",
    email: "alihava@gmail.com",
    gstNo: "1019384751"
  },
  {
    id: "s_aadu",
    name: "AADU FIHARA",
    address: "Ameenee Magu, Male', Maldives",
    phone: "+960 776 64472",
    email: "aadufihara@gmail.com",
    gstNo: "1019384752"
  },
  {
    id: "s_kek",
    name: "THE KEK SHOP",
    address: "H. Shereen Villa, Buruzu Magu, Male', Maldives",
    phone: "+960 183 2566",
    email: "thekekshop@gmail.com",
    gstNo: "1019384753"
  },
  {
    id: "s_spices_info",
    name: "SPICES INFO",
    address: "M. Garadhege, Benthiyoe Magu, Male', Maldives",
    phone: "+960 777 4977",
    email: "info@spicesinfo.com",
    gstNo: "1019384754"
  },
  {
    id: "s_royal_garden",
    name: "ROYAL GARDEN SALES",
    address: "Boduthakurufaanu Magu, Male', Maldives",
    phone: "+960 792 6246",
    email: "sales@royalgarden.mv",
    gstNo: "1019384755"
  },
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
  },
  {
    id: "s_kerala_growers",
    name: "Kerala Spice Growers",
    phone: "+91 9847012345",
    gstNo: "32AAAAA9999A1Z1",
    address: "Idukki, Kerala"
  },
  {
    id: "s1",
    name: "Kashmir Spice Producers",
    phone: "+91 9906123456",
    gstNo: "01AAAAA0000A1Z5",
    address: "Srinagar, J&K"
  },
  {
    id: "s2",
    name: "Kerala Cardamom Estates",
    phone: "+91 9447123456",
    gstNo: "32BBBBB1111B1Z2",
    address: "Idukki, Kerala"
  },
  {
    id: "s3",
    name: "California Nut Traders",
    phone: "+1 555 0192834",
    gstNo: "US98765432",
    address: "California, USA"
  }
];

data.suppliers = completeSuppliers;

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');

// Update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_CUSTOMERS: Customer\[\] = \[[\s\S]*?\];/m, `const INITIAL_CUSTOMERS: Customer[] = ${JSON.stringify(data.customers, null, 2)};`);
dbTsContent = dbTsContent.replace(/const INITIAL_SUPPLIERS: Supplier\[\] = \[[\s\S]*?\];/m, `const INITIAL_SUPPLIERS: Supplier[] = ${JSON.stringify(data.suppliers, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log(`Successfully removed IQBAL from customers and restored all ${completeSuppliers.length} old/user suppliers in server/data.json and server/db.ts!`);
