"""App Store / Google Play apps: guest, Apple, Google and link-code login, account deletion, in-app purchases."""
import base64
import datetime as dt
import json
import time

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID, ObjectIdentifier
from fastapi.testclient import TestClient

from app import iap
from app.config import Settings
from app.main import create_app
from app.security import sign_init_data
from tests.test_api import BOT, H, _db_url

BUNDLE = "com.gemclash.game"
GOOGLE_CLIENT = "123-abc.apps.googleusercontent.com"
DEV_A = "a" * 40
DEV_B = "b" * 40


@pytest.fixture(scope="module")
def rsa_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def client(tmp_path, rsa_key):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40,
                 dev_auth=True, bot_think_ms=0, mobile_auth=True, iap_enabled=True,
                 apple_bundle_id=BUNDLE, google_client_ids=GOOGLE_CLIENT)
    app = create_app(s)
    app.state.test_keys.update({"apple": rsa_key.public_key(), "google": rsa_key.public_key()})
    with TestClient(app) as c:
        c.app_ref = app
        yield c


def id_token(key, iss, aud, sub, **extra):
    now = int(time.time())
    return jwt.encode({"iss": iss, "aud": aud, "sub": sub, "iat": now, "exp": now + 600, **extra}, key,
                      algorithm="RS256")


def guest(c, secret=DEV_A):
    r = c.post("/api/auth/guest", json={"device_secret": secret})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def me(c, tok):
    return c.get("/api/me", headers=H(tok)).json()


def tg_token(c, tg_id=777):
    init = sign_init_data({"auth_date": str(int(time.time())), "user": json.dumps({"id": tg_id, "first_name": "Tg"})}, BOT)
    return c.post("/api/auth/telegram", json={"init_data": init}).json()["token"]


def test_mobile_routes_off_by_default(tmp_path):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40)
    with TestClient(create_app(s)) as c:
        assert c.post("/api/auth/guest", json={"device_secret": DEV_A}).status_code == 404
        assert c.get("/api/config").json()["apps"] == {"mobile_auth": False, "iap": False,
                                                       "app_store_url": None, "play_store_url": None}


def test_guest_account_is_kept_per_device(client):
    a = me(client, guest(client))
    assert a["first_name"].startswith("Гравець ") and a["coins"] == 200 and a["level"] == 1
    assert me(client, guest(client))["id"] == a["id"]
    assert me(client, guest(client, DEV_B))["id"] != a["id"]
    assert client.post("/api/auth/guest", json={"device_secret": "short"}).status_code == 422
    assert client.post("/api/auth/guest", json={"device_secret": "x" * 39 + "!"}).status_code == 400


def test_google_login_saves_guest_progress_and_moves_new_device(client, rsa_key):
    a = me(client, guest(client))
    tok = id_token(rsa_key, "https://accounts.google.com", GOOGLE_CLIENT, "g-1", given_name="Olya")
    r = client.post("/api/auth/google", json={"id_token": tok, "device_secret": DEV_A})
    assert r.status_code == 200 and r.json()["switched"] is False
    assert me(client, r.json()["token"])["id"] == a["id"]  # attached to the guest account
    acc = client.get("/api/account", headers=H(r.json()["token"])).json()
    assert acc["logins"] == {"telegram": False, "apple": False, "google": True}
    # new phone: its own guest account first, then Google brings back the old one
    b = me(client, guest(client, DEV_B))
    r = client.post("/api/auth/google", json={"id_token": tok, "device_secret": DEV_B})
    assert r.json()["switched"] is True and me(client, r.json()["token"])["id"] == a["id"]
    assert me(client, guest(client, DEV_B))["id"] == a["id"] != b["id"]  # device stays on it


def test_bad_tokens_are_refused(client, rsa_key):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    cases = [
        id_token(rsa_key, "https://accounts.google.com", "someone-else", "g"),
        id_token(rsa_key, "https://evil.example", GOOGLE_CLIENT, "g"),
        id_token(other, "https://accounts.google.com", GOOGLE_CLIENT, "g"),
        jwt.encode({"iss": "https://accounts.google.com", "aud": GOOGLE_CLIENT, "sub": "g", "iat": 1, "exp": 2},
                   rsa_key, algorithm="RS256"),
        "garbage",
    ]
    for t in cases:
        assert client.post("/api/auth/google", json={"id_token": t}).status_code == 401


