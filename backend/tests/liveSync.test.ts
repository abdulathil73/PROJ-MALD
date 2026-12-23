import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import eventsRoutes from "../routes/events.routes.ts";
import {
  classifyMutationPath,
  isLiveSyncMutationMethod,
  liveSyncHub,
} from "../services/liveSync.service.ts";
import {
  formatLiveSyncToastMessage,
  sanitizeHeaderAscii,
} from "../../frontend/src/app/utils/liveSyncClient.ts";

test("classifyMutationPath maps ERP write endpoints accurately and ignores auth/AI/health/events", () => {
  assert.deepEqual(classifyMutationPath("/api/entries"), {
    resource: "entries",
    label: "Sales / Purchase & Stock",
  });
  assert.deepEqual(classifyMutationPath("/api/company/city_sales/products/p1"), {
    resource: "products",
    label: "Products & Stock",
  });
  assert.deepEqual(classifyMutationPath("/api/customers/c1"), {
    resource: "customers",
    label: "Customers",
  });
  assert.deepEqual(classifyMutationPath("/api/suppliers"), {
    resource: "suppliers",
    label: "Suppliers",
  });
  assert.deepEqual(classifyMutationPath("/api/vouchers/v1"), {
    resource: "vouchers",
    label: "Vouchers",
  });
  assert.deepEqual(classifyMutationPath("/api/features/day-end"), {
    resource: "day_end",
    label: "Day End Report",
  });
  assert.deepEqual(classifyMutationPath("/api/features/closing-stocks/item"), {
    resource: "closing_stock",
    label: "Physical Stock",
  });
  assert.deepEqual(classifyMutationPath("/api/master/categories"), {
    resource: "master",
    label: "Master Data",
  });
  assert.deepEqual(classifyMutationPath("/api/users/u1"), {
    resource: "users",
    label: "Users & Staff",
  });

  // Excluded endpoints must return null
  assert.equal(classifyMutationPath("/api/users/login"), null);
  assert.equal(classifyMutationPath("/api/ai/chat"), null);
  assert.equal(classifyMutationPath("/api/voice-billing/parse"), null);
  assert.equal(classifyMutationPath("/api/events"), null);
  assert.equal(classifyMutationPath("/api/health"), null);

  assert.equal(isLiveSyncMutationMethod("POST"), true);
  assert.equal(isLiveSyncMutationMethod("PUT"), true);
  assert.equal(isLiveSyncMutationMethod("DELETE"), true);
  assert.equal(isLiveSyncMutationMethod("GET"), false);
});

