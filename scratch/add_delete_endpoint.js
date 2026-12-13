import fs from "fs";

let code = fs.readFileSync("server/index.ts", "utf-8");

const route = `
app.delete("/api/entries/:id", (req, res) => {
  try {
    const deleted = Database.deleteEntry(req.params.id);
    if (deleted) {
      res.json({ success: true, message: "Entry deleted successfully" });
    } else {
      res.status(404).json({ error: "Entry not found" });
    }
  } catch (e: any) {
    res.status(500).json({ error: e.message || "Failed to delete entry" });
  }
});
`;

if (!code.includes('app.delete("/api/entries/:id"')) {
  code = code.replace('app.post("/api/entries", (req, res) => {', route + '\napp.post("/api/entries", (req, res) => {');
  fs.writeFileSync("server/index.ts", code, "utf-8");
  console.log("Added DELETE /api/entries/:id endpoint to server/index.ts");
} else {
  console.log("Endpoint already exists");
}