def test_apple_login_without_device_creates_account(client, rsa_key):
    tok = id_token(rsa_key, "https://appleid.apple.com", BUNDLE, "001234.apple")
    r = client.post("/api/auth/apple", json={"id_token": tok})
    assert r.status_code == 200
    first = me(client, r.json()["token"])["id"]
    r = client.post("/api/auth/apple", json={"id_token": tok, "device_secret": DEV_A})
    assert me(client, r.json()["token"])["id"] == first
    wrong_aud = id_token(rsa_key, "https://appleid.apple.com", "com.other.app", "x")
    assert client.post("/api/auth/apple", json={"id_token": wrong_aud}).status_code == 401


def test_telegram_link_code_opens_same_account_in_app(client):
    t = tg_token(client)
    tg_id = me(client, t)["id"]
    code = client.post("/api/link/code", headers=H(t)).json()["code"]
    assert len(code) == 8
    r = client.post("/api/auth/link-code", json={"code": code, "device_secret": DEV_A})
    assert r.status_code == 200 and me(client, r.json()["token"])["id"] == tg_id
    assert me(client, guest(client))["id"] == tg_id  # next app start
    assert client.post("/api/auth/link-code", json={"code": code, "device_secret": DEV_B}).status_code == 400
    assert client.get("/api/account", headers=H(t)).json()["logins"]["telegram"] is True


def test_account_deletion(client, rsa_key):
    t = guest(client)
    uid = me(client, t)["id"]
    gtok = id_token(rsa_key, "https://accounts.google.com", GOOGLE_CLIENT, "g-del")
    client.post("/api/auth/google", json={"id_token": gtok, "device_secret": DEV_A})
    assert client.post("/api/account/delete", headers=H(t), json={"confirm": "no"}).status_code == 400
    assert client.post("/api/account/delete", headers=H(t), json={"confirm": "DELETE"}).json()["ok"]
    assert client.get("/api/me", headers=H(t)).status_code == 403
    # the same device and the same Google account now start from zero
    assert me(client, guest(client))["id"] != uid
    r = client.post("/api/auth/google", json={"id_token": gtok})
    assert me(client, r.json()["token"])["id"] != uid
    # Telegram players can delete too; coming back makes a fresh account
    tt = tg_token(client, 999)
    old = me(client, tt)["id"]
    client.post("/api/account/delete", headers=H(tt), json={"confirm": "DELETE"})
    assert me(client, tg_token(client, 999))["id"] != old


def test_stars_invoice_needs_telegram(tmp_path):
    s = Settings(env="test", bot_token=BOT, database_url=_db_url(tmp_path), session_secret="t" * 40,
                 mobile_auth=True, stars_enabled=True, internal_secret="i" * 30)
    with TestClient(create_app(s)) as c:
        t = c.post("/api/auth/guest", json={"device_secret": DEV_A}).json()["token"]
        assert c.post("/api/shop/stars/star_founder/invoice", headers=H(t)).json()["detail"] == "stars_need_telegram"


# ------------------------------------------------------------------ Apple JWS with a test certificate chain
def _cert(subject, issuer_key, issuer_name, pub, ca, oid=None):
    """X509_STRICT (used by Apple's library) wants key identifiers and key usage on every certificate."""
    now = dt.datetime.now(dt.timezone.utc)
    b = (x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, subject)]))
         .issuer_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, issuer_name)]))
         .public_key(pub).serial_number(x509.random_serial_number())
         .not_valid_before(now - dt.timedelta(days=1)).not_valid_after(now + dt.timedelta(days=30))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True)
         .add_extension(x509.SubjectKeyIdentifier.from_public_key(pub), critical=False)
         .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(issuer_key.public_key()), critical=False)
         .add_extension(x509.KeyUsage(digital_signature=not ca, key_cert_sign=ca, crl_sign=ca, content_commitment=False,
                                      key_encipherment=False, data_encipherment=False, key_agreement=False,
                                      encipher_only=False, decipher_only=False), critical=True))
    if oid:
        b = b.add_extension(x509.UnrecognizedExtension(ObjectIdentifier(oid), b"\x05\x00"), critical=False)
    return b.sign(issuer_key, hashes.SHA256())


@pytest.fixture(scope="module")
def apple_chain():
    return make_apple_chain()


def make_apple_chain():
    root_k, int_k, leaf_k = (ec.generate_private_key(ec.SECP256R1()) for _ in range(3))
    root = _cert("Test Root", root_k, "Test Root", root_k.public_key(), True)
    inter = _cert("Test WWDR", root_k, "Test Root", int_k.public_key(), True, "1.2.840.113635.100.6.2.1")
    leaf = _cert("Test Leaf", int_k, "Test WWDR", leaf_k.public_key(), False, "1.2.840.113635.100.6.11.1")
    der = [c.public_bytes(serialization.Encoding.DER) for c in (leaf, inter, root)]
    return leaf_k, [base64.b64encode(d).decode() for d in der], der[2]


