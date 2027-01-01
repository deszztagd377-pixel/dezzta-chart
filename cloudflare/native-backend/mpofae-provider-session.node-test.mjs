imp


test("MPOFAE Strike L3 clear and sequence gaps invalidate the book and reconnect", async () => {
  const snapshot = {
    type: "l3_snapshot", symbol: "BTC-USD", last_sequence: 9, timestamp: 1797076850000,
    bids: [], asks: [],
  };
  const { downstreamSocket, upstream, session } = makeSession({
    provider: "strike_finance", marketId: null, symbol: "BTC-USD", marketType: "perpetual",
    venue: "strike_finance:mainnet-perpetual", sequenceMode: "consecutive",
  }, { fetchImpl: async () => ({ ok: true, text: async () => JSON.stringify(snapshot) }) });
  upstream.open();
  upstream.message({ id: 1, result: null });
  await new Promise(resolve => setImmediate(resolve));
  upstream.message({
    type: "l3_update", symbol: "BTC-USD", action: "open",
    order_id: "9Ix5zep5IpZafACmP1p_3Q", side: "buy", price: "100",
    delta_size: "1", remaining_size: "1", sequence: 11, timestamp: 1797076851000,
  });
  const messages = downstreamSocket.sent.map(value => JSON.parse(value));
  assert.ok(messages.some(value => value.type === "book_reset" && value.reason === "sequence_gap"));
  assert.ok(session.states.get("strike_finance").reconnectTimer !== null);
  assert.equal(upstream.readyState, 3);
});
