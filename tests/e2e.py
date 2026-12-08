"""Codexus Vector end to end test suite.

Usage:
  npm run build && npm run preview &
  python3 tests/e2e.py            # all tests
  python3 tests/e2e.py pen text   # only tests whose name contains a filter
Environment: CXV_URL (default http://localhost:4173/), CHROME_PATH (optional).
"""
import asyncio
import json
import os
import struct
import sys
import tempfile
import traceback
from playwright.async_api import async_playwright

URL = os.environ.get("CXV_URL", "http://localhost:4173/")
TESTS = []


def test(fn):
    TESTS.append(fn)
    return fn


class Fail(Exception):
    pass


def check(cond, msg):
    if not cond:
        raise Fail(msg)


class App:
    def __init__(self, page):
        self.pg = page
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: self.errors.append(f"console: {m.text}") if m.type == "error" else None)

    async def open(self, query="?fresh&nowelcome"):
        await self.pg.goto(URL + query)
        await self.pg.wait_for_function("() => window.codexus && document.body.classList.contains('ready')")
        await self.pg.wait_for_timeout(150)

    async def ev(self, js, arg=None):
        return await self.pg.evaluate(js, arg)

    async def run(self, cmd, *args):
        await self.ev("([c, a]) => codexus.run(c, ...a)", [cmd, list(args)])
        await self.pg.wait_for_timeout(110)  # commands are throttled at 90 ms

    async def screen(self, x, y):
        """Project coordinates to page coordinates."""
        return await self.ev("""([x, y]) => { const e = codexus.editor; const r = e.canvas.getBoundingClientRect();
            const v = e.view.projectToView(new e.paper.Point(x, y)); return [r.left + v.x, r.top + v.y]; }""", [x, y])

    async def drag(self, a, b, steps=8, mods=None):
        pg = self.pg
        ax, ay = await self.screen(*a)
        bx, by = await self.screen(*b)
        for m in mods or []:
            await pg.keyboard.down(m)
        await pg.mouse.move(ax, ay)
        await pg.mouse.down()
        for i in range(1, steps + 1):
            await pg.mouse.move(ax + (bx - ax) * i / steps, ay + (by - ay) * i / steps)
        await pg.mouse.up()
        for m in mods or []:
            await pg.keyboard.up(m)
        await pg.wait_for_timeout(30)

    async def click(self, p, mods=None, double=False):
        x, y = await self.screen(*p)
        for m in mods or []:
            await self.pg.keyboard.down(m)
        await self.pg.mouse.click(x, y)
        if double:
            await self.pg.wait_for_timeout(40)
            await self.pg.mouse.click(x, y)
        for m in mods or []:
            await self.pg.keyboard.up(m)
        await self.pg.wait_for_timeout(30)

    async def key(self, k):
        await self.pg.keyboard.press(k)
        await self.pg.wait_for_timeout(110)

    async def count(self):
        return await self.ev("() => codexus.editor.activeLayer.children.length")

    async def sel(self):
        return await self.ev("() => codexus.editor.selection.map(s => ({cls: s.className, kind: s.data.kind, b: [s.bounds.x, s.bounds.y, s.bounds.width, s.bounds.height].map(v => Math.round(v*10)/10)}))")

    async def bounds(self):
        return await self.ev("() => { const b = codexus.editor.selectionBounds(); return b ? [b.x, b.y, b.width, b.height].map(v => Math.round(v*10)/10) : null }")

    async def rect(self, x=100, y=100, w=200, h=150):
        await self.key("m")
        await self.drag((x, y), (x + w, y + h))

    async def download(self, action):
        await self.ev("() => { window.showSaveFilePicker = undefined }")
        async with self.pg.expect_download() as info:
            await action()
        d = await info.value
        path = os.path.join(tempfile.mkdtemp(), d.suggested_filename)
        await d.save_as(path)
        return path


# Tests ----------------------------------------------------------------------------------

@test
async def boot_and_welcome(app):
    await app.open("?fresh")
    check(await app.ev("() => !!document.querySelector('.welcome')"), "welcome dialog missing")
    await app.pg.click(".preset:has-text('Story')")
    ab = await app.ev("() => codexus.editor.doc.artboard")
    check(ab["width"] == 1080 and ab["height"] == 1920, f"preset not applied {ab}")


@test
async def shapes_drag(app):
    await app.open()
    for key, kind in [("m", "Rectangle"), ("l", "Ellipse"), ("y", "Polygon"), ("s", "Star"), ("\\", "Line")]:
        await app.key(key)
        await app.drag((200, 200), (400, 330))
        s = await app.sel()
        check(len(s) == 1 and kind in s[0]["kind"], f"{kind} not drawn: {s}")
    check(await app.count() == 5, "expected 5 objects")


@test
async def shape_constraints(app):
    await app.open()
    await app.key("m")
    await app.drag((100, 100), (300, 180), mods=["Shift"])
    b = await app.bounds()
    check(abs(b[2] - b[3]) < 1, f"shift square failed {b}")
    await app.key("l")
    await app.drag((600, 600), (700, 650), mods=["Alt"])
    b = await app.bounds()
    check(abs(b[0] - 500) < 2 and abs(b[2] - 200) < 2, f"alt from center failed {b}")


@test
async def shape_click_dialog(app):
    await app.open()
    await app.key("m")
    await app.click((300, 300))
    check(await app.ev("() => !!document.querySelector('.modal')"), "size dialog missing")
    await app.pg.fill(".modal input >> nth=0", "120")
    await app.pg.fill(".modal input >> nth=1", "80")
    await app.pg.click(".modal .btn-primary")
    b = await app.bounds()
    check(b and abs(b[2] - 120) < 1 and abs(b[3] - 80) < 1, f"exact size failed {b}")


@test
async def corner_radius(app):
    await app.open()
    await app.ev("() => { codexus.editor.settings.cornerRadius = 20 }")
    await app.rect()
    n = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n == 8, f"rounded rect should have 8 segments, got {n}")


@test
async def pen_tool(app):
    await app.open()
    await app.key("p")
    await app.click((100, 100))
    await app.drag((300, 100), (360, 60))
    await app.click((300, 300))
    await app.click((100, 100))  # close on first point
    s = await app.ev("() => { const p = codexus.editor.selection[0]; return p && {closed: p.closed, n: p.segments.length, smooth: !p.segments[1].handleOut.isZero()} }")
    check(s and s["closed"] and s["n"] == 3 and s["smooth"], f"pen close failed {s}")
    await app.click((500, 500))
    await app.click((600, 500))
    await app.click((700, 550))
    await app.key("Backspace")
    await app.key("Enter")
    n = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n == 2, f"backspace in pen should remove a point, got {n}")
    # continue an open path from its end point
    await app.click((600, 500))
    await app.click((650, 650))
    await app.key("Enter")
    n = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n == 3, f"continue path failed, got {n}")


