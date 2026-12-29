"""ユニットテスト（クラウド不要）。"""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    res = client.get("/health")
    assert res.status_code == 200 and res.json()["status"] == "ok"


def test_page_and_script_are_served():
    page = client.get("/")
    assert page.status_code == 200 and 'src="sim.js"' in page.text
    script = client.get("/sim.js")
    assert script.status_code == 200 and "javascript" in script.headers["content-type"]


def test_unknown_path_is_404():
    assert client.get("/nope").status_code == 404
