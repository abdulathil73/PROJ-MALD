const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf8');
const lines = content.split('\n');

lines.forEach((line, i) => {
  if (i >= 4300 && i <= 4800) {
    if (line.includes('pricePerUnit') || line.includes('price') || line.includes('rate') || line.includes('handleAddLine') || line.includes('priceInput') || line.includes('warning') || line.includes('alert')) {
      console.log(`${i+1}: ${line}`);
    }
  }
});
