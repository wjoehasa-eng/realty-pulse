#!/usr/bin/env python3
"""리얼티 펄스 — 공개 저장소용 기본 검증 (예시 데이터·PWA·콘솔).

개인 데이터가 없는 예시 모드만 확인합니다. 실제 시트 데이터를 붙인 검증은
비공개 폴더(realty-pulse-private/test/v1_check.py)에 있습니다.

실행: python3 work/realty-pulse/test/demo_check.py
"""
import asyncio
import functools
import json
import os
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8843


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


threading.Thread(target=lambda: ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Quiet, directory=ROOT)).serve_forever(), daemon=True).start()
BASE = f"http://127.0.0.1:{PORT}/"


async def main():
    fails = []
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        ctx = await b.new_context(viewport={"width": 420, "height": 900}, device_scale_factor=2, color_scheme="light")
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        pg.on("dialog", lambda d: asyncio.ensure_future(d.accept("테스트")))

        await pg.goto(BASE, wait_until="load")
        await pg.wait_for_timeout(700)
        if not await pg.is_visible("#bannerNoSheet"):
            fails.append("시트 미연결 안내 배너 없음")

        await pg.goto(BASE + "?demo=1", wait_until="load")
        await pg.wait_for_timeout(700)
        if not await pg.is_visible("#bannerDemo"):
            fails.append("예시 배너 없음")
        if await pg.eval_on_selector_all("#summary .stat", "e => e.length") != 4:
            fails.append("요약 카드 4개 아님")
        if await pg.eval_on_selector_all("#chart circle", "e => e.length") < 5:
            fails.append("차트 점 부족")
        if not await pg.eval_on_selector("#chart path.trend", "e => !!e"):
            fails.append("추세선 없음")

        for view, sel in [("listings", "#view-listings"), ("forecast", "#view-forecast"), ("trend", "#view-trend")]:
            await pg.click(f'.tabs button[data-view="{view}"]')
            await pg.wait_for_timeout(250)
            if not await pg.is_visible(sel):
                fails.append(f"{view} 탭 안 열림")

        # 연결 없음 안내 문구
        await pg.goto(BASE, wait_until="load")
        await pg.wait_for_timeout(500)
        txt = await pg.inner_text("#bannerNoSheet") if await pg.is_visible("#bannerNoSheet") else ""
        if "시트를 연결하면" not in txt:
            fails.append("시트 미연결 안내 문구 없음")

        man = await ctx.request.get(BASE + "manifest.webmanifest")
        if man.status != 200:
            fails.append("manifest " + str(man.status))
        else:
            mj = json.loads(await man.text())
            if len(mj.get("icons", [])) < 4:
                fails.append("manifest 아이콘 부족")
        for ic in ["icon-192.png", "icon-512.png", "icon-512-maskable.png", "apple-touch-icon.png", "sw.js"]:
            r = await ctx.request.get(BASE + ic)
            if r.status != 200:
                fails.append(f"{ic} {r.status}")

        errs = [e for e in errs if "favicon" not in e]
        if errs:
            fails.append("콘솔 에러: " + " | ".join(errs[:4]))

        await b.close()

    print("실패:" if fails else "모든 검사 통과")
    for f in fails:
        print(" ✗", f)
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
