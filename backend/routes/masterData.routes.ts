import { Router } from "express";
import { pool } from "../db/index.js";
import { syncAllPartyLedgers } from "../services/partyLedgerSync.service.js";

const router = Router();

const makeId = (prefix: string, raw?: any) =>
  raw && String(raw).trim()
    ? String(raw).trim()
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

const rowToGroup = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  code: r.code || "",
  name: r.name,
  type: r.type || "Asset",
  description: r.description || "",
  nature: r.nature || "",
});

const rowToLedger = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  code: r.code || "",
  name: r.name,
  group: r.group_name || "",
  openingBalance: Number(r.opening_balance || 0),
  description: r.description || "",
});

const rowToCategory = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  name: r.name,
  hsnCode: r.hsn_code || "",
  gstRate: Number(r.gst_rate || 0),
  description: r.description || "",
});

const rowToUnit = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  shortName: r.short_name,
  fullName: r.full_name || "",
  decimalPlaces: Number(r.decimal_places ?? 2),
});

const rowToPacking = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  name: r.name,
  capacityKg: Number(r.capacity_kg || 0),
  capacityUnit: r.capacity_unit || "kg",
  material: r.material || "",
  notes: r.notes || "",
});

const rowToGodown = (r: any) => ({
  ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
  id: r.id,
  code: r.code,
  name: r.name,
  location: r.location || "",
  temperature: r.temperature || "Ambient Dry Storage",
  capacityKg: Number(r.capacity_kg || 0),
  managerName: r.manager_name || "",
  status: r.status || "Active",
  notes: r.notes || "",
});

