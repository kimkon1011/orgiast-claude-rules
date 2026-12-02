---
name: reference_toho_deco_guest_wifi
description: 東邦の Wi-Fi（TP-Link Deco）— 本回線 thkg6 とゲスト thkg6_Guest のパスワード、ゲスト不通時の切り分けと直し方
metadata:
  node_type: memory
  type: reference
  originSessionId: 9c48bf43-b2a7-41dc-8717-21a6989a717a
  modified: 2026-10-28T04:02:42.342Z
---

- 機器: TP-Link Deco（メッシュ）、GW 192.168.68.1。管理は Decoアプリ（TP-Link ID = kim@orgiast.jp）。ローカル管理画面はログイン必須で、Claude 側に資格情報はない
- 本回線: thkg6 / toho-457（Growi マニュアル）。お客様には案内しない
- ゲスト: thkg6_Guest / cafe212asto（2025-01-28 送信メール「Re: URL」で確認）。WPA2・2.4GHz と 5GHz_1・常時・キャプティブポータルはオフ・帯域制限なし。instabase 経由のお客様に案内している
- 2026-10-25 の不通: 複数端末でゲストに接続できない状態が発生。kim-PC（有線 LAN あり）から `netsh wlan connect name=thkg6_Guest` で再現すると、認証は通るが IP がもらえず約20秒で切断された（WLAN-AutoConfig ログ 8001→8003）。直し方はアプリでゲストのスイッチを オフ→保存→オン→保存。直らなければ Deco 本体を再起動する（2026-10-25 は再起動で復旧。10:58 に PC からゲストで IP 192.168.68.97 を取得し、8.8.8.8 への ping 成功）
- 2026-10-26「またWi-Fiに問題」: kim-PC から測定すると、thkg6（ping 3〜7ms・6時間切断ゼロ）も Guest（IP 即取得・ping 3/3）も正常だった。ただし kim-PC 位置の電波は弱い（信号26〜29%・RSSI -85・受信6Mbps）。「Wi-Fi不調」と言われたら、まず `netsh wlan show interfaces`、WLAN-AutoConfig ログ、両SSIDの ping を全部測ってから、端末と症状だけを1問で聞く。Guest の試験では、`netsh wlan disconnect` のあと SSID が thkg6_Guest に切り替わったのを確認してから IP を測る（切替前の古いIPを拾う誤判定あり）。ping は `ping -S <ip>`（PS7 の Test-Connection -Source は失敗する）
- 2026-10-26 11:03 kim の Galaxy（Wi-Fi 6E 対応）で thkg6・thkg6_Guest がどちらも「接続失敗」になり、アイコンは 6E（6GHz）だった。同じ時刻に kim-PC（AX201 は 6GHz 非対応で、2.4GHz/5GHz の WPA2 で接続）からは両方とも IP 取得・外部 ping・https が正常。→ Deco 全体の故障ではなく、6GHz 帯（WPA3 必須）で接続している端末だけが失敗すると判断。PC で測って正常でも、6E スマホは別に失敗しうる。直し方: スマホでネットワークを削除して再接続し、それでも失敗するなら Deco アプリで 6GHz 帯をオフにする
- 構成（2026-10-28 アプリ画面）: 親機「東邦1階（x90）」＋子機8台（東邦ハイツ302／301／2階踊場、カフェ客室、オージャスト倉庫北、屋上 x50-outdoor Deco_D25C、Decos(4)）。【訂正 2026-10-28 13:05】「84:xx は子機」と判断したのは誤り。11:27〜13:02 の間、アプリでは子機9台すべてがオフラインと表示されていたが、PC は 84:12→84:09 に接続したまま親機と外部への ping がほぼ全部成功していた。つまり 84:xx は親機 x90 自身の電波。kim-PC から見えるのは親機だけなので、子機が生きているかを PC からの ping で判定してはいけない（kim に「そちらが間違えている」と指摘された）。子機の状態は Deco アプリの表示が正。
- 2026-10-28 子機が頻繁に切れる件: 11:16 にアプリが「9台オフライン」と表示。しかし 11:27 には、PC が子機（16:eb:b6:bb:84:12）経由で親機と 8.8.8.8 に ping 0% loss で届いていた。PC の再認証（11004→11010→11005 の組）は48時間で41回あり、10/27 22:13 と 10/28 10:41〜10:57 に集中している。5GHz のチャンネルが 128（10/26）→100（10/28）、36→44 と変わっており、どちらも DFS 帯なので、レーダー回避による無線中継の一斉切断を疑う（未確定）。切り分けは scratchpad の wifi-monitor.ps1（15秒ごとに BSSID・チャンネル・親機/外部 ping を CSV に記録）で行う
- 再現手順: プロファイル XML（WPA2PSK/AES・cafe212asto）を `netsh wlan add profile` → connect → 8.8.8.8 へ ping。終わったら `netsh wlan connect name=thkg6` で戻す（`Claude-WiFi-thkg6-Monitor` も毎分 thkg6 へ戻す）
