import fs from 'fs';
import path from 'path';

function searchAppData(dir, targetStr) {
  try {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          if (!file.includes('Windows') && !file.includes('Program Files')) {
            searchAppData(fullPath, targetStr);
          }
        } else if (file.endsWith('.localstorage') || file.endsWith('.log') || file.endsWith('.ldb') || file.endsWith('.sqlite') || file.endsWith('.json')) {
          try {
            const buf = fs.readFileSync(fullPath);
            if (buf.includes(targetStr)) {
              console.log("FOUND IN APPDATA FILE: " + fullPath);
              // Try to extract readable strings around targetStr
              const str = buf.toString('utf8');
              const idx = str.indexOf(targetStr);
              if (idx !== -1) {
                console.log("Snippet: " + str.substring(Math.max(0, idx - 100), Math.min(str.length, idx + 300)));
              }
            }
          } catch(e) {}
        }
      } catch(e) {}
    }
  } catch(e) {}
}

console.log("Searching Chrome / Edge / Local Storage in AppData...");
searchAppData('C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data', 'trading_app_products');
searchAppData('C:\\Users\\User\\AppData\\Local\\Microsoft\\Edge\\User Data', 'trading_app_products');
searchAppData('C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data', 'company_');
searchAppData('C:\\Users\\User\\AppData\\Local\\Microsoft\\Edge\\User Data', 'company_');
searchAppData('C:\\Users\\User\\AppData\\Local\\Temp', 'trading_app_products');