// ─── COMBINED FETCH ──────────────────────────────────────────────────────────
router.get("/all", async (_req, res) => {
  try {
    try {
      await syncAllPartyLedgers();
    } catch (syncErr) {
      console.warn("syncAllPartyLedgers(/all) warning:", syncErr);
    }
    const [gRes, lRes, cRes, uRes, pkRes, gdRes] = await Promise.all([
      pool.query(`SELECT * FROM account_groups ORDER BY seq_order ASC`),
      pool.query(`SELECT * FROM account_ledgers ORDER BY seq_order ASC`),
      pool.query(`SELECT * FROM categories ORDER BY seq_order ASC`),
      pool.query(`SELECT * FROM units ORDER BY seq_order ASC`),
      pool.query(`SELECT * FROM packing_types ORDER BY seq_order ASC`),
      pool.query(`SELECT * FROM godowns ORDER BY seq_order ASC`),
    ]);
    res.json({
      groups: gRes.rows.map(rowToGroup),
      ledgers: lRes.rows.map(rowToLedger),
      categories: cRes.rows.map(rowToCategory),
      units: uRes.rows.map(rowToUnit),
      packings: pkRes.rows.map(rowToPacking),
      godowns: gdRes.rows.map(rowToGodown),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ACCOUNT GROUPS ──────────────────────────────────────────────────────────
router.get("/groups", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM account_groups ORDER BY seq_order ASC`);
    res.json(rows.map(rowToGroup));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/groups", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Group name is required." });
    const id = makeId("g", req.body?.id);
    const { id: _id, code = "", type = "Asset", description = "", nature = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO account_groups (id, code, name, type, description, nature, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, type = EXCLUDED.type,
         description = EXCLUDED.description, nature = EXCLUDED.nature, extra = EXCLUDED.extra
       RETURNING *`,
      [id, String(code), name, String(type), String(description), String(nature), JSON.stringify(extra)]
    );
    res.status(201).json(rowToGroup(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/groups/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Group name is required." });
    const { id: _id, code = "", type = "Asset", description = "", nature = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO account_groups (id, code, name, type, description, nature, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, type = EXCLUDED.type,
         description = EXCLUDED.description, nature = EXCLUDED.nature, extra = EXCLUDED.extra
       RETURNING *`,
      [id, String(code), name, String(type), String(description), String(nature), JSON.stringify(extra)]
    );
    res.json(rowToGroup(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/groups/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM account_groups WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ACCOUNT LEDGERS ─────────────────────────────────────────────────────────
router.get("/ledgers", async (_req, res) => {
  try {
    try {
      await syncAllPartyLedgers();
    } catch (syncErr) {
      console.warn("syncAllPartyLedgers(/ledgers) warning:", syncErr);
    }
    const { rows } = await pool.query(`SELECT * FROM account_ledgers ORDER BY seq_order ASC`);
    res.json(rows.map(rowToLedger));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/ledgers", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Ledger name is required." });
    const id = makeId("l", req.body?.id);
    const { id: _id, code = "", group = "", group_name = "", openingBalance = 0, description = "", ...extra } = req.body || {};
    const grp = String(group || group_name || "");
    const { rows } = await pool.query(
      `INSERT INTO account_ledgers (id, code, name, group_name, opening_balance, description, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, group_name = EXCLUDED.group_name,
         opening_balance = EXCLUDED.opening_balance, description = EXCLUDED.description, extra = EXCLUDED.extra
       RETURNING *`,
      [id, String(code), name, grp, Number(openingBalance || 0), String(description), JSON.stringify(extra)]
    );
    res.status(201).json(rowToLedger(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/ledgers/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Ledger name is required." });
    const { id: _id, code = "", group = "", group_name = "", openingBalance = 0, description = "", ...extra } = req.body || {};
    const grp = String(group || group_name || "").trim();

    // Preserve existing party metadata (partyType/partyId/partyName/autoLinked) and mark customGroup
    // when the user explicitly reassigns a party ledger to another group (e.g. SHIPMENT PAYABLE / PAYABLE).
    const existingRes = await pool.query(`SELECT group_name, extra FROM account_ledgers WHERE id = $1`, [id]);
    const existingRow = existingRes.rows[0];
    const existingExtra =
      existingRow?.extra && typeof existingRow.extra === "object" ? existingRow.extra : {};
    const mergedExtra: Record<string, any> = {
      ...existingExtra,
      ...extra,
    };
    const isPartyLedger =
      id.startsWith("l_supp_") ||
      id.startsWith("l_cust_") ||
      mergedExtra.partyType === "supplier" ||
      mergedExtra.partyType === "customer";
    if (isPartyLedger && grp) {
      const defaultPartyGroup =
        mergedExtra.partyType === "customer" || id.startsWith("l_cust_")
          ? "sundry debtors"
          : "sundry creditors";
      const grpLower = grp.toLowerCase();
      if (grpLower !== defaultPartyGroup) {
        mergedExtra.customGroup = true;
      } else {
        delete mergedExtra.customGroup;
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO account_ledgers (id, code, name, group_name, opening_balance, description, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, group_name = EXCLUDED.group_name,
         opening_balance = EXCLUDED.opening_balance, description = EXCLUDED.description, extra = EXCLUDED.extra
       RETURNING *`,
      [id, String(code), name, grp, Number(openingBalance || 0), String(description), JSON.stringify(mergedExtra)]
    );
    res.json(rowToLedger(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/ledgers/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM account_ledgers WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── CATEGORIES ──────────────────────────────────────────────────────────────
router.get("/categories", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM categories ORDER BY seq_order ASC`);
    res.json(rows.map(rowToCategory));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/categories", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Category name is required." });
    const id = makeId("cat", req.body?.id);
    const { id: _id, hsnCode = "", gstRate = 0, description = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO categories (id, name, hsn_code, gst_rate, description, extra)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, hsn_code = EXCLUDED.hsn_code,
         gst_rate = EXCLUDED.gst_rate, description = EXCLUDED.description, extra = EXCLUDED.extra
       RETURNING *`,
      [id, name, String(hsnCode), Number(gstRate || 0), String(description), JSON.stringify(extra)]
    );
    res.status(201).json(rowToCategory(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/categories/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Category name is required." });
    const { id: _id, hsnCode = "", gstRate = 0, description = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO categories (id, name, hsn_code, gst_rate, description, extra)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, hsn_code = EXCLUDED.hsn_code,
         gst_rate = EXCLUDED.gst_rate, description = EXCLUDED.description, extra = EXCLUDED.extra
       RETURNING *`,
      [id, name, String(hsnCode), Number(gstRate || 0), String(description), JSON.stringify(extra)]
    );
    res.json(rowToCategory(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/categories/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM categories WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── UNITS ───────────────────────────────────────────────────────────────────
router.get("/units", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM units ORDER BY seq_order ASC`);
    res.json(rows.map(rowToUnit));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/units", async (req, res) => {
  try {
    const shortName = String(req.body?.shortName || "").trim();
    if (!shortName) return res.status(400).json({ error: "Unit short name is required." });
    const id = makeId("u", req.body?.id);
    const { id: _id, fullName = "", decimalPlaces = 2, ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO units (id, short_name, full_name, decimal_places, extra)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         short_name = EXCLUDED.short_name, full_name = EXCLUDED.full_name,
         decimal_places = EXCLUDED.decimal_places, extra = EXCLUDED.extra
       RETURNING *`,
      [id, shortName, String(fullName), Number(decimalPlaces ?? 2), JSON.stringify(extra)]
    );
    res.status(201).json(rowToUnit(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/units/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const shortName = String(req.body?.shortName || "").trim();
    if (!shortName) return res.status(400).json({ error: "Unit short name is required." });
    const { id: _id, fullName = "", decimalPlaces = 2, ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO units (id, short_name, full_name, decimal_places, extra)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET
         short_name = EXCLUDED.short_name, full_name = EXCLUDED.full_name,
         decimal_places = EXCLUDED.decimal_places, extra = EXCLUDED.extra
       RETURNING *`,
      [id, shortName, String(fullName), Number(decimalPlaces ?? 2), JSON.stringify(extra)]
    );
    res.json(rowToUnit(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/units/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM units WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── PACKING TYPES ───────────────────────────────────────────────────────────
router.get("/packings", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM packing_types ORDER BY seq_order ASC`);
    res.json(rows.map(rowToPacking));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/packings", async (req, res) => {
  try {
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Packing name is required." });
    const id = makeId("pk", req.body?.id);
    const { id: _id, capacityKg = 0, capacityUnit = "kg", material = "", notes = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO packing_types (id, name, capacity_kg, capacity_unit, material, notes, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, capacity_kg = EXCLUDED.capacity_kg,
         capacity_unit = EXCLUDED.capacity_unit, material = EXCLUDED.material,
         notes = EXCLUDED.notes, extra = EXCLUDED.extra
       RETURNING *`,
      [id, name, Number(capacityKg || 0), String(capacityUnit || "kg"), String(material), String(notes), JSON.stringify(extra)]
    );
    res.status(201).json(rowToPacking(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/packings/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const name = String(req.body?.name || "").trim();
    if (!name) return res.status(400).json({ error: "Packing name is required." });
    const { id: _id, capacityKg = 0, capacityUnit = "kg", material = "", notes = "", ...extra } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO packing_types (id, name, capacity_kg, capacity_unit, material, notes, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name, capacity_kg = EXCLUDED.capacity_kg,
         capacity_unit = EXCLUDED.capacity_unit, material = EXCLUDED.material,
         notes = EXCLUDED.notes, extra = EXCLUDED.extra
       RETURNING *`,
      [id, name, Number(capacityKg || 0), String(capacityUnit || "kg"), String(material), String(notes), JSON.stringify(extra)]
    );
    res.json(rowToPacking(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/packings/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM packing_types WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GODOWNS / WAREHOUSES ────────────────────────────────────────────────────
router.get("/godowns", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM godowns ORDER BY seq_order ASC`);
    res.json(rows.map(rowToGodown));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/godowns", async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || (code ? `Godown ${code}` : "")).trim();
    if (!code && !name) return res.status(400).json({ error: "Godown code or name is required." });
    const finalCode = code || name.toUpperCase();
    const id = makeId("gdn", req.body?.id);
    const {
      id: _id,
      location = req.body?.address || "",
      temperature = req.body?.climateControl || req.body?.climate || "Ambient Dry Storage",
      capacityKg = req.body?.capacityTons || 0,
      managerName = req.body?.manager || "",
      status = "Active",
      notes = "",
      ...extra
    } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO godowns (id, code, name, location, temperature, capacity_kg, manager_name, status, notes, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, location = EXCLUDED.location,
         temperature = EXCLUDED.temperature, capacity_kg = EXCLUDED.capacity_kg,
         manager_name = EXCLUDED.manager_name, status = EXCLUDED.status,
         notes = EXCLUDED.notes, extra = EXCLUDED.extra
       RETURNING *`,
      [id, finalCode, name, String(location), String(temperature), Number(capacityKg || 0), String(managerName), String(status), String(notes), JSON.stringify(extra)]
    );
    res.status(201).json(rowToGodown(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/godowns/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const code = String(req.body?.code || "").trim().toUpperCase();
    const name = String(req.body?.name || (code ? `Godown ${code}` : "")).trim();
    if (!code && !name) return res.status(400).json({ error: "Godown code or name is required." });
    const finalCode = code || name.toUpperCase();
    const {
      id: _id,
      location = req.body?.address || "",
      temperature = req.body?.climateControl || req.body?.climate || "Ambient Dry Storage",
      capacityKg = req.body?.capacityTons || 0,
      managerName = req.body?.manager || "",
      status = "Active",
      notes = "",
      ...extra
    } = req.body || {};
    const { rows } = await pool.query(
      `INSERT INTO godowns (id, code, name, location, temperature, capacity_kg, manager_name, status, notes, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, name = EXCLUDED.name, location = EXCLUDED.location,
         temperature = EXCLUDED.temperature, capacity_kg = EXCLUDED.capacity_kg,
         manager_name = EXCLUDED.manager_name, status = EXCLUDED.status,
         notes = EXCLUDED.notes, extra = EXCLUDED.extra
       RETURNING *`,
      [id, finalCode, name, String(location), String(temperature), Number(capacityKg || 0), String(managerName), String(status), String(notes), JSON.stringify(extra)]
    );
    res.json(rowToGodown(rows[0]));
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/godowns/:idOrCode", async (req, res) => {
  try {
    const key = req.params.idOrCode;
    await pool.query(`DELETE FROM godowns WHERE id = $1 OR UPPER(code) = UPPER($1)`, [key]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
