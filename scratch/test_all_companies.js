import puppeteer from 'puppeteer';

(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const companies = ["fb_evening", "fb_fihara", "annlee", "city_sales", "all"];

  for (const cId of companies) {
    const page = await browser.newPage();
    let hasErr = false;

    page.on('console', msg => {
      if (msg.type() === 'error') {
        console.log(`[${cId}] CONSOLE ERROR:`, msg.text());
      }
    });

    page.on('pageerror', error => {
      hasErr = true;
      console.log(`[${cId}] PAGE ERROR:`, error.message);
      console.log(error.stack);
    });

    await page.evaluateOnNewDocument((id) => {
      localStorage.setItem("active_company_id", id);
    }, cId);

    await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });

    const boundaryText = await page.evaluate(() => {
      const el = document.querySelector('.bg-card.border-red-500\\/30');
      return el ? el.innerText : null;
    });

    if (boundaryText) {
      console.log(`[${cId}] RENDER ERROR BOUNDARY TEXT:\n${boundaryText}\n`);
    } else {
      console.log(`[${cId}] OK - Loaded cleanly.`);
    }

    await page.close();
  }

  await browser.close();
})();