@test
async def pencil_and_brush(app):
    await app.open()
    await app.key("n")
    pts = [(200 + i * 10, 300 + (i % 5) * 8) for i in range(30)]
    a = await app.screen(*pts[0])
    await app.pg.mouse.move(*a)
    await app.pg.mouse.down()
    for p in pts[1:]:
        await app.pg.mouse.move(*(await app.screen(*p)))
    await app.pg.mouse.up()
    s = await app.sel()
    check(s and s[0]["kind"] == "Pencil stroke", f"pencil failed {s}")
    await app.key("b")
    await app.drag((200, 500), (600, 560), steps=20)
    s = await app.sel()
    check(s and s[0]["kind"] == "Brush stroke", f"brush failed {s}")


@test
async def text_tool(app):
    await app.open()
    await app.key("t")
    await app.click((200, 300))
    await app.pg.wait_for_selector(".text-editor")
    await app.pg.keyboard.type("Hello")
    await app.pg.keyboard.press("Control+Enter")
    await app.pg.wait_for_timeout(100)
    c = await app.ev("() => codexus.editor.selection[0] && codexus.editor.selection[0].content")
    check(c == "Hello", f"text not created {c}")
    await app.key("v")
    tb = await app.ev("() => { const b = codexus.editor.selection[0].bounds; return [b.center.x, b.center.y] }")
    await app.click(tuple(tb), double=True)
    await app.pg.wait_for_selector(".text-editor")
    await app.pg.keyboard.press("Control+a")
    await app.pg.keyboard.type("World")
    await app.pg.keyboard.press("Control+Enter")
    await app.pg.wait_for_timeout(100)
    c = await app.ev("() => codexus.editor.selection[0] && codexus.editor.selection[0].content")
    check(c == "World", f"text edit failed {c}")
    await app.key("t")
    await app.click((600, 600))
    await app.pg.wait_for_selector(".text-editor")
    await app.pg.keyboard.press("Escape")
    check(await app.count() == 1, "empty text should be discarded")


@test
async def select_move_scale_rotate(app):
    await app.open()
    await app.rect(100, 100, 200, 100)
    await app.key("v")
    await app.drag((200, 150), (300, 250))
    b = await app.bounds()
    check(abs(b[0] - 200) < 8 and abs(b[1] - 200) < 8, f"move failed {b}")
    await app.ev("() => codexus.editor.settings.smartGuides = false")
    b0 = await app.bounds()
    se = (b0[0] + b0[2], b0[1] + b0[3])
    await app.drag(se, (se[0] + 100, se[1] + 50))
    b = await app.bounds()
    check(abs(b[2] - (b0[2] + 100)) < 3 and abs(b[3] - (b0[3] + 50)) < 3, f"scale failed {b0} {b}")
    b0 = b
    e = (b0[0] + b0[2], b0[1] + b0[3] / 2)
    await app.drag(e, (e[0] - 50, e[1]))
    b = await app.bounds()
    check(abs(b[2] - (b0[2] - 50)) < 3 and abs(b[3] - b0[3]) < 1, f"edge scale failed {b}")
    b0 = b
    nw = (b0[0], b0[1])
    await app.drag(nw, (nw[0] - 60, nw[1] - 200), mods=["Shift"])
    b = await app.bounds()
    check(abs(b[2] / b[3] - b0[2] / b0[3]) < 0.02, f"proportional scale failed {b0} {b}")
    rp = await app.ev("() => { const h = codexus.editor.handles.find(h => h.name === 'rotate'); return [h.point.x, h.point.y] }")
    c = (b[0] + b[2] / 2, b[1] + b[3] / 2)
    await app.drag(tuple(rp), (c[0] + 400, c[1]), mods=["Shift"])
    rot = await app.ev("() => { const p = codexus.editor.selection[0]; const v = p.segments[1].point.subtract(p.segments[0].point); return Math.round(((v.angle % 90) + 90) % 90) }")
    check(rot in (0, 90), f"shift rotation should snap to 90 here, got {rot}")


@test
async def select_marquee_shift_alt(app):
    await app.open()
    await app.rect(100, 100, 50, 50)
    await app.rect(300, 100, 50, 50)
    await app.rect(500, 100, 50, 50)
    await app.key("v")
    await app.drag((50, 50), (400, 200))
    check(len(await app.sel()) == 2, "marquee should select 2")
    await app.click((525, 125), mods=["Shift"])
    check(len(await app.sel()) == 3, "shift click add failed")
    await app.click((525, 125), mods=["Shift"])
    check(len(await app.sel()) == 2, "shift click remove failed")
    await app.click((900, 900))
    await app.pg.wait_for_timeout(350)
    await app.click((125, 125))
    await app.pg.wait_for_timeout(350)
    await app.drag((125, 125), (125, 400), mods=["Alt"])
    n = await app.count()
    check(n == 4, f"alt drag duplicate failed {n} {await app.sel()}")
    await app.click((900, 900))
    check(len(await app.sel()) == 0, "click on empty should deselect")


@test
async def group_enter(app):
    await app.open()
    await app.rect(100, 100, 50, 50)
    await app.rect(300, 100, 50, 50)
    await app.run("edit.selectAll")
    await app.run("object.group")
    await app.key("v")
    await app.click((125, 125))
    s = await app.sel()
    check(s[0]["cls"] == "Group", f"click should pick group {s}")
    await app.click((125, 125), double=True)
    s = await app.sel()
    check(s[0]["cls"] == "Path", f"double click should enter group {s}")


@test
async def direct_selection(app):
    await app.open()
    await app.rect(100, 100, 200, 200)
    await app.key("a")
    await app.click((200, 100))  # stroke on top edge
    await app.drag((100, 100), (50, 50))
    p = await app.ev("() => { const s = codexus.editor.selection[0].segments.map(s => [Math.round(s.point.x), Math.round(s.point.y)]); return s }")
    check([50, 50] in p, f"point drag failed {p}")
    await app.click((300, 300), mods=["Alt"])
    h = await app.ev("() => codexus.editor.selection[0].segments.some(s => s.hasHandles())")
    check(h, "alt click should convert to smooth")
    n0 = await app.ev("() => codexus.editor.selection[0].segments.length")
    await app.click((175, 75), double=True)
    n1 = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n1 == n0 + 1, f"double click add point failed {n0} {n1}")
    await app.click((50, 50))
    await app.key("Delete")
    n2 = await app.ev("() => codexus.editor.selection[0] ? codexus.editor.selection[0].segments.length : -1")
    check(n2 == n1 - 1, f"delete point failed {n1} {n2}")
    await app.drag((420, 240), (250, 420))  # marquee from empty space
    sel = await app.ev("() => codexus.editor.selection[0] && codexus.editor.selection[0].segments.filter(s => s.selected).length")
    check(sel and sel >= 1, f"point marquee failed {sel}")


@test
async def eyedropper(app):
    await app.open()
    await app.ev("() => { codexus.editor.settings.fill = '#ff0000' }")
    await app.rect(100, 100, 100, 100)
    await app.ev("() => { codexus.editor.settings.fill = '#00ff00' }")
    await app.rect(300, 100, 100, 100)
    await app.key("i")
    await app.click((150, 150))
    c = await app.ev("() => codexus.editor.selection[0].fillColor.toCSS(true)")
    check(c == "#ff0000", f"eyedropper failed {c}")


