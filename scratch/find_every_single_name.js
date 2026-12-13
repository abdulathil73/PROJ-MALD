import fs from 'fs';
import path from 'path';

const leveldbDir = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Local Storage\\leveldb';

const allStrings = new Set();

try {
  const files = fs.readdirSync(leveldbDir);
  for (const file of files) {
    if (file.endsWith('.ldb') || file.endsWith('.log')) {
      const fullPath = path.join(leveldbDir, file);
      try {
        const buf = fs.readFileSync(fullPath);
        const str = buf.toString('latin1');
        
        // Extract all uppercase/mixed strings with spaces that look like business or person names
        const matches = str.match(/[A-Za-z0-9\s\(\)\-\.\,\&]{3,40}/g);
        if (matches) {
          matches.forEach(m => {
            const trimmed = m.trim();
            if (
              trimmed.length >= 3 &&
              !trimmed.includes('http') &&
              !trimmed.includes('React') &&
              !trimmed.includes('function') &&
              !trimmed.includes('version') &&
              !trimmed.includes('Schema') &&
              !trimmed.includes('undefined') &&
              !trimmed.includes('content') &&
              !trimmed.includes('chrome') &&
              !trimmed.includes('Google') &&
              !trimmed.includes('Object')
            ) {
              allStrings.add(trimmed);
            }
          });
        }
      } catch(e) {}
    }
  }
} catch(e) {}

console.log(`Extracted ${allStrings.size} candidate strings from LevelDB.`);
const arr = Array.from(allStrings).sort();
fs.writeFileSync('c:\\Users\\User\\Downloads\\Trading Company Website\\scratch\\all_extracted_strings.txt', arr.join('\n'), 'utf-8');
console.log("Saved to scratch/all_extracted_strings.txt!");
