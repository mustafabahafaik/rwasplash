// The Chromium every clip is recorded in: 1920x1080, scale 1, light theme, GPU on (the film page is WebGL).
import { chromium } from "playwright";

export const W = 1920;
export const H = 1080;

export const launch = () =>
  chromium.launch({
    headless: true, // Playwright's headless Chromium
    args: ["--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--hide-scrollbars", "--force-color-profile=srgb"],
  });

export const newContext = (browser, extra = {}) =>
  browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
    ...extra,
  });