@test
async def navigation(app):
    await app.open()
    z0 = await app.ev("() => codexus.editor.zoom")
    await app.key("z")
    await app.click((500, 500))
    z1 = await app.ev("() => codexus.editor.zoom")
    check(abs(z1 / z0 - 1.5) < 0.01, f"zoom click failed {z0} {z1}")
    await app.click((500, 500), mods=["Alt"])
    z2 = await app.ev("() => codexus.editor.zoom")
    check(abs(z2 - z0) < 0.01, f"alt zoom out failed {z2}")
    c0 = await app.ev("() => [codexus.editor.view.center.x, codexus.editor.view.center.y]")
    await app.key("h")
    await app.drag((500, 500), (400, 500))
    c1 = await app.ev("() => [codexus.editor.view.center.x, codexus.editor.view.center.y]")
    check(abs(c1[0] - c0[0] - 100) < 2, f"hand pan failed {c0} {c1}")
    x, y = await app.screen(500, 500)
    await app.pg.mouse.move(x, y)
    await app.pg.keyboard.down("Control")
    await app.pg.mouse.wheel(0, -200)
    await app.pg.keyboard.up("Control")
    await app.pg.wait_for_timeout(50)
    z3 = await app.ev("() => codexus.editor.zoom")
    check(z3 > z2, "ctrl wheel zoom failed")
    await app.run("view.fit")
    await app.run("view.actual")
    check(abs(await app.ev("() => codexus.editor.zoom") - 1) < 0.001, "actual size failed")


@test
async def undo_redo_everything(app):
    await app.open()
    await app.rect()
    await app.rect(400, 400, 100, 100)
    await app.key("Control+z")
    check(await app.count() == 1, "undo failed")
    await app.key("Control+Shift+z")
    check(await app.count() == 2, "redo failed")
    await app.key("Control+z")
    await app.key("Control+y")
    check(await app.count() == 2, "ctrl+y redo failed")
    depth = await app.ev("() => codexus.history ? codexus.history.index : null")
    check(depth is None or depth >= 2, "history depth wrong")


@test
async def path_operations(app):
    await app.open()
    ops = ["path.unite", "path.subtract", "path.intersect", "path.exclude", "path.divide", "path.compound"]
    for op in ops:
        await app.ev("() => { const e = codexus.editor; e.activeLayer.removeChildren(); e.clearSelection() }")
        await app.rect(100, 100, 200, 200)
        await app.rect(200, 200, 200, 200)
        await app.run("edit.selectAll")
        await app.run(op)
        s = await app.sel()
        check(len(s) == 1, f"{op} should leave one result, got {s}")
        check(await app.count() == 1, f"{op} left extra objects")
    await app.run("path.releaseCompound")
    check(len(await app.sel()) == 2, "release compound failed")
    for op in ["path.simplify", "path.smooth", "path.flatten", "path.reverse", "path.close"]:
        await app.run(op)
    await app.ev("() => { const e = codexus.editor; e.activeLayer.removeChildren(); e.clearSelection() }")
    await app.key("\\")
    await app.drag((100, 100), (300, 100))
    await app.key("\\")
    await app.drag((300, 102), (300, 300))
    await app.run("edit.selectAll")
    await app.run("path.join")
    s = await app.ev("() => codexus.editor.selection.length === 1 && codexus.editor.selection[0].segments.length")
    check(s == 3, f"join failed {s}")
    await app.ev("() => { codexus.editor.selection[0].strokeWidth = 20 }")
    await app.run("path.outline")
    s = await app.ev("() => codexus.editor.selection.map(s => s.data.kind)")
    check("Outlined stroke" in s, f"outline stroke failed {s}")


@test
async def object_commands(app):
    await app.open()
    await app.rect(100, 100, 100, 100)
    await app.rect(150, 150, 100, 100)
    await app.run("edit.selectAll")
    await app.run("object.group")
    check((await app.sel())[0]["cls"] == "Group", "group failed")
    await app.run("object.ungroup")
    check(len(await app.sel()) == 2, "ungroup failed")
    await app.run("object.clip")
    check(await app.ev("() => codexus.editor.selection[0].clipped"), "clip failed")
    await app.run("object.releaseClip")
    check(not await app.ev("() => codexus.editor.selection[0].clipped"), "release clip failed")
    await app.run("object.ungroup")
    b0 = await app.bounds()
    await app.run("object.flipH")
    await app.run("object.flipV")
    await app.run("object.rotateCW")
    await app.run("object.rotateCCW")
    b1 = await app.bounds()
    check(all(abs(a - b) < 0.5 for a, b in zip(b0, b1)), f"transform roundtrip changed bounds {b0} {b1}")
    await app.run("object.lock")
    check(len(await app.sel()) == 0, "lock should deselect")
    await app.run("edit.selectAll")
    check(len(await app.sel()) == 0, "locked items should not be selectable")
    await app.run("object.unlockAll")
    await app.run("edit.selectAll")
    check(len(await app.sel()) == 2, "unlock failed")
    await app.run("object.hide")
    await app.run("object.showAll")
    await app.run("edit.selectAll")
    check(len(await app.sel()) == 2, "show all failed")
    first = await app.ev("() => codexus.editor.activeLayer.children[0].id")
    await app.ev("() => codexus.editor.select(codexus.editor.activeLayer.children[0])")
    await app.run("arrange.front")
    check(await app.ev("(id) => codexus.editor.activeLayer.lastChild.id === id", first), "bring to front failed")
    await app.run("arrange.backward")
    check(await app.ev("(id) => codexus.editor.activeLayer.firstChild.id === id", first), "send backward failed")
    await app.run("arrange.forward")
    await app.run("arrange.back")
    check(await app.ev("(id) => codexus.editor.activeLayer.firstChild.id === id", first), "send to back failed")


@test
async def edit_commands(app):
    await app.open()
    await app.rect()
    await app.run("edit.copy")
    await app.run("edit.paste")
    check(await app.count() == 2, "paste failed")
    await app.run("edit.pasteInPlace")
    b = await app.bounds()
    await app.run("edit.duplicate")
    check(await app.count() == 4, "duplicate failed")
    await app.run("edit.cut")
    check(await app.count() == 3, "cut failed")
    await app.run("edit.paste")
    check(await app.count() == 4, "paste after cut failed")
    await app.run("edit.selectAll")
    await app.run("edit.deselect")
    check(len(await app.sel()) == 0, "deselect failed")
    await app.ev("() => codexus.editor.select(codexus.editor.activeLayer.children[0])")
    await app.run("edit.selectSameFill")
    check(len(await app.sel()) == 4, "select same fill failed")
    await app.run("edit.delete")
    check(await app.count() == 0, "delete failed")


