import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { CtraderServerControlError, getCtraderOperationalState, getCtraderServerState, isCtraderOffActionDisabled, setCtraderServerEnabled, type CtraderServerState } from "../services/ctraderServerControl";
import "./CtraderServerControl.css";
interface Props { apiBaseUrl: string; }
function errorText(error: unknown): string {
  return error instanceof CtraderServerControlError ? error.message : "Kontrol cTrader belum dapat dimuat.";
}
const CtraderServerControl: React.FC<Props> = ({ apiBaseUrl }) => {
  const { user, status: authStatus, getIdToken } = useAuth();
  const [state, setState] = useState<CtraderServerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    if (!user || !apiBaseUrl.trim()) { setState(null); return; }
    setBusy(true); setError(null);
    try { setState(await getCtraderServerState(apiBaseUrl, await getIdToken())); }
    catch (reason) { setState(null); setError(errorText(reason)); }
    finally { setBusy(false); }
  }, [apiBaseUrl, getIdToken, user]);
  useEffect(() => { let active = true;
    if (!user || !apiBaseUrl.trim()) { setState(null); return () => { active = false; }; }
    setBusy(true); setError(null);
    void (async () => { try { const next = await getCtraderServerState(apiBaseUrl, await getIdToken()); if (active) setState(next); }
      catch (reason) { if (active) { setState(null); setError(errorText(reason)); } }
      finally { if (active) setBusy(false); } })();
    return () => { active = false; };
  }, [apiBaseUrl, getIdToken, user]);
  const change = async (enabled: boolean) => {
    if (!user || busy || (enabled && (!state || state.enabled || !state.readiness.ready)) || (!enabled && isCtraderOffActionDisabled(state))) return;
    setBusy(true); setError(null);
    try { setState(await setCtraderServerEnabled(apiBaseUrl, await getIdToken(), enabled)); }
    catch (reason) { setError(errorText(reason)); try { setState(await getCtraderServerState(apiBaseUrl, await getIdToken())); } catch {} }
    finally { setBusy(false); }
  };
  const operationalState = getCtraderOperationalState(state);
  return <section className="ctrader-server-control" aria-labelledby="ctrader-server-control-title">
    <div className="ctrader-server-control__heading"><div><p>OWNER CONTROL</p><h3 id="ctrader-server-control-title">cTrader Open API</h3></div>
      <strong data-operational-state={operationalState}>{busy ? "MEMUAT" : operationalState === "off_healthy" ? "OFF · HEALTHY" : operationalState === "on_ready" ? "ON · READY" : operationalState === "on_unready" ? "ON · DEGRADED" : "UNKNOWN"}</strong></div>
    <p>Kontrol feed live Spot dan Market Depth cTrader. Stream hanya berjalan untuk pair aktif. Tidak ada feed sintetis.</p>
    {authStatus !== "signed-in" || !user ? <p role="status">Masuk dengan akun pemilik yang diotorisasi untuk mengatur cTrader.</p> : <>
      {state && <div className="ctrader-server-control__gates" data-operational-state={operationalState}>
        {(["credentialsConfigured","sourceApproved","providerTermsVerified","zeroCostBillingVerified","symbolsConfigured"] as const).map(key =>
          <span key={key} data-ready={state.readiness[key] ? "true" : "false"}>{key}: {state.readiness[key] ? "OK" : operationalState === "off_healthy" ? "PENDING" : "BLOCKED"}</span>)}
      </div>}
      {state && !state.readiness.ready && <p role="status">
        {operationalState === "off_healthy"
          ? <>Feed OFF dan sehat untuk menghemat request. Persyaratan ON yang belum lengkap: {state.readiness.missingConfiguration.join(", ") || "periksa gate provider"}.</>
          : <>Konfigurasi cTrader yang masih dibutuhkan: {state.readiness.missingConfiguration.join(", ") || "periksa gate provider"}.</>}
        {" "}Isi hanya melalui Cloudflare Worker Secrets/Variables; jangan kirim kredensial ke chat.
      </p>}
      {error && <p role="alert">{error}</p>}
      <div className="ctrader-server-control__actions">
        <button type="button" disabled={busy || !state || state.enabled || !state.readiness.ready} onClick={() => void change(true)}>Nyalakan cTrader</button>
        <button type="button" disabled={busy || isCtraderOffActionDisabled(state)} onClick={() => void change(false)}>Matikan cTrader</button>
        <button type="button" disabled={busy} onClick={() => void refresh()}>Perbarui status</button>
      </div>
    </>}
    <small>Depth cTrader tidak menyediakan sequence number; sistem mempertahankan sequenceAvailable=false. ON tetap diblokir sampai kredensial akun dan seluruh gate provider terverifikasi.</small>
  </section>;
};
export default CtraderServerControl;
