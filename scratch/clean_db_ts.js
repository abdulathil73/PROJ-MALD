import fs from "fs";

let content = fs.readFileSync("server/db.ts", "utf-8");

// Replace duplicate suppliers block
const dupRegex = /\];\s*\{\s*"id": "s1"[\s\S]*?\];/g;
content = content.replace(dupRegex, "];");

fs.writeFileSync("server/db.ts", content, "utf-8");
console.log("server/db.ts cleaned successfully!");
