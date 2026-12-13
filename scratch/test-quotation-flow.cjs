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
      const key = `company_${activeCompanyId}_stock_entries`;
      let entries = JSON.parse(localStorage.getItem(key) || '[]');

      // find existing quotation
      let q = entries.find(e => e.type === 'out' && (e.subType === 'quotation' || e.subType === 'sales-quotation' || (e.invoiceNo && e.invoiceNo.startsWith('QTN')) || (e.note && (e.note || '').toLowerCase().includes('quotation'))));

      if (!q) {
        q = {
          id: `test_qtn_${Date.now()}`,
          invoiceNo: `QTN-TEST-${Date.now().toString().slice(-6)}`,
          type: 'out',
          subType: 'quotation',
          partner: 'AutoTest Customer',
          items: [{ productId: '', quantity: 1, pricePerUnit: 0 }],
          date: new Date().toISOString().split('T')[0],
          note: 'Sales Quotation (automated test)',
          subTotal: 0,
          grandTotal: 0
        };
        entries.unshift(q);
        localStorage.setItem(key, JSON.stringify(entries));
      }

      // create a billing entry that references this quotation
      const bill = {
        id: `test_bill_${Date.now()}`,
        invoiceNo: `INV-TEST-${Date.now().toString().slice(-6)}`,
        type: 'out',
        subType: 'billing',
        partner: q.partner,
        items: q.items,
        date: new Date().toISOString().split('T')[0],
        note: 'Converted from Quotation (automated test)',
        quotationNo: q.invoiceNo || `QTN-${(q.id || '').slice(0,6)}`,
        subTotal: q.subTotal,
        grandTotal: q.grandTotal
      };

      entries.unshift(bill);
      localStorage.setItem(key, JSON.stringify(entries));

      // compute filtered quotation list as the app does
      const usedQtnRefs = new Set((entries || []).filter(en => en.quotationNo).map(en => en.quotationNo));
      const qList = (entries || []).filter(e => e.type === 'out' && (e.subType === 'quotation' || e.subType === 'sales-quotation' || (e.invoiceNo && e.invoiceNo.startsWith('QTN'))))
        .filter(q2 => {
          const qInvoice = q2.invoiceNo || '';
          const qIdShort = `QTN-${(q2.id || '').slice(0, 6)}`;
          if (usedQtnRefs.has(qInvoice) || usedQtnRefs.has(q2.id || '') || usedQtnRefs.has(qIdShort)) return false;
          return true;
        });

      const snapshot = (entries || []).slice(0, 12).map(en => ({ id: en.id, invoiceNo: en.invoiceNo, subType: en.subType, note: en.note }));
      return { foundQuotationId: q.id, pullableQuotations: qList.map(x => x.invoiceNo || x.id), entriesSnapshot: snapshot };
    } catch (err) {
      return { error: err && err.message };
    }
  });

  console.log('Test result:', result);
  await browser.close();
})();
