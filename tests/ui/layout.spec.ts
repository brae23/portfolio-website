import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

function discoverRoutes(): string[] {
  const blogDir = path.join(process.cwd(), "src", "content", "blog");
  const blogRoutes = fs.existsSync(blogDir)
    ? fs
        .readdirSync(blogDir)
        .filter((file) => file.endsWith(".md") || file.endsWith(".mdx"))
        .filter((file) => {
          const content = fs.readFileSync(path.join(blogDir, file), "utf8");
          return !/^draft:\s*true\b/m.test(content);
        })
        .map((file) => `/blog/${file.replace(/\.(md|mdx)$/, "")}`)
        .sort()
    : [];

  return ["/", "/about", "/resume", "/blog", ...blogRoutes];
}

const ROUTES = discoverRoutes();

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 800 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "desktop-1280", width: 1280, height: 800 },
] as const;

for (const viewport of VIEWPORTS) {
  test.describe(`Layout & overflow (${viewport.name})`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const route of ROUTES) {
      test(`${route} fits viewport with no horizontal overflow or runtime errors`, async ({
        page,
      }) => {
        const pageErrors: string[] = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        const response = await page.goto(route, { waitUntil: "networkidle" });
        expect(response?.status(), `HTTP status for ${route}`).toBeLessThan(400);

        // Wait for fonts/layout to settle
        await page.evaluate(() => document.fonts?.ready);

        const metrics = await page.evaluate(() => {
          const viewportWidth = document.documentElement.clientWidth;
          const scrollWidth = document.documentElement.scrollWidth;
          const bodyScrollWidth = document.body.scrollWidth;

          // Collect top offending elements if overflow exists
          const offenders: Array<{
            selector: string;
            right: number;
            width: number;
            text: string;
          }> = [];

          if (scrollWidth > viewportWidth + 1 || bodyScrollWidth > viewportWidth + 1) {
            for (const el of Array.from(document.querySelectorAll("*"))) {
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden") continue;
              const rect = el.getBoundingClientRect();
              if (rect.right > viewportWidth + 1 && rect.width > 0) {
                // Skip children inside intentionally scrollable containers
                let parent = el.parentElement;
                let insideScrollable = false;
                while (parent) {
                  const pStyle = window.getComputedStyle(parent);
                  if (
                    (pStyle.overflowX === "auto" ||
                      pStyle.overflowX === "scroll" ||
                      pStyle.overflowX === "hidden") &&
                    parent.getBoundingClientRect().right <= viewportWidth + 1
                  ) {
                    insideScrollable = true;
                    break;
                  }
                  parent = parent.parentElement;
                }
                if (insideScrollable) continue;

                const tag = el.tagName.toLowerCase();
                const cls =
                  typeof el.className === "string" && el.className.trim()
                    ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
                    : "";
                offenders.push({
                  selector: `${tag}${cls}`,
                  right: Math.round(rect.right),
                  width: Math.round(rect.width),
                  text: (el.textContent || "").trim().slice(0, 60),
                });
              }
            }
          }

          const landmarks = ["header", "main", "footer"]
            .map((sel) => {
              const el = document.querySelector(sel);
              if (!el) return null;
              const rect = el.getBoundingClientRect();
              return { sel, right: Math.round(rect.right), left: Math.round(rect.left) };
            })
            .filter(Boolean);

          const brokenImages = Array.from(document.querySelectorAll("img"))
            .filter((img) => img.loading !== "lazy" && (!img.complete || img.naturalWidth === 0))
            .map((img) => img.getAttribute("src") || img.alt);

          return {
            viewportWidth,
            scrollWidth,
            bodyScrollWidth,
            offenders: offenders.slice(0, 10),
            landmarks,
            brokenImages,
          };
        });

        expect(pageErrors, `Uncaught page errors on ${route}`).toEqual([]);
        expect(metrics.brokenImages, `Broken images on ${route}`).toEqual([]);

        expect(
          metrics.scrollWidth,
          `Horizontal overflow on ${route} at ${viewport.width}px ` +
            `(scrollWidth=${metrics.scrollWidth}, viewportWidth=${metrics.viewportWidth}). ` +
            `Offenders: ${JSON.stringify(metrics.offenders, null, 2)}`,
        ).toBeLessThanOrEqual(metrics.viewportWidth + 1);

        expect(
          metrics.bodyScrollWidth,
          `Body overflow on ${route} at ${viewport.width}px ` +
            `(bodyScrollWidth=${metrics.bodyScrollWidth}, viewportWidth=${metrics.viewportWidth}). ` +
            `Offenders: ${JSON.stringify(metrics.offenders, null, 2)}`,
        ).toBeLessThanOrEqual(metrics.viewportWidth + 1);

        for (const lm of metrics.landmarks) {
          if (!lm) continue;
          expect(
            lm.right,
            `Landmark <${lm.sel}> overflows right edge on ${route} at ${viewport.width}px`,
          ).toBeLessThanOrEqual(metrics.viewportWidth + 1);
        }
      });
    }
  });
}
