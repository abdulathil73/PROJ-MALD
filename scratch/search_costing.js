const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf8');
const lines = content.split('\n');

lines.forEach((line, i) => {
  if (line.includes('case "sales"') || line.includes('case "sales-billing"') || line.includes('case "reports') || line.includes('case "costing')) {
    console.log(`${i+1}: ${line.substring(0, 100)}`);
  }
});
