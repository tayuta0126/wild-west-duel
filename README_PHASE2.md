# Wild West Duel — Phase 2

## 実装内容

- Socket.IOをNext.jsと同じポートで起動するカスタムサーバー
- 一時ルームコード発行
- URL・QRコード招待
- 最大24人参加
- 接続人数とREADY人数のリアルタイム同期
- ホスト権限
- READY / READY解除
- SETによる参加者確定
- READY参加者からランダムにマスター抽選
- マスター本人への専用通知
- マスターによる標的キーワード設定
- 30秒以内の再接続

## 適用方法

1. 開発サーバーを `Ctrl + C` で停止
2. ZIPを展開
3. PowerShellで展開先へ移動
4. 次を実行

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\apply-phase2.ps1
cd C:\htdocs\wild-west-duel
npm run dev
```

## 注意

Windowsの本番起動用 `npm start` はPhase 5でクロスプラットフォーム化します。現段階では `npm run dev` を使用してください。
ルーム状態はメモリ保存なので、サーバー再起動で消えます。Redis永続化は後続フェーズで追加します。
