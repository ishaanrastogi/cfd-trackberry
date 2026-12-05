import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../database/db';
import { getRunSamples } from '../database/repo';
import { useSettings } from '../hooks/settings';
import { XYChart, SERIES_COLORS } from '../components/Charts';
import { Banner, EmptyState } from '../components/ui';
import { IconBack, IconFlag } from '../components/Icons';
import { speedDistance, speedTime } from '../utils/series';
import { fmtDate } from '../utils/format';
import { speedLabel } from '../utils/units';
import { vehicleTitle } from '../utils/vehicleSummary';

export default function ComparePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { settings } = useSettings();
  const ids = useMemo(() => (params.get('ids') ?? '').split(',').filter(Boolean).slice(0, 6), [params]);
  const data = useLiveQuery(async () => {
    const runs = (await db.runs.bulkGet(ids)).filter((r): r is NonNullable<typeof r> => !!r);
    const samples = await Promise.all(runs.map((r) => getRunSamples(r.id)));
    const vehicles = await db.vehicles.toArray();
    return { runs, samples, vehicles };
  }, [ids.join(',')]);
  if (!data) return <div className="page muted">Loading…</div>;
  const { runs, samples, vehicles } = data;
  if (runs.length === 0) return <div className="page"><EmptyState icon={<IconFlag />} title="Nothing to compare" action={<Link className="btn" to="/history">Back to history</Link>}>Select runs in History › Runs.</EmptyState></div>;
  const u = settings.speedUnit;
  const label = (i: number) => `${runs[i].testName} · ${fmtDate(runs[i].startedAt)} · ${vehicleTitle(vehicles.find((v) => v.id === runs[i].vehicleId))}`;
  const ref = runs[0].result.elapsedS;
  const mixedTests = new Set(runs.map((r) => r.testId)).size > 1;
  const mixedVehicles = new Set(runs.map((r) => r.vehicleId)).size > 1;
  return (
    <div className="page">
      <div className="row"><button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button><h1 className="page-title">Compare runs</h1></div>
      {mixedTests && <Banner kind="warn">These runs are different test types; time differences are not like-for-like.</Banner>}
      {mixedVehicles && <Banner kind="info">Cross-vehicle comparison. Each vehicle's history remains separate.</Banner>}
      <div className="card">
        <table className="split-table"><thead><tr><th></th><th>Run</th><th className="num">Time</th><th className="num">Δ</th><th className="num">Trap</th><th>Quality</th></tr></thead><tbody>
          {runs.map((r, i) => (
            <tr key={r.id} onClick={() => navigate(`/history/run/${r.id}`)} style={{ cursor: 'pointer' }}>
              <td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: SERIES_COLORS[i % SERIES_COLORS.length] }} /></td>
              <td className="small">{label(i)}</td>
              <td className="num" style={{ fontWeight: 800 }}>{r.result.elapsedS != null ? r.result.elapsedS.toFixed(2) : '--'}</td>
              <td className="num">{i === 0 || ref == null || r.result.elapsedS == null ? '—' : `${r.result.elapsedS - ref > 0 ? '+' : ''}${(r.result.elapsedS - ref).toFixed(2)}`}</td>
              <td className="num">{r.result.trapSpeedKmh != null ? r.result.trapSpeedKmh.toFixed(1) : '--'}</td>
              <td className="tiny">{r.result.quality.grade}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <div className="card"><div className="card-title">Speed vs time</div>
        <XYChart height={300} series={runs.map((r, i) => ({ label: `#${i + 1}`, points: speedTime(samples[i], r.result.startT ?? samples[i][0]?.t ?? 0, u).filter((p) => p.x >= -1 && (r.result.endT == null || p.x <= (r.result.endT - (r.result.startT ?? 0)) / 1000 + 1)) }))} xLabel="s" yLabel={speedLabel(u)} />
      </div>
      <div className="card"><div className="card-title">Speed vs distance</div>
        <XYChart height={300} series={runs.map((r, i) => ({ label: `#${i + 1}`, points: speedDistance(samples[i], r.result.startT ?? samples[i][0]?.t ?? 0, u).filter((p) => r.result.distanceM == null || p.x <= r.result.distanceM + 20) }))} xLabel="m" yLabel={speedLabel(u)} />
      </div>
    </div>
  );
}