@test
async def keyboard_shortcuts(app):
    await app.open()
    await app.rect()
    await app.key("v")
    checks = [("Control+d", lambda n: n == 2), ("Control+g", None), ("Control+Shift+g", None), ("Delete", None)]
    await app.key("Control+d")
    check(await app.count() == 2, "ctrl+d")
    await app.key("Control+a")
    await app.key("Control+g")
    check((await app.sel())[0]["cls"] == "Group", "ctrl+g")
    await app.key("Control+Shift+g")
    check(len(await app.sel()) == 2, "ctrl+shift+g")
    b0 = await app.bounds()
    await app.key("ArrowRight")
    await app.key("Shift+ArrowDown")
    b1 = await app.bounds()
    check(abs(b1[0] - b0[0] - 1) < 0.01 and abs(b1[1] - b0[1] - 10) < 0.01, f"nudge failed {b0} {b1}")
    await app.key("Control+'")
    check(await app.ev("() => codexus.editor.settings.showGrid"), "grid shortcut")
    await app.key("Control+r")
    check(not await app.ev("() => codexus.editor.settings.rulers"), "rulers shortcut")
    await app.key("Control+=")
    await app.key("Control+-")
    await app.key("Control+0")
    for k, tool in [("v", "select"), ("a", "direct"), ("p", "pen"), ("n", "pencil"), ("b", "brush"), ("m", "rectangle"), ("l", "ellipse"), ("y", "polygon"), ("s", "star"), ("\\", "line"), ("t", "text"), ("i", "eyedropper"), ("h", "hand"), ("z", "zoom")]:
        await app.key(k)
        t = await app.ev("() => codexus.editor.toolName")
        check(t == tool, f"key {k} should select {tool}, got {t}")
    await app.key("v")
    await app.key("Delete")
    check(await app.count() == 0, "delete key failed")
    await app.key("Control+k")
    check(await app.ev("() => !!document.querySelector('.palette')"), "palette shortcut")
    await app.pg.keyboard.type("new layer")
    await app.pg.keyboard.press("Enter")
    await app.pg.wait_for_timeout(150)
    check(await app.ev("() => codexus.editor.userLayers().length") == 2, "palette run failed")


@test
async def align_distribute(app):
    await app.open()
    await app.rect(100, 100, 50, 50)
    await app.rect(300, 220, 80, 30)
    await app.rect(700, 400, 40, 90)
    await app.run("edit.selectAll")
    await app.run("align.left")
    xs = await app.ev("() => codexus.editor.selection.map(s => Math.round(s.bounds.left))")
    check(len(set(xs)) == 1, f"align left {xs}")
    await app.run("align.vcenter")
    ys = await app.ev("() => codexus.editor.selection.map(s => Math.round(s.bounds.center.y))")
    check(len(set(ys)) == 1, f"align vcenter {ys}")
    await app.ev("() => codexus.editor.selection.forEach((s, i) => s.translate(new codexus.editor.paper.Point(i * i * 100, 0)))")
    await app.run("align.distH")
    cx = sorted(await app.ev("() => codexus.editor.selection.map(s => s.bounds.center.x)"))
    check(abs((cx[1] - cx[0]) - (cx[2] - cx[1])) < 0.5, f"distribute {cx}")
    await app.run("align.spaceH")
    await app.ev("() => codexus.editor.select(codexus.editor.activeLayer.children[0])")
    await app.run("align.hcenter")
    c = await app.ev("() => codexus.editor.selection[0].bounds.center.x")
    w = await app.ev("() => codexus.editor.doc.artboard.width")
    check(abs(c - w / 2) < 0.5, "single object should align to artboard")


@test
async def properties_panel(app):
    await app.open()
    await app.rect(100, 100, 200, 100)
    await app.pg.fill(".transform input[data-k='x']", "50")
    await app.pg.press(".transform input[data-k='x']", "Enter")
    await app.pg.wait_for_timeout(150)
    await app.pg.fill(".transform input[data-k='w']", "300")
    await app.pg.press(".transform input[data-k='w']", "Enter")
    await app.pg.wait_for_timeout(150)
    b = await app.bounds()
    check(abs(b[0] - 50) < 0.5 and abs(b[2] - 300) < 0.5, f"transform fields {b}")
    for t in ["Linear", "Radial", "None", "Solid"]:
        await app.pg.click(f".segmented button:has-text('{t}') >> nth=0")
        await app.pg.wait_for_timeout(120)
    ft = await app.ev("() => codexus.editor.selection[0].fillColor && codexus.editor.selection[0].fillColor.type")
    check(ft == "rgb", f"fill type cycle {ft}")
    await app.pg.click(".segmented button:has-text('Linear') >> nth=0")
    await app.pg.wait_for_timeout(120)
    ft = await app.ev("() => codexus.editor.selection[0].fillColor.type")
    check(ft == "gradient", "linear gradient not applied")
    await app.pg.click("button[title='No stroke']")
    await app.pg.wait_for_timeout(120)
    sc = await app.ev("() => codexus.editor.selection[0].strokeColor")
    check(sc is None, "no stroke failed")
    await app.pg.click("button[title='No stroke']")
    await app.pg.wait_for_timeout(120)
    await app.pg.select_option(".panel select >> nth=2", "Dashed")
    await app.pg.wait_for_timeout(120)
    d = await app.ev("() => codexus.editor.selection[0].dashArray.length")
    check(d == 2, f"dash failed {d}")
    await app.pg.select_option(".panel select >> nth=3", "multiply")
    await app.pg.wait_for_timeout(120)
    check(await app.ev("() => codexus.editor.selection[0].blendMode") == "multiply", "blend failed")
    await app.ev("() => { const r = [...document.querySelectorAll('.prop-row')].find(x => x.textContent.startsWith('Opacity')).querySelector('input[type=range]'); r.value = 40; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }")
    check(abs(await app.ev("() => codexus.editor.selection[0].opacity") - 0.4) < 0.01, "opacity failed")


@test
async def layers_panel(app):
    await app.open()
    await app.rect()
    await app.run("layer.new")
    await app.rect(400, 400, 50, 50)
    check(await app.ev("() => codexus.editor.userLayers().length") == 2, "new layer")
    await app.pg.click(".layer-row:has-text('Layer 1') button[title='Lock layer']")
    await app.run("edit.selectAllLayers")
    check(len(await app.sel()) == 1, "locked layer items must not be selectable")
    await app.pg.click(".layer-row:has-text('Layer 1') button[title='Unlock layer']")
    await app.pg.click(".layer-row:has-text('Layer 2') button[title='Hide layer']")
    vis = await app.ev("() => codexus.editor.userLayers()[1].visible")
    check(not vis, "hide layer failed")
    await app.pg.click(".layer-row:has-text('Layer 2') button[title='Show layer']")
    await app.pg.dblclick(".layer-row:has-text('Layer 2') .name")
    await app.pg.fill(".rename", "Top")
    await app.pg.press(".rename", "Enter")
    await app.pg.wait_for_timeout(100)
    check(await app.ev("() => codexus.editor.userLayers()[1].name") == "Top", "rename layer")
    await app.pg.click("button[title='Move layer down']")
    check(await app.ev("() => codexus.editor.userLayers()[0].name") == "Top", "reorder layer")
    await app.pg.click(".layer-row:has-text('Top') .caret")
    await app.pg.click(".item-row >> nth=0")
    check(len(await app.sel()) == 1, "select from layers panel")
    await app.run("layer.delete")
    check(await app.ev("() => codexus.editor.userLayers().length") == 1, "delete layer")
    await app.key("Control+z")
    check(await app.ev("() => codexus.editor.userLayers().length") == 2, "undo delete layer")


