from PIL import Image, ImageDraw

from aura.blur_heads import blur_boxes, head_boxes


def test_head_boxes_converts_clamps_and_drops_junk():
    data = [{"box_2d": [100, 200, 300, 400]}, {"box_2d": [500, 1200, -5, 900]}, {"box_2d": [1, 2]}, "junk", {"box_2d": [5, 5, 5, 9]}]
    assert head_boxes(data) == [(0.2, 0.1, 0.4, 0.3), (0.9, 0.0, 1.0, 0.5)]
    assert head_boxes({"not": "a list"}) == []


def test_blur_changes_only_the_head_area():
    image = Image.new("RGB", (200, 200), "white")
    draw = ImageDraw.Draw(image)
    for x in range(0, 200, 4):  # fine stripes: blurring them is easy to see
        draw.line([(x, 0), (x, 199)], fill="black")
    out = blur_boxes(image, [(0.0, 0.0, 0.25, 0.25)])
    assert out.size == image.size
    assert out.getpixel((20, 20)) != image.getpixel((20, 20)) or out.getpixel((22, 20)) != image.getpixel((22, 20))
    assert out.crop((120, 120, 200, 200)).tobytes() == image.crop((120, 120, 200, 200)).tobytes()
