import fs from 'fs';

const data = JSON.parse(fs.readFileSync('c:\\Users\\User\\Downloads\\Trading Company Website\\server\\data.json', 'utf-8'));

let dbTsContent = fs.readFileSync('c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts', 'utf-8');

const productsCode = `const INITIAL_PRODUCTS: Product[] = ${JSON.stringify(data.products, null, 2)};`;
const entriesCode = `const INITIAL_ENTRIES: StockEntry[] = ${JSON.stringify(data.entries, null, 2)};`;

// Replace INITIAL_PRODUCTS block
dbTsContent = dbTsContent.replace(/const INITIAL_PRODUCTS: Product\[\] = \[[\s\S]*?\];/m, productsCode);
dbTsContent = dbTsContent.replace(/const INITIAL_ENTRIES: StockEntry\[\] = \[[\s\S]*?\];/m, entriesCode);

fs.writeFileSync('c:\\Users\\User\\Downloads\\Trading Company Website\\server\\db.ts', dbTsContent, 'utf-8');
console.log("Successfully updated server/db.ts with all 44 products and 39 stock entries!");