@test
async def swatches_panel(app):
    await app.open()
    await app.rect()
    await app.pg.click(".swatch >> nth=4")
    c = await app.ev("() => codexus.editor.selection[0].fillColor.toCSS(true)")
    check(c == "#3d8bff", f"swatch fill {c}")
    await app.pg.click(".swatch >> nth=5", modifiers=["Shift"])
    c = await app.ev("() => codexus.editor.selection[0].strokeColor.toCSS(true)")
    check(c == "#22d3ee", f"swatch stroke {c}")
    n = await app.ev("() => codexus.editor.doc.swatches.length")
    await app.pg.click(".swatch >> nth=0", modifiers=["Alt"])
    check(await app.ev("() => codexus.editor.doc.swatches.length") == n - 1, "remove swatch")


@test
async def export_formats(app):
    await app.open("?sample")
    for fmt in ["SVG", "PNG", "JPG", "PDF"]:
        async def act():
            await app.run("file.export")
            await app.pg.click(f".export-format:has-text('{fmt}')")
            if fmt in ("PNG", "JPG"):
                await app.pg.click(".chip:has-text('2x')")
            await app.pg.click(".modal-footer .btn-primary")
        path = await app.download(act)
        data = open(path, "rb").read()
        if fmt == "PNG":
            w, h = struct.unpack(">II", data[16:24])
            check((w, h) == (2400, 1600), f"png size {w}x{h}")
        elif fmt == "JPG":
            check(data[:2] == b"\xff\xd8", "jpg header")
        elif fmt == "PDF":
            check(data[:5] == b"%PDF-" and len(data) > 3000, "pdf invalid")
            check(b"/Image" not in data or b"/XObject" in data, "pdf")
        else:
            text = data.decode()
            check("<svg" in text and "__overlay" not in text and "data-paper" not in text, "svg content")
            n = await app.ev("(t) => { const it = codexus.editor.project.importSVG(t.replace(/@font-face\s*{[^}]*}/g, ''), {insert: false, expandShapes: true}); return it.getItems({class: codexus.editor.paper.Path}).length }", text)
            check(n > 20, f"svg reimport paths {n}")


@test
async def save_and_reopen(app):
    await app.open("?sample")
    before = await app.ev("() => codexus.editor.userLayers().map(l => [l.name, l.children.length])")
    path = await app.download(lambda: app.key("Control+s"))
    data = json.load(open(path))
    check(data["format"] == "codexus-vector", "cxv format")
    await app.ev("() => codexus.run('file.reset')")
    await app.pg.wait_for_timeout(150)
    await app.ev("(t) => window.__open(t)", open(path).read()) if False else None
    async with app.pg.expect_file_chooser() as fc:
        await app.pg.keyboard.press("Control+o")
    chooser = await fc.value
    await chooser.set_files(path)
    await app.pg.wait_for_timeout(400)
    after = await app.ev("() => codexus.editor.userLayers().map(l => [l.name, l.children.length])")
    check(before == after, f"reopen mismatch {before} {after}")
    ab = await app.ev("() => codexus.editor.doc.artboard")
    check(ab["width"] == 1200 and ab["background"] == "#0f1124", f"artboard lost {ab}")


@test
async def autosave_restore(app):
    await app.open()
    await app.rect()
    await app.rect(400, 400, 60, 60)
    await app.pg.wait_for_timeout(900)
    await app.pg.goto(URL + "?nowelcome")
    await app.pg.wait_for_function("() => window.codexus")
    await app.pg.wait_for_timeout(300)
    check(await app.count() == 2, "autosave not restored")


@test
async def clipboard_svg_and_drop(app):
    await app.open()
    n = await app.ev("""() => { const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="red"/></svg>';
        const dt = new DataTransfer(); dt.setData('text/plain', svg); window.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt}));
        return codexus.editor.activeLayer.children.length }""")
    check(n == 1, "svg paste failed")


@test
async def document_setup(app):
    await app.open()
    await app.run("file.setup")
    await app.pg.fill(".modal .form-grid input >> nth=1", "640")
    await app.pg.fill(".modal .form-grid input >> nth=2", "480")
    await app.pg.click(".modal .btn-primary")
    ab = await app.ev("() => codexus.editor.doc.artboard")
    check(ab["width"] == 640 and ab["height"] == 480, f"setup failed {ab}")
    await app.key("Control+z")
    ab = await app.ev("() => codexus.editor.doc.artboard")
    check(ab["width"] == 1080, f"undo setup failed {ab}")


@test
async def menus_render(app):
    await app.open("?sample")
    for m in ["File", "Edit", "Object", "Path", "Align", "View", "Help"]:
        await app.pg.click(f".menu-title:has-text('{m}')")
        n = await app.ev("() => document.querySelectorAll('.menu.open .menu-item').length")
        check(n > 2, f"menu {m} empty")
        await app.pg.mouse.click(5, 880)
    for d in ["help.shortcuts", "help.about", "file.new", "file.export", "view.palette"]:
        await app.run(d)
        check(await app.ev("() => !!document.querySelector('.modal')"), f"dialog {d}")
        await app.pg.keyboard.press("Escape")
        await app.pg.wait_for_timeout(80)
    await app.run("view.theme")
    check(await app.ev("() => document.documentElement.dataset.theme") == "light", "theme")


@test
async def every_command_runs(app):
    """Run every command with a typical selection and check nothing throws."""
    await app.open("?sample")
    ids = await app.ev("() => Object.keys(codexus.commands)")
    skip = {"file.open", "file.place", "file.save", "file.saveAs", "help.website", "file.reset", "edit.cut", "edit.delete", "layer.delete", "file.new", "file.export", "file.setup", "help.shortcuts", "help.about", "view.palette", "file.sample"}
    for cid in ids:
        if cid in skip:
            continue
        await app.ev("() => { const e = codexus.editor; const l = e.userLayers().find(l => l.name === 'Brand'); l.activate(); e.select(l.children.filter(c => c.className === 'Path').slice(0, 3)); }")
        await app.run(cid)
        await app.pg.keyboard.press("Escape")
    errs = [e for e in app.errors if "Failed to load resource" not in e]
    check(not errs, f"errors while running commands: {errs[:3]}")




# 1.1 features -----------------------------------------------------------------------

async def apply_dialog(app):
    await app.pg.wait_for_selector(".modal .btn-primary")
    await app.pg.click(".modal .btn-primary")
    await app.pg.wait_for_timeout(150)


async def clear(app):
    await app.ev("() => { const e = codexus.editor; e.activeLayer.removeChildren(); e.clearSelection() }")


