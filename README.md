# app-sprout-toy

行き先を置くと、人の歩いた道から街が育つ試作ゲームです。期間限定で公開するため、app-hosting-kit のテンプレートから生成しています。

- ゲームの処理はすべてブラウザ側（`app/static/index.html`・`app/static/sim.js`、素の JavaScript）
- サーバー（FastAPI）は静的ファイルと `GET /health` を返すだけで、データは保存しない

## ローカル実行

```bash
pip install -r requirements-dev.txt
pytest && ruff check .
uvicorn app.main:app --reload
```

## デプロイ・destroy

- `main` に push → 本番デプロイ（**課金が発生する**）
- 自動 destroy は毎日 19:00 JST（app-base の `nightly_destroy_schedule` で kit の既定 0:00 から変更）
- 手動 destroy：Actions → Destroy (prod) → Run workflow
