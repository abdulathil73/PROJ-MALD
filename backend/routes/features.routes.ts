import { Router } from "express";
import { Database, pool, withTransaction, getActiveCompanyId } from "../db/index.js";

const router = Router();

const makeId = (prefix: string, raw?: any) =>
  raw && String(raw).trim()
    ? String(raw).trim()
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

// ─── DB SUMMARY ACROSS ALL FEATURE TABLES ────────────────────────────────────
router.get("/db-summary", async (_req, res) => {
  try {
    const tables = [
      "products",
      "customers",
      "suppliers",
      "users",
      "stock_entries",
      "invoice_items",
      "entry_payments",
      "vouchers",
      "spoilages",
      "account_groups",
      "account_ledgers",
      "categories",
      "units",
      "packing_types",
      "godowns",
      "attendance_records",
      "salary_sheets",
      "closing_stocks",
      "offers",
      "costing_records",
      "company_documents",
      "ai_audit_logs",
      "ai_chat_history",
    ];
    const selectExprs = tables.map((t) => `(SELECT COUNT(*)::int FROM ${t}) AS "${t}"`).join(", ");
    const { rows } = await pool.query(`SELECT ${selectExprs}`);
    const row = rows[0] || {};
    const counts: Record<string, number> = {};
    for (const t of tables) {
      counts[t] = Number(row[t] ?? 0);
    }
    res.json({
      companyId: getActiveCompanyId(),
      tableCount: tables.length,
      tables: counts,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── ATTENDANCE RECORDS ──────────────────────────────────────────────────────
router.get("/attendance", async (req, res) => {
  try {
    const date = typeof req.query.date === "string" ? req.query.date.trim() : "";
    const month = typeof req.query.month === "string" ? req.query.month.trim() : "";
    let rows: any[];
    if (date) {
      rows = (await pool.query(`SELECT * FROM attendance_records WHERE date = $1 ORDER BY employee_id ASC`, [date])).rows;
    } else if (month) {
      rows = (await pool.query(`SELECT * FROM attendance_records WHERE date LIKE $1 ORDER BY date ASC, employee_id ASC`, [`${month}%`])).rows;
    } else {
      rows = (await pool.query(`SELECT * FROM attendance_records ORDER BY date DESC, employee_id ASC`)).rows;
    }
    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        date: r.date,
        employeeId: r.employee_id,
        employeeName: r.employee_name || "",
        status: r.status || "Present",
        remark: r.remark || "",
        updatedAt: r.updated_at,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/attendance", async (req, res) => {
  try {
    const date = String(req.body?.date || "").trim();
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    if (!date) return res.status(400).json({ error: "Attendance date is required." });

    // Deduplicate by employeeId (keep last entry) so PostgreSQL multi-row ON CONFLICT never collides in-batch
    const dedupedMap = new Map<string, any>();
    for (const rec of records) {
      const empId = String(rec?.employeeId || rec?.id || "").trim();
      if (!empId) continue;
      dedupedMap.set(empId, rec);
    }
    const validRecords = Array.from(dedupedMap.entries());

    if (validRecords.length > 0) {
      await withTransaction(async (client) => {
        const CHUNK_SIZE = 200;
        for (let start = 0; start < validRecords.length; start += CHUNK_SIZE) {
          const chunk = validRecords.slice(start, start + CHUNK_SIZE);
          const values: any[] = [];
          const placeholders = chunk.map(([empId, rec], idx) => {
            const base = idx * 7;
            values.push(
              `att_${date}_${empId}`,
              date,
              empId,
              String(rec?.employeeName || ""),
              String(rec?.status || "Present"),
              String(rec?.remark || ""),
              JSON.stringify({})
            );
            return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},NOW())`;
          });
          await client.query(
            `INSERT INTO attendance_records (id, date, employee_id, employee_name, status, remark, extra, updated_at)
             VALUES ${placeholders.join(", ")}
             ON CONFLICT (date, employee_id) DO UPDATE SET
               employee_name = EXCLUDED.employee_name,
               status = EXCLUDED.status,
               remark = EXCLUDED.remark,
               extra = EXCLUDED.extra,
               updated_at = NOW()`,
            values
          );
        }
      });
    }

    res.status(201).json({ ok: true, date, savedCount: records.length });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ─── SALARY SHEETS ───────────────────────────────────────────────────────────
router.get("/salary-sheets", async (req, res) => {
  try {
    const month = typeof req.query.month === "string" ? req.query.month.trim() : "";
    const rows = month
      ? (await pool.query(`SELECT * FROM salary_sheets WHERE month = $1 ORDER BY employee_id ASC`, [month])).rows
      : (await pool.query(`SELECT * FROM salary_sheets ORDER BY month DESC, employee_id ASC`)).rows;

    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        month: r.month,
        employeeId: r.employee_id,
        employeeName: r.employee_name || "",
        workedDays: Number(r.worked_days ?? 30),
        overtimeHours: Number(r.overtime_hours || 0),
        deductions: Number(r.deductions || 0),
        netPayable: Number(r.net_payable || 0),
        creditAccount: r.credit_account || "",
        updatedAt: r.updated_at,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/salary-sheets", async (req, res) => {
  try {
    const month = String(req.body?.month || "").trim();
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    const creditAccount = String(req.body?.creditAccount || "").trim();
    if (!month) return res.status(400).json({ error: "Salary sheet month (YYYY-MM) is required." });

    // Deduplicate by employeeId (keep last entry) so PostgreSQL multi-row ON CONFLICT never collides in-batch
    const dedupedMap = new Map<string, any>();
    for (const rec of records) {
      const empId = String(rec?.employeeId || rec?.id || "").trim();
      if (!empId) continue;
      dedupedMap.set(empId, rec);
    }
    const validRecords = Array.from(dedupedMap.entries());

    if (validRecords.length > 0) {
      await withTransaction(async (client) => {
        const CHUNK_SIZE = 200;
        for (let start = 0; start < validRecords.length; start += CHUNK_SIZE) {
          const chunk = validRecords.slice(start, start + CHUNK_SIZE);
          const values: any[] = [];
          const placeholders = chunk.map(([empId, rec], idx) => {
            const base = idx * 10;
            values.push(
              `sal_${month}_${empId}`,
              month,
              empId,
              String(rec?.employeeName || ""),
              Number(rec?.workedDays ?? 30),
              Number(rec?.overtimeHours || 0),
              Number(rec?.deductions || 0),
              Number(rec?.netPayable || 0),
              creditAccount,
              JSON.stringify({})
            );
            return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},NOW())`;
          });
          await client.query(
            `INSERT INTO salary_sheets (
               id, month, employee_id, employee_name, worked_days, overtime_hours,
               deductions, net_payable, credit_account, extra, updated_at
             ) VALUES ${placeholders.join(", ")}
             ON CONFLICT (month, employee_id) DO UPDATE SET
               employee_name = EXCLUDED.employee_name,
               worked_days = EXCLUDED.worked_days,
               overtime_hours = EXCLUDED.overtime_hours,
               deductions = EXCLUDED.deductions,
               net_payable = EXCLUDED.net_payable,
               credit_account = EXCLUDED.credit_account,
               extra = EXCLUDED.extra,
               updated_at = NOW()`,
            values
          );
        }
      });
    }

    res.status(201).json({ ok: true, month, savedCount: records.length });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ─── DAILY CLOSING STOCKS & PHYSICAL STOCK HISTORY ───────────────────────────
router.get("/closing-stocks", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM closing_stocks ORDER BY date DESC, posted_at DESC, seq_order DESC`);
    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        date: r.date,
        companyId: getActiveCompanyId(),
        godownId: r.godown_id || "all",
        items: Array.isArray(r.items) ? r.items : [],
        postedAt: r.posted_at || r.created_at,
        postedBy: r.posted_by || "",
        seqOrder: Number(r.seq_order || 0),
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/closing-stocks", async (req, res) => {
  try {
    const date = String(req.body?.date || "").trim();
    const rawGodownId = String(req.body?.godownId || "all").trim();
    const godownId =
      !rawGodownId || rawGodownId.toLowerCase() === "all"
        ? "all"
        : rawGodownId.replace(/^Godown\s+/i, "").trim().toUpperCase();
    if (!date) return res.status(400).json({ error: "Closing stock date is required." });
    const requestedId = makeId("closing", req.body?.id);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const incomingEntryItems = Array.isArray(req.body?.entryItems) ? req.body.entryItems : undefined;
    const incomingTotalAddedQty = Number(req.body?.totalAddedQty || 0);
    const incomingTotalAddedVal = Number(req.body?.totalAddedVal || 0);
    const postedAt = String(req.body?.postedAt || new Date().toISOString());
    const postedBy = String(req.body?.postedBy || "Admin");
    const syncGodownStock = req.body?.syncGodownStock !== false;

    const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;
    const resolveAdded = (it: any): number => {
      if (!it) return 0;
      if (typeof it.addedQty === "number" && it.addedQty > 0) return round4(it.addedQty);
      if (typeof it.pendingAddQty === "number" && it.pendingAddQty > 0) return round4(it.pendingAddQty);
      if (typeof it.unitQty === "number" && it.unitQty > 0) return round4(it.unitQty);
      if (typeof it.enteredPhysicalQty === "number" && it.enteredPhysicalQty > 0) {
        const mult = Number(it.packMultiplier) || 0;
        return round4(mult > 0 ? it.enteredPhysicalQty * mult : it.enteredPhysicalQty);
      }
      return 0;
    };
    const collectExpiries = (it: any): string[] => {
      const raw: string[] = [];
      if (Array.isArray(it?.expiryDates)) raw.push(...it.expiryDates.map((d: any) => String(d || "").trim()));
      if (it?.expiryDate) raw.push(String(it.expiryDate).trim());
      if (Array.isArray(it?.expiryBatches)) {
        for (const b of it.expiryBatches) {
          if (b?.expiryDate) raw.push(String(b.expiryDate).trim());
        }
      }
      return Array.from(new Set(raw.filter(Boolean))).sort();
    };

    let finalId = requestedId;
    let finalItems = items;
    let finalExtraPayload: Record<string, any> = {
      status: "posted",
      ...(incomingEntryItems ? { entryItems: incomingEntryItems, enteredCount: incomingEntryItems.length } : {}),
      ...(incomingTotalAddedQty > 0 ? { totalAddedQty: incomingTotalAddedQty } : {}),
      ...(incomingTotalAddedVal > 0 ? { totalAddedVal: incomingTotalAddedVal } : {}),
    };
    let syncedProducts: Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }> = [];
    let finalSeqOrder = 0;
    let updatedInPlace = false;

    await withTransaction(async (client) => {
      // Clear only unposted drafts for this (date, godown) — preserve all previously posted physical stock entries in history!
      await client.query(
        `DELETE FROM closing_stocks
         WHERE date = $1
           AND LOWER(TRIM(godown_id)) = LOWER(TRIM($2))
           AND COALESCE(extra->>'status', '') = 'draft'`,
        [date, godownId]
      );

      // Check if a posted entry already exists for this exact (date, godown) so edits/additions
      // update the SAME entry in place with the combined stock instead of creating a duplicate entry.
      const existingPostedRes = await client.query(
        `SELECT * FROM closing_stocks
         WHERE date = $1
           AND LOWER(TRIM(godown_id)) = LOWER(TRIM($2))
           AND COALESCE(extra->>'status', 'posted') <> 'draft'
         ORDER BY seq_order DESC
         LIMIT 1`,
        [date, godownId]
      );

      if (existingPostedRes.rows.length > 0) {
        const existingRow = existingPostedRes.rows[0];
        const existingExtra =
          existingRow.extra && typeof existingRow.extra === "object" ? existingRow.extra : {};
        const prevItems: any[] = Array.isArray(existingRow.items) ? existingRow.items : [];
        const prevEntryItems: any[] =
          Array.isArray(existingExtra.entryItems) && existingExtra.entryItems.length > 0
            ? existingExtra.entryItems
            : prevItems.filter((it) => resolveAdded(it) > 0);

        const mergedEntryMap = new Map<string, any>();
        for (const prevIt of prevEntryItems) {
          if (prevIt?.productId) {
            mergedEntryMap.set(prevIt.productId, { ...prevIt });
          }
        }

        const newEntered =
          Array.isArray(incomingEntryItems) && incomingEntryItems.length > 0
            ? incomingEntryItems
            : items.filter((it: any) => resolveAdded(it) > 0);

        for (const newIt of newEntered) {
          if (!newIt?.productId) continue;
          const prevIt = mergedEntryMap.get(newIt.productId);
          if (!prevIt) {
            mergedEntryMap.set(newIt.productId, { ...newIt, isDraft: false });
          } else {
            const prevAdded = resolveAdded(prevIt);
            const nextAdded = resolveAdded(newIt);
            const combinedAdded = round4(prevAdded + nextAdded);
            const mult = Number(newIt.packMultiplier ?? prevIt.packMultiplier ?? 0);
            const prevPhy = Number(prevIt.enteredPhysicalQty || 0);
            const nextPhy = Number(newIt.enteredPhysicalQty || 0);
            const combinedPhy =
              mult > 0
                ? round4(prevPhy + nextPhy > 0 ? prevPhy + nextPhy : combinedAdded / mult)
                : combinedAdded;
            const combinedUnit = mult > 0 ? combinedAdded : undefined;
            const mergedExpiries = Array.from(
              new Set([...collectExpiries(prevIt), ...collectExpiries(newIt)])
            ).sort();
            const prevBatches = Array.isArray(prevIt.expiryBatches) ? prevIt.expiryBatches : [];
            const nextBatches = Array.isArray(newIt.expiryBatches) ? newIt.expiryBatches : [];
            const mergedBatches = [...prevBatches, ...nextBatches].filter(
              (b) => b && (Boolean(b.expiryDate) || Number(b.effectiveQty) > 0)
            );
            mergedEntryMap.set(newIt.productId, {
              ...prevIt,
              ...newIt,
              openingStock:
                typeof prevIt.openingStock === "number" ? prevIt.openingStock : Number(newIt.openingStock || 0),
              addedQty: combinedAdded,
              enteredPhysicalQty: combinedPhy,
              ...(mult > 0
                ? {
                    unitQty: combinedUnit,
                    packMultiplier: mult,
                    packSpec: newIt.packSpec || prevIt.packSpec,
                  }
                : { unitQty: undefined }),
              expiryDate: mergedExpiries[0] || undefined,
              expiryDates: mergedExpiries.length > 0 ? mergedExpiries : undefined,
              expiryBatches: mergedBatches.length > 0 ? mergedBatches : undefined,
              isDraft: false,
            });
          }
        }

        const mergedEntryItems = Array.from(mergedEntryMap.values());
        const mergedTotalAddedQty = round4(
          mergedEntryItems.reduce((sum, it) => sum + resolveAdded(it), 0)
        );
        const mergedTotalAddedVal = round4(
          mergedEntryItems.reduce(
            (sum, it) => sum + resolveAdded(it) * (Number(it.pricePerUnit) || 0),
            0
          )
        );

        // Reflect combined entered quantities & expiry lists on the full snapshot items array too
        finalItems = items.map((it: any) => {
          const merged = it?.productId ? mergedEntryMap.get(it.productId) : undefined;
          if (!merged) return it;
          return {
            ...it,
            enteredPhysicalQty: merged.enteredPhysicalQty,
            ...(merged.packMultiplier
              ? {
                  unitQty: merged.unitQty,
                  packMultiplier: merged.packMultiplier,
                  packSpec: merged.packSpec,
                }
              : {}),
            expiryDate: merged.expiryDate,
            expiryDates: merged.expiryDates,
            expiryBatches: merged.expiryBatches,
          };
        });

        finalExtraPayload = {
          ...existingExtra,
          status: "posted",
          entryItems: mergedEntryItems,
          enteredCount: mergedEntryItems.length,
          totalAddedQty: mergedTotalAddedQty,
          totalAddedVal: mergedTotalAddedVal,
          editedAt: postedAt,
          editedBy: postedBy,
        };
        finalId = existingRow.id;
        finalSeqOrder = Number(existingRow.seq_order || 0);
        updatedInPlace = true;

        await client.query(
          `UPDATE closing_stocks
           SET items = $2, posted_at = $3, posted_by = $4, extra = $5
           WHERE id = $1`,
          [finalId, JSON.stringify(finalItems), postedAt, postedBy, JSON.stringify(finalExtraPayload)]
        );
      } else {
        const ins = await client.query(
          `INSERT INTO closing_stocks (id, date, godown_id, items, posted_at, posted_by, extra)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING seq_order`,
          [finalId, date, godownId, JSON.stringify(finalItems), postedAt, postedBy, JSON.stringify(finalExtraPayload)]
        );
        finalSeqOrder = Number(ins.rows?.[0]?.seq_order || 0);
      }

      if (syncGodownStock && godownId !== "all" && finalItems.length > 0) {
        syncedProducts = await Database.syncPhysicalStockItemsToGodown(client, {
          date,
          godownId,
          items: finalItems,
          onlyWhenChanged: true,
        });
      }
    });

    res.status(updatedInPlace ? 200 : 201).json({
      ...finalExtraPayload,
      id: finalId,
      date,
      companyId: getActiveCompanyId(),
      godownId,
      items: finalItems,
      postedAt,
      postedBy,
      seqOrder: finalSeqOrder,
      updatedInPlace,
      syncedProducts,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/closing-stocks/item", async (req, res) => {
  try {
    const date = String(req.body?.date || "").trim();
    const rawGodownId = String(req.body?.godownId || "all").trim();
    const godownId =
      !rawGodownId || rawGodownId.toLowerCase() === "all"
        ? "all"
        : rawGodownId.replace(/^Godown\s+/i, "").trim().toUpperCase();
    const item = req.body?.item;
    if (!date) return res.status(400).json({ error: "Closing stock date is required." });
    if (!item || !item.productId) {
      return res.status(400).json({ error: "Product item with productId is required." });
    }
    const postedAt = String(req.body?.postedAt || new Date().toISOString());
    const postedBy = String(req.body?.postedBy || "Admin");
    // By default, single-item Enter saves a draft entry WITHOUT storing into godown stock.
    // Live godown stock is updated only when Post Closing runs (syncGodownStock: true).
    const syncGodownStock = Boolean(req.body?.syncGodownStock);

    let savedRecord: any = null;
    let syncedProducts: Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }> = [];

    await withTransaction(async (client) => {
      if (syncGodownStock && godownId !== "all") {
        syncedProducts = await Database.syncPhysicalStockItemsToGodown(client, {
          date,
          godownId,
          items: [item],
          onlyWhenChanged: false,
        });
      }

      const synced = syncedProducts.find((p) => p.productId === item.productId);
      const mergedItem = {
        ...item,
        isDraft: !syncGodownStock,
        ...(synced ? { godownBreakdown: synced.godownStocks } : {}),
      };

      // Look for an existing draft row first so previously posted physical stock history snapshots stay immutable
      const existingRes = !syncGodownStock
        ? await client.query(
            `SELECT * FROM closing_stocks
             WHERE date = $1
               AND LOWER(TRIM(godown_id)) = LOWER(TRIM($2))
               AND COALESCE(extra->>'status', '') = 'draft'
             ORDER BY seq_order DESC
             LIMIT 1`,
            [date, godownId]
          )
        : await client.query(
            `SELECT * FROM closing_stocks
             WHERE date = $1 AND LOWER(TRIM(godown_id)) = LOWER(TRIM($2))
             ORDER BY seq_order DESC
             LIMIT 1`,
            [date, godownId]
          );

      if (existingRes.rows.length > 0) {
        const existingRow = existingRes.rows[0];
        const prevItems: any[] = Array.isArray(existingRow.items) ? existingRow.items : [];
        const idx = prevItems.findIndex((i) => i && i.productId === mergedItem.productId);
        const nextItems =
          idx >= 0
            ? prevItems.map((i, k) => (k === idx ? mergedItem : i))
            : [...prevItems, mergedItem];
        const nextStatus = syncGodownStock ? "posted" : "draft";
        const nextExtra = {
          ...(existingRow.extra && typeof existingRow.extra === "object" ? existingRow.extra : {}),
          status: nextStatus,
        };

        await client.query(
          `UPDATE closing_stocks SET items = $2, posted_at = $3, posted_by = $4, godown_id = $5, extra = $6 WHERE id = $1`,
          [existingRow.id, JSON.stringify(nextItems), postedAt, postedBy, godownId, JSON.stringify(nextExtra)]
        );
        savedRecord = {
          id: existingRow.id,
          date,
          companyId: getActiveCompanyId(),
          godownId,
          items: nextItems,
          postedAt,
          postedBy,
          status: nextStatus,
        };
      } else {
        const id = makeId("closing", `closing-${date}-${godownId}-${Date.now()}`);
        const nextItems = [mergedItem];
        const nextStatus = syncGodownStock ? "posted" : "draft";
        await client.query(
          `INSERT INTO closing_stocks (id, date, godown_id, items, posted_at, posted_by, extra)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, date, godownId, JSON.stringify(nextItems), postedAt, postedBy, JSON.stringify({ status: nextStatus })]
        );
        savedRecord = {
          id,
          date,
          companyId: getActiveCompanyId(),
          godownId,
          items: nextItems,
          postedAt,
          postedBy,
          status: nextStatus,
        };
      }
    });

    res.status(200).json({
      record: savedRecord,
      syncedProduct: syncedProducts[0] || null,
      godownId,
      isDraft: !syncGodownStock,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/closing-stocks/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM closing_stocks WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Edit an existing Physical Stock History entry (Draft OR Posted).
// - Draft records update in-place without touching live godown stock unless `completeDraft: true`.
// - Posted records atomically reconcile stock deltas into `stock_entries` (`physical_adjustment`)
//   and `products.godown_stocks` / `products.stock` inside one DB transaction.
router.put("/closing-stocks/:id", async (req, res) => {
  try {
    const id = String(req.params.id || "").trim();
    if (!id) return res.status(400).json({ error: "Closing stock record ID is required." });

    const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000;
    const normExpiries = (it: any): string[] => {
      const raw: string[] = [];
      if (Array.isArray(it?.expiryBatches)) {
        for (const b of it.expiryBatches) {
          if (b?.expiryDate) raw.push(String(b.expiryDate).trim());
        }
      }
      if (Array.isArray(it?.expiryDates)) {
        for (const d of it.expiryDates) {
          if (d) raw.push(String(d).trim());
        }
      }
      if (it?.expiryDate) raw.push(String(it.expiryDate).trim());
      return Array.from(new Set(raw.filter(Boolean))).sort();
    };
    const resolveItemAddedQty = (it: any): number => {
      if (!it) return 0;
      if (typeof it.addedQty === "number" && it.addedQty > 0) return round4(it.addedQty);
      if (typeof it.pendingAddQty === "number" && it.pendingAddQty > 0) return round4(it.pendingAddQty);
      if (typeof it.unitQty === "number" && it.unitQty > 0) return round4(it.unitQty);
      if (typeof it.enteredPhysicalQty === "number" && it.enteredPhysicalQty > 0) {
        const mult = Number(it.packMultiplier) || 0;
        return round4(mult > 0 ? it.enteredPhysicalQty * mult : it.enteredPhysicalQty);
      }
      return round4(Number(it.physicalClosing) || 0);
    };

    const editedBy = String(req.body?.editedBy || req.body?.postedBy || "Admin");
    const editedAt = new Date().toISOString();
    const rawEntryItems: any[] = Array.isArray(req.body?.entryItems) ? req.body.entryItems : [];

    let updatedRecord: any = null;
    let syncedProducts: Array<{ productId: string; godown: string; stock: number; godownStocks: Record<string, number> }> = [];
    let notFound = false;

    await withTransaction(async (client) => {
      const existingRes = await client.query(`SELECT * FROM closing_stocks WHERE id = $1`, [id]);
      if (existingRes.rows.length === 0) {
        notFound = true;
        return;
      }
      const existingRow = existingRes.rows[0];
      const existingExtra =
        existingRow.extra && typeof existingRow.extra === "object" ? existingRow.extra : {};
      const existingItems: any[] = Array.isArray(existingRow.items) ? existingRow.items : [];
      const existingGodown =
        !existingRow.godown_id || String(existingRow.godown_id).toLowerCase() === "all"
          ? "all"
          : String(existingRow.godown_id).replace(/^Godown\s+/i, "").trim().toUpperCase();
      const date = String(existingRow.date || "").trim();

      const existingIsDraft =
        existingExtra.status === "draft" ||
        (existingExtra.status !== "posted" &&
          existingItems.length > 0 &&
          existingItems.every((it) => it?.isDraft === true));

      // Extract previous entered items map
      const prevEnteredList: any[] =
        Array.isArray(existingExtra.entryItems) && existingExtra.entryItems.length > 0
          ? existingExtra.entryItems
          : existingItems.filter(
              (it) =>
                it &&
                ((Number(it.addedQty) || 0) > 0 ||
                  (Number(it.pendingAddQty) || 0) > 0 ||
                  (Number(it.enteredPhysicalQty) || 0) > 0 ||
                  (Number(it.unitQty) || 0) > 0)
            );
      const prevEnteredByPid = new Map<string, any>();
      for (const it of prevEnteredList) {
        if (it?.productId) prevEnteredByPid.set(it.productId, it);
      }

      // Normalize incoming edited entry items (drop rows with 0 qty & no expiry)
      const cleanedIncoming: any[] = [];
      const nextEnteredByPid = new Map<string, any>();
      for (const raw of rawEntryItems) {
        if (!raw || !raw.productId) continue;
        const addedQty = Math.max(0, resolveItemAddedQty(raw));
        const expiries = normExpiries(raw);
        if (addedQty <= 0 && expiries.length === 0) continue;
        const mult = Number(raw.packMultiplier) || 0;
        const unitQty = mult > 0 ? round4(Number(raw.unitQty ?? addedQty)) : undefined;
        const enteredPhysicalQty =
          mult > 0
            ? round4(
                typeof raw.enteredPhysicalQty === "number"
                  ? raw.enteredPhysicalQty
                  : addedQty / mult
              )
            : round4(addedQty);
        const pricePerUnit = Number(raw.pricePerUnit) || 0;
        const primaryExpiry = expiries[0] || undefined;
        const normalizedBatches = Array.isArray(raw.expiryBatches)
          ? raw.expiryBatches
              .filter((b: any) => b && (Boolean(b.expiryDate) || Number(b.effectiveQty) > 0))
              .map((b: any) => ({
                expiryDate: b.expiryDate ? String(b.expiryDate).trim() : undefined,
                enteredPhysicalQty: round4(Number(b.enteredPhysicalQty) || 0),
                ...(mult > 0 ? { unitQty: round4(Number(b.unitQty) || 0) } : {}),
                effectiveQty: round4(Number(b.effectiveQty) || 0),
              }))
          : undefined;

        const prevEntry = prevEnteredByPid.get(raw.productId);
        const prevFull = existingItems.find((x) => x && x.productId === raw.productId);
        const prevBase =
          typeof prevFull?.basePhysicalStock === "number"
            ? Number(prevFull.basePhysicalStock)
            : typeof prevEntry?.openingStock === "number"
            ? Number(prevEntry.openingStock)
            : 0;
        const sysStock =
          typeof raw.systemStock === "number"
            ? Number(raw.systemStock)
            : typeof prevEntry?.systemStock === "number"
            ? Number(prevEntry.systemStock)
            : typeof prevFull?.systemStock === "number"
            ? Number(prevFull.systemStock)
            : 0;

        const oldAdded = prevEntry ? resolveItemAddedQty(prevEntry) : 0;
        const qtyDelta = round4(addedQty - oldAdded);
        const nextPhysicalClosing = existingIsDraft
          ? round4(prevBase + addedQty)
          : Math.max(
              0,
              round4(
                prevEntry
                  ? Number(prevEntry.physicalClosing ?? prevFull?.physicalClosing ?? oldAdded) + qtyDelta
                  : Number(prevFull?.physicalClosing ?? 0) + addedQty
              )
            );
        const nextVariance = round4(nextPhysicalClosing - sysStock);
        const nextVarianceVal = round4(nextVariance * pricePerUnit);

        const normItem = {
          ...(prevFull && typeof prevFull === "object" ? prevFull : {}),
          ...(prevEntry && typeof prevEntry === "object" ? prevEntry : {}),
          productId: raw.productId,
          productName: String(raw.productName || prevEntry?.productName || prevFull?.productName || ""),
          category: String(raw.category || prevEntry?.category || prevFull?.category || "General"),
          unit: String(raw.unit || prevEntry?.unit || prevFull?.unit || "unit"),
          openingStock: existingIsDraft
            ? prevBase
            : typeof prevEntry?.openingStock === "number"
            ? prevEntry.openingStock
            : nextPhysicalClosing,
          stockIn: Number(prevFull?.stockIn || 0),
          stockOut: Number(prevFull?.stockOut || 0),
          expectedClosing: Number(prevFull?.expectedClosing ?? nextPhysicalClosing),
          basePhysicalStock: existingIsDraft ? prevBase : nextPhysicalClosing,
          pendingAddQty: existingIsDraft ? addedQty : 0,
          addedQty,
          enteredPhysicalQty,
          ...(mult > 0
            ? {
                unitQty,
                packMultiplier: mult,
                packSpec: raw.packSpec || prevEntry?.packSpec || prevFull?.packSpec || undefined,
              }
            : { unitQty: undefined, packMultiplier: undefined, packSpec: undefined }),
          physicalClosing: nextPhysicalClosing,
          systemStock: sysStock,
          variance: nextVariance,
          varianceVal: nextVarianceVal,
          pricePerUnit,
          consumption: Number(prevFull?.consumption || 0),
          consumptionVal: Number(prevFull?.consumptionVal || 0),
          expiryDate: primaryExpiry,
          expiryDates: expiries.length > 0 ? expiries : undefined,
          expiryBatches: normalizedBatches && normalizedBatches.length > 0 ? normalizedBatches : undefined,
          isDraft: existingIsDraft,
        };
        cleanedIncoming.push(normItem);
        nextEnteredByPid.set(raw.productId, normItem);
      }

      const totalAddedQty = round4(
        cleanedIncoming.reduce((s, it) => s + (Number(it.addedQty) || 0), 0)
      );
      const totalAddedVal = round4(
        cleanedIncoming.reduce(
          (s, it) => s + (Number(it.addedQty) || 0) * (Number(it.pricePerUnit) || 0),
          0
        )
      );

      if (existingIsDraft) {
        // Pure draft edit: update items & metadata in closing_stocks without touching live godown stock
        const nextExtra = {
          ...existingExtra,
          status: "draft",
          entryItems: cleanedIncoming,
          enteredCount: cleanedIncoming.length,
          totalAddedQty,
          totalAddedVal,
          editedAt,
          editedBy,
        };
        await client.query(
          `UPDATE closing_stocks SET items = $2, posted_at = $3, posted_by = $4, extra = $5 WHERE id = $1`,
          [id, JSON.stringify(cleanedIncoming), editedAt, editedBy, JSON.stringify(nextExtra)]
        );
        updatedRecord = {
          ...nextExtra,
          id,
          date,
          companyId: getActiveCompanyId(),
          godownId: existingGodown,
          items: cleanedIncoming,
          postedAt: editedAt,
          postedBy: editedBy,
          seqOrder: Number(existingRow.seq_order || 0),
        };
        return;
      }

      // Posted entry edit: compute exact per-product stock deltas & expiry changes
      const allAffectedPids = Array.from(
        new Set([...prevEnteredByPid.keys(), ...nextEnteredByPid.keys()])
      );
      const changes: Array<{
        productId: string;
        productName?: string;
        unit?: string;
        qtyDelta: number;
        pricePerUnit?: number;
        expiryDate?: string;
        expiryDates?: string[];
        hasExpiryChange?: boolean;
      }> = [];

      for (const pid of allAffectedPids) {
        const oldIt = prevEnteredByPid.get(pid);
        const newIt = nextEnteredByPid.get(pid);
        const oldAdded = oldIt ? resolveItemAddedQty(oldIt) : 0;
        const newAdded = newIt ? resolveItemAddedQty(newIt) : 0;
        const qtyDelta = round4(newAdded - oldAdded);
        const oldExp = normExpiries(oldIt);
        const newExp = normExpiries(newIt);
        const hasExpiryChange = oldExp.join(",") !== newExp.join(",");

        if (Math.abs(qtyDelta) > 1e-6 || hasExpiryChange) {
          changes.push({
            productId: pid,
            productName: newIt?.productName || oldIt?.productName,
            unit: newIt?.unit || oldIt?.unit,
            qtyDelta,
            pricePerUnit: Number(newIt?.pricePerUnit ?? oldIt?.pricePerUnit ?? 0),
            expiryDate: newExp[0] || undefined,
            expiryDates: newExp,
            hasExpiryChange,
          });
        }
      }

      if (existingGodown !== "all" && changes.length > 0) {
        syncedProducts = await Database.applyPhysicalStockHistoryEdits(client, {
          date,
          godownId: existingGodown,
          changes,
        });
      }

      const syncedByPid = new Map(syncedProducts.map((sp) => [sp.productId, sp]));

      // Reflect synced godownBreakdown onto edited entryItems
      const finalEntryItems = cleanedIncoming.map((it) => {
        const sp = syncedByPid.get(it.productId);
        return sp ? { ...it, godownBreakdown: sp.godownStocks } : it;
      });

      // Merge updates into full items snapshot (preserving untouched monitored products)
      const finalEntryByPid = new Map(finalEntryItems.map((it) => [it.productId, it]));
      const seenPids = new Set<string>();
      const finalAllItems: any[] = [];

      for (const fullIt of existingItems) {
        if (!fullIt || !fullIt.productId) continue;
        const pid = fullIt.productId;
        seenPids.add(pid);

        if (finalEntryByPid.has(pid)) {
          const edited = finalEntryByPid.get(pid)!;
          const sp = syncedByPid.get(pid);
          const nextTargetG = sp?.godownStocks?.[existingGodown];
          finalAllItems.push({
            ...fullIt,
            ...edited,
            openingStock: edited.physicalClosing,
            basePhysicalStock: edited.physicalClosing,
            pendingAddQty: 0,
            ...(typeof nextTargetG === "number" ? { targetGodownStock: nextTargetG } : {}),
            ...(sp ? { godownBreakdown: sp.godownStocks } : {}),
            isDraft: false,
          });
        } else if (prevEnteredByPid.has(pid)) {
          // Product was removed from this posted entry -> revert its added qty on the snapshot item
          const oldEntry = prevEnteredByPid.get(pid)!;
          const removedQty = resolveItemAddedQty(oldEntry);
          const revertedPhysical = Math.max(0, round4((Number(fullIt.physicalClosing) || 0) - removedQty));
          const sysStock = Number(fullIt.systemStock || 0);
          const pricePerUnit = Number(fullIt.pricePerUnit || 0);
          const nextVar = round4(revertedPhysical - sysStock);
          const sp = syncedByPid.get(pid);
          const nextTargetG = sp?.godownStocks?.[existingGodown];
          finalAllItems.push({
            ...fullIt,
            openingStock: revertedPhysical,
            basePhysicalStock: revertedPhysical,
            pendingAddQty: 0,
            addedQty: 0,
            enteredPhysicalQty: 0,
            unitQty: undefined,
            physicalClosing: revertedPhysical,
            variance: nextVar,
            varianceVal: round4(nextVar * pricePerUnit),
            ...(revertedPhysical <= 0
              ? { expiryDate: undefined, expiryDates: undefined, expiryBatches: undefined }
              : {}),
            ...(typeof nextTargetG === "number" ? { targetGodownStock: nextTargetG } : {}),
            ...(sp ? { godownBreakdown: sp.godownStocks } : {}),
            isDraft: false,
          });
        } else {
          finalAllItems.push(fullIt);
        }
      }

      // Append any brand-new products added to this posted record
      for (const addedIt of finalEntryItems) {
        if (seenPids.has(addedIt.productId)) continue;
        const sp = syncedByPid.get(addedIt.productId);
        const nextTargetG = sp?.godownStocks?.[existingGodown];
        finalAllItems.push({
          ...addedIt,
          openingStock: addedIt.physicalClosing,
          basePhysicalStock: addedIt.physicalClosing,
          pendingAddQty: 0,
          ...(typeof nextTargetG === "number" ? { targetGodownStock: nextTargetG } : {}),
          ...(sp ? { godownBreakdown: sp.godownStocks } : {}),
          isDraft: false,
        });
      }

      const nextExtra = {
        ...existingExtra,
        status: "posted",
        entryItems: finalEntryItems,
        enteredCount: finalEntryItems.length,
        totalAddedQty,
        totalAddedVal,
        editedAt,
        editedBy,
      };

      await client.query(
        `UPDATE closing_stocks SET items = $2, extra = $3 WHERE id = $1`,
        [id, JSON.stringify(finalAllItems), JSON.stringify(nextExtra)]
      );

      updatedRecord = {
        ...nextExtra,
        id,
        date,
        companyId: getActiveCompanyId(),
        godownId: existingGodown,
        items: finalAllItems,
        postedAt: existingRow.posted_at || existingRow.created_at,
        postedBy: existingRow.posted_by || "",
        seqOrder: Number(existingRow.seq_order || 0),
      };
    });

    if (notFound) {
      return res.status(404).json({ error: "Physical stock history record not found." });
    }

    res.json({
      record: updatedRecord,
      syncedProducts,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// ─── OFFERS & PROMOTIONAL SCHEMES ────────────────────────────────────────────
router.get("/offers", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM offers ORDER BY seq_order DESC`);
    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        code: r.code,
        title: r.title,
        type: r.type || "Percentage Discount",
        discountValue: r.discount_value || "",
        minOrderQty: r.min_order_qty || "",
        category: r.category || "",
        validTill: r.valid_till || "",
        status: r.status || "Active",
        usageCount: Number(r.usage_count || 0),
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/offers", async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim().toUpperCase();
    const title = String(req.body?.title || "").trim();
    if (!code || !title) return res.status(400).json({ error: "Offer code and title are required." });
    const id = makeId("off", req.body?.id);
    const {
      id: _id,
      type = "Percentage Discount",
      discountValue = "",
      minOrderQty = "",
      category = "",
      validTill = "",
      status = "Active",
      usageCount = 0,
      ...extra
    } = req.body || {};

    const { rows } = await pool.query(
      `INSERT INTO offers (id, code, title, type, discount_value, min_order_qty, category, valid_till, status, usage_count, extra)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET
         code = EXCLUDED.code, title = EXCLUDED.title, type = EXCLUDED.type,
         discount_value = EXCLUDED.discount_value, min_order_qty = EXCLUDED.min_order_qty,
         category = EXCLUDED.category, valid_till = EXCLUDED.valid_till,
         status = EXCLUDED.status, usage_count = EXCLUDED.usage_count, extra = EXCLUDED.extra
       RETURNING *`,
      [id, code, title, String(type), String(discountValue), String(minOrderQty), String(category), String(validTill), String(status), Number(usageCount || 0), JSON.stringify(extra)]
    );

    const r = rows[0];
    res.status(201).json({
      id: r.id,
      code: r.code,
      title: r.title,
      type: r.type,
      discountValue: r.discount_value,
      minOrderQty: r.min_order_qty,
      category: r.category,
      validTill: r.valid_till,
      status: r.status,
      usageCount: Number(r.usage_count || 0),
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/offers/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM offers WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── COSTING RECORDS ─────────────────────────────────────────────────────────
router.get("/costing", async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM costing_records ORDER BY seq_order DESC`);
    res.json(
      rows.map((r) => ({
        ...(r.extra && typeof r.extra === "object" ? r.extra : {}),
        id: r.id,
        referenceNo: r.reference_no || "",
        supplierName: r.supplier_name || "",
        currency: r.currency || "MVR",
        exchangeRate: Number(r.exchange_rate || 1),
        totalFreight: Number(r.total_freight || 0),
        totalCustoms: Number(r.total_customs || 0),
        totalOtherCosts: Number(r.total_other_costs || 0),
        items: Array.isArray(r.items) ? r.items : [],
        notes: r.notes || "",
        createdAt: r.created_at,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/costing", async (req, res) => {
  try {
    const id = makeId("cost", req.body?.id);
    const {
      id: _id,
      referenceNo = "",
      supplierName = "",
      currency = "MVR",
      exchangeRate = 1,
      totalFreight = 0,
      totalCustoms = 0,
      totalOtherCosts = 0,
      items = [],
      notes = "",
      ...extra
    } = req.body || {};

    await pool.query(
      `INSERT INTO costing_records (
         id, reference_no, supplier_name, currency, exchange_rate,
         total_freight, total_customs, total_other_costs, items, notes, extra
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        String(referenceNo),
        String(supplierName),
        String(currency),
        Number(exchangeRate || 1),
        Number(totalFreight || 0),
        Number(totalCustoms || 0),
        Number(totalOtherCosts || 0),
        JSON.stringify(Array.isArray(items) ? items : []),
        String(notes),
        JSON.stringify(extra),
      ]
    );

    res.status(201).json({
      id,
      referenceNo,
      supplierName,
      currency,
      exchangeRate,
      totalFreight,
      totalCustoms,
      totalOtherCosts,
      items,
      notes,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/costing/:id", async (req, res) => {
  try {
    await pool.query(`DELETE FROM costing_records WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ─── DAY END REPORTS ─────────────────────────────────────────────────────────
const dayEndTableEnsured = new Set<string>();
async function ensureDayEndTable() {
  const companyId = getActiveCompanyId();
  if (dayEndTableEnsured.has(companyId)) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS day_end_reports (
      id TEXT PRIMARY KEY,
      seq_order BIGSERIAL,
      sheet_no TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL UNIQUE,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      saved_by TEXT NOT NULL DEFAULT '',
      extra JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  dayEndTableEnsured.add(companyId);
}

router.get("/day-end", async (req, res) => {
  try {
    await ensureDayEndTable();
    const date = typeof req.query.date === "string" ? req.query.date.trim() : "";
    const rows = date
      ? (await pool.query(`SELECT * FROM day_end_reports WHERE date = $1 ORDER BY seq_order DESC`, [date])).rows
      : (await pool.query(`SELECT * FROM day_end_reports ORDER BY date DESC, seq_order DESC`)).rows;

    res.json(
      rows.map((r) => ({
        id: r.id,
        sheetNo: r.sheet_no || "",
        date: r.date,
        payload: r.payload && typeof r.payload === "object" ? r.payload : {},
        savedBy: r.saved_by || "",
        updatedAt: r.updated_at,
        createdAt: r.created_at,
      }))
    );
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/day-end", async (req, res) => {
  try {
    await ensureDayEndTable();
    const date = String(req.body?.date || req.body?.payload?.date || "").trim();
    if (!date) return res.status(400).json({ error: "Day End date is required." });

    const sheetNo = String(req.body?.sheetNo ?? req.body?.payload?.sheetNo ?? "").trim();
    const savedBy = String(req.body?.savedBy || "").trim();
    const payload =
      req.body?.payload && typeof req.body.payload === "object"
        ? { ...req.body.payload, date, sheetNo }
        : { date, sheetNo };
    const id = makeId("dayend", req.body?.id || `dayend_${date}`);

    const { rows } = await pool.query(
      `INSERT INTO day_end_reports (id, sheet_no, date, payload, saved_by, extra, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (date) DO UPDATE SET
         sheet_no = EXCLUDED.sheet_no,
         payload = EXCLUDED.payload,
         saved_by = EXCLUDED.saved_by,
         updated_at = NOW()
       RETURNING *`,
      [id, sheetNo, date, JSON.stringify(payload), savedBy, JSON.stringify({})]
    );

    const saved = rows[0];
    res.status(201).json({
      id: saved.id,
      sheetNo: saved.sheet_no || "",
      date: saved.date,
      payload: saved.payload && typeof saved.payload === "object" ? saved.payload : payload,
      savedBy: saved.saved_by || "",
      updatedAt: saved.updated_at,
      createdAt: saved.created_at,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/day-end/:id", async (req, res) => {
  try {
    await ensureDayEndTable();
    await pool.query(`DELETE FROM day_end_reports WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
