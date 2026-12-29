"""E2E テスト（デプロイワークフローの手順4）。BASE_URL のアプリに実際にリクエストする。

  BASE_URL=http://127.0.0.1:8000 pytest tests/e2e
"""

import os

import httpx
import pytest

BASE_URL = os.getenv("BASE_URL", "").rstrip("/")
pytestmark = pytest.mark.skipif(not BASE_URL, reason="BASE_URL が未設定のため実環境のテストは実行しない")


def test_health():
    res = httpx.get(f"{BASE_URL}/health", timeout=10)
    assert res.status_code == 200 and res.json()["status"] == "ok"


def test_page_and_script():
    assert 'src="sim.js"' in httpx.get(f"{BASE_URL}/", timeout=10).text
    assert httpx.get(f"{BASE_URL}/sim.js", timeout=10).status_code == 200
