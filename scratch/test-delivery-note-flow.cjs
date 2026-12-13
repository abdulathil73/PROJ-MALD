const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox','--disable-setuid-sandbox'] });
  const page = await browser.newPage();
  const url = 'http://localhost:5173';
  console.log('Opening', url);
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.waitForSelector('main', { timeout: 15000 }).catch(() => {});

  const result = await page.evaluate(() => {
    try {
      const activeCompanyId = localStorage.getItem('active_company_id') || 'fb_evening';
      const prodKey = `company_${activeCompanyId}_products`;
      const entriesKey = `company_${activeCompanyId}_stock_entries`;

      let products = JSON.parse(localStorage.getItem(prodKey) || '[]');
      let entries = JSON.parse(localStorage.getItem(entriesKey) || '[]');

      const prodId = 'test_prod_dn_1';
      const existing = products.find(p => p.id === prodId);
      if (!existing) {
        products.unshift({ id: prodId, name: 'Test Product DN', unit: 'pcs', buyPrice: 10, sellPrice: 12, godownStocks: { 'A': 5 }, stock: 5 });
      } else {
        existing.godownStocks = { 'A': 5 };
        existing.stock = 5;
      }

      const dnId = `dn_test_${Date.now()}`;
      const dnInvoice = `DN-TEST-${Date.now().toString().slice(-6)}`;
      const dn = {
        id: dnId,
        invoiceNo: dnInvoice,
        type: 'out',
        subType: 'delivery_note',
        partner: 'Test Delivery Customer',
        items: [{ productId: prodId, quantity: 2, packingType: '', godown: 'A' }],
        date: new Date().toISOString().split('T')[0],
        note: 'Automated test DN',
        deliveryStatus: ''
      };

      // Remove any previous test entries
      entries = entries.filter(e => !(e.invoiceNo && e.invoiceNo.toString().startsWith('DN-TEST-')) && !(e.id && (e.id||'').startsWith('dn_test_')));
      products = products.filter(p => p.id !== prodId).concat([{ id: prodId, name: 'Test Product DN', unit: 'pcs', buyPrice: 10, sellPrice: 12, godownStocks: { 'A': 5 }, stock: 5 }]);

      entries.unshift(dn);

      localStorage.setItem(prodKey, JSON.stringify(products));
      localStorage.setItem(entriesKey, JSON.stringify(entries));

      return { prodId, dnId, dnInvoice, initialProducts: products.slice(0,3), initialEntries: entries.slice(0,3) };
    } catch (err) {
      return { error: err && err.message };
    }
  });

  console.log('Created delivery note and product:', result);

  // Reload to let app pick up data
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('main', { timeout: 15000 }).catch(() => {});

  // Click sidebar link "DELIVERY NOTE"
  const clicked = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll('button, a, div'));
    const el = links.find(n => (n.textContent || '').toUpperCase().includes('DELIVERY NOTE'));
    if (el) {
      el.click();
      return true;
    }
    return false;
  });

  console.log('Clicked DELIVERY NOTE in sidebar?', clicked);
  await page.waitForTimeout(800);

  // Wait for delivery notes table and find our DN row by invoiceNo text
  const clickedDelivered = await page.evaluate(async (dnInvoice) => {
    // Find the option to show history - try to click History if needed
    const historyBtn = Array.from(document.querySelectorAll('button, a')).find(n => (n.textContent || '').toLowerCase().includes('history'));
    if (historyBtn) historyBtn.click();
    await new Promise(r => setTimeout(r, 300));

    const rows = Array.from(document.querySelectorAll('table tr'));
    let targetRow = rows.find(r => (r.textContent || '').includes(dnInvoice));
    if (!targetRow) {
      // try options / selects: maybe delivered list exists elsewhere
      const options = Array.from(document.querySelectorAll('option'));
      if (options.length > 0) {
        const foundOpt = options.find(o => (o.textContent || '').includes(dnInvoice));
        if (foundOpt) return false;
      }
      return false;
    }

    // within the row, find button with text "Delivered"
    const btn = Array.from(targetRow.querySelectorAll('button')).find(b => (b.textContent || '').includes('Delivered'));
    if (!btn) return false;
    btn.click();
    return true;
  }, result.dnInvoice);

  console.log('Clicked Delivered button for DN?', clickedDelivered);

  // Wait a little for React to process
  await page.waitForTimeout(1200);

  const after = await page.evaluate((prodId) => {
    const activeCompanyId = localStorage.getItem('active_company_id') || 'fb_evening';
    const prodKey = `company_${activeCompanyId}_products`;
    const entriesKey = `company_${activeCompanyId}_stock_entries`;
    const products = JSON.parse(localStorage.getItem(prodKey) || '[]');
    const entries = JSON.parse(localStorage.getItem(entriesKey) || '[]');
    const prod = products.find(p => p.id === prodId);
    const dn = entries.find(e => e.invoiceNo && e.invoiceNo.toString().includes('DN-TEST-'));
    return { prod, dn }; 
  }, result.prodId);

  console.log('After click state:', after);

  await browser.close();
})();
