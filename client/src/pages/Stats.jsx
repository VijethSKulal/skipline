import { Link, Navigate, useParams } from 'react-router-dom';
import { duration, hourLabel, useLive, useTitle } from '../lib.js';

const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);

export default function Stats() {
  const { id } = useParams();
  const { data: stats, error } = useLive(`/queues/${id}/stats?tz=${tz}`);
  useTitle('Today’s stats · SkipLine');
  if (error?.status === 401) return <Navigate to="/login" replace />;
  if (!stats) return <main className="narrow"><p role="status">{error ? error.message : 'Loading…'}</p></main>;

  const hours = stats.hours.map((count, hour) => ({ count, hour }));
  const active = hours.filter((h) => h.count);
  const shown = active.length ? hours.slice(active[0].hour, active.at(-1).hour + 1) : [];
  const peak = Math.max(...stats.hours);

  return (
    <main className="desk">
      <header className="bar"><Link to={`/staff/${id}`}>Back to {stats.queueName}</Link></header>
      <h1>Today</h1>
      <dl className="facts">
        <div><dt>Joined</dt><dd>{stats.visitors}</dd></div>
        <div><dt>Served</dt><dd>{stats.served}</dd></div>
        <div><dt>Didn’t show up</dt><dd>{stats.noShows}</dd></div>
        <div><dt>Average wait</dt><dd>{stats.averageWaitSeconds === null ? 'Not available yet' : duration(stats.averageWaitSeconds)}</dd></div>
        <div><dt>Busiest hour</dt><dd>{stats.busiestHour === null ? 'Not available yet' : hourLabel(stats.busiestHour)}</dd></div>
      </dl>
      <h2>Visitors by hour joined</h2>
      {shown.length ? (
        <ul className="hours">
          {shown.map(({ hour, count }) => (
            <li key={hour}>
              <span>{hourLabel(hour)}</span>
              <span className="hour-track"><span style={{ width: `${(count / peak) * 100}%` }} /></span>
              <b>{count}</b>
            </li>
          ))}
        </ul>
      ) : <p className="muted">No one has joined today. Hours appear here after the first visitor.</p>}
    </main>
  );
}
