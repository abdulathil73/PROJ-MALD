const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf8');
const lines = content.split('\n');

lines.forEach((line, i) => {
  if (i >= 4225 && i <= 4300) {
    console.log(`${i+1}: ${line}`);
  }
});
