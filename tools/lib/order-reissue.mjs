// 機械が作った再発行文の見出しだけを対象にし、元の指示IDを返す。人が書いた再依頼は null。
export function reissuedFrom(body) {
  const m = body.match(/^#{1,3}[ \t]+再発行指示[ \t]+\S+?（order-pickup-watch・元ID[ \t]+([A-Za-z0-9._-]+)）/m);
  return m ? m[1] : null;
}

// 再発行の指示 order について、元の指示か、同じ元から作られた別の再発行が settled(Set) に入っていればそのIDを返す。無ければ null。
export function settledSibling(order, orders, settled) {
  const from = reissuedFrom(order.body);
  if (from === null) return null;
  if (settled.has(from)) return from;
  for (const o of orders) {
    if (o.id !== order.id && reissuedFrom(o.body) === from && settled.has(o.id)) {
      return o.id;
    }
  }
  return null;
}