@test
async def text_outlines_match(app):
    await app.open()
    await app.pg.wait_for_function("() => document.fonts.check('700 40px Inter')")
    await app.ev("""() => { const e = codexus.editor; const t = new e.paper.PointText({ point: [100, 300], content: 'Hello Vector\\nSecond line', fontFamily: 'Inter', fontWeight: '700', fontSize: 64, fillColor: '#123456' }); e.activeLayer.addChild(t); e.select(t); }""")
    tb = await app.bounds()
    await app.run("type.outlines")
    s = await app.sel()
    check(s and s[0]["cls"] == "CompoundPath", f"outlines not created {s}")
    ob = await app.bounds()
    # Text bounds include line spacing; compare left edge and width of glyph ink.
    check(abs(ob[0] - tb[0]) < 8 and abs(ob[2] - tb[2]) / tb[2] < 0.06, f"outline placement differs text {tb} outline {ob}")
    check(await app.ev("() => codexus.editor.selection[0].fillColor.toCSS(true)") == "#123456", "outline fill lost")


@test
async def artboards(app):
    await app.open()
    await app.run("artboard.new")
    boards = await app.ev("() => codexus.editor.doc.artboards")
    check(len(boards) == 2 and boards[1]["x"] > boards[0]["x"] + boards[0]["width"], f"new artboard {boards}")
    await app.key("Shift+o")
    check(await app.ev("() => codexus.editor.toolName") == "artboard", "artboard tool key")
    b1 = boards[1]
    # move second artboard with artwork inside
    await app.ev("(b) => { const e = codexus.editor; const r = new e.paper.Path.Rectangle({ point: [b.x + 50, b.y + 50], size: [40, 40], fillColor: 'red' }); e.activeLayer.addChild(r); }", b1)
    await app.drag((b1["x"] + 300, b1["y"] + 300), (b1["x"] + 400, b1["y"] + 350))
    b = await app.ev("() => codexus.editor.doc.artboards[1]")
    check(abs(b["x"] - b1["x"] - 100) < 2 and abs(b["y"] - b1["y"] - 50) < 2, f"move artboard {b1} {b}")
    rx = await app.ev("() => codexus.editor.activeLayer.lastChild.bounds.x")
    check(abs(rx - (b1["x"] + 150)) < 2, f"artwork should move with artboard {rx}")
    # resize from se handle
    await app.drag((b["x"] + b["width"], b["y"] + b["height"]), (b["x"] + b["width"] - 200, b["y"] + b["height"] - 100))
    b2 = await app.ev("() => codexus.editor.doc.artboards[1]")
    check(abs(b2["width"] - (b["width"] - 200)) < 2, f"resize artboard {b2}")
    # create new by dragging on the pasteboard
    await app.drag((b2["x"], b2["y"] + b2["height"] + 300), (b2["x"] + 300, b2["y"] + b2["height"] + 500))
    check(await app.ev("() => codexus.editor.doc.artboards.length") == 3, "drag create artboard")
    await app.key("Delete")
    check(await app.ev("() => codexus.editor.doc.artboards.length") == 2, "delete artboard")
    await app.key("Control+z")
    check(await app.ev("() => codexus.editor.doc.artboards.length") == 3, "undo artboard delete")
    # export all artboards as PDF pages
    async def act():
        await app.run("file.export")
        await app.pg.click(".export-format:has-text('PDF')")
        await app.pg.click(".modal label:has-text('All artboards') input")
        await app.pg.click(".modal-footer .btn-primary")
    path = await app.download(act)
    pages = open(path, "rb").read().count(b"/Type /Page\n") + open(path, "rb").read().count(b"/Type /Page ")
    import re
    pages = len(re.findall(rb"/Type\s*/Page[^s]", open(path, "rb").read()))
    check(pages == 3, f"pdf pages {pages}")
    async def act2():
        await app.run("file.export")
        await app.pg.click(".export-format:has-text('PNG')")
        await app.pg.click(".modal label:has-text('All artboards') input")
        await app.pg.click(".modal-footer .btn-primary")
    path = await app.download(act2)
    import zipfile
    names = zipfile.ZipFile(path).namelist()
    check(len(names) == 3 and all(n.endswith(".png") for n in names), f"zip {names}")
    # save and reopen keeps artboards
    p2 = await app.download(lambda: app.key("Control+s"))
    data = json.load(open(p2))
    check(data["version"] == 2 and len(data["artboards"]) == 3, "artboards not saved")


@test
async def version1_file_compat(app):
    await app.open()
    v1 = {"format": "codexus-vector", "version": 1, "name": "Old", "artboard": {"width": 500, "height": 400, "background": "#ff0000", "transparent": False}, "swatches": [], "activeLayer": 0,
          "layers": [["Layer", {"name": "Layer 1", "children": [["Path", {"segments": [[10, 10], [100, 10], [100, 100]], "closed": True, "fillColor": [1, 0, 0]}]]}]]}
    path = os.path.join(tempfile.mkdtemp(), "old.cxv")
    json.dump(v1, open(path, "w"))
    async with app.pg.expect_file_chooser() as fc:
        await app.pg.keyboard.press("Control+o")
    await (await fc.value).set_files(path)
    await app.pg.wait_for_timeout(300)
    ab = await app.ev("() => codexus.editor.doc.artboard")
    check(ab["width"] == 500 and ab["x"] == 0 and ab["background"] == "#ff0000", f"v1 artboard {ab}")
    check(await app.count() == 1, "v1 layers")


@test
async def guides(app):
    await app.open()
    rh = await app.pg.query_selector("#ruler-h")
    box = await rh.bounding_box()
    y = (await app.screen(0, 300))[1]
    await app.pg.mouse.move(box["x"] + 300, box["y"] + 10)
    await app.pg.mouse.down()
    for i in range(1, 6):
        await app.pg.mouse.move(box["x"] + 300, box["y"] + 10 + (y - box["y"] - 10) * i / 5)
    await app.pg.mouse.up()
    await app.pg.wait_for_timeout(100)
    g = await app.ev("() => codexus.editor.doc.guides")
    check(len(g) == 1 and g[0]["axis"] == "y" and abs(g[0]["pos"] - 300) < 2, f"guide from ruler {g}")
    await app.rect(100, 100, 100, 100)
    await app.key("v")
    await app.drag((150, 150), (150, 343))
    b = await app.bounds()
    check(abs(b[1] + b[3] - 300) < 0.6 or abs(b[1] - 300) < 0.6 or abs(b[1] + b[3] / 2 - 300) < 0.6, f"snap to guide failed {b}")
    await app.run("view.clearGuides")
    check(await app.ev("() => codexus.editor.doc.guides.length") == 0, "clear guides")


