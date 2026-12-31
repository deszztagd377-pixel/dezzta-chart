from app.provider_catalog import (
    CostClass,
    FreshnessClass,
    RightsStatus,
    ProviderCandidate,
    get_provider_candidate,
    provider_candidates,
    zero_cost_activation_blockers,
)


def test_catalog_is_nonempty_and_provider_ids_are_unique():
    candidates = provider_candidates()
    assert candidates
    ids = [item.provider_id for item in candidates]
    assert len(ids) == len(set(ids))


def test_unknown_provider_fails_closed():
    assert zero_cost_activation_blockers("not-a-provider") == (
        "provider_not_in_reviewed_catalog",
    )


def test_no_candidate_is_activated_without_rights_approval():
    assert all(not item.eligible_for_zero_cost_baseline for item in provider_candidates())


def test_trial_credit_is_never_classified_as_recurring_free():
    databento = get_provider_candidate("databento")
    assert databento is not None
    assert databento.cost_class is CostClass.FREE_TRIAL_OR_CREDIT
    assert "recurring_zero_cost_not_proven" in databento.activation_blockers


def test_fred_is_macro_periodic_and_has_restricted_rights_review():
    fred = get_provider_candidate("fred")
    assert fred is not None
    assert fred.freshness is FreshnessClass.PERIODIC_MACRO
    assert fred.rights_status is RightsStatus.RESTRICTED
    assert "display_and_redistribution_rights_not_approved" in fred.activation_blockers


def test_exchange_specific_public_data_is_not_marked_as_consolidated_market():
    binance = get_provider_candidate("binance_public_market_data")
    kraken = get_provider_candidate("kraken_public_market_data")
    assert binance is not None and kraken is not None
    assert binance.asset_classes == ("crypto_spot_exchange_specific",)
    assert kraken.asset_classes == ("crypto_spot_exchange_specific",)
    assert binance.rights_status is RightsStatus.UNKNOWN
    assert kraken.rights_status is RightsStatus.UNKNOWN


def test_frankfurter_is_reference_data_not_live_executable_quotes():
    item = get_provider_candidate("frankfurter")
    assert item is not None
    assert item.freshness is FreshnessClass.DAILY_REFERENCE
    assert "not executable live FX quotes" in item.caveat


def test_alpaca_free_feed_does_not_claim_all_us_venues():
    item = get_provider_candidate("alpaca_basic")
    assert item is not None
    assert "IEX" in item.documented_limit
    assert "Not consolidated all-US-venue coverage" in item.caveat


def test_provider_lookup_is_exact_and_case_normalized():
    assert get_provider_candidate("ALPACA_BASIC") == get_provider_candidate("alpaca_basic")
    assert get_provider_candidate("alpaca") is None



def test_recurring_free_source_without_documented_rights_is_not_eligible():
    candidate = ProviderCandidate(
        provider_id="synthetic_review_case",
        asset_classes=("equities",),
        data_families=("ohlcv",),
        freshness=FreshnessClass.DELAYED_OR_CACHED,
        cost_class=CostClass.RECURRING_FREE,
        rights_status=RightsStatus.UNKNOWN,
        authentication="none",
        documented_limit="limited",
        official_docs_url="https://example.invalid/docs",
        caveat="test only",
    )
    assert not candidate.eligible_for_zero_cost_baseline
    assert "display_and_redistribution_rights_not_approved" in candidate.activation_blockers


def test_missing_source_scope_or_quota_fails_closed():
    candidate = ProviderCandidate(
        provider_id="incomplete_review_case",
        asset_classes=(),
        data_families=(),
        freshness=FreshnessClass.DELAYED_OR_CACHED,
        cost_class=CostClass.RECURRING_FREE,
        rights_status=RightsStatus.APPROVED,
        authentication="none",
        documented_limit="",
        official_docs_url="",
        caveat="test only",
    )
    assert not candidate.eligible_for_zero_cost_baseline
    assert "official_documentation_missing" in candidate.activation_blockers
    assert "quota_or_usage_limit_not_documented" in candidate.activation_blockers
    assert "asset_scope_missing" in candidate.activation_blockers
    assert "data_family_scope_missing" in candidate.activation_blockers

def test_okx_market_data_is_blocked_for_third_party_display_without_written_consent():
    item = get_provider_candidate("okx_public_market_data")
    assert item is not None
    assert item.asset_classes == (
        "crypto_spot_exchange_specific",
        "crypto_futures_exchange_specific",
        "crypto_swap_exchange_specific",
    )
    assert item.freshness is FreshnessClass.REAL_TIME
    assert item.rights_status is RightsStatus.RESTRICTED
    assert not item.eligible_for_zero_cost_baseline
    assert "display_and_redistribution_rights_not_approved" in item.activation_blockers
    assert "prior written consent" in item.caveat


def test_biquote_candidate_is_display_only_and_not_a_trade_volume_feed():
    item = get_provider_candidate("biquote_public_market_data")
    assert item is not None
    assert item.freshness is FreshnessClass.REAL_TIME
    assert item.cost_class is CostClass.UNVERIFIED
    assert item.rights_status is RightsStatus.RESTRICTED
    assert not item.eligible_for_zero_cost_baseline
    assert "no sequence numbers" in item.documented_limit
    assert "tickVolume counts quote updates" in item.caveat
    assert "public API" in item.caveat

def test_api_co_id_is_free_idx_reference_only_and_not_a_wss_source():
    item = get_provider_candidate("api_co_id_idx_reference")
    assert item is not None
    assert item.asset_classes == ("idx_equities",)
    assert item.freshness is FreshnessClass.DAILY_REFERENCE
    assert item.cost_class is CostClass.RECURRING_FREE
    assert item.rights_status is RightsStatus.UNKNOWN
    assert not item.eligible_for_zero_cost_baseline
    assert "500 successful hits/month" in item.documented_limit
    assert "30 requests/minute" in item.documented_limit
    assert "not a documented WebSocket feed" in item.caveat
    assert "server-side" in item.caveat

def test_fixed_mpo_fae_provider_candidates_are_catalogued_but_not_activated_without_cost_and_rights_review():
    expected = {
        "lighter_public_market_data": RightsStatus.UNKNOWN,
        "strike_finance_public_l3": RightsStatus.RESTRICTED,
        "alcor_public_mbo": RightsStatus.UNKNOWN,
        "hibachi_public_market_data": RightsStatus.UNKNOWN,
    }
    for provider_id, rights_status in expected.items():
        item = get_provider_candidate(provider_id)
        assert item is not None
        assert item.freshness is FreshnessClass.REAL_TIME
        assert item.cost_class is CostClass.UNVERIFIED
        assert item.rights_status is rights_status
        assert not item.eligible_for_zero_cost_baseline
        assert "recurring_zero_cost_not_proven" in item.activation_blockers
        assert "display_and_redistribution_rights_not_approved" in item.activation_blockers
