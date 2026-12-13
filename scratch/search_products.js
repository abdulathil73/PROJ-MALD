import fs from 'fs';
import path from 'path';

const foundNames = new Set();

function searchDir(dir) {
  try {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      if (file === 'node_modules' || file === '.git' || file === '.vite') continue;
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        searchDir(fullPath);
      } else if (file.endsWith('.json') || file.endsWith('.jsonl') || file.endsWith('.txt') || file.endsWith('.ts') || file.endsWith('.tsx') || file.endsWith('.log')) {
        try {
          const content = fs.readFileSync(fullPath, 'utf8');
          const regex = /"name"\s*:\s*"([^"]+)"/g;
          let match;
          while ((match = regex.exec(content)) !== null) {
            const name = match[1];
            if (name && name.length > 2 && !name.includes('{') && !name.includes('<') && !name.includes('/') && !name.includes('\\')) {
              foundNames.add(`${name} (in ${path.basename(fullPath)})`);
            }
          }
        } catch (e) {}
      }
    }
  } catch (e) {}
}

searchDir('C:\\Users\\User\\.gemini\\antigravity');
searchDir('c:\\Users\\User\\Downloads\\Trading Company Website');

console.log("=== ALL FOUND NAMES IN DISK / LOGS ===");
Array.from(foundNames).sort().forEach(n => console.log(n));
