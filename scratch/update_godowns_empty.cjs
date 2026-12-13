const fs = require("fs");
const path = require("path");

const dataPath = path.join(__dirname, "..", "server", "data.json");
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
const godowns = ["CGD", "CGP", "CGU", "CSD", "CSU"];

data.products = data.products.map(p => {
  const gs = {};
  godowns.forEach(g => { gs[g] = 0; });
  return { ...p, stock: 0, godownStocks: gs };
});

fs.writeFileSync(dataPath, JSON.stringify(data, null, 2), "utf8");
console.log("Successfully updated server/data.json with empty godown stocks across all products.");
