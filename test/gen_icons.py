#!/usr/bin/env python3
"""리얼티 펄스 PWA 아이콘 생성 — 파랑(#3182F6) 바탕 + 흰색 '지붕 + 상승 막대' 심볼.

실행:  python3 work/realty-pulse/test/gen_icons.py
결과:  work/realty-pulse/icon-192.png · icon-512.png · icon-192-maskable.png · icon-512-maskable.png · apple-touch-icon.png
       (알파 없이 불투명한 PNG — 안드로이드 홈 아이콘이 검게 뜨지 않게)

작은 크기에서도 읽히도록 선 대신 면으로 그립니다: 지붕(꺾은선) + 점점 높아지는 막대 3개.
"""
import os
from PIL import Image, ImageDraw

BLUE = (49, 130, 246, 255)      # #3182F6
WHITE = (255, 255, 255, 255)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VB = 24.0

ROOF = [(4.4, 11.1), (12.0, 4.7), (19.6, 11.1)]
BARS = [(7.1, 14.9, 2.7, 4.7), (10.65, 13.3, 2.7, 6.3), (14.2, 11.8, 2.7, 7.8)]


def draw(size: int, logo_ratio: float, out: str) -> None:
    s = 8
    W = size * s
    img = Image.new("RGBA", (W, W), BLUE)
    d = ImageDraw.Draw(img)

    span = W * logo_ratio
    scale = span / VB
    ox = (W - span) / 2.0
    oy = (W - span) / 2.0

    def P(p):
        return (ox + p[0] * scale, oy + p[1] * scale)

    # 지붕
    w = max(1, int(round(2.3 * scale)))
    pts = [P(p) for p in ROOF]
    d.line(pts, fill=WHITE, width=w, joint="curve")
    r = w / 2.0
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE)

    # 막대 (아래 모서리만 둥글게)
    for (x, y, bw, bh) in BARS:
        x0, y0 = P((x, y))
        x1, y1 = P((x + bw, y + bh))
        rr = (x1 - x0) * 0.32
        d.rounded_rectangle([x0, y0, x1, y1], radius=rr, fill=WHITE)

    img = img.resize((size, size), Image.LANCZOS).convert("RGB")
    img.save(os.path.join(ROOT, out), "PNG")


if __name__ == "__main__":
    draw(192, 0.70, "icon-192.png")
    draw(512, 0.70, "icon-512.png")
    draw(192, 0.56, "icon-192-maskable.png")
    draw(512, 0.56, "icon-512-maskable.png")
    draw(180, 0.70, "apple-touch-icon.png")
    print("icons written to", ROOT)