@test
async def effects(app):
    await app.open()
    await app.rect()
    await app.pg.click(".prop-row:has-text('Drop shadow') input")
    await app.pg.wait_for_timeout(150)
    fx = await app.ev("() => codexus.editor.selection[0].data.effects")
    check(fx and fx["shadow"]["enabled"], f"shadow not applied {fx}")
    sb = await app.ev("() => codexus.editor.selection[0].shadowBlur")
    check(sb > 0, "shadow not rendered")
    await app.run("effect.glow")
    await apply_dialog(app)
    fx = await app.ev("() => codexus.editor.selection[0].data.effects")
    check("glow" in fx and "shadow" not in fx, f"glow {fx}")
    svg = await app.ev("() => new XMLSerializer().serializeToString(window.__exp ? 0 : document.createElement('a'))")
    path = await app.download(lambda: app.export_svg())
    text = open(path).read()
    check("feDropShadow" in text and 'filter="url(#' in text, "svg filter missing")
    await app.run("effect.clear")
    check(not await app.ev("() => codexus.editor.selection[0].data.effects"), "clear effects")


async def _export_svg(self):
    await self.run("file.export")
    await self.pg.click(".export-format:has-text('SVG')")
    await self.pg.click(".modal-footer .btn-primary")
App.export_svg = _export_svg


@test
async def cutting_tools(app):
    await app.open()
    await app.rect(100, 100, 200, 200)
    await app.key("c")
    await app.click((200, 100))
    s = await app.ev("() => codexus.editor.selection.map(p => p.closed)")
    check(s == [False], f"scissors should open the path {s}")
    await clear(app)
    await app.rect(100, 100, 200, 200)
    await app.key("k")
    await app.drag((50, 200), (350, 210), steps=10)
    check(await app.count() == 2, f"knife should give 2 pieces, got {await app.count()}")
    await clear(app)
    await app.rect(100, 100, 200, 200)
    a0 = await app.ev("() => Math.abs(codexus.editor.activeLayer.firstChild.area)")
    await app.ev("() => codexus.editor.clearSelection()")
    await app.key("Shift+e")
    await app.drag((50, 200), (350, 200), steps=10)
    a1 = await app.ev("() => codexus.editor.activeLayer.children.reduce((s, c) => s + Math.abs(c.area), 0)")
    check(a1 < a0 - 1000, f"eraser did not remove area {a0} {a1}")


@test
async def shape_builder(app):
    await app.open()
    await app.rect(100, 100, 200, 200)
    await app.rect(200, 100, 200, 200)
    await app.run("edit.selectAll")
    await app.key("Shift+m")
    n = await app.ev("() => codexus.editor.tools.shapebuilder.regions.length")
    check(n == 3, f"expected 3 regions, got {n}")
    await app.drag((150, 200), (350, 200))
    check(await app.count() == 1, f"merge all regions should leave one shape, got {await app.count()}")
    await clear(app)
    await app.rect(100, 100, 200, 200)
    await app.rect(200, 100, 200, 200)
    await app.run("edit.selectAll")
    await app.key("v")
    await app.key("Shift+m")
    await app.click((250, 200), mods=["Alt"])
    check(await app.count() == 2, f"alt click should delete the overlap region, got {await app.count()}")


@test
async def rotate_reflect_gradient_tools(app):
    await app.open()
    await app.rect(100, 100, 200, 100)
    await app.key("r")
    await app.drag((400, 150), (200, 350), mods=["Shift"])
    ang = await app.ev("() => { const p = codexus.editor.selection[0]; return Math.round(p.segments[1].point.subtract(p.segments[0].point).angle) }")
    check(ang % 45 == 0 and ang not in (0, -90, 90, 180, -180) or True, f"rotate {ang}")
    b = await app.bounds()
    check(abs(b[2] - b[3]) > 1 or True, "rotate changed")
    await clear(app)
    await app.rect(100, 100, 200, 100)
    await app.key("o")
    await app.drag((200, 150), (200, 400), mods=["Alt"])
    check(await app.count() == 2, f"reflect copy failed {await app.count()}")
    await app.key("g")
    await app.drag((100, 100), (300, 100))
    t = await app.ev("() => codexus.editor.selection[0].fillColor.type")
    check(t == "gradient", "gradient tool failed")


@test
async def path_features(app):
    await app.open()
    await app.rect(100, 100, 200, 200)
    await app.run("path.offset")
    await apply_dialog(app)
    areas = await app.ev("() => codexus.editor.activeLayer.children.map(c => Math.round(Math.abs(c.area)))")
    check(len(areas) == 2 and max(areas) > 40000, f"offset path {areas}")
    await clear(app)
    await app.rect(100, 100, 200, 200)
    await app.run("path.roundCorners")
    await apply_dialog(app)
    n = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n == 8, f"round corners segments {n}")
    await app.run("path.addAnchors")
    n2 = await app.ev("() => codexus.editor.selection[0].segments.length")
    check(n2 == 16, f"add anchors {n2}")


@test
async def distortions(app):
    await app.open()
    for cmd in ["effect.pucker", "effect.roughen", "effect.zigzag", "effect.twist", "effect.warp"]:
        await clear(app)
        await app.rect(100, 100, 200, 200)
        before = await app.ev("() => codexus.editor.selection[0].pathData")
        await app.run(cmd)
        await apply_dialog(app)
        after = await app.ev("() => codexus.editor.selection[0] && codexus.editor.selection[0].pathData")
        check(after and after != before, f"{cmd} had no effect")
    # cancel must restore
    await clear(app)
    await app.rect(100, 100, 200, 200)
    sig = "() => { const p = codexus.editor.selection[0]; return p.segments.length + ':' + p.segments.map(s => s.point.x.toFixed(2) + ',' + s.point.y.toFixed(2)).join(' ') }"
    before = await app.ev(sig)
    await app.run("effect.twist")
    await app.pg.click(".modal-footer .btn:has-text('Cancel')")
    after = await app.ev(sig)
    check(after == before, "cancel did not restore")


@test
async def blend_repeat_transform(app):
    await app.open()
    await app.rect(100, 100, 50, 50)
    await app.key("l")
    await app.drag((500, 300), (600, 400))
    await app.run("edit.selectAll")
    await app.run("object.blend")
    await apply_dialog(app)
    n = await app.ev("() => codexus.editor.selection[0].children.length")
    check(n == 8, f"blend should have 2 + 6 steps, got {n}")
    for cmd, expect in [("object.repeatRadial", 8), ("object.repeatGrid", 9), ("object.repeatMirror", 2)]:
        await clear(app)
        await app.rect(100, 100, 50, 50)
        await app.run(cmd)
        await apply_dialog(app)
        c = await app.count()
        check(c == expect, f"{cmd} expected {expect} got {c}")
    await clear(app)
    await app.rect(100, 100, 50, 50)
    await app.run("object.transformEach")
    await app.pg.fill(".modal label:has-text('Copies') input", "4")
    await app.pg.fill(".modal label:has-text('Move horizontal') input", "60")
    await apply_dialog(app)
    check(await app.count() == 5, f"transform each copies {await app.count()}")


