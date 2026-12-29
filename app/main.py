"""街が道から育つ試作ゲーム（ブラウザで遊ぶ）の配信。

ゲームの処理はすべてブラウザ側（app/static）で行う。サーバーは静的ファイルを返すだけで、データは保存しない。
app-hosting-kit の約束事 5章の要件: GET /health は 200 を返す／ログは標準出力に出す。
"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

APP_NAME = os.getenv("APP_NAME", "local")
APP_VERSION = os.getenv("APP_VERSION", "local")

app = FastAPI(title=APP_NAME, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "app": APP_NAME, "version": APP_VERSION}


# 上のルートに一致しないパスは静的ファイルとして返す（/ は index.html）
app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True))
