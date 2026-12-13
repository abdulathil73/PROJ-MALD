import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const recoveredProducts = [];

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const content = fs.readFileSync(fullPath, 'utf8');
        // Look for substrings that match product structures
        const regex = /\{[^{}]*"name"\s*:\s*"([^"]+)"[^{}]*"category"\s*:\s*"([^"]+)"[^{}]*\}/g;
        let match;
        while ((match = regex.exec(content)) !== null) {
          recoveredProducts.push({
            file,
            raw: match[0],
            name: match[1],
            category: match[2]
          });
        }
        
        // Also look for products array in localStorage keys like company_..._products or trading_app_products
        const strRegex = /"name"\s*:\s*"([A-Z0-9\s\(\)\-\.\/]{3,50})"/g;
        let smatch;
        while ((smatch = strRegex.exec(content)) !== null) {
          const name = smatch[1];
          if (!recoveredProducts.some(p => p.name === name)) {
            recoveredProducts.push({ name, file });
          }
        }
      } catch(e) {}
    }
  }
} catch(e) {}

console.log("=== ALL RECOVERED PRODUCT OBJECTS & NAMES FROM CHROME ===");
console.log(JSON.stringify(recoveredProducts, null, 2));
