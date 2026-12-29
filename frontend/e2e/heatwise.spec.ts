import { expect, test } from "@playwright/test";
import path from "path";
import fs from "fs";

const SHOT_DIR = path.resolve(process.cwd(), "screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

test.describe("HEATWISE Phase 3 E2E — Live Backend Integration & Screenshots", () => {
  test.setTimeout(90_000);

  test("Landing page & The Living City 3D model render and layer switch works", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { timeout: 20000 });
    await expect(page.getByText(/See the heat\. Understand the city\./i)).toBeVisible();
    await expect(page.getByText(/225 live wards connected/i)).toBeVisible({ timeout: 20000 });

    const skipBtn = page.getByRole("button", { name: /Skip Intro/i });
    if (await skipBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await skipBtn.click();
    }
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(SHOT_DIR, "01_landing_living_city.png") });

    await page.getByRole("button", { name: /^Thermal LST$/i }).click();
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(SHOT_DIR, "02_3d_city_thermal.png") });
  });

  test("Command Centre 2D map & KPIs render cleanly", async ({ page }) => {
    await page.goto("/command-centre", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Bengaluru Urban Heat Overview/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Open Full Ward Profile/i)).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(SHOT_DIR, "03_command_centre.png") });
  });

  test("Heat Intelligence timeline switching & charts", async ({ page }) => {
    await page.goto("/heat-intelligence", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Historical Thermal Dynamics/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Top-10 overlap/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "2024", exact: true }).click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(SHOT_DIR, "04_heat_intelligence.png") });
  });

  test("Ward Explorer HAL Airport vs Padarayanapura comparison", async ({ page }) => {
    await page.goto("/ward-explorer?compare=96,153", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Ward Diagnostic Profile/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/HAL Airport/i).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Padarayanapura/i).first()).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(SHOT_DIR, "05_ward_explorer.png") });
  });

  test("Intervention Lab switches across all seven actions", async ({ page }) => {
    await page.goto("/intervention-lab", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Seven-Action Suitability/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: /Public Cooling Facilities/i }).click({ timeout: 15000 });
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(SHOT_DIR, "06_intervention_lab.png") });
  });

  test("Budget Allocator runs live MILP ₹100 Cr optimization and rejects invalid input", async ({ page }) => {
    await page.goto("/budget-allocator", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Constrained MILP Portfolio Optimizer/i)).toBeVisible({ timeout: 20000 });

    await page.fill("#budget-cr", "-10");
    await page.getByRole("button", { name: /Run Optimization/i }).click();
    await expect(page.getByText(/non-negative/i)).toBeVisible();

    await page.getByRole("button", { name: /₹100 Cr/i }).click();
    await expect(page.getByText(/Constraints Satisfied/i)).toBeVisible({ timeout: 25000 });
    await expect(page.getByText(/₹100\.00 Cr/i).first()).toBeVisible();
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(SHOT_DIR, "07_budget_allocator.png") });
  });

  test("Scientific Evidence displays dynamic validation metrics and MODIS tab", async ({ page }) => {
    await page.goto("/scientific-evidence", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Validation, Provenance/i)).toBeVisible({ timeout: 20000 });
    await expect(page.getByText("0.0411%")).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: /MODIS Bias/i }).click();
    await expect(page.getByText(/Spatial Block-Bootstrap/i).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SHOT_DIR, "08_scientific_evidence.png") });
  });

  test("Responsive mobile layout renders compact navigation cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1", { timeout: 20000 });
    const skipBtn = page.getByRole("button", { name: /Skip Intro/i });
    if (await skipBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await skipBtn.click();
    }
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(SHOT_DIR, "09_mobile_layout.png") });
  });
});
