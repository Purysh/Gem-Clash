"""Player avatars: Telegram photo, hero portrait, uploads, reports."""
import base64
import io
import json
import time

from PIL import Image

from app import avatars as av
from app.matchmaking import Ticket
from app.security import sign_init_data

from test_api import BOT, H, client, login  # noqa: F401  (fixture)


def png(w=300, h=200, color=(200, 40, 90)) -> str:
    b = io.BytesIO()
    Image.new("RGB", (w, h), color).save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()


def tg_login(c, uid, photo):
    user = {"id": uid, "first_name": "Ann"}
    if photo is not None:
        user["photo_url"] = photo
    init = sign_init_data({"auth_date": str(int(time.time())), "user": json.dumps(user)}, BOT)
    return c.post("/api/auth/telegram", json={"init_data": init}).json()["token"]


def test_clean_tg_photo():
    assert av.clean_tg_photo("https://t.me/i/userpic/320/abc.jpg")
    assert av.clean_tg_photo("https://cdn4.telesco.pe/file/x.jpg")
    assert av.clean_tg_photo("http://t.me/i/userpic/320/abc.jpg") is None
    assert av.clean_tg_photo("https://evil.example/t.me.jpg") is None
    assert av.clean_tg_photo("javascript:alert(1)") is None and av.clean_tg_photo(5) is None


def test_process_image_crops_and_rejects():
    raw = base64.b64decode(png(400, 250).split(",")[1])
    out = Image.open(io.BytesIO(av.process_image(raw)))
    assert out.format == "WEBP" and out.size == (256, 256)
    for bad in (b"", b"not an image", base64.b64decode(png(40, 40).split(",")[1])):
        try:
            av.process_image(bad)
            raise AssertionError("accepted")
        except av.AvatarError:
            pass


def test_telegram_photo_is_default(client):
    t = tg_login(client, 777, "https://t.me/i/userpic/320/ann.jpg")
    me = client.get("/api/me", headers=H(t)).json()
    assert me["avatar"] == "https://t.me/i/userpic/320/ann.jpg" and me["avatar_kind"] == "auto" and me["has_tg_photo"]
    t = tg_login(client, 777, None)  # photo hidden later: falls back to the hero
    assert client.get("/api/me", headers=H(t)).json()["avatar"] is None
    t = tg_login(client, 778, "https://evil.example/x.jpg")
    assert client.get("/api/me", headers=H(t)).json()["avatar"] is None


def test_upload_switch_and_serve(client):
    t = login(client, 7001)
    r = client.post("/api/me/avatar", json={"data": png()}, headers=H(t))
    assert r.status_code == 200, r.text
    url = r.json()["avatar"]
    assert url.startswith("/api/avatars/") and r.json()["avatar_kind"] == "upload"
    img = client.get(url)
    assert img.status_code == 200 and img.headers["content-type"] == "image/webp"
    assert client.post("/api/me/avatar", json={"data": png()}, headers=H(t)).json()["detail"] == "avatar_too_often"
    assert client.post("/api/me/avatar", json={"data": "%%%"}, headers=H(t)).json()["detail"] == "avatar_bad_format"
    r = client.post("/api/me/avatar/kind", json={"kind": "hero"}, headers=H(t))
    assert r.json()["avatar"] is None
    assert client.get("/api/me", headers=H(t)).json()["upload_url"] == url  # still offered in the picker
    assert client.post("/api/me/avatar/kind", json={"kind": "tg"}, headers=H(t)).json()["detail"] == "avatar_no_tg_photo"
    assert client.post("/api/me/avatar/kind", json={"kind": "upload"}, headers=H(t)).json()["avatar"] == url
    me = client.get("/api/me", headers=H(t)).json()
    assert me["upload_url"] == url and me["avatar"] == url


def test_match_view_avatars_and_reports(client):
    service = client.app.state.service
    target = login(client, 7100)
    tid = client.get("/api/me", headers=H(target)).json()["id"]
    client.post("/api/me/avatar", json={"data": png()}, headers=H(target))
    reporters = []
    for k in range(3):
        tok = login(client, 7200 + k)
        rid = client.get("/api/me", headers=H(tok)).json()["id"]
        lm = client.portal.call(service._start_pvp, [Ticket(tid, "friendly", 0, "volt", "T", 0),
                                                      Ticket(rid, "friendly", 0, "frost", "R", 0)], "friendly")
        ts, rs = lm.seat_of(tid), lm.seat_of(rid)
        v = service.view(lm, rs)
        assert v["players"][ts]["avatar_custom"] and v["players"][ts]["avatar"].startswith("/api/avatars/")
        assert v["players"][ts]["user_id"] == tid and v["players"][rs]["user_id"] is None
        assert not v["players"][rs]["avatar_custom"] and v["players"][rs]["avatar"] is None
        client.portal.call(service.client_command, rid, {"t": "match.forfeit", "match_id": lm.id, "seq": 1})
        reporters.append(tok)
    stranger = login(client, 7300)
    assert client.post(f"/api/avatars/{tid}/report", headers=H(stranger)).json()["detail"] == "avatar_not_opponent"
    assert client.post(f"/api/avatars/{tid}/report", headers=H(target)).json()["detail"] == "avatar_self_report"
    r = [client.post(f"/api/avatars/{tid}/report", headers=H(t)).json() for t in reporters[:2]]
    assert r[0] == {"ok": True, "removed": False}
    assert client.post(f"/api/avatars/{tid}/report", headers=H(reporters[0])).json()["removed"] is False  # same reporter
    assert client.post(f"/api/avatars/{tid}/report", headers=H(reporters[2])).json()["removed"] is True
    me = client.get("/api/me", headers=H(target)).json()
    assert me["avatar"] is None and me["avatar_kind"] == "hero" and me["upload_url"] is None
    r = client.post("/api/me/avatar", json={"data": png()}, headers=H(target))
    assert r.json()["detail"] == "avatar_blocked"
