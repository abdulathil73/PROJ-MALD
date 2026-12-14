import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const recoveredCustomers = new Map();
const recoveredSuppliers = new Map();

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('latin1');
        
        // Scan for customer arrays / objects
        const custRegex = /\{[^{}]*"name"\s*:\s*"([^"]+)"[^{}]*"phone"\s*:\s*"([^"]+)"[^{}]*\}/g;
        let match;
        while ((match = custRegex.exec(str)) !== null) {
          const raw = match[0];
          const name = match[1];
          const phone = match[2];
          if (name && !name.includes('Spice') && !name.includes('Produce') && !name.includes('Maldives Imports')) {
            if (raw.includes('creditLimit') || raw.includes('gstNo')) {
              recoveredCustomers.set(name, { name, phone, raw: match[0] });
            } else {
              recoveredSuppliers.set(name, { name, phone, raw: match[0] });
            }
          }
        }

        // Also search for specific customer keys in localStorage
        const allCustMatches = str.match(/\{[^{}]*"gstNo"\s*:\s*"[^"]+"[^{}]*\}/g);
        if (allCustMatches) {
          allCustMatches.forEach(m => {
            const nameM = m.match(/"name"\s*:\s*"([^"]+)"/);
            const phoneM = m.match(/"phone"\s*:\s*"([^"]+)"/);
            const gstM = m.match(/"gstNo"\s*:\s*"([^"]+)"/);
            const addrM = m.match(/"address"\s*:\s*"([^"]+)"/);
            if (nameM && nameM[1]) {
              const name = nameM[1];
              const entry = {
                name,
                phone: phoneM ? phoneM[1] : "",
                gstNo: gstM ? gstM[1] : "",
                address: addrM ? addrM[1] : ""
              };
              if (m.includes('creditLimit') || m.includes('customer') || m.includes('MALDIVES')) {
                recoveredCustomers.set(name, entry);
              } else {
                recoveredSuppliers.set(name, entry);
              }
            }
          });
        }
      } catch(e) {}
    }
  }
} catch(e) {}

console.log("=== RECOVERED CUSTOMERS ===");
console.log(JSON.stringify(Array.from(recoveredCustomers.values()), null, 2));

console.log("\n=== RECOVERED SUPPLIERS ===");
console.log(JSON.stringify(Array.from(recoveredSuppliers.values()), null, 2));
