import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const allExtractedProducts = new Map();

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('utf8');
        // Match JSON array or objects containing "name"
        const matches = str.match(/\{[^{}]*"name"\s*:\s*"[^"]+"[^{}]*\}/g);
        if (matches) {
          for (const m of matches) {
            try {
              const cleaned = m.replace(/[\x00-\x1F\x7F-\x9F]/g, "");
              const p = JSON.parse(cleaned);
              if (p && p.name) {
                allExtractedProducts.set(p.name, p);
              }
            } catch(e) {
              // Try regex extraction of name, category, unit, buyPrice, sellPrice
              const nameMatch = m.match(/"name"\s*:\s*"([^"]+)"/);
              if (nameMatch && nameMatch[1]) {
                const name = nameMatch[1];
                if (!allExtractedProducts.has(name)) {
                  allExtractedProducts.set(name, { rawSnippet: m });
                }
              }
            }
          }
        }
        
        // Also look for products key in localStorage dumps
        const prodKeys = str.match(/\[\s*\{[^\}\]]*"name"\s*:\s*"[^"]+"[^\}\]]*\}\s*\]/g);
        if (prodKeys) {
          for (const pk of prodKeys) {
            try {
              const cleaned = pk.replace(/[\x00-\x1F\x7F-\x9F]/g, "");
              const arr = JSON.parse(cleaned);
              if (Array.isArray(arr)) {
                arr.forEach(item => {
                  if (item && item.name) allExtractedProducts.set(item.name, item);
                });
              }
            } catch(e) {}
          }
        }
      } catch(e) {}
    }
  }
} catch(e) {
  console.error(e);
}

console.log("=== RECOVERED PRODUCTS FROM CHROME LEVELDB ===");
for (const [name, data] of allExtractedProducts.entries()) {
  console.log(`\nProduct: ${name}`);
  console.log(JSON.stringify(data, null, 2));
}
