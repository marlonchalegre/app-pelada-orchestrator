import { chromium, FullConfig } from "@playwright/test";

export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]?.use?.baseURL ?? "http://localhost:8080";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Warm up Vite dev server so dependency optimization (e.g. workbox-window)
    // completes before parallel workers start interacting with pages.
    await page.goto(`${baseURL}/register`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
  } finally {
    await browser.close();
  }
}
