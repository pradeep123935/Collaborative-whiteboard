import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { id } from "./support.mjs";

async function join(browser, url, name, frames) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  const page = await context.newPage();
  page.on("pageerror", error => console.error("Page error:", error.message));
  page.on("response", res => {
    if (res.status() >= 400 && res.status() !== 401 && new URL(res.url()).origin === new URL(url).origin) {
      console.error("HTTP", res.status(), new URL(res.url()).pathname.replace(/rooms\/.*/, "rooms/[room]"));
    }
  });
  if (frames) page.on("websocket", ws => {
    ws.on("framereceived", ({payload}) => frames.push(JSON.parse(payload.toString())));
  });
  page.setDefaultTimeout(20000);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "New here? Sign up" }).click();
  await page.getByLabel("First name").fill(name);
  await page.getByLabel("Last name").fill("Lee");
  await page.getByLabel("Email").fill(id() + "@example.test");
  await page.getByLabel("Password").fill(id());
  const signup = page.waitForResponse(res => res.url().endsWith("/api/auth") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create account and join" }).click();
  const response = await signup;
  assert.equal(response.status(), 201, "Browser signup should create the account");
  try {
    await page.locator(".board-header small", { hasText: "Connected" }).waitFor();
  } catch (error) {
    console.error("Board status:", await page.locator(".board-header small, [role=alert]").allTextContents());
    throw error;
  }
  return page;
}

export async function browserCheck(origin, peer) {
  console.log("Chrome collaboration check", origin);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const alex = await join(browser, origin, "Alex");
    await alex.getByRole("button", { name: "Invite people" }).click();
    const link = await alex.getByLabel("Share this room link").inputValue();
    assert.equal(link, alex.url());
    assert.match(new URL(link).searchParams.get("room"), /^[a-f0-9]{32}$/);
    await alex.getByRole("button", { name: "Invite people" }).click();
    const frames = [];
    const amy = await join(browser, peer ? link.replace(origin,peer) : link, "Amy", peer ? frames : null);
    if (peer) {
      for (const page of [alex,amy]) await page.getByText("Connected · Live").waitFor();
    }
    await amy.getByRole("img", { name: "Alex Lee" }).waitFor();
    await alex.getByRole("img", { name: "Amy Lee" }).waitFor();
    const room = origin + "/api/rooms/" + new URL(link).searchParams.get("room");

    await alex.bringToFront();
    const canvas = alex.locator("canvas.excalidraw__canvas.interactive");
    await canvas.waitFor();
    const bounds = await canvas.boundingBox();
    const x = bounds.x + bounds.width / 2;
    const y = bounds.y + bounds.height / 2;
    await alex.mouse.click(x, y);
    await alex.keyboard.press("r");
    const delivered = peer ? null : amy.waitForResponse(async res => {
      if (res.url() !== room || !res.ok()) return false;
      const body = await res.json();
      return body.scene?.elements.some(e => e.type === "rectangle" && e.width > 80 && !e.isDeleted);
    });
    await alex.mouse.move(x, y);
    await alex.mouse.down();
    await alex.mouse.move(x + 135, y + 85, { steps: 12 });
    await alex.mouse.up();
    await amy.bringToFront();
    if (peer) {
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        if (frames.some(f => f.body?.scene?.elements.some(e => e.type==="rectangle" && e.width>80))) {
          console.log("PASS real Chrome drawing delivered over WebSocket across replicas");
          return;
        }
        await new Promise(resolve => setTimeout(resolve,100));
      }
      throw Error("No drawing received over the peer socket");
    }
    const received = await delivered;
    assert.equal(received.request().method(), "POST");
    console.log("PASS two independent accounts, invite, presence and rectangle delivery");

    await amy.route(room, route => route.abort(), { times: 1 });
    await amy.locator(".board-header small", { hasText: "Offline" }).waitFor();
    await amy.locator(".board-header small", { hasText: "Connected" }).waitFor();

    let rejected = 0;
    amy.on("response", response => {
      if (response.url() === room && response.status() === 401) rejected++;
    });
    await amy.context().clearCookies();
    await amy.getByText("Session expired · log in again").waitFor();
    await alex.bringToFront();
    for (let n = 0; n < 3; n++) {
      await alex.waitForResponse(res => res.url() === room && res.ok());
    }
    assert.equal(rejected, 1, "expired tabs must stop polling after a 401");
    console.log("PASS temporary network retry and session expiry");
  } finally {
    await browser.close();
  }
}
