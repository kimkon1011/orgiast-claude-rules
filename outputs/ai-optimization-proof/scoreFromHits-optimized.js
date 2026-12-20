function scoreFromHits(hits) {
  return hits === 0 ? 2 : hits === 1 ? 5 : hits === 2 ? 7 : hits === 3 ? 9 : 10;
}