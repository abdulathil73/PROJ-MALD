const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf-8');
const lines = content.split('\n');

lines.forEach((line, idx) => {
  if (line.includes('interface InvoiceItem') || line.includes('type InvoiceItem')) {
    console.log(`L${idx + 1}: ${line}`);
    for (let i = idx; i < idx + 25; i++) {
      console.log(`L${i + 1}: ${lines[i]}`);
    }
  }
});
