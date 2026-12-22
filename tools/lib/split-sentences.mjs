// 文の分割。unverified-claim-check と capability-denial-check の両方から使う
// （片方がもう片方を import すると循環になるため、ここへ出した）。
export function splitSentences(text) {
  return String(text).split(/(?<=[。！？!?])|\n+/).map(s => s.trim()).filter(Boolean);
}
