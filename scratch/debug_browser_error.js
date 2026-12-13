import puppeteer from 'puppeteer';

(async () => {
  console.log("Launching headless browser to capture runtime error...");
  const browser = await puppeteer.launch({ headless: 'new' });
  const page = await browser.newPage();

  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log('BROWSER CONSOLE ERROR:', msg.text());
    }
  });

  page.on('pageerror', error => {
    console.log('BROWSER UNCAUGHT PAGE ERROR:', error.message);
    console.log(error.stack);
  });

  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' });

  // Extract error text from error boundary if rendered
  const boundaryText = await page.evaluate(() => {
    const el = document.querySelector('.bg-card.border-red-500\\/30');
    return el ? el.innerText : null;
  });

  if (boundaryText) {
    console.log("=== BOUNDARY RENDER ERROR DETECTED ON PAGE ===");
    console.log(boundaryText);
  } else {
    console.log("No error boundary block found on page!");
  }

  await browser.close();
})();