test("SSE /api/events broadcasts mutations to User 2 in same company & 'all' viewers, suppresses self-echo to User 1, and isolates other companies", async () => {
  liveSyncHub.resetForTests();

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const companyId = String(req.headers["x-company-id"] || "city_sales");
    if (isLiveSyncMutationMethod(req.method)) {
      const urlForSync = req.url;
      const clientId = String(req.headers["x-client-id"] || "");
      const actorName = String(req.headers["x-actor-name"] || "");
      res.on("finish", () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const c = classifyMutationPath(urlForSync);
          if (c) {
            liveSyncHub.broadcastChange({
              companyId,
              resource: c.resource,
              label: c.label,
              method: req.method,
              path: req.path,
              clientId,
              actorName,
            });
          }
        }
      });
    }
    next();
  });
  app.use("/api/events", eventsRoutes);
  app.post("/api/entries", (_req, res) => res.status(201).json({ ok: true }));

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const openSse = async (companyId: string, clientId: string) => {
    const ctrl = new AbortController();
    const res = await fetch(
      `${baseUrl}/api/events?companyId=${companyId}&clientId=${clientId}`,
      { signal: ctrl.signal }
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") || "", /text\/event-stream/);
    assert.equal(res.headers.get("x-accel-buffering"), "no");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const events: Array<{ event: string; data: any }> = [];
    let buffer = "";

    const pump = (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";
          for (const frame of frames) {
            const evMatch = frame.match(/^event:\s*(.+)$/m);
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (evMatch && dataMatch) {
              events.push({ event: evMatch[1].trim(), data: JSON.parse(dataMatch[1]) });
            }
          }
        }
      } catch {
        /* aborted on close */
      }
    })();

    // Wait briefly for initial "connected" frame
    for (let i = 0; i < 30 && events.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(events[0]?.event, "connected");
    return {
      events,
      close: () => {
        ctrl.abort();
        return pump;
      },
    };
  };

  const user1City = await openSse("city_sales", "tab_user1");
  const user2City = await openSse("city_sales", "tab_user2");
  const user3OtherCo = await openSse("fb_evening", "tab_user3");
  const user4All = await openSse("all", "tab_user4");

  try {
    // User 1 posts a new entry in city_sales
    const postRes = await fetch(`${baseUrl}/api/entries`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Company-Id": "city_sales",
        "X-Client-Id": "tab_user1",
        "X-Actor-Name": "Ibrahim Cashier",
      },
      body: JSON.stringify({ id: "e_live_1" }),
    });
    assert.equal(postRes.status, 201);

    // Wait briefly for SSE delivery
    for (let i = 0; i < 30 && user2City.events.length < 2; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }

    // User 2 (same company) MUST receive the real-time event immediately
    const u2Change = user2City.events.find((e) => e.event === "data-change");
    assert.ok(u2Change, "User 2 on city_sales must receive data-change SSE event");
    assert.equal(u2Change.data.companyId, "city_sales");
    assert.equal(u2Change.data.resource, "entries");
    assert.equal(u2Change.data.actorName, "Ibrahim Cashier");

    // User 4 ("all" read-only viewer) MUST also receive the event
    const u4Change = user4All.events.find((e) => e.event === "data-change");
    assert.ok(u4Change, "All-branches viewer must receive data-change SSE event");
    assert.equal(u4Change.data.companyId, "city_sales");

    // User 1 (originating tab) MUST NOT receive a self-echo
    assert.equal(
      user1City.events.some((e) => e.event === "data-change"),
      false,
      "User 1 must not receive self-echo for their own mutation"
    );

    // User 3 (different company fb_evening) MUST NOT receive city_sales events (isolation!)
    assert.equal(
      user3OtherCo.events.some((e) => e.event === "data-change"),
      false,
      "fb_evening subscriber must remain isolated from city_sales updates"
    );

    // /api/events/version reflects incremented seq for city_sales & all, and 0 for fb_evening
    const vCity: any = await (await fetch(`${baseUrl}/api/events/version?companyId=city_sales`)).json();
    const vFb: any = await (await fetch(`${baseUrl}/api/events/version?companyId=fb_evening`)).json();
    assert.ok(vCity.seq >= 1);
    assert.equal(vFb.seq, 0);
  } finally {
    await Promise.all([
      user1City.close(),
      user2City.close(),
      user3OtherCo.close(),
      user4All.close(),
    ]);
    liveSyncHub.resetForTests();
    server.close();
  }
});

test("formatLiveSyncToastMessage & TopHeader Live indicator render cleanly", async () => {
  assert.equal(
    formatLiveSyncToastMessage([
      {
        seq: 1,
        companyId: "city_sales",
        resource: "entries",
        label: "Sales / Purchase & Stock",
        method: "POST",
        path: "/api/entries",
        clientId: "tab_1",
        actorName: "Ibrahim Cashier",
        timestamp: new Date().toISOString(),
      },
      {
        seq: 2,
        companyId: "city_sales",
        resource: "products",
        label: "Products & Stock",
        method: "PUT",
        path: "/api/products/p1",
        clientId: "tab_1",
        actorName: "Ibrahim Cashier",
        timestamp: new Date().toISOString(),
      },
    ]),
    "Updated by Ibrahim Cashier — Sales / Purchase & Stock"
  );

  assert.equal(
    formatLiveSyncToastMessage([
      {
        seq: 3,
        companyId: "city_sales",
        resource: "customers",
        label: "Customers",
        method: "POST",
        path: "/api/customers",
        clientId: "tab_2",
        actorName: "",
        timestamp: new Date().toISOString(),
      },
    ]),
    "Updated by another user — Customers"
  );

  assert.equal(sanitizeHeaderAscii("Admin ✓ User"), "Admin User");

  // Verify TopHeader renders the Live green dot pill without any runtime errors
  (globalThis as any).React = React;
  const { default: TopHeader } = await import("../../frontend/src/app/components/layout/TopHeader.tsx");
  const html = renderToStaticMarkup(
    React.createElement(TopHeader, {
      page: "dashboard",
      setSidebarOpen: () => {},
      salesPaymentType: "cash",
      setSalesPaymentType: () => {},
      purchasePaymentType: "cash",
      setPurchasePaymentType: () => {},
      activeCompanyId: "city_sales",
      handleSelectCompany: () => {},
      setIsLoginModalOpen: () => {},
      currentUser: { employeeName: "Admin", role: "Admin" },
      darkMode: false,
      setDarkMode: () => {},
      setAppState: () => {},
      liveSyncStatus: "live",
      lastLiveSyncAt: new Date().toISOString(),
    })
  );
  assert.ok(html.includes("bg-emerald-500"), "TopHeader should render green live sync dot");
  assert.ok(html.includes("Live"), "TopHeader should render Live badge text");
  assert.ok(html.includes("/form-logos/city_sales.jpg"), "TopHeader should keep City Sales logo");
});
