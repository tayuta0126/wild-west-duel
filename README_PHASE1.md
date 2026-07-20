# Wild West Duel — Phase 1

このZIPは、既存の `C:\htdocs\wild-west-duel` に上書きするPhase 1用ファイルです。

## 反映方法

1. `npm run dev` を実行中なら `Ctrl + C` で停止
2. ZIPを展開
3. 展開したフォルダ内の `app` と `components` を、プロジェクト直下へコピーして上書き
4. PowerShellで以下を実行

```powershell
cd C:\htdocs\wild-west-duel
npm run dev
```

5. ブラウザで `http://localhost:3000`

## Phase 1の範囲

- 西部劇風トップ画面
- ルーム作成／参加モーダル
- Framer Motionアニメーション
- スマートフォン対応
- 共通ボタン・パネルコンポーネント

ボタン押下後のサーバー処理はPhase 2でSocket.IOに接続します。
