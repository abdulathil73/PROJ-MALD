import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const customers = new Map();
const suppliers = new Map();

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('latin1');
        
        // Match JSON arrays of customers / suppliers
        const matches = str.match(/\[\s*\{[^\}\]]*"gstNo"[^\}\]]*\}\s*\]/g);
        if (matches) {
          matches.forEach(m => {
            try {
              const cleaned = m.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
              const parsed = JSON.parse(cleaned);
              if (Array.isArray(parsed)) {
                parsed.forEach(item => {
                  if (item && item.name) {
                    if (item.creditLimitDays !== undefined || item.creditLimitAmount !== undefined || item.id?.startsWith('c_') || item.id?.startsWith('cust')) {
                      customers.set(item.name, item);
                    } else {
                      suppliers.set(item.name, item);
                    }
                  }
                });
              }
            } catch(e) {}
          });
        }

        // Match individual JSON objects
        const objMatches = str.match(/\{[^{}]*"name"\s*:\s*"[^"]+"[^{}]*"gstNo"\s*:\s*"[^"]+"[^{}]*\}/g);
        if (objMatches) {
          objMatches.forEach(o => {
            try {
              const cleaned = o.replace(/[\x00-\x1F\x7F-\x9F]/g, " ");
              const p = JSON.parse(cleaned);
              if (p && p.name) {
                if (p.creditLimitDays !== undefined || p.creditLimitAmount !== undefined || p.id?.startsWith('c_')) {
                  customers.set(p.name, p);
                } else {
                  suppliers.set(p.name, p);
                }
              }
            } catch(e) {}
          });
        }
      } catch(e) {}
    }
  }
} catch(e) {}

console.log("=== ALL DETECTED CUSTOMERS ===");
console.log(JSON.stringify(Array.from(customers.values()), null, 2));

console.log("=== ALL DETECTED SUPPLIERS ===");
console.log(JSON.stringify(Array.from(suppliers.values()), null, 2));
