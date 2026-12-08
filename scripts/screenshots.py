"""Regenerate the README screenshots.

Usage:
  npm run build
  npm run preview &
  python3 scripts/screenshots.py

Requires: pip install playwright && playwright install chromium
"""
import asyncio
import base64
import os
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/screenshots"
URL = os.environ.get("CXV_URL", "http://localhost:4173/")
CHROME = os.environ.get("CHROME_PATH")
OUT.mkdir(parents=True, exist_ok=True)


async def page_for(browser, w, h, mobile=False, scale=1):
    ctx = await browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=scale,
                                    is_mobile=mobile, has_touch=mobile)
    pg = await ctx.new_page()
    await pg.add_init_script("localStorage.clear()")
    return pg


async def open_sample(pg, extra=""):
    await pg.goto(URL + "?sample" + extra)
    await pg.wait_for_timeout(1200)


def item_js(layer, kind):
    return f"codexus.editor.userLayers().find(l => l.name === '{layer}').children.find(c => c.data.kind === '{kind}')"


async def shot(pg, name):
    await pg.wait_for_timeout(350)
    await pg.screenshot(path=str(OUT / name))
    print("saved", name)


async def main():
    async with async_playwright() as p:
        kw = {"args": ["--no-sandbox"]}
        if CHROME:
            kw["executable_path"] = CHROME
        b = await p.chromium.launch(**kw)

        # 1. Hero
        pg = await page_for(b, 1600, 1000)
        await open_sample(pg)
        await pg.evaluate("() => codexus.run('artboard.fitAll')")
        await pg.evaluate(f"() => codexus.editor.select({item_js('Brand', 'Title')})")
        await shot(pg, "01-workspace.png")

        # 2. Pen and anchor editing
        await pg.evaluate("() => codexus.run('tool.direct')")
        await pg.evaluate(f"""() => {{
            const e = codexus.editor; const c = {item_js('Brand', 'Signature curve')};
            e.select(c); c.segments[1].selected = true;
            e.view.zoom = 2.1; e.view.center = c.bounds.center; e.viewChanged();
        }}""")
        await shot(pg, "02-bezier-editing.png")

        # 3. Gradients and layers
        await pg.evaluate("() => { codexus.run('tool.select'); codexus.run('view.fit'); }")
        await pg.wait_for_timeout(200)
        await pg.evaluate("""() => { document.querySelectorAll('.panel').forEach(p => { const t = p.querySelector('.panel-head').textContent; if (t.includes('Align') || t.includes('Swatches')) p.classList.add('collapsed'); }); }""")
        await pg.evaluate(f"() => codexus.editor.select({item_js('Brand', 'Badge')})")
        await pg.click(".layer-row:has-text('Brand') .caret")
        await shot(pg, "03-gradients-and-layers.png")

        # 4. Smart guides while dragging
        await pg.evaluate("() => { document.querySelectorAll('.panel').forEach(p => p.classList.remove('collapsed')); }")
        pos = await pg.evaluate(f"""() => {{ const e = codexus.editor; const it = {item_js('Brand', 'Badge')}; e.select(it);
            const r = e.canvas.getBoundingClientRect(); const v = e.view.projectToView(it.bounds.center.add(new e.paper.Point(0, 42))); return [r.left + v.x, r.top + v.y]; }}""")
        target = await pg.evaluate("""() => { const e = codexus.editor; const r = e.canvas.getBoundingClientRect();
            const v = e.view.projectToView(new e.paper.Point(e.doc.artboard.width / 2, 192)); return [r.left + v.x, r.top + v.y]; }""")
        await pg.mouse.move(pos[0], pos[1])
        await pg.mouse.down()
        for i in range(1, 16):
            await pg.mouse.move(pos[0] + (target[0] - pos[0]) * i / 15, pos[1] + (target[1] - pos[1]) * i / 15)
        await shot(pg, "04-smart-guides.png")
        await pg.mouse.up()

        # 5. Welcome
        await pg.goto(URL + "?fresh")
        await pg.wait_for_timeout(900)
        await shot(pg, "05-welcome.png")

        # 6. Export dialog
        await open_sample(pg)
        await pg.evaluate("() => codexus.run('file.export')")
        await shot(pg, "06-export.png")
        await pg.keyboard.press("Escape")

        # 7. Command palette
        await pg.evaluate(f"() => codexus.editor.select([{item_js('Brand', 'Badge')}, {item_js('Brand', 'Star')}])")
        await pg.evaluate("() => codexus.run('view.palette')")
        await pg.wait_for_timeout(200)
        await pg.keyboard.type("path")
        await shot(pg, "07-command-palette.png")
        await pg.keyboard.press("Escape")

        # 8. Menus
        await pg.click(".menu-title:has-text('Path')")
        await shot(pg, "08-path-menu.png")
        await pg.keyboard.press("Escape")
        await pg.mouse.click(5, 990)

        # 8b. Effect menu and shape builder
        await pg.evaluate(f"() => codexus.editor.select({item_js('Brand', 'Title')})")
        await pg.click(".menu-title:has-text('Effect')")
        await shot(pg, "13-effects-menu.png")
        await pg.mouse.click(5, 990)
        await pg.goto(URL + "?fresh&nowelcome")
        await pg.wait_for_timeout(800)
        await pg.evaluate("""() => { const e = codexus.editor, P = e.paper; const cols = ['#ffa72a', '#3d8bff', '#ec4899'];
            [[440, 440], [640, 440], [540, 610]].forEach(([x, y], i) => { const c = new P.Path.Circle({ center: [x, y], radius: 160, fillColor: cols[i], strokeColor: '#1f2236', strokeWidth: 3 }); c.opacity = 0.9; e.activeLayer.addChild(c); });
            e.select(e.activeLayer.children); codexus.run('tool.shapebuilder'); }""")
        await pg.wait_for_timeout(300)
        a = await pg.evaluate("() => { const e = codexus.editor; const r = e.canvas.getBoundingClientRect(); return [[440,540],[540,470],[640,540]].map(([x,y]) => { const v = e.view.projectToView(new e.paper.Point(x, y)); return [r.left + v.x, r.top + v.y]; }) }")
        await pg.mouse.move(*a[0]); await pg.mouse.down()
        for pt in a[1:]:
            await pg.mouse.move(pt[0], pt[1], steps=6)
        await shot(pg, "14-shape-builder.png")
        await pg.mouse.up()

        # 9. Light theme
        await open_sample(pg)
        await pg.evaluate("() => codexus.run('view.theme')")
        await pg.evaluate(f"() => codexus.editor.select({item_js('Brand', 'Title')})")
        await shot(pg, "09-light-theme.png")
        await pg.evaluate("() => codexus.run('view.theme')")

        # 10. Shortcuts
        await pg.evaluate("() => codexus.run('help.shortcuts')")
        await shot(pg, "10-shortcuts.png")
        await pg.close()

        # 11. Tablet
        pg = await page_for(b, 1180, 820, mobile=False, scale=1)
        await open_sample(pg)
        await pg.evaluate(f"() => codexus.editor.select({item_js('Brand', 'Pen')})")
        await shot(pg, "11-tablet.png")
        await pg.close()

        # 12. Phone (two states side by side)
        pg = await page_for(b, 390, 844, mobile=True, scale=2)
        await open_sample(pg)
        await pg.screenshot(path="/tmp/cxv-phone-a.png")
        await pg.evaluate(f"() => {{ codexus.editor.select({item_js('Brand', 'Badge')}); document.body.classList.add('sheet-open'); }}")
        await pg.wait_for_timeout(500)
        await pg.screenshot(path="/tmp/cxv-phone-b.png")
        await pg.close()
        a64 = base64.b64encode(open("/tmp/cxv-phone-a.png", "rb").read()).decode()
        b64 = base64.b64encode(open("/tmp/cxv-phone-b.png", "rb").read()).decode()
        pg = await page_for(b, 1200, 1000)
        await pg.set_content(f"""<body style="margin:0;background:linear-gradient(135deg,#1f2236,#0f1124);display:flex;gap:70px;justify-content:center;align-items:center;height:100vh">
          <img src="data:image/png;base64,{a64}" style="width:390px;border-radius:42px;border:10px solid #2b2f46;box-shadow:0 30px 80px rgba(0,0,0,.5)">
          <img src="data:image/png;base64,{b64}" style="width:390px;border-radius:42px;border:10px solid #2b2f46;box-shadow:0 30px 80px rgba(0,0,0,.5)"></body>""")
        await shot(pg, "12-phone.png")
        await pg.close()

        # Banner
        icon64 = base64.b64encode(open(ROOT / "public/icon.png", "rb").read()).decode()
        pg = await page_for(b, 1280, 420)
        await pg.set_content(f"""<body style="margin:0;height:100vh;display:flex;align-items:center;gap:48px;padding:0 90px;box-sizing:border-box;
          font-family:Inter,system-ui,sans-serif;color:#fff;background:radial-gradient(circle at 85% 20%,#3b1d5e 0,transparent 45%),linear-gradient(135deg,#1f2236,#0f1124)">
          <img src="data:image/png;base64,{icon64}" style="width:210px;height:210px;filter:drop-shadow(0 20px 40px rgba(0,0,0,.5))">
          <div><div style="font-size:74px;font-weight:800;letter-spacing:-1px">Codexus <span style="color:#ffa72a">Vector</span></div>
          <div style="font-size:26px;color:#ffd9a8;margin-top:8px">Professional vector design for every screen you own.</div>
          <div style="margin-top:26px;display:flex;gap:10px;font-size:16px;font-weight:600">
          {''.join(f'<span style="padding:8px 16px;border-radius:999px;background:rgba(255,167,42,.14);border:1px solid rgba(255,167,42,.5)">{x}</span>' for x in ['Windows','macOS','Linux','Android','iOS','HarmonyOS','Web'])}
          </div></div></body>""")
        await pg.screenshot(path=str(ROOT / "docs/images/banner.png"))
        print("saved banner")
        await b.close()


if __name__ == "__main__":
    (ROOT / "docs/images").mkdir(parents=True, exist_ok=True)
    asyncio.run(main())
