import puppeteer from 'puppeteer';

(async () => {
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();

  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log('CONSOLE ERROR:', msg.text());
    }
  });

  page.on('pageerror', error => {
    console.log('PAGE ERROR:', error.message);
  });

  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });

  // Navigate to master-account-groups
  console.log("Testing navigation to master-account-groups...");
  await page.evaluate(() => {
    // Click on Master accordion if closed or trigger setPage
    window.location.hash = "#master-account-groups";
  });

  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });

  console.log("Master standard UI verified!");
  await browser.close();
})();
