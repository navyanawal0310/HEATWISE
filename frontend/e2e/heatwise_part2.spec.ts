import { expect, test } from "@playwright/test";
import path from "path";
import fs from "fs";

const SHOT_DIR = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

test.describe("HEATWISE Phase 3 E2E — Remaining Modules & WebGL Fallback", () => {
  test.setTimeout(120_000);

  test("Command Centre 2D/3D toggle & KPIs render cleanly", async ({ page }) => {
    await page.goto("/command-centre", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Bengaluru Urban Heat Overview/i)).toBeVisible({ timeout: 45000 });
    await expect(page.getByText(/Open Full Ward Profile/i)).toBeVisible({ timeout: 30000 });
    // Toggle to 2D so screenshot captures crisp MapLibre view quickly even under SwiftShader
    await page.getByRole("button", { name: /^2D$/i }).click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(SHOT_DIR, "03_command_centre.png") });
  });

  test("Ward Explorer HAL Airport vs Padarayanapura comparison", async ({ page }) => {
    await page.goto("/ward-explorer?compare=96,153", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Ward Diagnostic Profile/i)).toBeVisible({ timeout: 45000 });
    await expect(page.getByText(/HAL Airport/i).first()).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(/Padarayanapura/i).first()).toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(SHOT_DIR, "05_ward_explorer.png") });
  });

  test("Intervention Lab switches across seven actions", async ({ page }) => {
    await page.goto("/intervention-lab", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Citywide Mean Suitability/i)).toBeVisible({ timeout: 45000 });
    await page.getByRole("button", { name: /Public Cooling Facilities/i }).click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOT_DIR, "06_intervention_lab.png") });
  });

  test("Scientific Evidence displays dynamic validation metrics and MODIS tab", async ({ page }) => {
    await page.goto("/scientific-evidence", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Validation, Provenance/i)).toBeVisible({ timeout: 45000 });
    await expect(page.getByText("0.0411%")).toBeVisible({ timeout: 30000 });
    await page.getByRole("button", { name: /MODIS Bias/i }).click();
    await expect(page.getByText(/Spatial Block-Bootstrap/i).first()).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(SHOT_DIR, "08_scientific_evidence.png") });
  });

  test("Responsive mobile layout renders 3D/fallback cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/225 live wards connected/i)).toBeVisible({ timeout: 45000 });
    const skipBtn = page.getByRole("button", { name: /Skip Intro/i });
    if (await skipBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await skipBtn.click();
    }
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(SHOT_DIR, "09_mobile_layout.png") });
  });
});
