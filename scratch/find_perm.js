const fs = require('fs');
const content = fs.readFileSync('./src/app/App.tsx', 'utf-8');
const lines = content.split('\n');

lines.forEach((line, idx) => {
  if (line.includes('allowedFeatures') || line.includes('isFeaturePermitted') || line.includes('allowed_features')) {
    console.log(`L${idx + 1}: ${line.trim()}`);
  }
});