def apple_jws(chain, payload):
    key, x5c, _ = chain
    return jwt.encode(payload, key, algorithm="ES256", headers={"x5c": x5c})


def apple_tx(tx="2000000111", product="gemclash.title.founder", **kw):
    now = int(time.time() * 1000)
    return {"transactionId": tx, "originalTransactionId": tx, "bundleId": BUNDLE, "productId": product,
            "purchaseDate": now, "originalPurchaseDate": now, "quantity": 1, "type": "Non-Consumable",
            "inAppOwnershipType": "PURCHASED", "signedDate": now, "environment": "Sandbox", **kw}


def test_apple_purchase_restore_and_refund(client, apple_chain):
    client.app_ref.state.iap_verifiers["apple"] = iap.AppleVerifier(BUNDLE, 0, "", online_checks=False,
                                                                     roots=[apple_chain[2]])
    t = guest(client)
    jws = apple_jws(apple_chain, apple_tx())
    r = client.post("/api/iap/apple", headers=H(t), json={"jws": jws})
    assert r.status_code == 200 and r.json()["item_id"] == "star_founder" and r.json()["duplicate"] is False
    assert me(client, t)["selected_title"] == "star_founder"
    prods = client.get("/api/iap/products", headers=H(t)).json()["products"]
    assert [p["owned"] for p in prods] == [True, False, False]
    # restore on the same account is fine, on another account it is refused
    assert client.post("/api/iap/apple", headers=H(t), json={"jws": jws}).json()["duplicate"] is True
    other = guest(client, DEV_B)
    assert client.post("/api/iap/apple", headers=H(other), json={"jws": jws}).status_code == 409
    # forged: wrong bundle, unknown product, broken signature
    assert client.post("/api/iap/apple", headers=H(t), json={"jws": apple_jws(apple_chain, apple_tx(
        "3", bundleId="com.other"))}).status_code == 400
    assert client.post("/api/iap/apple", headers=H(t), json={"jws": apple_jws(apple_chain, apple_tx(
        "4", product="gemclash.coins.1000"))}).json()["detail"] == "unknown_product"
    assert client.post("/api/iap/apple", headers=H(t), json={"jws": jws[:-4] + "AAAA"}).status_code == 400
    # refund notification takes the title back
    note = {"notificationType": "REFUND", "notificationUUID": "u-1", "version": "2.0", "signedDate": int(time.time() * 1000),
            "data": {"bundleId": BUNDLE, "environment": "Sandbox", "signedTransactionInfo": jws}}
    r = client.post("/api/iap/apple/notifications", json={"signedPayload": apple_jws(apple_chain, note)})
    assert r.status_code == 200
    assert me(client, t)["selected_title"] is None
    assert client.post("/api/iap/apple", headers=H(t), json={"jws": jws}).json()["detail"] == "refunded"


def test_google_purchase(client, tmp_path):
    calls = []
    sa_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    sa = tmp_path / "sa.json"
    sa.write_text(json.dumps({"client_email": "play@x.iam.gserviceaccount.com", "private_key": sa_key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()}))
    state = {"purchaseState": 0, "acknowledgementState": 0, "orderId": "GPA.1234", "purchaseType": 0}

    def http(method, url, headers=None, form=None, json_body=None):
        calls.append((method, url))
        if "oauth2" in url:
            assert jwt.decode(form["assertion"], sa_key.public_key(), algorithms=["RS256"],
                              audience=iap.GOOGLE_TOKEN_URL)["iss"] == "play@x.iam.gserviceaccount.com"
            return {"access_token": "at", "expires_in": 3600}
        assert headers["Authorization"] == "Bearer at" and "/applications/com.gemclash.game/" in url
        return {} if url.endswith(":acknowledge") else dict(state)

    client.app_ref.state.iap_verifiers["google"] = iap.GoogleVerifier("com.gemclash.game", str(sa), http=http)
    t = guest(client)
    body = {"product_id": "gemclash.title.legend", "purchase_token": "tok-1"}
    r = client.post("/api/iap/google", headers=H(t), json=body)
    assert r.status_code == 200 and r.json()["item_id"] == "star_legend"
    assert any(u.endswith(":acknowledge") for _, u in calls)
    state["purchaseState"] = 2
    r = client.post("/api/iap/google", headers=H(t), json={**body, "purchase_token": "tok-2"})
    assert r.json()["detail"] == "pending"
    assert client.post("/api/iap/google", headers=H(t), json={**body, "product_id": "x"}).status_code == 400