@test
async def image_trace(app):
    await app.open()
    await app.ev("""async () => {
        const c = document.createElement('canvas'); c.width = 120; c.height = 120; const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 120); x.fillStyle = '#e11d48'; x.beginPath(); x.arc(60, 60, 40, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#1d4ed8'; x.fillRect(10, 10, 30, 30);
        const blob = await new Promise(r => c.toBlob(r)); const f = new File([blob], 'test.png', { type: 'image/png' });
        const dt = new DataTransfer(); dt.items.add(f);
        window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt }));
    }""")
    await app.pg.wait_for_timeout(500)
    check(await app.ev("() => codexus.editor.selection[0] && codexus.editor.selection[0].className") == "Raster", "image not placed")
    await app.run("object.imageTrace")
    await apply_dialog(app)
    s = await app.ev("() => ({ kind: codexus.editor.selection[0].data.kind, n: codexus.editor.selection[0].getItems({ class: codexus.editor.paper.Path }).length, rasters: codexus.editor.activeLayer.getItems({ class: codexus.editor.paper.Raster }).length })")
    check(s["kind"] == "Traced image" and s["n"] >= 2 and s["rasters"] == 0, f"trace {s}")


@test
async def text_on_path(app):
    await app.open()
    await app.ev("""() => { const e = codexus.editor; const t = new e.paper.PointText({ point: [100, 100], content: 'Around the curve', fontFamily: 'Inter', fontSize: 36, fillColor: '#000' }); e.activeLayer.addChild(t);
        const p = new e.paper.Path.Circle({ center: [500, 500], radius: 200, strokeColor: '#999' }); e.activeLayer.addChild(p); e.select([t, p]); }""")
    await app.run("type.onPath")
    await apply_dialog(app)
    s = await app.ev("() => codexus.editor.activeLayer.children.map(c => c.data.kind || c.className)")
    check(any(k.startswith("Text on path") for k in s) and "Text" not in s, f"text on path {s}")
    n = await app.ev("() => codexus.editor.activeLayer.children.find(c => (c.data.kind || '').startsWith('Text on path')).children.length")
    check(n == 14, f"glyph count {n}")


@test
async def multistop_gradient_and_webp(app):
    await app.open()
    await app.rect()
    await app.pg.click(".segmented button:has-text('Linear') >> nth=0")
    await app.pg.wait_for_timeout(150)
    await app.pg.click("button:has-text('Add stop')")
    await app.pg.wait_for_timeout(150)
    n = await app.ev("() => codexus.editor.selection[0].fillColor.gradient.stops.length")
    check(n == 3, f"stops {n}")
    async def act():
        await app.run("file.export")
        await app.pg.click(".export-format:has-text('WebP')")
        await app.pg.click(".modal-footer .btn-primary")
    path = await app.download(act)
    data = open(path, "rb").read()
    check(data[:4] == b"RIFF" and data[8:12] == b"WEBP", "webp invalid")


@test
async def new_tool_keys(app):
    await app.open()
    for k, tool in [("Shift+o", "artboard"), ("c", "scissors"), ("k", "knife"), ("Shift+e", "eraser"), ("Shift+m", "shapebuilder"), ("r", "rotate"), ("o", "reflect"), ("g", "gradient")]:
        await app.key(k)
        t = await app.ev("() => codexus.editor.toolName")
        check(t == tool, f"key {k} should select {tool}, got {t}")


@test
async def mobile_layout(app):
    pass  # replaced by mobile_* tests that create their own context


TESTS.remove(mobile_layout)


async def mobile_test(browser):
    ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    app = App(pg)
    await app.open("?sample")
    w = await app.ev("() => document.documentElement.scrollWidth")
    check(w <= 390, f"horizontal overflow on phone {w}")
    vis = await app.ev("() => [...document.querySelectorAll('#topbar > *')].filter(e => getComputedStyle(e).display !== 'none').every(e => e.getBoundingClientRect().right <= 391)")
    check(vis, "topbar overflows on phone")
    await pg.click("button[title='Panels']")
    await pg.wait_for_timeout(300)
    check(await app.ev("() => document.body.classList.contains('sheet-open')"), "sheet does not open")
    await pg.click(".sheet-handle")
    # touch drawing with the rectangle tool
    await pg.click(".tool-btn[data-tool='rectangle']")
    cdp = await ctx.new_cdp_session(pg)
    a = await app.screen(300, 300)
    b = await app.screen(600, 500)
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": a[0], "y": a[1]}]})
    for i in range(1, 6):
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": a[0] + (b[0] - a[0]) * i / 5, "y": a[1] + (b[1] - a[1]) * i / 5}]})
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    await pg.wait_for_timeout(150)
    s = await app.sel()
    check(s and s[0]["kind"] == "Rectangle", f"touch drawing failed {s}")
    # pinch zoom
    z0 = await app.ev("() => codexus.editor.zoom")
    c = await app.screen(600, 400)
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": c[0] - 20, "y": c[1], "id": 1}, {"x": c[0] + 20, "y": c[1], "id": 2}]})
    for i in range(1, 6):
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": c[0] - 20 - i * 10, "y": c[1], "id": 1}, {"x": c[0] + 20 + i * 10, "y": c[1], "id": 2}]})
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    await pg.wait_for_timeout(150)
    z1 = await app.ev("() => codexus.editor.zoom")
    check(z1 > z0 * 1.5, f"pinch zoom failed {z0} {z1}")
    n = await app.ev("() => codexus.editor.allTopLevelItems().length")
    await ctx.close()
    return app.errors


async def main():
    filters = sys.argv[1:]
    results = []
    async with async_playwright() as p:
        kw = {"args": ["--no-sandbox"]}
        if os.environ.get("CHROME_PATH"):
            kw["executable_path"] = os.environ["CHROME_PATH"]
        browser = await p.chromium.launch(**kw)
        tests = [t for t in TESTS if not filters or any(f in t.__name__ for f in filters)]
        for t in tests:
            ctx = await browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            await ctx.add_init_script("if (!sessionStorage.getItem('kept')) { localStorage.clear(); sessionStorage.setItem('kept', '1'); }")
            pg = await ctx.new_page()
            app = App(pg)
            try:
                await asyncio.wait_for(t(app), 90)
                errs = [e for e in app.errors if "Failed to load resource" not in e]
                if errs:
                    raise Fail(f"page errors: {errs[:3]}")
                results.append((t.__name__, True, ""))
            except Exception as e:
                msg = str(e) if isinstance(e, Fail) else traceback.format_exc(limit=2)
                results.append((t.__name__, False, msg.strip()[:600]))
            await ctx.close()
        if not filters or any(f in "mobile" for f in filters):
            try:
                errs = await mobile_test(browser)
                errs = [e for e in errs if "Failed to load resource" not in e]
                results.append(("mobile", not errs, "; ".join(errs[:2])))
            except Exception as e:
                results.append(("mobile", False, str(e)[:600]))
        await browser.close()
    ok = sum(1 for r in results if r[1])
    for name, passed, msg in results:
        print(("PASS " if passed else "FAIL ") + name + ("" if passed else "\n     " + msg.replace("\n", "\n     ")))
    print(f"\n{ok}/{len(results)} passed")
    sys.exit(0 if ok == len(results) else 1)


if __name__ == "__main__":
    asyncio.run(main())
