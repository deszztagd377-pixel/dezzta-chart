const CANONICAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RAW_SYMBOL = /^[A-Z0-9][A-Z0-9._-]{0,31}$/;

function validateIdentity(identity, canonicalId) {
  if (!identity || typeof identity !== "object" || Array.isArray(identity)) {
    throw new TypeError("quote identity must be an object");
  }
  const keys = Object.keys(identity).sort().join(",");
  if (keys !== "canonicalInstrumentId,dataset,provider,venue" ||
      identity.provider !== "biquote" ||
      identity.dataset !== "INDICATIVE" ||
      identity.canonicalInstrumentId !== canonicalId ||
      typeof identity.venue !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(identity.venue)) {
    throw new TypeError("quote identity is invalid for the canonical instrument");
  }
  return Object.freeze({
    provider: identity.provider,
    dataset: identity.dataset,
    venue: identity.venue,
    canonicalInstrumentId: identity.canonicalInstrumentId,
  });
}

/**
 * In-memory demand index for one multiplexed BIQUOTE upstream connection.
 *
 * Consumer IDs represent authenticated downstream WebSocket sessions. The
 * registry deliberately does not perform provider I/O: callers must await
 * SignalR Subscribe/Unsubscribe acknowledgements before considering a wire
 * transition committed.
 */
export class QuoteSubscriptionRegistry {
  constructor() {
    this.consumers = new Map();
    this.byCanonicalId = new Map();
    this.byRawSymbol = new Map();
  }

  acquire(consumerId, canonicalId, rawSymbol, identity) {
    if (typeof consumerId !== "string" || !consumerId.trim() ||
        consumerId.length > 128 || consumerId !== consumerId.trim()) {
      throw new TypeError("consumer ID must be a canonical non-empty string");
    }
    if (typeof canonicalId !== "string" || !CANONICAL_ID.test(canonicalId)) {
      throw new TypeError("canonical instrument ID is invalid");
    }
    if (typeof rawSymbol !== "string" || !RAW_SYMBOL.test(rawSymbol)) {
      throw new TypeError("provider raw symbol is invalid");
    }
    const quoteIdentity = validateIdentity(identity, canonicalId);
    const existingConsumer = this.consumers.get(consumerId);
    if (existingConsumer) {
      const existingIdentity = this.byCanonicalId.get(existingConsumer.canonicalId)?.identity;
      if (existingConsumer.canonicalId === canonicalId &&
          existingConsumer.rawSymbol === rawSymbol &&
          JSON.stringify(existingIdentity) === JSON.stringify(quoteIdentity)) {
        return this.#result(rawSymbol, canonicalId, false);
      }
      throw new Error("consumer ID is already bound to another quote identity");
    }

    const existingCanonical = this.byCanonicalId.get(canonicalId);
    if (existingCanonical &&
        (existingCanonical.rawSymbol !== rawSymbol ||
         JSON.stringify(existingCanonical.identity) !== JSON.stringify(quoteIdentity))) {
      throw new Error("canonical instrument has conflicting active provider mapping");
    }

    // Validate every cross-index invariant before mutating any map or set.
    // A rejected acquire must be atomic from the caller's perspective.
    const canonicals = this.byRawSymbol.get(rawSymbol);
    if (canonicals) {
      for (const activeCanonicalId of canonicals) {
        const activeIdentity = this.byCanonicalId.get(activeCanonicalId)?.identity;
        if (!activeIdentity || activeIdentity.venue !== quoteIdentity.venue) {
          throw new Error("raw provider symbol is ambiguous across venues");
        }
      }
    }

    let canonical = existingCanonical;
    if (!canonical) {
      canonical = { rawSymbol, identity: quoteIdentity, consumers: new Set() };
      this.byCanonicalId.set(canonicalId, canonical);
    }
    canonical.consumers.add(consumerId);
    this.consumers.set(consumerId, { canonicalId, rawSymbol });

    const firstWireDemand = !canonicals;
    if (!canonicals) {
      this.byRawSymbol.set(rawSymbol, new Set([canonicalId]));
    } else {
      canonicals.add(canonicalId);
    }
    return this.#result(rawSymbol, canonicalId, firstWireDemand);
  }

  release(consumerId) {
    const consumer = this.consumers.get(consumerId);
    if (!consumer) return { released: false, removedSymbol: false, rawSymbol: null, canonicalIds: [] };

    this.consumers.delete(consumerId);
    const canonical = this.byCanonicalId.get(consumer.canonicalId);
    if (canonical) {
      canonical.consumers.delete(consumerId);
      if (canonical.consumers.size === 0) {
        this.byCanonicalId.delete(consumer.canonicalId);
        const canonicals = this.byRawSymbol.get(consumer.rawSymbol);
        canonicals?.delete(consumer.canonicalId);
        if (canonicals?.size === 0) this.byRawSymbol.delete(consumer.rawSymbol);
      }
    }
    const canonicalIds = [...(this.byRawSymbol.get(consumer.rawSymbol) || [])].sort();
    return {
      released: true,
      removedSymbol: canonicalIds.length === 0,
      rawSymbol: consumer.rawSymbol,
      canonicalIds,
    };
  }

  identitiesForRawSymbol(rawSymbol) {
    if (typeof rawSymbol !== "string") return [];
    const canonicalIds = [...(this.byRawSymbol.get(rawSymbol) || [])].sort();
    return canonicalIds.map(canonicalId => this.byCanonicalId.get(canonicalId).identity);
  }

  hasRawSymbol(rawSymbol) {
    return this.byRawSymbol.has(rawSymbol);
  }

  get consumerCount() {
    return this.consumers.size;
  }

  get canonicalInstrumentCount() {
    return this.byCanonicalId.size;
  }

  get rawSymbolCount() {
    return this.byRawSymbol.size;
  }

  snapshot() {
    return [...this.consumers.entries()]
      .map(([consumerId, value]) => ({ consumerId, ...value }))
      .sort((a, b) => a.consumerId.localeCompare(b.consumerId));
  }

  restore(entries) {
    if (!Array.isArray(entries)) throw new TypeError("registry restore input must be an array");
    const restored = new QuoteSubscriptionRegistry();
    for (const entry of entries) {
      restored.acquire(
        entry?.consumerId,
        entry?.canonicalId,
        entry?.rawSymbol,
        entry?.identity,
      );
    }
    this.consumers = restored.consumers;
    this.byCanonicalId = restored.byCanonicalId;
    this.byRawSymbol = restored.byRawSymbol;
    return this.snapshot();
  }

  #result(rawSymbol, canonicalId, addedSymbol) {
    return {
      addedSymbol,
      rawSymbol,
      canonicalIds: [...(this.byRawSymbol.get(rawSymbol) || [])].sort(),
      consumerCount: this.byCanonicalId.get(canonicalId)?.consumers.size || 0,
    };
  }
}
