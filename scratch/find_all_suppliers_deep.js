import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const supplierStrings = new Set();
const supplierObjects = [];

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('latin1');
        
        // Scan for suppliers arrays in company_..._suppliers
        let idx = 0;
        while ((idx = str.indexOf('_suppliers', idx)) !== -1) {
          const snippet = str.substring(Math.max(0, idx - 20), Math.min(str.length, idx + 1500));
          console.log(`\n=== FOUND _suppliers IN ${file} AT POS ${idx} ===`);
          console.log(snippet.replace(/[\x00-\x1F\x7F-\x9F]/g, " "));
          idx += 10;
        }
      } catch(e) {}
    }
  }
} catch(e) {}
