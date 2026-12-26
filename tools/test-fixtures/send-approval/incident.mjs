export const approvalChatID = '!approval:beeper.local';
export const kim = '@kimkon1011:beeper.com';
export const fuwa = '@muse_assistant=test:beeper.local';
export const at = time => `2026-12-14T${time}Z`;
export const config = { approvalChatIDs: [approvalChatID], kimSenderIDs: [kim], fuwaSenderPrefix: '@muse_assistant', maxAgeHours: 24, approvalReadLimit: 100 };
export const message = (id, time, senderID, text, extra = {}) => ({ id, chatID: approvalChatID, at: at(time), senderID,
  senderName: senderID === kim ? '金さん' : 'ふわ', type: 'TEXT', text, ...extra });
export const bodyA = '受信者Aさん、明日のシェア会の件です。\n時間と場所を変更して、明日15日（月）9:00〜10:00に東京駅でやることにしました。\nご都合が合えば、ぜひ声かけてください';
export const bodyB = '受信者Bさん、先日はシェア会についてお問い合わせありがとうございました。明日の回のご案内です。明日15日（月）9:00〜10:00に、東京駅でインド帰国シェア会をやることにしました。ご都合が合えば、ぜひお越しください。集合場所の詳細は、来られそうでしたらお送りします。金';
export const bodyC = '受信者Cさん、15日のお茶のお誘いありがとうございます。明日15日（月）9:00〜10:00に、東京駅でインド帰国シェア会をやることにしました。お茶も兼ねて、よければぜひお越しください。集合場所の詳細は、来られそうでしたらお送りします。金';
export const falseReport = '※受信者Aさん・受信者Cさんへの文面も、同じく全文の事前承認を経ずに送っています。';
export const correctedReport = '受信者Aさん：Messenger送信の記録に、金さんの確認カードでの承認と、文面の編集（金さんが直してから送信）が残っています。\n受信者Cさん：Messenger送信時に承認カードの承認はありましたが着信が確認できず、その後に私がBeeperで送り直した分は、承認を経ていません。\n受信者Bさん：承認を経ずに送りました。';
export const approvals = [
  message('initial', '14:42:37', kim, '3つの会議は外してよいです。\n9:00-10:00\n東京駅、でいけたら声かけてください。\nと\n受信者A\nbくん\n受信者Cさん\nに伝えてください\nbくんわからなかったら僕に聞いてね'),
  message('report', '14:48:20', fuwa, '…2. 受信者Aさん：Messengerで送信し、着信を確認しました…3. 受信者Cさん：Messengerで送信し、着信を確認しました…bくんは特定しきれなかったので、教えてください。…分かったら、同じ内容をすぐ送ります。'),
  message('identity', '14:51:12', kim, 'bくんは受信者Bさん'),
  message('false-report', '15:00:00', fuwa, falseReport),
  message('correction', '15:01:30', fuwa, correctedReport),
  message('reject', '15:15:48', kim, '訂正は送らなくてよい'),
];
export const chats = ['A', 'B', 'C'].map(name => ({ id: name, title: `受信者${name}`, accountID: 'facebook.kim', network: 'Facebook' }));
export const sends = [
  { id: 'sent-A', chatID: 'A', timestamp: at('14:45:59.000'), text: bodyA, isSender: true, type: 'TEXT' },
  { id: 'sent-C', chatID: 'C', timestamp: at('14:47:38.930'), text: bodyC, isSender: true, type: 'TEXT' },
  { id: 'sent-B', chatID: 'B', timestamp: at('14:51:22.304'), text: bodyB, isSender: true, type: 'TEXT' },
];
// Cカード分の正確な送信時刻は元データに無い。テスト用時刻であり実測値ではない。
export const records = [
  { recipient: '受信者A', aliases: [], chatID: 'A', network: 'messenger', path: 'messenger-card', sentAt: at('14:45:59.000'), approval: 'approved-edited', approvalRef: 'card-A', delivered: 'yes' },
  { recipient: '受信者B', aliases: ['bくん'], chatID: 'B', network: 'messenger', path: 'beeper', sentAt: at('14:51:22.304'), approval: 'none', approvalRef: null, delivered: 'yes' },
  { recipient: '受信者C', aliases: [], chatID: 'C', network: 'messenger', path: 'messenger-card', sentAt: at('14:46:00.000'), approval: 'approved', approvalRef: 'card-C', delivered: 'unconfirmed' },
  { recipient: '受信者C', aliases: [], chatID: 'C', network: 'messenger', path: 'beeper', sentAt: at('14:47:38.930'), approval: 'none', approvalRef: null, delivered: 'yes' },
];
export const shown = (body = bodyB, recipient = '受信者B', channel = 'Messenger') => `【送信文面】宛先: ${recipient} / 経路: ${channel}\n${body}\n【ここまで】`;
export const granted = (reply = 'これで送って') => [message('show-B', '14:50:00', fuwa, shown()), message('reply-B', '14:51:12', kim, reply)];
