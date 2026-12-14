import fs from 'fs';
import path from 'path';

const logFile = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000229.log';
const logFile2 = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000228.ldb';
const logFile3 = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb\\000230.ldb';

const products = [];

[logFile, logFile2, logFile3].forEach(file => {
  if (fs.existsSync(file)) {
    const content = fs.readFileSync(file, 'utf8');
    // Find JSON array of products in company_city_sales_products or company_fb_evening_products
    const regex = /\[\s*\{[^\}\]]*"name"\s*:\s*"OLIVE OIL[^\}\]]*\}\s*\]/g;
    const arrayMatches = content.match(/\[\s*\{[^\}\]]*"name"[^\}\]]*\}\s*\]/g);
    if (arrayMatches) {
      arrayMatches.forEach(str => {
        try {
          const cleaned = str.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
          const parsed = JSON.parse(cleaned);
          if (Array.isArray(parsed)) {
            parsed.forEach(p => {
              if (p && p.name && !products.some(existing => existing.name === p.name)) {
                products.push(p);
              }
            });
          }
        } catch(e) {}
      });
    }
  }
});

console.log(`Extracted ${products.length} products with full details:`);
console.log(JSON.stringify(products, null, 2));
