import fs from 'fs';

const dataPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json';
const dbTsPath = 'c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts';

const data = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));

const queenPalaceSupplier = {
  id: "s_qp_01",
  name: "queen palace",
  address: "queen palace, north street, chennai, tamil nadu",
  phone: "8667677179",
  email: "rushwinahmad123456@gmail.com",
  gstNo: ""
};

if (!data.suppliers.some(s => s.name.toLowerCase() === 'queen palace')) {
  data.suppliers.unshift(queenPalaceSupplier);
}

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), 'utf-8');

// Update db.ts
let dbTsContent = fs.readFileSync(dbTsPath, 'utf-8');
dbTsContent = dbTsContent.replace(/const INITIAL_SUPPLIERS: Supplier\[\] = \[[\s\S]*?\];/m, `const INITIAL_SUPPLIERS: Supplier[] = ${JSON.stringify(data.suppliers, null, 2)};`);
fs.writeFileSync(dbTsPath, dbTsContent, 'utf-8');

console.log("Successfully added queen palace to suppliers in data.json and db.ts!");
